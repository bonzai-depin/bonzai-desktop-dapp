import assert from "node:assert/strict";
import { Readable } from "node:stream";
import http from "node:http";
import net from "node:net";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as intake from "../../../src/main/db/repos/companyIntake.js";
import * as casework from "../../../src/main/db/repos/gmaoCasework.js";
import * as audit from "../../../src/main/db/repos/audit.js";
import * as clientLinks from "../../../src/main/db/repos/gmaoClientLinks.js";
import * as technicians from "../../../src/main/db/repos/gmaoTechnicianLinks.js";
import { createClientPortal } from "../../../src/main/gmao/clientPortalServer.js";
import { brief } from "../../../src/main/db/repos/gmaoBrief.js";
import { makeCharter } from "../../../src/services/company/charter.js";

const { db } = get();
// The device receives these reports at 13:00 in Paris: after the visits they tell, which end at 11:30 there.
const id = "tech", now = Date.parse("2026-11-18T12:00:00Z");
companies.save({ ...makeCharter({ name: "Atelier Froid", mission: "Maintain client sites" }), id, name: "Atelier Froid · Computerized Maintenance Management System", status: "active", roles: { CEO: { companion: "a" } } });
companies.save({ ...makeCharter({ name: "Autre", mission: "Other" }), id: "other", name: "Autre", status: "active", roles: { CEO: { companion: "a" } } });
const acme = ops.saveClient(id, { name: "ACME", email: "contact@acme.example" });
const north = gmao.saveSite(id, { name: "SITE NORD", trigram: "NRD", clientId: acme.id, address: "1 rue des Essais", commune: "Lyon" });
const assign = (order, name) => db.prepare("UPDATE gmao_work_orders SET assignee_human=? WHERE id=?").run(name, order.id);
const mine = gmao.createWorkOrder(id, { siteId: north.id, title: "Fuite groupe froid", description: "Givre sur l’évaporateur." });
const theirs = gmao.createWorkOrder(id, { siteId: north.id, title: "Contrôle annuel" });
const nobody = gmao.createWorkOrder(id, { siteId: north.id, title: "Sans technicien" });
const closed = gmao.createWorkOrder(id, { siteId: north.id, title: "Terminée" });
// Closed, and never this technician's: a report naming it is refused. (One that was theirs when the visit took
// place is kept for the owner instead, review 73-A: field-report-late.js.)
const shut = gmao.createWorkOrder(id, { siteId: north.id, title: "Terminée par un collègue" });
assign(mine, "A. Martin"); assign(theirs, "B. Durand"); assign(closed, "A. Martin"); assign(shut, "B. Durand");
db.prepare("UPDATE gmao_work_orders SET status='completed' WHERE id IN (?,?)").run(closed.id, shut.id);
// These work orders were opened at the start of the month: the visits reported below, dated from the 12th to the
// 18th, come after. (A visit dated before its work order was opened is not filed unread: field-report-checks.js.)
const opened = Date.parse("2026-11-02T08:00:00Z"), backdate = () => db.prepare("UPDATE gmao_work_orders SET reported_at=?, created_at=? WHERE company_id=? AND created_at>?").run(opened, opened, id, opened);
backdate();
const count = (table) => db.prepare(`SELECT count(*) n FROM ${table} WHERE company_id=?`).get(id).n;
const quiet = { outbox: count("gmao_outbox"), actions: count("gmao_actions") };

// Opening field access is a named, confirmed decision for one technician.
assert.throws(() => technicians.createLink(id, { technician: "A. Martin", approvedBy: "Owner" }), /Confirm opening field access/);
assert.throws(() => technicians.createLink(id, { technician: "", confirmed: true, approvedBy: "Owner" }), /Name the technician/);
assert.throws(() => technicians.createLink(id, { technician: "A. Martin", confirmed: true }), /Name who approves/);
const made = technicians.createLink(id, { technician: " a.  martin ", confirmed: true, approvedBy: "Owner", days: 30 }, now);
assert.match(made.url, /\/t\/[A-Za-z0-9_-]{43}\/$/);
// Only the hash of the secret is kept.
assert.equal(JSON.stringify(db.prepare("SELECT * FROM gmao_technician_links").all()).includes(made.token), false);
assert.deepEqual(technicians.technicians(id), ["A. Martin", "B. Durand"]);

const portal = createClientPortal({ log: {} });
// The fixture's phone keeps what a browser keeps: the cookie each link gave it, sent back on that link's path only.
// `device: false` is any other device holding the same address.
const jar = new Map(), linkOf = (url) => /^\/t\/([^/]+)/.exec(url)?.[1] || "";
const call = async (url, { method = "GET", body = null, type = "application/json", at = now, headers = {}, device = true, again = false } = {}) => {
  if (device && jar.has(linkOf(url))) headers = { cookie: jar.get(linkOf(url)), ...headers };
  const res = { headers: null, status: 0, body: null, headersSent: false, writeHead(s, h) { this.status = s; this.headers = h; this.headersSent = true; }, end(b) { this.body = b; } };
  const raw = body == null ? [] : [Buffer.from(typeof body === "string" ? body : JSON.stringify(body))];
  await portal.handle(Object.assign(Readable.from(raw), { method, url, headers: { "content-type": type, ...headers } }), res, at);
  if (device && res.headers?.["Set-Cookie"]) jar.set(linkOf(url), res.headers["Set-Cookie"].split(";")[0]);
  // Like the page: told to come back with the secret it was just given, the phone repeats the request once.
  if (device && res.status === 428 && !again) return call(url, { method, body, type, at, headers: Object.fromEntries(Object.entries(headers).filter(([k]) => k !== "cookie")), device, again: true });
  return res;
};
const base = `/t/${made.token}/`;

