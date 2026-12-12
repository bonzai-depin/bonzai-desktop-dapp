import { providerName } from "../../../shared/providerName.js";
import { createHash, randomUUID } from "node:crypto";
import { denialReason } from "../../../shared/denialReason.js";
import * as blobs from "../blobs.js";
import { get } from "../connection.js";
import { owned } from "./gmaoIntegrity.js";
import * as gmao from "./gmao.js";
import * as audit from "./audit.js";
import * as actions from "./gmaoActions.js";
import { parseQuestion, answers, periodField } from "../../../shared/maintenanceQuestions.js";
import { validateQuery, runQuery, wordQuery } from "../../../shared/maintenanceQueries.js";
import { repeatFailures, deadlineDrift, lateAcknowledgements, HISTORY_RULES } from "../../../shared/maintenanceHistory.js";
import { proposeSlot } from "../../../shared/maintenanceSlots.js";
import { slotProblem, calendarDay, dayStartIn } from "../../../shared/proposalDay.js";
import { workOrderZone, sitesZone } from "./companyZone.js";
import * as automation from "./gmaoAutomation.js";

const DAY = 86400000;
const db = () => get().db;
const norm = (v) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const orderLabel = (o) => `${o.client_oi_number || o.work_order_number} · ${o.title}`.slice(0, 160);

/**
 * What nobody asked about: dossiers a filed report should close, findings that call for a follow-up,
 * likely duplicates, contracts about to lapse and records missing what the work needs. Each notice is
 * a fixed query over the records and names them; it changes nothing by itself.
 */
/**
 * Review 64. A contract's days are calendar days, each kept as its midnight in UTC (the contract's form). A contract
 * runs to the end of its last day on the sites' clock and starts when its first day does there. Read as instants, a
 * contract ending on the 31st was over from 20:00 on the 30th in Fort-de-France. Returns how many days from today,
 * on site, a kept day is: 0 today, negative once it is past.
 */
const contractDays = (companyId, now) => { const today = calendarDay(now, sitesZone(companyId)); return (ms) => calendarDay(ms, "UTC") - today; };

