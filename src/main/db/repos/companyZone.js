/**
 * The time zone a proposal's day or slot is read in (review 30, item 14): a work order's contract's, else the
 * company's, as its charter keeps it, else UTC. Never the device's: main and the card read the same zone, which
 * main sends with each proposal (shared/proposalDay.js).
 */
import { get } from "../connection.js";
import { zoneOf } from "../../../shared/proposalDay.js";

const db = () => get().db;
const parse = (v, fallback) => { try { return JSON.parse(v) ?? fallback; } catch { return fallback; } };

/** The company's own zone, from its charter, or "" when it keeps none. */
function charterZone(companyId) {
  const row = db().prepare("SELECT charter FROM companies WHERE id=?").get(companyId);
  return parse(row?.charter, {})?.experience?.timezone || "";
}

export const companyZone = (companyId) => zoneOf(charterZone(companyId));

/**
 * A work order's zone: its own contract's, else its site's contract's, else the company's. Every company's first
 * contract is made with "UTC" when no zone was named, so "UTC" on a contract reads as none named: the company's applies.
 */
export function workOrderZone(companyId, workOrderId) {
  const row = db().prepare(`SELECT c.timezone AS zone FROM gmao_work_orders w
    LEFT JOIN gmao_sites s ON s.id = w.site_id AND s.company_id = w.company_id
    LEFT JOIN gmao_contracts c ON c.id = COALESCE(w.contract_id, s.contract_id) AND c.company_id = w.company_id
    WHERE w.id = ? AND w.company_id = ?`).get(workOrderId, companyId);
  return zoneOf(/^(Etc\/)?UTC$/.test(row?.zone || "") ? "" : row?.zone, charterZone(companyId));
}
