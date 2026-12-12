// A contract deadline counts every hour; the team does not work every hour (docs/TEAM_OUTCOMES.md, Maintenance:
// hours and on-call). The owner enters the team's hours and who is on call; every deadline of an intervention is then read
// against them, by fixed rules (test/duty-hours.test.mjs), and said where the owner looks: on the intervention and in
// the brief. Work done in time at an hour nobody is entered for reads "nobody on duty", never "met".
//
// All of it is on the team's clock. An owner travelling in Auckland, or a manager in St. John's, reads and types the
// same hours as the one in Fort-de-France: the screen names the zone, and sends the instant of the team's clock.
import test from 'node:test';
import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { standInRecordFlow } from './helpers/record-flow.mjs';
import { instantAt } from '../src/shared/proposalDay.js';
import { placesOf, literal, watchZoneIds, zoneIdsSaid } from './helpers/zone-place.mjs';
import { waitForFonts } from './helpers/fonts-loaded.mjs';
const url = process.env.BONZAI_UI_URL, shots = process.env.BONZAI_SHOTS_DIR;
const ZONE = 'America/Martinique', DEVICES = ['Pacific/Auckland', 'America/St_Johns', ZONE];
// The team's zone as its owner reads it: a place's time in the app's language, as the page's browser names it.
const PLACE = {};
const at = (clock) => instantAt(clock, ZONE);
// Friday 15 January 2027, 20:00 in Fort-de-France: the team closed at 16:00, and R. Martin is on call for the weekend.
const READ_AT = at('2027-01-15T20:00');
const HOURS = { days: [1, 2, 3, 4, 5], opens: '07:00', closes: '16:00', closed: [], setBy: 'Camille Durand', setAt: at('2027-01-04T09:00') };
const ON_CALL = [{ id: 'oc1', siteId: null, personName: 'R. Martin', phone: '', startsAt: at('2027-01-15T16:00'), endsAt: at('2027-01-18T07:00'), status: 'planned' }];
const ORDERS = [
  // Asked on Friday at 15:30, started at 18:00: in time, by the person on call. To be restored by 03:30, still running.
  { id: 'wo1', title: 'Groupe froid en panne', status: 'on_site', receivedAt: at('2027-01-15T15:30'), interventionDueAt: at('2027-01-15T19:30'), interventionStartedAt: at('2027-01-15T18:00'), restorationDueAt: at('2027-01-16T03:30') },
  // The same hours two days earlier, when nobody was entered on call: in time, and not "met"; then never restored.
  { id: 'wo2', title: 'Fuite en toiture', status: 'on_site', receivedAt: at('2027-01-13T15:30'), interventionDueAt: at('2027-01-13T19:30'), interventionStartedAt: at('2027-01-13T18:00'), restorationDueAt: at('2027-01-14T03:30') },
  // A Thursday morning: started and restored inside the team's hours.
  { id: 'wo3', title: 'CTA arrêtée', status: 'restored', receivedAt: at('2027-01-14T09:00'), interventionDueAt: at('2027-01-14T13:00'), interventionStartedAt: at('2027-01-14T09:40'), restorationDueAt: at('2027-01-14T21:00'), restoredAt: at('2027-01-14T12:00') },
  // No contract deadline: nothing to read.
  { id: 'wo4', title: 'Visite de courtoisie', status: 'assigned' },
];
const SHELL = (theme) => `<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:var(--bz-space-6);background:var(--bz-canvas);color:var(--bz-fg);font-family:var(--bz-font-body)}</style></head><body><div id="app"></div></body></html>`;

async function blank(browser, timezoneId, { theme = 'dark', width = 1440, locale = 'fr' } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 1000 }, timezoneId, locale: locale === 'fr' ? 'fr-FR' : 'en-GB' });
  const page = await context.newPage(), errors = [];
  // No screen of this file says a zone the way a program does: each test's `errors` would hold it (review 65).
  await watchZoneIds(page, errors);
  await standInRecordFlow(page); // an open work order's dossier reads its follow-up from the bridge
  await page.clock.setFixedTime(READ_AT);
  page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(SHELL(theme));
  assert.equal(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone), timezoneId, 'the device reads its own zone');
  Object.assign(PLACE, await placesOf(page));
  return { page, errors, context };
}
const settled = async (page) => {
  await waitForFonts(page); // an icon drawn before its font is its ligature word
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
};
const picture = async (page, name, locator) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await settled(page);
  await page.waitForTimeout(500); // a theme's colours fade in
  await (locator || page).screenshot({ path: `${shots}/${name}.png`, ...(locator ? {} : { fullPage: true }) });
};
const tipOf = (locator) => locator.evaluate((el) => document.getElementById(el.getAttribute('aria-describedby'))?.textContent || '');

