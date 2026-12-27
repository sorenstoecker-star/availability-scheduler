import Fastify from 'fastify';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ID_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const newId = (n = 8) => Array.from(randomBytes(n), (b) => ID_ALPHABET[b % ID_ALPHABET.length]).join('');
const newToken = () => randomBytes(24).toString('base64url');
const same = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export const LIMITS = { title: 120, name: 80, slots: 1500, people: 200, days: 62 };
export const SLOT_LENGTHS = [15, 30, 45, 60, 90, 120];

class Problem extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}
const bad = (code, message) => new Problem(400, code, message);

function cleanText(v, max, what) {
  if (typeof v !== 'string') throw bad('missing_' + what, `Add ${what === 'title' ? 'an event name' : 'a name'}.`);
  const s = v.replace(/\s+/g, ' ').trim();
  if (!s) throw bad('missing_' + what, `Add ${what === 'title' ? 'an event name' : 'a name'}.`);
  if (s.length > max) throw bad('long_' + what, `Keep the ${what === 'title' ? 'event name' : 'name'} under ${max} characters.`);
  return s;
}
function cleanTz(v) {
  if (typeof v !== 'string' || v.length > 64) throw bad('bad_tz', 'Choose a time zone from the list.');
  try { new Intl.DateTimeFormat('en-US', { timeZone: v }); } catch { throw bad('bad_tz', 'Choose a time zone from the list.'); }
  return v;
}
function cleanSlots(v, allowed) {
  const unreadable = bad('bad_slots', 'The selected times could not be read. Reload the page and try again.');
  if (!Array.isArray(v) || v.length > 20000) throw unreadable;
  const uniq = [...new Set(v)];
  // Answers are trimmed to the times the event offers; an event's own times must all be valid.
  if (allowed) return uniq.filter((n) => allowed.has(n)).sort((x, y) => x - y);
  if (!uniq.every((n) => Number.isInteger(n) && n > 0 && n % 15 === 0)) throw unreadable;
  return uniq.sort((x, y) => x - y);
}
function cleanDays(v) {
  if (!Array.isArray(v) || v.length === 0) throw bad('no_days', 'Choose at least one day.');
  if (v.length > LIMITS.days) throw bad('many_days', `Choose ${LIMITS.days} days or fewer.`);
  return v.map((d) => {
    if (!d || typeof d.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d.date) || !Array.isArray(d.windows) || d.windows.length === 0 || d.windows.length > 12) {
      throw bad('bad_days', 'Each day needs at least one time window.');
    }
    const windows = d.windows.map((w) => {
      const s = w?.start, e = w?.end;
      if (!Number.isInteger(s) || !Number.isInteger(e) || s < 0 || e > 1440 || e <= s || s % 15 || e % 15) {
        throw bad('bad_window', 'Each time window must end after it starts.');
      }
      return { start: s, end: e };
    });
    return { date: d.date, windows };
  });
}

const publicPerson = (p) => ({ id: p.id, name: p.name, tz: p.tz, responded: p.responded, slots: p.slots });
const publicEvent = (e) => ({ id: e.id, title: e.title, organizerName: e.organizer_name, tz: e.tz, days: e.days, slots: e.slots, slotMinutes: e.slot_min, finalSlot: e.final_slot });

