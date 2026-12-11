// Taking something away in the maintenance brief never happens on one click. Refusing the proposed week is decided on
// its approval card (review 25): Deny asks the owner's reason, which main keeps. Replacing words the owner typed with
// the base text takes a second step that names the act and hears nothing for its first 400 ms.
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { keepLocal } from './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
const url = process.env.BONZAI_UI_URL;

test("refusing the week takes the owner's reason on its card, and replacing the owner's own text takes a second step", { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await keepLocal(page);
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas);color:var(--bz-fg)}</style></head><body><div id="app"></div></body></html>');
    await page.evaluate(async (servedDeps) => {
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: Brief } = await import("/src/components/company/CompanyMaintenanceBrief.vue");
      // The app's i18n as the brief imports it: one copy, whatever the server re-served after another file changed.
      const served = await fetch("/src/components/company/CompanyMaintenanceBrief.vue").then((r) => r.text());
      const { i18n, createI18nPlugin } = await import(served.match(/from ["']([^"']*\/src\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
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
    // The proposed week: decided on its card, under the owner's name; Deny only opens the field for the reason.
    await page.getByRole("button", { name: /intervention proposée pour la semaine du/ }).click();
    const week = page.locator(".week .approval-card");
    const refuse = week.getByRole("button", { name: "Refuser", exact: true });
    assert.equal(await refuse.isDisabled(), true, "no name, no decision");
    await week.getByLabel("Votre nom").fill("Camille");
    await refuse.click();
    assert.deepEqual(await calls(), [], "one click refuses nothing");
    await week.getByLabel("Votre raison, lue par l’équipe").waitFor();
    assert.equal(await week.getByRole("button", { name: "Confirmer le refus", exact: true }).isDisabled(), true, "no reason, no refusal");
    await week.getByLabel("Votre raison, lue par l’équipe").fill("Semaine de fermeture.");
    await week.getByRole("button", { name: "Confirmer le refus", exact: true }).click();
    await page.waitForFunction(() => window.__calls.length === 1);
    assert.deepEqual(await calls(), [["week", "decline"]]);
    assert.deepEqual(await page.evaluate(() => [window.__calls[0][2].reason, window.__calls[0][2].decidedBy]), ["Semaine de fermeture.", "Camille"]);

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
