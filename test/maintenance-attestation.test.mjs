import test from "node:test";
import assert from "node:assert/strict";
import { maintenanceStanding, attestationHtml, pageFont, monthsLater, daysLater, powerScope, ATTESTATION_WORDS, BY_HAND, MAINTENANCE_MONTHS, ATTESTATION_DAYS } from "../src/shared/maintenanceAttestation.js";
import { companyScreenMessages } from "../src/i18n/screen-company.js";

// After each two-year maintenance the owner hands the client an attestation. The team prepares it from the last
// completed preventive work order, so what it says must be what that dossier holds, item by item of the official
// list (annex 3 of the order of 24 July 2020). Three things must never be assumed: that an equipment with no
// completed maintenance is up to date, that one with no power on record is inside (or outside) the rule, and that
// an item the dossier does not hold has a value: it is a blank to complete by hand.
const unit = (assetId, equipment, powerKw, site = "SITE NORD") => ({ assetId, equipment, site, siteAddress: "12 rue des Ateliers, Lille", room: "Toiture", brand: "Marque", model: "PAC-12", serial: "SN-0042", client: "ACME", clientAddress: "5 avenue Exemple, 13000 Marseille", powerKw });
const done = (id, assetId, date, more = {}) => ({ id, assetId, order: `OT-${id}`, date, technician: "A. Martin", notes: "Nettoyage des échangeurs.", ...more });
const DOC = (locale) => { const w = companyScreenMessages[locale].companyScreen; return Object.fromEntries(ATTESTATION_WORDS.map((key) => [key, w[`attestDoc${key[0].toUpperCase()}${key.slice(1)}`]])); };
const long = (locale) => (d) => new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

test("the next maintenance falls due two years after the last, and the attestation fifteen days after the visit", () => {
  assert.deepEqual([MAINTENANCE_MONTHS, ATTESTATION_DAYS], [24, 15]);
  assert.deepEqual([monthsLater("2025-03-12", 24), monthsLater("2024-02-29", 24), monthsLater("2024-02-29", 48), monthsLater("2025-12-31", 2), monthsLater("2025-01-31", 1)], ["2027-03-12", "2026-02-28", "2028-02-29", "2026-02-28", "2025-02-28"]);
  assert.deepEqual([monthsLater("2025-02-30", 24), monthsLater("", 24), monthsLater("mars 2025", 24), monthsLater(null, 24)], ["", "", "", ""]);
  assert.deepEqual([daysLater("2025-03-12", 15), daysLater("2025-12-20", 15), daysLater("2024-02-20", 15), daysLater("2025-02-30", 15), daysLater("", 15)], ["2025-03-27", "2026-01-04", "2024-03-06", "", ""]);
});

test("the rule's range is 4 to 70 kW; with no power on record nothing is concluded", () => {
  assert.deepEqual([3.9, 4, 12, 70, 70.1, 120].map(powerScope), ["out", "in", "in", "in", "out", "out"]);
  assert.deepEqual([null, undefined, "", 0, -3, "douze", NaN].map(powerScope), ["unknown", "unknown", "unknown", "unknown", "unknown", "unknown", "unknown"]);
  assert.equal(powerScope("35"), "in");
});

