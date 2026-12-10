/**
 * Where a purchasing, grants or public-tenders team stands against what it exists for, computed
 * from the records the team already keeps. Fixed code only: every count is a filter over records,
 * and every line carries the records it counts. The tests of each "delivered" are the entries of
 * docs/TEAM_OUTCOMES.md. Nothing here writes; the screen owns the wording.
 *
 * Each function returns `{ outcome, lines }`: the outcome leads the team's brief, the lines join
 * its sections (`decide`, `watch`, `arrived`, `done`) and are what a blocker opens on.
 */
import { dayOf, localDay, addDays, addMonths, daysBetween } from "./calendarDay.js";
import { assessLogistics } from "./purchasingLogistics.js";

const DAY = 86400000;
const SOON_DAYS = 7;
const said = (v) => !!String(v ?? "").trim();
const mean = (xs) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
/**
 * A "Measured by" figure of docs/TEAM_OUTCOMES.md: its values, and the records behind it (those
 * that miss it first). `unchecked` counts the records the figure could not be computed on, and
 * why is said by its code; a figure is never computed on a part and shown as the whole.
 */
const measure = (code, values, refs) => ({ code, ...values, refs: refs.slice(0, 50) });
const build = (ref) => {
  const lines = { arrived: [], done: [], decide: [], watch: [] };
  // One record, one blocker: a record already listed under an earlier line of "decide" or "watch" is not listed again,
  // so the order of the calls is the order of urgency.
  const listed = new Set(), key = (row) => ref(row).id;
  const push = (section, code, all) => {
    const blocking = section === "decide" || section === "watch", rows = blocking ? all.filter((row) => !listed.has(key(row))) : all;
    if (blocking) rows.forEach((row) => listed.add(key(row)));
    if (rows.length) lines[section].push({ code, count: rows.length, params: {}, refs: rows.slice(0, 50).map(ref), keys: rows.map((row) => { const r = ref(row); return `${r.type}:${r.id}`; }) });
  };
  const blockers = () => [...lines.decide, ...lines.watch].map((l) => ({ code: l.code, count: l.count }));
  return { lines, push, blockers };
};

// ── Purchasing ───────────────────────────────────────────────────────────────
export const PURCHASING_DAYS = 30;
/** An invoice within one euro of its order is rounding: it passes, and keeps the difference as a note. */
export const INVOICE_TOLERANCE_CENTS = 100;
/**
 * The day promised to the asking team when an order is issued, and where it comes from: the day
 * agreed with the asking team if one was typed ("agreed"), else the arrival day logistics knew at
 * issue ("logistics"), else the issue day plus the selected quote's lead time ("lead_time"). An
 * order keeps what it was given at issue; one issued before that was kept gets it by the same rule.
 */
export function promisedFor(request, order, quote = null, logistics = null) {
  if (order?.promisedDay) return { day: order.promisedDay, source: order.promisedSource || "agreed" };
  const agreed = request?.neededDay || dayOf(request?.neededAt);
  if (agreed) return { day: agreed, source: "agreed" };
  const arrival = dayOf(logistics?.expectedAt || logistics?.requiredAt) || dayOf(order?.promisedAt);
  if (arrival) return { day: arrival, source: "logistics" };
  if (order?.issuedAt && Number.isFinite(Number(quote?.leadDays))) return { day: addDays(localDay(order.issuedAt), Math.ceil(Number(quote.leadDays))), source: "lead_time" };
  return { day: null, source: null };
}
/**
 * Where a request with a selected quote stands with its approvers, by the same test as issuing the
 * order: "approved", "rejected" (an approver refused this revision), "expired" (the selected
 * quote's validity has passed) or "waiting" (the current revision still lacks an approval).
 */
