import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';

// Music needs two downloads: the lyrics writer (one model file) and the music pipeline's files. The owner saw two
// cards with two filled Download buttons. One Download Required card lists both with their total; its Download
// starts both, its progress counts both, and its Cancel stops both without calling the stop a failure.
const url = process.env.BONZAI_UI_URL;
const MUSIC_BYTES = 7_000_000_000;

test('Music asks for all it needs on one card with one Download and one Cancel', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(15000);
    const requests = [];
    await page.route('**/*', route => {
      const address = new URL(route.request().url());
      if (address.pathname === '/src/composables/useBonzaiWeb3.js') return route.fulfill({ contentType: 'application/javascript', body: 'export const useBonzaiWeb3=()=>({walletAddress:{value:null}});' });
      if (address.origin === new URL(url).origin) return route.continue();
      requests.push(`${route.request().method()} ${address.pathname}`);
      if (address.pathname.endsWith('/pipelines/plan')) return route.fulfill({ json: { ok: false, free_bytes: 900e9, required_files: [], repos: [{ repo: 'ACE-Step/acestep-v15-xl-turbo-diffusers', ok: false, missing: 3, bytes: MUSIC_BYTES }] } });
      if (address.pathname.endsWith('/pipelines/prefetch')) return route.fulfill({ status: 202, json: { pipelines_started: ['p1'], pipeline_id: 'p1' } });
      if (address.pathname.endsWith('/downloads/status/p1')) return route.fulfill({ json: { pipeline_id: 'p1', status: 'downloading', active: true, total_progress: 20, tasks: {} } });
      if (address.pathname.endsWith('/downloads/cancel/p1')) return route.fulfill({ json: { ok: true } });
      return route.fulfill({ json: { ok: true, pipelines: [] } });
    });
    await page.goto(new URL('/src/assets/tokens.css', url).href);
    await page.setContent('<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fields.css"><div id="fixture"></div>');
    const failure = await page.evaluate(async (servedDeps) => {
      window.calls = { download: [], cancel: [] };
      window.electronAPI = {
        store: { get: async (_k, fallback) => fallback, set: async () => true }, checkModel: async () => false, listModels: async () => [],
        onDownloadProgress: (callback) => { window.progress = callback; return () => {}; }, removeDownloadProgress: () => {},
        // The model file downloads until it is cancelled, which ends the call with an error, as the main process does.
        downloadModel: (address, filename) => new Promise((_resolve, reject) => { window.calls.download.push(filename); window.stopDownload = () => reject(new Error('Download cancelled')); }),
        cancelModelDownload: async (filename) => { window.calls.cancel.push(filename); window.stopDownload?.(); return true; },
      };
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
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
      window.audioView = app._instance.subTree.component.setupState;
      window.audioView.mode = 'music';
      return failure;
    }, await servedDepsVersion(url));
    assert.equal(failure, null, failure);

    const card = page.locator('.bz-download-requirement');
    // Each row says what it is: the music model and the lyrics writer, never a repository id or a kind.
    await card.locator('.bz-download-requirement__name', { hasText: 'Lyrics model' }).waitFor();
    assert.deepEqual(await card.locator('.bz-download-requirement__name').allInnerTexts(), ['Music model', 'Lyrics model']);
    assert.equal(await card.count(), 1, 'one card for everything Music needs');
    assert.equal(await page.locator('.bz-download-requirement .bz-btn--primary').count(), 1, 'one filled Download');
    const total = await page.evaluate(async (music) => {
      const { downloadSize } = await import('/src/utils/downloadPresentation.js');
      const { i18n } = await import('/src/i18n/index.js');
      return downloadSize(music + window.audioView.lyricsBytes, i18n.number);
    }, MUSIC_BYTES);
    assert.equal(await card.locator('.bz-download-requirement__total').innerText(), total);

    await card.locator('.bz-btn--primary').click();
    await page.waitForFunction(() => window.calls.download.length === 1);
    // The lyrics writer's file, named in lowercase like every model file.
    assert.match((await page.evaluate(() => window.calls.download))[0], /^[a-z0-9._-]+\.gguf$/);
    assert.ok(requests.includes('POST /pipelines/prefetch'), 'the music files start downloading too');
    // The main process reports the model file's progress as a fraction.
    await page.evaluate(() => window.progress({}, { filename: window.calls.download[0], percent: 0.5 }));
    const lyricsRow = card.locator('.bz-download-requirement__tasks li', { hasText: 'Lyrics model' });
    await lyricsRow.waitFor();
    assert.equal(await lyricsRow.locator('.bz-download-requirement__percent').innerText(), '50%');

    await card.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.waitForFunction(() => window.calls.cancel.length === 1);
    await page.waitForFunction(() => !window.audioView.lyricsDownloading);
    assert.ok(requests.includes('POST /downloads/cancel/p1'), 'the music files stop too');
    assert.equal(await card.getByRole('alert').count(), 0, 'a cancelled download is not a failure');
    await card.locator('.bz-btn--primary').waitFor();
    await page.close();
  } finally { await browser.close(); }
});