// The page is a shell with a script of its own and no record in it; its policy is not the client page's.
const page = await call(base, { headers: { "accept-language": "es" } });
assert.equal(page.status, 200);
assert.match(page.headers["Content-Security-Policy"], /script-src 'self'/);
assert.match(page.headers["Content-Security-Policy"], /connect-src 'self'/);
assert.match(page.body, /<html lang="es">/);
for (const secret of ["Fuite groupe froid", "SITE NORD", "A. Martin", "ACME", made.token]) assert.equal(page.body.includes(secret), false, secret);
const script = await call(`${base}app.js`);
assert.equal(script.status, 200);
assert.match(script.headers["Content-Type"], /javascript/);
assert.equal((await call(`${base}sw.js`)).status, 200);
// The client's page keeps its script-free policy, and a technician's secret opens nothing there.
const client = clientLinks.createLink(id, acme.id, { confirmed: true, approvedBy: "Owner", days: 30 }, now);
assert.equal((await call(`/c/${client.token}/`)).headers["Content-Security-Policy"].includes("script-src"), false);
assert.equal((await call(`/c/${made.token}/`)).status, 404);
assert.equal((await call(`/t/${client.token}/`)).status, 404);

// Scope: the open work orders assigned to this technician, and nothing about money or anyone else's work.
const jobs = JSON.parse((await call(`${base}jobs`)).body);
assert.equal(jobs.technician, "a. martin");
// A technician works for the company, whose name heads the page: not the application's name for
// this kind of team, which took three lines of a phone's header.
assert.equal(jobs.provider, "Atelier Froid");
assert.deepEqual(jobs.jobs.map((j) => j.title), ["Fuite groupe froid"]);
assert.equal(jobs.jobs[0].address, "1 rue des Essais, Lyon");
assert.deepEqual(Object.keys(jobs.jobs[0]).sort(), ["address", "asks", "checklist", "contact", "description", "dueOn", "equipment", "key", "location", "plannedAt", "priority", "reference", "reportsSent", "site", "title", "type"].sort());
assert.doesNotMatch(JSON.stringify(jobs), /Contrôle annuel|Sans technicien|Terminée|quote|price|contract|B\. Durand/i);

// A report from the phone is kept as an original and checked here against what its work order asks: what was done,
// a photo where the maintenance plan asks for one, and the site's signature. This one has all three: it is filed
// at receipt, with nobody reading it. Nothing is sent or planned, and the work order keeps its state.
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]).toString("base64");
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 2)]).toString("base64");
const report = { day: "2026-11-18", start: "09:00", end: "11:30", breakMinutes: 15, workPerformed: "Recherche de fuite, brasure reprise sur la ligne liquide.", checklist: [{ label: "Pressions relevées", done: true }],
  equipment: [{ label: "Groupe froid GF-1", outcome: "operational", finding: "fault", measurements: [{ name: "BP", value: "4,2", unit: "bar" }], nextAction: "Contrôle sous un mois" }],
  parts: [{ name: "Filtre déshydrateur", quantity: "1", reference: "FD-164" }], fluids: [{ refrigerant: "r410a", operation: "added", quantityKg: "1,5", circuit: "C1" }],
  signature: { name: "C. Petit", signed: true }, remarks: "Accès par le quai." };
const entry = (extra = {}) => ({ entryKey: "k".repeat(24), job: mine.id, kind: "field_report", report, photos: [{ data: `data:image/jpeg;base64,${JPG}` }], signatureImage: { data: `data:image/png;base64,${PNG}` }, timezone: "Europe/Paris", recordedAt: now - 3600000, ...extra });
const first = await call(`${base}entry`, { method: "POST", body: entry() });
assert.equal(first.status, 200, first.body);
// The answer says what this device found the report to lack against its work order: nothing.
assert.deepEqual(JSON.parse(first.body), { status: "received", missing: [] });
const waiting = () => intake.list(id).flatMap((s) => s.actions || []);
const sources = () => db.prepare("SELECT id, status, data FROM company_intake_sources WHERE company_id=?").all(id).map((r) => ({ ...r, data: JSON.parse(r.data) }));
assert.equal(sources().length, 1);
assert.equal(sources()[0].status, "completed");
const capture = sources()[0].data.metadata.capture;
assert.deepEqual([capture.checked, capture.photoRequired, capture.missing], [true, false, []]);
// The place comes from the link and the records, never from what the phone said.
assert.equal(capture.technician, "a. martin");
assert.equal(capture.workOrderId, mine.id);
assert.equal(capture.siteId, north.id);
assert.deepEqual(capture.photos.map((p) => p.role), ["photo", "signature"]);
// What was sent with it stays readable from its source: the same bytes, read through this team's source only.
const shown = intake.fieldPhotos(id, { id: sources()[0].id });
assert.deepEqual(shown.map((p) => [p.role, p.mimeType]), [["photo", "image/jpeg"], ["signature", "image/png"]]);
assert.equal(shown[0].url, `data:image/jpeg;base64,${JPG}`);
assert.throws(() => intake.fieldPhotos("other", { id: sources()[0].id }));
// The brief says it was done, named by its work order and its technician; it asks the owner for nothing.
{
  const b = brief(id, { now }), filed = b.sections.done.find((l) => l.code === "field_reports_filed");
  assert.deepEqual([filed.count, filed.refs[0].type, filed.refs[0].workOrderId, filed.refs[0].sourceId, filed.refs[0].technician, filed.refs[0].photos, filed.refs[0].signed, filed.refs[0].missing], [1, "report_filed", mine.id, sources()[0].id, "a. martin", 1, true, []]);
  assert.ok(filed.refs[0].label.includes(mine.title), filed.refs[0].label);
  assert.deepEqual(b.sections.decide.filter((l) => /^field_reports/.test(l.code)), []);
  // Filed without a reading is not filed without a follow-up: the fault it reports still asks the owner for its quote.
  assert.deepEqual(b.sections.decide.filter((l) => l.code === "quotes_to_prepare").map((l) => [l.count, l.refs[0].workOrderId]), [[1, mine.id]]);
  assert.deepEqual(b.sections.unplaced.filter((l) => l.params?.type === "maintenance_document"), []);
  assert.ok(brief(id, { now, clientId: db.prepare("SELECT client_id FROM gmao_sites WHERE id=?").get(north.id).client_id }).sections.done.some((l) => l.code === "field_reports_filed"), "it shows under its client too");
}
const proposals = db.prepare("SELECT * FROM company_intake_actions WHERE company_id=?").all(id);
assert.equal(proposals.length, 1);
assert.deepEqual([proposals[0].status, proposals[0].decision, proposals[0].error], ["applied", intake.COMPLETE_REPORT, null]);
const data = JSON.parse(proposals[0].data);
assert.equal(data.type, "maintenance_document");
assert.equal(data.data.workOrderId, mine.id);
assert.equal(data.data.fluids[0].quantityKg, 1.5);
assert.equal(data.data.fluids[0].refrigerant, "R410A");
assert.equal(data.data.signatures[1].name, "C. Petit");
// Filed is evidence on the dossier: the visit, the part, and the photo and signature as its documents.
const archives = () => casework.snapshot(id, { workOrderId: mine.id }).records.filter((r) => r.kind === "archive");
assert.equal(archives().length, 1);
assert.equal(archives()[0].documents[0].visits[0].segments[0].start, "09:00");
assert.equal(archives()[0].documents[0].parts[0].name, "Filtre déshydrateur");
const documents = () => db.prepare("SELECT category, mime_type FROM gmao_documents WHERE company_id=? AND work_order_id=? ORDER BY filename").all(id, mine.id).map((r) => [r.category, r.mime_type]);
assert.deepEqual(documents(), [["field_photo", "image/jpeg"], ["evidence", "image/png"]]);
assert.deepEqual({ outbox: count("gmao_outbox"), actions: count("gmao_actions") }, quiet);
assert.equal(db.prepare("SELECT status FROM gmao_work_orders WHERE id=?").get(mine.id).status, db.prepare("SELECT status FROM gmao_work_orders WHERE id=?").get(nobody.id).status);
assert.deepEqual(audit.all(id).filter((a) => /^gmao\.fieldEntry\./.test(a.action)).map((a) => [a.action, a.note]), [["gmao.fieldEntry.filed", "Compte rendu de terrain reçu de a. martin ; complet, classé sans lecture."]]);

