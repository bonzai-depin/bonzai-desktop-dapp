/**
 * The refrigerant intervention sheet, Cerfa n° 15497*04: what the records of one work order can
 * put into it, box by box.
 *
 * Checked on 2026-12-02 against official sources:
 *  - Arrêté du 29 février 2016, article 11 (Légifrance, version in force since 2024-07-06): the
 *    operator must use "le formulaire CERFA n° 15497 (4)" for interventions of categories I to IV.
 *  - The form served by formulaires.service-public.gouv.fr, printed "N° 15497*04": its boxes [1]
 *    to [14] and the names of its 72 fillable fields, listed below as they are in the file.
 * The ministry states that the content of intervention sheets will change with Regulation (EU)
 * 2024/573. So nothing here assumes the form: a file is filled only if it carries every field
 * named below, and a newer form is refused rather than filled wrongly.
 *
 * Only what the dossier records is written. The nature of the intervention, the charge, the
 * tonnes of CO2 equivalent, the split of quantities (A, B, C, D, E), the destination, the ADR
 * line and both signatures are left for the people who know them and who sign.
 */
export const CERFA_15497 = Object.freeze({
  number: "15497*04",
  checkedOn: "2026-12-02",
  fields: Object.freeze(("Fiche_no Operateur Attestation_no Detenteur Equipement_ID Equipement_Fluide Equipement_Charge Equipement_teqCO2 " +
    "Case_Assemblage Case_MiseService Case_Modif Case_Maintenance Case_CtrlPerio Case_CtrlNonPerio Case_Demantel Case_Autre Autre " +
    "Detecteur_ID Controle_Jour Controle_Mois Controle_Annee Bouton_Oui " +
    "Case_HCFC_2 Case_HCFC_30 Case_HCFC_300 Case_HFC_5 Case_HFO_1 Case_HFC_50 Case_HFO_10 Case_HFC_500 Case_HFO_100 " +
    "Case_Sans_12m Case_Sans_6m Case_Sans_3m Case_Avec_24m Case_Avec_12m Case_Avec_6m Case_Fuite_Oui Case_Fuite_Non " +
    "Fuite_Loca_1 Case_Rep_Fuite1_realisee Case_Rep_Fuite1_AFaire Fuite_Loca_2 Case_Rep_Fuite2_realisee Case_Rep_Fuite2_AFaire Fuite_Loca_3 Case_Rep_Fuite3_realisee Case_Rep_Fuite3_AFaire " +
    "11_Quantite 11_QA 11_Denom 11_QB 11_QC 11_QDE 11_QD 11_BSFF 11_QE 11_Contenant_ID " +
    "Case_12_UN1078 Case_12_Autre140601 Autre-FF-NON-inflammable Case_12_UN3161 Case_12_Autre160504 Autre-FF-inflammable 13_Instal 14_Observations " +
    "Sign_Operateur_Nom Sign_Operateur_Qualite Sign_Operateur_Date Sign_Detenteur_Nom Sign_Detenteur_Qualite Sign_Detenteur_Date").split(" ")),
});
/** What the records never hold: always left to the person who fills and signs the form. */
export const ALWAYS_BY_HAND = Object.freeze(["nature", "charge", "co2", "detector", "frequency", "split", "destination", "adr", "signatures"]);

const clean = (v, n = 200) => String(v ?? "").normalize("NFKC").replace(/\s+/g, " ").trim().slice(0, n);
const kg = (n) => (Math.round(n * 1000) / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 3, useGrouping: false });
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
/** "R-410A", "r32" and "R 32" are the fluid the form prints after "R-". */
export const fluidName = (v) => { const m = /^R[\s-]?(\d{2,4}[A-Z]{0,2})$/i.exec(clean(v, 20)); return m ? m[1].toUpperCase() : ""; };

/** Who the operator is, as entered by the owner: the form asks for name, address, SIRET and attestation number. */
export function normalizeOperator(input = {}) {
  const siret = clean(input.siret, 20).replace(/\s/g, "");
  if (siret && !/^\d{14}$/.test(siret)) throw new Error("A SIRET number has 14 digits.");
  return { name: clean(input.name, 120), address: clean(input.address, 200), siret, attestation: clean(input.attestation, 60) };
}

