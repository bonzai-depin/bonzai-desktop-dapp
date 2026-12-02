import { createHash } from "node:crypto";
import * as blobs from "../blobs.js";
import { get } from "../connection.js";
import { owned } from "./gmaoIntegrity.js";
import * as gmao from "./gmao.js";
import * as audit from "./audit.js";
import * as actions from "./gmaoActions.js";
import { parseQuestion, answers, periodField } from "../../../shared/maintenanceQuestions.js";

const DAY = 86400000;
const db = () => get().db;
const norm = (v) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const orderLabel = (o) => `${o.client_oi_number || o.work_order_number} · ${o.title}`.slice(0, 160);

/**
 * What nobody asked about: dossiers a filed report should close, findings that call for a follow-up,
 * likely duplicates, contracts about to lapse and records missing what the work needs. Each notice is
 * a fixed query over the records and names them; it changes nothing by itself.
 */
export function notices(companyId, { now = Date.now(), clientId = null } = {}) {
  if (clientId) owned("gmao_clients", companyId, clientId);
  const sites = db().prepare("SELECT id, name, client_id FROM gmao_sites WHERE company_id=?").all(companyId).filter((s) => !clientId || s.client_id === clientId);
  const mine = new Set(sites.map((s) => s.id));
  const orders = db().prepare("SELECT id, site_id, asset_id, title, status, type, work_order_number, client_oi_number, request_key FROM gmao_work_orders WHERE company_id=?").all(companyId).filter((o) => mine.has(o.site_id));
  const byId = new Map(orders.map((o) => [o.id, o])), open = (o) => !["completed", "cancelled"].includes(o.status);
  const records = db().prepare("SELECT id, kind, work_order_id, data, created_at FROM gmao_case_records WHERE company_id=? AND work_order_id IS NOT NULL AND kind IN ('signature','equipment')").all(companyId)
    .filter((r) => byId.has(r.work_order_id)).map((r) => ({ ...r, data: JSON.parse(r.data) }));
  const out = [], add = (code, refs, params = {}) => refs.length && out.push({ code, count: refs.length, params, refs: refs.slice(0, 50) });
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
  add("contract_lapsing", contracts.filter((c) => c.ends_at >= now - 30 * DAY && c.ends_at < now + 60 * DAY).map((c) => ({ type: "contract", id: c.id, clientId: c.client_id, label: c.name, endsOn: new Date(c.ends_at).toISOString().slice(0, 10), lapsed: c.ends_at < now })));

  // A client with open work and no way to be told about it; a site that belongs to nobody.
  const busy = new Set(orders.filter(open).map((o) => sites.find((s) => s.id === o.site_id)?.client_id).filter(Boolean));
  const clients = db().prepare("SELECT id, name, email, phone FROM gmao_clients WHERE company_id=?").all(companyId).filter((c) => (!clientId || c.id === clientId) && busy.has(c.id));
  add("client_without_contact", clients.filter((c) => !String(c.email || "").trim() && !String(c.phone || "").trim()).map((c) => ({ type: "client", id: c.id, label: c.name })));
  if (!clientId) add("site_without_client", db().prepare("SELECT id, name FROM gmao_sites WHERE company_id=? AND client_id IS NULL").all(companyId).map((s) => ({ type: "site", id: s.id, label: s.name })));
  return out;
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
  const of = (kind) => records.filter((r) => r.kind === kind);
  const OUTCOME = { operational: t("in working order", "en service"), degraded: t("degraded", "dégradé"), out_of_service: t("out of service", "hors service"), unknown: t("not stated", "non précisé") };
  const sections = [
    { title: t("Visits", "Passages"), lines: of("visit").map((v) => line([v.date, (v.technicians || [v.technician]).filter(Boolean).join(", "), v.diagnosis, v.workPerformed])) },
    { title: t("Equipment", "Équipements"), lines: of("equipment").map((e) => line([e.label, [e.building, e.room].filter(Boolean).join(" "), OUTCOME[e.outcome] || e.outcome, e.task, e.nextAction && `${t("to do", "à prévoir")} : ${e.nextAction}`])) },
    { title: t("Parts", "Pièces"), lines: of("part").map((p) => line([p.name, p.reference, p.quantity != null && `${p.quantity} ${p.unit || ""}`.trim()])) },
    { title: t("Refrigerant", "Fluides"), lines: of("fluid").map((f) => line([f.date, f.refrigerant, f.operation, f.quantityKg != null && `${f.quantityKg} kg`, f.leakResult])) },
    { title: t("Open points", "Points bloquants"), lines: of("blocker").filter((b) => b.status === "open").map((b) => line([b.reason, b.nextAction, b.dueDate])) },
    { title: t("Signatures", "Signatures"), lines: of("signature").map((s) => line([s.name, s.date, s.status])) },
  ].filter((s) => s.lines.length);
  const head = [`${t("Intervention report", "Compte-rendu d’intervention")} — ${order.client_oi_number || order.work_order_number}`, line([site?.name, order.location_detail]), order.title];
  const text = [...head, "", ...sections.flatMap((s) => [s.title, ...s.lines.map((l) => `- ${l}`), ""])].join("\n").trim();
  return { workOrderId, draft: true, empty: !sections.length, sections, text, recordIds: records.map((r) => r.id) };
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
 * Answers a question about the maintenance records. The wording only selects a fixed query; the
 * figure is the number of records that query returns, and those records come back with it. A
 * question that is not understood is said to be, with what can be asked.
 */
export function ask(companyId, { question, now = Date.now() } = {}) {
  if (!db().prepare("SELECT 1 FROM companies WHERE id=?").get(companyId)) throw new Error("Team not found.");
  const text = String(question || "").slice(0, 500);
  const clients = db().prepare("SELECT id, name FROM gmao_clients WHERE company_id=?").all(companyId);
  const sites = db().prepare("SELECT id, name, client_id FROM gmao_sites WHERE company_id=?").all(companyId);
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
