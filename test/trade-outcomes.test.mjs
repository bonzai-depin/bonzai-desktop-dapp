import test from "node:test";
import assert from "node:assert/strict";
import { purchasingStanding, grantsStanding, tendersStanding } from "../src/shared/tradeOutcomes.js";

// Each team exists for an outcome stated in docs/TEAM_OUTCOMES.md. These tests hold the brief's
// computation to that statement: what counts as delivered, what is measured, and what stands in the way.
const DAY = 86400000, now = Date.parse("2026-12-04T10:00:00");
const codes = (lines, section) => Object.fromEntries(lines[section].map((l) => [l.code, l.count]));

// ── Purchasing: the right part arrives when promised, and the supplier is paid for what was ordered and received ──
function purchase({ id = "r1", promised = now - 2 * DAY, received = now - 3 * DAY, invoice = "matched", paid = true, quoteEvidence = "quote.pdf", approver = "Manager" } = {}) {
  const order = { id: `o-${id}`, requestId: id, number: `PO-2026-0000${id.slice(1)}`, totalCents: 48000, promisedAt: promised, approvals: approver ? [{ decision: "approved", approverName: approver }] : [] };
  return {
    requests: [{ id, title: `Pompe ${id}`, status: received ? "received" : "ordered", selectedQuoteId: `q-${id}`, createdAt: now - 10 * DAY }],
    quotes: [{ id: `q-${id}`, evidenceReference: quoteEvidence, totalCents: 48000 }],
    orders: [order],
    receipts: received ? [{ id: `b-${id}`, orderId: order.id, receivedAt: received }] : [],
    invoices: invoice ? [{ id: `i-${id}`, orderId: order.id, totalCents: invoice === "differs" ? 48100 : 48000, status: invoice === "differs" ? "disputed" : paid ? "paid" : "matched" }] : [],
    payments: invoice && paid ? [{ id: `p-${id}`, invoiceId: `i-${id}`, providerReference: "VIR-881" }] : [],
  };
}
const merge = (...snaps) => Object.fromEntries(["requests", "quotes", "orders", "receipts", "invoices", "payments"].map((k) => [k, snaps.flatMap((s) => s[k])]));

test("a purchase is delivered when it holds the quote's evidence, a named approval, a numbered order, full receipt, a matched invoice and a payment reference", () => {
  const { outcome, lines } = purchasingStanding(purchase(), now);
  assert.equal(outcome.domain, "purchasing");
  assert.equal(outcome.delivered, true);
  assert.deepEqual(outcome.received, { count: 1, onTime: 1, late: 0, undated: 0, paid: 1 });
  assert.equal(outcome.leadDays, 7, "days from the request to the receipt");
  assert.deepEqual(outcome.blockers, []);
  assert.deepEqual(codes(lines, "decide"), {});
  // Each proof is required: take one away and the request is received, not delivered.
  for (const missing of [{ quoteEvidence: "" }, { approver: "" }, { paid: false }, { invoice: null }, { invoice: "differs", paid: false }])
    assert.equal(purchasingStanding(purchase(missing), now).outcome.delivered, false, JSON.stringify(missing));
});

test("on time is the day promised when the order was issued, to the end of that day, and an order without a promised day is never counted on time", () => {
  const sameDay = purchasingStanding(purchase({ promised: new Date(now - 3 * DAY).setHours(8, 0, 0, 0), received: new Date(now - 3 * DAY).setHours(17, 0, 0, 0) }), now).outcome.received;
  assert.equal(sameDay.onTime, 1, "received in the afternoon of the promised day");
  const late = purchasingStanding(purchase({ promised: now - 5 * DAY, received: now - 3 * DAY }), now).outcome.received;
  assert.deepEqual([late.onTime, late.late], [0, 1]);
  const undated = purchasingStanding(purchase({ promised: null }), now).outcome.received;
  assert.deepEqual([undated.onTime, undated.late, undated.undated], [0, 0, 1]);
  // An order issued before the promise was kept falls back on the day the request needed the part.
  const old = purchase({ promised: null });
  old.requests[0].neededAt = now - 2 * DAY;
  assert.equal(purchasingStanding(old, now).outcome.received.onTime, 1);
});

