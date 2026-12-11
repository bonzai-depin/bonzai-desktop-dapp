import { randomUUID } from "node:crypto";
import { get } from "../connection.js";
import { owned } from "./gmaoIntegrity.js";
import * as audit from "./audit.js";
import { normalizePolicy, policyFindings } from "../../../shared/maintenancePolicies.js";
import { normalizeRoute } from "../../../shared/mailRouting.js";
import { REGISTER_FIELDS, headerSignature, SHEET_ROLES } from "../../../shared/maintenanceRegister.js";

const db = () => get().db;
const team = (id) => { if (!db().prepare("SELECT 1 FROM companies WHERE id=?").get(id)) throw new Error("Team not found."); };
const who = (value) => { const name = String(value || "").trim().slice(0, 120); if (!name) throw new Error("Name who approves this."); return name; };

// ── Standing policies ────────────────────────────────────────────────────────
const policyRow = (r) => ({ id: r.id, clientId: r.client_id, rule: r.rule, params: JSON.parse(r.params), enabled: !!r.enabled, approvedBy: r.approved_by, createdAt: r.created_at, updatedAt: r.updated_at });
export function policies(companyId) {
  team(companyId);
  return db().prepare("SELECT * FROM gmao_policies WHERE company_id=? ORDER BY created_at").all(companyId).map(policyRow);
}
export function savePolicy(companyId, input = {}) {
  team(companyId);
  const { rule, params } = normalizePolicy(input), now = Date.now(), approvedBy = who(input.approvedBy);
  if (input.confirmed !== true) throw new Error("Read the rule back and confirm it.");
  if (input.clientId) owned("gmao_clients", companyId, input.clientId);
  const previous = input.id ? owned("gmao_policies", companyId, input.id) : null, id = previous?.id || randomUUID();
  // Acting starts the moment the owner turns it on, and keeps that start while it stays on.
  if (params.act) params.actAt = (previous && JSON.parse(previous.params).act && JSON.parse(previous.params).actAt) || now;
  db().prepare("INSERT INTO gmao_policies(id,company_id,client_id,rule,params,enabled,approved_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET client_id=excluded.client_id,rule=excluded.rule,params=excluded.params,enabled=excluded.enabled,approved_by=excluded.approved_by,updated_at=excluded.updated_at")
    .run(id, companyId, input.clientId || null, rule, JSON.stringify(params), input.enabled === false ? 0 : 1, approvedBy, now, now);
  audit.append(companyId, { kind: "gmao", action: "gmao.policy", status: "saved", note: rule, policyId: id, params, clientId: input.clientId || null, approvedBy });
  return policies(companyId);
}
/**
 * Removes a standing instruction. Like the two removals below (a mail route, a learned layout), it changes how the
 * team works from then on and nothing brings it back but writing it again: each is confirmed and done under the
 * name of who removes it, which the log keeps (review 67). A mail route and a layout went at one click, with no name.
 */
export function removePolicy(companyId, { id, confirmed, decidedBy } = {}) {
  team(companyId);
  if (confirmed !== true) throw new Error("Confirm the removal.");
  const actor = who(decidedBy), row = owned("gmao_policies", companyId, id);
  db().prepare("DELETE FROM gmao_policies WHERE company_id=? AND id=?").run(companyId, id);
  audit.append(companyId, { kind: "gmao", action: "gmao.policy", status: "removed", note: row.rule, policyId: id, actor });
  return policies(companyId);
}
/** The visit date each client was last told, by work order: read from the notices prepared for them. */
export function announced(companyId) {
  return new Map(db().prepare("SELECT work_order_id AS id, json_extract(metadata,'$.scheduledAt') AS at FROM gmao_customer_notifications WHERE company_id=? AND json_extract(metadata,'$.scheduledAt') IS NOT NULL ORDER BY created_at").all(companyId).map((r) => [r.id, r.at]));
}
/** The work orders that break each policy now, read straight from the records. */
export function findings(companyId, { now = Date.now(), clientId = null } = {}) {
  const list = policies(companyId).filter((p) => !clientId || !p.clientId || p.clientId === clientId);
  if (!list.length) return [];
  const sites = db().prepare("SELECT id, client_id FROM gmao_sites WHERE company_id=?").all(companyId);
  const clientOfSite = new Map(sites.map((s) => [s.id, s.client_id]));
  const told = announced(companyId);
  const orders = db().prepare("SELECT id, site_id, type, status, title, work_order_number, client_oi_number, received_at, reported_at, acknowledged_at, scheduled_at, preventive_due_at FROM gmao_work_orders WHERE company_id=? AND status NOT IN ('completed','cancelled')").all(companyId)
    .filter((o) => !clientId || clientOfSite.get(o.site_id) === clientId)
    .map((o) => ({ id: o.id, siteId: o.site_id, type: o.type, status: o.status, title: o.title, number: o.client_oi_number || o.work_order_number, receivedAt: o.received_at, reportedAt: o.reported_at, acknowledgedAt: o.acknowledged_at, scheduledAt: o.scheduled_at, preventiveDueAt: o.preventive_due_at, announcedFor: told.get(o.id) || null }));
  return policyFindings(list, orders, clientOfSite, now);
}