test("each equipment stands on its last completed maintenance; one with none is named, not passed for maintained", () => {
  const rows = maintenanceStanding({ today: "2026-12-12",
    equipment: [unit("b", "NRD-002 · Rooftop", 35), unit("a", "NRD-001 · Pompe à chaleur", 12), unit("c", "SUD-001 · Split", 8, "SITE SUD"), unit("d", "SUD-002 · Climatiseur", null, "SITE SUD"), unit("e", "NRD-003 · Groupe d’eau glacée", 120), { equipment: "no id", powerKw: 10 }],
    orders: [done("1", "a", "2023-05-10", { notes: "Filtres changés.", technician: "B. Leroy" }), done("2", "a", "2025-03-12"), done("3", "b", "2024-06-01"), done("4", "d", "2026-01-15", { technician: "", notes: "" }),
      done("5", "e", "2026-02-02"), done("6", "nobody", "2026-02-02"), done("7", "c", "2026-02-30"), done("8", "c", ""), { id: "9", date: "2026-03-03" }],
    // Prepared here: twice for the same maintenance (the latest is shown), once for an earlier one (not the last's).
    prepared: [{ workOrderId: "2", date: "2025-03-14", by: "Camille Durand" }, { workOrderId: "2", date: "2025-03-20", by: "Dominique Petit" }, { workOrderId: "1", date: "2023-05-11", by: "Old" }, { date: "2026-01-01", by: "No order" }] });
  assert.deepEqual(rows.map((r) => [r.assetId, r.scope, r.powerKw, r.last?.order || null, r.last?.date || null, r.dueDate, r.late, r.attestBy, r.prepared, r.earlier.map((e) => e.order)]), [
    ["a", "in", 12, "OT-2", "2025-03-12", "2027-03-12", false, "2025-03-27", { date: "2025-03-20", by: "Dominique Petit" }, ["OT-1"]],
    ["b", "in", 35, "OT-3", "2024-06-01", "2026-06-01", true, "2024-06-16", null, []],
    // No completed maintenance: no date, no due day, and no verdict either way. A day that does not exist is no day.
    ["c", "in", 8, null, null, "", null, "", null, []],
    // No power on record: listed, apart.
    ["d", "unknown", null, "OT-4", "2026-01-15", "2028-01-15", false, "2026-01-30", null, []],
  ]);
  // A visit is "here" only when its work order says it was carried out through the product: never by default.
  assert.deepEqual(rows[0].last, { workOrderId: "2", order: "OT-2", date: "2025-03-12", technician: "A. Martin", notes: "Nettoyage des échangeurs.", here: false });
  assert.equal(maintenanceStanding({ today: "2026-12-12", equipment: [unit("a", "x", 12)], orders: [done("2", "a", "2025-03-12", { here: true })] })[0].last.here, true);
  assert.deepEqual([rows[0].site, rows[0].siteAddress, rows[0].room, rows[0].brand, rows[0].model, rows[0].serial, rows[0].client, rows[0].clientAddress, rows[3].last.technician, rows[3].last.notes],
    ["SITE NORD", "12 rue des Ateliers, Lille", "Toiture", "Marque", "PAC-12", "SN-0042", "ACME", "5 avenue Exemple, 13000 Marseille", "", ""]);
  // On the due day itself it is not late; the day after it is. With no "today" nothing is said.
  const on = (today) => maintenanceStanding({ today, equipment: [unit("a", "x", 12)], orders: [done("2", "a", "2025-03-12")] })[0].late;
  assert.deepEqual([on("2027-03-12"), on("2027-03-13"), on(""), on("soon")], [false, true, null, null]);
  assert.deepEqual(maintenanceStanding(), []);
});

