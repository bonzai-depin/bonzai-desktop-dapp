/**
 * A technician's visit report, typed on a phone and sent to the owner's device. Everything here is
 * untrusted input from outside: each field is bounded, typed and checked before anything is kept,
 * and the result is only ever a proposal the owner reads. The place of the report (work order,
 * site, technician) is never taken from the form: it comes from the link and the records.
 */
import { dateIn, instantAt, validZone } from "./proposalDay.js";

export const FIELD_LIMITS = Object.freeze({ photos: 6, photoBytes: 2500000, equipment: 10, parts: 20, estimateParts: 10, fluids: 10, measurements: 12, checklist: 40, text: 4000, annex: 600 });
/**
 * What annex 3 of the order of 24 July 2020 asks an attestation to say of a maintenance visit on a system of 4 to
 * 70 kW: the points checked, the instruments used (brand and reference), the measurement results, the faults
 * found, the actions taken and the advice given. Asked of the technician on such a visit, kept as written.
 */
export const ANNEX_ITEMS = Object.freeze(["checks", "instruments", "measures", "faults", "actions", "advice"]);
const OUTCOMES = ["unknown", "operational", "degraded", "out_of_service"], FINDINGS = ["unknown", "fault", "no_fault", "monitoring"];
const OPERATIONS = ["added", "recovered", "leak_test"], LEAKS = ["unknown", "found", "not_found", "repaired"];
const clean = (v, max) => String(v ?? "").normalize("NFKC").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[ \t]+/g, " ").trim().slice(0, max);
const rows = (v, max) => (Array.isArray(v) ? v.slice(0, max).filter((x) => x && typeof x === "object") : []);
const amount = (v) => { const n = Number(String(v ?? "").replace(",", ".")); return Number.isFinite(n) && n > 0 && n < 100000 ? Math.round(n * 1000) / 1000 : null; };
const refuse = (message) => { throw new Error(message); };
/**
 * What the technician says the follow-up needs: hours and parts with quantities. It is their
 * statement, kept as typed; a part with no quantity stays without one, and nothing here is a price.
 */
export function normalizeEstimate(input) {
  if (!input || typeof input !== "object") return null;
  const hours = amount(input.hours);
  const parts = rows(input.parts, FIELD_LIMITS.estimateParts).flatMap((p) => { const name = clean(p.name, 160); return name ? [{ name, quantity: amount(p.quantity), reference: clean(p.reference, 80) }] : []; });
  return (hours && hours <= 1000) || parts.length ? { hours: hours && hours <= 1000 ? hours : null, parts } : null;
}
export const estimateText = (e) => !e ? "" : [e.hours ? `${e.hours} h` : "", ...e.parts.map((p) => `${p.quantity ? `${p.quantity} × ` : ""}${p.name}${p.reference ? ` (${p.reference})` : ""}`)].filter(Boolean).join(" ; ");

