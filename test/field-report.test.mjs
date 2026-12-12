import test from "node:test";
import assert from "node:assert/strict";
import { normalizeFieldReport, fieldReportText, fieldReportDocument, fieldReportCheck, REPORT_GAPS, VISIT_AHEAD_MS, ANNEX_ITEMS, normalizeEstimate, estimateText, FIELD_LIMITS } from "../src/shared/fieldReport.js";
import { instantAt } from "../src/shared/proposalDay.js";
import { attestationHtml, ATTESTATION_WORDS } from "../src/shared/maintenanceAttestation.js";
import { captureMetadata, captureActions } from "../src/shared/fieldCapture.js";
import { technicianPageHtml, technicianCopy, TECHNICIAN_COPY_KEYS, TECHNICIAN_APP_JS, TECHNICIAN_WORKER_JS, TECHNICIAN_PAGE_VERSION } from "../src/shared/technicianPage.js";
import { companyScreenMessages } from "../src/i18n/screen-company.js";
import { CLIENT_LOCALES } from "../src/shared/clientPortal.js";
import { COMPANY_OPERATIONS } from "../src/shared/companyOperations.js";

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

// The owner should not have to read a report that holds everything its work order asks. So code decides, at
// receipt, whether one does: the same three things closing the order needs.
test("a report is complete against its work order when it says what was done, carries the photo its plan asks for and is signed by the site", () => {
  const photo = { role: "photo" }, drawn = { role: "signature" }, asked = ["compte_rendu", "photo", "service_fait"];
  const check = (over = {}, photos = [photo, drawn], requirements = asked) => fieldReportCheck({ report: normalizeFieldReport({ ...report, ...over }), photos, requirements });
  assert.deepEqual(check(), { complete: true, missing: [] });
  // A photo is owed only where the maintenance plan asks for one: an order with no plan, or a plan that asks none.
  assert.deepEqual(check({}, [drawn], []), { complete: true, missing: [] });
  assert.deepEqual(check({}, [drawn], ["certificate", "service_fait"]), { complete: true, missing: [] });
  assert.deepEqual(fieldReportCheck({ report: normalizeFieldReport(report), photos: [drawn] }), { complete: true, missing: [] });
  // The drawn signature is not a photo of the work.
  assert.deepEqual(check({}, [drawn]), { complete: false, missing: ["photo"] });
  // Acceptance is the site's signature, named and drawn: a name alone, or one said signed with no drawing to file, is not one.
  assert.deepEqual(check({ signature: { name: "C. Petit", signed: false } }).missing, ["acceptance"]);
  assert.deepEqual(check({ signature: { name: "", signed: true } }).missing, ["acceptance"]);
  assert.deepEqual(check({}, [photo]).missing, ["acceptance"]);
  assert.deepEqual(check({ signature: {} }, []).missing, ["photo", "acceptance"]);
  // A report with no account of the work is refused before it is kept (normalizeFieldReport); the check says it all the same.
  assert.deepEqual(fieldReportCheck({ report: { workPerformed: " ", signature: { signed: true } }, photos: [photo, drawn] }).missing, ["report"]);
  assert.deepEqual(fieldReportCheck(), { complete: false, missing: ["report", "acceptance"] });
  assert.deepEqual(fieldReportCheck({ report: null, photos: "x", requirements: "photo" }).missing, ["report", "acceptance"]);
  assert.deepEqual([...REPORT_GAPS], ["report", "photo", "acceptance", "visit_ahead", "visit_early"]);
});

