import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as issues from "../../../src/main/db/repos/issues.js";
import * as sales from "../../../src/main/db/repos/companySales.js";
import * as standing from "../../../src/main/db/repos/teamStanding.js";
import * as gmaoActions from "../../../src/main/db/repos/gmaoActions.js";
import * as intake from "../../../src/main/db/repos/companyIntake.js";
import * as portability from "../../../src/main/db/repos/companyPortability.js";
import { brief, understand as understandWith } from "../../../src/main/db/repos/teamBrief.js";
import { standIn } from "./stand-in-reader.js";
import { makeCharter } from "../../../src/services/company/charter.js";
import { salesProposalCard, maintenanceProposalCard } from "../../../src/services/company/approvalCard.js";
import { dateIn, noonOf } from "../../../src/shared/proposalDay.js";

/**
 * A proposal is only as good as the records it was written from, and a decision holds for the state
 * it was taken on. The owner must never file a text about a case that has changed under it, never be
 * asked again what they set aside for the same case, and never lose sight of a case because a cap or a
 * limit stopped counting.
 */
const { db } = get();
const DAY = 86400000;
const team = (id, profile = "revenue") => companies.save({ ...makeCharter({ name: id, mission: "Serve customers" }), id, name: id, status: "active", roles: { CEO: { companion: "a" } }, workspace: { profile, channels: profile === "revenue" ? [{ key: "revenue", view: "sales" }] : [{ key: "customer-inbox", view: "issues" }] } });
const find = (id, key) => sales.snapshot(id).records.find((r) => r.id === key);
const age = (id, key, days) => { const r = db.prepare("SELECT data FROM company_sales_records WHERE id=?").get(key), d = JSON.parse(r.data); d.history = d.history.map((h) => ({ ...h, at: Date.now() - days * DAY })); db.prepare("UPDATE company_sales_records SET data=?, updated_at=? WHERE id=?").run(JSON.stringify(d), Date.now() - days * DAY, key); };
const rule = (id, name, days) => standing.saveRule(id, { rule: name, params: { days, act: true }, confirmed: true, approvedBy: "Camille" });
const changed = (e) => e.message === standing.CHANGED;
const understand = (id, o) => understandWith(id, { reading: standIn(o.text), ...o });

// ── A follow-up waits; the owner revises the offer: nothing stale is filed (U2) ──────────
team("revised");
const offer = sales.saveRecord("revised", { type: "opportunity", stage: "proposal", title: "Offre 1", customer: "Atelier Roux", scope: "PAC 14 kW", amountCents: 845000 });
age("revised", offer.id, 20);
rule("revised", "followup_within", 7);
standing.propose("revised", { locale: "fr" });
const first = standing.waiting("revised")[0];
assert.match(first.draft, /8 450/);
sales.saveRecord("revised", { ...find("revised", offer.id), title: "Offre revue", amountCents: 990000 });
// Approved before the brief is read again: refused, withdrawn, and written again from the case as it is.
assert.throws(() => standing.decide("revised", { id: first.id, decision: "approve", confirmed: true, decidedBy: "Camille" }), changed);
assert.deepEqual(db.prepare("SELECT status, result FROM company_team_actions WHERE id=?").get(first.id), { status: "withdrawn", result: JSON.stringify({ reason: "changed" }) });
assert.equal(find("revised", offer.id).messages, undefined, "nothing was filed with the case");
const second = standing.waiting("revised")[0];
assert.notEqual(second.id, first.id);
assert.match(second.draft, /9 900/);
assert.match(second.draft, /Offre revue/);
// The withdrawal is not a decision of the owner's: it neither counts toward the earned rule nor breaks it.
const followup = () => standing.autonomy("revised").find((k) => k.kind === "followup");
assert.deepEqual([followup().streak, followup().record.unchanged], [0, 0]);
// Once the brief is read, a change withdraws the waiting proposal and prepares the new one in the same pass.
sales.saveRecord("revised", { ...find("revised", offer.id), amountCents: 1020000 });
assert.deepEqual(standing.propose("revised", { locale: "fr" }), { prepared: 1, applied: 0, withdrawn: 1, refreshed: 0 });
assert.match(standing.waiting("revised")[0].draft, /10 200/);
// The instruction changed from 7 to 14 days: what was written under 7 days is withdrawn and written again under 14 (U14b).
rule("revised", "followup_within", 14);
assert.deepEqual(standing.propose("revised", { locale: "fr" }), { prepared: 1, applied: 0, withdrawn: 1, refreshed: 0 });
assert.equal(standing.waiting("revised")[0].rule.params.days, 14);
// A decision is always taken under a name, a dismissal as much as an approval (U23).
for (const decision of ["approve", "dismiss"]) assert.throws(() => standing.decide("revised", { id: standing.waiting("revised")[0].id, decision, confirmed: true, decidedBy: "  " }), /Name who/);
standing.decide("revised", { id: standing.waiting("revised")[0].id, decision: "approve", confirmed: true, decidedBy: "Camille" });
assert.equal(find("revised", offer.id).messages.length, 1);
assert.match(find("revised", offer.id).messages[0].text, /10 200/);
assert.equal(followup().streak, 1);

