// After each two-year maintenance the owner hands the client an attestation. The team prepares it from the last
// completed preventive work order, and the owner must be able to trust what the list says before signing anything:
// an equipment with no completed maintenance says so (it is never shown as up to date), one whose due day has
// passed is flagged, one with no power on record is not taken as inside or outside the rule, and the attestation is
// made under a name, in the owner's language, and is not sent.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright";
import { PDFDocument } from "pdf-lib";
import { servedDepsVersion } from "./helpers/served-deps.mjs";
import { keepLocal } from "./helpers/local-host.mjs";
import { guardLocalServers } from "./helpers/local-servers.mjs";
import { waitForFonts } from "./helpers/fonts-loaded.mjs";
import { widening } from "./helpers/page-fits.mjs";
const url = process.env.BONZAI_UI_URL, shots = process.env.BONZAI_SHOTS_DIR;

const WORDS = {
  fr: { title: "Attestations d’entretien (tous les deux ans)", open: "Voir les équipements", sub: /Rien n’est envoyé\.$/, prepare: "Préparer l’attestation", nameFirst: "Écrivez d’abord votre nom.",
    rows: [
      ["due", "NRD-001 · Pompe à chaleur · 12 kW", "SITE NORD · ACME", "Dernier entretien : 12 mars 2025 · OT-2025-031 · A. Martin", "Prochain entretien avant le 12 mars 2027", "Attestation à remettre au plus tard le 27 mars 2025 ; aucune préparée ici", "4 rubriques sur 6 renseignées par le technicien"],
      ["late", "NRD-002 · Rooftop · 35 kW", "SITE NORD · ACME", "Dernier entretien : 1 juin 2024 · OT-2024-077 · A. Martin", "Échéance dépassée depuis le 1 juin 2026", "Attestation à remettre au plus tard le 16 juin 2024 ; aucune préparée ici", "1 rubrique sur 6 renseignée par le technicien"],
      ["none", "SUD-001 · Split · 8 kW", "SITE SUD", "Aucun entretien terminé au dossier"],
      ["due", "SUD-002 · Climatiseur", "SITE SUD", "Dernier entretien : 15 janv. 2026 · OT-2026-004", "Prochain entretien avant le 15 janv. 2028", "Attestation à remettre au plus tard le 30 janv. 2026 ; aucune préparée ici", "Le compte rendu de la visite ne renseigne aucune des 6 rubriques : elles sont à écrire à la main"],
    ],
    scope: "La liste ne distingue pas une pompe à chaleur ou un climatiseur d’un autre équipement : laissez de côté ce que la règle ne concerne pas, une chaudière par exemple.",
    unknown: ["Équipements sans puissance renseignée (1)", "Puissance non renseignée : l’application de la règle des deux ans n’est pas établie."],
    prepared: "Attestation préparée pour OT-2025-031. Complétez-la, relisez-la et signez-la : elle n’a pas été envoyée.", none: "Aucun équipement de 4 à 70 kW, ou sans puissance renseignée, n’est au dossier.", siret: "Un numéro SIRET compte 14 chiffres.",
    made: "Attestation préparée le 12 déc. 2026 par Camille Durand",
    document: ["Attestation d’entretien", "Système thermodynamique d’une puissance nominale de 4 à 70 kW", "Les lignes laissées en blanc sont à compléter à la main", "<th>Commanditaire (nom et adresse)</th><td>ACME, 5 avenue Exemple, 13000 Marseille</td>",
      "<th>Adresse de l’installation</th><td>SITE NORD, 12 rue des Ateliers, Lille</td>", "<th>Local où se trouve le système</th><td>Bâtiment A, Toiture</td>", "<th>Marque</th><td>Marque</td>", "<th>Modèle</th><td>PAC-12</td>", "<th>Numéro de série</th><td>SN-0042</td>",
      "<th>Puissance nominale</th><td>12 kW</td>", '<th>Énergie</th><td><span class="blank"></span></td>', '<th>Date de mise en service</th><td><span class="blank"></span></td>', "Visite d’entretien · 12 mars 2025", "<th>Intervention</th><td>OT-2025-031</td>", "<th>Entretien précédent</th><td>10 mai 2023</td>",
      "<td>Atelier Froid, 1 rue de l’Exemple, 75000 Paris</td>", "<th>Numéro SIRET</th><td>12345678900012</td>", "<th>Personne ayant effectué la visite</th><td>A. Martin</td>", "Nettoyage des échangeurs. Pressions relevées : conformes.",
      '<div class="box"><b>Points vérifiés</b></div>', '<div class="box"><b>Conseils sur l’usage, les améliorations et le remplacement</b></div>', "Nom et signature de la personne ayant effectué la visite", "<b>Prochain entretien à réaliser avant le</b> 12 mars 2027"] },
  en: { title: "Two-year maintenance attestations", open: "See the equipment", sub: /Nothing is sent\.$/, prepare: "Prepare the attestation", nameFirst: "Write your name first.",
    rows: [
      ["due", "NRD-001 · Pompe à chaleur · 12 kW", "SITE NORD · ACME", "Last maintenance: Mar 12, 2025 · OT-2025-031 · A. Martin", "Next due by Mar 12, 2027", "Attestation to hand over by Mar 27, 2025; none prepared here", "4 of the 6 items filled in by the technician"],
      ["late", "NRD-002 · Rooftop · 35 kW", "SITE NORD · ACME", "Last maintenance: Jun 1, 2024 · OT-2024-077 · A. Martin", "Due date passed on Jun 1, 2026", "Attestation to hand over by Jun 16, 2024; none prepared here", "1 of the 6 items filled in by the technician"],
      ["none", "SUD-001 · Split · 8 kW", "SITE SUD", "No completed maintenance on record"],
      ["due", "SUD-002 · Climatiseur", "SITE SUD", "Last maintenance: Jan 15, 2026 · OT-2026-004", "Next due by Jan 15, 2028", "Attestation to hand over by Jan 30, 2026; none prepared here", "The visit’s report fills in none of the 6 items: they are to be written by hand"],
    ],
    scope: "The list cannot tell a heat pump or an air conditioner from other equipment: leave aside what the rule does not concern, a boiler for example.",
    unknown: ["Equipment with no power on record (1)", "Power not on record: whether the two-year rule applies is not established."],
    prepared: "Attestation prepared for OT-2025-031. Complete it, check it and sign it: it was not sent.", none: "No equipment of 4 to 70 kW, or with no power on record, is on file.", siret: "A SIRET number has 14 digits.",
    made: "Attestation prepared on Dec 12, 2026 by Camille Durand",
    document: ["Maintenance attestation", "Thermodynamic system with a rated power of 4 to 70 kW", "The lines left blank are to be completed by hand", "<th>Client (name and address)</th><td>ACME, 5 avenue Exemple, 13000 Marseille</td>",
      "<th>Address of the installation</th><td>SITE NORD, 12 rue des Ateliers, Lille</td>", "<th>Room where the system is</th><td>Bâtiment A, Toiture</td>", "<th>Brand</th><td>Marque</td>", "<th>Model</th><td>PAC-12</td>", "<th>Serial number</th><td>SN-0042</td>",
      "<th>Rated power</th><td>12 kW</td>", '<th>Energy</th><td><span class="blank"></span></td>', '<th>Commissioning date</th><td><span class="blank"></span></td>', "Maintenance visit · March 12, 2025", "<th>Work order</th><td>OT-2025-031</td>", "<th>Previous maintenance</th><td>May 10, 2023</td>",
      "<td>Atelier Froid, 1 rue de l’Exemple, 75000 Paris</td>", "<th>SIRET number</th><td>12345678900012</td>", "<th>Person who made the visit</th><td>A. Martin</td>", "Nettoyage des échangeurs. Pressions relevées : conformes.",
      '<div class="box"><b>Points checked</b></div>', '<div class="box"><b>Advice on use, improvements and replacement</b></div>', "Name and signature of the person who made the visit", "<b>Next maintenance due by</b> March 12, 2027"] },
};

