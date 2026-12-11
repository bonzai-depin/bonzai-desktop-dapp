import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

// AGENTS.md: muted text must still be legible, in every theme, and sizes come from the type tokens. The Smart Agents
// Create view is read while an agent is made: its stages, the preview's state, the agent's traits and details, and its
// spending profile. Roleplay, which the new agent opens in, names its companions' keywords and the video model's
// licence. None of it may fall below the micro size or 4.5:1 (3:1 for large text), and generation, which is local
// and free, is never behind an access level.
// The app's own servers are stopped here, as with BonzAI closed: these calls of the view are refused, and any other
// fails the test (test/helpers/local-servers.mjs).
const STOPPED = { stopped: ['/downloads/list', '/pipelines/plan', '/socket.io/'] };
const url = process.env.BONZAI_UI_URL;

// The app's own i18n instance, as it provides it to its components: a fresh import of the module can be another copy.
const setLocale = (page, locale) => page.evaluate(locale => {
  // Any view of the app shares its context: Create, or Roleplay once Create has opened it.
  const provides = document.querySelector('[data-v-app]').__vue_app__._context.provides;
  Object.getOwnPropertySymbols(provides).map(key => provides[key]).find(value => typeof value?.setLocale === 'function').setLocale(locale);
}, locale);

const themeIds = page => page.evaluate(async () => (await import('/src/services/theme.service.js')).themeService.list().map(theme => theme.id));
const setTheme = async (page, id) => {
  await page.evaluate(async id => (await import('/src/services/theme.service.js')).themeService.set(id), id);
  // The theme lands once its transitions end; spinners run forever and are not waited for.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    .then(() => Promise.all(document.getAnimations().filter(animation => Number.isFinite(animation.effect?.getComputedTiming?.().endTime))
      .map(animation => animation.finished.catch(() => {})))));
};