// ── A text is held to what it would say now, not only to the fields its state keeps (review 5 #1) ──
// A follow-up written at 1 200 € HT, the basis then corrected to TTC: approval files nothing that says "hors taxes".
team("basis");
const priced = sales.saveRecord("basis", { type: "opportunity", stage: "proposal", title: "Offre PAC", customer: "Maison Lebrun", scope: "PAC 8 kW", amountCents: 120000, amountBasis: "ht" });
age("basis", priced.id, 20);
rule("basis", "followup_within", 7);
standing.propose("basis", { locale: "fr" });
const ht = standing.waiting("basis")[0];
assert.match(ht.draft, /1 200 € hors taxes/);
sales.saveRecord("basis", { ...find("basis", priced.id), amountBasis: "ttc" });
assert.throws(() => standing.decide("basis", { id: ht.id, decision: "approve", confirmed: true, decidedBy: "Camille" }), changed);
assert.equal(find("basis", priced.id).messages, undefined, "nothing was filed on the TTC case");
const ttc = standing.waiting("basis")[0];
assert.match(ttc.draft, /1 200 € toutes taxes comprises/);
assert.doesNotMatch(ttc.draft, /hors taxes/);
// An enquiry reclassified as a complaint: the acknowledgement written as "Votre demande" is written again.
team("reclassed");
const enquired = sales.saveRecord("reclassed", { type: "opportunity", stage: "enquiry", title: "Bruit chaudière", customer: "Résidence Iris", scope: "Bruit" });
age("reclassed", enquired.id, 5);
rule("reclassed", "answer_within", 1);
standing.propose("reclassed", { locale: "fr" });
const enquiry = standing.waiting("reclassed")[0];
assert.match(enquiry.payload.subject, /^Votre demande/);
sales.saveRecord("reclassed", { ...find("reclassed", enquired.id), type: "complaint" });
assert.throws(() => standing.decide("reclassed", { id: enquiry.id, decision: "approve", confirmed: true, decidedBy: "Camille" }), changed);
const complaint = standing.waiting("reclassed")[0];
assert.match(complaint.payload.subject, /^Votre réclamation/);
assert.match(complaint.draft, /votre réclamation/);
standing.decide("reclassed", { id: complaint.id, decision: "approve", confirmed: true, decidedBy: "Camille" });
assert.match(find("reclassed", enquired.id).messages[0].subject, /^Votre réclamation/);
// A text written before the fingerprint was kept is held by its subject and its template text.
standing.propose("basis", { locale: "fr" });
const legacyText = standing.waiting("basis")[0], { written: fingerprint, ...unmarked } = legacyText.payload;
assert.ok(fingerprint);
db.prepare("UPDATE company_team_actions SET payload=? WHERE id=?").run(JSON.stringify(unmarked), legacyText.id);
sales.saveRecord("basis", { ...find("basis", priced.id), amountBasis: "ht" });
assert.throws(() => standing.decide("basis", { id: legacyText.id, decision: "approve", confirmed: true, decidedBy: "Camille" }), changed);

