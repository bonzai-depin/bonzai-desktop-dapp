import { get } from "../connection.js";
import * as audit from "./audit.js";
import { sitesZone } from "./companyZone.js";
import { dateIn } from "../../../shared/proposalDay.js";
import { normalizeOperator } from "../../../shared/cerfa15497.js";
import { maintenanceStanding, attestationHtml, ATTESTATION_WORDS } from "../../../shared/maintenanceAttestation.js";
import { captureMetadata } from "../../../shared/fieldCapture.js";
import { ANNEX_ITEMS } from "../../../shared/fieldReport.js";

/**
 * The two-year maintenance of the team's equipment, read from its completed preventive work orders, and the
 * attestation prepared from the last one (maintenanceAttestation.js). It reads the dossiers and returns a page
 * to print; it sends nothing to the client and declares nothing. Preparing one is logged under a name.
 */
const db = () => get().db;
const team = (companyId) => { if (!db().prepare("SELECT 1 FROM companies WHERE id=?").get(companyId)) throw new Error("Team not found."); };
const parse = (v) => { try { return JSON.parse(v) || {}; } catch { return {}; } };
const label = (a) => [a.asset_code, a.equipment_type, a.brand, a.model_reference, a.serial_number && `n° ${a.serial_number}`].filter(Boolean).join(" · ").slice(0, 200);

/** Each equipment the rule may cover, with its last completed maintenance and the day the next falls due. */
export function standing(companyId, { now = Date.now() } = {}) {
  team(companyId);
  // One clock for the team's days: a visit ended at 23:30 on the site is that day's, whatever the device reads.
  const zone = sitesZone(companyId), today = dateIn(now, zone);
  const join = (...parts) => parts.map((v) => String(v ?? "").trim()).filter(Boolean).join(", ");
  const equipment = db().prepare(`SELECT a.id, a.site_id, a.asset_code, a.equipment_type, a.brand, a.model_reference, a.serial_number, a.power_kw, a.location, a.building_name, s.name AS site, s.address AS site_address, s.commune,
    c.name AS client, c.address AS client_address FROM gmao_assets a JOIN gmao_sites s ON s.id=a.site_id LEFT JOIN gmao_clients c ON c.id=s.client_id WHERE a.company_id=? ORDER BY a.created_at, a.rowid`).all(companyId)
    .map((a) => ({ assetId: a.id, siteId: a.site_id, equipment: label(a), site: a.site, siteAddress: join(a.site_address, a.commune), room: join(a.building_name, a.location), brand: a.brand, model: a.model_reference, serial: a.serial_number, client: a.client, clientAddress: a.client_address, powerKw: a.power_kw }));
  // A work order counts once it is completed: restored, reported on and accepted. A cancelled one never does.
  // One opened here before it was completed was carried out through the product; one filed afterwards from an
  // archive was not, and what was handed over at the time is not known here (regulatedDue.js).
  const orders = db().prepare(`SELECT id, asset_id, work_order_number, client_oi_number, completed_at, created_at, assignee_human, result FROM gmao_work_orders
    WHERE company_id=? AND type='preventive' AND status='completed' AND completed_at IS NOT NULL AND asset_id IS NOT NULL`).all(companyId)
    .map((o) => ({ id: o.id, assetId: o.asset_id, order: o.client_oi_number || o.work_order_number, date: dateIn(o.completed_at, zone), technician: o.assignee_human || "", notes: String(parse(o.result).notes || "").slice(0, 4000), here: o.created_at <= o.completed_at }));
  // The attestations prepared here, from the log: the latest for a work order is the one shown.
  const prepared = db().prepare("SELECT ts, extra FROM audit_entries WHERE company_id=? AND action='gmao.attestationPrepared' ORDER BY ts, rowid").all(companyId)
    .map((e) => { const x = parse(e.extra); return { workOrderId: x.workOrderId, date: dateIn(e.ts, zone), by: x.actor || "" }; });
  return { today, zone, rows: maintenanceStanding({ equipment, orders, prepared, today }) };
}

/**
 * The attestation of an equipment's last completed maintenance, as a page to print. `words` are the document's
 * words in the owner's language (the window holds the catalog); every value is escaped where it is written.
 * It reads and writes nothing: the log entry is made once the page is printed (`logPrepared`).
 */
/**
 * What the technician wrote under the six annex items in the report filed for a work order: the latest filed report
 * that carries any. Null when the visit was reported in free text only, and the page then leaves its boxes blank.
 */