// Every visible text in the given part of the page that is smaller than the micro size, or below 4.5:1 against the
// surface it is painted on (3:1 when it is large). Icons are glyphs, not text.
const unreadable = (page, selector) => page.evaluate(selector => {
  const context = document.createElement('canvas').getContext('2d');
  const rgba = color => { context.clearRect(0, 0, 1, 1); context.fillStyle = color; context.fillRect(0, 0, 1, 1); return [...context.getImageData(0, 0, 1, 1).data]; };
  const ratio = element => {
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
  const probe = document.createElement('span');
  probe.style.cssText = 'position:absolute;font-size:var(--bz-size-micro)';
  document.body.append(probe);
  const micro = parseFloat(getComputedStyle(probe).fontSize);
  probe.remove();
  const found = new Set();
  for (const element of document.querySelectorAll(selector)) {
    if (element.classList.contains('material-symbols-outlined')) continue;
    if (![...element.childNodes].some(node => node.nodeType === 3 && node.textContent.trim())) continue;
    const box = element.getBoundingClientRect();
    if (!box.width || !box.height || getComputedStyle(element).visibility === 'hidden') continue;
    const style = getComputedStyle(element);
    const size = parseFloat(style.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
    const contrast = ratio(element);
    if (size < micro - 0.01 || contrast < (large ? 3 : 4.5)) {
      found.add(`${element.tagName.toLowerCase()}.${[...element.classList].join('.')} "${element.textContent.trim().slice(0, 30)}" ${size}px ${contrast.toFixed(2)}:1`);
    }
  }
  return [...found];
}, selector);

test('the Create view and the Roleplay it opens read at the micro size and 4.5:1 in every theme, with the spending profile drawn at its shown size', { skip: !url, timeout: 240000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('bonzai.onboarding.v4.completed', 'true');
      localStorage.setItem('bonzai.locale', 'en');
      // What the spending chart draws: each label's font, alignment and place, and the canvas it is drawn on.
      const original = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
        if (this.canvas.closest('.agent-preview-spending')) {
          const labels = this.canvas.__labels ||= new Map();
          labels.set(text, { font: this.font, align: this.textAlign, x, y, width: this.measureText(text).width, scale: this.getTransform().a,
            canvasWidth: this.canvas.width, canvasHeight: this.canvas.height, shownWidth: this.canvas.clientWidth });
        }
        return original.call(this, text, x, y, ...rest);
      };
    });
    await page.goto(url);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('bonzai:set-mode', { detail: 'agent' })));
    await page.locator('.is-agent-management').waitFor();

    // No model runs here: the identity and the portrait are stubbed where they are made.
    await page.evaluate(async () => {
      const compiled = await fetch('/src/components/skills/RoleplayChat.vue').then(response => response.text());
      const { roleplayCompanion } = await import(compiled.match(/from ["']([^"']*\/skills\/flagship\.js[^"']*)["']/)[1]);
      roleplayCompanion.execution.generateCompanionProgressive = async ({ onProgress }) => {
        const companion = { id: 'test-create-sweep', name: 'Ada Sweep', age: 34, gender: 'female', isCustom: true,
          appearance: 'Adult woman with short grey hair', background: 'Ran a design studio for ten years',
          shortBio: 'Turns product ideas into campaigns people remember.', description: 'A creative director.',
          personality: 'precise, warm, curious, direct, patient, playful, bold' };
        onProgress?.({ phase: 'identity', message: 'Writing identity', companion: { id: companion.id, name: companion.name } });
        return companion;
      };
      window.electronAPI ||= {};
      window.electronAPI.inferenceRequest = async () => ({ ok: true, result: { image: '/src/assets/companions/mai.webp' } });
    });
    await page.waitForFunction(() => {
      let instance = document.querySelector('.is-agent-management')?.__vueParentComponent;
      while (instance && !instance.setupState?.generateCustomCompanion) instance = instance.parent;
      const state = instance?.setupState;
      if (!state?.companionsLoaded) return false;
      state.modelAvailability.llm_nemomix_12b_heretic = true;
      state.modelAvailability.image_quality = true;
      state.modelAvailabilityChecked = true;
      return true;
    });

    const creator = page.locator('.is-agent-management');
    assert.equal(await creator.getByText(/UNLOCK|LVL ?4/).count(), 0, 'generating an agent is never behind an access level');
    assert.equal(await creator.locator('.agent-preview-state').textContent(), 'Nothing generated yet', 'the preview says nothing is there yet');
    await creator.getByLabel('Describe your smart agent').fill('A creative director who turns product ideas into campaigns');
    await creator.getByRole('button', { name: 'Generate', exact: true }).click();
    const preview = creator.locator('.custom-companion-preview');
    await preview.locator('.agent-preview-state', { hasText: 'Saved on this device' }).waitFor();

    // The traits: the first five, then how many more.
    assert.deepEqual(await preview.getByRole('list', { name: 'Personality traits' }).getByRole('listitem').allTextContents(),
      ['precise', 'warm', 'curious', 'direct', 'patient', '+2 more']);

    // The spending profile is drawn at the width it is shown, its labels at the micro size and inside the canvas.
    await page.waitForFunction(() => document.querySelector('.agent-preview-spending canvas')?.__labels?.size === 12);
    const chart = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.cssText = 'position:absolute;font-size:var(--bz-size-micro)';
      document.body.append(probe);
      const micro = parseFloat(getComputedStyle(probe).fontSize);
      probe.remove();
      const canvas = document.querySelector('.agent-preview-spending canvas');
      return { micro, ratio: devicePixelRatio, width: canvas.width, shown: canvas.clientWidth, labels: [...canvas.__labels].map(([text, label]) => ({ text, ...label })) };
    });
    assert.equal(chart.width, Math.round(chart.shown * chart.ratio), 'the canvas has one device pixel per pixel shown');
    for (const label of chart.labels) {
      const shown = parseFloat(label.font.match(/(\d+(?:\.\d+)?)px/)[1]) * label.scale * label.shownWidth / label.canvasWidth;
      assert.ok(shown >= chart.micro - 0.01, `${label.text} is shown at ${shown}px`);
      const side = label.canvasWidth / label.scale;
      const left = label.align === 'left' ? label.x : label.align === 'right' ? label.x - label.width : label.x - label.width / 2;
      assert.ok(left >= 0 && left + label.width <= side, `${label.text} stays inside the canvas`);
    }

    const themes = await themeIds(page);
    // Every theme themes.css defines is walked, buttons and the download card included: their colours are each theme's.
    const defined = [...readFileSync(new URL('../src/assets/themes.css', import.meta.url), 'utf8').matchAll(/^\[data-theme="([a-z-]+)"\] \{/gm)].map(match => match[1]);
    assert.ok(defined.length >= 30);
    assert.deepEqual(defined.filter(theme => !themes.includes(theme)), [], 'every theme is walked');
    const create = [];
    for (const theme of themes) {
      await setTheme(page, theme);
      for (const line of await unreadable(page, '.agent-agents-view *')) create.push(`${theme}: ${line}`);
    }
    assert.deepEqual(create, [], 'text in the Create view below the micro size or its contrast floor');

    // The stages and the preview's state are the catalog's, in each language.
    await setTheme(page, 'default');
    await setLocale(page, 'fr');
    await preview.locator('.agent-stage-label', { hasText: '02 / Aperçu' }).waitFor();
    assert.equal(await preview.locator('.agent-preview-state').textContent(), 'Enregistré sur cet appareil');
    // The spending chart is drawn again in the reader's language, its longest labels (Russian) inside the canvas too.
    const drawnIn = async (locale, expected) => {
      await page.evaluate(() => document.querySelector('.agent-preview-spending canvas').__labels.clear());
      await setLocale(page, locale);
      await page.waitForFunction(() => document.querySelector('.agent-preview-spending canvas')?.__labels?.size === 12);
      const labels = await page.evaluate(() => [...document.querySelector('.agent-preview-spending canvas').__labels].map(([text, label]) => ({ text, ...label })));
      for (const word of expected) assert.ok(labels.some(label => label.text === word), `${locale}: ${word} is drawn`);
      for (const label of labels) {
        const side = label.canvasWidth / label.scale;
        const left = label.align === 'left' ? label.x : label.align === 'right' ? label.x - label.width : label.x - label.width / 2;
        assert.ok(left >= 0 && left + label.width <= side, `${locale}: ${label.text} stays inside the canvas`);
      }
    };
    await drawnIn('ru', ['Образование', 'Путешествия', 'Развлечения']);
    await drawnIn('fr', ['Éducation', 'Logement', 'Divertissement']);
    await setLocale(page, 'en');

    // The saved agent opens in Roleplay: its keywords and the video model's licence links.
    await creator.locator('.agent-launch-section').getByRole('button', { name: 'Start roleplay', exact: true }).click();
    await page.locator('.roleplay-audience').waitFor();
    assert.ok(await page.locator('.keyword-item').count() > 0, 'Roleplay names its companions by a keyword');
    assert.equal(await page.locator('.roleplay-h3-terms a').count(), 2, 'the licence and its notice are linked');
    // The media options and the video model's terms are the catalog's in each language, the terms' two links kept.
    await setLocale(page, 'fr');
    await page.locator('.media-download-intro', { hasText: 'Les images donnent vie à vos scènes.' }).waitFor();
    assert.deepEqual(await page.locator('.media-option-content strong').allTextContents(), ['Images', 'Voix', 'Vidéo', 'Vision']);
    assert.equal(await page.locator('.media-option-description').nth(2).textContent(), 'Des scènes en mouvement, avec le son');
    assert.equal((await page.locator('.roleplay-h3-terms span').textContent()).trim(), 'Pour la vidéo, j’accepte la licence du modèle et j’ai lu l’avis sur l’œuvre dérivée.');
    assert.deepEqual(await page.locator('.roleplay-h3-terms a').evaluateAll(links => links.map(link => [link.textContent, link.getAttribute('href')])), [
      ['licence du modèle', 'https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE'],
      ['avis sur l’œuvre dérivée', 'https://huggingface.co/unsloth/MiniMax-H3-GGUF/blob/main/NOTICE'],
    ]);
    await setLocale(page, 'en');
    await page.locator('.roleplay-h3-terms', { hasText: 'For video, I agree to the model license and have read the derivative notice.' }).waitFor();
    const roleplay = [];
    for (const theme of themes) {
      await setTheme(page, theme);
      for (const line of await unreadable(page, '.keyword-item, .roleplay-h3-terms a')) roleplay.push(`${theme}: ${line}`);
    }
    assert.deepEqual(roleplay, [], 'keywords and licence links below the micro size or 4.5:1');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
