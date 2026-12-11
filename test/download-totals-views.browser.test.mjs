import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';

// Every view that asks for a download says what it takes before it starts, and a download the server refuses for
// lack of space (507) leaves the card saying so, with Download off, instead of a raw "Prefetch failed (507)".
const url = process.env.BONZAI_UI_URL;
const GB = 1e9;
// A plan with one repository and one single file still to fetch: 8 GB in all, on a disk with room for it. The names are
// ones the server plans, so each row is named by its part.
const PLAN = { ok: false, pipeline: 'p', free_bytes: 400 * GB, download_bytes: 8 * GB, download_bytes_known: true,
  repos: [{ repo: 'Qwen/Qwen-Image-2.1-Turbo', ok: false, missing: 3, bytes: 5 * GB }],
  required_files: [{ name: 'qwen-image-2.1-turbo-q4_k_m.gguf', ok: false, exists: false, expected_size: 3 * GB }] };

const REFUSED = { ok: false, error: 'insufficient_space', message: 'This download does not fit in the free space on this computer.', download_bytes: 8 * GB, download_bytes_known: true, free_bytes: 2 * GB };

// Download is off but keeps focus, so the keyboard reaches why; pressing it starts nothing.
async function offButFocusable(page, card, label) {
  const button = card.getByRole('button', { name: 'Download', exact: true });
  assert.equal(await button.getAttribute('aria-disabled'), 'true', `${label}: Download stays off`);
  await button.focus();
  assert.ok(await button.evaluate(element => document.activeElement === element), `${label}: the keyboard reaches it`);
  const before = page.prefetched;
  // Playwright waits for an aria-disabled control to turn on; a person can still press it.
  await button.evaluate(element => element.click());
  await page.waitForTimeout(300);
  assert.equal(page.prefetched, before, `${label}: pressing it again starts nothing`);
}

// The card never disagrees with itself: its total is the sum of its rows, in the same format, and every row has its
// pinned size.
async function totalIsRowSum(card, label) {
  const { total, expected, rows, unknown } = await card.evaluate(async element => {
    const { downloadSize } = await import('/src/utils/downloadPresentation.js');
    const { i18n } = await import('/src/i18n/index.js');
    const entries = element.__vueParentComponent.setupState.entries;
    return {
      total: element.querySelector('.bz-download-requirement__total').textContent.trim(),
      expected: downloadSize(entries.reduce((sum, row) => sum + (row.bytes || 0), 0), i18n.number),
      rows: entries.length,
      unknown: entries.filter(row => !row.bytes).length,
    };
  });
  assert.ok(rows > 0, `${label}: the card lists what it downloads`);
  assert.equal(unknown, 0, `${label}: every row has its pinned size`);
  assert.equal(total, expected, `${label}: the total is the sum of the rows`);
}