// ── A proposed day that has passed is moved, never filed in the past (U10) ───────────────
team("dates");
const quiet = sales.saveRecord("dates", { type: "opportunity", stage: "enquiry", title: "Demande", customer: "Garage Nord", scope: "Devis" });
rule("dates", "next_date_within", 5);
standing.propose("dates");
const plan = standing.waiting("dates")[0];
assert.ok(plan.nextAt > Date.now());
// Prepared on 25 November for the 26th, still waiting on 5 December.
db.prepare("UPDATE company_team_actions SET payload=? WHERE id=?").run(JSON.stringify({ ...plan.payload, nextAt: Date.now() - DAY }), plan.id);
assert.throws(() => standing.decide("dates", { id: plan.id, decision: "approve", confirmed: true, decidedBy: "Camille" }), changed);
assert.equal(find("dates", quiet.id).nextAt, null, "no follow-up was set in the past");
const moved = standing.waiting("dates")[0];
assert.ok(moved.nextAt > Date.now());
// Reading the brief moves a passed day in place: the same proposal, a day ahead.
db.prepare("UPDATE company_team_actions SET payload=? WHERE id=?").run(JSON.stringify({ ...moved.payload, nextAt: Date.now() - DAY }), moved.id);
assert.deepEqual(standing.propose("dates"), { prepared: 0, applied: 0, withdrawn: 0, refreshed: 1 });
assert.equal(standing.waiting("dates")[0].id, moved.id);
assert.ok(standing.waiting("dates")[0].nextAt > Date.now());
// A day typed by the owner is within a year (U23).
assert.throws(() => standing.decide("dates", { id: moved.id, decision: "approve", nextAt: Date.now() + 40 * 365 * DAY, confirmed: true, decidedBy: "Camille" }), /within a year/);
assert.throws(() => standing.decide("dates", { id: moved.id, decision: "approve", nextAt: Date.now() - 2 * DAY, confirmed: true, decidedBy: "Camille" }), /today or a later day/);
// Review 25: the approval card applies main's rule from the same function, so a day it lets through is a day main
// accepts, and a day main refuses keeps Allow off: a past day, and one past a year, for a follow-up or a slot.
for (const [day, missing] of [[Date.now() - DAY, ["date"]], [Date.now() + 40 * 365 * DAY, ["far"]], [Date.now() + 367 * DAY, ["far"]], [Date.now() + 10 * DAY, []], [null, ["date"]]]) {
  assert.deepEqual(salesProposalCard(moved, { nextAt: day }).missing, missing, `follow-up ${day}`);
  // Review 30: a slot that has passed says so, by the clock.
  assert.deepEqual(maintenanceProposalCard({ kind: "slot", label: "OI · Panne" }, { scheduledAt: day }).missing, missing[0] === "date" && day != null ? ["slotPast"] : missing, `slot ${day}`);
}
// Review 32: the brief sends the calendar date the owner picked, "YYYY-MM-DD", and main keeps it as noon of that date in
// the company's zone, read the same on any device. Kiritimati is a day ahead of most devices: its yesterday can be
// their today, and is refused all the same.
const zone = "Pacific/Kiritimati", datesCharter = JSON.parse(db.prepare("SELECT charter FROM companies WHERE id='dates'").get().charter);
db.prepare("UPDATE companies SET charter=? WHERE id='dates'").run(JSON.stringify({ ...datesCharter, experience: { ...datesCharter.experience, timezone: zone } }));
const refs = Object.values(brief("dates").sections).flat().flatMap((l) => l.refs || []);
assert.equal(refs.find((r) => r.type === "action" && r.id === moved.id)?.timeZone, zone, "the brief carries the company's zone to the card");
const picked = dateIn(Date.now() + 10 * DAY, zone);
for (const [date, refused] of [[dateIn(Date.now() - DAY, zone), /today or a later day/], ["2026-02-30", /today or a later day/], [dateIn(Date.now() + 400 * DAY, zone), /within a year/]])
  assert.throws(() => standing.decide("dates", { id: moved.id, decision: "approve", nextAt: date, confirmed: true, decidedBy: "Camille" }), refused, date);
standing.decide("dates", { id: moved.id, decision: "approve", nextAt: picked, confirmed: true, decidedBy: "Camille" });
assert.equal(find("dates", quiet.id).nextAt, noonOf(picked, zone), "noon of the date picked, in the company's zone");
assert.equal(dateIn(find("dates", quiet.id).nextAt, zone), picked);