// The Music tour once lit the whole music workspace, taller than the window, so its ring cut through the track
// buttons. Each Music step lights one part that fits whole beside its card in a 900-pixel window.
test('each Music tour step is lit whole beside its card', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    for (const width of [1440, 720]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      page.setDefaultTimeout(15000);
      await page.route('**/*', route => {
        const address = new URL(route.request().url());
        if (address.pathname === '/src/composables/useBonzaiWeb3.js') return route.fulfill({ contentType: 'application/javascript', body: 'export const useBonzaiWeb3=()=>({walletAddress:{value:null}});' });
        if (address.origin === new URL(url).origin) return route.continue();
        return route.fulfill({ json: { ok: true, pipelines: [], repos: [], required_files: [] } });
      });
      await page.goto(new URL('/src/assets/tokens.css', url).href);
      await page.setContent('<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fields.css"><link rel="stylesheet" href="/src/assets/guide.css"><div id="fixture" style="height:100vh;overflow:auto"></div>');
      const failure = await page.evaluate(async (servedDeps) => {
        window.electronAPI = { store: { get: async (_k, fallback) => fallback, set: async () => true }, checkModel: async () => true, listModels: async () => [], onDownloadProgress: () => () => {}, removeDownloadProgress: () => {} };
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
        app._instance.subTree.component.setupState.mode = 'music';
        await nextTick();
        const { startTour } = await import('/src/services/guide/tour.js');
        const { appTour, tourLabels } = await import('/src/services/guide/tours.js');
        startTour(appTour('audio', i18n.t), { labels: tourLabels(i18n.t) });
        return failure;
      }, await servedDepsVersion(url));
      assert.equal(failure, null, failure);
      const seen = [];
      for (;;) {
        const card = page.locator('.bz-tour__card');
        await card.waitFor();
        await page.waitForTimeout(500);
        const title = await card.locator('.bz-tour__title').innerText();
        if (seen.includes(title)) break;
        seen.push(title);
        const step = await page.evaluate(() => {
          const ring = document.querySelector('.bz-tour__ring').getBoundingClientRect(), card = document.querySelector('.bz-tour__card').getBoundingClientRect();
          return { ring: { top: ring.top, bottom: ring.bottom, left: ring.left, right: ring.right }, card: { top: card.top, bottom: card.bottom, left: card.left, right: card.right }, height: innerHeight };
        });
        assert.ok(step.ring.top >= 0 && step.ring.bottom <= step.height, `${width}: "${title}" is lit past the window (${Math.round(step.ring.top)}–${Math.round(step.ring.bottom)} of ${step.height})`);
        const overlaps = step.card.left < step.ring.right && step.card.right > step.ring.left && step.card.top < step.ring.bottom && step.card.bottom > step.ring.top;
        assert.equal(overlaps, false, `${width}: the card covers what "${title}" lights`);
        const next = page.locator('.bz-tour [data-part="next"]');
        if (!(await next.isVisible()) || (await next.innerText()) !== 'Next') break;
        await next.click();
      }
      assert.deepEqual(seen, ['Give your words a voice', 'Write the lyrics', 'Set the sound', 'Make the track', 'Every take, kept here']);
      await page.close();
    }
  } finally { await browser.close(); }
});
