import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';

// Small things the owner saw in the pictures: groups that ran together, a divider stranded at the start of a
// wrapped row, and hover fills that did not use the raised token.
const url = process.env.BONZAI_UI_URL;
const SHEETS = ['tokens', 'themes', 'buttons', 'fields', 'page-layout'].map(name => `<link rel="stylesheet" href="/src/assets/${name}.css">`).join('');

async function mount(browser, width, file, state = {}) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.setDefaultTimeout(15000);
  await page.route('**/*', route => {
    const address = new URL(route.request().url());
    if (address.pathname === '/src/composables/useBonzaiWeb3.js') return route.fulfill({ contentType: 'application/javascript', body: 'export const useBonzaiWeb3=()=>({walletAddress:{value:null}});' });
    if (address.origin === new URL(url).origin) return route.continue();
    return route.fulfill({ json: { ok: true, pipelines: [], repos: [], required_files: [] } });
  });
  await page.goto(new URL('/src/assets/tokens.css', url).href);
  await page.setContent(`${SHEETS}<div id="fixture"></div>`);
  const failure = await page.evaluate(async ([{ file, state }, servedDeps]) => {
    window.electronAPI = { store: { get: async (_key, fallback) => fallback, set: async () => true }, checkModel: async () => true, listModels: async () => [], onDownloadProgress: () => () => {}, removeDownloadProgress: () => {} };
    const { createApp, h, nextTick } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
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
    Object.assign(app._instance.subTree.component.setupState, state);
    await nextTick();
    return failure;
  }, [{ file, state }, await servedDepsVersion(url)]);
  assert.equal(failure, null, failure);
  return page;
}

const token = (page, name) => page.evaluate(name => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)), name);

test('each Music palette label sits with its own chips, a group apart from the one before', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    for (const width of [1440, 720]) {
      const page = await mount(browser, width, 'GenerativeAudio', { mode: 'music', musicAdvanced: true });
      await page.locator('.dimension-selectors .dimension-chip').first().waitFor();
      const [within, between] = [await token(page, '--bz-space-3'), await token(page, '--bz-space-5')];
      const groups = await page.evaluate(() => {
        const box = el => el.getBoundingClientRect();
        const labels = [...document.querySelectorAll('.dimension-selectors > .audio-field-label')];
        return labels.map(label => {
          let row = label.nextElementSibling;
          while (row && !row.matches('.dimension-row')) row = row.nextElementSibling;
          const margins = [label, row].flatMap(el => ['Top', 'Right', 'Bottom', 'Left'].map(side => parseFloat(getComputedStyle(el)[`margin${side}`])));
          return { name: label.textContent.trim(), top: box(label).top, bottom: box(label).bottom, rowTop: box(row).top, rowBottom: box(row).bottom, negative: margins.some(margin => margin < 0) };
        });
      });
      assert.ok(groups.length >= 4, `${width}: the palette shows its groups`);
      for (const [i, group] of groups.entries()) {
        assert.equal(group.negative, false, `${width}: ${group.name} is placed by a negative margin`);
        assert.ok(Math.abs(group.rowTop - group.bottom - within) <= 1, `${width}: ${group.name} is ${group.rowTop - group.bottom}px above its chips, not ${within}`);
        if (i) assert.ok(Math.abs(group.top - groups[i - 1].rowBottom - between) <= 1, `${width}: ${group.name} is ${group.top - groups[i - 1].rowBottom}px under the group before, not ${between}`);
      }
      await page.close();
    }
  } finally { await browser.close(); }
});

test('Image keeps Resolution on its own row, with no divider at its start', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    for (const width of [1440, 720]) {
      const page = await mount(browser, width, 'GenerativeImage');
      const group = page.locator('.bz-image-quality');
      await group.waitFor();
      const layout = await page.evaluate(() => {
        const bar = document.querySelector('.bz-workspace__modebar'), group = document.querySelector('.bz-image-quality');
        const chips = [...bar.querySelectorAll(':scope > .bz-mode-chip')].map(chip => chip.getBoundingClientRect());
        const label = group.querySelector('.bz-eyebrow').getBoundingClientRect(), choice = group.querySelector('button').getBoundingClientRect();
        const style = getComputedStyle(group);
        return { barLeft: bar.getBoundingClientRect().left, left: group.getBoundingClientRect().left, top: group.getBoundingClientRect().top, modesBottom: Math.max(...chips.map(chip => chip.bottom)), border: parseFloat(style.borderLeftWidth), labelMiddle: (label.top + label.bottom) / 2, choiceMiddle: (choice.top + choice.bottom) / 2 };
      });
      assert.equal(layout.border, 0, `${width}: no divider before Resolution`);
      assert.ok(Math.abs(layout.left - layout.barLeft) <= 1, `${width}: Resolution starts where the modes start`);
      assert.ok(layout.top >= layout.modesBottom, `${width}: Resolution is a row under the modes`);
      assert.ok(Math.abs(layout.labelMiddle - layout.choiceMiddle) <= 2, `${width}: the Resolution label is level with its choices`);
      await page.close();
    }
  } finally { await browser.close(); }
});

