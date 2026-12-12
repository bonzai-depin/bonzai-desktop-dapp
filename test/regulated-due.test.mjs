// What the owner's brief says of the team's regulated outputs (src/shared/regulatedDue.js). The owner must learn
// that a two-year maintenance, an attestation or a leak check is due without opening three blocks, and must never be
// told something the records do not hold: no power means the rule is not established, no plate means no band.
import test from "node:test";
import assert from "node:assert/strict";
import { regulatedDue, MAINTENANCE_SOON_DAYS, REGULATED_LINES } from "../src/shared/regulatedDue.js";
import { maintenanceStanding } from "../src/shared/maintenanceAttestation.js";

const today = "2026-12-12";
const eq = (assetId, powerKw, more = {}) => ({ assetId, siteId: "s1", equipment: assetId.toUpperCase(), site: "SITE NORD", powerKw, ...more });
const visit = (assetId, date, more = {}) => ({ id: `wo-${assetId}-${date}`, order: `OT-${date}`, assetId, date, technician: "A. Martin", notes: "", here: true, ...more });
const rows = (equipment, orders, prepared = []) => maintenanceStanding({ equipment, orders, prepared, today });
const ids = (list) => list.map((e) => e.assetId);

test("a maintenance is late past its two years, said ahead within sixty days, and silent before", () => {
  assert.equal(MAINTENANCE_SOON_DAYS, 60);
  const due = regulatedDue({ today, rows: rows([eq("late", 12), eq("lastday", 12), eq("soon", 12), eq("edge", 12), eq("far", 12)],
    [visit("late", "2024-12-11"), visit("lastday", "2024-12-12"), visit("soon", "2025-01-15"), visit("edge", "2025-02-10"), visit("far", "2025-02-11")],
    ["late", "lastday", "soon", "edge", "far"].map((a) => ({ workOrderId: `wo-${a}-x` }))) });
  // Due on the 11th, today is the 12th: late. Due today: not late yet, but inside the notice.
  assert.deepEqual(ids(due.maintenance_overdue), ["late"]);
  assert.deepEqual(due.maintenance_overdue[0], { assetId: "late", siteId: "s1", equipment: "LATE", site: "SITE NORD", block: "attestations", lastDate: "2024-12-11", lastOrder: "OT-2024-12-11", dueDate: "2026-12-11", planned: null });
  // Sixty days from the 12th of December is the 10th of February: due that day is said, due the next is not.
  assert.deepEqual(ids(due.maintenance_due_soon), ["lastday", "soon", "edge"]);
  assert.equal(due.maintenance_due_soon.at(-1).dueDate, "2027-02-10");
});

test("an equipment inside the range with no maintenance on record is named; one outside it, or of unknown power, is not", () => {
  const due = regulatedDue({ today, rows: rows([eq("never", 8), eq("big", 120), eq("blind", null)], [visit("big", "2020-01-01"), visit("blind", "2020-01-01")]) });
  assert.deepEqual(ids(due.maintenance_unrecorded), ["never"]);
  // 120 kW is outside the rule; with no power the rule is not established: neither is called late.
  assert.deepEqual([due.maintenance_overdue, due.maintenance_due_soon], [[], []]);
  // The work order proposed for it is due at the end of the notice the brief gives.
  assert.equal(due.maintenance_unrecorded[0].dueDate, "2027-02-10");
});

test("with a work order open for it the team has it in hand: only a late maintenance stays said, with that work order", () => {
  const equipment = [eq("late", 12), eq("soon", 12), eq("never", 12)], orders = [visit("late", "2024-06-01"), visit("soon", "2025-01-15")];
  const prepared = orders.map((o) => ({ workOrderId: o.id }));
  const open = [{ assetId: "late", workOrderId: "p1", order: "OT-9" }, { assetId: "late", workOrderId: "p2", order: "OT-10" }, { assetId: "soon", workOrderId: "p3", order: "OT-11" }, { assetId: "never", workOrderId: "p4", order: "OT-12" }];
  const due = regulatedDue({ today, rows: rows(equipment, orders, prepared), open });
  assert.deepEqual([ids(due.maintenance_due_soon), ids(due.maintenance_unrecorded)], [[], []]);
  // Still late until the visit is done; the first open work order is the one named.
  assert.deepEqual(due.maintenance_overdue.map((e) => [e.assetId, e.planned]), [["late", { workOrderId: "p1", order: "OT-9" }]]);
});

