import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as intake from "../../../src/main/db/repos/companyIntake.js";
import * as technicians from "../../../src/main/db/repos/gmaoTechnicianLinks.js";
import * as attestations from "../../../src/main/db/repos/gmaoAttestations.js";
import { brief } from "../../../src/main/db/repos/gmaoBrief.js";
import { makeCharter } from "../../../src/services/company/charter.js";
import { ATTESTATION_WORDS } from "../../../src/shared/maintenanceAttestation.js";
import { instantAt } from "../../../src/shared/proposalDay.js";

// What the receiving device checks on a technician's report beyond its completeness: that it names a work order of
// this team, open and this technician's; that its times can be, against the instants this device knows; and, for a
// maintenance visit on a system of 4 to 70 kW, that the six items its attestation must state come with it. What is
// refused is said to the owner with the reason, because the report is then on a phone and nowhere else.
const { db } = get();
const id = "checks", zone = "America/Martinique", at = (clock) => instantAt(clock, zone);
companies.save({ ...makeCharter({ name: "Atelier Froid", mission: "Maintain client sites" }), id, name: "Atelier Froid · Computerized Maintenance Management System", status: "active", roles: { CEO: { companion: "a" } } });
companies.save({ ...makeCharter({ name: "Autre", mission: "Other" }), id: "other", name: "Autre", status: "active", roles: { CEO: { companion: "a" } } });
gmao.bootstrap(id);
db.prepare("UPDATE gmao_contracts SET timezone=? WHERE company_id=?").run(zone, id);
const now = at("2026-11-18T14:00"), opened = at("2026-11-10T08:00"), DAY_ = 86400000;
const acme = ops.saveClient(id, { name: "ACME" }), beta = ops.saveClient(id, { name: "BETA" });
const north = gmao.saveSite(id, { name: "SITE NORD", trigram: "NRD", clientId: acme.id }), south = gmao.saveSite(id, { name: "SITE SUD", trigram: "SUD", clientId: beta.id });
const pac = gmao.saveAsset(id, { siteId: north.id, assetCode: "NRD-PAC", equipmentType: "Pompe à chaleur", powerKw: 12 });
const big = gmao.saveAsset(id, { siteId: north.id, assetCode: "NRD-CTA", equipmentType: "Centrale", powerKw: 90 });
const blind = gmao.saveAsset(id, { siteId: south.id, assetCode: "SUD-CLIM", equipmentType: "Climatiseur" });
const order = (site, asset, title, type = "preventive", who = "A. Martin") => {
  const o = gmao.createWorkOrder(id, { siteId: site.id, ...(asset ? { assetId: asset.id } : {}), title, type, ...(type === "preventive" ? { preventiveDueAt: opened + 30 * DAY_ } : {}) });
  db.prepare("UPDATE gmao_work_orders SET assignee_human=?, reported_at=?, created_at=? WHERE id=?").run(who, opened, opened, o.id);
  return o;
};
const maint = order(north, pac, "Entretien PAC"), repair = order(north, pac, "Dépannage PAC", "corrective"), bigMaint = order(north, big, "Entretien centrale");
const blindMaint = order(south, blind, "Entretien climatiseur"), moved = order(south, null, "Fuite local technique", "corrective"), unsigned = order(north, null, "Bruit ventilation", "corrective");
// Closed since, and a colleague's from the start: never this technician's.
const shut = order(north, null, "Purge du circuit", "corrective", "B. Durand");
const foreign = gmao.createWorkOrder("other", { siteId: gmao.saveSite("other", { name: "AILLEURS", trigram: "AIL" }).id, title: "Chez un autre" });
const num = (o) => db.prepare("SELECT work_order_number n FROM gmao_work_orders WHERE id=?").get(o.id).n;
const count = (table, team = id) => db.prepare(`SELECT count(*) n FROM ${table} WHERE company_id=?`).get(team).n;
const quiet = { outbox: count("gmao_outbox"), actions: count("gmao_actions") };

const made = technicians.createLink(id, { technician: "A. Martin", confirmed: true, approvedBy: "Owner", days: 30 }, now), link = technicians.resolve(made.token, now);

// ── The phone is told which job asks the six items: a maintenance visit on a system of 4 to 70 kW, and no other. ─
const jobs = Object.fromEntries(technicians.jobs(link, now).jobs.map((j) => [j.title, j.annex === true]));
assert.deepEqual(jobs, { "Entretien PAC": true, "Dépannage PAC": false, "Entretien centrale": false, "Entretien climatiseur": false, "Fuite local technique": false, "Bruit ventilation": false });

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]).toString("base64");
const report = { day: "2026-11-18", start: "09:00", end: "11:30", workPerformed: "Entretien complet de la pompe à chaleur.", signature: { name: "C. Petit", signed: true } };
const annex = { checks: "Filtres, échangeurs, raccords", instruments: "Manomètre Testo 549, réf. 0560 0550", measures: "BP 7,2 bar · HP 24 bar", faults: "", actions: "Nettoyage de l’évaporateur", advice: "" };
let n = 0;
const entry = (job, over = {}, extra = {}) => ({ entryKey: `key${String(++n).padStart(3, "0")}`.padEnd(24, "x"), job: job?.id ?? job, kind: "field_report", report: { ...report, ...over }, signatureImage: { data: `data:image/png;base64,${PNG}` }, timezone: zone, recordedAt: now, ...extra });
const send = (input, when = now) => { try { return technicians.submit(link, input, when).status; } catch (e) { return e.code || `threw: ${e.message}`; } };
const waiting = () => intake.fieldReportsWaiting(id).map((f) => [f.workOrderId, f.missing, f.end, f.openedOn]);
const filed = () => intake.fieldReportsFiled(id, 0).map((f) => f.workOrderId);
const lines = (b, section) => Object.fromEntries(b.sections[section].map((l) => [l.code, l]));

