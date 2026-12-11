// What a step that reads from the network or signs in the wallet says when it fails, as the catalog key a view
// translates when it draws the notice, so the notice follows a change of language.
// - A request the owner declined in the wallet says so, the same sentence in every view (DECLINED_KEY).
// - A refusal a service wrote for the owner carries the key of its sentence (`catalogKey`, as
//   src/services/protocolRecovery.js throws them), and nothing is kept behind it.
// - Anything else is the view's own sentence for that step; the network's or the wallet's words are kept as the
//   detail for the notice's tooltip, never shown on screen.
export const DECLINED_KEY = 'workflowFailure.walletDeclined';

/** Whether the owner declined the request in the wallet (ethers' ACTION_REJECTED, or EIP-1193's 4001). */
export function isWalletDeclined(error) {
  return error?.code === 'ACTION_REJECTED' || error?.code === 4001 || error?.info?.error?.code === 4001 || error?.error?.code === 4001;
}

/** The notice for a failed step: `{ key, detail }`, the key translated when the view draws it. */
export function walletFailure(error, fallbackKey, declinedKey = DECLINED_KEY) {
  if (isWalletDeclined(error)) return { key: declinedKey, detail: null };
  if (typeof error?.catalogKey === 'string' && error.catalogKey) return { key: error.catalogKey, detail: null };
  const detail = String(error?.shortMessage || error?.message || (typeof error === 'string' ? error : '')).trim();
  return { key: fallbackKey, detail: detail || null };
}