test("an attestation is owed for fifteen days after a visit carried out here, then late, until one is prepared", () => {
  const equipment = [eq("inside", 12), eq("lastday", 12), eq("past", 12), eq("made", 12), eq("archive", 12), eq("blind", null)];
  const orders = [visit("inside", "2026-12-01"), visit("lastday", "2026-11-27"), visit("past", "2026-11-26"), visit("made", "2026-11-01"), visit("archive", "2026-11-01", { here: false }), visit("blind", "2026-12-01")];
  const due = regulatedDue({ today, rows: rows(equipment, orders, [{ workOrderId: "wo-made-2026-11-01", date: "2026-11-02", by: "Camille" }]) });
  // The 27th of November plus fifteen days is the 12th: still inside. The 26th: past.
  assert.deepEqual(ids(due.attestations_to_prepare), ["lastday", "inside"]);
  assert.deepEqual(due.attestations_to_prepare[0], { assetId: "lastday", siteId: "s1", equipment: "LASTDAY", site: "SITE NORD", block: "attestations", lastDate: "2026-11-27", lastOrder: "OT-2026-11-27", workOrderId: "wo-lastday-2026-11-27", attestBy: "2026-12-12" });
  // Prepared: nothing owed. Filed afterwards from an archive: what was handed over then is not known here, so it
  // is not chased. Power unknown: the rule is not established.
  assert.deepEqual(ids(due.attestations_late), ["past"]);
});

test("a leak check is late past the interval its band asks, and named when the dossier holds none", () => {
  const plate = (co2eTonnes, more = {}) => ({ fluid: "R-410A", chargeKg: 10, co2eTonnes, detection: false, sealed: false, ...more });
  const h = (assetId, charge, lastCheck) => ({ ...eq(assetId, 12), charge, lastCheck });
  const due = regulatedDue({ today, rows: [], holders: [
    h("yearly-late", plate(20), "2025-12-11"), h("yearly-ok", plate(20), "2025-12-12"), h("half-late", plate(60), "2026-06-11"), h("quarter-ok", plate(600), "2026-09-12"),
    h("none", plate(20), ""), h("detected", plate(60, { detection: true }), "2026-01-01"), h("below", plate(2), ""), h("sealed", plate(8, { sealed: true }), ""), h("noplate", null, "2020-01-01"), h("nofigure", plate(null), ""),
  ] });
  assert.deepEqual(due.leak_checks_overdue.map((e) => [e.assetId, e.lastDate, e.months, e.dueDate]), [
    // No check on record sorts first: it has no day to wait for.
    ["none", "", 12, ""],
    // Every 12 months under 50 t, every 6 from there, every 3 from 500 t; a detection system doubles the time.
    ["half-late", "2026-06-11", 6, "2026-12-11"],
    ["yearly-late", "2025-12-11", 12, "2026-12-11"],
  ]);
  // Under the threshold, or sealed under 10 t: no check is asked. No plate figure: no band, so nothing is said of
  // its checks; the missing figure is asked for instead, and it is never passed for exempt.
  assert.deepEqual(due.regulated_to_complete.map((e) => [e.assetId, e.needs, e.block, e.missing]), [["nofigure", ["plate"], "fluids", "co2e"], ["noplate", ["plate"], "fluids", "co2e"]]);
});

test("power is asked only of an equipment a record shows to hold refrigerant", () => {
  const equipment = [eq("cooler", null), eq("door", null), eq("both", null)];
  const due = regulatedDue({ today, rows: rows(equipment, []), holders: [{ ...eq("cooler", null), charge: { fluid: "R-32", chargeKg: 3, co2eTonnes: 6 }, lastCheck: today }, { ...eq("both", null), charge: null, lastCheck: "" }] });
  // The door has no power on record either, but nothing shows the rule may cover it: the brief does not ask.
  assert.deepEqual(due.regulated_to_complete.map((e) => [e.assetId, e.needs, e.block]), [["both", ["plate", "power"], "fluids"], ["cooler", ["power"], "attestations"]]);
});

test("without a day to read against, nothing is said; and every line is a list", () => {
  const due = regulatedDue({ today: "", rows: rows([eq("late", 12)], [visit("late", "2020-01-01")]) });
  assert.deepEqual(Object.keys(due), [...REGULATED_LINES]);
  assert.ok(Object.values(due).every((list) => Array.isArray(list) && !list.length));
});
