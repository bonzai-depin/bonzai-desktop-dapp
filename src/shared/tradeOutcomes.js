/**
 * Where a purchasing, grants or public-tenders team stands against what it exists for, computed
 * from the records the team already keeps. Fixed code only: every count is a filter over records,
 * and every line carries the records it counts. The tests of each "delivered" are the entries of
 * docs/TEAM_OUTCOMES.md. Nothing here writes; the screen owns the wording.
 *
 * Each function returns `{ outcome, lines }`: the outcome leads the team's brief, the lines join
 * its sections (`decide`, `watch`, `arrived`, `done`) and are what a blocker opens on.
 */
const DAY = 86400000;
const SOON_DAYS = 7;
const endOfDay = (ms) => { const d = new Date(ms); d.setHours(23, 59, 59, 999); return d.getTime(); };
const said = (v) => !!String(v ?? "").trim();
const build = (ref) => {
  const lines = { arrived: [], done: [], decide: [], watch: [] };
  const push = (section, code, rows) => { if (rows.length) lines[section].push({ code, count: rows.length, params: {}, refs: rows.slice(0, 50).map(ref) }); };
  const blockers = () => [...lines.decide, ...lines.watch].map((l) => ({ code: l.code, count: l.count }));
  return { lines, push, blockers };
};

// ── Purchasing ───────────────────────────────────────────────────────────────
export const PURCHASING_DAYS = 30;
/** The day promised to the asking team when the order was issued; an order issued before that was kept falls back on the day the request needed the part. */
export const promisedDay = (request, order) => order?.promisedAt ?? request?.neededAt ?? null;
/**
 * `snap` is `purchasing.snapshot()`. A request is closed when its order was received in full.
 * Delivered: every request closed in the period holds the selected quote with its evidence, a
 * named approval, a numbered order, receipts equal to the order, a supplier invoice matched to
 * both and a payment with its bank reference.
 */
export function purchasingStanding(snap, now = Date.now(), since = now - DAY) {
  const from = now - PURCHASING_DAYS * DAY, by = (rows, key) => rows.reduce((m, x) => m.set(x[key], [...(m.get(x[key]) || []), x]), new Map());
  const orders = new Map((snap.orders || []).map((o) => [o.requestId, o])), quotes = new Map((snap.quotes || []).map((q) => [q.id, q]));
  const receipts = by(snap.receipts || [], "orderId"), invoices = by(snap.invoices || [], "orderId"), payments = by(snap.payments || [], "invoiceId");
  const all = (snap.requests || []).filter((r) => r.status !== "cancelled").map((request) => {
    const order = orders.get(request.id) || null, got = order ? receipts.get(order.id) || [] : [], bills = order ? invoices.get(order.id) || [] : [];
    const full = !!order && request.status === "received" && got.length > 0;
    const paid = bills.find((i) => (payments.get(i.id) || []).some((p) => said(p.providerReference)));
    const matched = bills.find((i) => ["matched", "paid"].includes(i.status));
    const promisedAt = promisedDay(request, order), receivedAt = full ? Math.max(...got.map((x) => x.receivedAt || 0)) : null;
    const quote = quotes.get(request.selectedQuoteId);
    return {
      request, order, full, receivedAt, promisedAt, paid: !!paid, matched: !!matched,
      differs: bills.filter((i) => order && i.totalCents !== order.totalCents && i.status !== "paid"),
      onTime: full && promisedAt != null ? receivedAt <= endOfDay(promisedAt) : null,
      // Each proof the outcome asks of a closed request.
      complete: full && !!quote && said(quote.evidenceReference) && (order.approvals || []).some((a) => a.decision === "approved" && said(a.approverName)) && said(order.number) && !!matched && !!paid,
    };
  });
  const ref = (x) => ({ type: "request", id: x.request.id, label: [x.order?.number, x.request.title].filter(Boolean).join(" · ").slice(0, 160) });
  const { lines, push, blockers } = build(ref);
  const closed = all.filter((x) => x.full && x.receivedAt >= from), waiting = all.filter((x) => x.order && !x.full);
  push("decide", "purchases_to_approve", all.filter((x) => !x.order && x.request.status === "awaiting_approval"));
  // Paying is the owner's act, outside the application: a matched invoice waits for it.
  push("decide", "invoices_to_pay", all.filter((x) => x.full && x.matched && !x.paid));
  push("watch", "orders_late", waiting.filter((x) => x.promisedAt != null && endOfDay(x.promisedAt) < now));
  push("watch", "invoices_differ", all.filter((x) => x.differs.length));
  push("arrived", "requests_opened", all.filter((x) => (x.request.createdAt || 0) >= since));
  push("done", "orders_received", all.filter((x) => x.full && x.receivedAt >= since));
  const dated = closed.filter((x) => x.onTime != null), lead = closed.filter((x) => x.request.createdAt).map((x) => (x.receivedAt - x.request.createdAt) / DAY);
  return {
    lines,
    outcome: {
      domain: "purchasing", days: PURCHASING_DAYS, first: !(snap.requests || []).length,
      received: { count: closed.length, onTime: dated.filter((x) => x.onTime).length, late: dated.filter((x) => !x.onTime).length, undated: closed.length - dated.length, paid: closed.filter((x) => x.paid).length },
      leadDays: lead.length ? Math.round(lead.reduce((a, b) => a + b, 0) / lead.length) : null,
      waiting: { count: waiting.length }, open: { count: all.filter((x) => !x.order).length },
      blockers: blockers(),
      delivered: closed.length > 0 && closed.every((x) => x.complete),
    },
  };
}

