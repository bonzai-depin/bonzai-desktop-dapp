import { get } from "../connection.js";
import * as audit from "./audit.js";
import { interventionSheets, normalizeOperator, CERFA_15497 } from "../../../shared/cerfa15497.js";
import { refrigerantYear, recordYear } from "../../../shared/refrigerantYear.js";
import { normalizeCharge } from "../../../shared/leakCheckBands.js";
import { sitesZone } from "./companyZone.js";
import { dateIn } from "../../../shared/proposalDay.js";

/**
 * Refrigerant intervention sheets, prepared from the fluid records of a work order. This reads
 * the dossier and returns what can go into the official form; it files, sends and declares
 * nothing. Submitting to Trackdéchets is not done here.
 */
const db = () => get().db;
const team = (companyId) => { if (!db().prepare("SELECT 1 FROM companies WHERE id=?").get(companyId)) throw new Error("Team not found."); };
const parse = (v) => { try { return JSON.parse(v) || {}; } catch { return {}; } };
const assetLabel = (a) => [a.asset_code, a.equipment_type, a.brand, a.model_reference, a.serial_number && `n° ${a.serial_number}`].filter(Boolean).join(" · ").slice(0, 200);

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
    .map((a) => ({ id: a.id, label: assetLabel(a) }));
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

/**
 * A year of the team's refrigerant operations, from every fluid record it holds: what was charged and recovered,
 * fluid by fluid, and the leak checks made on each piece of equipment, each figure with the records it is the sum
 * of and every record that cannot be counted named (refrigerantYear.js). `years` are those with a dated record,
 * latest first; with no year asked, the latest (the current one where no record is dated yet). It reads only:
 * nothing is declared, sent or changed.
 * Records are read in the order they were written (two saved in the same millisecond keep that order, which their
 * ids do not), so the operations of one dossier on one day are cited as the technician entered them.
 */
export function year(companyId, { year: asked, now = Date.now() } = {}) {
  team(companyId);
  const held = db().prepare(`SELECT a.id, a.asset_code, a.equipment_type, a.brand, a.model_reference, a.serial_number, a.metadata, s.name AS site
    FROM gmao_assets a LEFT JOIN gmao_sites s ON s.id=a.site_id WHERE a.company_id=? ORDER BY a.created_at, a.rowid`).all(companyId);
  const assets = new Map(held.map((a) => [a.id, assetLabel(a)]));
  const records = db().prepare(`SELECT r.id, r.data, r.work_order_id, o.work_order_number, o.client_oi_number, COALESCE(s.name, rs.name) AS site
    FROM gmao_case_records r LEFT JOIN gmao_work_orders o ON o.id=r.work_order_id LEFT JOIN gmao_sites s ON s.id=o.site_id LEFT JOIN gmao_sites rs ON rs.id=r.site_id
    WHERE r.company_id=? AND r.kind='fluid' ORDER BY r.created_at, r.rowid`).all(companyId)
    .map((r) => { const data = parse(r.data); return { ...data, id: r.id, workOrderId: r.work_order_id || null, order: r.client_oi_number || r.work_order_number || "", site: r.site || "", equipment: assets.get(data.assetId) || "" }; });
  const years = [...new Set(records.map(recordYear).filter(Boolean))].sort().reverse();
  // The equipment that holds refrigerant: any with the plate's figures on record, and any a fluid record names.
  const named = new Set(records.map((r) => r.assetId).filter(Boolean));
  const equipment = held.map((a) => ({ assetId: a.id, equipment: assets.get(a.id), site: a.site || "", charge: parse(a.metadata).refrigerant || null })).filter((e) => e.charge || named.has(e.assetId));
  // With no dated record, the equipment is still set against its threshold, in the current year on the sites'
  // clock: its plate can be entered there before the first operation is dated.
  const current = equipment.length ? dateIn(now, sitesZone(companyId)).slice(0, 4) : "";
  return { years, ...refrigerantYear({ year: /^\d{4}$/.test(String(asked ?? "")) ? String(asked) : years[0] || current, records, equipment }) };
}

/**
 * The equipment a record shows to hold refrigerant (the plate's figures, or a fluid record that names it), each
 * with what the plate says and the day of its last leak check on record, whatever the year. The brief reads the
 * check each band asks for from this (regulatedDue.js).
 */
export function holders(companyId) {
  team(companyId);
  const last = new Map();
  for (const r of db().prepare("SELECT data FROM gmao_case_records WHERE company_id=? AND kind='fluid' ORDER BY created_at, rowid").all(companyId).map((r) => parse(r.data))) {
    if (!r.assetId) continue;
    if (!last.has(r.assetId)) last.set(r.assetId, "");
    if (r.operation === "leak_test" && recordYear(r) && r.date > last.get(r.assetId)) last.set(r.assetId, r.date);
  }
  return db().prepare(`SELECT a.id, a.site_id, a.asset_code, a.equipment_type, a.brand, a.model_reference, a.serial_number, a.power_kw, a.metadata, s.name AS site
    FROM gmao_assets a LEFT JOIN gmao_sites s ON s.id=a.site_id WHERE a.company_id=? ORDER BY a.created_at, a.rowid`).all(companyId)
    .map((a) => ({ assetId: a.id, siteId: a.site_id, equipment: assetLabel(a), site: a.site || "", charge: parse(a.metadata).refrigerant || null, powerKw: a.power_kw, lastCheck: last.get(a.id) || "" }))
    .filter((e) => e.charge || last.has(e.assetId));
}

/** Leaves a trace that a year's figures were exported, by whom. The file is the owner's to check and to file. */
export function noteYear(companyId, { year: of, preparedBy } = {}) {
  team(companyId);
  if (!/^\d{4}$/.test(String(of ?? ""))) throw new Error("Choose the year.");
  const by = String(preparedBy || "").trim().slice(0, 120);
  if (!by) throw new Error("Name who prepares this.");
  audit.append(companyId, { kind: "gmao", action: "gmao.fluidYearPrepared", status: "prepared", note: String(of), actor: by });
  return { noted: true };
}

/**
 * Keeps what the plate of a piece of equipment says of its refrigerant: the fluid, the charge in kg, the tonnage
 * in CO2 equivalent, whether a leakage detection system is fitted and whether it is labelled hermetically sealed.
 * The leak-check threshold is read from these (leakCheckBands.js). Kept on the equipment's own sheet, beside what
 * it already holds, and logged.
 */
export function saveCharge(companyId, input = {}) {
  team(companyId);
  const row = db().prepare("SELECT id, metadata FROM gmao_assets WHERE id=? AND company_id=?").get(String(input.assetId || ""), companyId);
  if (!row) throw new Error("Equipment not found in this team.");
  const charge = normalizeCharge(input);
  db().prepare("UPDATE gmao_assets SET metadata=?, updated_at=? WHERE id=? AND company_id=?").run(JSON.stringify({ ...parse(row.metadata), refrigerant: charge }), Date.now(), row.id, companyId);
  audit.append(companyId, { kind: "gmao", action: "gmao.assetCharge", status: "saved", assetId: row.id });
  return { saved: true, charge };
}
