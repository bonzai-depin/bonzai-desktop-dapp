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
const slotPurchases = () => listTransactions(economyChain()).filter(row => row.purpose === SLOT_PURCHASE);
/** The agent's latest slot purchase, whatever its status. */
export const slotPurchaseFor = agentId => (agentId && slotPurchases().find(row => row.agentId === agentId)) || null;
/** A slot purchase still awaiting confirmation, whichever agent it is for: no other starts until it settles. */
export const pendingSlotPurchase = () => slotPurchases().find(row => row.status === 'pending') || null;
let checking = null;
/** Asks the network what became of every slot purchase still pending, and journals the answer. One check at a time. */
export function checkSlotPurchases() {
  checking ||= (async () => {
    const pending = slotPurchases().filter(row => row.status === 'pending');
    if (!pending.length) return;
    const provider = await web3Service.getProvider(ECONOMY_NETWORK_KEY);
    for (const row of pending) await settleSlotPurchase(row, provider);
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
export async function mintAgentSlot(reviewed, { agentId = '' } = {}) {
  await web3Service.switchNetwork(ECONOMY_NETWORK_KEY);
  const signer = await (await web3Service.getBrowserProvider()).getSigner();
  const wallet = await signer.getAddress();
  if (wallet.toLowerCase() !== reviewed.wallet.toLowerCase()) throw new Error('Wallet changed. Review the slot purchase again.');
  const current = await readSlotSale(wallet);
  if (current.reason) throw new Error(current.reason);
  if (['address', 'price', 'reserve', 'start', 'end'].some(key => String(current[key]) !== String(reviewed[key]))) throw new Error('Slot sale terms changed. Review them again.');
  // One awaiting confirmation may yet go through: another now could buy a slot twice.
  await assertNoPendingPayment(economyChain(), wallet, await web3Service.getProvider(ECONOMY_NETWORK_KEY), [current.address]);
  const activeSigner = await (await web3Service.getBrowserProvider()).getSigner();
  if ((await activeSigner.getAddress()).toLowerCase() !== wallet.toLowerCase()) throw new Error('Wallet changed. Review the slot purchase again.');
  const contract = new ethers.Contract(current.address, BonzaiSmartAgentsABI, activeSigner);
  const receipt = await confirmedReceipt(await contract.mintSlots(1, { value: BigInt(current.price) }), { purpose: SLOT_PURCHASE, agentId });
  return { transactionHash: receipt.hash };
}