export async function buildApp({ db, logger = false, rateLimitMax = 240 } = {}) {
  const app = Fastify({ logger, bodyLimit: 256 * 1024, trustProxy: true });
  await app.register(rateLimit, { max: rateLimitMax, timeWindow: '1 minute', allowList: (req) => !req.url.startsWith('/api/') });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof Problem) return reply.code(err.status).send({ error: err.code, message: err.message });
    if (err.statusCode === 429) return reply.code(429).send({ error: 'slow_down', message: 'Too many requests. Wait a minute, then try again.' });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: 'bad_request', message: 'That request could not be read. Reload the page and try again.' });
    req.log.error(err);
    reply.code(500).send({ error: 'server', message: 'Something went wrong on our side. Try again in a moment.' });
  });

  const getEvent = async (id) => {
    const r = await db.query('SELECT * FROM events WHERE id = $1', [String(id)]);
    if (!r.rows[0]) throw new Problem(404, 'not_found', 'We can\'t find this event. Check the link, or ask the organizer for a new one.');
    return r.rows[0];
  };
  const getPeople = async (id) => (await db.query('SELECT * FROM participants WHERE event_id = $1 ORDER BY position', [id])).rows;
  const snapshot = async (ev) => ({ event: publicEvent(ev), participants: (await getPeople(ev.id)).map(publicPerson) });
  const isAdmin = (req, ev) => same(req.headers['x-token'], ev.admin_token);

  app.get('/api/health', async () => ({ ok: true }));

  app.post('/api/events', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const b = req.body || {};
    const title = cleanText(b.title, LIMITS.title, 'title');
    const organizerName = cleanText(b.organizerName, LIMITS.name, 'name');
    const tz = cleanTz(b.tz);
    const days = cleanDays(b.days);
    const slots = cleanSlots(b.slots);
    if (slots.length === 0) throw bad('no_slots', 'Choose at least one time to offer.');
    if (slots.length > LIMITS.slots) throw bad('many_slots', `That is ${slots.length} times. Offer ${LIMITS.slots} or fewer by choosing fewer days, shorter time ranges, or longer times.`);
    const id = newId(8), adminToken = newToken(), pid = newId(10), token = newToken();
    const slotMinutes = b.slotMinutes === undefined ? 30 : b.slotMinutes;
    if (!SLOT_LENGTHS.includes(slotMinutes)) throw bad('bad_length', 'Choose a length for each time: 15, 30, 45, 60, 90 or 120 minutes.');
    await db.query('INSERT INTO events (id, title, organizer_name, tz, days, slots, admin_token, slot_min) VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8)',
      [id, title, organizerName, tz, JSON.stringify(days), JSON.stringify(slots), adminToken, slotMinutes]);
    await db.query('INSERT INTO participants (id, event_id, name, tz, token) VALUES ($1,$2,$3,$4,$5)', [pid, id, organizerName, tz, token]);
    reply.code(201);
    return { id, adminToken, participant: { id: pid, token } };
  });

  app.get('/api/events/:id', async (req) => snapshot(await getEvent(req.params.id)));

  // Join an event, or (as organizer) add someone who has not responded yet.
  app.post('/api/events/:id/participants', async (req, reply) => {
    const ev = await getEvent(req.params.id);
    const b = req.body || {};
    const name = cleanText(b.name, LIMITS.name, 'name');
    const tz = cleanTz(b.tz);
    const people = await getPeople(ev.id);
    if (isAdmin(req, ev) && b.placeholder === true) {
      if (people.length >= LIMITS.people) throw bad('full', `This event already has ${LIMITS.people} people, which is the most it can hold.`);
      const pid = newId(10);
      await db.query('INSERT INTO participants (id, event_id, name, tz) VALUES ($1,$2,$3,$4)', [pid, ev.id, name, tz]);
      reply.code(201);
      return { id: pid, ...(await snapshot(ev)) };
    }
    const slots = cleanSlots(b.slots ?? [], new Set(ev.slots));
    const token = newToken();
    // Someone the organizer added by name, who has not opened the link yet, takes over that entry.
    const waiting = people.find((p) => !p.token && !p.responded && p.name.toLowerCase() === name.toLowerCase());
    let pid;
    if (waiting) {
      pid = waiting.id;
      await db.query('UPDATE participants SET token=$1, tz=$2, slots=$3::jsonb, responded=true, updated_at=now() WHERE id=$4', [token, tz, JSON.stringify(slots), pid]);
    } else {
      if (people.length >= LIMITS.people) throw bad('full', `This event already has ${LIMITS.people} people, which is the most it can hold.`);
      pid = newId(10);
      await db.query('INSERT INTO participants (id, event_id, name, tz, token, slots, responded) VALUES ($1,$2,$3,$4,$5,$6::jsonb,true)', [pid, ev.id, name, tz, token, JSON.stringify(slots)]);
    }
    reply.code(201);
    return { id: pid, token, ...(await snapshot(ev)) };
  });

  app.put('/api/events/:id/participants/:pid', async (req) => {
    const ev = await getEvent(req.params.id);
    const r = await db.query('SELECT * FROM participants WHERE id=$1 AND event_id=$2', [String(req.params.pid), ev.id]);
    const p = r.rows[0];
    if (!p) throw new Problem(404, 'no_person', 'That person is no longer part of this event. Reload the page.');
    const admin = isAdmin(req, ev);
    if (!admin && !same(req.headers['x-token'], p.token)) {
      throw new Problem(403, 'not_yours', 'This browser can\'t change that person\'s answers. Open the event on the device where they were added.');
    }
    const b = req.body || {};
    const name = b.name === undefined ? p.name : cleanText(b.name, LIMITS.name, 'name');
    const tz = b.tz === undefined ? p.tz : cleanTz(b.tz);
    let slots = p.slots, responded = p.responded;
    if (b.slots !== undefined) { slots = cleanSlots(b.slots, new Set(ev.slots)); responded = true; }
    await db.query('UPDATE participants SET name=$1, tz=$2, slots=$3::jsonb, responded=$4, updated_at=now() WHERE id=$5', [name, tz, JSON.stringify(slots), responded, p.id]);
    return snapshot(ev);
  });

  app.delete('/api/events/:id/participants/:pid', async (req) => {
    const ev = await getEvent(req.params.id);
    if (!isAdmin(req, ev)) throw new Problem(403, 'organizer_only', 'Only the organizer can remove people. Open the event in the browser where it was created.');
    await db.query('DELETE FROM participants WHERE id=$1 AND event_id=$2', [String(req.params.pid), ev.id]);
    return snapshot(ev);
  });

  app.post('/api/events/:id/finalize', async (req) => {
    const ev = await getEvent(req.params.id);
    if (!isAdmin(req, ev)) throw new Problem(403, 'organizer_only', 'Only the organizer can finalize a time. Open the event in the browser where it was created.');
    const slot = req.body?.slot ?? null;
    if (slot !== null && !ev.slots.includes(slot)) throw bad('bad_slot', 'That time is not one of the times offered. Pick a time from the grid.');
    await db.query('UPDATE events SET final_slot=$1 WHERE id=$2', [slot, ev.id]);
    return snapshot({ ...ev, final_slot: slot });
  });

  // Built front end, with every non-API path falling back to the app shell.
  const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
  if (existsSync(dist)) {
    await app.register(fastifyStatic, { root: dist, wildcard: false, maxAge: '1h' });
    app.setNotFoundHandler((req, reply) => {
      if (req.method !== 'GET' || req.url.startsWith('/api/')) return reply.code(404).send({ error: 'not_found', message: 'Not found.' });
      return reply.header('cache-control', 'no-cache').sendFile('index.html', { maxAge: 0 });
    });
  }
  return app;
}
