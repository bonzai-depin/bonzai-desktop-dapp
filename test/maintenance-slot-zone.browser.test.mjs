// Review 34, item 4. A visit is kept on the contract's clock: 09:00 in Fort-de-France wherever the owner reads the
// brief. The slot field showed and read the device's clock, so an owner in Auckland or St. John's saw another hour,
// and a time they typed was booked hours away from what they meant. The brief and its card now show the contract's
// clock, name the zone when the device reads another, and send the instant of that clock.
import test from 'node:test';
// Loaded at the top: BONZAI_UI_URL is then read without a trailing slash.
import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { clockAt, instantAt, dateIn, clockWords } from '../src/shared/proposalDay.js';
import { placesOf, literal, watchZoneIds, zoneIdsSaid, nextSkipped } from './helpers/zone-place.mjs';
import { waitForFonts } from './helpers/fonts-loaded.mjs';
const url = process.env.BONZAI_UI_URL, shots = process.env.BONZAI_SHOTS_DIR;
const DAY = 86400000, ZONE = 'America/Martinique';
// 09:00 in Fort-de-France (UTC−4, no summer time), four days from now.
const SLOT = Math.floor(Date.now() / DAY) * DAY + 4 * DAY + 13 * 3600000;

async function open(browser, timezoneId, { theme = 'dark', width = 1440, zone = ZONE, at = SLOT, locale = 'fr' } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 1000 }, timezoneId, locale: 'fr-FR' });
  const page = await context.newPage(), errors = [];
  // No screen of this file says a zone the way a program does: each test's `errors` would hold it (review 65).
  await watchZoneIds(page, errors);
  page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:var(--bz-space-6);background:var(--bz-canvas);color:var(--bz-fg);font-family:var(--bz-font-body)}</style></head><body><div id="app"></div></body></html>`);
  await page.evaluate(async ({ at, zone, locale }) => {
    const source = await fetch('/src/components/company/CompanyMaintenanceBrief.vue').then((r) => r.text());
    const { createApp, h } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
    const { default: Brief } = await import('/src/components/company/CompanyMaintenanceBrief.vue');
    const { i18n, createI18nPlugin } = await import(source.match(/from ["']([^"']*\/src\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
    i18n.setLocale(locale);
    const now = Date.now(), calls = (window.__calls = []);
    const slot = { type: 'action', id: 's1', kind: 'slot', workOrderId: 'wo-3', label: 'OI_000100006 · Chaudière', scheduledAt: at, deadline: at + 2 * 86400000, draft: null, load: 2, timeZone: zone };
    const api = new Proxy({
      brief: async () => ({ generatedAt: now, since: now - 86400000, seenAt: null, empty: false, sections: { arrived: [], done: [], unplaced: [], watch: [], decide: [{ code: 'actions_proposed', count: 1, params: { kind: 'slot' }, refs: [slot] }] } }),
      actions: async (...args) => { calls.push(args.slice(1)); return { kind: 'slot', result: { scheduledAt: args[2].scheduledAt ?? at } }; },
      onChanged: () => () => {},
    }, { get: (target, name) => target[name] ?? (async () => ({})) });
    window.electronAPI = { db: { gmao: api } };
    createApp({ render: () => h(Brief, { companyId: 'maintenance', roles: ['CEO', 'Dispatcher'] }) }).use(createI18nPlugin()).mount('#app');
  }, { at, zone, locale });
  const head = page.locator('.brief-section--decide .brief-line__head').first();
  await head.waitFor();
  if (await head.getAttribute('aria-expanded') !== 'true') await head.click();
  await page.locator('.approval-card').waitFor();
  // The card is measured once its fonts are in: until the icon font arrives an icon is its name written out, wider
  // than the card, and on a busy machine the fonts arrive after the view.
  await waitForFonts(page);
  return { page, errors, context };
}

for (const device of ['Pacific/Auckland', 'America/St_Johns'])
  test(`an owner in ${device} reads and books a visit on the contract's clock`, { skip: !url, timeout: 120000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
    try {
      const { page, errors } = await open(browser, device);
      assert.equal(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone), device, 'the device reads another zone');
      const line = page.locator('.brief-action'), card = page.locator('.approval-card'), field = card.locator('input[type=datetime-local]');
      // Shown: 09:00, the hour kept on site, named with its zone, in the line, on the card and in the field.
      assert.equal(clockAt(SLOT, ZONE).slice(11), '09:00');
      assert.equal(await field.inputValue(), clockAt(SLOT, ZONE));
      // The zone is named as the site's place, in the owner's language, never by its identifier (review 64, D1).
      const place = (await placesOf(page))[ZONE], beside = literal(` (${place})`);
      assert.equal((await card.locator('label.brief-field').first().textContent()).trim(), `Créneau proposé (${place})`);
      assert.match(await line.locator('small').first().textContent(), new RegExp(`Proposé : .* 09:00${beside}`));
      assert.match(await card.textContent(), new RegExp(`09:00${beside}`));
      assert.deepEqual(await zoneIdsSaid(page), [], 'no zone is said by its identifier');
      if (shots) {
        mkdirSync(shots, { recursive: true });
        await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
        await waitForFonts(page); await page.locator('.brief-line').first().screenshot({ path: `${shots}/maintenance-slot-zone-${device.split('/')[1]}-dark-1440.png` });
      }
      // Typed: the next day at 10:30, read on the contract's clock, whatever the device's.
      const typed = `${clockAt(SLOT + DAY, ZONE).slice(0, 10)}T10:30`;
      await field.fill(typed);
      await card.getByText(new RegExp(`10:30${beside}`)).first().waitFor();
      // A slot is booked under the owner's name, as every decision of this brief is.
      await card.getByLabel('Votre nom').fill('Camille');
      await card.getByRole('button', { name: 'Autoriser une fois', exact: true }).click();
      await page.waitForFunction(() => window.__calls.length === 1);
      const sent = await page.evaluate(() => window.__calls[0][1].scheduledAt);
      assert.equal(sent, SLOT + DAY + 90 * 60000, '10:30 in Fort-de-France is 14:30 UTC');
      assert.equal(sent, instantAt(typed, ZONE));
      await page.getByText(new RegExp(`Créneau retenu : .* 10:30${beside}\\.`)).waitFor();
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });

