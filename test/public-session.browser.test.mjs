import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { waitForFonts } from './helpers/fonts-loaded.mjs';
import { roleplayPanelMessages } from '../src/i18n/roleplay-panels.js';
import { guardLocalServers } from './helpers/local-servers.mjs';
const url = process.env.BONZAI_UI_URL;
const [en, fr] = ['en', 'fr'].map((locale) => roleplayPanelMessages[locale].publicSession);
const [enResult, frResult] = ['en', 'fr'].map((locale) => roleplayPanelMessages[locale].chatResult);
test('public session renders review, failures and opt-in controls across themes and widths', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
    const origin = new URL(url).origin, errors = [], external = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', async route => {
      const request = new URL(route.request().url());
      if (request.origin !== origin) { external.push(request.href); return route.abort(); }
      if (request.pathname.endsWith('/company.service.js')) return route.fulfill({contentType:'application/javascript',body:`export const listCompanies=async()=>[{id:'team'}];export const getCompany=async()=>({id:'team',name:'Meditation Studio',roles:{CEO:{companion:'fixture'}},workspace:{executionWorkflowId:'meditation-forge-v1.0.0'}});`});
      if (request.pathname.endsWith('/publicRuntime.js')) return route.fulfill({ contentType: 'application/javascript', body: 'export async function tickPublicSessions() {}' });
      return route.continue();
    });
    await page.goto(new URL('/src/assets/tokens.css', url).href);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/notices.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"></head><body><main id="fixture" style="padding:16px"></main></body></html>');
    await page.evaluate(async (servedDeps) => {
      const session = { agent_id: 'fixture', username: 'bonzai_agent', settings: { persona: 'A thoughtful public AI companion.', enabled: false, platformApproved: false, automatic: false, dailyLimit: 5, media: ['image','audio'], workflows: ['meditation-forge-v1.0.0'] } };
      const result = { version: 1, title: 'A moment of calm', text: 'Breathe slowly.', artifacts: [{ kind: 'audio', blobId: 'fixture', mime: 'audio/wav', ext: 'wav' }], warnings: [] };
      const requests = [{ id: 'one', post_id: '123', status: 'review', text: '@bonzai_agent Can you create a meditation?', result }, { id: 'two', post_id: '124', status: 'failed', text: '@bonzai_agent Please make an image', error: 'Image download required. Open Create to download it.' }, { id: 'three', post_id: '125', status: 'unknown', text: '@bonzai_agent Please reply', error: 'X confirmation was interrupted.' }, { id: 'four', post_id: '126', status: 'posted', reply_id: '226', text: '@bonzai_agent A song please', result: { version: 1, title: 'A song', text: '', artifacts: [{ kind: 'audio', blobId: 'missing', mime: 'audio/wav', ext: 'wav' }], warnings: [] } }];
      window.publicFixture = { published: 0, saved: 0 };
      window.electronAPI = { db: { blobs: { url: async id => { if (id === 'missing') throw new Error('Blob missing is not on this device'); return 'data:audio/wav;base64,UklGRg=='; } } }, social: {
        publicList: async () => [session], publicRequests: async () => requests, xClient: async () => ({ clientId: 'fixture-app' }),
        publicConfigure: async (_id, settings) => { session.settings = settings; window.publicFixture.saved++; },
        publicPause: async () => { session.settings.enabled = false; }, publicPublish: async () => { window.publicFixture.published++; },
        publicDismiss: async id => { Object.assign(requests.find(item => item.id === id), { status: 'skipped', error: 'Dismissed by owner' }); },
        publicEdit: async (id, text) => { requests.find(item => item.id === id).result.replyText = text; },
      } };
      const { createApp } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: Component } = await import('/src/components/chat/PublicAgentSession.vue');
      const compiled = await (await fetch('/src/components/chat/PublicAgentSession.vue')).text();
      window.i18n = (await import(compiled.match(/from ["']([^"']*\/i18n\/index\.js[^"']*)["']/)[1])).i18n;
      const { vTip } = await import('/src/services/guide/tooltip.js');
      createApp(Component, { agent: { id: 'fixture', name: 'Aurore', assignedWorkflowIds: ['meditation-forge-v1.0.0'] }, catalog: [{ id: 'meditation-forge-v1.0.0', name: 'Meditation Forge', inputs: {} }] }).directive('tip', vTip).mount('#fixture');
    }, await servedDepsVersion(url));
    await page.getByRole('heading', { name: 'Deliver with your team.' }).waitFor();
    await page.getByRole('button', { name: 'Publish reply on X' }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Publish reply on X' }).isDisabled(), true);
    assert.equal(await page.locator('audio').count(), 1);
    const tipOf = locator => locator.evaluate(el => el.__bzTip);
    const request = postId => page.locator('.public-session__request').filter({ has: page.locator(`a[href$="/${postId}"]`) });
    // What a request's stored error means follows where it stopped; X's or the runtime's own words are its detail.
    const failedNote = request('124').getByRole('status');
    assert.equal((await failedNote.textContent()).trim(), en.generateFailed);
    assert.deepEqual(await tipOf(failedNote), { name: 'Details', text: 'Image download required. Open Create to download it.' });
    const unclearNote = request('125').getByRole('status');
    assert.equal((await unclearNote.textContent()).trim(), en.publishUnclear);
    assert.deepEqual(await tipOf(unclearNote), { name: 'Details', text: 'X confirmation was interrupted.' });
    // A reply that cannot be published yet says what it waits for.
    // A result whose saved media is gone says so in the card's sentence, the store's words in its tip; the one that
    // loads is offered to save under its kind.
    const missing = request('126').getByRole('alert');
    assert.equal((await missing.textContent()).trim(), enResult.unavailable);
    assert.deepEqual(await tipOf(missing), { name: 'Details', text: 'Blob missing is not on this device' });
    assert.equal(await request('123').getByRole('link', { name: enResult.saveAudio }).count(), 1);
    const publish = page.getByRole('button', { name: en.publish });
    assert.equal(await tipOf(publish), en.publishListening);
    // An icon drawn before its font is its ligature word, as wide as a phrase: the fonts first, then the widths.
    await waitForFonts(page);
    for (const theme of ['default', 'light', 'terminal', 'warm', 'trackline']) {
      await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
      for (const width of [1440, 800, 360]) {
        await page.setViewportSize({ width, height: 1100 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${theme}/${width} fits`);
      }
    }
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.getByLabel('Listen for new mentions and generate replies on this device.').check();
    await page.getByRole('button', { name: 'Save public session' }).click();
    await page.getByText('Listening on X', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Publish reply on X' }).isDisabled(), true, 'saving settings is not platform approval');
    assert.equal(await tipOf(publish), en.publishApproval);
    await page.getByLabel('Reply text').fill('Here is your meditation.');
    assert.equal(await tipOf(publish), en.publishEdited, 'an edited reply is saved before it is published');
    await page.getByRole('button', { name: 'Save reply text' }).click();
    await page.waitForFunction(text => document.querySelector('.public-session__request .bz-btn--primary')?.__bzTip === text, en.publishApproval);
    await page.getByRole('button', { name: 'Pause now' }).click();
    await page.getByText('Public session paused', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.publicFixture.published), 0);
    // A dismissed request is the owner's choice, not a failure: its status says so and no failure line is shown.
    await request('124').getByRole('button', { name: en.dismiss }).click();
    await request('124').getByText(en.statusSkipped, { exact: true }).waitFor();
    assert.equal(await request('124').getByRole('status').count(), 0);
    // In French, the panel and its tips are French, and a round the runtime could not finish says so in an alert.
    await page.evaluate(() => window.i18n.setLocale('fr'));
    await page.getByRole('heading', { name: fr.title }).waitFor();
    assert.equal(await tipOf(page.getByRole('button', { name: fr.publish })), fr.publishListening);
    assert.equal((await request('125').getByRole('status').textContent()).trim(), fr.publishUnclear);
    await page.getByRole('checkbox', { name: fr.mediaVoice, exact: true }).waitFor();
    assert.equal(await request('123').getByRole('link', { name: frResult.saveAudio }).count(), 1);
    assert.equal((await request('126').getByRole('alert').textContent()).trim(), frResult.unavailable);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('bonzai:public-session-error', { detail: { agentId: 'fixture', message: 'X rate limit reached' } })));
    const alert = page.getByRole('alert').filter({ hasText: fr.runFailed });
    await alert.waitFor();
    assert.deepEqual(await tipOf(alert), { name: 'Détails', text: 'X rate limit reached' });
    assert.deepEqual(errors, []); assert.deepEqual(external, []);
  } finally { await browser.close(); }
});
