// An owner who reads French, Spanish or Japanese opens the team settings and finds every section, label, option and
// tip in that language (review 34 found "Timezone", "Currency" and "Autonomy" in English on a French screen), and a
// control that changes something says what when it is pointed at.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { companyScreenRows as rows } from '../src/i18n/screen-company.js';
const url = process.env.BONZAI_UI_URL;
const shots = process.env.BONZAI_SHOTS_DIR;
const locales = ['en', 'zh', 'ko', 'ja', 'es', 'fr', 'ru'];
const word = (key, locale) => rows[key][locales.indexOf(locale)];
const sections = {
  identity: { title: 'setSecIdentity', fields: ['setName'] },
  style: { title: 'setSecStyle', fields: ['setVoice', 'setLanguage', 'setDetail'], options: ['setVoiceDirect', 'setVoiceAnalytical', 'setVoiceWarm', 'setVoiceFormal', 'setLanguageAuto', 'setLanguageEn', 'setLanguageFr', 'setDetailBrief', 'setDetailBalanced', 'setDetailThorough'] },
  money: { title: 'setSecMoney', fields: ['setCurrency', 'setReserve', 'setSpendCap'] },
  autonomy: { title: 'setSecAutonomy', fields: ['setAutonomy', 'setMemory', 'setZone', 'setDailyBrief'], options: ['setAutonomyGuided', 'setAutonomyBalanced', 'setAutonomyFree', 'setMemoryFull', 'setMemorySummary', 'setMemorySession'] },
  cadence: { title: 'setSecCadence', fields: ['setCoordinatorCadence', 'setTeammateCadence'] },
  execution: { title: 'setSecExecution', fields: ['setTextMode', 'setTextLimit', 'setMediaMode', 'setMediaLimit'], options: ['setTextSwap', 'setTextSequential', 'setTextParallel', 'setMediaSequential', 'setMediaParallel'] },
};
// The controls nothing reads yet (test/team-settings-words.test.mjs): they are named and promise nothing.
const silent = new Set(['setAutonomy', 'setMemory', 'setDailyBrief']);

