const KEY = "bonzai.protocol.transactions.v1";
const volatile = new Map();
const HASH = /^0x[\da-f]{64}$/i;
const textOrNone = (value) => value == null || typeof value === "string";
// A row this device can read. Storage is the owner's, and another version or a hand edit can leave anything there: a
// null, a number, a row whose addresses are not text. Those are skipped, never thrown on, so the rows around them
// still show and still guard a payment (review 36). An address may be absent (a contract creation has no `to`).
const readable = (r) =>
  !!r && typeof r === "object" && !Array.isArray(r) &&
  typeof r.chainId === "string" && typeof r.originalHash === "string" && HASH.test(r.originalHash) &&
  typeof r.hash === "string" && typeof r.status === "string" &&
  textOrNone(r.from) && textOrNone(r.to) && textOrNone(r.selector);
/** The rows this device can read, newest first: on one chain and sent by one account when given. A row that cannot
 * be read is skipped; it is not written back at the next record. */
export function listTransactions(chainId, wallet) {
  let saved = [];
  try {
    saved = JSON.parse(globalThis.localStorage?.getItem(KEY) || "[]");
  } catch {
    /* retain in-memory receipts */
  }
  const rows = new Map(
    (Array.isArray(saved) ? saved : []).filter(readable).map((r) => [
      `${r.chainId}:${r.originalHash}`,
      r,
    ]),
  );
  for (const [key, value] of volatile) rows.set(key, value);
  return [...rows.values()]
    .filter(
      (r) =>
        (!chainId || r.chainId === String(chainId)) &&
        (!wallet || (typeof wallet === "string" && r.from?.toLowerCase() === wallet.toLowerCase())),
    )
    .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
}
// The function a transaction called: the first four bytes of its calldata, or none for a plain transfer.
const selectorOf = (data) =>
  typeof data === "string" && /^0x[\da-f]{8}/i.test(data) ? data.slice(0, 10).toLowerCase() : undefined;
/** `meta` says what the transaction was for (a slot purchase and its agent, say), kept with it from the first record.
 * The function it called (`selector`) is kept too, so a row journaled without a purpose can still be told apart. */
export function recordTransaction(tx, status, receipt, meta = {}) {
  if (!/^0x[\da-f]{64}$/i.test(tx?.hash || "")) return;
  const chainId = String(tx.chainId || ""),
    originalHash = tx.originalHash || tx.hash;
  const prior = listTransactions().find(
    (r) => r.chainId === chainId && r.originalHash === originalHash,
  );
  const selector = selectorOf(tx.data) || meta.selector || prior?.selector;
  const row = {
    ...prior,
    ...meta,
    ...(selector ? { selector } : {}),
    chainId,
    originalHash,
    hash: receipt?.hash || tx.hash,
    from: tx.from,
    to: tx.to || prior?.to,
    status,
    nonce: tx.nonce,
    createdAt: prior?.createdAt || Date.now(),
  };
  volatile.set(`${chainId}:${originalHash}`, row);
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(listTransactions()));
  } catch {
    row.storageWarning = true;
  }
  globalThis.window?.dispatchEvent(new Event("bonzai:protocol-transactions"));
}
export async function refreshTransaction(row, provider) {
  const actual = BigInt(await provider.send("eth_chainId", []));
  if (actual !== BigInt(row.chainId))
    throw new Error("Wrong network for this receipt.");
  const receipt = await provider.getTransactionReceipt(row.hash);
  if (receipt)
    recordTransaction(
      { ...row, hash: row.hash },
      Number(receipt.status) === 1 ? "confirmed" : "reverted",
      receipt,
    );
  return receipt;
}

/** Financial retries must not turn an RPC timeout into a second purchase. `isPayment` says which pending rows to those
 * destinations are payments (by default, all): a transaction the journal knows is not one does not hold the next. */
export async function assertNoPendingPayment(
  chainId,
  wallet,
  provider,
  destinations,
  isPayment = () => true,
) {
  const targets = new Set(
    destinations.filter((a) => typeof a === "string" && a).map((a) => a.toLowerCase()),
  );
  for (const row of listTransactions(chainId, wallet).filter(
    (r) => r.status === "pending" && targets.has(r.to?.toLowerCase()) && isPayment(r),
  )) {
    const receipt = await refreshTransaction(row, provider);
    if (!receipt)
      throw Object.assign(
        new Error(
          "A previous payment is still awaiting confirmation. Check its receipt in Rewards before paying again.",
        ),
        { confirmationPending: true, transactionHash: row.hash },
      );
  }
}
