import test from "node:test";
import assert from "node:assert/strict";
import { purchasingStanding, grantsStanding, tendersStanding, approvalState, promisedFor } from "../src/shared/tradeOutcomes.js";
import { localDay, addDays } from "../src/shared/calendarDay.js";

// Each team exists for an outcome stated in docs/TEAM_OUTCOMES.md. These tests hold the brief's
// computation to that statement: what counts as delivered, what is measured, and what stands in the way.
const DAY = 86400000, now = Date.parse("2026-12-04T10:00:00");
const codes = (lines, section) => Object.fromEntries(lines[section].map((l) => [l.code, l.count]));

// ── Purchasing: the right part arrives when promised, and the supplier is paid for what was ordered and received ──
// `promised` and `received` are calendar days counted from today: the day promised at issue and the day on the delivery note.
const today = localDay(now), day = (n) => addDays(today, n);
function purchase({ id = "r1", promised = -2, received = -3, invoice = "matched", paid = true, quoteEvidence = "quote.pdf", approver = "Manager" } = {}) {
  const order = { id: `o-${id}`, requestId: id, quoteId: `q-${id}`, number: `PO-2026-0000${id.slice(1)}`, totalCents: 48000, ...(promised == null ? {} : { promisedDay: day(promised), promisedSource: "agreed" }), approvals: approver ? [{ decision: "approved", approverName: approver }] : [] };
  return {
    requests: [{ id, title: `Pompe ${id}`, status: received != null ? "received" : "ordered", selectedQuoteId: `q-${id}`, createdAt: now - 10 * DAY }],
    quotes: [{ id: `q-${id}`, evidenceReference: quoteEvidence, totalCents: 48000 }],
    orders: [order],
    receipts: received != null ? [{ id: `b-${id}`, orderId: order.id, receivedAt: now + received * DAY, receivedDay: day(received) }] : [],
    invoices: invoice ? [{ id: `i-${id}`, orderId: order.id, totalCents: invoice === "differs" ? 49000 : 48000, status: invoice === "differs" ? "disputed" : paid ? "paid" : "matched" }] : [],
    payments: invoice && paid ? [{ id: `p-${id}`, invoiceId: `i-${id}`, providerReference: "VIR-881" }] : [],
  };
}
const merge = (...snaps) => Object.fromEntries(["requests", "quotes", "orders", "receipts", "invoices", "payments"].map((k) => [k, snaps.flatMap((s) => s[k])]));

test("a purchase is delivered when it holds the quote's evidence, a named approval, a numbered order, full receipt, a matched invoice and a payment reference", () => {
  const { outcome, lines } = purchasingStanding(purchase(), now);
  assert.equal(outcome.domain, "purchasing");
  assert.equal(outcome.delivered, true);
  assert.deepEqual(outcome.received, { count: 1, onTime: 1, late: 0, undated: 0, paid: 1, proven: 1 });
  assert.equal(outcome.leadDays, 7, "days from the request to the receipt");
  assert.deepEqual(outcome.blockers, []);
  assert.deepEqual(codes(lines, "decide"), {});
  // Each proof is required: take one away and the request is received, not delivered.
  for (const missing of [{ quoteEvidence: "" }, { approver: "" }, { paid: false }, { invoice: null }, { invoice: "differs", paid: false }])
    assert.equal(purchasingStanding(purchase(missing), now).outcome.delivered, false, JSON.stringify(missing));
});

