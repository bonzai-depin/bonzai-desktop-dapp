import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as week from "../../../src/main/db/repos/gmaoWeek.js";
import { brief } from "../../../src/main/db/repos/gmaoBrief.js";
import { comingWeek } from "../../../src/shared/maintenanceWeek.js";
import { makeCharter } from "../../../src/services/company/charter.js";

const { db } = get();
const id = "week";
companies.save({ ...makeCharter({ name: "Atelier Froid", mission: "Maintain client sites" }), id, name: "Atelier Froid", status: "active", roles: { CEO: { companion: "a" } }, humanRoster: [{ name: "Ana" }, { name: "Bo" }] });
const DAY = 86400000, now = new Date(2026, 10, 18, 15).getTime(), w = comingWeek(now);
const at = (day, h) => { const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d, h).getTime(); };
const acme = ops.saveClient(id, { name: "ACME", email: "contact@acme.example" });
const north = gmao.saveSite(id, { name: "SITE NORD", trigram: "NRD", clientId: acme.id });
const south = gmao.saveSite(id, { name: "SITE SUD", trigram: "SUD", clientId: acme.id });
const row = (o) => db.prepare("SELECT scheduled_at, assignee_human, status FROM gmao_work_orders WHERE id=?").get(o.id);
const make = (site, title, extra = {}, fields = {}) => {
  const o = gmao.createWorkOrder(id, { siteId: site.id, title, ...extra });
  const set = { reported_at: now - 2 * DAY, received_at: now - 2 * DAY, ...fields };
  db.prepare(`UPDATE gmao_work_orders SET ${Object.keys(set).map((k) => `${k}=?`).join(",")} WHERE id=?`).run(...Object.values(set), o.id);
  return o;
};
const leak = make(north, "Fuite groupe froid", { priority: "P1" });
const noise = make(south, "Bruit CTA", { priority: "P3" });
const visit = make(north, "Visite trimestrielle", { type: "preventive", preventiveDueAt: at(w.days[2], 0) });
const later = make(north, "Visite annuelle", { type: "preventive", preventiveDueAt: w.end + 20 * DAY });
const fixed = make(south, "Contrôle déjà planifié", {}, { scheduled_at: at(w.days[1], 10), assignee_human: "Bo" });
const closed = make(north, "Ancienne panne", {}, { status: "completed" });
const outboxBefore = db.prepare("SELECT count(*) n FROM gmao_outbox WHERE company_id=?").get(id).n;
const noticesBefore = db.prepare("SELECT count(*) n FROM gmao_customer_notifications WHERE company_id=?").get(id).n;

// ── The proposal covers open work with no slot, and only that ────────────────
let p = week.propose(id, { now });
assert.deepEqual(p.technicians, ["Ana", "Bo"]);
assert.deepEqual(p.placed.map((x) => x.orderId).sort(), [leak.id, noise.id, visit.id].sort());
assert.deepEqual(p.planned.map((x) => [x.orderId, x.technician]), [[fixed.id, "Bo"]]);
const placed = (o) => p.placed.find((x) => x.orderId === o.id);
assert.deepEqual([placed(leak).day, placed(leak).reasons, placed(leak).site], [w.days[0], ["priority"], "SITE NORD"]);
// The visit on the same site joins the technician who already goes there.
assert.deepEqual([placed(visit).day, placed(visit).technician, placed(visit).reasons], [placed(leak).day, placed(leak).technician, ["same_site", "due"]]);
// Proposing writes nothing.
assert.deepEqual([row(leak).scheduled_at, row(visit).scheduled_at, db.prepare("SELECT count(*) n FROM gmao_actions WHERE company_id=? AND kind='week'").get(id).n], [null, null, 0]);
// The brief carries it as one decision for the whole team, never inside one client's view.
const line = (b, code) => Object.values(b.sections).flat().find((l) => l.code === code);
assert.equal(line(brief(id, { now }), "week_proposed").count, 3);
assert.equal(line(brief(id, { now, clientId: acme.id }), "week_proposed"), undefined);

