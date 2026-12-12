import test from 'node:test';
// Loaded at the top: BONZAI_UI_URL is then read without a trailing slash.
import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { waitForFonts } from './helpers/fonts-loaded.mjs';

// Review 13, the standard paths. What a team's standing instructions prepared is decided on the approval card in the
// brief where the owner reads it, like any waiting action: the card says what approving does and whether a message
// leaves at once and to whom, Allow waits for what the page still needs, and Deny records nothing until the owner
// wrote a reason, which goes to main with the decision. The goal room lists what waits and opens its card: nothing is
// decided there with one click or under a reason the owner did not write.
const url = process.env.BONZAI_UI_URL;
const shots = process.env.BONZAI_SHOTS_DIR;
const DAY = 86400000;

async function page0(browser, { theme = 'dark', width = 1440 } = {}) {
  const page = await browser.newPage({ viewport: { width, height: 1000 } }), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:var(--bz-space-6);background:var(--bz-canvas);color:var(--bz-fg);font-family:var(--bz-font-body)}</style></head><body><div id="app"></div></body></html>`);
  return { page, errors };
}

// The maintenance brief: a visit announce the client's contract sends at once, and a monthly report to publish.
async function mountMaintenance(page) {
  await page.evaluate(async () => {
    const source = await fetch('/src/components/company/CompanyMaintenanceBrief.vue').then((r) => r.text());
    const { createApp, h } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
    const { default: Brief } = await import('/src/components/company/CompanyMaintenanceBrief.vue');
    // The app's i18n as the brief imports it: one copy, whatever the server re-served after another file changed.
    const { i18n, createI18nPlugin } = await import(source.match(/from ["']([^"']*\/src\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
    i18n.setLocale('fr');
    const now = Date.now(), calls = (window.__calls = []);
    const message = { type: 'action', id: 'm1', kind: 'announce', workOrderId: 'wo-1', label: 'OI_000100004 · Panne clim', slot: now + 3 * 86400000, deadline: now + 2 * 86400000,
      draft: 'Bonjour, notre technicien passera jeudi matin pour la panne de climatisation du site nord.', drafter: 'template', grounded: true, issues: [], subject: 'Visite prévue',
      recipient: 'contact@acme.example', mails: { client: 'ACME', channels: ['email'] } };
    const report = { type: 'report', id: 'r1', clientId: 'c1', client: 'ACME', label: 'ACME · 2026-11', period: { key: '2026-11' }, counts: { requested: 4, finished: 3, open: 1 }, published: false, standing: false };
    const api = new Proxy({
      brief: async () => ({ generatedAt: now, since: now - 86400000, seenAt: null, empty: false, sections: { arrived: [], done: [], unplaced: [], watch: [],
        decide: [{ code: 'actions_proposed', count: 1, params: { kind: 'announce' }, refs: [message] }, { code: 'reports_proposed', count: 1, params: {}, refs: [report] }] } }),
      actions: async (...args) => { calls.push(['actions', ...args.slice(1)]); return { kind: 'announce', result: { recipient: 'contact@acme.example', grounded: true } }; },
      reports: async (...args) => { calls.push(['reports', ...args.slice(1)]); return args[1] === 'preview' ? { html: '<p>Rapport</p>' } : { published: args[2]?.decision === 'approve' }; },
      onChanged: () => () => {},
    }, { get: (target, name) => target[name] ?? (async () => ({})) });
    window.electronAPI = { db: { gmao: api } };
    createApp({ render: () => h(Brief, { companyId: 'maintenance', roles: ['CEO', 'Dispatcher'] }) }).use(createI18nPlugin()).mount('#app');
  });
  await page.locator('.brief-section--decide .brief-line__head').first().waitFor();
}

// Review 25: the maintenance brief's other decisions, each on its approval card. A slot the history offers for a work
// order near its deadline, a client's agreement to a quote, a request a client typed on its page, and a group of
// proposals read from documents, which the card lists in full.
async function mountMaintenanceDecisions(page, given = {}) {
  await page.evaluate(async (given) => {
    const source = await fetch('/src/components/company/CompanyMaintenanceBrief.vue').then((r) => r.text());
    const { createApp, h, ref } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
    const { default: Brief } = await import('/src/components/company/CompanyMaintenanceBrief.vue');
    const { i18n, createI18nPlugin } = await import(source.match(/from ["']([^"']*\/src\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
    i18n.setLocale(given.locale || 'fr');
    const now = Date.now(), calls = (window.__calls = []);
    // The team's sites, as the maintenance screen hands them: the test adds one as the screen does once it is saved.
    const sites = (window.__sites = ref(given.noSite ? [] : [{ id: 's1', name: 'SITE NORD', clientId: 'c1' }, { id: 's2', name: 'SITE TOITURE', clientId: 'c1' }]));
    const slot = new Date(now + 86400000); slot.setHours(9, 0, 0, 0);
    const drift = { type: 'drift', id: 'wo-2', workOrderId: 'wo-2', label: 'OI_000100007 · Groupe froid à l’arrêt', deadline: now + 30 * 3600000, hoursLeft: 30, planned: null, slot: window.__driftSlot ?? slot.getTime() };
    const agreement = { type: 'quote_approval', id: 'qa1', workOrderId: 'wo-3', clientId: 'c1', label: 'DV_000100002 · Remplacement compresseur', signer: 'C. Petit', givenAt: now - 3600000, totalCents: 1250000, changed: false, untrusted: true };
    // As main sends it: the request with its client's name. `given.noSite` is a client that has no site yet.
    const request = { type: 'client_request', id: 'cr1', clientId: 'c1', clientName: 'Garage Lemoine', label: 'Bruit en toiture', details: 'Un bruit régulier vient du groupe en toiture depuis lundi.', untrusted: true };
    const names = ['ALPHA SERVICES', 'BRAVO LOGISTIQUE', 'CHARLIE AUTOMOBILES', 'DELTA HÔTELLERIE', 'ECHO NETTOYAGE', 'FOXTROT IMMOBILIER'];
    const group = { key: 'g1', expected: names.length, sources: [{ name: 'clients-2026.xlsx' }], items: names.map((title, i) => ({ actionId: `ia${i}`, title })) };
    const api = new Proxy({
      brief: async () => ({ generatedAt: now, since: now - 86400000, seenAt: null, empty: false, sections: { arrived: [], unplaced: [],
        // What the owner refused, each with the reason they gave (review 25): an announcement, and a proposed week.
        done: [{ code: 'actions_declined', count: 2, params: {}, refs: [
          { type: 'declined', id: 'd1', kind: 'announce', workOrderId: 'wo-9', label: 'OI_000100011 · Panne chaudière', declined: { reason: 'Le client préfère être appelé.', by: 'Camille', at: now - 3600000 } },
          { type: 'declined', id: 'd2', kind: 'week', workOrderId: null, label: null, week: '2026-12-14', declined: { reason: 'Semaine de fermeture.', by: 'Camille', at: now - 7200000 } }] }],
        watch: [{ code: 'deadline_drift', count: 1, params: {}, refs: [drift] }],
        decide: [{ code: 'quote_approvals', count: 1, params: {}, refs: [agreement] }, { code: 'client_requests', count: 1, params: {}, refs: [request] },
          { code: 'proposals_ready', count: names.length, params: { type: 'client' }, refs: group.items.slice(0, 2).map((x) => ({ type: 'proposal', id: x.actionId, label: x.title })), group }] } }),
      decideDriftSlot: async (...args) => { if (window.__refuse) throw new Error(window.__refuse); calls.push(['drift', args[1]]); return args[1].decision === 'accept' ? { workOrder: {} } : { setAside: true }; },
      decideQuoteApproval: async (...args) => { calls.push(['quote', args[1]]); return {}; },
      decideClientRequest: async (...args) => { calls.push(['request', args[1]]); return { request: {}, workOrder: { workOrderNumber: 'OI_000100009' } }; },
      onChanged: () => () => {},
    }, { get: (target, name) => target[name] ?? (async () => ({})) });
    const intake = { decideGroup: async (...args) => { calls.push(['group', args[1]]); return { applied: 6, left: 0, dismissed: 6 }; } };
    window.electronAPI = { db: { gmao: api, companyIntake: new Proxy(intake, { get: (target, name) => target[name] ?? (async () => ({})) }) } };
    createApp({ render: () => h(Brief, { companyId: 'maintenance', roles: ['CEO', 'Dispatcher'], sites: sites.value, onAddSite: (clientId) => calls.push(['add-site', clientId]) }) })
      .use(createI18nPlugin()).mount('#app');
  }, given);
  await page.locator('.brief-section--decide .brief-line__head').first().waitFor();
}

// The sales brief: a follow-up text that states what the records do not carry, and a follow-up day.
async function mountSales(page) {
  await page.evaluate(async () => {
    const source = await fetch('/src/components/company/CompanyBrief.vue').then((r) => r.text());
    const { createApp, h } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
    const { default: Brief } = await import('/src/components/company/CompanyBrief.vue');
    // The app's i18n as the brief imports it: one copy, whatever the server re-served after another file changed.
    const { i18n, createI18nPlugin } = await import(source.match(/from ["']([^"']*\/src\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
    i18n.setLocale('fr');
    const now = Date.now();
    const text = { type: 'action', id: 't1', kind: 'followup', recordId: 'r1', label: 'Garage Martin · Trois climatiseurs', subject: 'Votre devis du 2 décembre',
      draft: 'Bonjour, nous revenons vers vous au sujet du devis de 14 000 € envoyé le 2 décembre.', drafter: 'template', grounded: false, issues: [{ kind: 'number', value: '14 000 €' }],
      rule: { rule: 'answer_within', params: { days: 3, act: true } },
      // Prepared again after the owner refused the last one for this case: it carries the reason they gave (review 25).
      declined: { reason: 'Le client a demandé d’attendre janvier.', by: 'Camille', at: new Date(2026, 10, 30, 10).getTime() } };
    const refused = { type: 'action', id: 'x1', kind: 'followup', recordId: 'r3', label: 'Atelier Roux · Contrat d’entretien', decision: 'owner_dismissed', decidedBy: 'Camille',
      declined: { reason: 'Déjà relancé par téléphone.', by: 'Camille', at: now - 3600000 } };
    const day = { type: 'action', id: 'd1', kind: 'plan_followup', recordId: 'r2', label: 'Atelier Roux · Pompe à chaleur', nextAt: now + 5 * 86400000, draft: null,
      rule: { rule: 'next_date_within', params: { days: 5, act: true } } };
    const methods = {
      brief: () => ({ generatedAt: now, since: now - 86400000, seenAt: null, capped: false, domains: ['team', 'sales'], empty: false,
        outcome: { domain: 'sales', days: 30, first: false, won: { count: 0, cents: 0, handed: 0, taken: 0 }, waiting: { count: 2, cents: 2245000 }, lost: { count: 0 }, complaints: { open: 0, closed: 0 }, blockers: [], delivered: false },
        sections: { arrived: [], done: [{ code: 'actions_declined', count: 1, params: {}, refs: [refused] }], unplaced: [], watch: [], decide: [{ code: 'actions_proposed', count: 1, params: { kind: 'followup' }, refs: [text] }, { code: 'actions_proposed', count: 1, params: { kind: 'plan_followup' }, refs: [day] }] } }),
      rules: () => [], autonomy: () => [], corrections: () => [], seen: () => ({}),
      // A test sets `window.__refuse` to have main refuse the decision with that message.
      decide: (input) => { if (window.__refuse) throw new Error(window.__refuse); return { id: input.id, result: null }; },
    };
    window.electronAPI = { db: { team: { brief: async (companyId, method, input) => structuredClone((methods[method] || (() => ({})))(input)), onChanged: () => () => {} },
      companySales: { snapshot: async () => ({ records: [], teams: [] }), onChanged: () => () => {} } } };
    createApp({ render: () => h(Brief, { companyId: 'sales-team', tasks: [], roles: ['CEO'] }) }).use(createI18nPlugin()).mount('#app');
  });
  await page.locator('.brief-section--decide .brief-line__head').first().waitFor();
}

// A brief shows one line open at a time: this opens the one whose head reads `name`, and returns its card.
async function openLine(page, name) {
  const head = page.locator('.brief-section--decide .brief-line__head').filter({ hasText: name });
  if (await head.getAttribute('aria-expanded') !== 'true') await head.click();
  await page.locator('.approval-card').waitFor();
  return page.locator('.approval-card');
}
// The same, in any section: the slot the history offers is among the points to watch.
async function openAnyLine(page, name) {
  const head = page.locator('.brief-line__head').filter({ hasText: name });
  if (await head.getAttribute('aria-expanded') !== 'true') await head.click();
  const card = page.locator('.approval-card');
  await card.first().waitFor();
  return card;
}
// What sticks out past the page's right edge once the fonts are in: nothing may, at any width. (Before the icon font
// loads, an icon's ligature word is wider than its button for a moment.)
const overflow = (page) => page.evaluate(async () => (await document.fonts.ready, [...document.querySelectorAll('body *')]).filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1)
  .map((el) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`).slice(0, 8)
  .concat(document.documentElement.scrollWidth > window.innerWidth ? [`page ${document.documentElement.scrollWidth} > ${window.innerWidth}`] : []));
