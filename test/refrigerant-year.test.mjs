import test from "node:test";
import assert from "node:assert/strict";
import { refrigerantYear, recordYear, yearLines, toCsv, UNCOUNTED_REASONS } from "../src/shared/refrigerantYear.js";
import { companyScreenMessages } from "../src/i18n/screen-company.js";

// The owner keeps the refrigerant register and makes the yearly declaration. The team prepares the year's figures
// from what the dossiers record. A figure the owner files must be one they can trace: each carries its records, and
// a record that cannot be counted is named, because a silent zero would be declared as "nothing was charged".
let n = 0;
const rec = (extra = {}) => ({ id: `r${++n}`, workOrderId: "w1", order: "OT-2026-014", site: "Siège", assetId: "a1", equipment: "NRD-001 · Groupe extérieur", circuit: "Circuit 1", refrigerant: "R-410A", operation: "added", quantityKg: 1.2, date: "2026-03-10", leakResult: "unknown", ...extra });

test("a year's charges and recoveries are summed fluid by fluid, each figure with the records it comes from", () => {
  const year = refrigerantYear({ year: 2026, records: [
    rec({ id: "c1" }), rec({ id: "c2", quantityKg: 0.35, date: "2026-11-18", order: "OT-2026-090" }),
    rec({ id: "v1", operation: "recovered", quantityKg: 0.8, date: "2026-11-18", order: "OT-2026-090" }),
    rec({ id: "c3", refrigerant: "r32", quantityKg: 0.9, date: "2026-06-02", order: "OT-2026-040", assetId: "a2", equipment: "SUD-004 · Split" }),
    // The same fluid written three ways is one fluid.
    rec({ id: "c4", refrigerant: "R 32", quantityKg: 0.1, date: "2026-06-03", order: "OT-2026-041" }),
    // Another year's operations are not this year's.
    rec({ id: "old", date: "2025-12-31", quantityKg: 9 }), rec({ id: "next", date: "2027-01-01", quantityKg: 9 }),
  ] });
  assert.deepEqual(year.fluids.map((f) => [f.fluid, f.chargedKg, f.recoveredKg, f.charged.map((c) => c.id), f.recovered.map((c) => c.id)]), [
    ["32", 1, 0, ["c3", "c4"], []],
    ["410A", 1.55, 0.8, ["c1", "c2"], ["v1"]],
  ]);
  // A citation says where the figure is: the dossier, the site, the equipment, the day, the mass.
  assert.deepEqual(year.fluids[1].charged[1], { id: "c2", workOrderId: "w1", order: "OT-2026-090", site: "Siège", equipment: "NRD-001 · Groupe extérieur", circuit: "Circuit 1", operation: "added", date: "2026-11-18", kg: 0.35 });
  assert.deepEqual([year.year, year.checks, year.uncounted, year.thresholds], ["2026", [], [], []]);
  // Each figure is the sum of what it cites, to the milligram, with no float drift.
  const drift = refrigerantYear({ year: 2026, records: [0.1, 0.2, 0.000001].map((quantityKg) => rec({ quantityKg })) }).fluids[0];
  assert.equal(drift.chargedKg, 0.300001);
  assert.equal(drift.charged.reduce((sum, c) => sum + Math.round(c.kg * 1e6), 0) / 1e6, drift.chargedKg);
});

test("leak checks are counted on the equipment they were made on, with what each found", () => {
  const year = refrigerantYear({ year: "2026", records: [
    rec({ id: "k1", operation: "leak_test", quantityKg: null, date: "2026-02-01", leakResult: "not_found" }),
    rec({ id: "k2", operation: "leak_test", quantityKg: null, date: "2026-08-01", leakResult: "found" }),
    rec({ id: "k3", operation: "leak_test", quantityKg: null, date: "2026-08-20", leakResult: "repaired" }),
    rec({ id: "k4", operation: "leak_test", quantityKg: null, date: "2026-05-05", leakResult: "unknown", assetId: "a2", equipment: "SUD-004 · Split", site: "Agence Sud" }),
    rec({ id: "k5", operation: "leak_test", quantityKg: null, date: "2025-05-05", leakResult: "found" }),
  ] });
  assert.deepEqual(year.checks.map((c) => [c.site, c.equipment, c.made, c.leaks, c.repaired, c.records.map((r) => [r.id, r.date, r.result])]), [
    ["Agence Sud", "SUD-004 · Split", 1, 0, 0, [["k4", "2026-05-05", "unknown"]]],
    ["Siège", "NRD-001 · Groupe extérieur", 3, 2, 1, [["k1", "2026-02-01", "not_found"], ["k2", "2026-08-01", "found"], ["k3", "2026-08-20", "repaired"]]],
  ]);
  assert.deepEqual(year.fluids, [], "a leak check charges and recovers nothing");
});

