// The Maintenance entry (docs/TEAM_OUTCOMES.md), once its third gap: a report's finding becomes a quote.
//
// A finding proposed to the sales team is priced there, and the work the customer accepts comes back on the work
// order the finding was made on (test/maintenance-finding-to-sales.browser.test.mjs). What was still missing is the
// end of that road. The work order said nothing of the sale: it offered a quote that main then refused, and its
// invoice started at zero, so the owner retyped a price that was on record in another team. A price typed twice is
// how an invoice comes to differ from what the customer signed.
//
// Here the work order says who sets its price while the case is followed, then what the customer agreed to, what
// that amount is and its proof; and its invoice starts from that amount. Every figure is the one main reads from
// the sales case (test/fixtures/company/quote-findings.js holds that reading to a real database).
import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { standInRecordFlow } from './helpers/record-flow.mjs';
import { waitForFonts } from './helpers/fonts-loaded.mjs';

const url = process.env.BONZAI_UI_URL, shots = process.env.BONZAI_SHOTS_DIR;

// The sales team's cases on three work orders, as main sends them with the rest of the dossier's records.
const SOLD = {
  // wo1: followed at the sales team, priced, not yet accepted. wo4: followed, no price yet.
  pricing: [
    { workOrderId: 'wo1', teamId: 'ventes', team: 'Ventes Froid', caseId: 'c1', stage: 'proposal', amountCents: 480000, amountBasis: 'ht', handed: false },
    { workOrderId: 'wo4', teamId: 'ventes', team: 'Ventes Froid', caseId: 'c4', stage: 'enquiry', amountCents: null, amountBasis: 'ht', handed: false },
  ],
  // wo2: accepted and back on its work order, before tax. wo3: the same with a price the case says includes tax.
  agreed: [
    { workOrderId: 'wo2', teamId: 'ventes', team: 'Ventes Froid', caseId: 'c2', amountCents: 480000, amountBasis: 'ht', evidenceReference: 'Bon pour accord du 02/12', takenAt: 1, fromFinding: true },
    { workOrderId: 'wo3', teamId: 'ventes', team: 'Ventes Froid', caseId: 'c3', amountCents: 120000, amountBasis: 'ttc', evidenceReference: 'Devis signé le 05/12', takenAt: 1, fromFinding: false },
  ],
};
const WORDS = {
  fr: { quote: 'Préparer un devis', pricing: 'Prix fixé par l’équipe Ventes Froid', why: 'Tant que cette équipe suit le dossier, aucun devis n’est préparé ici.', none: 'Pas encore de prix',
    sold: 'Vendu par l’équipe Ventes Froid', proof: 'Accord du client : Bon pour accord du 02/12', proofTtc: 'Accord du client : Devis signé le 05/12',
    ht: /^4[\s  ]800,00[\s  ]€ HT$/, ttc: /^1[\s  ]200,00[\s  ]€ TTC$/, next: 'Continuer', step: 'Préparer la facture', amount: 'Montant HT (€)',
    from: 'Le montant part de ce que le client a accepté.', enter: 'Ce prix n’est pas exprimé hors taxes : saisissez le montant HT.', save: 'Enregistrer',
    rate: 'TVA (%)', rateMissing: 'Taux de TVA manquant', rateNone: 'Aucun devis ni contrat ne donne le taux de TVA de ces travaux : saisissez-le.', rateEnter: 'Saisissez le taux de TVA pour enregistrer la facture.', total: /^5[\s  ]208,00[\s  ]€$/ },
  en: { quote: 'Prepare quote', pricing: 'Price set by Ventes Froid', why: 'While that team follows the case, no quote is prepared here.', none: 'No price yet',
    sold: 'Sold by Ventes Froid', proof: 'Customer’s agreement: Bon pour accord du 02/12', proofTtc: 'Customer’s agreement: Devis signé le 05/12',
    ht: /^€4,800\.00 excl\. VAT$/, ttc: /^€1,200\.00 incl\. VAT$/, next: 'Continue', step: 'Prepare invoice', amount: 'Amount excluding VAT (€)',
    from: 'The amount starts from what the customer agreed to.', enter: 'This price is not given before tax: enter the amount excluding VAT.', save: 'Save',
    rate: 'VAT (%)', rateMissing: 'VAT rate missing', rateNone: 'No quote and no contract give the VAT rate for this work: enter it.', rateEnter: 'Enter the VAT rate to save the invoice.', total: /^€5,208\.00$/ },
};

