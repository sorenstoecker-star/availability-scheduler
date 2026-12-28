// End-to-end check: organizer creates an event, a new visitor opens the link and saves, organizer finalizes.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { startServer } from './server.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

// Set BASE to check a deployed site, for example BASE=https://example.up.railway.app
const { base, stop } = process.env.BASE ? { base: process.env.BASE.replace(/\/$/, ''), stop: async () => {} } : await startServer();
const browser = await chromium.launch();
const errors = [];
const watch = (page) => { page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); }); };
try {
  // 1. Organizer on a desktop
  const org = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'America/Los_Angeles' });
  const p = await org.newPage(); watch(p);
  await p.goto(base + '/');
  await p.getByRole('link', { name: 'Create an event' }).click();
  await p.getByRole('button', { name: 'Next: choose times' }).click();
  await p.getByText('Give the event a name').waitFor();           // error says what to fix
  await p.getByLabel('Event name').fill('Spring potluck planning');
  await p.getByLabel('Your name').fill('Maya Okafor');
  await p.getByRole('button', { name: 'Next: choose times' }).click();
  await p.getByRole('button', { name: 'Back', exact: true }).first().click();
  assert.equal(await p.getByLabel('Event name').inputValue(), 'Spring potluck planning', 'entries kept when going back');
  await p.getByRole('button', { name: 'Next: choose times' }).click();
  await p.getByRole('button', { name: 'Next month' }).click();
  for (const n of [11, 12, 13]) await p.locator('.cal button', { hasText: new RegExp(`^${n}$`) }).click();
  await p.getByLabel('From').selectOption('720');
  await p.getByLabel('To', { exact: true }).selectOption('810');
  await p.getByRole('button', { name: 'Add another time range' }).click();
  await p.getByLabel('From').nth(1).selectOption('1080');
  await p.getByLabel('To', { exact: true }).nth(1).selectOption('1170');
  await p.getByText('3 days, 2 time ranges a day: 18 times of 30 minutes in total.').waitFor();
  await p.getByRole('button', { name: 'Create event and get the link' }).click();
  const link = await p.getByLabel('Link to share').inputValue();
  assert.match(link, /\/e\/[a-z0-9]+$/);
  await p.getByRole('link', { name: 'Add my availability' }).click();
  await p.getByRole('heading', { name: 'Spring potluck planning' }).waitFor();
  const slots = p.locator('.slot.mine');
  assert.equal(await slots.count(), 18);
  // drag across three slots with the mouse
  const a = await slots.nth(0).boundingBox(), b = await slots.nth(6).boundingBox();
  await p.mouse.move(a.x + 10, a.y + 10); await p.mouse.down(); await p.mouse.move(b.x + 10, b.y + 10, { steps: 8 }); await p.mouse.up();
  await p.getByText('3 times selected').waitFor();
  // keyboard: focus a slot, arrow, space
  await slots.nth(10).focus(); await p.keyboard.press('ArrowDown'); await p.keyboard.press('Space');
  await p.getByText('4 times selected').waitFor();
  await p.locator('#save-status', { hasText: 'Not saved yet' }).waitFor();
  await p.getByRole('button', { name: 'Save my availability' }).click();
  await p.getByText('Saved. Here\'s how everyone lines up.').waitFor();
  await p.getByText('Your availability is saved').waitFor();
  assert.match(p.url(), /view=everyone/);

  // 2. A brand-new visitor on a phone, in another time zone. Timed from opening the link to saved.
  const phone = await browser.newContext({ ...devices['iPhone 13'], timezoneId: 'America/New_York' });
  const v = await phone.newPage(); watch(v);
  const t0 = Date.now();
  await v.goto(link);
  await v.getByRole('heading', { name: 'Spring potluck planning' }).waitFor();
  assert.equal(await v.locator('#view-tz').inputValue(), 'America/New_York', 'visitor sees their own zone');
  await v.getByText('3:00–3:30 PM').first().waitFor();       // 12:00 PT shown as 3:00 PM ET
  await v.getByRole('button', { name: 'Save my availability' }).tap();
  await v.getByText('Add your name so people know').waitFor();
  await v.getByLabel('Your name').fill('Jonas Weber');
  const vs = v.locator('.slot.mine');
  await vs.nth(0).tap(); await vs.nth(1).tap();
  // press and hold, then drag, selects several
  await vs.nth(4).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const h1 = await vs.nth(3).boundingBox(), h2 = await vs.nth(5).boundingBox();
  const cdp = await phone.newCDPSession(v);
  const pt = (x, y) => [{ x, y, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(h1.x + 40, h1.y + 20) });
  await v.waitForTimeout(350);
  for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(h1.x + 40, h1.y + 20 + ((h2.y - h1.y) * i) / 6) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await v.getByText('5 times selected').waitFor();
  // a plain swipe scrolls and selects nothing
  const y0 = await v.evaluate(() => scrollY);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(h1.x + 40, h1.y + 20) });
  for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(h1.x + 40, h1.y + 20 + i * 15) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await v.waitForTimeout(400);
  await v.getByText('5 times selected').waitFor();
  const y1 = await v.evaluate(() => scrollY);
  assert.ok(y0 > 0 && y1 < y0, `a plain swipe on the grid scrolls the page (${y0} -> ${y1})`);
  assert.equal(await v.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no sideways page scroll');
  await v.waitForTimeout(700); // let the swipe's momentum scroll settle; a tap during it only stops the scroll
  await v.getByRole('button', { name: 'Save my availability' }).tap();
  await v.getByText('Saved. Here\'s how everyone lines up.').waitFor();
  const robotMs = Date.now() - t0;
  await v.getByText('2 of 2 people have responded').first().waitFor();
  await v.getByRole('button', { name: 'Change my availability' }).waitFor();

  // 3. Organizer sees the new person without reloading, manages zones, finalizes
  await p.getByText('2 of 2 people have responded').waitFor({ timeout: 9000 });
  await p.getByRole('button', { name: 'People and time zones' }).click();
  await p.getByLabel('Jonas Weber', { exact: true }).selectOption('America/Chicago');
  await p.getByText('Time zone saved for Jonas Weber.').waitFor();
  await p.getByLabel('Name', { exact: true }).fill('Priya Raman');
  await p.getByLabel('Their time zone').selectOption('Asia/Tokyo');
  await p.getByRole('button', { name: 'Add person' }).click();
  await p.getByText('Priya Raman was added').waitFor();
  await p.getByRole('button', { name: 'Back to everyone\'s availability' }).last().click();
  await p.getByText('2 of 3 people have responded').waitFor();
  await p.locator('.slot.best').click();
  await p.getByRole('region', { name: 'Who can make the selected time' }).getByText('No response yet · 1').waitFor();
  await p.getByRole('heading', { name: 'Waiting on 1 of 3' }).waitFor();          // who hasn't responded, for the whole event
  await p.locator('#responses').getByText('Priya Raman').waitFor();
  await p.locator('#finalize').click();
  await p.getByText('It\'s set').waitFor();
  assert.equal(await p.locator('#party').count(), 1, 'celebration plays');
  await p.waitForTimeout(1800);
  await p.reload(); await p.getByText('It\'s set').waitFor(); await p.waitForTimeout(300);
  assert.equal(await p.locator('#party').count(), 0, 'celebration plays only once');
  await v.getByText('It\'s set').waitFor({ timeout: 9000 });     // visitor sees the final time too

  // 4. Not found
  await p.goto(base + '/e/nope12');
  await p.getByRole('heading', { name: 'We can\'t find this event' }).waitFor();

  assert.deepEqual(errors.filter((e) => !/404/.test(e)), [], 'no browser errors');
  console.log(`PASS  full flow. Link to saved (automated, phone): ${(robotMs / 1000).toFixed(1)}s.`);
} catch (e) { if (process.env.DEBUG_SHOT) for (const c of browser.contexts()) for (const [i, pg] of c.pages().entries()) await pg.screenshot({ path: `${process.env.DEBUG_SHOT}-${browser.contexts().indexOf(c)}${i}.png` }).catch(() => {}); console.error('FAIL', e); process.exitCode = 1; } finally { await browser.close(); await stop(); }
