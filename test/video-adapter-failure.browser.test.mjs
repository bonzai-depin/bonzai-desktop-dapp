import { chromium } from 'playwright';
import test from 'node:test';
import assert from 'node:assert/strict';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
const url = process.env.BONZAI_UI_URL;

// From Image applies a checked adapter. When the service cannot load it, the run stops rather than make a clip that
// ignores the owner's image, and the screen says so in the owner's language. The loader's words stay in the tip.
test('a video whose image adapter cannot be loaded says so, and any other failure keeps the general sentence', { skip: !url, timeout: 90000 }, async () => {
  const version = await servedDepsVersion(url);
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(20000);
    const answers = [
      { status: 500, json: { error: 'ltx-2-image2vid-adapter.safetensors could not be loaded: Invalid LoRA checkpoint.', code: 'adapter_failed', generation_id: 'g1' } },
      { status: 500, json: { error: 'CUDA error at /opt/torch/lib/kernel.cu:42' } },
    ];
    const sent = [];
    await page.route('**/*', route => {
      const request = route.request();
      const address = new URL(request.url());
      if (address.pathname === '/src/composables/useBonzaiWeb3.js') return route.fulfill({ contentType: 'application/javascript', body: 'export const useBonzaiWeb3=()=>({walletAddress:{value:null}});' });
      if (address.origin === new URL(url).origin) return route.continue();
      if (address.pathname.endsWith('/pipelines/plan')) return route.fulfill({ json: { ok: true, repos: [], required_files: [] } });
      if (request.method() === 'POST' && address.pathname === '/video') {
        sent.push(request.postDataJSON());
        const answer = answers.shift();
        return route.fulfill({ status: answer.status, json: answer.json });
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
      // The owner's image, as another view hands it over.
      const app = createApp({ render: () => h(View, { existingImageBase64: 'iVBORw0KGgo=' }) });
      app.config.errorHandler = error => { failure ||= error.stack; };
      app.use(createPinia()).use(createI18nPlugin()).directive('tip', vTip).mount('#fixture');
      return failure;
    }, version);
    assert.equal(failure, null, failure);
    const set = (field, value) => page.evaluate(([field, value]) => {
      document.querySelector('#fixture').__vue_app__._instance.subTree.component.setupState[field] = value;
    }, [field, value]);
    await set('videoModel', 'fast');
    await set('mode', 'i2v');
    // The access check is stubbed out above: this device may generate.
    await set('hasAccess', true);
    const prompt = page.locator('textarea').first();
    const notice = page.locator('.video-notice--danger');
    const raw = /safetensors|Invalid LoRA|CUDA|\/opt\//;
    for (const expected of ['The image-to-video adapter could not be loaded. Nothing was generated.', 'The video was not made. Your prompt is still here to try again.']) {
      await prompt.fill('A harbour at dawn');
      await prompt.press(process.platform === 'darwin' ? 'Meta+Enter' : 'Control+Enter');
      await page.waitForFunction(text => document.querySelector('.video-notice--danger')?.innerText.includes(text), expected);
      const text = await notice.innerText();
      assert.doesNotMatch(text, raw, 'the notice shows the service text');
      // The loader's words wait in the tip, reached from the keyboard.
      assert.equal(await notice.locator('[tabindex="0"]').count(), 1);
    }
    assert.equal(sent.length, 2);
    assert.equal(sent[0].mode, 'i2v');
  } finally { await browser.close(); }
});