// `skill` names a skill module and export the view takes as its `skill` prop: { from, name }; `props` are plain props.
async function mount(browser, name, width, theme, skill = null, props = {}) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.setDefaultTimeout(15000);
  page.prefetched = 0;
  await page.route('**/*', route => {
    const address = new URL(route.request().url());
    if (address.pathname === '/src/composables/useBonzaiWeb3.js') return route.fulfill({ contentType: 'application/javascript', body: 'export const useBonzaiWeb3=()=>({walletAddress:{value:null}});' });
    if (address.origin === new URL(url).origin) return route.continue();
    // Once a download is refused, the disk is as full for a new plan as the refusal said.
    if (address.pathname.endsWith('/pipelines/plan')) return route.fulfill({ json: page.prefetched ? { ...PLAN, free_bytes: REFUSED.free_bytes } : PLAN });
    if (address.pathname.endsWith('/pipelines/prefetch')) { page.prefetched++; return route.fulfill({ status: 507, json: REFUSED }); }
    return route.fulfill({ json: { ok: true, pipelines: [] } });
  });
  await page.goto(new URL('/src/assets/tokens.css', url).href);
  await page.setContent('<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/guide.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;background:var(--bz-canvas);color:var(--bz-fg)}</style><div id="fixture"></div>');
  const failure = await page.evaluate(async ([{ name, theme, skill, plain }, servedDeps]) => {
    document.documentElement.dataset.theme = theme;
    window.electronAPI = { store: { get: async (_k, fallback) => fallback, set: async () => true }, checkModel: async () => false, listModels: async () => [], onDownloadProgress: () => {}, removeDownloadProgress: () => {} };
    const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
    // The stores import Pinia by their own address: use the same instance.
    const store = await (await fetch('/src/stores/web3.store.js')).text();
    const { createPinia } = await import(store.match(/from ["']([^"']*pinia[^"']*)["']/)[1]);
    const { createI18nPlugin, i18n } = await import('/src/i18n/index.js');
    const { vTip } = await import('/src/services/guide/tooltip.js');
    i18n.setLocale('en');
    const { default: View } = await import(`/src/components/${name}.vue`);
    // The wallet gate is not what is tested here.
    View.components = { ...View.components, AccessRequirements: { render: () => null } };
    let failure = null;
    const props = { ...plain, ...(skill ? { skill: (await import(skill.from))[skill.name] } : {}) };
    const app = createApp({ render: () => h(View, props) });
    app.config.errorHandler = error => { failure ||= error.stack; };
    app.use(createPinia()).use(createI18nPlugin()).directive('tip', vTip).mount('#fixture');
    return failure;
  }, [{ name, theme, skill, plain: props }, await servedDepsVersion(url)]);
  assert.equal(failure, null, `${name}: ${failure}`);
  return page;
}

test('Image and Audio show the plan total and keep a download that cannot fit from starting', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  const shots = process.env.BONZAI_UI_SCREENSHOTS;
  if (shots) mkdirSync(shots, { recursive: true });
  try {
    for (const name of ['GenerativeImage', 'GenerativeAudio']) for (const theme of ['default', 'light']) for (const width of [1440, 720]) {
      const page = await mount(browser, name, width, theme);
      const card = page.locator('.bz-download-requirement').last();
      await card.locator('.bz-download-requirement__total').waitFor();
      assert.equal(await card.locator('.bz-download-requirement__total').innerText(), '8.0 GB', `${name} ${theme}/${width}: the total before anything starts`);
      assert.deepEqual(await card.locator('.bz-download-requirement__meta').allInnerTexts(), ['5.0 GB', '3.0 GB'], `${name}: each row's size`);
      // Each row says what it is, never the repository or file it comes from.
      assert.deepEqual(await card.locator('.bz-download-requirement__name').allInnerTexts(), ['Supporting files', name === 'GenerativeImage' ? 'Image model' : 'Voice model'], `${name}: each row's name`);
      await card.getByRole('button', { name: 'Download', exact: true }).click();
      await card.locator('.bz-download-requirement__space').waitFor();
      assert.equal(page.prefetched, 1);
      assert.equal(await card.locator('.bz-download-requirement__space').innerText(), 'Needs 8.0 GB; 2.0 GB is free on this computer. Free up space to download.');
      await offButFocusable(page, card, name);
      assert.equal(await card.locator('.bz-download-requirement__total').innerText(), '8.0 GB', `${name}: the refusal keeps the rows and their total`);
      assert.equal(await page.getByText(/Prefetch failed|507/).count(), 0, `${name}: no raw refusal`);
      assert.ok(await card.evaluate(element => element.scrollWidth <= element.clientWidth), `${name} ${theme}/${width}: the reason wraps inside the card`);
      if (shots) await card.screenshot({ path: `${shots}/${name}-${theme}-${width}.png` });
      await page.close();
    }
  } finally { await browser.close(); }
});

test('3D and Chat add the published size of each language model they need', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    for (const name of ['Generative3D', 'GenerativeText']) {
      const page = await mount(browser, name, 1440, 'default');
      const card = page.locator('.bz-download-requirement').first();
      await card.locator('.bz-download-requirement__total').waitFor();
      const expected = await page.evaluate(async name => {
        const { downloadSize } = await import('/src/utils/downloadPresentation.js');
        const { i18n } = await import('/src/i18n/index.js');
        const state = document.querySelector('#fixture').__vue_app__._instance.subTree.component.setupState;
        const models = name === 'Generative3D' ? state.missingRequiredModels.filter(model => model.filesizeBytes) : [state.currentModel];
        // Painting is the turbo image model: while it is on and missing, the plan's 8 GB come on top.
        const paint = name === 'Generative3D' && state.missingRequiredModels.some(model => model.category === 'image') ? 8e9 : 0;
        return downloadSize(models.reduce((sum, model) => sum + Number(model.filesizeBytes), 0) + paint, i18n.number);
      }, name);
      assert.ok(expected, `${name}: its language models have published sizes`);
      assert.equal(await card.locator('.bz-download-requirement__total').innerText(), expected, name);
      await page.close();
    }
  } finally { await browser.close(); }
});

