import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { CERFA_15497, ALWAYS_BY_HAND, interventionSheets, normalizeOperator, fluidName } from "../src/shared/cerfa15497.js";
import { fillCerfa15497 } from "../src/services/company/fluidForms.js";

// The intervention sheet is a regulated form signed by two people. The application may save the
// retyping of what the dossier already records; it must never tick, compute or assert what the
// dossier does not hold, and never fill a form it does not recognise.
const operator = { name: "Atelier Froid", address: "1 rue de l’Exemple, 75000 Paris", siret: "123 456 789 00012", attestation: "ATT-0001" };
const client = { name: "ACME", address: "5 avenue Exemple, 13000 Marseille" };
const assets = [{ id: "a1", label: "NRD-001 · Groupe extérieur · Marque A · RXS35 · n° SN-1" }];
const rec = (extra) => ({ assetId: "a1", circuit: "Circuit 1", refrigerant: "R-410A", operation: "added", quantityKg: 1.2, date: "2026-11-18", technician: "A. Martin", leakResult: "unknown", followup: "", ...extra });

// A stand-in with the same field names as the official file (the form itself is not in the repository).
async function blankForm(names = CERFA_15497.fields) {
  const pdf = await PDFDocument.create(), page = pdf.addPage([600, 1200]), form = pdf.getForm();
  names.forEach((name, i) => {
    const at = { x: 10 + (i % 4) * 145, y: 1170 - Math.floor(i / 4) * 30, width: 130, height: 18 };
    if (name === "Bouton_Oui") { const g = form.createRadioGroup(name); g.addOptionToPage("1", page, { ...at, width: 12, height: 12 }); g.addOptionToPage("2", page, { ...at, x: at.x + 20, width: 12, height: 12 }); }
    else if (name.startsWith("Case_")) form.createCheckBox(name).addToPage(page, { ...at, width: 12, height: 12 });
    else form.createTextField(name).addToPage(page, at);
  });
  return pdf.save();
}

test("the sheet carries what the records hold, box by box, and names what is left to people", () => {
  const [sheet] = interventionSheets({ order: { number: "OI-42" }, client, operator, assets, records: [
    rec(), rec({ operation: "recovered", quantityKg: 0.8 }), rec({ operation: "added", quantityKg: 0.35 }),
    rec({ operation: "leak_test", quantityKg: null, date: "2026-11-19", leakResult: "repaired", circuit: "Raccord flare unité intérieure", followup: "Contrôle à un mois" }),
  ] });
  assert.deepEqual(sheet.fields, {
    Fiche_no: "OI-42", Operateur: "Atelier Froid, 1 rue de l’Exemple, 75000 Paris, SIRET 12345678900012", Attestation_no: "ATT-0001",
    Detenteur: "ACME, 5 avenue Exemple, 13000 Marseille", Equipement_ID: assets[0].label, Equipement_Fluide: "410A",
    Controle_Jour: "19", Controle_Mois: "11", Controle_Annee: "2026", Case_Fuite_Oui: true,
    Fuite_Loca_1: "Raccord flare unité intérieure", Case_Rep_Fuite1_realisee: true,
    "11_Quantite": "1,55", "11_QDE": "0,8", "14_Observations": "Contrôle à un mois", Sign_Operateur_Nom: "A. Martin",
  });
  // Every field written exists in the official form.
  for (const name of Object.keys(sheet.fields)) assert.ok(CERFA_15497.fields.includes(name), name);
  assert.deepEqual(sheet.missing, [...ALWAYS_BY_HAND, "holder_siret"]);
});