// ── What the owner changes is checked before anything is written ─────────────
const picks = (change = {}) => p.placed.map((x) => ({ orderId: x.orderId, day: x.day, technician: x.technician, ...(change[x.orderId] || {}) }));
assert.throws(() => week.accept(id, { picks: picks(), now }), /Confirmation/);
// Review 67: a week is accepted or refused under a name, checked in main and not only on its card. With none (or
// blanks), nothing is laid out, nothing is written, and the week is still proposed.
for (const decidedBy of [undefined, "", "   "]) {
  assert.throws(() => week.accept(id, { picks: picks(), confirmed: true, decidedBy, now }), /Name who approves/);
  assert.throws(() => week.decline(id, { decidedBy, reason: "Semaine de congés de l’équipe.", now }), /Name who approves/);
}
assert.deepEqual([db.prepare("SELECT COUNT(*) AS n FROM gmao_actions WHERE company_id=? AND kind='week'").get(id).n, row(leak).scheduled_at, week.propose(id, { now }).declined], [0, null, false]);
let r = week.accept(id, { picks: picks({ [noise.id]: { day: "2026-11-29" } }), confirmed: true, decidedBy: "Owner", now });
assert.deepEqual([r.accepted, r.problems.map((x) => [x.orderId, x.code])], [false, [[noise.id, "not_a_working_day"]]]);
r = week.accept(id, { picks: [...picks(), { orderId: closed.id, day: w.days[0], technician: "Ana" }, { orderId: later.id, day: w.days[0], technician: "Ana" }], confirmed: true, decidedBy: "Owner", now });
assert.deepEqual([r.accepted, r.problems.map((x) => x.code)], [false, ["not_plannable", "not_plannable"]]);
// A refused week leaves every order as it was.
assert.deepEqual([row(leak).scheduled_at, row(noise).scheduled_at, row(visit).scheduled_at], [null, null, null]);

// ── Accepted with a change: slots are set, nothing is sent ───────────────────
r = week.accept(id, { picks: picks({ [noise.id]: { day: w.days[4], technician: "Bo" } }), confirmed: true, decidedBy: "Owner", now });
assert.deepEqual([r.accepted, r.count, r.unchanged], [true, 3, false]);
assert.deepEqual([row(leak).scheduled_at, row(leak).assignee_human, row(noise).scheduled_at, row(noise).assignee_human], [placed(leak).at, placed(leak).technician, at(w.days[4], 8), "Bo"]);
assert.deepEqual([db.prepare("SELECT count(*) n FROM gmao_outbox WHERE company_id=?").get(id).n, db.prepare("SELECT count(*) n FROM gmao_customer_notifications WHERE company_id=?").get(id).n], [outboxBefore, noticesBefore]);
const decision = db.prepare("SELECT status, decision, decided_by FROM gmao_actions WHERE company_id=? AND kind='week'").get(id);
assert.deepEqual([decision.status, decision.decision, decision.decided_by], ["done", "owner_edited", "Owner"]);
assert.equal(db.prepare("SELECT count(*) n FROM audit_entries WHERE company_id=? AND action='gmao.weekAccepted'").get(id).n, 1);
assert.equal(db.prepare("SELECT count(*) n FROM gmao_work_order_events WHERE work_order_id=? AND event_type='scheduled'").get(leak.id).n, 1);
// Nothing is left to propose; the accepted week shows as done and can be taken back.
p = week.propose(id, { now });
assert.deepEqual([p.placed.length, p.accepted.count, p.accepted.undoable], [0, 3, true]);
assert.equal(line(brief(id, { now }), "week_proposed"), undefined);
assert.equal(line(brief(id, { now }), "week_accepted").count, 3);

