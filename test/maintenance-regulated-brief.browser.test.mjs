// The owner's brief says what the team's regulated outputs owe (shared/regulatedDue.js): a two-year maintenance
// that is late or falls due, an attestation to hand over, a leak check past what the plate asks, and the figures
// missing to tell. Each record must cite what it is read from, in the reader's language, and lead to the block
// that shows it. A due maintenance becomes a work order only when the owner clicks and gives their name.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { servedDepsVersion } from "./helpers/served-deps.mjs";
import { keepLocal } from "./helpers/local-host.mjs";
import { guardLocalServers } from "./helpers/local-servers.mjs";
import { waitForFonts } from "./helpers/fonts-loaded.mjs";
const url = process.env.BONZAI_UI_URL, shots = process.env.BONZAI_SHOTS_DIR;

const HTML = '<html data-theme="dark"><head><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><style>body{margin:0;padding:var(--bz-space-6);background:var(--bz-canvas);color:var(--bz-text)}</style></head><body><div id="app"></div></body></html>';
const NOW = Date.UTC(2026, 11, 12, 12, 0);
const eq = (code, assetId, label, more) => ({ type: "regulated", id: `${code}:${assetId}`, assetId, siteId: "s1", equipment: label.split(" · ").slice(0, -1).join(" · "), site: label.split(" · ").at(-1), label, block: "attestations", ...more });
// The brief as main builds it (gmaoBrief.js, gmaoRegulated.js).
const SECTIONS = {
  decide: [
    { code: "maintenance_overdue", count: 2, params: {}, refs: [
      eq("maintenance_overdue", "a1", "NRD-001 · Pompe à chaleur · SITE NORD", { lastDate: "2024-11-12", lastOrder: "OT-2024-00031", dueDate: "2026-11-12", planned: null }),
      eq("maintenance_overdue", "a2", "NRD-002 · Rooftop · SITE NORD", { lastDate: "2024-06-01", lastOrder: "OT-2024-00012", dueDate: "2026-06-01", planned: { workOrderId: "wo-9", order: "OT-2026-00044" } }),
    ] },
    { code: "maintenance_due_soon", count: 1, params: {}, refs: [eq("maintenance_due_soon", "a3", "SUD-004 · Climatiseur · SITE SUD", { lastDate: "2025-01-15", lastOrder: "OT-2025-00003", dueDate: "2027-01-15", planned: null })] },
    { code: "maintenance_unrecorded", count: 1, params: {}, refs: [eq("maintenance_unrecorded", "a4", "SUD-001 · Split · SITE SUD", { dueDate: "2027-02-10", planned: null })] },
    { code: "attestations_to_prepare", count: 1, params: {}, refs: [eq("attestations_to_prepare", "a5", "NRD-003 · Climatiseur · SITE NORD", { lastDate: "2026-12-09", lastOrder: "OT-2026-00040", workOrderId: "wo-40", attestBy: "2026-12-24" })] },
    { code: "attestations_late", count: 1, params: {}, refs: [eq("attestations_late", "a1", "NRD-001 · Pompe à chaleur · SITE NORD", { lastDate: "2024-11-12", lastOrder: "OT-2024-00031", workOrderId: "wo-31", attestBy: "2024-11-27" })] },
    { code: "regulated_to_complete", count: 2, params: {}, refs: [
      eq("regulated_to_complete", "a6", "SUD-002 · Groupe froid · SITE SUD", { block: "fluids", needs: ["plate", "power"], missing: "co2e" }),
      eq("regulated_to_complete", "a7", "SUD-005 · Vitrine réfrigérée · SITE SUD", { needs: ["power"], missing: null }),
    ] },
  ],
  watch: [
    { code: "leak_checks_overdue", count: 2, params: {}, refs: [
      eq("leak_checks_overdue", "a8", "NRD-006 · Groupe d’eau glacée · SITE NORD", { block: "fluids", lastDate: "", dueDate: "", months: 12, band: "a" }),
      eq("leak_checks_overdue", "a6", "SUD-002 · Groupe froid · SITE SUD", { block: "fluids", lastDate: "2025-11-07", dueDate: "2026-05-07", months: 6, band: "b" }),
    ] },
  ],
};
const SAID = {
  fr: {
    heads: ["2 entretiens obligatoires en retard : plus de deux ans depuis le dernier", "1 entretien obligatoire à refaire dans les 60 jours", "1 équipement de 4 à 70 kW sans entretien au dossier", "1 attestation d’entretien à préparer et à remettre au client",
      "1 attestation d’entretien non préparée ici, délai de 15 jours dépassé", "2 équipements à compléter : puissance ou plaque manquante"],
    watch: "2 contrôles d’étanchéité en retard ou absents du dossier",
    notes: [["Dernier entretien le 12 novembre 2024 (OT-2024-00031) · était à refaire avant le 12 novembre 2026", "Dernier entretien le 1 juin 2024 (OT-2024-00012) · était à refaire avant le 1 juin 2026"],
      ["Dernier entretien le 15 janvier 2025 (OT-2025-00003) · à refaire avant le 15 janvier 2027"], ["Aucun entretien terminé au dossier"], ["Entretien du 9 décembre 2026 (OT-2026-00040) · à remettre au client avant le 24 décembre 2026"],
      ["Entretien du 12 novembre 2024 (OT-2024-00031) · était à remettre avant le 27 novembre 2024"], ["À compléter : les chiffres de la plaque (fluide, charge, tonnage), la puissance (kW)", "À compléter : la puissance (kW)"]],
    leaks: ["Aucun contrôle d’étanchéité au dossier ; sa tranche en demande un tous les 12 mois", "Dernier contrôle le 7 novembre 2025 ; sa tranche en demande un tous les 6 mois"],
    plan: "Planifier l’entretien", attest: "Ouvrir les attestations", fluids: "Ouvrir les chiffres des fluides", order: "Ouvrir le dossier", planned: "OT-2026-00044 est ouvert pour cet entretien",
    step: "Une intervention préventive est créée sur cet équipement, en retard depuis le 12 novembre 2026. Rien n’est planifié ni envoyé : elle attend son créneau comme les autres.",
    stepSoon: "Une intervention préventive est créée sur cet équipement, à faire avant le 15 janvier 2027. Rien n’est planifié ni envoyé : elle attend son créneau comme les autres.", create: "Créer l’intervention", nameFirst: "Indiquez votre nom",
    title: "Entretien obligatoire · NRD-001 · Pompe à chaleur", description: "Entretien périodique d’un système de 4 à 70 kW, tous les deux ans. Dernier entretien le 12 novembre 2024 (OT-2024-00031).", done: "Intervention OT-2026-00051 créée, en retard depuis le 12 novembre 2026.",
  },
  en: {
    heads: ["2 two-yearly maintenance visits overdue", "1 two-yearly maintenance visit due within 60 days", "1 system of 4 to 70 kW with no maintenance on record", "1 maintenance attestation to prepare and hand to the client",
      "1 maintenance attestation not prepared here, past its 15 days", "2 equipment records to complete: power or plate figures missing"],
    watch: "2 leak checks overdue or not on record",
    notes: [["Last maintenance on November 12, 2024 (OT-2024-00031) · was due again by November 12, 2026", "Last maintenance on June 1, 2024 (OT-2024-00012) · was due again by June 1, 2026"],
      ["Last maintenance on January 15, 2025 (OT-2025-00003) · due again by January 15, 2027"], ["No completed maintenance on record"], ["Maintenance of December 9, 2026 (OT-2026-00040) · to hand to the client by December 24, 2026"],
      ["Maintenance of November 12, 2024 (OT-2024-00031) · was to be handed over by November 27, 2024"], ["To complete: the plate’s figures (fluid, charge, tonnage), the power (kW)", "To complete: the power (kW)"]],
    leaks: ["No leak check on record; its band asks for one every 12 months", "Last check on November 7, 2025; its band asks for one every 6 months"],
    plan: "Plan the maintenance", attest: "Open the attestations", fluids: "Open the refrigerant figures", order: "Open work order", planned: "OT-2026-00044 is open for this maintenance",
    step: "A preventive work order is created on this equipment, overdue since November 12, 2026. Nothing is scheduled or sent: it waits for its slot like any other.",
    stepSoon: "A preventive work order is created on this equipment, due by January 15, 2027. Nothing is scheduled or sent: it waits for its slot like any other.", create: "Create the work order", nameFirst: "Enter your name",
    title: "Mandatory maintenance · NRD-001 · Pompe à chaleur", description: "Periodic maintenance of a system of 4 to 70 kW, every two years. Last maintenance on November 12, 2024 (OT-2024-00031).", done: "Work order OT-2026-00051 created, overdue since November 12, 2026.",
  },
};
async function mount(page, deps, locale) {
  await page.evaluate(async ([deps, sections, now, locale]) => {
    window.__app?.unmount();
    const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${deps}`);
    const { default: Brief } = await import("/src/components/company/CompanyMaintenanceBrief.vue");
    const { i18n, createI18nPlugin } = await import("/src/i18n/index.js");
    i18n.setLocale(locale);
    window.__thrown = []; window.__went = []; window.__planned = [];
    const api = new Proxy({
      brief: async () => ({ generatedAt: now, since: now - 864e5, seenAt: null, empty: false, sections: { arrived: [], done: [], decide: [], unplaced: [], watch: [], ...sections } }),
      planMaintenance: async (companyId, input) => { window.__planned.push([companyId, input]); return { workOrderId: "wo-51", number: "OT-2026-00051", dueDate: "2026-11-12", existing: false }; },
      onChanged: () => () => {},
    }, { get: (target, key) => target[key] ?? (async () => ({})) });
    window.electronAPI = { db: { gmao: api, team: api, companyRegister: api } };
    window.__app = createApp({ render: () => h(Brief, { companyId: "maintenance", roles: ["CEO", "Technician"], createTask: async () => {},
      onGo: (...to) => window.__went.push(["go", ...to]), onOpenOrder: (id) => window.__went.push(["order", id]) }) });
    window.__app.config.errorHandler = (e) => window.__thrown.push(String(e?.message || e));
    window.__app.use(createI18nPlugin());
    window.__app.mount("#app");
  }, [deps, SECTIONS, NOW, locale]);
  await page.locator(".brief-line").first().waitFor();
}
const lines = (page, section) => page.locator(`.brief-section--${section} .brief-line`);
const said = async (l) => (await l.locator(".brief-line__head").innerText()).replace(/\s*expand_more\s*$/, "").replace(/\s+/g, " ").trim();
async function open(l) {
  if ((await l.locator(".brief-line__head").getAttribute("aria-expanded")) !== "true") await l.locator(".brief-line__head").click();
  await l.locator(".brief-line__body").waitFor();
  return l.locator(".brief-item");
}
const buttons = async (li) => (await li.locator("[data-part=regulated-action] > .brief-actions button").allInnerTexts()).map((x) => x.replace(/\s*arrow_downward\s*$/, "").trim());
async function page_(browser, width = 1280) {
  const page = await browser.newPage({ viewport: { width, height: 1000 } }), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(15000);
  await keepLocal(page);
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(HTML);
  return { page, errors, deps: await servedDepsVersion(url) };
}

for (const [locale, t] of Object.entries(SAID))
  test(`the brief says what the regulated outputs owe, each record citing what it is read from (${locale})`, { skip: !url, timeout: 120000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
    try {
      const { page, errors, deps } = await page_(browser);
      await mount(page, deps, locale);
      const decide = lines(page, "decide"), heads = [], notes = [];
      for (let i = 0; i < t.heads.length; i++) {
        heads.push(await said(decide.nth(i)));
        const items = await open(decide.nth(i));
        notes.push((await items.locator("[data-part=regulated-note]").allInnerTexts()).map((x) => x.trim()));
      }
      assert.deepEqual([heads, notes], [t.heads, t.notes]);
      const watch = lines(page, "watch").nth(0);
      assert.equal(await said(watch), t.watch);
      assert.deepEqual((await (await open(watch)).locator("[data-part=regulated-note]").allInnerTexts()).map((x) => x.trim()), t.leaks);
      // What each record offers: a due maintenance can be planned, unless a work order is already open for it,
      // which is then named and opened; everything else only leads to the block that shows it. (One line is open
      // at a time.)
      assert.deepEqual([await buttons((await open(decide.nth(1))).nth(0)), await buttons((await open(decide.nth(2))).nth(0)), await buttons((await open(decide.nth(3))).nth(0)), await buttons((await open(decide.nth(4))).nth(0))], [[t.plan, t.attest], [t.plan, t.attest], [t.attest], [t.attest]]);
      assert.deepEqual(await buttons((await open(watch)).nth(0)), [t.fluids]);
      const complete = await open(decide.nth(5));
      assert.deepEqual([await buttons(complete.nth(0)), await buttons(complete.nth(1))], [[t.fluids], [t.attest]]);
      // Each leads to its block, on its equipment: by its button, and by the record's own line.
      await complete.nth(0).locator("[data-part=regulated-action] button").last().click();
      const late = await open(decide.nth(0));
      assert.deepEqual([await buttons(late.nth(0)), await buttons(late.nth(1)), (await late.nth(1).locator("[data-part=regulated-planned]").innerText()).trim()], [[t.plan, t.attest], [t.order, t.attest], t.planned]);
      await late.nth(0).locator(".brief-ref").click();
      await late.nth(1).locator("[data-part=regulated-action] button").first().click();
      assert.deepEqual(await page.evaluate(() => window.__went), [["go", "fluids", "a6"], ["go", "attestations", "a1"], ["order", "wo-9"]]);

      // A maintenance not yet late is planned to be done by its day. One already late keeps that day on its work
      // order, but the owner is not told to do it "by" a day that has passed: the step says it is late since then.
      const soon = await open(decide.nth(1));
      await soon.nth(0).locator("[data-part=regulated-action] button").first().click();
      assert.equal((await soon.nth(0).locator(".brief-plan small").innerText()).trim(), t.stepSoon);
      await open(decide.nth(0));
      // Planning: nothing is created by the first click, nor without a name.
      await late.nth(0).locator("[data-part=regulated-action] button").first().click();
      const step = late.nth(0).locator(".brief-plan");
      assert.equal((await step.locator("small").innerText()).trim(), t.step);
      const create = step.getByRole("button", { name: t.create });
      assert.equal(await create.getAttribute("aria-disabled"), "true");
      await create.click({ force: true }); // held: the click of an owner who has not given a name carries nothing out
      assert.deepEqual(await page.evaluate(() => window.__planned), []);
      await step.locator("input").fill(" Camille Durand ");
      assert.equal(await create.getAttribute("aria-disabled"), "false");
      await create.click();
      await page.locator(".brief-notice, [role=status]").filter({ hasText: t.done }).first().waitFor();
      // The work order is asked on that equipment, under the name, with its words in the owner's language.
      assert.deepEqual(await page.evaluate(() => window.__planned), [["maintenance", { assetId: "a1", plannedBy: "Camille Durand", title: t.title, description: t.description }]]);
      assert.deepEqual([errors, await page.evaluate(() => window.__thrown)], [[], []]);
    } finally { await browser.close(); }
  });

test("the regulated lines keep to the page at every width, in both themes", { skip: !url, timeout: 180000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const { page, errors, deps } = await page_(browser, 1440);
    for (const locale of ["fr", "en"]) {
      await mount(page, deps, locale);
      // The late maintenances with the planning step open, the records to complete, the leak checks.
      const plan = async () => {
        const late = await open(lines(page, "decide").nth(0));
        await late.nth(0).locator("[data-part=regulated-action] button").first().click();
        await late.nth(0).locator(".brief-plan").waitFor();
      };
      for (const [name, prepare] of [["maintenance", plan], ["complete", () => open(lines(page, "decide").nth(5))], ["leaks", () => open(lines(page, "watch").nth(0))]]) {
        await prepare();
        for (const theme of ["dark", "light"]) for (const width of [1440, 720, 420]) {
          await page.setViewportSize({ width, height: 1000 });
          await page.evaluate((x) => document.documentElement.setAttribute("data-theme", x), theme);
          await waitForFonts(page);
          await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
          const wide = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth, ...[...document.querySelectorAll(".brief-item, .brief-ref small, .brief-action")].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.className)]);
          assert.deepEqual([wide[0] <= wide[1], wide.slice(2)], [true, []], `${locale} ${name} ${theme} ${width}: ${wide.join(" ")}`);
          if (shots && width !== 420) {
            mkdirSync(shots, { recursive: true });
            await page.waitForTimeout(400); // a theme's colours fade in
            await page.screenshot({ path: `${shots}/regulated-brief-${name}-${locale}-${theme}-${width}.png`, fullPage: true });
          }
        }
        await page.setViewportSize({ width: 1440, height: 1000 });
      }
    }
    assert.deepEqual([errors, await page.evaluate(() => window.__thrown)], [[], []]);
  } finally { await browser.close(); }
});