export function notices(companyId, { now = Date.now(), clientId = null, full = false } = {}) {
  if (clientId) owned("gmao_clients", companyId, clientId);
  const sites = db().prepare("SELECT id, name, client_id FROM gmao_sites WHERE company_id=?").all(companyId).filter((s) => !clientId || s.client_id === clientId);
  const mine = new Set(sites.map((s) => s.id));
  const orders = db().prepare("SELECT id, site_id, asset_id, title, status, type, work_order_number, client_oi_number, request_key, received_at, reported_at, acknowledged_at, intervention_due_at, scheduled_at FROM gmao_work_orders WHERE company_id=?").all(companyId).filter((o) => mine.has(o.site_id));
  const byId = new Map(orders.map((o) => [o.id, o])), open = (o) => !["completed", "cancelled"].includes(o.status);
  const records = db().prepare("SELECT id, kind, work_order_id, data, created_at FROM gmao_case_records WHERE company_id=? AND work_order_id IS NOT NULL AND kind IN ('signature','equipment')").all(companyId)
    .filter((r) => byId.has(r.work_order_id)).map((r) => ({ ...r, data: JSON.parse(r.data) }));
  // A brief shows 50 of a kind; `full` keeps them all, for main to read back what it offers (offeredDriftSlot).
  const out = [], add = (code, refs, params = {}) => refs.length && out.push({ code, count: refs.length, params, refs: full ? refs : refs.slice(0, 50) });
  const ref = (o) => ({ type: "work_order", id: o.id, label: orderLabel(o) });

  // A slip the client signed is on file, yet the dossier is still open: it is ready to be closed.
  const signed = new Set(records.filter((r) => r.kind === "signature" && r.data.role !== "technician" && r.data.status === "present").map((r) => r.work_order_id));
  add("report_closes_dossier", orders.filter((o) => open(o) && signed.has(o.id)).map(ref));

  // A machine left degraded or out of service, with nothing opened since to deal with it.
  const followed = new Set(orders.map((o) => o.request_key).filter((k) => String(k || "").startsWith("followup:")).map((k) => k.slice(9)));
  add("followup_needed", records
    .filter((r) => r.kind === "equipment" && ["degraded", "out_of_service"].includes(r.data.outcome) && !open(byId.get(r.work_order_id)) && !followed.has(r.id))
    .map((r) => ({ type: "finding", id: r.id, workOrderId: r.work_order_id, label: `${r.data.label || byId.get(r.work_order_id).title} · ${r.data.nextAction || r.data.outcome}`.slice(0, 200), outcome: r.data.outcome })));

  // The same request twice: same client order number, or same site and same wording, both still open.
  const groups = new Map();
  for (const o of orders.filter(open)) {
    for (const k of [o.client_oi_number && `n:${norm(o.client_oi_number)}`, `t:${o.site_id}:${o.type}:${norm(o.title)}`].filter(Boolean)) groups.set(k, [...(groups.get(k) || []), o]);
  }
  const dup = new Map();
  for (const list of groups.values()) if (list.length > 1) for (const o of list) dup.set(o.id, o);
  add("duplicates_suspected", [...dup.values()].map(ref));

  const contracts = db().prepare("SELECT id, client_id, name, ends_at FROM gmao_service_contracts WHERE company_id=? AND ends_at IS NOT NULL").all(companyId).filter((c) => !clientId || c.client_id === clientId);
  // Ended in the last 30 days, or ending within 60: counted in days on site, the last day being a day of the contract.
  const daysTo = contractDays(companyId, now);
  add("contract_lapsing", contracts.filter((c) => daysTo(c.ends_at) >= -30 && daysTo(c.ends_at) < 60).map((c) => ({ type: "contract", id: c.id, clientId: c.client_id, label: c.name, endsOn: new Date(c.ends_at).toISOString().slice(0, 10), lapsed: daysTo(c.ends_at) < 0 })));

  // A client with open work and no way to be told about it; a site that belongs to nobody.
  const busy = new Set(orders.filter(open).map((o) => sites.find((s) => s.id === o.site_id)?.client_id).filter(Boolean));
  const clients = db().prepare("SELECT id, name, email, phone FROM gmao_clients WHERE company_id=?").all(companyId).filter((c) => (!clientId || c.id === clientId) && busy.has(c.id));
  add("client_without_contact", clients.filter((c) => !String(c.email || "").trim() && !String(c.phone || "").trim()).map((c) => ({ type: "client", id: c.id, label: c.name })));
  // What the history shows, by fixed rules: each finding names the records it was read from and carries what its next step needs.
  const siteOf = new Map(sites.map((s) => [s.id, s])), shaped = orders.map((o) => ({ id: o.id, type: o.type, status: o.status, siteId: o.site_id, assetId: o.asset_id, clientId: siteOf.get(o.site_id)?.client_id || null, receivedAt: o.received_at, reportedAt: o.reported_at, acknowledgedAt: o.acknowledged_at, deadline: o.intervention_due_at, scheduledAt: o.scheduled_at }));
  const cited = (ids) => ids.slice(0, 10).map((id) => ref(byId.get(id)));
  const assets = new Map(db().prepare("SELECT id, asset_code, equipment_type FROM gmao_assets WHERE company_id=?").all(companyId).map((a) => [a.id, a]));
  add("repeat_failures", repeatFailures(shaped, now).map((g) => {
    const a = g.assetId && assets.get(g.assetId), name = a ? [a.asset_code, a.equipment_type].filter(Boolean).join(" · ") : siteOf.get(g.siteId)?.name || "";
    return { type: "repeat", id: g.assetId ? `a:${g.assetId}` : `s:${g.siteId}`, label: name.slice(0, 160), name: (a?.asset_code || name).slice(0, 80), onSite: !a, count: g.count, days: HISTORY_RULES.repeatDays, orders: cited(g.orderIds) };
  }));
  const visits = orders.filter((o) => open(o) && o.scheduled_at).map((o) => ({ at: o.scheduled_at, siteId: o.site_id }));
  // A slot the owner set aside for a work order is not offered for it again (decideDriftSlot).
  const setAside = new Set(db().prepare("SELECT request_key FROM gmao_actions WHERE company_id=? AND kind='drift_slot'").all(companyId).map((r) => r.request_key));
  add("deadline_drift", deadlineDrift(shaped, now).map((d) => {
    const o = byId.get(d.orderId), slot = proposeSlot({ now, deadline: d.deadline, visits, siteId: o.site_id, prefer: "earliest" });
    // A slot is offered only when a working day is left before the deadline: a late slot is no remedy.
    const offered = slot && !slot.late && !setAside.has(driftKey(o.id, slot.at)) ? slot.at : null;
    // The zone its slot is judged in, by main and by its card alike (review 30).
    return { ...ref(o), type: "drift", workOrderId: o.id, deadline: d.deadline, hoursLeft: d.hoursLeft, planned: d.planned, slot: offered, timeZone: workOrderZone(companyId, o.id) };
  }));
  const instructions = automation.policies(companyId).filter((p) => p.enabled !== false && p.rule === "acknowledge_within");
  const instructionFor = (client) => instructions.find((p) => p.clientId === client) || instructions.find((p) => !p.clientId) || null;
  const names = new Map(db().prepare("SELECT id, name FROM gmao_clients WHERE company_id=?").all(companyId).map((c) => [c.id, c.name]));
  add("late_acknowledgements", lateAcknowledgements(shaped, (client) => instructionFor(client)?.params.hours || null, now).map((g) => {
    const p = instructionFor(g.clientId);
    return { type: "late_ack", id: g.clientId, clientId: g.clientId, label: String(names.get(g.clientId) || "").slice(0, 160), late: g.late, total: g.total, hours: g.hours, days: HISTORY_RULES.lateDays, acting: !!p.params.act, policy: { id: p.id, rule: p.rule, params: p.params, clientId: p.clientId || null }, orders: cited(g.orderIds) };
  }));
  if (!clientId) add("site_without_client", db().prepare("SELECT id, name FROM gmao_sites WHERE company_id=? AND client_id IS NULL").all(companyId).map((s) => ({ type: "site", id: s.id, label: s.name })));
  return out;
}

