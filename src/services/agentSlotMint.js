import { ethers } from 'ethers';
import { CONFIG, ECONOMY_NETWORK_KEY } from '../config/web3.config.js';
import { web3Service } from './web3.service.js';
import { BonzaiSmartAgentsABI } from '../contracts/abi/BonzaiSmartAgents.abi.js';
import { confirmedReceipt } from './transactionReceipt.js';
import { listTransactions, recordTransaction, refreshTransaction, assertNoPendingPayment } from './transactionJournal.js';

// A slot purchase is money on chain, so what became of it is kept in the transaction journal on this device, with the
// agent it was bought for: not in a screen that navigation or a restart would lose.
export const SLOT_PURCHASE = 'agentSlot';
const economyChain = () => String(CONFIG.networks[ECONOMY_NETWORK_KEY].chainId);
const slotCollection = () => String(CONFIG.smartAgentIssuance?.contractAddress || '').toLowerCase();
const MINT_SLOTS = new ethers.Interface(BonzaiSmartAgentsABI).getFunction('mintSlots').selector.toLowerCase();
/**
 * What a journaled transaction was, for the slot purchases: 'slot', 'other', or 'unknown'. Its purpose says it; a row
 * journaled before purposes were kept has none, and the slot collection also receives an agent's identity and token
 * issuance, so it is a purchase only if it called mintSlots. Without the function it called, it is unknown: shown and
 * checked, and never said to have minted a slot.
 */
export function slotKind(row) {
  if (row?.purpose) return row.purpose === SLOT_PURCHASE ? 'slot' : 'other';
  if (!slotCollection() || typeof row?.to !== 'string' || row.to.toLowerCase() !== slotCollection()) return 'other';
  if (typeof row.selector === 'string' && row.selector) return row.selector.toLowerCase() === MINT_SLOTS ? 'slot' : 'other';
  return 'unknown';
}
const slotPurchases = () => listTransactions(economyChain()).filter(row => slotKind(row) !== 'other');
// A purchase is the account's that sent it: another account's neither shows nor blocks, as the wallet's own guard
// (assertNoPendingPayment) blocks only the account that sent it. Checking settles every account's.
const sentBy = wallet => ethers.isAddress(wallet || '') ? slotPurchases().filter(row => row.from?.toLowerCase() === wallet.toLowerCase()) : [];
/** The agent's latest slot purchase by this account, whatever its status. */
export const slotPurchaseFor = (agentId, wallet = web3Service.state.walletAddress) => (agentId && sentBy(wallet).find(row => row.agentId === agentId)) || null;
/** This account's slot purchase still awaiting confirmation, whichever agent it is for: no other starts until it settles. */
export const pendingSlotPurchase = (wallet = web3Service.state.walletAddress) => sentBy(wallet).find(row => row.status === 'pending') || null;
/** A slot purchase by its first hash, as the journal has it now. */
export const slotPurchase = originalHash => (originalHash && slotPurchases().find(row => row.originalHash === originalHash)) || null;
// Why the last check could not read a purchase's receipt, by its first hash, until a check reads it.
const unread = new Map();
export const slotCheckFailure = row => (row && unread.get(row.originalHash)) || null;
let checking = null;
/** Asks the network what became of every slot purchase still pending, and journals the answer. One check at a time.
 * A receipt that cannot be read leaves its purchase pending, with the reason, and the others are still checked. */
export function checkSlotPurchases() {
  checking ||= (async () => {
    if (!slotPurchases().some(row => row.status === 'pending' || slotKind(row) === 'unknown')) return;
    const provider = await web3Service.getProvider(ECONOMY_NETWORK_KEY);
    // A row with no purpose and no function: the network still has its calldata, which says whether it bought a slot.
    for (const row of slotPurchases().filter(row => slotKind(row) === 'unknown')) {
      let data;
      try { data = (await provider.getTransaction(row.hash))?.data; } catch { data = undefined; }
      if (typeof data === 'string' && data.length >= 10) recordTransaction(row, row.status, undefined, { selector: data.slice(0, 10).toLowerCase() });
    }
    for (const row of slotPurchases().filter(row => row.status === 'pending')) {
      try { await settleSlotPurchase(row, provider); unread.delete(row.originalHash); }
      catch (error) { unread.set(row.originalHash, String(error?.message || error)); }
    }
    globalThis.window?.dispatchEvent(new Event('bonzai:protocol-transactions'));
  })().finally(() => { checking = null; });
  return checking;
}
// No receipt, and the account has since used this nonce: the wallet replaced or dropped the purchase, and only the
// wallet's slots can say whether a replacement bought one. The receipt is read once more first, as it may have been
// mined in between.
async function settleSlotPurchase(row, provider) {
  if (await refreshTransaction(row, provider)) return;
  if (row.nonce == null || !row.from) return;
  if (Number(await provider.getTransactionCount(row.from, 'latest')) <= Number(row.nonce)) return;
  if (!(await refreshTransaction(row, provider))) recordTransaction(row, 'replaced');
}

