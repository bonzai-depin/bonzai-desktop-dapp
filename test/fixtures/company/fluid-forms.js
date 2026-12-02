import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as cases from "../../../src/main/db/repos/gmaoCasework.js";
import * as forms from "../../../src/main/db/repos/gmaoFluidForms.js";
import { makeCharter } from "../../../src/services/company/charter.js";

// A refrigerant sheet is prepared from one dossier of one team: the figures on it are the sums
// of that dossier's own records, and preparing it declares nothing to anyone.
const { db } = get();
const id = "fluids";
for (const [team, name] of [[id, "Atelier Froid"], ["fluids-other", "Autre"]]) companies.save({ ...makeCharter({ name, mission: "Maintain client sites" }), id: team, name, status: "active", roles: { CEO: { companion: "a" } } });
const acme = ops.saveClient(id, { name: "ACME", address: "5 avenue Exemple, 13000 Marseille" }), site = gmao.saveSite(id, { name: "SITE NORD", trigram: "NRD", clientId: acme.id });
const unit = gmao.saveAsset(id, { siteId: site.id, equipmentType: "Groupe extérieur", brand: "Marque A", modelReference: "RXS35", serialNumber: "SN-1" });
const order = gmao.createWorkOrder(id, { siteId: site.id, title: "Fuite groupe froid" }), dry = gmao.createWorkOrder(id, { siteId: site.id, title: "Filtres" });
const fluid = (data) => cases.saveRecord(id, { workOrderId: order.id, kind: "fluid", data: { assetId: unit.id, circuit: "Circuit 1", refrigerant: "R-410A", technician: "A. Martin", date: "2026-11-18", leakResult: "repaired", followup: "", ...data } });
fluid({ operation: "leak_test", circuit: "Vanne de service" });
fluid({ operation: "recovered", quantityKg: 0.8 });
fluid({ operation: "added", quantityKg: 1.2 });
fluid({ operation: "added", quantityKg: 0.35 });

// Only dossiers with refrigerant records are offered.
assert.deepEqual(forms.orders(id).map((o) => [o.id, o.site, o.client, o.records]), [[order.id, "SITE NORD", "ACME", 4]]);
assert.deepEqual(forms.orders("fluids-other"), []);

const operator = { name: "Atelier Froid", address: "1 rue de l’Exemple, 75000 Paris", siret: "12345678900012", attestation: "ATT-0001" };
const r = forms.sheets(id, { workOrderId: order.id, operator });
assert.deepEqual([r.form, r.sheets.length], ["15497*04", 1]);
const f = r.sheets[0].fields;
// Quantities are the sums of the dossier's own records; the holder is the client of the site.
assert.deepEqual([f["11_Quantite"], f["11_QDE"], f.Detenteur, f.Equipement_Fluide, f.Case_Fuite_Oui, f.Fuite_Loca_1, f.Case_Rep_Fuite1_realisee, f.Attestation_no],
  ["1,55", "0,8", "ACME, 5 avenue Exemple, 13000 Marseille", "410A", true, "Vanne de service", true, "ATT-0001"]);
assert.match(f.Equipement_ID, /Groupe extérieur · Marque A · RXS35 · n° SN-1/);
assert.ok(r.sheets[0].missing.includes("signatures") && r.sheets[0].missing.includes("holder_siret") && !r.sheets[0].missing.includes("operator"));
// A dossier with no refrigerant record gives no sheet; a wrong SIRET is refused; another team sees nothing.
assert.deepEqual(forms.sheets(id, { workOrderId: dry.id, operator }).sheets, []);
assert.throws(() => forms.sheets(id, { workOrderId: order.id, operator: { ...operator, siret: "123" } }), /14 digits/);
assert.throws(() => forms.sheets("fluids-other", { workOrderId: order.id, operator }), /not found in this team/);
assert.throws(() => forms.notePrepared("fluids-other", { workOrderId: order.id }), /not found in this team/);

// Preparing leaves a trace and nothing else: no message, no delivery, no change to the dossier.
const before = db.prepare("SELECT (SELECT count(*) FROM gmao_outbox WHERE company_id=?) o, (SELECT count(*) FROM gmao_case_records WHERE company_id=?) r, (SELECT updated_at FROM gmao_work_orders WHERE id=?) u").get(id, id, order.id);
forms.notePrepared(id, { workOrderId: order.id, preparedBy: "Owner" });
assert.deepEqual(db.prepare("SELECT (SELECT count(*) FROM gmao_outbox WHERE company_id=?) o, (SELECT count(*) FROM gmao_case_records WHERE company_id=?) r, (SELECT updated_at FROM gmao_work_orders WHERE id=?) u").get(id, id, order.id), before);
assert.deepEqual(db.prepare("SELECT action, status FROM audit_entries WHERE company_id=? AND action='gmao.fluidSheetPrepared'").all(id).map((e) => [e.action, e.status]), [["gmao.fluidSheetPrepared", "prepared"]]);
console.log("Fluid forms passed");
