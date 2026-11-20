/**
 * Synthetic workbooks reproducing the layout of a contractor's tracking register and of an
 * intervention report: same sheets, headers, merged cells, offsets, date typing and the usual
 * column misuse. Every name, number and amount is invented.
 */
import * as XLSX from "xlsx";

// A real Excel date cell in the default short format, independent of the test time zone.
const day = (iso) => ({
  t: "n",
  v: Date.parse(`${iso}T00:00:00Z`) / 86400000 + 25569,
  z: "m/d/yy",
});
const euro = (v) => ({ t: "n", v, z: '#,##0.00 "€"' });
const sheet = (rows, { origin = "A1", merges = [] } = {}) => {
  const ws = XLSX.utils.aoa_to_sheet(rows, { origin });
  if (merges.length) ws["!merges"] = merges.map(XLSX.utils.decode_range);
  return ws;
};
const file = (book, name, bookType) => {
  const bytes = XLSX.write(book, { type: "buffer", bookType });
  return { name, size: bytes.length, bytes, arrayBuffer: async () => bytes };
};

export const REGISTER_HEADERS = [
  "CLIENT",
  "N° OI - DI",
  "DATE de la demande",
  "N° EUREKA",
  "N°FICHE ATTACHEMENT",
  "DATE",
  "SITE",
  "SITE - LIEU - LOCALISATION",
  "APPAREILS",
  "DEMANDE",
  "STATISTIQUE",
  "TECHNICIEN",
  "INTERVENTION",
  "ETAT",
  "DEVIS N°",
  "N° BON DE COMMANDE",
  'N° SF "SERVICE FAIT"',
  "CONTACT POUR TRAVAUX",
  "DATE DE FACTURATION",
  "N° FACTURATION",
  "COUT HT",
  "COUT TTC",
  "TAXE 8,5%",
];
const line = (values) => {
  const row = Array(REGISTER_HEADERS.length).fill(null);
  for (const [header, value] of Object.entries(values))
    row[REGISTER_HEADERS.indexOf(header)] = value;
  return row;
};
const request = (oi, date, site, place, demand, more = {}) =>
  line({
    CLIENT: "ACME",
    "N° OI - DI": oi,
    "DATE de la demande": date && day(date),
    "N° EUREKA": oi && "2026XYZ00" + oi.replace(/\D/g, "").slice(-8),
    SITE: site,
    "SITE - LIEU - LOCALISATION": place,
    APPAREILS: "Clim",
    DEMANDE: demand,
    STATISTIQUE: "PANNE",
    ...more,
  });

/** Row numbers below are spreadsheet rows; the business case of each is in its comment. */
export const REGISTER_ROWS = [
  REGISTER_HEADERS,
  // 2: column total kept by the author above the data.
  line({ "COUT HT": euro(1500) }),
  // 3: new request, nothing done yet.
  request("OI_000100001 ", "2026-10-28", "NRD", "NRD-BAT 0200 - BATIMENT ADMINISTRATIF", "Fuite au niveau de l'évacuation\n"),
  // 4: visited, quote still owed. The visit date was typed as day-first text.
  request("OI_000100002", "2026-11-10", "SUD", "SUD-BAT 0017 - MAGASIN", "Climatisation en défaut", {
    "N°FICHE ATTACHEMENT": 4101,
    DATE: "12/11/2026",
    INTERVENTION: "Carte électronique HS, prévoir remplacement",
    ETAT: "DEVIS A FAIRE",
    "DEVIS N°": "D-0001-26",
    "N° BON DE COMMANDE": "TRANSMIS",
  }),
  // 5: finished in the field.
  request("OI_000100003", "2026-11-02", "NRD", "NRD-BAT 0027 - BUREAUX", "Clim coule", {
    "N°FICHE ATTACHEMENT": 4102,
    DATE: day("2026-11-06"),
    TECHNICIEN: "DUPONT - MARTIN",
    INTERVENTION: "Aspiration de l'écoulement, essai OK",
    ETAT: "TERMINER",
  }),
  // 6: finished, accepted, invoice not issued yet.
  request("OI_000100004", "2026-09-14", "NRD", "NRD-BAT 0320-Local technique", "Remplacement clim", {
    "N°FICHE ATTACHEMENT": 4050,
    DATE: day("2026-09-30"),
    TECHNICIEN: "DUPONT",
    INTERVENTION: "Remplacement 12000 BTU",
    ETAT: "FACTURER",
    "DEVIS N°": "D-0002-26",
    "N° BON DE COMMANDE": "EJ_0000000001",
    'N° SF "SERVICE FAIT"': "SF_00000001",
    "CONTACT POUR TRAVAUX": "Camille Exemple",
    "COUT HT": euro(1000),
    "COUT TTC": euro(1085),
    "TAXE 8,5%": euro(85),
  }),
  // 7: invoiced and closed.
  request("OI_000100005", "2026-08-03", "SUD", "SUD-BAT 0004 - HANGAR", "Clim HS", {
    "N°FICHE ATTACHEMENT": 3990,
    DATE: day("2026-08-12"),
    TECHNICIEN: "MARTIN",
    INTERVENTION: "Remplacement condensateur",
    ETAT: "CLOTURER",
    "DATE DE FACTURATION": day("2026-09-01"),
    "N° FACTURATION": "FA000001",
    "COUT HT": euro(500),
  }),
  // 8: cancelled by the client.
  request("OI_000100006", "2026-10-01", "NRD", "NRD-BAT 0001 - ATELIER", "Clim bruyante", { ETAT: "ANNULER" }),
  // 9: the state column was overwritten with a part size.
  request("OI_000100007", "2026-10-05", "NRD", "NRD-BAT 0001 - ATELIER", "Remplacement clim", { ETAT: "SPLIT 12000 BTU" }),
  // 10: a visit is written down but nobody set a state.
  request("OI_000100008", "2026-10-07", "SUD", "SUD-BAT 0017 - MAGASIN", "Clim fuit", {
    "N°FICHE ATTACHEMENT": 4070,
    INTERVENTION: "Intervention = OK",
  }),
  // 11: formula residue only.
  line({ "TAXE 8,5%": euro(0) }),
  // 12: contract billing line, no site and no request.
  line({ CLIENT: "ACME", "N° FACTURATION": "FA000002", "COUT HT": euro(3000) }),
  // 13: a person's name where the order number belongs.
  request("DURAND", "2026-10-20", "NRD", "NRD-BAT 0027 - BUREAUX", "Odeur à la mise en route"),
  // 14: second machine under an order number already used on row 3.
  request("OI_000100001", "2026-10-28", "NRD", "NRD-BAT 0200 - BATIMENT ADMINISTRATIF", "Seconde unité à contrôler"),
  // 15: a site this team does not manage.
  request("OI_000100009", "2026-11-12", "ZZZ", "ZZZ-BAT 0009 - ANNEXE", "Clim ne refroidit pas"),
];

