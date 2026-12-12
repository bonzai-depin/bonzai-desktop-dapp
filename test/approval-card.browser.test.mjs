import test from 'node:test';
// Loaded at the top: BONZAI_UI_URL is then read without a trailing slash.
import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

// The owner decides a waiting action from its card in the review inbox. The card says what the action does, shows
// its exact arguments, whether it can be undone and what leaves the device, and offers only the choices the action
// allows: a payment or a message is allowed once, internal work of a task can be allowed for the task, a figure
// missing keeps it from being allowed, and a denial goes with the owner's reason to the team.
const url = process.env.BONZAI_UI_URL;
const shots = process.env.BONZAI_SHOTS_DIR;
const approvals = [
  { id: 'save', issueId: 'task-1', role: 'Paralegal', action: { type: 'casework.saveRecord', recordId: 'case-7', input: { title: 'Dossier Martin', note: 'Pièces reçues le 9 décembre.' } } },
  { id: 'mail', issueId: 'task-1', role: 'Paralegal', action: { type: 'email.send', to: 'client@example.com', subject: 'Votre devis', body: 'Bonjour,\nVoici le devis demandé.\nCordialement' } },
  // QuickBooks is sent the payload: its TotalAmt is the amount paid (review 28).
  { id: 'pay', role: 'Finance', action: { type: 'qbo.payBill', supplierName: 'Atelier Durand', currency: 'EUR', payload: { VendorRef: { value: '7' }, TotalAmt: 1250 } } },
  { id: 'nopay', role: 'Finance', action: { type: 'qbo.payBill', supplierName: 'Atelier Durand' } },
  // A move whose contract emails the client at once, as main reports it, and a subscription billed at its price.
  { id: 'notify', issueId: 'task-1', role: 'Dispatcher', requestedBy: 'Statut client ACME', consequences: { emails: { client: 'ACME Facility', channels: ['email'], status: 'acknowledged' } },
    action: { type: 'gmao.transitionWorkOrder', workOrderId: 'wo-1', status: 'acknowledged' } },
  { id: 'subscribe', role: 'Finance', requestedBy: 'Abonnement cabinet', action: { type: 'stripe.createSubscription', customerId: 'cus_Martin', priceId: 'price_1Q2w3E', amount: 49, currency: 'EUR' } },
  // Review 30: a refund whose currency the gate took from the team's ledger, and a charge of 0.
  { id: 'kyoto', role: 'Finance', requestedBy: 'Remboursement Kyoto', action: { type: 'stripe.refund', chargeId: 'ch_3Kyoto', amount: 48000, currency: 'JPY', currencyFrom: 'ledger' } },
  { id: 'zero', role: 'Finance', requestedBy: 'Prélèvement vide', action: { type: 'stripe.chargeOnFile', customerId: 'cus_Martin', amount: 0, currency: 'EUR' } },
  // Review 32: an agent's save of a supplier whose email two teams' records disagree on, as main reports it.
  // Review 63, D3: with the name the supplier is filed under, as main reads it for the queue.
  { id: 'supplier', issueId: 'task-1', role: 'Buyer', requestedBy: 'Fiche Froid Express', consequences: { disputes: [{ subject: 'Froid Express', fact: 'email' }] }, onFile: [{ id: 'sup-1', name: 'Froid Express' }],
    action: { type: 'purchasing.saveSupplier', recordId: 'sup-1', input: { id: 'sup-1', name: 'Froid Express Caraïbes', contacts: [{ channel: 'email', address: 'achats@froidexpress-caraibes.example' }] } } },
  // Review 34: an agent's contract profile that bills as another SIREN, as main reports what it does to the register.
  { id: 'siren', issueId: 'task-1', role: 'Billing', requestedBy: 'Conditions Nord', consequences: { register: { from: '552100554', to: '732829320', joins: ['Atelier Nord'], leaves: ['Maintenance Sud'], closes: 1 } },
    action: { type: 'billing.saveContractProfile', input: { id: 'prof-1', name: 'Conditions', issuer: { name: 'Nord Services SAS', registration: '732829320' } } } },
  // Arguments the owner reads under their labels, in words: never the agent's keys and raw values.
  { id: 'sale', issueId: 'task-1', role: 'Sales', requestedBy: 'Relance Atelier', action: { type: 'sales.saveRecord', input: { type: 'opportunity', stage: 'proposal', title: 'Contrat annuel', amountCents: 1200000, nextAt: Date.UTC(2026, 11, 31, 9), confirmed: true } } },
];

