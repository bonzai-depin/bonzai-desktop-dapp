import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dayOf, localDay, addDays, addMonths, daysBetween, instantOf, localInput, isDay } from "../src/shared/calendarDay.js";
import { purchasingStanding, grantsStanding } from "../src/shared/tradeOutcomes.js";

// A day a person typed is a calendar day. The customers are in the overseas departments: a request
// needed on 3 December and received on 3 December at 09:00 is on time in Fort-de-France as in Paris.
// These tests run in the machine's zone and again in America/Martinique (UTC-4) and Pacific/Kiritimati (UTC+14).
const ZONES = ["America/Martinique", "Pacific/Kiritimati"];

test("a stored day reads as the same calendar day in every zone", () => {
  assert.equal(dayOf("2026-12-03"), "2026-12-03");
  // What a date field stored before days were kept as days: midnight UTC of the day typed.
  assert.equal(dayOf(Date.UTC(2026, 11, 3)), "2026-12-03");
  // An instant is the day it falls on where the device is.
  assert.equal(dayOf(new Date(2026, 11, 3, 9).getTime()), "2026-12-03");
  assert.equal(dayOf(new Date(2026, 11, 3, 23, 50).getTime()), "2026-12-03");
  assert.deepEqual([dayOf(null), dayOf(""), dayOf(0), dayOf("soon")], [null, null, null, null]);
  assert.deepEqual([isDay("2026-02-30"), isDay("2026-02-28")], [false, true]);
  assert.equal(addDays("2026-12-30", 3), "2027-01-02");
  // The 12-month filing window of a grant: the same day a year on, or the month's last day when that day does not exist.
  assert.deepEqual([addMonths("2025-12-15", 12), addMonths("2026-01-31", 1), addMonths("2028-02-29", 12)], ["2026-12-15", "2026-02-28", "2029-02-28"]);
  // Across a clock change the count of days does not move.
  assert.deepEqual([addDays("2027-03-27", 1), daysBetween("2027-03-27", "2027-03-29"), addDays("2027-10-30", 2)], ["2027-03-28", 2, "2027-11-01"]);
});

test("a part needed on a day and received that morning is on time, and an order is not late on the morning of its day", () => {
  const order = (request) => ({ id: "o1", requestId: request.id, quoteId: "q1", number: "PO-2026-00001", totalCents: 100, approvals: [{ decision: "approved", approverName: "Manager" }] });
  for (const needed of [{ neededDay: "2026-12-03" }, { neededAt: Date.UTC(2026, 11, 3) }]) {
    const request = { id: "r1", title: "Pompe", status: "received", selectedQuoteId: "q1", createdAt: new Date(2026, 10, 25, 9).getTime(), ...needed };
    const received = new Date(2026, 11, 3, 9).getTime(), now = new Date(2026, 11, 4, 10).getTime();
    const snap = { requests: [request], quotes: [{ id: "q1", evidenceReference: "q.pdf" }], orders: [order(request)], receipts: [{ id: "b1", orderId: "o1", receivedAt: received, receivedDay: localDay(received) }], invoices: [], payments: [] };
    assert.deepEqual([purchasingStanding(snap, now).outcome.received.onTime, purchasingStanding(snap, now).outcome.received.late], [1, 0], JSON.stringify(needed));
    // The delivery note is dated the 4th although it was typed later: late by its own day, not by the typing.
    snap.receipts[0].receivedDay = "2026-12-04";
    assert.equal(purchasingStanding(snap, now).outcome.received.late, 1);
  }
  const waiting = { id: "r2", title: "Vanne", status: "ordered", selectedQuoteId: "q1", neededAt: Date.UTC(2026, 11, 6), createdAt: 1 };
  const snap = { requests: [waiting], quotes: [], orders: [order(waiting)], receipts: [], invoices: [], payments: [] };
  assert.deepEqual(purchasingStanding(snap, new Date(2026, 11, 6, 0, 6).getTime()).lines.watch, [], "six minutes into its day, the order is not late");
  assert.deepEqual(purchasingStanding(snap, new Date(2026, 11, 6, 23, 50).getTime()).lines.watch, []);
  assert.deepEqual(purchasingStanding(snap, new Date(2026, 11, 7, 0, 6).getTime()).lines.watch.map((l) => l.code), ["orders_late"]);
});

test("a grant's filing day is missed the day after, never during it", () => {
  const dossier = { id: "d", title: "PAC", beneficiary: "Mme Robert", stage: "documents", dueDate: "2026-12-06", offerAcceptedDay: "2026-06-01", quoteSignedDay: "2026-06-03", history: [] };
  const codes = (now) => grantsStanding({ dossiers: [dossier] }, now).lines.watch.map((l) => l.code);
  assert.deepEqual(codes(new Date(2026, 11, 6, 23, 50).getTime()), ["grants_due_soon"]);
  assert.deepEqual(codes(new Date(2026, 11, 7, 0, 6).getTime()), ["grants_due_passed"]);
});

test("a deadline typed in local time comes back as typed, however often it is saved", () => {
  let stored = new Date(instantOf("2026-12-10T11:00")).toISOString();
  for (let i = 0; i < 3; i++) stored = new Date(instantOf(localInput(Date.parse(stored)))).toISOString();
  assert.equal(localInput(Date.parse(stored)), "2026-12-10T11:00");
  assert.equal(Date.parse(stored), new Date(2026, 11, 10, 11).getTime());
  assert.deepEqual([instantOf(""), instantOf("tomorrow"), localInput(null)], [null, null, ""]);
});

test("the same day tests hold in Martinique and at the date line", { skip: !!process.env.BONZAI_ZONE_CHILD }, () => {
  // A run started from inside the test runner inherits its context and reports nothing, pass or fail: these runs
  // passed without running. The child gets no context, and must say it ran the four tests above.
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  for (const TZ of ZONES) {
    const run = spawnSync(process.execPath, ["--test", fileURLToPath(import.meta.url)], { env: { ...env, TZ, BONZAI_ZONE_CHILD: "1" }, encoding: "utf8" });
    assert.equal(run.status, 0, `${TZ}\n${run.stdout}\n${run.stderr}`);
    assert.match(run.stdout, /pass 4\b[\s\S]*fail 0\b/, `${TZ}\n${run.stdout}`);
  }
});