test('the team settings are read in the owner’s language, each control with what it changes', { skip: !url, timeout: 180000 }, async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
    await page.route('**/*', (r) => new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort());
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/guide.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:20px;background:var(--bz-canvas);color:var(--bz-fg);font-family:"Fira Sans",sans-serif}*{box-sizing:border-box}</style></head><body><div class="bz-tab-shell company-tab company-screen"><main id="app"></main></div></body></html>');
    await page.evaluate(async (servedDeps) => {
      window.electronAPI = { localExecutionStatus: async () => ({ loaded: 1, loading: 0, activeRequests: 0, activityComplete: true, observedAt: Date.now() }), onModelChanged: () => () => {}, store: { get: async () => [] },
        db: { team: { onChanged: () => () => {}, brief: async (_id, method) => method === 'brief' ? { generatedAt: Date.now(), since: Date.now() - 3600000, seenAt: null, domains: ['team'], empty: true, sections: { arrived: [], done: [], decide: [], unplaced: [], watch: [] } } : [] },
          companions: { list: async () => [] }, teams: { list: async () => [], directory: async () => [], onChanged: () => () => {} }, issues: {} } };
      const { createApp, h, reactive } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: View } = await import('/src/components/company/CompanyDashboard.vue');
      const { default: store } = await import('/src/stores/companyStore.js');
      const { makeCharter } = await import('/src/services/company/charter.js');
      const { i18n, createI18nPlugin } = await import('/src/i18n/index.js'); i18n.setLocale('fr');
      const charter = reactive(makeCharter({ name: 'Froid Service Caraïbes', mission: 'Tenir la maintenance des installations frigorifiques de nos clients.', roles: { CEO: { companion: 'alex' } } }));
      charter.id = 'froid'; charter.status = 'paused';
      const state = reactive({ ...store.state, audit: [], goals: [], approvals: [], catalog: [], issues: [] });
      window.fixture = { state, charter, i18n, saves: [] }; store.refreshActive = async () => {};
      store.update = async (next) => { window.fixture.saves.push(next); Object.assign(charter, next); };
      createApp({ render: () => h(View, { charter, state, initialView: 'charter' }) }).use(createI18nPlugin()).mount('#app');
    }, await servedDepsVersion(url));
    const settings = page.locator('.company-team-settings');
    await settings.waitFor();

    for (const locale of ['fr', 'es', 'zh', 'ko', 'ja', 'ru', 'en']) {
      await page.evaluate((l) => window.fixture.i18n.setLocale(l), locale);
      const categories = page.getByRole('navigation', { name: word('setCategories', locale), exact: true });
      await categories.waitFor();
      for (const [id, section] of Object.entries(sections)) {
        await categories.getByRole('button', { name: word(section.title, locale), exact: true }).click();
        const card = settings.locator('.charter-card:visible');
        await card.getByRole('heading', { name: word(section.title, locale), exact: true }).waitFor();
        assert.deepEqual((await card.locator('label.charter-field > span').allTextContents()).map((t) => t.trim()), section.fields.map((key) => word(key, locale)), `${locale}: the fields of ${id}`);
        if (section.options) assert.deepEqual((await card.locator('label.charter-field select option').allTextContents()).map((t) => t.trim()).filter((t) => !/^[A-Z]{3}$/.test(t)), section.options.map((key) => word(key, locale)), `${locale}: the choices of ${id}`);
        if (locale === 'en') continue;
        // Nothing of the form is left in English: a word that is the same abroad (a currency code, "Formal") is no miss.
        const text = await card.innerText();
        for (const key of [section.title, ...section.fields, ...(section.options || [])]) {
          if (word(key, locale) === word(key, 'en')) continue;
          assert.ok(!text.split('\n').map((line) => line.trim()).includes(word(key, 'en')), `${locale}: “${word(key, 'en')}” is still in English in ${id}`);
        }
      }
      assert.equal((await page.getByRole('button', { name: word('setSave', locale), exact: true }).count()), 1, `${locale}: the save button`);
      assert.equal((await page.getByRole('button', { name: word('setReset', locale), exact: true }).count()), 1, `${locale}: the reset button`);
    }

    // Pointing at a control says what it changes, in the owner's language. A control nothing reads says nothing.
    await page.evaluate(() => window.fixture.i18n.setLocale('fr'));
    const categories = page.getByRole('navigation', { name: word('setCategories', 'fr'), exact: true });
    for (const [id, section] of Object.entries(sections)) {
      await categories.getByRole('button', { name: word(section.title, 'fr'), exact: true }).click();
      for (const key of section.fields) {
        const field = settings.locator('.charter-card:visible label.charter-field').filter({ has: page.locator('span', { hasText: new RegExp(`^${word(key, 'fr').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) });
        await field.locator('span').first().hover();
        if (silent.has(key)) { await page.waitForTimeout(500); assert.equal(await page.getByRole('tooltip').count(), 0, `${key} promises nothing`); }
        else { const tip = page.getByRole('tooltip'); await tip.waitFor(); assert.ok((await tip.innerText()).includes(word(`${key}Tip`, 'fr')), `${id}: ${key} says what it changes`); }
        await page.mouse.move(0, 0); await page.getByRole('tooltip').waitFor({ state: 'hidden' });
      }
    }
    await page.getByRole('button', { name: word('setSave', 'fr'), exact: true }).hover();
    assert.ok((await page.getByRole('tooltip').innerText()).includes(word('setSaveTip', 'fr')));
    await page.mouse.move(0, 0); await page.getByRole('tooltip').waitFor({ state: 'hidden' });

    // The choice is still what is saved: the words changed, the values did not.
    await categories.getByRole('button', { name: word('setSecStyle', 'fr'), exact: true }).click();
    await page.getByLabel(word('setVoice', 'fr'), { exact: true }).selectOption({ label: word('setVoiceFormal', 'fr') });
    await page.getByRole('button', { name: word('setSave', 'fr'), exact: true }).click();
    await page.getByText(word('setSaved', 'fr'), { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.fixture.saves.at(-1).experience.tone), 'formal');

    if (shots) for (const theme of ['default', 'light']) for (const width of [1440, 720]) {
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      await page.setViewportSize({ width, height: 1000 });
      for (const [id, pointed] of [['style', 'setLanguage'], ['money', 'setSpendCap'], ['autonomy', 'setZone'], ['execution', 'setTextMode']]) {
        await page.mouse.move(0, 0);
        await categories.getByRole('button', { name: word(sections[id].title, 'fr'), exact: true }).click();
        const field = settings.locator('.charter-card:visible label.charter-field').filter({ hasText: word(pointed, 'fr') }).first();
        await field.scrollIntoViewIfNeeded(); await field.locator('span').first().hover(); await page.getByRole('tooltip').waitFor();
        await page.screenshot({ path: `${shots}/team-settings-words-${id}-${theme === 'default' ? 'dark' : 'light'}-${width}.png` });
      }
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
