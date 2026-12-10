import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const url = process.env.BONZAI_UI_URL;

// The launch step mounted alone, with the props agent creation gives it and spies for its actions.
async function mount(page, initial = {}, actions = {}) {
  await page.goto(url + '/src/assets/tokens.css');
  await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/guide.css"></head><body style="padding:20px"><div id="app"></div></body></html>');
  await page.evaluate(async ({ initial, actions }) => {
    // Vue as the component itself imports it, so the page holds one copy whatever the dependency cache says.
    const served = await (await fetch('/src/components/AgentLaunchStep.vue')).text();
    const { createApp, h, reactive } = await import(served.match(/from ["']([^"']*\/vue\.js[^"']*)["']/)[1]);
    const { default: Step } = await import('/src/components/AgentLaunchStep.vue');
    // The catalog as the component imports it: after an edit the server adds a version, and another URL is another instance.
    const { createI18nPlugin, i18n } = await import(served.match(/from ["']([^"']*\/i18n\/index\.js[^"']*)["']/)[1]);
    const { vTip } = await import('/src/services/guide/tooltip.js');
    i18n.setLocale('en');
    window.i18n = i18n;
    const state = reactive({ agent: { id: 'local', name: 'Rose' }, connected: false, attached: false, owned: false, ready: false, token: null, generating: false, ...initial });
    window.state = state; window.events = [];
    const fail = (name) => actions[name] ? () => { throw new Error(actions[name]); } : null;
    createApp({ render: () => h(Step, { ...state, loadSlots: async () => [{ tokenId: '7', name: '' }], network: 'Robinhood', configured: true, symbol: 'ROSE',
      connect: () => { state.connected = true; },
      attach: fail('attach') || (async (id) => { state.agent.tokenId = id; state.attached = true; state.owned = true; window.events.push('attach'); }),
      publish: () => { state.ready = true; window.events.push('identity'); },
      launch: () => { state.token = '0x123'; window.events.push('launch'); },
      startRoleplay: () => window.events.push('roleplay') }) })
      .use(createI18nPlugin()).directive('tip', vTip).mount('#app');
  }, { initial, actions });
}
// What assistive technology reads as a control's description: the text of the nodes its aria-describedby names.
const described = (locator) => locator.evaluate((element) => (element.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.textContent || '').join(' ').trim());
const button = (page, name) => page.getByRole('button', { name, exact: true });
// The step's filled buttons. One per state, its next usable action (review 31): Launch once the slot is attached and
// the identity published; else the slot being bought or attached; else Start roleplay once the agent is saved; none
// while the creator leads (no agent yet, or one being generated or saved).
const filled = (page) => page.evaluate(() => [...document.querySelectorAll('.bz-btn')].filter((b) => b.matches('.bz-btn--primary, .bz-btn--agent-cta'))
  .map((b) => [...b.childNodes].filter((n) => !n.classList?.contains('material-symbols-outlined')).map((n) => n.textContent).join('').trim()));

test('step 3 separates slot attachment, identity, atomic issuance and wallet-free roleplay, and says why each step waits', { skip: !url, timeout: 60000 }, async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 430, height: 1100 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await mount(page);
    // Saved, the agent can be talked to: that leads; Launch is far off and drawn as such.
    assert.deepEqual(await filled(page), ['Start roleplay']);
    // Before a slot is attached, the onchain steps are off and name the step that comes first.
    assert.equal(await described(button(page, 'Launch token + pool')), 'Attach a slot first.');
    assert.equal(await described(button(page, 'Update onchain identity')), 'Attach a slot first.');
    await button(page, 'Start roleplay').click();
    assert.deepEqual(await page.evaluate(() => window.events), ['roleplay']);
    assert.ok(await button(page, 'Launch token + pool').isDisabled());
    await button(page, 'Connect wallet').click();
    const slot = page.getByRole('combobox', { name: 'Agent slot' });
    assert.ok(await slot.isDisabled());
    assert.equal(await described(slot), 'Find your slots first.');
    await button(page, 'Find my slots').click();
    assert.deepEqual(await filled(page), ['Start roleplay']);
    // A slot under review: confirming the purchase leads, and Cancel puts it back.
    await page.evaluate(() => { document.querySelector('.agent-launch-section').__vueParentComponent.setupState.sale = { priceDisplay: '0.1', reserveDisplay: '1', reason: '' }; });
    await button(page, 'Confirm purchase').waitFor();
    assert.deepEqual(await filled(page), ['Confirm purchase']);
    await button(page, 'Cancel').click();
    assert.deepEqual(await filled(page), ['Start roleplay']);
    // A slot chosen: attaching it leads.
    await slot.selectOption('7');
    assert.deepEqual(await filled(page), ['Attach slot']);
    await button(page, 'Attach slot').click();
    assert.ok(await button(page, 'Launch token + pool').isDisabled());
    assert.equal(await described(button(page, 'Launch token + pool')), 'Publish the identity first.');
    assert.deepEqual(await filled(page), ['Start roleplay'], 'attached but not published: Launch cannot run, so it does not lead');
    await button(page, 'Update onchain identity').click();
    // Attached and published: Launch is usable and the next step, so it leads instead of roleplay.
    assert.deepEqual(await filled(page), ['Launch token + pool']);
    await button(page, 'Launch token + pool').click();
    await page.getByText('Token and pool launched', { exact: true }).waitFor();
    assert.deepEqual(await filled(page), ['Start roleplay'], 'launched: talking to the agent leads again');
    assert.deepEqual(await page.evaluate(() => window.events), ['roleplay', 'attach', 'identity', 'launch']);
    assert.ok(await button(page, 'Update onchain identity').isDisabled());
    assert.equal(await described(button(page, 'Update onchain identity')), 'Identity is locked after token issuance.');
    // Every control left on screen says what it does or why it is off.
    for (const control of await page.locator('button, select, a').all()) assert.ok(await described(control), `${await control.innerText()} has a tooltip`);
    for (const theme of ['default', 'light']) {
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      for (const width of [360, 1200]) {
        await page.setViewportSize({ width, height: 1200 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${theme}/${width}: the step fits`);
      }
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// A slot purchase is money on chain: what became of it is the journal's to say, not the step's. After a restart the step
// shows a purchase still awaiting confirmation, blocks another, and settles it when checked; the network is stubbed.
test('a slot purchase awaiting confirmation outlives a restart, blocks another and settles when checked', { skip: !url, timeout: 60000 }, async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 430, height: 1100 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const KEY = 'bonzai.protocol.transactions.v1', hash = (n) => '0x' + n.toString(16).padStart(64, '0');
    const row = (n, agentId, nonce) => ({ originalHash: hash(n), hash: hash(n), from: '0x' + '1'.repeat(40), to: '0x' + '2'.repeat(40), status: 'pending', nonce, createdAt: 1000 + n, purpose: 'agentSlot', agentId });
    // Before the step exists: the purchase was submitted in an earlier run of the app.
    await page.goto(url + '/src/assets/tokens.css');
    const chain = await page.evaluate(async ({ KEY, rows }) => {
      const { CONFIG, ECONOMY_NETWORK_KEY } = await import('/src/config/web3.config.js');
      const chainId = String(CONFIG.networks[ECONOMY_NETWORK_KEY].chainId);
      localStorage.setItem(KEY, JSON.stringify(rows.map((r) => ({ ...r, chainId }))));
      return { chainId, explorer: CONFIG.networks[ECONOMY_NETWORK_KEY].explorer };
    }, { KEY, rows: [row(1, 'local', 5)] });
    await mount(page, { connected: true });
    await page.evaluate(async (chainId) => {
      const step = await (await fetch('/src/components/AgentLaunchStep.vue')).text();
      const mint = await (await fetch(step.match(/from ["']([^"']*agentSlotMint\.js[^"']*)["']/)[1])).text();
      const { web3Service } = await import(mint.match(/from ["']([^"']*web3\.service\.js[^"']*)["']/)[1]);
      window.chain = { receipts: {}, nonce: 5 };
      web3Service.getProvider = async () => ({
        send: async (method) => { if (method === 'eth_chainId') return '0x' + Number(chainId).toString(16); throw new Error(method); },
        getTransactionReceipt: async (id) => window.chain.receipts[id] ?? null,
        getTransactionCount: async () => window.chain.nonce,
      });
    }, chain.chainId);
    const status = page.getByRole('status'), review = button(page, 'Review a new slot');
    await status.filter({ hasText: 'Confirmation pending. Check your wallet before another purchase.' }).waitFor();
    assert.equal(await status.getByRole('link').getAttribute('href'), `${chain.explorer}/tx/${hash(1)}`);
    assert.ok(await review.isDisabled(), 'no second purchase while one is unconfirmed');
    assert.equal(await described(review), 'Check the submitted transaction before another purchase.');
    // What to do if it never confirms is in the line's tip: the wallet that sent it can speed it up or cancel it.
    const said = status.locator('.agent-slot-status');
    assert.equal(await described(said), 'If it stays pending, speed it up or cancel it in your wallet, then check again here.');
    assert.equal(await said.getAttribute('tabindex'), '0', 'the tip is reached by keyboard');
    // Still on its way: it stays pending, and says so.
    await button(page, 'Check confirmation').click();
    await page.getByRole('alert').filter({ hasText: 'Still awaiting confirmation. Do not purchase again.' }).waitFor();
    assert.ok(await status.filter({ hasText: 'Confirmation pending' }).isVisible());
    // Mined: the step says the slot is minted, and finds it in the wallet.
    await page.evaluate((h) => { window.chain.receipts[h] = { hash: h, status: 1 }; }, hash(1));
    await button(page, 'Check confirmation').click();
    await status.filter({ hasText: 'Slot minted. Find your slots to attach it.' }).waitFor();
    assert.equal(await described(said), '', 'a settled purchase needs no tip');
    assert.equal(await button(page, 'Check confirmation').count(), 0);
    assert.equal(await page.getByRole('alert').count(), 0);
    assert.ok(!(await review.isDisabled()));
    assert.ok(!(await page.getByRole('combobox', { name: 'Agent slot' }).isDisabled()), 'the minted slot is found');
    assert.deepEqual(await page.evaluate((KEY) => JSON.parse(localStorage.getItem(KEY)).map((r) => [r.originalHash.slice(-1), r.status]), KEY), [['1', 'confirmed']], 'settled in the journal, for the next run too');
    // Another agent's purchase awaiting confirmation shows here as well, and blocks this one: one at a time.
    await page.evaluate(({ KEY, other }) => {
      localStorage.setItem(KEY, JSON.stringify([other, ...JSON.parse(localStorage.getItem(KEY))]));
      window.dispatchEvent(new Event('bonzai:protocol-transactions'));
    }, { KEY, other: { ...row(2, 'iris', 6), chainId: chain.chainId } });
    await status.filter({ hasText: 'Confirmation pending' }).waitFor();
    assert.equal(await status.getByRole('link').getAttribute('href'), `${chain.explorer}/tx/${hash(2)}`);
    assert.ok(await review.isDisabled());
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('roleplay waits for a generated, saved agent and says so', { skip: !url, timeout: 60000 }, async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 430, height: 1100 } });
    await mount(page, { agent: null });
    assert.ok(await button(page, 'Start roleplay').isDisabled());
    assert.equal(await described(button(page, 'Start roleplay')), 'Generate an agent first.');
    assert.deepEqual(await filled(page), [], 'the creator leads until there is an agent');
    await page.evaluate(() => { window.state.agent = { id: 'local', name: 'Rose' }; window.state.generating = true; });
    await page.waitForFunction(() => document.querySelector('footer button')?.getAttribute('aria-describedby'));
    assert.equal(await described(button(page, 'Start roleplay')), 'Wait until the agent is generated and saved.');
    assert.deepEqual(await filled(page), []);
    // An issuance being confirmed: checking it is secondary, and the agent can still be talked to.
    await page.evaluate(() => { Object.assign(window.state, { generating: false, attached: true, owned: true, ready: true, pending: true }); });
    await button(page, 'Check issuance').waitFor();
    assert.deepEqual(await filled(page), ['Start roleplay']);
  } finally { await browser.close(); }
});

test('a failed step says so plainly and keeps what the wallet said in a tip the keyboard reaches', { skip: !url, timeout: 60000 }, async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 430, height: 1100 } });
    const raw = 'execution reverted: 0xdeadbeef (action="estimateGas", code=CALL_EXCEPTION)';
    await mount(page, { connected: true }, { attach: raw });
    await button(page, 'Find my slots').click();
    await page.getByRole('combobox', { name: 'Agent slot' }).selectOption('7');
    await button(page, 'Attach slot').click();
    const alert = page.getByRole('alert');
    assert.equal((await alert.innerText()).trim(), 'The slot could not be attached. Try again.');
    assert.ok(!(await page.locator('body').innerText()).includes('execution reverted'), 'The raw error is not on screen');
    assert.equal(await alert.getAttribute('tabindex'), '0');
    assert.match(await described(alert), /execution reverted: 0xdeadbeef/);
  } finally { await browser.close(); }
});

test('the launch step speaks the reader’s language, its reasons included', { skip: !url, timeout: 60000 }, async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 430, height: 1100 } });
    await mount(page);
    await page.evaluate(() => window.i18n.setLocale('fr'));
    const launch = button(page, 'Lancer le jeton + le pool');
    await launch.waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('[id]')].some((node) => node.textContent === 'Associez d’abord un emplacement.'));
    assert.equal(await described(launch), 'Associez d’abord un emplacement.');
    assert.ok(await button(page, 'Lancer le jeu de rôle').isVisible());
  } finally { await browser.close(); }
});
