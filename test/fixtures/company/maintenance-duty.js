import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as duty from "../../../src/main/db/repos/gmaoDuty.js";
import { brief } from "../../../src/main/db/repos/gmaoBrief.js";
import { exportBundle } from "../../../src/main/db/repos/companyPortability.js";
import { makeCharter } from "../../../src/services/company/charter.js";
import { instantAt } from "../../../src/shared/proposalDay.js";

// A contract deadline counts every hour. The owner reads it against who was on duty: the team inside the hours it
// entered, the person entered on call outside them, and "nobody on duty" when neither is on file.
const { db } = get();
const id = "duty", zone = "America/Martinique", at = (clock) => instantAt(clock, zone);
companies.save({ ...makeCharter({ name: id, mission: "Maintain client sites" }), id, name: id, status: "active", roles: { CEO: { companion: "a" } } });
gmao.bootstrap(id, { timezone: zone });
const acme = ops.saveClient(id, { name: "ACME", email: "contact@acme.example" });
const zeta = ops.saveClient(id, { name: "ZETA", email: "contact@zeta.example" });
const terms = { sla: { P1: { interventionHours: 4, restorationHours: 12, onCall: true } } };
const north = gmao.saveSite(id, { name: "SITE NORD", trigram: "NRD", clientId: acme.id, serviceContractId: ops.saveServiceContract(id, { clientId: acme.id, name: "Contrat ACME", vatRate: 20, settings: terms }).id });
const south = gmao.saveSite(id, { name: "SITE SUD", trigram: "SUD", clientId: zeta.id, serviceContractId: ops.saveServiceContract(id, { clientId: zeta.id, name: "Contrat ZETA", vatRate: 20, settings: terms }).id });
const set = (w, fields) => Object.keys(fields).length && db.prepare(`UPDATE gmao_work_orders SET ${Object.keys(fields).map((k) => `${k}=?`).join(",")} WHERE id=?`).run(...Object.values(fields), w.id);
// Friday 20 November 2026, 15:30 in Fort-de-France: thirty minutes before the team closes. Due at 19:30, restored by 03:30.
const received = at("2026-11-20T15:30");
const order = (site, title, fields = {}) => { const w = gmao.createWorkOrder(id, { siteId: site.id, title, priority: "P1", receivedAt: received }); set(w, fields); return w; };
const waiting = order(north, "Groupe froid en panne");
const held = order(north, "Fuite en toiture", { intervention_started_at: at("2026-11-20T15:50"), restored_at: at("2026-11-20T18:00") });
const closed = order(south, "CTA arrêtée", { status: "cancelled" });
assert.deepEqual([waiting.interventionDueAt, waiting.restorationDueAt], [at("2026-11-20T19:30"), at("2026-11-21T03:30")], "the contract's deadlines count every hour from the request");
const lines = (b) => Object.fromEntries(Object.values(b.sections).flat().filter((l) => /^(deadlines_|duty_)/.test(l.code)).map((l) => [l.code, l]));
const read = (l) => (l?.refs || []).map(({ type, id: ref, workOrderId, zone: clock, reading: r }) => {
  assert.deepEqual([type, ref], ["deadline", `${workOrderId}:${r.kind}`], "one line a deadline, opened on its work order");
  return [workOrderId === waiting.id ? "waiting" : workOrderId === held.id ? "held" : "other", r.kind, r.dueAt, clock, r.nobody ? "nobody" : [r.team && "team", ...r.onCall].filter(Boolean).join("+") || (r.known ? "" : "unread")];
});
const friday17 = at("2026-11-20T17:00"), saturday9 = at("2026-11-21T09:00");
// The journal's own row: the name an entry was made under is kept in its `extra`.
const logged = (action) => db.prepare("SELECT status, note, extra FROM audit_entries WHERE company_id=? AND action=? ORDER BY seq").all(id, action).map((e) => ({ status: e.status, note: e.note, approvedBy: JSON.parse(e.extra || "{}").approvedBy }));

