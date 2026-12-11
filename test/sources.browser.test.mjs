import test from 'node:test';
// Loaded at the top: BONZAI_UI_URL is then read without a trailing slash.
import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

// Sources on every answer (TEAM_OUTCOMES standard 6): a team's answer, its question to the owner and its draft
// each cite what they used, numbered and dated; each source opens where it lives; a claim without a source says
// so; and an exception a source holds is stated, such as another record that still says otherwise.
const url = process.env.BONZAI_UI_URL;
const shots = process.env.BONZAI_SHOTS_DIR;
const NOW = Date.UTC(2026, 11, 10, 9);
const DAY = 86400000;
const sent = {
  call: 'step', at: NOW, chars: 2380, instructions: 1500, offered: 21067,
  items: [
    { n: 1, kind: 'rules', label: 'Relancer une offre envoyée sous 5 jours', why: 'applies', chars: 90, at: NOW - 30 * DAY, open: { view: 'overview' } },
    { n: 2, kind: 'register', label: 'Dupont · email', subject: 'Dupont', fact: 'email', detail: 'contact@dupont.example', why: 'named', chars: 120, at: NOW - 2 * DAY,
      open: { view: 'register', query: 'Dupont' }, exception: { kind: 'other_value', values: ['dupont.sarl@mail.example'] } },
    { n: 3, kind: 'maintenance', label: 'OT-2026-00007 · Entretien climatisation', why: 'named', chars: 110, at: NOW - 5 * DAY, open: { record: { kind: 'workOrder', id: 'wo-7' } } },
    { n: 4, kind: 'notes', label: '2026-12-09', detail: 'Dupont hésite entre deux devis de remplacement.', why: 'named', chars: 160, at: NOW - DAY },
  ],
  more: 0, dropped: { count: 412, kinds: { register: 380, notes: 32 } },
};
const answer = 'Relance préparée pour Dupont sous 5 jours [1]. Son adresse est contact@dupont.example [2]. Le dernier passage date de l’intervention OT-2026-00007. [3] Il préfère être appelé le matin.';