test("on time is the day promised when the order was issued, and every order has one", () => {
  const sameDay = purchasingStanding(purchase({ promised: -3, received: -3 }), now).outcome.received;
  assert.equal(sameDay.onTime, 1, "received on the promised day, at any hour");
  const late = purchasingStanding(purchase({ promised: -5, received: -3 }), now).outcome.received;
  assert.deepEqual([late.onTime, late.late], [0, 1]);
  // The promised day at issue: the day agreed with the asking team, else the arrival day logistics knew, else issue plus the quote's lead time.
  const issuedAt = new Date(2026, 10, 30, 16).getTime();
  assert.deepEqual(promisedFor({ neededDay: "2026-12-03" }, { issuedAt }, { leadDays: 4 }, { expectedAt: new Date(2026, 11, 8, 9).getTime() }), { day: "2026-12-03", source: "agreed" });
  assert.deepEqual(promisedFor({}, { issuedAt }, { leadDays: 4 }, { expectedAt: new Date(2026, 11, 8, 9).getTime() }), { day: "2026-12-08", source: "logistics" });
  assert.deepEqual(promisedFor({}, { issuedAt }, { leadDays: 4 }), { day: "2026-12-04", source: "lead_time" });
  assert.deepEqual(promisedFor({ neededDay: "2026-12-03" }, { issuedAt, promisedDay: "2026-12-09", promisedSource: "logistics" }), { day: "2026-12-09", source: "logistics" }, "what was promised at issue does not move afterwards");
  // An order issued before the promise was kept gets it by the same rule when read: it can be late like any other.
  const old = purchase({ promised: null, received: null, invoice: null });
  Object.assign(old.orders[0], { issuedAt: now - 9 * DAY });
  old.quotes[0].leadDays = 3;
  const read = purchasingStanding(old, now);
  assert.deepEqual(read.lines.watch.map((l) => l.code), ["orders_late"], "no order is left without a promised day");
  const undated = purchasingStanding(purchase({ promised: null }), now).outcome.received;
  assert.deepEqual([undated.onTime, undated.late, undated.undated], [0, 0, 1], "with no quote lead time and no issue day, nothing is invented");
});

test("only a request whose current revision still lacks an approval waits for an approver", () => {
  const settings = { validatedAt: 7, approvalCount: 1, directionThresholdCents: 500000, approvers: [{ id: "a1", name: "Manager" }] };
  const request = (id, extra = {}) => ({ id, title: id, status: "awaiting_approval", revision: 2, selectedQuoteId: `q-${id}`, createdAt: now - 5 * DAY, ...extra });
  const quote = (id, extra = {}) => ({ id: `q-${id}`, revision: 1, totalCents: 48000, evidenceReference: "q.pdf", ...extra });
  const decision = (id, decision, extra = {}) => ({ requestId: id, requestRevision: 2, quoteRevision: 1, policyValidatedAt: 7, approverId: "a1", approverName: "Manager", decision, ...extra });
  const snap = {
    settings,
    requests: [request("waits"), request("approved"), request("refused"), request("expired"), request("stale")],
    quotes: [quote("waits"), quote("approved"), quote("refused"), quote("expired", { validUntil: now - DAY }), quote("stale")],
    // An approval given on an earlier revision of the request does not count for the current one.
    approvals: [decision("approved", "approved"), decision("refused", "rejected"), decision("stale", "approved", { requestRevision: 1 })],
    orders: [], receipts: [], invoices: [], payments: [],
  };
  const { lines, outcome } = purchasingStanding(snap, now);
  const refs = (code) => lines.decide.find((l) => l.code === code)?.refs.map((r) => r.id).sort();
  assert.deepEqual(refs("purchases_to_approve"), ["stale", "waits"]);
  assert.deepEqual(refs("purchases_to_order"), ["approved"]);
  assert.deepEqual(refs("purchases_refused"), ["expired", "refused"], "a refused request is said as refused: another quote is chosen or the request is closed");
  assert.equal(outcome.open.count, 5);
  // Closed by a person, it has an end: it leaves every count.
  snap.requests.find((r) => r.id === "refused").status = "cancelled";
  assert.deepEqual(purchasingStanding(snap, now).lines.decide.find((l) => l.code === "purchases_refused").refs.map((r) => r.id), ["expired"]);
  assert.equal(approvalState(request("big"), quote("big", { totalCents: 900000 }), [decision("big", "approved")], settings, now), "waiting", "above the threshold the direction's approval is still owed");
  assert.equal(approvalState(request("big"), quote("big", { totalCents: 900000 }), [decision("big", "approved", { direction: true })], settings, now), "approved");
});