// ── Taking it back leaves alone what was changed since ───────────────────────
db.prepare("UPDATE gmao_work_orders SET scheduled_at=? WHERE id=?").run(at(w.days[3], 14), noise.id);
assert.throws(() => week.undo(id, { now }), /Confirmation/);
// It is a person's act, like the take-back of one slot: with no name no slot is withdrawn and the week stays accepted.
// (A week taken back by nobody left the log and the history of each visit that lost its slot unsigned.)
const slots = () => [row(leak).scheduled_at, row(visit).scheduled_at, row(noise).scheduled_at, row(fixed).scheduled_at];
const accepted = slots();
for (const nobody of [undefined, "", "   "]) assert.throws(() => week.undo(id, { confirmed: true, decidedBy: nobody, now }), /Name who approves this/);
assert.deepEqual([slots(), line(brief(id, { now }), "week_accepted").count], [accepted, 3]);
assert.deepEqual(week.undo(id, { confirmed: true, decidedBy: "  C. Durand ", now }), { undone: 2, kept: 1 });
assert.deepEqual(slots(), [null, null, at(w.days[3], 14), at(w.days[1], 10)]);
// Whose act it was is in the log, and in the history of each of the two visits that lost its slot.
assert.deepEqual(db.prepare("SELECT extra FROM audit_entries WHERE company_id=? AND action='gmao.weekUndone'").all(id).map((e) => [JSON.parse(e.extra).actor, JSON.parse(e.extra).records]), [["C. Durand", 2]]);
const withdrawn = db.prepare("SELECT work_order_id, actor_name FROM gmao_work_order_events WHERE company_id=? AND note='Semaine acceptée, annulée'").all(id);
assert.deepEqual([[...new Set(withdrawn.map((e) => e.work_order_id))].sort(), [...new Set(withdrawn.map((e) => e.actor_name))]], [[leak.id, visit.id].sort(), ["C. Durand"]]);
assert.throws(() => week.undo(id, { confirmed: true, decidedBy: "C. Durand", now }), /no accepted week/);

// ── Declined: not proposed again, and nothing was planned ────────────────────
p = week.propose(id, { now });
assert.equal(p.placed.length, 2);
// Review 25: the week is refused on its card with the owner's reason, kept with the decision; none without one.
assert.throws(() => week.decline(id, { decidedBy: "Owner", now }), /Give the reason/);
assert.equal(week.propose(id, { now }).declined, false, "a refusal without a reason refuses nothing");
assert.deepEqual(week.decline(id, { decidedBy: "Owner", reason: "Semaine de congés de l’équipe.", now }), { declined: true });
assert.deepEqual(JSON.parse(db.prepare("SELECT result FROM gmao_actions WHERE company_id=? AND kind='week'").get(id).result), { reason: "Semaine de congés de l’équipe." });
assert.equal(week.propose(id, { now }).declined, true);
assert.equal(line(brief(id, { now }), "week_proposed"), undefined);
assert.deepEqual([row(leak).scheduled_at, row(visit).scheduled_at], [null, null]);
// The week after is a new proposal.
assert.equal(week.propose(id, { now: now + 7 * DAY }).declined, false);
assert.throws(() => week.propose("nobody", { now }), /Team not found/);