// ── Filing a text does not bring back a date the owner set aside (U15) ───────────────────
team("both");
const both = sales.saveRecord("both", { type: "opportunity", stage: "proposal", title: "Offre chaudière", customer: "Hôtel Vert", scope: "Chaudière", amountCents: 600000 });
age("both", both.id, 20);
rule("both", "followup_within", 7);
rule("both", "next_date_within", 5);
standing.propose("both", { locale: "fr" });
const [text, date] = ["followup", "plan_followup"].map((kind) => standing.waiting("both").find((a) => a.kind === kind));
// A dismissal carries the owner's reason, or main refuses it and the proposal still waits.
assert.throws(() => standing.decide("both", { id: date.id, decision: "dismiss", confirmed: true, decidedBy: "Camille", reason: "   " }), /Give the reason for this denial/);
assert.equal(standing.waiting("both").some((a) => a.id === date.id), true, "a denial without a reason leaves the proposal waiting");
standing.decide("both", { id: date.id, decision: "dismiss", confirmed: true, decidedBy: "Camille", reason: "Le client rappelle lui-même." });
standing.decide("both", { id: text.id, decision: "approve", confirmed: true, decidedBy: "Camille" });
assert.equal(find("both", both.id).messages.length, 1);
assert.equal(standing.propose("both").prepared, 0, "the dismissed date stays dismissed for the same case");
// The watch line keeps counting the case the owner set aside.
assert.ok(brief("both").sections.watch.some((l) => l.code === "rule_breach" && l.refs.some((r) => r.id === both.id)));

// ── Keys written by earlier code are read as the same subject (U19) ──────────────────────
team("legacy");
const old1 = sales.saveRecord("legacy", { type: "opportunity", stage: "enquiry", title: "Demande A", customer: "Client A", scope: "A" });
const old2 = sales.saveRecord("legacy", { type: "opportunity", stage: "proposal", title: "Offre B", customer: "Client B", scope: "B", amountCents: 120000 });
age("legacy", old2.id, 20);
const dateRule = rule("legacy", "next_date_within", 5), textRule = rule("legacy", "followup_within", 7);
const insertOld = (key, kind, recordId, ruleId, status, state, decidedAt) => db.prepare("INSERT INTO company_team_actions(id,company_id,domain,kind,request_key,record_id,rule_id,payload,draft,drafter,grounded,issues,status,decision,decided_by,decided_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,1,'[]',?,?,?,?,?,?)")
  .run(`old-${key}`, "legacy", "sales", kind, key, recordId, ruleId, JSON.stringify({ label: "x", state, rule: null }), kind === "followup" ? "Bonjour" : null, kind === "followup" ? "template" : null, status, status === "proposed" ? null : "owner_dismissed", status === "proposed" ? null : "Camille", decidedAt, Date.now() - 2 * DAY, Date.now() - 2 * DAY);
insertOld(`sales:plan_followup:${old1.id}:3`, "plan_followup", old1.id, dateRule.id, "dismissed", 0, Date.now() - DAY);
insertOld(`sales:followup:${old2.id}:${Date.now() - 20 * DAY}`, "followup", old2.id, textRule.id, "proposed", null, null);
standing.propose("legacy", { locale: "fr" });
assert.equal(standing.waiting("legacy").filter((a) => a.recordId === old2.id && a.kind === "followup").length, 1, "an old waiting proposal is not doubled");
assert.equal(standing.waiting("legacy").some((a) => a.recordId === old1.id), false, "an old dismissal still holds");
// Past the instruction's period, it is asked again under the subject's next key, saying when it was set aside.
standing.propose("legacy", { now: Date.now() + 5 * DAY });
const again = db.prepare("SELECT request_key FROM company_team_actions WHERE company_id='legacy' AND record_id=? AND status='proposed'").get(old1.id);
assert.equal(again.request_key, `sales:plan_followup:${old1.id}#1`);