async function maintenance(browser, { locale = 'fr', theme = 'dark', width = 1440, sold = SOLD, contractRate = null, view = 'cockpit' } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 1000 }, timezoneId: 'America/Martinique', locale: 'fr-FR' });
  const page = await context.newPage(), errors = [];
  await standInRecordFlow(page); // an open work order's dossier reads its follow-up from the bridge
  page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"></head><body style="margin:0;background:var(--bz-bg);color:var(--bz-fg);font-family:var(--bz-font-body)"><div id="app"></div></body></html>`);
  await page.evaluate(async ({ locale, sold, contractRate, view: initialView }) => {
    const source = await fetch('/src/components/company/CompanyGmao.vue').then((r) => r.text());
    const { createApp, h, reactive, ref } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
    const { default: View } = await import('/src/components/company/CompanyGmao.vue');
    const { i18n, createI18nPlugin } = await import(source.match(/from ["']([^"']*\/src\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
    i18n.setLocale(locale);
    const now = Date.now(), zone = 'America/Martinique';
    const order = (id, title, fields) => ({ id, workOrderNumber: `OT-2027-00${id.slice(-1)}`, title, siteId: 's1', priority: 'P2', type: 'corrective', reportedAt: now - 86400000, durationMinutes: 60, assigneeHuman: 'Lucas Bernard', timeZone: zone, quoteStatus: 'not_required', ...fields });
    const data = reactive({
      timeZone: zone, contract: { name: 'Opérations', timezone: zone }, kpis: {}, duty: { zone, hours: null }, onCall: [],
      clients: [{ id: 'a', name: 'Ateliers Martin', email: 'sophie@example.invalid' }], suppliers: [],
      // The site has no contract unless the test gives it one, with the rate of tax the contract holds.
      serviceContracts: contractRate == null ? [] : [{ id: 'k1', clientId: 'a', name: 'Contrat Martin', vatRate: contractRate, settings: {} }],
      sites: [{ id: 's1', clientId: 'a', name: 'Siège · Fort-de-France', active: true, timeZone: zone, serviceContractId: contractRate == null ? null : 'k1' }],
      assets: [], plans: [], procurements: [], quotes: [], invoices: [], documents: [], events: [], attachmentSheets: [], notifications: [], handoffs: [], documentIntake: [], outbox: [],
      workOrders: [
        order('wo1', 'Bruit anormal en toiture', { status: 'assigned', scheduledAt: now + 86400000 }),
        // Work done, accepted by the client and closed. Main marks sold work "to invoice" there (quote-findings.js): what comes next is the invoice.
        order('wo2', 'Compresseur à remplacer', { status: 'completed', completedAt: now - 3600000, serviceAcceptance: true, serviceAcceptanceReceivedAt: now - 3600000, closureStatus: 'closed', billingStatus: 'ready_to_invoice' }),
        order('wo3', 'Remplacement de la CTA', { status: 'completed', completedAt: now - 3600000, serviceAcceptance: true, serviceAcceptanceReceivedAt: now - 3600000, closureStatus: 'closed', billingStatus: 'ready_to_invoice' }),
        order('wo4', 'Vanne grippée', { status: 'assigned', scheduledAt: now + 2 * 86400000 }),
        order('wo5', 'Contrôle annuel', { status: 'assigned', scheduledAt: now + 3 * 86400000 }),
      ],
      soldWork: sold,
    });
    const calls = (window.__calls = []);
    const store = new Proxy({ state: { activeId: 'maintenance', companies: [] } }, { get: (target, name) => target[name] ?? (typeof name === 'string' ? async (...args) => { calls.push({ action: name, args }); return {}; } : undefined) });
    const view = ref(null);
    window.__open = (id) => view.value.openWorkOrder(id);
    createApp({ render: () => h(View, { ref: view, gmao: data, store, initialView }) }).use(createI18nPlugin()).mount('#app');
  }, { locale, sold, contractRate, view });
  await page.locator('.ops-cockpit, .ops, #app > *').first().waitFor();
  return { page, errors, context };
}
const sent = (page, action) => page.evaluate((name) => window.__calls.filter((c) => c.action === name).at(-1)?.args, action);
const texts = async (locator) => (await locator.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
const dossier = (page) => page.locator('dialog[open]').first();
const picture = async (page, name, locator) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await waitForFonts(page);
  // The theme's colours are faded in: a picture taken at once shows the fade.
  await page.waitForTimeout(400);
  await (locator || page).screenshot({ path: `${shots}/${name}.png` });
};

for (const locale of ['fr', 'en'])
  test(`a work order priced by the sales team says who sets its price, and offers no second quote (${locale})`, { skip: !url, timeout: 120000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
    try {
      const w = WORDS[locale], { page, errors, context } = await maintenance(browser, { locale });
      // ── Priced there: the amount the case holds so far, said with what it is, and why no quote is made here.
      await page.evaluate(() => window.__open('wo1'));
      // The work order's dossier draws from the bridge's follow-up of the record: it shows no failure of its own in
      // this page (a page with no such bridge drew "Redémarrez BonzAI pour activer le suivi des dossiers." in red).
      await dossier(page).locator('.record-flow').first().waitFor({ state: 'attached' });
      assert.equal(await dossier(page).locator('.record-error').count(), 0);
      const line = dossier(page).locator('[data-sold=pricing]');
      await line.waitFor();
      assert.deepEqual(await texts(line.locator('strong, small')), [w.pricing, w.why]);
      assert.match((await line.locator('.sold-work__amount').innerText()).trim(), w.ht);
      const quote = dossier(page).getByRole('button', { name: w.quote, exact: true });
      assert.equal(await quote.isDisabled(), true, 'one fault, one price: main would refuse this quote, so it is not offered');
      // A button that cannot be used says why, to whoever hovers it and to whoever has it read: who sets the price, and
      // that no quote is prepared here meanwhile.
      const said = await quote.evaluate((el) => (el.getAttribute('aria-describedby') || '').split(/\s+/).map((id) => document.getElementById(id)?.textContent || '').join(' ').replace(/\s+/g, ' ').trim());
      assert.equal(said.includes(w.pricing) && said.includes(w.why), true, said);
      assert.equal(await dossier(page).locator('[data-sold=agreed]').count(), 0, 'nothing is agreed yet');
      await page.keyboard.press('Escape');
      // ── Followed there with no price yet: said as that, never as zero.
      await page.evaluate(() => window.__open('wo4'));
      await dossier(page).locator('[data-sold=pricing]').waitFor();
      assert.equal((await dossier(page).locator('[data-sold=pricing] .sold-work__amount').innerText()).trim(), w.none);
      assert.doesNotMatch(await dossier(page).locator('[data-sold-work]').innerText(), /0,00|0\.00/);
      assert.equal(await dossier(page).getByRole('button', { name: w.quote, exact: true }).isDisabled(), true);
      await page.keyboard.press('Escape');
      // ── A work order the sales team holds nothing on reads as it always did: a quote can be prepared.
      await page.evaluate(() => window.__open('wo5'));
      await dossier(page).getByRole('button', { name: w.quote, exact: true }).waitFor();
      assert.equal(await dossier(page).locator('[data-sold-work]').count(), 0);
      assert.equal(await dossier(page).getByRole('button', { name: w.quote, exact: true }).isDisabled(), false);
      assert.equal(await dossier(page).getByRole('button', { name: w.quote, exact: true }).getAttribute('aria-describedby'), null, 'and has no reason to give');
      assert.deepEqual(errors, []);
      await context.close();
    } finally { await browser.close(); }
  });

for (const locale of ['fr', 'en'])
  test(`sold work back on its work order shows the agreed price and its proof, and the invoice starts from it (${locale})`, { skip: !url, timeout: 120000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
    try {
      const w = WORDS[locale], { page, errors, context } = await maintenance(browser, { locale });
      await page.evaluate(() => window.__open('wo2'));
      const line = dossier(page).locator('[data-sold=agreed]');
      await line.waitFor();
      assert.deepEqual(await texts(line.locator('strong, small')), [w.sold, w.proof]);
      assert.match((await line.locator('.sold-work__amount').innerText()).trim(), w.ht);
      assert.equal(await dossier(page).locator('[data-sold=pricing]').count(), 0, 'the price is agreed: nobody is setting it any more');
      assert.equal(await dossier(page).getByRole('button', { name: w.quote, exact: true }).isDisabled(), false, 'a later finding can be priced here');
      // The banner names the step the button carries out (review 67): it read the button's own word, "Continuer".
      assert.equal((await dossier(page).locator('.ops-dossier-next h3').innerText()).trim(), w.step);
      // ── The invoice: the form opens on the agreed amount and says where it comes from.
      await dossier(page).getByRole('button', { name: new RegExp(`^${w.next}`) }).click();
      const form = page.locator('dialog[open]').filter({ has: page.locator('[data-sold=invoice]') });
      await form.locator('[data-sold=invoice]').waitFor();
      assert.equal(await form.getByLabel(w.amount, { exact: true }).inputValue(), '4800');
      assert.equal((await form.locator('[data-sold=invoice]').innerText()).trim(), w.from);
      assert.deepEqual(await texts(form.locator('[data-sold=agreed] strong, [data-sold=agreed] small')), [w.sold, w.proof], 'the record the amount is read from is named on the form');
      assert.equal(await form.locator('[data-sold=pricing]').count(), 0);
      // The lines take the form's width and push nothing out of it.
      assert.equal(await form.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true);
      // ── The rate of its tax. No quote was made here for sold work and this site has no contract: no record gives a
      // rate. The field opens empty, never on 0 %: an invoice saved at 0 % for want of a rate is wrong and looks right.
      const rate = form.getByLabel(w.rate, { exact: true }), save = form.getByRole('button', { name: w.save, exact: true });
      assert.equal(await rate.inputValue(), '');
      assert.equal((await form.locator('[data-vat-missing]').innerText()).trim(), w.rateNone);
      assert.equal((await form.locator('.ops-dossier-next strong').last().innerText()).trim(), w.rateMissing, 'no total is shown with no tax in it');
      // The invoice waits for it: the button is unavailable and says why, to whoever hovers it and to whoever has it read.
      assert.equal(await save.isDisabled(), true);
      const said = await save.evaluate((el) => (el.getAttribute('aria-describedby') || '').split(/\s+/).map((id) => document.getElementById(id)?.textContent || '').join(' ').replace(/\s+/g, ' ').trim());
      assert.equal(said.includes(w.rateMissing) && said.includes(w.rateEnter), true, said);
      await save.click({ force: true });
      await page.waitForTimeout(150);
      assert.equal(await sent(page, 'saveGmaoInvoice'), undefined, 'nothing is saved with no rate');
      // The owner enters it: the note goes, the total is the amount with its tax, and the invoice can be saved.
      await rate.fill('8.5');
      assert.equal(await form.locator('[data-vat-missing]').count(), 0);
      assert.match((await form.locator('.ops-dossier-next strong').last().innerText()).trim(), w.total);
      assert.equal(await save.isDisabled(), false);
      assert.equal(await save.getAttribute('aria-describedby'), null, 'and has no reason left to give');
      // Emptied again, it waits again, and says only what is true of an emptied field.
      await rate.fill('');
      assert.equal(await save.isDisabled(), true);
      assert.equal((await form.locator('[data-vat-missing]').innerText()).trim(), w.rateNone);
      await rate.fill('8.5');
      await save.click();
      await page.waitForFunction(() => window.__calls.some((c) => c.action === 'saveGmaoInvoice'));
      // What leaves the form is that work order's invoice, at the agreed amount and at the rate entered: the figure
      // was not retyped, and the rate is the owner's.
      const [saved] = await sent(page, 'saveGmaoInvoice');
      assert.deepEqual([saved.workOrderId, saved.subtotalCents, saved.vatRate], ['wo2', 480000, 8.5]);
      assert.deepEqual(errors, []);
      await context.close();
    } finally { await browser.close(); }
  });

test('the invoice of sold work takes the rate of its site\'s contract, and a rate of 0 % is one the owner enters', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    // ── A contract on the site holds a rate: the form opens on it, as a quote made here would, and nothing waits.
    const w = WORDS.fr, { page, errors, context } = await maintenance(browser, { contractRate: 8.5 });
    await page.evaluate(() => window.__open('wo2'));
    await dossier(page).locator('[data-sold=agreed]').waitFor();
    await dossier(page).getByRole('button', { name: new RegExp(`^${w.next}`) }).click();
    const form = page.locator('dialog[open]').filter({ has: page.locator('[data-sold=invoice]') });
    await form.locator('[data-sold=invoice]').waitFor();
    const rate = form.getByLabel(w.rate, { exact: true }), save = form.getByRole('button', { name: w.save, exact: true });
    assert.equal(await rate.inputValue(), '8.5');
    assert.equal(await form.locator('[data-vat-missing]').count(), 0);
    assert.match((await form.locator('.ops-dossier-next strong').last().innerText()).trim(), w.total);
    assert.equal(await save.isDisabled(), false);
    // Emptied, the field is not 0 %: the invoice waits, and the note does not claim that no contract gives a rate.
    await rate.fill('');
    assert.equal(await save.isDisabled(), true);
    assert.equal((await form.locator('[data-vat-missing]').innerText()).trim(), w.rateEnter);
    // 0 % is a rate when the owner enters it (reverse charge is invoiced so): it is sent as 0, and it is sent.
    await rate.fill('0');
    assert.equal(await save.isDisabled(), false);
    await save.click();
    await page.waitForFunction(() => window.__calls.some((c) => c.action === 'saveGmaoInvoice'));
    const [saved] = await sent(page, 'saveGmaoInvoice');
    assert.deepEqual([saved.workOrderId, saved.subtotalCents, saved.vatRate], ['wo2', 480000, 0]);
    assert.deepEqual(errors, []);
    await context.close();
  } finally { await browser.close(); }
});