test("what stands between a purchasing team and its outcome is counted on the requests concerned", () => {
  const waiting = purchase({ id: "r2", received: null, promised: now - DAY, invoice: null });
  const toPay = purchase({ id: "r3", paid: false });
  const differs = purchase({ id: "r4", invoice: "differs", paid: false });
  const approve = { requests: [{ id: "r5", title: "Vanne", status: "awaiting_approval", createdAt: now - 3600000 }], quotes: [], orders: [], receipts: [], invoices: [], payments: [] };
  const cancelled = { ...approve, requests: [{ id: "r6", title: "Annulée", status: "cancelled", createdAt: now }] };
  const { outcome, lines } = purchasingStanding(merge(purchase(), waiting, toPay, differs, approve, cancelled), now, now - DAY);
  // Paying and approving are the owner's: they wait under "to decide". Lateness and a differing invoice are watched.
  assert.deepEqual(codes(lines, "decide"), { purchases_to_approve: 1, invoices_to_pay: 1 });
  assert.deepEqual(codes(lines, "watch"), { orders_late: 1, invoices_differ: 1 });
  assert.deepEqual(lines.watch[0].refs.map((r) => r.id), ["r2"], "a figure opens on the requests it counts");
  assert.deepEqual(codes(lines, "arrived"), { requests_opened: 1 });
  assert.deepEqual(outcome.blockers.map((b) => b.code), ["purchases_to_approve", "invoices_to_pay", "orders_late", "invoices_differ"]);
  assert.equal(outcome.delivered, false);
  assert.deepEqual([outcome.waiting.count, outcome.open.count], [1, 1]);
  // A team with no request yet is told what to bring first instead of a row of zeros.
  assert.equal(purchasingStanding({ requests: [] }, now).outcome.first, true);
});

// ── Grants: a complete application filed in time, and the premium arrives and is matched to the bank ──
const stage = (to, at, doc) => ({ to, at, evidence: "ref", evidenceDocumentId: doc || null });
const dossier = (over = {}) => ({ id: "d1", title: "PAC air-eau", beneficiary: "Mme Robert", stage: "settled", awardedCents: 250000, receivedCents: 250000, offerAcceptedAt: "2026-06-01", quoteSignedAt: "2026-06-03",
  history: [stage("submitted", now - 60 * DAY, "receipt"), stage("awarded", now - 20 * DAY, "notice"), stage("settled", now - 2 * DAY, "bank")], ...over });

test("a grant is delivered when settled with its receipt, notice and bank document, received in full, and agreed before the quote was signed", () => {
  const { outcome } = grantsStanding({ dossiers: [dossier()] }, now);
  assert.equal(outcome.delivered, true);
  assert.deepEqual(outcome.settled, { count: 1, cents: 250000, dated: 1 });
  assert.equal(outcome.filed.count, 1);
  const broken = [
    { receivedCents: 240000 },
    { quoteSignedAt: "2026-05-20" }, // signed before the premium was agreed: the file is void
    { offerAcceptedAt: null }, // the agreement is not dated: nothing shows it came first
    { history: [stage("submitted", now - 60 * DAY, null), stage("awarded", now - 20 * DAY, "notice"), stage("settled", now - 2 * DAY, "bank")] },
  ];
  for (const over of broken) assert.equal(grantsStanding({ dossiers: [dossier(over)] }, now).outcome.delivered, false, JSON.stringify(over));
  // A premium settled before the period is not this period's result.
  assert.equal(grantsStanding({ dossiers: [dossier({ history: [stage("settled", now - 120 * DAY, "bank")] })] }, now).outcome.settled.count, 0);
});

