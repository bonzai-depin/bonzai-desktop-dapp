import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';

// AGENTS.md: muted text must still be legible, and sizes come from the type tokens. The Smart Agents stages are named by
// a small caps label above each heading; the sidebar names the theme and language in use. A label nobody can read or a
// name cut to its first letters tells a person nothing.
// The app's own servers are stopped here, as with BonzAI closed: these calls of the view are refused, and any other
// fails the test (test/helpers/local-servers.mjs).
const STOPPED = { stopped: ['/downloads/list', '/pipelines/plan', '/socket.io/'] };
const url = process.env.BONZAI_UI_URL;

const contrast = element => {
  const context = document.createElement('canvas').getContext('2d');
  const rgba = color => { context.clearRect(0, 0, 1, 1); context.fillStyle = color; context.fillRect(0, 0, 1, 1); return [...context.getImageData(0, 0, 1, 1).data]; };
  // The surface as painted: each ancestor's background laid over the ones beneath it.
  const layers = [];
  for (let node = element; node; node = node.parentElement) layers.unshift(getComputedStyle(node).backgroundColor);
  let surface = [255, 255, 255];
  for (const layer of layers) { const [r, g, b, a] = rgba(layer); surface = surface.map((value, index) => value * (1 - a / 255) + [r, g, b][index] * a / 255); }
  const [r, g, b, a] = rgba(getComputedStyle(element).color);
  const text = surface.map((value, index) => value * (1 - a / 255) + [r, g, b][index] * a / 255);
  const luminance = channels => channels.map(value => { const c = value / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; })
    .reduce((sum, c, index) => sum + c * [0.2126, 0.7152, 0.0722][index], 0);
  const [high, low] = [luminance(text), luminance(surface)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

// The theme lands once its transitions end; spinners run forever and are not waited for.
const settled = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  .then(() => Promise.all(document.getAnimations().filter(animation => Number.isFinite(animation.effect?.getComputedTiming?.().endTime))
    .map(animation => animation.finished.catch(() => {})))));

test('each Smart Agents stage label reads at the type tokens and 4.5:1 in every theme, and the sidebar shows every theme name whole', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }), STOPPED);
  try {
    // A window under 900 points tall: the sidebar's tighter rules apply.
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('bonzai.onboarding.v4.completed', 'true');
      localStorage.setItem('bonzai.locale', 'en');
    });
    await page.goto(url);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('bonzai:set-mode', { detail: 'agent' })));
    await page.locator('.is-agent-management').waitFor();
    const labels = page.locator('.agent-stage-label');
    await labels.first().waitFor();

    const sizes = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.cssText = 'position:absolute;font-size:var(--bz-size-micro);margin-bottom:var(--bz-space-4)';
      document.body.append(probe);
      const token = { size: getComputedStyle(probe).fontSize, space: getComputedStyle(probe).marginBottom };
      probe.remove();
      return { token, labels: [...document.querySelectorAll('.agent-stage-label')].map(element => ({
        text: element.textContent.trim(), size: getComputedStyle(element).fontSize, space: getComputedStyle(element).marginBottom })) };
    });
    assert.ok(sizes.labels.length >= 2, 'the Create and Preview stages are labelled');
    for (const label of sizes.labels) {
      assert.equal(label.size, sizes.token.size, `${label.text} is set at --bz-size-micro`);
      assert.equal(label.space, sizes.token.space, `${label.text} sits --bz-space-4 above its heading`);
    }

    const themes = await page.evaluate(async () => (await import('/src/services/theme.service.js')).themeService.list().map(theme => theme.id));
    assert.ok(themes.length > 20, 'every theme is walked');
    const low = [];
    const cut = [];
    for (const theme of themes) {
      await page.evaluate(async id => (await import('/src/services/theme.service.js')).themeService.set(id), theme);
      await settled(page);
      for (const ratio of await labels.evaluateAll((elements, source) => elements.map(new Function(`return ${source}`)()), contrast.toString())) {
        if (ratio < 4.5) low.push(`${theme} ${ratio.toFixed(2)}:1`);
      }
      const name = page.locator('button.bz-sidebar__theme-display .bz-sidebar__theme-name');
      if (await name.evaluate(element => element.scrollWidth > element.clientWidth)) cut.push(`${theme}: ${await name.textContent()}`);
    }
    assert.deepEqual(low, [], 'themes where a stage label reads below 4.5:1');
    assert.deepEqual(cut, [], 'theme names the sidebar cuts short');
    const language = page.locator('.bz-sidebar__language .bz-sidebar__theme-name');
    assert.equal(await language.evaluate(element => element.scrollWidth > element.clientWidth), false, 'the language name is whole');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
