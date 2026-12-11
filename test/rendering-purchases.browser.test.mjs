import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
const url = process.env.BONZAI_UI_URL;
const shots = process.env.BONZAI_SHOTS_DIR;

// A rendering purchase is decided where the owner sees every figure it would approve: the provider,
// the price as posted, the shots, the time measured here and stated by the provider, the owner's
// limit, and each item that leaves with its size. Allow once sends those figures back, so the approval
// holds only for what was on the screen; it stays disabled while a figure is missing or no name is
// given. Nothing is paid by approving.
const need = (over = {}) => ({
  productionKey: 'media-production/forge/task/music-video-forge-v1.0.0', issueId: 'task', workflowId: 'music-video-forge-v1.0.0', title: 'Night Train',
  shotsLeft: 18, estimateSeconds: 18 * 300, perShotSeconds: 300, settings: '512x288:240f:8s',
  batch: { shots: [3, 4, 5], requestBytes: 160000 },
  provider: { peerId: '12D3KooWFixture', worker: '4663:0x5555555555555555555555555555555555555555:7', name: 'Render Hall', offerHash: `0x${'ab'.repeat(32)}`, secondsPerShot: 95 },
  price: { amount: '12.5', symbol: 'HALL' },
  leaves: [3, 4, 5].flatMap((shot) => [{ what: 'frame', shot, format: 'JPEG', bytes: 38912 }, { what: 'prompt', shot, chars: 212 }]),
  ...over,
});

async function mount(page, { proposals, limit = 60, theme = 'dark', locale = 'en', owner = '' }) {
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:var(--bz-space-7);background:var(--bz-canvas);color:var(--bz-fg);font-family:var(--bz-font-body)}</style></head><body><div class="bz-tab-shell company-tab company-screen"><main id="app"></main></div></body></html>`);
  await page.evaluate(async ([{ proposals, limit, locale, owner }, servedDeps]) => {
    localStorage.setItem('bz.owner.name', owner);
    window.calls = [];
    window.electronAPI = { store: { get: async () => null, set: async () => {} }, db: { team: {
      onChanged: () => () => {},
      brief: async (companyId, method, input) => {
        window.calls.push({ companyId, method, input: input == null ? input : JSON.parse(JSON.stringify(input)) });
        if (method === 'market') return { proposals, toFund: [], limit };
        if (method === 'decide') return { id: input.id, status: 'done' };
        return null;
      },
    } } };
    const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
    const { default: View } = await import('/src/components/company/CompanyRenderingPurchases.vue');
    const { i18n, createI18nPlugin } = await import('/src/i18n/index.js'); i18n.setLocale(locale);
    window.fixture = { i18n };
    createApp({ render: () => h(View, { companyId: 'forge' }) }).use(createI18nPlugin()).mount('#app');
  }, [{ proposals, limit, locale, owner }, await servedDepsVersion(url)]);
}

test('a rendering purchase shows every figure it approves, and approves only those', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
    await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
    const proposal = { id: 'action-1', status: 'proposed', payload: { need: need() } };
    await mount(page, { proposals: [proposal] });
    const card = page.getByRole('region', { name: 'Rendering purchases' });
    await card.getByRole('heading', { name: 'Buy the rendering of 3 shots' }).waitFor();
    await card.getByText('12.5 HALL', { exact: true }).waitFor();
    for (const figure of ['Render Hall', 'Price as posted', 'Per shot, measured here', 'Per shot, stated by the provider', '300s', '95s']) {
      assert.ok(await card.getByText(figure, { exact: true }).count() >= 1, `the card shows ${figure}`);
    }
    await card.getByText('The 18 shots left would take 1 h 30 min on this device, over your limit of 1 h 00 min.').waitFor();
    assert.equal(await card.locator('.purchase__leaves li').count(), 3, 'each shot that leaves is listed');
    await card.getByText('Shot 4: its frame as a JPEG of 39 kB, and its motion prompt of 212 characters').waitFor();
    await card.getByText('One request of 160 kB, with the job terms you write when you fund it.').waitFor();
    // No date to choose: a purchase has no follow-up.
    assert.equal(await card.locator('input[type="date"], input[type="datetime-local"]').count(), 0);

    // The shared approval card: its effect, that it cannot be undone, where what leaves goes, and that it is allowed once.
    await card.getByText('Allows paying Render Hall the price as posted for this job. Nothing is paid until you fund it, and a payment made cannot be taken back.').waitFor();
    await card.getByText('Cannot be undone', { exact: true }).waitFor();
    await card.getByText('Leaves this device for Render Hall: what is shown above.').waitFor();
    await card.getByText('Allowed once each time: it leaves this device or cannot be undone.').waitFor();
    assert.equal(await card.getByRole('button', { name: 'Allow for this task' }).count(), 0, 'a payment is never allowed for a task');
    const approve = card.getByRole('button', { name: 'Allow once', exact: true });
    assert.equal(await approve.isDisabled(), true, 'no name, no approval');
    await card.getByLabel('Your name, for the log').fill('Camille');
    assert.equal(await approve.isDisabled(), false);
    await approve.click();
    await page.waitForFunction(() => window.calls.some((c) => c.method === 'decide'));
    const decided = await page.evaluate(() => window.calls.find((c) => c.method === 'decide').input);
    assert.deepEqual(decided, {
      id: 'action-1', decision: 'approve', confirmed: true, decidedBy: 'Camille',
      shown: { provider: need().provider.worker, offerHash: need().provider.offerHash, price: '12.5 HALL', shots: [3, 4, 5], shotsLeft: 18, estimateSeconds: 5400, limit: 60 },
    }, 'the approval carries the figures that were on the screen');
    assert.deepEqual(errors, []);
    await page.close();

    // Denied, it carries the owner's reason, and no denial goes without one.
    const denied = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await denied.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
    await mount(denied, { proposals: [proposal], owner: 'Camille' });
    await denied.getByRole('button', { name: 'Deny', exact: true }).click();
    const confirm = denied.getByRole('button', { name: 'Confirm denial' });
    assert.equal(await confirm.isDisabled(), true, 'no reason, no denial');
    await denied.getByLabel('Your reason, read by the team').fill('Render it here overnight.');
    await confirm.click();
    await denied.waitForFunction(() => window.calls.some((c) => c.method === 'decide'));
    assert.deepEqual(await denied.evaluate(() => window.calls.find((c) => c.method === 'decide').input),
      { id: 'action-1', decision: 'dismiss', confirmed: true, decidedBy: 'Camille', reason: 'Render it here overnight.' });
    await denied.close();

    // A proposal missing a figure, or a team with no limit, cannot be approved.
    for (const [label, setup] of [['no signed offer', { proposals: [{ id: 'a', status: 'proposed', payload: { need: need({ provider: { ...need().provider, offerHash: undefined } }) } }] }],
      ['no limit', { proposals: [proposal], limit: null }]]) {
      const other = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await other.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
      await mount(other, { ...setup, owner: 'Camille' });
      const button = other.getByRole('button', { name: 'Allow once', exact: true });
      await button.waitFor();
      assert.equal(await button.isDisabled(), true, label);
      await other.close();
    }
  } finally { await browser.close(); }
});

test('a rendering purchase reads well in dark and light, wide and narrow, in every language', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    if (shots) mkdirSync(shots, { recursive: true });
    for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
      const page = await browser.newPage({ viewport: { width, height: 1000 } }), errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
      await mount(page, { proposals: [{ id: 'action-1', status: 'proposed', payload: { need: need() } }], theme, owner: '' });
      const card = page.getByRole('region', { name: 'Rendering purchases' });
      await card.waitFor({ timeout: 10000 }).catch(async (e) => { console.log(theme, width, errors, await page.content()); throw e; });
      const box = await card.boundingBox();
      assert.ok(box.x + box.width <= width, `${theme} ${width}: nothing runs off the right edge`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
      if (shots) await page.screenshot({ path: `${shots}/rendering-purchase-${theme}-${width}.png`, fullPage: true });
      for (const locale of ['fr', 'es', 'ja', 'ko', 'ru', 'zh']) {
        await page.evaluate((l) => window.fixture.i18n.setLocale(l), locale);
        if (errors.length) assert.fail(`${locale}: ${errors.join(' | ')}`);
        // The region's own name is translated too: find it by its element.
        const text = await page.locator('section.purchases').innerText();
        assert.notEqual(await page.locator('section.purchases').getAttribute('aria-label'), 'Rendering purchases', `${locale}: the region is named in the owner's language`);
        assert.doesNotMatch(text, /Price as posted|What leaves this device|Your name, for the log|Allow once|Cannot be undone|Allows paying|Deny/, `${locale}: every line is in the owner's language`);
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});

