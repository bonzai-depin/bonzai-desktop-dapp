import { get } from "../connection.js";

/**
 * A technician's finding proposed to a sales team is one case there, for the whole dossier. This
 * reads where that case stands now, each time: nothing about it is copied back. A case that was
 * lost, or that nobody can follow any more (its team dissolved or archived, the case deleted),
 * no longer answers the finding, which is offered again where it was made.
 */
export const QUOTE_KIND = "quote";
const db = () => get().db;
const parse = (text) => { try { return JSON.parse(text || "{}") || {}; } catch { return {}; } };

function stand(row) {
  const result = parse(row.result), team = result.teamId ? db().prepare("SELECT name, status FROM companies WHERE id=?").get(result.teamId) : null;
  const found = team && result.caseId ? db().prepare("SELECT data, revision FROM company_sales_records WHERE company_id=? AND id=?").get(result.teamId, result.caseId) : null;
  const sale = found ? parse(found.data) : null;
  const state = !team || team.status === "archived" || !sale ? "gone" : sale.stage === "lost" ? "lost" : "open";
  // What the case already holds: the filed records its words were taken from.
  const payload = parse(row.payload), seen = new Set(payload.seen || (payload.findings || []).map((f) => f.recordId));
  return { actionId: row.id, seen, key: row.request_key, workOrderId: row.work_order_id, teamId: result.teamId || null, team: team?.name || result.team || "", caseId: result.caseId || null, at: row.created_at, state,
    stage: sale?.stage || null, amountCents: sale?.amountCents ?? null, revision: found?.revision ?? null, handed: !!sale?.handoff, takenOn: !!sale?.handoff?.workOrderId, takenAt: sale?.handoff?.takenAt || null };
}
/** The latest case each dossier of this team was proposed as, by work order. */
export function byOrder(companyId) {
  const out = new Map();
  for (const row of db().prepare("SELECT id, request_key, work_order_id, result, payload, created_at FROM gmao_actions WHERE company_id=? AND kind=? AND status='handed' ORDER BY created_at, rowid").all(companyId, QUOTE_KIND)) out.set(row.work_order_id, stand(row));
  return out;
}
/** The case that answers a dossier's finding now, or null: one a salesperson still follows or has won. */
export const openFor = (companyId, workOrderId) => { const s = byOrder(companyId).get(workOrderId); return s?.state === "open" ? s : null; };
/** The dossier, in the team that made the finding, a case was opened from; null when it is not one of those. */
export function orderOf(teamId, caseId) {
  if (!teamId || !caseId) return null;
  const row = db().prepare("SELECT work_order_id, result FROM gmao_actions WHERE company_id=? AND kind=? AND status='handed' ORDER BY created_at DESC, rowid DESC").all(teamId, QUOTE_KIND).find((r) => parse(r.result).caseId === caseId);
  return row?.work_order_id || null;
}
