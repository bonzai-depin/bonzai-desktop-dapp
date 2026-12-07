// Words handed to the maintenance team become a task for an agent. An order to pay, send, publish or
// delete never does: the verbs are read at once, and nothing is handed over before the loaded model's
// reading is back, so that its signal is checked too.
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
const url = process.env.BONZAI_UI_URL;

test("the maintenance team takes nothing to do before the model's reading is back, and an order the model reads is refused", { skip: !url, timeout: 90000 }, async () => {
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
      const now = Date.now(), created = (window.__created = []);
      const api = new Proxy({
        brief: async () => ({ generatedAt: now, since: now - 86400000, seenAt: null, sections: { arrived: [], done: [], decide: [], unplaced: [], watch: [] }, empty: true }),
        onChanged: () => () => {},
      }, { get: (target, key) => target[key] ?? (async () => ({})) });
      // The local model answers when the test says so: until then its reading is on its way.
      window.electronAPI = { db: { gmao: api }, chat: () => new Promise((resolve) => { window.__answer = (json) => resolve(JSON.stringify(json)); }) };
      window.__app = createApp({ render: () => h(Brief, { companyId: "maintenance", roles: ["CEO", "Technician"], createTask: async (task) => { created.push(task); } }) });
      window.__app.use(createI18nPlugin());
      window.__app.mount("#app");
    });
    const field = page.getByLabel("Question ou consigne pour l’équipe"), give = page.getByRole("button", { name: "Confier à l’équipe", exact: true });
    const confirm = page.locator(".brief-command").getByRole("button", { name: "Confier", exact: true });
    // The model's answer, once the reading has been asked of it.
    const modelAnswers = (json) => page.evaluate((j) => new Promise((done) => { const wait = () => { if (!window.__answer) return setTimeout(wait, 20); const a = window.__answer; window.__answer = null; a(j); done(); }; wait(); }), json);
    // The verbs miss this order; the model reads it.
    await field.fill("Mail de relance à envoyer à Dupont");
    await give.click();
    await page.locator(".brief-command").getByText("Lecture…").waitFor();
    assert.equal(await confirm.isDisabled(), true, "nothing is handed over while the reading is on its way");
    await modelAnswers({ kind: "order", order: { act: "send", span: "envoyer" } });
    await page.getByText("L’équipe n’envoie rien hors de l’application.").waitFor();
    assert.equal(await confirm.count(), 0);
    await page.getByRole("button", { name: "Fermer", exact: true }).click();
    // Work the model reads as no order is handed over once its reading is back.
    await field.fill("Prépare les visites du site nord");
    await give.click();
    await modelAnswers({ kind: "none" });
    await page.waitForFunction(() => !document.querySelector(".brief-command .brief-reading"));
    await confirm.click();
    await page.waitForFunction(() => window.__created.length === 1);
    assert.equal(await page.evaluate(() => window.__created[0].description), "Prépare les visites du site nord");
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
