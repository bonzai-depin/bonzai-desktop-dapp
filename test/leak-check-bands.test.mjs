import test from "node:test";
import assert from "node:assert/strict";
import { leakBand, normalizeCharge, ANNEX_II_SECTION_1, LEAK_BANDS } from "../src/shared/leakCheckBands.js";

// Regulation (EU) 2024/573, Article 5, read on EUR-Lex on 11 December 2026. How often an equipment is checked for
// leaks depends on what it holds. The owner answers for it, so the band must come from the plate's own figures and
// from nothing guessed: an equipment whose figure is missing has no band, and is never placed under the threshold.
const band = (charge) => { const b = leakBand(charge); return [b.band, b.months, b.missing]; };

test("a gas of Annex I is banded by its tonnes of CO2 equivalent: 5, 50 and 500", () => {
  const at = (co2eTonnes, more = {}) => band({ fluid: "R-410A", chargeKg: 3, co2eTonnes, ...more });
  assert.deepEqual([at(0), at(4.99), at(5), at(49.99), at(50), at(499.99), at(500), at(2000)],
    [["below", null, null], ["below", null, null], ["a", 12, null], ["a", 12, null], ["b", 6, null], ["b", 6, null], ["c", 3, null], ["c", 3, null]]);
  // A leakage detection system doubles the time between two checks.
  assert.deepEqual([at(5, { detection: true }), at(50, { detection: true }), at(500, { detection: true }), at(4, { detection: true })],
    [["a", 24, null], ["b", 12, null], ["c", 6, null], ["below", null, null]]);
  assert.deepEqual(LEAK_BANDS.map((b) => b[0]), ["below", "a", "b", "c"]);
});

test("a gas of Annex II, Section 1 is banded by its kilograms: 1, 10 and 100", () => {
  const at = (chargeKg, more = {}) => band({ fluid: "R-1234yf", chargeKg, ...more });
  assert.deepEqual([at(0.99), at(1), at(9.99), at(10), at(99.99), at(100)],
    [["below", null, null], ["a", 12, null], ["a", 12, null], ["b", 6, null], ["b", 6, null], ["c", 3, null]]);
  assert.deepEqual(at(10, { detection: true }), ["b", 12, null]);
  // Its tonnage does not band it, however it is written, and the other designations of the section read alike.
  assert.deepEqual([band({ fluid: "r 1234ze", co2eTonnes: 900 }), band({ fluid: "R1233zd", chargeKg: 120, co2eTonnes: 0 })], [[null, null, "kg"], ["c", 3, null]]);
  assert.deepEqual(leakBand({ fluid: "R-1234YF", chargeKg: 4 }).basis, "kg");
  assert.ok(ANNEX_II_SECTION_1.includes("1336MZZ") && !ANNEX_II_SECTION_1.includes("410A") && !ANNEX_II_SECTION_1.includes("32"));
});

test("hermetically sealed and labelled, an equipment is not checked under 10 tonnes or 2 kilograms", () => {
  assert.deepEqual([band({ fluid: "R-134a", co2eTonnes: 9.99, sealed: true }), band({ fluid: "R-134a", co2eTonnes: 10, sealed: true }), band({ fluid: "R-134a", co2eTonnes: 9.99 })],
    [["below", null, null], ["a", 12, null], ["a", 12, null]]);
  assert.deepEqual([band({ fluid: "R-1234yf", chargeKg: 1.99, sealed: true }), band({ fluid: "R-1234yf", chargeKg: 2, sealed: true })], [["below", null, null], ["a", 12, null]]);
  // Being sealed changes nothing higher up.
  assert.deepEqual([band({ fluid: "R-404A", co2eTonnes: 60, sealed: true }), band({ fluid: "R-404A", co2eTonnes: 600, sealed: true, detection: true })], [["b", 6, null], ["c", 6, null]]);
});

test("with the plate's figure missing there is no band, and the missing figure is named", () => {
  // The charge in kg alone does not band an Annex I gas: no tonnage is worked out from a table of gases.
  assert.deepEqual([band({ fluid: "R-410A", chargeKg: 12 }), band({}), band(), band({ fluid: "Fréon", chargeKg: 2 }), band({ fluid: "R-1234yf", co2eTonnes: 0.001 })],
    [[null, null, "co2e"], [null, null, "co2e"], [null, null, "co2e"], [null, null, "co2e"], [null, null, "kg"]]);
  // Zero is a figure the owner entered (a gas the regulation does not count), not a missing one.
  assert.deepEqual(band({ fluid: "R-290", co2eTonnes: 0 }), ["below", null, null]);
});

test("the plate's figures are kept as numbers, zero or more, however they are typed", () => {
  assert.deepEqual(normalizeCharge({ fluid: "  R-410A ", chargeKg: "12,5", co2eTonnes: " 26.1 ", detection: true, sealed: "yes" }), { fluid: "R-410A", chargeKg: 12.5, co2eTonnes: 26.1, detection: true, sealed: false });
  assert.deepEqual(normalizeCharge({ chargeKg: "", co2eTonnes: null }), { fluid: "", chargeKg: null, co2eTonnes: null, detection: false, sealed: false });
  assert.deepEqual(normalizeCharge({ chargeKg: 0, co2eTonnes: 0 }), { fluid: "", chargeKg: 0, co2eTonnes: 0, detection: false, sealed: false });
  for (const bad of [{ chargeKg: "-1" }, { chargeKg: "douze" }, { co2eTonnes: -0.5 }, { co2eTonnes: "12 t" }, { chargeKg: Infinity }]) assert.throws(() => normalizeCharge(bad), /is a number, zero or more/, JSON.stringify(bad));
});