const driftKey = (workOrderId, slot) => `drift:${workOrderId}:${slot}`;

/** The slot the history offers a drifting work order now, as the brief shows it, or null when it offers none. */
export function offeredDriftSlot(companyId, workOrderId, now = Date.now()) {
  return notices(companyId, { now, full: true }).find((n) => n.code === "deadline_drift")?.refs.find((r) => r.workOrderId === workOrderId)?.slot ?? null;
}

/**
 * The owner's decision on the slot the history offers a work order drifting past its contractual deadline, made on
 * the approval card (review 25): fixed in the planning (the client is not told), or set aside with the owner's
 * reason, and then not offered again for that work order. `updateWorkOrder` is the repository's own.
 */
export function decideDriftSlot(companyId, { workOrderId, slot, decision, decidedBy, reason, confirmed } = {}, updateWorkOrder, { now = Date.now() } = {}) {
  const order = owned("gmao_work_orders", companyId, workOrderId), by = String(decidedBy || "").trim().slice(0, 120);
  if (confirmed !== true || !by) throw new Error("Name who decides, and confirm.");
  if (!Number.isFinite(slot)) throw new Error("This slot is no longer offered. Look at the brief again.");
  if (decision === "accept") {
    // Review 28, item 7: the slot fixed is the one the history offers now, by the rule every proposal follows
    // (shared/proposalDay.js); a slot from another page, or one no longer offered, is refused. Review 30: still to come
    // by the clock, not only by the day, in the work order's contract's zone.
    const problem = slotProblem(slot, now, workOrderZone(companyId, order.id));
    if (problem) throw new Error(problem === "far" ? "Choose a slot within a year." : "Choose a slot in the future.");
    if (offeredDriftSlot(companyId, order.id, now) !== slot) throw new Error("This slot is no longer offered. Look at the brief again.");
    const done = updateWorkOrder(companyId, order.id, { scheduledAt: slot, note: "Créneau fixé depuis le point du jour" });
    audit.append(companyId, { kind: "gmao", action: "gmao.driftSlotFixed", status: "done", note: new Date(slot).toISOString(), actor: by });
    return done;
  }
  if (decision !== "dismiss") throw new Error("Fix the slot or set it aside.");
  const why = denialReason(reason);
  db().prepare("INSERT OR IGNORE INTO gmao_actions(id,company_id,kind,request_key,work_order_id,payload,status,decision,decided_by,decided_at,result,created_at,updated_at) VALUES(?,?,'drift_slot',?,?,?,'dismissed','owner_dismissed',?,?,?,?,?)")
    .run(randomUUID(), companyId, driftKey(order.id, slot), order.id, JSON.stringify({ slot }), by, now, JSON.stringify({ reason: why }), now, now);
  audit.append(companyId, { kind: "gmao", action: "gmao.driftSlotSetAside", status: "dismissed", note: why, actor: by });
  return { setAside: true };
}

/**
 * Turns a finding into a drafted follow-up: a corrective work order on the same site and machine,
 * filed as backlog so it starts no contractual clock, once per finding. The owner asks for it; the
 * client is told nothing.
 */