async function mount(page, { theme = 'dark', locale = 'en', settle = false } = {}) {
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:var(--bz-space-6);background:var(--bz-canvas);color:var(--bz-fg);font-family:var(--bz-font-body)}</style></head><body><div id="app"></div></body></html>`);
  await page.evaluate(async ({ approvals, locale, settle }) => {
    window.fixture = { decisions: [] };
    window.electronAPI = { db: { companyIntake: { snapshot: async () => ({}) } } };
    const source = await fetch('/src/components/company/CompanyInbox.vue').then((r) => r.text());
    const vue = source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
    const { createApp, reactive } = await import(vue);
    const { default: Inbox } = await import('/src/components/company/CompanyInbox.vue');
    const { i18n, createI18nPlugin } = await import('/src/i18n/index.js');
    i18n.setLocale(locale);
    window.fixture.i18n = i18n;
    const state = reactive({ approvals, issues: [], gmao: {} });
    const store = {
      approve: async (id, scope) => { window.fixture.decisions.push(['allow', id, scope]); },
      reject: async (id, reason) => { window.fixture.decisions.push(['deny', id, reason]); },
    };
    createApp(Inbox, { state, charter: { id: 'cabinet', name: 'Cabinet Martin' }, store }).use(createI18nPlugin()).mount('#app');
    // Settled decisions leave the queue, as they do in the app, when the test follows what comes next.
    if (settle) for (const name of ['approve', 'reject']) { const record = store[name]; store[name] = async (id, value) => { await record(id, value); state.approvals.splice(state.approvals.findIndex((a) => a.id === id), 1); }; }
  }, { approvals, locale, settle });
}
const open = (page, title) => page.locator('.inbox-item').filter({ hasText: title }).first().click();

test('each waiting action shows its effect, its arguments, and only the choices it allows', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
    await mount(page);
    const card = page.locator('.approval-card');

    // Internal work of a task: saved here, can be changed, allowed for the task.
    await open(page, 'Save a work order record');
    await card.getByText('Saved in this team’s records on this device, where it can be changed afterwards. Nothing leaves it.').waitFor();
    await card.getByText('Pièces reçues le 9 décembre.', { exact: true }).waitFor();
    await card.getByText('Can be changed afterwards', { exact: true }).waitFor();
    await card.getByText('Nothing leaves this device.', { exact: true }).waitFor();
    await card.getByRole('button', { name: 'Allow for this task' }).click();
    await page.waitForFunction(() => window.fixture.decisions.length === 1);

    // A message: who receives it, its subject and body, allowed once, never for the task.
    await open(page, 'Votre devis');
    await card.getByText('Sends what is shown below to client@example.com. A message sent cannot be taken back.').waitFor();
    for (const value of ['client@example.com', 'Votre devis']) assert.ok(await card.getByText(value, { exact: true }).count() >= 1, value);
    await card.locator('.approval-card__args').getByText(/Voici le devis demandé/).waitFor();
    await card.getByText('Cannot be undone', { exact: true }).waitFor();
    await card.getByText('Allowed once each time: it leaves this device or cannot be undone.').waitFor();
    assert.equal(await card.getByRole('button', { name: 'Allow for this task' }).count(), 0, 'a message is never allowed for a task');
    // Denied with the owner's reason, never without one.
    await card.getByRole('button', { name: 'Deny', exact: true }).click();
    const confirm = card.getByRole('button', { name: 'Confirm denial' });
    assert.equal(await confirm.isDisabled(), true, 'no reason, no denial');
    await card.getByLabel('Your reason, read by the team').fill('Attendre la signature du client.');
    await confirm.click();
    await page.waitForFunction(() => window.fixture.decisions.length === 2);

    // A payment with its amount and currency, allowed once; one with no amount or currency cannot be allowed.
    const payments = page.locator('.inbox-item').filter({ hasText: 'Pay bill' });
    assert.equal(await payments.count(), 2);
    for (let i = 0; i < 2; i++) {
      await payments.nth(i).click();
      await card.getByText('Moves money as shown below. A payment cannot be taken back once made.').waitFor();
      await card.getByText('Atelier Durand', { exact: true }).waitFor();
      await card.getByText('Leaves this device for QuickBooks: what is shown above.').waitFor();
      if (await card.getByText('€1,250.00', { exact: true }).count()) {
        await card.getByRole('button', { name: 'Allow once', exact: true }).click();
        await page.waitForFunction(() => window.fixture.decisions.some((d) => d[1] === 'pay'));
      } else {
        await card.getByText('This payment has no amount: it cannot be allowed.').waitFor();
        await card.getByText('This amount has no currency: it cannot be allowed.').waitFor();
        assert.equal(await card.getByRole('button', { name: 'Allow once', exact: true }).isDisabled(), true, 'no amount, no payment');
      }
    }

    assert.deepEqual(await page.evaluate(() => window.fixture.decisions), [
      ['allow', 'save', 'task'], ['deny', 'mail', 'Attendre la signature du client.'], ['allow', 'pay', 'once'],
    ]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('the approval card reads well in dark and light, wide and narrow, in every language', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    if (shots) mkdirSync(shots, { recursive: true });
    for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
      const page = await browser.newPage({ viewport: { width, height: 1000 } }), errors = [];
      page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
      await mount(page, { theme });
      await open(page, 'Votre devis');
      await page.locator('.approval-card').waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
      if (shots) await page.screenshot({ path: `${shots}/approval-card-${theme}-${width}.png`, fullPage: true });
      // A payment missing its figures: the lines saying what it lacks fit too.
      const lacking = page.locator('.approval-card').getByText('This amount has no currency: it cannot be allowed.');
      for (let i = 0; i < 2 && !(await lacking.count()); i++) {
        await page.locator('.inbox-item').filter({ hasText: 'Pay bill' }).nth(i).click();
        await page.locator('.approval-card').getByText('Atelier Durand', { exact: true }).waitFor();
      }
      await lacking.waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll with missing figures`);
      if (shots) await page.screenshot({ path: `${shots}/approval-card-missing-${theme}-${width}.png`, fullPage: true });
      // Denying: the reason, the line saying why Confirm is off, and the two buttons fit too.
      await page.locator('.approval-card').getByRole('button', { name: 'Deny', exact: true }).click();
      await page.locator('.approval-card').getByText('Write your reason first.').waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll while denying`);
      if (shots) await page.screenshot({ path: `${shots}/approval-card-deny-${theme}-${width}.png`, fullPage: true });
      await page.locator('.approval-card').getByRole('button', { name: 'Cancel', exact: true }).click();
      // A move that emails the client names who receives it, and is allowed once; a subscription names its price and
      // none of the figures the agent wrote beside it.
      await open(page, 'Statut client ACME');
      const notify = page.locator('.approval-card');
      await notify.getByText(/sends ACME Facility this status at once/).waitFor();
      assert.equal(await notify.getByRole('button', { name: 'Allow for this task' }).count(), 0, 'a client message is never allowed for a task');
      if (shots) await page.screenshot({ path: `${shots}/approval-card-emails-${theme}-${width}.png`, fullPage: true });
      await open(page, 'Abonnement cabinet');
      const subscription = page.locator('.approval-card');
      await subscription.getByText(/set by price price_1Q2w3E/).waitFor();
      assert.doesNotMatch(await subscription.innerText(), /49/, 'no figure the agent wrote');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
      if (shots) await page.screenshot({ path: `${shots}/approval-card-subscription-${theme}-${width}.png`, fullPage: true });
      await open(page, 'Relance Atelier');
      const sale = page.locator('.approval-card');
      await sale.getByText('Owner confirmation', { exact: true }).waitFor();
      for (const words of ['Opportunity', 'Proposal', 'Yes', '€12,000.00']) await sale.getByText(words, { exact: true }).waitFor();
      assert.equal(await sale.locator('.approval-card__key').count(), 0, 'no argument shown under the agent key');
      assert.doesNotMatch(await sale.locator('.approval-card__args').innerText(), /amountCents|opportunity|1200000|\btrue\b/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
      if (shots) await page.screenshot({ path: `${shots}/approval-card-arguments-${theme}-${width}.png`, fullPage: true });
      // Review 30: the figure in the currency its body carries, and where that currency came from; a charge of 0 says why
      // it cannot be allowed.
      await open(page, 'Remboursement Kyoto');
      const kyoto = page.locator('.approval-card');
      await kyoto.getByText('¥48,000', { exact: true }).waitFor();
      await kyoto.getByText('JPY, from the team’s ledger', { exact: true }).waitFor();
      assert.equal(await kyoto.getByRole('button', { name: 'Allow once', exact: true }).isDisabled(), false);
      assert.doesNotMatch(await kyoto.innerText(), /currencyFrom|^ledger$/m, 'the mark is never shown as an argument');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
      if (shots) await page.screenshot({ path: `${shots}/approval-card-ledger-currency-${theme}-${width}.png`, fullPage: true });
      await open(page, 'Prélèvement vide');
      const zero = page.locator('.approval-card');
      await zero.getByText('The amount is 0: nothing would be paid. Correct the action before it can be allowed.', { exact: true }).waitFor();
      assert.equal(await zero.getByRole('button', { name: 'Allow once', exact: true }).isDisabled(), true, 'a charge of 0 cannot be allowed');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
      if (shots) await page.screenshot({ path: `${shots}/approval-card-zero-${theme}-${width}.png`, fullPage: true });
      // Review 32: an agent's save of a record the records disagree on names the fact, in the owner's language, and is
      // allowed once: saving it settles nothing.
      await open(page, 'Fiche Froid Express');
      const disputed = page.locator('.approval-card');
      await disputed.getByText('The records disagree on Froid Express · Email. Saving this record does not settle that: you choose the value in the company register.', { exact: true }).waitFor();
      assert.equal(await disputed.getByRole('button', { name: 'Allow for this task' }).count(), 0, 'a disputed record is saved once at a time');
      // Review 63, D3: the record the save rewrites is one row, by the name it is filed under, and its contacts read
      // as a line each, not as JSON.
      assert.deepEqual(await disputed.locator('.approval-card__args > div').evaluateAll((rows) => rows.map((r) => [r.querySelector('dt').textContent.trim(), r.querySelector('dd').textContent.trim()])),
        [['Record', 'Froid Express'], ['Name', 'Froid Express Caraïbes'], ['Contacts', 'Email: achats@froidexpress-caraibes.example']]);
      // Review 63, D6. Only a value may be cut inside a word, where an address can be longer than its line: a label
      // of the card breaks between words, and the long address still stays inside its column. (The card's sentences
      // are paragraphs: they follow the company screens' own rule for paragraphs, company-design.css.)
      assert.deepEqual(await disputed.evaluate((card) => {
        const wrap = (el) => getComputedStyle(el).overflowWrap, values = [...card.querySelectorAll('.approval-card__args dd')];
        return { card: wrap(card), labels: [...new Set([...card.querySelectorAll('.approval-card__args dt')].map(wrap))], values: [...new Set(values.map(wrap))], inside: values.every((v) => v.scrollWidth <= v.clientWidth) };
      }), { card: 'break-word', labels: ['break-word'], values: ['anywhere'], inside: true }, `${theme} ${width}`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
      if (shots) await page.screenshot({ path: `${shots}/approval-card-disputed-${theme}-${width}.png`, fullPage: true });
      await page.evaluate(() => window.fixture.i18n.setLocale('fr'));
      await disputed.getByText('Les fiches ne concordent pas sur Froid Express · E-mail. Enregistrer celle-ci ne le tranche pas : vous choisissez la valeur dans le registre de l’entreprise.', { exact: true }).waitFor();
      await page.evaluate(() => window.fixture.i18n.setLocale('en'));
      // Review 34: a profile that bills as another SIREN says what it does to the register, and is allowed once.
      await open(page, 'Conditions Nord');
      const siren = page.locator('.approval-card');
      assert.deepEqual(await siren.locator('.approval-card__register').allInnerTexts().then((x) => x.map((l) => l.replace(/^account_tree\s*/, ''))), [
        'Joins this team’s company register with Atelier Nord: each team reads the other’s customers, suppliers and contacts.',
        'Closes 1 open register question without your answer: this team stops sharing a register with Maintenance Sud.',
      ]);
      assert.equal(await siren.getByRole('button', { name: 'Allow for this task' }).count(), 0, 'a change of SIREN is allowed once at a time');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
      if (shots) await page.screenshot({ path: `${shots}/approval-card-siren-${theme}-${width}.png`, fullPage: true });
      await page.evaluate(() => window.fixture.i18n.setLocale('fr'));
      await siren.getByText('Ferme 1 question ouverte du registre sans votre réponse : cette équipe ne partage plus de registre avec Maintenance Sud.', { exact: true }).waitFor();
      await page.evaluate(() => window.fixture.i18n.setLocale('en'));
      await open(page, 'Votre devis');
      await page.locator('.approval-card').getByText(/client@example\.com/).first().waitFor();
      for (const locale of ['fr', 'es', 'ja', 'ko', 'ru', 'zh']) {
        await page.evaluate((l) => window.fixture.i18n.setLocale(l), locale);
        await page.waitForFunction(() => !document.querySelector('.approval-card')?.innerText.includes('Allow once')).catch(async () => assert.fail(`${locale}: ${await page.locator('.approval-card').innerText()}`));
        const text = await page.locator('.approval-card').innerText();
        assert.doesNotMatch(text, /Allow once|Deny|Cannot be undone|Sends what|Allowed once|leaves this device/, `${locale}: every line of the card is in the owner's language`);
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});

