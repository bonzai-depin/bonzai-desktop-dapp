// A new maintenance team opens on its first steps. Their next step is the screen's one filled button (DESIGN.md: one
// primary action per context): "New work order" stays at hand, quieter, and the team's screen is told so for its own
// buttons. Once the first steps are done or hidden, a new work order is the filled button again. Fixture data only.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
const url = process.env.BONZAI_UI_URL;
const shots = process.env.BONZAI_SHOTS_DIR;

async function mount(page, { visible = true, theme = "default" } = {}) {
  await page.route("**/*", (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fields.css"><style>body{margin:0;padding:var(--bz-space-6);background:var(--bz-canvas);color:var(--bz-fg);font-family:"Fira Sans",sans-serif}*{box-sizing:border-box}</style></head><body><div id="app"></div></body></html>`);
  await page.evaluate(async ([visible, servedDeps]) => {
    const { createApp, reactive, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
    const { default: Gmao } = await import("/src/components/company/CompanyGmao.vue");
    const { i18n, createI18nPlugin } = await import("/src/i18n/index.js");
    i18n.setLocale("fr");
    const run = { visible, done: 0, next: "register", facts: {}, steps: [{ key: "register", status: "todo" }, { key: "layout", status: "waiting" }, { key: "mailbox", status: "todo" }, { key: "clientLink", status: "waiting" }] };
    const brief = { generatedAt: Date.now(), since: Date.now() - 86400000, seenAt: null, empty: true, sections: { arrived: [], done: [], decide: [], unplaced: [], watch: [] } };
    window.electronAPI = { db: { gmao: new Proxy({ firstRun: async () => run, brief: async () => brief, manuals: async () => ({ manuals: [] }), onChanged: () => () => {} }, { get: (target, name) => target[name] ?? (async () => ({})) }) } };
    const data = reactive({ contract: { name: "Opérations" }, clients: [], serviceContracts: [], sites: [], assets: [], plans: [], workOrders: [], procurements: [], suppliers: [], quotes: [], invoices: [], documents: [], events: [], attachmentSheets: [], notifications: [], handoffs: [], documentIntake: [], outbox: [], kpis: {} });
    const store = { state: { activeId: "new-cmms", companies: [] }, refreshActive: async () => {}, runGmaoAutomation: async () => ({}) };
    window.firstSteps = [];
    createApp({ render: () => h(Gmao, { gmao: data, store, initialView: "today", embedded: true, integrated: true, onFirstSteps: (shown) => window.firstSteps.push(shown) }) }).use(createI18nPlugin()).mount("#app");
  }, [visible, await servedDepsVersion(url)]);
}
const filled = (page) => page.locator(".bz-btn--primary:visible").allInnerTexts();

test("a new maintenance team's first steps carry the one filled button, and a new work order takes it back after", { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await mount(page);
    await page.getByRole("region", { name: "Premiers pas" }).waitFor();
    const labels = (await filled(page)).map((t) => t.replace(/\s+/g, " ").trim());
    assert.equal(labels.length, 1, `one filled button: ${labels.join(" | ")}`);
    assert.match(labels[0], /Importer le registre/);
    // A new work order stays at hand.
    assert.ok(await page.getByRole("button", { name: /Nouvelle intervention/ }).first().isVisible());
    assert.equal(await page.evaluate(() => window.firstSteps.at(-1)), true, "the team's screen is told the first steps show");
    assert.deepEqual(errors, []);
    if (shots) {
      mkdirSync(shots, { recursive: true });
      for (const theme of ["default", "light"]) for (const width of [1440, 720]) {
        await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
        await page.setViewportSize({ width, height: 1000 });
        await page.waitForTimeout(300);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${theme} ${width}: no sideways scroll`);
        await page.screenshot({ path: `${shots}/first-steps-${theme}-${width}.png` });
      }
    }
    await page.close();

    // Hidden or done, the first steps leave the screen to the team's own work: a new work order is filled again.
    const after = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await mount(after, { visible: false });
    await after.getByRole("button", { name: /Nouvelle intervention/ }).first().waitFor();
    await after.waitForTimeout(300);
    assert.equal(await after.getByRole("region", { name: "Premiers pas" }).count(), 0);
    const again = (await filled(after)).map((t) => t.replace(/\s+/g, " ").trim());
    assert.ok(again.some((t) => /Nouvelle intervention/.test(t)), `a new work order is filled again: ${again.join(" | ")}`);
    assert.equal(await after.evaluate(() => window.firstSteps.at(-1)), false);
  } finally { await browser.close(); }
});
