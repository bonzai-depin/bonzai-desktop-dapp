import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { agentScreenMessages } from '../src/i18n/screen-agents.js';

// The Smart Agents creator is read in the owner's language, every control says what it does, and one button leads.
// AGENTS.md: concise labels and reusable controls; a raw error is shown only where it is asked for (a tip), never as
// the panel's sentence; one primary action per context; sections a section's distance apart (DESIGN.md, 32px).
// Walked in French so that no English left in the panels can pass for the catalog.
// The app's own servers are stopped here, as with BonzAI closed: these calls of the view are refused, and any other
// fails the test (test/helpers/local-servers.mjs).
const STOPPED = { stopped: ['/socket.io/'] };
const url = process.env.BONZAI_UI_URL;
const fr = agentScreenMessages.fr.agentScreen;

// The buttons drawn filled where an agent is made: the models' requirement card, the creator's two panels and the
// launch step. One per state, the next usable action (review 31): Download while the models are missing, then
// Generate, then Retry completion when the save failed, then Start roleplay once the agent is saved. The launch step's
// wallet states are counted where it is mounted with a wallet's props (agent-launch-step).
const filled = (page) => page.evaluate(() => [...document.querySelectorAll('.is-agent-management :is(.agent-creation-requirements, .custom-companion-form) .bz-btn')]
  .filter((button) => button.matches('.bz-btn--agent-cta, .bz-btn--primary'))
  .map((button) => [...button.childNodes].filter((node) => !node.classList?.contains('material-symbols-outlined')).map((node) => node.textContent).join('').trim()));