// Weighing a production asks peers for their health and reads a quote on chain, in the background after a
// shot. The studio says so while it runs, in the owner's language, and the line goes when it ends.
test('the studio says while a provider is looked for on the network, and only then', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    if (shots) mkdirSync(shots, { recursive: true });
    for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
      const page = await browser.newPage({ viewport: { width, height: 700 } }), errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
      await mount(page, { proposals: [], theme });
      await page.waitForTimeout(300);
      assert.equal(await page.locator('section.purchases').count(), 0, 'nothing to decide and no search: nothing is shown');
      await page.evaluate(async () => {
        const { lookingFor } = await import('/src/services/company/providerSearch.js');
        window.search = {};
        window.search.done = lookingFor({ companyId: 'other-team', productionKey: 'media-production/other-team/task/x' }, () => new Promise((r) => { window.search.releaseOther = r; }));
      });
      await page.waitForTimeout(200);
      assert.equal(await page.locator('section.purchases').count(), 0, 'another team\'s search is not this team\'s');
      await page.evaluate(async () => {
        const { lookingFor } = await import('/src/services/company/providerSearch.js');
        window.search.mine = lookingFor({ companyId: 'forge', productionKey: 'media-production/forge/task/music-video-forge-v1.0.0' }, () => new Promise((r) => { window.search.release = r; }));
      });
      const line = page.getByRole('status');
      await line.waitFor({ timeout: 10000 });
      assert.match(await line.innerText(), /Looking for a provider for the shots left/);
      const box = await line.boundingBox();
      assert.ok(box.x + box.width <= width, `${theme} ${width}: the line stays on screen`);
      if (shots) await page.screenshot({ path: `${shots}/rendering-search-${theme}-${width}.png`, fullPage: true });
      for (const locale of ['fr', 'es', 'ja', 'ko', 'ru', 'zh']) {
        await page.evaluate((l) => window.fixture.i18n.setLocale(l), locale);
        await page.waitForTimeout(50);
        assert.doesNotMatch(await line.innerText(), /Looking for a provider/, `${locale}: said in the owner's language`);
      }
      await page.evaluate(() => window.fixture.i18n.setLocale('en'));
      await page.evaluate(async () => { window.search.release(); window.search.releaseOther(); await window.search.mine; await window.search.done; });
      await page.waitForTimeout(200);
      assert.equal(await page.locator('section.purchases').count(), 0, 'the search ended: the line goes');
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});