// A report filed with nobody reading it is one whose times can be. The device knows two instants for certain: when
// it received the report and when the work order was opened. A visit that ends after the first or is dated before
// the second was typed wrong (the wrong day, a morning for an afternoon) and goes to the owner instead.
test("a report's times are in order against the instants the receiving device knows", () => {
  const photos = [{ role: "signature" }], zone = "America/Martinique", end = instantAt("2026-11-18T11:30", zone), opened = instantAt("2026-11-10T08:00", zone);
  const check = (facts, over = {}) => fieldReportCheck({ report: normalizeFieldReport({ ...report, ...over }), photos, zone, ...facts }).missing;
  // Received after the visit ended, on a work order opened before: nothing to say.
  assert.deepEqual(check({ receivedAt: end + 3600000, openedAt: opened }), []);
  // Written on the way out, the departure a few minutes ahead: the margin covers it, to the minute.
  assert.deepEqual(check({ receivedAt: end - VISIT_AHEAD_MS, openedAt: opened }), []);
  assert.deepEqual(check({ receivedAt: end - VISIT_AHEAD_MS - 60000, openedAt: opened }), ["visit_ahead"]);
  // The wrong day: dated tomorrow.
  assert.deepEqual(check({ receivedAt: end, openedAt: opened }, { day: "2026-11-19" }), ["visit_ahead"]);
  // Dated before its work order was opened; the day the order was opened is fine.
  assert.deepEqual(check({ receivedAt: end + 3600000, openedAt: opened }, { day: "2026-11-09" }), ["visit_early"]);
  assert.deepEqual(check({ receivedAt: end + 3600000, openedAt: instantAt("2026-11-18T10:00", zone) }), []);
  // The day is read on the clock the times were typed on: 22:00 in Martinique on the 17th is already the 18th in UTC.
  assert.deepEqual(check({ receivedAt: end + 3600000, openedAt: instantAt("2026-11-17T22:00", zone) }, { day: "2026-11-17" }), []);
  assert.deepEqual(fieldReportCheck({ report: normalizeFieldReport({ ...report, day: "2026-11-17" }), photos, zone: "UTC", receivedAt: end + 3600000, openedAt: instantAt("2026-11-17T22:00", zone) }).missing, ["visit_early"]);
  // It is said after what the report lacks, never instead of it.
  assert.deepEqual(fieldReportCheck({ report: normalizeFieldReport({ ...report, day: "2026-11-19" }), photos: [], requirements: ["photo"], zone, receivedAt: end, openedAt: opened }).missing, ["photo", "acceptance", "visit_ahead"]);
  // With no instant, or no clock it can read, the device judges nothing: a report kept before these facts existed.
  assert.deepEqual([check({}, { day: "2099-01-01" }), fieldReportCheck({ report: normalizeFieldReport({ ...report, day: "2099-01-01" }), photos, zone: "Mars/Olympus", receivedAt: end, openedAt: opened }).missing], [[], []]);
});

// Annex 3 of the order of 24 July 2020 has the attestation state six things about the visit. Asked of the
// technician on site, they are kept as written and printed as written; the attestation leaves a box blank only
// where the technician left it empty, and a report in free text prints as it always did.
test("the six items of the attestation are kept as the technician wrote them, and printed in their boxes", () => {
  const annex = { checks: "Filtres, échangeurs, étanchéité des raccords", instruments: "Manomètre Testo 549, réf. 0560 0550", measures: "BP 7,2 bar · HP 24 bar", faults: "", actions: "Nettoyage de l’évaporateur", advice: "  " };
  const kept = normalizeFieldReport({ ...report, annex: { ...annex, other: "x", checks: `${annex.checks}${"!".repeat(900)}` } });
  assert.deepEqual([Object.keys(kept.annex), kept.annex.checks.length, kept.annex.faults, kept.annex.advice], [[...ANNEX_ITEMS], FIELD_LIMITS.annex, "", ""]);
  // None filled, or nothing asked: the report carries no annex at all.
  assert.deepEqual(["annex" in normalizeFieldReport(report), "annex" in normalizeFieldReport({ ...report, annex: { checks: " ", advice: "" } }), "annex" in normalizeFieldReport({ ...report, annex: "x" })], [false, false, false]);
  const said = normalizeFieldReport({ ...report, annex }), capture = { kind: "field_report", site: "SITE NORD", siteId: "s1", workOrderId: "w1", workOrder: "Entretien PAC", technician: "A. Martin", report: said };
  const text = fieldReportText(capture);
  assert.ok(text.includes("Appareils de mesure (marque, référence) : Manomètre Testo 549, réf. 0560 0550") && !text.includes("Défauts constatés"), text);
  assert.ok(fieldReportDocument(capture).description.includes("Résultats des mesures : BP 7,2 bar · HP 24 bar"));
  const words = Object.fromEntries(ATTESTATION_WORDS.map((k) => [k, `[${k}]`]));
  const row = { assetId: "a1", equipment: "PAC-1", dueDate: "2028-11-18", last: { date: "2026-11-18", order: "OT-1", workOrderId: "w1", technician: "A. Martin", notes: "" } };
  const boxes = (r) => [...attestationHtml({ row: r, words }).matchAll(/<div class="box"><b>\[(\w+)\]<\/b>(?:<p>([^<]*)<\/p>)?<\/div>/g)].map((m) => [m[1], m[2] ?? null]);
  assert.deepEqual(boxes({ ...row, last: { ...row.last, annex: said.annex } }),
    [["checks", annex.checks], ["instruments", annex.instruments], ["measures", annex.measures], ["faults", null], ["actions", "Nettoyage de l’évaporateur"], ["advice", null]]);
  // A visit reported in free text: six blank boxes, as before.
  assert.deepEqual(boxes(row), ANNEX_ITEMS.map((k) => [k, null]));
  // What a technician typed is text on the page, never markup.
  assert.ok(attestationHtml({ row: { ...row, last: { ...row.last, annex: { checks: "<img src=x onerror=alert(1)>" } } }, words }).includes("&lt;img src=x onerror=alert(1)&gt;"));
});

