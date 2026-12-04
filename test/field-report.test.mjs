import test from "node:test";
import assert from "node:assert/strict";
import { normalizeFieldReport, fieldReportText, fieldReportDocument, normalizeEstimate, estimateText, FIELD_LIMITS } from "../src/shared/fieldReport.js";
import { captureMetadata, captureActions } from "../src/shared/fieldCapture.js";
import { technicianPageHtml, technicianCopy, TECHNICIAN_COPY_KEYS, TECHNICIAN_APP_JS, TECHNICIAN_WORKER_JS } from "../src/shared/technicianPage.js";
import { CLIENT_LOCALES } from "../src/shared/clientPortal.js";

const report = { day: "2026-11-18", start: "09:00", end: "11:30", breakMinutes: 15, workPerformed: "Brasure reprise sur la ligne liquide.",
  checklist: [{ label: "Pressions relevées", done: true }, { label: "Filtres", done: false }],
  equipment: [{ label: "GF-1", outcome: "operational", finding: "fault", measurements: [{ name: "BP", value: "4,2", unit: "bar" }], nextAction: "Contrôle sous un mois" }],
  parts: [{ name: "Filtre", quantity: "2", reference: "FD-164" }], fluids: [{ refrigerant: "r32", operation: "added", quantityKg: "0,85", circuit: "C1" }, { refrigerant: "R32", operation: "leak_test", leakResult: "not_found" }],
  signature: { name: "C. Petit", signed: true } };

test("a report from a phone is bounded and typed before anything is kept", () => {
  const r = normalizeFieldReport(report);
  assert.equal(r.fluids[0].quantityKg, 0.85);
  assert.equal(r.fluids[0].refrigerant, "R32");
  assert.equal(r.fluids[1].quantityKg, null);
  assert.equal(r.parts[0].quantity, 2);
  assert.deepEqual(r.checklist.map((c) => c.done), [true, false]);
  // A visit needs a day, a real time window and words about the work: nothing is guessed for a technician.
  assert.throws(() => normalizeFieldReport({ ...report, day: "18/11/2026" }), /day of the visit/);
  assert.throws(() => normalizeFieldReport({ ...report, end: "09:00" }), /arrival and departure/);
  assert.throws(() => normalizeFieldReport({ ...report, workPerformed: " " }), /what was done/);
  // Unknown choices fall back to "not stated"; rows without their essential value are dropped, not invented.
  const odd = normalizeFieldReport({ ...report, equipment: [{ label: "X", outcome: "exploded", finding: 3 }, { outcome: "degraded" }], parts: [{ name: "Vis", quantity: "-1" }], fluids: [{ refrigerant: "R32", operation: "burned", quantityKg: 1 }], signature: { signed: true } });
  assert.deepEqual(odd.equipment, [{ label: "X", outcome: "unknown", finding: "unknown", measurements: [], nextAction: "" }]);
  assert.deepEqual([odd.parts, odd.fluids], [[], []]);
  // A signature without a name is not a signature.
  assert.equal(odd.signature.signed, false);
  // Size limits hold whatever is sent.
  const big = normalizeFieldReport({ ...report, workPerformed: "x".repeat(9000), parts: Array.from({ length: 80 }, (_, i) => ({ name: `P${i}`, quantity: 1 })), checklist: Array.from({ length: 90 }, (_, i) => ({ label: `C${i}` })) });
  assert.equal(big.workPerformed.length, FIELD_LIMITS.text);
  assert.equal(big.parts.length, FIELD_LIMITS.parts);
  assert.equal(big.checklist.length, FIELD_LIMITS.checklist);
  // Control characters never reach a stored line.
  assert.equal(normalizeFieldReport({ ...report, workPerformed: "Fait\u0000\u0007 sur place" }).workPerformed, "Fait sur place");
});

test("the proposal of a report says only what the technician typed, on the place the link gave", () => {
  const capture = captureMetadata({ kind: "field_report", site: "SITE NORD", siteId: "s1", workOrderId: "w1", workOrder: "Fuite", technician: "A. Martin", timezone: "Europe/Paris", linkId: "l1", report, photos: [{ blobId: "a".repeat(64), ext: "jpg" }, { blobId: "nope", ext: "exe" }] });
  assert.equal(capture.photos.length, 1);
  assert.equal(captureMetadata({ kind: "field_report", site: "S", siteId: "s1", workOrderId: "w1", technician: "A", report: { ...report, day: "" } }), null);
  assert.equal(captureMetadata({ kind: "field_report", site: "S", siteId: "s1", workOrderId: "w1", report }), null);
  const text = fieldReportText(capture);
  assert.match(text, /Visite : 2026-11-18 de 09:00 à 11:30 \(pause 15 min\)/);
  assert.match(text, /Contrôle : \[x\] Pressions relevées/);
  assert.match(text, /Contrôle : \[ \] Filtres/);
  const [action] = captureActions(capture, text, { parts: [{ name: "Compresseur", quantity: 1 }], workOrderId: "elsewhere" });
  assert.equal(action.type, "maintenance_document");
  assert.equal(action.data.workOrderId, "w1");
  // No model adds to a typed report.
  assert.deepEqual(action.data.parts.map((p) => p.name), ["Filtre"]);
  const doc = fieldReportDocument(capture);
  assert.deepEqual(doc.visits[0].segments[0], { date: "2026-11-18", start: "09:00", end: "11:30", breakMinutes: 15, technicians: ["A. Martin"], timezone: "Europe/Paris" });
  assert.deepEqual(doc.signatures.map((s) => [s.role, s.status]), [["technician", "present"], ["site_representative", "present"]]);
});