export function approvalState(request, quote, approvals = [], settings = {}, now = Date.now()) {
  if (!quote) return "waiting";
  if (quote.validUntil && quote.validUntil < now) return "expired";
  const mine = approvals.filter((a) => a.requestId === request.id && a.requestRevision === request.revision && a.quoteRevision === quote.revision && (settings.validatedAt == null || a.policyValidatedAt === settings.validatedAt));
  if (mine.some((a) => a.decision === "rejected")) return "rejected";
  const approved = mine.filter((a) => a.decision === "approved");
  const direction = ["tender", "contract"].includes(request.type) || (settings.directionThresholdCents != null && quote.totalCents >= settings.directionThresholdCents);
  return new Set(approved.map((a) => a.approvalSeatId || a.approverId)).size >= (settings.approvalCount || 1) && (!direction || approved.some((a) => a.direction)) ? "approved" : "waiting";
}
/**
 * `snap` is `purchasing.snapshot()`. A request is closed when its order was received in full.
 * Delivered: every request closed in the period holds the selected quote with its evidence, a
 * named approval, a numbered order, receipts equal to the order, a supplier invoice matched to
 * both and a payment with its bank reference. Days are calendar days: a receipt counts on the day
 * of its delivery note.
 */
export function purchasingStanding(snap, now = Date.now(), since = now - DAY) {
  const today = localDay(now), from = addDays(today, -PURCHASING_DAYS), by = (rows, key) => rows.reduce((m, x) => m.set(x[key], [...(m.get(x[key]) || []), x]), new Map());
  const orders = new Map((snap.orders || []).map((o) => [o.requestId, o])), quotes = new Map((snap.quotes || []).map((q) => [q.id, q]));
  const receipts = by(snap.receipts || [], "orderId"), invoices = by(snap.invoices || [], "orderId"), payments = by(snap.payments || [], "invoiceId");
  const plans = new Map((snap.logistics || []).map((p) => [p.requestId, p]));
  const all = (snap.requests || []).filter((r) => r.status !== "cancelled").map((request) => {
    const order = orders.get(request.id) || null, got = order ? receipts.get(order.id) || [] : [], bills = order ? invoices.get(order.id) || [] : [];
    const full = !!order && request.status === "received" && got.length > 0;
    const paid = bills.find((i) => (payments.get(i.id) || []).some((p) => said(p.providerReference)));
    // Invoices in the order they were recorded: the first is what the supplier sent first.
    const firstBill = [...bills].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))[0] || null;
    const matched = bills.find((i) => ["matched", "paid"].includes(i.status));
    const quote = quotes.get(request.selectedQuoteId) || null;
    const promised = order ? promisedFor(request, order, quotes.get(order.quoteId) || quote, null) : { day: null, source: null };
    const receivedDay = full ? got.map((x) => x.receivedDay || localDay(x.receivedAt || 0)).sort().pop() : null;
    const approved = !!order && (order.approvals || []).some((a) => a.decision === "approved" && said(a.approverName));
    // Each proof the outcome asks of a closed request, by name.
    const missing = !full ? [] : [!quote || !said(quote.evidenceReference) ? "quote_evidence" : null, !approved ? "approval" : null, !said(order.number) ? "order_number" : null, !matched ? "invoice" : null, !paid ? "payment" : null].filter(Boolean);
    const settledBill = paid || matched || null, quoted = quote?.totalCents ?? order?.totalCents ?? null;
    // The price the supplier billed: its latest invoice for the order, whatever its status. An invoice beyond the one-euro
    // rounding is disputed, never matched, so an overcharge is a disputed invoice and counts as billed above the quote.
    const billed = [...bills].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)).pop() || null;
    // The margin the job made, by the same reckoning as at ordering (the adverse margin), with the price billed in place
    // of the quote's. A plan with a cost still missing or only estimated has no margin to check: it is never met at 0.
    const plan = plans.get(request.id), margin = (() => {
      if (!full || !plan || !(plan.salePriceCents > 0) || !quote || !billed) return null;
      const extra = Math.round((billed.totalCents - (order.totalCents ?? billed.totalCents)) / (1 + Number(order.vatRate || 0) / 100));
      const reckoned = assessLogistics(plan, { ...quote, validUntil: null, subtotalCents: quote.subtotalCents + extra }, now);
      if (reckoned.warnings.some((w) => /^(?:missing|estimated):/.test(w))) return null;
      const pct = reckoned.adverseMarginPct;
      return pct == null ? null : { pct, target: plan.targetMarginPct ?? 30 };
    })();
    return {
      request, order, full, receivedDay, plan, margin, firstBill, quoted, settledBill, billed, receivedAt: full ? Math.max(...got.map((x) => x.receivedAt || 0)) : null, promisedDay: promised.day, promisedSource: promised.source, paid: !!paid, matched: !!matched, missing,
      approval: !order && request.status === "awaiting_approval" ? approvalState(request, quote, snap.approvals || [], snap.settings || {}, now) : null,
      // A disputed invoice stops blocking once another invoice of the same order is matched or paid.
      differs: matched ? [] : bills.filter((i) => i.status !== "paid" && Math.abs(i.totalCents - order.totalCents) > INVOICE_TOLERANCE_CENTS),
      onTime: full && promised.day ? receivedDay <= promised.day : null,
      complete: full && !missing.length,
    };
  });
  const ref = (x) => ({ type: "request", id: x.request.id, label: [x.order?.number, x.request.title].filter(Boolean).join(" · ").slice(0, 160), ...(x.missing.length ? { missing: x.missing } : {}) });
  const { lines, push, blockers } = build(ref);
  const closed = all.filter((x) => x.full && x.receivedDay >= from), waiting = all.filter((x) => x.order && !x.full);
  // Only a request whose current revision still lacks an approval waits for an approver.
  push("decide", "purchases_to_approve", all.filter((x) => x.approval === "waiting"));
  push("decide", "purchases_to_order", all.filter((x) => x.approval === "approved"));
  // Refused, or its quote has expired: another quote is selected or the request is closed.
  push("decide", "purchases_refused", all.filter((x) => x.approval === "rejected" || x.approval === "expired"));
  // Paying is the owner's act, outside the application: a matched invoice waits for it.
  push("decide", "invoices_to_pay", all.filter((x) => x.full && x.matched && !x.paid));
  push("watch", "orders_late", waiting.filter((x) => x.promisedDay && x.promisedDay < today));
  push("watch", "invoices_differ", all.filter((x) => x.differs.length));
  // Received in full and still short of a proof that no other line names: which one is said beside each.
  push("watch", "requests_missing_proof", all.filter((x) => x.full && x.missing.length && !(x.matched && !x.paid && x.missing.length === 1) && !x.differs.length));
  push("arrived", "requests_opened", all.filter((x) => (x.request.createdAt || 0) >= since));
  push("done", "orders_received", all.filter((x) => x.full && x.receivedAt >= since));
  const dated = closed.filter((x) => x.onTime != null), lead = closed.filter((x) => x.request.createdAt).map((x) => Math.max(0, daysBetween(localDay(x.request.createdAt), x.receivedDay)));
  // Price billed against the quote, on every invoiced order; above means beyond the one-euro rounding.
  const priced = closed.filter((x) => x.billed && x.quoted != null), above = priced.filter((x) => x.billed.totalCents - x.quoted > INVOICE_TOLERANCE_CENTS);
  // Matched at first reading: the first invoice recorded agrees with the order within the rounding.
  const billed = closed.filter((x) => x.firstBill), firstWrong = billed.filter((x) => Math.abs(x.firstBill.differenceCents ?? x.firstBill.totalCents - x.order.totalCents) > INVOICE_TOLERANCE_CENTS);
  const margined = closed.filter((x) => x.margin), under = margined.filter((x) => x.margin.pct < x.margin.target);
  const measures = [
    measure("price_paid", { count: priced.length, billedCents: priced.reduce((n, x) => n + x.billed.totalCents, 0), quotedCents: priced.reduce((n, x) => n + x.quoted, 0), above: above.length, unchecked: closed.length - priced.length }, [...above, ...closed.filter((x) => !priced.includes(x))].map(ref)),
    // "N sans facture" opens those orders first: what is not checked is listed before what was found wrong.
    measure("invoices_first", { count: billed.length, matched: billed.length - firstWrong.length, unchecked: closed.length - billed.length }, [...closed.filter((x) => !x.firstBill), ...firstWrong].map(ref)),
    // A job with no selling price on its logistics plan, or with a cost missing or estimated, has no margin to compare:
    // it is counted as not checked.
    measure("margin", { count: margined.length, met: margined.length - under.length, unchecked: closed.length - margined.length }, [...under, ...closed.filter((x) => !x.margin)].map(ref)),
  ];
  return {
    lines,
    outcome: {
      domain: "purchasing", days: PURCHASING_DAYS, first: !(snap.requests || []).length,
      received: { count: closed.length, onTime: dated.filter((x) => x.onTime).length, late: dated.filter((x) => !x.onTime).length, undated: closed.length - dated.length, paid: closed.filter((x) => x.paid).length, proven: closed.filter((x) => x.complete).length },
      leadDays: lead.length ? Math.round(lead.reduce((a, b) => a + b, 0) / lead.length) : null,
      waiting: { count: waiting.length }, open: { count: all.filter((x) => !x.order).length },
      blockers: blockers(),
      measures,
      delivered: closed.length > 0 && closed.every((x) => x.complete),
    },
  };
}