test("what stands between a purchasing team and its outcome is counted on the requests concerned, each under one line", () => {
  const waiting = purchase({ id: "r2", received: null, promised: -1, invoice: null });
  const toPay = purchase({ id: "r3", paid: false });
  const differs = purchase({ id: "r4", invoice: "differs", paid: false });
  const unbilled = purchase({ id: "r7", invoice: null });
  const approve = { requests: [{ id: "r5", title: "Vanne", status: "awaiting_approval", createdAt: now - 3600000 }], quotes: [], orders: [], receipts: [], invoices: [], payments: [] };
  const cancelled = { ...approve, requests: [{ id: "r6", title: "Annulée", status: "cancelled", createdAt: now }] };
  const { outcome, lines } = purchasingStanding(merge(purchase(), waiting, toPay, differs, unbilled, approve, cancelled), now, now - DAY);
  // Paying and approving are the owner's: they wait under "to decide". Lateness, a differing invoice and a missing proof are watched.
  assert.deepEqual(codes(lines, "decide"), { purchases_to_approve: 1, invoices_to_pay: 1 });
  assert.deepEqual(codes(lines, "watch"), { orders_late: 1, invoices_differ: 1, requests_missing_proof: 1 });
  assert.deepEqual(lines.watch[0].refs.map((r) => r.id), ["r2"], "a figure opens on the requests it counts");
  // Received in full with no supplier invoice: the line names the proofs that are missing.
  assert.deepEqual(lines.watch.find((l) => l.code === "requests_missing_proof").refs.map((r) => [r.id, r.missing]), [["r7", ["invoice", "payment"]]]);
  assert.deepEqual(codes(lines, "arrived"), { requests_opened: 1 });
  assert.equal(outcome.delivered, false);
  assert.deepEqual([outcome.waiting.count, outcome.open.count, outcome.received.proven], [1, 1, 1]);
  const ids = [...lines.decide, ...lines.watch].flatMap((l) => l.refs.map((r) => r.id));
  assert.equal(new Set(ids).size, ids.length, "one record, one blocker");
  // A team with no request yet is told what to bring first instead of a row of zeros.
  assert.equal(purchasingStanding({ requests: [] }, now).outcome.first, true);
});

test("an invoice within one euro of its order is rounding, and a mistyped invoice stops blocking once the right one is matched", () => {
  const rounding = purchase({ invoice: "differs", paid: false });
  rounding.invoices[0].totalCents = 48100; // exactly one euro
  assert.equal(codes(purchasingStanding(rounding, now).lines, "watch").invoices_differ, undefined);
  rounding.invoices[0].totalCents = 48101;
  assert.equal(codes(purchasingStanding(rounding, now).lines, "watch").invoices_differ, 1);
  // First invoice mistyped and disputed, second one right, matched and paid: the order is complete and nothing blocks.
  const corrected = purchase();
  corrected.invoices.unshift({ id: "i-wrong", orderId: corrected.orders[0].id, totalCents: 84000, status: "disputed" });
  const { outcome, lines } = purchasingStanding(corrected, now);
  assert.deepEqual([outcome.delivered, outcome.blockers, codes(lines, "watch")], [true, [], {}]);
});

// ── Grants: a complete application filed in time, and the premium arrives and is matched to the bank ──
const stage = (to, at, doc) => ({ to, at, evidence: "ref", evidenceDocumentId: doc || null });
const dossier = (over = {}) => ({ id: "d1", title: "PAC air-eau", beneficiary: "Mme Robert", stage: "settled", awardedCents: 250000, receivedCents: 250000, offerAcceptedDay: "2026-06-01", quoteSignedDay: "2026-06-03",
  history: [stage("submitted", now - 60 * DAY, "receipt"), stage("awarded", now - 20 * DAY, "notice"), stage("settled", now - 2 * DAY, "bank")], ...over });

test("a grant is delivered when settled with its receipt, notice and bank document, received in full, and agreed before the quote was signed", () => {
  const { outcome } = grantsStanding({ dossiers: [dossier()] }, now);
  assert.equal(outcome.delivered, true);
  assert.deepEqual(outcome.settled, { count: 1, cents: 250000, dated: 1 });
  assert.equal(outcome.filed.count, 1);
  const broken = [
    { receivedCents: 240000 },
    { quoteSignedDay: "2026-05-20" }, // signed before the premium was agreed: the file is void
    { offerAcceptedDay: null }, // the agreement is not dated: nothing shows it came first
    { history: [stage("submitted", now - 60 * DAY, null), stage("awarded", now - 20 * DAY, "notice"), stage("settled", now - 2 * DAY, "bank")] },
  ];
  for (const over of broken) assert.equal(grantsStanding({ dossiers: [dossier(over)] }, now).outcome.delivered, false, JSON.stringify(over));
  // A premium settled before the period is not this period's result.
  assert.equal(grantsStanding({ dossiers: [dossier({ history: [stage("settled", now - 120 * DAY, "bank")] })] }, now).outcome.settled.count, 0);
});

