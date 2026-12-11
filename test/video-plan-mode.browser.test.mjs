import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';

// LTX-2 applies its 4.9 GB image-to-video adapter only to an image. Text-to-video never reads it, so it is
// not asked for there: From Prompt lists and downloads only the model, From Image adds the adapter. A
// generation still says video_fast, the name remote routing and history know.
const url = process.env.BONZAI_UI_URL;
const LTX = { repo: 'Lightricks/LTX-2', ok: false, missing: ['transformer/'], bytes: 54e9 };
const GGUF = { name: 'ltx-2-19b-distilled-q3_k_s.gguf', ok: false, exists: false, expected_size: 9e9 };
const ADAPTER = { name: 'ltx-2-image2vid-adapter.safetensors', ok: false, exists: false, expected_size: 4.9e9 };
const PLANS = {
  video_fast: { ok: false, repos: [LTX], required_files: [GGUF, ADAPTER], free_bytes: 400e9 },
  video_fast_t2v: { ok: false, repos: [LTX], required_files: [GGUF], free_bytes: 400e9 },
};

test('Video asks for the image adapter only when it starts from an image', { skip: !url, timeout: 90000 }, async () => {
  const version = await servedDepsVersion(url);
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(15000);
    const planned = [];
    const prefetched = [];
    await page.route('**/*', route => {
      const request = route.request();
      const address = new URL(request.url());
      if (address.pathname === '/src/composables/useBonzaiWeb3.js') return route.fulfill({ contentType: 'application/javascript', body: 'export const useBonzaiWeb3=()=>({walletAddress:{value:null}});' });
      if (address.origin === new URL(url).origin) return route.continue();
      if (address.pathname.endsWith('/pipelines/plan')) {
        const { pipeline } = request.postDataJSON();
        planned.push(pipeline);
        return route.fulfill({ json: PLANS[pipeline] || { ok: true, repos: [], required_files: [] } });
      }
      if (address.pathname.endsWith('/pipelines/prefetch')) {
        prefetched.push(request.postDataJSON().pipeline);
        return route.fulfill({ status: 507, json: { ok: false, error: 'insufficient_space', download_bytes: 63e9, download_bytes_known: true, free_bytes: 1e9 } });
      }
      return route.fulfill({ json: { ok: true, pipelines: [] } });
    });
    await page.goto(new URL('/src/assets/tokens.css', url).href);
    await page.setContent('<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><style>body{margin:0;background:var(--bz-canvas);color:var(--bz-fg)}</style><div id="fixture"></div>');
    const failure = await page.evaluate(async version => {
      window.electronAPI = { store: { get: async (_k, fallback) => fallback, set: async () => true }, checkModel: async () => false, listModels: async () => [], onDownloadProgress: () => {}, removeDownloadProgress: () => {} };
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${version}`);
      const store = await (await fetch('/src/stores/web3.store.js')).text();
      const { createPinia } = await import(store.match(/from ["']([^"']*pinia[^"']*)["']/)[1]);
      const { createI18nPlugin, i18n } = await import('/src/i18n/index.js');
      const { vTip } = await import('/src/services/guide/tooltip.js');
      i18n.setLocale('en');
      const { default: View } = await import('/src/components/GenerativeVideo.vue');
      View.components = { ...View.components, AccessRequirements: { render: () => null } };
      let failure = null;
      const app = createApp({ render: () => h(View) });
      app.config.errorHandler = error => { failure ||= error.stack; };
      app.use(createPinia()).use(createI18nPlugin()).directive('tip', vTip).mount('#fixture');
      return failure;
    }, version);
    assert.equal(failure, null, failure);
    const set = (field, value) => page.evaluate(([field, value]) => {
      document.querySelector('#fixture').__vue_app__._instance.subTree.component.setupState[field] = value;
    }, [field, value]);
    const card = page.locator('.bz-download-requirement').last();
    const rows = () => card.locator('.bz-download-requirement__name').allInnerTexts();

    await set('videoModel', 'fast');
    await set('mode', 'i2v');
    await page.waitForFunction(() => document.querySelector('.bz-download-requirement__total')?.textContent.trim() === '67.9 GB');
    assert.deepEqual(await rows(), ['Supporting files', 'Video model', 'Adapter'], 'From Image lists the adapter it applies');
    assert.equal(planned.at(-1), 'video_fast');

    await set('mode', 't2v');
    await page.waitForFunction(() => document.querySelector('.bz-download-requirement__total')?.textContent.trim() === '63.0 GB');
    assert.deepEqual(await rows(), ['Supporting files', 'Video model'], 'From Prompt reads no image and needs no adapter');
    assert.equal(planned.at(-1), 'video_fast_t2v');
    await card.getByRole('button', { name: 'Download', exact: true }).click();
    await card.locator('.bz-download-requirement__space').waitFor();
    assert.deepEqual(prefetched, ['video_fast_t2v'], 'its Download fetches only what it reads');

  } finally { await browser.close(); }
});
