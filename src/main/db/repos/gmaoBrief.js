import { get } from "../connection.js";
import { owned } from "./gmaoIntegrity.js";
import * as intake from "./companyIntake.js";
import * as automation from "./gmaoAutomation.js";
import * as noticed from "./gmaoNotices.js";
import * as actions from "./gmaoActions.js";
import * as week from "./gmaoWeek.js";
import { CARRIED_OUT_SQL } from "../../../shared/maintenanceWeek.js";
import * as clientReports from "./gmaoClientReports.js";
import * as quoteDrafts from "./gmaoQuoteDrafts.js";
import * as quoteApprovals from "./gmaoQuoteApprovals.js";
import { received } from "./companySales.js";
import * as register from "./companyRegister.js";
import { workOrderZone } from "./companyZone.js";
import * as dutyRepo from "./gmaoDuty.js";
import * as regulated from "./gmaoRegulated.js";
import * as technicianLinks from "./gmaoTechnicianLinks.js";
import * as calendar from "./gmaoCalendar.js";

const DAY = 86400000;
const OPEN = "status NOT IN ('completed','cancelled')";
// Still to be carried out: work the technician finished waits for its paperwork, not for a slot.
const TO_DO = `status NOT IN (${CARRIED_OUT_SQL})`;

/**
 * The owner's brief: what came in, what the team did, what needs a decision, what could not be
 * placed, and what is drifting. Every line is a count produced by a fixed query and carries the
 * records behind it, so it can be opened and checked. No model writes or computes anything here.
 *
 * A line is `{ code, count, params, refs }`; the screen owns the wording in every language.
 */
