import { get } from "../connection.js";
import * as audit from "./audit.js";
import { interventionSheets, normalizeOperator, CERFA_15497 } from "../../../shared/cerfa15497.js";

/**
 * Refrigerant intervention sheets, prepared from the fluid records of a work order. This reads
 * the dossier and returns what can go into the official form; it files, sends and declares
 * nothing. Submitting to Trackdéchets is not done here.
 */
const db = () => get().db;
const team = (companyId) => { if (!db().prepare("SELECT 1 FROM companies WHERE id=?").get(companyId)) throw new Error("Team not found."); };
const parse = (v) => { try { return JSON.parse(v) || {}; } catch { return {}; } };

/** Work orders that carry refrigerant records, most recent first. */
export function orders(companyId) {
  team(companyId);
  return db().prepare(`SELECT o.id, o.work_order_number, o.client_oi_number, o.title, s.name AS site, c.name AS client, count(*) AS records, max(r.updated_at) AS updated
    FROM gmao_case_records r JOIN gmao_work_orders o ON o.id=r.work_order_id JOIN gmao_sites s ON s.id=o.site_id LEFT JOIN gmao_clients c ON c.id=s.client_id
    WHERE r.company_id=? AND r.kind='fluid' GROUP BY o.id ORDER BY updated DESC LIMIT 200`).all(companyId)
    .map((o) => ({ id: o.id, label: `${o.client_oi_number || o.work_order_number} · ${o.title}`.slice(0, 160), site: o.site, client: o.client || "", records: o.records }));
}

/** The sheets of one work order: one per piece of equipment, with what is left to complete by hand. */
export function sheets(companyId, { workOrderId, operator } = {}) {
  team(companyId);
  const o = db().prepare("SELECT o.*, s.client_id FROM gmao_work_orders o JOIN gmao_sites s ON s.id=o.site_id WHERE o.id=? AND o.company_id=?").get(workOrderId, companyId);
  if (!o) throw new Error("Work order not found in this team.");
  const client = o.client_id ? db().prepare("SELECT name, address FROM gmao_clients WHERE id=? AND company_id=?").get(o.client_id, companyId) : null;
  const records = db().prepare("SELECT data FROM gmao_case_records WHERE company_id=? AND work_order_id=? AND kind='fluid' ORDER BY created_at, id").all(companyId, o.id).map((r) => parse(r.data));
  const assets = db().prepare("SELECT id, asset_code, equipment_type, brand, model_reference, serial_number FROM gmao_assets WHERE company_id=? AND site_id=?").all(companyId, o.site_id)
    .map((a) => ({ id: a.id, label: [a.asset_code, a.equipment_type, a.brand, a.model_reference, a.serial_number && `n° ${a.serial_number}`].filter(Boolean).join(" · ").slice(0, 200) }));
  return { form: CERFA_15497.number, checkedOn: CERFA_15497.checkedOn, sheets: interventionSheets({ order: { number: o.client_oi_number || o.work_order_number, title: o.title }, client: client || {}, operator: normalizeOperator(operator || {}), records, assets }) };
}

/** Leaves a trace that a sheet was prepared, by whom. The prepared file itself is the owner's to keep. */
export function notePrepared(companyId, { workOrderId, preparedBy } = {}) {
  team(companyId);
  const o = db().prepare("SELECT work_order_number, client_oi_number FROM gmao_work_orders WHERE id=? AND company_id=?").get(workOrderId, companyId);
  if (!o) throw new Error("Work order not found in this team.");
  audit.append(companyId, { kind: "gmao", action: "gmao.fluidSheetPrepared", status: "prepared", note: `${o.client_oi_number || o.work_order_number} · Cerfa ${CERFA_15497.number}`, actor: String(preparedBy || "").trim().slice(0, 120) || null });
  return { noted: true };
}