async function shell(page, theme) {
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:var(--bz-space-6);background:var(--bz-canvas);color:var(--bz-fg);font-family:var(--bz-font-body)}</style></head><body><div id="app"></div></body></html>`);
}

async function mountBrief(page, { theme = 'dark', locale = 'en', given = sent, text = answer } = {}) {
  await shell(page, theme);
  await page.evaluate(async ({ sent, answer, now, locale }) => {
    const source = await fetch('/src/components/company/CompanyBrief.vue').then((r) => r.text());
    const vue = source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
    const { createApp, h } = await import(vue);
    const { default: Brief } = await import('/src/components/company/CompanyBrief.vue');
    const { i18n, createI18nPlugin } = await import('/src/i18n/index.js');
    i18n.setLocale(locale);
    window.fixture = { i18n, opened: [] };
    const methods = {
      brief: () => ({ generatedAt: now, since: now - 86400000, seenAt: null, capped: false, domains: ['team'], empty: false, sections: { arrived: [], done: [], decide: [], unplaced: [], watch: [] } }),
      rules: () => [], autonomy: () => [], corrections: () => [], seen: () => ({}),
    };
    window.electronAPI = { db: { team: { brief: async (companyId, method) => structuredClone(methods[method]()), onChanged: () => () => {} } } };
    const tasks = [
      { id: 'task-2', title: 'Relancer Dupont sur le devis de remplacement', status: 'done', assigneeRole: 'Sales', labels: ['brief:command'], createdAt: now - 3600000, updatedAt: now,
        execution: { version: 1, steps: [], agent: { status: 'complete', completion: { summary: answer, evidence: [], at: now, sent } } } },
      { id: 'task-3', title: 'Appeler Dupont', status: 'in_progress', assigneeRole: 'Sales', labels: ['brief:command'], createdAt: now - 7200000, updatedAt: now,
        execution: { version: 1, steps: [], agent: { status: 'waiting_owner', wait: { kind: 'owner', question: 'Faut-il écrire à la deuxième adresse que garde un autre dossier ? [2]', since: now, sent } } } },
    ];
    createApp({ render: () => h(Brief, { companyId: 'ventes', tasks, roles: ['Sales'], onOpenCited: (target) => window.fixture.opened.push(target) }) }).use(createI18nPlugin()).mount('#app');
  }, { sent: given, answer: text, now: NOW, locale });
}

async function mountInbox(page, { theme = 'dark', sources = [2] } = {}) {
  await shell(page, theme);
  await page.evaluate(async ({ sent, sources, now }) => {
    window.electronAPI = { db: { companyIntake: { snapshot: async () => ({}) } } };
    const source = await fetch('/src/components/company/CompanyInbox.vue').then((r) => r.text());
    const vue = source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
    const { createApp, reactive, h } = await import(vue);
    const { default: Inbox } = await import('/src/components/company/CompanyInbox.vue');
    const { i18n, createI18nPlugin } = await import('/src/i18n/index.js');
    i18n.setLocale('en');
    window.fixture = { i18n, opened: [] };
    const issue = { id: 'task-1', title: 'Relancer Dupont', status: 'in_progress', assigneeRole: 'Sales', createdAt: now, updatedAt: now,
      execution: { version: 1, steps: [{ id: 'step1', status: 'waiting_approval', action: { type: 'email.send', stepId: 'step1' }, sent, sources }], agent: { status: 'running' } } };
    const state = reactive({ approvals: [{ id: 'mail', issueId: 'task-1', stepId: 'step1', role: 'Sales', action: { type: 'email.send', stepId: 'step1', to: 'contact@dupont.example', subject: 'Votre devis', body: 'Bonjour,\nAvez-vous pu lire notre devis ?' } }], issues: [issue], gmao: {} });
    createApp({ render: () => h(Inbox, { state, charter: { id: 'ventes', name: 'Ventes' }, store: { approve: async () => {}, reject: async () => {} }, onOpenCited: (target) => window.fixture.opened.push(target) }) }).use(createI18nPlugin()).mount('#app');
  }, { sent, sources, now: NOW });
}

const launch = () => chromium.launch({ channel: 'chrome', headless: true }).then((browser) => guardLocalServers(browser));

test('an answer cites each claim by number or says it has none, and lists its sources dated and openable', { skip: !url, timeout: 90000 }, async () => {
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
    await mountBrief(page);
    const row = page.locator('.brief-handed').filter({ hasText: 'Relancer Dupont sur le devis' });
    const said = row.locator('.sourced__text');
    await said.getByText('Relance préparée pour Dupont sous 5 jours.').waitFor();
    // Each claim is followed by its sources, renumbered in the order the answer cites them; the last has none.
    assert.deepEqual((await said.locator('.sourced__cite').allInnerTexts()).map((x) => x.replace(/\u2060/g, '')), ['[1]', '[2]', '[3]']);
    assert.deepEqual(await said.locator('.sourced__none').allInnerTexts(), ['no source']);
    assert.equal(await said.getByText('\u2060[3]').count(), 1, 'a mark written after the full stop stays with its claim');
    const list = row.locator('.sourced__sources li');
    assert.equal(await list.count(), 3, 'only the sources the answer cites');
    // The warning icon's ligature is not text the owner reads.
    const first = (await list.nth(1).innerText()).replace(/\berror\b/g, '').replace(/\s+/g, ' ');
    assert.match(first, /^2 Dupont · Email Open arrow_outward Company register · December 8, 2026 contact@dupont\.example Another record still says dupont\.sarl@mail\.example$/, first);
    assert.match((await list.nth(2).innerText()).replace(/\s+/g, ' '), /OT-2026-00007 · Entretien climatisation Open arrow_outward Maintenance records · December 5, 2026/);
    // Each source opens where it lives.
    await list.nth(1).getByRole('button', { name: 'Open' }).click();
    await list.nth(2).getByRole('button', { name: 'Open' }).click();
    assert.deepEqual(await page.evaluate(() => window.fixture.opened), [{ view: 'register', query: 'Dupont' }, { record: { kind: 'workOrder', id: 'wo-7' } }]);

    // The question the team asks the owner cites its source too, and the answer field keeps its label.
    const question = page.locator('.company-question');
    await question.getByText('Faut-il écrire à la deuxième adresse que garde un autre dossier ?').waitFor();
    assert.equal(await question.locator('.sourced__text').getAttribute('id'), 'question-task-3');
    assert.equal(await page.getByLabel('Faut-il écrire à la deuxième adresse').count(), 1, 'the field is named by the question');
    await question.locator('.sourced__sources').getByText('Another record still says dupont.sarl@mail.example').waitFor();

    if (shots) {
      mkdirSync(shots, { recursive: true });
      for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
        await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
        await page.setViewportSize({ width, height: 1000 });
        // The theme's colours ease in: the picture waits for them.
        await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
        await page.screenshot({ path: `${shots}/sources-brief-${theme}-${width}.png`, fullPage: true });
      }
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('a draft lists the records its values come from, or says none does', { skip: !url, timeout: 90000 }, async () => {
  const browser = await launch();
  try {
    for (const [sources, theme, width] of [[[2], 'dark', 1440], [[2], 'light', 720], [[], 'dark', 1440]]) {
      const page = await browser.newPage({ viewport: { width, height: 1000 } }), errors = [];
      page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
      await mountInbox(page, { theme, sources });
      await page.locator('.inbox-item').filter({ hasText: 'Votre devis' }).first().click();
      const card = page.locator('.approval-card');
      if (sources.length) {
        await card.locator('.sourced__sources').getByText('Dupont · Email').waitFor();
        await card.locator('.sourced__sources').getByText('Another record still says dupont.sarl@mail.example').waitFor();
        await card.locator('.sourced__sources').getByRole('button', { name: 'Open' }).click();
        assert.deepEqual(await page.evaluate(() => window.fixture.opened), [{ view: 'register', query: 'Dupont' }]);
        if (shots) await card.screenshot({ path: `${shots}/sources-card-${theme}-${width}.png` });
      } else {
        await card.getByText('No record backs these values.').waitFor();
        assert.equal(await card.locator('.sourced__sources').count(), 0);
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});

test('sources read in every language', { skip: !url, timeout: 90000 }, async () => {
  const browser = await launch();
  try {
    for (const locale of ['fr', 'es', 'ja', 'ko', 'ru', 'zh']) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
      page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
      await mountBrief(page, { locale });
      await page.locator('.sourced__sources').first().waitFor();
      const text = (await page.locator('.brief-handed .sourced').allInnerTexts()).join('\n').replace(/\berror\b/g, '')
        .replace(/Relance préparée[^\n]*|Son adresse[^\n]*|Le dernier[^\n]*|Il préfère[^\n]*|Faut-il[^\n]*|Dupont[^\n]*|contact@dupont\.example|dupont\.sarl@mail\.example|OT-2026-00007 · Entretien climatisation|Relancer une offre envoyée sous 5 jours/g, '');
      // "Sources" is a French word too.
      assert.doesNotMatch(text, locale === 'fr' ? /\b(?:Open|no source|Another record|Company register|Maintenance records|December|Email)\b/ : /\b(?:Sources|Open|no source|Another record|Company register|Maintenance records|December|Email)\b/, `${locale}: ${text}`);
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});

// Review 15, S7: a fact the records disagree on about the entity a task names is always said to the model, without its
// values when they cannot go. The owner's list says so, and shows no value the model was not given.
test('a disputed fact sent without its values says so in the sources, and shows none', { skip: !url, timeout: 90000 }, async () => {
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
    const given = { ...sent, items: sent.items.map((i) => (i.n === 2 ? { n: 2, kind: 'register', label: 'Dupont · email', subject: 'Dupont', fact: 'email', why: 'named', chars: 96, short: true, at: NOW - 2 * DAY, open: { view: 'register', query: 'Dupont' }, exception: { kind: 'disputed', values: [] } } : i)) };
    await mountBrief(page, { given });
    const question = page.locator('.company-question');
    await question.getByText('Faut-il écrire à la deuxième adresse que garde un autre dossier ?').waitFor();
    const source = question.locator('.sourced__sources li').filter({ hasText: 'Dupont · Email' });
    await source.getByText('The records disagree; their values were not sent.').waitFor();
    assert.doesNotMatch(await source.innerText(), /@|The records disagree: /);
    if (shots) for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      await page.setViewportSize({ width, height: 1000 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
      await question.screenshot({ path: `${shots}/sources-disputed-unsent-${theme}-${width}.png` });
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// Review 16, E1 and E3. An answer was rebuilt from its claims joined by spaces: a list lost its lines, and a Chinese
// answer, one claim however many sentences, got spaces it never had.
test('an answer is shown as written: its lines and lists kept, no space added after a Chinese full stop', { skip: !url, timeout: 90000 }, async () => {
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
    await mountBrief(page, { text: 'Relance préparée pour Dupont [1].\n\n- Dupont : e-mail envoyé [2]\n- Martin : à rappeler\n\nRéponse attendue lundi. [1]' });
    const said = page.locator('.brief-handed').filter({ hasText: 'Relancer Dupont sur le devis' }).locator('.sourced__text');
    await said.getByText('- Dupont : e-mail envoyé').waitFor();
    const lines = (await said.innerText()).replace(/\u2060\[\d\]/g, '').replace(/no source/g, '').split('\n').map((l) => l.trim());
    assert.deepEqual(lines, ['Relance préparée pour Dupont.', '', '- Dupont : e-mail envoyé', '- Martin : à rappeler', '', 'Réponse attendue lundi.'], 'each line where the team wrote it');
    if (shots) {
      mkdirSync(shots, { recursive: true });
      for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
        await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
        await page.setViewportSize({ width, height: 1000 });
        // The theme's colours ease in: the picture waits for them.
        await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
        await page.locator('.brief-handed').filter({ hasText: 'Relancer Dupont sur le devis' }).screenshot({ path: `${shots}/sources-lines-${theme}-${width}.png` });
      }
    }
    await page.close();
    const zh = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    zh.on('pageerror', (e) => errors.push(e.message)); zh.setDefaultTimeout(10000);
    await mountBrief(zh, { locale: 'zh', text: '杜邦先生已签字[1]。他在等我们的回复[2]。' });
    const chinese = zh.locator('.brief-handed').filter({ hasText: 'Relancer Dupont sur le devis' }).locator('.sourced__text');
    await chinese.getByText('他在等我们的回复。').waitFor();
    assert.equal((await chinese.innerText()).replace(/\u2060/g, ''), '杜邦先生已签字。[1]他在等我们的回复。[2]', 'two claims, each cited, with no space added');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// Review 34. A reference or a name in the task that no record holds is said under the answer, where the owner reads it
// and can correct the task, and in the list of what was not sent; nothing was sent in its place.
test('a reference no record holds is said under the answer and in what was not sent', { skip: !url, timeout: 90000 }, async () => {
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
    const missing = { ...sent, items: sent.items.slice(0, 1), unsent: { unmatched: ['OT-2026-0007', 'Hotel du Parcs'] } };
    await mountBrief(page, { given: missing, text: "Je n'ai trouvé aucune intervention OT-2026-0007 [no source]. Laquelle faut-il envoyer ?" });
    const row = page.locator('.brief-handed').filter({ hasText: 'Relancer Dupont sur le devis' });
    const note = row.locator('.context-sent__unmatched');
    await note.waitFor();
    assert.equal((await note.innerText()).replace(/search_off\s*/, '').trim(), 'No matching record for OT-2026-0007 and Hotel du Parcs: nothing was sent in its place. Check the name or the number in the task.');
    assert.equal(await note.getAttribute('role'), 'status');
    await row.getByRole('button', { name: 'See what was sent' }).click();
    const group = page.locator('dialog .context-sent__group[data-part="unsent"]');
    assert.deepEqual(await group.locator('li strong').allInnerTexts(), ['OT-2026-0007: no matching record', 'Hotel du Parcs: no matching record']);
    if (shots) {
      mkdirSync(shots, { recursive: true });
      await page.keyboard.press('Escape');
      for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
        await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
        await page.setViewportSize({ width, height: 1000 });
        await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
        await row.screenshot({ path: `${shots}/sources-unmatched-${theme}-${width}.png` });
      }
    }
    // Every language says it.
    for (const locale of ['zh', 'ko', 'ja', 'es', 'fr', 'ru']) {
      await page.evaluate((l) => window.fixture.i18n.setLocale(l), locale);
      assert.doesNotMatch(await note.innerText(), /No matching record/, locale);
      assert.match(await note.innerText(), /OT-2026-0007/, locale);
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// Review 37. "La facture porte le numéro 42. Le client a payé [2]." was shown as one sentence sourced by the register:
// the invoice number, which no record supports, read as checked. Each sentence now carries its own mark, and words
// written before "[no source]" keep it though the rest of their sentence cites a record.
test('a sentence that ends on a number is marked on its own, and a claim keeps its no-source mark inside a sentence', { skip: !url, timeout: 90000 }, async () => {
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
    await mountBrief(page, { locale: 'fr', text: 'La facture porte le numéro 42. Le client a payé [2]. Le devis est de 1200 [no source] et il attend notre relance [1]. Visite prévue le 12 déc. M. Dupont confirme [2].' });
    const said = page.locator('.brief-handed').filter({ hasText: 'Relancer Dupont sur le devis' }).locator('.sourced__text');
    await said.getByText('La facture porte le numéro 42.').waitFor();
    const read = await said.evaluate((el) => [...el.children].filter((c) => !/^\s*$/.test(c.textContent)).map((c) => (c.classList.contains('sourced__none') ? '(none)' : c.classList.contains('sourced__cite') ? c.textContent.replace(/⁠/g, '') : c.textContent)));
    assert.deepEqual(read, ['La facture porte le numéro 42.', '(none)', 'Le client a payé.', '[1]', 'Le devis est de 1200', '(none)', 'et il attend notre relance.', '[2]', 'Visite prévue le 12 déc.', '(none)', 'M. Dupont confirme.', '[1]']);
    if (shots) {
      mkdirSync(shots, { recursive: true });
      for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
        await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
        await page.setViewportSize({ width, height: 1000 });
        await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
        await page.locator('.brief-handed').filter({ hasText: 'Relancer Dupont sur le devis' }).screenshot({ path: `${shots}/sources-sentence-ends-${theme}-${width}.png` });
      }
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
