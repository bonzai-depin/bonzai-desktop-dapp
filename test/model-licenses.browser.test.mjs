import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';

// Review 36: in the licenses view the search, the four filters, each row's View and Close, and Clear filters said
// nothing of what they do, and the sections sat 16 to 24 px apart, closer than the filters' own parts read. Every
// control says what it does in a tip, and the header, the filters and the list sit 32 px (--bz-space-6) apart.
const url = process.env.BONZAI_UI_URL;
const shell = '<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;background:var(--bz-canvas)}#mount{height:100vh}</style></head><body><div id="mount"></div></body></html>';

async function open(browser) {
  const view = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  // Nothing leaves this machine: the publishers' metadata and the local server are not asked.
  await view.route('**/*', (r) => new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort());
  await view.goto(new URL('/src/assets/tokens.css', url).href);
  await view.setContent(shell);
  await view.evaluate(async (servedDeps) => {
    window.fetch = async () => new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } });
    const { createApp } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
    const { default: ModelLicenses } = await import('/src/components/ModelLicenses.vue');
    const { createI18nPlugin, i18n } = await import('/src/i18n/index.js');
    const { vTip } = await import('/src/services/guide/tooltip.js');
    i18n.setLocale('en');
    createApp(ModelLicenses).use(createI18nPlugin()).directive('tip', vTip).mount('#mount');
  }, await servedDepsVersion(url));
  await view.locator('.bz-license__row:not(.bz-license__row--head)').first().waitFor();
  return view;
}
// What assistive technology reads as a control's description: the text of the nodes its aria-describedby names.
const described = (locator) => locator.evaluate((element) => (element.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.textContent || '').join(' ').trim());
// Every visible control of the view that says nothing of what it does.
const untipped = (view) => view.evaluate(() => [...document.querySelectorAll('.bz-license :is(button, input, select, textarea, a[href])')]
  .filter((element) => element.getClientRects().length)
  .filter((element) => !(element.getAttribute('aria-describedby') || '').split(/\s+/).some((id) => document.getElementById(id)?.textContent.trim()))
  .map((element) => (element.getAttribute('aria-label') || element.textContent || element.tagName).trim().slice(0, 40)));

test('every control of the licenses view says what it does, Clear filters and a row\'s terms included', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const view = await open(browser), errors = [];
    view.on('pageerror', (e) => errors.push(e.message));
    assert.match(await described(view.getByRole('searchbox', { name: 'Search models' })), /contain every word you type/);
    for (const [name, tip] of [['Modality', /modality you choose/], ['Installation', /installed on this computer/], ['License', /license you choose/], ['Sort by', /Orders the list/]]) {
      assert.match(await described(view.getByRole('combobox', { name, exact: true })), tip, name);
    }
    // A row's terms: View says what it shows, and once open, Close says what it hides. Its sources open outside.
    const row = view.locator('.bz-license__row:not(.bz-license__row--head)').filter({ has: view.locator('.bz-license__view') }).first();
    const toggle = row.locator('.bz-license__view');
    assert.equal(await described(toggle), 'Shows this model’s declared terms and their sources.');
    await toggle.click();
    await view.locator('.bz-license__detail').waitFor();
    assert.equal(await described(toggle), 'Hides this model’s terms.');
    assert.deepEqual(await untipped(view), [], 'a control without a tip, a row open');
    // A search that finds nothing: both Clear filters, in the actions and in the empty list, say what they do.
    await view.getByRole('searchbox', { name: 'Search models' }).fill('no such model anywhere');
    await view.locator('.bz-license__empty').waitFor();
    const clear = view.getByRole('button', { name: 'Clear filters', exact: true });
    assert.equal(await clear.count(), 2);
    for (const button of await clear.all()) assert.equal(await described(button), 'Clears the search and the filters, and shows every model.');
    assert.deepEqual(await untipped(view), [], 'a control without a tip, nothing found');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('the header, the filters and the list sit further apart than the filters\' parts', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const view = await open(browser);
    const measure = () => view.evaluate(() => {
      const box = (selector) => document.querySelector(selector).getBoundingClientRect();
      const space = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bz-space-6'));
      const hero = box('.bz-license__hero'), filters = box('.bz-license__filters'), table = box('.bz-license__table');
      const parts = [...document.querySelector('.bz-license__filters').children].filter((part) => part.getClientRects().length).map((part) => part.getBoundingClientRect());
      return { space, sections: [Math.round(filters.top - hero.bottom), Math.round(table.top - filters.bottom)], parts: parts.slice(1).map((part, i) => Math.round(part.top - parts[i].bottom)) };
    });
    for (const theme of ['default', 'light']) {
      await view.evaluate(async (theme) => (await import('/src/services/theme.service.js')).themeService.set(theme), theme);
      for (const width of [1440, 720]) {
        await view.setViewportSize({ width, height: 1000 });
        const { space, sections, parts } = await measure();
        assert.equal(space, 32);
        assert.ok(sections.every((gap) => gap >= space), `${theme} ${width}: sections ${sections} apart`);
        assert.ok(parts.length >= 2 && parts.every((gap) => gap > 0 && gap < space), `${theme} ${width}: the filters' parts ${parts} apart`);
      }
    }
  } finally { await browser.close(); }
});