// ── Grants and incentives ────────────────────────────────────────────────────
export const GRANTS_DAYS = 90;
const GRANT_OVER = ["settled", "rejected", "withdrawn"], GRANT_BEFORE_FILING = ["qualification", "documents", "review"], GRANT_FILED = ["submitted", "instruction"];
const reached = (record, stage) => [...(record.history || [])].reverse().find((h) => h.to === stage) || null;
/** The day the premium offer was accepted, and the day the customer signed the quote: calendar days, as recorded in the dossier. */
export const offerAcceptedDay = (d) => d.offerAcceptedDay || dayOf(d.offerAcceptedAt);
export const quoteSignedDay = (d) => d.quoteSignedDay || dayOf(d.quoteSignedAt);
/** The day of the works invoice, which dates the end of the operation: the file is lodged within 12 months of it. */
export const GRANT_FILING_MONTHS = 12;
/** The premium was agreed before the customer signed the quote: both days are recorded, in that order. */
export const agreedBeforeSigning = (d) => !!offerAcceptedDay(d) && !!quoteSignedDay(d) && offerAcceptedDay(d) <= quoteSignedDay(d);
/**
 * `snap` is `companyGrants.snapshot()`. Delivered: every dossier settled in the period holds a
 * submission receipt, a decision notice and a bank document, received at least what was awarded,
 * and shows the premium agreed before the quote was signed.
 */
