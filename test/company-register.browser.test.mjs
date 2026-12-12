import test from 'node:test';
// Loaded at the top: BONZAI_UI_URL is then read without a trailing slash.
import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { waitForFonts } from './helpers/fonts-loaded.mjs';

// The teams of one business read one register, built from the records they keep. Each value says which
// team's record holds it and when that record last changed. When two records disagree, both values stay, the
// owner is asked once (in the register and in the brief of each team that holds one), and the team waits until
// they choose: the owner's name goes with the choice.
const url = process.env.BONZAI_UI_URL;
const shots = process.env.BONZAI_SHOTS_DIR;
const day = (iso) => Date.parse(`${iso}T09:00:00Z`);
const src = (team, kind, at) => ({ teamId: team.toLowerCase(), team, kind, id: `${kind}-${team}`, at: day(at) });
const disputed = {
  key: 'customer|hotel du parc|address', kind: 'customer', subject: 'Hôtel du Parc', subjectKey: 'hotel du parc', fact: 'address', status: 'disputed', value: null, at: day('2026-12-09'), teams: ['maintenance', 'ventes'],
  values: [
    { value: '4 boulevard Général de Gaulle, 97200 Fort-de-France', sources: [src('Maintenance', 'client', '2026-12-08')] },
    { value: '12 rue des Palmiers, 97200 Fort-de-France', sources: [src('Ventes', 'client', '2026-12-09')] },
  ],
};
const facts = () => [
  structuredClone(disputed),
  { key: 'customer|hotel du parc|email', kind: 'customer', subject: 'Hôtel du Parc', subjectKey: 'hotel du parc', fact: 'email', status: 'agreed', value: 'accueil@hotelduparc.example', at: day('2026-12-09'), teams: ['maintenance', 'ventes'], values: [{ value: 'accueil@hotelduparc.example', sources: [src('Maintenance', 'client', '2026-12-08'), src('Ventes', 'client', '2026-12-09')] }] },
  { key: 'site|hotel du parc/batiment b|commune', kind: 'site', subject: 'Bâtiment B (Hôtel du Parc)', subjectKey: 'hotel du parc/batiment b', fact: 'commune', status: 'single', value: 'Fort-de-France', at: day('2026-11-20'), teams: ['maintenance'], values: [{ value: 'Fort-de-France', sources: [src('Maintenance', 'site', '2026-11-20')] }] },
  { key: 'supplier|clim pro|email', kind: 'supplier', subject: 'Clim Pro Antilles', subjectKey: 'clim pro antilles', fact: 'email', status: 'answered', value: 'achats@climpro.example', answer: { value: 'achats@climpro.example', by: 'Mme Hoarau', at: day('2026-12-02') }, at: day('2026-12-01'), teams: ['achats', 'maintenance'], values: [{ value: 'achats@climpro.example', sources: [src('Achats', 'supplier', '2026-12-01')] }, { value: 'ventes@climpro.example', sources: [src('Maintenance', 'supplier', '2026-10-14')] }] },
  { key: 'term|contrat 2026|ends', kind: 'term', subject: 'Contrat de maintenance 2026', subjectKey: 'contrat de maintenance 2026', fact: 'ends', status: 'single', value: '2026-12-31', at: day('2026-01-05'), teams: ['maintenance'], values: [{ value: '2026-12-31', sources: [src('Maintenance', 'contract', '2026-01-05')] }] },
  { key: 'decider|achats:mme hoarau|approves', kind: 'decider', subject: 'Mme Hoarau', subjectKey: 'achats:mme hoarau', fact: 'approves', status: 'single', value: 'purchases_direction', at: day('2026-11-02'), teams: ['achats'], values: [{ value: 'purchases_direction', sources: [{ teamId: 'achats', team: 'Achats', kind: 'purchasing_policy', id: 'achats', at: day('2026-11-02') }] }] },
];

// Review 32: every control the owner can reach says what it does, on hover and on keyboard focus: the values to
// choose, the name for the log, the search and the team to join included.
const untipped = (page, root) => page.evaluate((root) => [...document.querySelectorAll(`${root} :is(button, input, select, textarea)`)]
  .filter((c) => c.offsetParent && !c.__bzTip).map((c) => `${c.tagName} ${c.type || ''} ${c.getAttribute('aria-label') || c.name || ''}`.trim()), root);