// ── The cap holds what waits, never what was decided or what goes alone (U1, U17) ────────
team("backlog");
rule("backlog", "next_date_within", 5);
for (let i = 0; i < 50; i++) sales.saveRecord("backlog", { type: "opportunity", stage: "enquiry", title: `Demande ${i}`, customer: `Client ${i}`, scope: "Demande" });
assert.equal(standing.propose("backlog").prepared, standing.MAX_WAITING);
for (const a of standing.waiting("backlog")) standing.decide("backlog", { id: a.id, decision: "dismiss", confirmed: true, decidedBy: "Camille", reason: "Pas maintenant." });
assert.equal(standing.propose("backlog").prepared, standing.MAX_WAITING, "dismissed cases take no place");
for (const a of standing.waiting("backlog")) standing.decide("backlog", { id: a.id, decision: "approve", confirmed: true, decidedBy: "Camille" });
assert.equal(standing.propose("backlog").prepared, 10);
for (const a of standing.waiting("backlog")) standing.decide("backlog", { id: a.id, decision: "approve", confirmed: true, decidedBy: "Camille" });
// Thirty approvals unchanged: the owner lets dates go alone, and a backlog of 200 is carried out in one pass.
standing.setAutonomy("backlog", { kind: "plan_followup", enabled: true, confirmed: true, approvedBy: "Camille" });
for (let i = 0; i < 200; i++) sales.saveRecord("backlog", { type: "opportunity", stage: "enquiry", title: `Nouvelle ${i}`, customer: `Nouveau ${i}`, scope: "Demande" });
assert.deepEqual(standing.propose("backlog", { now: Date.now() + 1 }), { prepared: 200, applied: 200, withdrawn: 0, refreshed: 0 });
assert.equal(standing.waiting("backlog").length, 0);

// ── Counts are counted by the database, beyond what a line shows (U9) ────────────────────
// Thirty approved and two hundred gone alone: the rows read stop at 200, the count does not.
assert.equal(brief("backlog").sections.done.find((l) => l.code === "actions_carried_out" && l.params.kind === "plan_followup").count, 230);
team("tasks", "support");
const seed = issues.create("tasks", { title: "Tâche", assigneeRole: "CEO", createdBy: "user" });
const columns = Object.keys(db.prepare("SELECT * FROM issues WHERE id=?").get(seed.id));
const set = { id: "@id", status: "@status", updated_at: "@updated", due_at: "@due" };
assert.ok(columns.includes("due_at"));
const copyTask = db.prepare(`INSERT INTO issues(${columns.join(",")}) SELECT ${columns.map((c) => set[c] || c).join(",")} FROM issues WHERE id=@seed`);
db.transaction(() => {
  for (let i = 0; i < 2100; i++) copyTask.run({ id: `task-${i}`, status: i < 260 ? "in_progress" : i < 1100 ? "done" : "open", updated: Date.now() - 20 * DAY, due: i === 0 ? Date.now() - DAY : null, seed: seed.id });
})();
standing.saveRule("tasks", { rule: "task_stalled", params: { days: 3 }, confirmed: true, approvedBy: "Camille" });
let b = brief("tasks");
const stalled = b.sections.watch.find((l) => l.code === "rule_breach");
assert.deepEqual([stalled.count, stalled.refs.length], [260, 50]);
const asked = understand("tasks", { text: "Combien de tâches ?" });
assert.equal(asked.count, 2101, "a question counts every task, not the latest 2,000");
// ── The header counts each thing once (U18) ─────────────────────────────────────────────
// Task 0 is both stalled and past its day: two lines, one task in the way.
const overdue = b.sections.watch.find((l) => l.code === "tasks_overdue");
assert.ok(overdue.refs.some((r) => r.id === "task-0") && stalled.refs.some((r) => r.id === "task-0"));
assert.equal(b.subjects.watch, b.sections.watch.reduce((n, l) => n + l.count, 0) - 1);
assert.equal(b.sections.watch.some((l) => "keys" in l), false, "keys stay in the main process");

// ── "Has received nothing" is said only of a brief with nothing in it (U21) ─────────────────
team("fresh", "support");
assert.deepEqual([brief("fresh").empty, brief("fresh").outcome.first], [true, true]);
db.prepare("INSERT INTO company_intake_sources(id,company_id,fingerprint,name,data,status,created_at,updated_at) VALUES('fresh-src','fresh','f','Devis.pdf','{}','queued',?,?)").run(Date.now(), Date.now());
const received = brief("fresh");
assert.equal(received.empty, false);
assert.equal(received.outcome.first, false, "a team that received a document has received something");

