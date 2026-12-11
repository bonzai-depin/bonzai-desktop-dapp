import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
const url = process.env.BONZAI_UI_URL;

// The model picker says what each model takes in memory from the fit service's estimate, the figure it ranks by: never
// less than the model's own download. A MoE says its whole size there, and its active part beside it.
test('every model in the picker shows memory from the fit estimate, at least its download', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
    page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(10000);
    await page.route('**/*', r => new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort());
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"></head><body class="dark-mode"><div id="app"></div></body></html>');
    const expected = await page.evaluate(async (servedDeps) => {
      // A workstation every model fits (fixture hardware only), so no row is filtered out as too large.
      window.electronAPI = { systemInformation: async () => ({ memBudget: 4e12, vram: 0, platform: 'darwin', gpu: 'Apple M3 Ultra' }),
        checkModel: async () => false, listCustomModels: async () => [], onDownloadProgress: () => () => {} };
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { listAllLLMs } = await import('/src/skills/flagship.js');
      const { computeMemoryRequirements } = await import('/src/services/modelFit.service.js');
      const { modelPicker } = await import('/src/services/modelPicker.service.js');
      const { downloadSize } = await import('/src/utils/downloadPresentation.js');
      const { i18n } = await import('/src/i18n/index.js');
      const { vTip } = await import('/src/services/guide/tooltip.js');
      const { default: Picker } = await import('/src/components/LlmModelPickerModal.vue');
      i18n.setLocale('en');
      createApp({ render: () => h(Picker) }).directive('tip', vTip).mount('#app');
      modelPicker.show();
      // The estimate as the picker reads every size: the download cards' rule, in English here.
      const english = (value, options) => new Intl.NumberFormat('en', options).format(value);
      return listAllLLMs().map(model => {
        const memory = computeMemoryRequirements(model).memoryGB;
        return { name: model.name, filename: model.filename, bytes: model.filesizeBytes + model.mmprojBytes,
          memory, memoryText: downloadSize(memory * 1e9, english), moe: model.isMoE };
      });
    }, await servedDepsVersion(url));
    await page.locator('.bz-row').first().waitFor();
    const rows = await page.locator('.bz-row').evaluateAll(rows => rows.map(row => ({ filename: row.dataset.filename, label: row.getAttribute('aria-label'),
      stats: [...row.querySelectorAll('.bz-stat')].map(stat => [stat.querySelector('.bz-eyebrow').textContent.trim(), stat.querySelector('.bz-metric').textContent.trim()]) })));
    assert.ok(rows.length > 100, `every model is listed (${rows.length})`);
    let moe = 0;
    for (const row of rows) {
      const model = expected.find(entry => entry.filename === row.filename);
      assert.ok(model, `a catalog model: ${row.label}`);
      const stats = Object.fromEntries(row.stats);
      assert.equal(stats.Memory, model.memoryText, `${model.name}: the fit estimate`);
      assert.ok(model.memory * 1e9 >= model.bytes, `${model.name}: ${stats.Memory} for a ${stats.Disk} download`);
      assert.ok(row.label.startsWith(`${model.name}. `) && row.label.includes(`. Memory ${model.memoryText}. `), `${model.name}: the row says it to a screen reader`);
      assert.equal('VRAM' in stats, false, 'the whole model is not called VRAM');
      if (model.moe) { moe++; assert.match(stats.Active, /^[\d.]+ B$/, `${model.name}: its active part beside it`); }
    }
    assert.ok(moe > 0, 'a MoE is among them');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
