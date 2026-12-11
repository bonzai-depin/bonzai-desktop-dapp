import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ethers } from 'ethers';
import { CONFIG, ECONOMY_NETWORK_KEY } from '../src/config/web3.config.js';
import { BonzaiSmartAgentsABI } from '../src/contracts/abi/BonzaiSmartAgents.abi.js';

// A slot purchase is money on chain. It is journaled with its agent the moment the wallet submits it, a second one
// waits while it is unconfirmed, and checking it later settles it as the network says, whatever became of the screen
// that sent it: navigation and restarts lose nothing, because none of it lives in a component.
const KEY = 'bonzai.protocol.transactions.v1';
const saved = new Map();
globalThis.localStorage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, String(value)) };
const chainId = CONFIG.networks[ECONOMY_NETWORK_KEY].chainId;
const wallet = '0x' + '1'.repeat(40), collection = '0x' + '2'.repeat(40);
const hash = n => '0x' + n.toString(16).padStart(64, '0');
const iface = new ethers.Interface(BonzaiSmartAgentsABI);
const sent = [], receipts = new Map(), receiptReads = new Map(), transactions = new Map();
let receiptFails = false, accountNonce = 0;
const provider = {
  getBlock: async () => ({ timestamp: 150 }),
  call: async ({ data }) => {
    const fn = iface.getFunction(data.slice(0, 10));
    const values = { MINT_PRICE: ethers.parseEther('2'), LP_RESERVE: ethers.parseEther('1'), mintStart: 100n, mintEnd: 200n, totalSupply: 10n, MAX_SUPPLY: 10000n, mintedBy: 0n, MAX_PER_WALLET: 3n, launcher: wallet };
    return iface.encodeFunctionResult(fn, [values[fn.name]]);
  },
  send: async method => { if (method === 'eth_chainId') return '0x' + chainId.toString(16); throw new Error(`unexpected ${method}`); },
  getTransactionReceipt: async id => {
    receiptReads.set(id, (receiptReads.get(id) || 0) + 1);
    if (receiptFails) throw new Error('RPC timeout');
    const receipt = receipts.get(id);
    return typeof receipt === 'function' ? receipt() : receipt ?? null;
  },
  getTransactionCount: async () => accountNonce,
  // What the network says a transaction called, by hash (its calldata).
  getTransaction: async id => transactions.get(id) ?? null,
};
// The wallet submits: the transaction has a hash and a nonce before anything is confirmed. `account` is the one the
// wallet has connected; `walletGate`, when set, holds the next submission until it resolves (a wallet not answering).
let account = wallet, walletGate = null;
const signer = { provider, getAddress: async () => account, sendTransaction: async tx => {
  const gate = walletGate; walletGate = null; if (gate) await gate;
  sent.push(tx); return { ...tx, hash: hash(sent.length), from: account, nonce: sent.length + 4, chainId: BigInt(chainId) };
} };
globalThis.__slotWeb3 = { state: { walletAddress: wallet }, getProvider: async () => provider, switchNetwork: async () => {}, getBrowserProvider: async () => ({ getSigner: async () => signer }) };
const url = new URL('../src/services/agentSlotMint.js', import.meta.url);
let source = (await readFile(url, 'utf8')).replace(/^import \{ web3Service \} from .*;$/m, 'const web3Service=globalThis.__slotWeb3;');
source = source.replace(/from ['"]([^'"]+)['"]/g, (_, spec) => `from '${spec.startsWith('.') ? new URL(spec, url).href : import.meta.resolve(spec)}'`);
const { readSlotSale, mintAgentSlot, slotPurchaseFor, pendingSlotPurchase, checkSlotPurchases, slotCheckFailure, slotKind, slotPurchaseInWallet, stopWaitingForWallet, WALLET_PATIENCE } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const { recordTransaction } = await import('../src/services/transactionJournal.js');
CONFIG.smartAgentIssuance.contractAddress = collection;
const stored = id => JSON.parse(saved.get(KEY) || '[]').find(row => row.originalHash === id);