// ── Mail routes ──────────────────────────────────────────────────────────────
const routeRow = (r) => ({ id: r.id, position: r.position, conditions: JSON.parse(r.conditions), outcome: JSON.parse(r.outcome), enabled: !!r.enabled });
export function mailRoutes(companyId) {
  team(companyId);
  return db().prepare("SELECT * FROM company_mail_routes WHERE company_id=? ORDER BY position, created_at").all(companyId).map(routeRow);
}
export function saveMailRoute(companyId, input = {}) {
  team(companyId);
  const { conditions, outcome } = normalizeRoute(input), now = Date.now();
  // Ignoring mail discards work unseen: the owner confirms that explicitly.
  if (outcome.action === "ignore" && input.confirmed !== true) throw new Error("Confirm that matching messages are not imported.");
  const id = input.id ? owned("company_mail_routes", companyId, input.id).id : randomUUID();
  const position = Number.isInteger(input.position) ? input.position : db().prepare("SELECT COALESCE(MAX(position),0)+1 n FROM company_mail_routes WHERE company_id=?").get(companyId).n;
  db().prepare("INSERT INTO company_mail_routes(id,company_id,position,conditions,outcome,enabled,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET position=excluded.position,conditions=excluded.conditions,outcome=excluded.outcome,enabled=excluded.enabled,updated_at=excluded.updated_at")
    .run(id, companyId, position, JSON.stringify(conditions), JSON.stringify(outcome), input.enabled === false ? 0 : 1, now, now);
  audit.append(companyId, { kind: "intake", action: "intake.route", status: "saved", note: outcome.action, routeId: id, conditions, outcome });
  return mailRoutes(companyId);
}
export function removeMailRoute(companyId, { id, confirmed, decidedBy } = {}) {
  team(companyId);
  if (confirmed !== true) throw new Error("Confirm the removal.");
  const actor = who(decidedBy);
  owned("company_mail_routes", companyId, id);
  db().prepare("DELETE FROM company_mail_routes WHERE company_id=? AND id=?").run(companyId, id);
  audit.append(companyId, { kind: "intake", action: "intake.route", status: "removed", routeId: id, actor });
  return mailRoutes(companyId);
}

/** Messages a route kept out leave a count in the audit trail, never their content. */
export function noteIgnoredMail(companyId, { count } = {}) {
  team(companyId);
  const n = Math.max(0, Math.min(Number(count) || 0, 10000));
  if (n) audit.append(companyId, { kind: "intake", action: "intake.route", status: "ignored", note: String(n), count: n });
  return { ok: true };
}

// ── Learned register layouts ─────────────────────────────────────────────────
const layoutRow = (r) => ({ id: r.id, signature: r.signature, role: r.role, columns: JSON.parse(r.columns), sample: r.sample, updatedAt: r.updated_at });
export function layouts(companyId) {
  team(companyId);
  return db().prepare("SELECT * FROM gmao_sheet_layouts WHERE company_id=? ORDER BY updated_at DESC").all(companyId).map(layoutRow);
}
/** Remembers what the owner said a sheet with these headers is, and which column carries which fact. */
export function saveLayout(companyId, input = {}) {
  team(companyId);
  const headers = (Array.isArray(input.headers) ? input.headers : []).map((h) => String(h ?? "").slice(0, 200)).slice(0, 200);
  const signature = headerSignature(headers);
  if (!signature) throw new Error("This sheet has no header row to remember.");
  if (!["corrective", "preventive"].includes(input.role) || !SHEET_ROLES[input.role]) throw new Error("A mapped register is a corrective register or a preventive campaign.");
  const columns = {};
  for (const [field, header] of Object.entries(input.columns || {})) {
    if (!header) continue;
    if (!REGISTER_FIELDS.includes(field)) throw new Error("Unknown register field.");
    if (!headers.includes(header)) throw new Error("A mapped column is not in this sheet.");
    if (Object.values(columns).includes(header)) throw new Error("A column carries one fact only.");
    columns[field] = header;
  }
  // Without a place and something said about it, a row is not a dossier.
  if (!columns.location || !(columns.request || columns.work || columns.state)) throw new Error("Map at least the location and the request, the work done or the state.");
  const now = Date.now(), old = db().prepare("SELECT id FROM gmao_sheet_layouts WHERE company_id=? AND signature=?").get(companyId, signature), id = old?.id || randomUUID();
  db().prepare("INSERT INTO gmao_sheet_layouts(id,company_id,signature,role,columns,sample,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(company_id,signature) DO UPDATE SET role=excluded.role,columns=excluded.columns,sample=excluded.sample,updated_at=excluded.updated_at")
    .run(id, companyId, signature, input.role, JSON.stringify(columns), String(input.sample || "").slice(0, 200), now, now);
  audit.append(companyId, { kind: "intake", action: "intake.layout", status: "saved", note: input.role, layoutId: id, columns });
  return layouts(companyId);
}
export function removeLayout(companyId, { id, confirmed, decidedBy } = {}) {
  team(companyId);
  if (confirmed !== true) throw new Error("Confirm the removal.");
  const actor = who(decidedBy), row = owned("gmao_sheet_layouts", companyId, id);
  db().prepare("DELETE FROM gmao_sheet_layouts WHERE company_id=? AND id=?").run(companyId, id);
  // Forgetting a layout left no trace at all: the log now says which kind of sheet, and who.
  audit.append(companyId, { kind: "intake", action: "intake.layout", status: "removed", note: row.role, layoutId: id, actor });
  return layouts(companyId);
}
