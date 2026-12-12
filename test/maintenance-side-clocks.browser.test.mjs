// Review 69. The maintenance view reads every visit on the sites' clock; the views beside it still read the device's.
// On a computer in Auckland, for a team in Fort-de-France: a shutdown approved from 22:00 on the 14th opened as 15:00
// on the 15th, and saving the record without touching it moved the shutdown by seventeen hours; a deadline, a record
// named by its day and a version of a document were each dated a day late, in the system's language.
// Every date and hour of these views is now the team's, typed and read on its clock, in the app's language, and the
// zone is named once when the device reads another.
import './helpers/local-host.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { guardLocalServers } from './helpers/local-servers.mjs';
import { instantAt } from '../src/shared/proposalDay.js';
import { mkdirSync, readFileSync } from 'node:fs';
import { placesOf, zoneIdsSaid } from './helpers/zone-place.mjs';
import { waitForFonts } from './helpers/fonts-loaded.mjs';
const url = process.env.BONZAI_UI_URL, shots = process.env.BONZAI_SHOTS_DIR;
const SITE = 'America/Martinique', AWAY = 'Pacific/Auckland';
// A night already past, so that its deadline is one the view lists whatever day the test runs.
const STARTS = instantAt('2026-11-14T22:00', SITE), ENDS = instantAt('2026-11-15T04:00', SITE);

