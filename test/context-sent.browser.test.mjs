import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

// For any answer or draft, the owner opens what the model was given (TEAM_OUTCOMES standard 3): the draft waiting
// on the approval card and the answer of a task handed from the brief each open the records, notes and
// instructions code chose for their call, grouped by where they come from, with why each was chosen and how much
// was left out.
const url = process.env.BONZAI_UI_URL;
const shots = process.env.BONZAI_SHOTS_DIR;
const NOW = Date.UTC(2026, 11, 10, 9);
const sent = {
  call: 'step', at: NOW, chars: 2380, instructions: 1500, offered: 21067,
  items: [
    { kind: 'rules', label: 'Relancer une offre envoyée sous 5 jours', why: 'applies', chars: 90 },
    { kind: 'register', label: 'Dupont · email', subject: 'Dupont', fact: 'email', detail: 'contact@dupont.example', why: 'named', chars: 120 },
    { kind: 'register', label: 'Dupont · phone', subject: 'Dupont', fact: 'phone', detail: '+596 696 10 12 22', why: 'named', chars: 110 },
    { kind: 'team', label: 'Devis Dupont', why: 'named', chars: 140 },
    { kind: 'notes', label: '2026-12-09', detail: 'Dupont hésite entre deux devis de remplacement, il attend notre relance.', why: 'named', chars: 160 },
  ],
  more: 0, dropped: { count: 412, kinds: { register: 380, notes: 20, team: 12 } },
};

