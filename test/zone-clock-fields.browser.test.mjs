// Review 48. A visit's slot was the only time read on its contract's clock. Every other date and time the owner types
// for a record was still read on the device's: when a request was received, a technician's arrival and departure, the
// slot set from a work order, a delivery and an offer's validity, a tender's deadline and its deposit. Typed in
// Auckland for a site in Fort-de-France, 09:00 was kept seventeen hours from the hour meant, and a deadline was judged
// met or missed against that wrong hour. Each field now shows the record's clock (its contract's zone, else its
// team's, as main sends it), names the zone when the device reads another, sends the instant of that clock, and says
// so under the field when the time typed is one that clock skips.
//
// The lists and the planning read the same clock (the walk of 2026-12-11). A visit at 09:00 in Fort-de-France was
// listed at 02:00 the next day from Auckland and stood on the next day of the planning, "today" was the device's
// day, and a contract's days opened a day early on a device west of Greenwich, then were saved so.
import test from 'node:test';
// Loaded at the top: BONZAI_UI_URL is then read without a trailing slash.
import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { standInRecordFlow } from './helpers/record-flow.mjs';
import { clockAt, instantAt, noonOf, dateIn, clockWords } from '../src/shared/proposalDay.js';
import { placesOf, literal, cutWords, watchZoneIds, zoneIdsSaid, nextSkipped } from './helpers/zone-place.mjs';
import { waitForFonts } from './helpers/fonts-loaded.mjs';
const url = process.env.BONZAI_UI_URL, shots = process.env.BONZAI_SHOTS_DIR;
const HOUR = 3600000, DAY = 24 * HOUR, ZONE = 'America/Martinique', PARIS = 'Europe/Paris';
// Two devices away from the site, one of them on a half-hour zone, and one on the site's own clock.
const DEVICES = ['Pacific/Auckland', 'America/St_Johns', ZONE];
// 09:00 in Fort-de-France (UTC−4, no summer time), four days from now.
const SLOT = Math.floor(Date.now() / DAY) * DAY + 4 * DAY + 13 * HOUR;
// The next night Paris's clocks go forward: 02:30 does not exist, and is kept as 03:30.
const gap = nextSkipped(PARIS);
const skipped = (words) => `02:30 n’existe pas le ${clockWords(gap.asked, 'fr', { weekday: 'long', day: 'numeric', month: 'long' })} ; ${words} sur 03:30.`;
// A zone is named as its place's time, in the app's language, as the browser that draws the page names it (review 64).
const PLACE = {};
const named = (label, zone, device) => (zone === device ? label : `${label} (${PLACE[zone]})`);
// "Now" on a clock, as a field filled while the page opened may show it: this minute or the one before.
const nowOn = (zone) => [clockAt(Date.now(), zone), clockAt(Date.now() - 60000, zone)];

