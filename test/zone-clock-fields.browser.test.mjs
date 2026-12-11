// Review 48. A visit's slot was the only time read on its contract's clock. Every other date and time the owner types
// for a record was still read on the device's: when a request was received, a technician's arrival and departure, the
// slot set from a work order, a delivery and an offer's validity, a tender's deadline and its deposit. Typed in
// Auckland for a site in Fort-de-France, 09:00 was kept seventeen hours from the hour meant, and a deadline was judged
// met or missed against that wrong hour. Each field now shows the record's clock (its contract's zone, else its
// team's, as main sends it), names the zone when the device reads another, sends the instant of that clock, and says
// so under the field when the time typed is one that clock skips.
import test from 'node:test';
// Loaded at the top: BONZAI_UI_URL is then read without a trailing slash.
import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { clockAt, instantAt, noonOf, dateIn, skippedClock, clockWords } from '../src/shared/proposalDay.js';
const url = process.env.BONZAI_UI_URL, shots = process.env.BONZAI_SHOTS_DIR;
const HOUR = 3600000, DAY = 24 * HOUR, ZONE = 'America/Martinique', PARIS = 'Europe/Paris';
// Two devices away from the site, one of them on a half-hour zone, and one on the site's own clock.
const DEVICES = ['Pacific/Auckland', 'America/St_Johns', ZONE];
// 09:00 in Fort-de-France (UTC−4, no summer time), four days from now.
const SLOT = Math.floor(Date.now() / DAY) * DAY + 4 * DAY + 13 * HOUR;
// The next night Paris's clocks go forward: 02:30 does not exist, and is kept as 03:30.
let gap = null;
for (let d = 1; d <= 366 && !gap; d++) gap = skippedClock(`${dateIn(Date.now() + d * DAY, PARIS)}T02:30`, PARIS);
const skipped = (words) => `02:30 n’existe pas le ${clockWords(gap.asked, 'fr', { weekday: 'long', day: 'numeric', month: 'long' })} ; ${words} sur 03:30.`;
const named = (label, zone, device) => (zone === device ? label : `${label} (${zone})`);
// "Now" on a clock, as a field filled while the page opened may show it: this minute or the one before.
const nowOn = (zone) => [clockAt(Date.now(), zone), clockAt(Date.now() - 60000, zone)];