// A view that is not handed the clock reads the device's: the views above are only right in the app if each place
// that draws one gives it the team's clock, or the work order's. (Read from the source: these tags are one line each.)
test('every place that draws a side view hands it a clock', () => {
  const drawn = ['CompanyGmao.vue', 'CompanyMaintenanceControls.vue'].flatMap((file) => readFileSync(new URL(`../src/components/company/${file}`, import.meta.url), 'utf8').split('\n')
    .filter((line) => /<(CompanyCasework|CompanyMaintenanceControls|CompanyMaintenanceAutomation|CompanyRoutePlanner)\s/.test(line)).map((line) => [file, line.trim().slice(0, 60), /\s:time-zone="[^"]+"/.test(line)]));
  assert.equal(drawn.length, 7, 'the six places of the maintenance view, and the equipment record inside the controls');
  assert.deepEqual(drawn.filter(([, , handed]) => !handed), []);
});

// One view, alone, with main answered by what the test gives: `api` is, per bridge, what each call returns.
async function mount(browser, device, view, props, api, locale = 'fr') {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: device, locale: 'en-US' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent('<html data-theme="dark"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:var(--bz-space-6);background:var(--bz-canvas);color:var(--bz-fg);font-family:var(--bz-font-body)}</style></head><body><div id="app"></div></body></html>');
  await page.evaluate(async ({ view, props, api, locale }) => {
    const source = await fetch(`/src/components/company/${view}.vue`).then((r) => r.text());
    const { createApp, h } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
    const { default: View } = await import(`/src/components/company/${view}.vue`);
    const { i18n, createI18nPlugin } = await import(source.match(/from ["']([^"']*\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
    i18n.setLocale(locale);
    const calls = (window.__calls = []);
    const stand = (answers) => new Proxy({}, { get: (_, name) => (name === 'onChanged' ? () => () => {} : async (...args) => { calls.push({ name, args: JSON.parse(JSON.stringify(args)) }); return structuredClone(answers[name] ?? {}); }) });
    window.electronAPI = { db: Object.fromEntries(Object.entries(api).map(([bridge, answers]) => [bridge, stand(answers)])) };
    createApp({ render: () => h(View, props) }).use(createI18nPlugin()).mount('#app');
  }, { view, props, api, locale });
  return { page, errors, context };
}
const words = async (locator) => (await locator.allInnerTexts()).map((text) => text.replace(/\s+/g, ' ').trim());
const sent = (page, name) => page.evaluate((name) => window.__calls.filter((call) => call.name === name).map((call) => call.args[1]), name);

const gmao = { sites: [{ id: 'site', name: 'Siège · Fort-de-France' }], assets: [], plans: [], documents: [], outbox: [], workOrders: [] };
const controls = (device, timeZone) => ({ device, props: { companyId: 'maintenance', gmao, ...(timeZone ? { timeZone } : {}) }, api: { gmaoMaintenance: { snapshot: {
  workOrders: [],
  // A shutdown approved for the night of the 14th, and one more whose only name is the day it was last changed.
  records: [
    { id: 'r1', kind: 'shutdown', siteId: 'site', updatedAt: STARTS, data: { startsAt: STARTS, endsAt: ENDS, approvedBy: 'J. Bernard' } },
    { id: 'r2', kind: 'shutdown', siteId: 'site', updatedAt: STARTS, data: { startsAt: STARTS, endsAt: ENDS } },
  ],
  obligations: [{ kind: 'periodic_report', key: 'p0_weekly', reportId: 'p0_weekly:2026-11-14', siteId: 'site', title: 'Bilan P0 hebdomadaire', dueAt: STARTS, status: 'late' }],
} } } });

for (const [device, where] of [[AWAY, 'a device in Auckland'], [SITE, 'a device on the sites’ clock']])
  test(`the contract's controls read and keep their dates and hours on the team's clock (${where})`, { skip: !url, timeout: 120000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
    try {
      const away = device !== SITE, given = controls(device, SITE), { page, errors, context } = await mount(browser, device, 'CompanyMaintenanceControls', given.props, given.api);
      await page.getByRole('heading', { name: 'Contrôles du contrat' }).waitFor();
      const place = (await placesOf(page, 'fr'))[SITE];
      // The zone is named once, under the heading, only where the device reads another clock.
      assert.deepEqual(await words(page.locator('[data-hours-zone=controls]')), away ? [`Heures : ${place}`] : []);
      // A deadline is dated where the team is, in the app's language.
      await page.locator('.obligation-summary').click();
      const deadline = (await words(page.locator('.obligations small'))).join(' | ');
      assert.match(deadline, /^14 nov\.? 2026,? (à )?22:00 ·/, deadline);
      assert.ok(!deadline.includes(place), 'the zone is said once, not on each deadline');
      // A record with no name of its own is named by its day, the team's.
      await page.locator('.controls-disclosure>summary').press('Enter');
      await page.getByRole('button', { name: /Arrêt planifié/ }).click();
      const record = page.locator('select', { has: page.locator('option', { hasText: 'Nouveau dossier' }) });
      assert.deepEqual((await words(record.locator('option'))).slice(1).map((name) => name.replace(/\.(?= )/, '')), ['J Bernard', '14 nov 2026']);
      // Its hours open as they were typed.
      await record.selectOption('r1');
      const starts = page.getByLabel('Début de l’arrêt', { exact: true }), ends = page.getByLabel('Fin de l’arrêt', { exact: true });
      assert.deepEqual([await starts.inputValue(), await ends.inputValue()], ['2026-11-14T22:00', '2026-11-15T04:00']);
      // Saved with one hour changed: the one left alone is kept to the minute, the other is the hour typed, there.
      await ends.fill('2026-11-15T06:00');
      await page.getByLabel('Je confirme les informations et les preuves enregistrées.', { exact: true }).check();
      await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
      await page.waitForFunction(() => window.__calls.some((call) => call.name === 'saveRecord'));
      const [saved] = await sent(page, 'saveRecord');
      assert.deepEqual([saved.data.startsAt, saved.data.endsAt], [STARTS, instantAt('2026-11-15T06:00', SITE)]);
      assert.deepEqual(await zoneIdsSaid(page), []);
      assert.deepEqual(errors, []);
      // The view as a device away from the sites shows it, in both themes and at both widths.
      if (shots && away) {
        mkdirSync(shots, { recursive: true });
        for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
          await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
          await page.setViewportSize({ width, height: 1000 });
          await waitForFonts(page);
          await page.waitForTimeout(400);
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${theme}/${width}: nothing runs off the page`);
          await page.screenshot({ path: `${shots}/controls-clock-${theme}-${width}.png` });
        }
      }
      await context.close();
    } finally { await browser.close(); }
  });

test('a view given no clock keeps the device’s, and names none', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const given = controls(AWAY, ''), { page, errors, context } = await mount(browser, AWAY, 'CompanyMaintenanceControls', given.props, given.api);
    await page.getByRole('heading', { name: 'Contrôles du contrat' }).waitFor();
    await page.locator('.controls-disclosure>summary').press('Enter');
    await page.getByRole('button', { name: /Arrêt planifié/ }).click();
    await page.locator('select', { has: page.locator('option', { hasText: 'Nouveau dossier' }) }).selectOption('r1');
    // 22:00 on the 14th in Fort-de-France is 15:00 on the 15th in Auckland.
    assert.deepEqual([await page.getByLabel('Début de l’arrêt', { exact: true }).inputValue(), await page.locator('[data-hours-zone]').count()], ['2026-11-15T15:00', 0]);
    assert.deepEqual(errors, []);
    await context.close();
  } finally { await browser.close(); }
});

test('a record’s versions are dated on the team’s clock, in the app’s language, with the zone named once', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const record = { id: 'c1', kind: 'archive', revision: 2, status: 'active', data: { title: 'Groupe froid GF-01' }, updatedAt: ENDS };
    const api = { gmao: { snapshot: { sites: [], assets: [] } }, gmaoCasework: { snapshot: { records: [record] }, findMatches: [], stockMovements: { movements: [] },
      history: [{ id: 'h1', created_at: STARTS, data: { action: 'created' } }, { id: 'h2', created_at: ENDS, data: { action: 'updated' } }] } };
    const { page, errors, context } = await mount(browser, AWAY, 'CompanyCasework', { companyId: 'maintenance', timeZone: SITE }, api);
    await page.getByRole('button', { name: 'Ouvrir', exact: true }).first().click();
    const journal = page.locator('details', { has: page.locator('[data-hours-zone=history]') }).first();
    await journal.locator('summary').first().click();
    const place = (await placesOf(page, 'fr'))[SITE];
    assert.match((await words(journal.locator('summary').first()))[0], new RegExp(`^Journal des versions · 2 · Heures : ${place.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
    const lines = (await journal.locator('ol > li').evaluateAll((items) => items.map((item) => item.childNodes[0].textContent.replace(/\s+/g, ' ').trim())));
    assert.match(lines[0], /^14 nov\.? 2026,? (à )?22:00 · Création$/, lines[0]);
    assert.match(lines[1], /^15 nov\.? 2026,? (à )?04:00 · Modification conservée$/, lines[1]);
    assert.deepEqual(await zoneIdsSaid(page), []);
    assert.deepEqual(errors, []);
    await context.close();
  } finally { await browser.close(); }
});

// A route is planned where the team is. The departure typed at 22:00 was read on the computer's clock, and each stop's
// hour was said there, with two digits in every language ("10:20 PM" read "10:20 PM" only by luck, "9:05 AM" read
// "09:05 AM"). The departure is the team's hour, the stops are said on its clock as the reader's language writes a
// short time, and the zone is named once, after the departure's label.
for (const [locale, w] of [['fr', { open: 'Planifier une tournée', technician: 'Technicien', start: 'Départ', add: 'Ajouter une intervention', put: 'Ajouter', travel: 'Trajet depuis l’étape précédente (min)', source: 'Source des temps de trajet', preview: 'Aperçu de la tournée', stops: ['22:20 · Visite du soir · 60 min', '09:05 · Visite du matin · 30 min'] }],
  ['en', { open: 'Plan a technician route', technician: 'Technician', start: 'Departure', add: 'Add a visit', put: 'Add', travel: 'Travel from previous stop (min)', source: 'Travel-time source', preview: 'Preview route', stops: ['10:20 PM · Visite du soir · 60 min', '9:05 AM · Visite du matin · 30 min'] }]])
  test(`a route's departure and its stops are hours of the team's clock, as the language writes them (${locale})`, { skip: !url, timeout: 120000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
    try {
      const plan = { technician: 'Alex', stops: [{ workOrderId: 'evening', title: 'Visite du soir', scheduledAt: instantAt('2026-11-14T22:20', SITE), durationMinutes: 60 }, { workOrderId: 'morning', title: 'Visite du matin', scheduledAt: instantAt('2026-11-15T09:05', SITE), durationMinutes: 30 }] };
      const { page, errors, context } = await mount(browser, AWAY, 'CompanyRoutePlanner', { companyId: 'maintenance', timeZone: SITE, orders: [{ id: 'evening', title: 'Visite du soir', status: 'reported' }] }, { gmaoMaintenance: { planRoute: plan } }, locale);
      await page.locator('.route summary').click();
      const place = (await placesOf(page, locale))[SITE];
      await page.getByLabel(w.technician, { exact: true }).fill('Alex');
      // The departure's label names the zone its hour is typed on.
      await page.getByLabel(`${w.start} (${place})`, { exact: true }).fill('2026-11-14T22:00');
      await page.getByLabel(w.add, { exact: true }).selectOption('evening');
      await page.getByRole('button', { name: w.put, exact: true }).click();
      await page.getByLabel(w.travel).fill('20');
      await page.getByLabel(w.source, { exact: true }).fill('Trajets relevés');
      await page.getByRole('button', { name: w.preview }).click();
      await page.locator('.route-preview p').first().waitFor();
      const [asked] = await sent(page, 'planRoute');
      assert.equal(asked.startAt, instantAt('2026-11-14T22:00', SITE), 'the departure is 22:00 where the team is');
      assert.deepEqual(await words(page.locator('.route-preview p')), w.stops);
      assert.deepEqual(await zoneIdsSaid(page), []);
      assert.deepEqual(errors, []);
      await context.close();
    } finally { await browser.close(); }
  });
