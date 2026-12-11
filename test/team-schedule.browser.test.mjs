import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

// A team's schedule (TEAM_OUTCOMES standard 5): every schedule and heartbeat lane of the team in one list, what
// runs, its next run in the owner's local time, its last run and how it ended (waiting for the owner, done, or
// failed with its reason), with pause and run now.
const url = process.env.BONZAI_UI_URL;
const shots = process.env.BONZAI_SHOTS_DIR;
const AT = (d, h, m = 0) => Date.UTC(2026, 11, d, h, m); // Martinique is four hours behind UTC
const overview = {
  status: 'active', demo: false, active: true,
  items: [
    { kind: 'schedule', id: 'weekly', title: 'Envoyer le point de trésorerie', role: 'CFO', cadence: { every: 'week', weekday: 1, at: '09:00' }, enabled: true,
      next: AT(14, 13), last: { at: AT(7, 13), issueId: 'task-7', outcome: 'waiting_owner', reason: 'Quel compte bancaire ?' } },
    { kind: 'schedule', id: 'bank', title: 'Vérifier le relevé bancaire', role: 'CFO', cadence: { every: 'day', at: '08:00' }, enabled: true,
      next: AT(11, 12), last: { at: AT(10, 12), issueId: 'task-9', outcome: 'failed', reason: 'The bank export is missing.' } },
    { kind: 'schedule', id: 'paused', title: 'Relancer les impayés', role: 'CFO', cadence: { every: 'month', day: 5, at: '10:00' }, enabled: false, next: null, last: null },
    { kind: 'lane', id: 'ceo', enabled: true, everyMinutes: 60, running: false, next: AT(10, 14, 30), last: { outcome: 'done', at: AT(10, 13, 30), reason: '', manual: false } },
    { kind: 'lane', id: 'roles', enabled: false, everyMinutes: 30, running: false, next: null, last: { outcome: 'failed', at: AT(10, 13, 5), reason: 'Model server unreachable', manual: false } },
  ],
};