export function reportAnnex(companyId, workOrderId) { return filedAnnexes(companyId, [workOrderId]).get(String(workOrderId || "")) || null; }
// One reading for the page and for the list: of each of these work orders, the items of its latest filed report
// that carries any. A report that waits for the owner, or was set aside, fills nothing.
function filedAnnexes(companyId, workOrderIds) {
  const wanted = [...new Set(workOrderIds.map((v) => String(v || "")).filter(Boolean))], found = new Map();
  if (!wanted.length) return found;
  const rows = db().prepare(`SELECT json_extract(s.data,'$.metadata.capture.workOrderId') AS wo, s.data FROM company_intake_actions a JOIN company_intake_sources s ON s.id=a.source_id
    WHERE a.company_id=? AND a.status='applied' AND json_extract(s.data,'$.metadata.capture.kind')='field_report' AND json_extract(s.data,'$.metadata.capture.workOrderId') IN (SELECT value FROM json_each(?))
    ORDER BY a.decided_at DESC, a.rowid DESC`).all(companyId, JSON.stringify(wanted));
  for (const r of rows) { if (found.has(r.wo)) continue; const annex = captureMetadata(parse(r.data).metadata?.capture)?.report?.annex; if (annex) found.set(r.wo, annex); }
  return found;
}

/**
 * The list the attestation block shows. Each line with a completed maintenance also says how many of the six
 * items the technician's filed report holds (`last.itemsHeld`), so the owner knows before printing what is left
 * to write by hand. Kept out of `standing`, which the brief reads at each load and which needs none of it.
 */
export function listed(companyId, { now = Date.now() } = {}) {
  const s = standing(companyId, { now }), annexes = filedAnnexes(companyId, s.rows.map((r) => r.last?.workOrderId));
  return { ...s, rows: s.rows.map((r) => (r.last ? { ...r, last: { ...r.last, itemsHeld: ANNEX_ITEMS.filter((key) => annexes.get(r.last.workOrderId)?.[key]).length } } : r)) };
}

export function page(companyId, { assetId, operator, preparedBy, words, lang, now, font } = {}) {
  team(companyId);
  const by = String(preparedBy || "").trim().slice(0, 120);
  if (!by) throw new Error("Name who prepares this.");
  const row = standing(companyId, { now }).rows.find((r) => r.assetId === assetId);
  if (!row) throw new Error("Equipment not found in this team.");
  if (!row.last) throw new Error("No completed maintenance is on record for this equipment.");
  const tongue = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(String(lang || "")) ? lang : "fr";
  const said = Object.fromEntries(ATTESTATION_WORDS.map((key) => [key, String(words?.[key] ?? "").slice(0, 600)]));
  const annex = reportAnnex(companyId, row.last.workOrderId);
  const html = attestationHtml({ row: annex ? { ...row, last: { ...row.last, annex } } : row, operator: normalizeOperator(operator || {}), words: said, lang: tongue, font,
    day: (d) => new Intl.DateTimeFormat(tongue, { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`)), number: (n) => new Intl.NumberFormat(tongue).format(n) });
  return { html, filename: `maintenance-attestation-${String(row.last.order).replace(/[^\w-]+/g, "_") || "order"}.pdf`, order: row.last.order, date: row.last.date, assetId, workOrderId: row.last.workOrderId, by };
}

/**
 * Keeps an equipment's rated power, in kW, on its own sheet: what decides whether the two-year maintenance applies
 * to it. Asked by the brief for an equipment a record shows to hold refrigerant; logged.
 */
export function savePower(companyId, input = {}) {
  team(companyId);
  const row = db().prepare("SELECT id FROM gmao_assets WHERE id=? AND company_id=?").get(String(input.assetId || ""), companyId);
  if (!row) throw new Error("Equipment not found in this team.");
  const typed = typeof input.powerKw === "string" ? input.powerKw.trim().replace(",", ".") : input.powerKw, kw = typed === "" || typed == null ? NaN : Number(typed);
  if (!Number.isFinite(kw) || kw <= 0 || kw > 100000) throw new Error("The power is a number above zero.");
  db().prepare("UPDATE gmao_assets SET power_kw=?, updated_at=? WHERE id=? AND company_id=?").run(kw, Date.now(), row.id, companyId);
  audit.append(companyId, { kind: "gmao", action: "gmao.assetPower", status: "saved", assetId: row.id });
  return { saved: true, powerKw: kw };
}

/** Notes, under the name, that the attestation of that maintenance was prepared. */
export function logPrepared(companyId, made) {
  audit.append(companyId, { kind: "gmao", action: "gmao.attestationPrepared", status: "prepared", note: made.order, assetId: made.assetId, workOrderId: made.workOrderId, actor: made.by });
}

/** The page and its log entry in one call, for a caller that does not print. */
export function prepare(companyId, input = {}) {
  const made = page(companyId, input);
  logPrepared(companyId, made);
  return made;
}
