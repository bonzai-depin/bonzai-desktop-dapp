import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { keepLocal } from './helpers/local-host.mjs';

// For any answer or draft, the owner opens what the model was given (TEAM_OUTCOMES standard 3). Review 15, S10: the
// list said "Nothing else from your records was in it" while the request also carried the task's words, the team's
// settings, an earlier task's results, this task's earlier steps and the owner's answers. One line on the answer or
// the draft now says what went; a dialog lists every part of the request by its source, each opening where it lives,
// and the parts add up to the request. Walked in the team's dashboard, where the owner meets it.
const url = process.env.BONZAI_UI_URL;
const shots = process.env.BONZAI_SHOTS_DIR;
const NOW = Date.UTC(2026, 11, 10, 9);
const sent = {
  call: 'step', at: NOW, chars: 2380, instructions: 1500, offered: 21067,
  items: [
    { kind: 'rules', label: 'Relancer une offre envoyée sous 5 jours', why: 'applies', chars: 90 },
    { kind: 'register', label: 'Dupont · email', subject: 'Dupont', fact: 'email', detail: 'contact@dupont.example', why: 'named', chars: 120, open: { view: 'register', query: 'Dupont' } },
    { kind: 'register', label: 'Dupont · phone', subject: 'Dupont', fact: 'phone', detail: '+596 696 10 12 22', why: 'named', chars: 110, open: { view: 'register', query: 'Dupont' } },
    { kind: 'team', label: 'Devis Dupont', why: 'named', chars: 140 },
    { kind: 'notes', label: '2026-12-09', detail: 'Dupont hésite entre deux devis de remplacement, il attend notre relance.', why: 'named', chars: 160 },
  ],
  parts: [
    { kind: 'task', label: 'Relancer Dupont sur le devis', chars: 64, open: { task: 'task-1' } },
    { kind: 'settings', label: 'Martin HVAC', chars: 120, open: { view: 'charter' }, items: [{ what: 'mission', chars: 60 }, { what: 'instructions', chars: 60 }] },
    { kind: 'earlier', label: 'Chiffrer le remplacement Dupont', chars: 96, open: { task: 'task-0' } },
    { kind: 'steps', chars: 210, open: { task: 'task-1' }, items: [{ action: 'email.send', status: 'completed' }] },
    { kind: 'replies', chars: 90, open: { task: 'task-1' }, items: [{ who: 'owner', question: 'Quel devis ?', text: 'Celui de lundi' }] },
    { kind: 'app', chars: 1180 },
  ],
  more: 0, dropped: { count: 412, kinds: { register: 380, notes: 20, team: 12 } },
  unsent: { ambiguous: [{ name: 'Martin', count: 2, kinds: ['customer', 'supplier contact'] }] },
};
// A list kept before every part was listed: the records only.
const older = { call: 'step', at: NOW, chars: 830, instructions: 600, offered: 9000, items: sent.items.slice(1, 3), more: 0, dropped: { count: 12 } };

