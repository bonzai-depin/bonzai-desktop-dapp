import './helpers/local-host.mjs';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { guardLocalServers } from './helpers/local-servers.mjs';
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
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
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
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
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
      // The account that sent it is connected: only its own purchases show.
      web3Service.state.__v_raw.walletAddress = '0x' + '1'.repeat(40);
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

// The step with the network and the wallet stubbed: `rows` already journaled, `account` connected. The wallet answers
// through window.chain.wallet, and a receipt listed in window.chain.unreadable cannot be read. The service shows its
// state read-only; the account is set on the reactive state behind it (`__v_raw`), as a wallet's account change does.
const A = '0x' + '1'.repeat(40), B = '0x' + '3'.repeat(40), COLLECTION = '0x' + '2'.repeat(40);
const KEY = 'bonzai.protocol.transactions.v1', hash = (n) => '0x' + n.toString(16).padStart(64, '0');
async function mountWithChain(page, rows, account) {
  await page.goto(url + '/src/assets/tokens.css');
  const chainId = await page.evaluate(async ({ KEY, rows }) => {
    const { CONFIG, ECONOMY_NETWORK_KEY } = await import('/src/config/web3.config.js');
    const chainId = String(CONFIG.networks[ECONOMY_NETWORK_KEY].chainId);
    localStorage.setItem(KEY, JSON.stringify(rows.map((r) => ({ ...r, chainId }))));
    return chainId;
  }, { KEY, rows });
  await mount(page, { connected: true });
  await page.evaluate(async ({ chainId, account, COLLECTION }) => {
    const step = await (await fetch('/src/components/AgentLaunchStep.vue')).text();
    const mintUrl = step.match(/from ["']([^"']*agentSlotMint\.js[^"']*)["']/)[1];
    const mint = await (await fetch(mintUrl)).text();
    const at = (name) => mint.match(new RegExp(`from ["']([^"']*${name}[^"']*)["']`))[1];
    const { web3Service } = await import(at('web3\\.service\\.js'));
    const { CONFIG } = await import(at('web3\\.config\\.js'));
    const { ethers } = await import(at('/ethers'));
    const { BonzaiSmartAgentsABI } = await import(at('BonzaiSmartAgents\\.abi\\.js'));
    window.slotMint = await import(mintUrl);
    CONFIG.smartAgentIssuance.contractAddress = COLLECTION;
    const iface = new ethers.Interface(BonzaiSmartAgentsABI), hash = (n) => '0x' + n.toString(16).padStart(64, '0');
    // calls: what the network says each transaction called (its calldata), by hash; none for one it does not give.
    window.chain = { receipts: {}, unreadable: [], sent: 0, calls: {}, encode: (name, args) => iface.encodeFunctionData(name, args) };
    // By default the wallet submits (the first as hash 20), and the receipt cannot be read yet: the purchase is pending.
    window.chain.wallet = (tx) => { const id = hash(19 + window.chain.sent); window.chain.unreadable.push(id); return { ...tx, hash: id, from: web3Service.state.walletAddress, nonce: 19 + window.chain.sent, chainId: BigInt(chainId) }; };
    const provider = {
      send: async (method) => { if (method === 'eth_chainId') return '0x' + Number(chainId).toString(16); throw new Error(method); },
      getTransactionReceipt: async (id) => { if (window.chain.unreadable.includes(id)) throw new Error('RPC timeout'); return window.chain.receipts[id] ?? null; },
      getTransactionCount: async () => 0,
      getTransaction: async (id) => (window.chain.calls[id] ? { hash: id, data: window.chain.calls[id] } : null),
      getBlock: async () => ({ timestamp: 150 }),
      resolveName: async (name) => name,
      call: async ({ data }) => {
        const fn = iface.getFunction(data.slice(0, 10));
        const values = { MINT_PRICE: ethers.parseEther('2'), LP_RESERVE: ethers.parseEther('1'), mintStart: 100n, mintEnd: 200n, totalSupply: 10n, MAX_SUPPLY: 10000n, mintedBy: 0n, MAX_PER_WALLET: 3n, launcher: COLLECTION };
        return iface.encodeFunctionResult(fn, [values[fn.name]]);
      },
    };
    web3Service.getProvider = async () => provider;
    web3Service.switchNetwork = async () => {};
    web3Service.getBrowserProvider = async () => ({ getSigner: async () => ({ provider, getAddress: async () => web3Service.state.walletAddress, sendTransaction: async (tx) => { window.chain.sent++; return window.chain.wallet(tx); } }) });
    web3Service.state.__v_raw.walletAddress = account;
    window.web3Service = web3Service;
    window.dispatchEvent(new Event('bonzai:protocol-transactions'));
  }, { chainId, account, COLLECTION });
  return chainId;
}
const slotRow = (n, from, extra = {}) => ({ originalHash: hash(n), hash: hash(n), from, to: COLLECTION, status: 'pending', nonce: n, createdAt: 1000 + n, ...extra });
const pendingLine = (page, n) => page.getByRole('status').filter({ hasText: 'Confirmation pending' }).filter({ has: page.locator(`a[href$="/tx/${hash(n)}"]`) });

// Journaled before purposes were kept (review 35): the wallet's guard blocked the next purchase on it, and Confirm did
// nothing, with no line and no alert. Such a row has no purpose and no function: it shows, as what it was for is
// unknown, and a check reads its calldata from the network. A purchase (mintSlots) settles and the next one goes on.
const unknownPending = 'A transaction to the slot collection is awaiting confirmation; this device did not keep what it was for. Check your wallet before a purchase.';
test('a slot purchase journaled without its purpose shows as unknown, settles as a purchase once its calldata is read, and the next purchase reaches the wallet', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 430, height: 1100 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await mountWithChain(page, [slotRow(1, A)], A);
    const review = button(page, 'Review a new slot');
    await page.getByRole('status').filter({ hasText: unknownPending }).filter({ has: page.locator(`a[href$="/tx/${hash(1)}"]`) }).waitFor();
    assert.ok(await review.isDisabled(), 'it blocks the next purchase, and says which');
    await page.evaluate((h) => { window.chain.receipts[h] = { hash: h, status: 1 }; window.chain.calls[h] = window.chain.encode('mintSlots', [1]); }, hash(1));
    await button(page, 'Check confirmation').click();
    await page.getByRole('status').filter({ hasText: 'Slot minted. Find your slots to attach it.' }).waitFor();
    assert.ok(!(await page.getByRole('combobox', { name: 'Agent slot' }).isDisabled()), 'the minted slot is found');
    await review.click();
    await button(page, 'Confirm purchase').click();
    await pendingLine(page, 20).waitFor();
    assert.equal(await page.evaluate(() => window.chain.sent), 1, 'the next purchase reached the wallet');
    assert.equal(await page.getByRole('alert').count(), 0, 'awaiting confirmation is not a failure');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// Review 36: agent B's step showed agent A's identity publish, journaled without a purpose, as a pending purchase and
// then as "Slot minted". Read from the network, an identity publish is not a purchase and leaves the step; one whose
// calldata the network does not give settles as unknown, never as a slot minted.
test('an identity publish journaled without its purpose is never said to have minted a slot', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 430, height: 1100 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await mountWithChain(page, [slotRow(1, A)], A);
    const line = (n) => page.getByRole('status').filter({ has: page.locator(`a[href$="/tx/${hash(n)}"]`) });
    await line(1).filter({ hasText: unknownPending }).waitFor();
    await page.evaluate(({ h, wallet }) => { window.chain.receipts[h] = { hash: h, status: 1 }; window.chain.calls[h] = window.chain.encode('personalize', [1, 'ipfs://agent', 'Rose', 'ROSE', 'ipfs://rose.png', wallet]); }, { h: hash(1), wallet: A });
    await button(page, 'Check confirmation').click();
    await line(1).waitFor({ state: 'detached' });
    assert.equal(await page.getByRole('status').filter({ hasText: 'Slot minted. Find your slots to attach it.' }).count(), 0);
    assert.ok(!(await button(page, 'Review a new slot').isDisabled()), 'it does not hold a purchase');

    // One the network gives no calldata for: confirmed, and still unknown.
    await page.evaluate(({ KEY, row }) => { const rows = JSON.parse(localStorage.getItem(KEY)); rows.push({ ...row, chainId: rows[0].chainId }); localStorage.setItem(KEY, JSON.stringify(rows)); window.dispatchEvent(new Event('bonzai:protocol-transactions')); }, { KEY, row: slotRow(2, A) });
    await line(2).filter({ hasText: unknownPending }).waitFor();
    await page.evaluate((h) => { window.chain.receipts[h] = { hash: h, status: 1 }; }, hash(2));
    await button(page, 'Check confirmation').click();
    await line(2).filter({ hasText: 'This device did not keep what this transaction to the slot collection was for. Find your slots to see whether it bought one.' }).waitFor();
    assert.equal(await page.getByRole('status').filter({ hasText: 'Slot minted. Find your slots to attach it.' }).count(), 0, 'never said to have minted a slot');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// The wallet's guard blocks only the account that sent a purchase: another account's neither shows nor blocks. A
// purchase the step had not yet shown still stops the next one, and then shows; one still in the wallet's hands, not
// yet journaled, is said in words, and the step shows it once the wallet submits it.
test('only the connected account\'s slot purchase shows and blocks; a blocked purchase shows why; one in the wallet\'s hands says so', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 430, height: 1100 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await mountWithChain(page, [slotRow(2, A, { purpose: 'agentSlot', agentId: 'iris' })], B);
    const review = button(page, 'Review a new slot'), confirm = button(page, 'Confirm purchase');
    await review.waitFor();
    assert.equal(await page.getByRole('status').count(), 0, 'another account\'s purchase does not show');
    assert.ok(!(await review.isDisabled()), 'nor block');
    await page.evaluate((a) => { window.web3Service.state.__v_raw.walletAddress = a; }, A);
    await pendingLine(page, 2).waitFor();
    assert.ok(await review.isDisabled(), 'the account that sent it sees it');
    await page.evaluate((b) => { window.web3Service.state.__v_raw.walletAddress = b; }, B);
    await page.getByRole('status').first().waitFor({ state: 'detached' });
    // Journaled where this step could not see it: Confirm is stopped by it, and the step shows it.
    await review.click();
    await page.evaluate(({ KEY, row }) => localStorage.setItem(KEY, JSON.stringify([{ ...row, chainId: JSON.parse(localStorage.getItem(KEY))[0].chainId }, ...JSON.parse(localStorage.getItem(KEY))])), { KEY, row: slotRow(3, B, { purpose: 'agentSlot' }) });
    await confirm.click();
    await pendingLine(page, 3).waitFor();
    assert.equal(await page.evaluate(() => window.chain.sent), 0, 'nothing reached the wallet');
    assert.equal(await page.getByRole('alert').count(), 0);
    await page.evaluate((h) => { window.chain.receipts[h] = { hash: h, status: 1 }; }, hash(3));
    await button(page, 'Check confirmation').click();
    await page.getByRole('status').filter({ hasText: 'Slot minted.' }).waitFor();
    // Another purchase is in the wallet's hands: Confirm says so, and its line shows once the wallet submits it.
    await review.click();
    await page.evaluate(async () => {
      const submit = window.chain.wallet;
      window.chain.wallet = (tx) => new Promise((resolve) => { window.releaseWallet = () => resolve(submit(tx)); });
      window.first = window.slotMint.mintAgentSlot(await window.slotMint.readSlotSale(), { agentId: 'iris' }).catch((e) => e);
    });
    await page.waitForFunction(() => window.releaseWallet);
    await confirm.click();
    await page.getByRole('status').filter({ hasText: 'Another slot purchase is waiting in your wallet. Confirm or reject it there first.' }).waitFor();
    assert.equal(await page.evaluate(() => window.chain.sent), 1, 'one purchase reached the wallet');
    await page.evaluate(() => window.releaseWallet());
    await pendingLine(page, 20).waitFor();
    assert.equal(await page.getByRole('status').filter({ hasText: 'waiting in your wallet' }).count(), 0);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// Review 36, D2: a wallet that never answered held every purchase until the app restarted. The hold has no timeout,
// as a late answer could still submit; after two minutes the step offers to stop waiting, with a tip to check the
// wallet first. Stopping ends the wait without a failure, and a purchase the wallet sends late is still found.
test('a purchase the wallet does not answer can be stopped after two minutes, and a late one is still found', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 430, height: 1100 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.clock.install();
    await mountWithChain(page, [], A);
    await page.evaluate(() => { const submit = window.chain.wallet; window.chain.wallet = (tx) => new Promise((resolve) => { window.answer = () => resolve(submit(tx)); }); });
    await button(page, 'Review a new slot').click();
    await button(page, 'Confirm purchase').click();
    await page.waitForFunction(() => window.answer);
    const stop = button(page, 'Stop waiting');
    await page.clock.runFor(60000);
    assert.equal(await stop.count(), 0, 'not before two minutes');
    assert.ok(await button(page, 'Confirm purchase').isDisabled(), 'the step waits for the wallet');
    await page.clock.runFor(61000);
    await stop.waitFor();
    assert.match(await described(stop), /Check your wallet first: a purchase it already sent will still be found\./);
    await stop.click();
    await stop.waitFor({ state: 'detached' });
    assert.ok(!(await button(page, 'Confirm purchase').isDisabled()), 'the step no longer waits');
    assert.equal(await page.getByRole('alert').count(), 0, 'stopping is not a failure');
    // The wallet answers late: the purchase is journaled, shows pending and holds the next.
    await page.evaluate(() => window.answer());
    await pendingLine(page, 20).waitFor();
    assert.ok(await button(page, 'Review a new slot').isDisabled());

    // Review 36: the transaction link read 4.34:1 on the panel and 4.10 on a card in the accent; the steps sat 24 px
    // apart. The link reads at 4.5:1 or more on what is behind it, in every theme, and the steps are 32 px apart.
    const themes = [...new Set([...readFileSync(new URL('../src/assets/themes.css', import.meta.url), 'utf8').matchAll(/data-theme=["']([a-z0-9-]+)["']/g)].map((m) => m[1]))];
    assert.ok(themes.length > 20, 'every theme');
    const link = pendingLine(page, 20).locator('a');
    const low = [];
    for (const theme of themes) {
      const ratio = await link.evaluate((element, theme) => {
        document.documentElement.dataset.theme = theme;
        const context = document.createElement('canvas').getContext('2d');
        const luminance = (color) => {
          context.clearRect(0, 0, 1, 1); context.fillStyle = color; context.fillRect(0, 0, 1, 1);
          return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
        };
        let behind = element, bg = 'rgba(0, 0, 0, 0)';
        while (behind && (bg = getComputedStyle(behind).backgroundColor).match(/rgba\(.*, 0\)$|transparent/)) behind = behind.parentElement;
        const values = [luminance(getComputedStyle(element).color), luminance(behind ? bg : getComputedStyle(document.documentElement).getPropertyValue('--bz-canvas'))].sort((x, y) => y - x);
        return (values[0] + 0.05) / (values[1] + 0.05);
      }, theme);
      if (ratio < 4.5) low.push(`${theme} ${ratio.toFixed(2)}`);
    }
    assert.deepEqual(low, [], 'the transaction link reads at 4.5:1 or more');
    const gaps = await page.locator('.agent-next__steps > li').evaluateAll((items) => items.slice(1).map((item, i) => Math.round(item.getBoundingClientRect().top - items[i].getBoundingClientRect().bottom)));
    assert.ok(gaps.length >= 2 && gaps.every((gap) => gap === 32), `the steps are 32 px apart: ${gaps}`);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// Review 36, D2: the hold on a purchase in the wallet's hands is the account's. Another account connected meanwhile
// is not held by it: it buys, and its own purchase reaches the wallet.
test('a purchase in the wallet\'s hands does not hold another account', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 430, height: 1100 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await mountWithChain(page, [], A);
    await page.evaluate(() => { const submit = window.chain.wallet; window.chain.wallet = (tx) => { window.chain.wallet = submit; return new Promise(() => {}); }; });
    await button(page, 'Review a new slot').click();
    await button(page, 'Confirm purchase').click();
    await page.waitForFunction(() => window.chain.sent === 1);
    assert.ok(await button(page, 'Review a new slot').isDisabled(), 'the account that sent it waits');
    await page.evaluate((b) => { window.web3Service.state.__v_raw.walletAddress = b; }, B);
    const review = button(page, 'Review a new slot');
    await page.waitForFunction(() => ![...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Review a new slot')?.disabled);
    await review.click();
    await button(page, 'Confirm purchase').click();
    // The wallet's second submission: hash 21.
    await pendingLine(page, 21).waitFor();
    assert.equal(await page.evaluate(() => window.chain.sent), 2, 'the other account\'s purchase reached the wallet');
    assert.equal(await page.getByRole('alert').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// A receipt the network will not give is a failed check, in the screen's words, with what the network said in the
// tip; the purchase stays pending, and the next check settles it.
test('a slot purchase whose receipt cannot be read stays pending, and the check says why in its tip', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 430, height: 1100 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await mountWithChain(page, [slotRow(4, A, { purpose: 'agentSlot', agentId: 'local' })], A);
    await pendingLine(page, 4).waitFor();
    await page.evaluate((h) => window.chain.unreadable.push(h), hash(4));
    await button(page, 'Check confirmation').click();
    const alert = page.getByRole('alert');
    await alert.filter({ hasText: 'The confirmation could not be checked. Try again.' }).waitFor();
    assert.match(await described(alert), /RPC timeout/, 'what the network said is in the tip');
    assert.ok(await pendingLine(page, 4).isVisible(), 'it stays pending');
    await page.evaluate((h) => { window.chain.unreadable = []; window.chain.receipts[h] = { hash: h, status: 1 }; }, hash(4));
    await button(page, 'Check confirmation').click();
    await page.getByRole('status').filter({ hasText: 'Slot minted.' }).waitFor();
    assert.equal(await alert.count(), 0);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('roleplay waits for a generated, saved agent and says so', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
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
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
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
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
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
