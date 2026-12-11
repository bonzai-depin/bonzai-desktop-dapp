import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';

// The card shows what a download takes before it starts, and when it cannot fit, it says so instead
// of starting: LTX-2 alone is 68 GB, and a disk that fills half way leaves a broken model behind.
const url = process.env.BONZAI_UI_URL;
test('download requirements show the total and refuse a download that cannot fit', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const page = await browser.newPage();
    const shots = process.env.BONZAI_UI_SCREENSHOTS;
    if (shots) mkdirSync(shots, { recursive: true });
    await page.goto(new URL('/src/assets/tokens.css', url).href);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/guide.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:var(--bz-space-5);box-sizing:border-box;background:var(--bz-canvas)}#download-test{max-width:800px;margin:auto}</style></head><body><div id="download-test"></div></body></html>');
    await page.evaluate(async (servedDeps) => {
      const { createApp, h, reactive } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: DownloadRequirement } = await import('/src/components/DownloadRequirement.vue');
      const { createI18nPlugin, i18n } = await import('/src/i18n/index.js');
      const { vTip } = await import('/src/services/guide/tooltip.js');
      i18n.setLocale('en');
      window.downloadClicks = 0;
      window.downloadState = reactive({
        category: 'video',
        items: [
          // The sizes the plan pinned; the card's total is their sum.
          { category: 'video', repo: 'Lightricks/LTX-2', bytes: 54_313_297_628 },
          { category: 'video', name: 'ltx-2-19b-distilled-q3_k_s.gguf', expected_size: 8_700_000_000 },
          { category: 'video', name: 'ltx-2-image2vid-adapter.safetensors', bytes: 4_900_000_000 },
        ],
        needBytes: 67_913_297_628, needKnown: true, freeBytes: 400e9,
        onDownload: () => window.downloadClicks++,
      });
      createApp({ render: () => h(DownloadRequirement, window.downloadState) }).use(createI18nPlugin()).directive('tip', vTip).mount('#download-test');
    }, await servedDepsVersion(url));
    const panel = page.locator('.bz-download-requirement');
    const total = panel.locator('.bz-download-requirement__total');
    const space = panel.locator('.bz-download-requirement__space');
    const button = panel.getByRole('button', { name: 'Download', exact: true });
    await panel.waitFor();
    const contrast = locator => locator.evaluate(element => {
      const context = document.createElement('canvas').getContext('2d');
      const luminance = color => {
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        const [r, g, b] = [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).map(value => {
          const channel = value / 255;
          return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        });
        return r * 0.2126 + g * 0.7152 + b * 0.0722;
      };
      const card = element.closest('.bz-download-requirement');
      const values = [luminance(getComputedStyle(element).color), luminance(getComputedStyle(card).backgroundColor)].sort((a, b) => b - a);
      return (values[0] + 0.05) / (values[1] + 0.05);
    });

    for (const theme of ['default', 'light']) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      for (const width of [1440, 720]) {
        await page.setViewportSize({ width, height: 520 });
        await page.evaluate(() => { Object.assign(window.downloadState, { freeBytes: 400e9, needKnown: true }); window.downloadState.items[2] = { ...window.downloadState.items[2], bytes: 4_900_000_000 }; });
        assert.equal(await total.innerText(), '67.9 GB', `${theme}/${width}: the total shows before anything downloads`);
        assert.deepEqual(await panel.locator('.bz-download-requirement__name').allInnerTexts(), ['Supporting files', 'Video model', 'Adapter'], `${theme}/${width}: rows name parts, not files`);
        assert.deepEqual(await panel.locator('.bz-download-requirement__meta').allInnerTexts(), ['54.3 GB', '8.7 GB', '4.9 GB'], `${theme}/${width}: each row's pinned size, adding up to the total as read`);
        assert.equal(await space.count(), 0, `${theme}/${width}: no warning when it fits`);
        assert.ok(await button.isEnabled());
        assert.ok(await contrast(total) >= 4.5, `${theme}/${width}: the total is readable`);
        if (shots) await page.screenshot({ path: `${shots}/space-fits-${theme}-${width}.png` });

        await page.evaluate(() => Object.assign(window.downloadState, { freeBytes: 40e9 }));
        await space.waitFor();
        assert.equal(await space.innerText(), 'Needs 67.9 GB; 40.0 GB is free on this computer. Free up space to download.');
        assert.equal(await button.getAttribute('aria-disabled'), 'true', `${theme}/${width}: a download that cannot fit does not start`);
        await button.focus();
        assert.ok(await button.evaluate(element => document.activeElement === element), `${theme}/${width}: the keyboard reaches the reason`);
        await button.evaluate(element => element.click());
        assert.equal(await page.evaluate(() => window.downloadClicks), 0, `${theme}/${width}: pressing it starts nothing`);
        assert.ok(await contrast(space) >= 4.5, `${theme}/${width}: the reason is readable on the warning card`);
        assert.ok(await panel.evaluate(element => element.classList.contains('is-blocked')));
        assert.ok(await panel.evaluate(element => element.scrollWidth <= element.clientWidth), `${theme}/${width}: the reason wraps inside the card`);
        // The disabled button still carries the reason for assistive technology.
        const described = await button.evaluate(element => (element.getAttribute('aria-describedby') || '').split(' ')
          .map(id => document.getElementById(id)?.textContent || '').join(' '));
        assert.match(described, /40\.0 GB is free/, `${theme}/${width}: the button's description gives the reason`);
        if (shots) await page.screenshot({ path: `${shots}/space-full-${theme}-${width}.png` });

        // A plan with a file it has no size for says its total is a lower bound (downloadNeed's needKnown).
        await page.evaluate(() => { Object.assign(window.downloadState, { freeBytes: 400e9, needKnown: false }); window.downloadState.items[2] = { ...window.downloadState.items[2], bytes: null }; });
        assert.equal(await total.innerText(), 'At least 67.9 GB', `${theme}/${width}: an unpinned file makes the total a lower bound`);
        assert.equal(await panel.locator('.bz-download-requirement__meta').nth(2).innerText(), 'Size not known', `${theme}/${width}: and its row says so`);
      }
    }
    await button.click({ trial: false }).catch(() => {});
    assert.equal(await page.evaluate(() => window.downloadClicks), 1, 'the download starts when it fits');
  } finally {
    await browser.close();
  }
});

