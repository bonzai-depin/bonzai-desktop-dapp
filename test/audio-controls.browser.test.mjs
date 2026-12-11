import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';

// Audio is drawn by the app's own rules, the same with or without Bulma (which loads from a CDN, so not offline):
// the reference voice is one picker row, the sound palette says which chips are pressed, and the lyrics writer's
// card shows its size from the model's published size, in the reader's own format.
const url = process.env.BONZAI_UI_URL;

async function mount(browser, theme, mode) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(15000);
  await page.route('**/*', route => {
    const address = new URL(route.request().url());
    if (address.pathname === '/src/composables/useBonzaiWeb3.js') return route.fulfill({ contentType: 'application/javascript', body: 'export const useBonzaiWeb3=()=>({walletAddress:{value:null}});' });
    if (address.origin === new URL(url).origin) return route.continue();
    if (address.pathname.endsWith('/pipelines/plan')) return route.fulfill({ json: { ok: true, repos: [], required_files: [] } });
    return route.fulfill({ json: { ok: true, pipelines: [] } });
  });
  await page.goto(new URL('/src/assets/tokens.css', url).href);
  await page.setContent('<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fields.css"><link rel="stylesheet" href="/src/assets/guide.css"><div id="fixture"></div>');
  const failure = await page.evaluate(async ([{ theme, mode }, servedDeps]) => {
    document.documentElement.dataset.theme = theme;
    window.electronAPI = { store: { get: async (_k, f) => f, set: async () => true }, checkModel: async () => false, listModels: async () => [], onDownloadProgress: () => () => {}, removeDownloadProgress: () => {} };
    const { createApp, h, nextTick } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
    const store = await (await fetch('/src/stores/web3.store.js')).text();
    const { createPinia } = await import(store.match(/from ["']([^"']*pinia[^"']*)["']/)[1]);
    const { createI18nPlugin, i18n } = await import('/src/i18n/index.js');
    const { vTip } = await import('/src/services/guide/tooltip.js');
    i18n.setLocale('en');
    const { default: View } = await import('/src/components/GenerativeAudio.vue');
    View.components = { ...View.components, AccessRequirements: { render: () => null } };
    let failure = null;
    const app = createApp({ render: () => h(View) });
    app.config.errorHandler = error => { failure ||= error.stack; };
    app.use(createPinia()).use(createI18nPlugin()).directive('tip', vTip).mount('#fixture');
    app._instance.subTree.component.setupState.mode = mode;
    await nextTick();
    return failure;
  }, [{ theme, mode }, await servedDepsVersion(url)]);
  assert.equal(failure, null, failure);
  return page;
}

test('the reference voice is one picker row whose input covers it', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    for (const theme of ['default', 'light']) {
      const page = await mount(browser, theme, 'clone');
      const picker = page.locator('.audio-reference-picker');
      await picker.waitFor();
      assert.equal(await picker.locator('span:not([aria-hidden])').first().innerText(), 'Reference voice (5–10 s)');
      assert.equal(await picker.locator('.bz-file-picker__name').innerText(), 'No file selected');
      const [input, row] = await Promise.all([picker.locator('input[type=file]').boundingBox(), picker.boundingBox()]);
      assert.ok(Math.abs(input.width - (row.width - 2)) < 0.5 && Math.abs(input.height - (row.height - 2)) < 0.5, `${theme}: the input does not cover the row`);
      await page.close();
    }
  } finally { await browser.close(); }
});

test('the sound palette says which chips are pressed, and the lyrics writer shows its published size', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const page = await mount(browser, 'default', 'music');
    await page.getByRole('button', { name: 'Advanced', exact: true }).click();
    const chip = page.locator('.dimension-chip', { hasText: /^\s*jazz\s*$/ });
    await chip.waitFor();
    assert.equal(await chip.getAttribute('aria-pressed'), 'false');
    await chip.click();
    assert.equal(await chip.getAttribute('aria-pressed'), 'true');
    const card = page.locator('.bz-download-requirement').first();
    // A size is the model's published bytes rounded up, never below them: a file a little over 6.0 GB reads 6.1 GB,
    // so the room the card asks for is never short of what the download takes.
    assert.equal(await card.locator('.bz-download-requirement__total').innerText(), '6.1 GB');
    // The row's size comes from the model's published bytes, as the total does, never from a size written by hand.
    assert.equal(await card.locator('.bz-download-requirement__meta').innerText(), '6.1 GB');
    await page.close();
  } finally { await browser.close(); }
});