async function shell(page, theme) {
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:var(--bz-space-6);background:var(--bz-canvas);color:var(--bz-fg);font-family:var(--bz-font-body)}</style></head><body><div id="app"></div></body></html>`);
}

async function mountInbox(page, { theme = 'dark', locale = 'en' } = {}) {
  await shell(page, theme);
  await page.evaluate(async ({ sent, locale, now }) => {
    window.electronAPI = { db: { companyIntake: { snapshot: async () => ({}) } } };
    const source = await fetch('/src/components/company/CompanyInbox.vue').then((r) => r.text());
    const vue = source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
    const { createApp, reactive } = await import(vue);
    const { default: Inbox } = await import('/src/components/company/CompanyInbox.vue');
    const { i18n, createI18nPlugin } = await import('/src/i18n/index.js');
    i18n.setLocale(locale);
    window.fixture = { i18n };
    const issue = { id: 'task-1', title: 'Relancer Dupont', status: 'in_progress', assigneeRole: 'Sales', createdAt: now, updatedAt: now,
      execution: { version: 1, steps: [{ id: 'step1', status: 'waiting_approval', action: { type: 'email.send', stepId: 'step1' }, sent }], agent: { status: 'running' } } };
    const state = reactive({ approvals: [{ id: 'mail', issueId: 'task-1', stepId: 'step1', role: 'Sales', action: { type: 'email.send', stepId: 'step1', to: 'contact@dupont.example', subject: 'Votre devis', body: 'Bonjour,\nAvez-vous pu lire notre devis ?' } }], issues: [issue], gmao: {} });
    createApp(Inbox, { state, charter: { id: 'ventes', name: 'Ventes' }, store: { approve: async () => {}, reject: async () => {} } }).use(createI18nPlugin()).mount('#app');
  }, { sent, locale, now: NOW });
}

async function mountBrief(page, { theme = 'dark' } = {}) {
  await shell(page, theme);
  await page.evaluate(async ({ sent, now }) => {
    const source = await fetch('/src/components/company/CompanyBrief.vue').then((r) => r.text());
    const vue = source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
    const { createApp, h } = await import(vue);
    const { default: Brief } = await import('/src/components/company/CompanyBrief.vue');
    const { i18n, createI18nPlugin } = await import('/src/i18n/index.js');
    i18n.setLocale('en');
    window.fixture = { i18n };
    const methods = {
      brief: () => ({ generatedAt: now, since: now - 86400000, seenAt: null, capped: false, domains: ['team'], empty: false, sections: { arrived: [], done: [], decide: [], unplaced: [], watch: [] } }),
      rules: () => [], autonomy: () => [], corrections: () => [], seen: () => ({}),
    };
    window.electronAPI = { db: { team: { brief: async (companyId, method) => structuredClone(methods[method]()), onChanged: () => () => {} } } };
    const tasks = [{ id: 'task-2', title: 'Relancer Dupont sur le devis de remplacement', status: 'done', assigneeRole: 'Sales', labels: ['brief:command'], createdAt: now - 3600000, updatedAt: now,
      execution: { version: 1, steps: [], agent: { status: 'complete', completion: { summary: 'Relance préparée pour Dupont : un e-mail attend votre accord.', evidence: [], at: now, sent } } } }];
    createApp({ render: () => h(Brief, { companyId: 'ventes', tasks, roles: ['Sales'] }) }).use(createI18nPlugin()).mount('#app');
  }, { sent, now: NOW });
}

test('a draft waiting for approval opens what its model call was given', { skip: !url, timeout: 90000 }, async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
    await mountInbox(page);
    await page.locator('.inbox-item').filter({ hasText: 'Votre devis' }).first().click();
    const card = page.locator('.approval-card'), list = card.locator('.context-sent');
    await list.locator('summary').getByText('What the model was given').waitFor();
    assert.equal(await list.evaluate((d) => d.open), false, 'closed until the owner opens it');
    await list.locator('summary').click();
    // Grouped by where it comes from, each with why code chose it; a fact said in the owner's words.
    for (const group of ['Your instructions', 'Company register', 'Other teams', 'Recalled notes']) await list.getByRole('heading', { name: group }).waitFor();
    await list.getByText('Dupont · Email').waitFor();
    await list.getByText('contact@dupont.example').waitFor();
    await list.getByText('December 9, 2026').waitFor();
    assert.equal(await list.getByText('Named in the task').count(), 4);
    await list.getByText('Applies to the task').waitFor();
    // How much was sent and how much was left out.
    const figures = (await list.locator('.context-sent__figures').innerText()).replace(/\s+/g, ' ');
    assert.match(figures, /Items 5 Left out 412 Characters 2,380/);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('the answer of a task handed from the brief opens what its model call was given', { skip: !url, timeout: 90000 }, async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
    await mountBrief(page);
    const row = page.locator('.brief-handed').filter({ hasText: 'Relancer Dupont' });
    await row.getByText('Relance préparée pour Dupont : un e-mail attend votre accord.').waitFor();
    await row.locator('.context-sent summary').click();
    await row.locator('.context-sent').getByText('Dupont hésite entre deux devis de remplacement, il attend notre relance.').waitFor();
    if (shots) {
      mkdirSync(shots, { recursive: true });
      for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
        await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
        await page.setViewportSize({ width, height: 1000 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
        await page.screenshot({ path: `${shots}/context-sent-brief-${theme}-${width}.png`, fullPage: true });
      }
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('what was sent reads well in dark and light, wide and narrow, in every language', { skip: !url, timeout: 150000 }, async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    if (shots) mkdirSync(shots, { recursive: true });
    for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
      const page = await browser.newPage({ viewport: { width, height: 1000 } }), errors = [];
      page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
      await mountInbox(page, { theme });
      await page.locator('.inbox-item').filter({ hasText: 'Votre devis' }).first().click();
      await page.locator('.context-sent summary').click();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
      if (shots) await page.locator('.approval-card').screenshot({ path: `${shots}/context-sent-card-${theme}-${width}.png` });
      for (const locale of ['fr', 'es', 'ja', 'ko', 'ru', 'zh']) {
        await page.evaluate((l) => window.fixture.i18n.setLocale(l), locale);
        await page.waitForFunction(() => !document.querySelector('.context-sent')?.innerText.includes('What the model was given')).catch(async () => assert.fail(`${locale}: ${await page.locator('.context-sent').innerText()}`));
        const text = (await page.locator('.context-sent').innerText()).replace(/Dupont|contact@dupont\.example|Relancer une offre envoyée sous 5 jours|Devis|Dupont hésite[^\n]*/g, '');
        assert.doesNotMatch(text, /\b(?:Items|Left out|Characters|Named in the task|Applies to the task|Your instructions|Company register|Other teams|Recalled notes|Email|Phone|December)\b/, `${locale}: every word of the list is in the owner's language`);
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});