async function blank(browser, timezoneId, { theme = 'dark', width = 1440 } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 1000 }, timezoneId, locale: 'fr-FR' });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:var(--bz-space-6);background:var(--bz-canvas);color:var(--bz-fg);font-family:var(--bz-font-body)}</style></head><body><div id="app"></div></body></html>`);
  assert.equal(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone), timezoneId, 'the device reads its own zone');
  return { page, errors, context };
}
const settled = async (page) => {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
};
// The field looks like the other fields of its form: the view's own rules for an input reach it.
const looksLike = (field, other) => Promise.all([field, other].map((l) => l.evaluate((el) => { const s = getComputedStyle(el); return [s.paddingLeft, s.borderTopWidth, s.borderRadius, s.backgroundColor, s.fontSize].join(' '); })));

// ── Maintenance: the request's time, the slot, the arrival and the departure ─────────────────────────────────────
async function maintenance(browser, device, options) {
  const opened = await blank(browser, device, options), { page } = opened;
  await page.evaluate(async ({ SLOT, ZONE, PARIS, HOUR }) => {
    const source = await fetch('/src/components/company/CompanyGmao.vue').then((r) => r.text());
    const { createApp, h, reactive, ref } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
    const { default: View } = await import('/src/components/company/CompanyGmao.vue');
    const { i18n, createI18nPlugin } = await import(source.match(/from ["']([^"']*\/src\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
    i18n.setLocale('fr');
    const now = Date.now(), order = (id, title, fields) => ({ id, workOrderNumber: `OT-2027-00${id.slice(-1)}`, title, siteId: 's1', priority: 'P2', type: 'corrective', reportedAt: now - 86400000, durationMinutes: 60, assigneeHuman: 'Lucas Bernard', timeZone: ZONE, ...fields });
    // As main sends it: the team keeps Paris, its contract Fort-de-France, and each site and work order carries its zone.
    const data = reactive({
      timeZone: PARIS, contract: { name: 'Opérations', timezone: ZONE }, kpis: {},
      clients: [{ id: 'a', name: 'Ateliers Martin', email: 'sophie@example.invalid' }], serviceContracts: [], suppliers: [],
      sites: [{ id: 's1', clientId: 'a', name: 'Siège · Fort-de-France', active: true, timeZone: ZONE }, { id: 's2', clientId: 'a', name: 'Dépôt · Paris', active: true, timeZone: PARIS }],
      assets: [], plans: [], procurements: [], quotes: [], invoices: [], documents: [], events: [], attachmentSheets: [], notifications: [], handoffs: [], documentIntake: [], outbox: [],
      workOrders: [
        order('wo1', 'Climatisation à l’arrêt', { status: 'assigned', scheduledAt: SLOT }),
        order('wo2', 'Groupe froid en défaut', { status: 'on_site', scheduledAt: now - 2 * HOUR, interventionStartedAt: now - HOUR }),
        order('wo3', 'Contrôle ventilation', { status: 'assigned', siteId: 's2', scheduledAt: SLOT, timeZone: PARIS }),
      ],
    });
    const calls = (window.__calls = []);
    // A work order created is kept and opened, as the team's own store does.
    const createGmaoWorkOrder = async (input) => { calls.push({ action: 'createGmaoWorkOrder', args: [input] }); const record = { ...input, id: `new-${calls.length}`, status: 'reported', repairMode: 'none', workOrderNumber: 'OT-2027-009', reportedAt: Date.now(), timeZone: data.sites.find((site) => site.id === input.siteId)?.timeZone }; data.workOrders.push(record); return record; };
    const store = new Proxy({ state: { activeId: 'maintenance', companies: [] }, createGmaoWorkOrder }, { get: (target, name) => target[name] ?? (typeof name === 'string' ? async (...args) => { calls.push({ action: name, args }); return {}; } : undefined) });
    const view = ref(null);
    window.__open = (id) => view.value.openWorkOrder(id);
    createApp({ render: () => h(View, { ref: view, gmao: data, store }) }).use(createI18nPlugin()).mount('#app');
  }, { SLOT, ZONE, PARIS, HOUR });
  await page.getByRole('heading', { name: 'Actions à traiter' }).waitFor();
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
      assert.equal(label.endsWith(' (Europe/Paris)'), device !== PARIS);
      await dialog.getByRole('combobox', { name: /^Site/ }).selectOption('s1');
      await page.waitForFunction((clocks) => clocks.includes(document.querySelector('dialog[open] input[type=datetime-local]').value), nowOn(ZONE));
      const title = label.replace(' (Europe/Paris)', '');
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
      assert.match(await page.locator('.logistics-link').innerText(), device === ZONE ? / 09:00$/ : / 09:00 \(America\/Martinique\)$/);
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
      let jump = null;
      for (let d = 1; d <= 366 && !jump; d++) jump = skippedClock(`${dateIn(Date.now() + d * DAY, 'Pacific/Auckland')}T02:30`, 'Pacific/Auckland');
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
      assert.equal((await deadline.getAttribute('aria-label')).endsWith(' (America/Martinique)'), device !== ZONE);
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

// ── Pictures: the three forms away from the record's clock, in both themes and at both widths ────────────────────
test('the fields name their zone without widening their forms, in both themes and at both widths', { skip: !url || !shots, timeout: 240000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    mkdirSync(shots, { recursive: true });
    for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
      const fits = async (page, what) => { await settled(page); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${what} ${theme} ${width}: no horizontal scroll`); };
      {
        const { page, errors, context } = await maintenance(browser, 'Pacific/Auckland', { theme, width });
        await page.evaluate(() => window.__open('wo2'));
        await page.getByRole('button', { name: /^Continuer/ }).click();
        await form(page).getByLabel('Heure d’arrivée (America/Martinique)', { exact: true }).waitFor();
        await fits(page, 'report');
        await form(page).screenshot({ path: `${shots}/zone-clock-report-${theme}-${width}.png` });
        assert.deepEqual(errors, []); await context.close();
      }
      {
        const { page, errors, context } = await logistics(browser, 'America/St_Johns', { theme, width });
        await page.locator('.logistics > label select').selectOption('linked');
        await page.getByLabel('Nécessaire sur site le (America/Martinique)', { exact: true }).waitFor();
        await fits(page, 'logistics');
        await page.locator('.logistics').screenshot({ path: `${shots}/zone-clock-logistics-${theme}-${width}.png` });
        assert.deepEqual(errors, []); await context.close();
      }
      {
        const { page, errors, context } = await tenders(browser, 'Pacific/Auckland', { theme, width });
        await page.locator('.tenders__row').nth(1).click();
        await page.getByLabel('Date et heure de l’accusé de la plateforme (America/Martinique)', { exact: true }).waitFor();
        await fits(page, 'tenders');
        await page.locator('#app').screenshot({ path: `${shots}/zone-clock-tenders-${theme}-${width}.png` });
        assert.deepEqual(errors, []); await context.close();
      }
    }
  } finally { await browser.close(); }
});