// ── Grants and incentives ────────────────────────────────────────────────────
export const GRANTS_DAYS = 90;
const GRANT_OVER = ["settled", "rejected", "withdrawn"], GRANT_BEFORE_FILING = ["qualification", "documents", "review"];
const reached = (record, stage) => [...(record.history || [])].reverse().find((h) => h.to === stage) || null;
const dueAt = (d) => (d.dueDate ? new Date(`${d.dueDate}T23:59:59`).getTime() : null);
/** The premium was agreed before the customer signed the quote: both days are recorded, in that order. */
export const agreedBeforeSigning = (d) => !!d.offerAcceptedAt && !!d.quoteSignedAt && d.offerAcceptedAt <= d.quoteSignedAt;
/**
 * `snap` is `companyGrants.snapshot()`. Delivered: every dossier settled in the period holds a
 * submission receipt, a decision notice and a bank document, received at least what was awarded,
 * and shows the premium agreed before the quote was signed.
 */
export function grantsStanding(snap, now = Date.now(), since = now - DAY) {
  const from = now - GRANTS_DAYS * DAY, all = snap.dossiers || [];
  const ref = (d) => ({ type: "dossier", id: d.id, label: `${d.beneficiary} · ${d.title}`.slice(0, 160) });
  const { lines, push, blockers } = build(ref);
  const at = (d, stage) => reached(d, stage)?.at || 0, proof = (d, stage) => !!reached(d, stage)?.evidenceDocumentId;
  const unfiled = all.filter((d) => GRANT_BEFORE_FILING.includes(d.stage)), settled = all.filter((d) => d.stage === "settled" && at(d, "settled") >= from);
  const awarded = all.filter((d) => d.stage === "awarded"), filed = all.filter((d) => at(d, "submitted") >= from);
  // Filing is the owner's act on the portal: a dossier ready for approval waits for it.
  push("decide", "grants_to_approve", all.filter((d) => d.stage === "review"));
  push("watch", "grants_due_passed", unfiled.filter((d) => dueAt(d) != null && dueAt(d) < now));
  push("watch", "grants_due_soon", unfiled.filter((d) => dueAt(d) != null && dueAt(d) >= now && dueAt(d) <= now + SOON_DAYS * DAY));
  // A quote signed before the premium was agreed voids the file: it is said before anyone files it.
  push("watch", "grants_signed_before_agreed", all.filter((d) => !GRANT_OVER.includes(d.stage) && d.quoteSignedAt && d.offerAcceptedAt && d.quoteSignedAt < d.offerAcceptedAt));
  push("done", "grants_filed", all.filter((d) => at(d, "submitted") >= since));
  push("done", "grants_settled", all.filter((d) => d.stage === "settled" && at(d, "settled") >= since));
  const sum = (rows, key) => rows.reduce((n, d) => n + (Number.isSafeInteger(d[key]) ? d[key] : 0), 0);
  return {
    lines,
    outcome: {
      domain: "grants", days: GRANTS_DAYS, first: !all.length,
      settled: { count: settled.length, cents: sum(settled, "receivedCents"), dated: settled.filter(agreedBeforeSigning).length },
      filed: { count: filed.length },
      awarded: { count: awarded.length, cents: sum(awarded, "awardedCents") - sum(awarded, "receivedCents") },
      preparing: { count: unfiled.length },
      blockers: blockers(),
      delivered: settled.length > 0 && settled.every((d) => proof(d, "submitted") && proof(d, "awarded") && proof(d, "settled") && d.receivedCents >= d.awardedCents && agreedBeforeSigning(d)),
    },
  };
}

