// Seeds sample events and takes a screenshot of every screen and state at 375, 768 and 1440 px wide.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { startServer, post } from './server.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const OUT = process.env.SHOTS || 'shots';
const SCALE = +(process.env.SCALE || 1);
mkdirSync(OUT, { recursive: true });
const { base, stop } = await startServer();

const zoned = (date, min, off) => Date.UTC(...date.split('-').map((x, i) => (i === 1 ? +x - 1 : +x)), 0, min) / 60000 - off; // off = minutes ahead of UTC
function make(dates, windows, off = -480) {
  const days = dates.map((date) => ({ date, windows }));
  const slots = []; for (const d of days) for (const w of d.windows) for (let m = w.start; m < w.end; m += 30) slots.push(zoned(d.date, m, off));
  return { days, slots };
}
const WEEK = ['2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14', '2027-01-15'];
const TWO = [{ start: 720, end: 810 }, { start: 1080, end: 1170 }];
const PEOPLE = [['Maya Okafor', 'America/Los_Angeles'], ['Jonas Weber', 'America/New_York'], ['Priya Raman', 'America/Chicago'], ['Luis Ortega', 'America/Los_Angeles'], ['Hannah Kim', 'America/Denver'], ['Theo Laurent', 'Europe/London'], ['Amara Diallo', 'America/New_York'], ['Ben Castillo', 'America/Los_Angeles']];
const LONG = ['Dr. Maximiliana Konstantinopoulos-Featherstonehaugh', 'Wolfeschlegelsteinhausenbergerdorff Jr.', 'Anne-Sophie de la Fontaine-Montmorency'];
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

async function event(title, n, { dates = WEEK, windows = TWO, names = PEOPLE.map((p) => p[0]), silent = 1, bestAt = 16 } = {}) {
  const { days, slots } = make(dates, windows);
  const ev = await post(base, '/api/events', { title, organizerName: names[0], tz: 'America/Los_Angeles', days, slots });
  const pick = (i) => slots.filter((s, k) => k === bestAt % slots.length ? i < Math.ceil(n * .75) : rnd() < .18 + .5 * Math.abs(Math.sin(k * .7 + 1)) * (i % 3 === 0 ? .6 : 1));
  if (n > silent) await post(base, `/api/events/${ev.id}/participants/${ev.participant.id}`, { slots: pick(0) }, ev.participant.token, 'PUT');
  for (let i = 1; i < n; i++) {
    const name = names[i] || `${['Sam', 'Alex', 'Noor', 'Kai', 'Ines', 'Omar', 'Lena', 'Tariq', 'Yuki', 'Zoe'][i % 10]} ${['Hart', 'Bell', 'Chen', 'Mori', 'Silva', 'Novak', 'Reyes'][i % 7]} ${i}`;
    const tz = PEOPLE[i % 8][1];
    if (i >= n - silent) await post(base, `/api/events/${ev.id}/participants`, { name, tz, placeholder: true }, ev.adminToken);
    else await post(base, `/api/events/${ev.id}/participants`, { name, tz, slots: pick(i) });
  }
  return ev;
}
const many = Array.from({ length: 14 }, (_, i) => `2027-02-${String(i + 1).padStart(2, '0')}`);
const E = {
  main: await event('Spring potluck planning', 8),
  solo: await event('Quick sync with the board', 1, { silent: 1 }),
  one: await event('Coffee with new members', 1, { silent: 0 }),
  crowd: await event('All-hands planning session for the spring volunteer weekend', 25, { names: [PEOPLE[0][0], ...LONG], silent: 3 }),
  big: await event('Two-week offsite', 8, { dates: many, windows: [{ start: 480, end: 1200 }], bestAt: 200 }),
  final: await event('Spring potluck planning', 8),
};
const fin = await (await fetch(`${base}/api/events/${E.final.id}`)).json();
const counts = new Map(); for (const p of fin.participants) for (const s of p.slots) counts.set(s, (counts.get(s) || 0) + 1);
const top = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
await post(base, `/api/events/${E.final.id}/finalize`, { slot: top }, E.final.adminToken);