// The contract's rate of tax is what every quote, invoice and billing line of its sites starts from. A new contract's
// field opened on 0: saved without a glance, the contract held 0 % and its invoices went out without tax. The field
// now opens empty and the rate is asked for; 0 is a rate when the owner types it, and a contract on record at 0 % stays so.
const CONTRACT = {
  fr: { add: 'Ajouter un contrat', name: 'Nom du contrat', rate: 'TVA (%)', save: 'Enregistrer', ask: 'Saisissez le taux de TVA du contrat. 0 est un taux ; un champ vide n’en est pas un.' },
  en: { add: 'Add contract', name: 'Contract name', rate: 'VAT (%)', save: 'Save', ask: "Enter the contract's VAT rate. 0 is a rate; an empty field is not one." },
};
for (const locale of ['fr', 'en'])
  test(`a new contract's rate of tax is asked for, never assumed, and 0 is a rate once typed (${locale})`, { skip: !url, timeout: 120000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
    try {
      const w = CONTRACT[locale], { page, errors, context } = await maintenance(browser, { locale, view: 'clients', contractRate: 0 });
      const form = page.locator('dialog[open] form.ops-form'), rate = form.getByLabel(w.rate, { exact: true }), saved = () => page.evaluate(() => window.__calls.filter((c) => c.action === 'saveGmaoServiceContract').map((c) => c.args[0].vatRate));
      // The contract on record at 0 % opens on 0: a rate someone entered is not taken for a missing one.
      await page.getByRole('button', { name: /Contrat Martin/ }).first().click();
      await rate.waitFor();
      assert.equal(await rate.inputValue(), '0');
      await page.keyboard.press('Escape');
      // A new contract: the field is empty and required.
      await page.getByRole('button', { name: w.add, exact: true }).first().click();
      await rate.waitFor();
      assert.deepEqual([await rate.inputValue(), await rate.evaluate((el) => el.required)], ['', true]);
      await form.getByLabel(w.name, { exact: true }).fill('Contrat annuel');
      // Sent empty, whichever way the form is sent, nothing is saved and the form says what it waits for.
      await form.getByRole('button', { name: w.save, exact: true }).click();
      await form.evaluate((el) => el.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true })));
      await form.getByRole('alert').waitFor();
      assert.deepEqual([(await form.getByRole('alert').innerText()).trim(), await saved()], [w.ask, []]);
      // The form asking for the rate, in both themes and at both widths.
      if (shots) for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
        await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
        await page.setViewportSize({ width, height: 1000 });
        assert.ok(await page.locator('dialog[open]').evaluate((el) => el.scrollWidth <= el.clientWidth), `${theme}/${width}: the form fits`);
        await picture(page, `contract-rate-asked-${locale}-${theme}-${width}`, page.locator('dialog[open]'));
      }
      // 0 typed is a rate: the contract is saved at 0 %.
      await rate.fill('0');
      await form.getByRole('button', { name: w.save, exact: true }).click();
      await page.waitForFunction(() => window.__calls.some((c) => c.action === 'saveGmaoServiceContract'));
      assert.deepEqual(await saved(), [0]);
      assert.deepEqual(errors, []);
      await context.close();
    } finally { await browser.close(); }
  });