// The team's equipment and completed preventive work orders as main reads them; the page shows what main sends.
const acme = { client: "ACME", clientAddress: "5 avenue Exemple, 13000 Marseille" };
const EQUIPMENT = [
  { assetId: "a1", equipment: "NRD-001 · Pompe à chaleur", site: "SITE NORD", siteAddress: "12 rue des Ateliers, Lille", room: "Bâtiment A, Toiture", brand: "Marque", model: "PAC-12", serial: "SN-0042", ...acme, powerKw: 12 }, { assetId: "a2", equipment: "NRD-002 · Rooftop", site: "SITE NORD", ...acme, powerKw: 35 },
  { assetId: "a3", equipment: "SUD-001 · Split", site: "SITE SUD", client: "", clientAddress: "", powerKw: 8 }, { assetId: "a4", equipment: "SUD-002 · Climatiseur", site: "SITE SUD", client: "", clientAddress: "", powerKw: null },
  { assetId: "a5", equipment: "NRD-003 · Groupe d’eau glacée", site: "SITE NORD", ...acme, powerKw: 120 },
];
const ORDERS = [
  { id: "w1", assetId: "a1", order: "OT-2023-019", date: "2023-05-10", technician: "B. Leroy", notes: "Filtres changés." },
  { id: "w2", assetId: "a1", order: "OT-2025-031", date: "2025-03-12", technician: "A. Martin", notes: "Nettoyage des échangeurs. Pressions relevées : conformes." },
  { id: "w3", assetId: "a2", order: "OT-2024-077", date: "2024-06-01", technician: "A. Martin", notes: "Courroies remplacées." },
  { id: "w4", assetId: "a4", order: "OT-2026-004", date: "2026-01-15", technician: "", notes: "" },
];
const SHELL = (theme) => `<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas);color:var(--bz-fg)}</style></head><body><div id="app"></div></body></html>`;

