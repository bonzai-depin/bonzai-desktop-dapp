// A finding becomes a quote, on a grouped invoice. Work the sales team sold comes back on the work order its finding was made on, with
// the price the customer agreed to and its proof (soldWork.js). The work order's own invoice starts from that price;
// an invoice of several work orders, made in the billing view, knew nothing of it: the owner retyped a price that was
// on record in another team, at whatever rate the form proposed. A price typed twice is how an invoice comes to
// differ from what the customer signed.
//
// A selected work order that carries agreed sold work now offers it as a line. The amount is the one agreed when the
// case gives it before tax; said with tax, or with no basis, it is left to enter. The rate is the one of the work
// order's contract; with no contract it is left empty, and nothing is calculated or sent until the owner enters it.
// Empty is never read as 0 % or as no price.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { keepLocal } from "./helpers/local-host.mjs";
import { guardLocalServers } from "./helpers/local-servers.mjs";
import { waitForFonts } from "./helpers/fonts-loaded.mjs";
const url = process.env.BONZAI_UI_URL, shots = process.env.BONZAI_SHOTS_DIR;

const WORDS = {
  fr: { create: "Nouvelle facture", legend: "Travaux vendus", add: "Ajouter à la facture", addOf: "Ajouter à la facture : OT-2027-002 · Compresseur à remplacer",
    sold: "Vendu par l’équipe Ventes Froid", proof: "Accord du client : Bon pour accord du 02/12", ht: /^4[\s  ]800,00[\s  ]€ HT$/, ttc: /^1[\s  ]200,00[\s  ]€ TTC$/,
    from: "Le montant part de ce que le client a accepté.", enter: "Ce prix n’est pas exprimé hors taxes : saisissez le montant HT.",
    rateNone: "Aucun devis ni contrat ne donne le taux de TVA de ces travaux : saisissez-le.", save: "Enregistrer", total: /^6[\s  ]293,00[\s  ]€$/ },
  en: { create: "New invoice", legend: "Work sold", add: "Add to the invoice", addOf: "Add to the invoice: OT-2027-002 · Compresseur à remplacer",
    sold: "Sold by Ventes Froid", proof: "Customer’s agreement: Bon pour accord du 02/12", ht: /^€4,800\.00 excl\. VAT$/, ttc: /^€1,200\.00 incl\. VAT$/,
    from: "The amount starts from what the customer agreed to.", enter: "This price is not given before tax: enter the amount excluding VAT.",
    rateNone: "No quote and no contract give the VAT rate for this work: enter it.", save: "Save", total: /^€6,293\.00$/ },
};