// ── Where a site is stays on this device and shapes the week ─────────────────
// Nothing was entered so far: both sites count the flat half hour, and the owner is told how many.
const later2 = now + 7 * DAY, w2 = comingWeek(later2);
const blind = week.propose(id, { now: later2 }).travel;
assert.ok(blind.sites > 0 && blind.unlocated === blind.sites);
// The owner types a postcode and a position; a position that is not one is refused, never guessed.
assert.throws(() => gmao.saveSite(id, { id: north.id, name: "SITE NORD", coordinates: "12 rue des Lilas" }), /latitude, longitude/);
gmao.saveSite(id, { id: north.id, name: "SITE NORD", trigram: "NRD", postcode: "75011", coordinates: "48.8566, 2.3522", metadata: { note: "kept" } });
gmao.saveSite(id, { id: south.id, name: "SITE SUD", trigram: "SUD", postcode: "69003", coordinates: "45,7640 ; 4,8357" });
const meta = (s) => JSON.parse(db.prepare("SELECT metadata FROM gmao_sites WHERE id=?").get(s.id).metadata);
assert.deepEqual(meta(north), { note: "kept", location: { lat: 48.8566, lon: 2.3522, postcode: "75011" } });
// Saving the site again without touching the position keeps it; clearing both fields removes it.
gmao.saveSite(id, { id: north.id, name: "SITE NORD", trigram: "NRD" });
assert.equal(meta(north).location.postcode, "75011");
const near = gmao.saveSite(id, { name: "SITE VOISIN", trigram: "VOI", clientId: acme.id, postcode: "75011" });
gmao.saveSite(id, { id: near.id, name: "SITE VOISIN", trigram: "VOI", postcode: "", coordinates: "" });
assert.equal(db.prepare("SELECT metadata FROM gmao_sites WHERE id=?").get(near.id).metadata, null);
gmao.saveSite(id, { id: near.id, name: "SITE VOISIN", trigram: "VOI", coordinates: "48.86, 2.36" });
// Bo is in Lyon on Tuesday, Ana next door to the new site: the visit goes to Ana that day.
db.prepare("UPDATE gmao_work_orders SET status='cancelled' WHERE company_id=? AND status NOT IN ('completed','cancelled')").run(id);
make(south, "Contrôle Lyon", {}, { scheduled_at: at(w2.days[1], 9), assignee_human: "Bo" });
make(north, "Contrôle Paris", {}, { scheduled_at: at(w2.days[1], 9), assignee_human: "Ana" });
const neighbour = make(near, "Visite voisine", { type: "preventive", preventiveDueAt: at(w2.days[3], 0) });
p = week.propose(id, { now: later2 });
assert.deepEqual(p.travel, { sites: 3, unlocated: 0 });
assert.deepEqual([placed(neighbour).day, placed(neighbour).technician, placed(neighbour).reasons, placed(neighbour).travelMinutes], [w2.days[1], "Ana", ["near", "due"], 10]);
// What the owner accepts is laid out with the same travel: the slot follows Ana's visit by the estimate,
// ten minutes, on the next quarter hour (a flat half hour would have made it 10:30).
r = week.accept(id, { picks: picks(), confirmed: true, decidedBy: "Owner", now: later2 });
assert.deepEqual([r.accepted, row(neighbour).scheduled_at], [true, at(w2.days[1], 10) + 15 * 60000]);

