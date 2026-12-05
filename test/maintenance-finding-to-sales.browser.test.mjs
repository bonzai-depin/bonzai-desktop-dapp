// A finding that needs a quote, on the maintenance brief of an owner who also runs a sales team:
// one named click proposes it there as a case. Without a name nothing can be sent, and the click
// carries the dossier, the chosen team and the owner's confirmation, nothing else.
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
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
    await page.evaluate(async () => {
      const { createApp, h } = await import("/node_modules/.vite/deps/vue.js");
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
    });
    // The line opens on the finding, in the technician’s words.
    await page.locator(".brief-line__head").filter({ hasText: /constat de technicien à chiffrer/ }).first().click();
    await page.getByText("Remplacer le compresseur, prévoir 4 h à deux").first().waitFor();
    const propose = page.getByRole("button", { name: "Proposer à Ventes Froid" });
    await propose.waitFor();
    assert.equal(await propose.isDisabled(), true, "nothing leaves without the owner's name");
    await page.getByLabel("Votre nom").first().fill("W. Pujar");
    if (process.env.BONZAI_SHOTS) await page.screenshot({ path: `${process.env.BONZAI_SHOTS}/finding-to-sales-1280.png`, fullPage: true });
    await propose.click();
    await page.getByText(/Constat proposé à Ventes Froid/).waitFor();
    assert.deepEqual(await page.evaluate(() => window.__calls), [{ companyId: "maintenance", input: { workOrderId: "wo1", targetTeamId: "ventes", decidedBy: "W. Pujar", confirmed: true } }]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