// What decides that nobody reads a report cannot be said by the phone, nor by a stored line someone edited.
test("a kept report says it was checked only when the receiving device said so, and what it lacks is worked out again at every read", () => {
  const base = { kind: "field_report", site: "SITE NORD", siteId: "s1", workOrderId: "w1", technician: "A. Martin", report };
  const photo = { blobId: "a".repeat(64), ext: "jpg" }, drawn = { blobId: "b".repeat(64), ext: "png", role: "signature" };
  const said = (input) => { const c = captureMetadata({ ...base, ...input }); return { checked: c.checked, photoRequired: c.photoRequired, missing: c.missing }; };
  // Not checked (a report kept before the check existed, a note typed in a window): it says nothing about what it lacks.
  assert.deepEqual(said({ photos: [photo, drawn] }), { checked: false, photoRequired: false, missing: [] });
  assert.deepEqual(said({ checked: "yes", photoRequired: true, missing: [], photos: [] }), { checked: false, photoRequired: false, missing: [] });
  assert.deepEqual(said({ checked: true, photos: [photo, drawn] }), { checked: true, photoRequired: false, missing: [] });
  assert.deepEqual(said({ checked: true, photoRequired: true, photos: [photo, drawn] }), { checked: true, photoRequired: true, missing: [] });
  // A stored "missing" is never read: the list comes from the report and the files kept with it.
  assert.deepEqual(said({ checked: true, photoRequired: true, missing: [], photos: [drawn] }), { checked: true, photoRequired: true, missing: ["photo"] });
  assert.deepEqual(said({ checked: true, missing: [], report: { ...report, signature: { name: "", signed: false } }, photos: [photo] }).missing, ["acceptance"]);
  assert.deepEqual(said({ checked: true, missing: ["photo"], photos: [drawn] }).missing, []);
  // Review 73-A. That it arrived after its work order was closed or given to someone else is the receiving device's
  // finding as well: read only from a report it checked, one of the two reasons, and a name only for the second.
  const lateOf = (input) => captureMetadata({ ...base, ...input }).late;
  assert.deepEqual([lateOf({ late: { reason: "closed" } }), lateOf({ checked: true }), lateOf({ checked: true, late: { reason: "lost" } }), lateOf({ checked: true, late: "closed" })], [undefined, undefined, undefined, undefined]);
  assert.deepEqual([lateOf({ checked: true, late: { reason: "closed", to: "B. Durand" } }), lateOf({ checked: true, late: { reason: "reassigned", to: " B.  Durand " } }), lateOf({ checked: true, late: { reason: "reassigned" } })],
    [{ reason: "closed", to: "" }, { reason: "reassigned", to: "B. Durand" }, { reason: "reassigned", to: "" }]);
  // The instants its times are judged against are the device's too: read only from a report it checked.
  const late = { receivedAt: Date.UTC(2026, 10, 18, 9), openedAt: Date.UTC(2026, 10, 1), zone: "UTC", photos: [photo, drawn] };
  assert.deepEqual(said({ ...late, checked: true }).missing, ["visit_ahead"]);
  assert.deepEqual(said({ ...late }).missing, []);
  // A capture that was not checked carries none of them: a window cannot plant the instants a later check would read.
  const loose = captureMetadata({ ...base, ...late });
  assert.deepEqual(["receivedAt" in loose, "openedAt" in loose, "zone" in loose], [false, false, false]);
  const kept = captureMetadata({ ...base, ...late, checked: true }), plain = captureMetadata({ ...base, checked: true, photos: [photo, drawn] });
  assert.deepEqual([kept.receivedAt, kept.openedAt, kept.zone, "receivedAt" in plain, "zone" in plain], [late.receivedAt, late.openedAt, "UTC", false, false]);
  assert.deepEqual(captureMetadata({ ...base, ...late, checked: true, zone: "Mars/Olympus", receivedAt: "soon" }).missing, []);
});

