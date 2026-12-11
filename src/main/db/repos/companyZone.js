/**
 * The time zone a proposal's day or slot is read in (review 30, item 14): a work order's contract's, else the
 * company's, as its charter keeps it, else UTC. Never the device's: main and the card read the same zone, which
 * main sends with each proposal (shared/proposalDay.js). A team keeps its zone from the day it is formed or first
 * opened (review 32), so UTC is what a team chose, or one that was never opened.
 */
import { get } from "../connection.js";
import { zoneOf, validZone } from "../../../shared/proposalDay.js";

const db = () => get().db;
const parse = (v, fallback) => { try { return JSON.parse(v) ?? fallback; } catch { return fallback; } };

/** The company's own zone, from its charter, or "" when it keeps none. */
export function charterZone(companyId) {
  const row = db().prepare("SELECT charter FROM companies WHERE id=?").get(companyId);
  return validZone(parse(row?.charter, {})?.experience?.timezone);
}

export const companyZone = (companyId) => zoneOf(charterZone(companyId));

/**
 * A work order's zone: its own contract's, else its site's contract's, else the company's. A contract that names UTC
 * is read in UTC (review 32): a contract made without a zone takes the company's, never "UTC" (gmao.js bootstrap).
 */
export function workOrderZone(companyId, workOrderId) {
  const row = db().prepare(`SELECT c.timezone AS zone FROM gmao_work_orders w
    LEFT JOIN gmao_sites s ON s.id = w.site_id AND s.company_id = w.company_id
    LEFT JOIN gmao_contracts c ON c.id = COALESCE(w.contract_id, s.contract_id) AND c.company_id = w.company_id
    WHERE w.id = ? AND w.company_id = ?`).get(workOrderId, companyId);
  return zoneOf(row?.zone, charterZone(companyId));
}

/**
 * Review 48. The same rule for every record of a team at once, as a snapshot needs it: one read of the team's
 * contracts, not one a record. `of(contractId)` is the zone of a record held under that contract, the company's when
 * it names none or one that keeps no zone. The views' date-time fields read the clock sent here, never the device's.
 */
export function recordZones(companyId) {
  const company = charterZone(companyId);
  const zones = new Map(db().prepare("SELECT id, timezone AS zone FROM gmao_contracts WHERE company_id = ?").all(companyId).map((c) => [c.id, c.zone]));
  return { company: zoneOf(company), of: (contractId) => zoneOf(zones.get(contractId), company) };
}

/**
 * Review 64. The clock of a team's sites, for what is laid out for all of them at once (the proposed week). A team
 * holds one contract (gmao_contracts keeps one a team), and every site and work order is held under it: its zone is
 * theirs, else the team's own.
 */
export function sitesZone(companyId) {
  const row = db().prepare("SELECT timezone AS zone FROM gmao_contracts WHERE company_id = ?").get(companyId);
  return zoneOf(row?.zone, charterZone(companyId));
}