test("nothing is ticked, split or computed that the dossier does not record", () => {
  const [sheet] = interventionSheets({ order: { number: "OI-7" }, client: { name: "ACME" }, operator: {}, assets: [], records: [
    rec({ assetId: null, refrigerant: "R32" }), rec({ assetId: null, refrigerant: "R-410A", operation: "leak_test", quantityKg: null, leakResult: "unknown" }),
  ] });
  // No nature of intervention, no charge, no CO2 equivalent, no A/B/C or D/E split, no destination, no ADR line, no holder signature.
  for (const name of CERFA_15497.fields.filter((f) => /^Case_(Assemblage|MiseService|Modif|Maintenance|Ctrl|Demantel|Autre|HCFC|HFC|HFO|Sans|Avec|12_)|^Equipement_(Charge|teqCO2)$|^11_Q[ABCDE]$|^13_|^Sign_Detenteur|^Detecteur/.test(f))) assert.equal(sheet.fields[name], undefined, name);
  // Two fluids on one sheet, an unknown machine, an unknown leak result and an unnamed operator are said, not guessed.
  assert.equal(sheet.fields.Equipement_Fluide, undefined);
  assert.equal(sheet.fields.Case_Fuite_Oui ?? sheet.fields.Case_Fuite_Non, undefined);
  for (const code of ["operator", "attestation", "equipment", "fluid", "leak_result", "holder_siret"]) assert.ok(sheet.missing.includes(code), code);
  // A check that found nothing is a "no"; one sheet per piece of equipment.
  const two = interventionSheets({ order: { number: "OI-8" }, client, operator, assets, records: [rec({ operation: "leak_test", quantityKg: null, leakResult: "not_found" }), rec({ assetId: "a2" })] });
  assert.deepEqual(two.map((s) => [s.key, s.fields.Fiche_no, s.fields.Case_Fuite_Non]), [["a1", "OI-8-1", true], ["a2", "OI-8-2", undefined]]);
});

test("identifiers are read strictly", () => {
  assert.deepEqual(["R-410A", "r32", "R 1234YF", "410A", "Propane", ""].map(fluidName), ["410A", "32", "1234YF", "", "", ""]);
  assert.equal(normalizeOperator({ siret: "123 456 789 00012" }).siret, "12345678900012");
  assert.throws(() => normalizeOperator({ siret: "12345" }), /14 digits/);
});

test("only the recognised form is filled, and it stays a form to complete and sign", async () => {
  const [sheet] = interventionSheets({ order: { number: "OI-42" }, client, operator, assets, records: [rec(), rec({ operation: "leak_test", quantityKg: null, leakResult: "found", circuit: "Vanne de service" })] });
  const filled = await PDFDocument.load(await fillCerfa15497(await blankForm(), sheet.fields)), form = filled.getForm();
  assert.equal(form.getTextField("Fiche_no").getText(), "OI-42");
  assert.equal(form.getTextField("11_Quantite").getText(), "1,2");
  assert.equal(form.getCheckBox("Case_Fuite_Oui").isChecked(), true);
  assert.equal(form.getCheckBox("Case_Rep_Fuite1_AFaire").isChecked(), true);
  // What the dossier does not hold is left empty, and the form is not flattened.
  assert.equal(form.getCheckBox("Case_Maintenance").isChecked(), false);
  assert.equal(form.getTextField("Sign_Detenteur_Nom").getText(), undefined);
  assert.equal(form.getFields().length, CERFA_15497.fields.length);
  // Another version of the form, another PDF, or something that is not a PDF is refused.
  await assert.rejects(fillCerfa15497(await blankForm(CERFA_15497.fields.filter((f) => f !== "11_BSFF")), sheet.fields), /not the Cerfa 15497\*04 form/);
  await assert.rejects(fillCerfa15497(await (await PDFDocument.create()).save(), sheet.fields), /not the Cerfa 15497\*04 form/);
  await assert.rejects(fillCerfa15497(new Uint8Array([1, 2, 3]), sheet.fields), /not a readable PDF/);
  await assert.rejects(fillCerfa15497(new Uint8Array(0), sheet.fields), /blank Cerfa/);
  // A field name that is not in the form is ignored, never created.
  const odd = await PDFDocument.load(await fillCerfa15497(await blankForm(), { Fiche_no: "X", Injected: "y" }));
  assert.equal(odd.getForm().getFields().some((f) => f.getName() === "Injected"), false);
});