export function prepareFollowup(companyId, { recordId, confirmed, locale = "fr" } = {}) {
  if (confirmed !== true) throw new Error("Confirm the follow-up.");
  const row = owned("gmao_case_records", companyId, recordId), data = JSON.parse(row.data);
  if (row.kind !== "equipment" || !["degraded", "out_of_service"].includes(data.outcome)) throw new Error("This finding calls for no follow-up.");
  const origin = owned("gmao_work_orders", companyId, row.work_order_id), fr = String(locale).startsWith("fr");
  const state = fr ? (data.outcome === "out_of_service" ? "hors service" : "en fonctionnement dégradé") : data.outcome === "out_of_service" ? "out of service" : "degraded";
  const order = gmao.createWorkOrder(companyId, {
    siteId: origin.site_id,
    assetId: data.assetId || origin.asset_id || undefined,
    title: (fr ? `Suite à donner : ${data.label || origin.title}` : `Follow-up: ${data.label || origin.title}`).slice(0, 200),
    description: (fr
      ? `Constat du dossier ${origin.client_oi_number || origin.work_order_number} : équipement laissé ${state}.${data.nextAction ? ` Action prévue : ${data.nextAction}.` : ""}`
      : `Finding of ${origin.client_oi_number || origin.work_order_number}: equipment left ${state}.${data.nextAction ? ` Planned action: ${data.nextAction}.` : ""}`).slice(0, 2000),
    type: "corrective",
    backlog: true,
    requestKey: `followup:${recordId}`,
  });
  audit.append(companyId, { kind: "gmao", action: "gmao.followup", status: "prepared", note: order.workOrderNumber, workOrderId: order.id, recordId });
  // The client still knows nothing: a message offering this work is prepared for the owner to decide.
  actions.offerFollowup(companyId, { recordId, locale });
  return order;
}

const line = (parts) => parts.filter((p) => String(p ?? "").trim()).join(" · ");
/**
 * Drafts the intervention report of a dossier from what was recorded on it: visits, the state each
 * machine was left in, parts, refrigerant movements, what blocks, who signed. It is assembled from
 * the records word for word, in a fixed order; nothing is invented and nothing is sent. The owner
 * edits and issues it through the usual document path.
 */
export function draftReport(companyId, { workOrderId, locale = "fr" } = {}) {
  const order = owned("gmao_work_orders", companyId, workOrderId), fr = String(locale).startsWith("fr"), t = (en, french) => (fr ? french : en);
  const site = db().prepare("SELECT name FROM gmao_sites WHERE id=?").get(order.site_id);
  const records = db().prepare("SELECT id, kind, data FROM gmao_case_records WHERE company_id=? AND work_order_id=? ORDER BY created_at, id").all(companyId, workOrderId).map((r) => ({ id: r.id, kind: r.kind, ...JSON.parse(r.data) }));
  // A report filed from the field or from an archive holds its visits, machines, parts, fluids and
  // signatures inside one record: they are read as the same lines, in the order they were filed.
  const NESTED = { visits: "visit", equipment: "equipment", parts: "part", fluids: "fluid", signatures: "signature" };
  const lines = records.flatMap((r) => (r.kind !== "archive" ? [r] : (r.documents || []).flatMap((d) => Object.entries(NESTED).flatMap(([key, kind]) => (Array.isArray(d[key]) ? d[key] : []).map((x) => ({ ...x, kind, id: r.id }))))));
  const of = (kind) => lines.filter((r) => r.kind === kind);
  const OUTCOME = { operational: t("in working order", "en service"), degraded: t("degraded", "dégradé"), out_of_service: t("out of service", "hors service"), unknown: t("not stated", "non précisé") };
  const ROLE = { technician: t("Technician", "Technicien"), site_representative: t("Site representative", "Représentant du site"), contract_manager: t("Contract manager", "Responsable du contrat"), service_acceptance: t("Service acceptance", "Service fait") };
  const SIGNED = { present: t("signed", "signé"), absent: t("not signed", "non signé"), illegible: t("illegible", "illisible") };
  const sections = [
    { title: t("Visits", "Passages"), lines: of("visit").map((v) => line([v.date, (v.technicians || [v.technician]).filter(Boolean).join(", "), v.diagnosis, v.workPerformed])) },
    { title: t("Equipment", "Équipements"), lines: of("equipment").map((e) => line([e.label, [e.building, e.room].filter(Boolean).join(" "), OUTCOME[e.outcome] || e.outcome, e.task, e.nextAction && `${t("to do", "à prévoir")} : ${e.nextAction}`])) },
    { title: t("Parts", "Pièces"), lines: of("part").map((p) => line([p.name, p.reference, p.quantity != null && `${p.quantity} ${p.unit || ""}`.trim()])) },
    { title: t("Refrigerant", "Fluides"), lines: of("fluid").map((f) => line([f.date, f.refrigerant, f.operation, f.quantityKg != null && `${f.quantityKg} kg`, f.leakResult])) },
    { title: t("Open points", "Points bloquants"), lines: of("blocker").filter((b) => b.status === "open").map((b) => line([b.reason, b.nextAction, b.dueDate])) },
    { title: t("Signatures", "Signatures"), lines: of("signature").map((s) => line([ROLE[s.role], s.name, s.date, SIGNED[s.status] || s.status])) },
  ].filter((s) => s.lines.length);
  const head = [`${t("Intervention report", "Compte-rendu d’intervention")} — ${order.client_oi_number || order.work_order_number}`, line([site?.name, order.location_detail]), order.title];
  const text = [...head, "", ...sections.flatMap((s) => [s.title, ...s.lines.map((l) => `- ${l}`), ""])].join("\n").trim();
  return { workOrderId, draft: true, empty: !sections.length, sections, text, recordIds: records.map((r) => r.id) };
}