// Reconciliation: an entry queued without signal and sent again is kept once, and filed once.
assert.deepEqual(JSON.parse((await call(`${base}entry`, { method: "POST", body: entry() })).body), { status: "duplicate", missing: [] });
assert.equal(sources().length, 1);
assert.deepEqual([archives().length, documents().length, db.prepare("SELECT count(*) n FROM company_intake_actions WHERE company_id=?").get(id).n], [1, 2, 1]);
assert.equal(JSON.parse((await call(`${base}jobs`)).body).jobs[0].reportsSent, 1);

// Refusals the phone can act on, each final for that entry.
const refused = async (extra, code, status = 422) => {
  const r = await call(`${base}entry`, { method: "POST", body: entry({ entryKey: `x${Math.random().toString(36).slice(2).padEnd(20, "0")}`, ...extra }) });
  assert.equal(r.status, status, r.body);
  assert.equal(JSON.parse(r.body).code, code);
};
await refused({ job: theirs.id }, "not_assigned");
await refused({ job: shut.id }, "not_assigned");
await refused({ job: nobody.id }, "not_assigned");
await refused({ report: { ...report, workPerformed: "" } }, "invalid");
await refused({ report: { ...report, end: "08:00" } }, "invalid");
await refused({ entryKey: "short" }, "invalid");
await refused({ photos: [{ data: "data:image/svg+xml;base64,PHN2Zz4=" }] }, "photo");
// A file that only claims to be a picture is refused on its first bytes.
await refused({ photos: [{ data: `data:image/png;base64,${Buffer.from("<script>alert(1)</script>").toString("base64")}` }] }, "photo");
await refused({ photos: [{ data: `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(2600000)]).toString("base64")}` }] }, "photo");
assert.equal((await call(`${base}entry`, { method: "POST", body: "{", })).status, 422);
assert.equal((await call(`${base}entry`, { method: "POST", body: entry(), headers: { "content-length": String(13 * 1024 * 1024) } })).status, 413);
// Only JSON sent by the page's own script is read: a form posted from elsewhere is not.
assert.equal((await call(`${base}entry`, { method: "POST", body: "a=1", type: "application/x-www-form-urlencoded" })).status, 404);
assert.equal(sources().length, 1);

// A nameplate photographed on site becomes a capture for the team to read, on the work order's site.
const plate = await call(`${base}entry`, { method: "POST", body: { entryKey: "p".repeat(24), job: mine.id, kind: "nameplate", equipmentType: "Groupe froid", photo: { data: `data:image/jpeg;base64,${JPG}` } } });
assert.equal(plate.status, 200, plate.body);
const plateSource = sources().find((s) => s.data.metadata.capture.kind === "nameplate");
assert.deepEqual(plateSource.data.metadata.capture, { kind: "nameplate", site: "SITE NORD", siteId: north.id, equipmentType: "Groupe froid" });
assert.equal(plateSource.status, "queued");
assert.equal(count("gmao_assets"), 0);
assert.equal(count("gmao_documents"), 2);

