// Takes the key screens from a deployed site: BASE=https://your-site node e2e/live.mjs
// It creates two sample events there (reachable only through their own links).
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { post } from './server.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = (process.env.BASE || '').replace(/\/$/, '');
if (!base) throw new Error('Set BASE to the address of the deployed site.');
const OUT = process.env.SHOTS || 'shots-live';
mkdirSync(OUT, { recursive: true });

const WEEK = ['2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14', '2027-01-15'];
const TWO = [{ start: 720, end: 810 }, { start: 1080, end: 1170 }];
const days = WEEK.map((date) => ({ date, windows: TWO }));
const slots = []; for (const d of WEEK) for (const w of TWO) for (let m = w.start; m < w.end; m += 30) { const [y, mo, da] = d.split('-').map(Number); slots.push(Date.UTC(y, mo - 1, da, 0, m) / 60000 + 480); }
const PEOPLE = [['Maya Okafor', 'America/Los_Angeles'], ['Jonas Weber', 'America/New_York'], ['Priya Raman', 'America/Chicago'], ['Luis Ortega', 'America/Los_Angeles'], ['Hannah Kim', 'America/Denver'], ['Theo Laurent', 'Europe/London'], ['Amara Diallo', 'America/New_York'], ['Ben Castillo', 'America/Los_Angeles']];
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
async function event() {
  const ev = await post(base, '/api/events', { title: 'Spring potluck planning', organizerName: PEOPLE[0][0], tz: 'America/Los_Angeles', days, slots });
  const pick = (i) => slots.filter((s, k) => (k === 16 ? i < 6 : rnd() < .18 + .5 * Math.abs(Math.sin(k * .7 + 1)) * (i % 3 === 0 ? .6 : 1)));
  await post(base, `/api/events/${ev.id}/participants/${ev.participant.id}`, { slots: pick(0) }, ev.participant.token, 'PUT');
  for (let i = 1; i < 8; i++) await post(base, `/api/events/${ev.id}/participants`, i === 7 ? { name: PEOPLE[i][0], tz: PEOPLE[i][1], placeholder: true } : { name: PEOPLE[i][0], tz: PEOPLE[i][1], slots: pick(i) }, i === 7 ? ev.adminToken : undefined);
  return ev;
}
const main = await event(), fin = await event();
await post(base, `/api/events/${fin.id}/finalize`, { slot: slots[16] }, fin.adminToken);
const org = (ev) => ['ev:' + ev.id, { pid: ev.participant.id, token: ev.participant.token, admin: ev.adminToken, tz: 'America/Los_Angeles' }];
const draft = { step: 1, title: 'Spring potluck planning', name: 'Maya Okafor', tz: 'America/Los_Angeles', dates: WEEK, windows: TWO, perDay: false, dayWins: {}, month: '2027-01' };

const browser = await chromium.launch();
let n = 0;
for (const w of [375, 768, 1440]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: w < 500 ? 760 : w < 1000 ? 1024 : 900 }, deviceScaleFactor: 2, timezoneId: 'America/Los_Angeles', hasTouch: w < 500, isMobile: w < 500, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const shot = async (name, path, { identity, session } = {}) => {
    await page.goto(base + '/api/health');
    await page.evaluate(([i, s]) => { localStorage.clear(); sessionStorage.clear(); if (i) localStorage.setItem(i[0], JSON.stringify(i[1])); if (s) sessionStorage.setItem('draft', JSON.stringify(s)); }, [identity, session]);
    await page.goto(base + path);
    await page.locator('h1').first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    const full = await page.evaluate(() => document.documentElement.scrollHeight), vp = page.viewportSize();
    if (full > vp.height) { await page.setViewportSize({ width: w, height: full }); await page.waitForTimeout(200); }
    await page.screenshot({ path: `${OUT}/${name}-${w}.png`, fullPage: true }); n++;
    await page.setViewportSize(vp);
  };
  await shot('1-home', '/');
  await shot('2-choose-times', '/new', { session: draft });
  await shot('3-my-availability', `/e/${main.id}`);
  await shot('4-everyones-availability', `/e/${main.id}?view=everyone`, { identity: org(main) });
  await shot('5-people-and-time-zones', `/e/${main.id}?view=people`, { identity: org(main) });
  await shot('6-finalized', `/e/${fin.id}`, { identity: org(fin) });
  await ctx.close();
}
await browser.close();
console.log(`${n} screenshots in ${OUT}/ from ${base}`);
