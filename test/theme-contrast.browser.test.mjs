import './helpers/local-host.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const url = process.env.BONZAI_UI_URL;
const SURFACES = ['canvas', 'panel', 'card', 'raised'];

// Every theme themes.css defines, and the default one tokens.css sets.
const themes = () => ['default', ...[...readFileSync(new URL('../src/assets/themes.css', import.meta.url), 'utf8')
  .matchAll(/^\[data-theme="([a-z-]+)"\] \{/gm)].map(match => match[1])];

// The contrast of an element's text against what is painted under it: each ancestor's fill, composited over white.
const contrast = element => element.evaluate(node => {
  const context = document.createElement('canvas').getContext('2d');
  const rgba = color => { context.clearRect(0, 0, 1, 1); context.fillStyle = color; context.fillRect(0, 0, 1, 1); return [...context.getImageData(0, 0, 1, 1).data]; };
  const over = (color, under) => { const [r, g, b, a] = rgba(color); return under.map((value, index) => value * (1 - a / 255) + [r, g, b][index] * a / 255); };
  const layers = [];
  for (let at = node; at; at = at.parentElement) layers.unshift(getComputedStyle(at).backgroundColor);
  const surface = layers.reduce((under, layer) => over(layer, under), [255, 255, 255]);
  const text = over(getComputedStyle(node).color, surface);
  const luminance = channels => channels.map(value => { const c = value / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; })
    .reduce((sum, c, index) => sum + c * [0.2126, 0.7152, 0.0722][index], 0);
  const [high, low] = [luminance(text), luminance(surface)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
});

// Muted text and danger are read as text wherever they appear: helper text, sizes, "Delete", "Revoke", errors. Each
// theme's surfaces differ, so each theme is measured on each surface it paints, at 4.5:1, a destructive button's hover
// fill and a filled danger button included, and the compat sheet's danger help line ("help has-text-danger"), which
// Bulma painted in its own red, below 4.5:1 on the light themes.
test('muted text and danger read at 4.5:1 on every surface of every theme, destructive buttons hovered too', { skip: !url, timeout: 120000 }, async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    await page.goto(new URL('/src/assets/tokens.css', url).href);
    await page.setContent(`<link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css">
      <link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/bulma-compat.css"><style>*{transition:none!important} section{padding:8px}</style>
      ${SURFACES.map(surface => `<section data-surface="${surface}" style="background:var(--bz-${surface})">
        ${['fg', 'fg-mid', 'fg-low'].map(tone => `<span data-tone="${tone}" style="color:var(--bz-${tone})">Helper text</span>`).join('')}
        <button class="bz-btn bz-btn--destructive" type="button">Delete</button>
        <button class="bz-btn is-danger" type="button">Delete</button>
        <p class="help has-text-danger">Choose a model first</p></section>`).join('')}`);
    await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--bz-control-selected-bg').trim());
    const listed = await page.evaluate(async () => (await import('/src/services/theme.service.js')).themeService.list().map(theme => theme.id));
    const walked = themes();
    assert.deepEqual(listed.filter(id => !walked.includes(id)), [], 'every theme a person can pick is measured');

    const failures = [];
    for (const theme of walked) {
      await page.evaluate(id => { if (id === 'default') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = id; }, theme);
      for (const surface of SURFACES) {
        const section = page.locator(`section[data-surface="${surface}"]`);
        const measured = [];
        for (const tone of ['fg', 'fg-mid', 'fg-low']) measured.push([tone, await contrast(section.locator(`[data-tone="${tone}"]`))]);
        const destructive = section.locator('.bz-btn--destructive');
        await page.mouse.move(1190, 890);
        measured.push(['destructive', await contrast(destructive)]);
        await destructive.hover();
        measured.push(['destructive hovered', await contrast(destructive)]);
        await page.mouse.move(1190, 890);
        measured.push(['filled danger', await contrast(section.locator('.is-danger'))]);
        measured.push(['danger help', await contrast(section.locator('.help.has-text-danger'))]);
        for (const [what, ratio] of measured) if (ratio < 4.5) failures.push(`${theme}/${surface}: ${what} ${ratio.toFixed(2)}:1`);
      }
    }
    assert.deepEqual(failures, [], 'text below 4.5:1');
  } finally { await browser.close(); }
});