test("a grants team sees the dossiers whose filing date is at risk, and what is awarded but not yet paid", () => {
  const dossiers = [
    dossier({ id: "late", stage: "documents", dueDate: day(-3), history: [] }),
    dossier({ id: "soon", stage: "qualification", dueDate: day(4), history: [] }),
    dossier({ id: "far", stage: "documents", dueDate: day(40), history: [] }),
    dossier({ id: "ready", stage: "review", dueDate: day(40), history: [] }),
    // In review and three days past its date: one record, one blocker, and the missed date is the urgent one.
    dossier({ id: "ready-late", stage: "review", dueDate: day(-3), history: [] }),
    dossier({ id: "void", stage: "documents", offerAcceptedDay: "2026-06-10", quoteSignedDay: "2026-06-03", history: [] }),
    dossier({ id: "undated", stage: "documents", offerAcceptedDay: null, quoteSignedDay: null, history: [] }),
    dossier({ id: "due", stage: "awarded", awardedCents: 300000, receivedCents: 100000, history: [stage("submitted", now - 30 * DAY, "r"), stage("awarded", now - 5 * DAY, "n")] }),
    dossier({ id: "filed-late", stage: "submitted", dueDate: day(-3), history: [stage("submitted", now - 10 * DAY, "r")] }),
    // The administration asked for a correction by a day that passed four days ago.
    dossier({ id: "correction", stage: "submitted", dueDate: day(-4), corrections: [{ reference: "C-1", dueDate: day(-4) }], history: [stage("submitted", now - 30 * DAY, "r")] }),
    // In instruction, filed 185 days ago: still in progress.
    dossier({ id: "old", stage: "instruction", history: [stage("submitted", now - 185 * DAY, "r")] }),
  ];
  const { outcome, lines } = grantsStanding({ dossiers }, now);
  assert.deepEqual(codes(lines, "decide"), { grants_to_approve: 1 });
  // A dossier already filed is never late for filing, whatever its date says; a correction past its day is.
  assert.deepEqual(codes(lines, "watch"), { grants_signed_before_agreed: 1, grants_due_passed: 2, grants_correction_overdue: 1, grants_due_soon: 1, grants_days_missing: 1 });
  const ids = [...lines.decide, ...lines.watch].flatMap((l) => l.refs.map((r) => r.id));
  assert.equal(new Set(ids).size, ids.length, "one record, one blocker");
  assert.deepEqual(outcome.awarded, { count: 1, cents: 200000 });
  assert.equal(outcome.preparing.count, 7);
  assert.equal(outcome.instructed.count, 3, "filed and waiting for the administration, whenever it was filed");
  assert.equal(outcome.delivered, false);
  // A team whose only dossier was filed six months ago has a dossier in progress.
  const only = grantsStanding({ dossiers: [dossier({ id: "old", stage: "instruction", history: [stage("submitted", now - 185 * DAY, "r")] })] }, now).outcome;
  assert.deepEqual([only.filed.count, only.instructed.count], [0, 1]);
});

// ── Public tenders: a complete file deposited before the deadline, and the result known ──
const response = (over = {}) => ({ id: "t1", title: "Maintenance CVC des écoles", buyer: "Ville de Saint-Pierre", noticeId: "n1", stage: "deposited", deadline: new Date(now - 5 * DAY).toISOString(),
  approval: { manifest: { documents: [{ id: "a", sha256: "aa" }] } }, deposit: { reference: "R-1", receiptDocumentId: "rc", depositedAt: new Date(now - 5 * DAY - 7 * 3600000).toISOString(), documents: [{ id: "a", sha256: "aa" }] }, ...over });