// Pictures are taken once the lines have finished coming in.
const settled = (page) => page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
const calls = (page, kind) => page.evaluate((kind) => window.__calls.filter((c) => c[0] === kind && c[1] === 'decide').map((c) => c[2]), kind);

test('a prepared message and a report are decided on the card, and each denial carries the reason written', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const { page, errors } = await page0(browser);
    await mountMaintenance(page);
    const message = await openLine(page, /annonce de visite/);
    // The announce says it leaves at once, and for whom: the contract's standing approval sends it.
    assert.match(await message.locator('.approval-card__effect').innerText(), /^Place ce message dans la boîte d’envoi\. Le contrat de ACME l’envoie aussitôt, sauf si le texte approuvé affirme ce que le dossier ne porte pas\./);
    assert.match(await message.locator('.approval-card__facts').innerText(), /ACME/);
    // A message that leaves for a client is allowed or refused under a name, like every other decision of this brief:
    // without one the log kept no author and the refusal's line read "par ?" (found walking the brief, 2026-12-11).
    assert.deepEqual([await message.getByRole('button', { name: 'Autoriser une fois', exact: true }).isDisabled(), await message.getByRole('button', { name: 'Refuser', exact: true }).isDisabled()], [true, true], 'a decision waits for the owner\'s name');
    await message.getByLabel('Votre nom').fill('Camille');
    // Deny records nothing until a reason is written; the reason goes to main with the decision.
    await message.getByRole('button', { name: 'Refuser', exact: true }).click();
    const confirm = message.getByRole('button', { name: 'Confirmer le refus', exact: true });
    assert.equal(await confirm.isDisabled(), true);
    await message.getByLabel('Votre raison, lue par l’équipe').fill('Le client a demandé à être appelé, pas écrit.');
    await confirm.click();
    await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'actions' && c[1] === 'decide'));
    assert.deepEqual((await calls(page, 'actions')).map((c) => [c.id, c.decision, c.reason, c.confirmed, c.decidedBy]), [['m1', 'dismiss', 'Le client a demandé à être appelé, pas écrit.', true, 'Camille']]);

    // The report: published on the client's page, nothing emailed; neither choice acts before the owner's name.
    const report = await openLine(page, /rapport mensuel/);
    assert.match(await report.locator('.approval-card__effect').innerText(), /^Publie ce rapport mensuel sur la page de ACME, où toute personne qui a le lien de ce client peut le lire\. Rien n’est envoyé par e-mail/);
    const allow = report.getByRole('button', { name: 'Autoriser une fois', exact: true }), deny = report.getByRole('button', { name: 'Refuser', exact: true });
    // The name given above is the brief's: it is already here, and taken away it stops this decision too.
    assert.equal(await report.getByLabel('Votre nom').inputValue(), 'Camille');
    await report.getByLabel('Votre nom').fill('');
    assert.deepEqual([await allow.isDisabled(), await deny.isDisabled()], [true, true], 'a decision waits for the owner\'s name');
    await report.getByLabel('Votre nom').fill('R. Martin');
    await deny.click();
    await report.getByLabel('Votre raison, lue par l’équipe').fill('Mois de rodage : pas de rapport.');
    await report.getByRole('button', { name: 'Confirmer le refus', exact: true }).click();
    await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'reports' && c[1] === 'decide'));
    // The card stays on its reason after a denial while the proposal is listed: Cancel returns to Allow.
    await report.getByRole('button', { name: 'Annuler', exact: true }).click();
    await allow.click();
    await page.waitForFunction(() => window.__calls.filter((c) => c[0] === 'reports' && c[1] === 'decide').length === 2);
    assert.deepEqual((await calls(page, 'reports')).map((c) => [c.id, c.decision, c.reason, c.decidedBy]),
      [['r1', 'dismiss', 'Mois de rodage : pas de rapport.', 'R. Martin'], ['r1', 'approve', undefined, 'R. Martin']]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('a follow-up text waits until it is read, and the cards read well in dark and light, wide and narrow', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    if (shots) mkdirSync(shots, { recursive: true });
    for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
      const { page, errors } = await page0(browser, { theme, width });
      await mountSales(page);
      const text = await openLine(page, /Relances d’offres/);
      assert.match(await text.locator('.approval-card__effect').innerText(), /^Range ce texte dans le dossier Garage Martin · Trois climatiseurs\. Rien n’est envoyé/);
      await text.getByLabel('Votre nom, pour le journal').fill('Camille');
      const allow = text.getByRole('button', { name: 'Autoriser une fois', exact: true });
      // A text that states what the records do not carry is allowed only once the owner said they read it.
      assert.equal(await allow.isDisabled(), true);
      await text.getByText('Ce texte affirme ce que le dossier ne porte pas : lisez-le et cochez la case d’abord.').waitFor();
      assert.deepEqual(await overflow(page), [], `${theme} ${width}: no horizontal scroll`);
      if (shots) await settled(page), await page.screenshot({ path: `${shots}/brief-cards-sales-${theme}-${width}.png`, fullPage: true });
      await text.getByLabel('J’ai lu ce texte et je le garde tel quel.').check();
      assert.equal(await allow.isDisabled(), false);
      assert.deepEqual(errors, []);
      await page.close();

      const maintenance = await page0(browser, { theme, width });
      await mountMaintenance(maintenance.page);
      assert.deepEqual(await overflow(maintenance.page), [], `${theme} ${width}: no horizontal scroll`);
      await openLine(maintenance.page, /annonce de visite/);
      if (shots) await settled(maintenance.page), await maintenance.page.screenshot({ path: `${shots}/brief-cards-maintenance-${theme}-${width}.png`, fullPage: true });
      await openLine(maintenance.page, /rapport mensuel/);
      assert.deepEqual(await overflow(maintenance.page), [], `${theme} ${width}: no horizontal scroll`);
      if (shots) await settled(maintenance.page), await maintenance.page.screenshot({ path: `${shots}/brief-cards-report-${theme}-${width}.png`, fullPage: true });
      assert.deepEqual(maintenance.errors, []);
      await maintenance.page.close();
    }
  } finally { await browser.close(); }
});

