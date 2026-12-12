import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as intake from "../../../src/main/db/repos/companyIntake.js";
import * as audit from "../../../src/main/db/repos/audit.js";
import * as technicians from "../../../src/main/db/repos/gmaoTechnicianLinks.js";
import { brief } from "../../../src/main/db/repos/gmaoBrief.js";
import { makeCharter } from "../../../src/services/company/charter.js";
import { instantAt } from "../../../src/shared/proposalDay.js";

// Review 73-A. A report must not be lost because the office moved before the network did. A technician does the
// visit with no signal; meanwhile the office closes the work order, or gives it to a colleague. Refusing the report
// then leaves the only account of a visit that took place on a phone. So when the order's journal says the
// technician held it when the visit took place, the report is taken and kept for the owner's reading, with what
// happened meanwhile; it is never filed by code and changes nothing on the order. A technician who never held the
// order, another team's order, an unreadable entry and a bad photo are refused as before.
const { db } = get();
const id = "late", zone = "Europe/Paris", at = (clock) => instantAt(clock, zone), MIN = 60000, HOUR = 60 * MIN;
const team = (company, name) => {
  companies.save({ ...makeCharter({ name, mission: "Maintain client sites" }), id: company, name: `${name} · Computerized Maintenance Management System`, status: "active", roles: { CEO: { companion: "a" } } });
  gmao.bootstrap(company);
  db.prepare("UPDATE gmao_contracts SET timezone=? WHERE company_id=?").run(zone, company);
  return gmao.saveSite(company, { name: "SITE NORD", trigram: "NRD", clientId: ops.saveClient(company, { name: "ACME" }).id });
};
const north = team(id, "Atelier Froid"), elsewhere = team("other", "Autre Atelier");
const opened = at("2026-11-10T08:00"), visitEnd = at("2026-11-18T11:30"), now = at("2026-11-18T17:00");
// Each order is opened through the product, which writes the journal a late report is judged on. The entries are
// then dated as a real week would date them: opened on the 10th, changed on the 18th after the visit.
const dated = (order, eventType, when) => db.prepare("UPDATE gmao_work_order_events SET happened_at=? WHERE work_order_id=? AND event_type=?").run(when, order.id, eventType);
const order = (title, who, company = id, site = north) => {
  const o = gmao.createWorkOrder(company, { siteId: site.id, title, type: "corrective", ...(who ? { assigneeHuman: who } : {}) });
  db.prepare("UPDATE gmao_work_orders SET reported_at=?, created_at=? WHERE id=?").run(opened, opened, o.id);
  dated(o, "created", opened);
  return o;
};
const linkOf = (technician, company = id) => technicians.resolve(technicians.createLink(company, { technician, confirmed: true, approvedBy: "Owner", days: 30 }, now).token, now);
const martin = linkOf("A. Martin"), roux = linkOf("C. Roux");

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]).toString("base64");
const report = { day: "2026-11-18", start: "09:00", end: "11:30", workPerformed: "Remplacement du joint, essai en charge.", signature: { name: "C. Petit", signed: true } };
let n = 0;
const entry = (job, over = {}, extra = {}) => ({ entryKey: `late${String(++n).padStart(3, "0")}`.padEnd(24, "x"), job: job.id, kind: "field_report", report: { ...report, ...over }, signatureImage: { data: `data:image/png;base64,${PNG}` }, timezone: zone, recordedAt: visitEnd, ...extra });
const answer = (link, input, when = now) => { try { return technicians.submit(link, input, when); } catch (e) { return { refused: e.code || `threw: ${e.message}` }; } };
const sourceOf = (input) => db.prepare("SELECT source_id FROM gmao_field_entries WHERE company_id=? AND entry_key=?").get(id, input.entryKey)?.source_id;
const proposals = (input) => db.prepare("SELECT status, decision FROM company_intake_actions WHERE source_id=? ORDER BY ordinal").all(sourceOf(input)).map((a) => [a.status, a.decision]);
const lateOf = (input) => intake.fieldReportsWaiting(id).find((f) => f.sourceId === sourceOf(input))?.late ?? "not waiting";
const refusals = () => technicians.refusals(id, 0).map((r) => [r.workOrderId, r.reason, r.technician]);
const line = (code) => (brief(id, { now: now + HOUR, since: 0 }).sections.decide.find((l) => l.code === code)?.refs || []).map((r) => [r.workOrderId, r.late, r.missing]);
// What a report must leave alone on its order: the row as it is, and its journal.
const frozen = (o) => JSON.stringify([db.prepare("SELECT * FROM gmao_work_orders WHERE id=?").get(o.id), db.prepare("SELECT id FROM gmao_work_order_events WHERE work_order_id=? ORDER BY happened_at, rowid").all(o.id)]);
const count = (table) => db.prepare(`SELECT count(*) n FROM ${table} WHERE company_id=?`).get(id).n;
const quiet = () => ({ outbox: count("gmao_outbox"), actions: count("gmao_actions") });

