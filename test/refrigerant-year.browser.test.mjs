// The owner keeps the refrigerant register and makes the yearly declaration. The team prepares the year's figures
// from the dossiers, and the owner must be able to stand behind each one: a figure opens onto the records it is the
// sum of, a record that cannot be counted is named with the reason (a silent zero would be declared as "nothing more
// was charged"), and the export is a file in the owner's language, made under a name, that declares nothing.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright";
import { servedDepsVersion } from "./helpers/served-deps.mjs";
import { keepLocal } from "./helpers/local-host.mjs";
import { guardLocalServers } from "./helpers/local-servers.mjs";
import { waitForFonts } from "./helpers/fonts-loaded.mjs";
import { widening } from "./helpers/page-fits.mjs";
const url = process.env.BONZAI_UI_URL, shots = process.env.BONZAI_SHOTS_DIR;

const WORDS = {
  fr: { title: "Chiffres de l’année sur les fluides", open: "Voir les chiffres", sub: /Rien n’est déclaré ni envoyé\.$/,
    r410: "Chargé : 1,55 kg (opérations : 2) · Récupéré : 0,8 kg (opérations : 1)", r32: "Chargé : 0,9 kg (opérations : 1) · Récupéré : 0 kg (opérations : 0)",
    cited: ["18 nov. 2026 · OT-2026-090 · SITE NORD · NRD-001 · Groupe extérieur · Circuit 1", "Chargé · 1,2 kg"], checks: "Contrôles : 2 · Fuites constatées : 1 · Réparées : 1", results: ["aucune fuite constatée", "fuite réparée"],
    uncounted: ["Chargé · sans date : il n’appartient à aucune année", "Chargé · le fluide « Fréon » n’est pas une désignation de fluide frigorigène"],
    notHeld: "Ce que les dossiers ne contiennent jamais n’est pas ici : fluide acheté, cédé ou en stock.", nameFirst: "Écrivez d’abord votre nom.", export: "Exporter ces chiffres (CSV)",
    exported: "Chiffres exportés. Vérifiez-les avec votre registre avant de déclarer : rien n’a été déclaré ni envoyé.", earlier: "Chargé : 0 kg (opérations : 0) · Récupéré : 2 kg (opérations : 1)", none: "Aucune opération sur un fluide n’est enregistrée.",
    separator: ";", header: "Ligne;Fluide;Opération;Date;Dossier;Site;Équipement;Circuit;Quantité (kg);Résultat;Motif de non-comptage",
    total: "Total;R-410A;Chargé;;;;;;1,55;;", line: "Opération;R-410A;Chargé;2026-11-18;OT-2026-090;SITE NORD;NRD-001 · Groupe extérieur;Circuit 1;1,2;;", check: "Contrôle d’étanchéité;;Contrôle d’étanchéité;2026-11-19;OT-2026-090;SITE NORD;NRD-001 · Groupe extérieur;Vanne de service;;fuite réparée;",
    left: "Non compté;;Chargé;2026-07-01;OT-2026-041;SITE NORD;SUD-004 · Split;Liaison;;;le fluide « Fréon » n’est pas une désignation de fluide frigorigène" },
  en: { title: "Refrigerant figures for the year", open: "See the figures", sub: /Nothing is declared or sent\.$/,
    r410: "Charged: 1.55 kg (operations: 2) · Recovered: 0.8 kg (operations: 1)", r32: "Charged: 0.9 kg (operations: 1) · Recovered: 0 kg (operations: 0)",
    cited: ["Nov 18, 2026 · OT-2026-090 · SITE NORD · NRD-001 · Groupe extérieur · Circuit 1", "Charged · 1.2 kg"], checks: "Checks: 2 · Leaks found: 1 · Repaired: 1", results: ["no leak found", "leak repaired"],
    uncounted: ["Charged · no date: it belongs to no year", "Charged · fluid “Fréon” is not a refrigerant designation"],
    notHeld: "What the dossiers never hold is not here: refrigerant bought, ceded or in stock.", nameFirst: "Write your name first.", export: "Export these figures (CSV)",
    exported: "Figures exported. Check them against your register before declaring: nothing was declared or sent.", earlier: "Charged: 0 kg (operations: 0) · Recovered: 2 kg (operations: 1)", none: "No refrigerant operation is recorded.",
    separator: ",", header: "Line,Fluid,Operation,Date,Dossier,Site,Equipment,Circuit,Quantity (kg),Result,Reason not counted",
    total: "Total,R-410A,Charged,,,,,,1.55,,", line: "Operation,R-410A,Charged,2026-11-18,OT-2026-090,SITE NORD,NRD-001 · Groupe extérieur,Circuit 1,1.2,,", check: "Leak check,,Leak check,2026-11-19,OT-2026-090,SITE NORD,NRD-001 · Groupe extérieur,Vanne de service,,leak repaired,",
    left: "Not counted,,Charged,2026-07-01,OT-2026-041,SITE NORD,SUD-004 · Split,Liaison,,,fluid “Fréon” is not a refrigerant designation" },
};