test('the slot, a client agreement, a client request and a group are decided on their cards, each refusal with its reason', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const { page, errors } = await page0(browser);
    await mountMaintenanceDecisions(page);
    const decided = (kind) => page.evaluate((kind) => window.__calls.filter((c) => c[0] === kind).map((c) => c[1]), kind);
    const deny = async (card, reason) => {
      await card.getByRole('button', { name: 'Refuser', exact: true }).click();
      assert.equal(await card.getByRole('button', { name: 'Confirmer le refus', exact: true }).isDisabled(), true, 'no reason, no refusal');
      await card.getByLabel('Votre raison, lue par l’équipe').fill(reason);
      await card.getByRole('button', { name: 'Confirmer le refus', exact: true }).click();
    };
    // The client's agreement: what accepting marks, and that the signer's name was typed by the client.
    let card = await openAnyLine(page, 'accord de client sur devis');
    await card.getByText(/^Marque ce devis comme accepté, avec pour preuve l’accord donné par C\. Petit sur la page du client\./).waitFor();
    assert.equal(await card.getByRole('button', { name: 'Refuser', exact: true }).isDisabled(), true, 'no name, no decision');
    await card.getByLabel('Votre nom').fill('Camille');
    await deny(card, 'Le client a demandé une autre date.');
    await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'quote'));
    assert.deepEqual((await decided('quote')).map((x) => [x.id, x.decision, x.reason, x.decidedBy]), [['qa1', 'decline', 'Le client a demandé une autre date.', 'Camille']]);
    // The client's request: the card names the site the work order goes to, and follows the one the owner picks.
    card = await openAnyLine(page, 'demande client reçue par lien');
    await card.getByText(/sur SITE NORD/).waitFor();
    await card.getByLabel('Site').selectOption('s2');
    await card.getByText(/sur SITE TOITURE/).waitFor();
    await deny(card, 'Hors du contrat de maintenance.');
    await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'request'));
    assert.deepEqual((await decided('request')).map((x) => [x.id, x.decision, x.reason]), [['cr1', 'reject', 'Hors du contrat de maintenance.']]);
    // The group: the card lists every item, not the sample, and Allow waits until the owner says they read the list.
    card = await openAnyLine(page, 'propositions prêtes à confirmer');
    assert.equal(await card.locator('.brief-group-items li').count(), 6);
    await card.getByText('Lisez la liste, puis cochez la case pour toutes les enregistrer.').waitFor();
    assert.equal(await card.getByRole('button', { name: 'Autoriser une fois', exact: true }).isDisabled(), true);
    await deny(card, 'Ces clients sont déjà dans un autre fichier.');
    await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'group'));
    assert.deepEqual((await decided('group')).map((x) => [x.key, x.decision, x.reason, x.expected]), [['g1', 'dismiss', 'Ces clients sont déjà dans un autre fichier.', 6]]);
    // The slot the history offers: fixed on Allow, never on a click outside the card.
    card = await openAnyLine(page, 'proche de leur délai contractuel');
    await card.getByRole('button', { name: 'Autoriser une fois', exact: true }).click();
    await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'drift'));
    assert.deepEqual((await decided('drift')).map((x) => [x.workOrderId, x.decision, x.decidedBy, typeof x.slot]), [['wo-2', 'accept', 'Camille', 'number']]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// Review 63, D4. A request typed by a client that has no site yet cannot become a work order: the card read "Crée une
// intervention corrective sur ? …" above two buttons that stayed off. It says what is missing, and for whom.
// A card in dark and light, wide and narrow: the pictures kept with a review.
async function picture(page, card, name) {
  mkdirSync(shots, { recursive: true });
  for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await page.setViewportSize({ width, height: 1000 });
    await waitForFonts(page);
    await page.waitForTimeout(400);
    await card.screenshot({ path: `${shots}/${name}-${theme}-${width}.png` });
  }
}