// The billing view of a maintenance team: three closed work orders of one client. The sales team sold work on two of
// them: one on a site under contract, at a price before tax; one on a site with no contract, at a price said with tax.
async function billing(browser, { locale = "fr", theme = "midnight", width = 1440 } = {}) {
  const page = await browser.newPage({ viewport: { width, height: 1000 } }), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(10000);
  await keepLocal(page);
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/components/company/company-workspace.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas);color:var(--bz-fg)}</style></head><body><div id="app"></div></body></html>`);
  await page.evaluate(async ({ locale }) => {
    const source = await fetch("/src/components/company/CompanyBilling.vue").then((r) => r.text());
    const { createApp, h } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
    const { default: View } = await import("/src/components/company/CompanyBilling.vue");
    const { i18n, createI18nPlugin } = await import(source.match(/from ["']([^"']*\/src\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
    i18n.setLocale(locale);
    const calls = (window.__calls = []);
    const order = (id, title, serviceContractId) => ({ id, clientId: "a", serviceContractId, workOrderNumber: `OT-2027-00${id.slice(-1)}`, title, serviceAcceptanceReference: `PV-${id.slice(-1)}`, serviceAcceptanceReceivedAt: 1, billingStatus: "ready_to_invoice" });
    const snapshot = {
      profiles: [], dossiers: [], legacy: [], subcontractors: [], events: [], invoices: [], chorusConnections: [],
      clients: [{ id: "a", name: "Ateliers Martin" }],
      // The contract holds the rate of its sites' work, as main reads it for this view.
      contracts: [{ id: "k1", name: "Contrat Martin", clientId: "a", vatRate: 8.5 }],
      workOrders: [order("wo2", "Compresseur à remplacer", "k1"), order("wo3", "Remplacement de la CTA", null), order("wo5", "Contrôle annuel", "k1")],
    };
    window.electronAPI = { db: {
      companyBilling: new Proxy({ snapshot: async () => structuredClone(snapshot), saveInvoice: async (company, input) => { calls.push(JSON.parse(JSON.stringify(input))); return { ...input, id: "inv1", revision: 1 }; } }, { get: (target, name) => target[name] ?? (async () => ({})) }),
      recordOperations: { partsForOrders: async () => [] },
    } };
    // What the maintenance snapshot carries of the sales team's cases, read by main from them (soldWork.js).
    const gmaoData = { workOrders: [], soldWork: { pricing: [], agreed: [
      { workOrderId: "wo2", teamId: "ventes", team: "Ventes Froid", caseId: "c2", amountCents: 480000, amountBasis: "ht", evidenceReference: "Bon pour accord du 02/12", takenAt: 1, fromFinding: true },
      { workOrderId: "wo3", teamId: "ventes", team: "Ventes Froid", caseId: "c3", amountCents: 120000, amountBasis: "ttc", evidenceReference: "Devis signé le 05/12", takenAt: 1, fromFinding: false },
    ] } };
    createApp({ render: () => h(View, { companyId: "maintenance", gmaoData }) }).use(createI18nPlugin()).mount("#app");
  }, { locale });
  return { page, errors };
}
// A new invoice of this client's work orders, none selected yet.
async function unitInvoice(page, w) {
  await page.getByRole("button", { name: w.create }).first().click();
  const form = page.locator("form.billing-form");
  await form.waitFor();
  await form.locator("select").first().selectOption("a");
  await form.locator("select").filter({ has: page.locator("option[value=unit]") }).selectOption("unit");
  return form;
}
const take = (form, id) => form.locator(`.billing-check input[value=${id}]`).check();
const lines = (form) => form.locator(".billing-line-editor").evaluateAll((rows) => rows.map((row) => [...row.querySelectorAll("input")].slice(0, 4).map((input) => input.value)));
const texts = async (locator) => (await locator.allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
const sent = (page) => page.evaluate(() => window.__calls);

for (const locale of ["fr", "en"])
  test(`a grouped invoice is offered the work sold on its work orders, at the price agreed and the contract's rate (${locale})`, { skip: !url, timeout: 120000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
    try {
      const w = WORDS[locale], { page, errors } = await billing(browser, { locale }), form = await unitInvoice(page, w);
      const offers = form.locator("[data-sold-offers]");
      // Nothing is offered for a work order that is not on this invoice, nor for one nothing was sold on.
      assert.equal(await offers.count(), 0);
      await take(form, "wo5");
      assert.equal(await offers.count(), 0);
      // ── A work order that carries agreed sold work: what was agreed is said as on the work order, and offered.
      await take(form, "wo2");
      await offers.waitFor();
      assert.equal((await offers.locator("legend").innerText()).trim(), w.legend);
      assert.deepEqual(await texts(offers.locator(".billing-sold__order")), ["OT-2027-002 · Compresseur à remplacer"]);
      assert.deepEqual(await texts(offers.locator("[data-sold=agreed] strong, [data-sold=agreed] small")), [w.sold, w.proof]);
      assert.match((await offers.locator(".sold-work__amount").innerText()).trim(), w.ht);
      assert.equal((await offers.locator("[data-sold=invoice]").innerText()).trim(), w.from);
      const add = offers.getByRole("button", { name: w.addOf, exact: true });
      assert.equal((await add.innerText()).trim(), w.add);
      assert.deepEqual(await lines(form), [["", "1", "0", "20"]], "the form's own empty line, until then");
      await add.click();
      // The line is the agreed price, before tax as the case says it is, at the rate the work order's contract holds.
      // It takes the place of the form's empty first line, and is offered once.
      assert.deepEqual(await lines(form), [["OT-2027-002 · Compresseur à remplacer", "1", "4800", "8.5"]]);
      assert.equal(await offers.count(), 0, "offered once: the line is on the invoice");
      assert.equal(await form.locator("[data-vat-missing]").count(), 0);
      // ── A price the case gives with tax, on a site with no contract: neither the amount nor the rate is on record.
      await take(form, "wo3");
      await offers.waitFor();
      assert.match((await offers.locator(".sold-work__amount").innerText()).trim(), w.ttc);
      assert.equal((await offers.locator("[data-sold=invoice]").innerText()).trim(), w.enter);
      await offers.getByRole("button", { name: w.add }).click();
      // 1 200 € with tax is not 1 200 € before tax, and no rate is on record to undo it with: both fields stay empty.
      assert.deepEqual(await lines(form), [["OT-2027-002 · Compresseur à remplacer", "1", "4800", "8.5"], ["OT-2027-003 · Remplacement de la CTA", "1", "", ""]]);
      assert.deepEqual(await texts(form.locator("[data-vat-missing]")), [w.rateNone]);
      assert.equal((await form.locator(".billing-total strong").innerText()).trim(), "—", "no total is shown from a line with no price and no rate");
      // The invoice is not saved so. An empty field is not 0: the form holds it, and nothing reaches main.
      const second = form.locator(".billing-line-editor").nth(1).locator("input");
      assert.deepEqual([await second.nth(2).evaluate((el) => el.validity.valueMissing), await second.nth(3).evaluate((el) => el.validity.valueMissing)], [true, true]);
      await form.evaluate((el) => { for (const f of el.querySelectorAll("input[required]:not([type=number]), textarea[required]")) if (!f.value) { f.value = "Fixture"; f.dispatchEvent(new Event("input", { bubbles: true })); } });
      await form.getByRole("button", { name: w.save, exact: true }).click();
      await page.waitForTimeout(200);
      assert.deepEqual(await sent(page), [], "nothing is saved with a price or a rate missing");
      // The owner enters both: the note goes and the total is the two lines with their tax. One of the two is not
      // enough, whichever it is.
      await second.nth(3).fill("8.5");
      assert.equal((await form.locator(".billing-total strong").innerText()).trim(), "—", "the price is still missing");
      await second.nth(3).fill("");
      await second.nth(2).fill("1000");
      assert.equal((await form.locator(".billing-total strong").innerText()).trim(), "—", "the rate is still missing");
      assert.deepEqual(await texts(form.locator("[data-vat-missing]")), [w.rateNone]);
      await second.nth(3).fill("8.5");
      assert.equal(await form.locator("[data-vat-missing]").count(), 0);
      assert.match((await form.locator(".billing-total strong").innerText()).trim(), w.total);
      await form.getByRole("button", { name: w.save, exact: true }).click();
      await page.waitForFunction(() => window.__calls.length === 1);
      // What reaches main: the three work orders, and each sold line with the case it is read from.
      const [saved] = await sent(page);
      assert.deepEqual(saved.workOrderIds, ["wo5", "wo2", "wo3"]);
      assert.deepEqual(saved.lines.map((l) => [l.description, l.quantity, l.unitCents, l.vatRate, l.salesCaseId]), [
        ["OT-2027-002 · Compresseur à remplacer", 1, 480000, 8.5, "c2"],
        ["OT-2027-003 · Remplacement de la CTA", 1, 100000, 8.5, "c3"],
      ]);
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });

