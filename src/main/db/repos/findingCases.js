import { get } from "../connection.js";
import * as casework from "./gmaoCasework.js";
import { normalizeEstimate } from "../../../shared/fieldReport.js";

/**
 * A technician's finding proposed to a sales team is one case there, for the whole dossier. This
 * reads where that case stands now, each time: nothing about it is copied back. A case that was
 * lost, or that nobody can follow any more (its team dissolved or archived, the case deleted),
 * no longer answers the finding, which is offered again where it was made. A case handed over (the
 * accepted work sent to a team, or taken back on the dossier) or closed has concluded: it answers the
 * findings it saw, and one filed since is offered again, for a new case or a maintenance quote.
 */
export const QUOTE_KIND = "quote";
const db = () => get().db;
const parse = (text) => { try { return JSON.parse(text || "{}") || {}; } catch { return {}; } };
const calls = (e) => !!String(e?.nextAction || "").trim() && (e.finding === "fault" || ["degraded", "out_of_service"].includes(e.outcome));

/** The findings on file that call for work (a fault found, a machine left degraded or out of service, with what should follow), by work order. */
export function findingsOn(companyId) {
  const found = new Map(), add = (orderId, f) => found.set(orderId, [...(found.get(orderId) || []), f]);
  for (const r of casework.snapshot(companyId).records) {
    if (r.kind === "equipment" && calls(r)) add(r.workOrderId, { recordId: r.id, label: r.label, outcome: r.outcome, finding: r.finding, nextAction: r.nextAction, measurements: r.measurements || "", estimate: normalizeEstimate(r.estimate), on: r.occurredOn || null, at: r.createdAt || 0 });
    if (r.kind === "archive")
      for (const doc of r.documents || [])
        for (const e of doc.equipment || [])
          if (calls(e)) add(r.workOrderId, { recordId: r.id, label: e.label, outcome: e.outcome, finding: e.finding, nextAction: e.nextAction, measurements: e.measurements || "", estimate: normalizeEstimate(e.estimate), on: doc.occurredOn || null, by: doc.visits?.[0]?.technician || "", at: r.createdAt || 0 });
  }
  return found;
}

function stand(row) {
  const result = parse(row.result), team = result.teamId ? db().prepare("SELECT name, status FROM companies WHERE id=?").get(result.teamId) : null;
  const found = team && result.caseId ? db().prepare("SELECT data, revision FROM company_sales_records WHERE company_id=? AND id=?").get(result.teamId, result.caseId) : null;
  const sale = found ? parse(found.data) : null;
  const state = !team || team.status === "archived" || !sale ? "gone" : sale.stage === "lost" ? "lost" : sale.handoff || sale.stage === "closed" ? "settled" : "open";
  // What the case already holds: the filed records its words were taken from.
  const payload = parse(row.payload), seen = new Set(payload.seen || (payload.findings || []).map((f) => f.recordId));
  return { actionId: row.id, seen, key: row.request_key, workOrderId: row.work_order_id, teamId: result.teamId || null, team: team?.name || result.team || "", caseId: result.caseId || null, at: row.created_at, state,
    stage: sale?.stage || null, amountCents: sale?.amountCents ?? null, amountBasis: sale?.amountBasis || null, revision: found?.revision ?? null, handed: !!sale?.handoff, takenOn: !!sale?.handoff?.workOrderId, takenAt: sale?.handoff?.takenAt || null };
}
/**
 * The latest case each dossier of this team was proposed as, by work order. `answered` holds the findings an earlier
 * case on the dossier concluded: they stay answered whatever becomes of a later case.
 */
export function byOrder(companyId) {
  const out = new Map(), concluded = new Map();
  for (const row of db().prepare("SELECT id, request_key, work_order_id, result, payload, created_at FROM gmao_actions WHERE company_id=? AND kind=? AND status='handed' ORDER BY created_at, rowid").all(companyId, QUOTE_KIND)) {
    const s = stand(row), answered = concluded.get(row.work_order_id) || new Set();
    out.set(row.work_order_id, { ...s, answered });
    if (s.state === "settled") concluded.set(row.work_order_id, new Set([...answered, ...s.seen]));
  }
  return out;
}
/** The findings a dossier's cases answer now: all a followed or concluded case holds, and what earlier cases concluded. */
export const answers = (s) => (!s ? new Set() : ["open", "settled"].includes(s.state) ? new Set([...s.answered, ...s.seen]) : s.answered);
/**
 * The case that prices a dossier now, or null: one a salesperson still follows or has won, or one concluded while no
 * finding was filed on the dossier since. A finding filed after it is priced apart, by a new case or a maintenance quote.
 */
export const openFor = (companyId, workOrderId) => {
  const s = byOrder(companyId).get(workOrderId);
  if (s?.state === "open") return s;
  return s?.state === "settled" && !(findingsOn(companyId).get(workOrderId) || []).some((f) => !answers(s).has(f.recordId)) ? s : null;
};
/** The dossier, in the team that made the finding, a case was opened from; null when it is not one of those. */
export function orderOf(teamId, caseId) {
  if (!teamId || !caseId) return null;
  const row = db().prepare("SELECT work_order_id, result FROM gmao_actions WHERE company_id=? AND kind=? AND status='handed' ORDER BY created_at DESC, rowid DESC").all(teamId, QUOTE_KIND).find((r) => parse(r.result).caseId === caseId);
  return row?.work_order_id || null;
}