test('the Smart Agents menu lights a hovered and the current mode with the raised token', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const page = await mount(browser, 1440, 'SmartAgent', { isAgentRailCollapsed: false });
    const items = page.locator('.agent-rail-item');
    await items.first().waitFor();
    const raised = await page.evaluate(() => { const probe = document.createElement('i'); probe.style.background = 'var(--bz-raised)'; document.body.append(probe); const color = getComputedStyle(probe).backgroundColor; probe.remove(); return color; });
    const fill = locator => locator.evaluate(el => getComputedStyle(el).backgroundColor);
    assert.equal(await fill(page.locator('.agent-rail-item.is-active')), raised, 'the current mode');
    const other = page.locator('.agent-rail-item:not(.is-active)').first();
    await other.hover();
    await page.waitForTimeout(300);
    assert.equal(await fill(other), raised, 'a hovered mode');
    await page.close();
  } finally { await browser.close(); }
});

// An image made remotely or privately says so with a pill at the card's foot, beside the actions. The actions once
// kept a width reserved by hand for the pill and covered it whenever they needed more; they now share one row,
// and the pill moves above the actions when there is no room beside them, in any language.
test('an image card shows its origin pill and its actions without one covering the other', { skip: !url, timeout: 90000 }, async () => {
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
      await page.setContent(`${SHEETS}<div id="fixture"></div>`);
      await page.evaluate(async (servedDeps) => {
        const canvas = Object.assign(document.createElement('canvas'), { width: 768, height: 512 });
        canvas.getContext('2d').fillRect(0, 0, 768, 512);
        const image = canvas.toDataURL('image/png');
        // Three cards, so that the history shows three columns at 1440 and each card is as narrow as in use.
        const rows = [['A lighthouse at dusk', 'private'], ['A red bicycle', 'remote'], ['A quiet harbour', 'local']].map(([question, networkMode], i) => ({ id: `i${i}`, question, networkMode, answer: { data: { image } } }));
        window.electronAPI = { store: { get: async (key, fallback) => (key === 'imageInferences' ? rows : fallback), set: async () => true }, checkModel: async () => true, listModels: async () => [], onDownloadProgress: () => () => {}, removeDownloadProgress: () => {} };
        const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
        const store = await (await fetch('/src/stores/web3.store.js')).text();
        const { createPinia } = await import(store.match(/from ["']([^"']*pinia[^"']*)["']/)[1]);
        const { createI18nPlugin, i18n } = await import('/src/i18n/index.js');
        const { vTip } = await import('/src/services/guide/tooltip.js');
        i18n.setLocale('fr');
        const { default: View } = await import('/src/components/GenerativeImage.vue');
        View.components = { ...View.components, AccessRequirements: { render: () => null } };
        createApp({ render: () => h(View) }).use(createPinia()).use(createI18nPlugin()).directive('tip', vTip).mount('#fixture');
      }, await servedDepsVersion(url));
      await page.locator('.bz-origin-pill').nth(1).waitFor();
      await page.waitForTimeout(400);
      const cards = await page.evaluate(() => [...document.querySelectorAll('.history-item .question')].filter(card => card.querySelector('.bz-origin-pill')).map(card => {
        const box = el => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
        const pill = card.querySelector('.bz-origin-pill'), actions = card.querySelector('.bz-gen-actions');
        return { card: box(card), pill: box(pill), actions: box(actions) };
      }));
      assert.equal(cards.length, 2);
      for (const { card, pill, actions } of cards) {
        const overlap = pill.left < actions.right && pill.right > actions.left && pill.top < actions.bottom && pill.bottom > actions.top;
        assert.equal(overlap, false, `${width}: the actions cover the origin pill`);
        for (const [name, part] of [['pill', pill], ['actions', actions]]) assert.ok(part.left >= card.left && part.right <= card.right + 0.5 && part.bottom <= card.bottom, `${width}: the ${name} leaves the card`);
      }
      await page.close();
    }
  } finally { await browser.close(); }
});