export const CAMPAIGN_ROWS = [
  ["CLIENT", "N°FICHE ATTACHEMENT", "DATE", "SITE - LIEU - LOCALISATION", "TECHNICIEN", null, null, "INTERVENTION", "ETAT", "DATE DE FACTURATION", "N° FACTURATION", "COUT HT", "COUT TTC", "TAXE 8,5%"],
  [null, null, null, null, null, null, null, null, null, null, null, euro(9000), euro(9765), euro(765)],
  // 3: monthly contract invoice.
  ["ACME-MMT - Aout", null, null, null, null, null, null, null, null, day("2026-09-28"), "FA000010", euro(9000), euro(9765), euro(765)],
  // 4: building done.
  ["ACME", 4001, day("2026-11-05"), "NRD 0001 STOCKAGE", "DUPONT-MARTIN", 7, null, null, "TERMINER", null, null, null, null, euro(0)],
  // 5: building still to schedule.
  ["ACME", null, null, "NRD 0002 BUREAUX", null, 83, null, null, null, null, null, null, null, euro(0)],
  // 6: the client code was typed in front of the site code.
  ["ACME-SUD-BAT 0745", 4002, day("2026-08-14"), "ACME-SUD-BAT 0745", "MARTIN", null, null, "MAINTENANCE DES GROUPES (3)", "TERMINER", null, null, null, null, null],
  [null, null, null, null, null, null, null, null, null, null, null, null, null, euro(0)],
  // 8: still blank in the register although the slip of the report workbook covers it.
  ["ACME", null, null, "NRD 0070 ATELIER", null, 4, null, null, null, null, null, null, null, euro(0)],
];

export function trackingWorkbook(bookType = "xlsx") {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet(REGISTER_ROWS), "SUIVI");
  XLSX.utils.book_append_sheet(book, sheet(CAMPAIGN_ROWS), "MAINTENANCE");
  return file(book, `suivi-intervention.${bookType === "biff8" ? "xls" : "xlsx"}`, bookType);
}