/**
 * What the client-facing report is printed from: the latest saved draft of the dossier, as saved.
 * A dossier that changed since that save must be saved again first, so the document a client
 * receives never lags behind what the owner last read.
 */
export function reportSource(companyId, { workOrderId } = {}) {
  const order = owned("gmao_work_orders", companyId, workOrderId);
  const saved = db().prepare("SELECT * FROM gmao_documents WHERE company_id=? AND work_order_id=? AND category='report_draft' ORDER BY created_at DESC, rowid DESC LIMIT 1").get(companyId, workOrderId);
  if (!saved) throw new Error("Save the report draft in the dossier first.");
  const meta = JSON.parse(saved.metadata || "{}"), text = blobs.read(saved.blob_id, saved.blob_ext).toString("utf8");
  if (createHash("sha256").update(text, "utf8").digest("hex") !== saved.sha256) throw new Error("The saved draft no longer matches its fingerprint. Save the draft again.");
  if (draftReport(companyId, { workOrderId, locale: meta.locale || "fr" }).text !== text) throw new Error("The dossier changed since this draft was saved. Save the draft again before producing the report.");
  const site = db().prepare("SELECT name, client_id FROM gmao_sites WHERE id=?").get(order.site_id);
  const client = site?.client_id ? db().prepare("SELECT name FROM gmao_clients WHERE company_id=? AND id=?").get(companyId, site.client_id) : null;
  const existing = db().prepare("SELECT * FROM gmao_documents WHERE company_id=? AND work_order_id=? AND category='intervention_report' AND json_extract(metadata,'$.fromDraft')=?").get(companyId, workOrderId, saved.id);
  return {
    workOrderId, siteId: order.site_id, draftId: saved.id, draftSha256: saved.sha256, revision: meta.revision || 1, locale: meta.locale || "fr", text,
    number: order.client_oi_number || order.work_order_number, site: site?.name || "", client: client?.name || "",
    issuer: providerName(db().prepare("SELECT name FROM companies WHERE id=?").get(companyId)?.name),
    existing: existing ? reportView(existing, true) : null,
  };
}
const reportView = (row, unchanged) => ({ id: row.id, filename: row.filename, revision: JSON.parse(row.metadata || "{}").revision, unchanged });

/**
 * Files the printed report among the dossier's documents. It is a document like any other from
 * here: sending it to the client still goes through the outbox and its approval.
 */
