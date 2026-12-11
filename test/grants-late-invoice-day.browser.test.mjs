// A grants dossier filed before its works invoice day was recorded can never have its 12-month filing window checked.
// The form opens that one day once, with the document it is read on and the name of who records it; the offer and
// signature days stay locked, and once recorded the invoice day is locked too and says who recorded it (review 5, 9).
// Fixture data only.
import "./helpers/local-host.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
const url = process.env.BONZAI_UI_URL;
const shots = process.env.BONZAI_SHOTS_DIR;

test("a dossier filed without its invoice day takes it once, named and sourced, and then says who recorded it", { skip: !url, timeout: 90000 }, async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await page.route("**/*", (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent('<html data-theme="default"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/guide.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{padding:var(--bz-space-6);margin:0;background:var(--bz-canvas);color:var(--bz-fg);font-family:"Fira Sans",sans-serif}*{box-sizing:border-box}</style></head><body><div id="app"></div></body></html>');
    await page.evaluate(async () => {
      const source = await fetch("/src/components/company/CompanyGrants.vue").then((r) => r.text());
      const { createApp } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
      const { default: View } = await import("/src/components/company/CompanyGrants.vue");
      const { operationText } = await import("/src/i18n/operations.js");
      const { i18n } = await import("/src/i18n/index.js");
      i18n.setLocale("fr");
      const filedAt = Date.now() - 20 * 86400000;
      const dossier = { id: "filed", revision: 4, title: "Climatisation · École des Alizés", beneficiary: "École des Alizés", territory: "Martinique", scheme: "CEE", stage: "submitted",
        documentIds: ["inv"], history: [{ from: "review", to: "submitted", at: filedAt, evidence: "Accusé de dépôt" }], offerAcceptedDay: "2026-05-02", offerAcceptedSource: "offre.pdf", quoteSignedDay: "2026-05-10", quoteSignedSource: "devis.pdf",
        invoiceDay: null, invoiceSource: "", estimatedCents: 260000, awardedCents: 0, receivedCents: 0, payments: [], corrections: [] };
      window.fixture = { dossiers: [dossier], documents: [{ id: "inv", label: "Facture F-2026-118.pdf", dossierId: "filed", documentType: "invoice", createdAt: filedAt - 86400000 }], events: [] };
      window.saved = [];
      window.electronAPI = { db: { companyGrants: {
        snapshot: async () => structuredClone(window.fixture),
        onChanged: (callback) => { window.grantsChanged = callback; return () => {}; },
        // The server keeps who recorded the late day; the form's name field never travels as the record's own.
        saveDossier: async (_id, input) => {
          window.saved.push(structuredClone(input));
          const d = { ...input, revision: input.revision + 1, invoiceEnteredBy: input.invoiceEnteredByName };
          delete d.invoiceEnteredByName;
          window.fixture.dossiers = [d];
          return structuredClone(d);
        },
      } } };
      const app = createApp(View, { companyId: "grants" });
      app.config.globalProperties.$ui = (s) => operationText(s, "fr");
      app.mount("#app");
    });
    await page.getByRole("button", { name: /Climatisation · École/ }).click();
    await page.locator(".grant-detail-tabs").getByRole("button", { name: "Informations", exact: true }).click();
    const invoice = page.getByLabel("Facture des travaux du"), offer = page.getByLabel("Offre de prime acceptée le");
    await invoice.waitFor();
    assert.equal(await offer.isDisabled(), true, "the offer day stays locked once filed");
    assert.equal(await invoice.isDisabled(), false, "the missing invoice day is open, once");
    assert.equal(await page.getByLabel("Saisi par").count(), 0, "nothing to name before a day is typed");
    await invoice.fill("2026-10-20");
    const by = page.getByLabel("Saisi par");
    await by.waitFor();
    await by.fill("Claire Martin");
    // The day is read on a document of the dossier: entering it "without a document" is not offered here.
    const read = page.getByLabel("Lu sur").nth(2);
    assert.equal(await read.locator("option", { hasText: "Saisi sans pièce" }).count(), 0);
    await read.selectOption({ label: "Facture F-2026-118.pdf" });
    if (shots) {
      mkdirSync(shots, { recursive: true });
      for (const theme of ["default", "light"]) for (const width of [1440, 720]) {
        await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
        await page.setViewportSize({ width, height: 1000 });
        await by.scrollIntoViewIfNeeded();
        await page.waitForTimeout(250);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${theme} ${width}: no sideways scroll`);
        await page.screenshot({ path: `${shots}/grants-late-invoice-${theme}-${width}.png` });
      }
      await page.setViewportSize({ width: 1440, height: 1000 });
    }
    await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
    await page.waitForFunction(() => window.saved.length === 1);
    assert.deepEqual(await page.evaluate(() => [window.saved[0].invoiceDay, window.saved[0].invoiceSource, window.saved[0].invoiceEnteredByName]), ["2026-10-20", "Facture F-2026-118.pdf", "Claire Martin"]);
    // Recorded: the day is locked like the others, and the form says who recorded it after the filing.
    await page.evaluate(() => window.grantsChanged({ companyId: "grants" }));
    await page.getByText("Jour de facture saisi après le dépôt par Claire Martin", { exact: true }).waitFor();
    assert.equal(await invoice.isDisabled(), true);
    assert.equal(await page.getByLabel("Saisi par").count(), 0);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