test('the workflow runner and roleplay media cards show the plan total and a download that cannot fit', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    for (const [name, skill] of [['skills/SkillRunner', { from: '/src/skills/mediaProduction.js', name: 'podcastStudio' }], ['skills/RoleplayChat', { from: '/src/skills/flagship.js', name: 'roleplayCompanion' }]]) {
      const page = await mount(browser, name, 1440, 'light', skill);
      // A language model downloads through the desktop app; once it is there, the one Download goes on to the media.
      await page.evaluate(() => { window.electronAPI.downloadModel = async () => { window.languageModelSaved = true; return true; }; window.electronAPI.checkModel = async () => !!window.languageModelSaved; });
      const card = name === 'skills/SkillRunner' ? page.locator('.bz-download-requirement') : page.locator('.bz-download-requirement').filter({ has: page.getByText('8.0 GB', { exact: true }) }).first();
      await card.locator('.bz-download-requirement__total').waitFor();
      if (name === 'skills/RoleplayChat') {
        // Each optional media's button says what its plan takes, as its card would, never a size from the catalog.
        const sizes = await page.locator('.media-install-action .media-download-size').allInnerTexts();
        assert.ok(sizes.length > 0, 'the optional media offer their download');
        assert.deepEqual([...new Set(sizes)], ['8.0 GB']);
        // Each says what it adds in the reader's words, with a tip, and no model is named anywhere in the form.
        const buttons = await page.locator('.media-install-action').evaluateAll(list => list.map(el => [
          [...el.childNodes].filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.textContent).join('').trim(), el.__bzTip]));
        const tip = 'Downloads it to this computer, where it runs offline. Turn it on once it is here.';
        assert.deepEqual(buttons, [['Download the voice model', tip], ['Download the video model', tip], ['Download the vision model', tip]]);
        assert.doesNotMatch(await page.locator('.roleplay-settings').innerText(), /MiniMax|\bH3\b/);
        // Media Support and Your role are two sections: a section's space between them.
        const gap = await page.evaluate(() => {
          const grid = document.querySelector('.roleplay-settings__grid').getBoundingClientRect();
          const profile = document.querySelector('.roleplay-settings .user-profile-section').getBoundingClientRect();
          const probe = document.createElement('div');
          probe.style.height = 'var(--bz-space-6)';
          document.body.append(probe);
          const space = probe.getBoundingClientRect().height;
          probe.remove();
          return [Math.round(profile.top - grid.bottom), space];
        });
        assert.equal(gap[0], gap[1], 'Media Support and Your role are --bz-space-6 apart');
      }
      if (name === 'skills/SkillRunner') {
        assert.equal(await card.count(), 1, 'the workflow asks for everything it needs on one card');
        assert.equal(await page.locator('.bz-btn--primary').count(), 1, 'with one filled Download');
        await totalIsRowSum(card, name);
      }
      await card.getByRole('button', { name: 'Download', exact: true }).click();
      await card.locator('.bz-download-requirement__space').waitFor();
      assert.equal(page.prefetched, 1, name);
      assert.equal(await card.locator('.bz-download-requirement__space').innerText(), 'Needs 8.0 GB; 2.0 GB is free on this computer. Free up space to download.', name);
      await offButFocusable(page, card, name);
      assert.equal(await page.locator('.bz-download-requirement__error').count(), 0, `${name}: a refusal for space is not a failed download`);
      await page.close();
    }
  } finally { await browser.close(); }
});