// ── In order and complete: filed with nobody reading it, the annex kept with it. ─────────────────────────────────
assert.equal(send(entry(maint, { annex })), "received");
assert.deepEqual([filed(), waiting()], [[maint.id], []]);
assert.deepEqual(attestations.reportAnnex(id, maint.id), annex);
assert.equal(attestations.reportAnnex("other", maint.id), null, "another team reads nothing of it");
assert.equal(attestations.reportAnnex(id, repair.id), null);

// ── Times that cannot be: the report is kept, and waits for the owner with what is wrong. ───────────────────────
// Dated tomorrow: it would end after the device received it.
assert.equal(send(entry(repair, { day: "2026-11-19", annex: { checks: "Écrit, mais pas classé" } })), "received");
// What a report says is the dossier's only once it is filed: one that waits fills no attestation.
assert.equal(attestations.reportAnnex(id, repair.id), null);
// Dated the day before its work order was opened.
assert.equal(send(entry(bigMaint, { day: "2026-11-09" })), "received");
// The afternoon typed for the morning, and no signature drawn: both are said, what it lacks first.
assert.equal(send(entry(unsigned, { start: "15:00", end: "17:30", signature: { name: "", signed: false } }, { signatureImage: undefined })), "received");
// Written on the way out, the departure a quarter of an hour ahead: in order.
assert.equal(send(entry(blindMaint, { start: "13:00", end: "14:15" })), "received");
assert.deepEqual(filed(), [maint.id, blindMaint.id]);
assert.deepEqual(waiting(), [[repair.id, ["visit_ahead"], "11:30", "2026-11-10"], [bigMaint.id, ["visit_early"], "11:30", "2026-11-10"], [unsigned.id, ["acceptance", "visit_ahead"], "17:30", "2026-11-10"]]);
let b = brief(id, { now, since: 0 });
assert.deepEqual(lines(b, "decide").field_reports_times.refs.map((r) => [r.workOrderId, r.missing, r.day, r.end, r.openedOn]),
  [[repair.id, ["visit_ahead"], "2026-11-19", "11:30", "2026-11-10"], [bigMaint.id, ["visit_early"], "2026-11-09", "11:30", "2026-11-10"]]);
assert.deepEqual(lines(b, "decide").field_reports_incomplete.refs.map((r) => [r.workOrderId, r.missing]), [[unsigned.id, ["acceptance", "visit_ahead"]]]);
assert.deepEqual([lines(b, "done").field_reports_filed.count, "field_entries_refused" in lines(b, "arrived")], [2, false]);

