import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import { waitForFonts } from './helpers/fonts-loaded.mjs';
const url = process.env.BONZAI_UI_URL;

// Out of Office carries a scene on while the owner is away; Social Networks prepares a post the owner reviews before
// anything is published. Both are bounded, say what each control does, say a failure in their own words (what the
// system said is in the tip) and read in the owner's language, the publishing history included.
test('Out of Office and Social Networks expose bounded controls, review and errors without publishing', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url + '/src/assets/tokens.css');
    await page.setContent('<link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/notices.css"><div id="fixture"></div>');
    await page.route('**/src/services/social/content-pipeline.js*', r => r.fulfill({ contentType: 'application/javascript', body: 'export class ContentPipeline {async generateBaseContent(c,t,x){return {text:x.topic.title}} async _adaptAndPost(){window.publishCount=(window.publishCount||0)+1;throw new Error("Connection lost")}}' }));
    await page.route('**/src/services/social/scheduler.js*', r => r.fulfill({ contentType: 'application/javascript', body: 'export const socialScheduler={getAdapter:()=>({isAuthenticated:async()=>true,adaptContent:x=>x})}' }));
    await page.evaluate(async (servedDeps) => {
      const { createApp, h, reactive } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: Studio } = await import('/src/components/roleplay/HeartbeatStudio.vue');
      const { createI18nPlugin, i18n } = await import('/src/i18n/index.js');
      const { vTip } = await import('/src/services/guide/tooltip.js');
      i18n.setLocale('en');
      window.studioCatalog = i18n;
      window.electronAPI = { social: { getConnected: async () => ({}), oauthStart: async () => ({ success: !!window.allowOAuth, error: 'OAuth is not configured for this provider.' }) } };
      window.state = reactive({ config: { idleTimeout: 5, messageInterval: 15, maxMessages: 12 }, active: false });
      createApp({ render: () => h(Studio, { companion: { id: 'studio-test', name: 'Jin' }, config: window.state.config, active: window.state.active, inSession: true, 'onUpdate:config': v => window.state.config = v, onToggle: v => window.state.active = v }) })
        .use(createI18nPlugin()).directive('tip', vTip).mount('#fixture');
    }, await servedDepsVersion(url));
    const described = (locator) => locator.evaluate((element) => (element.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.textContent || '').join(' ').trim());
    const bare = () => page.locator('.heartbeat-studio').locator('button, select, textarea, summary').evaluateAll((controls) => controls
      .filter((control) => !(control.getAttribute('aria-describedby') || '').split(/\s+/).some((id) => document.getElementById(id)?.textContent.trim()))
      .map((control) => control.textContent.trim().slice(0, 40)));
    const publishButton = (network = 'X') => page.getByRole('button', { name: `Approve & publish to ${network}` });

    // Out of Office: bounded, and its schedule locked while it runs.
    assert.deepEqual(await bare(), [], 'every control says what it does');
    await page.getByRole('button', { name: 'Enable Out of Office' }).click();
    assert.equal(await page.getByLabel('Stop after').isDisabled(), true);
    assert.equal(await described(page.getByLabel('Stop after')), 'Pause Out of Office before changing the schedule.');
    await page.getByRole('button', { name: 'Pause Out of Office' }).click();
    await page.getByLabel('Stop after').selectOption('3');
    assert.equal(await page.evaluate(() => window.state.config.maxMessages), 3);

    // Social Networks: a refused connection says so, with what the provider said in the tip.
    await page.getByRole('button', { name: 'Social Networks', exact: true }).click();
    assert.equal(await page.getByRole('heading', { level: 3 }).innerText(), 'Social Networks');
    await page.getByRole('button', { name: 'Connect account' }).first().click();
    const alert = page.getByRole('alert');
    await alert.filter({ hasText: 'The account could not be connected.' }).waitFor();
    assert.match(await described(alert), /OAuth is not configured/);

    await page.getByLabel('What should this post be about?').fill('A new recipe');
    await page.getByRole('button', { name: 'Prepare draft' }).click();
    await page.getByLabel('Review caption').waitFor();
    assert.equal(await page.getByLabel('Review caption').inputValue(), 'A new recipe');
    assert.equal(await publishButton().isDisabled(), true);
    assert.equal(await described(publishButton()), 'Connect X above to publish.');
    assert.deepEqual(await bare(), [], 'every control of the draft says what it does');
    // An icon drawn before its font is its ligature word, as wide as a phrase: the fonts first, then the widths.
    await waitForFonts(page);
    for (const theme of ['default', 'light']) {
      await page.evaluate(t => document.documentElement.dataset.theme = t, theme);
      for (const width of [1280, 600, 390]) {
        await page.setViewportSize({ width, height: 900 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${theme} overflow at ${width}`);
      }
    }
    await page.getByRole('button', { name: 'Save draft locally' }).click();
    await page.getByRole('status').filter({ hasText: 'Draft saved on this device.' }).waitFor();
    assert.equal(await page.evaluate(async () => { const { readSocialDraft } = await import('/src/services/social/draftStore.js'); return (await readSocialDraft('studio-test')).draft.text; }), 'A new recipe');

    // Publishing that is not confirmed is never retried by itself: the draft stays uncertain and the button off.
    await page.evaluate(() => window.allowOAuth = true);
    await page.getByRole('button', { name: 'Connect account' }).first().click();
    await publishButton().click();
    await alert.filter({ hasText: 'The platform did not confirm the post. Check your account before trying again.' }).waitFor();
    assert.match(await described(alert), /Connection lost/);
    assert.equal(await publishButton().isDisabled(), true);
    assert.equal(await described(publishButton()), 'This draft was already sent.');
    assert.equal(await page.evaluate(() => window.publishCount), 1);
    assert.equal(await page.evaluate(async () => { const { readSocialDraft } = await import('/src/services/social/draftStore.js'); return (await readSocialDraft('studio-test')).draft.status; }), 'uncertain');
    assert.equal(await page.evaluate(async () => { const { readSocialDraft } = await import('/src/services/social/draftStore.js'); return (await readSocialDraft('studio-test')).history[0].status; }), 'uncertain', 'the history keeps a state, not words');

    // In French: the headings, the failure, the draft's state and the history, with no English left.
    await page.evaluate(() => window.studioCatalog.setLocale('fr'));
    await page.getByRole('heading', { name: 'Réseaux sociaux' }).waitFor();
    assert.equal(await alert.innerText(), 'La plateforme n’a pas confirmé la publication. Vérifiez votre compte avant de réessayer.');
    await page.getByText('Activité de publication · 1').click();
    const text = await page.locator('.heartbeat-studio').innerText();
    assert.match(text, /Destination : X · Texte · Livraison non confirmée/);
    assert.match(text, /X · Livraison non confirmée · /);
    // "Connect account", not "Connect": French says Connecté.
    for (const english of ['Connect account', 'Disconnect', 'Publish', 'Draft', 'Save', 'Delivery', 'Review', 'What should']) {
      assert.ok(!text.includes(english), `no English left: ${english}`);
    }
    await page.getByRole('button', { name: 'Mode absence', exact: true }).click();
    assert.equal(await page.getByLabel('Arrêter après').locator('option:checked').innerText(), '3 mises à jour');
    assert.equal(await page.getByLabel('Attendre mon absence').locator('option:checked').innerText(), '5 minutes');
    await page.evaluate(() => window.studioCatalog.setLocale('en'));
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