test("the attestation carries each official item: what the dossier holds, in the owner's language, and a blank for the rest", () => {
  const [row] = maintenanceStanding({ today: "2026-12-12", equipment: [unit("a", "NRD-001 · Pompe à chaleur · <b>Marque</b>", 12)],
    orders: [done("1", "a", "2023-05-10"), done("2", "a", "2025-03-12", { notes: "Nettoyage.\n<script>alert(1)</script> & pressions conformes" })] });
  const operator = { name: "Atelier Froid", address: "1 rue de l’Exemple, 75000 Paris", siret: "12345678900012" };
  for (const [locale, said] of [["fr", ["Attestation d’entretien", "Système thermodynamique d’une puissance nominale de 4 à 70 kW", "Commanditaire (nom et adresse)", "Visite d’entretien · 12 mars 2025", "<th>Entretien précédent</th><td>10 mai 2023</td>", "<b>Prochain entretien à réaliser avant le</b> 12 mars 2027", "Nom et signature de la personne ayant effectué la visite"]],
    ["en", ["Maintenance attestation", "Thermodynamic system with a rated power of 4 to 70 kW", "Client (name and address)", "Maintenance visit · March 12, 2025", "<th>Previous maintenance</th><td>May 10, 2023</td>", "<b>Next maintenance due by</b> March 12, 2027", "Name and signature of the person who made the visit"]]]) {
    const words = DOC(locale), html = attestationHtml({ row, operator, words, lang: locale, day: long(locale), number: (n) => new Intl.NumberFormat(locale).format(n) });
    for (const text of [...said, "ACME, 5 avenue Exemple, 13000 Marseille", "SITE NORD, 12 rue des Ateliers, Lille", "Toiture", "<td>Marque</td>", "PAC-12", "SN-0042", "12 kW", "OT-2", "Atelier Froid, 1 rue de l’Exemple, 75000 Paris", "12345678900012", "<td>A. Martin</td>"]) assert.ok(html.includes(text), `${locale}: ${text}`);
    assert.ok(html.startsWith(`<!doctype html><html lang="${locale}">`));
    // What people typed is written as text: no tag of theirs reaches the page, and the page loads nothing.
    assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt; &amp; pressions conformes") && html.includes("&lt;b&gt;Marque&lt;/b&gt;"));
    assert.equal((html.match(/<script/g) || []).length, 0);
    assert.ok(html.includes(`content="default-src 'none'; style-src 'unsafe-inline'"`) && !/https?:\/\//.test(html));
    // What the dossier never holds is on the page as a blank to fill: a line for the two facts, a box for the rest.
    for (const key of ["energy", "commissioned"]) assert.ok(html.includes(`<th>${words[key]}</th><td><span class="blank"></span></td>`), `${locale}: ${key}`);
    for (const key of ["checks", "instruments", "measures", "faults", "actions", "advice"]) assert.ok(html.includes(`<div class="box"><b>${words[key]}</b></div>`), `${locale}: ${key}`);
    assert.equal((html.match(/class="blank"/g) || []).length, 2);
  }
  assert.deepEqual([...BY_HAND], ["energy", "commissioned", "checks", "instruments", "measures", "faults", "actions", "advice"]);
  // A dossier that lacks an item leaves it blank: it writes no "unknown", no zero, and drops no line.
  const bare = { ...row, client: "", clientAddress: "", siteAddress: "", room: "", brand: "", model: "", serial: "", powerKw: null, earlier: [], last: { ...row.last, notes: "", technician: "" } };
  const words = DOC("fr"), html = attestationHtml({ row: bare, operator: {}, words, day: long("fr") });
  for (const key of ["holder", "room", "brand", "model", "serial", "power", "energy", "commissioned", "operator", "siret", "technician"]) assert.ok(html.includes(`<th>${words[key]}</th><td><span class="blank"></span></td>`), key);
  assert.equal((html.match(/class="blank"/g) || []).length, 11);
  assert.ok(html.includes("<th>Adresse de l’installation</th><td>SITE NORD</td>") && html.includes("<th>Entretien précédent</th><td>Aucun au dossier</td>") && html.includes("Aucun compte rendu n’est enregistré pour cette intervention."));
  assert.ok(!/kW<\/td>|undefined|null|NaN/.test(html));
  // Refused: no completed maintenance, or a document with a word missing.
  assert.throws(() => attestationHtml({ row: { ...row, last: null }, operator, words }), /No completed maintenance is on record/);
  assert.throws(() => attestationHtml({ row, operator, words: { ...words, next: " " } }), /lacks its words: next/);
  assert.throws(() => attestationHtml({ row, operator }), /lacks its words: title/);
});

// The document is handed to a client: it reads like the product, in the product's typeface. The page is still
// self-contained: the typeface is the bundled file itself, carried in the page, and nothing else is taken for one.
test("the printed page carries the product's typeface inside itself, and takes nothing else for one", () => {
  const [row] = maintenanceStanding({ today: "2026-12-12", equipment: [unit("a", "NRD-001 · Pompe à chaleur", 12)], orders: [done("2", "a", "2025-03-12")] });
  const words = DOC("fr"), make = (font) => attestationHtml({ row, operator: {}, words, day: long("fr"), font });
  const face = `data:font/ttf;base64,${Buffer.from("a typeface file").toString("base64")}`, plain = make();
  const page = make(face);
  assert.ok(page.includes(`@font-face{font-family:'Fira Sans';font-weight:400;font-style:normal;src:url(${face}) format('truetype')}`));
  assert.match(page, /:root\{--face:'Fira Sans',system-ui,/);
  assert.match(page, /body\{font:9\.5pt\/1\.4 var\(--face\)/);
  // The page may load a typeface it carries, and still nothing from anywhere.
  assert.ok(page.includes(`content="default-src 'none'; style-src 'unsafe-inline'; font-src data:"`) && !/https?:\/\//.test(page) && !/<script/.test(page));
  // With none, it prints as before, in the system's typeface, and may load no typeface at all.
  assert.ok(plain.includes(":root{--face:system-ui,") && !plain.includes("@font-face") && !plain.includes("font-src"));
  // An address, another kind of content, anything that could close the rule it is written in, or a file too large
  // to be a typeface: none is taken, and the page is the plain one.
  const refused = ["https://fonts.example/FiraSans.ttf", "//fonts.example/f.ttf", "data:text/html;base64,PGI+", "data:font/woff2;base64,AAAA", "data:font/ttf;base64,AA\"A", "data:font/ttf;base64,AAAA) format('truetype')}body{display:none}",
    "data:font/ttf;base64,AAAA\nAAAA", "data:font/ttf;base64,", `data:font/ttf;base64,${"A".repeat(1500000)}`, 12, null, { toString: () => face }];
  for (const value of refused) assert.deepEqual([pageFont(value), make(value) === plain], ["", true], String(value).slice(0, 60));
  assert.equal(pageFont(face), face);
});

test("the document has all its words in every language", () => {
  for (const locale of Object.keys(companyScreenMessages)) for (const [key, word] of Object.entries(DOC(locale))) assert.ok(typeof word === "string" && word.trim(), `${locale}: ${key}`);
  assert.deepEqual([Object.keys(companyScreenMessages).length, ATTESTATION_WORDS.length], [7, 31]);
});