// ── Until the hours are entered, nothing is read against them: the brief asks for them, once ──────────────────────
assert.deepEqual(duty.read(id), { zone, hours: null });
assert.deepEqual(gmao.snapshot(id).duty, { zone, hours: null });
let b = lines(brief(id, { now: friday17 }));
assert.deepEqual(Object.keys(b).sort(), ["duty_hours_missing"], "two deadlines are running, and nothing says who holds them");
assert.deepEqual([b.duty_hours_missing.count, b.duty_hours_missing.refs], [2, []]);
assert.ok(brief(id, { now: friday17 }).sections.decide.some((l) => l.code === "duty_hours_missing"), "it is the owner's to settle");
b = lines(brief(id, { now: saturday9 }));
assert.deepEqual(read(b.deadlines_missed), [["waiting", "intervention", waiting.interventionDueAt, zone, "unread"], ["waiting", "restoration", waiting.restorationDueAt, zone, "unread"]], "a missed deadline is a fact with or without hours");

// ── Entering the hours is a named act ─────────────────────────────────────────────────────────────────────────────
const week = { days: [1, 2, 3, 4, 5], opens: "07:00", closes: "16:00" };
assert.throws(() => duty.saveHours(id, week), /Name who approves this/);
assert.throws(() => duty.saveHours(id, { ...week, setBy: "  " }), /Name who approves this/);
assert.throws(() => duty.saveHours(id, { ...week, days: [], setBy: "C. Durand" }), /Choose at least one working day/);
assert.throws(() => duty.saveHours(id, { ...week, closes: "06:00", setBy: "C. Durand" }), /opening time and a later closing time/);
assert.throws(() => duty.saveHours("nobody", { ...week, setBy: "C. Durand" }), /Team not found/);
assert.equal(duty.hours(id), null, "a refused entry leaves nothing");
assert.equal(logged("gmao.dutyHours").length, 0);
const saved = duty.saveHours(id, { ...week, closed: ["2026-12-25"], setBy: " C. Durand " });
assert.deepEqual([saved.zone, saved.hours.days, saved.hours.opens, saved.hours.closes, saved.hours.closed, saved.hours.setBy], [zone, [1, 2, 3, 4, 5], "07:00", "16:00", ["2026-12-25"], "C. Durand"]);
assert.deepEqual(logged("gmao.dutyHours").map((e) => [e.status, e.approvedBy, e.note]), [["set", "C. Durand", "1,2,3,4,5 · 07:00–16:00 · America/Martinique · 1 closed"]]);
assert.deepEqual(gmao.snapshot(id).duty.hours.days, [1, 2, 3, 4, 5], "the view reads the same hours the brief does");
duty.saveHours(id, { ...week, setBy: "C. Durand" });
assert.equal(db.prepare("SELECT count(*) n FROM gmao_duty_hours WHERE company_id=?").get(id).n, 1, "a team has one set of hours");
assert.deepEqual(duty.hours(id).closed, []);

// ── Friday 17:00: the team has closed, nobody is entered on call, and two deadlines are still running ─────────────
b = lines(brief(id, { now: friday17 }));
assert.deepEqual(Object.keys(b).sort(), ["deadlines_unattended"], "said while it can still be held, and the hours are no longer asked for");
assert.deepEqual(read(b.deadlines_unattended), [["waiting", "intervention", waiting.interventionDueAt, zone, "nobody"], ["waiting", "restoration", waiting.restorationDueAt, zone, "nobody"]]);
assert.ok(brief(id, { now: friday17 }).sections.watch.some((l) => l.code === "deadlines_unattended"));
// Twenty minutes before closing the team is still there for the first; the second runs into the night.
assert.deepEqual(read(lines(brief(id, { now: at("2026-11-20T15:40") })).deadlines_unattended), [], "the team is on duty for part of each");
// One client's brief holds that client's deadlines only.
assert.deepEqual(Object.keys(lines(brief(id, { now: friday17, clientId: zeta.id }))), []);
assert.equal(lines(brief(id, { now: friday17, clientId: acme.id })).deadlines_unattended.count, 2);

