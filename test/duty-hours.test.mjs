import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeHours, workingSpans, dutyBetween, readDeadline, orderDeadlines, weekdayOf } from "../src/shared/dutyHours.js";
import { instantAt } from "../src/shared/proposalDay.js";

// A contract deadline counts every hour; the team does not work every hour. What the owner reads beside a deadline is
// who was on duty at the moment that decided it, on the team's own clock, wherever the team and the reader are.
const at = (clock, zone) => instantAt(clock, zone);
const who = (r) => [r.outcome, r.nobody ? "nobody" : [r.team && "team", ...r.onCall].filter(Boolean).join("+")];

test("the hours the owner types are checked before anything is read against them", () => {
  assert.deepEqual(normalizeHours({ days: [5, 1, "3", 1], opens: "07:00", closes: "16:00", closed: ["2027-01-18", "2027-02-30", "x", "2027-01-18"] }), { days: [1, 3, 5], opens: "07:00", closes: "16:00", closed: ["2027-01-18"] });
  assert.throws(() => normalizeHours({ days: [], opens: "07:00", closes: "16:00" }), /Choose at least one working day/);
  assert.throws(() => normalizeHours({ days: [0, 8], opens: "07:00", closes: "16:00" }), /Choose at least one working day/);
  for (const [opens, closes] of [["16:00", "07:00"], ["07:00", "07:00"], ["7:00", "16:00"], ["07:00", "24:30"], ["07:60", "16:00"], ["", ""]])
    assert.throws(() => normalizeHours({ days: [1], opens, closes }), /opening time and a later closing time/, `${opens}–${closes}`);
  assert.equal(normalizeHours({ days: [1], opens: "00:00", closes: "24:00" }).closes, "24:00");
  assert.deepEqual([weekdayOf("2027-01-18"), weekdayOf("2027-01-17")], [1, 7], "Monday is 1, Sunday is 7");
});

test("Fort-de-France: work done in time outside the hours is 'nobody on duty' until the owner enters who was on call", () => {
  const zone = "America/Martinique", hours = normalizeHours({ days: [1, 2, 3, 4, 5], opens: "07:00", closes: "16:00" });
  // A request on Friday 15 January 2027 at 15:30, to be started within four hours: due at 19:30, after closing.
  const dueAt = at("2027-01-15T19:30", zone), friday = (clock) => at(`2027-01-15T${clock}`, zone);
  const rota = [{ id: "s1", personName: "R. Martin", startsAt: friday("16:00"), endsAt: at("2027-01-18T07:00", zone), status: "planned" }];
  const none = { hours, onCall: [], zone }, covered = { hours, onCall: rota, zone };

  assert.deepEqual(who(readDeadline({ dueAt, doneAt: friday("15:50") }, none)), ["met", "team"], "started before closing: the team held it");
  // The business rule: in time, yet nobody was entered on duty at that hour. It is not shown as met.
  const late = readDeadline({ dueAt, doneAt: friday("18:00") }, none);
  assert.deepEqual([late.outcome, late.known, late.nobody, late.team, late.onCall], ["met", true, true, false, []]);
  assert.deepEqual(who(readDeadline({ dueAt, doneAt: friday("18:00") }, covered)), ["met", "R. Martin"], "the same work, once the on-call period is entered");

  // Still running at 17:00 with nobody to hold it before 19:30: said now, not once it has passed.
  assert.deepEqual(who(readDeadline({ dueAt, now: friday("17:00") }, none)), ["running", "nobody"]);
  assert.deepEqual(who(readDeadline({ dueAt, now: friday("17:00") }, covered)), ["running", "R. Martin"]);
  assert.deepEqual(who(readDeadline({ dueAt, now: friday("15:40") }, none)), ["running", "team"], "twenty minutes of the team's day are left");
  assert.deepEqual(who(readDeadline({ dueAt, now: friday("15:40") }, covered)), ["running", "team+R. Martin"]);

  assert.deepEqual(who(readDeadline({ dueAt, now: at("2027-01-16T09:00", zone) }, none)), ["missed", "nobody"]);
  assert.deepEqual(who(readDeadline({ dueAt, now: at("2027-01-16T09:00", zone) }, covered)), ["missed", "R. Martin"]);
  assert.deepEqual(who(readDeadline({ dueAt, doneAt: at("2027-01-16T09:00", zone) }, covered)), ["missed", "R. Martin"], "started late: read at the instant it fell due");

  // Until hours are entered nothing is read against them: the deadline is met or missed as it always was.
  const unread = readDeadline({ dueAt, doneAt: friday("18:00") }, { hours: null, onCall: rota, zone });
  assert.deepEqual([unread.outcome, unread.known, unread.nobody, unread.team, unread.onCall], ["met", false, false, false, []]);
  assert.equal(readDeadline({ dueAt: null }, none), null, "no deadline, no reading");

  // A public holiday is a day the team said it is closed; a period entered for one site covers that site only;
  // a period withdrawn covers nothing.
  const monday = at("2027-01-18T10:30", zone), holiday = { hours: { ...hours, closed: ["2027-01-18"] }, onCall: [], zone };
  assert.deepEqual(who(readDeadline({ dueAt: monday + 3600000, doneAt: monday }, none)), ["met", "team"]);
  assert.deepEqual(who(readDeadline({ dueAt: monday + 3600000, doneAt: monday }, holiday)), ["met", "nobody"]);
  const elsewhere = { hours, zone, onCall: [{ ...rota[0], siteId: "site-b" }] };
  assert.deepEqual(who(readDeadline({ dueAt, doneAt: friday("18:00"), siteId: "site-a" }, elsewhere)), ["met", "nobody"]);
  assert.deepEqual(who(readDeadline({ dueAt, doneAt: friday("18:00"), siteId: "site-b" }, elsewhere)), ["met", "R. Martin"]);
  assert.deepEqual(who(readDeadline({ dueAt, doneAt: friday("18:00") }, { hours, zone, onCall: [{ ...rota[0], status: "cancelled" }] })), ["met", "nobody"]);
  // A period ends at its last instant: 07:00 on Monday is the team's, not the person's on call.
  assert.deepEqual(dutyBetween(rota[0].endsAt, rota[0].endsAt + 1, covered), { team: true, onCall: [] });
  assert.deepEqual(dutyBetween(rota[0].startsAt, rota[0].startsAt + 1, covered), { team: false, onCall: ["R. Martin"] });
});

