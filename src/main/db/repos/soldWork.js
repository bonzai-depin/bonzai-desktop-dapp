import { get } from "../connection.js";
import { answers, byOrder, findingsOn } from "./findingCases.js";

/**
 * What the owner's sales team holds on this team's work orders, read where the work is carried out.
 *
 * A finding proposed to the sales team is priced there, and the work the customer accepts comes back on the work
 * order the finding was made on. The price and its proof stay in the sales case: nothing is copied. This reads them
 * from the case each time, for the two places that need them here.
 *
 * - `pricing`: the dossiers a sales case prices now. No maintenance quote is prepared on one (see gmao.createQuote),
 *   so its view says who sets the price instead of offering a quote that would be refused.
 * - `agreed`: accepted work taken on as one of this team's work orders, with the amount the customer agreed to, what
 *   that amount is (before tax unless the case says otherwise) and the proof the salesperson recorded. The invoice
 *   of that work order starts from it: retyping a price that is on record is how an invoice comes to differ from it.
 *
 * A work order cancelled since, a case deleted or a team dissolved gives nothing: there is no record left to cite.
 */
const db = () => get().db;
const parse = (text) => { try { return JSON.parse(text || "{}") || {}; } catch { return {}; } };
// "ttc" and "unsaid" are the two bases a case can say besides the default: an amount before tax.
const basis = (said) => (["ttc", "unsaid"].includes(said) ? said : "ht");

/** Accepted work this team took on, per work order: the sales case it comes from, the amount agreed and its proof. */
export function agreed(companyId) {
  const out = [];
  for (const t of db().prepare("SELECT id, source_company_id, source_team_name, context FROM team_threads WHERE target_company_id=? ORDER BY created_at, rowid").all(companyId)) {
    const key = parse(t.context).salesId;
    if (!key) continue;
    const sale = parse(db().prepare("SELECT data FROM company_sales_records WHERE company_id=? AND id=?").get(t.source_company_id, key)?.data);
    const h = sale.handoff;
    // A case is handed over only once accepted, and keeps that stage while its work order stands (companySales.js).
    if (!h || h.conversationId !== t.id || !h.workOrderId || !Number.isSafeInteger(sale.amountCents)) continue;
    const order = db().prepare("SELECT status FROM gmao_work_orders WHERE id=? AND company_id=?").get(h.workOrderId, companyId);
    if (!order || order.status === "cancelled") continue;
    const team = db().prepare("SELECT name FROM companies WHERE id=?").get(t.source_company_id)?.name || t.source_team_name || "";
    out.push({ workOrderId: h.workOrderId, teamId: t.source_company_id, team, caseId: key, amountCents: sale.amountCents, amountBasis: basis(sale.amountBasis),
      evidenceReference: String(sale.evidenceReference || ""), takenAt: h.takenAt || null, fromFinding: sale.origin?.kind === "finding" });
  }
  return out;
}
/** The dossiers a sales case prices now and whose work has not come back: who follows the case, and the price it holds so far. */
export function pricing(companyId) {
  // The filed findings are read only when a concluded case has to be held against them.
  let found = null;
  const filed = () => (found ??= findingsOn(companyId)), out = [];
  for (const s of byOrder(companyId).values()) {
    if (s.takenOn) continue;
    const prices = s.state === "open" || (s.state === "settled" && !(filed().get(s.workOrderId) || []).some((f) => !answers(s).has(f.recordId)));
    // A case closed with nothing sold still answers its findings, and still refuses a second price: the view says so.
    if (prices) out.push({ workOrderId: s.workOrderId, teamId: s.teamId, team: s.team, caseId: s.caseId, stage: s.stage, amountCents: s.amountCents, amountBasis: basis(s.amountBasis), handed: s.handed });
  }
  return out;
}
/**
 * What an invoice of this work order starts from when the work was sold by the sales team: the sum of the amounts the
 * customer agreed to, when each is before tax. One said with tax, or with no basis, is not turned into a before-tax
 * figure by arithmetic nobody asked for: `cents` is then null and the owner enters it. `sales` are the records cited.
 */
export function invoiceBase(companyId, workOrderId) {
  const sales = agreed(companyId).filter((s) => s.workOrderId === workOrderId);
  if (!sales.length) return null;
  return { cents: sales.every((s) => s.amountBasis === "ht") ? sales.reduce((sum, s) => sum + s.amountCents, 0) : null, sales };
}
