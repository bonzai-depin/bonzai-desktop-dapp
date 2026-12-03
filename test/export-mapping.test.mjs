import test from "node:test";
import assert from "node:assert/strict";
import { normalizeMapping, mappedRows, mappedCsv, MAPPING_FIELDS } from "../src/shared/exportMapping.js";

// A client who has to retype our export into their own tool stops reading it. Their layout is
// described once and every export follows it; but a layout only rearranges what that client may
// already see, and never guesses another vendor's format.
const orders = [
  { reference: "OT-1", clientReference: "PO-9", type: "preventive", state: "received", siteCode: "NRD", site: "SITE NORD", location: "Bât. A", equipment: "Groupe 1", title: "Visite; trimestrielle", requestedOn: "2026-11-02", plannedOn: "2026-11-18", finishedOn: "", closedOn: "" },
  { reference: "OT-2", clientReference: "", type: "corrective", state: "finished", siteCode: "NRD", site: "SITE NORD", location: "", equipment: "", title: "=SUM(A1)", requestedOn: "2026-11-03", plannedOn: "2026-11-04", finishedOn: "2026-11-05", closedOn: "" },
];
const mapping = {
  columns: [{ header: "N° demande", field: "client_reference" }, { header: "Prestataire", fixed: "FROID-01" }, { header: "Objet", field: "title" }, { header: "Nature", field: "type" }, { header: "Statut", field: "status_code" }, { header: "Date prévue", field: "planned_on" }, { header: "Fin", field: "finished_on" }],
  dateFormat: "dmy", delimiter: ";",
  values: { type: { preventive: "PREV", corrective: "CUR" }, status_code: { finished: "TERMINE", unknown_state: "x" } },
};

test("the client's columns, order, dates and words are applied to the rows they may already see", () => {
  assert.deepEqual(mappedRows(orders, mapping, "fr"), [
    ["N° demande", "Prestataire", "Objet", "Nature", "Statut", "Date prévue", "Fin"],
    ["PO-9", "FROID-01", "Visite; trimestrielle", "PREV", "received", "18/11/2026", ""],
    ["", "FROID-01", "=SUM(A1)", "CUR", "TERMINE", "04/11/2026", "05/11/2026"],
  ]);
  // A state the client gave no word for keeps the standard code, so their import never meets a blank.
  assert.equal(mappedRows(orders, { ...mapping, dateFormat: "mdy" }, "fr")[1][5], "11/18/2026");
  assert.equal(mappedRows(orders, { columns: [{ header: "Planned", field: "planned_on" }] }, "en")[1][0], "2026-11-18");
});

test("the delimited file uses their separator, quotes what contains it and neutralises formulas", () => {
  const lines = mappedCsv(orders, mapping, "fr").split("\r\n");
  assert.equal(lines[0], "﻿N° demande;Prestataire;Objet;Nature;Statut;Date prévue;Fin");
  assert.equal(lines[1], 'PO-9;FROID-01;"Visite; trimestrielle";PREV;received;18/11/2026;');
  assert.equal(lines[2], ";FROID-01;'=SUM(A1);CUR;TERMINE;04/11/2026;05/11/2026");
  assert.equal(mappedCsv(orders, { ...mapping, delimiter: "\t" }, "fr").split("\r\n")[1].split("\t").length, 7);
});

test("a layout cannot name a field the client view does not carry, nor be ambiguous", () => {
  // The export fields are the standard ones: no price, technician or internal note can be mapped.
  assert.ok(!MAPPING_FIELDS.some((f) => /price|cost|technician|note|margin/.test(f)));
  assert.throws(() => normalizeMapping({ columns: [{ header: "Prix", field: "price" }] }), /Unknown export field/);
  assert.throws(() => normalizeMapping({ columns: [] }), /at least one column/);
  assert.throws(() => normalizeMapping({ columns: [{ header: " ", field: "title" }] }), /needs a name/);
  assert.throws(() => normalizeMapping({ columns: [{ header: "Objet", field: "title" }, { header: "objet", field: "site" }] }), /same name/);
  assert.throws(() => normalizeMapping({ columns: [{ header: "Code", fixed: "X" }] }), /at least one field/);
  assert.throws(() => normalizeMapping({ columns: Array.from({ length: 31 }, (_, i) => ({ header: `c${i}`, field: "title" })) }), /30 columns/);
  const m = normalizeMapping({ ...mapping, dateFormat: "weird", delimiter: "|" });
  assert.deepEqual([m.dateFormat, m.delimiter, m.values.status_code], ["iso", ",", { finished: "TERMINE" }]);
});
