// Review 64. Taking back what the team did or may do without asking is a person's act, like allowing it. A slot set
// without asking is taken back under a name since its own fix; three take-backs were still unsigned: an accepted week,
// an automatic filing (from the brief and from the settings) and a permission switched off in the settings. Each left
// the log saying nobody withdrew the slots, removed the record or ended the permission. Each is now the same second
// step: it names the act, asks whose act it is where the act is confirmed, carries nothing out until the name is
// written, and sends it. Main refuses the act with no name (the fixtures of the week, the brief and the actions).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { servedDepsVersion } from "./helpers/served-deps.mjs";
import { keepLocal } from "./helpers/local-host.mjs";
import { guardLocalServers } from "./helpers/local-servers.mjs";
import { waitForFonts } from "./helpers/fonts-loaded.mjs";
const url = process.env.BONZAI_UI_URL, shots = process.env.BONZAI_SHOTS_DIR;

const WORDS = {
  fr: { name: "Votre nom, pour le journal", why: "Écrivez d’abord votre nom.", keep: "Garder",
    week: { first: "Annuler la semaine acceptée", act: "Retirer ces créneaux du planning" },
    filing: { first: "Annuler ce classement", act: "Défaire ce classement", note: "La proposition revient dans votre revue, et le classement automatique s’arrête pour cette catégorie." },
    filingOff: { first: "Désactiver", act: "Désactiver le classement automatique", note: "Les propositions de cette catégorie attendent de nouveau votre revue." },
    standingOff: { first: "Arrêter", act: "Arrêter cette autorisation", note: "Ce type d’action attend de nouveau votre accord." },
    instruction: { first: "Supprimer", act: "Supprimer cette consigne", note: "Les interventions qui s’en écartent ne sont plus signalées, et elle ne prépare plus d’action." },
    mailRule: { first: "Supprimer", act: "Supprimer cette règle de tri", note: "Les prochains messages relevés ne sont plus triés par elle. Ceux déjà relevés ne changent pas." },
    layout: { first: "Oublier", act: "Oublier cette mise en page", note: "Les prochains classeurs de ce modèle vous sont de nouveau présentés pour indiquer leurs colonnes." } },
  en: { name: "Your name, for the log", why: "Write your name first.", keep: "Keep",
    filing: { act: "Undo this filing", note: "The proposal returns to your review, and automatic filing stops for this kind." },
    filingOff: { act: "Turn automatic filing off", note: "Proposals of this kind wait for your review again." },
    standingOff: { act: "Stop this permission", note: "This kind of action waits for your approval again." },
    instruction: { act: "Delete this instruction", note: "Work that departs from it is no longer flagged, and it prepares no more actions." },
    mailRule: { act: "Delete this sorting rule", note: "The next messages collected are no longer sorted by it. Those already collected stay as they are." },
    layout: { act: "Forget this layout", note: "The next workbooks of this model are shown to you again to say what their columns hold." } },
};

async function blank(browser, { width = 1280, theme = "midnight" } = {}) {
  const page = await browser.newPage({ viewport: { width, height: 900 } }), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(10000);
  await keepLocal(page);
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas);color:var(--bz-fg)}</style></head><body><div id="app"></div></body></html>`);
  return { page, errors };
}

// The brief with an accepted week and one record the team filed alone, as main sends them.
async function brief(browser, options = {}) {
  const opened = await blank(browser, options);
  await opened.page.evaluate(async ({ servedDeps, locale }) => {
    const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
    const { default: Brief } = await import("/src/components/company/CompanyMaintenanceBrief.vue");
    const served = await fetch("/src/components/company/CompanyMaintenanceBrief.vue").then((r) => r.text());
    const { i18n, createI18nPlugin } = await import(served.match(/from ["']([^"']*\/src\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
    const { vTip } = await import("/src/services/guide/tooltip.js");
    i18n.setLocale(locale);
    const now = Date.now(), calls = (window.__calls = []);
    const monday = new Date(now + 7 * 86400000), key = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, "0")}-${String(monday.getDate()).padStart(2, "0")}`;
    const api = new Proxy({
      brief: async () => ({ generatedAt: now, since: now - 86400000, seenAt: null, empty: false, sections: { arrived: [], decide: [], unplaced: [], watch: [],
        done: [
          { code: "week_accepted", count: 3, params: {}, refs: [], week: { week: { days: [key] }, accepted: { count: 3, undoable: true } } },
          { code: "auto_filed", count: 1, params: {}, refs: [{ type: "auto", id: "f1", sourceId: "src1", kind: "client", label: "Ateliers Golf" }] },
        ] } }),
      week: async (...args) => { calls.push(["week", ...args.slice(1)]); return { undone: 3, kept: 0 }; },
      onChanged: () => () => {},
    }, { get: (target, name) => target[name] ?? (async () => ({})) });
    const companyIntake = new Proxy({ undoAction: async (...args) => { calls.push(["undoAction", ...args.slice(1)]); return { ok: true, autonomy: [] }; } }, { get: (target, name) => target[name] ?? (async () => ({})) });
    window.electronAPI = { db: { gmao: api, companyIntake } };
    window.__app = createApp({ render: () => h(Brief, { companyId: "maintenance", roles: ["CEO", "Technician"] }) });
    window.__app.use(createI18nPlugin()).directive("tip", vTip);
    window.__app.mount("#app");
  }, { servedDeps: await servedDepsVersion(url), locale: options.locale || "fr" });
  return opened;
}

