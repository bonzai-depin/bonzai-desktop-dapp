import test from "node:test";
import assert from "node:assert/strict";
import {
  recordTransaction,
  listTransactions,
  refreshTransaction,
  assertNoPendingPayment,
} from "../src/services/transactionJournal.js";
import { confirmedReceipt } from "../src/services/transactionReceipt.js";
const hash = (n) => "0x" + n.toString(16).padStart(64, "0"),
  wallet = "0x" + "1".repeat(40),
  to = "0x" + "2".repeat(40);
let stored = "[]";
globalThis.localStorage = {
  getItem: () => stored,
  setItem: (_k, v) => (stored = v),
};
test("unknown confirmation remains pending and prevents a second payment to the same contract", async () => {
  const tx = {
    hash: hash(1),
    from: wallet,
    to,
    chainId: 4663,
    nonce: 1,
    wait: async () => {
      throw new Error("RPC timeout");
    },
  };
  await assert.rejects(
    confirmedReceipt(tx),
    (e) => e.confirmationPending && e.transactionHash === tx.hash,
  );
  const provider = {
    send: async () => "0x1237",
    getTransactionReceipt: async () => null,
  };
  await assert.rejects(
    assertNoPendingPayment(4663, wallet, provider, [to]),
    /previous payment/,
  );
  provider.getTransactionReceipt = async () => ({ hash: tx.hash, status: 1 });
  await assertNoPendingPayment(4663, wallet, provider, [to]);
  assert.equal(listTransactions(4663, wallet)[0].status, "confirmed");
});
test("successful replacements retain the original identity and final receipt", async () => {
  const tx = {
    hash: hash(2),
    from: wallet,
    to,
    chainId: 4663,
    wait: async () => {
      throw {
        code: "TRANSACTION_REPLACED",
        cancelled: false,
        receipt: { hash: hash(3), status: 1 },
      };
    },
  };
  await confirmedReceipt(tx);
  const r = listTransactions(4663, wallet).find(
    (r) => r.originalHash === hash(2),
  );
  assert.equal(r.hash, hash(3));
  assert.equal(r.status, "confirmed");
  await assert.rejects(
    refreshTransaction(r, { send: async () => "0x1" }),
    /Wrong network/,
  );
});
test("disk failure never loses the in-session transaction identity", () => {
  const old = localStorage.setItem;
  localStorage.setItem = () => {
    throw new Error("disk full");
  };
  recordTransaction(
    { hash: hash(4), from: wallet, to, chainId: 4663 },
    "pending",
  );
  assert.equal(
    listTransactions(4663, wallet).find((r) => r.hash === hash(4))
      .storageWarning,
    true,
  );
  localStorage.setItem = old;
});

test("a replacement without a verified receipt stays pending under its current hash", async () => {
  const tx = {
    hash: hash(5),
    from: wallet,
    to,
    chainId: 4663,
    wait: async () => {
      throw { code: "TRANSACTION_REPLACED", replacement: { hash: hash(6) } };
    },
  };
  await assert.rejects(
    confirmedReceipt(tx),
    (e) => e.confirmationPending && e.transactionHash === hash(6),
  );
  const row = listTransactions(4663, wallet).find(
    (r) => r.originalHash === hash(5),
  );
  assert.equal(row.hash, hash(6));
  assert.equal(row.status, "pending");
  await refreshTransaction(row, {
    send: async () => "0x1237",
    getTransactionReceipt: async (h) => {
      assert.equal(h, hash(6));
      return { hash: h, status: 1 };
    },
  });
  assert.equal(
    listTransactions(4663, wallet).find((r) => r.originalHash === hash(5))
      .status,
    "confirmed",
  );
});

test("an unconfirmed cancellation never authorizes a duplicate payment", async () => {
  const tx = {
    hash: hash(7),
    from: wallet,
    to,
    chainId: 4663,
    wait: async () => {
      throw { cancelled: true };
    },
  };
  await assert.rejects(confirmedReceipt(tx), (e) => e.confirmationPending);
  assert.equal(
    listTransactions(4663, wallet).find((r) => r.originalHash === hash(7))
      .status,
    "pending",
  );
});

// Review 36, D3: a null row threw in listTransactions, and a row whose from or to was not text threw in the guard,
// so one bad row stopped every receipt from showing and every payment from being checked. Storage is the owner's and
// can hold anything: rows that cannot be read are skipped, and the ones around them still show and still guard.
test("a row that cannot be read is skipped, and the rows around it still show and guard a payment", async () => {
  const good = { chainId: "4663", originalHash: hash(90), hash: hash(90), from: wallet, to, status: "pending", nonce: 9, createdAt: 5 };
  const bad = [
    null, 7, "row", [], true,
    { ...good, originalHash: hash(91), hash: hash(91), from: 12 },
    { ...good, originalHash: hash(92), hash: hash(92), to: { address: to } },
    { ...good, originalHash: hash(93), hash: hash(93), selector: 4 },
    { ...good, originalHash: "not a hash", hash: hash(94) },
    { ...good, originalHash: hash(95), hash: null },
    { ...good, originalHash: hash(96), hash: hash(96), chainId: 4663 },
    { ...good, originalHash: hash(97), hash: hash(97), status: undefined },
  ];
  // A contract creation has no `to`, and an old row may lack its time: both are read.
  const creation = { ...good, originalHash: hash(98), hash: hash(98), to: null, status: "confirmed", createdAt: undefined };
  stored = JSON.stringify([...bad, creation, good]);
  // This case's rows: the earlier cases' receipts are still held in memory.
  const mine = (rows) => rows.map((r) => r.originalHash).filter((h) => /^0x0+(5[a-f]|6[0-3])$/.test(h));
  assert.deepEqual(mine(listTransactions()), [hash(90), hash(98)], "every readable row, newest first");
  assert.deepEqual(mine(listTransactions(4663, wallet)), [hash(90), hash(98)]);
  assert.deepEqual(listTransactions(4663, 42), [], "a wallet that is not text matches nothing");
  const provider = { send: async () => "0x1237", getTransactionReceipt: async () => null };
  await assert.rejects(assertNoPendingPayment(4663, wallet, provider, [to, null, 5]), /previous payment/, "the readable pending row still guards");
  // The next record writes back what can be read.
  recordTransaction({ hash: hash(99), from: wallet, to, chainId: 4663, nonce: 10 }, "pending");
  assert.deepEqual(mine(JSON.parse(stored)).sort(), [hash(90), hash(98), hash(99)]);
  assert.ok(JSON.parse(stored).every((r) => r && typeof r.hash === "string"), "nothing unreadable is written back");
  stored = "[]";
});
