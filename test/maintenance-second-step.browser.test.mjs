// Taking something away in the maintenance brief takes two steps: the first button opens a second one that
// names the act and hears nothing for its first 400 ms. Refusing the proposed week, and replacing words the
// owner typed with the base text, are such acts: one click must never carry them out.
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { servedDepsVersion } from './helpers/served-deps.mjs';
const url = process.env.BONZAI_UI_URL;

test("refusing the week and replacing the owner's own text take a second step that names the act", { skip: !url, timeout: 90000 }, async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await page.route("**/*", (r) => (["127.0.0.1", "localhost"].includes(new URL(r.request().url()).hostname) ? r.continue() : r.abort()));
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas);color:var(--bz-fg)}</style></head><body><div id="app"></div></body></html>');
    await page.evaluate(async (servedDeps) => {
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: Brief } = await import("/src/components/company/CompanyMaintenanceBrief.vue");
      const { i18n, createI18nPlugin } = await import("/src/i18n/index.js");
      i18n.setLocale("fr");
      const now = Date.now(), calls = (window.__calls = []);
      const monday = new Date(now + 7 * 86400000), key = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, "0")}-${String(monday.getDate()).padStart(2, "0")}`;
      const week = { week: { days: [key] }, placed: [{ orderId: "o1", day: key, technician: "Léa Martin", at: monday.setHours(9, 0, 0, 0), label: "Entretien annuel", site: "Site nord", nature: "preventive", durationMinutes: 60, reasons: [] }], planned: [], technicians: ["Léa Martin"], left: [], away: [] };
      const message = { type: "action", id: "a1", kind: "acknowledge", draft: "Bonjour, nous avons bien reçu votre demande.", drafter: "model", grounded: true, issues: [], subject: "Accusé de réception", recipient: "contact@client.example", deadline: now + 86400000 };
      const api = new Proxy({
        brief: async () => ({ generatedAt: now, since: now - 86400000, seenAt: null, empty: false, sections: { arrived: [], done: [], unplaced: [], watch: [],
          decide: [{ code: "week_proposed", count: 1, params: {}, refs: [], week }, { code: "actions_proposed", count: 1, params: { kind: "acknowledge" }, refs: [message] }] } }),
        week: async (...args) => { calls.push(["week", ...args.slice(1)]); return { declined: true }; },
        actions: async (...args) => { calls.push(["actions", ...args.slice(1)]); return {}; },
        onChanged: () => () => {},
      }, { get: (target, name) => target[name] ?? (async () => ({})) });
      window.electronAPI = { db: { gmao: api } };
      window.__app = createApp({ render: () => h(Brief, { companyId: "maintenance", roles: ["CEO", "Technician"] }) });
      window.__app.use(createI18nPlugin());
      window.__app.mount("#app");
    }, await servedDepsVersion(url));
    const calls = () => page.evaluate(() => window.__calls.map((c) => c.slice(0, 2)));
    // The proposed week: its refusal button only opens the step that names it.
    await page.getByRole("button", { name: /intervention proposée pour la semaine du/ }).click();
    const refuse = page.getByRole("button", { name: "Refuser la semaine", exact: true });
    await refuse.click();
    assert.deepEqual(await calls(), [], "one click refuses nothing");
    assert.equal(await refuse.getAttribute("aria-expanded"), "true");
    const second = page.getByRole("group", { name: "Refuser cette semaine" });
    await second.getByText("Elle ne sera plus proposée. Chaque demande reste traitée par vos consignes.").waitFor();
    await second.getByRole("button", { name: "Garder", exact: true }).click();
    assert.equal(await second.count(), 0);
    await refuse.click();
    await page.waitForTimeout(450);
    await second.getByRole("button", { name: "Refuser cette semaine", exact: true }).click();
    await page.waitForFunction(() => window.__calls.length === 1);
    assert.deepEqual(await calls(), [["week", "decline"]]);

    // A message the model reworded: back to the base text at once while the owner typed nothing…
    await page.locator(".brief-line__head").last().click();
    const base = page.getByRole("button", { name: "Revenir au texte de base", exact: true });
    await base.waitFor();
    // …and in a second step once the owner's own words are in the field: they are never lost on one click.
    await page.locator(".brief-action textarea").fill("Bonjour, votre technicien passe jeudi matin.");
    await base.click();
    assert.equal((await calls()).filter(([kind]) => kind === "actions").length, 0, "the typed words are still there");
    assert.equal(await page.locator(".brief-action textarea").inputValue(), "Bonjour, votre technicien passe jeudi matin.");
    const replace = page.getByRole("group", { name: "Remplacer votre texte par le texte de base" });
    await replace.getByText("Ce que vous avez tapé sera perdu.").waitFor();
    await page.waitForTimeout(450);
    await replace.getByRole("button", { name: "Remplacer votre texte par le texte de base", exact: true }).click();
    await page.waitForFunction(() => window.__calls.some((c) => c[0] === "actions"));
    assert.deepEqual((await page.evaluate(() => window.__calls)).filter((c) => c[0] === "actions").map((c) => [c[1], c[2].drafter]), [["setDraft", "template"]]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
