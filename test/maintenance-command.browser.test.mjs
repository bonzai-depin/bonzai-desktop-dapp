// Words handed to the maintenance team become a task for an agent. An order to pay, send, publish or
// delete never does: the verbs are read at once, and nothing is handed over before the loaded model's
// reading is back, so that its signal is checked too.
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { servedDepsVersion } from './helpers/served-deps.mjs';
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
    await page.evaluate(async (servedDeps) => {
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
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
    }, await servedDepsVersion(url));
    const field = page.getByLabel("Question ou consigne pour l’équipe"), give = page.getByRole("button", { name: "Confier à l’équipe", exact: true });
    const confirm = page.locator(".brief-command").getByRole("button", { name: "Confier", exact: true });
    // The model's answer, once the reading has been asked of it.
    const modelAnswers = (json) => page.evaluate((j) => new Promise((done) => { const wait = () => { if (!window.__answer) return setTimeout(wait, 20); const a = window.__answer; window.__answer = null; a(j); done(); }; wait(); }), json);
    // A document noted as to send to someone is refused at once, by the verbs, before any model reads it.
    await field.fill("Mail de relance à envoyer à Dupont");
    await give.click();
    await page.getByText("L’équipe n’envoie rien hors de l’application.").waitFor();
    assert.equal(await confirm.count(), 0);
    await page.getByRole("button", { name: "Fermer", exact: true }).click();
    // The verbs miss this order (a send said as "make it reach"); the model reads it. ("…, transmets le rapport à
    // Dupont" is now refused by the verbs at once.)
    await field.fill("Rapport prêt, fais-le parvenir à Dupont");
    await give.click();
    await page.locator(".brief-command").getByText("Lecture…").waitFor();
    assert.equal(await confirm.isDisabled(), true, "nothing is handed over while the reading is on its way");
    await modelAnswers({ kind: "order", order: { act: "send", span: "fais-le parvenir" } });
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

// A reading that failed is not a reading that found nothing: nothing is handed over, and the owner
// tries again.
test("a failed reading of the maintenance team's instruction hands nothing over and is tried again", { skip: !url, timeout: 90000 }, async () => {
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
      const now = Date.now(), created = (window.__created = []), pending = (window.__pending = []);
      const api = new Proxy({
        brief: async () => ({ generatedAt: now, since: now - 86400000, seenAt: null, sections: { arrived: [], done: [], decide: [], unplaced: [], watch: [] }, empty: true }),
        onChanged: () => () => {},
      }, { get: (target, key) => target[key] ?? (async () => ({})) });
      window.electronAPI = { db: { gmao: api }, cancelChat: async () => true, chat: (prompt, opts) => new Promise((resolve, reject) => pending.push({ prompt, opts, resolve, reject })) };
      window.__app = createApp({ render: () => h(Brief, { companyId: "maintenance", roles: ["CEO", "Technician"], createTask: async (task) => { created.push(task); } }) });
      window.__app.use(createI18nPlugin());
      window.__app.mount("#app");
    }, await servedDepsVersion(url));
    const confirm = page.locator(".brief-command").getByRole("button", { name: "Confier", exact: true });
    await page.getByLabel("Question ou consigne pour l’équipe").fill("Prépare les visites du site nord");
    await page.getByRole("button", { name: "Confier à l’équipe", exact: true }).click();
    await page.waitForFunction(() => window.__pending.length === 1);
    assert.equal(await page.evaluate(() => window.__pending[0].opts.team), "maintenance");
    await page.evaluate(() => window.__pending[0].resolve('{"kind": "no'));
    await page.locator(".brief-command").getByText("La lecture n’a pas abouti ; rien n’a été retenu de cette phrase.").waitFor();
    assert.equal(await confirm.isDisabled(), true, "a failed reading is not a reading that found no order");
    await page.locator(".brief-command").getByRole("button", { name: "Réessayer", exact: true }).click();
    await page.waitForFunction(() => window.__pending.length === 2);
    await page.evaluate(() => window.__pending[1].resolve('{"kind": "none"}'));
    await page.waitForFunction(() => !document.querySelector(".brief-command .brief-reading, .brief-command .brief-failed"));
    await confirm.click();
    await page.waitForFunction(() => window.__created.length === 1);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
