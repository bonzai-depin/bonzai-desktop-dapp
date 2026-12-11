import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

// The whole Create flow, in the app's shell, as a person walks it: describe the agent, watch its preview while it is
// written and painted, reach the next step with it saved, and open it in Roleplay. Roleplay's own companion setup shares
// the creator's panels and state, so it is walked here too.
//
// This test guards moving the creator's panels out of RoleplayChat: it must pass, unchanged, before and after. It
// touches only what that move keeps: the page's roles, labels and classes, and the creator's state by name.
// The app's own servers are stopped here, as with BonzAI closed: these calls of the view are refused, and any other
// fails the test (test/helpers/local-servers.mjs).
const STOPPED = { stopped: ['/downloads/list', '/pipelines/plan', '/socket.io/'] };
const url = process.env.BONZAI_UI_URL;

// The creator, wherever it lives: the component that owns `generateCustomCompanion` above the given element.
const creatorState = (selector) => {
  let instance = document.querySelector(selector)?.__vueParentComponent;
  while (instance && !instance.setupState?.generateCustomCompanion) instance = instance.parent;
  return instance?.setupState;
};

test('an agent is described, previewed while it is made, saved, launched into Roleplay, and Roleplay can make its own', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('bonzai.onboarding.v4.completed', 'true');
      localStorage.setItem('bonzai.locale', 'en');
    });
    await page.goto(url);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('bonzai:set-mode', { detail: 'agent' })));
    await page.locator('.is-agent-management').waitFor();

    // No model runs here: identity and portrait are stubbed where they are made, and each waits to be released.
    await page.evaluate(async () => {
      const compiled = await fetch('/src/components/skills/RoleplayChat.vue').then((response) => response.text());
      const { roleplayCompanion } = await import(compiled.match(/from ["']([^"']*\/skills\/flagship\.js[^"']*)["']/)[1]);
      window.identityRuns = 0;
      window.portraitRuns = 0;
      roleplayCompanion.execution.generateCompanionProgressive = async ({ onProgress, description }) => {
        const run = ++window.identityRuns;
        const companion = run === 1
          ? { id: 'test-create-flow', name: 'Ada Flow', age: 34, gender: 'female', appearance: 'Adult woman with short grey hair', personality: 'Precise and warm', isCustom: true }
          : { id: 'test-roleplay-setup', name: 'Rowan Setup', age: 41, gender: 'male', appearance: 'Adult man with a beard', personality: 'Calm', isCustom: true };
        window.lastPrompt = description;
        onProgress?.({ phase: 'identity', message: 'Writing identity', companion: { id: companion.id, name: companion.name, age: companion.age } });
        if (run === 1) await new Promise((resolve) => { window.finishIdentity = resolve; });
        return companion;
      };
      window.electronAPI ||= {};
      window.electronAPI.inferenceRequest = async () => {
        const run = ++window.portraitRuns;
        if (run === 1) await new Promise((resolve) => { window.finishPortrait = resolve; });
        return { ok: true, result: { image: '/src/assets/companions/mai.webp' } };
      };
    });
    const ready = (selector) => page.evaluate((selector) => {
      const state = (() => {
        let instance = document.querySelector(selector)?.__vueParentComponent;
        while (instance && !instance.setupState?.generateCustomCompanion) instance = instance.parent;
        return instance?.setupState;
      })();
      if (!state?.companionsLoaded) return false;
      state.modelAvailability.llm_nemomix_12b_heretic = true;
      state.modelAvailability.image_quality = true;
      state.modelAvailabilityChecked = true;
      return true;
    }, selector);
    await page.waitForFunction(creatorState, '.is-agent-management');
    await page.waitForFunction(() => {
      let instance = document.querySelector('.is-agent-management')?.__vueParentComponent;
      while (instance && !instance.setupState?.generateCustomCompanion) instance = instance.parent;
      return instance?.setupState?.companionsLoaded;
    });
    assert.ok(await ready('.is-agent-management'), 'the creator has loaded its roster');

    // 01: the purpose.
    const creator = page.locator('.is-agent-management');
    await creator.getByLabel('Describe your smart agent').fill('A creative director who turns product ideas into campaigns');
    // Its name ends in Generate; today its icon's ligature is read before it, which the creator's sweep will hide.
    const generate = creator.getByRole('button', { name: /\bGenerate$/ });
    await generate.click();

    // 02: the preview says what is happening while the agent is written, then while it is painted.
    const preview = creator.locator('.custom-companion-preview');
    await page.waitForFunction(() => typeof window.finishIdentity === 'function');
    assert.equal(await page.evaluate(() => window.lastPrompt), 'A creative director who turns product ideas into campaigns', 'the purpose is what the agent is written from');
    await preview.locator('.agent-preview-state', { hasText: 'Generating' }).waitFor();
    assert.ok(await creator.getByRole('button', { name: /Generating/ }).isDisabled(), 'a second generation cannot start while one runs');
    await page.evaluate(() => window.finishIdentity());
    await page.waitForFunction(() => typeof window.finishPortrait === 'function');
    await preview.getByText(/Generating portrait/).first().waitFor();
    await page.evaluate(() => window.finishPortrait());
    await preview.locator('.agent-preview-state', { hasText: 'Saved on this device' }).waitFor();
    await preview.getByText('Ada Flow', { exact: false }).first().waitFor();

    // 03: the next step offers the saved agent to Roleplay.
    const launch = creator.locator('.agent-launch-section');
    await launch.getByRole('heading', { name: 'Use your agent' }).waitFor();
    const roleplay = launch.getByRole('button', { name: 'Start roleplay', exact: true });
    // A click waits for it to be on: it is once the agent is saved.
    await roleplay.click();

    // Roleplay opens with the new agent as the companion.
    await page.locator('.roleplay-audience').waitFor();
    const opened = await page.locator('.roleplay-audience').evaluate((element) => {
      let instance = element.__vueParentComponent;
      while (instance && !instance.setupState?.selectedScenario) instance = instance.parent;
      return instance.setupState.selectedCompanion?.id;
    });
    assert.equal(opened, 'test-create-flow', 'the agent opens in Roleplay as the companion');

    // Roleplay's own companion setup: the same panels, the same state, its own labels.
    await page.getByRole('button', { name: 'Create companion', exact: true }).click();
    await page.waitForFunction(creatorState, '.roleplay-audience');
    assert.ok(await ready('.roleplay-audience'), 'Roleplay has its roster');
    await page.getByLabel('Describe your companion').fill('A calm guide for evening walks');
    await page.getByRole('button', { name: /\bGenerate$/ }).click();
    await page.getByText('Rowan Setup', { exact: false }).first().waitFor();
    await page.waitForFunction(() => window.identityRuns === 2 && window.portraitRuns === 2);
    assert.equal(await page.evaluate(() => window.lastPrompt), 'A calm guide for evening walks');

    assert.deepEqual(errors, [], 'the flow raises no page error');
  } finally {
    await browser.close();
  }
});
