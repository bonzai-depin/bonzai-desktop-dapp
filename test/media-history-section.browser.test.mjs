import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';

// The owner found the media views too cluttered: Audio and Video kept their history inside the composer's card,
// as frames inside a frame. History is its own section in every media view, --bz-space-7 under the composer,
// and a history card holds no second frame.
const url = process.env.BONZAI_UI_URL;
const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const VIEWS = [
  { name: 'Audio', file: 'GenerativeAudio', kind: 'audio', history: '.audio-history', composer: '.models__activity--payouts',
    rows: ['A calm voice reading the morning weather', 'Welcome to the studio tour'].map((question, i) => ({ id: `a${i}`, question, mode: 'tts', answer: { data: { audio_path: `/x/a${i}.wav`, audio_url: 'data:audio/wav;base64,' } } })) },
  { name: 'Video', file: 'GenerativeVideo', kind: 'video', history: '.video-history', composer: '.models__activity--payouts',
    rows: ['Waves on a quiet beach', 'A paper boat in the rain'].map((question, i) => ({ id: `v${i}`, question, answer: { data: { video_url: 'data:video/mp4;base64,' } } })) },
  { name: 'Image', file: 'GenerativeImage', kind: 'image', history: '.bz-workspace__history', composer: '.bz-workspace__panel',
    rows: ['A lighthouse at dusk', 'A red bicycle'].map((question, i) => ({ id: `i${i}`, question, answer: { data: { image: `data:image/png;base64,${pixel}` } } })) },
];

for (const view of VIEWS) test(`${view.name} keeps its history as its own section under the composer`, { skip: !url, timeout: 60000 }, async () => {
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
      await page.setContent('<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fields.css"><link rel="stylesheet" href="/src/assets/page-layout.css"><div id="fixture"></div>');
      const failure = await page.evaluate(async ([{ file, kind, rows }, servedDeps]) => {
        window.electronAPI = { store: { get: async (key, fallback) => (key === `${kind}Inferences` ? rows : fallback), set: async () => true }, checkModel: async () => false, listModels: async () => [], onDownloadProgress: () => () => {}, removeDownloadProgress: () => {} };
        const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
        const store = await (await fetch('/src/stores/web3.store.js')).text();
        const { createPinia } = await import(store.match(/from ["']([^"']*pinia[^"']*)["']/)[1]);
        const { createI18nPlugin, i18n } = await import('/src/i18n/index.js');
        const { vTip } = await import('/src/services/guide/tooltip.js');
        i18n.setLocale('en');
        const { default: View } = await import(`/src/components/${file}.vue`);
        View.components = { ...View.components, AccessRequirements: { render: () => null } };
        let failure = null;
        const app = createApp({ render: () => h(View) });
        app.config.errorHandler = error => { failure ||= error.stack; };
        app.use(createPinia()).use(createI18nPlugin()).directive('tip', vTip).mount('#fixture');
        return failure;
      }, [view, await servedDepsVersion(url)]);
      assert.equal(failure, null, failure);
      const history = page.locator(view.history);
      await history.locator('.history-item, .bz-image-card, li').first().waitFor();
      const layout = await page.evaluate(({ history, composer }) => {
        const section = document.querySelector(history), card = document.querySelector(composer);
        const space = (name) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
        // A frame is a box bordered on all four sides; controls, media and a toolbar floating over a picture are not
        // frames. A frame whose own frame is inside the same history entry is a frame inside a frame.
        const framed = (el) => { const s = getComputedStyle(el); return ['Top', 'Right', 'Bottom', 'Left'].every(side => parseFloat(s[`border${side}Width`]) > 0 && s[`border${side}Style`] !== 'none'); };
        // A toolbar floats over the picture on its own or inside a floating row; either way it is not a frame.
        const floating = (el) => { for (let up = el; up && !up.matches('.history-item, .bz-image-card'); up = up.parentElement) if (['absolute', 'fixed'].includes(getComputedStyle(up).position)) return true; return false; };
        const frame = (el) => framed(el) && !floating(el) && !el.matches('button, [role="button"], input, select, textarea, video, audio, img, .skill-chip, .bz-chip');
        const nested = [...section.querySelectorAll('.history-item, .bz-image-card')].flatMap(item => [...item.querySelectorAll('*')]
          .filter(el => frame(el) && (() => { for (let up = el.parentElement; up && up !== item.parentElement; up = up.parentElement) if (frame(up)) return true; return false; })())
          .map(el => el.className));
        return { inside: card.contains(section), gap: section.getBoundingClientRect().top - card.getBoundingClientRect().bottom, want: space('--bz-space-7'), nested };
      }, view);
      assert.equal(layout.inside, false, `${view.name} at ${width}: history sits inside the composer card`);
      assert.ok(Math.abs(layout.gap - layout.want) < 1, `${view.name} at ${width}: ${layout.gap}px above history, not --bz-space-7 (${layout.want}px)`);
      assert.deepEqual(layout.nested, [], `${view.name} at ${width}: frames inside a history card`);
      await page.close();
    }
  } finally { await browser.close(); }
});
