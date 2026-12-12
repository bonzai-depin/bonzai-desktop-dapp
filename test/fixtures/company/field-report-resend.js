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

// Review 72-A. A technician must learn what a report lacks before leaving the site, where there is often no signal,
// and be able to complete it without the office reading the same visit twice. So the device tells the phone what
// each work order's plan asks, answers a report with what it found lacking (keys only, for that link's own report),
// and lets a report sent again for the same work order take the place of the one that still waits, undecided. Once
// the owner decided a report, or code filed it, a later send is one more report: nothing decided is ever replaced.
const { db } = get();
const id = "resend", zone = "Europe/Paris", at = (clock) => instantAt(clock, zone);
companies.save({ ...makeCharter({ name: "Atelier Froid", mission: "Maintain client sites" }), id, name: "Atelier Froid · Computerized Maintenance Management System", status: "active", roles: { CEO: { companion: "a" } } });
gmao.bootstrap(id);
db.prepare("UPDATE gmao_contracts SET timezone=? WHERE company_id=?").run(zone, id);
const now = at("2026-11-18T14:00"), opened = at("2026-11-10T08:00"), MIN = 60000;
const acme = ops.saveClient(id, { name: "ACME" }), north = gmao.saveSite(id, { name: "SITE NORD", trigram: "NRD", clientId: acme.id });
// The yearly visit comes from a maintenance plan, which asks for a photo; a repair has no plan.
const plan = gmao.savePlan(id, { name: "Visite annuelle groupe froid", periodicityMonths: 12 });
const order = (title, who = "A. Martin", planned = false) => {
  const o = gmao.createWorkOrder(id, { siteId: north.id, title, type: planned ? "preventive" : "corrective", ...(planned ? { preventiveDueAt: opened + 30 * 86400000, maintenancePlanId: plan.id } : {}) });
  db.prepare("UPDATE gmao_work_orders SET assignee_human=?, reported_at=?, created_at=? WHERE id=?").run(who, opened, opened, o.id);
  return o;
};
const visit = order("Visite annuelle", "A. Martin", true), repair = order("Fuite groupe froid"), noise = order("Bruit ventilation"), shared = order("Vanne bloquée", "B. Durand");
const count = (table) => db.prepare(`SELECT count(*) n FROM ${table} WHERE company_id=?`).get(id).n;
const quiet = { outbox: count("gmao_outbox"), actions: count("gmao_actions") }, states = () => db.prepare("SELECT status FROM gmao_work_orders WHERE company_id=? ORDER BY id").all(id).map((r) => r.status), before = states();
const linkOf = (technician) => technicians.resolve(technicians.createLink(id, { technician, confirmed: true, approvedBy: "Owner", days: 30 }, now).token, now);
const martin = linkOf("A. Martin"), durand = linkOf("B. Durand");

// ── The job list the phone keeps says what each work order's plan asks of its report: a photo, or nothing. ─────
assert.deepEqual(Object.fromEntries(technicians.jobs(martin, now).jobs.map((j) => [j.title, j.asks])), { "Visite annuelle": ["photo"], "Fuite groupe froid": [], "Bruit ventilation": [] });

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]).toString("base64");
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 2)]).toString("base64");
const photo = { photos: [{ data: `data:image/jpeg;base64,${JPG}` }] }, unsigned = { signature: { name: "", signed: false } }, undrawn = { signatureImage: undefined };
const report = { day: "2026-11-18", start: "09:00", end: "11:30", workPerformed: "Nettoyage des échangeurs, contrôle des pressions.", signature: { name: "C. Petit", signed: true } };
let n = 0;
const entry = (job, over = {}, extra = {}) => ({ entryKey: `key${String(++n).padStart(3, "0")}`.padEnd(24, "x"), job: job.id, kind: "field_report", report: { ...report, ...over }, signatureImage: { data: `data:image/png;base64,${PNG}` }, timezone: zone, recordedAt: now, ...extra });
const answer = (link, input, when = now) => { try { return technicians.submit(link, input, when); } catch (e) { return { refused: e.code || `threw: ${e.message}` }; } };
const sourceOf = (input) => db.prepare("SELECT source_id FROM gmao_field_entries WHERE company_id=? AND entry_key=?").get(id, input.entryKey).source_id;
const proposals = (input) => db.prepare("SELECT status, decision FROM company_intake_actions WHERE source_id=? ORDER BY ordinal").all(sourceOf(input)).map((a) => [a.status, a.decision]);
const waiting = () => intake.fieldReportsWaiting(id).map((f) => [f.workOrderId, f.sourceId, f.missing]);
const filed = () => intake.fieldReportsFiled(id, 0).map((f) => [f.workOrderId, f.sourceId]);
// The journal's receipts, oldest first, and whether each says it took the place of an earlier send.
const receipts = () => audit.all(id).reverse().filter((a) => /^gmao\.fieldEntry\.(received|filed)$/.test(a.action)).map((a) => [a.action, / Il remplace son envoi précédent pour cette intervention, que vous n’aviez pas encore décidé\.$/.test(a.note)]);
const decide = () => (brief(id, { now, since: 0 }).sections.decide.find((l) => l.code === "field_reports_incomplete")?.refs || []).map((r) => [r.workOrderId, r.sourceId, r.missing]);