// ── A restored copy earns every standing approval again (U16) ─────────────────────────────
// Maintenance and document intake keep their own decisions; in a copy they are history, marked imported.
team("maint", "maintenance");
const at = Date.now();
db.transaction(() => {
  for (let i = 0; i < 11; i++) db.prepare("INSERT INTO gmao_actions(id,company_id,kind,request_key,payload,status,decision,decided_by,decided_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(`ack-${i}`, "maint", "acknowledge", `ack:${i}`, "{}", "done", "owner_unchanged", "Camille", at - i, at - i, at - i);
  db.prepare("INSERT INTO company_intake_sources(id,company_id,fingerprint,name,data,status,created_at,updated_at) VALUES('src-1','maint','f1','Export','{}','done',?,?)").run(at, at);
  for (let i = 0; i < 11; i++) db.prepare("INSERT INTO company_intake_actions(id,company_id,source_id,ordinal,data,status,decision,decided_at,created_at) VALUES(?,?,?,?,?,?,?,?,?)").run(`in-${i}`, "maint", "src-1", i, JSON.stringify({ type: "client", data: { name: `Client ${i}` } }), "applied", "owner_unchanged", at - i, at - i);
  db.prepare("INSERT INTO gmao_autonomy(company_id,kind,enabled_at,enabled_by) VALUES('maint','client',?,'Camille')").run(at);
  db.prepare("INSERT INTO gmao_action_autonomy(company_id,kind,client_id,enabled_at,enabled_by) VALUES('maint','acknowledge','',?,'Camille')").run(at);
})();
assert.equal(gmaoActions.autonomy("maint").find((k) => k.kind === "acknowledge").streak, 11);
assert.equal(intake.autonomy("maint").find((k) => k.kind === "client").streak, 11);
const restoredMaint = portability.importBundle(JSON.parse(JSON.stringify(portability.exportBundle("maint"))));
const ack = gmaoActions.autonomy(restoredMaint.id).find((k) => k.kind === "acknowledge"), filing = intake.autonomy(restoredMaint.id).find((k) => k.kind === "client");
assert.deepEqual([ack.streak, ack.scopes.length, ack.offered, ack.record.unchanged], [0, 0, false, 0], "maintenance actions go alone again only once earned in the copy");
assert.deepEqual([filing.streak, filing.enabled, filing.offered], [0, false, false], "document filing goes alone again only once earned in the copy");
assert.equal(db.prepare("SELECT count(*) n FROM gmao_actions WHERE company_id=? AND json_extract(payload,'$.imported')=1").get(restoredMaint.id).n, 11, "the decisions travel as history");
assert.equal(db.prepare("SELECT count(*) n FROM company_intake_actions WHERE company_id=? AND json_extract(data,'$.imported')=1").get(restoredMaint.id).n, 11);

// ── A copy written by hand with two instructions of one kind still restores (U25) ───────────────
// The database holds one instruction of a kind per team; a hand-made copy may hold two. Before, the restore
// failed on the database's own refusal and the owner read that the file was incomplete.
team("rules");
standing.saveRule("rules", { rule: "followup_within", params: { days: 7 }, sentence: "Relancer sous 7 jours", confirmed: true, approvedBy: "Camille" });
const written = JSON.parse(JSON.stringify(portability.exportBundle("rules")));
const kept = written.tables.company_team_rules[0];
written.tables.company_team_rules.push({ ...kept, id: "rule-later", params: JSON.stringify({ days: 10 }), sentence: "Relancer sous 10 jours", created_at: kept.created_at + 1000, updated_at: kept.updated_at + 1000 });
const restoredRules = portability.importBundle(written);
assert.deepEqual(standing.rules(restoredRules.id).map((r) => [r.rule, r.params.days]), [["followup_within", 10]], "the latest instruction of the kind stays on");
assert.deepEqual(db.prepare("SELECT enabled, sentence FROM company_team_rules WHERE company_id=? ORDER BY created_at").all(restoredRules.id).map((r) => [r.enabled, r.sentence]), [[0, "Relancer sous 7 jours"], [1, "Relancer sous 10 jours"]], "the earlier one is kept as removed history");

console.log("Team proposals passed");