test("Paris: 08:00 is 08:00 on the team's clock on both sides of the change of hour", () => {
  const zone = "Europe/Paris", duty = { hours: normalizeHours({ days: [1, 2, 3, 4, 5], opens: "08:00", closes: "17:00" }), onCall: [], zone };
  const read = (iso) => who(readDeadline({ dueAt: Date.parse(iso) + 3600000, doneAt: Date.parse(iso) }, duty))[1];
  // Friday 26 March 2027 is on winter time (UTC+1), Monday 29 March on summer time (UTC+2).
  assert.deepEqual([read("2027-03-26T06:30:00Z"), read("2027-03-26T07:30:00Z"), read("2027-03-26T15:30:00Z"), read("2027-03-26T16:30:00Z")], ["nobody", "team", "team", "nobody"]);
  assert.deepEqual([read("2027-03-29T05:30:00Z"), read("2027-03-29T06:30:00Z"), read("2027-03-29T14:30:00Z"), read("2027-03-29T15:30:00Z")], ["nobody", "team", "team", "nobody"]);
  // The week across the change: five working days of nine hours, each from 08:00 to 17:00 there.
  const spans = workingSpans(Date.parse("2027-03-22T00:00:00Z"), Date.parse("2027-04-05T00:00:00Z"), duty.hours, zone);
  assert.equal(spans.length, 10);
  assert.ok(spans.every(([a, b]) => b - a === 9 * 3600000));
  assert.deepEqual(spans.filter((_, i) => i === 4 || i === 5).map(([a]) => new Date(a).toISOString()), ["2027-03-26T07:00:00.000Z", "2027-03-29T06:00:00.000Z"]);
});

test("Auckland and St John's: the team's day is its own, not the day UTC reads", () => {
  const nz = "Pacific/Auckland", duty = { hours: normalizeHours({ days: [1, 2, 3, 4, 5, 6], opens: "07:30", closes: "18:00" }), onCall: [], zone: nz };
  const read = (iso, d = duty) => who(readDeadline({ dueAt: Date.parse(iso) + 3600000, doneAt: Date.parse(iso) }, d))[1];
  // Sunday 17 January 19:00 UTC is Monday 08:00 in Auckland: a working day there. Saturday 20:00 UTC is its Sunday.
  assert.deepEqual([read("2027-01-17T19:00:00Z"), read("2027-01-16T20:00:00Z"), read("2027-01-17T18:00:00Z")], ["team", "nobody", "nobody"]);
  // A day the team closes is that day on its clock: Waitangi Day, Saturday 6 February 2027.
  const closed = { ...duty, hours: { ...duty.hours, closed: ["2027-02-06"] } };
  assert.deepEqual([read("2027-02-05T20:00:00Z"), read("2027-02-05T20:00:00Z", closed), read("2027-02-04T20:00:00Z", closed)], ["team", "nobody", "team"]);

  // A half-hour zone: 08:00 in St John's in January is 11:30 UTC.
  const nl = { hours: normalizeHours({ days: [1, 2, 3, 4, 5], opens: "08:00", closes: "16:30" }), onCall: [], zone: "America/St_Johns" };
  assert.deepEqual([read("2027-01-18T11:15:00Z", nl), read("2027-01-18T11:45:00Z", nl), read("2027-01-18T19:45:00Z", nl), read("2027-01-18T20:15:00Z", nl)], ["nobody", "team", "team", "nobody"]);
  // A team that never closes is on duty at every hour, midnight included.
  const always = { hours: normalizeHours({ days: [1, 2, 3, 4, 5, 6, 7], opens: "00:00", closes: "24:00" }), onCall: [], zone: nz };
  assert.deepEqual([read("2027-01-16T11:00:00Z", always), read("2027-01-17T10:59:59Z", always)], ["team", "team"]);
});

test("a work order carries a reading for each deadline its contract sets, and none once cancelled", () => {
  const zone = "America/Martinique", duty = { hours: normalizeHours({ days: [1, 2, 3, 4, 5], opens: "07:00", closes: "16:00" }), onCall: [], zone };
  const order = { status: "on_site", siteId: "s", receivedAt: at("2027-01-15T15:30", zone), interventionDueAt: at("2027-01-15T19:30", zone), interventionStartedAt: at("2027-01-15T15:50", zone), restorationDueAt: at("2027-01-16T03:30", zone), restoredAt: null };
  const read = orderDeadlines(order, duty, at("2027-01-15T20:00", zone));
  assert.deepEqual(read.map((d) => [d.kind, d.dueAt, d.doneAt, ...who(d)]), [["intervention", order.interventionDueAt, order.interventionStartedAt, "met", "team"], ["restoration", order.restorationDueAt, null, "running", "nobody"]]);
  assert.deepEqual(orderDeadlines({ ...order, restorationDueAt: null }, duty).map((d) => d.kind), ["intervention"]);
  assert.deepEqual(orderDeadlines({ ...order, status: "cancelled" }, duty), []);
  assert.deepEqual(orderDeadlines(null, duty), []);
});