test('a slot purchase is kept on the device with its agent from the moment the wallet submits it', async () => {
  const review = await readSlotSale(wallet);
  receiptFails = true;
  await assert.rejects(mintAgentSlot(review, { agentId: 'rose' }), error => error.confirmationPending && error.transactionHash === hash(1));
  receiptFails = false;
  const row = stored(hash(1));
  assert.deepEqual({ status: row.status, purpose: row.purpose, agentId: row.agentId, from: row.from, nonce: row.nonce, chainId: row.chainId },
    { status: 'pending', purpose: 'agentSlot', agentId: 'rose', from: wallet, nonce: 5, chainId: String(chainId) }, 'saved, not only held in memory');
  assert.equal(slotPurchaseFor('rose').hash, hash(1));
  assert.equal(slotPurchaseFor('iris'), null, 'it is that agent\'s purchase');
  assert.equal(pendingSlotPurchase().hash, hash(1));
});

test('a second slot purchase waits while one is unconfirmed, whichever agent it is for', async () => {
  const before = sent.length;
  await assert.rejects(mintAgentSlot(await readSlotSale(wallet), { agentId: 'iris' }), /previous payment is still awaiting confirmation/);
  assert.equal(sent.length, before, 'nothing reached the wallet');
});

test('checking settles each pending slot purchase as the network says', async () => {
  const pending = (n, nonce, agentId) => recordTransaction({ hash: hash(n), from: wallet, to: collection, chainId, nonce }, 'pending', undefined, { purpose: 'agentSlot', agentId });
  pending(11, 7, 'a'); pending(12, 8, 'b'); pending(13, 9, 'c'); pending(14, 10, 'd'); pending(15, 6, 'e');
  // Sent elsewhere: not a slot purchase, and checking slot purchases leaves it alone.
  recordTransaction({ hash: hash(16), from: wallet, to: '0x' + '4'.repeat(40), chainId, nonce: 2 }, 'pending');
  receipts.set(hash(1), { hash: hash(1), status: 1 });
  receipts.set(hash(11), { hash: hash(11), status: 1 });
  receipts.set(hash(12), { hash: hash(12), status: 0 });
  // 13: no receipt, and the account has since used its nonce: the wallet replaced or dropped it.
  // 14: no receipt, and its nonce is the account's next: still on its way.
  accountNonce = 10;
  // 15: mined between the first read and the nonce check: it is confirmed, not replaced.
  let reads = 0;
  receipts.set(hash(15), () => (++reads > 1 ? { hash: hash(15), status: 1 } : null));
  const first = checkSlotPurchases(), again = checkSlotPurchases();
  assert.equal(first, again, 'a check already running is shared, not repeated');
  await first;
  assert.deepEqual([1, 11, 12, 13, 14, 15, 16].map(n => stored(hash(n)).status), ['confirmed', 'confirmed', 'reverted', 'replaced', 'pending', 'confirmed', 'pending']);
  assert.equal(receiptReads.get(hash(16)) || 0, 0);
  assert.equal(slotPurchaseFor('c').status, 'replaced');
  assert.equal(pendingSlotPurchase().hash, hash(14));
  receipts.set(hash(14), { hash: hash(14), status: 1 });
  await checkSlotPurchases();
  assert.equal(pendingSlotPurchase(), null, 'nothing is left to wait for');
});

// Journaled before purposes were kept (d9bb28b): the wallet's guard blocks on it all the same, so it is a slot
// purchase, shown and settled like the others. Before, it blocked the next purchase and nothing said why.
// A purchase journaled before purposes were kept has none. The slot collection also receives an agent's identity
// publish and its token issuance, so such a row is a purchase only if it called mintSlots.
const mintSlotsCall = iface.encodeFunctionData('mintSlots', [1]);
const personalizeCall = iface.encodeFunctionData('personalize', [1, 'ipfs://agent', 'Rose', 'ROSE', 'ipfs://rose.png', wallet]);
test('a slot purchase journaled without its purpose is one by the function it called: it shows, blocks the next, and settles', async () => {
  recordTransaction({ hash: hash(21), from: wallet, to: collection, chainId, nonce: 11, data: mintSlotsCall }, 'pending');
  assert.equal(stored(hash(21)).selector, mintSlotsCall.slice(0, 10), 'the function it called is journaled with it');
  assert.equal(slotKind(stored(hash(21))), 'slot');
  assert.equal(pendingSlotPurchase().hash, hash(21), 'shown as this account\'s purchase awaiting confirmation');
  const before = sent.length;
  await assert.rejects(mintAgentSlot(await readSlotSale(wallet), { agentId: 'rose' }), error => error.confirmationPending && error.transactionHash === hash(21));
  assert.equal(sent.length, before, 'nothing reached the wallet');
  receipts.set(hash(21), { hash: hash(21), status: 1 });
  await checkSlotPurchases();
  assert.equal(stored(hash(21)).status, 'confirmed');
  assert.equal(pendingSlotPurchase(), null);
  // Settled, the next purchase reaches the wallet, journaled with the function it calls.
  receiptFails = true;
  await assert.rejects(mintAgentSlot(await readSlotSale(wallet), { agentId: 'rose' }), error => error.confirmationPending && error.transactionHash === hash(before + 1));
  receiptFails = false;
  assert.equal(sent.length, before + 1);
  assert.equal(stored(hash(before + 1)).selector, mintSlotsCall.slice(0, 10));
  receipts.set(hash(before + 1), { hash: hash(before + 1), status: 1 });
  await checkSlotPurchases();
  assert.equal(pendingSlotPurchase(), null);
});

