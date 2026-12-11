/**
 * A year of refrigerant operations, counted from the fluid records of the dossiers: what was charged and what was
 * recovered, fluid by fluid, and the leak checks made on each piece of equipment.
 *
 * It is prepared for the owner, who keeps the register and makes the yearly declaration: nothing here is declared
 * or sent. So every figure carries the records it is the sum of, and a record that cannot be counted is named with
 * the reason, never left out in silence and never counted as zero:
 *  - "undated": no day, or a day that does not exist. It belongs to no year, so it is named under every year.
 *  - "fluid": a charge or a recovery whose fluid is not a refrigerant designation ("Fréon", "gaz").
 *  - "quantity": a charge or a recovery with no mass above zero.
 *  - "equipment": a leak check on no named equipment, which cannot be counted against any.
 * What the records never hold (fluid bought, ceded, in stock) is not a figure here at all.
 *
 * The year's leak checks are also set against each equipment's charge threshold (leakCheckBands.js). The threshold
 * comes from the plate's figures the owner entered; an equipment with none is listed with the figure it lacks and
 * stands in no band, so no band reads as fuller, or emptier, than the records show.
 */
import { fluidName } from "./cerfa15497.js";
import { leakBand, normalizeCharge, LEAK_BANDS } from "./leakCheckBands.js";

export const UNCOUNTED_REASONS = Object.freeze(["undated", "fluid", "quantity", "equipment"]);
const OPERATIONS = ["added", "recovered", "leak_test"];
// Masses are entered to the milligram (maintenanceEvidence.js): summed as whole milligrams, so a year of charges of
// 0.1 kg never reads 0.30000000000000004.
const MG = 1e6;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const realDay = (date) => { const m = DAY.exec(String(date || "")); return !!m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toISOString().slice(0, 10) === date; };

/** The year a record counts in: the year of the day it was made on, as typed on the site. "" when it has none. */
export const recordYear = (record) => (realDay(record?.date) ? record.date.slice(0, 4) : "");

/**
 * @param year "2026" or 2026
 * @param records fluid records, each with what cites it: `{ id, workOrderId, order, site, assetId, equipment,
 *   circuit, refrigerant, operation, quantityKg, date, leakResult, technician }`
 * @param equipment the equipment that holds refrigerant, each with the plate's figures where the owner entered
 *   them: `{ assetId, equipment, site, charge: { fluid, chargeKg, co2eTonnes, detection, sealed } | null }`
 * @returns `{ year, fluids: [{ fluid, chargedKg, recoveredKg, charged: [cite], recovered: [cite] }],
 *   checks: [{ assetId, equipment, site, made, leaks, repaired, records: [cite] }], uncounted: [cite + reason],
 *   thresholds: [{ assetId, equipment, site, fluid, chargeKg, co2eTonnes, detection, sealed, basis, band, months,
 *   missing, made, records: [cite] }] }`, highest band first, then what is under the threshold, then what has none.
 */