// A report the site did not sign lacks its acceptance: it is not filed. It waits for the owner as an exception,
// named with what it lacks, and becomes evidence only when the owner files it.
const unsigned = { ...report, day: "2026-11-17", signature: { name: "", signed: false } };
assert.deepEqual(JSON.parse((await call(`${base}entry`, { method: "POST", body: entry({ entryKey: "u".repeat(24), report: unsigned, signatureImage: undefined }) })).body), { status: "received", missing: ["acceptance"] });
const lacking = sources().find((x) => x.data.metadata.capture.report?.day === "2026-11-17");
assert.deepEqual([lacking.status, lacking.data.metadata.capture.checked, lacking.data.metadata.capture.missing, archives().length], ["review", true, ["acceptance"], 1]);
{
  const b = brief(id, { now }), raised = b.sections.decide.find((l) => l.code === "field_reports_incomplete");
  assert.deepEqual([raised.count, raised.refs[0].type, raised.refs[0].sourceId, raised.refs[0].workOrderId, raised.refs[0].technician, raised.refs[0].photos, raised.refs[0].signed, raised.refs[0].missing], [1, "field_report", lacking.id, mine.id, "a. martin", 1, false, ["acceptance"]]);
  assert.equal(b.sections.decide.some((l) => l.code === "field_reports_to_read"), false);
  assert.equal(b.sections.done.find((l) => l.code === "field_reports_filed").count, 1);
}
assert.ok(audit.all(id).some((a) => a.action === "gmao.fieldEntry.received" && a.note === "Compte rendu de terrain reçu de a. martin ; en attente de votre lecture (manque : acceptance)."));
const held = db.prepare("SELECT * FROM company_intake_actions WHERE company_id=? AND source_id=?").get(id, lacking.id);
assert.deepEqual([held.status, held.decision], ["review", null]);
const done = intake.review(id, { actionId: held.id, revision: held.revision, confirmed: true });
assert.equal(done.actions[0].status, "applied", done.actions[0].error);
assert.deepEqual([archives().length, brief(id, { now }).sections.decide.some((l) => /^field_reports/.test(l.code))], [2, false]);
{
  // What the owner filed is not reported as filed without a reading; a report filed before the period is not
  // reported again; and a client's brief shows no other client's reports.
  const filedLine = (options) => brief(id, { now, ...options }).sections.done.find((l) => l.code === "field_reports_filed");
  assert.equal(filedLine().count, 1);
  assert.equal(filedLine({ since: Date.now() + 60000 }), undefined);
  const beta = ops.saveClient(id, { name: "BETA", email: "contact@beta.example" });
  assert.equal(filedLine({ clientId: beta.id }), undefined);
}
// A photo is owed only where the maintenance plan asks for one. The same signed report with no photo is complete on
// the repair, which has no plan; on a visit from a plan it lacks its photo, and the visit sent with one is filed.
{
  const bare = { ...report, day: "2026-11-15" };
  assert.deepEqual(JSON.parse((await call(`${base}entry`, { method: "POST", body: entry({ entryKey: "y".repeat(24), report: bare, photos: [] }) })).body), { status: "received", missing: [] });
  const plain = sources().find((x) => x.data.metadata.capture.report?.day === "2026-11-15");
  assert.deepEqual([plain.status, plain.data.metadata.capture.photoRequired, plain.data.metadata.capture.missing, archives().length], ["completed", false, [], 3]);
  const plan = gmao.savePlan(id, { name: "Visite annuelle groupe froid", periodicityMonths: 12 });
  assert.ok(JSON.parse(db.prepare("SELECT evidence_requirements FROM gmao_maintenance_plans WHERE id=?").get(plan.id).evidence_requirements).includes("photo"));
  const visit = gmao.createWorkOrder(id, { siteId: north.id, title: "Visite annuelle", type: "preventive", preventiveDueAt: now + 86400000, maintenancePlanId: plan.id });
  backdate();
  assign(visit, "A. Martin");
  const onVisit = () => sources().filter((x) => x.data.metadata.capture.workOrderId === visit.id);
  // The phone cannot wave the photo away: what the plan asks is read from this device's records.
  assert.deepEqual(JSON.parse((await call(`${base}entry`, { method: "POST", body: entry({ entryKey: "v".repeat(24), job: visit.id, report: bare, photos: [], checked: true, photoRequired: false, missing: [] }) })).body), { status: "received", missing: ["photo"] });
  assert.deepEqual([onVisit().length, onVisit()[0].status, onVisit()[0].data.metadata.capture.photoRequired, onVisit()[0].data.metadata.capture.missing], [1, "review", true, ["photo"]]);
  const raised = brief(id, { now }).sections.decide.find((l) => l.code === "field_reports_incomplete");
  assert.deepEqual([raised.count, raised.refs[0].workOrderId, raised.refs[0].signed, raised.refs[0].photos, raised.refs[0].missing], [1, visit.id, true, 0, ["photo"]]);
  assert.equal(casework.snapshot(id, { workOrderId: visit.id }).records.filter((r) => r.kind === "archive").length, 0);
  assert.deepEqual(JSON.parse((await call(`${base}entry`, { method: "POST", body: entry({ entryKey: "w".repeat(24), job: visit.id, report: { ...report, day: "2026-11-14" } }) })).body), { status: "received", missing: [] });
  // Sent again with its photo while the first still waited, undecided: it takes its place (review 72-A; the rules
  // of that are in field-report-resend.js). Nothing is left to decide, and the dossier holds the complete one.
  assert.deepEqual(onVisit().map((x) => x.status).sort(), ["completed", "completed"]);
  assert.deepEqual(onVisit().map((x) => db.prepare("SELECT status, decision FROM company_intake_actions WHERE source_id=?").get(x.id)).map((a) => `${a.status}/${a.decision}`).sort(), [`applied/${intake.COMPLETE_REPORT}`, `dismissed/${intake.REPLACED_REPORT}`]);
  assert.equal(brief(id, { now }).sections.decide.some((l) => /^field_reports/.test(l.code)), false);
  assert.equal(casework.snapshot(id, { workOrderId: visit.id }).records.filter((r) => r.kind === "archive").length, 1);
  // Filing a report leaves the visit open: closing it stays the owner's decision.
  assert.notEqual(db.prepare("SELECT status FROM gmao_work_orders WHERE id=?").get(visit.id).status, "completed");
  // A plan that lists no photo among its evidence owes none: its visit, signed and without a photo, is filed.
  const leak = gmao.savePlan(id, { name: "Contrôle d’étanchéité", periodicityMonths: 12, evidenceRequirements: ["certificate", "service_fait"] });
  const tight = gmao.createWorkOrder(id, { siteId: north.id, title: "Contrôle d’étanchéité", type: "preventive", preventiveDueAt: now + 86400000, maintenancePlanId: leak.id });
  backdate();
  assign(tight, "A. Martin");
  assert.deepEqual(JSON.parse((await call(`${base}entry`, { method: "POST", body: entry({ entryKey: "z".repeat(24), job: tight.id, report: { ...report, day: "2026-11-12" }, photos: [] }) })).body), { status: "received", missing: [] });
  const sealed = sources().find((x) => x.data.metadata.capture.workOrderId === tight.id);
  assert.deepEqual([sealed.status, sealed.data.metadata.capture.photoRequired, sealed.data.metadata.capture.missing], ["completed", false, []]);
  db.prepare("UPDATE gmao_work_orders SET status='cancelled' WHERE id IN (?,?)").run(visit.id, tight.id);
}
// A report stored before this check existed was never checked: it is not filed by code, and waits to be read.
// What a window sends can never claim the check: only this device, on receiving a report, sets it. This one has
// everything a filing needs (an original file, a signed report, its files), so only the missing check holds it.
{
  // (A handler that passes on everything a window sends would pass a third argument too: it changes nothing.)
  const typed = intake.ingest(id, { name: "Compte rendu saisi au bureau", blobId: sources()[0].data.blobId, ext: "txt", chunks: ["Travaux : contrôle général du groupe froid."],
    capture: { kind: "field_report", siteId: north.id, workOrderId: mine.id, technician: "A. Martin", report: { ...report, day: "2026-11-16" }, photos: capture.photos, checked: true, photoRequired: false, missing: [] } },
    { photoRequired: false, fieldCheck: { photoRequired: false } });
  assert.deepEqual([typed.status, typed.metadata.capture.checked, typed.metadata.capture.missing, typed.actions.map((a) => [a.status, a.error])], ["review", false, [], [["review", "A capture from the field waits for your reading."]]]);
  const b = brief(id, { now });
  assert.deepEqual([b.sections.decide.find((l) => l.code === "field_reports_to_read").count, b.sections.decide.some((l) => l.code === "field_reports_incomplete"), archives().length], [1, false, 3]);
  intake.removeSource(id, { id: typed.id, confirmed: true });
}
assert.deepEqual({ outbox: count("gmao_outbox"), actions: count("gmao_actions") }, quiet);