// ── Public tenders ───────────────────────────────────────────────────────────
export const TENDERS_DAYS = 90;
const TENDER_BEFORE_DEPOSIT = ["preparing", "review", "approved"];
const time = (iso) => (iso ? Date.parse(iso) : null);
/** Deposited in time: the buyer platform's receipt is attached and dated before the deadline. */
export const depositedInTime = (r) => !!r.deposit?.receiptDocumentId && time(r.deposit.depositedAt) != null && (time(r.deadline) == null || time(r.deposit.depositedAt) < time(r.deadline));
/**
 * `snap` is `companyTenders.snapshot()`. Delivered: every response deposited in the period holds
 * the platform's receipt dated before the deadline and the manifest of files the owner approved.
 * The buyer's decision comes later and is counted apart.
 */
export function tendersStanding(snap, now = Date.now(), since = now - DAY) {
  const from = now - TENDERS_DAYS * DAY, all = snap.responses || [], notices = (snap.notices || []).filter((n) => !n.dismissed);
  const ref = (r) => ({ type: "response", id: r.id, label: `${r.buyer} · ${r.title}`.slice(0, 160) });
  const { lines, push, blockers } = build(ref);
  const before = all.filter((r) => TENDER_BEFORE_DEPOSIT.includes(r.stage)), deadline = (r) => time(r.deadline);
  const depositedAt = (r) => time(r.deposit?.depositedAt), deposited = all.filter((r) => r.deposit && depositedAt(r) >= from);
  const decided = all.filter((r) => ["awarded", "lost"].includes(r.outcome?.result) && (r.outcome.at || 0) >= from);
  // Approving the package and depositing it on the buyer's platform are the owner's acts.
  push("decide", "tenders_to_approve", before.filter((r) => r.stage === "review" && !(deadline(r) < now)));
  push("decide", "tenders_to_deposit", before.filter((r) => r.stage === "approved" && !(deadline(r) < now)));
  push("watch", "tenders_deadline_passed", before.filter((r) => deadline(r) != null && deadline(r) < now));
  push("watch", "tenders_deadline_soon", before.filter((r) => deadline(r) != null && deadline(r) >= now && deadline(r) <= now + SOON_DAYS * DAY));
  push("arrived", "notices_kept", notices.filter((n) => (n.savedAt || 0) >= since));
  push("done", "tenders_deposited", all.filter((r) => r.deposit && depositedAt(r) >= since));
  const margins = deposited.filter((r) => deadline(r) != null && depositedAt(r) < deadline(r)).map((r) => (deadline(r) - depositedAt(r)) / 3600000);
  return {
    lines,
    outcome: {
      domain: "tenders", days: TENDERS_DAYS, first: !all.length && !notices.length,
      deposited: { count: deposited.length, inTime: deposited.filter(depositedInTime).length },
      // The closest a deposit came to its deadline, in whole hours.
      closestHours: margins.length ? Math.floor(Math.min(...margins)) : null,
      decided: { awarded: decided.filter((r) => r.outcome.result === "awarded").length, lost: decided.filter((r) => r.outcome.result === "lost").length },
      undecided: { count: all.filter((r) => r.stage === "deposited").length },
      preparing: { count: before.filter((r) => !(deadline(r) < now)).length },
      kept: { count: notices.filter((n) => !all.some((r) => r.noticeId === n.id) && !(time(n.deadline) < now)).length },
      blockers: blockers(),
      delivered: deposited.length > 0 && deposited.every((r) => depositedInTime(r) && (r.approval?.manifest?.documents || []).length > 0),
    },
  };
}