// Review 74. The card said it twice (its sentence, then a line above the buttons) and stopped there. It says it once,
// draws no empty list of sites, and offers the next step: a site for this client. Once the site exists the same
// card can be allowed, on that site.
for (const [locale, w] of [['fr', { line: 'demande client reçue par lien', said: 'Garage Lemoine n’a pas encore de site. Ajoutez d’abord un site à ce client : cette demande pourra alors devenir une intervention corrective. Rien n’est envoyé d’ici.', allow: 'Autoriser une fois', name: 'Votre nom',
  add: 'Ajouter un site à Garage Lemoine', twice: /aucun site où créer/, field: 'Site', then: 'Crée une intervention corrective sur ATELIER à partir de la demande saisie par ce client sur sa page. Rien n’est envoyé d’ici.' }],
  ['en', { line: 'client request received by link', said: 'Garage Lemoine has no site yet. Add a site for this client first: this request can then become a corrective work order. Nothing is sent from here.', allow: 'Allow once', name: 'Your name',
    add: 'Add a site for Garage Lemoine', twice: /no site to create/, field: 'Site', then: 'Creates a corrective work order on ATELIER from the request this client typed on its page. Nothing is sent from here.' }]])
  test(`a client's request with no site to put it on says so once, names the client, and offers to add the site (${locale})`, { skip: !url, timeout: 120000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
    try {
      const { page, errors } = await page0(browser);
      await mountMaintenanceDecisions(page, { noSite: true, locale });
      const card = await openAnyLine(page, w.line);
      await card.getByText(w.said, { exact: true }).waitFor();
      assert.doesNotMatch((await card.innerText()).replace(/\s+/g, ' '), / \?(\s|$)|sur \?|on \?/);
      // No list of sites is offered when there is none to choose: no field, and no label for one.
      assert.deepEqual([await card.locator('select').count(), await card.getByText(w.field, { exact: true }).count()], [0, 0]);
      // It is said once: the sentence stands alone, with no second line above the buttons.
      assert.deepEqual([await card.locator('.approval-card__missing').count(), w.twice.test(await card.innerText())], [0, false]);
      // With the owner's name in, the card still cannot be allowed: there is no site to create the work order on.
      await card.getByLabel(w.name).fill('Camille');
      assert.equal(await card.getByRole('button', { name: w.allow, exact: true }).isDisabled(), true);
      assert.deepEqual(await page.evaluate(() => window.__calls.filter((c) => c[0] === 'request')), []);
      assert.deepEqual(errors, []);
      if (shots) await picture(page, card, `request-no-site-${locale}`);
      // The next step is on the card: a site for this client. The screen is asked to open it for that client.
      await card.getByRole('button', { name: w.add, exact: true }).click();
      assert.deepEqual(await page.evaluate(() => window.__calls), [['add-site', 'c1']]);
      // The site saved, the card names it, offers no more to add one, and can be allowed on it.
      await page.evaluate(() => { window.__sites.value = [{ id: 's9', name: 'ATELIER', clientId: 'c1' }]; });
      await card.getByText(w.then, { exact: true }).waitFor();
      assert.deepEqual([await card.getByRole('button', { name: w.add, exact: true }).count(), await card.locator('select').inputValue()], [0, 's9']);
      await card.getByRole('button', { name: w.allow, exact: true }).click();
      await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'request'));
      assert.deepEqual(await page.evaluate(() => { const [kind, d] = window.__calls.at(-1); return [kind, d.id, d.decision, d.confirmed, d.decidedBy, d.siteId]; }), ['request', 'cr1', 'accept', true, 'Camille', 's9']);
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });

test('the slot, agreement, request and group cards read well in dark and light, wide and narrow', { skip: !url, timeout: 240000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    if (shots) mkdirSync(shots, { recursive: true });
    for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
      const { page, errors } = await page0(browser, { theme, width });
      await mountMaintenanceDecisions(page);
      for (const [name, file] of [['accord de client sur devis', 'agreement'], ['demande client reçue par lien', 'request'], ['propositions prêtes à confirmer', 'group'], ['proche de leur délai contractuel', 'slot']]) {
        const card = await openAnyLine(page, name);
        await card.getByLabel('Votre nom').fill('Camille');
        if (file === 'request') await card.getByRole('button', { name: 'Refuser', exact: true }).click();
        await settled(page);
        assert.deepEqual(await overflow(page), [], `${theme} ${width} ${file}: nothing past the right edge`);
        if (shots) await page.locator('.brief-line').filter({ has: card }).screenshot({ path: `${shots}/maintenance-${file}-${theme}-${width}.png` });
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});

// Review 30, item 14: a slot is still to come by the clock, not only by the day. A slot this morning, offered when the
// card is read at noon, has passed: the card says so in the owner's language and cannot be allowed, as main would refuse.
test('a slot that has passed by the clock cannot be allowed, and the card says why', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    if (shots) mkdirSync(shots, { recursive: true });
    for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
      const { page, errors } = await page0(browser, { theme, width });
      await page.evaluate(() => { window.__driftSlot = Date.now() - 3600000; });
      await mountMaintenanceDecisions(page);
      const card = await openAnyLine(page, 'proche de leur délai contractuel');
      await card.getByLabel('Votre nom').fill('Camille');
      await card.getByText('Ce créneau est passé : choisissez un créneau à venir.').waitFor();
      assert.equal(await card.getByRole('button', { name: 'Autoriser une fois', exact: true }).isDisabled(), true);
      await settled(page);
      assert.deepEqual(await overflow(page), [], `${theme} ${width}: nothing past the right edge`);
      if (shots) await page.locator('.brief-line').filter({ has: card }).screenshot({ path: `${shots}/maintenance-slot-past-${theme}-${width}.png` });
      assert.deepEqual(await page.evaluate(() => window.__calls.filter((c) => c[0] === 'drift')), []);
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});