test("a tender response is delivered when deposited with the platform's receipt before the deadline and the approved manifest", () => {
  const { outcome } = tendersStanding({ responses: [response()], notices: [] }, now);
  assert.equal(outcome.delivered, true);
  assert.deepEqual(outcome.deposited, { count: 1, inTime: 1, asApproved: 1 });
  assert.equal(outcome.closestHours, 7, "hours between the deposit and the deadline");
  assert.equal(outcome.undecided.count, 1, "the buyer's decision is still to come");
  const after = response({ deposit: { reference: "R-1", receiptDocumentId: "rc", depositedAt: new Date(now - 5 * DAY + 60000).toISOString() } });
  // Deposited with other files than the approved ones: the receipt is in time and the response is still not delivered.
  const swapped = response({ deposit: { ...response().deposit, documents: [{ id: "a", sha256: "bb" }] } });
  assert.deepEqual(tendersStanding({ responses: [swapped], notices: [] }, now).outcome.deposited, { count: 1, inTime: 1, asApproved: 0 });
  // Thirty minutes before the deadline is thirty minutes, not zero hours.
  const close = response({ deposit: { ...response().deposit, depositedAt: new Date(now - 5 * DAY - 30 * 60000).toISOString() } });
  assert.equal(tendersStanding({ responses: [close], notices: [] }, now).outcome.closestMinutes, 30);
  for (const r of [after, swapped, response({ deposit: { reference: "R-1", depositedAt: response().deposit.depositedAt } }), response({ approval: null })])
    assert.equal(tendersStanding({ responses: [r], notices: [] }, now).outcome.delivered, false);
  // The decision, once recorded, is counted.
  const won = response({ stage: "awarded", outcome: { result: "awarded", at: now - DAY } });
  assert.deepEqual(tendersStanding({ responses: [won], notices: [] }, now).outcome.decided, { awarded: 1, lost: 0 });
});

test("a tenders team sees what waits for its owner and which deadlines are close or missed", () => {
  const at = (days) => new Date(now + days * DAY).toISOString();
  const responses = [
    response({ id: "review", stage: "review", deadline: at(20), deposit: null }),
    // Approved and due in three days: it waits for the owner's deposit, and is listed there only.
    response({ id: "approved", stage: "approved", deadline: at(3), deposit: null }),
    response({ id: "soon", stage: "preparing", deadline: at(3), deposit: null }),
    response({ id: "missed", stage: "preparing", deadline: at(-1), deposit: null }),
    response({ id: "withdrawn", stage: "withdrawn", deadline: at(-1), deposit: null }),
    // No deadline is not a deadline passed: the response is in preparation, and the missing date is said.
    response({ id: "open-ended", stage: "preparing", deadline: null, deposit: null }),
    // Deposited 120 days ago and the buyer's decision is still not recorded.
    response({ id: "silent", deadline: at(-119), deposit: { ...response().deposit, depositedAt: at(-120) } }),
  ];
  const notices = [{ id: "n9", title: "Avis", deadline: at(15), savedAt: now - 3600000 }, { id: "undated", title: "Avis sans date", deadline: null, savedAt: now - 9 * DAY }, { id: "gone", dismissed: true, savedAt: now }];
  const { outcome, lines } = tendersStanding({ responses, notices }, now, now - DAY);
  // Approval and deposit are the owner's acts: the team never takes them.
  assert.deepEqual(codes(lines, "decide"), { tenders_to_approve: 1, tenders_to_deposit: 1 });
  assert.deepEqual(codes(lines, "watch"), { tenders_deadline_passed: 1, tenders_deadline_soon: 1, tenders_no_deadline: 1, tenders_no_decision: 1 });
  const ids = [...lines.decide, ...lines.watch].flatMap((l) => l.refs.map((r) => r.id));
  assert.equal(new Set(ids).size, ids.length, "one record, one blocker");
  assert.deepEqual(codes(lines, "arrived"), { notices_kept: 1 });
  assert.equal(outcome.kept.count, 2, "notices kept with no response started, with or without a deadline");
  assert.equal(outcome.preparing.count, 4);
  assert.equal(tendersStanding({ responses: [], notices: [] }, now).outcome.first, true);
  // What the team holds in all is counted by the database, not by the rows read.
  assert.equal(tendersStanding({ responses: [], notices: [], counts: { notices: 2600, responses: 2300 } }, now).outcome.first, false);
});

