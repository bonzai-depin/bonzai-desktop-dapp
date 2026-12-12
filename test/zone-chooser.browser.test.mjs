// Review 74-B. Two fields asked for a time zone as the identifier programs keep: the contract profile's "Fuseau
// horaire", and a work segment's "Fuseau connu (ex. Europe/Paris)". An owner had to know and type
// "America/Martinique"; a slip ("Amerique/Martinique", "Paris") was refused or kept as nothing. Both are now chosen
// as a place, in the app's language ("Martinique · heure de l’Atlantique"), and no identifier is typed or shown.
// The value kept is still the identifier, so what reads it is unchanged.
import './helpers/local-host.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import { placesOf, zoneIdsSaid } from './helpers/zone-place.mjs';
import { waitForFonts } from './helpers/fonts-loaded.mjs';
const url = process.env.BONZAI_UI_URL, shots = process.env.BONZAI_SHOTS_DIR;

// One view, alone. `api` answers the maintenance bridge; `model` is the view's v-model when it has one.
async function mount(browser, view, props, { api = {}, model, locale = 'fr', device = 'Pacific/Auckland', width = 1440 } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 1000 }, timezoneId: device, locale: 'en-US' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent('<html data-theme="dark"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"></head><body><div id="app"></div></body></html>');
  await page.evaluate(async ({ view, props, api, model, locale }) => {
    const source = await fetch(`/src/components/company/${view}.vue`).then((r) => r.text());
    const { createApp, h, ref } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
    const { default: View } = await import(`/src/components/company/${view}.vue`);
    const { i18n, createI18nPlugin } = await import(source.match(/from ["']([^"']*\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
    i18n.setLocale(locale);
    const calls = (window.__calls = []);
    window.electronAPI = { db: { gmaoMaintenance: new Proxy({}, { get: (_, name) => (name === 'onChanged' ? () => () => {} : async (...args) => { calls.push({ name, args: JSON.parse(JSON.stringify(args)) }); return structuredClone(api[name] ?? {}); }) }) } };
    createApp({ setup() {
      const value = ref(model);
      window.__model = () => JSON.parse(JSON.stringify(value.value ?? null));
      return () => h(View, { ...props, ...(model === undefined ? {} : { modelValue: value.value, 'onUpdate:modelValue': (v) => { value.value = v; } }) });
    } }).use(createI18nPlugin()).mount('#app');
  }, { view, props, api, model, locale });
  return { page, errors, context };
}
const chosenLabel = (select) => select.evaluate((s) => s.selectedOptions[0]?.textContent.trim() || '');
async function picture(page, name) {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  for (const [theme, width] of [['dark', 1440], ['light', 390]]) {
    await page.evaluate((v) => { document.documentElement.dataset.theme = v; }, theme);
    await page.setViewportSize({ width, height: 1000 });
    await waitForFonts(page);
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${shots}/zone-${name}-${theme}-${width}.png` });
  }
}

const gmao = { sites: [{ id: 'site', name: 'Siège · Fort-de-France' }], assets: [], plans: [], documents: [], outbox: [], workOrders: [] };
const snapshot = { workOrders: [], records: [], obligations: [] };

test("the contract profile's time zone is chosen as a place, and kept as the zone it is", { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const { page, errors } = await mount(browser, 'CompanyMaintenanceControls', { companyId: 'maintenance', gmao, timeZone: 'America/Martinique' }, { api: { snapshot, saveRecord: { id: 'p1' } } });
    const places = await placesOf(page, 'fr');
    await page.getByRole('heading', { name: 'Contrôles du contrat' }).waitFor();
    await page.locator('.controls-disclosure>summary').press('Enter');
    const field = page.locator('label').filter({ hasText: /^\s*Fuseau horaire/ });
    await field.waitFor();
    // A list of places, not a box to type in.
    assert.deepEqual([await field.locator('input').count(), await field.locator('select').count()], [0, 1]);
    const zone = field.locator('select');
    // A new profile starts on this device's zone, said as its place; it is required, so "not set" is not offered.
    assert.equal(await chosenLabel(zone), `Auckland · ${places['Pacific/Auckland']}`);
    assert.equal(await zone.locator('option[value=""]').count(), 0);
    // The places are said in the app's language, and every one of them names a place.
    const labels = await zone.locator('option').allInnerTexts();
    assert.ok(labels.length > 300, `${labels.length} places`);
    assert.ok(labels.includes(`Martinique · ${places['America/Martinique']}`) && labels.includes(`Paris · ${places['Europe/Paris']}`));
    assert.deepEqual(await zoneIdsSaid(page), []);
    await zone.selectOption({ label: `Martinique · ${places['America/Martinique']}` });
    await page.locator('label').filter({ hasText: /^\s*Site/ }).locator('select').selectOption('site');
    await page.locator('label').filter({ hasText: /^\s*Profil du contrat/ }).locator('input').fill('Contrat ACME');
    await page.locator('label').filter({ hasText: /^\s*Référence et pages source/ }).locator('input').fill('CCTP p. 4');
    await page.getByLabel('Je confirme les informations et les preuves enregistrées.').check();
    await picture(page, 'profile');
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.waitForFunction(() => window.__calls.some((c) => c.name === 'saveRecord'));
    // Kept as the zone it is: what reads it (the contract's checks, duty, schedules) is unchanged.
    const [saved] = await page.evaluate(() => window.__calls.filter((c) => c.name === 'saveRecord').map((c) => c.args[1]));
    assert.deepEqual([saved.kind, saved.data.timezone], ['policy', 'America/Martinique']);
    assert.deepEqual(await zoneIdsSaid(page), []);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

for (const locale of ['fr', 'en'])
  test(`a work segment's known zone is chosen as a place, and a zone kept before is shown, never changed by opening it (${locale})`, { skip: !url, timeout: 120000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
    try {
      const model = { segments: [{ startsAt: '', endsAt: '', timezone: 'Europe/Paris' }, { startsAt: '', endsAt: '', timezone: '' }] };
      const { page, errors } = await mount(browser, 'MaintenanceFactFields', { kind: 'visit' }, { model, locale });
      const places = await placesOf(page, locale);
      const said = locale === 'fr' ? 'Fuseau connu' : 'Known time zone';
      const fields = page.locator('.maintenance-segment label').filter({ hasText: new RegExp(`^\\s*${said}`) });
      await fields.first().waitFor();
      assert.equal(await fields.count(), 2);
      assert.equal(await fields.locator('input').count(), 0);
      // The first is the zone it was given, by its place; the second is optional and not set.
      assert.deepEqual([await chosenLabel(fields.nth(0).locator('select')), await chosenLabel(fields.nth(1).locator('select'))], [`Paris · ${places['Europe/Paris']}`, locale === 'fr' ? 'À renseigner' : 'Not set']);
      assert.deepEqual(await page.evaluate(() => window.__model()), model, 'opening it changes nothing');
      assert.deepEqual(await zoneIdsSaid(page), []);
      await fields.nth(1).locator('select').selectOption({ label: `Martinique · ${places['America/Martinique']}` });
      await page.waitForFunction(() => window.__model().segments[1].timezone === 'America/Martinique');
      assert.equal((await page.evaluate(() => window.__model())).segments[0].timezone, 'Europe/Paris');
      if (locale === 'fr') await picture(page, 'segment');
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });

test('a zone kept under an older name is offered as its place, and stays as it was until another is chosen', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    // An older name of a place, and a fixed offset the list of places does not hold.
    const model = { segments: [{ startsAt: '', endsAt: '', timezone: 'Asia/Calcutta' }, { startsAt: '', endsAt: '', timezone: 'Etc/GMT+4' }] };
    const { page, errors } = await mount(browser, 'MaintenanceFactFields', { kind: 'visit' }, { model });
    const zones = page.locator('.maintenance-segment select');
    await zones.first().waitFor();
    assert.match(await chosenLabel(zones.nth(0)), /^(Calcutta|Kolkata) · /);
    // Said by its offset, as this page's engine words it, and never as "not set".
    const offset = await page.evaluate(() => new Intl.DateTimeFormat('fr', { timeZone: 'Etc/GMT+4', timeZoneName: 'longGeneric' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName').value);
    assert.equal(await chosenLabel(zones.nth(1)), offset);
    assert.deepEqual(await page.evaluate(() => window.__model()), model);
    assert.deepEqual(await zoneIdsSaid(page), []);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
