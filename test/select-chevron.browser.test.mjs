import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';

// A select without its chevron reads as a text field. Bulma drew the chevron as the .select wrapper's ::after, and the
// bare select's background image drew it elsewhere; when Bulma left, the wrapped selects lost theirs, and a view's
// `background:` shorthand (the shared .bz-field-input among them) wiped the bare ones. Every select now shows one,
// whatever background its view gives it: the wrapper's ::after (bulma-compat.css), or the select's own, held with
// !important (fields.css). Never both.
const url = process.env.BONZAI_UI_URL;

// The visible single-choice selects on the page, and how each shows its chevron.
const chevrons = page => page.evaluate(() => [...document.querySelectorAll('select')]
  .filter(select => select.getClientRects().length && !select.multiple && !(select.size > 1))
  .map(select => {
    const wrapper = select.closest('.select');
    const after = wrapper && getComputedStyle(wrapper, '::after');
    const drawn = image => /gradient/.test(image || '');
    const style = getComputedStyle(select), box = select.getBoundingClientRect();
    const px = value => parseFloat(value) || 0;
    const stroke = px(getComputedStyle(document.documentElement).getPropertyValue('--bz-space-1'));
    // Where the chevron ends, from the select's outer right edge: the wrapper's ::after is placed in the wrapper, which
    // the select fills; the select's own is placed from its border edge, its last layer the rightmost stroke.
    const end = after && after.content !== 'none'
      ? box.right - (wrapper.getBoundingClientRect().right - px(after.right))
      : px(style.backgroundPosition.split(',').at(-1).match(/(\d+(?:\.\d+)?)px/)?.[1]);
    return {
      inset: Math.round(end * 10) / 10,
      // The text is clipped to the content box: it must end before the chevron's first stroke.
      clear: px(style.borderRightWidth) + px(style.paddingRight) >= end + 2 * stroke + stroke,
      // Its accessible name: a label wrapping it names it by the label's text without the options'.
      name: select.getAttribute('aria-label') || select.labels?.[0]?.textContent.replace(select.textContent, '').trim() || select.options[select.selectedIndex]?.text.trim() || select.className,
      own: drawn(getComputedStyle(select).backgroundImage),
      wrapper: !!(after && after.content !== 'none' && after.display !== 'none' && drawn(after.backgroundImage)),
    };
  }));

const setTheme = (page, theme) => page.evaluate(async theme => {
  const { themeService } = await import('/src/services/theme.service.js');
  themeService.set(theme);
}, theme);

// A chevron ends --bz-space-4 (16px) from the select's border, bare or wrapped, and the text stops a stroke before it.
const INSET = 16;
const assertEveryChevron = (found, where) => {
  assert.ok(found.length, `${where}: there are selects to check`);
  const missing = found.filter(select => !select.own && !select.wrapper).map(select => select.name);
  const twice = found.filter(select => select.own && select.wrapper).map(select => select.name);
  assert.deepEqual(missing, [], `${where}: every select shows a chevron`);
  assert.deepEqual(twice, [], `${where}: no select shows two`);
  assert.deepEqual(found.filter(select => Math.abs(select.inset - INSET) > 1).map(select => `${select.name} ${select.inset}px`), [], `${where}: every chevron sits as far from the border`);
  assert.deepEqual(found.filter(select => !select.clear).map(select => select.name), [], `${where}: no text reaches a chevron`);
};