// The team's fluid records as main reads them, counted by the product's own module: the page shows what main sends.
const unit = { assetId: "a1", equipment: "NRD-001 · Groupe extérieur", site: "SITE NORD", workOrderId: "w90", order: "OT-2026-090", circuit: "Circuit 1", refrigerant: "R-410A" };
const split = { assetId: "a2", equipment: "SUD-004 · Split", site: "SITE NORD", workOrderId: "w41", order: "OT-2026-041", circuit: "Liaison", refrigerant: "R32" };
const RECORDS = [
  { ...unit, id: "c1", operation: "added", quantityKg: 1.2, date: "2026-11-18" }, { ...unit, id: "c2", operation: "added", quantityKg: 0.35, date: "2026-11-18" },
  { ...unit, id: "v1", operation: "recovered", quantityKg: 0.8, date: "2026-11-18" },
  { ...unit, id: "k1", operation: "leak_test", quantityKg: null, date: "2026-03-02", leakResult: "not_found", order: "OT-2026-012", workOrderId: "w12" },
  { ...unit, id: "k2", operation: "leak_test", quantityKg: null, date: "2026-11-19", leakResult: "repaired", circuit: "Vanne de service" },
  { ...split, id: "c3", operation: "added", quantityKg: 0.9, date: "2026-06-02" },
  { ...split, id: "u1", operation: "added", quantityKg: 0.4, date: null }, { ...split, id: "u2", operation: "added", quantityKg: 0.4, date: "2026-07-01", refrigerant: "Fréon" },
  { ...unit, id: "o1", operation: "recovered", quantityKg: 2, date: "2025-12-30", order: "OT-2025-200", workOrderId: "w200" },
];