export function attachReport(companyId, { workOrderId, draftId, bytes, version, producedBy } = {}) {
  const source = reportSource(companyId, { workOrderId });
  if (source.draftId !== draftId) throw new Error("The dossier changed since this draft was saved. Save the draft again before producing the report.");
  if (source.existing) return source.existing;
  if (!bytes?.length) throw new Error("The report could not be printed.");
  const blob = blobs.write(Buffer.from(bytes), "pdf", { source: "gmao-report", sourceId: workOrderId, mimeType: "application/pdf" });
  const number = String(source.number).replace(/[^A-Za-z0-9_-]+/g, "-");
  const doc = gmao.addDocument(companyId, {
    workOrderId, siteId: source.siteId, category: "intervention_report", status: "valid",
    filename: `${source.locale.startsWith("fr") ? "compte-rendu" : "report"}-${number}-r${source.revision}.pdf`, mimeType: "application/pdf", blobId: blob.id, blobExt: "pdf",
    sha256: createHash("sha256").update(Buffer.from(bytes)).digest("hex"),
    metadata: { fromDraft: source.draftId, revision: source.revision, draftSha256: source.draftSha256, version: String(version || "").slice(0, 64), locale: source.locale, producedBy: String(producedBy || "").trim().slice(0, 120) || null },
  });
  audit.append(companyId, { kind: "gmao", action: "gmao.reportDocument", status: "produced", note: `r${source.revision}`, workOrderId, documentId: doc.id, draftId: source.draftId });
  return reportView(db().prepare("SELECT * FROM gmao_documents WHERE id=?").get(doc.id), false);
}

/**
 * Keeps the report draft among the dossier's documents. It is stored as a draft and nothing else:
 * its category is its own, so it is never offered as field evidence, a quote or an order, and it is
 * never attached to a message. Each save of a changed text is a new revision that names the one it
 * replaces and the records it was assembled from; saving the same text twice changes nothing.
 */
export function saveReportDraft(companyId, { workOrderId, locale = "fr", savedBy } = {}) {
  const draft = draftReport(companyId, { workOrderId, locale });
  if (draft.empty) throw new Error("Nothing is recorded on this dossier yet.");
  const order = owned("gmao_work_orders", companyId, workOrderId);
  const previous = db().prepare("SELECT * FROM gmao_documents WHERE company_id=? AND work_order_id=? AND category='report_draft' ORDER BY created_at DESC, rowid DESC LIMIT 1").get(companyId, workOrderId);
  const sha256 = createHash("sha256").update(draft.text, "utf8").digest("hex"), before = previous ? JSON.parse(previous.metadata || "{}") : null;
  const view = (row, unchanged) => ({ id: row.id, filename: row.filename, revision: JSON.parse(row.metadata || "{}").revision, unchanged, recordIds: draft.recordIds });
  if (previous?.sha256 === sha256) return view(previous, true);
  const revision = (before?.revision || 0) + 1, number = String(order.client_oi_number || order.work_order_number).replace(/[^A-Za-z0-9_-]+/g, "-");
  const blob = blobs.write(Buffer.from(draft.text, "utf8"), "txt", { source: "gmao-report-draft", sourceId: workOrderId, mimeType: "text/plain" });
  const doc = gmao.addDocument(companyId, {
    workOrderId,
    siteId: order.site_id,
    category: "report_draft",
    status: "draft",
    filename: `${String(locale).startsWith("fr") ? "compte-rendu-brouillon" : "report-draft"}-${number}-r${revision}.txt`,
    mimeType: "text/plain; charset=utf-8",
    blobId: blob.id,
    blobExt: "txt",
    sha256,
    metadata: { draft: true, revision, supersedes: previous?.id || null, sourceRecordIds: draft.recordIds, locale: String(locale).slice(0, 10), savedBy: String(savedBy || "").trim().slice(0, 120) || null },
  });
  audit.append(companyId, { kind: "gmao", action: "gmao.reportDraft", status: "saved", note: `r${revision}`, workOrderId, documentId: doc.id, supersedes: previous?.id || null, records: draft.recordIds.length });
  return view(db().prepare("SELECT * FROM gmao_documents WHERE id=?").get(doc.id), false);
}

/**
 * The records one kind of question runs over, each reduced to what the query schema names: its
 * states (derived here by fixed rules), the records it belongs to, its dates and its amounts.
 */