const SLIP = [
  ["FROID EXEMPLE SERVICES TEL 00 00 00 00 00"],
  ["1 RUE DE L'EXEMPLE 00000 VILLE"],
  [],
  ["TECH : ", "DUPONT", "DATE : ", day("2026-11-10"), "BON N° ", 4200],
  [null, "MARTIN"],
  ["CLIENT ", "NRD-BAT 0070"],
  ["Nom ou Raison Sociale :"],
  ["Adresse :"],
  [],
  ["INTERVENTIONS", null, "MAINTENANCE PREVENTIVE - CLIMATISATION"],
  [null, "Maintenance des groupes et des évaporateurs intérieurs"],
  [null, "Nettoyage des filtres"],
  [null, "Contrôle, essai et mise en route"],
  ["FOURNITURES", null, null, null, "Référence", null, "Quantité"],
  [],
  ["TOUTES NOS INTERVENTIONS ET FOURNITURES SONT PAYABLES COMPTANT"],
  ["ACCORD CLIENT", null, "SIGNATURE TECHNICIEN"],
  [null, null, null, "Date arrivée :", null, day("2026-11-09"), "Total HT :"],
  [null, null, null, "Heure arrivée :", null, "8h30", "TVA 8,50 % :"],
  [null, null, null, "Date départ :", null, day("2026-11-10"), "Total EXO :"],
  [null, null, null, "Heure départ :", null, "15h", "Total TTC :"],
];
const CHECKLIST = [
  [null, null, "Hebd", "Mens", "2 Mens", "Trim", "Sem", "Ann", "2 ann", "1 fois sur 4 ans", "Selon Besoin", "Observations diverses"],
  ["Type équipement : Climatisations (split, VRV)"],
  [],
  ["Nettoyage filtres à air et bouches de soufflage.", null, null, null, null, null, "X"],
  ["Contrôle de l’étanchéité frigorifique ", null, null, null, null, null, "X", null, null, null, null, "obligatoire selon la charge"],
];
const INVENTORY = [
  ["Identification Bâtiment", "Occupant ", "Appareil ", "Nbre Installation", "Niveau de criticité", "Actif Code Maître", "FK_CODE_LOCATION", "SITE", "Bâtiment", "Niveau", "Local", "Désignation Local", "Appareil 2", "Type", "Désignation du Batiment", "Numéro de l'équipement ", "Date d'acquisition", "Puissance en KW de l'équipement", "Capacité en litre", "Fréon", "Marque de l'équipement ", "Référence de l'équipement ", "Etat de fonctionnement de l'équipement *", "Commentaires"],
  [],
  // Building count lines: three indoor units and one outdoor group, detailed below.
  ["NRD 0070 BATIMENT EXEMPLE", "SERVICE TECHNIQUE", "UNITE INTERIEURE", 3, "P1"],
  ["NRD 0070 BATIMENT EXEMPLE", "SERVICE TECHNIQUE", "VRV", 1, "P1"],
  [null, null, null, null, null, "GF-NRD-070-001", "ACM-NRD-070-0-EXT", "SITE NORD", 70, 0, "EXT", null, "GROUPE FROID", "VRV", "EXEMPLE", null, 2014, null, null, null, "MARQUE A", "GX20", 2, "Groupe en mauvais état"],
  [null, null, null, null, null, "SPLIT-NRD-070-010", "ACM-NRD-070-0-1", "SITE NORD", 70, 0, 1, "Réserve", "MULTI SPLIT", "K7", "EXEMPLE", 1010, 2014, "9000 BTU", null, null, "MARQUE A", "FX25", 2],
  // Two machines share one master code in the source.
  [null, null, null, null, null, "SPLIT-NRD-070-010", "ACM-NRD-070-0-2", "SITE NORD", 70, 0, 2, null, "MULTI SPLIT", "K7", "EXEMPLE", null, 2014, "18000 BTU", null, null, "MARQUE A", "FX50", 2],
  [null, null, null, null, null, null, null, "SITE NORD", 70, 0, null, "Local compresseur", "SPLIT SYSTEM", "SPLIT MURAL", "EXEMPLE", null, 2026, "18000 BTU", null, null, "MARQUE B", "MS18", 1],
];
const EQUIPMENT_SHEET = [
  ["Référence :", "NRD- 070- 001"],
  ["Identification Géographique :", "0000000000X-NRD 070- 001"],
  ["Nom du client :", "ACME"],
  ["Nom du site :", "SITE NORD"],
  ["Référence G2D :", "0070"],
  ["Nom du Bâtiment :", "EXEMPLE"],
  ["Numéro du local : ", "001"],
  ["Dénomination : ", "EXT"],
  [],
  ["Photo VRV :", "Identification Technique :"],
  [],
  [null, null, "N° Série : ", "9900001"],
  [null, null, "Marque : ", "MARQUE A"],
  [null, null, "Modèle : ", "GX20"],
  [null, null, "Fluide frigorifique : ", "R410A"],
  [],
  ["Date de prise en charge : ", day("2026-11-10")],
  [],
  ["OBSERVATION(S) AVANT PRISE EN CHARGE :"],
  ["Groupe extérieur en mauvais état, fuites sur le condenseur."],
  [],
  ["ACTION(S) A MENER : "],
  ["Prévoir le remplacement à court terme (6 mois)"],
];

/** Legacy .xls by default: that is how field reports reach the office. */
export function reportWorkbook(bookType = "biff8") {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet(SLIP), "MP");
  XLSX.utils.book_append_sheet(
    book,
    sheet(CHECKLIST, { origin: "B4", merges: ["B5:B6", "C5:M6"] }),
    "Gamme",
  );
  XLSX.utils.book_append_sheet(book, sheet(INVENTORY), "Liste Clim");
  XLSX.utils.book_append_sheet(
    book,
    sheet(EQUIPMENT_SHEET, {
      origin: "B2",
      merges: ["C2:E2", "C3:E3", "C4:E4", "C5:E5", "B21:E21", "B24:E24"],
    }),
    "Groupe",
  );
  return file(book, `rapport-nrd-0070.${bookType === "biff8" ? "xls" : "xlsx"}`, bookType);
}
