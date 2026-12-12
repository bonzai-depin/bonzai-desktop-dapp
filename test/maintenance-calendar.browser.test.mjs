// The connected calendar of a maintenance team (recorded connector road). Writing planned visits in the owner's
// calendar is an action on an outside system: it happens only on the owner's standing instruction, given once under
// their name where the team's other permissions are, and the screen says what the calendar holds and what it did
// not take. The brief then tells it without being asked: which visits were written, and which were not and why the
// owner need do nothing yet. A rehearsal against a local stand-in is marked wherever it shows.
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
const NOW = Date.UTC(2026, 11, 12, 12, 0), SLOT = Date.UTC(2026, 11, 15, 13, 0);
async function page_(browser, width = 1440, timezoneId) {
  const page = await browser.newPage({ viewport: { width, height: 1000 }, ...(timezoneId ? { timezoneId } : {}) }), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(15000);
  await keepLocal(page);
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(HTML);
  return { page, errors, deps: await servedDepsVersion(url) };
}
const settled = (page) => page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
async function shot(page, name) {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await page.waitForTimeout(400); // a theme's colours fade in
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
}

// The automation settings as main serves them, with nothing else on record: only the calendar card is under test.
async function settings(page, deps, locale, calendar, timeZone = "") {
  await page.evaluate(async ([deps, locale, initial, at, timeZone]) => {
    window.__app?.unmount();
    const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${deps}`);
    const { default: View } = await import("/src/components/company/CompanyMaintenanceAutomation.vue");
    const { i18n, createI18nPlugin } = await import("/src/i18n/index.js");
    const { vTip } = await import("/src/services/guide/tooltip.js");
    i18n.setLocale(locale);
    window.__calls = []; window.__thrown = [];
    let state = initial;
    const gmao = new Proxy({
      automation: async (_id, method) => (["policies", "mailRoutes", "layouts"].includes(method) ? [] : {}),
      actions: async () => [],
      calendar: async (_id, method, input) => {
        if (method !== "state") window.__calls.push([method, input]);
        if (method === "save") state = { ...state, link: { connectorId: input.connectorId, calendarId: input.calendarId || "primary", approvedBy: input.approvedBy, approvedAt: at }, connected: true, held: 3, failed: 1 };
        if (method === "remove") state = { ...state, link: null, connected: false, failed: 0 };
        return state;
      },
    }, { get: (target, key) => target[key] ?? undefined });
    window.electronAPI = { db: { gmao, companyIntake: { autonomy: async () => [] } } };
    window.__app = createApp({ render: () => h(View, { companyId: "maintenance", clients: [], ...(timeZone ? { timeZone } : {}) }) });
    window.__app.config.errorHandler = (e) => window.__thrown.push(String(e?.message || e));
    window.__app.use(createI18nPlugin()).directive("tip", vTip);
    window.__app.mount("#app");
  }, [deps, locale, calendar, NOW, timeZone]);
  await page.locator("[data-part=calendar]").waitFor();
  return page.locator("[data-part=calendar]");
}
const ONE = { accounts: [{ id: "g1", label: "Planning", account: "planning@froid.example" }], link: null, connected: false, held: 0, failed: 0 };
const CARD = {
  fr: { title: "Agenda", none: "Aucun agenda n’est connecté. Connectez Google Agenda dans Outils, puis revenez ici.", account: "Compte d’agenda",
    allow: "J’autorise l’équipe à inscrire les visites planifiées dans cet agenda.", enable: "Activer", nameFirst: "Écrivez d’abord votre nom.", allowFirst: "Cochez d’abord l’autorisation.",
    chooseFirst: "Choisissez d’abord le compte d’agenda.", does: "Les visites planifiées à venir sont inscrites tout de suite, puis chaque nouvelle dès qu’elle est planifiée.",
    on: "Les visites planifiées sont inscrites dans planning@froid.example", since: "Depuis le 12 décembre 2026, par R. Martin", named: "Agenda : equipe@group.calendar.google.com",
    held: "3 visites sont à l’agenda", failed: "1 n’a pas pu être inscrite ; le point du jour dit laquelle", saved: "Activé. Les visites déjà planifiées sont en cours d’inscription.",
    stopOpen: "Arrêter", stop: "Ne plus écrire dans l’agenda", stopNote: "Plus rien n’est inscrit. Ce que l’agenda contient déjà y reste.", stopped: "Arrêté. Plus rien n’est inscrit dans l’agenda.",
    gone: "Cet agenda n’est plus connecté : rien n’y est inscrit.", nobody: "L’agenda n’invite et ne prévient personne.", one: "1 visite est à l’agenda" },
  en: { title: "Calendar", none: "No calendar is connected. Connect Google Calendar in Tools, then come back here.", account: "Calendar account",
    allow: "I allow the team to write planned visits in this calendar.", enable: "Turn on", nameFirst: "Write your name first.", allowFirst: "Tick the authorisation first.",
    chooseFirst: "Choose the calendar account first.", does: "Planned visits still to come are written at once, then each new one as it is planned.",
    on: "Planned visits are written in planning@froid.example", since: "Since December 12, 2026, by R. Martin", named: "Calendar: equipe@group.calendar.google.com",
    held: "3 visits are in the calendar", failed: "1 could not be written; the daily brief says which", saved: "Turned on. The visits already planned are being written.",
    stopOpen: "Stop", stop: "Stop writing in the calendar", stopNote: "Nothing more is written. What the calendar already holds stays there.", stopped: "Stopped. Nothing more is written in the calendar.",
    gone: "This calendar is no longer connected: nothing is written there.", nobody: "The calendar invites and notifies nobody.", one: "1 visit is in the calendar" },
};
// What a control says when it is pointed at: its tip, as assistive technology reads it too.
const tipOf = (el) => el.evaluate((node) => document.getElementById(node.getAttribute("aria-describedby"))?.textContent ?? "");
const fits = async (page, where, selector) => {
  const wide = await page.evaluate((selector) => [document.documentElement.scrollWidth, window.innerWidth, ...[...document.querySelectorAll(selector)].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.className || el.tagName)], selector);
  assert.deepEqual([wide[0] <= wide[1], wide.slice(2)], [true, []], `${where}: ${wide.join(" ")}`);
};

for (const [locale, t] of Object.entries(CARD))
  test(`planned visits go to the connected calendar once the owner says so under their name, and the card says what it holds (${locale})`, { skip: !url, timeout: 180000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
    try {
      const { page, errors, deps } = await page_(browser);
      // No account: the card says where to connect one, and offers nothing to switch on.
      let card = await settings(page, deps, locale, { accounts: [], link: null, connected: false, held: 0, failed: 0 });
      assert.deepEqual([(await card.locator("h4").innerText()).trim(), (await card.locator("[data-part=calendar-none]").innerText()).trim(), await card.locator("button").count()], [t.title, t.none, 0]);
      assert.ok((await card.locator(".auto-sub").first().innerText()).includes(t.nobody));

      // One account: it is named, and the instruction waits for a name and the authorisation.
      card = await settings(page, deps, locale, ONE);
      const form = card.locator("[data-part=calendar-form]"), go = form.getByRole("button", { name: t.enable }), name = page.locator(".auto-owner input");
      assert.deepEqual([(await form.locator("label.auto-field").first().innerText()).trim(), await form.locator("input[readonly]").inputValue(), (await form.locator(".auto-check").innerText()).trim()], [t.account, "planning@froid.example", t.allow]);
      const waits = async () => [await go.getAttribute("aria-disabled"), await page.evaluate(() => window.__calls.length)];
      assert.deepEqual([...(await waits()), await tipOf(go)], ["true", 0, t.nameFirst]);
      await go.click({ force: true });
      assert.deepEqual(await waits(), ["true", 0], "nothing is carried out without a name");
      await name.fill("R. Martin");
      assert.equal(await tipOf(go), t.allowFirst);
      await go.click({ force: true });
      assert.deepEqual(await waits(), ["true", 0], "nor without the authorisation");
      for (const theme of ["dark", "light"]) for (const width of [1440, 720, 420]) {
        await page.setViewportSize({ width, height: 1000 });
        await page.evaluate((x) => document.documentElement.setAttribute("data-theme", x), theme);
        await page.mouse.move(0, 0); await waitForFonts(page); await settled(page);
        await fits(page, `${locale} ${theme} ${width} form`, "[data-part=calendar] *");
        if (width !== 420) { await card.scrollIntoViewIfNeeded(); await shot(page, `calendar-form-${locale}-${theme}-${width}`); }
      }
      await page.setViewportSize({ width: 1440, height: 1000 });
      // A team calendar may be named; the instruction then carries it, with the name and the confirmation.
      await form.locator("label.auto-field input:not([readonly])").fill("equipe@group.calendar.google.com");
      await form.locator(".auto-check input").check();
      assert.deepEqual([await go.getAttribute("aria-disabled"), await tipOf(go)], ["false", t.does]);
      await go.click();
      await card.locator("[data-part=calendar-held]").waitFor();
      assert.deepEqual(await page.evaluate(() => window.__calls), [["save", { connectorId: "g1", calendarId: "equipe@group.calendar.google.com", approvedBy: "R. Martin", confirmed: true }]]);
      assert.equal((await page.locator(".auto-notice").innerText()).trim(), t.saved);
      const row = card.locator(".auto-row__main");
      assert.deepEqual([(await row.locator("strong").innerText()).trim(), ...(await row.locator("small").allInnerTexts()).map((x) => x.trim())], [t.on, t.since, t.named, t.held, t.failed]);
      assert.equal(await card.locator("[data-part=calendar-failed]").evaluate((n) => getComputedStyle(n).color === getComputedStyle(n.previousElementSibling).color), false, "what the calendar did not take stands out");
      for (const theme of ["dark", "light"]) for (const width of [1440, 720, 420]) {
        await page.setViewportSize({ width, height: 1000 });
        await page.evaluate((x) => document.documentElement.setAttribute("data-theme", x), theme);
        await page.mouse.move(0, 0); await waitForFonts(page); await settled(page);
        await fits(page, `${locale} ${theme} ${width} on`, "[data-part=calendar] *");
        if (width !== 420) { await card.scrollIntoViewIfNeeded(); await shot(page, `calendar-on-${locale}-${theme}-${width}`); }
      }
      await page.setViewportSize({ width: 1440, height: 1000 });
      // Taking it back is a second step under the owner's name; what the calendar holds stays.
      await card.getByRole("button", { name: t.stopOpen, exact: true }).click();
      const second = card.locator(".brief-second");
      assert.equal((await second.locator(".brief-sub").innerText()).trim(), t.stopNote);
      await page.waitForTimeout(500);
      await second.getByRole("button", { name: t.stop }).click();
      await card.locator("[data-part=calendar-form]").waitFor();
      assert.deepEqual([(await page.evaluate(() => window.__calls)).at(-1), (await page.locator(".auto-notice").innerText()).trim()], [["remove", { approvedBy: "R. Martin", confirmed: true }], t.stopped]);

      // Two accounts: none is assumed. The owner chooses.
      card = await settings(page, deps, locale, { ...ONE, accounts: [...ONE.accounts, { id: "g2", label: "", account: "direction@froid.example" }] });
      await name.fill("R. Martin");
      await card.locator(".auto-check input").check();
      const pick = card.getByRole("button", { name: t.enable });
      assert.equal(await tipOf(pick), t.chooseFirst);
      await pick.click({ force: true });
      assert.equal(await page.evaluate(() => window.__calls.length), 0);
      await card.locator("select").selectOption("g2");
      await pick.click();
      await card.locator("[data-part=calendar-held]").waitFor();
      assert.deepEqual(await page.evaluate(() => window.__calls[0]), ["save", { connectorId: "g2", calendarId: "", approvedBy: "R. Martin", confirmed: true }]);

      // The account gone: the card says nothing is written, and a single visit is counted in the singular.
      card = await settings(page, deps, locale, { ...ONE, link: { connectorId: "g1", calendarId: "primary", approvedBy: "R. Martin", approvedAt: NOW }, connected: false, held: 1, failed: 0 });
      assert.deepEqual([(await card.locator(".auto-row__main strong").innerText()).trim(), (await card.locator("[data-part=calendar-held]").innerText()).trim(), await card.locator("[data-part=calendar-failed]").count()], [t.gone, t.one, 0]);
      assert.doesNotMatch(await card.innerText(), /\{\w+\}|companyScreen\.|undefined|\| /);
      assert.deepEqual([errors, await page.evaluate(() => window.__thrown)], [[], []]);
    } finally { await browser.close(); }
  });

// Review 69. The day the owner authorised the calendar is a day of the team's. The owner in Fort-de-France said yes at
// 22:00 on the 14th: on a computer in Auckland the card read "since 15 December". The settings' days are read on the
// team's clock, as the maintenance view gives it; with none given they stay on the device's.
test("the day the calendar was authorised is the team's day, wherever the computer is", { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const { page, errors, deps } = await page_(browser, 1440, "Pacific/Auckland");
    const linked = { ...ONE, link: { connectorId: "g1", calendarId: "primary", approvedBy: "R. Martin", approvedAt: Date.UTC(2026, 11, 15, 2, 0) }, connected: true, held: 0, failed: 0 };
    const since = async (locale, zone) => (await (await settings(page, deps, locale, linked, zone)).locator(".auto-row__main small").first().innerText()).trim();
    assert.deepEqual([await since("fr", "America/Martinique"), await since("en", "America/Martinique")], ["Depuis le 14 décembre 2026, par R. Martin", "Since December 14, 2026, by R. Martin"]);
    assert.equal(await since("fr", ""), "Depuis le 15 décembre 2026, par R. Martin");
    assert.deepEqual([errors, await page.evaluate(() => window.__thrown)], [[], []]);
  } finally { await browser.close(); }
});

// The brief as main builds it (gmaoBrief.js): two visits the calendar took, one of them in a rehearsal, and one it did not.
const hold = (id, extra) => ({ type: "calendar_hold", id, workOrderId: id, status: "held", startsAt: SLOT, endsAt: SLOT + 3600000, error: null, standIn: false, zone: "America/Martinique", ...extra });
const SECTIONS = {
  done: [{ code: "calendar_visits_held", count: 2, params: {}, refs: [hold("wo-1", { label: "OT-2026-00012 · Panne climatisation salle serveur", standIn: true }), hold("wo-2", { label: "OT-2026-00013 · Contrôle annuel", startsAt: SLOT + 86400000 })] }],
  watch: [{ code: "calendar_writes_failed", count: 1, params: {}, refs: [hold("wo-3", { label: "OT-2026-00014 · Fuite sur le groupe froid", status: "failed", startsAt: null, endsAt: null, error: "The calendar refused the request (HTTP 503)." })] }],
};
const BRIEF = {
  // The slot is worded on the work order's clock, which is named when this device reads another.
  fr: { held: "2 visites inscrites à l’agenda", failed: "1 visite n’est pas à l’agenda", when: [/^À l’agenda pour le mardi 15 décembre à 09:00( \(heure normale de l’Atlantique\))?\.$/, /^À l’agenda pour le mercredi 16 décembre à 09:00( \(heure normale de l’Atlantique\))?\.$/],
    standIn: "Essai sur un serveur local de remplacement : rien n’est parvenu à un fournisseur.", note: "L’agenda n’a pas pris cette visite. L’équipe réessaie à son prochain changement ; le dossier garde son créneau." },
  en: { held: "2 visits written in the calendar", failed: "1 visit is not in the calendar", when: [/^In the calendar for Tuesday, December 15 at 9:00 AM( \(Atlantic Standard Time\))?\.$/, /^In the calendar for Wednesday, December 16 at 9:00 AM( \(Atlantic Standard Time\))?\.$/],
    standIn: "Rehearsal on a local stand-in server: nothing reached a provider.", note: "The calendar did not take this visit. The team tries again with its next change; the work order keeps its slot." },
};
async function brief(page, deps, locale) {
  await page.evaluate(async ([deps, sections, now, locale]) => {
    window.__app?.unmount();
    const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${deps}`);
    const { default: Brief } = await import("/src/components/company/CompanyMaintenanceBrief.vue");
    const { i18n, createI18nPlugin } = await import("/src/i18n/index.js");
    i18n.setLocale(locale);
    window.__thrown = []; window.__opened = [];
    const api = new Proxy({
      brief: async () => ({ generatedAt: now, since: now - 864e5, seenAt: null, empty: false, sections: { arrived: [], done: [], decide: [], unplaced: [], watch: [], ...sections } }),
      onChanged: () => () => {},
    }, { get: (target, key) => target[key] ?? (async () => ({})) });
    window.electronAPI = { db: { gmao: api, team: api, companyRegister: api } };
    window.__app = createApp({ render: () => h(Brief, { companyId: "maintenance", roles: ["CEO", "Technician"], createTask: async () => {}, onOpenOrder: (id) => window.__opened.push(["order", id]) }) });
    window.__app.config.errorHandler = (e) => window.__thrown.push(String(e?.message || e));
    window.__app.use(createI18nPlugin());
    window.__app.mount("#app");
  }, [deps, SECTIONS, NOW, locale]);
  await page.locator(".brief-line").first().waitFor();
}
const line = (page, section) => page.locator(`.brief-section--${section} .brief-line`).first();
const said = async (l) => (await l.locator(".brief-line__head").innerText()).replace(/\s*expand_more\s*$/, "").replace(/\s+/g, " ").trim();
async function open(l) {
  if ((await l.locator(".brief-line__head").getAttribute("aria-expanded")) !== "true") await l.locator(".brief-line__head").click();
  await l.locator(".brief-line__body").waitFor();
  return l.locator(".brief-item");
}
for (const [locale, t] of Object.entries(BRIEF))
  test(`the brief says which visits the calendar took and which it did not, and marks a rehearsal (${locale})`, { skip: !url, timeout: 180000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
    try {
      const { page, errors, deps } = await page_(browser);
      await brief(page, deps, locale);
      const done = line(page, "done"), watch = line(page, "watch");
      assert.deepEqual([await said(done), await said(watch)], [t.held, t.failed]);
      let items = await open(done);
      // Each visit with its slot on the work order's own clock; only the rehearsed one says so.
      const slots = await items.locator("[data-part=calendar-note]").allInnerTexts();
      assert.equal(slots.length, 2);
      slots.forEach((text, i) => assert.match(text.trim(), t.when[i]));
      assert.deepEqual([await items.nth(0).locator("[data-part=stand-in]").allInnerTexts(), await items.nth(1).locator("[data-part=stand-in]").count()], [[t.standIn], 0]);
      await items.nth(1).locator(".brief-ref").click();
      items = await open(watch);
      assert.deepEqual([(await items.nth(0).locator("[data-part=calendar-note]").innerText()).trim(), await items.nth(0).locator("[data-part=calendar-note]").getAttribute("data-tone"), await items.nth(0).locator(".brief-ref strong").innerText()],
        [t.note, "warning", "OT-2026-00014 · Fuite sur le groupe froid"]);
      await items.nth(0).locator(".brief-ref").click();
      assert.deepEqual(await page.evaluate(() => window.__opened), [["order", "wo-2"], ["order", "wo-3"]]);
      // The provider's own words are not the owner's to read.
      assert.doesNotMatch(await page.locator("#app").innerText(), /\{\w+\}|companyScreen\.|HTTP 503|calendar_/);
      for (const theme of ["dark", "light"]) for (const width of [1440, 720, 420]) {
        await page.setViewportSize({ width, height: 1000 });
        await page.evaluate((x) => document.documentElement.setAttribute("data-theme", x), theme);
        for (const [section, name] of [["done", "held"], ["watch", "failed"]]) {
          await open(line(page, section));
          await waitForFonts(page); await settled(page);
          await fits(page, `${locale} ${theme} ${width} ${name}`, ".brief-item, .brief-ref small, .brief-action");
          if (width !== 420) await shot(page, `calendar-brief-${name}-${locale}-${theme}-${width}`);
        }
      }
      assert.deepEqual([errors, await page.evaluate(() => window.__thrown)], [[], []]);
    } finally { await browser.close(); }
  });