async function mount(page, { theme = 'dark', locale = 'en', view = 'register' } = {}) {
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:var(--bz-space-6);background:var(--bz-canvas);color:var(--bz-fg);font-family:var(--bz-font-body)}</style></head><body><div id="app"></div></body></html>`);
  await page.evaluate(async ({ facts, locale, view, now }) => {
    localStorage.removeItem('bz.owner.name');
    // Ventes and Maintenance bill as one business; the Studio is another team of the device the owner may join.
    const members = [{ id: 'ventes', name: 'Ventes', current: true, siren: '552100554', joined: null }, { id: 'maintenance', name: 'Maintenance', current: false, siren: '552100554', joined: null }];
    const calls = (window.fixture = { calls: [], facts, members, others: [{ id: 'studio', name: 'Studio' }] }).calls;
    const scope = () => ({ teams: window.fixture.members.length, members: window.fixture.members, others: window.fixture.others });
    // The register as the main process gives it; an answer turns the disputed fact into the owner's choice.
    const methods = {
      register: () => ({ facts: window.fixture.facts, disputed: window.fixture.facts.filter((f) => f.status === 'disputed').length, ...scope() }),
      registerJoin: ({ teamId }) => {
        const team = window.fixture.others.find((t) => t.id === teamId);
        window.fixture.others = window.fixture.others.filter((t) => t !== team);
        window.fixture.members.push({ ...team, current: false, siren: null, joined: { by: '', at: now } });
        return methods.register();
      },
      registerSeparate: ({ teamId }) => {
        const team = window.fixture.members.find((t) => t.id === teamId);
        window.fixture.members = window.fixture.members.filter((t) => t !== team);
        window.fixture.others.push({ id: team.id, name: team.name });
        return methods.register();
      },
      registerAnswer: (input) => {
        const f = window.fixture.facts.find((x) => x.key === input.key);
        Object.assign(f, { status: 'answered', value: input.value, answer: { value: input.value, by: input.answeredBy, at: now } });
        return f;
      },
      brief: () => {
        const open = window.fixture.facts.filter((f) => f.status === 'disputed');
        return { generatedAt: now, since: now - 86400000, seenAt: null, capped: false, domains: ['team'], empty: false, outcome: { domain: 'team', days: 30, goals: { active: 1, met: 0, late: 0, none: false }, blockers: [] },
          sections: { arrived: [], done: [], unplaced: [], watch: [], decide: open.length ? [{ code: 'facts_disputed', count: open.length, params: {}, refs: open.map((f) => ({ type: 'fact', id: f.key, label: f.subject, kind: f.kind, fact: f.fact, values: f.values })) }] : [] } };
      },
      rules: () => [], autonomy: () => [], corrections: () => [], seen: () => ({}),
    };
    window.electronAPI = { db: { team: { brief: async (companyId, method, input) => { calls.push([method, input]); return structuredClone(methods[method](input)); }, onChanged: () => () => {} } } };
    const source = await fetch('/src/components/company/CompanyRegister.vue').then((r) => r.text());
    const vue = source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
    const { createApp, h } = await import(vue);
    const { i18n, createI18nPlugin } = await import('/src/i18n/index.js');
    i18n.setLocale(locale);
    window.fixture.i18n = i18n;
    const { default: View } = await import(view === 'brief' ? '/src/components/company/CompanyBrief.vue' : '/src/components/company/CompanyRegister.vue');
    // A cited record the view asks the team's screen to open (review 14).
    window.fixture.opened = [];
    const onOpenCited = (target) => window.fixture.opened.push(JSON.parse(JSON.stringify(target)));
    const props = view === 'brief' ? { companyId: 'ventes', tasks: [], roles: ['CEO'], onOpenCited } : { companyId: 'ventes', onOpenCited };
    createApp({ render: () => h(View, props) }).use(createI18nPlugin()).mount('#app');
  }, { facts: facts(), locale, view, now: day('2026-12-10') });
}

test('the register shows every fact with its source and date, and a disagreement waits for the owner’s choice', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
    await mount(page);
    const head = page.locator('.register-figures');
    await page.waitForFunction(() => [...document.querySelectorAll('.register-figures b')].map((b) => b.textContent.trim()).join(',') === '6,1,2');

    // The disagreement: both values, each under the team and record that hold it, and the date that record changed.
    const question = page.locator('.register-question').first();
    await question.getByText('Your records give 2 values. Which one is right? Until you choose, the team uses none of them.').waitFor();
    await question.getByText('Maintenance · customer record · December 8, 2026').waitFor();
    await question.getByText('Ventes · customer record · December 9, 2026').waitFor();
    const keep = question.getByRole('button', { name: 'Keep this value' });
    assert.equal(await keep.isDisabled(), true, 'nothing is chosen yet');
    await question.getByText('12 rue des Palmiers, 97200 Fort-de-France').click();
    assert.equal(await keep.isDisabled(), true, 'the owner’s name goes with the choice');
    await question.getByLabel('Your name, for the log').fill('Wilhem');
    await keep.click();
    await page.waitForFunction(() => window.fixture.calls.some(([m]) => m === 'registerAnswer'));
    const [, answer] = (await page.evaluate(() => window.fixture.calls)).find(([m]) => m === 'registerAnswer');
    assert.deepEqual(answer, { key: 'customer|hotel du parc|address', value: '12 rue des Palmiers, 97200 Fort-de-France', answeredBy: 'Wilhem' });
    await page.getByText('Chosen by Wilhem on December 10, 2026').waitFor();
    assert.equal(await page.locator('.register-question').count(), 0, 'answered, the question is gone');

    // An agreed value cites every record that holds it; the owner's earlier choice says who chose and when.
    const email = page.locator('.register-subject').filter({ hasText: 'Hôtel du Parc' }).locator('.register-fact').filter({ hasText: 'accueil@hotelduparc.example' });
    await email.getByText('Maintenance · customer record · December 8, 2026').waitFor();
    await email.getByText('Ventes · customer record · December 9, 2026').waitFor();
    // The owner's earlier choice cites the record that holds it; the record that still says otherwise is named apart.
    const chosen = page.locator('.register-subject').filter({ hasText: 'Clim Pro Antilles' });
    await chosen.getByText('Chosen by Mme Hoarau on December 2, 2026').waitFor();
    assert.match((await chosen.locator('.register-value').first().innerText()).replace(/\s+/g, ' '), /^achats@climpro\.example Achats · supplier record · December 1, 2026 Chosen by/);
    await chosen.locator('.register-value--other').getByText('Another record still says ventes@climpro.example').waitFor();
    await chosen.locator('.register-value--other').getByText('Maintenance · supplier record · October 14, 2026').waitFor();
    // The app's own codes are said as words.
    await page.getByText('purchases, including above the management threshold').waitFor();

    // One kind at a time, or a search on a name, an address or a number.
    await page.getByRole('button', { name: /^Supplier/ }).click();
    assert.deepEqual(await page.locator('.register-subject h4').allInnerTexts(), ['Clim Pro Antilles']);
    await page.getByRole('button', { name: /^All/ }).click();
    await page.getByLabel('Search a name, an address, a number').fill('palmiers');
    assert.deepEqual(await page.locator('.register-subject h4').allInnerTexts(), ['Hôtel du Parc']);
    await page.getByLabel('Search a name, an address, a number').fill('zzz');
    await page.getByText('No fact matches.').waitFor();
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('two records that disagree make one question in the brief, answered there for every team', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
    await mount(page, { view: 'brief' });
    const line = page.locator('.brief-line').filter({ hasText: 'your records disagree on' });
    await line.getByText(/fact your records disagree on: the team waits for your choice/).waitFor();
    assert.equal(await line.count(), 1, 'one question');
    await line.locator('.brief-line__head').click();
    const question = line.locator('.register-question');
    await question.getByText('Hôtel du Parc · Address').waitFor();
    assert.deepEqual(await untipped(page, '.register-question'), [], 'a control of the question without a tip');
    await question.getByText('4 boulevard Général de Gaulle, 97200 Fort-de-France').click();
    await question.getByLabel('Your name, for the log').fill('Wilhem');
    // Review 63, D6. The choice is the app's own control, not the browser's radio button, which kept the system's
    // size and colours beside the app's: drawn from the tokens, its dot showing on the value chosen and on no other.
    await page.waitForTimeout(400); // the dot and the ring ease in
    const drawn = await question.locator('.register-choice input').evaluateAll((inputs) => {
      const token = (name) => { const probe = document.createElement('i'); probe.style.cssText = `position:absolute;width:var(${name});color:var(${name})`; document.body.append(probe); const cs = getComputedStyle(probe), out = [cs.width, cs.color]; probe.remove(); return out; };
      const [size] = token('--bz-space-4'), [, accent] = token('--bz-accent');
      return inputs.map((input) => { const cs = getComputedStyle(input), dot = getComputedStyle(input, '::before');
        return { type: input.type, checked: input.checked, native: cs.appearance !== 'none', sized: cs.width === size && cs.height === size, round: cs.borderRadius === '50%', ring: cs.borderColor === accent, dot: dot.transform !== 'matrix(0, 0, 0, 0, 0, 0)', dotAccent: dot.backgroundColor === accent }; });
    });
    assert.equal(drawn.length >= 2, true);
    assert.deepEqual(drawn.map((d) => [d.type, d.native, d.sized, d.round, d.dotAccent]), drawn.map(() => ['radio', false, true, true, true]));
    assert.deepEqual(drawn.map((d) => [d.ring, d.dot]), drawn.map((d) => [d.checked, d.checked]));
    assert.equal(drawn.filter((d) => d.checked).length, 1);
    // The ask box's hint is longer than a narrow box: it ends in an ellipsis, never in the middle of a word.
    assert.deepEqual(await page.locator('.brief-ask__field input').evaluate((input) => [getComputedStyle(input).textOverflow, getComputedStyle(input, '::placeholder').textOverflow]), ['ellipsis', 'ellipsis']);
    if (shots) {
      mkdirSync(shots, { recursive: true });
      for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
        await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
        await page.setViewportSize({ width, height: 1000 });
        await waitForFonts(page);
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${shots}/register-brief-question-${theme}-${width}.png`, fullPage: true });
      }
    }
    await question.getByRole('button', { name: 'Keep this value' }).click();
    await page.waitForFunction(() => !document.querySelector('.register-question'));
    assert.equal(await page.locator('.brief-line').filter({ hasText: 'your records disagree on' }).count(), 0, 'the brief no longer asks');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('the register reads well in dark and light, wide and narrow, in every language', { skip: !url, timeout: 150000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    if (shots) mkdirSync(shots, { recursive: true });
    for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
      const page = await browser.newPage({ viewport: { width, height: 1000 } }), errors = [];
      page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
      await mount(page, { theme });
      await page.locator('.register-question').waitFor();
      await page.waitForTimeout(800);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
      assert.equal(await page.locator('.register-join__select').count(), 1, 'the team to join is offered');
      assert.deepEqual(await untipped(page, '.register'), [], `${theme} ${width}: a control without a tip`);
      if (shots) await page.screenshot({ path: `${shots}/register-${theme}-${width}.png`, fullPage: true });
      // Review 14: a contract's last day is said as the owner writes a date, never as "2026-12-31".
      assert.doesNotMatch(await page.locator('.register').innerText(), /\b2026-12-31\b/);
      for (const locale of ['fr', 'es', 'ja', 'ko', 'ru', 'zh']) {
        await page.evaluate((l) => window.fixture.i18n.setLocale(l), locale);
        await page.waitForFunction(() => !document.querySelector('.register')?.innerText.includes('Keep this value')).catch(async () => assert.fail(`${locale}: ${await page.locator('.register').innerText()}`));
        if (locale === 'fr') await page.getByText('31 décembre 2026').first().waitFor();
        const text = (await page.locator('.register').innerText()).replace(/Hôtel du Parc|Clim Pro Antilles|Mme Hoarau|Maintenance|Fort-de-France|Contrat de maintenance 2026/g, '');
        assert.doesNotMatch(text.replace(/Ventes|Studio/g, ''), /\b(?:Customer|Supplier|Address|Keep this value|Your records|customer record|Facts|To decide|Teams|Search|December|Who decides|Chosen by|Another record|This team|Bills as|Join registers|Choose a team)\b/, `${locale}: every word of the register is in the owner's language`);
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});

// Two businesses on one device are never compared: a register is shared by the teams that bill as one business,
// and by the teams the owner joins. Joining is undone by Separate; one business cannot be split.
test('the owner joins another team to this register and separates it again', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
    await mount(page);
    const teams = page.locator('[data-tour="register-teams"]');
    await teams.getByText('This team · Bills as SIREN 552 100 554').waitFor();
    await teams.getByText(/^Bills as SIREN 552 100 554$/).waitFor();
    assert.equal(await teams.getByRole('button', { name: 'Separate' }).count(), 0, 'teams of one business are never split');
    const join = teams.getByRole('button', { name: 'Join registers' });
    assert.equal(await join.isDisabled(), true, 'a team is chosen first');
    await teams.getByLabel('Team to join').selectOption('studio');
    await join.hover();
    await page.locator('#bz-tip').getByText('Both teams read one register from now on; a fact their records state differently becomes a question. You can separate them again.').waitFor();
    await join.click();
    await teams.getByText('Joined on December 10, 2026').waitFor();
    assert.deepEqual((await page.evaluate(() => window.fixture.calls)).filter(([m]) => m === 'registerJoin').map(([, i]) => i), [{ teamId: 'studio' }]);
    await page.waitForFunction(() => document.querySelectorAll('.register-figures b')[2]?.textContent.trim() === '3');
    assert.equal(await teams.getByLabel('Team to join').count(), 0, 'no other team is left to join');
    await page.mouse.move(0, 0);
    if (shots) {
      mkdirSync(shots, { recursive: true });
      for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
        await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
        await page.setViewportSize({ width, height: 1000 });
        await page.waitForTimeout(300);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
        await teams.screenshot({ path: `${shots}/register-teams-${theme}-${width}.png` });
      }
      await page.setViewportSize({ width: 1440, height: 1000 });
    }
    // Undone: the studio reads its own register again and may be joined later.
    const separate = teams.getByRole('button', { name: 'Separate' });
    await separate.hover();
    await page.locator('#bz-tip').getByText('This team reads its own register again, with the answers it had. You can join them again.').waitFor();
    await separate.click();
    await teams.getByLabel('Team to join').waitFor();
    assert.deepEqual((await page.evaluate(() => window.fixture.calls)).filter(([m]) => m === 'registerSeparate').map(([, i]) => i), [{ teamId: 'studio' }]);
    assert.equal(await teams.getByText('Studio').count(), 1, 'offered again');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// A step held by the register says why in the owner's language (review 14 R8): the team's own record of the step keeps
// the English reason its next model call reads; the owner reads the fact and the subject in their words.
test('a step held by the register says why in the owner’s language', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 700 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent(`<html data-theme="dark"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:var(--bz-space-6);background:var(--bz-canvas);color:var(--bz-fg);font-family:var(--bz-font-body)}</style></head><body><div id="app"></div></body></html>`);
    await page.evaluate(async () => {
      // Vue and the app's i18n as the component itself imports them: one copy of each, whatever the server re-served.
      const source = await fetch('/src/components/company/CompanyWorkflowProgress.vue').then((r) => r.text());
      const { createApp, h } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
      const { i18n, createI18nPlugin } = await import(source.match(/from ["']([^"']*\/src\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
      const { waitReason } = await import('/src/shared/registerGuard.js');
      const { default: Progress } = await import('/src/components/company/CompanyWorkflowProgress.vue');
      i18n.setLocale('fr');
      window.fixture = { i18n };
      const reason = waitReason({ fact: 'address', kind: 'customer', status: 'disputed', subject: 'Hôtel du Parc' });
      const stages = [{ id: 'prepare', label: 'Prepare', status: 'done' }, { id: 'execute', label: 'Execute', status: 'blocked', detail: reason }, { id: 'review', label: 'Review', status: 'pending' }];
      const issue = { id: 'case-1', execution: { steps: [{ id: 's1', status: 'failed', error: reason, action: { title: 'Relancer Hôtel du Parc' } }] } };
      createApp({ render: () => h(Progress, { stages, issue }) }).use(createI18nPlugin()).mount('#app');
    });
    await page.locator('.workflow-progress__receipts summary').click();
    const said = 'En attente de votre choix : les fiches ne concordent pas sur Hôtel du Parc · Adresse.';
    assert.ok((await page.locator('.workflow-progress__reason').innerText()).startsWith(said), 'the stage says it in French');
    await page.locator('.workflow-progress__receipts li p').filter({ hasText: said }).waitFor({ timeout: 5000 }); // and so does the step
    assert.doesNotMatch(await page.locator('.workflow-progress').innerText(), /Waiting|disputed/);
    await page.evaluate(() => window.fixture.i18n.setLocale('ja'));
    await page.locator('.workflow-progress__receipts li p').filter({ hasText: 'ご判断待ち：Hôtel du Parc · 住所' }).waitFor();
    if (shots) mkdirSync(shots, { recursive: true });
    for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      await page.setViewportSize({ width, height: 700 });
      // Two frames after a resize, so a picture shows this layout and not the last one drawn.
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${theme}/${width} fits`);
      if (shots) await page.screenshot({ path: `${shots}/register-hold-${theme}-${width}.png` });
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// Review 14: each record a value comes from opens where it lives, so the owner can correct it there: the customer, the
// site, the supplier, the purchasing policy, in its own team. A maintenance team's own contract has no page of its own:
// it is named, not offered as a link that would open nothing.
test('each record a value comes from opens where it lives, in its own team', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    for (const view of ['register', 'brief']) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
      page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
      await mount(page, { view });
      if (view === 'brief') await page.locator('.brief-line__head').filter({ hasText: /disagree|value/i }).first().click();
      const question = page.locator('.register-question').first();
      const maintenance = question.getByRole('button', { name: 'Maintenance · customer record · December 8, 2026' });
      await maintenance.hover();
      await page.getByRole('tooltip').getByText('Opens this record in Maintenance.').waitFor();
      await maintenance.click();
      const opened = await page.evaluate(() => window.fixture.opened);
      assert.deepEqual(opened, [{ source: { teamId: 'maintenance', team: 'Maintenance', kind: 'client', id: 'client-Maintenance', at: day('2026-12-08') } }], `${view}: the customer record of Maintenance`);
      assert.equal(await question.getByRole('radio', { checked: true }).count(), 0, `${view}: opening a record chooses nothing`);
      assert.deepEqual(errors, []);
      if (view === 'register') {
        await page.getByRole('button', { name: 'Maintenance · site record · November 20, 2026' }).click();
        await page.getByRole('button', { name: 'Achats · supplier record · December 1, 2026' }).click();
        assert.deepEqual((await page.evaluate(() => window.fixture.opened)).slice(1).map((o) => [o.source.teamId, o.source.kind, o.source.id]),
          [['maintenance', 'site', 'site-Maintenance'], ['achats', 'supplier', 'supplier-Achats']]);
        const contract = page.locator('.register-subject').filter({ hasText: 'Contrat de maintenance 2026' });
        await contract.getByText('Maintenance · contract · January 5, 2026').waitFor();
        assert.equal(await contract.getByRole('button', { name: /contract/ }).count(), 0, 'a team contract is named, not a link');
        if (shots) {
          mkdirSync(shots, { recursive: true });
          for (const theme of ['dark', 'light']) {
            await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme);
            await page.getByRole('button', { name: 'Achats · supplier record · December 1, 2026' }).focus();
            await page.locator('.register-subject').filter({ hasText: 'Clim Pro Antilles' }).screenshot({ path: `${shots}/register-sources-${theme}.png` });
          }
        }
      }
      await page.close();
    }
  } finally { await browser.close(); }
});