test('a price the case gives with tax is shown as it is, and the invoice\'s before-tax amount is left for the owner', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const w = WORDS.fr, { page, errors, context } = await maintenance(browser);
    await page.evaluate(() => window.__open('wo3'));
    const line = dossier(page).locator('[data-sold=agreed]');
    await line.waitFor();
    assert.deepEqual(await texts(line.locator('strong, small')), [w.sold, w.proofTtc]);
    assert.match((await line.locator('.sold-work__amount').innerText()).trim(), w.ttc);
    await dossier(page).getByRole('button', { name: new RegExp(`^${w.next}`) }).click();
    const form = page.locator('dialog[open]').filter({ has: page.locator('[data-sold=invoice]') });
    await form.locator('[data-sold=invoice]').waitFor();
    // 1 200 € with tax is not 1 200 € before tax, and no rate is on record to undo it with: nothing is prefilled.
    assert.equal(await form.getByLabel(w.amount, { exact: true }).inputValue(), '0');
    assert.equal((await form.locator('[data-sold=invoice]').innerText()).trim(), w.enter);
    assert.match((await form.locator('[data-sold=agreed] .sold-work__amount').innerText()).trim(), w.ttc);
    assert.deepEqual(errors, []);
    await context.close();
  } finally { await browser.close(); }
});

