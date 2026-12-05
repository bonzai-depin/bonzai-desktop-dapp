import { randomUUID } from "node:crypto";
import { get } from "../connection.js";
import * as audit from "./audit.js";
import * as casework from "./gmaoCasework.js";
import * as sales from "./companySales.js";
import * as teamSales from "./teamSales.js";
import * as teams from "./teamCommunication.js";
import { normalizeEstimate, estimateText } from "../../../shared/fieldReport.js";
import { QUOTE_KIND, byOrder } from "./findingCases.js";

/**
 * From a technician's finding to a quote, the same day. A finding on file that calls for work (a
 * fault found, a machine left degraded or out of service, with what should follow) on a dossier
 * that has no quote is put in front of the owner with its own words and where they come from.
 * Opening it starts the ordinary quote, on that dossier, under that client's pricing rules. What
 * the technician said the follow-up needs (hours, parts with quantities) comes with the finding
 * as their statement; no price is proposed here, because none is on record. Setting one aside is the owner's, by name,
 * and it is not proposed again unless a newer finding is filed.
 *
 * One dossier is one sales case. A finding proposed to the sales team is answered by that case for
 * as long as someone follows it there; a finding filed later on the same dossier is added to the
 * same case, and a case lost or gone puts the finding back in front of the owner here.
 */
export { QUOTE_KIND };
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
  // A finding set aside is not put in front of the owner again. One proposed to the sales team is answered by its case
  // while that case is followed; "newer" is what was filed last, whatever the day of the visit it reports.
  const dismissed = new Set(db().prepare("SELECT request_key FROM gmao_actions WHERE company_id=? AND kind=? AND status='dismissed'").all(companyId, QUOTE_KIND).map((r) => r.request_key));
  const cases = byOrder(companyId);
  return [...found].map(([orderId, findings]) => {
    const o = byId.get(orderId), list = findings.sort((a, b) => String(b.on || "").localeCompare(String(a.on || "")) || b.at - a.at);
    const latest = findings.reduce((a, b) => (b.at > a.at ? b : a)), at = cases.get(orderId), base = `quote:${orderId}:${latest.recordId}`;
    // The same finding offered again after its case was lost or went away is a new decision, with its own key.
    const key = at && at.state !== "open" ? `${base}:after:${at.caseId}` : base;
    const sales = at ? { teamId: at.teamId, team: at.team, caseId: at.caseId, state: at.state } : null;
    return { workOrderId: orderId, key, clientId: o.client_id, label: `${o.client_oi_number || o.work_order_number} · ${o.title}`.slice(0, 160), site: o.site, ...(sales ? { sales } : {}),
      // Added to a case already open: only what that case does not hold yet.
      findings: (at?.state === "open" ? list.filter((f) => !at.seen.has(f.recordId)) : list).slice(0, 5).map(({ at: filed, ...f }) => f) };
  }).filter((x) => x && x.findings.length && !dismissed.has(x.key)).sort((a, b) => a.label.localeCompare(b.label));
}
/** Where the findings proposed to a sales team stand there now, for the dossiers still open here: read from the case each time. */
export function atSales(companyId, { clientId = null } = {}) {
  const orders = new Map(db().prepare(`SELECT o.id, o.title, o.work_order_number, o.client_oi_number, s.client_id FROM gmao_work_orders o JOIN gmao_sites s ON s.id=o.site_id
    WHERE o.company_id=? AND o.status NOT IN ('completed','cancelled') AND (? IS NULL OR s.client_id=?) LIMIT 2000`).all(companyId, clientId, clientId).map((o) => [o.id, o]));
  return [...byOrder(companyId).values()].filter((c) => c.state === "open" && orders.has(c.workOrderId)).map((c) => {
    const o = orders.get(c.workOrderId);
    return { workOrderId: c.workOrderId, label: `${o.client_oi_number || o.work_order_number} · ${o.title}`.slice(0, 160), teamId: c.teamId, team: c.team, caseId: c.caseId, stage: c.stage, amountCents: c.amountCents, handed: c.handed, takenOn: c.takenOn, takenAt: c.takenAt };
  }).sort((a, b) => a.label.localeCompare(b.label));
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

/**
 * The owner's other teams a finding can be proposed to: running, with the sales view in their workspace.
 * A paused, archived or dissolved team follows no case, and a team that once recorded a complaint is not a sales team.
 */
export function salesTeams(companyId) {
  return teams.directory(companyId).filter((t) => {
    const row = db().prepare("SELECT charter, status FROM companies WHERE id=?").get(t.id);
    let charter = {};
    try { charter = JSON.parse(row?.charter || "{}"); } catch { /* an unreadable charter names no view */ }
    return !!row && (row.status || charter.status || "active") === "active" && (charter.workspace?.channels || []).some((c) => ["revenue", "pipeline"].includes(c.key) || c.view === "sales");
  }).map((t) => ({ id: t.id, name: t.name }));
}
/**
 * Proposes a finding to the sales team as a case, on the owner's click. The case opens there as an
 * enquiry with the finding's own words, the site and the dossier it was made on, and what the
 * technician said the follow-up needs; no amount is set, because none is on record. The dossier
 * stays in maintenance; the finding is no longer proposed here as a quote to prepare.
 *
 * A dossier that already has a case followed there gets no second one: what was filed since is
 * added to that case, in the team that holds it, and the case keeps its stage and its price.
 */
export function proposeToSales(companyId, { workOrderId, targetTeamId, decidedBy, confirmed, now = Date.now() } = {}) {
  return db().transaction(() => {
    const by = String(decidedBy || "").trim().slice(0, 120);
    if (!by) throw new Error("Name who approves this.");
    if (confirmed !== true) throw new Error("Confirm before proposing this finding to the sales team.");
    const item = waiting(companyId).find((x) => x.workOrderId === workOrderId);
    if (!item) throw new Error("Proposed action not found.");
    const words = item.findings.map((f) => [`${f.label} : ${f.nextAction}`, f.estimate ? estimateText(f.estimate) : "", f.measurements ? String(f.measurements) : ""].filter(Boolean).join(" · "));
    if (item.sales?.state === "open") {
      const saved = sales.addFinding(item.sales.teamId, item.sales.caseId, words.map((w) => `${item.findings[0].on || ""} · ${w}`.replace(/^ · /, "")).join("\n"));
      const held = byOrder(companyId).get(workOrderId);
      db().prepare("UPDATE gmao_actions SET request_key=?, payload=?, updated_at=? WHERE id=? AND company_id=?")
        .run(item.key, JSON.stringify({ label: item.label, findings: item.findings, seen: [...held.seen, ...item.findings.map((f) => f.recordId)] }), now, held.actionId, companyId);
      audit.append(companyId, { kind: "gmao", action: "gmao.quoteFromFinding", status: "added", note: `${item.label} → ${item.sales.team}`.slice(0, 500), workOrderId, approvedBy: by });
      audit.append(item.sales.teamId, { kind: "action", action: "sales.findingAdded", status: "executed", note: item.label.slice(0, 500), recordId: saved.id, approvedBy: by });
      return { caseId: saved.id, teamId: item.sales.teamId, team: item.sales.team, added: true };
    }
    const target = salesTeams(companyId).find((t) => t.id === targetTeamId);
    if (!target) throw new Error("This team keeps no customer cases.");
    const client = item.clientId ? db().prepare("SELECT name FROM gmao_clients WHERE company_id=? AND id=?").get(companyId, item.clientId)?.name : null;
    const source = db().prepare("SELECT name FROM companies WHERE id=?").get(companyId)?.name || "", newest = item.findings[0];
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