// ── On call: a name and a period, entered under the owner's name ──────────────────────────────────────────────────
const period = { personName: "R. Martin", startsAt: at("2026-11-20T16:00"), endsAt: at("2026-11-23T07:00") };
assert.throws(() => gmao.saveOnCallShift(id, { ...period, personName: " ", enteredBy: "C. Durand" }), /On-call needs a name, a start and an end/);
assert.throws(() => gmao.saveOnCallShift(id, { ...period, endsAt: null, enteredBy: "C. Durand" }), /On-call needs a name, a start and an end/);
assert.throws(() => gmao.saveOnCallShift(id, { ...period, endsAt: period.startsAt, enteredBy: "C. Durand" }), /must end after it starts/);
assert.throws(() => gmao.saveOnCallShift(id, period), /Name who approves this/);
assert.equal(gmao.snapshot(id).onCall.length, 0);
const shift = gmao.saveOnCallShift(id, { ...period, enteredBy: "C. Durand" });
assert.deepEqual([shift.personName, shift.phone, shift.status, shift.siteId], ["R. Martin", "", "planned", null], "a name and a period are enough: no phone is asked");
assert.deepEqual(logged("gmao.onCall").map((e) => [e.status, e.approvedBy, e.note]), [["entered", "C. Durand", "R. Martin · 2026-11-20T20:00:00.000Z → 2026-11-23T11:00:00.000Z"]]);
assert.deepEqual(Object.keys(lines(brief(id, { now: friday17 }))), [], "somebody is on duty until both fall due: the brief has nothing to say");

// ── Saturday morning: both passed. The brief says who was on duty, and never lists work that was held ─────────────
b = lines(brief(id, { now: saturday9 }));
assert.deepEqual(Object.keys(b), ["deadlines_missed"]);
assert.deepEqual(read(b.deadlines_missed), [["waiting", "intervention", waiting.interventionDueAt, zone, "R. Martin"], ["waiting", "restoration", waiting.restorationDueAt, zone, "R. Martin"]]);
// The period withdrawn, under a name: the same deadlines fell due with nobody on duty.
gmao.saveOnCallShift(id, { ...shift, status: "cancelled", enteredBy: "C. Durand" });
assert.deepEqual(logged("gmao.onCall").map((e) => e.status).sort(), ["entered", "withdrawn"]);
assert.deepEqual(read(lines(brief(id, { now: saturday9 })).deadlines_missed).map((r) => r[4]), ["nobody", "nobody"]);
// A period entered for the other client's site covers that site only.
gmao.saveOnCallShift(id, { ...period, personName: "L. Bertrand", siteId: south.id, enteredBy: "C. Durand" });
assert.deepEqual(read(lines(brief(id, { now: saturday9 })).deadlines_missed).map((r) => r[4]), ["nobody", "nobody"]);
gmao.saveOnCallShift(id, { ...period, personName: "L. Bertrand", siteId: north.id, enteredBy: "C. Durand" });
assert.deepEqual(read(lines(brief(id, { now: saturday9 })).deadlines_missed).map((r) => r[4]), ["L. Bertrand", "L. Bertrand"]);
// Work finished is out of the brief; so is work cancelled.
set(waiting, { status: "completed" });
assert.deepEqual(Object.keys(lines(brief(id, { now: saturday9 }))), []);
assert.ok(closed.id && held.id);

// ── The hours travel with the team's copy, and leave with the team ────────────────────────────────────────────────
const copy = exportBundle(id);
assert.deepEqual(copy.tables.gmao_duty_hours.map((r) => [r.company_id, r.days, r.opens, r.closes, r.set_by]), [[id, "[1,2,3,4,5]", "07:00", "16:00", "C. Durand"]]);
companies.dissolve(id);
assert.equal(db.prepare("SELECT count(*) n FROM gmao_duty_hours").get().n, 0);
console.log("Maintenance duty passed");