function queryRecords(companyId, entity, sites, now) {
  const clientOf = new Map(sites.map((s) => [s.id, s.client_id])), all = (sql) => db().prepare(sql).all(companyId), today = new Date(now).setHours(0, 0, 0, 0);
  const viaOrder = "JOIN gmao_work_orders o ON o.id = x.work_order_id AND o.company_id = x.company_id";
  const orderRefs = (r) => ({ client: clientOf.get(r.site_id) || null, site: r.site_id, equipment: r.asset_id || null });
  const opens = (r) => ({ type: "work_order", id: r.work_order_id });
  if (entity === "work_orders")
    return all("SELECT id, site_id, asset_id, type, status, priority, title, work_order_number, client_oi_number, received_at, reported_at, scheduled_at, preventive_due_at, completed_at FROM gmao_work_orders WHERE company_id=? ORDER BY COALESCE(scheduled_at, preventive_due_at, received_at, reported_at) DESC").map((o) => {
      const closed = ["completed", "cancelled"].includes(o.status), planned = o.scheduled_at || o.preventive_due_at;
      const states = o.status === "completed" ? ["closed"] : o.status === "cancelled" ? [] : [planned && planned < today ? "overdue" : null, planned ? "planned" : null, o.scheduled_at ? null : "unplanned", "open"].filter(Boolean);
      return { id: o.id, label: orderLabel(o), open: { type: "work_order", id: o.id }, states, enums: { nature: o.type === "preventive" ? "preventive" : "corrective", priority: o.priority }, refs: orderRefs(o),
        dates: { received: o.received_at || o.reported_at, planned: closed ? null : planned, closed: o.status === "completed" ? o.completed_at : null }, amounts: {} };
    });
  if (entity === "quotes")
    return all(`SELECT x.*, o.site_id, o.asset_id, o.title, o.work_order_number, o.client_oi_number FROM gmao_quotes x ${viaOrder} WHERE x.company_id=? ORDER BY x.created_at DESC`).map((r) => ({
      id: r.id, label: `${r.quote_number} · ${orderLabel(r)}`.slice(0, 160), open: opens(r), refs: orderRefs(r),
      states: [r.status === "rejected" ? "rejected" : ["accepted", "purchase_order_received"].includes(r.status) ? "accepted" : r.status === "sent" ? "sent" : "draft"],
      dates: { created: r.created_at, sent: r.sent_at, accepted: r.accepted_at }, amounts: { total: r.total_cents, parts: r.parts_cents, labor: r.labor_cents } }));
  if (entity === "invoices")
    return all(`SELECT x.*, o.site_id, o.asset_id, o.title, o.work_order_number, o.client_oi_number FROM gmao_invoices x ${viaOrder} WHERE x.company_id=? ORDER BY x.issued_at DESC`).map((r) => ({
      id: r.id, label: `${r.invoice_number} · ${orderLabel(r)}`.slice(0, 160), open: opens(r), refs: orderRefs(r), states: [r.status === "sent" ? "sent" : "draft"],
      dates: { issued: r.issued_at, sent: r.sent_at }, amounts: { total: r.total_cents, subtotal: r.subtotal_cents } }));
  if (entity === "parts")
    return all(`SELECT x.*, s.name AS supplier, o.site_id, o.asset_id, o.title, o.work_order_number, o.client_oi_number FROM gmao_procurements x ${viaOrder} LEFT JOIN gmao_suppliers s ON s.id = x.supplier_id WHERE x.company_id=? ORDER BY x.requested_at DESC`).map((r) => ({
      id: r.id, label: `${String(r.description || "").replace(/\s+/g, " ").slice(0, 80)} · ${orderLabel(r)}`.slice(0, 160), open: opens(r), refs: orderRefs(r),
      states: r.status === "received" ? ["received"] : r.status === "cancelled" ? ["cancelled"] : r.status === "ordered" ? ["ordered", "waiting"] : ["waiting"], texts: { supplier: r.supplier || r.supplier_name || "" },
      dates: { requested: r.requested_at, ordered: r.ordered_at, received: r.received_at, due: r.due_at }, amounts: { amount: r.amount_cents || 0 } }));
  if (entity === "contracts") {
    // A question about a period reads a contract's days as its state does: each begins where the sites are. Kept as
    // UTC midnights, a contract ending on 1 February was counted among January's in Fort-de-France.
    const daysTo = contractDays(companyId, now), zone = sitesZone(companyId), begins = (day) => (day ? dayStartIn(day, zone) : day);
    return all("SELECT id, client_id, name, reference, starts_at, ends_at FROM gmao_service_contracts WHERE company_id=? ORDER BY name").map((r) => ({
      id: r.id, label: [r.name, r.reference].filter(Boolean).join(" · ").slice(0, 160), open: null, refs: { client: r.client_id },
      states: [r.ends_at && daysTo(r.ends_at) < 0 ? "ended" : r.starts_at && daysTo(r.starts_at) > 0 ? "upcoming" : "active"], dates: { starts: begins(r.starts_at), ends: begins(r.ends_at) }, amounts: {} }));
  }
  return all("SELECT id, site_id, asset_code, equipment_type, brand, operational, criticality, last_service_at, next_service_at FROM gmao_assets WHERE company_id=? ORDER BY asset_code").map((r) => ({
    id: r.id, label: [r.asset_code, r.equipment_type].filter(Boolean).join(" · ").slice(0, 160), open: null, refs: { client: clientOf.get(r.site_id) || null, site: r.site_id },
    states: [r.operational ? "in_service" : "out_of_service"], enums: { criticality: r.criticality }, texts: { type: r.equipment_type || "", brand: r.brand || "" },
    dates: { last_service: r.last_service_at, next_service: r.next_service_at }, amounts: {} }));
}