test("a grants team sees the dossiers whose filing date is at risk, and what is awarded but not yet paid", () => {
  const day = (ms) => new Date(ms).toISOString().slice(0, 10);
  const dossiers = [
    dossier({ id: "late", stage: "documents", dueDate: day(now - 3 * DAY), history: [] }),
    dossier({ id: "soon", stage: "qualification", dueDate: day(now + 4 * DAY), history: [] }),
    dossier({ id: "far", stage: "documents", dueDate: day(now + 40 * DAY), history: [] }),
    dossier({ id: "ready", stage: "review", dueDate: day(now + 40 * DAY), history: [] }),
    dossier({ id: "void", stage: "documents", offerAcceptedAt: "2026-06-10", quoteSignedAt: "2026-06-03", history: [] }),
    dossier({ id: "due", stage: "awarded", awardedCents: 300000, receivedCents: 100000, history: [stage("submitted", now - 30 * DAY, "r"), stage("awarded", now - 5 * DAY, "n")] }),
    dossier({ id: "filed-late", stage: "submitted", dueDate: day(now - 3 * DAY), history: [stage("submitted", now - 10 * DAY, "r")] }),
  ];
  const { outcome, lines } = grantsStanding({ dossiers }, now);
  assert.deepEqual(codes(lines, "decide"), { grants_to_approve: 1 });
  // A dossier already filed is never late, whatever its date says.
  assert.deepEqual(codes(lines, "watch"), { grants_due_passed: 1, grants_due_soon: 1, grants_signed_before_agreed: 1 });
  assert.deepEqual(outcome.awarded, { count: 1, cents: 200000 });
  assert.equal(outcome.preparing.count, 5);
  assert.equal(outcome.delivered, false);
});

// ── Public tenders: a complete file deposited before the deadline, and the result known ──
const response = (over = {}) => ({ id: "t1", title: "Maintenance CVC des écoles", buyer: "Ville de Saint-Pierre", noticeId: "n1", stage: "deposited", deadline: new Date(now - 5 * DAY).toISOString(),
  approval: { manifest: { documents: [{ id: "a" }] } }, deposit: { reference: "R-1", receiptDocumentId: "rc", depositedAt: new Date(now - 5 * DAY - 7 * 3600000).toISOString() }, ...over });

test("a tender response is delivered when deposited with the platform's receipt before the deadline and the approved manifest", () => {
  const { outcome } = tendersStanding({ responses: [response()], notices: [] }, now);
  assert.equal(outcome.delivered, true);
  assert.deepEqual(outcome.deposited, { count: 1, inTime: 1 });
  assert.equal(outcome.closestHours, 7, "hours between the deposit and the deadline");
  assert.equal(outcome.undecided.count, 1, "the buyer's decision is still to come");
  const after = response({ deposit: { reference: "R-1", receiptDocumentId: "rc", depositedAt: new Date(now - 5 * DAY + 60000).toISOString() } });
  for (const r of [after, response({ deposit: { reference: "R-1", depositedAt: response().deposit.depositedAt } }), response({ approval: null })])
    assert.equal(tendersStanding({ responses: [r], notices: [] }, now).outcome.delivered, false);
  // The decision, once recorded, is counted.
  const won = response({ stage: "awarded", outcome: { result: "awarded", at: now - DAY } });
  assert.deepEqual(tendersStanding({ responses: [won], notices: [] }, now).outcome.decided, { awarded: 1, lost: 0 });
});

test("a tenders team sees what waits for its owner and which deadlines are close or missed", () => {
  const at = (days) => new Date(now + days * DAY).toISOString();
  const responses = [
    response({ id: "review", stage: "review", deadline: at(20), deposit: null }),
    response({ id: "approved", stage: "approved", deadline: at(3), deposit: null }),
    response({ id: "missed", stage: "preparing", deadline: at(-1), deposit: null }),
    response({ id: "withdrawn", stage: "withdrawn", deadline: at(-1), deposit: null }),
  ];
  const notices = [{ id: "n9", title: "Avis", deadline: at(15), savedAt: now - 3600000 }, { id: "gone", dismissed: true, savedAt: now }];
  const { outcome, lines } = tendersStanding({ responses, notices }, now, now - DAY);
  // Approval and deposit are the owner's acts: the team never takes them.
  assert.deepEqual(codes(lines, "decide"), { tenders_to_approve: 1, tenders_to_deposit: 1 });
  assert.deepEqual(codes(lines, "watch"), { tenders_deadline_passed: 1, tenders_deadline_soon: 1 });
  assert.deepEqual(codes(lines, "arrived"), { notices_kept: 1 });
  assert.equal(outcome.kept.count, 1, "a notice kept with no response started");
  assert.equal(outcome.preparing.count, 2);
  assert.equal(tendersStanding({ responses: [], notices: [] }, now).outcome.first, true);
});
