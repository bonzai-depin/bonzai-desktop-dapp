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
// ── The year's figures: counted from every dossier of the team, each with its records ────────────────────────────
// The owner files the yearly declaration and keeps the register; the team prepares the figures. A figure must be
// traceable to its operations, and an operation that cannot be counted must be named: left out in silence, the
// year would read "nothing more was charged".
const second = gmao.createWorkOrder(id, { siteId: site.id, title: "Mise en service split" }), split = gmao.saveAsset(id, { siteId: site.id, equipmentType: "Split", brand: "Marque B" });
const on = (workOrderId, data) => cases.saveRecord(id, { workOrderId, kind: "fluid", data: { assetId: split.id, circuit: "Liaison", refrigerant: "R32", technician: "B. Leroy", leakResult: "repaired", followup: "", ...data } });
on(second.id, { operation: "added", quantityKg: 0.9, date: "2026-06-02" });
on(second.id, { operation: "recovered", quantityKg: 2, date: "2025-12-30", refrigerant: "R-410A" });
// As an archive import leaves them: one with no day, one whose fluid is a word and not a designation.
const archived = (key, data) => db.prepare("INSERT INTO gmao_case_records(id,company_id,work_order_id,site_id,kind,data,revision,created_at,updated_at) VALUES(?,?,?,?,'fluid',?,1,1,1)").run(key, id, second.id, null, JSON.stringify({ assetId: split.id, circuit: "Liaison", operation: "added", quantityKg: 0.4, ...data }));
archived("undated", { refrigerant: "R-32", date: null });
archived("vague", { refrigerant: "Fréon", date: "2026-07-01" });
// Two operations written in the same instant: they are cited in the order they were written, not by their ids.
archived("z-first", { refrigerant: "R-32", date: "2026-09-01", quantityKg: 0.1 });
archived("a-second", { refrigerant: "R-32", date: "2026-09-01", quantityKg: 0.2 });
const state = () => JSON.stringify(db.prepare("SELECT id, data, updated_at FROM gmao_case_records WHERE company_id=? ORDER BY id").all(id)) + db.prepare("SELECT count(*) n FROM audit_entries WHERE company_id=?").get(id).n + db.prepare("SELECT count(*) n FROM gmao_outbox WHERE company_id=?").get(id).n;
const untouched = state(), y = forms.year(id, { year: 2026 });
assert.deepEqual([y.year, y.years], ["2026", ["2026", "2025"]]);
assert.deepEqual(y.fluids.map((f) => [f.fluid, f.chargedKg, f.recoveredKg, f.charged.map((c) => [c.workOrderId, c.kg, c.date]), f.recovered.map((c) => [c.workOrderId, c.kg])]), [
  ["32", 1.2, 0, [[second.id, 0.9, "2026-06-02"], [second.id, 0.1, "2026-09-01"], [second.id, 0.2, "2026-09-01"]], []],
  ["410A", 1.55, 0.8, [[order.id, 1.2, "2026-11-18"], [order.id, 0.35, "2026-11-18"]], [[order.id, 0.8]]],
]);
// A citation names the dossier, the site and the equipment as the owner knows them.
assert.deepEqual([y.fluids[0].charged[0].order, y.fluids[0].charged[0].site, y.fluids[0].charged[0].circuit], [second.clientOiNumber || second.workOrderNumber, "SITE NORD", "Liaison"]);
assert.match(y.fluids[0].charged[0].equipment, /Split · Marque B/);
assert.deepEqual(y.fluids[0].charged.slice(1).map((c) => c.id), ["z-first", "a-second"]);
assert.deepEqual(y.checks.map((c) => [c.assetId, c.site, c.made, c.leaks, c.repaired, c.records.map((r) => [r.workOrderId, r.circuit, r.result])]), [[unit.id, "SITE NORD", 1, 1, 1, [[order.id, "Vanne de service", "repaired"]]]]);
assert.match(y.checks[0].equipment, /Groupe extérieur · Marque A/);
// Neither the undated charge nor the "Fréon" one is in a figure, and neither is passed over.
assert.deepEqual(y.uncounted.map((u) => [u.id, u.reason, u.said || ""]), [["undated", "undated", ""], ["vague", "fluid", "Fréon"]]);
// With no year asked, the latest with a dated record; an earlier year holds its own operations and the undated one.
assert.equal(forms.year(id).year, "2026");
const earlier = forms.year(id, { year: "2025" });
assert.deepEqual([earlier.fluids.map((f) => [f.fluid, f.chargedKg, f.recoveredKg]), earlier.checks, earlier.uncounted.map((u) => u.id)], [[["410A", 0, 2]], [], ["undated"]]);
assert.deepEqual(forms.year(id, { year: 2019 }).fluids, []);
// Another team reads none of it.
assert.deepEqual(forms.year("fluids-other", { year: 2026 }), { years: [], year: "2026", fluids: [], checks: [], uncounted: [] });
assert.deepEqual(forms.year("fluids-other"), { years: [], year: "", fluids: [], checks: [], uncounted: [] });
assert.throws(() => forms.year("nobody"), /Team not found/);
// Reading the figures writes nothing: no record changed, nothing logged, nothing queued to leave.
assert.equal(state(), untouched);
// Exporting them leaves a trace under a name, and nothing else.
assert.throws(() => forms.noteYear(id, { year: 2026 }), /Name who prepares/);
assert.throws(() => forms.noteYear(id, { year: 2026, preparedBy: "   " }), /Name who prepares/);
assert.throws(() => forms.noteYear(id, { preparedBy: "Owner" }), /Choose the year/);
assert.throws(() => forms.noteYear("fluids-other-none", { year: 2026, preparedBy: "Owner" }), /Team not found/);
forms.noteYear(id, { year: 2026, preparedBy: " Camille Durand " });
assert.deepEqual(db.prepare("SELECT status, note, extra FROM audit_entries WHERE company_id=? AND action='gmao.fluidYearPrepared'").all(id).map((e) => [e.status, e.note, JSON.parse(e.extra).actor]), [["prepared", "2026", "Camille Durand"]]);
assert.equal(db.prepare("SELECT count(*) n FROM gmao_outbox WHERE company_id=?").get(id).n, 0);
console.log("Fluid forms passed");