// ── On time, for comparison: the order is open and the technician's. Signed, it lacks nothing and is filed. ────
const usual = order("Bruit ventilation", "A. Martin");
const onTime = entry(usual);
assert.deepEqual([answer(martin, onTime), proposals(onTime)], [{ status: "received", missing: [] }, [["applied", intake.COMPLETE_REPORT]]]);

// ── Closed while the technician was offline. ───────────────────────────────────────────────────────────────────
const leak = order("Fuite groupe froid", "A. Martin");
// The office cancels it at 14:00, after the visit of the morning and before the phone finds a signal.
gmao.transitionWorkOrder(id, leak.id, "cancelled", { notes: "Annulée par le client au téléphone", actorName: "Owner", notifyCustomer: false });
dated(leak, "status_changed", at("2026-11-18T14:00"));
assert.equal(technicians.jobs(martin, now).jobs.some((j) => j.key === leak.id), false);
let still = frozen(leak), calm = quiet();
const afterClose = entry(leak);
// The phone is answered as for any report: received, and what it lacks. It is told nothing about the order.
assert.deepEqual(answer(martin, afterClose), { status: "received", missing: [] });
// Complete, and yet not filed: the office decided something about this order, and code does not decide over it.
assert.deepEqual([proposals(afterClose), lateOf(afterClose)], [[["review", null]], { reason: "closed", to: "" }]);
assert.deepEqual([frozen(leak) === still, quiet(), refusals()], [true, calm, []]);
assert.deepEqual([line("field_reports_late"), line("field_reports_to_read"), line("field_reports_incomplete")], [[[leak.id, { reason: "closed", to: "" }, []]], [], []]);
const receipt = audit.all(id).find((a) => a.action === "gmao.fieldEntry.received");
assert.match(receipt.note, /^Compte rendu de terrain reçu de A\. Martin ; arrivé après la clôture de son intervention, en attente de votre lecture\.$/);
assert.equal((typeof receipt.extra === "string" ? JSON.parse(receipt.extra) : receipt.extra).late, "closed");
// Sent again by a phone that never heard the answer: the same report, once.
assert.deepEqual([answer(martin, afterClose, now + MIN), intake.fieldReportsWaiting(id).length], [{ status: "duplicate", missing: [] }, 1]);

// The owner reads it and files it: the account of the visit joins the dossier of that order, which stays as the
// office left it (cancelled, nothing sent, nothing planned).
const row = db.prepare("SELECT id, revision FROM company_intake_actions WHERE source_id=?").get(sourceOf(afterClose));
intake.review(id, { actionId: row.id, revision: row.revision, confirmed: true });
assert.deepEqual([proposals(afterClose), line("field_reports_late")], [[["applied", "owner_unchanged"]], []]);
assert.deepEqual([db.prepare("SELECT status, assignee_human FROM gmao_work_orders WHERE id=?").get(leak.id), quiet()], [{ status: "cancelled", assignee_human: "A. Martin" }, calm]);
assert.equal(db.prepare("SELECT count(*) n FROM gmao_documents WHERE company_id=? AND work_order_id=? AND category='evidence'").get(id, leak.id).n, 1);

