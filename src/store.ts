// What this browser remembers. Everything is optional: the app works with storage blocked.
export type Identity = { pid?: string; token?: string; admin?: string; tz?: string; title?: string; seen?: number; final?: boolean };
const read = (k: string) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const write = (k: string, v: any) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };
export const getIdentity = (id: string): Identity => read('ev:' + id) || {};
export const setIdentity = (id: string, v: Identity) => write('ev:' + id, v);
/** Events this browser has created or opened, newest first, for the list on the home screen. */
export function myEvents() {
  const out: { id: string; v: Identity }[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i) || ''; if (k.startsWith('ev:')) { const v = read(k); if (v && v.title) out.push({ id: k.slice(3), v }); } }
  } catch { /* storage blocked */ }
  return out.sort((a, b) => (b.v.seen || 0) - (a.v.seen || 0));
}
export const forgetEvent = (id: string) => { try { localStorage.removeItem('ev:' + id); } catch { /* ignore */ } };
export const celebrated = (id: string, slot: number) => read(`party:${id}`) === slot;
export const markCelebrated = (id: string, slot: number) => write(`party:${id}`, slot);
export const getDraft = () => { try { return JSON.parse(sessionStorage.getItem('draft') || 'null'); } catch { return null; } };
export const setDraft = (v: any) => { try { v ? sessionStorage.setItem('draft', JSON.stringify(v)) : sessionStorage.removeItem('draft'); } catch { /* ignore */ } };