// Review 36: agent B's step showed agent A's identity publish, journaled without a purpose, as a pending purchase and
// then as "Slot minted". Now an identity publish or a token issuance is journaled with its purpose; a legacy row's
// calldata is read from the network when checked; and a row whose calldata cannot be read stays unknown.
test('an identity publish or token issuance to the slot collection is never taken for a slot purchase', async () => {
  // Journaled with their purposes, as the token service now sends them: neither shows nor holds a purchase.
  recordTransaction({ hash: hash(41), from: wallet, to: collection, chainId, nonce: 20 }, 'pending', undefined, { purpose: 'agentIdentity', agentId: 'rose' });
  recordTransaction({ hash: hash(42), from: wallet, to: collection, chainId, nonce: 21 }, 'pending', undefined, { purpose: 'agentToken', agentId: 'rose' });
  assert.equal(pendingSlotPurchase(), null);
  assert.equal(slotPurchaseFor('rose')?.originalHash === hash(41) || slotPurchaseFor('rose')?.originalHash === hash(42), false);
  const before = sent.length;
  receiptFails = true;
  await assert.rejects(mintAgentSlot(await readSlotSale(wallet), { agentId: 'lily' }), error => error.confirmationPending && error.transactionHash === hash(before + 1));
  receiptFails = false;
  assert.equal(sent.length, before + 1, 'a pending identity publish does not hold a purchase as a payment would');
  receipts.set(hash(before + 1), { hash: hash(before + 1), status: 1 });
  receipts.set(hash(41), { hash: hash(41), status: 1 }); receipts.set(hash(42), { hash: hash(42), status: 1 });
  await checkSlotPurchases();

  // A legacy identity publish: no purpose, no function journaled. Shown as unknown until a check reads its calldata.
  recordTransaction({ hash: hash(43), from: wallet, to: collection, chainId, nonce: 22 }, 'pending');
  assert.equal(slotKind(stored(hash(43))), 'unknown');
  assert.equal(pendingSlotPurchase().hash, hash(43), 'shown, as it may be a purchase');
  transactions.set(hash(43), { hash: hash(43), data: personalizeCall });
  receipts.set(hash(43), { hash: hash(43), status: 1 });
  await checkSlotPurchases();
  assert.equal(stored(hash(43)).selector, personalizeCall.slice(0, 10), 'the network said what it called');
  assert.equal(slotKind(stored(hash(43))), 'other');
  assert.equal(pendingSlotPurchase(), null, 'it was not a purchase: nothing shows');

  // One whose calldata the network does not give: unknown, settled by its receipt, never a slot purchase.
  recordTransaction({ hash: hash(44), from: wallet, to: collection, chainId, nonce: 23 }, 'pending');
  receipts.set(hash(44), { hash: hash(44), status: 1 });
  await checkSlotPurchases();
  assert.equal(stored(hash(44)).status, 'confirmed');
  assert.equal(slotKind(stored(hash(44))), 'unknown', 'confirmed, and still not said to have minted a slot');
});

test('every transaction the token service sends is journaled with what it is for', async () => {
  const service = await readFile(new URL('../src/services/companionToken.service.js', import.meta.url), 'utf8');
  const calls = service.match(/confirmedReceipt\([^)]*\)/g) || [];
  assert.ok(calls.length >= 2, 'its identity publish and its token issuance');
  for (const call of calls) assert.match(call, /purpose: (IDENTITY_PUBLISH|TOKEN_ISSUANCE)/, call);
  assert.match(service, /export const IDENTITY_PUBLISH = 'agentIdentity';/);
  assert.match(service, /export const TOKEN_ISSUANCE = 'agentToken';/);
});