test('a refusal is in the brief\'s history with its reason, and on the proposal prepared again for that case', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const { page, errors } = await page0(browser);
    await mountSales(page);
    const history = page.locator('.brief-section--done .brief-line__head').filter({ hasText: 'refusée' });
    await history.click();
    await page.locator('.brief-section--done').getByText('Refusée : Déjà relancé par téléphone. · par Camille', { exact: true }).waitFor();
    await openLine(page, /Relances d’offres/);
    await page.getByText(/^Refusée avant, le .+ : Le client a demandé d’attendre janvier\.$/).waitFor();
    // Review 25: the brief's sections stand 32 px apart, more than the lines inside them. Review 28: in the sales brief
    // they sit in .brief-lines, which kept 24 px; measured between the sections themselves, as drawn.
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.brief')).rowGap), '32px');
    const apart = await page.evaluate(() => {
      const sections = [...document.querySelectorAll('.brief-lines > *')].filter((el) => el.getBoundingClientRect().height > 0);
      return sections.slice(1).map((el, i) => Math.round(el.getBoundingClientRect().top - sections[i].getBoundingClientRect().bottom));
    });
    assert.ok(apart.length >= 2, `sections measured: ${apart}`);
    assert.deepEqual([...new Set(apart)], [32], 'each section 32 px from the next');
    await page.close();

    const maintenance = await page0(browser);
    await mountMaintenanceDecisions(maintenance.page);
    await maintenance.page.locator('.brief-section--done .brief-line__head').filter({ hasText: 'refusée' }).click();
    const done = maintenance.page.locator('.brief-section--done');
    await done.getByText('Refusée : Le client préfère être appelé. · par Camille', { exact: true }).waitFor();
    await done.getByText('Semaine du 14 décembre', { exact: true }).waitFor();
    await done.getByText('Refusée : Semaine de fermeture. · par Camille', { exact: true }).waitFor();
    if (shots) await done.screenshot({ path: `${shots}/maintenance-declined-history.png` });
    assert.deepEqual([...errors, ...maintenance.errors], []);
  } finally { await browser.close(); }
});

