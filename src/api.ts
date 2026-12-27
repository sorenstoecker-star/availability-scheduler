import type { Ev, Person } from './model';
export type Snapshot = { event: Ev; participants: Person[] };
export class ApiError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }

async function call(method: string, url: string, body?: any, token?: string) {
  let res: Response;
  try {
    res = await fetch(url, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { 'x-token': token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError(0, 'offline', 'You seem to be offline. Check your connection, then try again.');
  }
  let data: any = null;
  try { data = await res.json(); } catch { /* not JSON */ }
  if (!res.ok) throw new ApiError(res.status, data?.error || 'server', data?.message || 'Something went wrong on our side. Try again in a moment.');
  return data;
}
export const api = {
  create: (b: any) => call('POST', '/api/events', b) as Promise<{ id: string; adminToken: string; participant: { id: string; token: string } }>,
  get: (id: string) => call('GET', `/api/events/${encodeURIComponent(id)}`) as Promise<Snapshot>,
  join: (id: string, b: any, token?: string) => call('POST', `/api/events/${id}/participants`, b, token) as Promise<Snapshot & { id: string; token?: string }>,
  update: (id: string, pid: string, b: any, token: string) => call('PUT', `/api/events/${id}/participants/${pid}`, b, token) as Promise<Snapshot>,
  remove: (id: string, pid: string, token: string) => call('DELETE', `/api/events/${id}/participants/${pid}`, undefined, token) as Promise<Snapshot>,
  finalize: (id: string, slot: number | null, token: string) => call('POST', `/api/events/${id}/finalize`, { slot }, token) as Promise<Snapshot>,
};