export function grantsStanding(snap, now = Date.now(), since = now - DAY) {
  const from = now - GRANTS_DAYS * DAY, all = snap.dossiers || [], today = localDay(now), soon = addDays(today, SOON_DAYS);
  const ref = (d) => ({ type: "dossier", id: d.id, label: `${d.beneficiary} · ${d.title}`.slice(0, 160) });
  const { lines, push, blockers } = build(ref);
  const at = (d, stage) => reached(d, stage)?.at || 0, proof = (d, stage) => !!reached(d, stage)?.evidenceDocumentId;
  const unfiled = all.filter((d) => GRANT_BEFORE_FILING.includes(d.stage)), settled = all.filter((d) => d.stage === "settled" && at(d, "settled") >= from);
  const awarded = all.filter((d) => d.stage === "awarded"), filed = all.filter((d) => at(d, "submitted") >= from);
  // With the administration, whatever the day it was filed: a dossier filed six months ago is still in progress.
  const instructed = all.filter((d) => GRANT_FILED.includes(d.stage));
  // A quote signed before the premium was agreed voids the file: it is said before anyone files it.
  push("watch", "grants_signed_before_agreed", all.filter((d) => !GRANT_OVER.includes(d.stage) && quoteSignedDay(d) && offerAcceptedDay(d) && quoteSignedDay(d) < offerAcceptedDay(d)));
  push("watch", "grants_due_passed", unfiled.filter((d) => d.dueDate && d.dueDate < today));
  // The administration asked for a correction and its day has passed.
  push("watch", "grants_correction_overdue", instructed.filter((d) => (d.corrections || []).length && d.dueDate && d.dueDate < today));
  // Filing is the owner's act on the portal: a dossier ready for approval waits for it.
  push("decide", "grants_to_approve", all.filter((d) => d.stage === "review"));
  push("watch", "grants_due_soon", unfiled.filter((d) => d.dueDate && d.dueDate >= today && d.dueDate <= soon));
  // Without both days recorded, a settled premium can never be shown as agreed before the signature.
  push("watch", "grants_days_missing", all.filter((d) => !["rejected", "withdrawn"].includes(d.stage) && (!offerAcceptedDay(d) || !quoteSignedDay(d))));
  push("done", "grants_filed", all.filter((d) => at(d, "submitted") >= since));
  push("done", "grants_settled", all.filter((d) => d.stage === "settled" && at(d, "settled") >= since));
  const sum = (rows, key) => rows.reduce((n, d) => n + (Number.isSafeInteger(d[key]) ? d[key] : 0), 0);
  // An invoice day after the filing is a mistyped day, not a negative delay: like a missing one, it is not checked.
  const filedDay = (d) => localDay(at(d, "submitted")), invoiced = filed.filter((d) => d.invoiceDay && d.invoiceDay <= filedDay(d));
  const late = invoiced.filter((d) => filedDay(d) > addMonths(d.invoiceDay, GRANT_FILING_MONTHS)), asked = filed.filter((d) => (d.corrections || []).length);
  const paidAfter = settled.filter((d) => at(d, "submitted"));
  const measures = [
    measure("filed_in_window", { count: invoiced.length, inside: invoiced.length - late.length, unchecked: filed.length - invoiced.length }, [...late, ...filed.filter((d) => !invoiced.includes(d))].map(ref)),
    measure("corrections", { count: filed.length, corrections: filed.reduce((n, d) => n + (d.corrections || []).length, 0), dossiers: asked.length }, asked.map(ref)),
    measure("invoice_to_filing", { count: invoiced.length, days: mean(invoiced.map((d) => daysBetween(d.invoiceDay, filedDay(d)))), unchecked: filed.length - invoiced.length }, [...filed.filter((d) => !invoiced.includes(d)), ...invoiced].map(ref)),
    measure("filing_to_payment", { count: paidAfter.length, days: mean(paidAfter.map((d) => daysBetween(filedDay(d), localDay(at(d, "settled"))))) }, paidAfter.map(ref)),
    measure("amounts", { count: settled.length, estimatedCents: sum(settled, "estimatedCents"), awardedCents: sum(settled, "awardedCents"), receivedCents: sum(settled, "receivedCents") }, settled.map(ref)),
  ];
  return {
    lines,
    outcome: {
      domain: "grants", days: GRANTS_DAYS, first: !all.length,
      settled: { count: settled.length, cents: sum(settled, "receivedCents"), dated: settled.filter(agreedBeforeSigning).length },
      filed: { count: filed.length },
      instructed: { count: instructed.length },
      awarded: { count: awarded.length, cents: sum(awarded, "awardedCents") - sum(awarded, "receivedCents") },
      preparing: { count: unfiled.length },
      blockers: blockers(),
      measures,
      delivered: settled.length > 0 && settled.every((d) => proof(d, "submitted") && proof(d, "awarded") && proof(d, "settled") && d.receivedCents >= d.awardedCents && agreedBeforeSigning(d)),
    },
  };
}