/**
 * Answers a question about the maintenance records. The wording, or a description a model made of
 * it (`query`), only selects a query over a fixed schema; fixed code validates it against that
 * schema and this company's names, then runs it. The figure is the count or the sum of the records
 * returned with it. A question that is not understood, or that the schema cannot express, is said
 * to be, with the reason.
 */
export function ask(companyId, { question, query, now = Date.now() } = {}) {
  if (!db().prepare("SELECT 1 FROM companies WHERE id=?").get(companyId)) throw new Error("Team not found.");
  const text = String(question || "").slice(0, 500);
  const clients = db().prepare("SELECT id, name FROM gmao_clients WHERE company_id=?").all(companyId);
  const sites = db().prepare("SELECT id, name, client_id FROM gmao_sites WHERE company_id=?").all(companyId);
  const assets = db().prepare("SELECT id, asset_code AS code, site_id FROM gmao_assets WHERE company_id=?").all(companyId);
  const lookups = { clients, sites, assets };
  const described = query && typeof query === "object" ? { via: "model", input: query } : (() => { const input = wordQuery(text, lookups); return input ? { via: "words", input } : null; })();
  if (described) {
    const checked = validateQuery(described.input, lookups, now);
    if (!checked.ok) return { understood: null, refused: checked.reason, via: described.via, count: null, recordIds: [], refs: [] };
    const q = checked.query, names = { client: new Map(clients.map((c) => [c.id, c.name])), site: new Map(sites.map((s) => [s.id, s.name])), equipment: new Map(assets.map((a) => [a.id, a.code])) };
    const result = runQuery(q, queryRecords(companyId, q.entity, sites, now), names);
    return {
      understood: { kind: "query", via: described.via, entity: q.entity, measure: q.measure, field: q.field, state: q.state, enums: q.enums, texts: q.texts, groupBy: q.groupBy,
        refs: Object.fromEntries(Object.entries(q.refs).map(([k, v]) => [k, v.name])), period: q.period && { field: q.period.field, code: q.period.code, days: q.period.days, fromDay: q.period.fromDay || null, toDay: q.period.toDay || null } },
      // The figures are the count and the sum of the records cited, nothing else.
      count: result.count, sum: result.sum, unit: result.unit,
      groups: result.groups?.slice(0, 60).map((g) => ({ key: g.key, label: g.label, count: g.count, sum: g.sum })) || null,
      recordIds: result.records.map((r) => r.id),
      refs: result.records.slice(0, 50).map((r) => ({ type: r.open?.type || q.entity, id: r.open?.id || r.id, key: r.id, label: r.label, value: r.value })),
    };
  }
  const spec = parseQuestion(text, { clients, sites, now });
  if (!spec) return { understood: null, count: null, recordIds: [], refs: [] };
  const clientOfSite = new Map(sites.map((s) => [s.id, s.client_id]));
  const rows = db().prepare("SELECT id, site_id, type, status, title, work_order_number, client_oi_number, received_at, reported_at, scheduled_at, preventive_due_at, completed_at FROM gmao_work_orders WHERE company_id=? ORDER BY COALESCE(scheduled_at, preventive_due_at, received_at, reported_at) DESC").all(companyId)
    .filter((o) => answers(spec, { siteId: o.site_id, type: o.type, status: o.status, receivedAt: o.received_at, reportedAt: o.reported_at, scheduledAt: o.scheduled_at, preventiveDueAt: o.preventive_due_at, completedAt: o.completed_at }, clientOfSite, now));
  return {
    understood: { ...spec, field: spec.period ? periodField(spec) : null, client: clients.find((c) => c.id === spec.clientId)?.name || null, site: sites.find((s) => s.id === spec.siteId)?.name || null },
    // The figure is the number of records cited, nothing else.
    count: rows.length,
    recordIds: rows.map((o) => o.id),
    refs: rows.slice(0, 50).map((o) => ({ type: "work_order", id: o.id, label: orderLabel(o) })),
  };
}
