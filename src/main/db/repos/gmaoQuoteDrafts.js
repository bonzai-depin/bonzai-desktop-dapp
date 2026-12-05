import { randomUUID } from "node:crypto";
import { get } from "../connection.js";
import * as audit from "./audit.js";
import * as casework from "./gmaoCasework.js";
import * as sales from "./companySales.js";
import * as teamSales from "./teamSales.js";
import * as teams from "./teamCommunication.js";
import { normalizeEstimate, estimateText } from "../../../shared/fieldReport.js";

/**
 * From a technician's finding to a quote, the same day. A finding on file that calls for work (a
 * fault found, a machine left degraded or out of service, with what should follow) on a dossier
 * that has no quote is put in front of the owner with its own words and where they come from.
 * Opening it starts the ordinary quote, on that dossier, under that client's pricing rules. What
 * the technician said the follow-up needs (hours, parts with quantities) comes with the finding
 * as their statement; no price is proposed here, because none is on record. Setting one aside is the owner's, by name,
 * and it is not proposed again unless a newer finding is filed.
 */
export const QUOTE_KIND = "quote";
const db = () => get().db;
const calls = (e) => !!String(e?.nextAction || "").trim() && (e.finding === "fault" || ["degraded", "out_of_service"].includes(e.outcome));

/** The findings on file that call for a quote, one entry per dossier, newest finding first. */
export function waiting(companyId, { clientId = null } = {}) {
  const orders = db().prepare(`SELECT o.id, o.title, o.work_order_number, o.client_oi_number, o.request_key, s.name AS site, s.client_id FROM gmao_work_orders o JOIN gmao_sites s ON s.id=o.site_id
    WHERE o.company_id=? AND o.status NOT IN ('completed','cancelled') AND o.quote_status='not_required' AND NOT EXISTS (SELECT 1 FROM gmao_quotes q WHERE q.work_order_id=o.id) AND (? IS NULL OR s.client_id=?) LIMIT 2000`).all(companyId, clientId, clientId);
  if (!orders.length) return [];
  const byId = new Map(orders.map((o) => [o.id, o])), found = new Map();
  const add = (orderId, f) => { if (byId.has(orderId)) found.set(orderId, [...(found.get(orderId) || []), f]); };
  for (const r of casework.snapshot(companyId).records) {
    if (r.kind === "equipment" && calls(r)) add(r.workOrderId, { recordId: r.id, label: r.label, outcome: r.outcome, finding: r.finding, nextAction: r.nextAction, measurements: r.measurements || "", estimate: normalizeEstimate(r.estimate), on: r.occurredOn || null, at: r.createdAt || 0 });
    if (r.kind === "archive")
      for (const doc of r.documents || [])
        for (const e of doc.equipment || [])
          if (calls(e)) add(r.workOrderId, { recordId: r.id, label: e.label, outcome: e.outcome, finding: e.finding, nextAction: e.nextAction, measurements: e.measurements || "", estimate: normalizeEstimate(e.estimate), on: doc.occurredOn || null, by: doc.visits?.[0]?.technician || "", at: r.createdAt || 0 });
  }
  // A follow-up dossier opened from a finding carries that finding's words in its own description.
  // A finding set aside, or proposed to the sales team as a case, is not put in front of the owner again.
  const dismissed = new Set(db().prepare("SELECT request_key FROM gmao_actions WHERE company_id=? AND kind=? AND status IN ('dismissed','handed')").all(companyId, QUOTE_KIND).map((r) => r.request_key));
  return [...found].map(([orderId, findings]) => {
    const o = byId.get(orderId), list = findings.sort((a, b) => String(b.on || "").localeCompare(String(a.on || "")) || b.at - a.at), newest = list[0];
    return { workOrderId: orderId, key: `quote:${orderId}:${newest.recordId}`, clientId: o.client_id, label: `${o.client_oi_number || o.work_order_number} · ${o.title}`.slice(0, 160), site: o.site,
      findings: list.slice(0, 5).map(({ at, ...f }) => f) };
  }).filter((x) => !dismissed.has(x.key)).sort((a, b) => a.label.localeCompare(b.label));
}

