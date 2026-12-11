import test from "node:test";
import assert from "node:assert/strict";
import { comingWeek, proposeWeek, layOutWeek, WEEK_RULES } from "../src/shared/maintenanceWeek.js";
import { normalizeAbsence, offOn, availability } from "../src/shared/technicianAvailability.js";
import { proposeSlot } from "../src/shared/maintenanceSlots.js";

// A Wednesday: the coming week starts the following Monday.
const now = new Date(2026, 10, 18, 15).getTime(), week = comingWeek(now);
const at = (day, h, m = 0) => { const [y, mo, d] = day.split("-").map(Number); return new Date(y, mo - 1, d, h, m).getTime(); };
const hm = (ms) => { const d = new Date(ms); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`; };
const order = (id, extra = {}) => ({ id, siteId: "s1", nature: "corrective", priority: "P3", deadline: null, dueAt: null, receivedAt: 1, durationMinutes: 60, technician: null, ...extra });

test("the coming week is the next Monday to Friday, never the current one", () => {
  assert.deepEqual(week.days, ["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27"]);
  assert.equal(comingWeek(new Date(2026, 10, 23, 7).getTime()).key, "2026-11-30");
  assert.equal(comingWeek(new Date(2026, 10, 22, 23).getTime()).key, "2026-11-23");
});

test("urgent corrective work goes first and earliest; preventive visits are spread", () => {
  const plan = proposeWeek({ now, technicians: ["Ana"], orders: [
    order("p1", { nature: "preventive", dueAt: at(week.days[2], 0), siteId: "s2" }), order("p2", { nature: "preventive", dueAt: at(week.days[3], 0), siteId: "s3" }),
    order("c-low", { priority: "P4" }), order("c-urgent", { priority: "P1", receivedAt: 5, siteId: "s9" }),
  ] });
  const of = (id) => plan.placed.find((p) => p.orderId === id);
  assert.deepEqual([of("c-urgent").day, hm(of("c-urgent").at), of("c-urgent").reasons], [week.days[0], "8:00", ["priority"]]);
  // The next corrective request follows the same morning, after travel to another site.
  assert.deepEqual([of("c-low").day, hm(of("c-low").at)], [week.days[0], "9:30"]);
  // Preventive visits take the least loaded days instead of piling on Monday.
  assert.deepEqual([of("p1").day, of("p2").day], [week.days[1], week.days[2]]);
  assert.deepEqual(plan.left, []);
});

test("a visit joins the day that already takes the same technician to that site", () => {
  const existing = [{ id: "x", at: at(week.days[3], 10), durationMinutes: 60, technician: "Ana", siteId: "s7" }];
  const plan = proposeWeek({ now, technicians: ["Ana", "Bo"], existing, orders: [order("p", { nature: "preventive", dueAt: at(week.days[0], 0), siteId: "s7" })] });
  assert.deepEqual([plan.placed[0].day, plan.placed[0].technician, hm(plan.placed[0].at), plan.placed[0].reasons], [week.days[3], "Ana", "8:00", ["same_site", "due"]]);
});

test("a technician is never double-booked, the break stays free and the day ends at five", () => {
  const orders = Array.from({ length: 12 }, (_, i) => order(`o${i}`, { durationMinutes: 240, siteId: `s${i}`, receivedAt: i }));
  const plan = proposeWeek({ now, technicians: ["Ana"], orders });
  for (const day of week.days) {
    const visits = plan.placed.filter((p) => p.day === day).map((p) => ({ start: new Date(p.at).getHours() * 60 + new Date(p.at).getMinutes(), end: new Date(p.at).getHours() * 60 + new Date(p.at).getMinutes() + 240 })).sort((a, b) => a.start - b.start);
    for (const [i, v] of visits.entries()) {
      assert.ok(v.start >= WEEK_RULES.dayStart && v.end <= WEEK_RULES.dayEnd);
      assert.ok(v.end <= WEEK_RULES.breakStart || v.start >= WEEK_RULES.breakEnd);
      if (i) assert.ok(v.start >= visits[i - 1].end + WEEK_RULES.travel);
    }
  }
  // Two half days a day at most: what does not fit is said, not squeezed in.
  assert.deepEqual([plan.placed.length, plan.left.length, plan.left[0].code], [10, 2, "no_capacity"]);
  assert.deepEqual(proposeWeek({ now, orders: [order("big", { durationMinutes: 600 })] }).left, [{ orderId: "big", code: "too_long" }]);
  // Work already given to someone stays with them; a late slot is said to be late.
  const kept = proposeWeek({ now, technicians: ["Ana", "Bo"], orders: [order("mine", { technician: "Bo", deadline: at(week.days[0], 7) })] }).placed[0];
  assert.deepEqual([kept.technician, kept.reasons], ["Bo", ["deadline", "late"]]);
});

test("what the owner changes is checked by the same rules before anything is written", () => {
  const orders = [order("a"), order("b", { siteId: "s2" }), order("c", { durationMinutes: 480 })];
  const existing = [{ id: "x", at: at(week.days[1], 8), durationMinutes: 480, technician: "Ana", siteId: "s5" }];
  const lay = (picks) => layOutWeek({ now, technicians: ["Ana", "Bo"], orders, existing, picks });
  const ok = lay([{ orderId: "a", day: week.days[4], technician: "Bo" }, { orderId: "b", day: week.days[4], technician: "Bo" }]);
  assert.deepEqual([ok.ok, ok.placed.map((p) => [p.orderId, hm(p.at)])], [true, [["a", "8:00"], ["b", "9:30"]]]);
  const code = (picks) => lay(picks).problems.map((p) => p.code);
  assert.deepEqual(code([{ orderId: "a", day: week.days[1], technician: "Ana" }]), ["no_capacity"]);
  assert.deepEqual(code([{ orderId: "a", day: "2026-11-28", technician: "Ana" }]), ["not_a_working_day"]);
  assert.deepEqual(code([{ orderId: "a", day: "2026-11-18", technician: "Ana" }]), ["not_a_working_day"]);
  assert.deepEqual(code([{ orderId: "a", day: week.days[0], technician: "Zed" }]), ["unknown_technician"]);
  assert.deepEqual(code([{ orderId: "ghost", day: week.days[0], technician: "Ana" }]), ["not_plannable"]);
  assert.deepEqual(code([{ orderId: "a", day: week.days[0], technician: "Ana" }, { orderId: "a", day: week.days[2], technician: "Ana" }]), ["duplicate"]);
  assert.equal(lay([]).ok, false);
  assert.equal(lay("DROP").ok, false);
});

// ── Travel between sites ─────────────────────────────────────────────────────
// A week that ignores distance sends a technician across the region and back the same day: the
// hours on the road are hours no client is served. Travel is estimated on the device, from what
// the owner entered, so that no client address has to leave it.
import { travelEstimate, travelBetween, parseCoordinates, normalizeLocation, TRAVEL_RULES } from "../src/shared/siteTravel.js";

test("travel is estimated from coordinates, else from postcodes, else it is the flat half hour", () => {
  const paris = { lat: 48.8566, lon: 2.3522 }, versailles = { lat: 48.8049, lon: 2.1204 }, lyon = { lat: 45.764, lon: 4.8357 };
  const near = travelEstimate(paris, versailles), far = travelEstimate(paris, lyon);
  assert.equal(near.basis, "coordinates");
  assert.ok(near.minutes >= 30 && near.minutes <= 45, `Paris to Versailles is about 18 km: ${near.minutes}`);
  assert.ok(far.minutes > 600, "Paris to Lyon does not fit in a day's hop");
  assert.equal(travelEstimate(paris, { lat: 48.857, lon: 2.353 }).minutes, TRAVEL_RULES.minimum);
  assert.deepEqual(travelEstimate({ postcode: "75011" }, { postcode: "75011" }), { minutes: 15, basis: "postcode" });
  assert.deepEqual(travelEstimate({ postcode: "75011" }, { postcode: "75020" }), { minutes: 30, basis: "postcode" });
  assert.deepEqual(travelEstimate({ postcode: "75011" }, { postcode: "69003" }), { minutes: 60, basis: "postcode" });
  // One site positioned, the other only by postcode: no distance can be computed between them.
  assert.deepEqual(travelEstimate(paris, { postcode: "75011" }), { minutes: 30, basis: "default" });
  assert.deepEqual(travelEstimate(null, undefined), { minutes: 30, basis: "default" });
  assert.equal(travelBetween(new Map())("a", "a"), 0);
});

test("a position is read as the owner types it, and anything else is refused rather than guessed", () => {
  assert.deepEqual(parseCoordinates("48.8566, 2.3522"), { lat: 48.8566, lon: 2.3522 });
  assert.deepEqual(parseCoordinates("48,8566 ; 2,3522"), { lat: 48.8566, lon: 2.3522 });
  assert.deepEqual(parseCoordinates("-33.86 151.21"), { lat: -33.86, lon: 151.21 });
  for (const bad of ["", "12 rue des Lilas", "48.85", "91, 2", "48.85, 181", "48.85, 2.35, 3"]) assert.equal(parseCoordinates(bad), null, bad);
  assert.deepEqual(normalizeLocation({ lat: "48.85661234", lon: 2.3522, postcode: " 75 011 " }), { lat: 48.856612, lon: 2.3522, postcode: "75011" });
  assert.deepEqual(normalizeLocation({ lat: 48.85, postcode: "75011" }), { postcode: "75011" });
  assert.equal(normalizeLocation({ lat: "x", lon: 2 }), null);
});

test("with positions, a visit joins the technician and the day that keep the road short", () => {
  const where = new Map([["north-a", { lat: 48.90, lon: 2.35 }], ["north-b", { lat: 48.905, lon: 2.36 }], ["south", { lat: 48.30, lon: 2.40 }]]);
  const travel = travelBetween(where);
  const existing = [
    { id: "x", at: at(week.days[1], 9), durationMinutes: 60, technician: "Ana", siteId: "north-a" },
    { id: "y", at: at(week.days[1], 9), durationMinutes: 60, technician: "Bo", siteId: "south" },
  ];
  // A preventive visit next door to Ana's Tuesday goes to Ana on Tuesday, not to an empty Monday.
  const plan = proposeWeek({ now, technicians: ["Ana", "Bo"], existing, travel, orders: [order("p", { nature: "preventive", dueAt: at(week.days[3], 0), siteId: "north-b" })] });
  assert.deepEqual([plan.placed[0].day, plan.placed[0].technician, plan.placed[0].reasons, plan.placed[0].travelMinutes], [week.days[1], "Ana", ["near", "due"], 10]);
  // Without positions the same visit is spread to the least loaded day, as before.
  const blind = proposeWeek({ now, technicians: ["Ana", "Bo"], existing, orders: [order("p", { nature: "preventive", dueAt: at(week.days[3], 0), siteId: "north-b" })] });
  assert.deepEqual([blind.placed[0].day, blind.placed[0].reasons], [week.days[0], ["due"]]);
  // Urgent work still goes earliest: distance only chooses between technicians free that day.
  const urgent = proposeWeek({ now, technicians: ["Ana", "Bo"], travel, existing: existing.map((e) => ({ ...e, at: at(week.days[0], 13) })), orders: [order("c", { priority: "P1", siteId: "north-b" })] });
  assert.deepEqual([urgent.placed[0].day, hm(urgent.placed[0].at), urgent.placed[0].technician], [week.days[0], "8:00", "Ana"]);
});

test("the time kept between two visits is the estimated travel, so a far site cannot be squeezed in", () => {
  const where = new Map([["a", { lat: 48.85, lon: 2.35 }], ["b", { lat: 48.30, lon: 2.40 }]]), travel = travelBetween(where), gap = travel("a", "b");
  assert.ok(gap > 60, `about 61 km apart: ${gap}`);
  const existing = [{ id: "x", at: at(week.days[0], 8), durationMinutes: 60, technician: "Ana", siteId: "a" }];
  const plan = proposeWeek({ now, technicians: ["Ana"], existing, travel, orders: [order("c", { priority: "P1", siteId: "b" })] });
  assert.equal(plan.placed[0].at, at(week.days[0], 9) + gap * 60000);
  // The owner's own choice is laid out with the same travel.
  const laid = layOutWeek({ now, technicians: ["Ana"], existing, travel, orders: [order("c", { siteId: "b" })], picks: [{ orderId: "c", day: week.days[0], technician: "Ana" }] });
  assert.deepEqual([laid.ok, laid.placed[0].at], [true, at(week.days[0], 9) + gap * 60000]);
});

// A week that sends work to someone on leave is a week the owner has to redo by hand. Absences are
// what the owner recorded, nothing is guessed, and a person with no entry is there all week.
test("an absence is what the owner recorded: a day, a range, a half day or a regular day off", () => {
  const leave = normalizeAbsence({ technician: "  ana  ", fromDay: week.days[0], toDay: week.days[1] });
  assert.deepEqual([leave.technician, leave.kind, leave.part, leave.toDay], ["ana", "dates", "day", week.days[1]]);
  assert.equal(normalizeAbsence({ technician: "Bo", fromDay: week.days[2] }).toDay, week.days[2]);
  assert.throws(() => normalizeAbsence({ fromDay: week.days[0] }), /Name the technician/);
  assert.throws(() => normalizeAbsence({ technician: "Bo", fromDay: "2026-02-31" }), /first and last day/);
  assert.throws(() => normalizeAbsence({ technician: "Bo", fromDay: week.days[1], toDay: week.days[0] }), /first and last day/);
  assert.throws(() => normalizeAbsence({ technician: "Bo", fromDay: "2026-01-01", toDay: "2028-01-01" }), /at most a year/);
  assert.throws(() => normalizeAbsence({ technician: "Bo", kind: "weekly", weekday: 6 }), /Monday to Friday/);
  const all = [leave, normalizeAbsence({ technician: "Bo", kind: "weekly", weekday: 3, part: "afternoon" }), normalizeAbsence({ technician: "Bo", fromDay: week.days[2], part: "morning" })];
  assert.deepEqual([offOn(all, "ANA", week.days[0]), offOn(all, "Ana", week.days[2]), offOn(all, "Cy", week.days[0])], ["day", null, null]);
  // A morning away and a regular afternoon off on the same Wednesday make a whole day.
  assert.deepEqual([offOn(all, "Bo", week.days[2]), offOn(all, "Bo", week.days[1])], ["day", null]);
});

test("the proposed week leaves an absent technician's time free", () => {
  const off = availability([
    normalizeAbsence({ technician: "Ana", fromDay: week.days[0], toDay: week.days[1] }),
    normalizeAbsence({ technician: "Bo", fromDay: week.days[0], part: "morning" }),
    normalizeAbsence({ technician: "Cy", fromDay: week.days[0], toDay: week.days[4] }),
  ]);
  const plan = proposeWeek({ now, technicians: ["Ana", "Bo"], off, orders: [order("hers", { technician: "Ana", priority: "P1" }), order("anyone", { siteId: "s2" }), order("long", { siteId: "s3", technician: "Bo", durationMinutes: 300 }), order("his", { technician: "Cy" })] });
  const of = (id) => plan.placed.find((p) => p.orderId === id);
  // Urgent work for someone back on Wednesday waits for Wednesday; it is not handed to someone else.
  assert.deepEqual([of("hers").day, of("hers").technician], [week.days[2], "Ana"]);
  // Unassigned work goes to whoever is there first: Bo, once his morning away is over.
  assert.deepEqual([of("anyone").day, of("anyone").technician, hm(of("anyone").at)], [week.days[0], "Bo", "13:00"]);
  // Work too long for the half day he has left moves to a full day.
  assert.notEqual(of("long").day, week.days[0]);
  // Work that waits for one person away all week says so, instead of "no room".
  assert.deepEqual(plan.left, [{ orderId: "his", code: "technician_away" }]);
  // The same rule checks what the owner moves by hand.
  const moved = layOutWeek({ now, technicians: ["Ana", "Bo"], off, orders: [order("hers", { technician: "Ana" })], picks: [{ orderId: "hers", day: week.days[1], technician: "Ana" }] });
  assert.deepEqual([moved.ok, moved.problems], [false, [{ orderId: "hers", code: "away" }]]);
  // With nothing recorded nothing changes: nobody is assumed away.
  assert.equal(proposeWeek({ now, technicians: ["Ana"], orders: [order("hers", { technician: "Ana" })] }).placed[0].day, week.days[0]);
});

test("a slot proposed to a client skips days its technician is away, and says how far the day's other visit is", () => {
  const day = (i) => { const d = new Date(now); d.setDate(d.getDate() + i); return d; }, iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const off = availability([normalizeAbsence({ technician: "Ana", fromDay: iso(day(1)), toDay: iso(day(5)) })]);
  const free = proposeSlot({ now, siteId: "s1" }), held = proposeSlot({ now, siteId: "s1", available: (ms) => off("Ana", iso(new Date(ms))) !== "day" });
  assert.equal(iso(new Date(free.at)), iso(day(1)));
  assert.equal(iso(new Date(held.at)), "2026-11-24"); // Thursday to Monday away: Tuesday is the first day back
  const visit = new Date(day(1)); visit.setHours(14, 0, 0, 0);
  const near = proposeSlot({ now, siteId: "s1", visits: [{ at: visit.getTime(), siteId: "s2" }], travel: (a, b) => (a === b ? 0 : 22) });
  assert.deepEqual([near.travelMinutes, "travelMinutes" in free], [22, false]);
});

test("a planning rule is not broken by work the technician already finished", async () => {
  const { breaks } = await import("../src/shared/maintenancePolicies.js");
  const { stillToDo } = await import("../src/shared/maintenanceWeek.js");
  const DAY = 86400000, now = Date.UTC(2026, 10, 20), old = now - 30 * DAY;
  const rule = { rule: "schedule_within", params: { days: 2 } };
  assert.equal(breaks(rule, { type: "corrective", status: "triaged", receivedAt: old }, now), true);
  assert.equal(breaks(rule, { type: "corrective", status: "restored", receivedAt: old }, now), false);
  assert.equal(breaks({ rule: "preventive_within_month", params: {} }, { type: "preventive", status: "restored", preventiveDueAt: old }, now), false);
  assert.deepEqual(["reported", "assigned", "waiting_parts", "restored", "completed", "cancelled"].map(stillToDo), [true, true, true, false, false, false]);
});

// ── Every day and hour is read on the sites' clock, never the device's (review 64) ──
// The week was laid out on the clock of the device main runs on. An owner in Paris with sites in Fort-de-France was
// proposed visits at 08:00 Paris time, 03:00 on site, and on a Sunday evening on site the week about to start was
// skipped for the one after.
const FDF = "America/Martinique", PARIS = "Europe/Paris", AKL = "Pacific/Auckland";
// A Friday: the coming week starts on Monday 4 January 2027.
const friday = Date.UTC(2027, 0, 1, 12);

test("the coming week is read on the clock it is given", () => {
  // Sunday 23:30 in Fort-de-France is already Monday in Paris, and Monday afternoon in Auckland.
  const instant = Date.UTC(2027, 0, 4, 3, 30), there = comingWeek(instant, FDF);
  assert.deepEqual([there.key, there.days.at(-1), there.start, there.end], ["2027-01-04", "2027-01-08", Date.UTC(2027, 0, 4, 4), Date.UTC(2027, 0, 9, 4)]);
  assert.deepEqual([comingWeek(instant, PARIS).key, comingWeek(instant, AKL).key], ["2027-01-11", "2027-01-11"]);
  // The rules lay their week on the same clock: the Monday about to start on site is a day of the week they lay out.
  assert.equal(proposeWeek({ now: instant, zone: FDF }).week.key, "2027-01-04");
  assert.equal(layOutWeek({ now: instant, zone: FDF, technicians: ["Ana"], orders: [order("a")], picks: [{ orderId: "a", day: "2027-01-04", technician: "Ana" }] }).ok, true);
});

test("a visit is laid out at 08:00 on the sites' clock, whoever lays it out", () => {
  const orders = [order("a", { priority: "P1" }), order("b", { siteId: "s2", priority: "P2" })];
  const plan = proposeWeek({ now: friday, zone: FDF, technicians: ["Ana"], orders });
  // 08:00 in Fort-de-France is 12:00 UTC; the next visit follows an hour of work and half an hour of travel.
  assert.deepEqual(plan.placed.map((p) => [p.orderId, p.day, p.at]), [["a", "2027-01-04", Date.UTC(2027, 0, 4, 12)], ["b", "2027-01-04", Date.UTC(2027, 0, 4, 13, 30)]]);
  // A day the owner picks is that day on site, laid out by the same rules.
  const moved = layOutWeek({ now: friday, zone: FDF, technicians: ["Ana"], orders, picks: [{ orderId: "a", day: "2027-01-06", technician: "Ana" }, { orderId: "b", day: "2027-01-08", technician: "Ana" }] });
  assert.deepEqual(moved.placed.map((p) => [p.orderId, p.day, p.at]), [["a", "2027-01-06", Date.UTC(2027, 0, 6, 12)], ["b", "2027-01-08", Date.UTC(2027, 0, 8, 12)]]);
});

test("a visit already planned takes the day and the hours it has on site", () => {
  // Ana is on another site on Monday from 08:00 to 10:00 in Fort-de-France: 13:00 to 15:00 in Paris.
  const morning = [{ id: "x", at: Date.UTC(2027, 0, 4, 12), durationMinutes: 120, technician: "Ana", siteId: "s7" }];
  const busy = proposeWeek({ now: friday, zone: FDF, technicians: ["Ana"], existing: morning, orders: [order("a", { priority: "P1" })] });
  // Read on a clock in Paris her morning looked free. It is taken until 10:00 on site, and half an hour of travel follows.
  assert.deepEqual([busy.placed[0].day, busy.placed[0].at], ["2027-01-04", Date.UTC(2027, 0, 4, 14, 30)]);
  // Tuesday 22:30 in Fort-de-France is Wednesday in UTC, in Paris and in Auckland: on site it is Tuesday.
  const evening = [{ id: "y", at: Date.UTC(2027, 0, 6, 2, 30), durationMinutes: 30, technician: "Ana", siteId: "s1" }];
  const joined = proposeWeek({ now: friday, zone: FDF, technicians: ["Ana"], existing: evening, orders: [order("a", { priority: "P4" })] });
  // Ana is already on that site on its Tuesday: the visit joins that day, at 08:00 there.
  assert.deepEqual([joined.placed[0].day, joined.placed[0].at, joined.placed[0].reasons], ["2027-01-05", Date.UTC(2027, 0, 5, 12), ["same_site"]]);
});

test("the same holds on a device in Auckland and in St. John's, and the rules with no zone still read the device", { skip: !!process.env.BONZAI_WEEK_CHILD }, async () => {
  const { spawnSync } = await import("node:child_process"), { fileURLToPath } = await import("node:url");
  const { NODE_TEST_CONTEXT: _context, ...env } = process.env;
  for (const TZ of ["Pacific/Auckland", "America/St_Johns"]) {
    // The whole file: the three tests above name their clock, and every other test here lays its week on the device's.
    const run = spawnSync(process.execPath, ["--test", "--test-reporter=tap", fileURLToPath(import.meta.url)], { env: { ...env, TZ, BONZAI_WEEK_CHILD: "1" }, encoding: "utf8" });
    assert.match(run.stdout, /\n# pass 16\n# fail 0\n/, `${TZ}:\n${run.stdout.slice(-1500)}`);
  }
});
