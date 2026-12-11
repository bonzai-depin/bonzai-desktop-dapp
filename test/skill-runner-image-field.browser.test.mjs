import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';

// A workflow's image field is one picker drawn by the app's own rules, the same with or without Bulma: the whole row
// opens the chooser, the keyboard reaches it and shows focus on the row, and a chosen image is named and previewed.
const url = process.env.BONZAI_UI_URL;
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('a workflow image field is one picker that names and previews the chosen image', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    for (const theme of ['default', 'light']) {
      const page = await browser.newPage({ viewport: { width: 720, height: 900 } });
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
      const failure = await page.evaluate(async ([theme, servedDeps]) => {
        document.documentElement.dataset.theme = theme;
        window.electronAPI = { store: { get: async (_k, f) => f, set: async () => true }, checkModel: async () => true, listModels: async () => [], onDownloadProgress: () => {}, removeDownloadProgress: () => {} };
        const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
        const store = await (await fetch('/src/stores/web3.store.js')).text();
        const { createPinia } = await import(store.match(/from ["']([^"']*pinia[^"']*)["']/)[1]);
        const { createI18nPlugin, i18n } = await import('/src/i18n/index.js');
        const { vTip } = await import('/src/services/guide/tooltip.js');
        i18n.setLocale('en');
        const { default: View } = await import('/src/components/skills/SkillRunner.vue');
        View.components = { ...View.components, AccessRequirements: { render: () => null } };
        const { virtualStagingPro } = await import('/src/skills/flagship.js');
        let failure = null;
        const app = createApp({ render: () => h(View, { skill: virtualStagingPro }) });
        app.config.errorHandler = error => { failure ||= error.stack; };
        app.use(createPinia()).use(createI18nPlugin()).directive('tip', vTip).mount('#fixture');
        return failure;
      }, [theme, await servedDepsVersion(url)]);
      assert.equal(failure, null, failure);
      const picker = page.locator('.bz-file-picker').first();
      await picker.waitFor();
      assert.equal(await picker.locator('span:not([aria-hidden])').first().innerText(), 'Choose an image');
      // The invisible input covers the row inside its border: a click anywhere on it opens the chooser.
      const [input, row] = await Promise.all([picker.locator('input[type=file]').boundingBox(), picker.boundingBox()]);
      for (const [a, b] of [[input.x, row.x + 1], [input.y, row.y + 1], [input.width, row.width - 2], [input.height, row.height - 2]]) {
        assert.ok(Math.abs(a - b) < 0.5, `${theme}: the input does not cover the row (${JSON.stringify({ input, row })})`);
      }
      await picker.locator('input[type=file]').focus();
      assert.notEqual(await picker.evaluate(el => getComputedStyle(el).outlineStyle), 'none', `${theme}: focus does not show on the row`);
      await picker.locator('input[type=file]').setInputFiles({ name: 'room.png', mimeType: 'image/png', buffer: PNG_1PX });
      await picker.locator('.bz-file-picker__name').waitFor();
      assert.equal(await picker.locator('.bz-file-picker__name').innerText(), 'Image added');
      assert.equal(await page.getByRole('img', { name: 'The image you chose' }).count(), 1);
      await page.close();
    }
  } finally { await browser.close(); }
});