// Review 64, D1. The zone is said in the app's language, which is the owner's choice, not the browser's: an owner who
// reads the app in English on a French system reads "Atlantic Time", beside the hour and after the field's label.
test("the brief names the contract's zone in the app's language, as a place's time", { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const { page, errors } = await open(browser, 'Pacific/Auckland', { locale: 'en' });
    const place = (await placesOf(page, 'en'))[ZONE], french = (await placesOf(page, 'fr'))[ZONE], card = page.locator('.approval-card');
    assert.notEqual(place, french);
    assert.equal((await card.locator('label.brief-field').first().textContent()).trim().endsWith(` (${place})`), true, 'after the field\'s label');
    // The hour is written as English writes a short time: "9:00 AM", never "09:00 AM" (review 66).
    assert.match(await card.textContent(), new RegExp(`(?<!\\d)9:00\\sAM ${literal(`(${place})`)}`), 'beside the hour');
    // The brief's own sentence, above the card, writes the hour the same way.
    assert.match((await page.locator('.brief-action small').first().textContent()).replace(/\s+/g, ' '), new RegExp(`(?<!\\d)9:00 AM ${literal(`(${place})`)}`), 'and in the line that proposes the slot');
    const shown = await page.locator('#app').innerText();
    // Review 63, D5: one way of writing a slot's hour everywhere on the card and its line. An English card that says
    // "9:00 AM" in one sentence and "09:00 AM" in the next reads as two different hours.
    assert.deepEqual(shown.match(/(?<!\d)0\d:\d{2}\s?[AP]M/g) || [], []);
    assert.equal((shown.match(/(?<!\d)9:00\sAM/g) || []).length >= 2, true, 'the line and the card both say the hour');
    assert.equal(shown.includes(french), false, 'not in the browser\'s language');
    assert.deepEqual(await zoneIdsSaid(page), [], 'and never the identifier');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test("an owner on the contract's own clock reads the hour with no zone beside it", { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    if (shots) mkdirSync(shots, { recursive: true });
    for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
      // Away from the contract in the pictures' first pass, at home in the second: the label fits both ways.
      for (const device of ['Pacific/Auckland', ZONE]) {
        const { page, errors, context } = await open(browser, device, { theme, width });
        const card = page.locator('.approval-card');
        if (device === ZONE) {
          assert.equal((await card.locator('label.brief-field').first().textContent()).trim(), 'Créneau proposé');
          assert.equal(await page.getByText(`(${(await placesOf(page))[ZONE]})`).count(), 0);
          assert.equal(await card.locator('input[type=datetime-local]').inputValue(), clockAt(SLOT, ZONE));
        }
        await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width} ${device}: no horizontal scroll`);
        if (shots) { await waitForFonts(page); await page.locator('.brief-line').first().screenshot({ path: `${shots}/maintenance-slot-zone-${device === ZONE ? 'home' : 'away'}-${theme}-${width}.png` }); }
        assert.deepEqual(errors, []);
        await context.close();
      }
    }
  } finally { await browser.close(); }
});

// Review 37, item 12. On the night Paris's clocks go forward, 02:30 does not exist. A visit typed at that time was
// booked at 03:30 with nothing said: the owner found another hour than the one they typed. The field now shows the
// hour kept as soon as the missing one is typed, the line under it says which hour does not exist that day and what
// the visit is set to, the card states that hour, and that hour is what is booked.
test("a time the contract's clock skips is set to the hour kept, and the owner is told so", { skip: !url, timeout: 180000 }, async () => {
  const PARIS = 'Europe/Paris';
  // The next night Paris's clocks go forward, within the year a visit can be set in.
  const gap = nextSkipped(PARIS);
  assert.ok(gap && gap.kept.endsWith('T03:30'), 'Paris skips 02:30 one night a year');
  const at = instantAt(`${dateIn(Date.now() + 4 * DAY, PARIS)}T09:00`, PARIS);
  const said = `02:30 n’existe pas le ${clockWords(gap.asked, 'fr', { weekday: 'long', day: 'numeric', month: 'long' })} ; créneau réglé sur 03:30.`;
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    // Away from the contract, then on its own clock: the hour that does not exist is the contract's, not the device's.
    for (const device of [ZONE, PARIS, 'Pacific/Auckland']) {
      const { page, errors, context } = await open(browser, device, { zone: PARIS, at });
      const card = page.locator('.approval-card'), field = card.locator('input[type=datetime-local]'), note = card.getByRole('status');
      assert.equal(await field.inputValue(), clockAt(at, PARIS));
      assert.equal(await note.count(), 0, 'nothing is said of a time that exists');
      await field.fill(gap.asked);
      await note.waitFor();
      assert.equal((await note.innerText()).replace(/^\S+\n/, '').trim(), said, device);
      assert.equal(await field.inputValue(), gap.kept, 'the field shows the hour kept');
      await card.getByText(/ 03:30/).first().waitFor();
      assert.equal(await card.getByText(/ 02:30/).count(), 0, 'the card names no hour that does not exist');
      // The hour before the change and the hour kept, typed, are those hours: nothing is said of them.
      for (const clock of [`${gap.asked.slice(0, 11)}01:45`, gap.kept, `${gap.asked.slice(0, 11)}10:00`]) {
        // Typed once more while the field shows the hour kept, the missing hour is set to it again.
        await field.fill(gap.asked); await note.waitFor();
        assert.equal(await field.inputValue(), gap.kept);
        await field.fill(clock);
        await note.waitFor({ state: 'detached' });
        assert.equal(await field.inputValue(), clock);
      }
      // Typed again and allowed: the visit booked is the hour said.
      await field.fill(gap.asked); await note.waitFor();
      await card.getByLabel('Votre nom').fill('Camille');
      await card.getByRole('button', { name: 'Autoriser une fois', exact: true }).click();
      await page.waitForFunction(() => window.__calls.length === 1);
      assert.equal(await page.evaluate(() => window.__calls[0][1].scheduledAt), gap.ms, `${device}: 03:30 in Paris is booked`);
      await page.getByText(/Créneau retenu : .* 03:30/).waitFor();
      assert.deepEqual(errors, []);
      await context.close();
    }
    if (shots) {
      mkdirSync(shots, { recursive: true });
      for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
        const { page, errors, context } = await open(browser, ZONE, { theme, width, zone: PARIS, at });
        const card = page.locator('.approval-card');
        await card.locator('input[type=datetime-local]').fill(gap.asked);
        await card.getByRole('status').waitFor();
        await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
        await waitForFonts(page); await page.locator('.brief-line').first().screenshot({ path: `${shots}/maintenance-slot-skipped-${theme}-${width}.png` });
        assert.deepEqual(errors, []);
        await context.close();
      }
    }
  } finally { await browser.close(); }
});