// ── Public tenders ───────────────────────────────────────────────────────────
export const TENDERS_DAYS = 90;
const TENDER_BEFORE_DEPOSIT = ["preparing", "review", "approved"];
const time = (iso) => { const t = iso ? Date.parse(iso) : NaN; return Number.isFinite(t) ? t : null; };
/** Deposited in time: the buyer platform's receipt is attached and the time printed on it is before the deadline. */
export const depositedInTime = (r) => !!r.deposit?.receiptDocumentId && time(r.deposit.depositedAt) != null && (time(r.deadline) == null || time(r.deposit.depositedAt) < time(r.deadline));
/** The files deposited are the ones the owner approved: the deposit keeps the approved manifest's files, one for one. */
export function depositedAsApproved(r) {
  const approved = (r.approval?.manifest?.documents || []).map((d) => d.sha256 || d.id).sort();
  if (!approved.length) return false;
  if (!r.deposit?.documents) return true;
  const sent = r.deposit.documents.map((d) => d.sha256 || d.id).sort();
  return sent.length === approved.length && sent.every((x, i) => x === approved[i]);
}
/**
 * `snap` is `companyTenders.snapshot()`. Delivered: every response deposited in the period holds
 * the platform's receipt dated before the deadline and the manifest of files the owner approved.
 * The buyer's decision comes later and is counted apart. A response or a notice with no deadline
 * is still in progress: no deadline is not a deadline passed.
 */