export function slotSaleState({ start, end, now, supply, maxSupply, minted, limit, launcher }) {
  if (!ethers.isAddress(launcher || '') || launcher === ethers.ZeroAddress) return 'Token launcher is not configured.';
  if (!start || now < start) return 'The slot sale has not started.';
  if (BigInt(supply) >= BigInt(maxSupply)) return 'All slots have been minted.';
  if (BigInt(minted) >= BigInt(limit)) return 'This wallet has reached its slot mint limit.';
  return '';
}
export async function readSlotSale(wallet = web3Service.state.walletAddress) {
  const address = CONFIG.smartAgentIssuance?.contractAddress;
  if (!ethers.isAddress(address || '') || address === ethers.ZeroAddress) throw new Error('Agent slot minting is not configured on this network.');
  if (!ethers.isAddress(wallet || '')) throw new Error('Connect the wallet that will own the slot.');
  const provider = await web3Service.getProvider(ECONOMY_NETWORK_KEY);
  const contract = new ethers.Contract(address, BonzaiSmartAgentsABI, provider);
  const [price, reserve, start, end, supply, maxSupply, minted, limit, launcher, block] = await Promise.all([
    contract.MINT_PRICE(), contract.LP_RESERVE(), contract.mintStart(), contract.mintEnd(), contract.totalSupply(), contract.MAX_SUPPLY(), contract.mintedBy(wallet), contract.MAX_PER_WALLET(), contract.launcher(), provider.getBlock('latest'),
  ]);
  const reason = slotSaleState({ start: Number(start), end: Number(end), now: block.timestamp, supply, maxSupply, minted, limit, launcher });
  return { address, wallet, price: price.toString(), priceDisplay: ethers.formatEther(price), reserve: reserve.toString(), reserveDisplay: ethers.formatEther(reserve), reason, start: Number(start), end: Number(end), remaining: (limit - minted).toString() };
}
// One purchase per account reaches the wallet at a time. From before the guard until the purchase is journaled or the
// wallet refuses it, the journal cannot yet show it, so the guard alone would let a second through. The hold is the
// account's: another account's purchase never waits on it. It has no timeout, as a late answer from the wallet could
// still submit; after WALLET_PATIENCE the owner may stop waiting (stopWaitingForWallet), and the journal's guard
// still finds a purchase the wallet did send.
export const WALLET_PATIENCE = 2 * 60 * 1000;
const buying = new Map();
const accountOf = wallet => String(wallet || '').toLowerCase();
/** The account's purchase in the wallet's hands, not yet journaled: `{ since }`, or null. */
export const slotPurchaseInWallet = (wallet = web3Service.state.walletAddress) => buying.get(accountOf(wallet)) || null;
/** Stops waiting for the account's purchase in the wallet: the next one may go, as the owner checked the wallet. */
export function stopWaitingForWallet(wallet = web3Service.state.walletAddress) {
  const hold = buying.get(accountOf(wallet));
  if (!hold) return;
  buying.delete(accountOf(wallet));
  hold.stop();
}
export async function mintAgentSlot(reviewed, { agentId = '' } = {}) {
  const account = accountOf(reviewed?.wallet);
  if (buying.has(account)) throw Object.assign(new Error('Another slot purchase is waiting for the wallet.'), { confirmationPending: true });
  let stop;
  const stopped = new Promise(resolve => { stop = resolve; });
  const hold = { since: Date.now(), stop };
  buying.set(account, hold);
  let waiting;
  try {
    // Stopped by the owner, the purchase is no longer waited for here; whatever the wallet does is the journal's.
    const submitted = await Promise.race([submitSlotPurchase(reviewed, agentId), stopped.then(() => null)]);
    if (!submitted) throw Object.assign(new Error('Stopped waiting for the wallet.'), { stoppedWaiting: true });
    ({ waiting } = submitted);
  } finally { if (buying.get(account) === hold) buying.delete(account); }
  const receipt = await waiting;
  return { transactionHash: receipt.hash };
}
// Resolves once the wallet has submitted the purchase and the journal has it, with the wait for its receipt.
async function submitSlotPurchase(reviewed, agentId) {
  await web3Service.switchNetwork(ECONOMY_NETWORK_KEY);
  const signer = await (await web3Service.getBrowserProvider()).getSigner();
  const wallet = await signer.getAddress();
  if (wallet.toLowerCase() !== reviewed.wallet.toLowerCase()) throw new Error('Wallet changed. Review the slot purchase again.');
  const current = await readSlotSale(wallet);
  if (current.reason) throw new Error(current.reason);
  if (['address', 'price', 'reserve', 'start', 'end'].some(key => String(current[key]) !== String(reviewed[key]))) throw new Error('Slot sale terms changed. Review them again.');
  // One awaiting confirmation may yet go through: another now could buy a slot twice.
  // An identity or token issuance the journal knows of is not a payment: it does not hold this one.
  await assertNoPendingPayment(economyChain(), wallet, await web3Service.getProvider(ECONOMY_NETWORK_KEY), [current.address], row => slotKind(row) !== 'other');
  const activeSigner = await (await web3Service.getBrowserProvider()).getSigner();
  if ((await activeSigner.getAddress()).toLowerCase() !== wallet.toLowerCase()) throw new Error('Wallet changed. Review the slot purchase again.');
  const contract = new ethers.Contract(current.address, BonzaiSmartAgentsABI, activeSigner);
  const transaction = await contract.mintSlots(1, { value: BigInt(current.price) });
  // confirmedReceipt journals the submission before it waits: its promise is handed back unawaited, so the lock can go
  // while the receipt is awaited. Marked handled here, as it may settle before the caller awaits it.
  const waiting = confirmedReceipt(transaction, { purpose: SLOT_PURCHASE, agentId });
  waiting.catch(() => {});
  return { waiting };
}