/** The owner decides this finding needs no quote. Kept with their name; a newer finding asks again. */
export function dismiss(companyId, { workOrderId, decidedBy, now = Date.now() } = {}) {
  const by = String(decidedBy || "").trim().slice(0, 120);
  if (!by) throw new Error("Name who approves this.");
  const item = waiting(companyId).find((x) => x.workOrderId === workOrderId);
  if (!item) throw new Error("Proposed action not found.");
  db().prepare("INSERT INTO gmao_actions(id,company_id,kind,request_key,work_order_id,client_id,payload,grounded,status,decision,decided_by,decided_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,1,'dismissed','owner_dismissed',?,?,?,?)")
    .run(randomUUID(), companyId, QUOTE_KIND, item.key, workOrderId, item.clientId || null, JSON.stringify({ label: item.label, findings: item.findings }), by, now, now, now);
  audit.append(companyId, { kind: "gmao", action: "gmao.quoteFromFinding", status: "dismissed", note: item.label, workOrderId, approvedBy: by });
  return { dismissed: true };
}

const charterOf = (id) => { try { return JSON.parse(db().prepare("SELECT charter FROM companies WHERE id=?").get(id)?.charter || "{}"); } catch { return {}; } };
/** The owner's other teams that keep customer cases: where a finding that needs a quote can be proposed. */
export function salesTeams(companyId) {
  return teams.directory(companyId).filter((t) => teamSales.applies(t.id, charterOf(t.id))).map((t) => ({ id: t.id, name: t.name }));
}
/**
 * Proposes a finding to the sales team as a case, on the owner's click. The case opens there as an
 * enquiry with the finding's own words, the site and the dossier it was made on, and what the
 * technician said the follow-up needs; no amount is set, because none is on record. The dossier
 * stays in maintenance; the finding is no longer proposed here as a quote to prepare.
 */
export function proposeToSales(companyId, { workOrderId, targetTeamId, decidedBy, confirmed, now = Date.now() } = {}) {
  return db().transaction(() => {
    const by = String(decidedBy || "").trim().slice(0, 120);
    if (!by) throw new Error("Name who approves this.");
    if (confirmed !== true) throw new Error("Confirm before proposing this finding to the sales team.");
    const item = waiting(companyId).find((x) => x.workOrderId === workOrderId);
    if (!item) throw new Error("Proposed action not found.");
    const target = salesTeams(companyId).find((t) => t.id === targetTeamId);
    if (!target) throw new Error("This team keeps no customer cases.");
    const client = item.clientId ? db().prepare("SELECT name FROM gmao_clients WHERE company_id=? AND id=?").get(companyId, item.clientId)?.name : null;
    const source = db().prepare("SELECT name FROM companies WHERE id=?").get(companyId)?.name || "", newest = item.findings[0];
    const words = item.findings.map((f) => [`${f.label} : ${f.nextAction}`, f.estimate ? estimateText(f.estimate) : "", f.measurements ? String(f.measurements) : ""].filter(Boolean).join(" · "));
    const saved = sales.saveFromFinding(target.id, {
      type: "opportunity", stage: "enquiry", customer: client || item.site, title: `${newest.label} · ${item.site}`.slice(0, 200),
      scope: [`${item.label} · ${item.site}`, ...words].join("\n").slice(0, 8000),
    }, { text: `${newest.label} : ${newest.nextAction}`, team: source, teamId: companyId, reference: item.label });
    db().prepare("INSERT INTO gmao_actions(id,company_id,kind,request_key,work_order_id,client_id,payload,grounded,status,decision,decided_by,decided_at,result,created_at,updated_at) VALUES(?,?,?,?,?,?,?,1,'handed','owner_proposed_to_sales',?,?,?,?,?)")
      .run(randomUUID(), companyId, QUOTE_KIND, item.key, workOrderId, item.clientId || null, JSON.stringify({ label: item.label, findings: item.findings }), by, now, JSON.stringify({ teamId: target.id, team: target.name, caseId: saved.id }), now, now);
    audit.append(companyId, { kind: "gmao", action: "gmao.quoteFromFinding", status: "handed", note: `${item.label} → ${target.name}`.slice(0, 500), workOrderId, approvedBy: by });
    audit.append(target.id, { kind: "action", action: "sales.caseFromFinding", status: "executed", note: `${source} · ${item.label}`.slice(0, 500), recordId: saved.id, approvedBy: by });
    return { caseId: saved.id, teamId: target.id, team: target.name };
  })();
}