export function tendersStanding(snap, now = Date.now(), since = now - DAY) {
  const from = now - TENDERS_DAYS * DAY, all = snap.responses || [], notices = (snap.notices || []).filter((n) => !n.dismissed);
  const ref = (r) => ({ type: "response", id: r.id, label: `${r.buyer} · ${r.title}`.slice(0, 160) });
  const { lines, push, blockers } = build(ref);
  const before = all.filter((r) => TENDER_BEFORE_DEPOSIT.includes(r.stage)), deadline = (r) => time(r.deadline), passed = (r) => deadline(r) != null && deadline(r) < now;
  const depositedAt = (r) => time(r.deposit?.depositedAt), deposited = all.filter((r) => r.deposit && depositedAt(r) >= from);
  const decided = all.filter((r) => ["awarded", "lost"].includes(r.outcome?.result) && (r.outcome.at || 0) >= from);
  push("watch", "tenders_deadline_passed", before.filter(passed));
  // Approving the package and depositing it on the buyer's platform are the owner's acts.
  push("decide", "tenders_to_approve", before.filter((r) => r.stage === "review"));
  push("decide", "tenders_to_deposit", before.filter((r) => r.stage === "approved"));
  push("watch", "tenders_deadline_soon", before.filter((r) => deadline(r) != null && deadline(r) >= now && deadline(r) <= now + SOON_DAYS * DAY));
  push("watch", "tenders_no_deadline", before.filter((r) => deadline(r) == null));
  // Deposited longer ago than the period, and the buyer's decision is still not recorded.
  push("watch", "tenders_no_decision", all.filter((r) => r.stage === "deposited" && depositedAt(r) != null && depositedAt(r) < from));
  push("arrived", "notices_kept", notices.filter((n) => (n.savedAt || 0) >= since));
  push("done", "tenders_deposited", all.filter((r) => r.deposit && depositedAt(r) >= since));
  const margins = deposited.filter((r) => deadline(r) != null && depositedAt(r) < deadline(r)).map((r) => (deadline(r) - depositedAt(r)) / 60000);
  const count = (key, rows) => (Number.isSafeInteger(snap.counts?.[key]) ? snap.counts[key] : rows.length);
  // A bulletin's publication is a day: read as the day written, never as an instant at midnight UTC (a day early in
  // Martinique). A deposit counts for a notice kept in the period only when its response answers that notice.
  const keptNow = notices.filter((n) => (n.savedAt || 0) >= from), published = keptNow.filter((n) => dayOf(n.publishedAt) != null);
  const answers = (n) => all.filter((r) => r.noticeId === n.id && r.deposit && depositedAt(r) != null), answered = keptNow.filter((n) => answers(n).length);
  const noticeRef = (n) => ({ type: "notice", id: n.id, label: `${n.buyer || ""} · ${n.title || ""}`.replace(/^ · /, "").slice(0, 160) });
  const measures = [
    // The kept notices still without a deposited response come first: they are what the measure asks about.
    measure("deposits_per_notice", { count: keptNow.length, deposited: answered.length }, [...keptNow.filter((n) => !answered.includes(n)).map(noticeRef), ...answered.flatMap(answers).map(ref)]),
    measure("publication_to_kept", { count: published.length, days: mean(published.map((n) => Math.max(0, daysBetween(dayOf(n.publishedAt), localDay(n.savedAt))))), unchecked: keptNow.length - published.length }, [...keptNow.filter((n) => !published.includes(n)), ...published].map(noticeRef)),
  ];
  return {
    lines,
    outcome: {
      domain: "tenders", days: TENDERS_DAYS, first: !count("responses", all) && !count("notices", notices),
      deposited: { count: deposited.length, inTime: deposited.filter(depositedInTime).length, asApproved: deposited.filter(depositedAsApproved).length },
      // The closest a deposit came to its deadline, in whole minutes.
      closestMinutes: margins.length ? Math.floor(Math.min(...margins)) : null,
      closestHours: margins.length ? Math.floor(Math.min(...margins) / 60) : null,
      decided: { awarded: decided.filter((r) => r.outcome.result === "awarded").length, lost: decided.filter((r) => r.outcome.result === "lost").length },
      undecided: { count: all.filter((r) => r.stage === "deposited").length },
      preparing: { count: before.filter((r) => !passed(r)).length },
      kept: { count: notices.filter((n) => !all.some((r) => r.noticeId === n.id) && !(time(n.deadline) != null && time(n.deadline) < now)).length },
      blockers: blockers(),
      measures,
      delivered: deposited.length > 0 && deposited.every((r) => depositedInTime(r) && depositedAsApproved(r)),
    },
  };
}
