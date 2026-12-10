import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
const url = process.env.BONZAI_UI_URL;

// The job market is no tab of a team. "Hire a specialist" sits in the organisation view beside the
// roles, and only where the market is configured on the network; unconfigured (the default), no team
// shows any market wording or a button that leads nowhere.
async function mountTeam(page, configured) {
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:20px;background:var(--bz-canvas);color:var(--bz-fg)}</style></head><body><div class="bz-tab-shell company-tab company-screen"><main id="app"></main></div></body></html>');
  await page.evaluate(async ([configured, servedDeps]) => {
    window.electronAPI = { localExecutionStatus: async () => ({ loaded: 1, loading: 0, activeRequests: 0, activityComplete: true, observedAt: Date.now() }), onModelChanged: () => () => {}, store: { get: async () => null, set: async () => {} },
      db: { team: { onChanged: () => () => {}, brief: async () => [] }, companions: { list: async () => [] }, teams: { list: async () => [], directory: async () => [], onChanged: () => () => {} } } };
    const { CONFIG } = await import('/src/config/web3.config.js');
    // Fixture addresses only: nothing is called on any network.
    if (configured) { CONFIG.contributionEconomy.jobEscrowAddress = `0x${'4'.repeat(40)}`; CONFIG.companionTokenFactory.contractAddress = `0x${'5'.repeat(40)}`; }
    const { createApp, h, reactive } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
    const { default: View } = await import('/src/components/company/CompanyDashboard.vue');
    const { default: store } = await import('/src/stores/companyStore.js');
    const { makeCharter } = await import('/src/services/company/charter.js');
    const { i18n, createI18nPlugin } = await import('/src/i18n/index.js'); i18n.setLocale('en');
    const charter = reactive(makeCharter({ name: 'Episode Studio', mission: 'Publish one podcast episode a week.', roles: { CEO: { companion: 'alex' } } }));
    charter.id = 'studio'; charter.status = 'paused';
    // Configured, the fixture is a live-streaming team: the market says what it cannot buy for it.
    if (configured) charter.template = { id: 'live-streaming-v1.0.0' };
    const state = reactive({ ...store.state, audit: [], issues: [], goals: [], approvals: [], catalog: [] });
    store.refreshActive = async () => {};
    window.fixture = { i18n };
    createApp({ render: () => h(View, { charter, state, initialView: 'org' }) }).use(createI18nPlugin()).mount('#app');
  }, [configured, await servedDepsVersion(url)]);
  await page.locator('[data-tour="org-actions"]').waitFor();
}

test('the market is no tab of a team and shows only in the organisation view where it is configured', { skip: !url, timeout: 60000 }, async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const configured of [false, true]) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
      page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(10000);
      await page.route('**/*', r => new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort());
      await mountTeam(page, configured);
      assert.equal(await page.getByRole('button', { name: /Hire a Smart Agent|Agent Market/ }).count(), 0, 'no market entry in the team header');
      assert.equal(await page.getByRole('navigation', { name: 'Team workspace' }).getByText(/market/i).count(), 0, 'no market tab');
      const hire = page.locator('[data-tour="org-actions"]').getByRole('button', { name: 'Hire a specialist' });
      if (!configured) {
        assert.equal(await hire.count(), 0, 'unconfigured, no button leads to a market that is not there');
        assert.equal(await page.getByText(/marketplace|market/i).count(), 0, 'and no market wording at all');
      } else {
        assert.equal(await hire.getAttribute('aria-expanded'), 'false');
        await hire.click();
        await page.locator('[data-tour="org-market"]').waitFor();
        assert.equal(await hire.getAttribute('aria-expanded'), 'true');
        await page.locator('[data-tour="org-market"]').getByText('Paid viewer requests are not offered: the market has no settlement for them.').waitFor();
        assert.ok(await page.locator('[data-tour="org-market"]').evaluate(el => el.closest('.team-members') !== null), 'the specialists open in the organisation view, beside the roles');
        await page.evaluate(() => window.fixture.i18n.setLocale('fr'));
        await page.locator('[data-tour="org-actions"]').getByRole('button', { name: 'Faire appel à un spécialiste' }).waitFor();
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});