test("a sold line the owner removes is offered again, and an invoice of another kind is offered nothing", { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const w = WORDS.fr, { page, errors } = await billing(browser), form = await unitInvoice(page, w), offers = form.locator("[data-sold-offers]");
    await take(form, "wo2");
    await offers.getByRole("button", { name: w.add }).click();
    assert.equal(await offers.count(), 0);
    // The owner adds a line of their own, then removes the sold one: it is theirs to put back.
    await form.locator(".billing-line-editor").last().locator("xpath=following-sibling::button").click();
    assert.equal((await lines(form)).length, 2);
    await form.locator(".billing-line-editor").first().locator("button").click();
    await offers.waitFor();
    assert.deepEqual(await lines(form), [["", "1", "0", "20"]], "the form's own lines keep the form's rate, as before");
    // An invoice that is not one of work orders takes none, and is offered nothing.
    await form.locator("select").filter({ has: page.locator("option[value=unit]") }).selectOption("standalone");
    assert.equal(await offers.count(), 0);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test("the work sold offered to an invoice reads in both themes and at both widths", { skip: !url || !shots, timeout: 240000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    mkdirSync(shots, { recursive: true });
    for (const locale of ["fr", "en"]) for (const theme of ["midnight", "light"]) for (const width of [1440, 720]) {
      const tag = `${locale}-${theme === "midnight" ? "dark" : "light"}-${width}`, w = WORDS[locale];
      const { page, errors } = await billing(browser, { locale, theme, width }), form = await unitInvoice(page, w);
      await take(form, "wo2");
      await take(form, "wo3");
      const offers = form.locator("[data-sold-offers]");
      await offers.waitFor();
      await waitForFonts(page);
      await page.waitForTimeout(400);
      await offers.scrollIntoViewIfNeeded();
      await offers.screenshot({ path: `${shots}/billing-sold-offers-${tag}.png` });
      await offers.getByRole("button", { name: w.add }).first().click();
      await offers.getByRole("button", { name: w.add }).first().click();
      const editors = form.locator(".billing-line-editor");
      await editors.nth(1).scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await editors.nth(1).locator("xpath=..").screenshot({ path: `${shots}/billing-sold-lines-${tag}.png` });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${tag}: no horizontal scroll`);
      assert.equal(await form.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true, `${tag}: the form holds its lines`);
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});