// ── Given to someone else while the technician was offline. ────────────────────────────────────────────────────
const valve = order("Vanne bloquée", "A. Martin");
gmao.updateWorkOrder(id, valve.id, { assigneeHuman: "B. Durand", actorName: "Owner", note: "Réattribuée : A. Martin injoignable" });
dated(valve, "scheduled", at("2026-11-18T14:00"));
dated(valve, "updated", at("2026-11-18T14:00"));
still = frozen(valve); calm = quiet();
// Unsigned: it is kept for the same reason, and what it lacks is said as for any report.
const afterMove = entry(valve, { signature: { name: "", signed: false } }, { signatureImage: undefined });
assert.deepEqual(answer(martin, afterMove), { status: "received", missing: ["acceptance"] });
assert.deepEqual([proposals(afterMove), lateOf(afterMove)], [[["review", null]], { reason: "reassigned", to: "B. Durand" }]);
assert.deepEqual([frozen(valve) === still, quiet(), refusals()], [true, calm, []]);
// It is on the late line only, with what it lacks: not a second time among the incomplete reports.
assert.deepEqual([line("field_reports_late"), line("field_reports_incomplete"), line("field_reports_to_read")], [[[valve.id, { reason: "reassigned", to: "B. Durand" }, ["acceptance"]]], [], []]);
assert.match(audit.all(id).find((a) => a.action === "gmao.fieldEntry.received").note, /arrivé après la réattribution de son intervention à B\. Durand, en attente de votre lecture \(manque : acceptance\)\.$/);
// The order is B. Durand's now: their own report on it is an ordinary one.
const durand = linkOf("B. Durand");
assert.equal(technicians.jobs(durand, now).jobs.some((j) => j.key === valve.id), true);
// A visit A. Martin dates after the order left them is not theirs to report: refused, as before.
const tooLate = entry(valve, { day: "2026-11-18", start: "15:00", end: "16:00" });
assert.deepEqual([answer(martin, tooLate), sourceOf(tooLate)], [{ refused: "not_assigned" }, undefined]);
assert.deepEqual(refusals(), [[valve.id, "reassigned", "A. Martin"]]);

// Taken from its technician and given to nobody: kept the same way, and no name is said.
const fan = order("Ventilateur en défaut", "A. Martin");
gmao.updateWorkOrder(id, fan.id, { assigneeHuman: null, actorName: "Owner", note: "À réattribuer" });
dated(fan, "scheduled", at("2026-11-18T14:00"));
dated(fan, "updated", at("2026-11-18T14:00"));
const afterTaken = entry(fan);
assert.deepEqual([answer(martin, afterTaken), lateOf(afterTaken)], [{ status: "received", missing: [] }, { reason: "reassigned", to: "" }]);
// Given to a colleague by a change of state rather than of slot: that entry says who held it until then as well.
const relay = order("Sonde défectueuse", "A. Martin");
gmao.transitionWorkOrder(id, relay.id, "triaged", { actorName: "Owner", notifyCustomer: false });
gmao.transitionWorkOrder(id, relay.id, "assigned", { assigneeHuman: "B. Durand", actorName: "Owner", notifyCustomer: false });
db.prepare("UPDATE gmao_work_order_events SET happened_at=? WHERE work_order_id=? AND event_type='status_changed'").run(at("2026-11-18T14:00"), relay.id);
const afterRelay = entry(relay);
assert.deepEqual([answer(martin, afterRelay), lateOf(afterRelay)], [{ status: "received", missing: [] }, { reason: "reassigned", to: "B. Durand" }]);
// From then on the journal says nobody holds it: a visit dated after that is not this technician's.
assert.deepEqual(answer(martin, entry(fan, { start: "15:00", end: "16:00" })), { refused: "not_assigned" });
// The slot moved before it was given to a colleague: the entry for the slot names its technician, and says who
// held the order until then, so the morning's visit is still theirs.
const duct = order("Gaine percée", "A. Martin");
gmao.updateWorkOrder(id, duct.id, { scheduledAt: at("2026-11-19T09:00"), actorName: "Owner", note: "Reportée au lendemain" });
dated(duct, "scheduled", at("2026-11-18T13:00"));
dated(duct, "updated", at("2026-11-18T13:00"));
gmao.updateWorkOrder(id, duct.id, { assigneeHuman: "B. Durand", actorName: "Owner" });
db.prepare("UPDATE gmao_work_order_events SET happened_at=? WHERE work_order_id=? AND event_type='scheduled' AND json_extract(evidence,'$.assigneeHuman')='B. Durand'").run(at("2026-11-18T14:00"), duct.id);
const afterSlot = entry(duct);
assert.deepEqual([answer(martin, afterSlot), lateOf(afterSlot)], [{ status: "received", missing: [] }, { reason: "reassigned", to: "B. Durand" }]);

// An order given to someone else before this rule existed (an existing database): its journal names the colleague
// and does not say who held it until then. Nobody is proven to have held it during the visit, so the report is
// refused as it was before, and the owner is told, with the way to get it in (give the order back, send again).
const old = order("Thermostat déréglé", "A. Martin");
gmao.updateWorkOrder(id, old.id, { assigneeHuman: "B. Durand", actorName: "Owner" });
db.prepare("UPDATE gmao_work_order_events SET evidence=json_remove(evidence,'$.previousAssigneeHuman'), happened_at=? WHERE work_order_id=? AND event_type='scheduled'").run(at("2026-11-18T14:00"), old.id);
assert.deepEqual([answer(martin, entry(old)), refusals().at(-1)], [{ refused: "not_assigned" }, [old.id, "reassigned", "A. Martin"]]);