// The maintenance view as main sends it: the team's hours, its on-call periods, and the clock they are read on.
async function maintenance(browser, device, options = {}) {
  const opened = await blank(browser, device, options), { page } = opened;
  await page.evaluate(async ({ ZONE, given }) => {
    const source = await fetch('/src/components/company/CompanyGmao.vue').then((r) => r.text());
    const { createApp, h, reactive, ref } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
    const { default: View } = await import('/src/components/company/CompanyGmao.vue');
    const { i18n, createI18nPlugin } = await import(source.match(/from ["']([^"']*\/src\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
    i18n.setLocale(given.locale || 'fr');
    const order = (o) => ({ workOrderNumber: `OT-2027-00${o.id.slice(-1)}`, siteId: 's1', priority: 'P1', type: 'corrective', reportedAt: o.receivedAt || Date.now() - 86400000, durationMinutes: 60, assigneeHuman: 'Lucas Bernard', timeZone: ZONE, ...o });
    const data = reactive({
      timeZone: ZONE, contract: { name: 'Opérations', timezone: ZONE }, kpis: {}, duty: { zone: ZONE, hours: given.hours }, onCall: given.onCall,
      clients: [{ id: 'a', name: 'Ateliers Martin', email: 'sophie@example.invalid' }], serviceContracts: [], suppliers: [],
      sites: [{ id: 's1', clientId: 'a', name: 'Siège · Fort-de-France', active: true, timeZone: ZONE }],
      assets: [], plans: [], procurements: [], quotes: [], invoices: [], documents: [], events: [], attachmentSheets: [], notifications: [], handoffs: [], documentIntake: [], outbox: [],
      workOrders: given.orders.map(order),
    });
    const calls = (window.__calls = []);
    // What the panel writes goes to main: kept here as it was sent.
    window.electronAPI = { db: { gmao: {
      duty: async (companyId, method, input) => { calls.push({ action: `duty.${method}`, input }); if (method === 'saveHours') data.duty = { zone: ZONE, hours: { ...input, setAt: Date.now() } }; return {}; },
      saveOnCallShift: async (companyId, input) => { calls.push({ action: 'saveOnCallShift', input }); if (given.refuse) throw new Error(given.refuse); const kept = { id: input.id || `oc${data.onCall.length + 1}`, siteId: null, phone: '', status: 'planned', ...input }; data.onCall = [...data.onCall.filter((s) => s.id !== kept.id), kept]; return kept; },
    } } };
    const store = new Proxy({ state: { activeId: 'maintenance', companies: [] } }, { get: (target, name) => target[name] ?? (typeof name === 'string' ? async (...args) => { calls.push({ action: name, args }); return {}; } : undefined) });
    const view = ref(null);
    window.__open = (id) => view.value.openWorkOrder(id);
    createApp({ render: () => h(View, { ref: view, gmao: data, store, initialView: 'today' }) }).use(createI18nPlugin()).mount('#app');
  }, { ZONE, given: { hours: options.hours === undefined ? HOURS : options.hours, onCall: options.onCall || ON_CALL, orders: ORDERS, refuse: options.refuse || '', locale: options.app || options.locale || '' } });
  await page.locator('.duty').waitFor();
  return opened;
}
const readings = async (page, id) => {
  await page.evaluate((order) => window.__open(order), id);
  const dossier = page.locator('dialog[open]');
  await dossier.waitFor();
  const lines = await dossier.locator('.duty-read').evaluateAll((list) => list.map((p) => [p.dataset.deadline, p.dataset.tone, p.querySelector('.duty-read__due').textContent.trim(), p.querySelector('.duty-read__state').textContent.trim(), p.querySelector('.duty-read__detail')?.textContent.trim() || '']));
  return { dossier, lines };
};
const sent = (page, action) => page.evaluate((name) => window.__calls.filter((c) => c.action === name).map((c) => c.input), action);

for (const device of DEVICES)
  test(`an intervention's deadlines say who was on duty, on the team's clock, read from ${device}`, { skip: !url, timeout: 180000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
    try {
      const away = device !== ZONE;
      const { page, errors, context } = await maintenance(browser, device);
      const zone = away ? ` (${PLACE[ZONE]})` : '';
      // An instant on the team's clock, named with its zone when this device reads another one.
      const when = (day, hour) => new RegExp(`${day} janv\\.(,| à) ${hour}${literal(zone)}`);

      // ── The panel says the hours and who is on call now, on the team's clock.
      const summary = (await page.locator('[data-duty=summary] span').allTextContents()).map((s) => s.trim());
      assert.equal(summary[0], 'lun.–ven. · 07:00–16:00');
      assert.match(summary[1], new RegExp(`^D’astreinte en ce moment : R\\. Martin, jusqu’au lun\\. 18 janv\\.(,| à) 07:00${literal(zone)}$`), summary[1]);

      // ── In time, by the person on call; the restoration is still running, and she holds it.
      let { dossier, lines } = await readings(page, 'wo1');
      assert.deepEqual(lines.map((l) => [l[0], l[1], l[3]]), [['intervention', 'success', 'Tenu'], ['restoration', 'info', 'En cours']]);
      assert.match(lines[0][2], new RegExp(`^Intervention à commencer avant le ${when(15, '19:30').source}$`), lines[0][2]);
      assert.match(lines[0][4], new RegExp(`^d’astreinte : R\\. Martin · fait le ${when(15, '18:00').source}$`), lines[0][4]);
      assert.match(lines[1][2], new RegExp(`^Remise en service avant le ${when(16, '03:30').source}$`), lines[1][2]);
      assert.equal(lines[1][4], 'd’astreinte : R. Martin');
      assert.equal(await dossier.getByRole('group', { name: 'Délais contractuels' }).count(), 1);
      assert.deepEqual(await zoneIdsSaid(page), [], 'the intervention and the panel behind it say no zone by its identifier');
      if (shots && away) for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
        await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
        await page.setViewportSize({ width, height: 1000 });
        await picture(page, `duty-intervention-${device.split('/')[1]}-${theme}-${width}`, dossier);
      }
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.keyboard.press('Escape');

      // ── The business rule: started in time at an hour nobody is entered for. It is not said met; and the
      //    restoration fell due with nobody on duty.
      ({ dossier, lines } = await readings(page, 'wo2'));
      assert.deepEqual(lines.map((l) => [l[0], l[1], l[3]]), [['intervention', 'warning', 'Personne de service'], ['restoration', 'danger', 'Dépassé']]);
      assert.match(lines[0][4], new RegExp(`^Fait à temps, le ${when(13, '18:00').source}, à une heure où personne n’est saisi de service\\. Saisissez qui était d’astreinte pour qu’il se lise comme tenu\\.$`), lines[0][4]);
      assert.equal(lines[1][4], 'Il est arrivé à échéance sans personne de service.');
      assert.ok(!lines.some((l) => l[3] === 'Tenu'), 'nothing here reads as met');
      if (shots && away) for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
        await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
        await page.setViewportSize({ width, height: 1000 });
        await picture(page, `duty-nobody-${device.split('/')[1]}-${theme}-${width}`, dossier);
      }
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.keyboard.press('Escape');

      // ── Inside the team's hours: met, by the team.
      ({ dossier, lines } = await readings(page, 'wo3'));
      assert.deepEqual(lines.map((l) => [l[0], l[1], l[3]]), [['intervention', 'success', 'Tenu'], ['restoration', 'success', 'Tenu']]);
      assert.match(lines[0][4], new RegExp(`^l’équipe, dans ses horaires · fait le ${when(14, '09:40').source}$`), lines[0][4]);
      await page.keyboard.press('Escape');
      // ── No contract deadline, nothing said.
      ({ dossier, lines } = await readings(page, 'wo4'));
      assert.deepEqual(lines, []);
      assert.equal(await dossier.getByRole('group', { name: 'Délais contractuels' }).count(), 0);
      assert.deepEqual(errors, []);
      await context.close();
    } finally { await browser.close(); }
  });

test('until the hours are entered a deadline is read as it always was, and says the hours are missing', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const { page, errors } = await maintenance(browser, ZONE, { hours: null });
    assert.equal((await page.locator('[data-duty=summary] span').first().textContent()).trim(), 'Horaires non saisis');
    const { lines } = await readings(page, 'wo2');
    assert.deepEqual(lines.map((l) => [l[0], l[1], l[3]]), [['intervention', 'success', 'Tenu'], ['restoration', 'danger', 'Dépassé']]);
    assert.ok(lines.every((l) => l[4].endsWith('Les horaires ne sont pas saisis : impossible de dire qui était de service.')), lines.map((l) => l[4]).join(' | '));
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

for (const device of ['Pacific/Auckland', ZONE])
  test(`the hours and an on-call period are entered on the team's clock, under the owner's name, from ${device}`, { skip: !url, timeout: 180000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
    try {
      const away = device !== ZONE, named = (label) => (away ? `${label} (${PLACE[ZONE]})` : label);
      const { page, errors, context } = await maintenance(browser, device, { hours: null, onCall: [] });
      const panel = page.locator('.duty');
      assert.deepEqual((await panel.locator('[data-duty=summary] span').allTextContents()).map((s) => s.trim()), ['Horaires non saisis', 'Personne n’est saisi d’astreinte en ce moment.']);
      await panel.getByRole('button', { name: 'Gérer les horaires et l’astreinte' }).click();
      assert.equal(await panel.locator('[data-duty=clock]').count(), away ? 1 : 0);
      if (away) assert.equal((await panel.locator('[data-duty=clock]').textContent()).trim(), `Les heures sont à l’horloge de l’équipe : ${PLACE[ZONE]}.`);
      assert.equal((await panel.locator('[data-duty=no-periods]').textContent()).trim(), 'Aucune période d’astreinte n’est saisie, en cours ou à venir.');

      // ── The hours: Monday to Friday is proposed, the times are the owner's to type, and nothing is kept unsigned.
      const hours = panel.locator('[data-duty=hours]'), saveHours = hours.getByRole('button', { name: 'Enregistrer les horaires' });
      assert.deepEqual(await hours.locator('.duty-day input').evaluateAll((list) => list.map((i) => i.checked)), [true, true, true, true, true, false, false]);
      assert.equal(await saveHours.getAttribute('aria-disabled'), 'true');
      assert.equal(await tipOf(saveHours), 'Choisissez au moins un jour travaillé, et une fermeture après l’ouverture.');
      await hours.getByLabel(named('Ouverture'), { exact: true }).fill('07:00');
      await hours.getByLabel(named('Fermeture'), { exact: true }).fill('06:00');
      assert.equal(await tipOf(saveHours), 'Choisissez au moins un jour travaillé, et une fermeture après l’ouverture.', 'a closing before the opening is no day');
      await hours.getByLabel(named('Fermeture'), { exact: true }).fill('16:00');
      await hours.getByLabel('samedi').check();
      assert.equal(await tipOf(saveHours), 'Écrivez d’abord votre nom.');
      await saveHours.click({ force: true }); // Playwright will not click what says it is disabled; a person can.
      assert.deepEqual(await sent(page, 'duty.saveHours'), [], 'no name, nothing kept');
      await hours.getByLabel('Un jour fermé (férié, fermeture)').fill('2027-05-22');
      await hours.getByRole('button', { name: 'Ajouter ce jour' }).click();
      assert.deepEqual((await hours.locator('.duty-closed li > span:first-child').allTextContents()).map((s) => s.trim()), ['22 mai 2027']);
      await panel.getByLabel('Votre nom, pour le journal').fill('Camille Durand');
      assert.equal(await saveHours.getAttribute('aria-disabled'), 'false');
      await saveHours.click();
      assert.deepEqual(await sent(page, 'duty.saveHours'), [{ days: [1, 2, 3, 4, 5, 6], opens: '07:00', closes: '16:00', closed: ['2027-05-22'], setBy: 'Camille Durand' }]);
      await page.waitForFunction(() => document.querySelector('[data-duty=summary] span')?.textContent.trim() === 'lun.–sam. · 07:00–16:00');

      // ── A team that never closes says so in two words, and is kept as the whole day.
      await hours.getByLabel('Ouvert jour et nuit').check();
      assert.equal(await hours.locator('input[type=time]').count(), 0);
      await saveHours.click();
      assert.deepEqual((await sent(page, 'duty.saveHours')).at(-1), { days: [1, 2, 3, 4, 5, 6], opens: '00:00', closes: '24:00', closed: ['2027-05-22'], setBy: 'Camille Durand' });
      await page.waitForFunction(() => document.querySelector('[data-duty=summary] span')?.textContent.trim() === 'lun.–sam. · Jour et nuit');

      // ── On call: a name and a period, typed on the team's clock. 16:00 is 16:00 in Fort-de-France from anywhere.
      const onCall = panel.locator('[data-duty=on-call]'), add = onCall.getByRole('button', { name: 'Saisir cette période' });
      assert.equal(await tipOf(add), 'Indiquez le nom de la personne, et une fin après le début.');
      await onCall.getByLabel('Personne d’astreinte').fill('L. Bertrand');
      await onCall.getByLabel(named('Début'), { exact: true }).fill('2027-01-22T16:00');
      await onCall.getByLabel(named('Fin'), { exact: true }).fill('2027-01-22T15:00');
      assert.equal(await add.getAttribute('aria-disabled'), 'true', 'a period ends after it starts');
      await add.click({ force: true });
      assert.deepEqual(await sent(page, 'saveOnCallShift'), []);
      await onCall.getByLabel(named('Fin'), { exact: true }).fill('2027-01-25T07:00');
      assert.equal(await add.getAttribute('aria-disabled'), 'false');
      await add.click();
      assert.deepEqual(await sent(page, 'saveOnCallShift'), [{ personName: 'L. Bertrand', startsAt: at('2027-01-22T16:00'), endsAt: at('2027-01-25T07:00'), enteredBy: 'Camille Durand' }]);
      const row = panel.locator('[data-duty=periods] li');
      await row.waitFor();
      const zone = away ? literal(` (${PLACE[ZONE]})`) : '';
      assert.match((await row.locator('small').first().textContent()).trim(), new RegExp(`^ven\\. 22 janv\\.(,| à) 16:00${zone} → lun\\. 25 janv\\.(,| à) 07:00${zone}$`));
      assert.equal(await onCall.getByLabel('Personne d’astreinte').inputValue(), '', 'the form is ready for the next period');
      assert.deepEqual(await zoneIdsSaid(page), [], 'the open panel says no zone by its identifier: its note, its fields, its periods, who entered them');
      if (shots && away) for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
        await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
        await page.setViewportSize({ width, height: 1000 });
        await picture(page, `duty-panel-${theme}-${width}`, panel);
      }
      // ── Withdrawn under a name too: with none, the button says why and sends nothing.
      const withdraw = row.getByRole('button', { name: 'Retirer' });
      await panel.getByLabel('Votre nom, pour le journal').fill('');
      assert.equal(await withdraw.getAttribute('aria-disabled'), 'true');
      assert.equal(await tipOf(withdraw), 'Écrivez d’abord votre nom.');
      await withdraw.click({ force: true });
      assert.equal((await sent(page, 'saveOnCallShift')).length, 1, 'no name, nothing withdrawn');
      await panel.getByLabel('Votre nom, pour le journal').fill('Camille Durand');
      // ── Withdrawn under the same name: it no longer counts, and the log keeps who did it.
      await withdraw.click();
      const withdrawn = (await sent(page, 'saveOnCallShift')).at(-1);
      assert.deepEqual([withdrawn.id, withdrawn.status, withdrawn.enteredBy, withdrawn.startsAt, withdrawn.endsAt], ['oc1', 'cancelled', 'Camille Durand', at('2027-01-22T16:00'), at('2027-01-25T07:00')]);
      await panel.locator('[data-duty=no-periods]').waitFor();
      assert.deepEqual(errors, []);
      await context.close();
    } finally { await browser.close(); }
  });

// ── The settings' own on-call section: the same entry, by the same rules ────────────────────────────────────────────
// The settings' on-call section, as main sends it: the team's clock, its hours and the periods on file.
async function settings(browser, device, locale = 'fr') {
  const opened = await blank(browser, device), { page } = opened;
  await page.evaluate(async ({ ZONE, HOURS, ON_CALL, locale }) => {
      const source = await fetch('/src/components/company/CompanyGmaoSettings.vue').then((r) => r.text());
      const { createApp, h, reactive } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
      const { default: View } = await import('/src/components/company/CompanyGmaoSettings.vue');
      const { i18n, createI18nPlugin } = await import(source.match(/from ["']([^"']*\/src\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
      i18n.setLocale(locale);
      const calls = (window.__calls = []);
      const data = reactive({ timeZone: 'Europe/Paris', duty: { zone: ZONE, hours: HOURS }, onCall: ON_CALL, contract: { companyId: 'maintenance' }, sites: [{ id: 's1', name: 'Siège · Fort-de-France', active: true }], assets: [], plans: [], compliance: [], rates: [], suppliers: [], subcontractors: [] });
      const store = new Proxy({ state: { activeId: 'maintenance' } }, { get: (target, name) => target[name] ?? (typeof name === 'string' ? async (input) => { calls.push({ action: name, input }); return {}; } : undefined) });
      createApp({ render: () => h(View, { gmao: data, store, initialView: 'onCall' }) }).use(createI18nPlugin()).mount('#app');
  }, { ZONE, HOURS, ON_CALL, locale });
  await page.locator('.settings-row').waitFor();
  return opened;
}
test("in the settings, an on-call period is a name and a period on the team's clock, entered under a name, from Auckland", { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const { page, errors, context } = await settings(browser, 'Pacific/Auckland');
    // The period on file is said on the team's clock, with its zone: 16:00 on Friday in Fort-de-France.
    const row = page.locator('.settings-row');
    assert.match((await row.locator('.settings-row-value').textContent()).trim(), new RegExp(`^15 janv\\.(,| à) 16:00${literal(` (${PLACE[ZONE]})`)} → 18 janv\\.(,| à) 07:00${literal(` (${PLACE[ZONE]})`)}$`));
    assert.equal((await row.locator('.settings-row-main small').textContent()).trim(), 'Tous les sites', 'no phone was asked, and none is shown');
    // Opened, the fields hold that clock; they are not the device's hours.
    await row.click();
    const dialog = page.locator('dialog[open]');
    assert.deepEqual([await dialog.getByLabel(`Début (${PLACE[ZONE]})`, { exact: true }).inputValue(), await dialog.getByLabel(`Fin (${PLACE[ZONE]})`, { exact: true }).inputValue()], ['2027-01-15T16:00', '2027-01-18T07:00']);
    await dialog.getByRole('button', { name: 'Annuler' }).click();
    // A new period: a name and both ends are enough, the phone is not required, and the entry is signed.
    await page.getByRole('button', { name: 'Planifier une astreinte' }).first().click();
    assert.equal(await dialog.getByLabel('Téléphone', { exact: true }).evaluate((el) => el.required), false);
    await dialog.getByLabel('Intervenant', { exact: true }).fill('L. Bertrand');
    await dialog.getByLabel(`Début (${PLACE[ZONE]})`, { exact: true }).fill('2027-01-22T16:00');
    await dialog.getByLabel(`Fin (${PLACE[ZONE]})`, { exact: true }).fill('2027-01-25T07:00');
    assert.deepEqual(await zoneIdsSaid(page), [], 'the settings say no zone by its identifier, in the list or in the form');
    await dialog.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    assert.deepEqual(await sent(page, 'saveGmaoOnCallShift'), [], 'without the owner\'s name the form does not leave');
    await dialog.getByLabel('Votre nom, pour le journal', { exact: true }).fill('Camille Durand');
    await dialog.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.waitForFunction(() => window.__calls.some((c) => c.action === 'saveGmaoOnCallShift'));
    const [kept] = await sent(page, 'saveGmaoOnCallShift');
    assert.deepEqual([kept.personName, kept.startsAt, kept.endsAt, kept.enteredBy, kept.siteId, kept.phone ?? ''], ['L. Bertrand', at('2027-01-22T16:00'), at('2027-01-25T07:00'), 'Camille Durand', null, '']);
    assert.deepEqual(errors, []);
    await context.close();
  } finally { await browser.close(); }
});

// Review 64, D1. The team's clock is named as its place's time in the app's language, which is the owner's choice and
// not the browser's: read in English on a French system, the panel's note, each field's label and each hour say
// "Atlantic Time", and no screen says the identifier programs keep.
// The on-call period of the fixture, 16:00 on the 15th to 07:00 on the 18th, as English says its two hours.
const EN_PERIOD = /(?<!\d)4:00\sPM \(.+ → .*(?<!\d)7:00\sAM \(/;
test("the hours panel and the settings name the team's clock in the app's language, as a place's time", { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    // (`app`: the app's language alone; the browser stays in French, as `blank` opens it.)
    const { page, errors, context } = await maintenance(browser, 'Pacific/Auckland', { app: 'en' });
    assert.equal(await page.evaluate(() => navigator.language), 'fr-FR');
    const place = (await placesOf(page, 'en'))[ZONE], beside = ` (${place})`, panel = page.locator('.duty');
    assert.notEqual(place, PLACE[ZONE], 'the browser reads French, the app English');
    assert.equal((await panel.locator('[data-duty=summary] span').nth(1).textContent()).trim().endsWith(beside), true, 'who is on call, until an hour of that clock');
    await panel.locator('button').first().click();
    assert.equal((await panel.locator('[data-duty=clock]').textContent()).includes(place), true, 'the note under the title');
    const labels = async (form) => (await panel.locator(`[data-duty=${form}] label`).filter({ has: page.locator('input[type=time], input[type=datetime-local]') }).locator('span').allTextContents()).map((t) => t.trim());
    for (const form of ['hours', 'on-call']) { const read = await labels(form); assert.equal(read.length === 2 && read.every((t) => t.endsWith(beside)), true, `${form}: ${read.join(' | ')}`); }
    assert.equal((await panel.locator('[data-duty=periods] li small').first().textContent()).trim().split(' → ').every((t) => t.endsWith(beside)), true);
    // An hour is written as English writes a short time: "4:00 PM", never "04:00 PM" (review 66).
    assert.match((await panel.locator('[data-duty=periods] li small').first().textContent()).trim(), EN_PERIOD);
    await page.evaluate(() => window.__open('wo1'));
    assert.equal((await page.locator('dialog[open] .duty-read__due').first().textContent()).trim().endsWith(beside), true, 'and a deadline on the intervention');
    const shown = await page.locator('#app').innerText();
    assert.equal(shown.includes(PLACE[ZONE]), false, 'nothing in the browser\'s language');
    assert.deepEqual(await zoneIdsSaid(page), [], 'and never the identifier: the panel open, and the intervention');
    assert.deepEqual(errors, []);
    await context.close();
    // ── The settings' own editor says the same.
    const opened = await settings(browser, 'Pacific/Auckland', 'en'), row = opened.page.locator('.settings-row');
    assert.equal((await row.locator('.settings-row-value').textContent()).trim().split(' → ').every((t) => t.endsWith(beside)), true);
    assert.match((await row.locator('.settings-row-value').textContent()).trim(), EN_PERIOD);
    await row.click();
    const fields = (await opened.page.locator('dialog[open] label').filter({ has: opened.page.locator('input[type=datetime-local]') }).allInnerTexts()).map((t) => t.trim());
    assert.equal(fields.length === 2 && fields.every((t) => t.endsWith(beside)), true, fields.join(' | '));
    assert.deepEqual(opened.errors, []);
  } finally { await browser.close(); }
});

// ── The brief: the exceptions only, in the owner's language, each leading to where it is settled ────────────────────
const BRIEF = {
  watch: [
    { code: 'deadlines_unattended', count: 1, params: {}, refs: [{ type: 'deadline', id: 'wo1:restoration', workOrderId: 'wo1', label: 'OT-2027-001 · Groupe froid en panne', zone: ZONE, reading: { kind: 'restoration', dueAt: at('2027-01-16T03:30'), doneAt: null, outcome: 'running', known: true, team: false, onCall: [], nobody: true } }] },
    { code: 'deadlines_missed', count: 2, params: {}, refs: [
      { type: 'deadline', id: 'wo2:restoration', workOrderId: 'wo2', label: 'OT-2027-002 · Fuite en toiture', zone: ZONE, reading: { kind: 'restoration', dueAt: at('2027-01-14T03:30'), doneAt: null, outcome: 'missed', known: true, team: false, onCall: ['R. Martin'], nobody: false } },
      { type: 'deadline', id: 'wo5:intervention', workOrderId: 'wo5', label: 'OT-2027-005 · Pompe en défaut', zone: ZONE, reading: { kind: 'intervention', dueAt: at('2027-01-14T13:00'), doneAt: null, outcome: 'missed', known: true, team: true, onCall: [], nobody: false } }] },
  ],
  decide: [{ code: 'duty_hours_missing', count: 3, params: {}, refs: [] }],
};
const WORDS = {
  fr: { hours: '3 délais ne peuvent pas être lus au regard de qui était de service : les horaires de l’équipe ne sont pas saisis', unattended: '1 délai arrive à échéance sans personne de service', missed: '2 délais contractuels dépassés sur des interventions ouvertes', open: 'Saisir les horaires et l’astreinte',
    nobody: /^Remise en service avant le 16 janv\.(,| à) 03:30 · Personne de service · Personne n’est de service avant son échéance\.$/, onCall: /^Remise en service avant le 14 janv\.(,| à) 03:30 · Dépassé · d’astreinte : R\. Martin$/, team: /^Intervention à commencer avant le 14 janv\.(,| à) 13:00 · Dépassé · l’équipe, dans ses horaires$/ },
  en: { hours: '3 deadlines cannot be read against who was on duty: the team’s hours are not entered', unattended: '1 deadline falls due with nobody on duty', missed: '2 contract deadlines passed on open work', open: 'Enter hours and on-call',
    nobody: /^To be restored before Jan 16,? (at )?3:30\sAM · Nobody on duty · Nobody is on duty before it falls due\.$/, onCall: /^To be restored before Jan 14,? (at )?3:30\sAM · Missed · on call: R\. Martin$/, team: /^Intervention to start before Jan 14,? (at )?1:00\sPM · Missed · the team, in its hours$/ },
};
for (const locale of ['fr', 'en'])
  test(`the brief says the deadlines nobody is on duty for, the ones that passed, and where to settle them (${locale})`, { skip: !url, timeout: 120000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
    try {
      const { page, errors, context } = await blank(browser, ZONE, { locale });
      await page.evaluate(async ({ BRIEF, locale }) => {
        const served = await fetch('/src/components/company/CompanyMaintenanceBrief.vue').then((r) => r.text());
        const { createApp, h } = await import(served.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
        const { default: Brief } = await import('/src/components/company/CompanyMaintenanceBrief.vue');
        const { i18n, createI18nPlugin } = await import(served.match(/from ["']([^"']*\/src\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
        i18n.setLocale(locale);
        const now = Date.now(), went = (window.__went = []), opened = (window.__opened = []);
        window.electronAPI = { db: { gmao: new Proxy({
          brief: async () => ({ generatedAt: now, since: now - 86400000, seenAt: null, empty: false, sections: { arrived: [], done: [], unplaced: [], ...BRIEF } }),
          onChanged: () => () => {},
        }, { get: (target, name) => target[name] ?? (async () => ({})) }) } };
        const mount = (props) => { const app = createApp({ render: () => h(Brief, { companyId: 'maintenance', roles: ['CEO', 'Technician'], onGo: (...target) => went.push(target), onOpenOrder: (id) => opened.push(id), ...props }) }); app.use(createI18nPlugin()).mount('#app'); return app; };
        let app = mount({});
        // One client's brief: the same lines, for that client's work.
        window.__filter = () => { app.unmount(); app = mount({ clientId: 'a', clientName: 'Ateliers Martin' }); };
      }, { BRIEF, locale });
      const w = WORDS[locale], line = (text) => page.locator('article').filter({ has: page.getByRole('button', { name: text, exact: true }) });
      // ── Hours missing: one line the owner settles, with no record to open.
      await page.getByRole('button', { name: w.hours, exact: true }).click();
      await line(w.hours).getByRole('button', { name: w.open }).click();
      // ── Nobody on duty before it falls due: said while it can still be held.
      await page.getByRole('button', { name: w.unattended, exact: true }).click();
      const unattended = line(w.unattended);
      assert.match((await unattended.locator('.brief-deadline').textContent()).trim(), w.nobody);
      assert.equal(await unattended.locator('.brief-deadline').getAttribute('data-tone'), 'warning');
      await unattended.getByRole('button', { name: w.open }).click();
      // ── Passed on open work: who was on duty is said, and nothing is left to enter when somebody was.
      await page.getByRole('button', { name: w.missed, exact: true }).click();
      const missed = line(w.missed), notes = (await missed.locator('.brief-deadline').allTextContents()).map((s) => s.trim());
      assert.match(notes[0], w.onCall); assert.match(notes[1], w.team);
      assert.equal(await missed.getByRole('button', { name: w.open }).count(), 0);
      await missed.locator('.brief-ref').first().click();
      assert.deepEqual(await page.evaluate(() => [window.__went, window.__opened]), [[['duty'], ['duty']], ['wo2']], 'each line leads to the panel, each record to its work order');
      // The dot before a reading carries its tone; the words stay in the text's colour.
      const dot = (note) => note.evaluate((el) => getComputedStyle(el, '::before').backgroundColor);
      const tones = await page.evaluate(() => { const s = getComputedStyle(document.documentElement), probe = document.createElement('i'); document.body.append(probe); const read = (name) => { probe.style.background = `var(${name})`; return getComputedStyle(probe).backgroundColor; }; const out = { danger: read('--bz-danger'), warning: read('--bz-warning') }; probe.remove(); return out; });
      assert.equal(await dot(missed.locator('.brief-deadline').first()), tones.danger);
      assert.deepEqual(await zoneIdsSaid(page), [], 'the brief says no zone by its identifier');
      if (shots) for (const [state, text] of [['missed', ''], ['nobody', w.unattended]]) {
        if (text) await page.getByRole('button', { name: text, exact: true }).click();
        for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
          await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
          await page.setViewportSize({ width, height: 1000 });
          await picture(page, `duty-brief-${state}-${locale}-${theme}-${width}`);
        }
        await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
        await page.setViewportSize({ width: 1440, height: 1000 });
      }
      // ── Filtered to one client, the line is still said; the hours are the team's, and are not entered from there.
      await page.evaluate(() => window.__filter());
      await page.getByRole('button', { name: w.unattended, exact: true }).click();
      assert.match((await line(w.unattended).locator('.brief-deadline').textContent()).trim(), w.nobody);
      assert.equal(await dot(line(w.unattended).locator('.brief-deadline')), tones.warning);
      assert.equal(await page.getByRole('button', { name: w.open }).count(), 0);
      assert.deepEqual(errors, []);
      await context.close();
    } finally { await browser.close(); }
  });