test("a record that cannot be counted is named with its reason, never counted as zero", () => {
  const year = refrigerantYear({ year: 2026, records: [
    rec({ id: "ok" }),
    rec({ id: "nodate", date: "" }), rec({ id: "notaday", date: "2026-02-30" }), rec({ id: "words", date: "mars 2026" }),
    rec({ id: "freon", refrigerant: "Fréon", order: "OT-2026-020" }), rec({ id: "nomass", quantityKg: null }), rec({ id: "zero", operation: "recovered", quantityKg: 0 }),
    rec({ id: "loose", operation: "leak_test", quantityKg: null, assetId: null, equipment: "", leakResult: "found" }),
    rec({ id: "other", operation: "inspection" }),
  ] });
  // Only the record that can be counted is in the figure.
  assert.deepEqual(year.fluids.map((f) => [f.fluid, f.chargedKg, f.charged.map((c) => c.id)]), [["410A", 1.2, ["ok"]]]);
  assert.deepEqual(year.checks, [], "a check on no equipment is not counted against any");
  assert.deepEqual(year.uncounted.map((u) => [u.id, u.reason]), [["nodate", "undated"], ["notaday", "undated"], ["words", "undated"], ["freon", "fluid"], ["nomass", "quantity"], ["zero", "quantity"], ["loose", "equipment"]]);
  assert.deepEqual([year.uncounted[3].said, year.uncounted[3].order, year.uncounted[0].date], ["Fréon", "OT-2026-020", ""]);
  assert.ok(year.uncounted.every((u) => UNCOUNTED_REASONS.includes(u.reason)));
  // A record with no day belongs to no year: it is named under every year, so no year's figures pass for complete.
  assert.deepEqual(refrigerantYear({ year: 2019, records: [rec({ id: "nodate", date: "" }), rec({ id: "ok" })] }).uncounted.map((u) => u.id), ["nodate"]);
  assert.deepEqual([recordYear({ date: "2026-12-31" }), recordYear({ date: "2026-13-01" }), recordYear({}), recordYear(null)], ["2026", "", "", ""]);
  // Nothing recorded is an empty year, not an error.
  assert.deepEqual(refrigerantYear({ year: 2026 }), { year: "2026", thresholds: [], fluids: [], checks: [], uncounted: [] });
});

test("the year's leak checks are set against each equipment's charge threshold; one with no figure stands in no band", () => {
  const check = (id, date, more = {}) => rec({ id, operation: "leak_test", quantityKg: null, date, leakResult: "not_found", ...more });
  const year = refrigerantYear({ year: 2026,
    records: [check("k1", "2026-02-01"), check("k2", "2026-08-01"), check("k3", "2026-05-05", { assetId: "a2" }), check("k0", "2025-08-01"), check("k4", "2026-04-04", { assetId: "a5" })],
    equipment: [
      { assetId: "a2", equipment: "SUD-004 · Split", site: "Agence Sud", charge: null },
      { assetId: "a4", equipment: "CAV-001 · Vitrine", site: "Siège", charge: { fluid: "R-134a", chargeKg: 0.4, co2eTonnes: 0.57, sealed: true } },
      { assetId: "a1", equipment: "NRD-001 · Groupe extérieur", site: "Siège", charge: { fluid: "R-410A", chargeKg: 30, co2eTonnes: 62.6, detection: true } },
      { assetId: "a3", equipment: "TOI-002 · Rooftop", site: "Siège", charge: { fluid: "R-32", chargeKg: 9, co2eTonnes: 6.1 } },
      { assetId: "a5", equipment: "LAB-001 · Refroidisseur", site: "Siège", charge: { fluid: "R-1234ze", co2eTonnes: 0.01 } },
      { equipment: "no id" },
    ] });
  assert.deepEqual(year.thresholds.map((t) => [t.assetId, t.band, t.basis, t.months, t.missing, t.made, t.records.map((r) => r.id)]), [
    ["a1", "b", "co2e", 12, null, 2, ["k1", "k2"]],
    // Not checked this year: a fact about the records, said as zero checks on a named equipment.
    ["a3", "a", "co2e", 12, null, 0, []],
    ["a4", "below", "co2e", null, null, 0, []],
    // No figure on record: no band, the missing figure named, and its checks still shown.
    ["a2", null, "co2e", null, "co2e", 1, ["k3"]],
    ["a5", null, "kg", null, "kg", 1, ["k4"]],
  ]);
  // The plate's figures are carried as entered, for the owner to check against the plate.
  assert.deepEqual([year.thresholds[0].fluid, year.thresholds[0].chargeKg, year.thresholds[0].co2eTonnes, year.thresholds[0].detection, year.thresholds[0].sealed, year.thresholds[0].site], ["R-410A", 30, 62.6, true, false, "Siège"]);
  // The export gives each equipment its line, with no band where there is none.
  assert.deepEqual(yearLines(year).filter((l) => l.kind === "equipment").map((l) => [l.equipment, l.fluid, l.kg, l.co2eTonnes, l.band, l.months, l.missing, l.made]), [
    ["NRD-001 · Groupe extérieur", "410A", 30, 62.6, "b", 12, null, 2], ["TOI-002 · Rooftop", "32", 9, 6.1, "a", 12, null, 0], ["CAV-001 · Vitrine", "134A", 0.4, 0.57, "below", null, null, 0],
    ["SUD-004 · Split", "", null, null, null, null, "co2e", 1], ["LAB-001 · Refroidisseur", "1234ZE", null, 0.01, null, null, "kg", 1],
  ]);
});