// ── The device's answer says what it found the report to lack: keys only, and of this link's own report. ───────
const first = entry(visit, unsigned, undrawn);
assert.deepEqual(answer(martin, first), { status: "received", missing: ["photo", "acceptance"] });
// Asked again (the phone never heard the answer): the same report, counted once, and the same finding.
assert.deepEqual(answer(martin, first, now + MIN), { status: "duplicate", missing: ["photo", "acceptance"] });
// Another technician's link sending that key learns nothing of it.
assert.deepEqual(answer(durand, first, now + MIN), { refused: "not_assigned" });
// A repair asks no photo: signed, it lacks nothing and is filed at receipt.
const fixed = entry(repair);
assert.deepEqual([answer(martin, fixed, now + MIN), proposals(fixed)], [{ status: "received", missing: [] }, [["applied", intake.COMPLETE_REPORT]]]);
assert.deepEqual([waiting(), decide()], [[[visit.id, sourceOf(first), ["photo", "acceptance"]]], [[visit.id, sourceOf(first), ["photo", "acceptance"]]]]);

// ── Sent again with the photo, still unsigned: it takes the place of the report that waited. One entry to decide,
//    both receipts in the journal, and the earlier report kept in the history. ──────────────────────────────────
const second = entry(visit, unsigned, { ...undrawn, ...photo });
assert.deepEqual(answer(martin, second, now + 2 * MIN), { status: "received", missing: ["acceptance"] });
assert.deepEqual([waiting(), decide()], [[[visit.id, sourceOf(second), ["acceptance"]]], [[visit.id, sourceOf(second), ["acceptance"]]]]);
assert.deepEqual([proposals(first), proposals(second)], [[["dismissed", intake.REPLACED_REPORT]], [["review", null]]]);
assert.deepEqual(db.prepare("SELECT status FROM company_intake_sources WHERE id IN (?,?) ORDER BY created_at").all(sourceOf(first), sourceOf(second)).map((r) => r.status), ["completed", "review"]);
assert.deepEqual(receipts(), [["gmao.fieldEntry.received", false], ["gmao.fieldEntry.filed", false], ["gmao.fieldEntry.received", true]]);
const trail = audit.all(id).filter((a) => a.action === "intake.process" && a.status === "dismissed");
assert.deepEqual(trail.map((a) => { const x = typeof a.extra === "string" ? JSON.parse(a.extra) : a.extra || {}; return [x.sourceId, x.replacedBy]; }), [[sourceOf(first), sourceOf(second)]]);
// The phone still learns what the report it sent first lacked, though the review no longer holds it.
assert.deepEqual(answer(martin, first, now + 3 * MIN), { status: "duplicate", missing: ["photo", "acceptance"] });
// Not the owner's refusal: it does not count against the team, and the owner cannot be said to have set it aside.
assert.throws(() => intake.restoreDismissed(id, { actionId: db.prepare("SELECT id FROM company_intake_actions WHERE source_id=?").get(sourceOf(first)).id }), /Only a row you set aside/);