test('every select in Smart Agents and the team catalog shows one chevron, in the default and light themes', { skip: !url, timeout: 90000 }, async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => localStorage.setItem('bonzai.onboarding.v4.completed', 'true'));
    await page.goto(url);
    for (const theme of ['default', 'light']) {
      await setTheme(page, theme);
      await page.getByRole('button', { name: 'Smart Agents', exact: true }).click();
      // Gender and Personality wear the shared field style, whose `background:` shorthand once cleared the chevron.
      await page.locator('.custom-companion-form select').first().waitFor();
      const agents = await chevrons(page);
      assert.ok(agents.some(select => select.name === 'Gender') && agents.some(select => select.name === 'Personality'));
      assertEveryChevron(agents, `${theme} Smart Agents`);
      await page.evaluate(() => window.dispatchEvent(new CustomEvent('bonzai:set-mode', { detail: 'company' })));
      await page.locator('.catalog-controls select').first().waitFor();
      assertEveryChevron(await chevrons(page), `${theme} team catalog`);
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('every select of the team form, wrapped in .select as Bulma had it, shows one chevron, in the default and light themes', { skip: !url, timeout: 90000 }, async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(new URL('/src/assets/tokens.css', url).href);
    // The app's own style sheets, in the app's order (renderer.ts, then App.vue).
    const sheets = ['bulma-compat', 'fonts/fonts', 'tokens', 'themes', 'page-layout', 'buttons', 'notices', 'fields', 'guide'];
    await page.setContent(`<html><head>${sheets.map(sheet => `<link rel="stylesheet" href="/src/assets/${sheet}.css">`).join('')}<style>body{margin:0;padding:16px;background:var(--bz-canvas)}</style></head><body><div id="company-test"></div></body></html>`);
    await page.evaluate(async servedDeps => {
      window.electronAPI = { systemInformation: async () => ({ platform: 'darwin', gpu: 'Apple M1 Max', memBudget: 22e9 }), checkModel: async () => true,
        store: { get: async () => [] }, db: { companions: { list: async () => [{ id: 'custom-existing-companion', name: 'Maya Existing', isCustom: 1, description: 'A saved companion' }] } } };
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: CompanyForm } = await import('/src/components/company/CompanyForm.vue');
      const { createI18nPlugin, i18n } = await import('/src/i18n/index.js');
      const { vTip } = await import('/src/services/guide/tooltip.js');
      i18n.setLocale('en');
      createApp({ render: () => h(CompanyForm) }).use(createI18nPlugin()).directive('tip', vTip).mount('#company-test');
    }, await servedDepsVersion(url));
    await page.locator('.role-row .col-companion select').first().waitFor();
    for (const theme of ['default', 'light']) {
      await setTheme(page, theme);
      const found = await chevrons(page);
      assert.ok(found.length >= 7, `${theme}: the team form's selects are on the page (${found.length})`);
      assertEveryChevron(found, `${theme} team form`);
      assert.ok(found.every(select => select.wrapper), `${theme}: the wrapper draws the team form's chevrons`);
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('a bare and a wrapped select, stretched or not, put their chevron at the same place and keep a long value clear of it', { skip: !url, timeout: 60000 }, async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 400 } });
    await page.goto(new URL('/src/assets/tokens.css', url).href);
    const sheets = ['bulma-compat', 'fonts/fonts', 'tokens', 'themes', 'page-layout', 'buttons', 'notices', 'fields', 'guide'];
    const long = 'A value far longer than the field that shows it, as a team or a model name can be';
    await page.setContent(`<html><head>${sheets.map(sheet => `<link rel="stylesheet" href="/src/assets/${sheet}.css">`).join('')}
      <style>body{margin:0;padding:24px;background:var(--bz-canvas)} .row{display:grid;grid-template-columns:repeat(4,200px);gap:16px} .shorthand{background:var(--bz-panel)}</style></head><body>
      <div class="row">
        <select aria-label="Bare" class="bz-field-input"><option>${long}</option></select>
        <div class="select"><select aria-label="Wrapped, stretched by its row"><option>Short</option></select></div>
        <div class="select is-medium"><select aria-label="Wrapped, medium" class="shorthand"><option>${long}</option></select></div>
        <div class="select is-small is-fullwidth"><select aria-label="Wrapped, small and full width"><option>${long}</option></select></div>
      </div></body></html>`);
    await page.waitForFunction(() => document.fonts.status === 'loaded');
    for (const theme of ['default', 'light']) {
      await setTheme(page, theme);
      const found = await chevrons(page);
      assert.equal(found.length, 4);
      assertEveryChevron(found, `${theme} side by side`);
      // Each select stays inside its wrapper's box, however long its value.
      assert.ok(await page.evaluate(() => [...document.querySelectorAll('.select')].every(wrapper => {
        const outer = wrapper.getBoundingClientRect(), inner = wrapper.querySelector('select').getBoundingClientRect();
        return Math.abs(outer.right - inner.right) <= 1 && Math.abs(outer.left - inner.left) <= 1;
      })), `${theme}: a wrapped select fills its wrapper`);
    }
  } finally { await browser.close(); }
});
