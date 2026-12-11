import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';

// A prompt made from the reference image can fail in the vision service. The view says so in the reader's language;
// the service's own words stay in a tip the keyboard reaches, not in the sentence.
const url = process.env.BONZAI_UI_URL;

test('a failed prompt from the image is said in the catalog sentence, with the service words in its tip', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    for (const locale of ['en', 'fr']) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      page.setDefaultTimeout(15000);
      await page.route('**/*', route => {
        const address = new URL(route.request().url());
        if (address.pathname === '/src/composables/useBonzaiWeb3.js') return route.fulfill({ contentType: 'application/javascript', body: 'export const useBonzaiWeb3=()=>({walletAddress:{value:null}});' });
        if (address.origin === new URL(url).origin) return route.continue();
        return route.fulfill({ json: { ok: true, pipelines: [] } });
      });
      await page.goto(new URL('/src/assets/tokens.css', url).href);
      await page.setContent('<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/guide.css"><div id="fixture"></div>');
      const failure = await page.evaluate(async ([locale, servedDeps]) => {
        window.electronAPI = { store: { get: async (_k, fallback) => fallback, set: async () => true }, checkModel: async () => false, listModels: async () => [],
          onDownloadProgress: () => {}, removeDownloadProgress: () => {},
          analyzeLocalImage: async () => { throw new Error("Error invoking remote method 'vision:analyze': Error: The vision service is busy with another image."); } };
        const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
        const store = await (await fetch('/src/stores/web3.store.js')).text();
        const { createPinia } = await import(store.match(/from ["']([^"']*pinia[^"']*)["']/)[1]);
        const { createI18nPlugin, i18n } = await import('/src/i18n/index.js');
        const { vTip } = await import('/src/services/guide/tooltip.js');
        i18n.setLocale(locale);
        const { default: View } = await import('/src/components/GenerativeVideo.vue');
        View.components = { ...View.components, AccessRequirements: { render: () => null } };
        let failure = null;
        // A reference image is chosen: the view offers to write the prompt from it.
        const app = createApp({ render: () => h(View, { existingImageBase64: 'aGVsbG8=' }) });
        app.config.errorHandler = error => { failure ||= error.stack; };
        app.use(createPinia()).use(createI18nPlugin()).directive('tip', vTip).mount('#fixture');
        return failure;
      }, [locale, await servedDepsVersion(url)]);
      assert.equal(failure, null, failure);
      await page.locator('.video-prompt-create').click();
      const status = page.locator('.video-prompt-feedback');
      await status.waitFor();
      const sentence = { en: 'No prompt was made from this image. Try again.', fr: 'Aucune demande n’a été créée à partir de cette image. Réessayez.' }[locale];
      assert.equal(await status.innerText(), sentence);
      assert.equal(await status.getAttribute('tabindex'), '0', 'the tip with the service words is reachable by keyboard');
      const described = await status.evaluate(el => (el.getAttribute('aria-describedby') || '').split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' '));
      assert.match(described, /The vision service is busy with another image\./);
      await page.close();
    }
  } finally { await browser.close(); }
});