// The wallet's guard blocks only the account that sent a purchase, so the screen does the same: another account's
// purchase neither shows nor blocks, and a check settles it all the same.
test('another account\'s slot purchase neither shows nor blocks, and checking settles it', async () => {
  const other = '0x' + '3'.repeat(40);
  recordTransaction({ hash: hash(31), from: other, to: collection, chainId, nonce: 1 }, 'pending', undefined, { purpose: 'agentSlot', agentId: 'iris' });
  assert.equal(pendingSlotPurchase(), null);
  assert.equal(slotPurchaseFor('iris'), null);
  assert.equal(pendingSlotPurchase(other).hash, hash(31), 'it is the other account\'s');
  assert.equal(pendingSlotPurchase(''), null, 'no account connected, none shows');
  const before = sent.length;
  receiptFails = true;
  await assert.rejects(mintAgentSlot(await readSlotSale(wallet), { agentId: 'rose' }), error => error.confirmationPending && error.transactionHash === hash(before + 1));
  receiptFails = false;
  assert.equal(sent.length, before + 1, 'this account\'s purchase reached the wallet');
  receipts.set(hash(31), { hash: hash(31), status: 1 });
  receipts.set(hash(before + 1), { hash: hash(before + 1), status: 1 });
  await checkSlotPurchases();
  assert.equal(stored(hash(31)).status, 'confirmed');
  assert.equal(pendingSlotPurchase(other), null);
});

// Until the wallet submits, the journal has nothing to show, so its guard cannot stop a purchase started meanwhile.
test('two slot purchases started together: one reaches the wallet, the other waits for it', async () => {
  const send = signer.sendTransaction;
  let release;
  const held = new Promise(resolve => { release = resolve; });
  signer.sendTransaction = async tx => { await held; return send(tx); };
  const review = await readSlotSale(wallet), before = sent.length;
  receiptFails = true;
  const first = mintAgentSlot(review, { agentId: 'rose' });
  await assert.rejects(mintAgentSlot(review, { agentId: 'iris' }), error => error.confirmationPending && !error.transactionHash);
  release();
  await assert.rejects(first, error => error.confirmationPending && error.transactionHash === hash(before + 1));
  assert.equal(sent.length, before + 1, 'one purchase reached the wallet');
  receiptFails = false;
  receipts.set(hash(before + 1), { hash: hash(before + 1), status: 1 });
  await checkSlotPurchases();
  // A prompt the wallet refuses frees the way as well.
  signer.sendTransaction = async () => { throw Object.assign(new Error('user rejected action'), { code: 'ACTION_REJECTED' }); };
  await assert.rejects(mintAgentSlot(review, { agentId: 'rose' }), /user rejected/);
  signer.sendTransaction = send;
  receiptFails = true;
  await assert.rejects(mintAgentSlot(review, { agentId: 'rose' }), error => error.confirmationPending && error.transactionHash === hash(before + 2));
  receiptFails = false;
  receipts.set(hash(before + 2), { hash: hash(before + 2), status: 1 });
  await checkSlotPurchases();
  assert.equal(pendingSlotPurchase(), null);
});

// One receipt the network will not give does not end the check: the others are still asked for.
test('a receipt that cannot be read leaves its purchase pending with the reason, and the others are still checked', async () => {
  const pending = n => recordTransaction({ hash: hash(n), from: wallet, to: collection, chainId, nonce: 30 + n }, 'pending', undefined, { purpose: 'agentSlot', agentId: `p${n}` });
  pending(41); pending(42); pending(43);
  // Two that cannot be read, around one that can: whatever order the journal gives, one fails before it.
  receipts.set(hash(41), () => { throw new Error('RPC timeout'); });
  receipts.set(hash(43), () => { throw new Error('RPC timeout'); });
  receipts.set(hash(42), { hash: hash(42), status: 1 });
  await checkSlotPurchases();
  assert.deepEqual([41, 42, 43].map(n => stored(hash(n)).status), ['pending', 'confirmed', 'pending']);
  assert.match(slotCheckFailure(stored(hash(41))), /RPC timeout/);
  assert.equal(slotCheckFailure(stored(hash(42))), null);
  receipts.set(hash(41), { hash: hash(41), status: 1 });
  receipts.set(hash(43), { hash: hash(43), status: 0 });
  await checkSlotPurchases();
  assert.deepEqual([41, 43].map(n => stored(hash(n)).status), ['confirmed', 'reverted']);
  assert.equal(slotCheckFailure(stored(hash(41))), null, 'read at last, the reason is gone');
});