// ── The work order named must be this team's, open, and this technician's. The phone is told only that it is not
//    theirs; the owner is told which and why. ────────────────────────────────────────────────────────────────────
db.prepare("UPDATE gmao_work_orders SET assignee_human='B. Durand' WHERE id=?").run(moved.id);
db.prepare("UPDATE gmao_work_orders SET status='completed', completed_at=? WHERE id IN (?,?)").run(now, maint.id, shut.id);
const late = entry(moved);
// The order closed since was this technician's when the visit took place: its report is not lost, it is kept for
// the owner's reading with that reason and never filed by code (review 73-A, field-report-late.js). The one a
// colleague held from the start is refused, like the one given to a colleague with no trace of who held it before.
assert.deepEqual([send(late), send(late), send(entry(maint)), send(entry(shut)), send(entry("no-such-order")), send(entry(foreign))], ["not_assigned", "not_assigned", "received", "not_assigned", "not_assigned", "not_assigned"]);
assert.deepEqual(lines(brief(id, { now, since: 0 }), "decide").field_reports_late.refs.map((r) => [r.workOrderId, r.late]), [[maint.id, { reason: "closed", to: "" }]]);
assert.deepEqual(filed(), [maint.id, blindMaint.id]);
// A report that cannot be read, and a photo that is no photo, on a work order that is theirs.
assert.deepEqual([send(entry(repair, { end: "08:00" })), send(entry(repair, {}, { photos: [{ data: "data:image/svg+xml;base64,PHN2Zz4=" }] }))], ["invalid", "photo"]);
const said = () => technicians.refusals(id, 0).map((r) => [r.reason, r.technician, r.workOrderId, r.workOrder, r.assignee]);
assert.deepEqual(said(), [
  ["reassigned", "A. Martin", moved.id, `${num(moved)} · Fuite local technique`, "B. Durand"],
  ["closed", "A. Martin", shut.id, `${num(shut)} · Purge du circuit`, "B. Durand"],
  // Neither names a work order of this team: nothing of another team's is kept or shown.
  ["unknown_order", "A. Martin", null, "", ""], ["unknown_order", "A. Martin", null, "", ""],
  ["invalid", "A. Martin", repair.id, `${num(repair)} · Dépannage PAC`, "A. Martin"],
  ["photo", "A. Martin", repair.id, `${num(repair)} · Dépannage PAC`, "A. Martin"],
]);
// Sent twice, noted once; each refusal is in the journal, and nothing the technician typed is kept.
assert.deepEqual([count("gmao_field_refusals"), db.prepare("SELECT count(*) n FROM audit_entries WHERE company_id=? AND action='gmao.fieldEntry.rejected'").get(id).n], [6, 6]);
assert.equal(JSON.stringify(db.prepare("SELECT * FROM gmao_field_refusals").all()).includes("Entretien complet"), false);
assert.deepEqual([technicians.refusals("other", 0), count("gmao_field_refusals", "other")], [[], 0]);
b = brief(id, { now, since: 0 });
assert.deepEqual(lines(b, "arrived").field_entries_refused.refs.map((r) => [r.type, r.reason, r.workOrderId, r.label, r.technician, r.assignee]), [
  ["field_refusal", "reassigned", moved.id, `${num(moved)} · Fuite local technique`, "A. Martin", "B. Durand"],
  ["field_refusal", "closed", shut.id, `${num(shut)} · Purge du circuit`, "A. Martin", "B. Durand"],
  ["field_refusal", "unknown_order", null, "A. Martin", "A. Martin", ""], ["field_refusal", "unknown_order", null, "A. Martin", "A. Martin", ""],
  ["field_refusal", "invalid", repair.id, `${num(repair)} · Dépannage PAC`, "A. Martin", "A. Martin"],
  ["field_refusal", "photo", repair.id, `${num(repair)} · Dépannage PAC`, "A. Martin", "A. Martin"],
]);
// Under a client's filter: its own sites' work orders only, and none that names no work order.
assert.deepEqual(lines(brief(id, { now, since: 0, clientId: beta.id }), "arrived").field_entries_refused.refs.map((r) => r.reason), ["reassigned"]);
// Refused before the owner's last look: no longer said.
assert.equal("field_entries_refused" in lines(brief(id, { now: now + 3600000, since: now + 1 }), "arrived"), false);

// ── Given back to the technician, the same entry goes again from the phone and is taken: no longer a refusal. ───
db.prepare("UPDATE gmao_work_orders SET assignee_human='A. Martin' WHERE id=?").run(moved.id);
assert.deepEqual([send(late, now + 60000), send(late, now + 120000)], ["received", "duplicate"]);
assert.deepEqual([said().map((r) => r[0]), filed().includes(moved.id)], [["closed", "unknown_order", "unknown_order", "invalid", "photo"], true]);

// ── A phone that keeps sending cannot fill the table: a link keeps its latest refusals only. ────────────────────
for (let i = 0; i < technicians.MAX_REFUSALS_PER_LINK + 5; i++) send(entry("no-such-order"), now + 200000 + i);
assert.equal(count("gmao_field_refusals"), technicians.MAX_REFUSALS_PER_LINK);

// ── The attestation of that maintenance prints the six items as written, blank where the technician left it. ────
const words = Object.fromEntries(ATTESTATION_WORDS.map((key) => [key, `[${key}]`]));
const page = attestations.page(id, { assetId: pac.id, operator: { name: "Atelier Froid", address: "1 rue des Essais", siret: "12345678901234" }, words, lang: "fr", preparedBy: "Owner", now: now + DAY_ });
const boxes = [...page.html.matchAll(/<div class="box"><b>\[(\w+)\]<\/b>(?:<p>([^<]*)<\/p>)?<\/div>/g)].map((m) => [m[1], m[2] ?? null]);
assert.deepEqual(boxes, [["checks", annex.checks], ["instruments", annex.instruments], ["measures", annex.measures], ["faults", null], ["actions", "Nettoyage de l’évaporateur"], ["advice", null]]);
// Before printing, the list says how much of that the technician wrote: four of the six here. The owner then knows
// two are left to write by hand. A maintenance whose report holds none says none, and another team's reads nothing.
const listedRows = attestations.listed(id, { now: now + DAY_ }).rows;
assert.deepEqual(listedRows.filter((r) => r.last).map((r) => [r.assetId, r.last.workOrderId, r.last.itemsHeld]), [[pac.id, maint.id, 4]]);
assert.deepEqual(attestations.standing(id, { now: now + DAY_ }).rows.map((r) => r.last?.itemsHeld), listedRows.map(() => undefined), "the brief's reading carries none of it");
assert.throws(() => attestations.listed("missing"), /Team not found/);

// Nothing was sent, scheduled or prepared for anyone by any of this.
assert.deepEqual({ outbox: count("gmao_outbox"), actions: count("gmao_actions") }, quiet);
console.log("Field report checks passed");