// One Download fetches every part in turn. The card counts the whole download in one figure that never starts again at
// 0% when the next part begins, and names the part it fetches now. Its panels are a section apart.
test('the workflow runner counts its whole download in one figure and names the part it fetches', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const page = await mount(browser, 'skills/SkillRunner', 1440, 'default', { from: '/src/skills/mediaProduction.js', name: 'podcastStudio' });
    let media = 0;
    await page.route('**/pipelines/prefetch', route => { page.prefetched++; return route.fulfill({ status: 202, json: { pipeline_id: 'media-1' } }); });
    await page.route('**/downloads/status/*', route => route.fulfill({ json: { status: 'downloading', total_progress: media } }));
    await page.evaluate(() => {
      const heard = new Set();
      window.electronAPI.onDownloadProgress = handler => { heard.add(handler); return () => heard.delete(handler); };
      window.electronAPI.downloadModel = (_address, filename) => new Promise(resolve => {
        window.languageHalf = () => heard.forEach(handler => handler(null, { filename, percent: 0.5 }));
        window.languageDone = () => { window.languageModelSaved = true; resolve(true); };
      });
      window.electronAPI.checkModel = async () => !!window.languageModelSaved;
    });
    const card = page.locator('.bz-download-requirement');
    await card.locator('.bz-download-requirement__total').waitFor();
    const gaps = await page.evaluate(() => {
      const probe = document.body.appendChild(Object.assign(document.createElement('div'), { style: 'margin-bottom: var(--bz-space-6)' }));
      const section = getComputedStyle(probe).marginBottom; probe.remove();
      return { section, panel: getComputedStyle(document.querySelector('.model-requirements.skill-panel')).marginBottom };
    });
    assert.equal(gaps.panel, gaps.section, 'the runner\'s panels are a section apart');
    const figure = async () => Number((await card.locator('.bz-download-requirement__head .bz-download-requirement__percent').innerText()).replace('%', ''));
    const current = card.locator('.bz-download-requirement__current');
    await card.getByRole('button', { name: 'Download', exact: true }).click();
    await page.waitForFunction(() => window.languageHalf);
    await page.evaluate(() => window.languageHalf());
    await page.waitForFunction(() => Number(document.querySelector('.bz-download-requirement__head .bz-download-requirement__percent')?.textContent.replace('%', '')) > 0);
    const half = await figure();
    assert.equal(await current.innerText(), 'Now: Language model');
    assert.ok(half > 0 && half < 50, `half the language model is a share of the whole download, read ${half}%`);
    await page.evaluate(() => window.languageDone());
    await current.filter({ hasText: 'Voice model' }).waitFor();
    await page.waitForTimeout(300);
    const started = await figure();
    assert.ok(started >= half * 2 - 1, `the next part starts where the language model left the figure, not at 0%: read ${started}% after ${half}%`);
    media = 50;
    await page.waitForFunction(seen => Number(document.querySelector('.bz-download-requirement__head .bz-download-requirement__percent')?.textContent.replace('%', '')) > seen, started, { timeout: 10000 });
    assert.ok(await figure() < 100, 'half the voice model is not the whole download');
    assert.equal(await card.locator('.bz-download-requirement__current').count(), 1, 'one part named at a time');
    await page.close();
  } finally { await browser.close(); }
});

// A total that is a lower bound says so, and the space sentence below it reads the same figure the same way.
test('a card whose total is a lower bound says the space it needs is a lower bound too', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const page = await mount(browser, 'DownloadRequirement', 1440, 'default', null, { items: [{ name: 'Qwen/Qwen-Image-2.1-Turbo', category: 'image', bytes: 30e9 }, { name: 'org/extra', category: 'image' }], needBytes: 30e9, needKnown: false, freeBytes: 12e9 });
    const card = page.locator('.bz-download-requirement');
    assert.equal(await card.locator('.bz-download-requirement__total').innerText(), 'At least 30.0 GB');
    assert.equal(await card.locator('.bz-download-requirement__space').innerText(), 'Needs at least 30.0 GB; 12.0 GB is free on this computer. Free up space to download.');
    await page.close();
  } finally { await browser.close(); }
});

test('a field photo read on this device shows what the vision model takes, and a download that cannot fit', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const page = await mount(browser, 'company/CompanyFieldCapture', 1440, 'default', null, { companyId: 'c1', sites: [{ id: 's1', name: 'Plant' }] });
    await page.locator('.capture-actions button').first().click();
    const card = page.locator('.bz-download-requirement');
    await card.locator('.bz-download-requirement__total').waitFor();
    assert.equal(await card.locator('.bz-download-requirement__total').innerText(), '8.0 GB');
    await card.getByRole('button', { name: 'Download', exact: true }).click();
    await card.locator('.bz-download-requirement__space').waitFor();
    assert.equal(page.prefetched, 1);
    await offButFocusable(page, card, 'field capture');
    assert.equal(await card.locator('.bz-download-requirement__error').count(), 0, 'a refusal for space is not a failed download');
  } finally { await browser.close(); }
});