test('a decision main refuses says why on the card it was made on, in both briefs', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const { page, errors } = await page0(browser);
    await mountSales(page);
    const text = await openLine(page, /Relances d’offres/);
    await text.getByLabel('Votre nom, pour le journal').fill('Camille');
    await text.getByLabel('J’ai lu ce texte et je le garde tel quel.').check();
    await page.evaluate(() => { window.__refuse = 'Choose a day within a year.'; });
    await text.getByRole('button', { name: 'Autoriser une fois', exact: true }).click();
    await text.locator('.approval-card__error').getByText('Choisissez un jour dans l’année qui vient.', { exact: true }).waitFor();
    assert.equal(await page.locator('.brief > .brief-error, .brief-error').filter({ hasText: 'Choisissez un jour' }).count(), 0, 'said on the card, not at the top');
    await page.close();

    const maintenance = await page0(browser);
    await mountMaintenanceDecisions(maintenance.page);
    const slot = await openAnyLine(maintenance.page, 'proche de leur délai contractuel');
    await slot.getByLabel('Votre nom').fill('Camille');
    await maintenance.page.evaluate(() => { window.__refuse = 'Choose a slot within a year.'; });
    await slot.getByRole('button', { name: 'Autoriser une fois', exact: true }).click();
    await slot.locator('.approval-card__error').getByText('Choisissez un créneau dans l’année qui vient.', { exact: true }).waitFor();
    assert.deepEqual([...errors, ...maintenance.errors], []);
  } finally { await browser.close(); }
});