async function mountDashboard(page, { theme = 'dark', locale = 'en', maintenance = true } = {}) {
  await keepLocal(page);
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:20px;background:var(--bz-canvas);color:var(--bz-fg);font-family:"Fira Sans",sans-serif}*{box-sizing:border-box}</style></head><body><div class="bz-tab-shell company-tab company-screen"><main id="app"></main></div></body></html>`);
  await page.evaluate(async ({ sent, older, locale, now, maintenance }) => {
    const brief = { generatedAt: now, since: now - 86400000, seenAt: null, capped: false, domains: ['team'], empty: false, sections: { arrived: [], done: [], decide: [], unplaced: [], watch: [] } };
    const methods = { brief: () => brief, rules: () => [], autonomy: () => [], corrections: () => [], seen: () => ({}) };
    window.electronAPI = { localExecutionStatus: async () => ({ observedAt: Date.now(), loaded: 1, loading: 0, activeRequests: 0, activityComplete: true }), store: { get: async () => [] },
      db: { companions: { list: async () => [] }, teams: { list: async () => [], directory: async () => [], onChanged: () => () => {} },
        team: { brief: async (companyId, method) => structuredClone(methods[method]?.() ?? null), onChanged: () => () => {} }, companyIntake: { snapshot: async () => ({}) } } };
    const viewSource = await fetch('/src/components/company/CompanyDashboard.vue').then((r) => r.text());
    const { createApp, h, reactive, ref } = await import(viewSource.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
    const { default: View } = await import('/src/components/company/CompanyDashboard.vue');
    const { default: store } = await import('/src/stores/companyStore.js');
    const { makeCharter } = await import('/src/services/company/charter.js');
    const { buildWorkspaceBlueprint } = await import('/src/services/company/workspaceBlueprints.js');
    const { i18n, createI18nPlugin } = await import(viewSource.match(/from ["']([^"']*\/i18n\/index\.js(?:\?[^"']*)?)["']/)?.[1] || '/src/i18n/index.js');
    i18n.setLocale(locale);
    const charter = makeCharter({ name: 'Martin HVAC', mission: 'Schedule maintenance and prepare quotes.', roles: { Sales: { companion: 'alex' } } });
    charter.id = 'hvac'; charter.status = 'paused';
    if (maintenance) charter.workspace = buildWorkspaceBlueprint({ templateId: 'hvac_residential' });
    const issues = [
      { id: 'task-1', title: 'Relancer Dupont sur le devis', status: 'in_progress', assigneeRole: 'Sales', createdAt: now, updatedAt: now,
        execution: { version: 1, steps: [{ id: 'step1', status: 'waiting_approval', action: { type: 'email.send', stepId: 'step1' }, sent }], agent: { status: 'running', events: [] } } },
      { id: 'task-2', title: 'Relancer Dupont sur le devis de remplacement', status: 'done', assigneeRole: 'Sales', labels: ['brief:command'], createdAt: now - 3600000, updatedAt: now,
        execution: { version: 1, steps: [], agent: { status: 'complete', events: [], completion: { summary: 'Relance préparée pour Dupont : un e-mail attend votre accord.', evidence: [], at: now, sent: older } } } },
    ];
    const state = reactive({ ...store.state, audit: [], goals: [], issues, catalog: [],
      approvals: [{ id: 'mail', issueId: 'task-1', stepId: 'step1', role: 'Sales', action: { type: 'email.send', stepId: 'step1', to: 'contact@dupont.example', subject: 'Votre devis', body: 'Bonjour, voici notre devis.' } }],
      gmao: { clients: [], sites: [], workOrders: [], serviceContracts: [], plans: [], procurements: [], quotes: [], invoices: [], documents: [], events: [], notifications: [], handoffs: [], assets: [], attachmentSheets: [], suppliers: [], documentIntake: [], outbox: [] } });
    store.refreshActive = async () => {};
    const dashboard = ref(null);
    window.fixture = { i18n, state };
    createApp({ render: () => h(View, { ref: dashboard, charter, state }) }).use(createI18nPlugin()).mount('#app');
    Object.assign(dashboard.value.store, { refreshActive: store.refreshActive });
  }, { sent, older, locale, now: NOW, maintenance });
  const nav = page.getByRole('navigation', { name: 'Team workspace' });
  await nav.waitFor();
  return nav;
}

// A view whose tab the row has no room for is one click further, in its "More" menu.
async function openTab(page, nav, name) {
  await page.waitForTimeout(120);
  const tab = nav.getByRole('button', { name, exact: true });
  if (await tab.count()) return tab.click();
  await nav.locator('.bz-more__trigger').click();
  await nav.getByRole('menuitem').filter({ has: page.locator('.bz-more__name', { hasText: new RegExp(`^${name}$`) }) }).click();
}

async function openDraft(page, nav) {
  // What waits for the owner stays in the row, its count beside it.
  await nav.locator('[data-tour="view-approvals"]').first().click();
  await page.locator('.inbox-item').filter({ hasText: 'Votre devis' }).first().click();
  const card = page.locator('.approval-card');
  await card.locator('.context-sent').waitFor();
  return card;
}

const figure = (text) => Number(String(text).replace(/[^\d]/g, ''));

test('a draft says in one line what its request carried, and opens every part of it by its source', { skip: !url, timeout: 120000 }, async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
    const nav = await mountDashboard(page);
    const card = await openDraft(page, nav);
    // The one line: the owner's records that went, by kind, and the request's whole size.
    assert.equal(await card.locator('.context-sent__said').innerText(), 'Sent: 2 facts, 1 record, 1 note, and 1 instruction · 2,380 characters · See what was sent');
    const see = card.getByRole('button', { name: 'See what was sent', exact: true });
    assert.equal(await page.locator('dialog[open]').count(), 0, 'nothing opens until the owner asks');
    await see.click();
    const dialog = page.locator('dialog[open]');
    await dialog.getByRole('heading', { name: 'What the model was given' }).waitFor();
    assert.equal(await dialog.evaluate((d) => d.matches(':modal')), true, 'a modal dialog: the page behind it is out of reach');
    // Every part of the request, grouped by where it comes from.
    const groups = await dialog.locator('.context-sent__group h3').allInnerTexts();
    assert.deepEqual(groups.map((g) => g.toLowerCase()), ['This task', 'Team settings', 'Results of the earlier task', 'Your instructions', 'Company register', 'Other teams', 'Recalled notes',
      'Earlier steps of this task', 'Answers and replies', "The app's working rules", 'Not sent'].map((g) => g.toLowerCase()));
    await dialog.getByText('Dupont · Email').waitFor();
    await dialog.getByText('Quel devis ? — Celui de lundi').waitFor();
    await dialog.getByText('Martin: 2 records share this name; none was sent').waitFor();
    // The parts add up to the request: what the owner reads is all of it.
    const sizes = await dialog.locator('.context-sent__chars').allInnerTexts();
    const shown = figure(await dialog.locator('.context-sent__figures div').nth(2).locator('dd').innerText());
    assert.equal(shown, 2380);
    assert.equal(sizes.reduce((sum, s) => sum + figure(s), 0), shown, `the groups add up to the request: ${sizes}`);
    // The panel's tooltip is said once, on its button, never again inside.
    assert.equal((await dialog.innerText()).includes('Everything this request carried, grouped by where it comes from'), false, 'the tooltip is not repeated in the dialog');
    // Groups stand apart by the section gap (DESIGN.md: --bz-space-6).
    const gap = await dialog.evaluate((d) => {
      const [a, b] = d.querySelectorAll('.context-sent__group');
      const probe = document.createElement('div'); probe.style.cssText = 'position:absolute;height:var(--bz-space-6)'; document.body.append(probe);
      const want = probe.getBoundingClientRect().height; probe.remove();
      return { got: Math.round(b.getBoundingClientRect().top - a.getBoundingClientRect().bottom), want: Math.round(want) };
    });
    assert.equal(gap.got, gap.want, `groups are --bz-space-6 apart: ${JSON.stringify(gap)}`);
    // Focus stays in the dialog, Escape closes it, and focus returns to the button that opened it.
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => { const el = document.activeElement; return !el || el === document.body || !!el.closest('dialog[open]'); }), true, `Tab ${i + 1} stays in the dialog`);
    }
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    assert.equal(await see.evaluate((b) => b === document.activeElement), true, 'focus returns to "See what was sent"');
    // Each part opens where it lives: the team's settings, in Team settings.
    await see.click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Open Team settings' }).click();
    await page.locator('dialog[open]').waitFor({ state: 'detached' });
    await page.waitForFunction(() => [...document.querySelectorAll('[aria-current="page"]')].some((el) => el.textContent.includes('Team settings')));
    // A fact opens the company register on its subject.
    const again = await openDraft(page, nav);
    await again.getByRole('button', { name: 'See what was sent', exact: true }).click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Open Dupont · Email' }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('[aria-current="page"]')].some((el) => el.textContent.includes('Company register')));
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('a list kept before every part was listed says it shows the chosen records only', { skip: !url, timeout: 90000 }, async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
    await mountDashboard(page, { maintenance: false });
    const row = page.locator('.brief-handed').filter({ hasText: 'Relancer Dupont' });
    await row.getByText('Relance préparée pour Dupont : un e-mail attend votre accord.').waitFor();
    assert.equal(await row.locator('.context-sent__said').innerText(), 'Sent: 2 facts · 830 characters · See what was sent');
    await row.getByRole('button', { name: 'See what was sent', exact: true }).click();
    const dialog = page.locator('dialog[open]');
    await dialog.getByText('Kept before every part of a request was listed', { exact: false }).waitFor();
    assert.deepEqual((await dialog.locator('.context-sent__group h3').allInnerTexts()).map((x) => x.toLowerCase()), ['company register'], 'no part it did not keep');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('what was sent reads well in dark and light, wide and narrow, in every language', { skip: !url, timeout: 200000 }, async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    if (shots) mkdirSync(shots, { recursive: true });
    for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
      const page = await browser.newPage({ viewport: { width, height: 1000 } }), errors = [];
      page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
      const nav = await mountDashboard(page, { theme });
      const card = await openDraft(page, nav);
      if (shots) await card.screenshot({ path: `${shots}/context-sent-line-${theme}-${width}.png` });
      await card.getByRole('button', { name: 'See what was sent', exact: true }).click();
      const dialog = page.locator('dialog[open]');
      await dialog.locator('.context-sent__group').first().waitFor();
      await dialog.evaluate((d) => Promise.all(d.getAnimations({ subtree: true }).map((a) => a.finished)));
      assert.equal(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth + 1), true, `${theme} ${width}: nothing wider than the dialog`);
      if (shots) {
        await page.screenshot({ path: `${shots}/context-sent-dialog-${theme}-${width}.png` });
        await dialog.locator('.ops-dialog__body').evaluate((b) => { b.scrollTop = b.scrollHeight; });
        await page.screenshot({ path: `${shots}/context-sent-dialog-end-${theme}-${width}.png` });
      }
      for (const locale of ['fr', 'es', 'ja', 'ko', 'ru', 'zh']) {
        await page.evaluate((l) => window.fixture.i18n.setLocale(l), locale);
        await page.waitForFunction(() => !document.querySelector('dialog[open]')?.innerText.includes('What the model was given'));
        const text = (await dialog.innerText()).replace(/Dupont[^\n]*|contact@dupont\.example|Relancer[^\n]*|Devis Dupont|Chiffrer[^\n]*|Martin HVAC|Martin|Quel devis \? — Celui de lundi/g, '');
        assert.doesNotMatch(text, /\b(?:This task|Team settings|Results of the earlier task|Earlier steps|Answers and replies|working rules|Not sent|Items|Left out|Characters|characters|Named in the task|Applies to the task|Your instructions|Company register|Other teams|Recalled notes|Team instructions|Your answer|Done|Open|Send email|December)\b/, `${locale}: every word of the dialog is in the owner's language:\n${text}`);
        const line = await card.locator('.context-sent').innerText();
        assert.doesNotMatch(line, /\b(?:Sent|facts?|records?|instructions?|characters|See what was sent)\b/, `${locale}: the line is in the owner's language: ${line}`);
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});