async function mount(page, { theme = 'dark', locale = 'en' } = {}) {
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:var(--bz-space-6);background:var(--bz-canvas);color:var(--bz-fg);font-family:var(--bz-font-body)}</style></head><body><div id="app"></div></body></html>`);
  await page.evaluate(async ({ overview, locale }) => {
    window.fixture = { calls: [], opened: [], refuse: null };
    window.electronAPI = { db: { schedules: {
      overview: async () => structuredClone(overview),
      runNow: async (companyId, id) => { window.fixture.calls.push(['runNow', id]); return window.fixture.refuse ? { created: null, refused: window.fixture.refuse } : { created: { id: 'new' }, refused: null }; },
      update: async (companyId, id, patch) => { window.fixture.calls.push(['update', id, patch]); return {}; },
      onChanged: () => () => {},
    } } };
    const source = await fetch('/src/components/company/CompanyPlanning.vue').then((r) => r.text());
    const vue = source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
    const { createApp, h } = await import(vue);
    const { default: Planning } = await import('/src/components/company/CompanyPlanning.vue');
    const { default: store } = await import('/src/stores/companyStore.js');
    // The lane's pause goes to the team's charter through the store: recorded here, not saved.
    store.setLanePaused = async (companyId, lane, paused) => { window.fixture.calls.push(['lane', lane, paused]); };
    const { i18n, createI18nPlugin } = await import('/src/i18n/index.js');
    i18n.setLocale(locale);
    window.fixture.i18n = i18n;
    const charter = { id: 'finance', name: 'Finance', status: 'active', roles: { CFO: { companion: 'finance' } } };
    createApp({ render: () => h(Planning, { charter, goals: [], onOpenTask: (id) => window.fixture.opened.push(id) }) }).use(createI18nPlugin()).mount('#app');
  }, { overview, locale });
}

const launch = () => chromium.launch({ channel: 'chrome', headless: true }).then((browser) => guardLocalServers(browser));
const context = (browser, width = 1440) => browser.newContext({ viewport: { width, height: 1000 }, timezoneId: 'America/Martinique', locale: 'en-US' });

test('every schedule and heartbeat lane shows what runs, its next run in local time and how its last run ended', { skip: !url, timeout: 90000 }, async () => {
  const browser = await launch();
  try {
    const page = await (await context(browser)).newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
    await mount(page);
    const rows = page.locator('.planning-list li');
    await rows.first().waitFor();
    assert.equal(await rows.count(), 5, 'three schedules and two heartbeat lanes');
    const row = (key) => page.locator(`[data-schedule="${key}"]`);
    const text = async (key) => (await row(key).innerText()).replace(/\s+/g, ' ');
    // The next run in the owner's local time: 13:00 UTC is 9:00 AM in Martinique.
    assert.match(await text('schedule:weekly'), /Envoyer le point de trésorerie Finance · Weekly on Monday at 09:00 Next run Mon, Dec 14, 9:00 AM Last run Mon, Dec 7, 9:00 AM Waiting for you Quel compte bancaire \? Open the task/);
    assert.match(await text('schedule:bank'), /Last run Thu, Dec 10, 8:00 AM Failed The bank export is missing\./, 'failed, with its reason');
    assert.match(await text('schedule:paused'), /Next run None while paused Last run Not run yet/);
    assert.match(await text('lane:ceo'), /^Team planning Heartbeat Turns the team’s goals into tasks · Every 60 min Next run Thu, Dec 10, 10:30 AM Last run Thu, Dec 10, 9:30 AM Done/);
    assert.match(await text('lane:roles'), /^Task execution Heartbeat Each role works its open tasks · Every 30 min Next run None while paused Last run Thu, Dec 10, 9:05 AM Failed Model server unreachable/);

    if (shots) {
      mkdirSync(shots, { recursive: true });
      for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
        await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
        await page.setViewportSize({ width, height: 1000 });
        await page.mouse.move(0, 0);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
        await page.locator('.company-planning').screenshot({ path: `${shots}/team-schedule-${theme}-${width}.png` });
      }
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    // Open the task a run left.
    await row('schedule:weekly').getByRole('button', { name: 'Open the task' }).click();
    assert.deepEqual(await page.evaluate(() => window.fixture.opened), ['task-7']);
    // Run now: a schedule runs once; a refusal is said in the owner's language.
    await row('schedule:bank').getByRole('button', { name: 'Run now' }).click();
    await page.evaluate(() => { window.fixture.refuse = 'unfinished'; });
    await row('schedule:weekly').getByRole('button', { name: 'Run now' }).click();
    await page.getByRole('alert').getByText('The previous run is still unfinished: open it first.').waitFor();
    // Pause and resume: a schedule pauses itself, a lane pauses in the team's charter.
    await row('schedule:weekly').getByRole('switch', { name: 'Automatic runs: Envoyer le point de trésorerie' }).click();
    await row('lane:roles').getByRole('switch', { name: 'Automatic runs: Task execution' }).click();
    assert.deepEqual(await page.evaluate(() => window.fixture.calls), [['runNow', 'bank'], ['runNow', 'weekly'], ['update', 'weekly', { enabled: false }], ['lane', 'roles', false]]);

    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('the schedule reads in every language', { skip: !url, timeout: 120000 }, async () => {
  const browser = await launch();
  try {
    for (const locale of ['fr', 'es', 'ja', 'ko', 'ru', 'zh']) {
      const page = await (await context(browser)).newPage(), errors = [];
      page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
      await mount(page, { locale });
      await page.locator('.planning-list li').first().waitFor();
      const text = (await page.locator('.planning-list').innerText())
        .replace(/Envoyer le point de trésorerie|Vérifier le relevé bancaire|Relancer les impayés|Quel compte bancaire \?|The bank export is missing\.|Model server unreachable|play_arrow|delete/g, '');
      assert.doesNotMatch(text, /\b(?:Next run|Last run|Run now|Waiting for you|Failed|Done|Team planning|Task execution|Heartbeat|Open the task|None while paused|Not run yet|Every|Weekly|Daily|Monthly|Dec|Mon|Thu)\b/, `${locale}: ${text}`);
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});
