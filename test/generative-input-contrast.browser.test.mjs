import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';

// AGENTS.md: muted text must still be legible. The keys that send a prompt are read beside the Send button, so
// they hold 4.5:1 against the surface they sit on, in every theme.
const url = process.env.BONZAI_UI_URL;
const THEMES = ['default', ...new Set([...fs.readFileSync(new URL('../src/assets/themes.css', import.meta.url), 'utf8').matchAll(/^\[data-theme="([a-z-]+)"\] \{/gm)].map(match => match[1]))];

test('the send shortcut beside a prompt is readable in every theme', { skip: !url, timeout: 60000 }, async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 700 } });
    await page.goto(new URL('/src/assets/tokens.css', url).href);
    await page.setContent('<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;background:var(--bz-canvas);color:var(--bz-fg)}</style><div id="fixture"></div>');
    const failure = await page.evaluate(async servedDeps => {
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { createI18nPlugin, i18n } = await import('/src/i18n/index.js');
      const { vTip } = await import('/src/services/guide/tooltip.js');
      i18n.setLocale('en');
      const { default: GenerativeInput } = await import('/src/components/generative/GenerativeInput.vue');
      let failure = null;
      const app = createApp({ render: () => h(GenerativeInput, { modelValue: '', shortcutHint: 'enter' }) });
      app.config.errorHandler = error => { failure ||= error.stack; };
      app.use(createI18nPlugin()).directive('tip', vTip).mount('#fixture');
      return failure;
    }, await servedDepsVersion(url));
    assert.equal(failure, null, failure);
    const shortcut = page.locator('.bz-gen-input__shortcut');
    await shortcut.waitFor();
    const low = [];
    for (const theme of THEMES) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      // The surface fades to the new theme: measure where it lands.
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))).then(() => Promise.all(document.getAnimations().map(animation => animation.finished))));
      const ratio = await shortcut.evaluate(element => {
        const context = document.createElement('canvas').getContext('2d');
        const rgba = color => { context.clearRect(0, 0, 1, 1); context.fillStyle = color; context.fillRect(0, 0, 1, 1); return [...context.getImageData(0, 0, 1, 1).data]; };
        // The surface as painted: each ancestor's background laid over the ones beneath it.
        const layers = [];
        for (let node = element; node; node = node.parentElement) layers.unshift(getComputedStyle(node).backgroundColor);
        let surface = [255, 255, 255];
        for (const layer of layers) { const [r, g, b, a] = rgba(layer); surface = surface.map((value, index) => value * (1 - a / 255) + [r, g, b][index] * a / 255); }
        const [r, g, b, a] = rgba(getComputedStyle(element).color);
        const text = surface.map((value, index) => value * (1 - a / 255) + [r, g, b][index] * a / 255);
        const luminance = channels => channels.map(value => { const c = value / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }).reduce((sum, c, index) => sum + c * [0.2126, 0.7152, 0.0722][index], 0);
        const [high, low] = [luminance(text), luminance(surface)].sort((x, y) => y - x);
        return (high + 0.05) / (low + 0.05);
      });
      if (ratio < 4.5) low.push(`${theme} ${ratio.toFixed(2)}:1`);
    }
    assert.deepEqual(low, [], 'themes where the send shortcut reads below 4.5:1');
  } finally { await browser.close(); }
});