// Reassigning the work order closes it to this link at once.
assign(mine, "B. Durand");
assert.deepEqual(JSON.parse((await call(`${base}jobs`)).body).jobs, []);
await refused({}, "not_assigned");
assign(mine, "A. Martin");

// The hourly limit holds entries back without refusing them: the phone keeps them.
db.prepare("UPDATE gmao_field_entries SET received_at=?").run(now);
const stuff = db.prepare("INSERT INTO gmao_field_entries(id,company_id,link_id,work_order_id,entry_key,kind,received_at) VALUES(?,?,?,?,?,?,?)");
for (let i = 0; i < technicians.MAX_ENTRIES_PER_HOUR; i++) stuff.run(`fill-${i}`, id, made.link.id, mine.id, `fill-key-${String(i).padStart(12, "0")}`, "field_report", now);
const late = await call(`${base}entry`, { method: "POST", body: entry({ entryKey: "l".repeat(24) }) });
assert.equal(late.status, 429);
assert.deepEqual(JSON.parse(late.body), { status: "later" });
assert.equal((await call(`${base}entry`, { method: "POST", body: entry({ entryKey: "l".repeat(24) }), at: now + 3700000 })).status, 200);

// Another team's link opens nothing here; an expired or revoked link is like an unknown one, at once.
assert.equal(technicians.listLinks(id)[0].entries >= 3, true);
assert.equal(technicians.listLinks("other").length, 0);
// A leaked link cannot fill the disk. On a nearly full disk nothing more is taken, before a byte
// of the body is read; the phone keeps the entry, and the owner is told on the link and in the journal.
{
  let free = technicians.MIN_FREE_BYTES - 1;
  const tight = createClientPortal({ log: {}, freeBytes: () => free });
  const send = async (key, at, job = mine) => {
    const res = { status: 0, body: null, headersSent: false, writeHead(s) { this.status = s; this.headersSent = true; }, end(b) { this.body = b; } };
    // Unsigned reports: they wait for the owner, which is what a link can hold only so many of.
    await tight.handle(Object.assign(Readable.from([Buffer.from(JSON.stringify(entry({ entryKey: key, job: job.id, report: unsigned, signatureImage: undefined })))]), { method: "POST", url: `${base}entry`, headers: { "content-type": "application/json", cookie: jar.get(made.token) } }), res, at);
    return res;
  };
  const at = now + 4 * 3700000, before = db.prepare("SELECT count(*) n FROM gmao_field_entries").get().n;
  const full = await send("d".repeat(24), at);
  assert.deepEqual([full.status, JSON.parse(full.body)], [507, { status: "later" }]);
  await send("d".repeat(24), at + 1000);
  assert.equal(db.prepare("SELECT count(*) n FROM gmao_field_entries").get().n, before);
  let listed = technicians.listLinks(id).find((l) => l.id === made.link.id);
  assert.deepEqual([listed.refusedCount, listed.refusedReason, listed.refusedAt], [2, "space", at + 1000]);
  assert.equal(audit.all(id).filter((a) => a.action === "gmao.fieldEntry.refused").length, 1, "the journal is told once a day, not once per retry");
  // With room again, the same entry is taken.
  free = technicians.MIN_FREE_BYTES + 1;
  assert.equal((await send("d".repeat(24), at + 2000)).status, 200);
  // One link holds a bounded amount waiting for review: past it the phone keeps the entry.
  const pendingNow = technicians.pendingCount(made.link.id);
  assert.ok(pendingNow >= 1);
  const source = db.prepare("SELECT source_id FROM gmao_field_entries WHERE entry_key=?").get("d".repeat(24)).source_id;
  const fill = db.prepare("INSERT INTO gmao_field_entries(id,company_id,link_id,work_order_id,entry_key,kind,source_id,received_at) VALUES(?,?,?,?,?,?,?,?)");
  for (let i = pendingNow; i < technicians.MAX_PENDING_PER_LINK; i++) fill.run(`held-${i}`, id, made.link.id, mine.id, `held-key-${String(i).padStart(12, "0")}`, "field_report", source, at - 2 * 3600000);
  // For another work order: a report sent again for the same one would take the waiting one's place, and so
  // would not be one more (review 72-A, field-report-resend.js).
  const elsewhere = gmao.createWorkOrder(id, { siteId: north.id, title: "Bruit ventilation" });
  backdate();
  assign(elsewhere, "A. Martin");
  const held = await send("h".repeat(24), at + 3000, elsewhere);
  assert.deepEqual([held.status, JSON.parse(held.body)], [429, { status: "later" }]);
  listed = technicians.listLinks(id).find((l) => l.id === made.link.id);
  assert.deepEqual([listed.refusedReason, listed.pending], ["pending", technicians.MAX_PENDING_PER_LINK]);
  db.prepare("DELETE FROM gmao_field_entries WHERE id LIKE 'held-%'").run();
  assert.equal((await send("h".repeat(24), at + 4000, elsewhere)).status, 200);
}