// ── Absences: recorded by name, read by the week, and nothing else about a person ─────────────
{
  const availability = await import("../../../src/main/db/repos/gmaoAvailability.js");
  const later3 = later2 + 14 * DAY, w3 = comingWeek(later3);
  const solo = gmao.createWorkOrder(id, { siteId: north.id, title: "Reprise pour Ana", assigneeHuman: "Ana" });
  assert.equal(week.propose(id, { now: later3 }).placed.find((x) => x.orderId === solo.id).day, w3.days[0]);
  assert.throws(() => availability.save(id, { technician: "Ana", fromDay: w3.days[0], toDay: w3.days[1] }), /Name who approves/);
  assert.throws(() => availability.save("nobody", { technician: "Ana", fromDay: w3.days[0], createdBy: "Owner" }), /Team not found/);
  const saved = availability.save(id, { technician: "Ana", fromDay: w3.days[0], toDay: w3.days[1], note: "Formation", createdBy: "Owner" });
  assert.equal(saved.absences.length, 1);
  const p3 = week.propose(id, { now: later3 });
  assert.deepEqual(p3.away, [{ technician: "Ana", day: w3.days[0], part: "day" }, { technician: "Ana", day: w3.days[1], part: "day" }]);
  assert.equal(p3.placed.find((x) => x.orderId === solo.id).day, w3.days[2]);
  // Accepting cannot put her back on a day she is away: nothing is written, and the reason comes back.
  const refused = week.accept(id, { picks: [{ orderId: solo.id, day: w3.days[0], technician: "Ana" }], confirmed: true, decidedBy: "Owner", now: later3 });
  assert.deepEqual([refused.accepted, refused.problems.map((x) => x.code), row(solo).scheduled_at], [false, ["away"], null]);
  // The journal says who recorded it and for when, not why; another team sees none of it.
  const entry = db.prepare("SELECT note FROM audit_entries WHERE company_id=? AND action='gmao.absence.added'").get(id);
  assert.ok(entry.note.includes("Ana") && !entry.note.includes("Formation"));
  assert.throws(() => availability.remove("week-other", { id: saved.absences[0].id, removedBy: "Owner" }), /not found/);
  assert.throws(() => availability.remove(id, { id: saved.absences[0].id }), /Name who approves/);
  assert.equal(availability.remove(id, { id: saved.absences[0].id, removedBy: "Owner" }).absences.length, 0);
  assert.equal(week.propose(id, { now: later3 }).placed.find((x) => x.orderId === solo.id).day, w3.days[0]);
}
// ── Work the technician already finished is never offered a slot ─────────────
// A register line marked "to invoice" is a job done and waiting for its invoice. Proposing it a
// Monday visit, or counting it as waiting for a slot, sends someone to repair what is repaired.
{
  const later4 = now + 28 * DAY;
  const finished = gmao.createWorkOrder(id, { siteId: north.id, title: "Remplacement courroie déjà fait", priority: "P1" });
  db.prepare("UPDATE gmao_work_orders SET status='restored', billing_status='ready_to_invoice', restored_at=?, reported_at=?, received_at=? WHERE id=?").run(later4 - 60 * DAY, later4 - 70 * DAY, later4 - 70 * DAY, finished.id);
  const seen = week.propose(id, { now: later4 });
  assert.ok(![...seen.placed, ...seen.left].some((x) => x.orderId === finished.id), "finished work is neither placed nor left waiting for room");
  const b = brief(id, { now: later4 });
  assert.ok(!(line(b, "corrective_unplanned")?.refs || []).some((r) => r.id === finished.id), "it is not counted as work with no slot");
  assert.ok(line(b, "ready_to_invoice").refs.some((r) => r.id === finished.id), "it is where it belongs: ready to invoice");
}
// ── The week and its visits are read on the sites' clock, never on the device's (review 64) ──
// Main laid the week out on the clock of the device it runs on. An owner in Paris with sites in Fort-de-France was
// proposed visits at 08:00 Paris time, 03:00 on site; on a Sunday evening on site, already Monday in Paris, the week
// about to start was skipped for the one after. The clock is the one of the team's contract, which every site and
// work order of a team is held under, else the team's own.
{
  const zoned = "week-zone", AKL = "Pacific/Auckland", FDF = "America/Martinique";
  // A team formed in Auckland: that is its own zone. Its contract names Fort-de-France, where its sites are.
  companies.save({ ...makeCharter({ name: "Atelier du Sud", mission: "Maintain client sites" }), id: zoned, name: "Atelier du Sud", status: "active", roles: { CEO: { companion: "a" } }, humanRoster: [{ name: "Ana" }], experience: { timezone: AKL } });
  const client = ops.saveClient(zoned, { name: "ACME" });
  const north2 = gmao.saveSite(zoned, { name: "SITE LAMENTIN", trigram: "LAM", clientId: client.id }), south2 = gmao.saveSite(zoned, { name: "SITE DUCOS", trigram: "DUC", clientId: client.id });
  assert.equal(db.prepare("SELECT timezone FROM gmao_contracts WHERE company_id=?").get(zoned).timezone, AKL, "a contract takes the team's zone until it names its own");
  db.prepare("UPDATE gmao_contracts SET timezone=? WHERE company_id=?").run(FDF, zoned);
  // Sunday 3 January 2027, 23:30 in Fort-de-France: Monday 04:30 in Paris, Monday 16:30 in Auckland.
  const sunday = Date.UTC(2027, 0, 4, 3, 30);
  const first = gmao.createWorkOrder(zoned, { siteId: north2.id, title: "Fuite groupe froid", priority: "P1" }), second = gmao.createWorkOrder(zoned, { siteId: south2.id, title: "Vanne grippée", priority: "P2" });
  // Two visits already planned. Friday 20:00 on site is Saturday in Paris and in Auckland. Sunday 22:00 on site, an
  // hour and a half ago, is Monday there.
  const plannedAt = (title, at) => { const o = gmao.createWorkOrder(zoned, { siteId: south2.id, title }); db.prepare("UPDATE gmao_work_orders SET scheduled_at=?, assignee_human='Ana', status='assigned' WHERE id=?").run(at, o.id); return o; };
  const fridayEvening = plannedAt("Contrôle du soir", Date.UTC(2027, 0, 9, 0));
  plannedAt("Ronde du dimanche", Date.UTC(2027, 0, 4, 2));
  const p = week.propose(zoned, { now: sunday }), of = (o) => p.placed.find((x) => x.orderId === o.id);
  // The coming week is the sites': it starts in half an hour, at midnight in Fort-de-France.
  assert.deepEqual([p.timeZone, p.week.key, p.week.start, p.week.end], [FDF, "2027-01-04", Date.UTC(2027, 0, 4, 4), Date.UTC(2027, 0, 9, 4)]);
  // 08:00 on site is 12:00 UTC: the urgent visit opens the sites' Monday.
  assert.deepEqual([of(first).day, of(first).at], ["2027-01-04", Date.UTC(2027, 0, 4, 12)]);
  // The other joins the day that already takes Ana to its site. That day is Friday, the evening visit's day on site:
  // read on the device's clock, or on UTC, the evening visit was on Saturday and no day of the week took her there.
  assert.deepEqual([of(second).day, of(second).at, of(second).reasons.includes("same_site")], ["2027-01-08", Date.UTC(2027, 0, 8, 12), true]);
  // What is already planned in the week is what is planned between those two instants: Friday evening on site is,
  // Sunday evening on site is not, though it is Monday in Paris and in Auckland.
  assert.deepEqual(p.planned.map((v) => [v.orderId, v.at]), [[fridayEvening.id, Date.UTC(2027, 0, 9, 0)]]);
  // Accepted, the slots written are those instants.
  const done = week.accept(zoned, { picks: p.placed.map((x) => ({ orderId: x.orderId, day: x.day, technician: x.technician })), confirmed: true, decidedBy: "C. Durand", now: sunday });
  assert.deepEqual([done.accepted, done.count, done.unchanged], [true, 2, true]);
  assert.deepEqual([first, second].map((o) => row(o).scheduled_at), [Date.UTC(2027, 0, 4, 12), Date.UTC(2027, 0, 8, 12)]);
  // A day the owner picks is that day on site.
  const again = gmao.createWorkOrder(zoned, { siteId: north2.id, title: "Filtre à remplacer" });
  assert.equal(week.accept(zoned, { picks: [{ orderId: again.id, day: "2027-01-06", technician: "Ana" }], confirmed: true, decidedBy: "C. Durand", now: sunday }).accepted, true);
  assert.equal(row(again).scheduled_at, Date.UTC(2027, 0, 6, 12), "Wednesday 08:00 in Fort-de-France");
  // A contract that keeps no zone leaves the team's own.
  db.prepare("UPDATE gmao_contracts SET timezone='' WHERE company_id=?").run(zoned);
  assert.equal(week.propose(zoned, { now: sunday }).timeZone, AKL);
}
console.log("Maintenance week passed");
