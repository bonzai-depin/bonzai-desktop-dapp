import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

// Every view that asks for a download says what it takes before it starts, and a download the server refuses for
// lack of space (507) leaves the card saying so, with Download off, instead of a raw "Prefetch failed (507)".
const url = process.env.BONZAI_UI_URL;
const GB = 1e9;
// A plan with one repository and one single file still to fetch: 8 GB in all, on a disk with room for it.
const PLAN = { ok: false, pipeline: 'p', free_bytes: 400 * GB, download_bytes: 8 * GB, download_bytes_known: true,
  repos: [{ repo: 'example/model', ok: false, missing: 3, bytes: 5 * GB }],
  required_files: [{ name: 'example-q4_k_m.gguf', ok: false, exists: false, expected_size: 3 * GB }] };
const REFUSED = { ok: false, error: 'insufficient_space', message: 'This download does not fit in the free space on this computer.', download_bytes: 8 * GB, download_bytes_known: true, free_bytes: 2 * GB };

// `skill` names a skill module and export the view takes as its `skill` prop: { from, name }; `props` are plain props.
async function mount(browser, name, width, theme, skill = null, props = {}) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.setDefaultTimeout(15000);
  page.prefetched = 0;
  await page.route('**/*', route => {
    const address = new URL(route.request().url());
    if (address.pathname === '/src/composables/useBonzaiWeb3.js') return route.fulfill({ contentType: 'application/javascript', body: 'export const useBonzaiWeb3=()=>({walletAddress:{value:null}});' });
    if (address.origin === new URL(url).origin) return route.continue();
    if (address.pathname.endsWith('/pipelines/plan')) return route.fulfill({ json: PLAN });
    if (address.pathname.endsWith('/pipelines/prefetch')) { page.prefetched++; return route.fulfill({ status: 507, json: REFUSED }); }
    return route.fulfill({ json: { ok: true, pipelines: [] } });
  });
  await page.goto(new URL('/src/assets/tokens.css', url).href);
  await page.setContent('<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/guide.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;background:var(--bz-canvas);color:var(--bz-fg)}</style><div id="fixture"></div>');
  const failure = await page.evaluate(async ({ name, theme, skill, plain }) => {
    document.documentElement.dataset.theme = theme;
    window.electronAPI = { store: { get: async (_k, fallback) => fallback, set: async () => true }, checkModel: async () => false, listModels: async () => [], onDownloadProgress: () => {}, removeDownloadProgress: () => {} };
    const { createApp, h } = await import('/node_modules/.vite/deps/vue.js');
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
  }, { name, theme, skill, plain: props });
  assert.equal(failure, null, `${name}: ${failure}`);
  return page;
}

test('Image and Audio show the plan total and keep a download that cannot fit from starting', { skip: !url, timeout: 120000 }, async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const shots = process.env.BONZAI_UI_SCREENSHOTS;
  if (shots) mkdirSync(shots, { recursive: true });
  try {
    for (const name of ['GenerativeImage', 'GenerativeAudio']) for (const theme of ['default', 'light']) for (const width of [1440, 720]) {
      const page = await mount(browser, name, width, theme);
      const card = page.locator('.bz-download-requirement').last();
      await card.locator('.bz-download-requirement__total').waitFor();
      assert.equal(await card.locator('.bz-download-requirement__total').innerText(), '8 GB', `${name} ${theme}/${width}: the total before anything starts`);
      assert.deepEqual(await card.locator('.bz-download-requirement__meta').allInnerTexts(), ['5 GB', '3 GB'], `${name}: each row's size`);
      await card.getByRole('button', { name: 'Download', exact: true }).click();
      await card.locator('.bz-download-requirement__space').waitFor();
      assert.equal(page.prefetched, 1);
      assert.equal(await card.locator('.bz-download-requirement__space').innerText(), 'Needs 8 GB; 2 GB is free on this computer. Free up space to download.');
      assert.ok(await card.getByRole('button', { name: 'Download', exact: true }).isDisabled(), `${name}: Download stays off`);
      assert.equal(await page.getByText(/Prefetch failed|507/).count(), 0, `${name}: no raw refusal`);
      assert.ok(await card.evaluate(element => element.scrollWidth <= element.clientWidth), `${name} ${theme}/${width}: the reason wraps inside the card`);
      if (shots) await card.screenshot({ path: `${shots}/${name}-${theme}-${width}.png` });
      await page.close();
    }
  } finally { await browser.close(); }
});

test('3D and Chat add the published size of each language model they need', { skip: !url, timeout: 120000 }, async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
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
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    for (const [name, skill] of [['skills/SkillRunner', { from: '/src/skills/mediaProduction.js', name: 'podcastStudio' }], ['skills/RoleplayChat', { from: '/src/skills/flagship.js', name: 'roleplayCompanion' }]]) {
      const page = await mount(browser, name, 1440, 'light', skill);
      const card = page.locator('.bz-download-requirement').filter({ has: page.getByText('8 GB', { exact: true }) }).first();
      await card.waitFor();
      await card.getByRole('button', { name: 'Download', exact: true }).click();
      await card.locator('.bz-download-requirement__space').waitFor();
      assert.equal(page.prefetched, 1, name);
      assert.equal(await card.locator('.bz-download-requirement__space').innerText(), 'Needs 8 GB; 2 GB is free on this computer. Free up space to download.', name);
      assert.ok(await card.getByRole('button', { name: 'Download', exact: true }).isDisabled(), `${name}: Download stays off`);
      assert.equal(await page.locator('.bz-download-requirement__error').count(), 0, `${name}: a refusal for space is not a failed download`);
      await page.close();
    }
  } finally { await browser.close(); }
});

test('a field photo read on this device shows what the vision model takes, and a download that cannot fit', { skip: !url, timeout: 60000 }, async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const page = await mount(browser, 'company/CompanyFieldCapture', 1440, 'default', null, { companyId: 'c1', sites: [{ id: 's1', name: 'Plant' }] });
    await page.locator('.capture-actions button').first().click();
    const card = page.locator('.bz-download-requirement');
    await card.locator('.bz-download-requirement__total').waitFor();
    assert.equal(await card.locator('.bz-download-requirement__total').innerText(), '8 GB');
    await card.getByRole('button', { name: 'Download', exact: true }).click();
    await card.locator('.bz-download-requirement__space').waitFor();
    assert.equal(page.prefetched, 1);
    assert.ok(await card.getByRole('button', { name: 'Download', exact: true }).isDisabled());
    assert.equal(await card.locator('.bz-download-requirement__error').count(), 0, 'a refusal for space is not a failed download');
  } finally { await browser.close(); }
});
