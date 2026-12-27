import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../server/app.js';
import { createDb } from '../server/db.js';

let app, db;
beforeAll(async () => { db = await createDb(''); app = await buildApp({ db, rateLimitMax: 10000 }); });
afterAll(async () => { await app.close(); await db.close(); });

const call = async (method, url, body, token) => {
  const r = await app.inject({ method, url, payload: body, headers: token ? { 'x-token': token } : {} });
  return { status: r.statusCode, body: r.json() };
};
const base = { title: 'Spring potluck planning', organizerName: 'Maya Okafor', tz: 'America/Los_Angeles',
  days: [{ date: '2027-01-13', windows: [{ start: 720, end: 810 }, { start: 1080, end: 1170 }] }],
  slots: [30000000, 30000030, 30000060, 30000360, 30000390, 30000420] };

describe('events', () => {
  it('creates an event with the organizer as a person who has not responded', async () => {
    const c = await call('POST', '/api/events', base);
    expect(c.status).toBe(201);
    const g = await call('GET', `/api/events/${c.body.id}`);
    expect(g.body.event.title).toBe('Spring potluck planning');
    expect(g.body.event.days[0].windows).toHaveLength(2);
    expect(g.body.participants).toEqual([expect.objectContaining({ name: 'Maya Okafor', responded: false, slots: [] })]);
    expect(JSON.stringify(g.body)).not.toContain(c.body.adminToken);
    expect(JSON.stringify(g.body)).not.toContain(c.body.participant.token);
  });
  it('keeps the chosen length of each time, defaulting to 30 minutes', async () => {
    const d = await call('POST', '/api/events', base);
    expect((await call('GET', `/api/events/${d.body.id}`)).body.event.slotMinutes).toBe(30);
    const c = await call('POST', '/api/events', { ...base, slotMinutes: 90 });
    expect(c.status).toBe(201);
    expect((await call('GET', `/api/events/${c.body.id}`)).body.event.slotMinutes).toBe(90);
    const bad = await call('POST', '/api/events', { ...base, slotMinutes: 20 });
    expect(bad.status).toBe(400);
    expect(bad.body.message).toMatch(/length/);
  });
  it('explains what is wrong with a bad event', async () => {
    expect((await call('POST', '/api/events', { ...base, title: '  ' })).body.message).toMatch(/event name/);
    expect((await call('POST', '/api/events', { ...base, slots: [] })).body.message).toMatch(/at least one time/);
    expect((await call('POST', '/api/events', { ...base, tz: 'Mars/Olympus' })).body.message).toMatch(/time zone/);
    expect((await call('POST', '/api/events', { ...base, days: [{ date: '2027-01-13', windows: [{ start: 600, end: 600 }] }] })).status).toBe(400);
  });
  it('returns a helpful 404 for an unknown event', async () => {
    const g = await call('GET', '/api/events/nope');
    expect(g.status).toBe(404);
    expect(g.body.message).toMatch(/can't find this event/);
  });
});

describe('people', () => {
  it('lets a visitor join, save, and edit only their own answers', async () => {
    const c = await call('POST', '/api/events', base);
    const id = c.body.id;
    const j = await call('POST', `/api/events/${id}/participants`, { name: 'Jonas Weber', tz: 'America/New_York', slots: [30000000, 30000030, 999] });
    expect(j.status).toBe(201);
    expect(j.body.participants[1]).toMatchObject({ name: 'Jonas Weber', responded: true, slots: [30000000, 30000030] });
    const denied = await call('PUT', `/api/events/${id}/participants/${j.body.id}`, { slots: [] }, 'wrong');
    expect(denied.status).toBe(403);
    const ok = await call('PUT', `/api/events/${id}/participants/${j.body.id}`, { slots: [30000360], tz: 'Europe/London' }, j.body.token);
    expect(ok.body.participants[1]).toMatchObject({ slots: [30000360], tz: 'Europe/London' });
  });
  it('lets the organizer add people, set their time zones, and have them claim the entry by name', async () => {
    const c = await call('POST', '/api/events', base);
    const id = c.body.id, admin = c.body.adminToken;
    const add = await call('POST', `/api/events/${id}/participants`, { name: 'Theo Laurent', tz: 'Europe/London', placeholder: true }, admin);
    expect(add.body.participants[1]).toMatchObject({ name: 'Theo Laurent', responded: false });
    const tz = await call('PUT', `/api/events/${id}/participants/${add.body.id}`, { tz: 'Europe/Paris' }, admin);
    expect(tz.body.participants[1].tz).toBe('Europe/Paris');
    expect(tz.body.participants[1].responded).toBe(false);
    const claim = await call('POST', `/api/events/${id}/participants`, { name: 'theo laurent', tz: 'Europe/London', slots: [30000000] });
    expect(claim.body.id).toBe(add.body.id);
    expect(claim.body.participants).toHaveLength(2);
    const del = await call('DELETE', `/api/events/${id}/participants/${add.body.id}`, undefined, 'nope');
    expect(del.status).toBe(403);
  });
});

describe('finalizing', () => {
  it('is organizer only and must be an offered time', async () => {
    const c = await call('POST', '/api/events', base);
    const id = c.body.id;
    expect((await call('POST', `/api/events/${id}/finalize`, { slot: 30000390 })).status).toBe(403);
    expect((await call('POST', `/api/events/${id}/finalize`, { slot: 123 }, c.body.adminToken)).status).toBe(400);
    const f = await call('POST', `/api/events/${id}/finalize`, { slot: 30000390 }, c.body.adminToken);
    expect(f.body.event.finalSlot).toBe(30000390);
    const u = await call('POST', `/api/events/${id}/finalize`, { slot: null }, c.body.adminToken);
    expect(u.body.event.finalSlot).toBe(null);
  });
});
