// An owner who reads French, Spanish or Japanese opens the team settings and finds every section, label, option and
// tip in that language (review 34 found "Timezone", "Currency" and "Autonomy" in English on a French screen), every
// control says what it changes when it is pointed at, and no choice is cut in its closed field at any width.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import { companyScreenRows as rows } from '../src/i18n/screen-company.js';
const url = process.env.BONZAI_UI_URL;
const shots = process.env.BONZAI_SHOTS_DIR;
const locales = ['en', 'zh', 'ko', 'ja', 'es', 'fr', 'ru'];
const word = (key, locale) => rows[key][locales.indexOf(locale)];
const sections = {
  identity: { title: 'setSecIdentity', fields: ['setName'] },
  style: { title: 'setSecStyle', fields: ['setVoice', 'setLanguage', 'setDetail'], options: ['setVoiceDirect', 'setVoiceAnalytical', 'setVoiceWarm', 'setVoiceFormal', 'setLanguageAuto', 'setLanguageEn', 'setLanguageFr', 'setDetailBrief', 'setDetailBalanced', 'setDetailThorough'] },
  money: { title: 'setSecMoney', fields: ['setCurrency', 'setReserve', 'setSpendCap'] },
  cadence: { title: 'setSecCadence', fields: ['setZone', 'setCoordinatorCadence', 'setTeammateCadence'] },
  execution: { title: 'setSecExecution', fields: ['setTextMode', 'setTextLimit', 'setMediaMode', 'setMediaLimit'], options: ['setTextOne', 'setTextParallel', 'setMediaSequential', 'setMediaParallel'] },
};
// Each choice of each closed field of the open section, measured in the field's own type against the room it has.
const cutChoices = (page) => page.evaluate(() => {
  const cut = [];
  for (const select of document.querySelectorAll('.company-team-settings .charter-card select')) {
    if (!select.offsetParent) continue;
    const style = getComputedStyle(select), probe = document.createElement('span');
    probe.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:${style.font};letter-spacing:${style.letterSpacing};text-transform:${style.textTransform}`;
    document.body.append(probe);
    // A field that draws its own arrow keeps it in its padding; the system's arrow takes its place inside the box.
    const arrow = style.appearance === 'none' || style.webkitAppearance === 'none' ? 0 : 24;
    const room = select.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - arrow;
    for (const option of select.options) {
      probe.textContent = option.textContent.trim();
      const width = probe.getBoundingClientRect().width;
      if (width > room) cut.push(`“${probe.textContent}” needs ${Math.ceil(width)}px and has ${Math.floor(room)}px`);
    }
    probe.remove();
  }
  return cut;
});

// The categories of the settings: each name inside its button, the column inside the page, and how far the open
// section stands from them (review 37: “Конфиденциальность” left its button at 720, and the section stood 22 px away).
const categoryColumn = (page) => page.evaluate(() => {
  const nav = document.querySelector('.company-team-settings .company-settings-nav'), n = nav.getBoundingClientRect();
  const section = document.querySelector('.company-team-settings .company-settings-content').getBoundingClientRect();
  const out = [...nav.querySelectorAll('button')].filter((button) => {
    const words = document.createRange(); words.selectNodeContents(button);
    const style = getComputedStyle(button), box = button.getBoundingClientRect();
    return words.getBoundingClientRect().right > box.right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth) + 0.5 || box.right > n.right + 0.5;
  }).map((button) => button.innerText.trim().split('\n').pop());
  const beside = section.left >= n.right;
  return { out, beside, gap: Math.round(beside ? section.left - n.right : section.top - n.bottom), spills: nav.scrollWidth > nav.clientWidth || n.right > innerWidth };
});

test('the team settings are read in the owner’s language, each control with what it changes', { skip: !url, timeout: 180000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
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
      // A team from before: it stored the other name of "one at a time", and three settings the form no longer shows.
      charter.execution.llm.mode = 'sequential';
      charter.experience = { ...charter.experience, autonomy: 'guided', memory: 'session', dailyBrief: false };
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
      // The page is named in that language above it and on its tab, as the list of what was sent names it.
      assert.equal((await page.locator('.company-channel-head h1').innerText()).trim(), word('partSettings', locale), `${locale}: the heading`);
      assert.equal(await page.locator('.company-view-nav [aria-current="page"]').getAttribute('aria-label'), word('partSettings', locale), `${locale}: the tab`);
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
        const tip = page.getByRole('tooltip'); await tip.waitFor();
        assert.ok((await tip.innerText()).includes(word(`${key}Tip`, 'fr')), `${id}: ${key} says what it changes`);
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
    const saved = () => page.evaluate(() => { const c = window.fixture.saves.at(-1); return { tone: c.experience.tone, autonomy: c.experience.autonomy, memory: c.experience.memory, dailyBrief: c.experience.dailyBrief, text: c.execution.llm.mode }; });
    // The three settings that left the form are not in it, and what the team had stored for them is kept as it was.
    assert.equal(await settings.locator('input[type="checkbox"]:not([role="switch"])').count(), 0, 'no daily brief switch');
    assert.equal(await categories.getByRole('button').count(), 7, 'the section that held them is gone');
    assert.deepEqual(await saved(), { tone: 'formal', autonomy: 'guided', memory: 'session', dailyBrief: false, text: 'sequential' }, 'saving another setting rewrites neither them nor the stored name of “one at a time”');

    // A team that stored either name of "one at a time" reads as that one choice; "several at once" and back saves
    // the name new teams start with.
    await categories.getByRole('button', { name: word('setSecExecution', 'fr'), exact: true }).click();
    const text = page.getByLabel(word('setTextMode', 'fr'), { exact: true });
    assert.equal(await text.evaluate((select) => select.selectedOptions[0].textContent.trim()), word('setTextOne', 'fr'));
    assert.equal(await page.getByLabel(word('setTextLimit', 'fr'), { exact: true }).isDisabled(), true, 'the limit serves several at once only');
    await text.selectOption({ label: word('setTextParallel', 'fr') });
    assert.equal(await page.getByLabel(word('setTextLimit', 'fr'), { exact: true }).isDisabled(), false);
    await page.getByRole('button', { name: word('setSave', 'fr'), exact: true }).click();
    await page.getByText(word('setSaved', 'fr'), { exact: true }).waitFor();
    assert.equal((await saved()).text, 'parallel');
    await text.selectOption({ label: word('setTextOne', 'fr') });
    await page.getByRole('button', { name: word('setSave', 'fr'), exact: true }).click();
    await page.getByText(word('setSaved', 'fr'), { exact: true }).waitFor();
    assert.equal((await saved()).text, 'swap');
    for (const stored of ['swap', 'sequential', 'parallel']) {
      await page.evaluate((mode) => { window.fixture.charter.execution.llm.mode = mode; }, stored);
      await page.getByRole('button', { name: word('setReset', 'fr'), exact: true }).click();
      assert.equal(await text.evaluate((select) => select.selectedOptions[0].textContent.trim()), word(stored === 'parallel' ? 'setTextParallel' : 'setTextOne', 'fr'), `a team that stored “${stored}”`);
    }

    // No choice is cut in its closed field: at desktop, at the constrained width and on a phone, in every language.
    // The measure is no formality: a field squeezed on purpose is reported.
    await text.evaluate((select) => { select.style.width = '90px'; });
    assert.ok((await cutChoices(page)).length, 'a field too narrow for its choices is seen');
    await text.evaluate((select) => { select.style.width = ''; });
    for (const width of [1440, 720, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const locale of locales) {
        await page.evaluate((l) => window.fixture.i18n.setLocale(l), locale);
        const tabs = page.getByRole('navigation', { name: word('setCategories', locale), exact: true });
        for (const [id, section] of Object.entries(sections)) {
          if (!section.options) continue;
          await tabs.getByRole('button', { name: word(section.title, locale), exact: true }).click();
          assert.deepEqual(await cutChoices(page), [], `${locale} at ${width}: ${id}`);
        }
      }
    }
    // No category leaves its button, and the open section stands a section's distance from them: beside them on a
    // window, under them on a phone, in every language. A column squeezed on purpose is reported.
    await page.setViewportSize({ width: 720, height: 1000 });
    await page.evaluate(() => { window.fixture.i18n.setLocale('ru'); document.querySelector('.company-settings-layout').style.gridTemplateColumns = '150px minmax(0, 1fr)'; });
    assert.ok((await categoryColumn(page)).out.length, 'a column too narrow for its longest name is seen');
    await page.evaluate(() => { document.querySelector('.company-settings-layout').style.gridTemplateColumns = ''; });
    const section = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bz-space-6')));
    assert.equal(section, 32, 'the distance between sections');
    for (const width of [1440, 1000, 720, 640, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const locale of locales) {
        await page.evaluate((l) => window.fixture.i18n.setLocale(l), locale);
        await page.getByRole('navigation', { name: word('setCategories', locale), exact: true }).waitFor();
        const column = await categoryColumn(page);
        assert.deepEqual(column.out, [], `${locale} at ${width}: a category leaves its button`);
        assert.equal(column.spills, false, `${locale} at ${width}: the categories leave the page`);
        assert.equal(column.gap, section, `${locale} at ${width}: the section stands ${column.gap} px ${column.beside ? 'beside' : 'under'} its categories`);
        assert.equal(column.beside, width > 640, `${locale} at ${width}`);
      }
    }
    await page.evaluate(() => window.fixture.i18n.setLocale('fr'));
    await page.setViewportSize({ width: 1440, height: 1000 });

    if (shots) for (const theme of ['default', 'light']) for (const width of [1440, 720]) {
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      await page.setViewportSize({ width, height: 1000 });
      for (const [id, pointed] of [['style', 'setLanguage'], ['money', 'setSpendCap'], ['cadence', 'setZone'], ['execution', 'setTextMode']]) {
        await page.mouse.move(0, 0);
        await categories.getByRole('button', { name: word(sections[id].title, 'fr'), exact: true }).click();
        const field = settings.locator('.charter-card:visible label.charter-field').filter({ hasText: word(pointed, 'fr') }).first();
        await field.scrollIntoViewIfNeeded(); await field.locator('span').first().hover(); await page.getByRole('tooltip').waitFor();
        await page.screenshot({ path: `${shots}/team-settings-words-${id}-${theme === 'default' ? 'dark' : 'light'}-${width}.png` });
      }
      // The longest category name, in Russian, with its page named in Russian above it and on its tab.
      await page.mouse.move(0, 0);
      await page.evaluate(() => window.fixture.i18n.setLocale('ru'));
      const privacy = page.getByRole('navigation', { name: word('setCategories', 'ru'), exact: true }).getByRole('button', { name: word('setSecPrivacy', 'ru'), exact: true });
      await privacy.click();
      assert.equal(await privacy.getAttribute('aria-current'), 'page');
      // The picture is taken once the category has finished lighting up, not halfway.
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
      await page.screenshot({ path: `${shots}/team-settings-categories-ru-${theme === 'default' ? 'dark' : 'light'}-${width}.png` });
      await page.evaluate(() => window.fixture.i18n.setLocale('fr'));
      await page.getByRole('navigation', { name: word('setCategories', 'fr'), exact: true }).waitFor();
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