test("the export lists each total above the records it is the sum of, then the checks, then what was not counted", () => {
  const lines = yearLines(refrigerantYear({ year: 2026, records: [
    rec({ id: "c1" }), rec({ id: "c2", quantityKg: 0.35 }), rec({ id: "v1", operation: "recovered", quantityKg: 0.8 }),
    rec({ id: "k1", operation: "leak_test", quantityKg: null, leakResult: "repaired", circuit: "Vanne" }),
    rec({ id: "u1", date: "" }), rec({ id: "u2", refrigerant: "gaz" }),
  ] }));
  assert.deepEqual(lines.map((l) => [l.kind, l.fluid || "", l.operation, l.kg ?? "", l.result || "", l.reason || ""]), [
    ["total", "410A", "added", 1.55, "", ""], ["operation", "410A", "added", 1.2, "", ""], ["operation", "410A", "added", 0.35, "", ""],
    ["total", "410A", "recovered", 0.8, "", ""], ["operation", "410A", "recovered", 0.8, "", ""],
    ["check", "", "leak_test", "", "repaired", ""],
    ["uncounted", "", "added", "", "", "undated"], ["uncounted", "", "added", "", "", "fluid"],
  ]);
  // A line that is not counted carries no mass, so no sum over the file can take it in.
  assert.ok(lines.filter((l) => l.kind === "uncounted").every((l) => !("kg" in l)));
  assert.deepEqual([lines[1].order, lines[1].site, lines[1].equipment, lines[5].circuit, lines.at(-1).said], ["OT-2026-014", "Siège", "NRD-001 · Groupe extérieur", "Vanne", "gaz"]);
  assert.deepEqual(yearLines(), []);
});

test("the file opens in a spreadsheet as written: accents kept, a separator inside a cell quoted, no cell read as a formula", () => {
  // A site or an equipment is named by people, and by the workbooks they import: "=…" in a name must stay a name.
  const rows = [["Équipement", "Quantité (kg)"], ["Groupe; toiture", "1,5"], ['dit "le gros"', ""], ['=HYPERLINK("x")', "+33 1"], ["-12 °C", "@site"]];
  assert.deepEqual(toCsv(rows).split("\r\n"), [
    "\uFEFFÉquipement;Quantité (kg)",
    '"Groupe; toiture";1,5',
    '"dit ""le gros""";',
    `"'=HYPERLINK(""x"")";'+33 1`,
    "'-12 °C;'@site",
    "",
  ]);
  assert.equal(toCsv([["a,b", "c;d"]], ","), '\uFEFF"a,b",c;d\r\n');
});

test("the export's column titles and line kinds are whole in every language", () => {
  const locales = Object.keys(companyScreenMessages);
  assert.ok(locales.length >= 7);
  for (const locale of locales) {
    const words = companyScreenMessages[locale].companyScreen;
    assert.deepEqual([words.fluidCsvColumns.split("|").length, words.fluidCsvKinds.split("|").length], [15, 5], locale);
    assert.ok([...words.fluidCsvColumns.split("|"), ...words.fluidCsvKinds.split("|")].every((w) => w.trim() === w && w.length > 0), locale);
  }
});
