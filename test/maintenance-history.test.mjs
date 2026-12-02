import test from "node:test";
import assert from "node:assert/strict";
import { repeatFailures, deadlineDrift, lateAcknowledgements, HISTORY_RULES } from "../src/shared/maintenanceHistory.js";

const HOUR = 3600000, DAY = 24 * HOUR, now = new Date(2026, 10, 20, 12).getTime();
let n = 0;
const order = (extra = {}) => ({ id: `o${++n}`, type: "corrective", status: "completed", siteId: "s1", assetId: null, clientId: "c1", receivedAt: now - 10 * DAY, ...extra });

test("a machine that failed three times in six months is named with those failures", () => {
  const cta = [order({ assetId: "cta", receivedAt: now - 5 * DAY }), order({ assetId: "cta", receivedAt: now - 60 * DAY }), order({ assetId: "cta", receivedAt: now - 170 * DAY })];
  const others = [
    order({ assetId: "cta", receivedAt: now - 200 * DAY }), // too old to count
    order({ assetId: "cta", type: "preventive" }), // a visit is not a failure
    order({ assetId: "cta", status: "cancelled" }), // nor is a cancelled request
    order({ assetId: "gf" }), order({ assetId: "gf" }), // twice is not yet a pattern
    ...Array.from({ length: 4 }, () => order({ siteId: "s2" })), // four on a site with no machine named: below five
  ];
  assert.deepEqual(repeatFailures([...cta, ...others], now), [{ assetId: "cta", siteId: "s1", count: 3, orderIds: cta.map((o) => o.id) }]);
  const site = Array.from({ length: 5 }, (_, i) => order({ siteId: "s3", receivedAt: now - i * DAY }));
  assert.deepEqual(repeatFailures(site, now).map((g) => [g.assetId, g.siteId, g.count]), [[null, "s3", 5]]);
  assert.deepEqual(repeatFailures([], now), []);
});

test("open work is drifting when its deadline is within two days and no visit comes before it", () => {
  const soon = order({ status: "reported", deadline: now + 20 * HOUR }), plannedLate = order({ status: "assigned", deadline: now + 30 * HOUR, scheduledAt: now + 40 * HOUR });
  const rest = [
    order({ status: "assigned", deadline: now + 30 * HOUR, scheduledAt: now + 10 * HOUR }), // a visit is planned in time
    order({ status: "reported", deadline: now + 72 * HOUR }), // not close yet
    order({ status: "reported", deadline: now - HOUR }), // already passed: overdue, not drifting
    order({ status: "completed", deadline: now + 5 * HOUR }),
    order({ status: "reported", deadline: null }),
    order({ type: "preventive", status: "reported", deadline: now + 5 * HOUR }),
  ];
  assert.deepEqual(deadlineDrift([plannedLate, ...rest, soon], now), [
    { orderId: soon.id, deadline: now + 20 * HOUR, hoursLeft: 20, planned: null },
    { orderId: plannedLate.id, deadline: now + 30 * HOUR, hoursLeft: 30, planned: now + 40 * HOUR },
  ]);
  assert.equal(HISTORY_RULES.driftHours, 48);
});

test("a client is acknowledged late only against the owner's own instruction, and regularly", () => {
  const at = (days, ackAfterHours) => order({ clientId: "acme", receivedAt: now - days * DAY, acknowledgedAt: ackAfterHours == null ? null : now - days * DAY + ackAfterHours * HOUR });
  const late = [at(3, 9), at(8, 30), at(20, null)], onTime = [at(5, 1), at(6, 3)];
  const fresh = order({ clientId: "acme", receivedAt: now - HOUR, acknowledgedAt: null }); // still within its four hours
  const zeta = Array.from({ length: 4 }, () => order({ clientId: "zeta", receivedAt: now - 3 * DAY, acknowledgedAt: null })); // no instruction covers this client
  const hours = (clientId) => (clientId === "acme" ? 4 : null);
  assert.deepEqual(lateAcknowledgements([...late, ...onTime, fresh, ...zeta], hours, now), [{ clientId: "acme", hours: 4, late: 3, total: 5, orderIds: late.map((o) => o.id) }]);
  // Two late ones are not a habit; three out of seven are not half.
  assert.deepEqual(lateAcknowledgements([late[0], late[1], ...onTime], hours, now), []);
  assert.deepEqual(lateAcknowledgements([...late, ...onTime, at(9, 1), at(10, 2)], hours, now), []);
  // Older than ninety days no longer counts.
  assert.deepEqual(lateAcknowledgements([at(100, 30), at(110, 30), at(120, 30)], hours, now), []);
});
