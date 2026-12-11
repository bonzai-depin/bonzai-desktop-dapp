// A day the owner types in the maintenance settings is a calendar day (review 64): the next visit of a maintenance
// plan, the day a permit or a certificate is valid until. It is kept as that day, and said and read back as that day
// on every device.
//
// The settings read it back through the device's clock. West of UTC (Fort-de-France is four hours behind) the list
// showed the day before, the form opened on the day before, and saving the form without touching it wrote the day
// before: a plan due on 15 March moved a day earlier each time it was opened. Fixture data only.
import test from 'node:test';
import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { waitForFonts } from './helpers/fonts-loaded.mjs';
const url = process.env.BONZAI_UI_URL, shots = process.env.BONZAI_SHOTS_DIR;
// West of UTC, far east of it, and on it.
const DEVICES = ['America/Martinique', 'Pacific/Auckland', 'UTC'];
const SHELL = (theme) => `<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:var(--bz-space-6);background:var(--bz-canvas);color:var(--bz-fg);font-family:var(--bz-font-body)}</style></head><body><div id="app"></div></body></html>`;

async function settings(browser, timezoneId, view, { theme = 'dark', width = 1440, locale = 'fr' } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 1000 }, timezoneId, locale: locale === 'fr' ? 'fr-FR' : 'en-GB' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(SHELL(theme));
  assert.equal(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone), timezoneId, 'the device reads its own zone');
  await page.evaluate(async ({ view, locale }) => {
    const source = await fetch('/src/components/company/CompanyGmaoSettings.vue').then((r) => r.text());
    const { createApp, h, reactive } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
    const { default: View } = await import('/src/components/company/CompanyGmaoSettings.vue');
    const { i18n, createI18nPlugin } = await import(source.match(/from ["']([^"']*\/src\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
    i18n.setLocale(locale);
    const calls = (window.__calls = []);
    // The days as main keeps them: 15 March 2027 and 30 June 2027.
    const data = reactive({ timeZone: 'America/Martinique', contract: { companyId: 'maintenance' }, sites: [{ id: 's1', name: 'Siège · Fort-de-France', active: true }], assets: [],
      plans: [{ id: 'p1', name: 'Entretien annuel CTA', technicalSection: 'ST1', equipmentType: 'CTA', periodicityMonths: 12, nextDueAt: Date.UTC(2027, 2, 15), checklist: ['Filtres'], evidenceRequirements: [], active: true }],
      compliance: [{ id: 'c1', subjectName: 'Attestation de capacité', recordType: 'CPR', siteId: null, status: 'valid', notes: 'Attestation 2025-118', validUntil: Date.UTC(2027, 5, 30) }],
      onCall: [], rates: [], suppliers: [], subcontractors: [] });
    const store = new Proxy({ state: { activeId: 'maintenance' } }, { get: (target, name) => target[name] ?? (typeof name === 'string' ? async (input) => { calls.push({ action: name, input }); return {}; } : undefined) });
    createApp({ render: () => h(View, { gmao: data, store, initialView: view }) }).use(createI18nPlugin()).mount('#app');
  }, { view, locale });
  await page.locator('.settings-row').first().waitFor();
  return { page, errors, context };
}
// What the record on file leaves unfilled in its form: nothing, or the form would not be sent at all.
const unfilled = (page) => page.locator('dialog[open] form :invalid').evaluateAll((all) => all.map((e) => (e.closest('label')?.textContent || e.outerHTML).trim().slice(0, 60)));
const saved = (page) => page.evaluate(() => window.__calls.filter((c) => /save/i.test(c.action)).map((c) => c.input));

for (const device of DEVICES)
  test(`a plan's next visit is the day the owner typed, shown, reopened and saved from a device in ${device}`, { skip: !url, timeout: 120000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
    try {
      const { page, errors } = await settings(browser, device, 'plans');
      const row = page.locator('.settings-row');
      // The list says the day.
      assert.equal((await row.locator('.settings-row-value').textContent()).trim(), '15/03/2027');
      // Opened, the field holds that day; saved untouched, the same day is sent.
      await row.click();
      const dialog = page.locator('dialog[open]');
      assert.equal(await dialog.getByLabel('Prochaine visite', { exact: true }).inputValue(), '2027-03-15');
      assert.deepEqual(await unfilled(page), []);
      await dialog.getByRole('button', { name: 'Enregistrer', exact: true }).click();
      await page.waitForFunction(() => window.__calls.some((c) => /save/i.test(c.action)));
      assert.equal((await saved(page)).at(-1).nextDueAt, Date.UTC(2027, 2, 15), 'opening and saving a plan leaves its day where it was');
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });

test('a day a document is valid until is reopened and saved as that day, from Fort-de-France', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const { page, errors } = await settings(browser, 'America/Martinique', 'compliance');
    await page.locator('.settings-row').click();
    const dialog = page.locator('dialog[open]');
    assert.equal(await dialog.getByLabel('Valide jusqu’au', { exact: true }).inputValue(), '2027-06-30');
    assert.deepEqual(await unfilled(page), []);
    await dialog.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.waitForFunction(() => window.__calls.some((c) => /save/i.test(c.action)));
    assert.equal((await saved(page)).at(-1).validUntil, Date.UTC(2027, 5, 30));
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('the plans of the settings read well from Fort-de-France in dark and light, wide and narrow', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    if (shots) mkdirSync(shots, { recursive: true });
    for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
      const { page, errors, context } = await settings(browser, 'America/Martinique', 'plans', { theme, width });
      await waitForFonts(page);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
      if (shots) await page.screenshot({ path: `${shots}/settings-plan-day-${theme}-${width}.png`, fullPage: true });
      assert.deepEqual(errors, []);
      await context.close();
    }
  } finally { await browser.close(); }
});
