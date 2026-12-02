import test from "node:test";
import assert from "node:assert/strict";
import { comingWeek, proposeWeek, layOutWeek, WEEK_RULES } from "../src/shared/maintenanceWeek.js";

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
