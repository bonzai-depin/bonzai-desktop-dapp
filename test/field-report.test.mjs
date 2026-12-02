import test from "node:test";
import assert from "node:assert/strict";
import { normalizeFieldReport, fieldReportText, fieldReportDocument, FIELD_LIMITS } from "../src/shared/fieldReport.js";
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
  assert.deepEqual([...TECHNICIAN_APP_JS.matchAll(/fetch\("([^"]+)"/g)].map((m) => m[1]).sort(), ["entry", "jobs"]);
});