// A report with photos sent over a weak connection arrives: the upload may take far longer than
// a page or a form is allowed, as long as bytes keep coming. One that stops sending is dropped.
{
  const free = await new Promise((done) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => done(p)); }); });
  clientLinks.savePortalSettings({ port: free });
  const live = createClientPortal({ log: {}, timeouts: { request: 300, upload: 6000, idle: 1200 } });
  assert.equal((await live.sync()).listening, true);
  const post = (body, { pieces, every, stopAfter = Infinity }) => new Promise((done) => {
    const req = http.request({ host: "127.0.0.1", port: free, method: "POST", path: `${base}entry`, headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body), cookie: jar.get(made.token) } }, (res) => { let text = ""; res.on("data", (c) => { text += c; }); res.on("end", () => done({ status: res.statusCode, body: text })); });
    req.on("error", () => done({ status: 0 }));
    const size = Math.ceil(body.length / pieces); let i = 0;
    const tick = () => { if (i >= stopAfter) return; req.write(body.slice(i * size, (i + 1) * size)); if (++i < pieces) setTimeout(tick, every); else req.end(); };
    tick();
  });
  const slow = await post(JSON.stringify(entry({ entryKey: "s".repeat(24) })), { pieces: 6, every: 250 });
  assert.deepEqual([slow.status, JSON.parse(slow.body).status], [200, "received"], "a slow, complete upload is accepted");
  const stalled = await post(JSON.stringify(entry({ entryKey: "t".repeat(24) })), { pieces: 6, every: 50, stopAfter: 2 });
  assert.equal(stalled.status, 0, "an upload that stops sending is dropped");
  assert.equal(db.prepare("SELECT count(*) n FROM gmao_field_entries WHERE entry_key=?").get("t".repeat(24)).n, 0);
  await live.stop();
}

// Junk traffic never stops a technician: a stranger flooding unknown links cannot hold back a
// ── The machine's documents, from the job ─────────────────────────────────────
// On site, the technician asks about the machine in front of them and gets the lines of the
// documents the office imported for that model, with the page. The file never leaves the office.
{
  const manuals = await import("../../../src/main/db/repos/gmaoManuals.js"), blobStore = await import("../../../src/main/db/blobs.js");
  const unit = gmao.saveAsset(id, { siteId: north.id, equipmentType: "Groupe froid", brand: "Marque A", modelReference: "GF-100", serialNumber: "SN-GF" });
  db.prepare("UPDATE gmao_work_orders SET asset_id=? WHERE id IN (?,?)").run(unit.id, mine.id, theirs.id);
  const blob = blobStore.write(Buffer.from("%PDF-fixture-phone"), "pdf", { mimeType: "application/pdf", source: "gmao_manual", sourceId: id });
  manuals.save(id, { title: "Notice GF-100", blobId: blob.id, ext: "pdf", pageCount: 2, models: ["GF-100"], addedBy: "Owner", pages: [{ page: 1, text: "Notice du groupe froid GF-100, installation et entretien." }, { page: 2, text: "Défaut E4 : protection haute pression. Nettoyer le condenseur et contrôler le ventilateur." }] });
  const later = now + 5 * 3700000, ask = (body, extra = {}) => call(`${base}manuals`, { method: "POST", body, at: later, ...extra });
  const found = await ask({ job: mine.id, q: "protection haute pression" });
  assert.equal(found.status, 200, found.body);
  assert.deepEqual(JSON.parse(found.body).results.map((r) => [r.title, r.page, r.pageCount]), [["Notice GF-100", 2, 2]]);
  assert.match(JSON.parse(found.body).results[0].excerpt, /Nettoyer le condenseur/);
  assert.equal(found.body.includes(blob.id), false, "the file's identifier stays here");
  assert.equal(JSON.parse((await ask({ job: mine.id, q: "courroie de transmission" })).body).reason, "no_match");
  // Only for a job that is this technician's, only from their phone, and never by a form.
  assert.deepEqual(JSON.parse((await ask({ job: theirs.id, q: "haute pression" })).body), { status: "rejected", code: "not_assigned" });
  assert.equal((await ask({ job: mine.id, q: "haute pression" }, { device: false })).status, 404);
  assert.equal((await ask("job=x&q=y", { type: "application/x-www-form-urlencoded" })).status, 404);
  assert.equal((await ask({ job: mine.id, q: "x".repeat(6000) })).status, 413);
  // The app hands the route its own search, the one that also compares meaning.
  let asked = null;
  const smart = createClientPortal({ log: {}, searchManuals: async (companyId, input) => { asked = { companyId, ...input }; return { results: [{ title: "T", page: 7, pageCount: 9, excerpt: "E", blobId: "secret" }] }; } });
  const res = { writeHead(s, h) { this.status = s; this.headers = h; }, end(b) { this.body = b; } };
  await smart.handle(Object.assign(Readable.from([Buffer.from(JSON.stringify({ job: mine.id, q: "why does it trip" }))]), { method: "POST", url: `${base}manuals`, headers: { "content-type": "application/json", cookie: jar.get(made.token) } }), res, later);
  assert.deepEqual([asked, JSON.parse(res.body)], [{ companyId: id, question: "why does it trip", assetId: unit.id, limit: 5 }, { results: [{ title: "T", page: 7, pageCount: 9, excerpt: "E" }], reason: "" }]);
  db.prepare("UPDATE gmao_work_orders SET asset_id=NULL WHERE id IN (?,?)").run(mine.id, theirs.id);
  assert.equal(JSON.parse((await ask({ job: mine.id, q: "haute pression" })).body).reason, "no_document");
}