async function blank(browser, timezoneId, { theme = 'dark', width = 1440, at = null } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 1000 }, timezoneId, locale: 'fr-FR' });
  const page = await context.newPage(), errors = [];
  // No screen of this file says a zone the way a program does: each test's `errors` would hold it (review 65).
  await watchZoneIds(page, errors);
  await standInRecordFlow(page); // an open work order's dossier reads its follow-up from the bridge
  // A test that reads "today" sets the instant it is read at: timers still run.
  if (at != null) await page.clock.setFixedTime(at);
  page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:var(--bz-space-6);background:var(--bz-canvas);color:var(--bz-fg);font-family:var(--bz-font-body)}</style></head><body><div id="app"></div></body></html>`);
  assert.equal(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone), timezoneId, 'the device reads its own zone');
  Object.assign(PLACE, await placesOf(page));
  return { page, errors, context };
}
const settled = async (page) => {
  await waitForFonts(page); // an icon drawn before its font is its ligature word
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
};
// The field looks like the other fields of its form: the view's own rules for an input reach it.
const looksLike = (field, other) => Promise.all([field, other].map((l) => l.evaluate((el) => { const s = getComputedStyle(el); return [s.paddingLeft, s.borderTopWidth, s.borderRadius, s.backgroundColor, s.fontSize].join(' '); })));

// ── Maintenance: the request's time, the slot, the arrival and the departure ─────────────────────────────────────
async function maintenance(browser, device, options) {
  const opened = await blank(browser, device, options), { page } = opened;
  await page.evaluate(async ({ SLOT, ZONE, PARIS, HOUR, given }) => {
    const source = await fetch('/src/components/company/CompanyGmao.vue').then((r) => r.text());
    const { createApp, h, reactive, ref } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
    const { default: View } = await import('/src/components/company/CompanyGmao.vue');
    const { i18n, createI18nPlugin } = await import(source.match(/from ["']([^"']*\/src\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
    i18n.setLocale(given.locale || 'fr');
    const now = Date.now(), order = (id, title, fields) => ({ id, workOrderNumber: `OT-2027-00${id.slice(-1)}`, title, siteId: 's1', priority: 'P2', type: 'corrective', reportedAt: now - 86400000, durationMinutes: 60, assigneeHuman: 'Lucas Bernard', timeZone: ZONE, ...fields });
    // As main sends it: the team keeps Paris, its contract Fort-de-France, and each site and work order carries its zone.
    const data = reactive({
      timeZone: PARIS, contract: { name: 'Opérations', timezone: ZONE }, kpis: {},
      clients: [{ id: 'a', name: 'Ateliers Martin', email: 'sophie@example.invalid' }], serviceContracts: given.contracts || [], suppliers: [],
      sites: [{ id: 's1', clientId: 'a', name: 'Siège · Fort-de-France', active: true, timeZone: ZONE }, { id: 's2', clientId: 'a', name: 'Dépôt · Paris', active: true, timeZone: PARIS }],
      assets: [], plans: [], procurements: [], quotes: [], invoices: [], documents: [], events: [], attachmentSheets: [], notifications: [], handoffs: [], documentIntake: [], outbox: [],
      workOrders: given.orders ? given.orders.map((o) => order(o.id, o.title, o)) : [
        order('wo1', 'Climatisation à l’arrêt', { status: 'assigned', scheduledAt: SLOT }),
        order('wo2', 'Groupe froid en défaut', { status: 'on_site', scheduledAt: now - 2 * HOUR, interventionStartedAt: now - HOUR }),
        order('wo3', 'Contrôle ventilation', { status: 'assigned', siteId: 's2', scheduledAt: SLOT, timeZone: PARIS }),
      ],
    });
    const calls = (window.__calls = []);
    // A work order created is kept and opened, as the team's own store does.
    const createGmaoWorkOrder = async (input) => { calls.push({ action: 'createGmaoWorkOrder', args: [input] }); const record = { ...input, id: `new-${calls.length}`, status: 'reported', repairMode: 'none', workOrderNumber: 'OT-2027-009', reportedAt: Date.now(), timeZone: data.sites.find((site) => site.id === input.siteId)?.timeZone }; data.workOrders.push(record); return record; };
    const store = new Proxy({ state: { activeId: 'maintenance', companies: [] }, createGmaoWorkOrder }, { get: (target, name) => target[name] ?? (typeof name === 'string' ? async (...args) => { calls.push({ action: name, args }); return {}; } : undefined) });
    const view = ref(null), shown = ref(given.view || 'cockpit');
    window.__open = (id) => view.value.openWorkOrder(id);
    window.__show = (name) => { shown.value = name; };
    createApp({ render: () => h(View, { ref: view, gmao: data, store, initialView: shown.value }) }).use(createI18nPlugin()).mount('#app');
  }, { SLOT, ZONE, PARIS, HOUR, given: { orders: options?.orders || null, contracts: options?.contracts || null, view: options?.view || null, locale: options?.locale || '' } });
  if (!options?.view) await page.getByRole('heading', { name: 'Actions à traiter' }).waitFor();
  return opened;
}
// The open form: the dossier a form is opened from is a dialog too, and stays behind it.
const form = (page) => page.locator('dialog[open]').filter({ has: page.locator('input[type=datetime-local]') });
const sent = (page, action) => page.evaluate((name) => window.__calls.filter((c) => c.action === name).at(-1)?.args, action);

for (const device of DEVICES)
  test(`maintenance, on a device in ${device}: a request's time, a slot, an arrival and a departure are typed on the site's clock`, { skip: !url, timeout: 180000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
    try {
      const { page, errors } = await maintenance(browser, device);
      const dialog = form(page), save = dialog.getByRole('button', { name: 'Enregistrer', exact: true });
      // ── A new work order: "now" on the team's clock until its site is chosen, then on the site's.
      await page.getByRole('button', { name: 'Nouvelle intervention', exact: true }).first().click();
      const received = dialog.locator('input[type=datetime-local]');
      const label = await received.getAttribute('aria-label');
      assert.ok(nowOn(PARIS).includes(await received.inputValue()), `now in Paris, read ${await received.inputValue()}`);
      assert.equal(label.endsWith(` (${PLACE[PARIS]})`), device !== PARIS);
      await dialog.getByRole('combobox', { name: /^Site/ }).selectOption('s1');
      await page.waitForFunction((clocks) => clocks.includes(document.querySelector('dialog[open] input[type=datetime-local]').value), nowOn(ZONE));
      const title = label.replace(` (${PLACE[PARIS]})`, '');
      assert.equal(await received.getAttribute('aria-label'), named(title, ZONE, device));
      assert.equal((await received.locator('xpath=..').innerText()).trim(), named(title, ZONE, device), 'the label reads the same');
      assert.deepEqual(...await looksLike(received, dialog.getByLabel('Objet de l’intervention', { exact: true })).then(([a, b]) => [a, b]));
      // A time the owner typed stays as typed when the site changes: it is theirs, read on the site kept.
      const typed = `${clockAt(Date.now() - DAY, ZONE).slice(0, 10)}T09:00`;
      await received.fill(typed);
      await dialog.getByRole('combobox', { name: /^Site/ }).selectOption('s2');
      await dialog.getByRole('combobox', { name: /^Site/ }).selectOption('s1');
      assert.equal(await received.inputValue(), typed);
      await dialog.getByLabel('Objet de l’intervention', { exact: true }).fill('Ventilation à rétablir');
      if (shots && device !== ZONE) { mkdirSync(shots, { recursive: true }); await settled(page); await dialog.screenshot({ path: `${shots}/zone-clock-request-${device.split('/')[1]}-dark-1440.png` }); }
      await save.click();
      await dialog.waitFor({ state: 'hidden' });
      const created = (await sent(page, 'createGmaoWorkOrder'))[0];
      assert.equal(created.receivedAt, instantAt(typed, ZONE), '09:00 in Fort-de-France, whatever the device');
      assert.equal(created.receivedAt % DAY, 13 * HOUR, '09:00 there is 13:00 UTC');
      // ── The slot, set from the work order: shown and read on its contract's clock.
      await page.evaluate(() => window.__open('wo1'));
      await page.locator('.ops-dossier-actions button').filter({ has: page.locator('.material-symbols-outlined', { hasText: /^event$/ }) }).click();
      const slot = dialog.locator('input[type=datetime-local]');
      assert.equal(await slot.inputValue(), clockAt(SLOT, ZONE));
      assert.equal((await slot.inputValue()).slice(11), '09:00');
      assert.equal(await slot.getAttribute('aria-label'), named('Début du créneau', ZONE, device));
      const moved = `${clockAt(SLOT + DAY, ZONE).slice(0, 10)}T10:30`;
      await slot.fill(moved);
      await save.click();
      await dialog.waitFor({ state: 'hidden' });
      const planned = await sent(page, 'updateGmaoWorkOrder');
      assert.equal(planned[0], 'wo1');
      assert.equal(planned[1].scheduledAt, SLOT + DAY + 90 * 60000, '10:30 in Fort-de-France is 14:30 UTC');
      // ── The technician's arrival and departure: the arrival kept, and "now", on the site's clock.
      await page.evaluate(() => window.__open('wo2'));
      await page.getByRole('button', { name: /^Continuer/ }).click();
      const arrival = dialog.getByLabel(named('Heure d’arrivée', ZONE, device), { exact: true }), departure = dialog.getByLabel(named('Heure de départ', ZONE, device), { exact: true });
      const started = await page.evaluate(() => window.__calls && document.querySelector('dialog[open] input[type=datetime-local]').value);
      assert.equal(await arrival.inputValue(), started);
      assert.ok([clockAt(Date.now() - HOUR, ZONE), clockAt(Date.now() - HOUR - 60000, ZONE)].includes(started), `the arrival on the site's clock, read ${started}`);
      assert.ok(nowOn(ZONE).includes(await departure.inputValue()), 'the departure opens at now, on the site\'s clock');
      const day = clockAt(Date.now() - DAY, ZONE).slice(0, 10);
      await arrival.fill(`${day}T08:15`); await departure.fill(`${day}T11:45`);
      await dialog.getByLabel('Diagnostic', { exact: true }).fill('Ventilateur bloqué');
      await dialog.getByLabel('Travaux effectivement réalisés', { exact: true }).fill('Ventilateur remplacé');
      await dialog.getByRole('button', { name: 'Enregistrer le compte-rendu', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
      const report = await sent(page, 'recordGmaoAttachmentSheet');
      assert.equal(report[0], 'wo2');
      assert.deepEqual([report[1].startedAt, report[1].endedAt], [instantAt(`${day}T08:15`, ZONE), instantAt(`${day}T11:45`, ZONE)]);
      assert.equal(report[1].endedAt - report[1].startedAt, 3.5 * HOUR);
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });

// A visit typed as preventive was saved as a repair: the form took "type" off what it sent, because no other record
// of this form has the field, and took it off the work order too. A repair is owed an answer within its contract's
// hours and is due in no month, so a planned visit was chased as a late repair and missing from its month's visits.
// Its planned day is a day where the site is: the 1st typed in Auckland for Fort-de-France is the 1st there.
test('maintenance: a visit typed as preventive is saved as preventive, on the day planned where the site is', { skip: !url, timeout: 180000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    // The 1st of the month after next, where the site is: the day a device far ahead or behind reads as another month.
    const [year, month] = dateIn(Date.now(), ZONE).split('-').map(Number), ahead = new Date(Date.UTC(year, month + 1, 1));
    const day = `${ahead.getUTCFullYear()}-${String(ahead.getUTCMonth() + 1).padStart(2, '0')}-01`;
    for (const device of DEVICES) {
      const { page, errors, context } = await maintenance(browser, device);
      const dialog = form(page), save = dialog.getByRole('button', { name: 'Enregistrer', exact: true });
      await page.getByRole('button', { name: 'Nouvelle intervention', exact: true }).first().click();
      await dialog.getByRole('combobox', { name: /^Site/ }).selectOption('s1');
      await dialog.getByLabel('Objet de l’intervention', { exact: true }).fill('Visite annuelle');
      const nature = dialog.getByRole('combobox', { name: 'Nature', exact: true });
      assert.equal(await nature.inputValue(), 'corrective', 'a request is a repair until the owner says it is a planned visit');
      await nature.selectOption('preventive');
      // A planned visit always has its day: the form asks for it before it sends anything.
      const planned = dialog.getByLabel('Date prévue', { exact: true });
      assert.equal(await planned.evaluate((field) => field.required), true);
      await planned.fill(day);
      await save.click();
      await dialog.waitFor({ state: 'hidden' });
      const visit = (await sent(page, 'createGmaoWorkOrder'))[0];
      assert.equal(visit.type, 'preventive', `${device}: saved as the planned visit it was typed as`);
      assert.equal(visit.preventiveDueAt, noonOf(day, ZONE), `${device}: noon in Fort-de-France`);
      assert.equal(dateIn(visit.preventiveDueAt, ZONE), day, `${device}: the day typed, where the site is`);
      assert.equal(new Date(visit.preventiveDueAt).getUTCMonth(), ahead.getUTCMonth(), `${device}: due in the month typed`);
      // The order created opens as its dossier: closed before the next request.
      const closeDossier = async () => { await page.keyboard.press('Escape'); await page.locator('dialog[open]').waitFor({ state: 'detached' }); };
      await closeDossier();
      // A repair stays a repair, with or without a day.
      await page.getByRole('button', { name: 'Nouvelle intervention', exact: true }).first().click();
      await dialog.getByRole('combobox', { name: /^Site/ }).selectOption('s1');
      await dialog.getByLabel('Objet de l’intervention', { exact: true }).fill('Fuite sur le réseau');
      assert.equal(await dialog.getByLabel('Date prévue (facultative)', { exact: true }).evaluate((field) => field.required), false);
      await save.click();
      await dialog.waitFor({ state: 'hidden' });
      const repair = (await sent(page, 'createGmaoWorkOrder'))[0];
      assert.deepEqual([repair.title, repair.type, repair.preventiveDueAt], ['Fuite sur le réseau', 'corrective', undefined]);
      await closeDossier();
      // The field is a work order's: a client saved from the same form is sent none.
      await page.getByRole('navigation').getByRole('button', { name: 'Clients', exact: true }).click();
      await page.getByRole('button', { name: 'Ajouter un client', exact: true }).first().click();
      await page.getByLabel('Nom du client', { exact: true }).fill('Client test');
      await page.locator('dialog[open]').getByRole('button', { name: 'Enregistrer', exact: true }).click();
      await page.waitForFunction(() => window.__calls.some((c) => c.action === 'saveGmaoClient'));
      const client = (await sent(page, 'saveGmaoClient'))[0];
      assert.deepEqual([client.name, 'type' in client], ['Client test', false]);
      assert.deepEqual(errors, []);
      await context.close();
    }
  } finally { await browser.close(); }
});