// ── "Measured by": the outcome's own measures, each with the records it counts, the ones that miss it first ──
const measured = (outcome, code) => outcome.measures.find((m) => m.code === code);
const ids = (m) => m.refs.map((r) => r.id);

test("a purchasing team measures the price paid against the quote, invoices right the first time, and the margin against its target", () => {
  // One order paid at its quote; one invoiced 30 € above (beyond rounding) after a first invoice that was mistyped; one job with no selling price.
  // The repository disputes an invoice beyond the one-euro rounding and pays none it disputes (review 5, 4): the dear
  // order's 510 € invoice is disputed and unpaid, as the repository leaves it.
  const right = purchase({ id: "r1" }), dear = purchase({ id: "r2", paid: false }), unsold = purchase({ id: "r3" });
  Object.assign(dear.invoices[0], { totalCents: 51000, differenceCents: 3000, status: "disputed", createdAt: now - DAY });
  dear.invoices.unshift({ id: "i-r2-typo", orderId: "o-r2", totalCents: 4800, differenceCents: -43200, status: "disputed", createdAt: now - 2 * DAY });
  Object.assign(right.invoices[0], { differenceCents: 0, createdAt: now - DAY });
  // Selling prices on the logistics plans: the first job keeps its 30 % margin, the second loses it to the higher invoice.
  for (const [snap, sale] of [[right, 80000], [dear, 60000]]) {
    snap.quotes[0] = { ...snap.quotes[0], subtotalCents: 40000, shippingCents: 0 };
    snap.orders[0].vatRate = 20;
    snap.logistics = [{ requestId: snap.requests[0].id, salePriceCents: sale, targetMarginPct: 30, costs: ["freight", "insurance", "handling", "customs", "duties", "storage", "lastMile"].map((category) => ({ category, status: "confirmed", amountCents: 0 })) }];
  }
  const all = { ...merge(right, dear, unsold), logistics: [...right.logistics, ...dear.logistics] };
  const { outcome } = purchasingStanding(all, now);
  const price = measured(outcome, "price_paid");
  assert.deepEqual([price.count, price.billedCents, price.quotedCents, price.above, price.unchecked], [3, 48000 + 51000 + 48000, 3 * 48000, 1, 0]);
  assert.equal(ids(price)[0], "r2", "the order paid above its quote is listed first");
  const first = measured(outcome, "invoices_first");
  assert.deepEqual([first.matched, first.count, ids(first)], [2, 3, ["r2"]], "a supplier's first invoice that did not match counts, even once a right one followed");
  // "N sans facture" opens those orders, before the ones found wrong (review 5, 8).
  const unbilled = purchase({ id: "r4", invoice: null, paid: false });
  const withUnbilled = purchasingStanding({ ...merge(right, dear, unsold, unbilled), logistics: all.logistics }, now).outcome;
  assert.deepEqual([measured(withUnbilled, "invoices_first").unchecked, ids(measured(withUnbilled, "invoices_first"))], [1, ["r4", "r2"]]);
  const margin = measured(outcome, "margin");
  // 60 000 sold: 33 % on the quote (40 000 before VAT), 29 % on what was invoiced (42 500 before VAT).
  assert.deepEqual([margin.met, margin.count, margin.unchecked], [1, 2, 1], "a job with no selling price is not checked, never counted as missed or met");
  assert.deepEqual(ids(margin), ["r2", "r3"]);
  // A cost still estimated or missing leaves the margin unchecked: seven missing costs are never a margin met (review 5, 5).
  const unsure = structuredClone(right);
  unsure.logistics[0].costs[0] = { category: "freight", status: "estimated", amountCents: 0 };
  unsure.logistics[0].costs.splice(1, 1);
  const unsureMargin = measured(purchasingStanding(unsure, now).outcome, "margin");
  assert.deepEqual([unsureMargin.count, unsureMargin.met, unsureMargin.unchecked], [0, 0, 1]);
  // Nothing received: nothing to measure, and nothing said as zero.
  const none = purchasingStanding(purchase({ received: null, invoice: null }), now).outcome.measures;
  assert.ok(none.every((m) => m.count === 0 && !m.unchecked && !m.refs.length));
});