const browser = await chromium.launch();
const draft = (step, extra = {}) => ({ step, title: 'Spring potluck planning', name: 'Maya Okafor', tz: 'America/Los_Angeles', dates: WEEK, windows: TWO, perDay: false, dayWins: {}, month: '2027-01', ...extra });
const widths = (process.env.WIDTHS || '375,768,1440').split(',').map(Number);
const only = process.env.ONLY;
let n = 0;
for (const w of widths) {
  const ctx = await browser.newContext({ viewport: { width: w, height: w < 500 ? 760 : w < 1000 ? 1024 : 900 }, deviceScaleFactor: SCALE, timezoneId: 'America/Los_Angeles', hasTouch: w < 500, isMobile: w < 500, reducedMotion: 'reduce' });
  await ctx.addInitScript(() => { const fixed = new Date('2027-01-04T10:00:00-08:00').getTime(), N = Date.now; const d0 = N(); Date.now = () => fixed + (N() - d0); const D = Date; globalThis.Date = class extends D { constructor(...a) { a.length ? super(...a) : super(Date.now()); } static now() { return fixed + (N() - d0); } }; });
  const page = await ctx.newPage();
  const asOrg = (ev) => ({ pid: ev.participant.id, token: ev.participant.token, admin: ev.adminToken, tz: 'America/Los_Angeles' });
  async function shot(name, path, { identity, session, before, wait } = {}) {
    if (only && !name.includes(only)) return;
    await page.goto(base + '/api/health');
    await page.evaluate(([i, s]) => { localStorage.clear(); sessionStorage.clear(); if (i) localStorage.setItem(i[0], JSON.stringify(i[1])); if (s) sessionStorage.setItem('draft', JSON.stringify(s)); }, [identity, session]);
    await page.goto(base + path);
    if (wait !== false) await page.locator(wait || 'h1').first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    if (before) await before(page);
    await page.waitForTimeout(350);
    const full = await page.evaluate(() => document.documentElement.scrollHeight);
    const vp = page.viewportSize();
    if (full > vp.height) { await page.setViewportSize({ width: w, height: full }); await page.waitForTimeout(150); }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (overflow > 0) console.log(`  ! ${name} @${w}: page is ${overflow}px wider than the screen`);
    await page.screenshot({ path: `${OUT}/${name}-${w}.png`, fullPage: true }); n++;
    await page.setViewportSize(vp);
  }
  const id = (ev) => ['ev:' + ev.id, asOrg(ev)];
  await shot('01-home', '/');
  await shot('02-create-1-name', '/new');
  await shot('03-create-1-error', '/new', { before: (p) => p.locator('.btn.primary').click() });
  await shot('04-create-2-times', '/new', { session: draft(1) });
  await shot('05-create-2-per-day', '/new', { session: draft(1, { dates: WEEK.slice(0, 2), perDay: true }) });
  await shot('06-create-3-share', '/new', { session: draft(2, { created: { id: E.main.id } }) });
  await shot('07-mine-new-visitor', `/e/${E.main.id}`);
  await shot('08-mine-editing', `/e/${E.main.id}?view=mine`, { identity: id(E.main), before: async (p) => { await p.locator('.slot.mine').nth(1).click(); } });
  await shot('09-mine-save-error', `/e/${E.main.id}`, { before: async (p) => { await p.route('**/participants', (r) => r.abort()); await p.getByLabel('Your name').fill('Sam Hart'); await p.locator('.slot.mine').first().click(); await p.locator('#save').click(); await p.locator('#save-err').waitFor(); await p.unroute('**/participants'); } });
  const fresh = await event('Spring potluck planning', 8);
  await shot('10-saved-everyone', `/e/${fresh.id}`, { before: async (p) => { await p.getByLabel('Your name').fill('Sam Hart'); for (const k of [0, 1, 4]) await p.locator('.slot.mine').nth(k).click(); await p.locator('#save').click(); await p.locator('.banner.ok').waitFor(); } });
  await shot('11-everyone-8-organizer', `/e/${E.final.id}x`.replace(E.final.id + 'x', E.main.id) + '?view=everyone', { identity: id(E.main) });
  await shot('12-everyone-1-person', `/e/${E.one.id}?view=everyone`, { identity: id(E.one) });
  await shot('13-everyone-empty', `/e/${E.solo.id}?view=everyone`, { identity: id(E.solo) });
  await shot('14-everyone-25-long-names', `/e/${E.crowd.id}?view=everyone`, { identity: id(E.crowd) });
  await shot('15-mine-many-slots', `/e/${E.big.id}?view=mine`, { identity: id(E.big) });
  await shot('16-everyone-many-slots', `/e/${E.big.id}?view=everyone`, { identity: id(E.big) });
  await shot('17-people-time-zones', `/e/${E.main.id}?view=people`, { identity: id(E.main) });
  await shot('18-people-25-long-names', `/e/${E.crowd.id}?view=people`, { identity: id(E.crowd) });
  await shot('19-finalized', `/e/${E.final.id}`, { identity: id(E.final) });
  await shot('20-not-found', '/e/nope12');
  await page.route('**/api/events/*', async (r) => { await new Promise((x) => setTimeout(x, 2500)); r.continue().catch(() => {}); });
  await shot('21-loading', `/e/${E.main.id}`, { wait: '[aria-busy]' });
  await page.unroute('**/api/events/*');
  await shot('22-load-error', `/e/${E.main.id}`, { wait: false, before: async (p) => { await p.route('**/api/events/*', (r) => r.abort()); await p.reload(); await p.getByText("This event didn't load").waitFor(); await p.unroute('**/api/events/*'); } });
  await ctx.close();
}
console.log(`${n} screenshots in ${OUT}/`);
await browser.close(); await stop();