test('the creator speaks the owner\'s language, tips every control, leads with one button and keeps raw errors in a tip', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    // The models are missing until the test says they are there: no language model file, no portrait pipeline.
    let modelsReady = false;
    await page.route('**/pipelines/plan', (route) => route.fulfill({ json: modelsReady ? { ok: true, repos: [], required_files: [] } : {
      ok: false, repos: [{ repo: 'Tongyi-MAI/Z-Image-Turbo', missing: 1, ok: false }], required_files: [{ name: 'z-image-turbo-Q4_K_M.gguf', ok: false, exists: false }],
    } }));
    await page.route('**/downloads/list', (route) => route.fulfill({ json: { pipelines: [] } }));
    await page.addInitScript(() => {
      localStorage.setItem('bonzai.onboarding.v4.completed', 'true');
      localStorage.setItem('bonzai.locale', 'fr');
      window.modelsReady = false;
      const stored = new Map();
      window.electronAPI = {
        checkModel: async () => window.modelsReady, getActiveDownloads: async () => [], onDownloadProgress: () => () => {},
        downloadModel: async () => true,
        store: { get: async (key, fallback) => (stored.has(key) ? stored.get(key) : fallback), set: async (key, value) => { stored.set(key, value); return true; } },
      };
    });
    await page.goto(url);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('bonzai:set-mode', { detail: 'agent' })));
    await page.locator('.is-agent-management').waitFor();

    // No model runs here: the identity waits to be released, and the portrait is a bundled picture.
    await page.evaluate(async () => {
      const compiled = await fetch('/src/components/skills/RoleplayChat.vue').then((response) => response.text());
      const { roleplayCompanion } = await import(compiled.match(/from ["']([^"']*\/skills\/flagship\.js[^"']*)["']/)[1]);
      roleplayCompanion.execution.generateCompanionProgressive = async ({ onProgress }) => {
        onProgress?.({ phase: 'identity', message: 'Writing identity', companion: { id: window.next.id, name: window.next.name } });
        await new Promise((resolve) => { window.release = resolve; });
        return { ...window.next };
      };
      window.electronAPI.inferenceRequest = async () => ({ ok: true, result: { image: '/src/assets/companions/mai.webp' } });
    });

    // The models missing, their Download is the one button that leads: Generate cannot run yet.
    const card = page.locator('.is-agent-management .agent-creation-requirements .bz-download-requirement');
    await card.waitFor();
    const download = await page.evaluate(() => document.querySelector('[data-v-app]').__vue_app__.config.globalProperties.$t('common.download'));
    assert.deepEqual(await filled(page), [download]);
    assert.match(await page.locator('.is-agent-management .agent-generate').getAttribute('class'), /\bbz-btn--secondary\b/);

    // Downloaded, the owner comes back to the creator.
    modelsReady = true;
    await page.evaluate(() => { window.modelsReady = true; });
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('bonzai:set-mode', { detail: 'chat' })));
    await page.locator('.is-agent-management').waitFor({ state: 'detached' });
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('bonzai:set-mode', { detail: 'agent' })));
    await page.locator('.is-agent-management').waitFor();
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

    const creator = page.locator('.is-agent-management .custom-companion-form');
    const prompt = creator.getByRole('textbox', { name: fr.describeName, exact: true });
    const gender = creator.getByRole('combobox', { name: fr.gender, exact: true });
    const personality = creator.getByRole('combobox', { name: fr.personality, exact: true });
    const generate = creator.getByRole('button', { name: fr.generate, exact: true });

    // Its words are the catalog's, in French.
    assert.equal(await creator.locator('.agent-creation-heading h2').textContent(), fr.purposeTitle);
    assert.equal(await prompt.getAttribute('placeholder'), fr.describePlaceholder);
    assert.deepEqual(await gender.locator('option').allTextContents(), [fr.genderFemale, fr.genderMale]);
    assert.deepEqual(await personality.locator('option').allTextContents(),
      [fr.styleOpenness, fr.styleConscientiousness, fr.styleExtraversion, fr.styleAgreeableness, fr.styleNeuroticism]);

    // Each control says what it does.
    assert.equal(await prompt.evaluate((element) => element.__bzTip), fr.describeTip);
    assert.equal(await gender.evaluate((element) => element.__bzTip), fr.genderTip);
    assert.equal(await personality.evaluate((element) => element.__bzTip), fr.personalityTip);
    assert.equal(await generate.evaluate((element) => element.__bzTip), fr.generateTip);

    // The three panels stand a section's distance apart, side by side.
    const gaps = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.cssText = 'position:absolute;margin-left:var(--bz-space-6)';
      document.body.append(probe);
      const section = parseFloat(getComputedStyle(probe).marginLeft);
      probe.remove();
      const [editor, preview, launch] = ['.companion-creation-editor', '.custom-companion-preview', '.agent-launch-section']
        .map((selector) => document.querySelector(`.is-agent-management ${selector}`).getBoundingClientRect());
      return { section, between: [preview.left - editor.right, launch.left - preview.right], tops: [editor.top, preview.top, launch.top] };
    });
    assert.deepEqual(gaps.between.map(Math.round), [gaps.section, gaps.section], 'the panels are a section apart');
    assert.equal(new Set(gaps.tops.map(Math.round)).size, 1, 'the panels start together');

    // Three equal panels, the identity controls side by side; narrower than three panels need, each takes a row.
    const layout = () => page.evaluate(() => {
      const root = document.querySelector('.is-agent-management');
      const row = root.querySelector('.agent-creation-layout').getBoundingClientRect().width;
      const panels = ['.companion-creation-editor', '.custom-companion-preview', '.agent-launch-section'].map((selector) => root.querySelector(selector).getBoundingClientRect());
      const controls = [...root.querySelectorAll('.agent-identity-control')].map((element) => element.getBoundingClientRect());
      return { view: root.getBoundingClientRect().width, row, widths: panels.map((box) => Math.round(box.width)), tops: panels.map((box) => Math.round(box.top)), controlTops: controls.map((box) => Math.round(box.top)) };
    });
    const wide = await layout();
    assert.equal(new Set(wide.widths).size, 1, `the panels are equal: ${wide.widths}`);
    assert.equal(new Set(wide.controlTops).size, 1, 'gender and personality side by side');
    await page.setViewportSize({ width: 900, height: 1000 });
    const narrow = await layout();
    assert.ok(narrow.view < 900, `the view is narrower than three panels need (${narrow.view})`);
    assert.deepEqual(narrow.widths, narrow.widths.map(() => Math.round(narrow.row)), 'each panel takes the row');
    assert.ok(narrow.tops[0] < narrow.tops[1] && narrow.tops[1] < narrow.tops[2], 'one under the other');
    assert.ok(narrow.controlTops[0] < narrow.controlTops[1], 'gender over personality');
    await page.setViewportSize({ width: 1440, height: 1000 });
    // Its sizes are the scale's: nothing written in pixels but a hairline.
    const styles = readFileSync(new URL('../src/components/AgentCreator.vue', import.meta.url), 'utf8').split('<style scoped>')[1];
    const written = styles.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\b[12]px solid\b|outline-offset: 2px/g, '');
    assert.deepEqual(written.match(/\d*\.?\d+px/g) || [], []);

    // The models there, Generate leads: the form's action, waiting for a description.
    await card.waitFor({ state: 'detached' });
    assert.deepEqual(await filled(page), [fr.generate]);
    assert.ok(await generate.isDisabled());

    // Described, it is the one button that leads, and it can be pressed.
    await prompt.fill('Une directrice de création pour des campagnes de produit');
    assert.deepEqual(await filled(page), [fr.generate]);

    // While it is written, the step it is on is said in French.
    await page.evaluate(() => { window.next = { id: 'agent-robot', name: 'Unité Sept', age: 30, gender: 'female', avatar: 'robot', type: 'robot', isCustom: true, personality: 'exacte' }; });
    await generate.click();
    await creator.locator('.generation-status', { hasText: fr.progressIdentity }).waitFor();
    assert.deepEqual(await filled(page), [fr.generating]);

    // An agent that breaks the rules is not kept: the panel says so in French, and the rule it broke is in a tip, in
    // French too (the rules an import follows, in the same words).
    await page.evaluate(() => window.release());
    const alert = creator.getByRole('alert');
    await alert.waitFor();
    assert.equal((await alert.locator('.bz-notice__body').textContent()).trim(), fr.errorRules);
    assert.doesNotMatch(await alert.textContent(), new RegExp(fr.ruleNotHuman), 'the rule stays in the tip');
    assert.deepEqual(await alert.locator('.bz-notice__body').evaluate((element) => element.__bzTip),
      { name: fr.errorDetail, text: fr.ruleNotHuman });
    assert.deepEqual(await filled(page), [fr.generate], 'nothing was kept: generating again leads');

    // Once an agent is made, Generate steps back: the launch step leads from here.
    await page.evaluate(() => { window.next = { id: 'agent-words', name: 'Ada Mots', age: 34, gender: 'female', isCustom: true, personality: 'précise, chaleureuse', shortBio: 'Transforme les idées en campagnes.', appearance: 'Une femme aux cheveux gris courts' }; });
    await generate.click();
    await creator.locator('.generation-status').waitFor();
    await page.evaluate(() => window.release());
    await creator.locator('.agent-preview-state', { hasText: fr.previewSaved }).waitFor();
    assert.equal(await alert.count(), 0, 'a new agent clears what went wrong before');
    assert.deepEqual(await filled(page), [fr.launchRoleplay], 'saved, the agent can be talked to: that leads, not Launch');
    assert.match(await generate.getAttribute('class'), /\bbz-btn--secondary\b/);
    assert.equal(await creator.getByRole('button', { name: fr.regeneratePortrait, exact: true }).evaluate((element) => element.__bzTip), fr.regenerateTip);
    assert.equal(await creator.getByRole('button', { name: fr.reset, exact: true }).evaluate((element) => element.__bzTip), fr.resetTip);
    assert.equal(await creator.locator('.agent-preview-detail summary').first().evaluate((element) => element.__bzTip), fr.appearanceTip);

    // A generated agent that could not be saved: Retry completion is the one button that leads.
    await page.evaluate(() => {
      window.next = { id: 'agent-unsaved', name: 'Ada Disque', age: 34, gender: 'female', isCustom: true, personality: 'précise' };
      window.electronAPI.db = { companions: { replaceRoster: async () => { throw new Error('disk full'); } } };
    });
    await prompt.fill('Une directrice de création pour des campagnes de produit');
    await generate.click();
    await creator.locator('.generation-status').waitFor();
    await page.evaluate(() => window.release());
    const retry = creator.getByRole('button', { name: fr.retryCompletion, exact: true });
    await retry.waitFor();
    assert.deepEqual(await filled(page), [fr.retryCompletion]);
    assert.equal(await creator.locator('.agent-preview-state').textContent(), fr.previewUnsaved, 'made, but not saved: it says so');
    await page.evaluate(() => { delete window.electronAPI.db; });
    await retry.click();
    await creator.locator('.agent-preview-state', { hasText: fr.previewSaved }).waitFor();
    assert.deepEqual(await filled(page), [fr.launchRoleplay]);

    // A roster save that fails (attaching a wallet's slot to the saved agent) is said in French; what the store said
    // is its tip.
    await page.evaluate(async () => {
      const compiled = await fetch('/src/composables/useAgentCreator.js').then((response) => response.text());
      const { companionTokenService } = await import(compiled.match(/from ["']([^"']*companionToken\.service\.js[^"']*)["']/)[1]);
      companionTokenService.getOwnedAgentSlots = async () => [{ tokenId: '7', contractAddress: '0x0000000000000000000000000000000000000007', chainId: 1 }];
      window.electronAPI.db = { companions: { replaceRoster: async () => { throw new Error('disk full'); } } };
      let instance = document.querySelector('.is-agent-management').__vueParentComponent;
      while (instance && !instance.setupState.attachGeneratedAgentSlot) instance = instance.parent;
      await instance.setupState.attachGeneratedAgentSlot('7').catch(() => {});
      delete window.electronAPI.db;
    });
    const saveAlert = page.locator('.is-agent-management .roleplay-roster-alert');
    assert.equal((await saveAlert.locator('.bz-notice__body').textContent()).trim(), fr.rosterSaveFailed);
    const saveTip = await saveAlert.locator('.bz-notice__body').evaluate((element) => element.__bzTip);
    assert.equal(saveTip.name, fr.errorDetail);
    assert.match(saveTip.text, /disk full/);
    assert.doesNotMatch(await saveAlert.textContent(), /disk full/, 'the store\'s words stay in the tip');

    assert.deepEqual(errors, [], 'the walk raises no page error');
  } finally {
    await browser.close();
  }
});
