// Review 34, item 4. A visit is kept on the contract's clock: 09:00 in Fort-de-France wherever the owner reads the
// brief. The slot field showed and read the device's clock, so an owner in Auckland or St. John's saw another hour,
// and a time they typed was booked hours away from what they meant. The brief and its card now show the contract's
// clock, name the zone when the device reads another, and send the instant of that clock.
import test from 'node:test';
// Loaded at the top: BONZAI_UI_URL is then read without a trailing slash.
import './helpers/local-host.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { clockAt, instantAt } from '../src/shared/proposalDay.js';
const url = process.env.BONZAI_UI_URL, shots = process.env.BONZAI_SHOTS_DIR;
const DAY = 86400000, ZONE = 'America/Martinique';
// 09:00 in Fort-de-France (UTC−4, no summer time), four days from now.
const SLOT = Math.floor(Date.now() / DAY) * DAY + 4 * DAY + 13 * 3600000;

async function open(browser, timezoneId, { theme = 'dark', width = 1440 } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 1000 }, timezoneId, locale: 'fr-FR' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:var(--bz-space-6);background:var(--bz-canvas);color:var(--bz-fg);font-family:var(--bz-font-body)}</style></head><body><div id="app"></div></body></html>`);
  await page.evaluate(async ({ at, zone }) => {
    const source = await fetch('/src/components/company/CompanyMaintenanceBrief.vue').then((r) => r.text());
    const { createApp, h } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
    const { default: Brief } = await import('/src/components/company/CompanyMaintenanceBrief.vue');
    const { i18n, createI18nPlugin } = await import(source.match(/from ["']([^"']*\/src\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
    i18n.setLocale('fr');
    const now = Date.now(), calls = (window.__calls = []);
    const slot = { type: 'action', id: 's1', kind: 'slot', workOrderId: 'wo-3', label: 'OI_000100006 · Chaudière', scheduledAt: at, deadline: at + 2 * 86400000, draft: null, load: 2, timeZone: zone };
    const api = new Proxy({
      brief: async () => ({ generatedAt: now, since: now - 86400000, seenAt: null, empty: false, sections: { arrived: [], done: [], unplaced: [], watch: [], decide: [{ code: 'actions_proposed', count: 1, params: { kind: 'slot' }, refs: [slot] }] } }),
      actions: async (...args) => { calls.push(args.slice(1)); return { kind: 'slot', result: { scheduledAt: args[2].scheduledAt ?? at } }; },
      onChanged: () => () => {},
    }, { get: (target, name) => target[name] ?? (async () => ({})) });
    window.electronAPI = { db: { gmao: api } };
    createApp({ render: () => h(Brief, { companyId: 'maintenance', roles: ['CEO', 'Dispatcher'] }) }).use(createI18nPlugin()).mount('#app');
  }, { at: SLOT, zone: ZONE });
  const head = page.locator('.brief-section--decide .brief-line__head').first();
  await head.waitFor();
  if (await head.getAttribute('aria-expanded') !== 'true') await head.click();
  await page.locator('.approval-card').waitFor();
  return { page, errors, context };
}

for (const device of ['Pacific/Auckland', 'America/St_Johns'])
  test(`an owner in ${device} reads and books a visit on the contract's clock`, { skip: !url, timeout: 120000 }, async () => {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    try {
      const { page, errors } = await open(browser, device);
      assert.equal(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone), device, 'the device reads another zone');
      const line = page.locator('.brief-action'), card = page.locator('.approval-card'), field = card.locator('input[type=datetime-local]');
      // Shown: 09:00, the hour kept on site, named with its zone, in the line, on the card and in the field.
      assert.equal(clockAt(SLOT, ZONE).slice(11), '09:00');
      assert.equal(await field.inputValue(), clockAt(SLOT, ZONE));
      assert.equal((await card.locator('label.brief-field').textContent()).trim(), `Créneau proposé (${ZONE})`);
      assert.match(await line.locator('small').first().textContent(), /Proposé : .* 09:00 \(America\/Martinique\)/);
      assert.match(await card.textContent(), /09:00 \(America\/Martinique\)/);
      if (shots) {
        mkdirSync(shots, { recursive: true });
        await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
        await page.locator('.brief-line').first().screenshot({ path: `${shots}/maintenance-slot-zone-${device.split('/')[1]}-dark-1440.png` });
      }
      // Typed: the next day at 10:30, read on the contract's clock, whatever the device's.
      const typed = `${clockAt(SLOT + DAY, ZONE).slice(0, 10)}T10:30`;
      await field.fill(typed);
      await card.getByText(/10:30 \(America\/Martinique\)/).first().waitFor();
      await card.getByRole('button', { name: 'Autoriser une fois', exact: true }).click();
      await page.waitForFunction(() => window.__calls.length === 1);
      const sent = await page.evaluate(() => window.__calls[0][1].scheduledAt);
      assert.equal(sent, SLOT + DAY + 90 * 60000, '10:30 in Fort-de-France is 14:30 UTC');
      assert.equal(sent, instantAt(typed, ZONE));
      await page.getByText(/Créneau retenu : .* 10:30 \(America\/Martinique\)\./).waitFor();
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });

test("an owner on the contract's own clock reads the hour with no zone beside it", { skip: !url, timeout: 120000 }, async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    if (shots) mkdirSync(shots, { recursive: true });
    for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
      // Away from the contract in the pictures' first pass, at home in the second: the label fits both ways.
      for (const device of ['Pacific/Auckland', ZONE]) {
        const { page, errors, context } = await open(browser, device, { theme, width });
        const card = page.locator('.approval-card');
        if (device === ZONE) {
          assert.equal((await card.locator('label.brief-field').textContent()).trim(), 'Créneau proposé');
          assert.equal(await page.getByText('(America/Martinique)').count(), 0);
          assert.equal(await card.locator('input[type=datetime-local]').inputValue(), clockAt(SLOT, ZONE));
        }
        await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width} ${device}: no horizontal scroll`);
        if (shots) await page.locator('.brief-line').first().screenshot({ path: `${shots}/maintenance-slot-zone-${device === ZONE ? 'home' : 'away'}-${theme}-${width}.png` });
        assert.deepEqual(errors, []);
        await context.close();
      }
    }
  } finally { await browser.close(); }
});