// 09:30 on Tuesday 12 January 2027 in Fort-de-France: 14:30 that day in Paris, where the team is, 10:00 in St. John's,
// and already 02:30 on Wednesday in Auckland.
const READ_AT = Date.UTC(2027, 0, 12, 13, 30);
for (const device of DEVICES)
  test(`maintenance: a visit at 09:00 in Fort-de-France is listed at 09:00, on its own day of the planning, read from ${device}`, { skip: !url, timeout: 180000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
    try {
      const at = (clock) => instantAt(clock, ZONE), away = device !== ZONE;
      const { page, errors, context } = await maintenance(browser, device, { at: READ_AT, view: 'today', orders: [
        { id: 'wo1', title: 'Visite du mardi', status: 'assigned', scheduledAt: at('2027-01-12T09:00') },
        // Early on the site's Tuesday: Monday evening in St. John's is not it, and it is Tuesday evening in Auckland.
        { id: 'wo2', title: 'Tournée de nuit', status: 'assigned', scheduledAt: at('2027-01-12T02:00') },
        // Early on the site's Wednesday: already "today" on a device in Auckland, and not at the site.
        { id: 'wo3', title: 'Visite du mercredi', status: 'assigned', scheduledAt: at('2027-01-13T01:00') },
        // A planned visit without a slot is a day, kept at noon where the site is: no hour is said for it.
        { id: 'wo4', title: 'Entretien annuel', status: 'reported', type: 'preventive', preventiveDueAt: noonOf('2027-01-14', ZONE) },
        // The last evening of the week at the site is the next week on a device ahead of it, and the last evening of the
        // month the next month.
        { id: 'wo5', title: 'Astreinte du dimanche', status: 'assigned', scheduledAt: at('2027-01-17T22:00') },
        { id: 'wo6', title: 'Dernière visite de janvier', status: 'assigned', scheduledAt: at('2027-01-31T22:00') },
      ], contracts: [{ id: 'c1', clientId: 'a', name: 'Contrat annuel', startsAt: Date.UTC(2027, 0, 1), endsAt: Date.UTC(2027, 11, 31) }] });
      const words = (locator) => locator.evaluateAll((nodes) => nodes.map((n) => n.innerText.replace(/\s+/g, ' ').trim()));
      // The zone is the site's place, in the owner's words; its identifier is nowhere on the screen (review 64, D1).
      const place = PLACE[ZONE], beside = literal(` (${place})`);

      // Today is the site's Tuesday for its visits, and the team's Tuesday in the heading, whatever day the device is on.
      await page.locator('.ops-agenda-item').first().waitFor();
      // (Every visit is at one site: the hours stand alone, and their zone is said once, under the day, when the device
      // reads another clock. Review 66.)
      assert.deepEqual(await words(page.locator('.ops-agenda-item time')), ['02:00', '09:00'], 'the visits of the site’s day, at the site’s hours');
      assert.deepEqual(await words(page.locator('[data-hours-zone=agenda]')), away ? [`Heures : ${place}`] : [], 'their zone once, under the day');
      assert.deepEqual(await words(page.locator('.ops-agenda-item strong')), ['Tournée de nuit', 'Visite du mardi']);
      assert.match((await words(page.locator('.ops-subtitle'))).join(' | '), /mardi 12 janvier/);

      // The list of interventions says the same hour, and a day for the visit that has no slot.
      await page.evaluate(() => window.__show('interventions'));
      const row = (title) => page.locator('tr', { hasText: title });
      await row('Visite du mardi').waitFor();
      const tuesday = (await words(row('Visite du mardi').locator('td').nth(3)))[0], yearly = (await words(row('Entretien annuel').locator('td').nth(3)))[0];
      // Its hour stands alone on the row; the zone the table's hours are said on is named once, above it (review 69).
      assert.match(tuesday, /^12 janv\.?,? (à )?09:00(?! \()/, tuesday);
      assert.deepEqual(await words(page.locator('[data-hours-zone=interventions]')), away ? [`Heures : ${place}`] : [], 'the table’s zone once, above its rows');
      assert.match(yearly, /^14 janv\.? 2027/, yearly);
      assert.doesNotMatch(yearly, /\d\d:\d\d/, 'a planned day has no hour');

      // The planning puts each visit on the day it is at the site.
      await page.evaluate(() => window.__show('planning'));
      const cell = (day) => page.locator(`.ops-calendar-day[data-day="${day}"]`);
      await cell('2027-01-12').waitFor();
      const on = async (day) => words(cell(day).locator('.ops-calendar-event strong'));
      assert.deepEqual([await on('2027-01-12'), await on('2027-01-13'), await on('2027-01-14'), await on('2027-01-17'), await on('2027-01-31')], [['Tournée de nuit', 'Visite du mardi'], ['Visite du mercredi'], ['Entretien annuel'], ['Astreinte du dimanche'], ['Dernière visite de janvier']]);
      assert.deepEqual(await on('2027-01-11'), [], 'nothing slips to the day before');
      assert.deepEqual(await on('2027-02-01'), [], 'nor to the next month');
      const hours = await words(cell('2027-01-12').locator('.ops-calendar-event small'));
      assert.deepEqual(hours.map((w) => w.replace(/^Correctif\s*/, '')), ['02:00', '09:00'], 'the site’s hour in the cell');
      assert.deepEqual(await words(page.locator('[data-hours-zone=planning]')), away ? [`Heures : ${place}`] : [], 'the planning’s zone once, above its days');
      // The day marked as today is the team's.
      assert.deepEqual(await page.locator('.ops-calendar-day.today').evaluateAll((nodes) => nodes.map((n) => n.dataset.day)), ['2027-01-12']);
      // A day of the grid is worded as the calendar date it is.
      assert.match(await cell('2027-01-12').getAttribute('aria-label'), /^12 janv\.? 2027$/);
      // The week and the list hold the same visits.
      await page.getByLabel('Présentation planning').selectOption('week');
      await page.waitForFunction(() => document.querySelectorAll('.ops-calendar-day').length === 7);
      assert.deepEqual([await on('2027-01-12'), await on('2027-01-13'), await on('2027-01-14'), await on('2027-01-17')], [['Tournée de nuit', 'Visite du mardi'], ['Visite du mercredi'], ['Entretien annuel'], ['Astreinte du dimanche']]);
      // (The week's own list is the one a narrow window shows under the grid: read whether it is shown or not.)
      const titles = () => page.locator('.ops-task .ops-task-main strong').evaluateAll((nodes) => nodes.map((n) => n.textContent.trim()));
      assert.deepEqual(await titles(), ['Tournée de nuit', 'Visite du mardi', 'Visite du mercredi', 'Entretien annuel', 'Astreinte du dimanche'], 'the week at the site, its Sunday evening included');
      await page.getByLabel('Présentation planning').selectOption('month');
      await page.getByLabel('Présentation planning').selectOption('list');
      const listed = await words(page.locator('.ops-task time'));
      assert.deepEqual(await titles(), ['Tournée de nuit', 'Visite du mardi', 'Visite du mercredi', 'Entretien annuel', 'Astreinte du dimanche', 'Dernière visite de janvier'], 'the whole of January at the site, its last evening included');
      assert.match(listed[1], /^12 janv\.?,? (à )?09:00$/, listed[1]);
      assert.deepEqual(await words(page.locator('[data-hours-zone=planning]')), away ? [`Heures : ${place}`] : [], 'and once above the list');
      assert.match(listed[3], /^14 janv\.? 2027 ?· à programmer$/, listed[3]);

      // The dossier words its slot on the same clock.
      await page.evaluate(() => window.__open('wo1'));
      await page.locator('dialog[open]').getByRole('button', { name: away ? new RegExp(`12 janv\\.?,? (à )?09:00${beside}`) : /12 janv\.?,? (à )?09:00$/ }).waitFor();
      assert.deepEqual(await zoneIdsSaid(page), [], 'no zone is said by its identifier, in the list or in the intervention');
      await page.keyboard.press('Escape');

      // A contract's days open as the days typed, and are saved as they were.
      await page.evaluate(() => window.__show('clients'));
      await page.getByRole('button', { name: /Contrat annuel/ }).first().click();
      const days = page.locator('dialog[open] input[type=date]');
      await days.first().waitFor();
      assert.deepEqual(await days.evaluateAll((nodes) => nodes.map((n) => n.value)), ['2027-01-01', '2027-12-31']);
      assert.deepEqual(errors, []);
      // Pictures of today's visits and of the planning as a device away from the site shows them.
      if (shots && away) {
        mkdirSync(shots, { recursive: true });
        await page.keyboard.press('Escape');
        for (const theme of ['dark', 'light']) for (const width of [1440, 720]) for (const view of ['today', 'planning']) {
          await page.evaluate(({ theme, view }) => { document.documentElement.dataset.theme = theme; window.__show(view); }, { theme, view });
          await page.setViewportSize({ width, height: 1000 });
          if (view === 'planning') await page.getByLabel('Présentation planning').selectOption('month');
          await settled(page);
          // The theme's colours are faded in: a picture taken at once shows the fade.
          await page.waitForTimeout(500);
          await page.screenshot({ path: `${shots}/lists-${view}-${device.split('/')[1]}-${theme}-${width}.png`, fullPage: true });
        }
      }
      await context.close();
    } finally { await browser.close(); }
  });

// Review 64, D1. Under an hour of the planning, and beside every time, the zone was its identifier: "America/Martinique".
// An owner reads a place, not a path, and in the planning's narrow day the identifier was cut at its stroke, "America/"
// over "Martinique". The zone is now the time of its place in the app's language, and its name wraps between its words.
//
// Review 66. Named under every hour, the place's time took four lines of each card of a month's narrow day: a card
// was mostly its zone. Visits that are all on one zone have it named once, in the view's header, and say their hour
// alone; only visits on different zones each name their own. An hour is written as the language writes a short time:
// "2:00 AM" in English, where "02:00 AM" was read.
const HEAD = { fr: 'Heures : ', en: 'Hours: ' }, SHORT = { fr: ['02:00', '09:00', '15:00'], en: ['2:00 AM', '9:00 AM', '3:00 PM'] };
// Three visits of Tuesday 12 January 2027: two in Fort-de-France and, for a view on two zones, one in Paris.
const visits = (mixed) => [
  { id: 'wo1', title: 'Visite du mardi', status: 'assigned', scheduledAt: instantAt('2027-01-12T09:00', ZONE) },
  { id: 'wo2', title: 'Tournée de nuit', status: 'assigned', scheduledAt: instantAt('2027-01-12T02:00', ZONE) },
  ...(mixed ? [{ id: 'wo3', title: 'Contrôle à Paris', status: 'assigned', siteId: 's2', timeZone: PARIS, scheduledAt: instantAt('2027-01-12T15:00', PARIS) }] : []),
];
const spaced = (texts) => texts.map((t) => t.replace(/\s+/g, ' ').trim());
// An hour as its card says it: the card's own words, without its kind's label and without a zone under it.
const hoursSaid = (cards) => cards.evaluateAll((nodes) => nodes.map((n) => [...n.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent).join('').replace(/\s+/g, ' ').trim()));
// How many times a place's time is said in what a view shows.
const mentions = (scope, place) => scope.evaluate((el, name) => el.innerText.replace(/\s+/g, ' ').split(name).length - 1, place);
for (const locale of ['fr', 'en'])
  for (const mixed of [false, true])
    test(`the planning and the agenda name ${mixed ? "two zones under each visit's hour, wrapped between words" : 'one zone once, in their header, and their hours stand alone'} (${locale})`, { skip: !url, timeout: 180000 }, async () => {
      const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
      try {
        if (shots) mkdirSync(shots, { recursive: true });
        for (const theme of shots ? ['dark', 'light'] : ['dark']) for (const width of [720, 1440]) {
          const { page, errors, context } = await maintenance(browser, 'Pacific/Auckland', { at: READ_AT, view: 'planning', theme, width, locale, orders: visits(mixed) });
          const places = await placesOf(page, locale), place = places[ZONE], seen = `${locale} ${theme} ${width}`, tag = `${mixed ? 'two-zones' : 'one-zone'}-${locale}-${theme}-${width}`;
          const expected = mixed ? [place, place, places[PARIS]] : [], hours = SHORT[locale].slice(0, mixed ? 3 : 2);
          // ── A day of the month.
          const day = page.locator('.ops-calendar-day[data-day="2027-01-12"]'), zones = day.locator('.ops-event-zone'), line = page.locator('[data-hours-zone=planning]');
          await day.locator('.ops-calendar-event').first().waitFor();
          // A layout is read once its fonts are in: an icon drawn before its font is a word as wide as a phrase.
          await waitForFonts(page);
          assert.deepEqual(await hoursSaid(day.locator('.ops-calendar-event small')), hours, `${seen}: each card's hour, as the language writes it`);
          assert.deepEqual(spaced(await zones.allInnerTexts()), expected, `${seen}: the zone under an hour only when the visits are on different zones`);
          assert.deepEqual(spaced(await line.allInnerTexts()), mixed ? [] : [HEAD[locale] + place], `${seen}: one zone is named once, above the days`);
          if (!mixed) {
            assert.equal(await mentions(page.locator('#app'), place), 1, `${seen}: and nowhere else in the planning`);
            assert.deepEqual(await cutWords(line), [], `${seen}: no word of the header's name is cut`);
            // In a card of the narrow day the hour is one line under the visit's kind: nothing is said beside it.
            assert.equal(await day.locator('.ops-calendar-event small').first().evaluate((el) => { const text = [...el.childNodes].find((c) => c.nodeType === 3 && c.textContent.trim()), range = document.createRange(); range.selectNodeContents(text); return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size; }), 1, `${seen}: the hour is one line of its card`);
          }
          for (const zone of await zones.all()) {
            assert.deepEqual(await cutWords(zone), [], `${seen}: no word of the name is cut`);
            assert.equal(await zone.evaluate((el) => { const own = el.getBoundingClientRect(), cell = el.closest('.ops-calendar-day').getBoundingClientRect(); return own.left >= cell.left - 0.5 && own.right <= cell.right + 0.5 && el.scrollWidth <= el.clientWidth + 1; }), true, `${seen}: the name stays inside its day`);
          }
          // In the narrow day a name under its hour takes several lines: it wrapped, and only between words.
          if (mixed && width === 720) assert.ok(await zones.first().evaluate((el) => el.getClientRects().length > 0 && el.getBoundingClientRect().height > 1.5 * parseFloat(getComputedStyle(el).lineHeight || '16')), `${seen}: the name wraps in a narrow day`);
          assert.deepEqual(await zoneIdsSaid(page), [], `${seen}: no zone is said by its identifier`);
          if (shots) { await settled(page); await page.waitForTimeout(500); await page.screenshot({ path: `${shots}/zone-place-planning-${tag}.png`, fullPage: true }); await day.screenshot({ path: `${shots}/zone-place-day-${tag}.png` }); }
          // ── Today's visits: the same rule, and the visit's title still beside its hour.
          await page.evaluate(() => window.__show('today'));
          const agenda = page.locator('.ops-day'), under = agenda.locator('.ops-agenda-item time small');
          await agenda.locator('.ops-agenda-item').first().waitFor();
          await waitForFonts(page);
          assert.deepEqual(await hoursSaid(agenda.locator('.ops-agenda-item time')), hours, `${seen}: each visit's hour`);
          assert.deepEqual(spaced(await under.allInnerTexts()), expected, `${seen}: the zone under an hour of the agenda only for visits on different zones`);
          assert.deepEqual(spaced(await agenda.locator('[data-hours-zone=agenda]').allInnerTexts()), mixed ? [] : [HEAD[locale] + place], `${seen}: one zone is named once, under the day`);
          if (!mixed) assert.equal(await mentions(agenda, place), 1, `${seen}: and nowhere else in the agenda`);
          for (const zone of await under.all()) assert.deepEqual(await cutWords(zone), [], `${seen}: no word of the name is cut in the agenda`);
          assert.equal(await agenda.locator('.ops-agenda-item').first().evaluate((el) => { const title = el.querySelector('strong').getBoundingClientRect(), time = el.querySelector('time').getBoundingClientRect(); return title.width > time.width && el.scrollWidth <= el.clientWidth + 1; }), true, `${seen}: the hour's column stays narrower than the visit's title`);
          assert.deepEqual(await zoneIdsSaid(page), [], `${seen}: no zone is said by its identifier in the agenda`);
          if (shots) { await settled(page); await page.waitForTimeout(500); await page.screenshot({ path: `${shots}/zone-place-today-${tag}.png`, fullPage: true }); }
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${seen}: no horizontal scroll`);
          // ── A field's label names the same place in the same language, and so does the slot said in the dossier:
          // a dossier is one visit, read away from any header.
          await page.evaluate(() => window.__open('wo1'));
          const dossier = page.locator('dialog[open]');
          await dossier.getByRole('button', { name: new RegExp(`(?<!\\d)${literal(hours[1]).replace(' ', '\\s')}\\s?${literal(`(${place})`)}`) }).waitFor();
          await page.locator('.ops-dossier-actions button').filter({ has: page.locator('.material-symbols-outlined', { hasText: /^event$/ }) }).click();
          assert.equal((await form(page).locator('input[type=datetime-local]').getAttribute('aria-label')).endsWith(` (${place})`), true, `${seen}: the slot field's label`);
          assert.deepEqual(errors, []);
          await context.close();
        }
      } finally { await browser.close(); }
    });

// Review 69. The interventions table still named the place's time beside the hour of every row: on a device away from
// the sites each date ran to two lines, the same name thirty times down the column. As in the planning, one zone is
// named once, above the table; two zones are named row by row, and what decides is what the table lists, as filtered.
for (const locale of ['fr', 'en'])
  test(`the interventions table names one zone once above its rows, and two zones row by row (${locale})`, { skip: !url, timeout: 180000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
    try {
      let fdf, paris;
      const read = async (page) => ({ above: spaced(await page.locator('[data-hours-zone=interventions]').allInnerTexts()), fdf: await mentions(page.locator('#app'), fdf), paris: await mentions(page.locator('#app'), paris),
        dates: spaced(await page.locator('.ops-table tbody tr td:nth-child(4)').evaluateAll((cells) => cells.map((cell) => cell.childNodes[0].textContent))) });
      const hours = (list) => list.map((text) => text.replace(/^.*?(\d{1,2}:\d{2}(?: [AP]M)?).*$/, '$1'));
      // ── One zone: named once above the table, and no row names it. A work order with no slot has no hour to put on
      // a clock: the one waiting at the Paris site does not make this a table on two zones.
      const one = await maintenance(browser, 'Pacific/Auckland', { at: READ_AT, view: 'interventions', orders: [...visits(false), { id: 'wo4', title: 'Devis à préparer', status: 'reported', siteId: 's2', timeZone: PARIS }], locale });
      await one.page.locator('.ops-table tbody tr').first().waitFor();
      ({ [ZONE]: fdf, [PARIS]: paris } = await placesOf(one.page, locale));
      const single = await read(one.page);
      assert.deepEqual([single.above, single.fdf, single.paris, single.dates.length, hours(single.dates.filter((text) => /\d:\d\d/.test(text)))], [[HEAD[locale] + fdf], 1, 0, 3, [SHORT[locale][1], SHORT[locale][0]]]);
      assert.ok(single.dates.every((text) => !text.includes('(')), single.dates.join(' | '));
      assert.deepEqual(await zoneIdsSaid(one.page), []);
      assert.deepEqual(one.errors, []);
      await one.context.close();
      // ── Two zones: no line above, each row names its own.
      const two = await maintenance(browser, 'Pacific/Auckland', { at: READ_AT, view: 'interventions', orders: visits(true), locale });
      await two.page.locator('.ops-table tbody tr').first().waitFor();
      const mixed = await read(two.page);
      assert.deepEqual([mixed.above, mixed.fdf, mixed.paris], [[], 2, 1]);
      assert.ok(mixed.dates.every((text) => /\((.+)\)$/.test(text)), mixed.dates.join(' | '));
      // Filtered on the visit in Paris, the table is on one zone again.
      await two.page.locator('.ops-search input').fill('Paris');
      await two.page.waitForFunction(() => document.querySelectorAll('.ops-table tbody tr').length === 1);
      const filtered = await read(two.page);
      assert.deepEqual([filtered.above, filtered.fdf, filtered.paris, hours(filtered.dates)], [[HEAD[locale] + paris], 0, 1, [SHORT[locale][2]]]);
      assert.deepEqual(two.errors, []);
      await two.context.close();
      // ── A device on the sites' clock: nothing to name.
      const near = await maintenance(browser, ZONE, { at: READ_AT, view: 'interventions', orders: visits(false), locale });
      await near.page.locator('.ops-table tbody tr').first().waitFor();
      assert.deepEqual([await near.page.locator('[data-hours-zone]').count(), (await read(near.page)).fdf], [0, 0]);
      await near.context.close();
      // Pictures of the table as a device away from the sites shows it, on one zone and on two.
      if (shots) {
        mkdirSync(shots, { recursive: true });
        for (const theme of ['dark', 'light']) for (const width of [1440, 720]) for (const mixed of [false, true]) {
          const shown = await maintenance(browser, 'Pacific/Auckland', { at: READ_AT, view: 'interventions', orders: visits(mixed), locale, theme, width });
          await shown.page.locator('.ops-table tbody tr').first().waitFor();
          await waitForFonts(shown.page);
          await shown.page.waitForTimeout(500);
          assert.ok(await shown.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${theme}/${width}: nothing runs off the page`);
          await shown.page.screenshot({ path: `${shots}/interventions-${mixed ? 'two-zones' : 'one-zone'}-${locale}-${theme}-${width}.png` });
          await shown.context.close();
        }
      }
    } finally { await browser.close(); }
  });

// Review 66. What decides is what the view shows, as filtered: the planning's month, its week and its list, and the
// agenda. A planning filtered on one site is on one zone again, and a device that reads one of two zones names the
// other only.
test('a view names one zone once in its header and none on its cards; two zones are named card by card, in every mode of the planning', { skip: !url, timeout: 180000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const { page, errors, context } = await maintenance(browser, 'Pacific/Auckland', { at: READ_AT, view: 'planning', orders: visits(true) });
    const fdf = PLACE[ZONE], paris = PLACE[PARIS], app = page.locator('#app');
    const line = page.locator('[data-hours-zone=planning]'), under = page.locator('.ops-calendar-event .ops-event-zone'), listed = page.locator('.ops-task time');
    const mode = (name) => page.getByLabel('Présentation planning').selectOption(name), site = (id) => page.getByLabel('Filtrer le site du planning').selectOption(id);
    const read = async () => ({ header: spaced(await line.allInnerTexts()), cards: spaced(await under.allInnerTexts()), fdf: await mentions(app, fdf), paris: await mentions(app, paris) });
    await page.locator('.ops-calendar-event').first().waitFor();
    // ── Two zones: no header, and each visit's hour names its own, in the month and in the week.
    const each = { header: [], cards: [fdf, fdf, paris], fdf: 2, paris: 1 };
    assert.deepEqual(await read(), each, 'month, two zones');
    await mode('week');
    await page.waitForFunction(() => document.querySelectorAll('.ops-calendar-day').length === 7);
    assert.deepEqual(await read(), each, 'week, two zones');
    await mode('list');
    await listed.first().waitFor();
    // (A day and its hour are joined as the browser's French joins them: "12 janv., 02:00" or "12 janv. à 02:00".)
    const lines = async () => spaced(await listed.allInnerTexts()).map((t) => t.replace(/^12 janv\.?,? (à )?/, ''));
    assert.deepEqual(await lines(), [`02:00 (${fdf})`, `09:00 (${fdf})`, `15:00 (${paris})`], 'list, two zones: each line names its own');
    assert.deepEqual(spaced(await line.allInnerTexts()), []);
    // ── The planning filtered on the site in Fort-de-France: one zone, named once, and the hours alone.
    await site('s1');
    const once = { header: [`Heures : ${fdf}`], cards: [], fdf: 1, paris: 0 };
    assert.deepEqual(await lines(), ['02:00', '09:00'], 'list, one zone: the hours alone');
    assert.deepEqual(await read(), once, 'list, one zone');
    await mode('week');
    await page.waitForFunction(() => document.querySelectorAll('.ops-calendar-day').length === 7);
    assert.deepEqual(await read(), once, 'week, one zone');
    await mode('month');
    await page.waitForFunction(() => document.querySelectorAll('.ops-calendar-day').length > 7);
    assert.deepEqual(await read(), once, 'month, one zone');
    // ── Filtered on the site in Paris: the one zone named is Paris's.
    await site('s2');
    assert.deepEqual(await read(), { header: [`Heures : ${paris}`], cards: [], fdf: 0, paris: 1 }, 'month, the other zone');
    // ── The agenda holds the day's visits whatever the planning's filter: two zones, each named.
    await page.evaluate(() => window.__show('today'));
    const agenda = page.locator('.ops-day');
    await agenda.locator('.ops-agenda-item').first().waitFor();
    assert.deepEqual([spaced(await agenda.locator('.ops-agenda-item time small').allInnerTexts()), await agenda.locator('[data-hours-zone=agenda]').count()], [[fdf, fdf, paris], 0]);
    assert.deepEqual(await zoneIdsSaid(page), []);
    assert.deepEqual(errors, []);
    await context.close();
    // ── Each view decides on what it shows. The Paris visit moved to another day: today's visits are on one zone,
    // named once under the day, while the month still holds two and names each.
    const moved = await maintenance(browser, 'Pacific/Auckland', { at: READ_AT, view: 'today', orders: visits(true).map((o) => (o.id === 'wo3' ? { ...o, scheduledAt: instantAt('2027-01-20T15:00', PARIS) } : o)) });
    const day = moved.page.locator('.ops-day');
    await day.locator('.ops-agenda-item').first().waitFor();
    assert.deepEqual([spaced(await day.locator('[data-hours-zone=agenda]').allInnerTexts()), await day.locator('.ops-agenda-item time small').count(), await mentions(day, fdf)], [[`Heures : ${fdf}`], 0, 1]);
    await moved.page.evaluate(() => window.__show('planning'));
    await moved.page.locator('.ops-calendar-event').first().waitFor();
    assert.deepEqual([spaced(await moved.page.locator('.ops-calendar-event .ops-event-zone').allInnerTexts()), await moved.page.locator('[data-hours-zone=planning]').count()], [[fdf, fdf, paris], 0]);
    assert.deepEqual(moved.errors, []);
    await moved.context.close();
    // ── A device that reads one of the two zones: its own hours need no name, the other zone's keep theirs.
    const near = await maintenance(browser, ZONE, { at: READ_AT, view: 'planning', orders: visits(true) });
    await near.page.locator('.ops-calendar-event').first().waitFor();
    assert.deepEqual([spaced(await near.page.locator('.ops-calendar-event .ops-event-zone').allInnerTexts()), await near.page.locator('[data-hours-zone]').count()], [[PLACE[PARIS]], 0]);
    assert.deepEqual(near.errors, []);
    await near.context.close();
  } finally { await browser.close(); }
});

test("maintenance: a time the record's clock skips is set to the hour kept, and the owner is told under the field", { skip: !url, timeout: 240000 }, async () => {
  assert.ok(gap && gap.kept.endsWith('T03:30'), 'Paris skips 02:30 one night a year');
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    // Away from Paris, then on its own clock: the hour that does not exist is the record's, not the device's.
    for (const device of [ZONE, PARIS, 'Pacific/Auckland']) {
      const { page, errors, context } = await maintenance(browser, device);
      const dialog = form(page), field = dialog.locator('input[type=datetime-local]'), note = dialog.getByRole('status'), save = dialog.getByRole('button', { name: 'Enregistrer', exact: true });
      // The time a request was received, for a site on Paris's clock: "the time" is set, not a slot.
      await page.getByRole('button', { name: 'Nouvelle intervention', exact: true }).first().click();
      await dialog.getByRole('combobox', { name: /^Site/ }).selectOption('s2');
      assert.equal(await note.count(), 0, 'nothing is said of a time that exists');
      const label = await field.getAttribute('aria-label');
      await field.fill(gap.asked);
      await note.waitFor();
      assert.equal((await note.innerText()).replace(/^\S+\n/, '').trim(), skipped('heure réglée'), device);
      assert.equal(await field.inputValue(), gap.kept, 'the field shows the hour kept');
      assert.equal(await field.getAttribute('aria-label'), label, 'the field keeps its name, whatever the line under it says');
      // The hour before the change and the hour kept, typed, are those hours: nothing is said of them.
      for (const clock of [`${gap.asked.slice(0, 11)}01:45`, gap.kept]) {
        await field.fill(gap.asked); await note.waitFor();
        await field.fill(clock);
        await note.waitFor({ state: 'detached' });
        assert.equal(await field.inputValue(), clock);
      }
      await field.fill(gap.asked); await note.waitFor();
      await dialog.getByLabel('Objet de l’intervention', { exact: true }).fill('Ventilation à rétablir');
      await save.click();
      await dialog.waitFor({ state: 'hidden' });
      assert.equal((await sent(page, 'createGmaoWorkOrder'))[0].receivedAt, gap.ms, `${device}: 03:30 in Paris is kept`);
      // The slot of a work order on Paris's clock: the brief's own sentence.
      await page.evaluate(() => window.__open('wo3'));
      await page.locator('.ops-dossier-actions button').filter({ has: page.locator('.material-symbols-outlined', { hasText: /^event$/ }) }).click();
      assert.equal(await field.inputValue(), clockAt(SLOT, PARIS));
      assert.equal(await note.count(), 0, 'another form opens with nothing said');
      await field.fill(gap.asked);
      await note.waitFor();
      assert.equal((await note.innerText()).replace(/^\S+\n/, '').trim(), skipped('créneau réglé'), device);
      await save.click();
      await dialog.waitFor({ state: 'hidden' });
      assert.equal((await sent(page, 'updateGmaoWorkOrder'))[1].scheduledAt, gap.ms);
      assert.deepEqual(errors, []);
      await context.close();
    }
    if (shots) {
      mkdirSync(shots, { recursive: true });
      for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
        const { page, errors, context } = await maintenance(browser, ZONE, { theme, width });
        const dialog = form(page);
        await page.getByRole('button', { name: 'Nouvelle intervention', exact: true }).first().click();
        await dialog.getByRole('combobox', { name: /^Site/ }).selectOption('s2');
        await dialog.locator('input[type=datetime-local]').fill(gap.asked);
        await dialog.getByRole('status').waitFor();
        await settled(page);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
        await dialog.screenshot({ path: `${shots}/zone-clock-skipped-${theme}-${width}.png` });
        assert.deepEqual(errors, []);
        await context.close();
      }
    }
  } finally { await browser.close(); }
});

// ── Purchasing: when a part is required on site, expected, and until when an offer holds ─────────────────────────
async function logistics(browser, device, options) {
  const opened = await blank(browser, device, options), { page } = opened;
  await page.evaluate(async ({ SLOT, ZONE }) => {
    const source = await fetch('/src/components/company/CompanyLogistics.vue').then((r) => r.text());
    const { createApp, h } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
    const { default: View } = await import('/src/components/company/CompanyLogistics.vue');
    const { i18n } = await import(source.match(/from ["']([^"']*\/src\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
    i18n.setLocale('fr');
    window.electronAPI = { db: { purchasing: { saveLogistics: async (id, input) => { window.__saved = { id, input }; return { ...input, revision: 1 }; } } } };
    // As main sends it: the buying team keeps Auckland; the request linked to an intervention carries that site's clock.
    const data = { timeZone: 'Pacific/Auckland', quotes: [{ id: 'quote', subtotalCents: 650000, shippingCents: 50000 }], logistics: [], requests: [
      { id: 'linked', title: 'Pompe de remplacement', sourceCompanyId: 'maintenance', workOrderId: 'wo1', selectedQuoteId: 'quote', neededAt: SLOT, sourceScheduledAt: SLOT, timeZone: ZONE },
      { id: 'stock', title: 'Réassort filtres', selectedQuoteId: 'quote', neededAt: SLOT, timeZone: 'Pacific/Auckland' },
    ] };
    createApp({ render: () => h(View, { companyId: 'buyer', data }) }).mount('#app');
  }, { SLOT, ZONE });
  await page.locator('.logistics > label select').waitFor();
  return opened;
}

for (const device of DEVICES)
  test(`purchasing, on a device in ${device}: a delivery's times are typed on the clock of the site the part is for`, { skip: !url, timeout: 120000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
    try {
      const { page, errors } = await logistics(browser, device);
      await page.locator('.logistics > label select').selectOption('linked');
      const required = page.getByLabel(named('Nécessaire sur site le', ZONE, device), { exact: true }), expected = page.getByLabel(named('Livraison prévue', ZONE, device), { exact: true });
      // The day and hour the part is needed, as the intervention keeps them: 09:00 at the site.
      assert.equal(await required.inputValue(), clockAt(SLOT, ZONE));
      assert.equal((await required.inputValue()).slice(11), '09:00');
      // The visit it is for is said on the same clock, in the line above: one hour on the form, not two.
      assert.match(await page.locator('.logistics-link').innerText(), device === ZONE ? / 09:00$/ : new RegExp(` 09:00${literal(` (${PLACE[ZONE]})`)}$`));
      assert.deepEqual(...await looksLike(required, page.getByLabel('Lieu de livraison', { exact: true })).then(([a, b]) => [a, b]));
      const validity = page.getByLabel(named('Valable jusqu’au', ZONE, device), { exact: true });
      assert.equal(await validity.count(), 7, 'each cost line names the same clock');
      const day = clockAt(SLOT - DAY, ZONE).slice(0, 10);
      await expected.fill(`${day}T16:30`);
      await validity.first().fill(`${day}T18:00`);
      await page.getByLabel('Lieu de livraison', { exact: true }).fill('Siège · Fort-de-France');
      await page.getByRole('button', { name: 'Enregistrer le suivi logistique' }).click();
      await page.waitForFunction(() => window.__saved);
      const saved = await page.evaluate(() => window.__saved.input);
      assert.equal(saved.requiredAt, SLOT, 'opened and saved untouched, the hour needed is the hour kept');
      assert.equal(saved.expectedAt, instantAt(`${day}T16:30`, ZONE), '16:30 in Fort-de-France');
      assert.equal(saved.costs[0].validUntil, instantAt(`${day}T18:00`, ZONE));
      assert.deepEqual(saved.costs.slice(1).map((c) => c.validUntil), [null, null, null, null, null, null], 'nothing typed is no time');
      // A request with no intervention is on the buying team's own clock.
      await page.locator('.logistics > label select').selectOption('stock');
      const own = page.getByLabel(named('Nécessaire sur site le', 'Pacific/Auckland', device), { exact: true });
      assert.equal(await own.inputValue(), clockAt(SLOT, 'Pacific/Auckland'));
      // A time Auckland's clock skips is told under the field; when another request is opened the line goes with it,
      // since the time now shown is not one the owner typed.
      const jump = nextSkipped('Pacific/Auckland');
      const note = page.locator('.zone-clock__moved');
      assert.equal(await note.count(), 0);
      await own.fill(jump.asked);
      await note.waitFor();
      assert.equal((await note.innerText()).replace(/^\S+\n/, '').trim(), `02:30 n’existe pas le ${clockWords(jump.asked, 'fr', { weekday: 'long', day: 'numeric', month: 'long' })} ; heure réglée sur 03:30.`);
      assert.equal(await note.getAttribute('role'), 'status');
      assert.equal(await own.inputValue(), jump.kept);
      await page.locator('.logistics > label select').selectOption('linked');
      await note.waitFor({ state: 'detached' });
      assert.equal(await required.inputValue(), clockAt(SLOT, ZONE));
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });

// ── Tenders: the deadline and the time on the platform's receipt ─────────────────────────────────────────────────
async function tenders(browser, device, options) {
  const opened = await blank(browser, device, options), { page } = opened;
  await page.evaluate(async ({ SLOT, ZONE }) => {
    const response = (id, stage, more) => ({ id, noticeId: 'n1', title: `Maintenance CVC ${id}`, buyer: 'Sénat', deadline: new Date(SLOT).toISOString(), platformUrl: 'https://www.marches-publics.gouv.fr/', consultationReference: '26-108200', requiredPieces: [], documentIds: [], stage, revision: 1, ...more });
    // As main sends it: the team keeps Fort-de-France.
    const state = { timeZone: ZONE, notices: [], searches: [], responses: [response('r1', 'preparing'), response('r2', 'approved', { approval: { approvedBy: 'Camille', manifest: { recipient: { buyer: 'Sénat', consultationReference: '26-108200', lots: '', platformUrl: '' }, deadline: new Date(SLOT).toISOString(), documents: [] } } })], documents: [{ id: 'rc', label: 'accuse.pdf', pieceType: 'receipt', responseId: 'r2' }] };
    const calls = (window.__calls = []);
    window.electronAPI = { db: { companyTenders: new Proxy({ snapshot: async () => JSON.parse(JSON.stringify(state)), onChanged: () => () => {}, approvalPreview: async () => ({ manifest: { recipient: {}, documents: [] }, preparation: { blockers: [], missing: [] } }) }, { get: (target, name) => target[name] ?? (async (...args) => { calls.push({ action: name, args }); return {}; }) }) } };
    const source = await fetch('/src/components/company/CompanyTenders.vue').then((r) => r.text());
    const { createApp } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
    const { default: View } = await import('/src/components/company/CompanyTenders.vue');
    const { i18n } = await import(source.match(/from ["']([^"']*\/src\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
    const { operationText } = await import('/src/i18n/operations.js');
    await i18n.setLocale('fr');
    const app = createApp(View, { companyId: 'bids' });
    app.config.globalProperties.$t = i18n.t; app.config.globalProperties.$ui = (s) => operationText(s, 'fr'); app.mount('#app');
  }, { SLOT, ZONE });
  await page.locator('[data-tour="tenders-tab-responses"]').click();
  return opened;
}

for (const device of DEVICES)
  test(`tenders, on a device in ${device}: the deadline and the deposit's time are typed on the team's clock`, { skip: !url, timeout: 120000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
    try {
      const { page, errors } = await tenders(browser, device);
      // The deadline, as the notice gave it: 09:00 on the team's clock, and what is typed is read on it.
      await page.locator('.tenders__row').first().click();
      const deadline = page.locator('input[type=datetime-local]');
      await deadline.waitFor();
      assert.equal(await deadline.inputValue(), clockAt(SLOT, ZONE));
      assert.equal((await deadline.getAttribute('aria-label')).endsWith(` (${PLACE[ZONE]})`), device !== ZONE);
      const typed = `${clockAt(SLOT + DAY, ZONE).slice(0, 10)}T12:00`;
      await deadline.fill(typed);
      await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
      await page.waitForFunction(() => window.__calls.some((c) => c.action === 'saveResponse'));
      assert.equal((await sent(page, 'saveResponse'))[1].deadline, new Date(instantAt(typed, ZONE)).toISOString(), 'noon in Fort-de-France');
      // The deposit is judged on the time printed on the receipt, on the team's clock: two hours from now there is
      // still to come, wherever the device is (read on Auckland's clock it was fifteen hours ago, and was recorded).
      await page.locator('.tenders__row').nth(1).click();
      const record = page.getByRole('button', { name: 'Enregistrer le dépôt' });
      await page.getByLabel('Accusé de dépôt', { exact: true }).selectOption('rc');
      await page.getByLabel('Référence de l’accusé').fill('PLACE-2027-1');
      await page.getByLabel('Déposé par').fill('Camille');
      await page.getByLabel('J’ai déposé les fichiers validés').check();
      const when = page.getByLabel(named('Date et heure de l’accusé de la plateforme', ZONE, device), { exact: true });
      await when.fill(clockAt(Date.now() + 2 * HOUR, ZONE));
      assert.ok(await record.isDisabled(), 'a receipt time still to come on the team\'s clock is refused');
      assert.equal(await when.getAttribute('aria-invalid'), 'true');
      const receipt = clockAt(Date.now() - 2 * HOUR, ZONE);
      await when.fill(receipt);
      assert.ok(await record.isEnabled());
      await record.click();
      await page.waitForFunction(() => window.__calls.some((c) => c.action === 'recordDeposit'));
      assert.equal((await sent(page, 'recordDeposit'))[1].depositedAt, new Date(instantAt(receipt, ZONE)).toISOString());
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });

// ── The guard itself (review 65) ──────────────────────────────────────────────────────────────────────────────────
// Every test of this file, of the brief's slot and of the hours panel holds its page to one rule: no zone is said by
// its identifier. A guard that cannot fail guards nothing: it sees an identifier in a line, in a field's name, in a
// hint and in a tip's hidden words, written at any moment, and it leaves a place's name, a date and a unit alone.
test('the guard sees a zone said by its identifier wherever a page says one, and nothing else', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const { page, errors, context } = await blank(browser, 'Pacific/Auckland');
    const write = (html) => page.evaluate((html) => { document.querySelector('#app').innerHTML = html; }, html);
    await write(`<p>Créneau proposé (${PLACE[ZONE]}) le 15/01/2027, 12 km/h, N/A, Atlantic Standard Time, UTC</p><input aria-label="Début (${PLACE[ZONE]})" placeholder="jj/mm/aaaa">`);
    await page.waitForTimeout(200);
    assert.deepEqual([errors, await zoneIdsSaid(page)], [[], []], 'a place\'s time, a date, a unit: nothing to say');
    await write('<p class="line">Les heures sont à l’horloge de l’équipe : America/Martinique.</p>');
    await page.evaluate(() => {
      const field = document.createElement('input'); field.setAttribute('aria-label', 'Début (Europe/Paris)'); document.querySelector('#app').append(field);
      const hint = document.createElement('input'); hint.placeholder = 'Fuseau (Pacific/Auckland)'; document.querySelector('#app').append(hint);
      const tip = document.createElement('span'); tip.hidden = true; tip.textContent = 'Heure de America/St_Johns'; document.querySelector('#app').append(tip);
    });
    // A name that changes later is read again, a label too.
    await page.evaluate(() => { document.querySelector('.line').firstChild.data = 'Saisi par Camille Durand (America/Port-au-Prince)'; document.querySelector('input').setAttribute('title', 'Asia/Ho_Chi_Minh'); });
    await page.waitForTimeout(200);
    const seen = (id) => errors.filter((e) => e.startsWith(`a zone said by its identifier: ${id} `)).length;
    assert.deepEqual(['America/Martinique', 'Europe/Paris', 'Pacific/Auckland', 'America/St_Johns', 'America/Port-au-Prince', 'Asia/Ho_Chi_Minh'].map(seen), [1, 1, 1, 1, 1, 1], errors.join(' | '));
    assert.equal(errors.length, 6, errors.join(' | '));
    // What stands on the page now, read at once: the five still said (the first line was rewritten).
    assert.deepEqual((await zoneIdsSaid(page)).map((one) => one.split(' ')[0]).sort(), ['America/Port-au-Prince', 'America/St_Johns', 'Asia/Ho_Chi_Minh', 'Europe/Paris', 'Pacific/Auckland']);
    await context.close();
  } finally { await browser.close(); }
});

// ── Pictures: the three forms away from the record's clock, in both themes and at both widths ────────────────────
test('the fields name their zone without widening their forms, in both themes and at both widths', { skip: !url || !shots, timeout: 240000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    mkdirSync(shots, { recursive: true });
    for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
      const fits = async (page, what) => { await settled(page); assert.deepEqual(await zoneIdsSaid(page), [], `${what}: no zone is said by its identifier`); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${what} ${theme} ${width}: no horizontal scroll`); };
      {
        const { page, errors, context } = await maintenance(browser, 'Pacific/Auckland', { theme, width });
        await page.evaluate(() => window.__open('wo2'));
        await page.getByRole('button', { name: /^Continuer/ }).click();
        await form(page).getByLabel(`Heure d’arrivée (${PLACE[ZONE]})`, { exact: true }).waitFor();
        await fits(page, 'report');
        await form(page).screenshot({ path: `${shots}/zone-clock-report-${theme}-${width}.png` });
        assert.deepEqual(errors, []); await context.close();
      }
      {
        const { page, errors, context } = await logistics(browser, 'America/St_Johns', { theme, width });
        await page.locator('.logistics > label select').selectOption('linked');
        await page.getByLabel(`Nécessaire sur site le (${PLACE[ZONE]})`, { exact: true }).waitFor();
        await fits(page, 'logistics');
        await page.locator('.logistics').screenshot({ path: `${shots}/zone-clock-logistics-${theme}-${width}.png` });
        assert.deepEqual(errors, []); await context.close();
      }
      {
        const { page, errors, context } = await tenders(browser, 'Pacific/Auckland', { theme, width });
        await page.locator('.tenders__row').nth(1).click();
        await page.getByLabel(`Date et heure de l’accusé de la plateforme (${PLACE[ZONE]})`, { exact: true }).waitFor();
        await fits(page, 'tenders');
        await page.locator('#app').screenshot({ path: `${shots}/zone-clock-tenders-${theme}-${width}.png` });
        assert.deepEqual(errors, []); await context.close();
      }
    }
  } finally { await browser.close(); }
});