// Review 36, D2: the hold on a purchase in the wallet's hands was the whole module's, with no way out: a wallet that
// never answered stopped every purchase, by any account, until the app restarted. It is the account's, has no
// timeout (a late answer could still submit), and after two minutes the owner may stop waiting; the journal's guard
// still finds a purchase the wallet did send.
test('a purchase in the wallet\'s hands holds only its account, and the owner may stop waiting for it', async () => {
  const other = '0x' + '5'.repeat(40);
  assert.equal(WALLET_PATIENCE, 120000, 'two minutes');
  let answer; walletGate = new Promise(resolve => { answer = resolve; });
  receiptFails = true;
  const first = mintAgentSlot(await readSlotSale(wallet), { agentId: 'rose' }).catch(error => error);
  await new Promise(resolve => setTimeout(resolve, 10));
  const held = slotPurchaseInWallet(wallet);
  assert.ok(held && held.since <= Date.now(), 'held, since it reached the wallet');
  await assert.rejects(mintAgentSlot(await readSlotSale(wallet), { agentId: 'iris' }), error => error.confirmationPending, 'the same account waits');
  // Another account: its purchase is not held by this one.
  account = other; globalThis.__slotWeb3.state.walletAddress = other;
  const before = sent.length;
  await assert.rejects(mintAgentSlot(await readSlotSale(other), { agentId: 'lily' }), error => error.confirmationPending && error.transactionHash === hash(before + 1));
  assert.equal(sent.length, before + 1, 'the other account\'s purchase reached the wallet');
  assert.equal(slotPurchaseInWallet(other), null);
  account = wallet; globalThis.__slotWeb3.state.walletAddress = wallet;
  // From here receipts read, as not yet mined.
  receiptFails = false;

  // The owner stops waiting: the hold goes, and the wait it held ends without a purchase said.
  stopWaitingForWallet(wallet);
  assert.equal(slotPurchaseInWallet(wallet), null);
  assert.equal((await first).stoppedWaiting, true);
  // The wallet answers late: what it sent is journaled, and the journal's guard holds the next purchase on it.
  answer();
  await new Promise(resolve => setTimeout(resolve, 10));
  const late = hash(before + 2);
  assert.equal(stored(late)?.status, 'pending', 'the late submission is journaled');
  const count = sent.length;
  await assert.rejects(mintAgentSlot(await readSlotSale(wallet), { agentId: 'iris' }), error => error.confirmationPending && error.transactionHash === late);
  assert.equal(sent.length, count, 'no second purchase reached the wallet');
  for (const id of [late, hash(before + 1)]) receipts.set(id, { hash: id, status: 1 });
  await checkSlotPurchases();
});

// Review 36, D3: one row whose addresses were not text, or a null, threw in the slot purchases, so the launch step
// could neither show a purchase nor buy one. Rows that cannot be read are skipped; the purchases around them still
// show, block and settle.
test('a journal row that cannot be read neither throws nor hides the slot purchases around it', async () => {
  const rows = JSON.parse(saved.get(KEY) || '[]');
  const good = { chainId: String(chainId), originalHash: hash(81), hash: hash(81), from: wallet, to: collection, status: 'pending', nonce: 81, createdAt: Date.now(), purpose: 'agentSlot', agentId: 'mira' };
  saved.set(KEY, JSON.stringify([null, 3, { ...good, originalHash: hash(82), hash: hash(82), from: 12 }, { ...good, originalHash: hash(83), hash: hash(83), to: 9, purpose: undefined }, { ...good, originalHash: hash(84), hash: hash(84), purpose: undefined, selector: 5 }, good, ...rows]));
  assert.equal(pendingSlotPurchase(wallet)?.originalHash, hash(81), 'the readable purchase shows and blocks');
  assert.equal(slotPurchaseFor('mira', wallet)?.originalHash, hash(81));
  await assert.rejects(mintAgentSlot(await readSlotSale(wallet), { agentId: 'mira' }), error => error.confirmationPending && error.transactionHash === hash(81));
  receipts.set(hash(81), { hash: hash(81), status: 1 });
  await checkSlotPurchases();
  assert.equal(stored(hash(81))?.status, 'confirmed', 'and settles');
  assert.equal(pendingSlotPurchase(wallet), null);
  // Read alone, what a row is for never throws either.
  assert.deepEqual([null, undefined, 4, {}, { to: 9 }, { to: collection, selector: 7 }].map(slotKind), ['other', 'other', 'other', 'other', 'other', 'unknown']);
});