// ── Never assigned: a technician with a link of their own, and an order that was never theirs. ─────────────────
const before = refusals().length, waiting = intake.fieldReportsWaiting(id).length;
// Open and someone else's, closed and someone else's, and one the journal says B. Durand held from the start.
const theirs = order("Compresseur bruyant", "B. Durand"), done = order("Filtre colmaté", "B. Durand");
gmao.transitionWorkOrder(id, done.id, "cancelled", { notes: "Doublon", actorName: "Owner", notifyCustomer: false });
dated(done, "status_changed", at("2026-11-18T14:00"));
for (const [o, reason] of [[theirs, "reassigned"], [done, "closed"], [valve, "reassigned"], [leak, "closed"]]) {
  const sent = entry(o);
  assert.deepEqual([answer(roux, sent), sourceOf(sent)], [{ refused: "not_assigned" }, undefined], o.title);
  assert.deepEqual(refusals().at(-1), [o.id, reason, "C. Roux"]);
}
// Another team's order is not known to this one at all, closed or not, whoever asks.
const foreign = order("Fuite", "A. Martin", "other", elsewhere);
gmao.transitionWorkOrder("other", foreign.id, "cancelled", { notes: "Annulée", actorName: "Owner", notifyCustomer: false });
assert.deepEqual([answer(martin, entry(foreign)), refusals().at(-1)], [{ refused: "not_assigned" }, [null, "unknown_order", "A. Martin"]]);
assert.equal(db.prepare("SELECT count(*) n FROM company_intake_sources WHERE company_id='other'").get().n, 0);

// ── Still refused on an order that moved: what cannot be read, a bad photo, and what is not the account of a visit. ─
const pump = order("Pompe en défaut", "A. Martin");
gmao.transitionWorkOrder(id, pump.id, "cancelled", { notes: "Annulée", actorName: "Owner", notifyCustomer: false });
dated(pump, "status_changed", at("2026-11-18T14:00"));
assert.deepEqual(answer(martin, entry(pump, { workPerformed: "" })), { refused: "not_assigned" });
assert.deepEqual(answer(martin, entry(pump, { start: "soon" })), { refused: "not_assigned" });
assert.deepEqual([answer(martin, entry(pump, {}, { photos: [{ data: "data:image/png;base64,AAAA" }] })), refusals().at(-1)], [{ refused: "photo" }, [pump.id, "photo", "A. Martin"]]);
assert.deepEqual(answer(martin, { entryKey: "plate".padEnd(24, "x"), job: pump.id, kind: "nameplate", equipmentType: "Pompe", photo: { data: `data:image/png;base64,${PNG}` } }), { refused: "not_assigned" });
// A nameplate dressed as the account of a visit is still a nameplate.
assert.deepEqual(answer(martin, { ...entry(pump), kind: "nameplate", equipmentType: "Pompe", photo: { data: `data:image/png;base64,${PNG}` } }), { refused: "not_assigned" });
// A visit dated before the order existed was not made while holding it.
assert.deepEqual(answer(martin, entry(pump, { day: "2026-11-02" })), { refused: "not_assigned" });
assert.deepEqual([refusals().length - before, intake.fieldReportsWaiting(id).length - waiting], [11, 0]);

// ── What the phone says about itself is not read: only the receiving device says a report arrived late. ────────
const claimed = entry(usual, {}, { late: { reason: "closed" } });
assert.deepEqual([answer(martin, claimed, now + 2 * MIN), proposals(claimed)], [{ status: "received", missing: [] }, [["applied", intake.COMPLETE_REPORT]]]);
const direct = intake.ingest(id, { name: "Note", chunks: ["Compte rendu saisi au bureau pour SITE NORD."], capture: { kind: "field_report", site: "SITE NORD", siteId: north.id, workOrderId: usual.id, technician: "A. Martin", report, photos: [], late: { reason: "closed" } } });
assert.deepEqual([direct.metadata.capture.kind, direct.metadata.capture.late], ["field_report", undefined]);

// Every late report waits, each on its own order; none was filed by code.
assert.deepEqual(line("field_reports_late").map((r) => r[0]).sort(), [valve.id, fan.id, relay.id, duct.id].sort());
console.log("Field report late passed");