// An update alone is read as any card is: its heading and its space line quote one figure. 99.96 GB beside
// 99.95 GB free once read "100 GB" above "Needs 99.96 GB".
test('an update that cannot fit quotes one figure in its heading and its space line', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const page = await browser.newPage();
    await page.goto(new URL('/src/assets/tokens.css', url).href);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"></head><body><div id="download-test"></div></body></html>');
    await page.evaluate(async servedDeps => {
      const { createApp, h, reactive } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: DownloadRequirement } = await import('/src/components/DownloadRequirement.vue');
      const { createI18nPlugin, i18n } = await import('/src/i18n/index.js');
      const { vTip } = await import('/src/services/guide/tooltip.js');
      i18n.setLocale('en');
      window.downloadState = reactive({ category: 'video', items: [], needBytes: 0, needKnown: true, updateCount: 1, updateBytes: 99_960_000_000, freeBytes: 99_950_000_000 });
      createApp({ render: () => h(DownloadRequirement, window.downloadState) }).use(createI18nPlugin()).directive('tip', vTip).mount('#download-test');
    }, await servedDepsVersion(url));
    const panel = page.locator('.bz-download-requirement');
    await panel.waitFor();
    const total = (await panel.locator('.bz-download-requirement__total').textContent()).trim();
    const space = (await panel.locator('.bz-download-requirement__space').textContent()).trim();
    assert.match(total, /99\.96 GB/, `the heading's figure: ${total}`);
    assert.match(space, /^Needs 99\.96 GB; 99\.95 GB is free/, `the space line quotes it: ${space}`);
    // A byte short: no decimals tell them apart, so the line says it in words, and the heading keeps its reading.
    await page.evaluate(() => { window.downloadState.freeBytes = 99_959_999_999; });
    await panel.locator('.bz-download-requirement__space', { hasText: 'just under' }).waitFor();
    assert.equal((await panel.locator('.bz-download-requirement__space').textContent()).trim(), 'The free space on this computer is just under what this needs. Free up space to download.');
    assert.match((await panel.locator('.bz-download-requirement__total').textContent()).trim(), /^100 GB$/);
    // Room for it: the heading reads it at the card's own precision, without decimals it does not need.
    await page.evaluate(() => { window.downloadState.freeBytes = 400e9; });
    await panel.locator('.bz-download-requirement__space').waitFor({ state: 'detached' });
    assert.match((await panel.locator('.bz-download-requirement__total').textContent()).trim(), /^100 GB$/);
  } finally {
    await browser.close();
  }
});