export function refrigerantYear({ year, records = [], equipment = [] } = {}) {
  const wanted = String(year ?? ""), fluids = new Map(), checks = new Map(), uncounted = [];
  const cite = (r, more = {}) => ({ id: r.id || "", workOrderId: r.workOrderId || null, order: r.order || "", site: r.site || "", equipment: r.equipment || "", circuit: r.circuit || "", operation: r.operation, date: realDay(r.date) ? r.date : "", ...more });
  for (const r of records) {
    if (!OPERATIONS.includes(r?.operation)) continue;
    const y = recordYear(r);
    if (!y) { uncounted.push(cite(r, { reason: "undated" })); continue; }
    if (y !== wanted) continue;
    if (r.operation === "leak_test") {
      if (!r.assetId) { uncounted.push(cite(r, { reason: "equipment" })); continue; }
      const row = checks.get(r.assetId) || { assetId: r.assetId, equipment: r.equipment || "", site: r.site || "", made: 0, leaks: 0, repaired: 0, records: [] };
      row.made += 1;
      if (["found", "repaired"].includes(r.leakResult)) row.leaks += 1;
      if (r.leakResult === "repaired") row.repaired += 1;
      row.records.push(cite(r, { result: r.leakResult || "unknown" }));
      checks.set(r.assetId, row);
      continue;
    }
    const fluid = fluidName(r.refrigerant), mg = Math.round(Number(r.quantityKg) * MG);
    if (!fluid) { uncounted.push(cite(r, { reason: "fluid", said: String(r.refrigerant ?? "").trim().slice(0, 40) })); continue; }
    if (!(mg > 0)) { uncounted.push(cite(r, { reason: "quantity", fluid })); continue; }
    const row = fluids.get(fluid) || { fluid, charged: [], recovered: [], chargedMg: 0, recoveredMg: 0 };
    if (r.operation === "added") { row.chargedMg += mg; row.charged.push(cite(r, { kg: mg / MG })); }
    else { row.recoveredMg += mg; row.recovered.push(cite(r, { kg: mg / MG })); }
    fluids.set(fluid, row);
  }
  // By day, then by dossier; operations of one dossier on one day stay in the order they were recorded.
  const byDay = (a, b) => a.date.localeCompare(b.date) || a.order.localeCompare(b.order);
  const order = [...LEAK_BANDS.map((b) => b[0]).reverse(), null];
  const thresholds = equipment.filter((e) => e?.assetId).map((e) => {
    const charge = normalizeCharge(e.charge || {}), made = checks.get(e.assetId);
    return { assetId: e.assetId, equipment: e.equipment || "", site: e.site || "", ...charge, ...leakBand(charge), made: made?.made || 0, records: made ? [...made.records].sort(byDay) : [] };
  }).sort((a, b) => order.indexOf(a.band) - order.indexOf(b.band) || a.site.localeCompare(b.site) || a.equipment.localeCompare(b.equipment) || a.assetId.localeCompare(b.assetId));
  return {
    year: wanted,
    thresholds,
    fluids: [...fluids.values()].sort((a, b) => a.fluid.localeCompare(b.fluid, "en", { numeric: true }))
      .map(({ chargedMg, recoveredMg, ...row }) => ({ fluid: row.fluid, chargedKg: chargedMg / MG, recoveredKg: recoveredMg / MG, charged: row.charged.sort(byDay), recovered: row.recovered.sort(byDay) })),
    checks: [...checks.values()].sort((a, b) => a.site.localeCompare(b.site) || a.equipment.localeCompare(b.equipment) || a.assetId.localeCompare(b.assetId)).map((row) => ({ ...row, records: row.records.sort(byDay) })),
    uncounted: uncounted.sort((a, b) => UNCOUNTED_REASONS.indexOf(a.reason) - UNCOUNTED_REASONS.indexOf(b.reason) || byDay(a, b)),
  };
}

/**
 * The year as the lines of a table the owner can check against the register: each total, then every record it is
 * the sum of, then the leak checks, then each equipment against its charge threshold, then what was not counted.
 * Words are left to the reader's language.
 */
export function yearLines(result = {}) {
  const lines = [];
  for (const f of result.fluids || []) for (const [operation, total, cited] of [["added", f.chargedKg, f.charged], ["recovered", f.recoveredKg, f.recovered]]) {
    if (!cited.length) continue;
    lines.push({ kind: "total", fluid: f.fluid, operation, kg: total });
    for (const c of cited) lines.push({ kind: "operation", fluid: f.fluid, operation, date: c.date, order: c.order, site: c.site, equipment: c.equipment, circuit: c.circuit, kg: c.kg });
  }
  for (const k of result.checks || []) for (const c of k.records) lines.push({ kind: "check", operation: "leak_test", date: c.date, order: c.order, site: c.site || k.site, equipment: c.equipment || k.equipment, circuit: c.circuit, result: c.result });
  for (const e of result.thresholds || []) lines.push({ kind: "equipment", fluid: fluidName(e.fluid), site: e.site, equipment: e.equipment, kg: e.chargeKg, co2eTonnes: e.co2eTonnes, band: e.band, months: e.months, missing: e.missing, detection: e.detection, sealed: e.sealed, made: e.made });
  for (const u of result.uncounted || []) lines.push({ kind: "uncounted", fluid: u.fluid || "", operation: u.operation, date: u.date, order: u.order, site: u.site, equipment: u.equipment, circuit: u.circuit, reason: u.reason, said: u.said || "" });
  return lines;
}

/**
 * Rows of cells as a CSV file a spreadsheet opens as written: a byte-order mark for the accents, and a cell that
 * would be read as a formula (a site named "=…", an equipment "+…") kept as text.
 */
export function toCsv(rows, separator = ";") {
  const cell = (value) => { let v = String(value ?? ""); if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`; return v.includes(separator) || /["\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v; };
  return `\uFEFF${rows.map((row) => row.map(cell).join(separator)).join("\r\n")}\r\n`;
}