// ── Completed: signed, with its photo. It lacks nothing, is filed at receipt, and nothing waits any more. ──────
const third = entry(visit, {}, photo);
assert.deepEqual(answer(martin, third, now + 4 * MIN), { status: "received", missing: [] });
assert.deepEqual([waiting(), decide(), filed().map((f) => f[0])], [[], [], [repair.id, visit.id]]);
assert.deepEqual([proposals(first), proposals(second), proposals(third)], [[["dismissed", intake.REPLACED_REPORT]], [["dismissed", intake.REPLACED_REPORT]], [["applied", intake.COMPLETE_REPORT]]]);
assert.deepEqual(receipts().at(-1), ["gmao.fieldEntry.filed", true]);

// ── Once filed, a later send is one more report: what is in the dossier is never replaced. ─────────────────────
const fourth = entry(visit, unsigned, { ...undrawn, ...photo });
assert.deepEqual(answer(martin, fourth, now + 5 * MIN), { status: "received", missing: ["acceptance"] });
assert.deepEqual([proposals(third), waiting(), receipts().at(-1)], [[["applied", intake.COMPLETE_REPORT]], [[visit.id, sourceOf(fourth), ["acceptance"]]], ["gmao.fieldEntry.received", false]]);

// ── Once the owner decided it, the same: their decision stands, and the later send waits as a report of its own. ─
const read = entry(noise, unsigned, undrawn);
assert.deepEqual(answer(martin, read, now + 6 * MIN), { status: "received", missing: ["acceptance"] });
const row = db.prepare("SELECT id, revision FROM company_intake_actions WHERE source_id=?").get(sourceOf(read));
intake.review(id, { actionId: row.id, revision: row.revision, decision: "dismiss", reason: "Vu au téléphone" });
const after = entry(noise);
assert.deepEqual(answer(martin, after, now + 7 * MIN), { status: "received", missing: [] });
assert.deepEqual([proposals(read), proposals(after), receipts().at(-1)], [[["dismissed", "owner_dismissed"]], [["applied", intake.COMPLETE_REPORT]], ["gmao.fieldEntry.filed", false]]);

// ── Only the same link's report: a colleague's report on a work order since given to this technician still waits. ─
const theirs = entry(shared, unsigned, undrawn);
assert.deepEqual(answer(durand, theirs, now + 8 * MIN), { status: "received", missing: ["acceptance"] });
db.prepare("UPDATE gmao_work_orders SET assignee_human='A. Martin' WHERE id=?").run(shared.id);
const mine = entry(shared, unsigned, undrawn);
assert.deepEqual(answer(martin, mine, now + 9 * MIN), { status: "received", missing: ["acceptance"] });
assert.deepEqual([proposals(theirs), proposals(mine)], [[["review", null]], [["review", null]]]);

// ── A link holds a bounded amount waiting to be read. Completing one of them is not one more: it still goes. ───
const roux = linkOf("C. Roux"), many = Array.from({ length: technicians.MAX_PENDING_PER_LINK + 1 }, (_, i) => order(`Dépannage ${i + 1}`, "C. Roux"));
const sent = many.slice(0, technicians.MAX_PENDING_PER_LINK).map((o, i) => { const e = entry(o, unsigned, undrawn); assert.equal(answer(roux, e, now + (i + 1) * 2 * MIN).status, "received"); return e; });
const late = now + (technicians.MAX_PENDING_PER_LINK + 30) * 2 * MIN;
assert.equal(technicians.pendingCount(roux.id), technicians.MAX_PENDING_PER_LINK);
assert.deepEqual(answer(roux, entry(many.at(-1), unsigned, undrawn), late), { refused: "held" });
assert.deepEqual(answer(roux, entry(many[0]), late + MIN), { status: "received", missing: [] });
assert.deepEqual([proposals(sent[0]), technicians.pendingCount(roux.id)], [[["dismissed", intake.REPLACED_REPORT]], technicians.MAX_PENDING_PER_LINK - 1]);

// Receiving, replacing and filing a report sends nothing, plans nothing and closes nothing.
assert.deepEqual([{ outbox: count("gmao_outbox"), actions: count("gmao_actions") }, states().slice(0, before.length)], [quiet, before]);
console.log("Field report resend passed");