// Keyboard and screen reader users decide from the same card. Deny opens on its reason, a required field whose
// line says why Confirm is off; Cancel comes back to Deny; a decided card hands the focus to the card that follows,
// never to the page. Deny waits for the name a decision is recorded under, as Allow does.
test('a decision never drops the focus to the page, and Deny waits for the name like Allow', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
    await mount(page, { settle: true });
    const card = page.locator('.approval-card');
    const deny = card.getByRole('button', { name: 'Deny', exact: true });
    const focusedIn = (selector) => page.evaluate((s) => !!document.activeElement?.closest?.(s), selector);
    await open(page, 'Votre devis');
    await card.getByText(/client@example\.com/).first().waitFor();
    await deny.click();
    const reason = card.getByLabel('Your reason, read by the team');
    assert.equal(await reason.evaluate((el) => el === document.activeElement), true, 'Deny opens on the reason');
    assert.equal(await reason.evaluate((el) => el.required && el.getAttribute('aria-required')), 'true');
    const hint = await reason.getAttribute('aria-describedby');
    assert.equal(await page.locator(`[id="${hint}"]`).innerText(), 'Write your reason first.');
    assert.ok((await card.getByRole('button', { name: 'Confirm denial' }).getAttribute('aria-describedby')).split(/\s+/).includes(hint), 'Confirm says why it is off');
    await card.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(await deny.evaluate((el) => el === document.activeElement), true, 'Cancel returns to Deny');
    // Denied with a reason: the next waiting action's card holds the focus, on its decision.
    await deny.click();
    await reason.fill('Attendre la signature du client.');
    assert.equal(await page.locator(`[id="${hint}"]`).innerText(), 'Stops this action. The team reads your reason.');
    await card.getByRole('button', { name: 'Confirm denial' }).click();
    await page.waitForFunction(() => window.fixture.decisions.length === 1 && !document.querySelector('.approval-card')?.innerText.includes('client@example.com'));
    await page.waitForFunction(() => !!document.activeElement?.closest?.('.approval-card__decide'));
    assert.equal(await focusedIn('.approval-card__decide'), true, 'the next card has the focus');

    // A card recorded under a name: Deny is off until the name is written, like Allow.
    await page.evaluate(async () => {
      const source = await fetch('/src/components/company/CompanyInbox.vue').then((r) => r.text());
      const { createApp, h, reactive } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
      const { default: ApprovalCard } = await import('/src/components/company/ApprovalCard.vue');
      const host = document.createElement('div'); host.id = 'named'; document.body.append(host);
      window.fixture.named = reactive({ blocked: 'companyScreen.approvalNameFirst' });
      const card = { type: 'qbo.payBill', title: 'Pay bill', effect: 'Moves money as shown below.', args: [], undo: 'no', leaves: { to: 'QuickBooks' }, act: 'pay', once: true, forTask: false, missing: [] };
      createApp({ render: () => h(ApprovalCard, { card, blocked: window.fixture.named.blocked }) }).mount(host);
    });
    const named = page.locator('#named .approval-card');
    assert.equal(await named.getByRole('button', { name: 'Deny', exact: true }).isDisabled(), true, 'no name, no denial');
    assert.equal(await named.getByRole('button', { name: 'Allow once', exact: true }).isDisabled(), true, 'no name, no approval');
    await page.evaluate(() => { window.fixture.named.blocked = ''; });
    await named.getByRole('button', { name: 'Deny', exact: true }).click();
    await named.getByLabel('Your reason, read by the team').waitFor();

    // Review 25: a refund that writes two amounts says both, and cannot be allowed until the action is corrected.
    await page.evaluate(async () => {
      const source = await fetch('/src/components/company/CompanyInbox.vue').then((r) => r.text());
      const { createApp, h } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
      const { default: ApprovalCard } = await import('/src/components/company/ApprovalCard.vue');
      const { approvalCard } = await import('/src/services/company/approvalCard.js');
      const host = document.createElement('div'); host.id = 'twice'; document.body.append(host);
      const card = approvalCard({ type: 'stripe.refund', chargeId: 'ch_1', amountCents: 1000, amount: 5000, currency: 'EUR' }, { locale: 'en' });
      createApp({ render: () => h(ApprovalCard, { card }) }).mount(host);
    });
    const twice = page.locator('#twice .approval-card');
    await twice.getByText('Two amounts disagree: €5,000.00 and €10.00. Correct the action before it can be allowed.').waitFor();
    assert.equal(await twice.getByRole('button', { name: 'Allow once', exact: true }).isDisabled(), true, 'two amounts, no refund');

    // Review 34: an invoice whose line names a tax rate and no tax amount would be taxed by Sage on top of what the
    // card shows. The card says the tax amount is needed, in the owner's language, and cannot be allowed.
    await page.evaluate(async () => {
      const source = await fetch('/src/components/company/CompanyInbox.vue').then((r) => r.text());
      const { createApp, h } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
      const { default: ApprovalCard } = await import('/src/components/company/ApprovalCard.vue');
      const { approvalCard } = await import('/src/services/company/approvalCard.js');
      const { i18n, createI18nPlugin } = await import('/src/i18n/index.js'); i18n.setLocale('fr');
      for (const id of ['named', 'twice']) document.getElementById(id)?.remove();
      document.querySelector('#app')?.remove();
      const host = document.createElement('div'); host.id = 'taxed'; host.style.cssText = 'max-width:760px;padding:var(--bz-space-5)'; document.body.append(host);
      const card = approvalCard({ type: 'sage.createInvoice', currency: 'EUR', payload: { sales_invoice: { contact_id: 'c1', invoice_lines: [{ description: 'Visite', quantity: '2', unit_price: '45.50', tax_rate_id: 'FR_STANDARD' }] } } }, { locale: 'fr' });
      createApp({ render: () => h(ApprovalCard, { card }) }).use(createI18nPlugin()).mount(host);
    });
    const taxed = page.locator('#taxed .approval-card');
    await taxed.getByText('Montant de taxe requis : ce document indique un taux de taxe sans montant de taxe ; le logiciel comptable ajouterait lui-même la taxe, et le total ne peut pas être connu d’avance. Indiquez le montant de la taxe, 0 s’il n’y en a pas, avant de pouvoir l’autoriser.').waitFor();
    assert.equal(await taxed.locator('.approval-card__decide button').first().isDisabled(), true, 'no tax amount, no invoice');
    assert.equal(await taxed.getByText(/illisible|unreadable/).count(), 0, 'nothing is called unreadable: the tax amount is what is missing');
    for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      await page.setViewportSize({ width, height: 1000 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: the sentence fits`);
      if (shots) await taxed.screenshot({ path: `${shots}/approval-card-tax-needed-${theme}-${width}.png` });
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