export function brief(companyId, { clientId = null, now = Date.now(), since = null } = {}) {
  const { db } = get();
  // "Since yesterday" misses a weekend: the window reaches back to the owner's last look, 30 days at most.
  const seenAt = db.prepare("SELECT seen_at FROM gmao_brief_views WHERE company_id=?").get(companyId)?.seen_at || null;
  since ??= Math.max(now - 30 * DAY, Math.min(now - DAY, seenAt || now));
  if (clientId) owned("gmao_clients", companyId, clientId);
  const siteIds = clientId ? db.prepare("SELECT id FROM gmao_sites WHERE company_id=? AND client_id=?").all(companyId, clientId).map((r) => r.id) : null;
  const scope = siteIds ? ` AND site_id IN (${siteIds.map(() => "?").join(",") || "NULL"})` : "";
  const orders = (where, ...args) =>
    db.prepare(`SELECT id, work_order_number, client_oi_number, title, type, status, scheduled_at, preventive_due_at FROM gmao_work_orders WHERE company_id=?${scope} AND ${where} ORDER BY COALESCE(scheduled_at, preventive_due_at, reported_at) LIMIT 500`)
      .all(companyId, ...(siteIds || []), ...args);
  const orderRef = (w) => ({ type: "work_order", id: w.id, label: `${w.client_oi_number || w.work_order_number} · ${w.title}`.slice(0, 160) });
  const line = (code, rows, params = {}, ref = orderRef) => (rows.length ? [{ code, count: rows.length, params, refs: rows.slice(0, 50).map(ref) }] : []);
  const sections = { arrived: [], done: [], decide: [], unplaced: [], watch: [] };

  // Two records of the company disagree on a fact this team holds: one question, and nothing uses either value meanwhile.
  const clientName = clientId ? db.prepare("SELECT name FROM gmao_clients WHERE id=?").get(clientId)?.name || null : null;
  sections.decide.push(...register.briefLine(companyId, { client: clientName, now }));
  // Accepted work another team handed over is the first thing to decide: until a work order exists, nobody carries it out.
  if (!clientId)
    sections.decide.push(...line("work_received", received(companyId), {}, (h) => ({ type: "handover", id: h.id, label: `${h.customer} · ${h.subject}`.slice(0, 160), team: h.team, ...(h.workOrderId ? { workOrderId: h.workOrderId, workOrderNumber: h.workOrderNumber } : {}), customer: h.customer, scope: String(h.scope || "").slice(0, 600), amountCents: h.amountCents, proof: h.evidenceReference, handedAt: h.handedAt })));

  // ── What came in ───────────────────────────────────────────────────────────
  // Imports are the team's, not one client's: a client filter leaves them out rather than guess.
  if (!clientId) {
    const sources = db.prepare("SELECT id, name, status FROM company_intake_sources WHERE company_id=? AND created_at>=? ORDER BY created_at DESC LIMIT 200").all(companyId, since);
    sections.arrived.push(...line("documents_received", sources, {}, (s) => ({ type: "source", id: s.id, label: s.name })));
    const waiting = sources.filter((s) => s.status === "queued");
    sections.arrived.push(...line("documents_waiting_team", waiting, {}, (s) => ({ type: "source", id: s.id, label: s.name })));
  }
  // Filed here: a filing imported with a restored copy was done in the original.
  const filed = db.prepare("SELECT result FROM company_intake_actions WHERE company_id=? AND status='applied' AND created_at>=? AND result IS NOT NULL AND json_extract(data,'$.imported') IS NULL").all(companyId, since);
  const filedOrders = new Set(filed.flatMap((r) => [].concat(JSON.parse(r.result) || [])).filter((x) => x?.type === "work_order").map((x) => x.id));

  // ── What the team did ──────────────────────────────────────────────────────
  if (filedOrders.size) {
    const rows = orders(`id IN (${[...filedOrders].map(() => "?").join(",")})`, ...filedOrders);
    sections.done.push(...line("filed_corrective", rows.filter((w) => w.type !== "preventive")), ...line("filed_preventive", rows.filter((w) => w.type === "preventive")));
  }
  // Filed without review, because the owner chose so for that kind: each can be undone from here.
  if (!clientId) {
    const auto = intake.autonomy(companyId).flatMap((k) => k.filed.filter((f) => f.decidedAt >= since).map((f) => ({ ...f, kind: k.kind })));
    sections.done.push(...line("auto_filed", auto, {}, (f) => ({ type: "auto", id: f.actionId, sourceId: f.sourceId, kind: f.kind, label: f.title })));
    for (const k of intake.autonomy(companyId).filter((x) => x.offered))
      sections.decide.push({ code: "autonomy_offered", count: k.streak, params: { type: k.kind }, refs: [], autonomy: { kind: k.kind } });
  }
  // What a standing instruction did because the owner let that kind go without asking.
  const actionRef = (a) => ({ type: "action", id: a.id, kind: a.kind, workOrderId: a.workOrderId, label: a.label, scheduledAt: a.scheduledAt, slot: a.slot, deadline: a.deadline, late: a.late, load: a.load, sameSite: a.sameSite,
    subject: a.subject, draft: a.draft, drafter: a.drafter, grounded: a.grounded, issues: a.issues, recipient: a.recipient, refused: a.refused || null, reversible: a.reversible, decidedBy: a.decidedBy, declined: a.declined || null,
    // A slot is judged in its contract's zone, by main and by its card alike (review 30), and every time of a work
    // order is worded on that clock, a visit to announce as much as a slot to book (review 34).
    ...(a.workOrderId ? { timeZone: workOrderZone(companyId, a.workOrderId) } : {}),
    // A message its contract sends at once when approved says so on its card, with the client it goes to.
    ...(a.status === "proposed" ? { mails: actions.mailsAtOnce(companyId, a) } : {}) });
  const carried = actions.carriedOut(companyId, { clientId, since });
  for (const kind of actions.ACTION_KINDS) sections.done.push(...line("actions_carried_out", carried.filter((a) => a.kind === kind), { kind }, actionRef));
  // What the owner refused, each with the reason they gave (review 25): the card says the team reads it, and it does.
  sections.done.push(...line("actions_declined", actions.declined(companyId, { clientId, since }), {}, (x) => x));
  sections.done.push(...line("closed", orders("status='completed' AND completed_at>=?", since)));
  const outbox = (where, ...args) =>
    db.prepare(`SELECT o.id, o.subject, o.work_order_id, o.receipt FROM gmao_outbox o JOIN gmao_work_orders w ON w.id=o.work_order_id WHERE o.company_id=?${scope.replace("site_id", "w.site_id")} AND ${where} LIMIT 200`).all(companyId, ...(siteIds || []), ...args);
  const messageRef = (m) => ({ type: "message", id: m.id, workOrderId: m.work_order_id, label: m.subject });
  sections.done.push(...line("messages_prepared", outbox("o.created_at>=?", since), {}, messageRef));

  // ── What needs the owner ───────────────────────────────────────────────────
  // A technician's report from the field is the first thing to read: it is named, and opens on its own review.
  const reports_ = intake.fieldReportsWaiting(companyId).filter((f) => !siteIds || siteIds.includes(f.siteId));
  // A report checked at receipt and found complete was filed without the owner: it is under "done". What waits
  // here is an exception: a report that lacks something its contract asks, named, or one that was never checked.
  const filed_ = intake.fieldReportsFiled(companyId, since).filter((f) => !siteIds || siteIds.includes(f.siteId));
  // An entry this device refused is still on the technician's phone and nowhere else: said with the reason.
  const refused_ = technicianLinks.refusals(companyId, since).filter((r) => !siteIds || (r.siteId && siteIds.includes(r.siteId)));
  sections.arrived.push(...line("field_entries_refused", refused_, {}, (r) => ({ type: "field_refusal", id: r.id, workOrderId: r.workOrderId, label: (r.workOrder || r.technician).slice(0, 160), technician: r.technician, reason: r.reason, assignee: r.assignee, at: r.refusedAt })));
  if (reports_.length || filed_.length) {
    const known = new Map(db.prepare("SELECT id, work_order_number, client_oi_number, title FROM gmao_work_orders WHERE company_id=?").all(companyId).map((w) => [w.id, w]));
    const reportRef = (f) => {
      const w = known.get(f.workOrderId);
      return { type: "field_report", id: f.actionId, sourceId: f.sourceId, workOrderId: f.workOrderId, label: (w ? `${w.client_oi_number || w.work_order_number} · ${w.title}` : f.workOrder || f.site).slice(0, 160), site: f.site, technician: f.technician, day: f.day, photos: f.photos, signed: f.signed, missing: f.missing || [], late: f.late || null, end: f.end || "", openedOn: f.openedOn || "" };
    };
    // A report that arrived after the office closed its work order, or gave it to someone else, is its own line,
    // whatever else it lacks: the owner reads it knowing what happened to the order meanwhile.
    const late = reports_.filter((f) => f.late);
    const lacking = reports_.filter((f) => !f.late && f.checked && f.missing.length);
    // A report that lacks nothing but whose times cannot be (it ends after it was received, or is dated before
    // its work order was opened) is its own line: it is complete, and its hours are to check.
    const timed = lacking.filter((f) => f.missing.every((m) => m === "visit_ahead" || m === "visit_early"));
    sections.decide.push(...line("field_reports_late", late, {}, reportRef), ...line("field_reports_incomplete", lacking.filter((f) => !timed.includes(f)), {}, reportRef), ...line("field_reports_times", timed, {}, reportRef),
      ...line("field_reports_to_read", reports_.filter((f) => !f.late && !lacking.includes(f)), {}, reportRef));
    // It opens its work order, where it now is; two reports on one order are two lines.
    sections.done.push(...line("field_reports_filed", filed_, {}, (f) => ({ ...reportRef(f), type: "report_filed", signed: true })));
  }
  if (!clientId)
    for (const g of intake.reviewGroups(companyId, { withoutFieldReports: true })) {
      const entry = { code: g.held ? "proposals_held" : "proposals_ready", count: g.count, params: { type: g.type, nature: g.nature, reader: g.reader, reason: g.reason, lowestConfidence: g.lowestConfidence },
        refs: g.samples.map((x) => ({ type: "proposal", id: x.actionId, sourceId: x.sourceId, label: x.title, evidence: x.evidence, error: x.error })), group: { key: g.key, expected: g.count, sources: g.sources, items: g.items } };
      (g.held ? sections.unplaced : sections.decide).push(entry);
    }
  // What standing instructions prepared: each proposal carries its evidence and waits for one decision.
  const proposed = actions.waiting(companyId, { clientId });
  for (const kind of [...actions.ACTION_KINDS, "followup_offer"]) sections.decide.push(...line("actions_proposed", proposed.filter((a) => a.kind === kind), { kind }, actionRef));
  if (!clientId)
    for (const k of actions.autonomy(companyId).filter((x) => x.offered))
      sections.decide.push({ code: "action_autonomy_offered", count: k.streak, params: { kind: k.kind }, refs: [], actionAutonomy: { kind: k.kind } });
  // The coming week, laid out by fixed rules: one decision for the whole team, so it is not shown per client.
  if (!clientId) {
    const next = week.propose(companyId, { now });
    if (next.placed.length && !next.declined) sections.decide.push({ code: "week_proposed", count: next.placed.length, params: {}, refs: [], week: next });
    else if (next.accepted?.undoable) sections.done.push({ code: "week_accepted", count: next.accepted.count, params: {}, refs: [], week: { week: next.week, accepted: next.accepted } });
  }
  // Monthly client reports: prepared from each client's own view, shown to the client only once published.
  const reportRef = (r) => ({ type: "report", id: r.id, clientId: r.clientId, client: r.client, label: `${r.client} · ${r.period.key}`, period: r.period, counts: r.counts, published: r.published, standing: r.standing, auto: r.decision === "auto", decidedBy: r.decidedBy });
  const reports = clientReports.list(companyId, { clientId });
  sections.decide.push(...line("reports_proposed", reports.filter((r) => !r.published), {}, reportRef));
  // Published here: a report imported with a restored copy was published by the original, and is not said as done here.
  sections.done.push(...line("reports_published", reports.filter((r) => r.published && !r.imported && r.decidedAt >= since), {}, reportRef));
  // Findings on file that call for a quote on a dossier that has none: the owner starts it, or sets it aside.
  sections.decide.push(...line("quotes_to_prepare", quoteDrafts.waiting(companyId, { clientId }), {}, (q) => ({ type: "quote_needed", id: q.workOrderId, workOrderId: q.workOrderId, label: q.label, site: q.site, findings: q.findings, ...(q.sales ? { sales: q.sales } : {}) })));
  // A finding proposed to the sales team is read back from its case: not yet priced, priced, or accepted and waiting to come back.
  const sold = quoteDrafts.atSales(companyId, { clientId }), soldRef = (c) => ({ type: "finding_case", id: c.workOrderId, workOrderId: c.workOrderId, label: c.label, team: c.team, stage: c.stage, amountCents: c.amountCents, handed: c.handed });
  sections.watch.push(...line("findings_at_sales", sold.filter((c) => !c.takenOn && c.stage !== "closed"), {}, soldRef));
  // Accepted and back on the dossier the finding was made on: the price the customer agreed to is said here, once.
  sections.done.push(...line("findings_sold", sold.filter((c) => c.takenOn && c.takenAt >= since), {}, soldRef));
  // A client agreed to a quote on its page: the quote is accepted only when the owner accepts that agreement.
  sections.decide.push(...line("quote_approvals", quoteApprovals.waiting(companyId, { clientId }), {}, (a) => ({ type: "quote_approval", id: a.id, workOrderId: a.workOrderId, clientId: a.clientId, label: a.label, signer: a.signer, givenAt: a.givenAt, totalCents: a.totalCents, changed: a.changed, untrusted: true })));
  // What clients submitted through a link allowed to: nothing happens until the owner decides.
  const asked = db.prepare("SELECT r.id, r.client_id, r.data, c.name AS client_name FROM gmao_client_requests r LEFT JOIN gmao_clients c ON c.id=r.client_id AND c.company_id=r.company_id WHERE r.company_id=? AND r.status='received' AND (? IS NULL OR r.client_id=?) ORDER BY r.created_at LIMIT 200").all(companyId, clientId, clientId);
  sections.decide.push(...line("client_requests", asked, {}, (r) => ({ type: "client_request", id: r.id, clientId: r.client_id, clientName: r.client_name || "", label: String(JSON.parse(r.data).subject).slice(0, 200), details: String(JSON.parse(r.data).details || "").slice(0, 600), untrusted: true })));
  sections.decide.push(...line("messages_to_send", outbox("o.status='draft'"), {}, messageRef));
  // A client message the provider did not take is not left for the owner to find in the outbox (review 75-C): it
  // is theirs to send again, or, when the provider confirmed nothing, to check first. Each carries its cause.
  const stayedRef = (m) => ({ ...messageRef(m), failure: (() => { try { return JSON.parse(m.receipt || "{}").failure || null; } catch { return null; } })() });
  sections.decide.push(...line("messages_failed", outbox("o.status='failed'"), {}, stayedRef));
  sections.decide.push(...line("messages_unconfirmed", outbox("o.status='unknown'"), {}, stayedRef));
  sections.decide.push(...line("ready_to_invoice", orders("billing_status='ready_to_invoice'")));
  const purchases = db.prepare(`SELECT p.id, p.description, p.work_order_id FROM gmao_procurements p JOIN gmao_work_orders w ON w.id=p.work_order_id WHERE p.company_id=?${scope.replace("site_id", "w.site_id")} AND p.status='requested' LIMIT 200`).all(companyId, ...(siteIds || []));
  sections.decide.push(...line("purchases_to_decide", purchases, {}, (p) => ({ type: "purchase", id: p.id, workOrderId: p.work_order_id, label: p.description })));

  // Regulated outputs, from the same standing their blocks show (regulatedDue.js): a two-year maintenance that is
  // late, falls due soon or was never recorded (each can be opened as a work order from here, under a name), an
  // attestation to prepare within its fifteen days or past them, and the records the team needs to tell.
  const owed = regulated.due(companyId, { now, siteIds }).lines;
  sections.decide.push(...owed.maintenance_overdue, ...owed.maintenance_due_soon, ...owed.maintenance_unrecorded, ...owed.attestations_to_prepare, ...owed.attestations_late, ...owed.regulated_to_complete);

  // A voicemail nobody has listened to may be a breakdown: it waits here, with the decisions.
  if (!clientId) {
    const unheard = db.prepare("SELECT id, name, created_at FROM company_intake_sources WHERE company_id=? AND status='review' AND json_extract(data,'$.metadata.recording.state')='to_hear' ORDER BY created_at LIMIT 100").all(companyId);
    sections.decide.push(...line("recordings_to_hear", unheard, {}, (s) => ({ type: "source", id: s.id, label: s.name, at: s.created_at })));
  }

  // ── What could not be placed ───────────────────────────────────────────────
  if (!clientId) {
    const unread = db.prepare("SELECT id, name, error FROM company_intake_sources WHERE company_id=? AND status='review' AND error IS NOT NULL AND json_extract(data,'$.metadata.recording') IS NULL LIMIT 100").all(companyId);
    sections.unplaced.push(...line("documents_unread", unread, {}, (s) => ({ type: "source", id: s.id, label: s.name, error: s.error })));
  }

  // ── What is drifting, though nobody asked ──────────────────────────────────
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const start = today.getTime();
  // Contract deadlines against who is on duty (shared/dutyHours.js), exceptions only: the ones nobody is there to
  // hold are said before they pass, the ones that passed on open work say who was on duty, and with no hours entered
  // the brief asks for them once, where the owner decides.
  const drift = dutyRepo.drifting(companyId, { now, siteIds });
  sections.watch.push(...line("deadlines_unattended", drift.unattended, {}, (r) => r));
  sections.watch.push(...line("deadlines_missed", drift.missed, {}, (r) => r));
  if (!drift.hours && drift.unread) sections.decide.push({ code: "duty_hours_missing", count: drift.unread, params: {}, refs: [] });
  // The connected calendar, where the owner said planned visits are written: what it took since the last look, and
  // each write it refused or never answered. The team tries those again; the owner reads which visit is not there.
  const held_ = calendar.told(companyId, since), inScope = (r) => !siteIds || siteIds.includes(r.siteId);
  sections.done.push(...line("calendar_visits_held", held_.held.filter(inScope), {}, (r) => r));
  sections.watch.push(...line("calendar_writes_failed", held_.failed.filter(inScope), {}, (r) => r));
  // A leak check past the interval its equipment's band asks, or none on record where the band asks one.
  sections.watch.push(...owed.leak_checks_overdue);
  sections.watch.push(...line("preventive_overdue", orders(`${TO_DO} AND type='preventive' AND COALESCE(scheduled_at, preventive_due_at) < ?`, start)));
  sections.watch.push(...line("corrective_unplanned", orders(`${TO_DO} AND type<>'preventive' AND scheduled_at IS NULL AND COALESCE(received_at, reported_at) < ?`, now - 2 * DAY)));
  // Standing instructions the owner wrote: each line is one rule and the work orders that break it now.
  for (const f of automation.findings(companyId, { now, clientId }))
    sections.watch.unshift({ code: "policy_breach", count: f.orders.length, params: { rule: f.policy.rule, ...f.policy.params, scoped: !!f.policy.clientId }, policy: { id: f.policy.id },
      refs: f.orders.slice(0, 50).map((o) => ({ type: "work_order", id: o.id, label: `${o.number} · ${o.title}`.slice(0, 160) })) });
  sections.watch.push(...noticed.notices(companyId, { now, clientId }));
  sections.watch.push(...line("planned_today", orders(`${OPEN} AND scheduled_at >= ? AND scheduled_at < ?`, start, start + DAY)));
  sections.watch.push(...line("preventive_next_30_days", orders(`${TO_DO} AND type='preventive' AND COALESCE(scheduled_at, preventive_due_at) >= ? AND COALESCE(scheduled_at, preventive_due_at) < ?`, start + DAY, start + 31 * DAY)));
  // Imports and their proposals belong to the team, not to one client: under a client filter they
  // are left out, and the brief says how many so nothing is hidden silently.
  const hidden = clientId
    ? { documents: db.prepare("SELECT count(*) n FROM company_intake_sources WHERE company_id=? AND created_at>=?").get(companyId, since).n, proposals: intake.reviewGroups(companyId).reduce((n, g) => n + g.count, 0) }
    : null;
  return { generatedAt: now, since, seenAt, hidden, clientId, sections, empty: Object.values(sections).every((x) => !x.length) };
}

/** The owner has looked: the next brief starts from here. */
export function markSeen(companyId, now = Date.now()) {
  const { db } = get();
  db.prepare("INSERT INTO gmao_brief_views(company_id,seen_at,previous_seen_at) VALUES(?,?,NULL) ON CONFLICT(company_id) DO UPDATE SET previous_seen_at=gmao_brief_views.seen_at, seen_at=excluded.seen_at").run(companyId, now);
  return { seenAt: now };
}
