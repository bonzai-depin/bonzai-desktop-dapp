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
const sent = [], receipts = new Map(), receiptReads = new Map();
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
};
// The wallet submits: the transaction has a hash and a nonce before anything is confirmed.
const signer = { provider, getAddress: async () => wallet, sendTransaction: async tx => { sent.push(tx); return { ...tx, hash: hash(sent.length), from: wallet, nonce: sent.length + 4, chainId: BigInt(chainId) }; } };
globalThis.__slotWeb3 = { state: { walletAddress: wallet }, getProvider: async () => provider, switchNetwork: async () => {}, getBrowserProvider: async () => ({ getSigner: async () => signer }) };
const url = new URL('../src/services/agentSlotMint.js', import.meta.url);
let source = (await readFile(url, 'utf8')).replace(/^import \{ web3Service \} from .*;$/m, 'const web3Service=globalThis.__slotWeb3;');
source = source.replace(/from ['"]([^'"]+)['"]/g, (_, spec) => `from '${spec.startsWith('.') ? new URL(spec, url).href : import.meta.resolve(spec)}'`);
const { readSlotSale, mintAgentSlot, slotPurchaseFor, pendingSlotPurchase, checkSlotPurchases, slotCheckFailure } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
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
test('a slot purchase journaled without its purpose shows, blocks the next, and settles when checked', async () => {
  recordTransaction({ hash: hash(21), from: wallet, to: collection, chainId, nonce: 11 }, 'pending');
  assert.equal(pendingSlotPurchase().hash, hash(21), 'shown as this account\'s purchase awaiting confirmation');
  const before = sent.length;
  await assert.rejects(mintAgentSlot(await readSlotSale(wallet), { agentId: 'rose' }), error => error.confirmationPending && error.transactionHash === hash(21));
  assert.equal(sent.length, before, 'nothing reached the wallet');
  receipts.set(hash(21), { hash: hash(21), status: 1 });
  await checkSlotPurchases();
  assert.equal(stored(hash(21)).status, 'confirmed');
  assert.equal(pendingSlotPurchase(), null);
  // Settled, the next purchase reaches the wallet.
  receiptFails = true;
  await assert.rejects(mintAgentSlot(await readSlotSale(wallet), { agentId: 'rose' }), error => error.confirmationPending && error.transactionHash === hash(before + 1));
  receiptFails = false;
  assert.equal(sent.length, before + 1);
  receipts.set(hash(before + 1), { hash: hash(before + 1), status: 1 });
  await checkSlotPurchases();
  assert.equal(pendingSlotPurchase(), null);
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