async function opened(browser, { locale = "fr", width = 1280, theme = "midnight", records = RECORDS } = {}) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(10000);
  await keepLocal(page);
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas);color:var(--bz-fg)}</style></head><body><div id="app"></div></body></html>`);
  await page.evaluate(async ({ servedDeps, locale, records }) => {
    const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
    const { default: View } = await import("/src/components/company/CompanyRefrigerantYear.vue");
    const served = await fetch("/src/components/company/CompanyRefrigerantYear.vue").then((r) => r.text());
    const { i18n, createI18nPlugin } = await import(served.match(/from ["']([^"']*\/src\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
    const { refrigerantYear, recordYear } = await import(served.match(/from ["']([^"']*\/src\/shared\/refrigerantYear\.js(?:\?[^"']*)?)["']/)[1]);
    const { vTip } = await import("/src/services/guide/tooltip.js");
    i18n.setLocale(locale);
    const calls = (window.__calls = []);
    const gmao = {
      fluidYear: async (id, input = {}) => { calls.push(["fluidYear", id, input]); const years = [...new Set(records.map(recordYear).filter(Boolean))].sort().reverse(); return { years, ...refrigerantYear({ year: input.year || years[0] || "", records }) }; },
      noteFluidYear: async (id, input) => { calls.push(["noteFluidYear", id, input]); return { noted: true }; },
    };
    window.electronAPI = { db: { gmao } };
    window.__app = createApp({ render: () => h(View, { companyId: "maintenance" }) });
    window.__app.use(createI18nPlugin()).directive("tip", vTip);
    window.__app.mount("#app");
  }, { servedDeps: await servedDepsVersion(url), locale, records });
  await page.locator(".rfy-head button").waitFor();
  return { page, errors };
}
const texts = async (locator) => (await locator.allTextContents()).map((s) => s.replace(/\s+/g, " ").trim());

for (const locale of ["fr", "en"]) {
  test(`a year's refrigerant figures open onto their records, name what is not counted, and export under a name (${locale})`, { skip: !url, timeout: 120000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
    try {
      const { page, errors } = await opened(browser, { locale }), copy = WORDS[locale];
      // Closed, it says what it is and that nothing is declared; it has read nothing yet.
      assert.equal((await page.locator(".rfy h3").textContent()).trim(), copy.title);
      assert.match((await page.locator(".rfy-sub").textContent()).trim(), copy.sub);
      assert.deepEqual([await page.locator(".rfy-body").count(), await page.evaluate(() => window.__calls.length)], [0, 0]);
      await page.getByRole("button", { name: copy.open }).click();
      // The latest year with a dated record, and the other years on offer.
      const year = page.locator(".rfy-year select");
      await year.waitFor();
      assert.deepEqual([await year.inputValue(), await texts(year.locator("option"))], ["2026", ["2026", "2025"]]);
      // Each fluid's figures, in the reader's number format.
      const fluids = page.locator('[data-part="fluids"] > li');
      assert.deepEqual(await texts(fluids.locator("> strong")), ["R-32", "R-410A"]);
      assert.deepEqual(await texts(fluids.locator("> span")), [copy.r32, copy.r410]);
      // A figure opens onto the records it is the sum of: the day, the dossier, the site, the equipment, the mass.
      const cited = fluids.nth(1).locator(".rfy-cited li");
      assert.equal(await cited.first().isVisible(), false);
      await fluids.nth(1).locator("summary").click();
      assert.equal(await cited.count(), 3);
      assert.deepEqual(await texts(cited.first().locator("> *")), copy.cited);
      // Leak checks, on the equipment they were made on, with what each found.
      const checks = page.locator('[data-part="checks"] > li');
      assert.deepEqual([await texts(checks.locator("> strong")), await texts(checks.locator("> span"))], [["NRD-001 · Groupe extérieur · SITE NORD"], [copy.checks]]);
      await checks.first().locator("summary").click();
      assert.deepEqual(await texts(checks.first().locator(".rfy-cited b")), copy.results);
      // What is in no figure is named, with the reason, beside what the dossiers never hold.
      assert.deepEqual(await texts(page.locator('[data-part="uncounted"] > li > span')), copy.uncounted);
      assert.match((await texts(page.locator('[data-part="uncounted"] > li > strong')))[1], /OT-2026-041 · SITE NORD · SUD-004 · Split · Liaison$/);
      assert.ok((await texts(page.locator(".rfy-note"))).includes(copy.notHeld));

      // The export is made under a name: with none it is held, and says why.
      const button = page.getByRole("button", { name: copy.export });
      assert.deepEqual([await button.isDisabled(), (await page.locator(".rfy-export small").textContent()).trim()], [true, copy.nameFirst]);
      await page.locator(".rfy-export input").fill("   ");
      assert.equal(await button.isDisabled(), true);
      await page.locator(".rfy-export input").fill(" Camille Durand ");
      assert.deepEqual([await button.isDisabled(), await page.locator(".rfy-export small").count()], [false, 0]);
      await page.evaluate(() => { window.__calls.length = 0; });
      const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
      assert.equal(download.suggestedFilename(), "refrigerant-year-2026.csv");
      const file = readFileSync(await download.path(), "utf8");
      // The figures are read again, then the trace is left, and only then does the file exist.
      assert.deepEqual(await page.evaluate(() => window.__calls), [["fluidYear", "maintenance", { year: "2026" }], ["noteFluidYear", "maintenance", { year: "2026", preparedBy: "Camille Durand" }]]);
      assert.equal((await page.locator('.rfy [role="status"]').textContent()).trim(), copy.exported);
      // The file: accents kept, the columns in the owner's words, the separator the owner's spreadsheet reads.
      assert.equal(file.charCodeAt(0), 0xfeff);
      const rows = file.slice(1).trimEnd().split("\r\n"), cells = rows.map((r) => r.split(copy.separator));
      assert.equal(rows[0], copy.header);
      for (const expected of [copy.total, copy.line, copy.check, copy.left]) assert.ok(rows.includes(expected), `${expected}\n${rows.join("\n")}`);
      assert.equal(rows.length, 1 + 3 + 4 + 2 + 2, "three totals, their four operations, two leak checks, two records not counted");
      assert.ok(cells.every((c) => c.length === 11), "every line has the header's columns");
      // Each total is the sum of the operation lines under it.
      const kg = (s) => Number(s.replace(",", "."));
      for (const total of cells.filter((c) => c[0] === cells[1][0])) {
        const parts = cells.filter((c) => c[0] === cells[2][0] && c[1] === total[1] && c[2] === total[2]);
        assert.equal(Math.round(parts.reduce((sum, c) => sum + kg(c[8]), 0) * 1e6) / 1e6, kg(total[8]), total.join(" "));
      }
      // A record not counted carries no quantity into the file.
      assert.deepEqual(cells.slice(1).filter((c) => c[10]).map((c) => [c[0], c[8]]), [[cells.at(-1)[0], ""], [cells.at(-1)[0], ""]]);

      // Another year holds its own operations; the record with no day is still named, the one dated 2026 is not.
      await year.selectOption("2025");
      await page.locator('[data-part="fluids"] > li > span', { hasText: copy.earlier }).waitFor();
      assert.deepEqual([await page.locator('[data-part="checks"]').count(), await texts(page.locator('[data-part="uncounted"] > li > span')), await page.locator('.rfy [role="status"]').count()], [0, [copy.uncounted[0]], 0]);
      for (const width of [1280, 720]) { await page.setViewportSize({ width, height: 900 }); assert.deepEqual(await widening(page), [], `${locale} ${width}`); }
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });
}