test('the sold work reads in both themes and at both widths, on the work order and on its invoice', { skip: !url || !shots, timeout: 240000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    for (const theme of ['dark', 'light']) for (const width of [1440, 720]) for (const locale of ['fr', 'en']) {
      const w = WORDS[locale], { page, errors, context } = await maintenance(browser, { locale, theme, width });
      for (const [id, name] of [['wo1', 'pricing'], ['wo2', 'agreed']]) {
        await page.evaluate((id) => window.__open(id), id);
        const line = dossier(page).locator('[data-sold-work]');
        await line.waitFor();
        await line.scrollIntoViewIfNeeded();
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${name} ${locale} ${theme} ${width}: no horizontal scroll`);
        assert.equal(await line.evaluate((el) => { const box = el.getBoundingClientRect(), host = el.closest('dialog').getBoundingClientRect(); return box.left >= host.left - 1 && box.right <= host.right + 1; }), true, `${name} ${locale} ${theme} ${width}: the lines stay inside the dossier`);
        await picture(page, `sold-work-${name}-${locale}-${theme}-${width}`, dossier(page));
        if (id === 'wo2') {
          await dossier(page).getByRole('button', { name: new RegExp(`^${w.next}`) }).click();
          const form = page.locator('dialog[open]').filter({ has: page.locator('[data-sold=invoice]') });
          await form.locator('[data-sold=invoice]').waitFor();
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `invoice ${locale} ${theme} ${width}: no horizontal scroll`);
          await picture(page, `sold-work-invoice-${locale}-${theme}-${width}`, form);
          await page.keyboard.press('Escape');
        }
        await page.keyboard.press('Escape');
      }
      assert.deepEqual(errors, []);
      await context.close();
    }
  } finally { await browser.close(); }
});
