// A finding that needs a quote, on the maintenance brief of an owner who also runs a sales team:
// one named click proposes it there as a case. Without a name nothing can be sent, and the click
// carries the dossier, the chosen team and the owner's confirmation, nothing else.
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { servedDepsVersion } from './helpers/served-deps.mjs';
const url = process.env.BONZAI_UI_URL;

test("a finding is proposed to the sales team by name, on one click, from the maintenance brief", { skip: !url, timeout: 90000 }, async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await page.route("**/*", (r) => (["127.0.0.1", "localhost"].includes(new URL(r.request().url()).hostname) ? r.continue() : r.abort()));
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas);color:var(--bz-text)}</style></head><body><div id="app"></div></body></html>');
    await page.evaluate(async (servedDeps) => {
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: Brief } = await import("/src/components/company/CompanyMaintenanceBrief.vue");
      const { i18n, createI18nPlugin } = await import("/src/i18n/index.js");
      i18n.setLocale("fr");
      const now = Date.now(), calls = (window.__calls = []);
      const finding = { type: "quote_needed", id: "wo1", workOrderId: "wo1", label: "OI-2026-0042 · Bruit anormal en toiture", site: "SITE NORD",
        findings: [{ label: "Groupe froid GF-1", outcome: "degraded", finding: "fault", nextAction: "Remplacer le compresseur, prévoir 4 h à deux", measurements: "BP 2,1 bar", estimate: { hours: 8, parts: [{ name: "Compresseur scroll", quantity: 1, reference: "ZR-61" }] }, on: "2026-11-21", by: "A. Martin" }] };
      const state = { decide: [{ code: "quotes_to_prepare", count: 1, params: {}, refs: [finding] }] };
      const api = new Proxy({
        brief: async () => structuredClone({ generatedAt: now, since: now - 86400000, seenAt: null, sections: { arrived: [], done: [], decide: state.decide, unplaced: [], watch: [] }, empty: !state.decide.length }),
        briefSeen: async () => ({}),
        quoteFindingTeams: async () => [{ id: "ventes", name: "Ventes Froid" }],
        proposeFindingToSales: async (companyId, input) => { calls.push({ companyId, input }); state.decide = []; return { caseId: "c1", teamId: "ventes", team: "Ventes Froid" }; },
        onChanged: () => () => {},
      }, { get: (target, key) => target[key] ?? (async () => ({})) });
      window.electronAPI = { db: { gmao: api } };
      window.__app = createApp({ render: () => h(Brief, { companyId: "maintenance" }) });
      window.__app.use(createI18nPlugin());
      window.__app.mount("#app");
    }, await servedDepsVersion(url));
    // The line opens on the finding, in the technician’s words.
    await page.locator(".brief-line__head").filter({ hasText: /constat de technicien à chiffrer/ }).first().click();
    await page.getByText("Remplacer le compresseur, prévoir 4 h à deux").first().waitFor();
    const propose = page.getByRole("button", { name: "Proposer à Ventes Froid" });
    await propose.waitFor();
    assert.equal(await propose.isDisabled(), true, "nothing leaves without the owner's name");
    await page.getByLabel("Votre nom").first().fill("C. Morel");
    if (process.env.BONZAI_SHOTS) await page.screenshot({ path: `${process.env.BONZAI_SHOTS}/finding-to-sales-1280.png`, fullPage: true });
    await propose.click();
    await page.getByText(/Constat proposé à Ventes Froid/).waitFor();
    assert.deepEqual(await page.evaluate(() => window.__calls), [{ companyId: "maintenance", input: { workOrderId: "wo1", targetTeamId: "ventes", decidedBy: "C. Morel", confirmed: true } }]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// One dossier is one sales case. The maintenance brief reads that case back, adds what was filed
// since to it, says why a finding is in front of the owner again, and takes accepted work back on
// the work order the finding was made on: no site to choose, no second work order.
test("the maintenance brief follows a finding at the sales team and takes the accepted work back on its own work order", { skip: !url, timeout: 90000 }, async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await page.route("**/*", (r) => (["127.0.0.1", "localhost"].includes(new URL(r.request().url()).hostname) ? r.continue() : r.abort()));
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas);color:var(--bz-text)}</style></head><body><div id="app"></div></body></html>');
    await page.evaluate(async (servedDeps) => {
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: Brief } = await import("/src/components/company/CompanyMaintenanceBrief.vue");
      const { i18n, createI18nPlugin } = await import("/src/i18n/index.js");
      i18n.setLocale("fr");
      const now = Date.now(), calls = (window.__calls = []);
      const found = (label, nextAction) => ({ label, outcome: "degraded", finding: "fault", nextAction, measurements: "", estimate: null, on: "2026-11-19", by: "A. Martin" });
      const sales = (state) => ({ teamId: "ventes", team: "Ventes Froid", caseId: "c1", state });
      const sections = { arrived: [], done: [], unplaced: [],
        decide: [
          { code: "work_received", count: 1, params: {}, refs: [{ type: "handover", id: "t1", label: "ACME · Condenseur C-2", team: "Ventes Froid", customer: "ACME", scope: "Nettoyage chimique", amountCents: 480000, proof: "Bon pour accord du 02/12", handedAt: now, workOrderId: "wo9", workOrderNumber: "OI-2026-0051" }] },
          { code: "quotes_to_prepare", count: 2, params: {}, refs: [
            { type: "quote_needed", id: "wo1", workOrderId: "wo1", label: "OI-2026-0042 · Bruit anormal en toiture", site: "SITE NORD", sales: sales("open"), findings: [found("Vanne V3V-1", "Vanne grippée : à remplacer avec le compresseur")] },
            { type: "quote_needed", id: "wo2", workOrderId: "wo2", label: "OI-2026-0047 · Fuite circuit", site: "SITE NORD", sales: sales("lost"), findings: [found("Circuit C-1", "Reprendre la brasure")] }] }],
        watch: [{ code: "findings_at_sales", count: 1, params: {}, refs: [{ type: "finding_case", id: "wo3", workOrderId: "wo3", label: "OI-2026-0049 · Ventilateur bruyant", team: "Ventes Froid", stage: "proposal", amountCents: 125000, handed: false }] }] };
      const api = new Proxy({
        brief: async () => structuredClone({ generatedAt: now, since: now - 86400000, seenAt: null, sections, empty: false }),
        briefSeen: async () => ({}),
        quoteFindingTeams: async () => [{ id: "ventes", name: "Ventes Froid" }],
        proposeFindingToSales: async (companyId, input) => { calls.push({ call: "propose", input }); return { caseId: "c1", teamId: "ventes", team: "Ventes Froid", added: true }; },
        takeOnHandoff: async (companyId, input) => { calls.push({ call: "takeOn", input }); return { workOrderId: "wo9", workOrderNumber: "OI-2026-0051", sameOrder: true }; },
        dismissQuoteFinding: async (companyId, input) => { calls.push({ call: "dismiss", input }); return { dismissed: true }; },
        onChanged: () => () => {},
      }, { get: (target, key) => target[key] ?? (async () => ({})) });
      window.electronAPI = { db: { gmao: api } };
      window.__app = createApp({ render: () => h(Brief, { companyId: "maintenance" }) });
      window.__app.use(createI18nPlugin());
      window.__app.mount("#app");
    }, await servedDepsVersion(url));
    // The case is read back with its price.
    await page.locator(".brief-line__head").filter({ hasText: /constat proposé à l’équipe qui vend/ }).first().click();
    await page.getByText(/Chiffré 1[\s ]250,00[\s ]€ par Ventes Froid · le client n’a pas répondu/).waitFor();
    // What was filed since goes to the case already open; the dossier takes no quote of its own meanwhile.
    await page.locator(".brief-line__head").filter({ hasText: /constats de technicien à chiffrer/ }).first().click();
    await page.getByText("Classé depuis la proposition à Ventes Froid").waitFor();
    await page.getByText("Le dossier ouvert chez Ventes Froid est perdu").waitFor();
    const open = page.locator(".brief-item").filter({ hasText: "OI-2026-0042" }), lost = page.locator(".brief-item").filter({ hasText: "OI-2026-0047" });
    // Each finding is decided on its card (review 28): Allow adds it to the case already open, or prepares the quote.
    assert.match(await open.locator(".approval-card__effect").textContent(), /^Ajoute ce constat au dossier client que Ventes Froid a ouvert/, "one fault, one price");
    assert.match(await lost.locator(".approval-card__effect").textContent(), /^Prépare un brouillon de devis sur OI-2026-0047/);
    assert.equal(await lost.getByRole("button", { name: "Proposer à Ventes Froid" }).count(), 1, "a lost case lets the finding be proposed again");
    await open.getByLabel("Votre nom").fill("C. Morel");
    if (process.env.BONZAI_SHOTS) for (const width of [1280, 800]) { await page.setViewportSize({ width, height: 900 }); await page.screenshot({ path: `${process.env.BONZAI_SHOTS}/finding-case-${width}.png`, fullPage: true }); }
    await open.getByRole("button", { name: "Autoriser une fois" }).click();
    await page.getByText("Constat ajouté au dossier de Ventes Froid.").waitFor();
    // No quote for a finding is a refusal on its card, with the owner's reason, which main keeps for the history.
    await lost.getByRole("button", { name: "Refuser" }).click();
    const confirmDeny = lost.getByRole("button", { name: "Confirmer le refus" });
    assert.equal(await confirmDeny.isDisabled(), true, "no refusal without its reason");
    await lost.getByLabel("Votre raison, lue par l’équipe").fill("Le client fait reprendre la brasure par son installateur.");
    await confirmDeny.click();
    await page.getByText("Constat écarté : aucun devis ne sera proposé pour lui.").waitFor();
    // Accepted work comes back on the work order the finding was made on.
    await page.locator(".brief-line__head").filter({ hasText: /chantiers? acceptés? par un client/ }).first().click();
    const back = page.locator(".brief-item").filter({ hasText: "ACME · Condenseur C-2" });
    assert.equal(await back.getByText("Site où les travaux sont réalisés").count(), 0, "no site to choose");
    await back.getByRole("button", { name: "Reprendre sur l’intervention OI-2026-0051" }).click();
    await page.getByText(/Travaux repris sur l’intervention OI-2026-0051/).waitFor();
    assert.deepEqual(await page.evaluate(() => window.__calls), [
      { call: "propose", input: { workOrderId: "wo1", targetTeamId: "ventes", decidedBy: "C. Morel", confirmed: true } },
      { call: "dismiss", input: { workOrderId: "wo2", decidedBy: "C. Morel", reason: "Le client fait reprendre la brasure par son installateur." } },
      { call: "takeOn", input: { conversationId: "t1", confirmed: true } }]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// Review 5, 3. A finding filed once the sold work came back is not that sale's: the case handed over takes nothing more.
// The brief says why the finding is here again and offers it for a maintenance quote or a new case, never "add to the case".
test("a finding filed after the sold work came back is priced apart, here or in a new case", { skip: !url, timeout: 90000 }, async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await page.route("**/*", (r) => (["127.0.0.1", "localhost"].includes(new URL(r.request().url()).hostname) ? r.continue() : r.abort()));
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent('<html data-theme="default"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:var(--bz-space-6);background:var(--bz-canvas);color:var(--bz-text);font-family:"Fira Sans",sans-serif}</style></head><body><div id="app"></div></body></html>');
    await page.evaluate(async (servedDeps) => {
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: Brief } = await import("/src/components/company/CompanyMaintenanceBrief.vue");
      const { i18n, createI18nPlugin } = await import("/src/i18n/index.js");
      i18n.setLocale("fr");
      const now = Date.now(), calls = (window.__calls = []);
      const later = { type: "quote_needed", id: "wo1", workOrderId: "wo1", label: "OI-2026-0042 · Bruit anormal en toiture", site: "SITE NORD", sales: { teamId: "ventes", team: "Ventes Froid", caseId: "c1", state: "settled" },
        findings: [{ label: "Détendeur D-1", outcome: "degraded", finding: "fault", nextAction: "Détendeur à remplacer", measurements: "", estimate: null, on: "2026-12-03", by: "A. Martin" }] };
      const state = { decide: [{ code: "quotes_to_prepare", count: 1, params: {}, refs: [later] }] };
      const api = new Proxy({
        brief: async () => structuredClone({ generatedAt: now, since: now - 86400000, seenAt: null, sections: { arrived: [], done: [], decide: state.decide, unplaced: [], watch: [] }, empty: !state.decide.length }),
        briefSeen: async () => ({}),
        quoteFindingTeams: async () => [{ id: "ventes", name: "Ventes Froid" }],
        proposeFindingToSales: async (companyId, input) => { calls.push(input); state.decide = []; return { caseId: "c2", teamId: "ventes", team: "Ventes Froid" }; },
        onChanged: () => () => {},
      }, { get: (target, key) => target[key] ?? (async () => ({})) });
      window.electronAPI = { db: { gmao: api } };
      window.__app = createApp({ render: () => h(Brief, { companyId: "maintenance" }) });
      window.__app.use(createI18nPlugin());
      window.__app.mount("#app");
    }, await servedDepsVersion(url));
    await page.locator(".brief-line__head").filter({ hasText: /constat de technicien à chiffrer/ }).first().click();
    const item = page.locator(".brief-item").filter({ hasText: "OI-2026-0042" });
    await item.getByText("Classé après que Ventes Froid a conclu son dossier, qui garde son prix").waitFor();
    assert.match(await item.locator(".approval-card__effect").textContent(), /^Prépare un brouillon de devis/, "the case handed over takes nothing more: a maintenance quote");
    await item.getByLabel("Votre nom").fill("C. Morel");
    if (process.env.BONZAI_SHOTS)
      for (const theme of ["default", "light"]) for (const width of [1440, 720]) {
        await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(400);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${theme} ${width}: no sideways scroll`);
        await page.screenshot({ path: `${process.env.BONZAI_SHOTS}/finding-after-sale-${theme}-${width}.png`, fullPage: true });
      }
    await item.getByRole("button", { name: "Proposer à Ventes Froid" }).click();
    await page.getByText(/Constat proposé à Ventes Froid : un dossier client y est ouvert/).waitFor();
    assert.deepEqual(await page.evaluate(() => window.__calls), [{ workOrderId: "wo1", targetTeamId: "ventes", decidedBy: "C. Morel", confirmed: true }], "a new case, in the team that sells");
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