// A quote drafted the same day needs what only the technician knows: how long and with which parts.
// It is their statement, so it is kept as said, and it can never smuggle in a price.
test("what the follow-up needs is kept as hours and parts, never as a price", () => {
  const typed = { hours: "7,5", parts: [{ name: " Compresseur  scroll ", quantity: "1", reference: "ZR-61", price: 1200, unitCostCents: 120000 }, { name: "Huile POE", quantity: "beaucoup" }, { name: "", quantity: 3 }, ...Array.from({ length: 30 }, (_, i) => ({ name: `Joint ${i}`, quantity: 2 }))] };
  const kept = normalizeEstimate(typed);
  assert.equal(kept.hours, 7.5);
  assert.ok(kept.parts.length > 2 && kept.parts.length <= FIELD_LIMITS.estimateParts);
  assert.deepEqual(kept.parts.slice(0, 2), [{ name: "Compresseur scroll", quantity: 1, reference: "ZR-61" }, { name: "Huile POE", quantity: null, reference: "" }]);
  assert.doesNotMatch(JSON.stringify(kept), /price|cents|1200/i);
  // Nothing said is nothing kept: no empty estimate reaches the dossier.
  for (const nothing of [null, undefined, "8 h", {}, { hours: 0, parts: [] }, { hours: -3 }, { hours: 5000 }, { parts: [{ quantity: 2 }] }]) assert.equal(normalizeEstimate(nothing), null);
  assert.equal(estimateText(kept).startsWith("7.5 h ; 1 × Compresseur scroll (ZR-61) ; Huile POE"), true);
  const report = normalizeFieldReport({ day: "2026-11-18", start: "09:00", end: "10:00", workPerformed: "Diagnostic.", equipment: [{ label: "GF-1", outcome: "degraded", finding: "fault", nextAction: "Remplacer le compresseur", estimate: typed }, { label: "CTA-2" }] });
  assert.deepEqual([report.equipment[0].estimate.hours, "estimate" in report.equipment[1]], [7.5, false]);
  const capture = { report, technician: "a. martin", site: "SITE NORD", siteId: "s", workOrderId: "w", workOrder: "OT-1" };
  assert.match(fieldReportText(capture), /suite Remplacer le compresseur · à prévoir 7\.5 h ; 1 × Compresseur scroll/);
  const doc = fieldReportDocument(capture);
  assert.equal(doc.equipment[0].estimate.parts[0].name, "Compresseur scroll");
  assert.equal("estimate" in doc.equipment[1], false);
  // The phone asks for it beside "what should follow", in every language, and has no price field.
  for (const locale of CLIENT_LOCALES) assert.ok(technicianCopy(locale).needHours && technicianCopy(locale).needParts);
  assert.match(TECHNICIAN_APP_JS, /needHours/);
  assert.doesNotMatch(TECHNICIAN_APP_JS, /price|€/i);
});

test("the phone page speaks seven languages, carries no record and runs a fixed script", () => {
  for (const locale of CLIENT_LOCALES) {
    const t = technicianCopy(locale);
    for (const key of TECHNICIAN_COPY_KEYS) assert.ok(typeof t[key] === "string" && t[key].trim(), `${locale}.${key}`);
    const html = technicianPageHtml(locale);
    assert.match(html, new RegExp(`<html lang="${locale}">`));
    assert.match(html, /<script src="app\.js" defer><\/script>/);
    // One external script and one inert data block: no inline code for the content policy to forbid.
    assert.equal((html.match(/<script/g) || []).length, 2);
    assert.doesNotMatch(html, /\son[a-z]+=/);
  }
  assert.equal(new Set(CLIENT_LOCALES.map((l) => technicianCopy(l).send)).size, 7);
  // The scripts parse, talk only to their own link, and hold nothing but code.
  new Function(TECHNICIAN_APP_JS);
  new Function(TECHNICIAN_WORKER_JS);
  assert.doesNotMatch(TECHNICIAN_APP_JS, /https?:\/\/|eval\(|innerHTML|document\.write/);
  assert.deepEqual([...TECHNICIAN_APP_JS.matchAll(/\bask\("([^"]+)"/g)].map((m) => m[1]).sort(), ["entry", "jobs", "manuals"]);
  // Each of them goes through the one function that repeats a request answered "send your secret
  // back" once, and stops there: a browser that refuses the cookie is told, not asked forever.
  assert.equal([...TECHNICIAN_APP_JS.matchAll(/\bfetch\(/g)].length, 2, "the only raw fetches are the two inside ask()");

});