test("a team with no refrigerant record reads so and is offered no export; what main refuses is said", { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const { page, errors } = await opened(browser, { records: [] });
    await page.getByRole("button", { name: WORDS.fr.open }).click();
    await page.locator(".rfy-note", { hasText: WORDS.fr.none }).waitFor();
    assert.deepEqual([await page.locator(".rfy-export").count(), await page.locator(".rfy-year").count(), await page.locator(".rfy-list").count()], [0, 0, 0]);
    // Only records with no day: they are named, and there is still nothing to export as a year's figures.
    const undated = await opened(browser, { records: [RECORDS[6]] });
    await undated.page.getByRole("button", { name: WORDS.fr.open }).click();
    await undated.page.locator('[data-part="uncounted"] > li').waitFor();
    assert.deepEqual([await undated.page.locator(".rfy-export").count(), await undated.page.locator(".rfy-year").count(), await texts(undated.page.locator('[data-part="uncounted"] > li > span'))], [0, 0, [WORDS.fr.uncounted[0]]]);
    // A refusal from main is shown, and no file is made.
    const refused = await opened(browser);
    await refused.page.getByRole("button", { name: WORDS.fr.open }).click();
    await refused.page.locator(".rfy-export input").fill("Camille Durand");
    await refused.page.evaluate(() => { window.electronAPI.db.gmao.noteFluidYear = async () => { throw new Error("Team not found."); }; });
    let downloads = 0;
    refused.page.on("download", () => { downloads += 1; });
    await refused.page.getByRole("button", { name: WORDS.fr.export }).click();
    await refused.page.locator('.rfy [role="alert"]').waitFor();
    await refused.page.waitForTimeout(300);
    assert.deepEqual([downloads, await refused.page.locator('.rfy [role="status"]').count()], [0, 0]);
    assert.deepEqual([...errors, ...undated.errors, ...refused.errors], []);
  } finally { await browser.close(); }
});

test("the year's figures, in both themes and at both widths", { skip: !url || !shots, timeout: 180000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    mkdirSync(shots, { recursive: true });
    for (const locale of ["fr", "en"]) for (const theme of ["midnight", "light"]) for (const width of [1440, 720]) {
      const { page } = await opened(browser, { locale, theme, width });
      await page.getByRole("button", { name: WORDS[locale].open }).click();
      await page.locator('[data-part="fluids"] > li').nth(1).locator("summary").click();
      await page.locator('[data-part="checks"] > li').first().locator("summary").click();
      await page.locator(".rfy-export input").fill("Camille Durand");
      await waitForFonts(page);
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${shots}/refrigerant-year-${locale}-${theme === "midnight" ? "dark" : "light"}-${width}.png`, fullPage: true });
      await page.close();
    }
  } finally { await browser.close(); }
});