test("a grants team measures filing inside the 12 months after the works invoice, corrections, and the days to filing and to payment", () => {
  const dossiers = [
    // Invoiced 10 months before filing, paid 58 days after.
    dossier({ id: "in", invoiceDay: localDay(now - 60 * DAY - 300 * DAY), estimatedCents: 260000 }),
    // Filed 13 months after its invoice, with two corrections asked.
    dossier({ id: "late", stage: "instruction", invoiceDay: localDay(now - 30 * DAY - 400 * DAY), corrections: [{ reference: "C1" }, { reference: "C2" }], history: [stage("submitted", now - 30 * DAY, "receipt")] }),
    // Filed with no invoice day recorded: the window is not checked.
    dossier({ id: "nodate", stage: "submitted", history: [stage("submitted", now - 10 * DAY, "receipt")] }),
  ];
  const { outcome } = grantsStanding({ dossiers }, now);
  const window = measured(outcome, "filed_in_window");
  assert.deepEqual([window.inside, window.count, window.unchecked, ids(window)], [1, 2, 1, ["late", "nodate"]]);
  const corrections = measured(outcome, "corrections");
  assert.deepEqual([corrections.corrections, corrections.count, corrections.dossiers, ids(corrections)], [2, 3, 1, ["late"]]);
  assert.equal(measured(outcome, "invoice_to_filing").days, Math.round((300 + 400) / 2));
  // The dossier filed with no invoice day is what "not checked" opens, first (review 5, 8).
  assert.deepEqual(ids(measured(outcome, "invoice_to_filing")), ["nodate", "in", "late"]);
  assert.deepEqual([measured(outcome, "filing_to_payment").count, measured(outcome, "filing_to_payment").days], [1, 58]);
  assert.deepEqual([measured(outcome, "amounts").estimatedCents, measured(outcome, "amounts").awardedCents, measured(outcome, "amounts").receivedCents], [260000, 250000, 250000]);
});

test("a tenders team measures its deposits against the notices it kept, and how soon a notice is kept after publication", () => {
  const notices = [
    { id: "n1", title: "Écoles", buyer: "Ville A", publishedAt: new Date(now - 20 * DAY).toISOString(), savedAt: now - 16 * DAY },
    { id: "n2", title: "Collège", buyer: "Département B", publishedAt: new Date(now - 9 * DAY).toISOString(), savedAt: now - 7 * DAY },
    { id: "n3", title: "Sans date", buyer: "Ville C", savedAt: now - 2 * DAY },
  ];
  // A deposit for a notice kept long ago answers none of these (review 5, 6): only n1 is answered.
  const old = response({ id: "t0", noticeId: "n-old", deposit: { ...response().deposit, reference: "R-0" } });
  const { outcome } = tendersStanding({ responses: [response(), old], notices }, now);
  const per = measured(outcome, "deposits_per_notice");
  assert.deepEqual([per.deposited, per.count], [1, 3]);
  assert.deepEqual(ids(per), ["n2", "n3", "t1"], "the kept notices still without a deposit come first");
  const kept = measured(outcome, "publication_to_kept");
  assert.deepEqual([kept.count, kept.days, kept.unchecked], [2, 3, 1]);
  assert.deepEqual(ids(kept), ["n3", "n1", "n2"], "the notice without a publication date is what \"not checked\" opens, first (review 5, 8)");
});

// A bulletin gives its publication as a day. In Martinique (UTC−4) that day must not turn into the evening before:
// published on 1 December and kept on the 3rd is two days (review 5, 7).
test("a notice's publication day is the day written, in every time zone", () => {
  const zone = process.env.TZ;
  process.env.TZ = "America/Martinique";
  try {
    const at = Date.parse("2026-12-04T10:00:00-04:00"), saved = Date.parse("2026-12-03T09:00:00-04:00");
    const notices = [{ id: "n1", title: "Écoles", buyer: "Ville A", publishedAt: "2026-12-01", savedAt: saved }];
    const kept = measured(tendersStanding({ responses: [], notices }, at).outcome, "publication_to_kept");
    assert.deepEqual([kept.count, kept.days], [1, 2]);
  } finally {
    if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone;
  }
});
