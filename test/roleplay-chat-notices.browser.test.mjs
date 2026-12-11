import test from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { roleplayChatMessages } from '../src/i18n/roleplay-chat.js';
import { agentScreenMessages } from '../src/i18n/screen-agents.js';
import { roleplayStudioMessages } from '../src/i18n/roleplay-studio.js';
import { workflowFailureMessages } from '../src/i18n/workflow-failures.js';
import { roleplayPanelMessages } from '../src/i18n/roleplay-panels.js';
import { roleplayScenarioMessages, builtInScenarioIds } from '../src/i18n/roleplay-scenarios.js';
import { messages } from '../src/i18n/messages.js';
import { shellScreenMessages } from '../src/i18n/screen-shell.js';
import { rcDownloadMessages } from '../src/i18n/rc-downloads.js';
import { routeModuleStub } from './helpers/module-stub.mjs';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import { waitForFonts } from './helpers/fonts-loaded.mjs';

// What a companion's card, its Moltbook connection and the owner's role profile could not do is said in the view, in
// the owner's language, never in a native alert: the catalog's sentence, and what the wallet, network, voice service
// or store said in its tip, so the owner can act on it without reading a stack trace. The only native dialogs left
// are the two questions that wait for the owner's answer, and they are in the owner's language too.
// The app's own servers are stopped here, as with BonzAI closed: these calls of the view are refused, and any other
// fails the test (test/helpers/local-servers.mjs).
const STOPPED = { stopped: ['/socket.io/'] };
const url = process.env.BONZAI_UI_URL;
const [en, fr] = ['en', 'fr'].map((locale) => roleplayChatMessages[locale].roleplayChat);
const rules = (locale) => {
  const lines = agentScreenMessages[locale].agentScreen;
  return ['ruleNotCompanion', 'ruleNotHuman', 'ruleAgeRange', 'ruleMinorWords', 'ruleMinorAge'].map((key) => lines[key].replace('{min}', '21').replace('{max}', '60'));
};
const fill = (line, values) => Object.entries(values).reduce((text, [key, value]) => text.replaceAll(`{${key}}`, value), line);
// A custom companion minted on Ethereum whose token issuance was sent and not yet read back.
const mira = {
  id: 'mira-sol', name: 'Mira Sol', firstName: 'Mira', familyName: 'Sol', age: 30, gender: 'female', isCustom: true,
  description: 'A cartographer who maps forgotten coastlines.', personality: 'Curious, patient', assignedWorkflowIds: [],
  tokenId: '7', contractAddress: '0x0000000000000000000000000000000000000abc', chainId: 1, network: 'ethereum',
  txHash: `0x${'2'.repeat(64)}`, launchStatus: 'pending',
};
const studio = roleplayStudioMessages.fr.roleplayStudio;
const declined = workflowFailureMessages.fr.workflowFailure.walletDeclined;
// Mira's roster, the view mounted as the app mounts it, with the device's store and the chain's answers stood in for.
async function mountRoster(page, { companion = mira, saved = {} } = {}) {
  // The wallet the view sees, stood in for as the companion rules test does: no wallet until a test connects one.
  const deps = await servedDepsVersion(url);
  await routeModuleStub(page, 'src/composables/useBonzaiWeb3.js', `import { ref } from '/node_modules/.vite/deps/vue.js?v=${deps}';
const isConnected = ref(false);
globalThis.__wallet = { isConnected };
export const useBonzaiWeb3 = () => ({ hasAccess: ref(true), isConnected, walletAddress: ref(null), connect: async () => {}, highestLevel: ref(4) });`);
  await page.goto(new URL('/src/assets/tokens.css', url).href);
  await page.setContent('<link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/notices.css"><div id="test"></div>');
  await page.evaluate(async ({ companion, saved }) => {
    localStorage.clear();
    // The device's store, holding the roster and what else the test gives. It can refuse the role profile, as a full
    // disk would.
    window.saved = { roleplayCompanions: [companion], ...saved };
    window.electronAPI = {
      checkModel: async () => true,
      store: {
        get: async (key, fallback) => key in window.saved ? structuredClone(window.saved[key]) : fallback,
        set: async (key, value) => {
          if (key === 'roleplayUserProfile' && window.failProfile) throw new Error('QuotaExceededError: the disk is full');
          window.saved[key] = structuredClone(value);
        },
      },
    };
    // Every module at the URL the view imports it from, so a hot update cannot split the view's copy from this one.
    const compiled = await (await fetch('/src/components/skills/RoleplayChat.vue')).text();
    const from = (path) => compiled.match(new RegExp(`from ["']([^"']*${path}[^"']*)["']`))[1];
    const { createApp, h } = await import(from('/vue\\.js'));
    window.vueUrl = from('/vue\\.js');
    const storeSource = await (await fetch('/src/stores/web3.store.js')).text();
    const { createPinia } = await import(storeSource.match(/from ["']([^"']*pinia[^"']*)["']/)[1]);
    const { default: Roleplay } = await import('/src/components/skills/RoleplayChat.vue');
    const { roleplayCompanion } = await import(from('/skills/flagship\\.js'));
    const { createI18nPlugin, i18n } = await import(from('/i18n/index\\.js'));
    const { companionService } = await import(from('/services/companion\\.service\\.js'));
    const { web3Service } = await import(from('/services/web3\\.service\\.js'));
    const { moltbookService } = await import(from('/services/moltbook\\.service\\.js'));
    const { vTip } = await import('/src/services/guide/tooltip.js');
    // The chain verifies Mira's slot: no RPC runs here.
    const launch = await (await fetch('/src/composables/useAgentLaunch.js')).text();
    const { companionTokenService } = await import(launch.match(/from ["']([^"']*\/services\/companionToken\.service\.js[^"']*)["']/)[1]);
    companionTokenService.verifyMint = async () => ({ owner: '0x0000000000000000000000000000000000000def', ready: true, tokenAddress: null });
    i18n.setLocale('en');
    window.setLocale = (locale) => i18n.setLocale(locale);
    window.services = { companionService, moltbookService, web3Service, storeCredentials: moltbookService.storeCredentials };
    createApp({ render: () => h(Roleplay, { skill: roleplayCompanion, ref: (vm) => { if (vm) window.chat = vm.$; } }) })
      .use(createPinia()).use(createI18nPlugin()).directive('tip', vTip).mount('#test');
  }, { companion, saved });
  // The icon font, as the app has it: an icon drawn before it is its ligature word ("female" before her name).
  await waitForFonts(page);
}
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type' };

test('a companion card, its Moltbook connection and the role profile say what failed in the owner\'s language, with what the system said in the tip', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    page.setDefaultTimeout(10000);
    const dialogs = [];
    page.on('dialog', (dialog) => { dialogs.push(dialog.message()); dialog.dismiss(); });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/pipelines/plan', (route) => route.fulfill({ json: { ok: false } }));
    await page.route('**/pipelines/prefetch', (route) => route.fulfill({ json: { ok: true } }));
    // The voice service answers, and refuses.
    await page.route('**/audio/quality/persona', (route) => route.fulfill(route.request().method() === 'OPTIONS'
      ? { status: 204, headers: cors } : { status: 500, headers: cors, body: 'busy' }));
    await mountRoster(page);
    // The roster holds the built-in companions too, shuffled: bring Mira's card forward.
    const selector = page.getByRole('region', { name: 'Companion selector' });
    await selector.getByRole('button', { name: 'Mira Sol', exact: true }).first().click();
    const card = page.locator('.companion-card').filter({ hasText: 'Mira' });
    await card.waitFor();
    const notice = card.locator('.roleplay-card-notice');
    const body = (where) => where.locator('.bz-notice__body');
    const tipOf = (locator) => locator.evaluate((element) => element.__bzTip);
    const said = async (where, text) => { await where.filter({ hasText: text }).waitFor(); return (await body(where).textContent()).trim(); };

    // Without a wallet, Deploy Universal Profile is off and says why: there is nothing to fail.
    const deploy = card.getByRole('button', { name: en.deployUp, exact: true });
    assert.equal(await deploy.isDisabled(), true);
    assert.equal(await tipOf(deploy), en.upWalletFirst);
    // The minted badge names the explorer it opens.
    assert.equal((await tipOf(card.locator('.skill-fullwidth').filter({ hasText: '#7' }))).name, fill(en.viewOn, { explorer: 'Etherscan' }));

    // The issuance check: one that cannot run, one whose receipt cannot be verified, and one that reverted. Each says
    // so in the card, as an alert, with what the network said in the tip.
    const check = card.getByRole('button', { name: 'Check issuance', exact: true });
    await page.evaluate(() => { window.services.companionService.getLaunchResult = async () => { throw new Error('RPC timeout after 30s'); }; });
    await check.click();
    assert.equal(await said(notice, en.launchCheckFailed), en.launchCheckFailed);
    assert.equal(await notice.getAttribute('role'), 'alert');
    assert.deepEqual(await tipOf(body(notice)), { name: 'Details', text: 'RPC timeout after 30s' });
    await page.evaluate(() => { window.services.companionService.getLaunchResult = async () => ({ success: false, pending: true, error: 'The transaction confirmed, but its launch details could not be verified.' }); });
    await check.click();
    assert.equal(await said(notice, en.launchUnverified), en.launchUnverified);
    await page.evaluate(() => { window.services.companionService.getLaunchResult = async () => ({ success: false, reverted: true, error: 'The launch transaction reverted. No social token was issued.' }); });
    await check.click();
    assert.equal(await said(notice, en.launchReverted), en.launchReverted);
    assert.equal((await tipOf(body(notice))).text, 'The launch transaction reverted. No social token was issued.');
    await card.getByText(en.walletUnavailable).waitFor();
    assert.equal(await check.count(), 0, 'a reverted issuance is not checked again');

    // A voice the voice service could not make: the companion is named, the service's answer is in the tip.
    await card.getByRole('button', { name: en.voice, exact: true }).click();
    assert.equal(await said(notice, 'voice could not be made'), fill(en.voiceFailed, { name: 'Mira Sol' }));
    assert.match((await tipOf(body(notice))).text, /Voice generation failed: Internal Server Error/);
    // In French, the same notice says it in French; the service's words stay in the tip.
    await page.evaluate(() => window.setLocale('fr'));
    assert.equal(await said(notice, 'La voix de Mira Sol'), fill(fr.voiceFailed, { name: 'Mira Sol' }));
    assert.equal(await card.getByRole('button', { name: fr.voice, exact: true }).count(), 1);
    assert.equal(await card.getByRole('button', { name: fr.deployUp, exact: true }).count(), 1);
    assert.equal((await tipOf(card.locator('.skill-fullwidth').filter({ hasText: '#7' }))).name, fill(fr.viewOn, { explorer: 'Etherscan' }));
    await notice.getByRole('button').click();
    await notice.waitFor({ state: 'detached' });
    await page.evaluate(() => window.setLocale('en'));

    // The role profile: a save the store refused says so, keeps the edit, and clears once a save goes through.
    // Her portrait chose her: the profile and the session's panels are there.
    await selector.getByRole('button', { name: 'Selected', exact: true }).waitFor();
    const motivation = page.getByLabel('Motivation', { exact: true });
    const profileAlert = page.locator('.user-profile-section [role="alert"]');
    await page.evaluate(() => { window.failProfile = true; });
    await motivation.fill('Find the missing letter.');
    await motivation.blur();
    await profileAlert.waitFor();
    assert.equal((await profileAlert.textContent()).trim(), en.profileSaveFailed);
    assert.deepEqual(await tipOf(profileAlert), { name: 'Details', text: 'QuotaExceededError: the disk is full' });
    assert.equal(await motivation.inputValue(), 'Find the missing letter.', 'the edit is still there');
    await page.evaluate(() => { window.failProfile = false; });
    await motivation.focus();
    await motivation.blur();
    await profileAlert.waitFor({ state: 'detached' });

    // Moltbook: Connect is off until a key is pasted, a key the store refused says so, and a saved one connects.
    await page.locator('.roleplay-audience').getByRole('button', { name: 'Social Networks' }).click();
    const moltbook = page.locator('.roleplay-moltbook-connection');
    await moltbook.locator('summary').click();
    assert.equal((await moltbook.locator('summary').textContent()).trim(), fill(en.moltbook, { state: en.moltbookByKey }));
    const connect = moltbook.getByRole('button', { name: en.moltbookConnect, exact: true });
    assert.equal(await connect.isDisabled(), true);
    assert.equal(await tipOf(connect), en.moltbookKeyFirst);
    await moltbook.getByLabel(en.moltbookKey).fill('moltbook_test_key');
    assert.equal(await tipOf(connect), fill(en.moltbookConnectTip, { name: 'Mira Sol' }));
    await page.evaluate(() => { window.services.moltbookService.storeCredentials = async () => { throw new Error('The vault is locked.'); }; });
    await connect.click();
    const moltbookAlert = moltbook.locator('.roleplay-card-notice');
    assert.equal(await said(moltbookAlert, en.moltbookSaveFailed), en.moltbookSaveFailed);
    assert.equal((await tipOf(body(moltbookAlert))).text, 'The vault is locked.');
    await page.evaluate(() => { window.services.moltbookService.storeCredentials = window.services.storeCredentials; });
    await connect.click();
    const disconnect = moltbook.getByRole('button', { name: en.moltbookDisconnect, exact: true });
    await disconnect.waitFor();
    assert.equal(await moltbookAlert.count(), 0, 'a connection that went through clears the failure');
    assert.equal((await moltbook.locator('summary').textContent()).trim(), fill(en.moltbook, { state: en.moltbookConnected }));
    // Disconnecting asks first, in the owner's language; dismissed, the account stays connected.
    await page.evaluate(() => window.setLocale('fr'));
    await moltbook.getByRole('button', { name: fr.moltbookDisconnect, exact: true }).click();
    assert.equal(await moltbook.getByRole('button', { name: fr.moltbookDisconnect, exact: true }).count(), 1);
    assert.equal((await moltbook.locator('summary').textContent()).trim(), fill(fr.moltbook, { state: fr.moltbookConnected }));
    await page.evaluate(() => window.setLocale('en'));

    // A companion the rules do not keep is never chosen. Loading already drops one described as a minor, so the stage
    // is reached through the view's own choice, as a stale roster would reach it: the notice names it and the rule.
    await page.evaluate(() => window.chat.setupState.selectCompanion({ id: 'young-one', name: 'Young One', age: 16, gender: 'female', description: 'A student.' }));
    const removed = page.locator('.companion-selector__stage > .roleplay-card-notice');
    const english = await said(removed, 'Young One was removed');
    const opening = fill(en.companionRemoved, { name: 'Young One', rule: '' });
    assert.ok(english.startsWith(opening), english);
    const rule = rules('en').indexOf(english.slice(opening.length));
    assert.ok(rule >= 0, `the rule it breaks, in the catalog's words: ${english}`);
    await page.evaluate(() => window.setLocale('fr'));
    assert.equal(await said(removed, 'Young One a été retiré'), fill(fr.companionRemoved, { name: 'Young One', rule: rules('fr')[rule] }));
    assert.equal(await page.evaluate(() => window.chat.setupState.selectedCompanion?.id), 'mira-sol', 'the refused companion is not chosen');

    assert.deepEqual(dialogs, [fill(fr.moltbookDisconnectConfirm, { name: 'Mira Sol' })], 'no native alert; the one question asked is in French');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

// The demo conversation, mounted in the owner's language: a scene, three messages and the composer.
// Where the chat sits with the page unscrolled: the conversation's height, the composer's bottom, the latest reply
// (the conversation scrolled to it, as a new reply does) and the window's bottom.
async function roomIn(page) {
  return page.evaluate(() => {
    (document.querySelector('.roleplay-view') || document.scrollingElement).scrollTop = 0;
    const messages = document.querySelector('.chat-messages');
    messages.scrollTop = messages.scrollHeight;
    const box = (element) => element.getBoundingClientRect();
    const conversation = box(document.querySelector('.chat-messages-container'));
    const last = box([...document.querySelectorAll('.chat-message')].pop());
    return { conversation: conversation.height, top: conversation.top, last: { top: last.top, bottom: last.bottom },
      composer: box(document.querySelector('.chat-input')).bottom, stage: box(document.querySelector('.roleplay-stage')).bottom, window: innerHeight,
      // Where the field ends and the send button starts: the field has its own end, the button does not cover it.
      fieldEnd: box(document.querySelector('.roleplay-composer__input')).right, sendStart: box(document.querySelector('.roleplay-composer__side:last-child .bz-btn')).left };
  });
}
// The app's frame as main.js and App.vue draw it at 800 px wide: the compact sidebar, the activity strip, and the
// workspace holding the roleplay page with its gutter and title.
const APP_FRAME = '<div style="display:grid;grid-template-columns:88px minmax(0,1fr);height:100vh;overflow:hidden"><aside></aside><main style="display:flex;flex-direction:column;overflow:hidden;min-width:0"><div style="height:53px;flex:none"></div><div style="position:relative;flex:1;min-height:0;overflow:hidden"><div id="test" style="height:100%"></div></div></main></div>';
const APP_SHEETS = ['fonts/fonts.css', 'tokens.css', 'themes.css', 'page-layout.css', 'buttons.css', 'notices.css', 'fields.css', 'guide.css', 'bulma-compat.css'];
async function mountDemoChat(page, locale, { frame } = {}) {
  await page.goto(new URL('/src/assets/tokens.css?demo=companion-chat', url).href);
  if (frame === 'app') {
    await page.setContent(APP_SHEETS.map((sheet) => `<link rel="stylesheet" href="/src/assets/${sheet}">`).join('') + APP_FRAME);
    await page.evaluate(async (locale) => {
      const compiled = await (await fetch('/src/components/skills/RoleplayChat.vue')).text();
      const from = (path) => compiled.match(new RegExp(`from ["']([^"']*${path}[^"']*)["']`))[1];
      const { createApp, h } = await import(from('/vue\\.js'));
      const storeSource = await (await fetch('/src/stores/web3.store.js')).text();
      const { createPinia } = await import(storeSource.match(/from ["']([^"']*pinia[^"']*)["']/)[1]);
      const { default: RoleplayView } = await import('/src/components/RoleplayView.vue');
      const { createI18nPlugin, i18n } = await import(from('/i18n/index\\.js'));
      const { vTip } = await import('/src/services/guide/tooltip.js');
      i18n.setLocale(locale);
      createApp({ render: () => h(RoleplayView) }).use(createPinia()).use(createI18nPlugin()).directive('tip', vTip).mount('#test');
    }, locale);
    await page.locator('.roleplay-chat').waitFor();
    await page.evaluate(() => { window.chat = document.querySelector('.roleplay-chat').__vueParentComponent; });
    await waitForFonts(page);
    return;
  }
  await page.setContent('<link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><div id="test"></div>');
  await page.evaluate(async (locale) => {
    const compiled = await (await fetch('/src/components/skills/RoleplayChat.vue')).text();
    const from = (path) => compiled.match(new RegExp(`from ["']([^"']*${path}[^"']*)["']`))[1];
    const { createApp, h } = await import(from('/vue\\.js'));
    window.vueUrl = from('/vue\\.js');
    const storeSource = await (await fetch('/src/stores/web3.store.js')).text();
    const { createPinia } = await import(storeSource.match(/from ["']([^"']*pinia[^"']*)["']/)[1]);
    const { default: Roleplay } = await import('/src/components/skills/RoleplayChat.vue');
    const { roleplayCompanion } = await import(from('/skills/flagship\\.js'));
    const { createI18nPlugin, i18n } = await import(from('/i18n/index\\.js'));
    const { vTip } = await import('/src/services/guide/tooltip.js');
    i18n.setLocale(locale);
    createApp({ render: () => h(Roleplay, { skill: roleplayCompanion, ref: (vm) => { if (vm) window.chat = vm.$; } }) })
      .use(createPinia()).use(createI18nPlugin()).directive('tip', vTip).mount('#test');
  }, locale);
  await waitForFonts(page);
}

// An owner who reads French finds every control of the roster, the scenarios, the conversation and the composer
// named in French and told what it does, an icon-only control included: an English label left on it would name it in
// English for whoever cannot see the icon. The headings follow, and a request the owner declined in the wallet says so
// instead of calling it a failure.
test('Roleplay names its controls and headings in the owner\'s language, and a declined wallet request says so', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => dialog.dismiss());
    await page.route('**/pipelines/plan', (route) => route.fulfill({ json: { ok: false } }));
    await page.route('**/pipelines/prefetch', (route) => route.fulfill({ json: { ok: true } }));
    await mountRoster(page);
    const selector = page.getByRole('region', { name: 'Companion selector' });
    await selector.getByRole('button', { name: 'Mira Sol', exact: true }).first().click();
    await selector.getByRole('button', { name: 'Selected', exact: true }).waitFor();
    await page.evaluate(() => window.setLocale('fr'));
    const tipOf = (locator) => locator.evaluate((element) => element.__bzTip);
    const button = (where, name) => where.getByRole('button', { name, exact: true });

    // The roster's own controls, named in French, each with what it does.
    for (const key of ['createCompanion', 'importCompanions', 'exportCompanions']) {
      const control = button(page, fr[key]);
      assert.equal(await control.count(), 1, key);
      assert.equal((await tipOf(control)).text, fr[`${key}Tip`], key);
    }
    assert.equal((await page.locator('.companion-selector__header .bz-eyebrow').textContent()).trim(), fr.castEyebrow);
    assert.equal(await page.getByRole('heading', { name: fr.rosterCompanions }).count(), 1);
    assert.equal(await page.getByRole('heading', { name: fr.chooseScenario }).count(), 1);
    // Mira's card: deleting her is immediate, and the tip says so, and what it keeps.
    const card = page.locator('.companion-card').filter({ hasText: 'Mira' });
    assert.equal((await tipOf(button(card, fr.deleteCompanion))).text, fill(fr.deleteCompanionTip, { name: 'Mira Sol' }));
    assert.equal((await tipOf(button(card, fr.exportCompanion))).text, fill(fr.exportCompanionTip, { name: 'Mira Sol' }));

    // The scenarios: the header's controls, and each scene's export naming the scene.
    for (const key of ['createScenario', 'importScenarios', 'exportScenarios']) {
      assert.equal((await tipOf(button(page, fr[key]))).text, fr[`${key}Tip`], key);
    }
    assert.equal((await page.locator('.stage-selector__nav .bz-eyebrow').textContent()).trim(), fr.stageEyebrow);
    const sceneExport = button(page.getByRole('region', { name: fr.scenarioSelector }), fr.exportScenario).first();
    assert.match((await tipOf(sceneExport)).text, /^Enregistre .+ et son image dans un fichier à importer plus tard\.$/);

    // What the conversation can be augmented with, in French.
    const audience = page.locator('.roleplay-audience');
    for (const label of [studio.away, fr.workflows, studio.social]) assert.equal(await audience.getByRole('button', { name: label }).count(), 1, label);
    assert.equal((await page.locator('.roleplay-settings__heading .bz-eyebrow').textContent()).trim(), fr.experienceEyebrow);
    assert.equal((await page.locator('.roleplay-settings__heading h3').textContent()).trim(), fr.experienceTitle);

    // A wallet that declines the Universal Profile says it was declined, not that the deployment failed. A wallet
    // connected on LUKSO is stood in for: the view's connection, and a writable state on the service the deployment
    // reads its network from, as the basket rewards test gives it.
    await page.evaluate(async () => {
      const { reactive } = await import(window.vueUrl);
      const { web3Service, companionService } = window.services;
      window.walletState = web3Service.state;
      web3Service.state = reactive({ ...web3Service.state, isConnected: true, currentChainId: 42 });
      window.__wallet.isConnected.value = true;
      companionService.deployCompanionUP = async () => { throw Object.assign(new Error('user rejected action'), { code: 'ACTION_REJECTED' }); };
    });
    await button(card, fr.deployUp).click();
    const notice = card.locator('.roleplay-card-notice');
    await notice.waitFor();
    assert.equal((await notice.locator('.bz-notice__body').textContent()).trim(), declined);
    assert.ok(!(await tipOf(notice.locator('.bz-notice__body'))), 'nothing behind a refusal the owner made');
    await page.evaluate(() => { window.services.web3Service.state = window.walletState; window.__wallet.isConnected.value = false; });
    assert.deepEqual(errors, []);

    // The conversation and the composer.
    const chat = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    chat.setDefaultTimeout(10000);
    chat.on('pageerror', (error) => errors.push(error.message));
    await chat.route('**/pipelines/plan', (route) => route.fulfill({ json: { ok: false } }));
    await mountDemoChat(chat, 'fr');
    await chat.locator('.chat-input').waitFor();
    const send = button(chat, fr.send);
    assert.equal(await send.isDisabled(), true);
    assert.equal((await tipOf(send)).text, fr.sendEmpty);
    await chat.locator('input.send').fill('Bonjour');
    assert.ok(!(await tipOf(send)).text, 'a message ready to send needs no reason');
    // While the companion is still replying, a message waits its turn, and the tip says so before it is sent.
    await chat.evaluate(() => { window.chat.setupState.isProcessingMessage = true; });
    await chat.waitForFunction(({ name, text }) => [...document.querySelectorAll('.chat-input button')].find((button) => button.getAttribute('aria-label') === name)?.__bzTip?.text === text, { name: fr.send, text: fr.sendQueued });
    await chat.evaluate(() => { window.chat.setupState.isProcessingMessage = false; });
    assert.equal((await tipOf(button(chat, fr.upload))).text, fr.uploadTip);
    assert.equal(await button(chat, fr.fullscreenOn).count(), 1);
    // A reply with a picture: each of its actions named in French.
    await chat.evaluate(() => window.chat.setupState.chatHistory.push({
      id: 'demo-picture', ts: Date.now(), role: 'assistant', content: 'Voici le croquis.',
      image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    }));
    const picture = chat.locator('.message-image').last();
    await picture.waitFor();
    for (const key of ['newImage', 'downloadImage', 'toVideo', 'deleteImage']) assert.equal(await button(picture, fr[key]).count(), 1, key);
    assert.equal((await tipOf(button(picture, fr.toVideo))).text, fr.toVideoTip);
    assert.ok(await button(chat, fr.deleteText).count() >= 1);
    // A reply still making its voice and picture says, in French, which part is under way and which waits its turn.
    const media = roleplayPanelMessages.fr.mediaProgress;
    await chat.evaluate(() => window.chat.setupState.chatHistory.push({
      id: 'demo-generating', ts: Date.now(), role: 'assistant', content: 'Un instant.', isGenerating: true,
      generatingAudio: true, generatingImage: true, activeMedia: 'audio',
    }));
    const progress = chat.getByRole('region', { name: media.label });
    await progress.waitFor();
    assert.equal((await progress.locator('header strong').textContent()).trim(), media.preparing);
    assert.deepEqual(await progress.locator('li').evaluateAll((items) => items.map((item) => [...item.querySelectorAll('strong, span:not(.material-symbols-outlined)')].map((part) => part.textContent.trim()))),
      [[media.voice, media.inProgress], [media.image, media.waiting]]);
    assert.equal(await progress.getByLabel(media.elapsed).count(), 1);
    assert.equal((await progress.locator('p').textContent()).trim(), media.note);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

// The roster's cards and saved sessions (Roleplay, stage 3, first region). Neither a companion nor a saved session comes
// back once deleted, so deleting asks first and names what goes; the voice sample is a button, so the keyboard plays
// it; and the carousel, the cards and the sessions read in the owner's language, counts included.
test('the roster asks before it deletes a companion or a saved session, plays a voice sample from the keyboard, and reads in French', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => { errors.push(`a native dialog: ${dialog.message()}`); dialog.dismiss(); });
    await page.route('**/pipelines/plan', (route) => route.fulfill({ json: { ok: false } }));
    await page.route('**/pipelines/prefetch', (route) => route.fulfill({ json: { ok: true } }));
    const common = messages.fr.common;
    const plural = (line, count) => line.split('|')[count === 1 ? 0 : 1].trim().replace('{count}', count);
    const voiced = { ...mira, voiceSample: 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=' };
    const session = (id, name, count, updatedAt) => ({
      companion: voiced, scenario: { id, name }, settings: { contentLevel: 'pg13', responseMode: 'text+image+audio' }, updatedAt,
      history: Array.from({ length: count }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content: `line ${index}` })),
    });
    const harbour = 'mira-sol__harbour__romantic__balanced', market = 'mira-sol__market__romantic__balanced';
    const day = Date.UTC(2026, 11, 10, 9, 30);
    await mountRoster(page, { companion: voiced, saved: { roleplaySessions: { [harbour]: session('harbour', 'Harbour at dawn', 3, day), [market]: session('market', 'Night market', 1, day - 86400000) } } });
    await page.evaluate(() => window.setLocale('fr'));

    // The carousel and its arrows, in French, each arrow with what it does.
    const selector = page.getByRole('region', { name: fr.companionSelector });
    assert.equal(await selector.getAttribute('aria-roledescription'), fr.carousel);
    for (const key of ['previousCompanion', 'nextCompanion']) {
      const arrow = selector.getByRole('button', { name: fr[key], exact: true });
      assert.equal(await arrow.count(), 1, key);
      assert.deepEqual(await arrow.evaluate((element) => element.__bzTip), { name: fr[key], text: fr[`${key}Tip`] });
    }
    // The view opens on the first companion of the roster; Mira is chosen from her portrait.
    const portrait = selector.getByRole('button', { name: 'Mira Sol', exact: true });
    await portrait.first().click();
    await selector.getByRole('button', { name: fr.chosen, exact: true }).waitFor();
    assert.equal(await selector.getByText(fr.companionChosen, { exact: true }).count(), 1);

    // Her saved sessions, newest first, each counted in French.
    const cards = page.locator('.saved-session-card');
    await cards.first().waitFor();
    assert.deepEqual(await cards.locator('.skill-chip--info').allTextContents(), [plural(fr.messageCount, 3), plural(fr.messageCount, 1)]);
    // Its content level and what its replies carry, named in French.
    const meta = (await cards.first().locator('.session-meta').textContent()).replace(/\s+/g, ' ').trim();
    assert.ok(meta.startsWith(`${fr.levelPg13} • ${fr.modeText} + ${fr.modeImage} + ${fr.modeAudio}`), meta);
    assert.equal(await cards.first().getByRole('button', { name: fr.resume, exact: true }).count(), 1);

    // The voice sample is a button: focused and pressed with Enter, it plays.
    await page.evaluate(() => { window.played = []; window.chat.setupState.playVoiceSample = (companion) => window.played.push(companion.name); });
    const voice = page.getByRole('button', { name: fr.playVoice, exact: true });
    assert.equal(await voice.count(), 1, 'the voice sample is one button');
    await voice.focus();
    await page.keyboard.press('Enter');
    assert.deepEqual(await page.evaluate(() => window.played), ['Mira Sol']);

    // Deleting a session asks first, naming whose it is. Cancel keeps it; Delete removes it from the device.
    const dialog = page.getByRole('alertdialog');
    const deleteSession = () => cards.first().getByRole('button', { name: fr.deleteSession, exact: true }).click();
    await deleteSession();
    await dialog.waitFor();
    assert.equal(await dialog.locator('.bz-confirm__ask').textContent(), fill(fr.deleteSessionAsk, { name: 'Mira Sol' }));
    await dialog.getByRole('button', { name: common.cancel, exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await cards.count(), 2, 'Cancel keeps the session');
    assert.ok(await page.evaluate((key) => key in window.saved.roleplaySessions, harbour));
    await deleteSession();
    await dialog.getByRole('button', { name: common.delete, exact: true }).click();
    await page.waitForFunction((key) => !(key in window.saved.roleplaySessions), harbour);
    assert.equal(await cards.count(), 1);
    await dialog.waitFor({ state: 'hidden' });

    // Deleting the companion asks too, and says her saved chats stay; they do.
    const card = page.locator('.companion-card', { hasText: 'Mira' });
    await card.getByRole('button', { name: fr.deleteCompanion, exact: true }).click();
    await dialog.waitFor();
    assert.equal(await dialog.locator('.bz-confirm__ask').textContent(), fill(fr.deleteCompanionAsk, { name: 'Mira Sol' }));
    await dialog.getByRole('button', { name: common.delete, exact: true }).click();
    await page.waitForFunction(() => !window.saved.roleplayCompanions.some((companion) => companion.id === 'mira-sol'));
    assert.ok(await page.evaluate((key) => key in window.saved.roleplaySessions, market), 'her saved chat stays');
    await portrait.waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

// The conversation and the composer (Roleplay, stage 3, second region). While a reply is made, what the companion is
// doing is said in the owner's language; what could not be made says so, with what the system said in its tip; and
// every control of the composer, the chat's settings included, reads in French.
test('a reply being made, a medium that failed and the composer read in French, with what the system said in the tip', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => { errors.push(`a native dialog: ${dialog.message()}`); dialog.dismiss(); });
    await page.route('**/pipelines/plan', (route) => route.fulfill({ json: { ok: false } }));
    await page.route('**/pipelines/prefetch', (route) => route.fulfill({ json: { ok: true } }));
    await mountDemoChat(page, 'fr');
    await page.locator('.chat-input').waitFor();
    const common = messages.fr.common;
    const tipOf = (locator) => locator.evaluate((element) => element.__bzTip);
    const name = await page.evaluate(() => window.chat.setupState.selectedCompanion.name);

    // The field, named for the companion, and what it asks while a reply is still being made.
    const field = page.getByRole('textbox', { name: fill(fr.messageLabel, { name }), exact: true });
    assert.equal(await field.getAttribute('placeholder'), fill(fr.placeholder, { name }));
    await page.evaluate(() => { window.chat.setupState.isProcessingMessage = true; });
    await page.waitForFunction((text) => document.querySelector('input.send')?.placeholder === text, fr.placeholderQueued);
    await page.evaluate(() => { window.chat.setupState.isProcessingMessage = false; });

    // What can be made in the chat, each with what it does, and the choice it leaves.
    const tools = page.getByRole('group', { name: fr.createInChat });
    assert.equal((await tools.locator('summary').first().innerText()).includes(fr.create), true);
    await tools.locator('summary').first().click();
    const image = tools.getByRole('button', { name: fr.capImage, exact: true });
    assert.deepEqual(await tipOf(image), { name: fr.capImage, text: fr.capabilityTip });
    assert.equal(await tools.getByRole('button', { name: fr.capVision, exact: true }).count(), 1);
    await image.click();
    const chosen = page.locator('.chat-creation-selection');
    assert.equal((await chosen.locator('span').first().textContent()).trim(), `${fr.create} · ${fr.capImage}`);
    assert.equal(await chosen.getByText(fr.createHint, { exact: true }).count(), 1);
    const cancel = chosen.getByRole('button', { name: common.cancel, exact: true });
    assert.deepEqual(await tipOf(cancel), { name: common.cancel, text: fr.cancelCreationTip });
    await cancel.click();
    await chosen.waitFor({ state: 'detached' });

    // The chat's settings, named rather than shown as their stored ids.
    const level = await page.evaluate(() => window.chat.setupState.settings.contentLevel);
    const chips = (await page.getByRole('group', { name: fr.sessionSettings }).innerText()).replace(/\s+/g, ' ');
    assert.ok(chips.includes(fr[{ pg: 'levelPg', pg13: 'levelPg13', mature: 'levelMature', adult: 'levelAdult' }[level]]), chips);
    assert.ok(chips.includes(fr.modeText) && !/\btext\b|\bpg13\b/.test(chips), chips);

    // A reply being made: what the companion is doing, in French, then a picture that could not be made.
    await page.evaluate(async () => {
      const compiled = await (await fetch('/src/components/skills/RoleplayChat.vue')).text();
      const { roleplayCompanion } = await import(compiled.match(/from ["']([^"']*\/skills\/flagship\.js[^"']*)["']/)[1]);
      roleplayCompanion.execution.executeMessage = async (input, context) => {
        context.updateStatus?.(`${input.session.companion.name} is thinking...`, { key: 'statusThinking', name: input.session.companion.name });
        await new Promise((resolve) => { window.finishReply = resolve; });
        return { success: true, response: { response: 'Bonsoir.', mediaErrors: [{ media: 'image', detail: 'Not enough GPU memory' }] } };
      };
    });
    await field.fill('Bonjour');
    // One filled button: Send. Upload is the composer's second action.
    const filled = await page.locator('.chat-input .bz-btn--agent-cta, .chat-input .bz-btn--primary').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')));
    assert.deepEqual(filled, [fr.send]);
    await field.press('Enter');
    await page.waitForFunction((text) => [...document.querySelectorAll('.typing-status')].some((line) => line.textContent.trim() === text), fill(fr.statusThinking, { name }));
    await page.waitForFunction(() => typeof window.finishReply === 'function');
    await page.evaluate(() => window.finishReply());
    const reply = page.locator('.chat-message.assistant').filter({ hasText: 'Bonsoir.' });
    const notice = reply.locator('.roleplay-media-error');
    await notice.waitFor();
    assert.equal((await notice.textContent()).trim(), fr.imageFailed);
    assert.deepEqual(await tipOf(notice), { name: fr.details, text: 'Not enough GPU memory' });

    // A session saved before holds the sentence itself, and reads the same; a failure stands for the missing words.
    await page.evaluate(() => window.chat.setupState.chatHistory.push({
      id: 'saved-failure', ts: Date.now(), role: 'assistant', content: '',
      mediaErrors: [{ media: 'video', detail: 'MiniMax H3 numerical failure in denoising step 6' }, 'Image could not be generated: CUDA out of memory'],
    }));
    const failed = page.locator('.chat-message.assistant').filter({ has: page.locator('.roleplay-media-error') }).last();
    const notices = failed.locator('.roleplay-media-error');
    await notices.nth(1).waitFor();
    assert.deepEqual((await notices.allTextContents()).map((text) => text.trim()), [fr.videoFailed, fr.imageFailed]);
    assert.deepEqual(await tipOf(notices.nth(0)), { name: fr.details, text: 'MiniMax H3 numerical failure in denoising step 6' });
    assert.deepEqual(await tipOf(notices.nth(1)), { name: fr.details, text: 'CUDA out of memory' });
    assert.equal(await failed.locator('.message-text').count(), 0, 'no empty bubble above a failure');
    // A reply with nothing in it: the pause line, in French.
    await page.evaluate(() => window.chat.setupState.chatHistory.push({ id: 'silent', ts: Date.now(), role: 'assistant', content: '' }));
    await page.getByText(fill(fr.pauses, { name }), { exact: true }).waitFor();
    // A purchase kept in a session saved before companion wallets became revenue-only: its words, link included,
    // read at 4.5:1 or more over the scene, in every theme.
    await page.evaluate(() => window.chat.setupState.chatHistory.push(
      { id: 'bought', ts: Date.now(), role: 'assistant', content: 'Merci.', purchaseApproved: true, purchaseExecuted: true, purchaseType: 'bonzai_token', purchaseTxHash: '0xabc' },
      { id: 'unpaid', ts: Date.now(), role: 'assistant', content: 'Tant pis.', purchaseApproved: true, purchaseError: 'insufficient funds for gas' }));
    const bought = page.locator('.purchase-status-badge.is-executed');
    await bought.waitFor();
    assert.equal((await bought.getByRole('link').textContent()).trim(), fr.viewTransaction);
    assert.equal(await bought.getByRole('link').getAttribute('rel'), 'noopener');
    const unpaid = page.locator('.purchase-status-badge.is-failed [tabindex="0"]');
    assert.equal((await unpaid.textContent()).trim(), fr.purchaseFailed);
    assert.deepEqual(await tipOf(unpaid), { name: fr.details, text: 'insufficient funds for gas' });
    const themes = [...new Set([...fs.readFileSync(new URL('../src/assets/themes.css', import.meta.url), 'utf8').matchAll(/data-theme=["']([a-z0-9-]+)["']/g)].map((m) => m[1]))];
    const low = await page.evaluate((themes) => {
      const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const pixel = (colors) => { context.clearRect(0, 0, 1, 1); for (const color of colors) { context.fillStyle = color; context.fillRect(0, 0, 1, 1); } return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3); };
      const luminance = (rgb) => rgb.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
      // What is behind the words, up to the badge: the scene is a picture behind the conversation, so a badge that lets
      // it through has no contrast to measure, and fails.
      const behind = (element) => {
        const layers = [];
        for (let at = element; at; at = at.parentElement) {
          const bg = getComputedStyle(at).backgroundColor;
          if (!/rgba\(.*, 0\)$|transparent/.test(bg)) { layers.unshift(bg); if (!bg.startsWith('rgba')) return pixel(layers); }
          if (at.matches('.purchase-status-badge')) return null;
        }
        return null;
      };
      const found = [];
      for (const theme of themes) {
        document.documentElement.dataset.theme = theme;
        for (const element of document.querySelectorAll('.purchase-status-badge, .purchase-status-badge > span:not(.material-symbols-outlined), .purchase-status-badge a')) {
          const backdrop = behind(element);
          if (!backdrop) { found.push(`${theme} ${element.textContent.trim()} sits on the scene`); continue; }
          const [a, b] = [luminance(pixel([getComputedStyle(element).color])), luminance(backdrop)].sort((x, y) => y - x);
          if ((a + 0.05) / (b + 0.05) < 4.5) found.push(`${theme} ${element.textContent.trim()} ${((a + 0.05) / (b + 0.05)).toFixed(2)}`);
        }
      }
      delete document.documentElement.dataset.theme;
      return found;
    }, themes);
    assert.ok(themes.length > 20, 'every theme');
    assert.deepEqual(low, [], 'a past purchase reads at 4.5:1 or more');

    // An image waiting to be sent sits in the composer, and the conversation keeps room to be read.
    await page.evaluate(() => { const state = window.chat.setupState; state.uploadedImage = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="140"/>'); state.isAnalyzingImage = true; });
    const waiting = page.locator('.chat-input .uploaded-image-preview');
    await waiting.waitFor();
    assert.equal(await waiting.getByRole('status').evaluate((line) => { const copy = line.cloneNode(true); copy.querySelectorAll('[aria-hidden="true"]').forEach((icon) => icon.remove()); return copy.textContent.trim(); }), fr.analyzingImage);
    // With the page unscrolled, the latest reply and the composer are both in the window: at 1280 by 1000, and at the
    // app's smallest window, 800 by 600 (the app's own frame is checked in the next test).
    for (const [viewport, floor] of [[{ width: 1280, height: 1000 }, 260], [{ width: 800, height: 600 }, 200]]) {
      await page.setViewportSize(viewport);
      const room = await roomIn(page);
      assert.ok(room.conversation >= floor, `the conversation keeps ${floor} px at ${viewport.width}: ${JSON.stringify(room)}`);
      assert.ok(room.composer <= room.stage && room.composer <= room.window, `the composer is in the window at ${viewport.width}: ${JSON.stringify(room)}`);
      assert.ok(room.last.top >= room.top && room.last.bottom <= room.window, `the latest reply is in the window at ${viewport.width}: ${JSON.stringify(room)}`);
      assert.ok(room.sendStart - room.fieldEnd >= 4, `the field ends before the send button at ${viewport.width}: ${JSON.stringify(room)}`);
    }
    // A long conversation scrolls inside its frame; the page does not grow with it.
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.evaluate(() => { const state = window.chat.setupState; state.uploadedImage = null; state.isAnalyzingImage = false;
      for (let line = 0; line < 40; line += 1) state.chatHistory.push({ id: `long-${line}`, ts: Date.now(), role: line % 2 ? 'assistant' : 'user', content: `Réplique ${line}.` }); });
    await page.locator('.chat-message').filter({ hasText: 'Réplique 39.' }).waitFor();
    const long = await page.evaluate(() => ({ stage: document.querySelector('.roleplay-stage').getBoundingClientRect().height, window: innerHeight,
      scrolls: (({ scrollHeight, clientHeight }) => scrollHeight > clientHeight)(document.querySelector('.chat-messages')) }));
    assert.ok(long.scrolls && long.stage <= long.window, `the conversation scrolls inside: ${JSON.stringify(long)}`);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

// The app's smallest window is 800 by 600 (main.js). In the app's own frame, with an image waiting to be sent, the
// owner sees the latest reply and the field they type in without scrolling the page, and the conversation keeps
// 200 px: the roleplay page gives the chat its title's room at this height.
test('at the app’s smallest window the latest reply and the composer share the window, with an image waiting', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/pipelines/plan', (route) => route.fulfill({ json: { ok: false } }));
    await page.route('**/pipelines/prefetch', (route) => route.fulfill({ json: { ok: true } }));
    await mountDemoChat(page, 'fr', { frame: 'app' });
    await page.locator('.chat-input').waitFor();
    await page.evaluate(() => {
      const state = window.chat.setupState;
      for (let line = 0; line < 12; line += 1) state.chatHistory.push({ id: `room-${line}`, ts: Date.now(), role: line % 2 ? 'assistant' : 'user', content: `Réplique ${line}, assez longue pour occuper une ligne entière de la conversation.` });
      state.uploadedImage = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="140"/>');
      state.imageAnalysis = 'Une colline verte sous un ciel clair, avec un sentier qui mène vers une maison de pierre au toit rouge et des arbres.';
    });
    await page.locator('.uploaded-image-preview').waitFor();
    await page.locator('.chat-message').filter({ hasText: 'Réplique 11,' }).waitFor();
    const room = await roomIn(page);
    assert.ok(room.conversation >= 200, `the conversation keeps 200 px: ${JSON.stringify(room)}`);
    assert.ok(room.composer <= room.window, `the composer is in the window: ${JSON.stringify(room)}`);
    assert.ok(room.last.top >= room.top && room.last.bottom <= room.window, `the latest reply is in the window: ${JSON.stringify(room)}`);
    assert.ok(room.sendStart - room.fieldEnd >= 4, `the field ends before the send button: ${JSON.stringify(room)}`);
    // The page's title gives way only to a chat, and only at this height.
    assert.equal(await page.locator('.bz-page-header').isVisible(), false);
    await page.setViewportSize({ width: 1280, height: 1000 });
    assert.equal(await page.locator('.bz-page-header').isVisible(), true);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

// Wallet reads answer in any order. Opening the view, choosing a companion and choosing another each start one; the
// card shows only the latest read for the companion still chosen. An earlier read's balance or failure, for the
// companion chosen before or for this one, never replaces it, and the card says it is reading until the latest answers.
test('a companion’s wallet shows the latest read for the companion chosen, whatever order the reads answer in', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/pipelines/plan', (route) => route.fulfill({ json: { ok: false } }));
    await page.route('**/pipelines/prefetch', (route) => route.fulfill({ json: { ok: true } }));
    const withWallet = { ...mira, agentWallet: '0x1234567890abcdef1234567890abcdef1234abcd' };
    const noor = { ...mira, id: 'noor-vale', name: 'Noor Vale', firstName: 'Noor', familyName: 'Vale', tokenId: '8', agentWallet: '0xabcdefabcdefabcdefabcdefabcdefabcdef5678' };
    await mountRoster(page, { companion: withWallet, saved: { roleplayCompanions: [withWallet, noor] } });
    // The wallet provider, stood in for: each balance read waits until the test answers it.
    const symbol = await page.evaluate(async () => {
      const compiled = await (await fetch('/src/components/skills/RoleplayChat.vue')).text();
      const from = (path) => compiled.match(new RegExp(`from ["']([^"']*${path}[^"']*)["']`))[1];
      const { walletProviderService } = await import(from('/services/walletProvider\\.service\\.js'));
      const { CONFIG, ECONOMY_NETWORK_KEY } = await import(from('/config/web3\\.config\\.js'));
      window.reads = [];
      walletProviderService.getAgentWalletCredentials = async () => null;
      walletProviderService.getAgentWalletBalance = (id) => new Promise((resolve, reject) => window.reads.push({ id, resolve, reject }));
      return CONFIG.networks[ECONOMY_NETWORK_KEY].currency.symbol;
    });
    const selector = page.getByRole('region', { name: en.companionSelector });
    // Choosing a companion starts a read for it; its number in the list is returned.
    const choose = async (name, id) => {
      const before = await page.evaluate(() => window.reads.length);
      await selector.getByRole('button', { name, exact: true }).first().click();
      await page.waitForFunction(({ before, id }) => window.reads.slice(before).some((read) => read.id === id), { before, id });
      return page.evaluate((id) => window.reads.map((read) => read.id).lastIndexOf(id), id);
    };
    const answer = async (index, outcome) => {
      await page.evaluate(({ index, outcome }) => { const read = window.reads[index]; if (outcome.error) read.reject(new Error(outcome.error)); else read.resolve(outcome.value); }, { index, outcome });
      // The view has taken the answer in: a frame after its update.
      await page.evaluate(() => new Promise((resolve) => setTimeout(() => requestAnimationFrame(resolve), 0)));
    };
    const wallet = page.locator('.roleplay-wallet');
    const reading = () => wallet.getByText(en.walletReading, { exact: true }).count();
    const amount = (value) => `${new Intl.NumberFormat('en', { maximumFractionDigits: 6 }).format(value)} ${symbol}`;

    const miraFirst = await choose('Mira Sol', 'mira-sol');
    const noorFirst = await choose('Noor Vale', 'noor-vale');
    const miraAgain = await choose('Mira Sol', 'mira-sol');
    const noorLatest = await choose('Noor Vale', 'noor-vale');
    await wallet.getByRole('heading', { name: fill(en.walletOf, { name: 'Noor Vale' }) }).waitFor();
    assert.equal(await reading(), 1, 'the latest read is out');

    // Noor's earlier read fails first: the card keeps reading, and says nothing failed.
    await answer(noorFirst, { error: 'stale: could not detect network' });
    assert.equal(await reading(), 1, 'an earlier read does not end the reading');
    assert.equal(await wallet.getByRole('alert').count(), 0);
    // The latest read answers: Noor's balance.
    await answer(noorLatest, { value: '2.5' });
    await wallet.locator('.roleplay-wallet__balance').filter({ hasText: symbol }).waitFor();
    assert.equal((await wallet.locator('.roleplay-wallet__balance').textContent()).trim(), amount(2.5));
    // Mira's slow success, then her failure, come after: Noor's balance stays, with no failure.
    await answer(miraFirst, { value: '9' });
    await answer(miraAgain, { error: 'stale: timeout' });
    assert.equal((await wallet.locator('.roleplay-wallet__balance').textContent()).trim(), amount(2.5));
    assert.equal(await wallet.getByRole('alert').count(), 0);
    assert.equal(await reading(), 0);
    assert.equal((await wallet.locator('.roleplay-wallet__address').textContent()).trim(), '0xabcd…5678');

    // Choosing Mira again: the card forgets Noor's balance at once, and shows Mira's when her read answers.
    const miraLatest = await choose('Mira Sol', 'mira-sol');
    assert.equal(await wallet.locator('.roleplay-wallet__balance').count(), 0, 'no balance of Noor under Mira');
    assert.equal(await reading(), 1);
    await answer(miraLatest, { value: '0.75' });
    await wallet.locator('.roleplay-wallet__balance').filter({ hasText: symbol }).waitFor();
    assert.equal((await wallet.locator('.roleplay-wallet__balance').textContent()).trim(), amount(0.75));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

// A companion's agent wallet, in French. Companion wallets are revenue-only: the card shows the address, which copies,
// and the balance in the economy network's currency and the owner's number format; a balance that could not be read
// says so, with what the network said in the tip. Nothing of the old spending controls, purchase settings or
// transaction history is left; payments by agents go through the job market's approval flow.
test('a companion’s wallet reads in French: the address copies, the balance is in the network’s currency, and a failed read says so', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(url).origin });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/pipelines/plan', (route) => route.fulfill({ json: { ok: false } }));
    await page.route('**/pipelines/prefetch', (route) => route.fulfill({ json: { ok: true } }));
    const address = '0x1234567890abcdef1234567890abcdef1234abcd';
    await mountRoster(page, { companion: { ...mira, agentWallet: address } });
    // The wallet provider, stood in for: no key on this device, so the view shows the companion's own address, and the
    // balance is the stand-in's answer or its failure.
    const network = await page.evaluate(async () => {
      const compiled = await (await fetch('/src/components/skills/RoleplayChat.vue')).text();
      const from = (path) => compiled.match(new RegExp(`from ["']([^"']*${path}[^"']*)["']`))[1];
      const { walletProviderService } = await import(from('/services/walletProvider\\.service\\.js'));
      const { CONFIG, ECONOMY_NETWORK_KEY } = await import(from('/config/web3\\.config\\.js'));
      window.balance = { value: '0.012345678', reads: [] };
      walletProviderService.getAgentWalletCredentials = async () => null;
      walletProviderService.getAgentWalletBalance = async (id, chainId) => {
        window.balance.reads.push(chainId);
        if (window.balance.error) throw new Error(window.balance.error);
        return window.balance.value;
      };
      const economy = CONFIG.networks[ECONOMY_NETWORK_KEY];
      return { name: economy.name, symbol: economy.currency.symbol, chainId: economy.chainId };
    });
    const selector = page.getByRole('region', { name: 'Companion selector' });
    await selector.getByRole('button', { name: 'Mira Sol', exact: true }).first().click();
    await selector.getByRole('button', { name: 'Selected', exact: true }).waitFor();
    await page.evaluate(() => window.setLocale('fr'));
    const tipOf = (locator) => locator.evaluate((element) => element.__bzTip);
    const said = (locator) => locator.evaluate((element) => { const copy = element.cloneNode(true); copy.querySelectorAll('[aria-hidden="true"]').forEach((icon) => icon.remove()); return copy.textContent.trim(); });
    const amount = (value) => `${new Intl.NumberFormat('fr', { maximumFractionDigits: 6 }).format(value)} ${network.symbol}`;
    const wallet = page.locator('.roleplay-wallet');
    await wallet.getByRole('heading', { name: fill(fr.walletOf, { name: 'Mira Sol' }) }).waitFor();
    assert.equal((await wallet.locator('.roleplay-wallet__lede').textContent()).trim(), fr.walletRevenue);
    assert.deepEqual((await wallet.locator('dt').allTextContents()).map((text) => text.trim()), [fill(fr.agentWallet, { network: network.name }), fr.walletBalance]);
    assert.equal((await wallet.locator('.roleplay-wallet__address').textContent()).trim(), '0x1234…abcd');
    // The balance is read on the economy network, and shown in its currency.
    await wallet.locator('.roleplay-wallet__balance').filter({ hasText: network.symbol }).waitFor();
    assert.equal((await wallet.locator('.roleplay-wallet__balance').textContent()).trim(), amount(0.012345678));
    assert.deepEqual([...new Set(await page.evaluate(() => window.balance.reads))], [network.chainId]);

    // Copying the address says so.
    const copy = wallet.getByRole('button', { name: fr.copyAddress, exact: true });
    assert.equal((await tipOf(copy)).text, fr.copyAddressTip);
    await copy.click();
    assert.equal(await said(wallet.getByRole('status')), shellScreenMessages.fr.shellScreen.copied);
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), address);

    // A balance that could not be read says so; what the network said is in the tip. Reading it again clears it.
    const failure = 'could not detect network (event="noNetwork", code=NETWORK_ERROR)';
    await page.evaluate((failure) => { window.balance.error = failure; }, failure);
    const refresh = wallet.getByRole('button', { name: fr.walletRefresh, exact: true });
    assert.equal((await tipOf(refresh)).text, fill(fr.walletRefreshTip, { network: network.name }));
    await refresh.click();
    const unread = wallet.getByRole('alert');
    await unread.waitFor();
    assert.equal(await said(unread), fr.walletUnread);
    assert.deepEqual(await tipOf(unread), { name: agentScreenMessages.fr.agentScreen.errorDetail, text: failure });
    await page.evaluate(() => { delete window.balance.error; window.balance.value = '1.5'; });
    await refresh.click();
    await wallet.locator('.roleplay-wallet__balance').filter({ hasText: network.symbol }).waitFor();
    assert.equal((await wallet.locator('.roleplay-wallet__balance').textContent()).trim(), amount(1.5));
    assert.equal(await wallet.getByRole('alert').count(), 0);

    // Revenue-only: no spending controls, purchase settings or transaction history in the card or behind it.
    assert.equal(await wallet.locator('input, select').count(), 0);
    assert.equal(await wallet.getByRole('button').count(), 2);
    assert.equal(await page.getByText(/Recent Transactions|Transaction History|Spending Controls|Today's Spending|Allow purchases/).count(), 0);

    // The card's words are legible in every theme.
    const themes = [...new Set([...fs.readFileSync(new URL('../src/assets/themes.css', import.meta.url), 'utf8').matchAll(/data-theme=["']([a-z0-9-]+)["']/g)].map((m) => m[1]))];
    const low = await page.evaluate((themes) => {
      const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const pixel = (colors) => { context.clearRect(0, 0, 1, 1); for (const color of colors) { context.fillStyle = color; context.fillRect(0, 0, 1, 1); } return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3); };
      const luminance = (rgb) => rgb.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
      // What is behind the words: their own layers up to the page, laid on the theme's canvas.
      const canvasColor = () => { const probe = document.createElement('i'); probe.style.background = 'var(--bz-canvas)'; document.body.appendChild(probe); const color = getComputedStyle(probe).backgroundColor; probe.remove(); return color; };
      const behind = (element) => {
        const layers = [];
        for (let at = element; at; at = at.parentElement) {
          const bg = getComputedStyle(at).backgroundColor;
          if (!/rgba\(.*, 0\)$|transparent/.test(bg)) { layers.unshift(bg); if (!bg.startsWith('rgba')) return pixel(layers); }
        }
        return pixel([canvasColor(), ...layers]);
      };
      const found = [];
      for (const theme of themes) {
        document.documentElement.dataset.theme = theme;
        for (const element of document.querySelectorAll('.roleplay-wallet__lede, .roleplay-wallet dt, .roleplay-wallet__address, .roleplay-wallet__balance, .roleplay-wallet .roleplay-section-title')) {
          const [a, b] = [luminance(pixel([getComputedStyle(element).color])), luminance(behind(element))].sort((x, y) => y - x);
          if ((a + 0.05) / (b + 0.05) < 4.5) found.push(`${theme} ${element.textContent.trim()} ${((a + 0.05) / (b + 0.05)).toFixed(2)}`);
        }
      }
      delete document.documentElement.dataset.theme;
      return found;
    }, themes);
    assert.ok(themes.length > 20, 'every theme');
    assert.deepEqual(low, []);
    if (process.env.BONZAI_UI_SCREENSHOTS) {
      await page.evaluate(() => { document.body.style.background = 'var(--bz-canvas)'; });
      for (const theme of ['default', 'light']) {
        await page.evaluate((theme) => { document.documentElement.dataset.theme = theme; }, theme);
        await wallet.screenshot({ path: `${process.env.BONZAI_UI_SCREENSHOTS}/roleplay-wallet-fr-${theme}.png` });
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

// The scenarios, in French. The list names its controls, and the built-in scenarios read in French, their moods too;
// the owner's own stays as written. Only the owner's own can be deleted (the built-ins come back with the app), and
// deleting one asks first; its saved chats stay (each keeps its own copy of the scene). The creator labels its fields and moods, names each step
// as the scenario is written, has one filled button at a time, and says what failed with what the system said in the
// tip. The mood tag under a scene is legible in every theme.
test('the scenarios read in French: the list, a delete that asks, and the creator’s steps, failures and one filled button', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => { errors.push(`a native dialog: ${dialog.message()}`); dialog.dismiss(); });
    await page.route('**/pipelines/plan', (route) => route.fulfill({ json: { ok: false } }));
    await page.route('**/pipelines/prefetch', (route) => route.fulfill({ json: { ok: true } }));
    // The image service refuses the scene's picture.
    await page.route('**/image/turbo', (route) => route.fulfill({ status: 500, headers: cors, json: { error: 'CUDA out of memory while painting' } }));
    // A scenario of the owner's own, as written, with a mood the creator does not offer.
    const fog = { id: 'custom_fog', isCustom: true, name: 'Le port dans la brume', description: 'Un ferry attend que le brouillard se lève.', setting: 'Les cornes de brume répondent au loin.', mood: 'Brumeux, lent' };
    await mountRoster(page, { saved: { roleplayScenarios: [fog] } });
    // The language model, stood in for: each step of the scenario names itself, and the test lets it finish.
    await page.evaluate(async () => {
      const compiled = await (await fetch('/src/components/skills/RoleplayChat.vue')).text();
      const from = (path) => compiled.match(new RegExp(`from ["']([^"']*${path}[^"']*)["']`))[1];
      const { roleplayCompanion } = await import(from('/skills/flagship\\.js'));
      roleplayCompanion.execution.generateScenarioProgressive = async ({ description, mood, onProgress }) => {
        window.asked = { description, mood };
        const scenario = { id: 'custom_lighthouse', isCustom: true, mood, name: null, description: null, setting: null };
        onProgress({ phase: 'init', key: 'scenarioStatusStart', scenario: { ...scenario } });
        onProgress({ phase: 'name', key: 'scenarioStatusTitle', scenario: { ...scenario } });
        await new Promise((resolve, reject) => { window.finishScenario = resolve; window.failScenario = reject; });
        Object.assign(scenario, { name: 'Le phare au crépuscule', description: 'Un gardien attend un bateau qui ne vient pas.', setting: 'Le vent siffle dans la lanterne.' });
        onProgress({ phase: 'complete', key: 'scenarioStatusDone', scenario: { ...scenario } });
        return scenario;
      };
    });
    await page.evaluate(() => window.setLocale('fr'));
    const tipOf = (locator) => locator.evaluate((element) => element.__bzTip);
    const button = (where, name) => where.getByRole('button', { name, exact: true });
    const common = messages.fr.common;

    // The list's controls, named in French, each with what it does.
    const selector = page.getByRole('region', { name: fr.scenarioSelector });
    assert.equal(await selector.getAttribute('aria-roledescription'), fr.carousel);
    for (const key of ['previousScenario', 'nextScenario']) {
      assert.deepEqual(await tipOf(button(selector, fr[key])), { name: fr[key], text: fr[`${key}Tip`] });
    }
    const featured = selector.locator('.stage-selector__featured .scenario-card').first();
    // The tag fades from one mood to the next: it is read once it shows one of those expected, or fails with what it shows.
    const moodIn = async (moods) => {
      const tag = featured.locator('.scenario-mood .keyword-item');
      for (let tries = 0; tries < 40; tries += 1) {
        const shown = ((await tag.first().textContent()) || '').trim();
        if (moods.includes(shown)) return shown;
        await page.waitForTimeout(100);
      }
      assert.fail(`the mood tag shows ${(await tag.allTextContents()).join(' / ')}, not one of ${moods.join(', ')}`);
    };
    // The built-in scenarios read in French: each tile's name, and the featured scene's name, summary and moods. The
    // owner's own scenario keeps its name.
    const frScenes = roleplayScenarioMessages.fr.roleplayScenarios;
    const tileNames = (await selector.locator('.stage-tile__name').allTextContents()).map((name) => name.trim());
    assert.deepEqual(tileNames, [...builtInScenarioIds.map((id) => frScenes[id].name), fog.name]);
    const scene = (await featured.locator('.scenario-name').textContent()).trim();
    const sceneId = builtInScenarioIds.find((id) => frScenes[id].name === scene);
    assert.ok(sceneId, `the featured scene reads in French: ${scene}`);
    assert.equal((await featured.locator('.scenario-desc').textContent()).trim(), frScenes[sceneId].description);
    await moodIn(frScenes[sceneId].mood.split(', '));
    // A built-in scenario cannot be deleted: it would come back with the app.
    assert.equal(await featured.locator('.delete-scenario-btn').count(), 0);
    const tiles = await selector.locator('.stage-tile').count();
    // The featured scene's button chooses it, or says it is the one chosen.
    const choose = featured.locator('.stage-selector__choose');
    assert.ok([fr.chooseThisScenario, fr.chosen].includes((await choose.textContent()).trim()));
    if ((await choose.textContent()).trim() === fr.chooseThisScenario) await choose.click();
    await button(featured, fr.chosen).waitFor();
    assert.equal(await selector.locator('.stage-tile__selected').count(), 1);
    // The card's corner buttons keep their icons inside their circles.
    const corners = await featured.locator(':is(.delete-scenario-btn, .regenerate-image-btn, .export-single-btn)').evaluateAll((buttons) => buttons.map((corner) => {
      const icon = corner.querySelector('.material-symbols-outlined').getBoundingClientRect(), box = corner.getBoundingClientRect();
      return { icon: Math.round(icon.height), box: Math.round(box.height) };
    }));
    assert.ok(corners.length >= 2 && corners.every(({ icon, box }) => icon <= box * 0.6), JSON.stringify(corners));

    // The mood tag under a scene is legible in every theme.
    const themes = [...new Set([...fs.readFileSync(new URL('../src/assets/themes.css', import.meta.url), 'utf8').matchAll(/data-theme=["']([a-z0-9-]+)["']/g)].map((m) => m[1]))];
    const low = await page.evaluate((themes) => {
      const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const pixel = (colors) => { context.clearRect(0, 0, 1, 1); for (const color of colors) { context.fillStyle = color; context.fillRect(0, 0, 1, 1); } return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3); };
      const luminance = (rgb) => rgb.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
      const canvasColor = () => { const probe = document.createElement('i'); probe.style.background = 'var(--bz-canvas)'; document.body.appendChild(probe); const color = getComputedStyle(probe).backgroundColor; probe.remove(); return color; };
      const layered = (element) => {
        const layers = []; let opacity = 1;
        for (let at = element; at; at = at.parentElement) {
          opacity *= Number(getComputedStyle(at).opacity);
          const bg = getComputedStyle(at).backgroundColor;
          if (!/rgba\(.*, 0\)$|transparent/.test(bg)) { layers.unshift(bg); if (!bg.startsWith('rgba')) return { behind: pixel(layers), opacity }; }
        }
        return { behind: pixel([canvasColor(), ...layers]), opacity };
      };
      // The cards fade between colours; measured at once, each theme is read in its own colours.
      const still = document.head.appendChild(document.createElement('style'));
      still.textContent = '*, *::before, *::after { transition: none !important; }';
      const found = []; let checked = 0;
      for (const theme of themes) {
        document.documentElement.dataset.theme = theme;
        for (const element of document.querySelectorAll('.stage-selector__featured .scenario-mood .keyword-item')) {
          const { behind, opacity } = layered(element);
          // Text drawn at partial opacity is blended over what is behind it.
          const color = pixel([`rgb(${behind.join(',')})`, getComputedStyle(element).color.replace(/rgba?\(([^)]+)\)/, (_, v) => `rgba(${v.split(',').slice(0, 3).join(',')}, ${opacity * (v.split(',')[3] === undefined ? 1 : Number(v.split(',')[3]))})`)]);
          const [a, b] = [luminance(color), luminance(behind)].sort((x, y) => y - x);
          checked += 1;
          if ((a + 0.05) / (b + 0.05) < 4.5) found.push(`${theme} ${element.textContent.trim()} ${((a + 0.05) / (b + 0.05)).toFixed(2)}`);
        }
      }
      delete document.documentElement.dataset.theme;
      still.remove();
      return { found, checked };
    }, themes);
    assert.ok(themes.length > 20, 'every theme');
    assert.deepEqual(low, { found: [], checked: themes.length });
    if (process.env.BONZAI_UI_SCREENSHOTS) {
      await page.evaluate(() => { document.body.style.background = 'var(--bz-canvas)'; });
      for (const theme of ['default', 'light']) {
        await page.evaluate((theme) => { document.documentElement.dataset.theme = theme; }, theme);
        await page.waitForTimeout(300);
        await selector.screenshot({ path: `${process.env.BONZAI_UI_SCREENSHOTS}/roleplay-scenarios-fr-${theme}.png` });
      }
      await page.evaluate(() => { delete document.documentElement.dataset.theme; document.body.style.background = ''; });
    }

    // The owner's own scenario: its mood as given, and deleting it asks first, in French; cancelled, nothing goes;
    // confirmed, it leaves the list and the device.
    await button(selector, fog.name).click();
    await featured.locator('.scenario-name', { hasText: fog.name }).waitFor();
    await moodIn(['Brumeux', 'lent']);
    const remove = button(featured, fr.deleteScenario);
    assert.equal((await tipOf(remove)).text, fill(fr.deleteScenarioTip, { name: fog.name }));
    await remove.click();
    const dialog = page.getByRole('alertdialog');
    await dialog.waitFor();
    assert.equal(await dialog.locator('.bz-confirm__ask').textContent(), fill(fr.deleteScenarioAsk, { name: fog.name }));
    await dialog.getByRole('button', { name: common.cancel, exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await selector.locator('.stage-tile').count(), tiles);
    await button(featured, fr.deleteScenario).click();
    await dialog.getByRole('button', { name: common.delete, exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await selector.locator('.stage-tile').count(), tiles - 1);
    assert.equal(await button(selector, fog.name).count(), 0);
    assert.equal(await page.evaluate(() => (window.saved.roleplayScenarios || []).some((saved) => saved.id === 'custom_fog')), false);

    // The creator: its fields labelled, its moods in French, Generate off until there is a description.
    await button(page, fr.createScenario).click();
    const creator = page.locator('.custom-scenario-form');
    await creator.waitFor();
    const describe = creator.getByLabel(fr.scenarioPromptLabel);
    assert.equal(await describe.getAttribute('placeholder'), fr.scenarioPromptPlaceholder);
    const moods = creator.getByLabel(fr.scenarioMood);
    assert.deepEqual((await moods.locator('option').allTextContents()).map((text) => text.trim()),
      ['moodIntimate', 'moodSuspenseful', 'moodWhimsical', 'moodDramatic', 'moodSerene', 'moodNoir', 'moodFantastical', 'moodMelancholic'].map((key) => fr[key]));
    const generate = button(creator, fr.scenarioGenerate);
    assert.equal(await generate.isDisabled(), true);
    assert.equal(await tipOf(generate), fr.scenarioGenerateEmpty);
    assert.equal(await tipOf(button(creator, common.cancel)), fr.scenarioCancelTip);
    await describe.fill('Un phare au crépuscule, un orage arrive de la mer');
    await moods.selectOption('noir');
    assert.equal(await tipOf(generate), fr.scenarioGenerateTip);
    const filled = () => creator.locator('.bz-btn--primary, .bz-btn--agent-cta, .bz-btn--destructive').count();
    // The fields end inside the form, and the actions stand as tall as the mood beside them.
    const fit = await creator.evaluate((form) => {
      const inner = form.getBoundingClientRect().right - parseFloat(getComputedStyle(form).paddingRight);
      return { inner, fields: [...form.querySelectorAll('textarea, select')].map((field) => field.getBoundingClientRect().right),
        heights: [form.querySelector('select'), ...form.querySelectorAll('.custom-scenario-form__actions .bz-btn')].map((element) => Math.round(element.getBoundingClientRect().height)) };
    });
    assert.ok(fit.fields.every((right) => right <= fit.inner + 0.5), JSON.stringify(fit));
    assert.equal(new Set(fit.heights).size, 1, JSON.stringify(fit));
    assert.equal(await filled(), 1);

    // Each step names itself while the scenario is written.
    await generate.click();
    const status = creator.locator('.custom-scenario-preview').getByRole('status');
    await status.filter({ hasText: fr.scenarioStatusTitle }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.asked), { description: 'Un phare au crépuscule, un orage arrive de la mer', mood: 'noir' });
    await page.evaluate(() => window.finishScenario());
    // Written, without its picture: the image service refused it, and the view says so with what it said in the tip.
    const pictureFailed = page.locator('.bz-notice--danger').filter({ hasText: fr.scenePictureFailed });
    await pictureFailed.waitFor();
    assert.equal((await tipOf(pictureFailed)).name, agentScreenMessages.fr.agentScreen.errorDetail);
    assert.ok((await tipOf(pictureFailed)).text, 'what the image service said is in the tip');
    const preview = creator.locator('.custom-scenario-preview');
    assert.equal((await preview.locator('.custom-scenario-preview__name').textContent()).trim(), 'Le phare au crépuscule');
    assert.equal((await preview.locator('.custom-scenario-preview__setting').textContent()).trim(), 'Le vent siffle dans la lanterne.');
    // One filled button: using the scenario. Painting the scene again and writing another are secondary.
    const use = button(preview, fr.scenarioUse);
    assert.equal(await tipOf(use), fr.scenarioUseTip);
    assert.equal(await button(preview, fr.scene).count(), 1);
    assert.equal(await filled(), 1);
    assert.equal(await use.evaluate((element) => element.classList.contains('bz-btn--agent-cta')), true);
    if (process.env.BONZAI_UI_SCREENSHOTS) await creator.screenshot({ path: `${process.env.BONZAI_UI_SCREENSHOTS}/roleplay-scenario-creator-fr.png` });
    // In the smallest window, beside the app's compact sidebar, the creator still fits: nothing runs past its edge.
    await page.setViewportSize({ width: 712, height: 600 });
    const narrow = await creator.evaluate((form) => {
      const edge = form.getBoundingClientRect().right;
      return { edge, overflow: form.scrollWidth - form.clientWidth,
        past: [...form.querySelectorAll('textarea, select, button, h4, p')].filter((element) => element.getBoundingClientRect().right > edge + 0.5).map((element) => element.className) };
    });
    assert.deepEqual([narrow.overflow, narrow.past], [0, []], JSON.stringify(narrow));
    if (process.env.BONZAI_UI_SCREENSHOTS) await creator.screenshot({ path: `${process.env.BONZAI_UI_SCREENSHOTS}/roleplay-scenario-creator-fr-712.png` });
    await page.setViewportSize({ width: 1280, height: 1000 });

    // A scenario that could not be written says so, with what the model said in the tip.
    await generate.click();
    await status.filter({ hasText: fr.scenarioStatusTitle }).waitFor();
    await page.evaluate(() => window.failScenario(new Error('context window exceeded (4096 tokens)')));
    const failed = creator.locator('.custom-scenario-form__error');
    await failed.waitFor();
    assert.equal((await failed.textContent()).trim(), fr.scenarioFailed);
    assert.deepEqual(await tipOf(failed), { name: agentScreenMessages.fr.agentScreen.errorDetail, text: 'context window exceeded (4096 tokens)' });

    // Written again, and used: it joins the list, chosen, and the creator closes.
    await generate.click();
    await status.filter({ hasText: fr.scenarioStatusTitle }).waitFor();
    await page.evaluate(() => window.finishScenario());
    await use.click();
    await creator.waitFor({ state: 'detached' });
    await selector.locator('.stage-tile', { hasText: 'Le phare au crépuscule' }).locator('.stage-tile__selected').waitFor();
    assert.equal(await page.evaluate(() => window.saved.roleplayScenarios.some((saved) => saved.name === 'Le phare au crépuscule')), true);
    // Its mood, chosen in the creator, reads in French on its card.
    await button(selector, 'Le phare au crépuscule').click();
    await featured.locator('.scenario-name', { hasText: 'Le phare au crépuscule' }).waitFor();
    await moodIn([fr.moodNoir]);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

// The experience settings and the role profile, in French: each group named, each content level with what it allows,
// each media option with a tip saying what it does or why it waits, and the profile's fields labelled and described.
// What the owner types is saved under the keys the model reads, and the fields stay inside the panel in the smallest
// window.
test('the settings and the role profile read in French, and the profile saves what is typed', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => { errors.push(`a native dialog: ${dialog.message()}`); dialog.dismiss(); });
    await page.route('**/pipelines/plan', (route) => route.fulfill({ json: { ok: false } }));
    await page.route('**/pipelines/prefetch', (route) => route.fulfill({ json: { ok: true } }));
    await mountRoster(page);
    await page.evaluate(() => window.setLocale('fr'));
    const tipOf = (locator) => locator.evaluate((element) => element.__bzTip);

    // The content rating: each level named, with what it allows.
    const rating = page.getByRole('group', { name: fr.contentRating });
    const levels = rating.locator('button.content-level-option');
    const shown = await levels.evaluateAll((buttons) => buttons.map((button) => [...button.querySelectorAll('strong, p')].map((part) => part.textContent.trim())));
    assert.deepEqual(shown, ['Pg', 'Pg13', 'Mature', 'Adult'].map((level) => [fr[`level${level}`], fr[`level${level}Summary`]]));
    await levels.nth(1).click();
    assert.equal(await levels.nth(1).getAttribute('aria-pressed'), 'true');

    // The media: each option says what it does, or why it cannot be turned on yet.
    const media = page.getByRole('group', { name: fr.mediaSupport });
    const options = media.locator('button.media-option');
    assert.equal(await options.count(), 4);
    for (const option of await options.all()) {
      const name = (await option.locator('strong').textContent()).trim();
      const tip = await tipOf(option);
      assert.equal(tip.name, name);
      assert.equal(tip.text, await option.isDisabled() ? tip.text : fr.mediaOptionTip, name);
      assert.ok([fr.mediaOptionTip, fr.mediaNeedsModelTip, fr.mediaNeedsTermsTip].includes(tip.text), `${name}: ${tip.text}`);
      if (await option.isDisabled()) assert.notEqual(tip.text, fr.mediaOptionTip, `${name} says why it waits`);
    }

    // The role profile: its words in French, each field labelled and described.
    const profile = page.locator('.user-profile-section');
    assert.equal(await profile.getByRole('heading', { name: fr.yourRole, exact: true }).count(), 1);
    assert.equal(await page.getByRole('heading', { name: fr.contentRating, exact: true }).count(), 1);
    assert.equal(await page.getByRole('heading', { name: fr.mediaSupport, exact: true }).count(), 1);
    assert.equal((await profile.locator('.role-profile-intro').textContent()).trim(), fr.roleProfileIntro);
    assert.equal((await profile.locator('.role-profile-note').textContent()).trim(), fr.roleProfileNote);
    for (const key of ['UserName', 'Pronouns', 'Role', 'Relationship', 'Background', 'Personality', 'Goals', 'Boundaries']) {
      const field = profile.getByLabel(fr[`roleField${key}`], { exact: true });
      assert.equal(await field.count(), 1, key);
      assert.equal(await field.getAttribute('placeholder'), fr[`roleField${key}Placeholder`], key);
    }
    const appearance = profile.getByLabel(fr.roleAppearance, { exact: true });
    assert.equal(await appearance.getAttribute('placeholder'), fr.roleAppearancePlaceholder);
    // What is typed is saved under the keys the model reads.
    await profile.getByLabel(fr.roleFieldUserName, { exact: true }).fill('Camille');
    await appearance.fill('Grande, manteau de pluie jaune.');
    await appearance.blur();
    await page.waitForFunction(() => window.saved.roleplayUserProfile?.userDescription === 'Grande, manteau de pluie jaune.');
    assert.equal(await page.evaluate(() => window.saved.roleplayUserProfile.userName), 'Camille');

    // The panels and fields end inside the settings, beside each other at desktop width and stacked in the smallest window;
    // the two panels end inside their row, and the role profile starts below it.
    await waitForFonts(page);
    await page.evaluate(() => { document.body.style.background = 'var(--bz-canvas)'; });
    for (const width of [1280, 712]) {
      await page.setViewportSize({ width, height: 900 });
      const fit = await page.locator('.roleplay-settings').evaluate((section) => {
        const edge = section.getBoundingClientRect().right;
        const past = [...section.querySelectorAll('.roleplay-settings__panel, input, textarea, button')]
          .filter((element) => element.getBoundingClientRect().right > edge + 0.5).map((element) => element.className);
        const grid = section.querySelector('.roleplay-settings__grid').getBoundingClientRect();
        const cells = [...section.querySelectorAll('.roleplay-settings__grid > .roleplay-settings__panel')].map((panel) => panel.getBoundingClientRect());
        const profile = section.querySelector('.user-profile-section').getBoundingClientRect();
        return { past, sideBySide: cells.length === 2 && Math.round(cells[0].top) === Math.round(cells[1].top),
          inRow: cells.every((cell) => cell.bottom <= grid.bottom + 0.5), apart: profile.top - grid.bottom >= 16 };
      });
      assert.deepEqual(fit, { past: [], sideBySide: width > 720, inRow: true, apart: true }, `${width}: ${JSON.stringify(fit)}`);
      if (process.env.BONZAI_UI_SCREENSHOTS) await page.locator('.roleplay-settings').screenshot({ path: `${process.env.BONZAI_UI_SCREENSHOTS}/roleplay-settings-fr-${width}.png` });
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

// The start panel and the saved-session dialog, in French. Ready, the panel starts a session, or, with one saved for
// these choices, offers to resume it or start over. Without the language or image model it says which to download;
// with media turned on whose models are missing, it offers to download them or start without them. Each state has one
// filled button. The dialog names the companion and the scenario, counts the messages, says when the session was last
// used and that starting over deletes it, takes focus on Resume, closes with Escape, and gives focus back.
test('the start panel and the saved-session dialog read in French, one filled button each', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('dialog', (dialog) => { errors.push(`a native dialog: ${dialog.message()}`); dialog.dismiss(); });
    await page.route('**/pipelines/plan', (route) => route.fulfill({ json: { ok: false } }));
    await page.route('**/pipelines/prefetch', (route) => route.fulfill({ json: { ok: true } }));
    const plural = (line, count) => line.split('|')[count === 1 ? 0 : 1].trim();
    const media = rcDownloadMessages.fr.rcDownloads.mediaOption;
    await mountRoster(page);
    await page.evaluate(() => { window.setLocale('fr'); document.body.style.background = 'var(--bz-canvas)'; });
    const selector = page.getByRole('region', { name: fr.companionSelector });
    await selector.getByRole('button', { name: 'Mira Sol', exact: true }).first().click();
    await selector.getByRole('button', { name: fr.chosen, exact: true }).waitFor();
    const tipOf = (locator) => locator.evaluate((element) => element.__bzTip);
    // A button's words, without its icon's ligature.
    const words = (locator) => locator.evaluate((button) => [...button.childNodes]
      .filter((node) => !node.classList?.contains('material-symbols-outlined')).map((node) => node.textContent).join('').trim());
    const startReads = (label) => page.waitForFunction((label) => {
      const button = document.querySelector('.roleplay-primary-start');
      return button && [...button.childNodes].filter((node) => !node.classList?.contains('material-symbols-outlined')).map((node) => node.textContent).join('').trim() === label;
    }, label);
    const panel = page.locator('.roleplay-start-panel');
    const start = panel.locator('.roleplay-primary-start');
    const filled = () => panel.locator('.bz-btn--agent-cta').count();
    const state = (values) => page.evaluate((values) => {
      const setup = window.chat.setupState;
      for (const [key, value] of Object.entries(values.models || {})) setup.modelAvailability[key] = value;
      Object.assign(setup.settings, values.settings || {});
    }, values);

    // With the servers stopped the image model reads as missing, and the start says so; with it there, the start is ready.
    await panel.locator('.roleplay-start-note', { hasText: fr.startNeedsImage }).waitFor();
    await state({ models: { image_turbo: true } });
    // Ready, nothing saved: Start.
    await startReads(fr.startRoleplay);
    await panel.locator('.roleplay-start-note').waitFor({ state: 'detached' });
    assert.equal(await start.isDisabled(), false);
    assert.deepEqual(await tipOf(start), { name: fr.startRoleplay, text: fr.startRoleplayTip });
    assert.equal(await filled(), 1);

    // No language model, then neither model, then no image model: the start waits, and says which to download.
    for (const [models, line] of [
      [{ llm_nemomix_12b_heretic: false }, fr.startNeedsLanguage],
      [{ image_turbo: false }, fr.startNeedsBoth],
      [{ llm_nemomix_12b_heretic: true }, fr.startNeedsImage],
    ]) {
      await state({ models });
      await panel.locator('.roleplay-start-note', { hasText: line }).waitFor();
      assert.equal(await start.isDisabled(), true, line);
      assert.deepEqual(await tipOf(start), { name: fr.startRoleplay, text: line });
      assert.equal(await filled(), 1);
    }
    if (process.env.BONZAI_UI_SCREENSHOTS) await panel.screenshot({ path: `${process.env.BONZAI_UI_SCREENSHOTS}/roleplay-start-needs-fr.png` });
    await state({ models: { image_turbo: true } });

    // Voice turned on without its model, then video too: download them, or start without them.
    await state({ settings: { enableAudio: true }, models: { audio_quality: false } });
    await panel.locator('.roleplay-start-note', { hasText: fill(plural(fr.missingMediaModels, 1), { media: media.audio.name }) }).waitFor();
    assert.equal(await words(start), plural(fr.downloadMissingModels, 1));
    await state({ settings: { enableVideo: true }, models: { video_sota: false } });
    const both = new Intl.ListFormat('fr', { type: 'conjunction' }).format([media.audio.name, media.video.name]);
    await panel.locator('.roleplay-start-note', { hasText: fill(plural(fr.missingMediaModels, 2), { media: both }) }).waitFor();
    assert.equal(await words(start), fill(plural(fr.downloadMissingModels, 2), { count: 2 }));
    assert.deepEqual(await tipOf(start), { name: fill(plural(fr.downloadMissingModels, 2), { count: 2 }), text: fill(fr.downloadMissingModelsTip, { media: both }) });
    const without = panel.getByRole('button', { name: fill(fr.startWithoutMedia, { media: both }), exact: true });
    assert.equal(await without.isDisabled(), false);
    assert.deepEqual(await tipOf(without), { name: fill(fr.startWithoutMedia, { media: both }), text: fill(fr.startWithoutMediaTip, { media: both }) });
    assert.equal(await filled(), 1);
    if (process.env.BONZAI_UI_SCREENSHOTS) await panel.screenshot({ path: `${process.env.BONZAI_UI_SCREENSHOTS}/roleplay-start-media-fr.png` });
    await state({ settings: { enableAudio: false, enableVideo: false }, models: { audio_quality: true, video_sota: true } });

    // A session saved for these choices: the start offers to resume it or start over.
    const day = Date.UTC(2026, 11, 10, 9, 30);
    const saved = await page.evaluate((day) => {
      const setup = window.chat.setupState;
      const key = setup.currentSessionKey;
      const session = { companion: setup.selectedCompanion, scenario: setup.selectedScenario, settings: { ...setup.settings }, updatedAt: day,
        history: Array.from({ length: 4 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content: `line ${index}` })) };
      setup.savedSessions[key] = session;
      return { key, scenario: setup.selectedScenario.id, level: setup.settings.contentLevel, mode: setup.responseMode,
        date: new Intl.DateTimeFormat('fr', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(day)) };
    }, day);
    await startReads(fr.resumeOrStartOver);
    assert.deepEqual(await tipOf(start), { name: fr.resumeOrStartOver, text: fr.resumeOrStartOverTip });

    // The dialog: who, where, how long, when, and what starting over does.
    await start.click();
    const dialog = page.getByRole('dialog', { name: fr.sessionFound });
    await dialog.waitFor();
    const scene = roleplayScenarioMessages.fr.roleplayScenarios[saved.scenario].name;
    const level = fr[{ pg: 'levelPg', pg13: 'levelPg13', mature: 'levelMature', adult: 'levelAdult' }[saved.level]];
    const mode = saved.mode.split('+').map((part) => fr[{ text: 'modeText', image: 'modeImage', audio: 'modeAudio', video: 'modeVideo' }[part]]).join(' + ');
    const lede = dialog.locator('.session-manager__lede');
    assert.equal((await lede.textContent()).trim(), fill(fr.sessionFoundBody, { name: 'Mira Sol', scene, level, mode }));
    assert.deepEqual(await lede.locator('strong').allTextContents(), ['Mira Sol', scene]);
    assert.deepEqual((await dialog.locator('.session-manager__meta').allTextContents()).map((line) => line.trim()),
      [`${fill(plural(fr.messageCount, 4), { count: 4 })} · ${fill(fr.lastActivity, { date: saved.date })}`, fr.startOverWarning]);
    const resume = dialog.getByRole('button', { name: fr.resumeSession, exact: true });
    const over = dialog.getByRole('button', { name: fr.startOver, exact: true });
    assert.deepEqual(await tipOf(resume), { name: fr.resumeSession, text: fr.resumeSessionTip });
    assert.deepEqual(await tipOf(over), { name: fr.startOver, text: fill(fr.startOverTip, { name: 'Mira Sol' }) });
    assert.equal(await dialog.getByRole('button', { name: messages.fr.common.close, exact: true }).count(), 1);
    assert.equal(await dialog.locator('.bz-btn--agent-cta').count(), 1, 'Resume is the one filled button');
    assert.ok(await resume.evaluate((button) => document.activeElement === button), 'focus starts on Resume');

    // It fits the smallest window, with its buttons inside it.
    await waitForFonts(page);
    for (const width of [1280, 712]) {
      await page.setViewportSize({ width, height: width > 720 ? 900 : 600 });
      const fit = await dialog.evaluate((box) => {
        const edge = box.getBoundingClientRect();
        const out = [...box.querySelectorAll('button, p, h3')].filter((element) => {
          const rect = element.getBoundingClientRect();
          return rect.left < edge.left - 0.5 || rect.right > edge.right + 0.5;
        }).map((element) => element.className);
        return { out, inWindow: edge.left >= 0 && edge.right <= innerWidth && edge.top >= 0 && edge.bottom <= innerHeight };
      });
      assert.deepEqual(fit, { out: [], inWindow: true }, `${width}: ${JSON.stringify(fit)}`);
      if (process.env.BONZAI_UI_SCREENSHOTS) await page.screenshot({ path: `${process.env.BONZAI_UI_SCREENSHOTS}/roleplay-session-found-fr-${width}.png` });
    }
    await page.setViewportSize({ width: 1280, height: 1000 });

    // Escape closes it, and focus goes back to the start button; the session is kept.
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    assert.ok(await start.evaluate((button) => document.activeElement === button), 'focus is back on the start button');
    assert.ok(await page.evaluate((key) => Boolean(window.chat.setupState.savedSessions[key]), saved.key));
    // Delete and start over is the dialog's own: it runs the fresh start, which deletes the saved session.
    await page.evaluate(() => { window.freshStarts = 0; window.chat.setupState.forceStartNewChat = () => { window.freshStarts += 1; }; });
    await start.click();
    await over.click();
    assert.equal(await page.evaluate(() => window.freshStarts), 1);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