/** Checks and bounds what a technician typed. Throws with a reason a person can act on. */
export function normalizeFieldReport(input = {}) {
  const day = clean(input.day, 10), start = clean(input.start, 5), end = clean(input.end, 5);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(`${day}T12:00:00Z`))) refuse("Give the day of the visit.");
  const minutes = (t) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : null);
  if (minutes(start) == null || minutes(end) == null || minutes(end) <= minutes(start)) refuse("Give the arrival and departure times of the visit.");
  const breakMinutes = Math.max(0, Math.min(Math.round(Number(input.breakMinutes) || 0), minutes(end) - minutes(start) - 1));
  const workPerformed = clean(input.workPerformed, FIELD_LIMITS.text);
  if (workPerformed.length < 3) refuse("Say what was done during the visit.");
  const equipment = rows(input.equipment, FIELD_LIMITS.equipment).flatMap((e) => {
    const label = clean(e.label, 160);
    if (!label) return [];
    const measurements = rows(e.measurements, FIELD_LIMITS.measurements).flatMap((m) => { const name = clean(m.name, 60), value = clean(m.value, 30), unit = clean(m.unit, 12); return name && value ? [{ name, value, unit }] : []; });
    const estimate = normalizeEstimate(e.estimate);
    return [{ label, outcome: OUTCOMES.includes(e.outcome) ? e.outcome : "unknown", finding: FINDINGS.includes(e.finding) ? e.finding : "unknown", measurements, nextAction: clean(e.nextAction, 400), ...(estimate ? { estimate } : {}) }];
  });
  const parts = rows(input.parts, FIELD_LIMITS.parts).flatMap((p) => { const name = clean(p.name, 160), quantity = amount(p.quantity); return name && quantity ? [{ name, quantity, reference: clean(p.reference, 80) }] : []; });
  const fluids = rows(input.fluids, FIELD_LIMITS.fluids).flatMap((f) => {
    const refrigerant = clean(f.refrigerant, 20).toUpperCase(), operation = OPERATIONS.includes(f.operation) ? f.operation : null, quantityKg = amount(f.quantityKg);
    if (!refrigerant || !operation || (operation !== "leak_test" && !quantityKg)) return [];
    return [{ refrigerant, operation, quantityKg: operation === "leak_test" ? null : quantityKg, circuit: clean(f.circuit, 80), leakResult: LEAKS.includes(f.leakResult) ? f.leakResult : "unknown" }];
  });
  // The plan's own checklist, ticked or not: the labels are kept as sent and stay a statement of the technician.
  const checklist = rows(input.checklist, FIELD_LIMITS.checklist).flatMap((c) => { const label = clean(c.label, 200); return label ? [{ label, done: c.done === true }] : []; });
  const signer = clean(input.signature?.name, 120);
  // The annex items the technician filled; an item left empty stays empty, and a report with none carries no annex.
  const said = input.annex && typeof input.annex === "object" ? Object.fromEntries(ANNEX_ITEMS.map((k) => [k, clean(input.annex[k], FIELD_LIMITS.annex)])) : null;
  const annex = said && ANNEX_ITEMS.some((k) => said[k]) ? said : null;
  return { day, start, end, breakMinutes, workPerformed, checklist, equipment, parts, fluids, signature: { name: signer, signed: input.signature?.signed === true && !!signer }, remarks: clean(input.remarks, 1000), ...(annex ? { annex } : {}) };
}

/** What a report can lack against what its work order asks, in the order it is said. */
export const REPORT_GAPS = Object.freeze(["report", "photo", "acceptance", "visit_ahead", "visit_early"]);
/**
 * How far past its receipt a visit may end. The phone's clock and this device's are two clocks, and a report is
 * often written on the way out with the departure a few minutes ahead; a wrong day or a morning typed for an
 * afternoon is hours off.
 */
export const VISIT_AHEAD_MS = 30 * 60000;
/**
 * A report against what its work order asks: the three things closing the order needs (validateCompletion in
 * gmaoDomain.js). What was done; a photo where the maintenance plan asks for one; and the site's acceptance, which
 * on a report from the field is its representative's signature: named, and drawn, so that the dossier holds it.
 * Code checks this at receipt, so that a complete report is filed without anyone reading it and an incomplete one
 * reaches the owner with what it lacks.
 *
 * Its times must also be in order, against the two instants this device knows: a visit cannot end after its report
 * was received ("visit_ahead"), nor be dated before its work order was opened ("visit_early"). `zone` is the clock
 * the times were typed on. Without those facts (a report received before they were kept) the times are not judged.
 * @param report a normalized report  @param photos `[{ role }]`, the drawn signature among them  @param requirements the plan's evidence list
 * @param receivedAt when this device received it (ms)  @param openedAt when its work order was opened (ms)
 */
export function fieldReportCheck({ report, photos = [], requirements = [], receivedAt = null, openedAt = null, zone = "" } = {}) {
  const missing = [], files = Array.isArray(photos) ? photos : [];
  if (String(report?.workPerformed || "").trim().length < 3) missing.push("report");
  if ((Array.isArray(requirements) ? requirements : []).includes("photo") && !files.some((p) => p?.role === "photo")) missing.push("photo");
  if (report?.signature?.signed !== true || !files.some((p) => p?.role === "signature")) missing.push("acceptance");
  const clock = validZone(zone), end = clock && report?.day && report?.end ? instantAt(`${report.day}T${report.end}`, clock) : NaN;
  if (Number.isFinite(end) && Number(receivedAt) > 0 && end > Number(receivedAt) + VISIT_AHEAD_MS) missing.push("visit_ahead");
  else if (clock && report?.day && Number(openedAt) > 0 && report.day < dateIn(Number(openedAt), clock)) missing.push("visit_early");
  return { complete: missing.length === 0, missing };
}