// The settings' automation view: filing on for clients with one record filed alone, and one kind of action allowed.
async function settings(browser, options = {}) {
  const opened = await blank(browser, options);
  await opened.page.evaluate(async ({ servedDeps, locale }) => {
    const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
    const { default: View } = await import("/src/components/company/CompanyMaintenanceAutomation.vue");
    const served = await fetch("/src/components/company/CompanyMaintenanceAutomation.vue").then((r) => r.text());
    const { i18n, createI18nPlugin } = await import(served.match(/from ["']([^"']*\/src\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
    const { vTip } = await import("/src/services/guide/tooltip.js");
    i18n.setLocale(locale);
    const now = Date.now(), calls = (window.__calls = []);
    const filing = [
      { kind: "client", enabled: true, enabledAt: now - 5 * 86400000, enabledBy: "R. Martin", streak: 24, needed: 20, offered: false, filed: [{ actionId: "f1", title: "Ateliers Golf", decidedAt: now - 86400000 }] },
      { kind: "site", enabled: false, streak: 3, needed: 20, offered: false, filed: [] },
    ];
    const standing = [{ kind: "slot", earnable: true, streak: 12, needed: 10, record: null, scopes: [{ clientId: "", enabledAt: now - 3 * 86400000, enabledBy: "R. Martin" }, { clientId: "c1", clientName: "Ateliers Martin", enabledAt: now - 2 * 86400000, enabledBy: "R. Martin" }] }];
    // What the owner wrote and the team learned: one standing instruction, two mail-sorting rules, one layout.
    const kept = {
      policies: [{ id: "p1", clientId: null, rule: "acknowledge_within", params: { hours: 2 }, enabled: true, approvedBy: "R. Martin" }],
      mailRoutes: [{ id: "r1", position: 1, conditions: { senderDomain: "pub.example" }, outcome: { action: "ignore" }, enabled: true }, { id: "r2", position: 2, conditions: { recipient: "depannage@maintenance.example" }, outcome: { action: "import", documentType: "request", mode: "current" }, enabled: true }],
      layouts: [{ id: "l1", role: "corrective", columns: { location: "Où", request: "Quoi" }, sample: "tickets-novembre.xlsx", updatedAt: now - 86400000 }],
    };
    const gmao = new Proxy({
      automation: async (id, method, input) => { if (kept[method]) return kept[method]; if (/^remove/.test(method)) calls.push(["automation", method, input]); return {}; },
      actions: async (id, method, input) => { if (method === "autonomy") return standing; calls.push(["actions", method, input]); return standing; },
    }, { get: (target, name) => target[name] ?? undefined });
    const companyIntake = {
      autonomy: async () => filing,
      setAutonomy: async (...args) => { calls.push(["setAutonomy", ...args.slice(1)]); return filing; },
      undoAction: async (...args) => { calls.push(["undoAction", ...args.slice(1)]); return { ok: true, autonomy: filing }; },
    };
    window.electronAPI = { db: { gmao, companyIntake } };
    window.__app = createApp({ render: () => h(View, { companyId: "maintenance", clients: [{ id: "c1", name: "Ateliers Martin" }] }) });
    window.__app.use(createI18nPlugin()).directive("tip", vTip);
    window.__app.mount("#app");
  }, { servedDeps: await servedDepsVersion(url), locale: options.locale || "fr" });
  await opened.page.locator(".auto-card").first().waitFor();
  return opened;
}

const sent = (page) => page.evaluate(() => window.__calls);
/**
 * One take-back, from its first button to the call main receives: the first click carries nothing out; the step is
 * named by its act; with no name, and with spaces for a name, its button is marked unavailable, says why in its tip
 * and does nothing when clicked all the same; "Keep" closes it; with a name the act is sent once, under it.
 */
async function takeBack(page, first, words, copy, expected) {
  await first.click();
  assert.deepEqual(await sent(page), [], "the first click takes nothing back");
  const step = page.getByRole("group", { name: words.act, exact: true }), confirm = step.getByRole("button", { name: words.act, exact: true }), name = step.getByLabel(copy.name);
  await name.waitFor();
  if (words.note) assert.equal((await step.locator(".brief-sub").textContent()).trim(), words.note);
  // (The step hears nothing for its first 400 ms, so a double click on the first button never carries the act out.)
  await page.waitForTimeout(450);
  assert.equal(await name.inputValue(), "", "no name is assumed");
  assert.equal(await confirm.getAttribute("aria-disabled"), "true");
  assert.equal(await confirm.evaluate((node) => document.getElementById(node.getAttribute("aria-describedby"))?.textContent), copy.why);
  // (Forced: the button is marked unavailable, and the click a person can still make on it must do nothing.)
  await confirm.click({ force: true });
  await name.fill("   ");
  await confirm.click({ force: true });
  await page.waitForTimeout(150);
  assert.deepEqual(await sent(page), [], "nothing is taken back under no name, and spaces are not a name");
  // "Keep" closes the step and leaves everything as it was.
  await step.getByRole("button", { name: copy.keep, exact: true }).click();
  await step.waitFor({ state: "detached" });
  await first.click();
  await name.waitFor();
  await page.waitForTimeout(450);
  await name.fill("Camille Durand");
  assert.equal(await confirm.getAttribute("aria-disabled"), "false");
  await confirm.click();
  await page.waitForFunction(() => window.__calls.length === 1);
  assert.deepEqual(await sent(page), [expected]);
  await page.evaluate(() => { window.__calls.length = 0; });
}

test("the brief takes an accepted week and an automatic filing back under the owner's name, asked for in the second step", { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const { page, errors } = await brief(browser), copy = WORDS.fr;
    const lines = page.locator(".brief-section--done .brief-line__head");
    await lines.first().waitFor();
    assert.equal(await lines.count(), 2);
    // ── The accepted week.
    await lines.nth(0).click();
    await takeBack(page, page.getByRole("button", { name: copy.week.first, exact: true }), copy.week, copy, ["week", "undo", { confirmed: true, decidedBy: "Camille Durand" }]);
    // ── A record filed without asking. The name written for the week is the owner's: it is kept for the next act of
    // this reading, and can be changed in the step.
    await lines.nth(1).click();
    const first = page.getByRole("button", { name: copy.filing.first, exact: true });
    await first.click();
    const step = page.getByRole("group", { name: copy.filing.act, exact: true }), name = step.getByLabel(copy.name);
    await name.waitFor();
    assert.equal(await name.inputValue(), "Camille Durand");
    assert.equal((await step.locator(".brief-sub").textContent()).trim(), copy.filing.note);
    await name.fill("");
    await page.waitForTimeout(450);
    await step.getByRole("button", { name: copy.filing.act, exact: true }).click({ force: true });
    await page.waitForTimeout(150);
    assert.deepEqual(await sent(page), [], "an emptied name takes nothing back");
    await name.fill("  L. Bertrand ");
    await step.getByRole("button", { name: copy.filing.act, exact: true }).click();
    await page.waitForFunction(() => window.__calls.length === 1);
    assert.deepEqual(await sent(page), [["undoAction", { actionId: "f1", confirmed: true, decidedBy: "  L. Bertrand " }]], "the name goes as written: main trims and keeps it");
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

for (const locale of ["fr", "en"])
  test(`the settings take a filing back and switch a permission off under the owner's name, each in a second step (${locale})`, { skip: !url, timeout: 120000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
    try {
      const { page, errors } = await settings(browser, { locale }), copy = WORDS[locale], fr = WORDS.fr;
      const cards = page.locator(".auto-card"), filing = cards.nth(0), actions = cards.filter({ has: page.locator(".auto-filed li", { hasText: /R\. Martin/ }) }).last();
      // The first buttons, by their place: the view's own words are tested in French.
      const off = filing.locator(".auto-row").first().locator("> button"), undo = filing.locator(".auto-filed li").first().locator("> button"), stops = actions.locator(".auto-filed li > button");
      if (locale === "fr") assert.deepEqual([(await off.textContent()).trim(), (await undo.textContent()).trim(), (await stops.first().textContent()).trim()], [fr.filingOff.first, fr.filing.first, fr.standingOff.first]);
      // ── A record filed alone is taken back.
      await takeBack(page, undo, copy.filing, copy, ["undoAction", { actionId: "f1", confirmed: true, decidedBy: "Camille Durand" }]);
      // ── Automatic filing is switched off for a kind. The name is the view's own: it is the one already written.
      await off.click();
      const offStep = page.getByRole("group", { name: copy.filingOff.act, exact: true });
      assert.equal(await offStep.getByLabel(copy.name).inputValue(), "Camille Durand");
      assert.equal((await offStep.locator(".brief-sub").textContent()).trim(), copy.filingOff.note);
      await offStep.getByRole("button", { name: copy.keep, exact: true }).click();
      await page.locator(".auto-owner input").fill("");
      await takeBack(page, off, copy.filingOff, copy, ["setAutonomy", { kind: "client", enabled: false, approvedBy: "Camille Durand" }]);
      // ── A kind of action stops going without asking, for one client: only that scope's step opens.
      await page.locator(".auto-owner input").fill("");
      assert.equal(await stops.count(), 2);
      await takeBack(page, stops.nth(1), copy.standingOff, copy, ["actions", "setAutonomy", { kind: "slot", clientId: "c1", enabled: false, approvedBy: "Camille Durand" }]);
      await stops.nth(0).click();
      assert.equal(await page.getByRole("group", { name: copy.standingOff.act, exact: true }).count(), 1, "one step open at a time");
      // The step opens under its row, across it, and its name field keeps a field's width.
      const step = page.getByRole("group", { name: copy.standingOff.act, exact: true });
      assert.ok(await step.evaluate((el) => { const own = el.getBoundingClientRect(), row = el.parentElement.getBoundingClientRect(), field = el.querySelector("input").getBoundingClientRect(); return own.width >= row.width - 1 && field.width <= 361; }), "under its row, across it");
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });

// Review 67. Deleting a standing instruction, a mail-sorting rule or a learned layout changes how the team works from
// then on, and nothing brings one back but writing it again. A rule and a layout went at one click, and an
// instruction at a second click with no name: none said who removed it. Each now has the named second step.
for (const locale of ["fr", "en"])
  test(`the settings delete an instruction, a mail rule and a layout under the owner's name, each in a second step (${locale})`, { skip: !url, timeout: 120000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
    try {
      const { page, errors } = await settings(browser, { locale }), copy = WORDS[locale], fr = WORDS.fr;
      // The three lists, by their rows: an instruction says who approved it, a rule is in the ordered list, a
      // layout is named by the file it was learned from.
      const instruction = page.locator(".auto-row", { hasText: "R. Martin" }).filter({ has: page.locator(".auto-row__main small") }).filter({ hasNot: page.locator(".auto-filed") }).last().locator("> button").last();
      const rules = page.locator("ol.auto-list > .auto-row"), layout = page.locator(".auto-row", { hasText: "tickets-novembre.xlsx" }).locator("> button");
      assert.equal(await rules.count(), 2);
      // A rule reads as its language writes a named value: French sets a space before the colon, English does not.
      assert.deepEqual(await rules.locator(".auto-row__main strong").allInnerTexts(), locale === "fr" ? ["Domaine de l’expéditeur : pub.example", "Destinataire : depannage@maintenance.example"] : ["Sender domain: pub.example", "Recipient: depannage@maintenance.example"]);
      if (locale === "fr") assert.deepEqual([(await instruction.textContent()).trim(), (await rules.nth(1).locator("> button").last().textContent()).trim(), (await layout.textContent()).trim()], [fr.instruction.first, fr.mailRule.first, fr.layout.first]);
      await takeBack(page, instruction, copy.instruction, copy, ["automation", "removePolicy", { id: "p1", confirmed: true, decidedBy: "Camille Durand" }]);
      await page.locator(".auto-owner input").fill("");
      await takeBack(page, rules.nth(1).locator("> button").last(), copy.mailRule, copy, ["automation", "removeMailRoute", { id: "r2", confirmed: true, decidedBy: "Camille Durand" }]);
      await page.locator(".auto-owner input").fill("");
      await takeBack(page, layout, copy.layout, copy, ["automation", "removeLayout", { id: "l1", confirmed: true, decidedBy: "Camille Durand" }]);
      // One step is open at a time, and only on the row it was asked on: the first rule's opens, the layout's closes.
      await layout.click();
      await rules.nth(0).locator("> button").last().click();
      assert.deepEqual([await page.getByRole("group", { name: copy.mailRule.act, exact: true }).count(), await page.getByRole("group", { name: copy.layout.act, exact: true }).count(), await rules.nth(0).getByRole("group").count()], [1, 0, 1]);
      assert.deepEqual(await sent(page), []);
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });

test("the take-backs' second steps, in both themes and at both widths", { skip: !url || !shots, timeout: 180000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    mkdirSync(shots, { recursive: true });
    for (const locale of ["fr", "en"]) for (const theme of ["midnight", "light"]) for (const width of [1440, 720]) {
      const tag = `${locale}-${theme === "midnight" ? "dark" : "light"}-${width}`;
      const a = await settings(browser, { locale, theme, width }), cards = a.page.locator(".auto-card");
      await cards.nth(0).locator(".auto-filed li > button").first().click();
      await a.page.getByRole("group").first().waitFor();
      await waitForFonts(a.page);
      await a.page.waitForTimeout(500);
      await cards.nth(0).screenshot({ path: `${shots}/take-back-settings-filing-${tag}.png` });
      await cards.nth(0).locator(".auto-row").first().locator("> button").click();
      await a.page.getByRole("group").first().locator("input").fill("Camille Durand");
      await a.page.waitForTimeout(500);
      await cards.nth(0).screenshot({ path: `${shots}/take-back-settings-filing-off-${tag}.png` });
      const actions = cards.filter({ has: a.page.locator(".auto-filed li", { hasText: /R\. Martin/ }) }).last();
      await a.page.locator(".auto-owner input").fill("");
      await actions.locator(".auto-filed li > button").first().click();
      await a.page.waitForTimeout(500);
      await actions.screenshot({ path: `${shots}/take-back-settings-permission-${tag}.png` });
      // The three deletions: each step open on its row, with the name written for the last one.
      const rows = { instruction: a.page.locator(".auto-row", { hasText: "R. Martin" }).filter({ hasNot: a.page.locator(".auto-filed") }).last(), rule: a.page.locator("ol.auto-list > .auto-row").nth(1), layout: a.page.locator(".auto-row", { hasText: "tickets-novembre.xlsx" }) };
      for (const [name, row] of Object.entries(rows)) {
        await row.locator("> button").last().click();
        await row.getByRole("group").waitFor();
        if (name === "layout") await row.getByRole("group").locator("input").fill("Camille Durand");
        await a.page.waitForTimeout(500);
        await row.locator("xpath=ancestor::article[1]").screenshot({ path: `${shots}/delete-settings-${name}-${tag}.png` });
      }
      assert.equal(await a.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${tag}: no horizontal scroll in the settings`);
      assert.deepEqual(a.errors, []);
      await a.page.close();
      if (locale !== "fr") continue;
      const b = await brief(browser, { locale, theme, width }), lines = b.page.locator(".brief-section--done .brief-line__head");
      await lines.first().waitFor();
      await lines.nth(0).click();
      await b.page.getByRole("button", { name: WORDS.fr.week.first, exact: true }).click();
      await b.page.getByRole("group").first().waitFor();
      await waitForFonts(b.page);
      await b.page.waitForTimeout(500);
      await b.page.screenshot({ path: `${shots}/take-back-brief-week-${tag}.png`, fullPage: true });
      await lines.nth(1).click();
      await b.page.getByRole("button", { name: WORDS.fr.filing.first, exact: true }).click();
      await b.page.waitForTimeout(500);
      await b.page.screenshot({ path: `${shots}/take-back-brief-filing-${tag}.png`, fullPage: true });
      assert.equal(await b.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${tag}: no horizontal scroll in the brief`);
      assert.deepEqual(b.errors, []);
      await b.page.close();
    }
  } finally { await browser.close(); }
});