// An exception the owner cannot read is no exception raised: every gap the check can find has its words in the
// brief, in each language of the app, so a gap added to the check cannot reach the owner as a line that says nothing.
test("everything a report can lack has its words in the brief, in every language", async () => {
  const { readFileSync } = await import("node:fs");
  const catalog = readFileSync(new URL("../src/i18n/screen-company.js", import.meta.url), "utf8");
  const view = readFileSync(new URL("../src/components/company/CompanyMaintenanceBrief.vue", import.meta.url), "utf8");
  for (const gap of REPORT_GAPS) {
    // What it lacks and times that cannot be are worded apart in the view; each gap names its own line there.
    const key = new RegExp(`\\b${gap}: "(briefReport\\w+)"`).exec(view)?.[1];
    assert.ok(key, `the brief has no words for a report with the gap ${gap}`);
    const line = catalog.split("\n").find((l) => l.startsWith(`  ${key}: [`));
    assert.ok(line, `${key} is not in the catalog`);
    const said = JSON.parse(line.slice(line.indexOf("["), line.lastIndexOf("]") + 1));
    assert.deepEqual([said.length, said.every((x) => typeof x === "string" && x.trim().length > 2)], [7, true], key);
  }
});

// The receiving device alone checks a report. The way in that carries the check is not one a window can call: the
// operations a window may call are this list, and the preload and the handlers are built from it.
test("no window can ask for a report to be taken as checked", () => {
  const offered = [...COMPANY_OPERATIONS.companyIntake.reads, ...COMPANY_OPERATIONS.companyIntake.writes];
  assert.ok(offered.includes("ingest"));
  assert.deepEqual(offered.filter((name) => /fieldreport|checked/i.test(name)), []);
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
  // Review 72-B: a count is written as the language counts. No word leaves its plural to the reader ("envoyé(s)"),
  // and the count that is said has a row for one and a row for the rest, each with its number.
  for (const locale of CLIENT_LOCALES) {
    const t = technicianCopy(locale);
    for (const key of TECHNICIAN_COPY_KEYS) assert.doesNotMatch(t[key], /\((?:s|es|e|x|n)\)/i, `${locale}.${key}`);
    for (const key of ["sent_one", "sent_other"]) assert.match(t[key], /\{n\}/, `${locale}.${key}`);
  }
  assert.deepEqual([technicianCopy("fr").sent_one, technicianCopy("fr").sent_other], ["{n} déjà envoyé", "{n} déjà envoyés"]);
  assert.doesNotMatch(TECHNICIAN_APP_JS, /sentCount|\+ " " \+ j\.dueOn/);
  // The scripts parse, talk only to their own link, and hold nothing but code.
  new Function(TECHNICIAN_APP_JS);
  new Function(TECHNICIAN_WORKER_JS);
  assert.doesNotMatch(TECHNICIAN_APP_JS, /https?:\/\/|eval\(|innerHTML|document\.write/);
  assert.deepEqual([...TECHNICIAN_APP_JS.matchAll(/\bask\("([^"]+)"/g)].map((m) => m[1]).sort(), ["entry", "jobs", "manuals"]);
  // Each of them goes through the one function that repeats a request answered "send your secret
  // back" once, and stops there: a browser that refuses the cookie is told, not asked forever.
  assert.equal([...TECHNICIAN_APP_JS.matchAll(/\bfetch\(/g)].length, 2, "the only raw fetches are the two inside ask()");

});

// Review 72-A. The technician must learn what a report lacks before leaving the site, with no signal: the phone
// applies the device's rule itself. Two rules that drift apart would have the phone say "complete" for a report the
// office then finds lacking, so the page's own functions are held here to the device's answers, case by case.
test("the phone finds a report to lack what the device will find, and says it in the words the office reads", () => {
  const pick = (name) => { const m = new RegExp(`\\n  function ${name}\\([\\s\\S]*?\\n  }\\n`).exec(TECHNICIAN_APP_JS); assert.ok(m, name); return m[0]; };
  const page = new Function(`${pick("payloadOf")}${pick("gapsOf")}return { payloadOf, gapsOf };`)();
  let cases = 0;
  for (const asks of [undefined, [], ["photo"]]) for (const shots of [0, 1, 3]) for (const name of ["", "   ", "C. Petit"]) for (const signed of [false, true]) for (const drawn of ["", "data:image/png;base64,AAAA"]) {
    const form = { day: "2026-11-18", start: "09:00", end: "10:00", workPerformed: "Contrôle des pressions.", signature: { name, signed } };
    const sent = page.payloadOf(form, Array.from({ length: shots }, () => "data:image/jpeg;base64,AAAA"), drawn);
    // What the device does with it (gmaoTechnicianLinks.submit): the report normalized, the drawn signature kept
    // only for a report that says it is signed, and the plan's requirements read from its own records.
    const report = normalizeFieldReport(sent.report);
    const photos = [...sent.photos.map(() => ({ role: "photo" })), ...(report.signature.signed && sent.signatureImage ? [{ role: "signature" }] : [])];
    assert.deepEqual(page.gapsOf({ asks }, sent), fieldReportCheck({ report, photos, requirements: asks || [] }).missing, JSON.stringify({ asks, shots, name, signed, drawn }));
    cases++;
  }
  assert.equal(cases, 108);
  // A job list kept before the device said what plans ask says nothing about a photo: the phone does not guess one.
  assert.deepEqual(page.gapsOf({}, page.payloadOf({ workPerformed: "Fait.", signature: { name: "C. Petit", signed: true } }, [], "data:image/png;base64,AAAA")), []);
  // The same words on the phone and in the owner's brief, in the seven languages.
  for (const locale of CLIENT_LOCALES) {
    const t = technicianCopy(locale), office = companyScreenMessages[locale].companyScreen;
    assert.deepEqual([t.lacks, t.g_report, t.g_photo, t.g_acceptance], [office.briefReportLacks, office.briefReportLackReport, office.briefReportLackPhoto, office.briefReportLackAcceptance], locale);
    for (const key of ["lacks", "lacksIn"]) assert.match(t[key], /\{list\}/, `${locale}.${key}`);
  }
  assert.equal(technicianCopy("fr").lacks.replace("{list}", [technicianCopy("fr").g_photo, technicianCopy("fr").g_acceptance].join(", ")), "Il manque : la photo demandée par son plan de maintenance, la signature du site");
  assert.deepEqual([technicianCopy("fr").sendAnyway, technicianCopy("fr").gotComplete, `${technicianCopy("fr").got} · ${technicianCopy("fr").lacksIn}`], ["Envoyer quand même", "Reçu, complet", "Reçu · il manque : {list}"]);
});

// A phone keeps the page to open it with no signal, so it can hold an earlier one. A script that reads words its
// shell does not carry would show their keys to the technician.
test("the phone page's shell, words and script are one version, and the worker keeps no earlier one", () => {
  const v = TECHNICIAN_PAGE_VERSION;
  assert.ok(Number.isInteger(v) && v >= 2);
  assert.equal(JSON.parse(/<script type="application\/json" id="copy">(.*?)<\/script>/s.exec(technicianPageHtml("fr"))[1]).v, v);
  assert.match(TECHNICIAN_APP_JS, new RegExp(`\\n  var V = ${v};\\n  if \\(T\\.v !== V\\) \\{ try \\{ if \\(sessionStorage\\.getItem\\(LS \\+ ":v"\\) !== String\\(V\\)\\) \\{ sessionStorage\\.setItem\\(LS \\+ ":v", String\\(V\\)\\); location\\.reload\\(\\); return; \\}`));
  assert.match(TECHNICIAN_WORKER_JS, new RegExp(`NAME = "bz-field:${v}:" \\+ SCOPE`));
  assert.match(TECHNICIAN_WORKER_JS, /caches\.keys\(\)[\s\S]*k !== NAME && k\.indexOf\("bz-field:"\) === 0 && k\.slice\(-SCOPE\.length\) === SCOPE[\s\S]*caches\.delete\(k\)/);
});

// The page's worker is what lets the technician open the page again in a plant room with no signal. One attempt to
// register it, made at the first opening, could fail on a weak signal and was never made again during that visit.
test("the phone page registers its worker again until it holds, when the signal returns and at each sending pass", () => {
  // It holds only once a worker is active: registering resolves before the worker has kept the page.
  const hold = /function holdPage\(\) \{ if \(!held && "serviceWorker" in navigator\) navigator\.serviceWorker\.register\("sw\.js"\)\.then\(function \(r\) \{ if \(r && r\.active\) held = true; \}, function \(\) \{\}\); \}/;
  assert.match(TECHNICIAN_APP_JS, hold);
  assert.match(TECHNICIAN_APP_JS, /window\.addEventListener\("online", function \(\) \{[^}]*holdPage\(\); \}\);/);
  assert.match(TECHNICIAN_APP_JS, /setInterval\(function \(\) \{ flush\(\); holdPage\(\); \}, 30000\);\n  holdPage\(\);/);
  assert.equal(TECHNICIAN_APP_JS.match(/serviceWorker\.register\(/g).length, 1, "one place registers it");
  // Each function of the page has one name: a second "keep" once replaced the one that saves a report on the phone.
  const names = [...TECHNICIAN_APP_JS.matchAll(/\n\s*function (\w+)\(/g)].map((m) => m[1]);
  assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), []);
});
