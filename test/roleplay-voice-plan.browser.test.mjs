import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
// The app's own servers are stopped here, as with BonzAI closed: these calls of the view are refused, and any other
// fails the test (test/helpers/local-servers.mjs).
const STOPPED = { stopped: ['/socket.io/'] };
const url = process.env.BONZAI_UI_URL;

// A companion whose voice sample is stored is restored from it through the cloning model alone
// (/audio/quality/persona plans audio_quality_clone then). Its voice must count as ready once that model is on
// the device, and must not send the owner to download the voice-design models it will never use.
test('a companion with a stored voice is ready on the cloning model alone', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(12000);
    const planned = [];
    const onDevice = new Set(['audio_quality_clone']);
    await page.goto(new URL('/src/assets/tokens.css', url).href);
    await page.setContent('<link rel="stylesheet" href="/src/assets/tokens.css"><div id="fixture"></div>');
    await page.route('**/pipelines/plan', async (route) => {
      const { pipeline } = JSON.parse(route.request().postData() || '{}');
      planned.push(pipeline);
      await route.fulfill({ json: { ok: onDevice.has(pipeline), pipeline } });
    });
    await page.evaluate(async (servedDeps) => {
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const source = await (await fetch('/src/stores/web3.store.js')).text();
      const { createPinia } = await import(source.match(/from ["']([^"']*pinia[^"']*)["']/)[1]);
      const { default: Roleplay } = await import('/src/components/skills/RoleplayChat.vue');
      const { roleplayCompanion } = await import('/src/skills/flagship.js');
      const { createI18nPlugin } = await import('/src/i18n/index.js');
      createApp({ render: () => h(Roleplay, { skill: roleplayCompanion }) }).use(createPinia()).use(createI18nPlugin()).mount('#fixture');
    }, await servedDepsVersion(url));
    const state = () => page.evaluate(() => {
      const s = document.querySelector('.roleplay-chat').__vueParentComponent.setupState;
      return { checked: s.modelAvailabilityChecked, voice: s.modelAvailability.audio_quality };
    });
    await page.waitForFunction(() => document.querySelector('.roleplay-chat')?.__vueParentComponent.setupState.modelAvailabilityChecked === true);
    // No companion chosen yet: its voice would be designed, so the design plan is asked and is missing.
    assert.ok(planned.includes('audio_quality_persona'), planned.join());
    assert.equal((await state()).voice, false);

    planned.length = 0;
    await page.evaluate(() => {
      const s = document.querySelector('.roleplay-chat').__vueParentComponent.setupState;
      s.selectedCompanion = { id: 'with-voice', name: 'Ada', voiceSample: 'data:audio/wav;base64,AAAA' };
    });
    await page.waitForFunction(() => document.querySelector('.roleplay-chat').__vueParentComponent.setupState.modelAvailability.audio_quality === true);
    assert.deepEqual(planned, ['audio_quality_clone']);

    // A companion without a stored voice goes back to needing the design models.
    planned.length = 0;
    await page.evaluate(() => {
      const s = document.querySelector('.roleplay-chat').__vueParentComponent.setupState;
      s.selectedCompanion = { id: 'no-voice', name: 'Ben' };
    });
    await page.waitForFunction(() => document.querySelector('.roleplay-chat').__vueParentComponent.setupState.modelAvailability.audio_quality === false);
    assert.deepEqual(planned, ['audio_quality_persona']);
  } finally { await browser.close(); }
});