async function opened(browser, { locale = "fr", width = 1280, theme = "midnight", equipment = EQUIPMENT, orders = ORDERS } = {}) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(10000);
  await keepLocal(page);
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(SHELL(theme));
  await page.evaluate(async ({ servedDeps, locale, equipment, orders }) => {
    const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
    const { default: View } = await import("/src/components/company/CompanyMaintenanceAttestations.vue");
    const served = await fetch("/src/components/company/CompanyMaintenanceAttestations.vue").then((r) => r.text());
    const { i18n, createI18nPlugin } = await import(served.match(/from ["']([^"']*\/src\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
    const { maintenanceStanding, attestationHtml } = await import(served.match(/from ["']([^"']*\/src\/shared\/maintenanceAttestation\.js(?:\?[^"']*)?)["']/)[1]);
    const { vTip } = await import("/src/services/guide/tooltip.js");
    i18n.setLocale(locale);
    // As main lists them: each maintenance with how many of the six items its technician's filed report holds.
    const calls = (window.__calls = []), prepared = [], held = { w2: 4, w3: 1 };
    const standing = () => ({ today: "2026-12-12", zone: "Europe/Paris", rows: maintenanceStanding({ equipment, orders, prepared, today: "2026-12-12" }).map((r) => (r.last ? { ...r, last: { ...r.last, itemsHeld: held[r.last.workOrderId] || 0 } } : r)) });
    const gmao = {
      attestations: async (id) => { calls.push(["attestations", id]); return standing(); },
      // Main prints the page to a PDF. The stand-in hands back the page itself, built by the product's own module
      // from the words the view sent, so the test reads what main was asked to print.
      prepareAttestation: async (id, input) => {
        calls.push(["prepareAttestation", id, input]);
        const row = standing().rows.find((r) => r.assetId === input.assetId);
        const html = attestationHtml({ row, operator: input.operator, words: input.words, lang: input.lang, font: input.font, day: (d) => new Intl.DateTimeFormat(input.lang, { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`)), number: (n) => new Intl.NumberFormat(input.lang).format(n) });
        prepared.push({ workOrderId: row.last.workOrderId, date: "2026-12-12", by: input.preparedBy });
        return { bytes: new TextEncoder().encode(html), filename: `maintenance-attestation-${row.last.order}.pdf`, order: row.last.order };
      },
    };
    // Main keeps the power on the equipment's sheet; the stand-in keeps it on its own copy, so the next read holds it.
    gmao.saveAssetPower = async (id, input) => {
      calls.push(["saveAssetPower", id, input]);
      const kw = Number(String(input.powerKw).replace(",", "."));
      if (!(kw > 0)) throw new Error("The power is a number above zero.");
      equipment.find((e) => e.assetId === input.assetId).powerKw = kw;
      return { saved: true, powerKw: kw };
    };
    window.electronAPI = { db: { gmao } };
    window.__app = createApp({ render: () => h(View, { companyId: "maintenance", ref: (view) => { window.__view = view; }, onChanged: () => calls.push(["changed"]) }) });
    window.__app.use(createI18nPlugin()).directive("tip", vTip);
    window.__app.mount("#app");
  }, { servedDeps: await servedDepsVersion(url), locale, equipment, orders });
  await page.locator(".att-head button").waitFor();
  return { page, errors };
}
const texts = async (locator) => (await locator.allTextContents()).map((s) => s.replace(/\s+/g, " ").trim());
const fill = async (page) => {
  const fields = page.locator(".att-form input");
  await fields.nth(0).fill("Atelier Froid"); await fields.nth(1).fill("1 rue de l’Exemple, 75000 Paris"); await fields.nth(2).fill("12345678900012");
  return fields.nth(3);
};

for (const locale of ["fr", "en"]) {
  test(`each equipment shows its last completed maintenance, and its attestation is prepared under a name (${locale})`, { skip: !url, timeout: 120000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
    try {
      const { page, errors } = await opened(browser, { locale }), copy = WORDS[locale];
      // Closed, it says what it is and that nothing is sent; it has read nothing yet.
      assert.equal((await page.locator(".att h3").textContent()).trim(), copy.title);
      assert.match((await page.locator(".att-sub").textContent()).trim(), copy.sub);
      assert.deepEqual([await page.locator(".att-body").count(), await page.evaluate(() => window.__calls.length)], [0, 0]);
      await page.getByRole("button", { name: copy.open }).click();
      // What the rule may cover, by site: the 120 kW group is not listed. Each line says what the dossiers hold:
      // the last completed maintenance and the day the next falls due, flagged once that day has passed. An
      // equipment with no completed maintenance says so and has no due day.
      const rows = page.locator(".att-list > li");
      await rows.first().waitFor();
      const read = [];
      for (let i = 0; i < await rows.count(); i += 1) read.push([await rows.nth(i).getAttribute("data-state"), ...(await texts(rows.nth(i).locator("> div:first-child > *")))]);
      assert.deepEqual(read, copy.rows);
      assert.deepEqual(await texts(page.locator(".att-list .att-flag")), [copy.rows[1][4], copy.rows[2][3]]);
      // The list cannot tell what the rule concerns, and says so. Equipment with no power on record stands apart,
      // closed until asked for, under the reason: it is not taken as inside or outside the rule.
      const apart = page.locator('details[data-part="unknown"]'), buttons = page.getByRole("button", { name: copy.prepare });
      assert.equal((await page.locator('[data-part="scope"]').textContent()).trim(), copy.scope);
      assert.deepEqual([await apart.evaluate((d) => d.open), await texts(apart.locator("> summary, > p")), await page.locator('[data-part="in"] > ul > li').count(), await apart.locator("li").count(), await buttons.count()], [false, copy.unknown, 3, 1, 2]);
      await apart.locator("summary").click();
      // No attestation can be prepared where there is no completed maintenance.
      assert.deepEqual([await buttons.count(), await rows.nth(2).getByRole("button").count()], [3, 0]);
      // It is made under a name: without one every button is held, and the reason is beside the field.
      assert.deepEqual([await buttons.evaluateAll((list) => list.map((b) => b.disabled)), await texts(page.locator(".att-form small"))], [[true, true, true], [copy.nameFirst]]);
      const name = await fill(page);
      await name.fill("   ");
      assert.equal(await buttons.first().isDisabled(), true);
      await name.fill(" Camille Durand ");
      assert.deepEqual([await buttons.evaluateAll((list) => list.map((b) => b.disabled)), await page.locator(".att-form small").count()], [[false, false, false], 0]);
      const [download] = await Promise.all([page.waitForEvent("download"), buttons.first().click()]);
      assert.equal(download.suggestedFilename(), "maintenance-attestation-OT-2025-031.pdf");
      assert.equal((await page.locator('.att [role="status"]').textContent()).trim(), copy.prepared);
      // Main is asked for that equipment, under the name, with the company and the document's words in the
      // reader's language: all of them, none blank.
      const [, team, sent] = await page.evaluate(() => window.__calls.find((c) => c[0] === "prepareAttestation"));
      assert.deepEqual([team, sent.assetId, sent.preparedBy, sent.lang, sent.operator], ["maintenance", "a1", "Camille Durand", locale, { name: "Atelier Froid", address: "1 rue de l’Exemple, 75000 Paris", siret: "12345678900012" }]);
      assert.deepEqual([Object.keys(sent.words).length, Object.values(sent.words).filter((w) => !String(w).trim())], [31, []]);
      // The page main is asked to print says what the dossier of the last maintenance holds, in that language.
      const printed = readFileSync(await download.path(), "utf8");
      for (const text of copy.document) assert.ok(printed.includes(text), text);
      assert.ok(!printed.includes("Filtres changés"), "the earlier maintenance's report is not this attestation's");
      // The view hands main the product's typeface as the bundled file itself, so the document reads like the product.
      assert.ok(Buffer.from(String(sent.font).replace(/^data:font\/ttf;base64,/, ""), "base64").equals(readFileSync(new URL("../src/assets/fonts/FiraSans-Regular.ttf", import.meta.url))), "the typeface sent is the bundled file");
      // Printed as main prints it (A4, the page's own margins), it is one sheet: the client is handed one per system.
      // It is set in that typeface, which the page carries: printing it asks no address for anything.
      const sheet = await browser.newPage(), asked = [];
      sheet.on("request", (request) => asked.push(request.url().slice(0, 80)));
      await sheet.setContent(printed);
      await sheet.evaluate(() => document.fonts.ready);
      const pdf = await sheet.pdf({ printBackground: true, format: "A4", preferCSSPageSize: true });
      assert.equal((await PDFDocument.load(pdf)).getPageCount(), 1);
      assert.deepEqual([await sheet.evaluate(() => [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/["']/g, ""))), /FiraSans/.test(Buffer.from(pdf).toString("latin1")), asked], [["Fira Sans"], true, []]);
      await sheet.close();
      // The list now says one was prepared here, when and by whom; the others still say none was.
      await page.locator('.att-list [data-part="handed"]').first().filter({ hasText: copy.made }).waitFor();
      assert.deepEqual(await texts(page.locator('.att-list [data-part="handed"]')), [copy.made, copy.rows[1][5], copy.rows[3][5]]);
      // The company is kept on this computer for the next time; the name is not.
      assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("bz.fluidOperator"))), { name: "Atelier Froid", address: "1 rue de l’Exemple, 75000 Paris", siret: "12345678900012" });
      // A refusal from main is said in the reader's words; nothing is downloaded and nothing is announced.
      await page.evaluate(() => { window.electronAPI.db.gmao.prepareAttestation = async () => { throw new Error("Error invoking remote method 'db:gmao:prepareAttestation': Error: A SIRET number has 14 digits."); }; });
      let downloads = 0;
      page.on("download", () => { downloads += 1; });
      await buttons.nth(1).click();
      await page.locator('.att [role="alert"]').waitFor();
      await page.waitForTimeout(300);
      assert.deepEqual([(await page.locator('.att [role="alert"]').textContent()).trim(), downloads, await page.locator('.att [role="status"]').count()], [copy.siret, 0, 0]);
      for (const width of [1280, 720]) { await page.setViewportSize({ width, height: 900 }); assert.deepEqual(await widening(page), [], `${locale} ${width}`); }
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });
}

// The brief says an equipment that holds refrigerant has no power on record, and leads here. The block must then
// open on that equipment, and take its power on the spot: until it is on record, nobody can say whether the
// two-yearly maintenance covers it.
const POWER = {
  fr: { enter: "Renseigner la puissance", field: "Puissance nominale (kW)", bad: "La puissance est un nombre supérieur à zéro.", save: "Enregistrer", line: "SUD-002 · Climatiseur · 9,5 kW" },
  en: { enter: "Enter the power", field: "Rated power (kW)", bad: "The power is a number above zero.", save: "Save", line: "SUD-002 · Climatiseur · 9.5 kW" },
};
for (const locale of ["fr", "en"]) {
  test(`opened from the brief on an equipment with no power on record, the block takes its power there (${locale})`, { skip: !url, timeout: 120000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
    try {
      const { page, errors } = await opened(browser, { locale, equipment: structuredClone(EQUIPMENT) }), t = POWER[locale];
      // Closed until the brief's line leads here: it then opens on the equipment, inside its closed group.
      assert.equal(await page.locator(".att-body").count(), 0);
      await page.evaluate(() => window.__view.show("a4"));
      const line = page.locator('.att-list > li[data-asset="a4"]');
      await line.waitFor();
      await page.locator('details[data-part="unknown"][open]').waitFor();
      await page.locator(".att-list > li.is-focused").waitFor();
      assert.deepEqual([await page.locator(".att-list > li.is-focused").getAttribute("data-asset"), await line.locator(".att-power").count()], ["a4", 0]);
      // Equipment whose power is known is not asked for it.
      assert.equal(await page.locator('.att-list > li[data-asset="a1"]').getByRole("button", { name: t.enter }).count(), 0);
      await line.getByRole("button", { name: t.enter }).click();
      assert.equal((await line.locator(".att-power label span").textContent()).trim(), t.field);
      // What is not a power is refused in the reader's words, and nothing is kept.
      await line.locator(".att-power input").fill("beaucoup");
      await line.getByRole("button", { name: t.save }).click();
      // Said beside the field, not at the top of the block.
      await line.locator('.att-power [role="alert"]').waitFor();
      assert.deepEqual([(await line.locator('.att-power [role="alert"]').textContent()).trim(), await page.locator('.att [role="alert"]').count()], [t.bad, 1]);
      if (shots) {
        mkdirSync(shots, { recursive: true });
        for (const theme of ["midnight", "light"]) for (const width of [1440, 720]) {
          await page.setViewportSize({ width, height: 900 });
          await page.evaluate((x) => document.documentElement.setAttribute("data-theme", x), theme);
          await waitForFonts(page);
          await page.waitForTimeout(400);
          await page.screenshot({ path: `${shots}/maintenance-attestations-power-${locale}-${theme === "midnight" ? "dark" : "light"}-${width}.png`, fullPage: true });
        }
      }
      await line.locator(".att-power input").fill("9,5");
      await line.getByRole("button", { name: t.save }).click();
      // Kept on the equipment, and read again: at 9.5 kW it now stands inside the rule's range, still in view.
      const moved = page.locator('.att-group[data-part="in"] li[data-asset="a4"]');
      await moved.waitFor();
      assert.deepEqual([(await moved.locator("strong").textContent()).trim(), await moved.getAttribute("class"), await page.locator(".att-power").count(), await page.locator('details[data-part="unknown"]').count(), await page.locator('.att [role="alert"]').count()], [t.line, "is-focused", 0, 0, 0]);
      const calls = await page.evaluate(() => window.__calls.filter((c) => c[0] !== "attestations"));
      assert.deepEqual(calls, [["saveAssetPower", "maintenance", { assetId: "a4", powerKw: "beaucoup" }], ["saveAssetPower", "maintenance", { assetId: "a4", powerKw: "9,5" }], ["changed"]]);
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });
}

test("a team with no equipment the rule may cover says so, and asks for nothing", { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const { page, errors } = await opened(browser, { equipment: [EQUIPMENT[4]], orders: [] });
    await page.getByRole("button", { name: WORDS.fr.open }).click();
    await page.locator(".att-note").waitFor();
    assert.deepEqual([await texts(page.locator(".att-note")), await page.locator(".att-form").count(), await page.locator(".att-list").count()], [[WORDS.fr.none], 0, 0]);
    // Main's refusal to read is shown, not an empty list passed for "nothing to do".
    const refused = await opened(browser);
    await refused.page.evaluate(() => { window.electronAPI.db.gmao.attestations = async () => { throw new Error("Team not found."); }; });
    await refused.page.getByRole("button", { name: WORDS.fr.open }).click();
    await refused.page.locator('.att [role="alert"]').waitFor();
    assert.deepEqual([await refused.page.locator(".att-list").count(), await refused.page.locator(".att-note").count()], [0, 0]);
    assert.deepEqual([...errors, ...refused.errors], []);
  } finally { await browser.close(); }
});

test("the attestations and the printed page, in both themes and at both widths", { skip: !url || !shots, timeout: 180000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    mkdirSync(shots, { recursive: true });
    for (const locale of ["fr", "en"]) {
      for (const theme of ["midnight", "light"]) for (const width of [1440, 720]) {
        const { page } = await opened(browser, { locale, theme, width });
        await page.getByRole("button", { name: WORDS[locale].open }).click();
        await (await fill(page)).fill("Camille Durand");
        await page.locator('details[data-part="unknown"] summary').click();
        if (theme === "light" && width === 1440) {
          // The page main prints, as a sheet of paper: what the client is handed.
          const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: WORDS[locale].prepare }).first().click()]);
          // At the width A4 leaves between the page's margins, as print lays it out.
          const sheet = await browser.newPage({ viewport: { width: 673, height: 1032 } });
          await sheet.emulateMedia({ media: "print" });
          await sheet.setContent(readFileSync(await download.path(), "utf8"));
          await sheet.screenshot({ path: `${shots}/maintenance-attestation-page-${locale}.png`, fullPage: true });
          await sheet.close();
        }
        await waitForFonts(page);
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${shots}/maintenance-attestations-${locale}-${theme === "midnight" ? "dark" : "light"}-${width}.png`, fullPage: true });
        await page.close();
      }
    }
  } finally { await browser.close(); }
});

// Review 71-B. A technician may write each of the six items to its full length. The attestation is then a document
// the owner signs and hands to the client: it may run to a second sheet, but an item cut in two by the page break
// cannot be read as one item, and a signature block split over two sheets is not a place to sign. Printed as main
// prints it (A4, the page's own margins), read back from the sheets themselves. Needs a browser, and no dev server.
test("an attestation whose six items are written to their full length prints whole: no item is cut by the page break and the signature block is in one piece", { timeout: 180000 }, async () => {
  const { attestationHtml, ATTESTATION_WORDS } = await import("../src/shared/maintenanceAttestation.js");
  const { FIELD_LIMITS, ANNEX_ITEMS } = await import("../src/shared/fieldReport.js");
  const { companyScreenMessages } = await import("../src/i18n/screen-company.js");
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // Each item is 600 characters of numbered words of its own, so that every word can be found on its sheet.
  const TAG = { checks: "ck", instruments: "in", measures: "me", faults: "fa", actions: "ac", advice: "ad" }, WORDS = 100;
  const full = (tag) => Array.from({ length: WORDS }, (_, i) => `${tag}${String(i + 1).padStart(3, "0")}`).join(" ").padEnd(FIELD_LIMITS.annex, ".");
  const annex = Object.fromEntries(ANNEX_ITEMS.map((key) => [key, full(TAG[key])]));
  assert.deepEqual([Object.keys(TAG), Object.values(annex).map((v) => v.length)], [[...ANNEX_ITEMS], ANNEX_ITEMS.map(() => 600)]);
  const row = { assetId: "a", equipment: "NRD-PAC · Pompe à chaleur · Daikin · EWYQ-016 · n° 4471", site: "SITE NORD", siteAddress: "1 rue des Essais, 69000 Lyon", room: "Local technique R+2", brand: "Daikin", model: "EWYQ-016", serial: "4471",
    client: "ACME", clientAddress: "12 avenue du Client, 69000 Lyon", powerKw: 12, scope: "in", dueDate: "2028-11-18", late: false, attestBy: "2026-12-03", prepared: null, earlier: [{ workOrderId: "w0", order: "OT-2024-00012", date: "2024-11-20" }],
    last: { workOrderId: "w", order: "OT-2026-00031", date: "2026-11-18", technician: "Zed Signataire", here: true, annex, notes: "Entretien complet de la pompe à chaleur : nettoyage des échangeurs, contrôle des pressions et des intensités, essai en charge." } };
  const font = `data:font/ttf;base64,${readFileSync(new URL("../src/assets/fonts/FiraSans-Regular.ttf", import.meta.url)).toString("base64")}`;
  const squash = (v) => String(v).normalize("NFKC").replace(/\s+/g, "");
  const MM = 72 / 25.4;
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    // The sheets of a page, as printed: for each, its text with no spaces, and how many words of each item it holds.
    const sheets = async (html) => {
      const page = await browser.newPage();
      await page.setContent(html);
      await page.evaluate(() => document.fonts.ready);
      const pdf = await page.pdf({ printBackground: true, format: "A4", preferCSSPageSize: true });
      await page.close();
      const doc = await pdfjs.getDocument({ data: new Uint8Array(pdf), useSystemFonts: true }).promise, out = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const items = (await (await doc.getPage(n)).getTextContent()).items, text = squash(items.map((i) => i.str).join(""));
        out.push({ text, items, held: Object.fromEntries(ANNEX_ITEMS.map((key) => [key, (text.match(new RegExp(`${TAG[key]}\\d{3}`, "g")) || []).length])) });
      }
      return out;
    };
    const wordsIn = (lang) => { const t = companyScreenMessages[lang].companyScreen; return Object.fromEntries(ATTESTATION_WORDS.map((key) => [key, t[`attestDoc${key[0].toUpperCase()}${key.slice(1)}`]])); };
    const pageOf = (lang, words, notes = row.last.notes) => attestationHtml({ row: { ...row, last: { ...row.last, notes } }, operator: { name: "Atelier Froid", address: "1 rue de l’Exemple, 75000 Paris", siret: "12345678900012" }, words, lang, font,
      day: (d) => new Intl.DateTimeFormat(lang, { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`)), number: (n) => new Intl.NumberFormat(lang).format(n) });
    // Where the signature block is: the sheets that hold its label, how far above the foot of its sheet the label
    // sits, and what follows it there. The label may be printed in several runs: it is the run from which the
    // following text reads as the label. The block is 20 mm high above a 12 mm margin: a label lower than 27 mm
    // has its block cut by the foot of the sheet.
    const signature = (printed, words) => {
      const on = printed.filter((sheet) => sheet.text.includes(squash(words.sign))), runs = on[0]?.items || [], wanted = squash(words.sign).slice(0, 12);
      const label = runs.find((run, at) => squash(run.str) && squash(runs.slice(at, at + 24).map((i) => i.str).join("")).startsWith(wanted));
      return { sheets: on.length, above: label ? Math.round(label.transform[5] / MM) : null, after: on[0] ? on[0].text.slice(on[0].text.indexOf(squash(words.sign))) : "" };
    };
    const whole = (printed, words) => { const sign = signature(printed, words); return sign.sheets === 1 && sign.above >= 12 + 15 && sign.after.includes("ZedSignataire"); };
    for (const lang of ["fr", "en", "ru"]) {
      const words = wordsIn(lang), html = pageOf(lang, words);
      const printed = await sheets(html);
      // A second sheet is what full-length items cost; never a third.
      assert.ok(printed.length >= 1 && printed.length <= 2, `${lang}: ${printed.length} sheets`);
      for (const key of ANNEX_ITEMS) {
        // Every word the technician wrote is printed, all on one sheet, under the item's own heading.
        const on = printed.filter((sheet) => sheet.held[key] > 0);
        assert.deepEqual([on.length, on[0]?.held[key], on[0]?.text.includes(squash(words[key]))], [1, WORDS, true], `${lang} ${key}: ${JSON.stringify(printed.map((sheet) => sheet.held[key]))}`);
      }
      // The signature block: its label once, with the name under it and the next maintenance after it on that sheet,
      // and room below the label for the block itself: it was not left to be cut.
      const sign = signature(printed, words);
      assert.deepEqual([sign.sheets, whole(printed, words), sign.after.includes(squash(words.next)), sign.after.includes(squash(words.footer))], [1, true, true, true], `${lang}: ${JSON.stringify({ ...sign, after: undefined })}`);
      // What the check sees when the rule is gone: the same page with nothing keeping a box whole is cut.
      const cut = await sheets(html.replace(/(\.box\{[^}]*?);break-inside:avoid\}/, "$1}"));
      assert.notEqual(cut.length, 0);
      assert.ok(html !== html.replace(/(\.box\{[^}]*?);break-inside:avoid\}/, "$1}") && ANNEX_ITEMS.some((key) => cut.filter((sheet) => sheet.held[key] > 0).length > 1), `${lang}: without the rule an item is cut`);
    }
    // The report's own text can be long too, and it pushes the signature block down the sheet until the block
    // meets the foot. Line after line of report, the block is never split: it goes to the next sheet in one piece,
    // and every item stays whole. The same lengths with nothing keeping the block whole do cut it, which is what
    // makes this a check of the rule and not of a lucky length.
    const words = wordsIn("fr"), unruled = (html) => html.replace(/(\.sign\{[^}]*?);break-inside:avoid\}/, "$1}");
    let met = 0;
    for (let lines = 20; lines <= 34; lines += 1) {
      const html = pageOf("fr", words, Array.from({ length: lines }, (_, i) => `Ligne ${i + 1} du compte rendu.`).join("\n")), printed = await sheets(html);
      assert.ok(whole(printed, words), `${lines} lines of report: ${JSON.stringify({ ...signature(printed, words), after: undefined })}`);
      for (const key of ANNEX_ITEMS) assert.deepEqual(printed.map((sheet) => sheet.held[key]).filter(Boolean), [WORDS], `${lines} lines of report, ${key}`);
      assert.notEqual(unruled(html), html);
      if (!whole(await sheets(unruled(html)), words)) met += 1;
    }
    assert.ok(met > 0, "over these lengths the signature block meets the foot of a sheet");
  } finally { await browser.close(); }
});