// ── The link belongs to the first phone that uses it ─────────────────────────
// A forwarded link opens nothing on a second phone, and answers there exactly as an unknown link does.
const view = () => technicians.listLinks(id).find((l) => l.id === made.link.id);
assert.ok(view().boundAt, "the first phone took the link");
const stored = db.prepare("SELECT device_hash FROM gmao_technician_links WHERE id=?").get(made.link.id).device_hash;
assert.match(stored, /^[0-9a-f]{64}$/);
assert.equal(jar.get(made.token).includes(stored), false, "only the hash of the phone's secret is kept");
const unknown = await call(`/t/${"Q".repeat(43)}/jobs`, { device: false });
for (const path of ["", "jobs", "app.js", "sw.js"]) {
  const other = await call(`${base}${path}`, { device: false });
  assert.deepEqual([other.status, other.body, JSON.stringify(other.headers)], [unknown.status, unknown.body, JSON.stringify(unknown.headers)], path);
}
assert.equal((await call(`${base}entry`, { method: "POST", body: entry({ entryKey: "o".repeat(24) }), device: false })).status, 404);
assert.equal((await call(`${base}jobs`, { device: false, headers: { cookie: `bzd=${"W".repeat(43)}` } })).status, 404);
assert.equal(db.prepare("SELECT count(*) n FROM gmao_field_entries WHERE entry_key=?").get("o".repeat(24)).n, 0);
// The owner sees it on the link, and in the journal once a day.
assert.equal(view().otherDeviceCount, 7); // six here, one on the documentation above
assert.equal(audit.all(id).filter((a) => a.action === "gmao.technicianLink.otherDevice").length, 1);
// The technician's own phone is untouched by all of that.
assert.equal((await call(`${base}jobs`)).status, 200);
// A technician who lost their phone is restored by one named decision: the next phone takes the link.
assert.throws(() => technicians.releaseLink(id, made.link.id, {}), /Name who approves/);
assert.throws(() => technicians.releaseLink("other", made.link.id, { releasedBy: "Owner" }), /not found|introuvable/i);
technicians.releaseLink(id, made.link.id, { releasedBy: "Owner" }, now);
assert.deepEqual([view().boundAt, view().otherDeviceCount], [null, 0]);
assert.ok(audit.all(id).some((a) => a.action === "gmao.technicianLink.release" && /Owner/.test(a.note)));
// Looking at the page takes nothing (a messaging app previewing the address must not take the link)…
assert.equal((await call(base, { device: false })).status, 200);
assert.equal(view().boundAt, null);
// …and the old phone, still holding its secret, sends what it had queued and has the link again.
const queued = await call(`${base}entry`, { method: "POST", body: entry({ entryKey: "q".repeat(24) }), at: now + 2 * 3700000 });
assert.deepEqual([queued.status, JSON.parse(queued.body).status], [200, "received"]);
// Its secret is the one it already had: handed back to renew it, never replaced.
assert.equal(queued.headers["Set-Cookie"].split(";")[0], jar.get(made.token));
assert.ok(view().boundAt);
assert.equal((await call(`${base}jobs`, { device: false })).status, 404);
// Released again, a new phone takes it with a secret of its own, and the old phone is then the stranger.
technicians.releaseLink(id, made.link.id, { releasedBy: "Owner" }, now);
const fresh = await call(`${base}jobs`, { device: false });
// The technician opens the link by tapping it in a mail or a message: that navigation comes from
// another site, and a Strict cookie would not travel with it. Their own phone would be refused.
assert.match(fresh.headers["Set-Cookie"], /^bzd=[A-Za-z0-9_-]{43}; Path=\/t\/[A-Za-z0-9_-]{43}\/; Max-Age=\d+; HttpOnly; SameSite=Lax$/);
assert.equal(fresh.headers["X-Link-Phone"], "new", "the page is told to send the secret straight back");
// Being handed a secret takes nothing and shows nothing: the answer carries the secret alone.
assert.deepEqual([fresh.status, fresh.body, view().boundAt], [428, JSON.stringify({ status: "phone" }), null]);
// On a weak signal that answer may never arrive: the phone asks again, as often as it needs, and
// is never locked out by an answer it did not receive.
const again = await call(`${base}jobs`, { device: false });
assert.deepEqual([again.status, view().boundAt, view().otherDeviceCount], [428, null, 0]);
// A device that never returns the secret (a script, a browser that refuses cookies) gets no job,
// files nothing and searches nothing, however often it asks. The owner's rule is "the first phone",
// not "any device until some phone confirms": data only ever goes to the phone that holds the link.
{
  const entriesBefore = db.prepare("SELECT count(*) n FROM gmao_field_entries").get().n, sourcesBefore = db.prepare("SELECT count(*) n FROM company_intake_sources").get().n;
  let read = 0;
  const unread = (body) => Object.assign(Readable.from((function* () { read++; yield Buffer.from(JSON.stringify(body)); })()), {});
  for (let i = 0; i < 3; i++) {
    const list = await call(`${base}jobs`, { device: false });
    assert.deepEqual([list.status, /Fuite|SITE NORD|martin/i.test(String(list.body))], [428, false]);
    assert.equal((await call(`${base}jobs`, { method: "HEAD", device: false })).status, 428);
  }
  const filed = { headers: null, status: 0, body: null, headersSent: false, writeHead(st, h) { this.status = st; this.headers = h; this.headersSent = true; }, end(b) { this.body = b; } };
  await portal.handle(Object.assign(unread(entry({ entryKey: "n".repeat(24) })), { method: "POST", url: `${base}entry`, headers: { "content-type": "application/json" } }), filed, now + 3 * 3700000);
  assert.deepEqual([filed.status, read], [428, 0], "answered before a byte of the report is read");
  const searched = await call(`${base}manuals`, { method: "POST", body: { job: mine.id, q: "protection haute pression" }, device: false, at: now + 3 * 3700000 });
  assert.deepEqual([searched.status, /results|Notice/.test(String(searched.body))], [428, false]);
  assert.equal(db.prepare("SELECT count(*) n FROM gmao_field_entries").get().n, entriesBefore);
  assert.equal(db.prepare("SELECT count(*) n FROM company_intake_sources").get().n, sourcesBefore);
  assert.deepEqual([view().boundAt, view().otherDeviceCount], [null, 0], "and the link still waits for its phone");
}
// Reloading at once, before the browser has kept the secret, is the technician, not an intruder.
assert.deepEqual([(await call(base, { device: false })).status, view().otherDeviceCount], [200, 0]);
// The link is the phone's from the moment it sends its secret back, on any request, the page included.
const mine2 = again.headers["Set-Cookie"].split(";")[0];
assert.equal((await call(base, { device: false, headers: { cookie: mine2 } })).status, 200);
assert.ok(view().boundAt);
// Two phones were each handed a secret; the first to send its own back has the link and is served.
assert.match((await call(`${base}jobs`, { device: false, headers: { cookie: mine2 } })).body, /Fuite groupe froid/);
// The other, coming back with the secret it was given, is answered exactly as an unknown link.
{
  const late = await call(`${base}jobs`, { device: false, headers: { cookie: fresh.headers["Set-Cookie"].split(";")[0] } });
  assert.deepEqual([late.status, late.body, JSON.stringify(late.headers)], [unknown.status, unknown.body, JSON.stringify(unknown.headers)]);
}
// From then on the rule holds: the secret from the lost answer, the old phone, and no secret at all are strangers.
assert.equal((await call(`${base}jobs`, { device: false, headers: { cookie: fresh.headers["Set-Cookie"].split(";")[0] } })).status, 404);
assert.equal((await call(`${base}jobs`)).status, 404);
assert.equal((await call(`${base}jobs`, { device: false })).status, 404);
assert.equal(view().otherDeviceCount, 4);
assert.match((await call(`${base}jobs`, { device: false, headers: { cookie: mine2, "x-forwarded-proto": "https" } })).body, /Fuite groupe froid/);
// Behind the owner's HTTPS tunnel the secret is only ever sent back over HTTPS.
technicians.releaseLink(id, made.link.id, { releasedBy: "Owner" }, now);
assert.match((await call(`${base}jobs`, { device: false, headers: { "x-forwarded-proto": "https" } })).headers["Set-Cookie"], /; Secure$/);
technicians.releaseLink(id, made.link.id, { releasedBy: "Owner" }, now);
assert.equal((await call(`${base}jobs`)).status, 200);