// The annex items in the original's own language, as the rest of that text.
const ANNEX_WORDS = { checks: "Points de contrôle vérifiés", instruments: "Appareils de mesure (marque, référence)", measures: "Résultats des mesures", faults: "Défauts constatés", actions: "Actions menées", advice: "Conseils donnés" };
const measured = (e) => e.measurements.map((m) => `${m.name} ${m.value}${m.unit ? ` ${m.unit}` : ""}`).join(" ; ");
/** The report in plain lines: the original the proposal points back to. */
export function fieldReportText(capture) {
  const r = capture.report, lines = [
    `Compte rendu de terrain · ${capture.workOrder || ""}`.trim(),
    `Site : ${capture.site}`,
    `Technicien : ${capture.technician}`,
    `Visite : ${r.day} de ${r.start} à ${r.end}${r.breakMinutes ? ` (pause ${r.breakMinutes} min)` : ""}`,
    `Travaux : ${r.workPerformed}`,
    ...(r.checklist || []).map((c) => `Contrôle : [${c.done ? "x" : " "}] ${c.label}`),
    ...r.equipment.map((e) => `Équipement : ${e.label} · état ${e.outcome} · constat ${e.finding}${measured(e) ? ` · mesures ${measured(e)}` : ""}${e.nextAction ? ` · suite ${e.nextAction}` : ""}${e.estimate ? ` · à prévoir ${estimateText(e.estimate)}` : ""}`),
    ...r.parts.map((p) => `Pièce : ${p.quantity} × ${p.name}${p.reference ? ` (${p.reference})` : ""}`),
    ...r.fluids.map((f) => `Fluide : ${f.operation} ${f.quantityKg ?? ""} ${f.quantityKg ? "kg " : ""}${f.refrigerant}${f.circuit ? ` · circuit ${f.circuit}` : ""}${f.operation === "leak_test" ? ` · résultat ${f.leakResult}` : ""}`.replace(/\s+/g, " ")),
    ...ANNEX_ITEMS.filter((k) => r.annex?.[k]).map((k) => `${ANNEX_WORDS[k]} : ${r.annex[k]}`),
    `Signature du représentant du site : ${r.signature.signed ? r.signature.name : "absente"}`,
    ...(r.remarks ? [`Remarques : ${r.remarks}`] : []),
  ];
  return lines.join("\n");
}

/** The report as the dossier evidence it proposes: a visit, what was found, what was used, who signed. */
export function fieldReportDocument(capture) {
  const r = capture.report, tech = capture.technician;
  return {
    title: `Compte rendu de terrain · ${capture.workOrder || r.day}`.slice(0, 200),
    site: capture.site, siteId: capture.siteId, workOrderId: capture.workOrderId, occurredOn: r.day,
    description: [r.workPerformed, (r.checklist || []).map((c) => `${c.done ? "☑" : "☐"} ${c.label}`).join("\n"), ANNEX_ITEMS.filter((k) => r.annex?.[k]).map((k) => `${ANNEX_WORDS[k]} : ${r.annex[k]}`).join("\n"), r.remarks].filter(Boolean).join("\n\n").slice(0, 8000),
    visits: [{ date: r.day, technician: tech, workPerformed: r.workPerformed.slice(0, 1000), segments: [{ date: r.day, start: r.start, end: r.end, breakMinutes: r.breakMinutes, technicians: [tech], timezone: capture.timezone || "" }] }],
    equipment: r.equipment.map((e) => ({ label: e.label, outcome: e.outcome, finding: e.finding, measurements: measured(e), nextAction: e.nextAction, ...(e.estimate ? { estimate: e.estimate } : {}) })),
    parts: r.parts.map((p) => ({ name: p.name, quantity: p.quantity, reference: p.reference, origin: "stock" })),
    fluids: r.fluids.map((f) => ({ refrigerant: f.refrigerant, operation: f.operation, quantityKg: f.quantityKg, date: r.day, technician: tech, circuit: f.circuit || "Non précisé", leakResult: f.leakResult })),
    signatures: [
      { role: "technician", status: "present", name: tech, date: r.day },
      { role: "site_representative", status: r.signature.signed ? "present" : "absent", name: r.signature.name, date: r.day },
    ],
  };
}