/**
 * One sheet per piece of equipment of the work order that has refrigerant records.
 * @param order `{ number, title }`
 * @param client `{ name, address }` the holder as the register knows it
 * @param records fluid records `{ assetId, circuit, refrigerant, operation, quantityKg, date, technician, leakResult, followup }`
 * @param assets `[{ id, label }]`
 * @returns `[{ key, equipment, fields, missing }]`: `fields` maps a field of the form to a text or `true` (a ticked box)
 */
export function interventionSheets({ order = {}, client = {}, operator = {}, records = [], assets = [] } = {}) {
  const op = normalizeOperator(operator), groups = new Map();
  for (const r of records) { const key = r.assetId || ""; groups.set(key, [...(groups.get(key) || []), r]); }
  return [...groups.entries()].map(([assetId, list], index) => {
    const fields = {}, missing = [...ALWAYS_BY_HAND], asset = assets.find((a) => a.id === assetId);
    const put = (name, value) => { const v = typeof value === "string" ? clean(value, 300) : value; if (v) fields[name] = v; };
    put("Fiche_no", clean(`${order.number || ""}${groups.size > 1 ? `-${index + 1}` : ""}`, 40));
    put("Operateur", [op.name, op.address, op.siret && `SIRET ${op.siret}`].filter(Boolean).join(", "));
    put("Attestation_no", op.attestation);
    if (!op.name || !op.address || !op.siret) missing.push("operator");
    if (!op.attestation) missing.push("attestation");
    put("Detenteur", [client.name, client.address].filter(Boolean).join(", "));
    // The register keeps no SIRET for a client: the holder's number is always completed by hand.
    missing.push("holder_siret");
    if (asset) put("Equipement_ID", asset.label); else missing.push("equipment");
    const fluids = [...new Set(list.map((r) => fluidName(r.refrigerant)).filter(Boolean))];
    if (fluids.length === 1) put("Equipement_Fluide", fluids[0]); else missing.push("fluid");

    const tests = list.filter((r) => r.operation === "leak_test" && DAY.test(r.date || "")).sort((a, b) => a.date.localeCompare(b.date));
    if (tests.length) { const [, y, m, d] = DAY.exec(tests.at(-1).date); put("Controle_Jour", d); put("Controle_Mois", m); put("Controle_Annee", y); }
    const checked = list.filter((r) => r.operation === "leak_test"), leaks = checked.filter((r) => ["found", "repaired"].includes(r.leakResult));
    if (leaks.length) fields.Case_Fuite_Oui = true;
    else if (checked.length && checked.every((r) => r.leakResult === "not_found")) fields.Case_Fuite_Non = true;
    else if (checked.length) missing.push("leak_result");
    leaks.slice(0, 3).forEach((r, i) => { put(`Fuite_Loca_${i + 1}`, r.circuit); fields[r.leakResult === "repaired" ? `Case_Rep_Fuite${i + 1}_realisee` : `Case_Rep_Fuite${i + 1}_AFaire`] = true; });

    const sum = (operation) => list.filter((r) => r.operation === operation && r.quantityKg > 0).reduce((n, r) => n + r.quantityKg, 0);
    const added = sum("added"), recovered = sum("recovered");
    if (added) put("11_Quantite", kg(added));
    if (recovered) put("11_QDE", kg(recovered));
    const notes = [leaks.length > 3 && `Autres fuites : ${leaks.slice(3).map((r) => clean(r.circuit, 60)).join(" ; ")}`, ...list.map((r) => clean(r.followup, 160))].filter(Boolean);
    put("14_Observations", [...new Set(notes)].join(" · ").slice(0, 300));
    const people = [...new Set(list.map((r) => clean(r.technician, 80)).filter(Boolean))];
    if (people.length === 1) put("Sign_Operateur_Nom", people[0]);
    return { key: assetId || "unidentified", equipment: asset?.label || "", fields, missing: [...new Set(missing)], addedKg: added, recoveredKg: recovered };
  });
}