// report from the field. Only the unknown links are slowed.
const flood = now + 5 * 3700000;
for (let i = 0; i < 200; i++) await call(`/t/${"Z".repeat(43)}/entry`, { method: "POST", body: {}, at: flood });
assert.equal((await call(`/t/${"Z".repeat(43)}/`, { at: flood })).status, 429);
assert.equal((await call(`${base}jobs`, { at: flood })).status, 200);
assert.equal((await call(`${base}entry`, { method: "POST", body: entry({ entryKey: "f".repeat(24) }), at: flood })).status, 200);
assert.throws(() => technicians.revokeLink("other", made.link.id, {}), /not found|introuvable/i);
assert.equal((await call(`${base}jobs`, { at: now + 31 * 86400000 })).status, 404);
assert.equal(technicians.activeCount(now), 1);
technicians.revokeLink(id, made.link.id, { revokedBy: "Owner" }, now);
assert.equal(technicians.activeCount(now), 0);
for (const path of ["", "jobs", "app.js", "sw.js"]) assert.equal((await call(`${base}${path}`)).status, 404, path);
assert.equal((await call(`${base}entry`, { method: "POST", body: entry({ entryKey: "r".repeat(24) }) })).status, 404);
assert.ok(audit.all(id).some((a) => a.action === "gmao.technicianLink.revoke"));
console.log("Technician page passed");