// Review 28, item 5: letting a client's next reports be published without asking is a standing approval, granted on
// its card, which says what it covers; Deny keeps asking, with the owner's reason sent to main; stopping it is one click.
async function mountPublishedReport(page, { standing = false } = {}) {
  await page.evaluate(async (standing) => {
    const source = await fetch('/src/components/company/CompanyMaintenanceBrief.vue').then((r) => r.text());
    const { createApp, h } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
    const { default: Brief } = await import('/src/components/company/CompanyMaintenanceBrief.vue');
    const { i18n, createI18nPlugin } = await import(source.match(/from ["']([^"']*\/src\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
    i18n.setLocale('fr');
    const now = Date.now(), calls = (window.__calls = []);
    const report = { type: 'report', id: 'r1', clientId: 'c1', client: 'ACME', label: 'ACME · 2026-11', period: { key: '2026-11' }, counts: { requested: 4, finished: 3, open: 1 },
      published: true, auto: false, decidedBy: 'Camille', decidedAt: now - 3600000, standing };
    const api = new Proxy({
      brief: async () => ({ generatedAt: now, since: now - 86400000, seenAt: null, empty: false, sections: { arrived: [], decide: [], unplaced: [], watch: [],
        done: [{ code: 'reports_published', count: 1, params: {}, refs: [report] }] } }),
      reports: async (...args) => { calls.push(['reports', ...args.slice(1)]); return { standing: args[2]?.enabled === true }; },
      onChanged: () => () => {},
    }, { get: (target, name) => target[name] ?? (async () => ({})) });
    window.electronAPI = { db: { gmao: api } };
    createApp({ render: () => h(Brief, { companyId: 'maintenance', roles: ['CEO'] }) }).use(createI18nPlugin()).mount('#app');
  }, standing);
  await page.locator('.brief-section--done .brief-line__head').first().click();
  return page.locator('.brief-section--done .brief-item').filter({ hasText: 'ACME' });
}
const standingCalls = (page) => page.evaluate(() => window.__calls.filter((c) => c[1] === 'setStanding').map((c) => c[2]));

test('a standing approval of a client\'s reports is granted or declined on its card, which says what it covers', { skip: !url, timeout: 180000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    if (shots) mkdirSync(shots, { recursive: true });
    const { page, errors } = await page0(browser);
    const item = await mountPublishedReport(page);
    const open = item.getByRole('button', { name: 'Publier les prochains sans me consulter' });
    await open.waitFor();
    assert.equal(await item.locator('.approval-card').count(), 0, 'nothing is granted by the button itself');
    await open.click();
    const card = item.locator('.approval-card');
    await card.waitFor();
    assert.equal(await open.getAttribute('aria-expanded'), 'true');
    assert.match(await card.locator('.approval-card__effect').textContent(), /^Publie chacun des prochains rapports mensuels de ACME sur sa page sans vous consulter\./);
    await card.getByText('Les rapports mensuels de ACME seulement : les rapports des autres clients, et tout le reste, vous attendent toujours.').waitFor();
    // Review 30, item 6: a standing approval is allowed for this client, not once, and says where it is stopped.
    assert.equal(await card.getByRole('button', { name: 'Autoriser pour ce client' }).isDisabled(), true, 'a name first');
    assert.doesNotMatch(await card.innerText(), /une fois|ne peut pas être annulé|Modifiable ensuite/, 'nothing of a one-time decision');
    await card.getByText('Vous pouvez l’arrêter à tout moment depuis le rapport de ce client.', { exact: true }).waitFor();
    await item.getByLabel('Votre nom').fill('Camille');
    // Declined with a reason: main keeps it, nothing is granted, and the card closes.
    await card.getByRole('button', { name: 'Refuser', exact: true }).click();
    await card.getByLabel('Votre raison, lue par l’équipe').fill('Je relis encore chaque mois.');
    await card.getByRole('button', { name: 'Confirmer le refus' }).click();
    await page.getByText('Les prochains rapports de ce client vous seront proposés.').waitFor();
    await item.locator('.approval-card').waitFor({ state: 'detached' });
    // Granted on the card.
    await open.click();
    await card.getByRole('button', { name: 'Autoriser pour ce client' }).click();
    await page.getByText(/Les prochains rapports de ce client seront publiés sans vous consulter/).waitFor();
    assert.deepEqual(await standingCalls(page), [
      { clientId: 'c1', enabled: false, declined: true, reason: 'Je relis encore chaque mois.', enabledBy: 'Camille' },
      { clientId: 'c1', enabled: true, confirmed: true, enabledBy: 'Camille' }]);
    assert.deepEqual(errors, []);
    await page.close();
    // Stopped in one click, from the client's report.
    const stopped = await page0(browser);
    const standingItem = await mountPublishedReport(stopped.page, { standing: true });
    // Review 30, item 13: under the name of whoever stops it.
    assert.equal(await standingItem.getByRole('button', { name: 'Me redemander pour ce client' }).isDisabled(), true, 'a name first');
    await standingItem.getByLabel('Votre nom').fill('Camille');
    await standingItem.getByRole('button', { name: 'Me redemander pour ce client' }).click();
    assert.deepEqual(await standingCalls(stopped.page), [{ clientId: 'c1', enabled: false, enabledBy: 'Camille' }]);
    await stopped.page.close();
    for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
      const shown = await page0(browser, { theme, width });
      const at = await mountPublishedReport(shown.page);
      await at.getByRole('button', { name: 'Publier les prochains sans me consulter' }).click();
      await at.locator('.approval-card').waitFor();
      await at.getByLabel('Votre nom').fill('Camille');
      await settled(shown.page);
      assert.deepEqual(await overflow(shown.page), [], `${theme} ${width}: nothing past the right edge`);
      if (shots) await at.screenshot({ path: `${shots}/maintenance-standing-${theme}-${width}.png` });
      assert.deepEqual(shown.errors, []);
      await shown.page.close();
    }
  } finally { await browser.close(); }
});
