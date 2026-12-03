import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as portal from "../../../src/main/db/repos/gmaoClientPortal.js";
import { makeCharter } from "../../../src/services/company/charter.js";

// A layout belongs to one client of one team. It adds files in that client's format beside the
// standard ones, and shows that client nothing more than the standard export does.
const { db } = get();
const id = "mappings";
for (const [team, name] of [[id, "Atelier Froid"], ["mappings-other", "Autre"]]) companies.save({ ...makeCharter({ name, mission: "Maintain client sites" }), id: team, name, status: "active", roles: { CEO: { companion: "a" } } });
const acme = ops.saveClient(id, { name: "ACME" }), beta = ops.saveClient(id, { name: "BETA" });
const north = gmao.saveSite(id, { name: "SITE NORD", trigram: "NRD", clientId: acme.id }), south = gmao.saveSite(id, { name: "SITE SUD", trigram: "SUD", clientId: beta.id });
gmao.createWorkOrder(id, { siteId: north.id, title: "Fuite groupe froid", clientOiNumber: "PO-9" });
gmao.createWorkOrder(id, { siteId: south.id, title: "Bruit CTA" });

// Without a layout, only the standard files exist.
let out = portal.exportClientView(id, acme.id, { locale: "fr" });
assert.deepEqual([out.mapping, out.files.mappedWorkbook, !!out.files.workbook], [null, undefined, true]);

const layout = { columns: [{ header: "N° demande", field: "client_reference" }, { header: "Prestataire", fixed: "FROID-01" }, { header: "Objet", field: "title" }, { header: "Statut", field: "status_code" }], delimiter: ";", dateFormat: "dmy", values: { status_code: { received: "PRIS EN COMPTE" } }, savedBy: "Owner" };
assert.throws(() => portal.saveExportMapping(id, acme.id, { columns: [{ header: "Prix", field: "price" }] }), /Unknown export field/);
assert.throws(() => portal.saveExportMapping("mappings-other", acme.id, layout), /Client not found/);
const saved = portal.saveExportMapping(id, acme.id, layout);
assert.deepEqual([saved.columns.length, saved.delimiter, saved.updatedBy], [4, ";", "Owner"]);

out = portal.exportClientView(id, acme.id, { locale: "fr" });
assert.deepEqual(out.files.mappedWorkbook.sheets[1].rows, [["N° demande", "Prestataire", "Objet", "Statut"], ["PO-9", "FROID-01", "Fuite groupe froid", "PRIS EN COMPTE"]]);
assert.equal(out.files.mappedWorkOrdersCsv.csv, "﻿N° demande;Prestataire;Objet;Statut\r\nPO-9;FROID-01;Fuite groupe froid;PRIS EN COMPTE\r\n");
// The standard files are unchanged, and the page shown to the client knows nothing of the layout.
assert.match(out.files.workOrdersCsv.csv, /^﻿reference,client_reference,type,status_code/);
assert.ok(!out.html.includes("FROID-01") && !JSON.stringify(out.view).includes("FROID-01"));
// Another client of the same team keeps the standard export; so does another team.
assert.deepEqual([portal.exportClientView(id, beta.id).mapping, portal.exportMapping("mappings-other", acme.id)], [null, null]);
// Saving again replaces the layout; removing it leaves the standard files only.
portal.saveExportMapping(id, acme.id, { columns: [{ header: "Objet", field: "title" }] });
assert.equal(db.prepare("SELECT count(*) n FROM gmao_export_mappings WHERE company_id=?").get(id).n, 1);
assert.deepEqual(portal.exportClientView(id, acme.id).files.mappedWorkbook.sheets[1].rows[0], ["Objet"]);
assert.throws(() => portal.removeExportMapping("mappings-other", acme.id), /Client not found/);
portal.removeExportMapping(id, acme.id, { removedBy: "Owner" });
assert.equal(portal.exportClientView(id, acme.id).files.mappedWorkbook, undefined);
assert.deepEqual(db.prepare("SELECT action FROM audit_entries WHERE company_id=? AND action LIKE 'gmao.exportMapping%' ORDER BY ts, rowid").all(id).map((e) => e.action), ["gmao.exportMappingSaved", "gmao.exportMappingSaved", "gmao.exportMappingRemoved"]);
console.log("Export mappings passed");
