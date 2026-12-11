// The proposed maintenance week is decided on the approval card (review 25): what accepting books and that nothing is
// sent, Allow once, or Deny with the owner's reason. A reason typed for one week never refuses the next one the main
// process lays out, and a week the owner emptied cannot be accepted. Fixture data only.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import { waitForFonts } from './helpers/fonts-loaded.mjs';
const url = process.env.BONZAI_UI_URL;
const shots = process.env.BONZAI_SHOTS_DIR;

async function mount(page, theme = "dark", { locale = "fr", scenario = "" } = {}) {
  await page.route("**/*", (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/components/company/company-brief.css"></head><body style="margin:0;padding:var(--bz-space-6);background:var(--bz-canvas);color:var(--bz-fg)"><div id="app"></div></body></html>`);
  await page.evaluate(async ({ servedDeps, locale, scenario }) => {
    const { createApp, h, ref } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
    const { default: Week } = await import("/src/components/company/CompanyMaintenanceWeek.vue");
    // The app's i18n as the view imports it: one copy, whatever the server re-served after another file changed.
    const served = await fetch("/src/components/company/CompanyMaintenanceWeek.vue").then((r) => r.text());
    const { i18n, createI18nPlugin } = await import(served.match(/from ["']([^"']*\/src\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
    i18n.setLocale(locale);
    const at = (d, h) => new Date(2027, 0, d, h).getTime();
    const weekOf = (first, label) => ({
      week: { days: [`2027-01-${String(first).padStart(2, "0")}`, `2027-01-${String(first + 1).padStart(2, "0")}`] },
      placed: [
        { orderId: `${label}-1`, day: `2027-01-${String(first).padStart(2, "0")}`, technician: "Léa Martin", at: at(first, 9), label: `${label} · Entretien annuel`, site: "Site nord", nature: "preventive", durationMinutes: 60, reasons: ["due"] },
        { orderId: `${label}-2`, day: `2027-01-${String(first + 1).padStart(2, "0")}`, technician: "Karim Benali", at: at(first + 1, 14), label: `${label} · Fuite chaufferie`, site: "Site sud", nature: "corrective", durationMinutes: 90, reasons: ["priority"] },
      ],
      planned: [], technicians: ["Léa Martin", "Karim Benali"], away: [], left: [],
    });
    // A week as main lays it out for sites in Fort-de-France: instants, and the clock they were laid out on.
    const utc = (d, h, m = 0) => Date.UTC(2027, 0, d, h, m);
    const onSite = {
      week: { key: "2027-01-04", days: ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08"] }, timeZone: "America/Martinique",
      placed: [
        // 08:00 and 13:30 on site.
        { orderId: "a", day: "2027-01-04", technician: "Léa Martin", at: utc(4, 12), label: "OT-1 · Fuite groupe froid", site: "Site Lamentin", nature: "corrective", durationMinutes: 60, reasons: ["priority"] },
        { orderId: "b", day: "2027-01-05", technician: "Léa Martin", at: utc(5, 17, 30), label: "OT-2 · Entretien annuel", site: "Site Ducos", nature: "preventive", durationMinutes: 90, reasons: ["due"] },
      ],
      // Friday 20:00 on site: Saturday in Paris, in St. John's and in Auckland.
      planned: [{ orderId: "c", at: utc(9, 0), technician: "Karim Benali", label: "OT-3 · Contrôle du soir", site: "Site Ducos" }],
      technicians: ["Léa Martin", "Karim Benali"], away: [], left: [],
    };
    const proposal = ref(scenario === "site" ? onSite : weekOf(4, "S1"));
    window.events = [];
    window.nextWeek = () => { proposal.value = weekOf(11, "S2"); };
    createApp({ render: () => h(Week, { proposal: proposal.value, onAccept: (v) => window.events.push(["accept", v.length]), onDecline: (reason) => window.events.push(["decline", reason]) }) }).use(createI18nPlugin()).mount("#app");
  }, { servedDeps: await servedDepsVersion(url), locale, scenario });
}
// The filled buttons by what they say, their icons left out.
const filled = (page) => page.locator("button.bz-btn--primary:visible, button.bz-btn--destructive:visible").evaluateAll((all) => all.map((b) => {
  const copy = b.cloneNode(true);
  copy.querySelectorAll("[aria-hidden='true']").forEach((icon) => icon.remove());
  return copy.textContent.trim();
}));

test("a reason typed for one week never refuses the next, and accepting books what the owner left", { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await mount(page);
    await page.getByText("S1 · Entretien annuel").waitFor();
    const card = page.locator(".approval-card");
    await card.getByText(/^Fixe 2 interventions dans le planning de la semaine du .+ Rien n’est envoyé aux clients ; vous pourrez annuler la semaine ensuite\.$/).waitFor();
    assert.deepEqual(await filled(page), ["Autoriser une fois"], "accepting is the step offered first");
    // Deny asks the reason first: one click refuses nothing.
    await card.getByRole("button", { name: "Refuser", exact: true }).click();
    const reason = card.getByLabel("Votre raison, lue par l’équipe");
    await reason.fill("Congés de l’équipe.");
    assert.deepEqual(await page.evaluate(() => window.events), []);
    // The main process lays out another week while the reason is typed: the card is the new week's, and nothing is refused.
    await page.evaluate(() => window.nextWeek());
    await page.getByText("S2 · Entretien annuel").waitFor();
    assert.equal(await card.getByLabel("Votre raison, lue par l’équipe").count(), 0, "the reason typed for the first week is gone");
    assert.deepEqual(await page.evaluate(() => window.events), []);
    // Refusing the new week takes its own reason.
    await card.getByRole("button", { name: "Refuser", exact: true }).click();
    assert.equal(await card.getByRole("button", { name: "Confirmer le refus", exact: true }).isDisabled(), true, "no reason, no refusal");
    await card.getByLabel("Votre raison, lue par l’équipe").fill("Semaine de fermeture.");
    await card.getByRole("button", { name: "Confirmer le refus", exact: true }).click();
    assert.deepEqual(await page.evaluate(() => window.events), [["decline", "Semaine de fermeture."]]);
    // A week the owner emptied cannot be accepted; put back, it books what was left in it.
    const cancel = card.getByRole("button", { name: "Annuler", exact: true });
    if (await cancel.count()) await cancel.click();
    const takeOut = page.getByRole("button", { name: "Retirer", exact: true });
    while (await takeOut.count()) await takeOut.first().click();
    await card.getByText("Il ne reste aucune intervention dans cette semaine : remettez-en une avant de l’accepter.").waitFor();
    assert.equal(await card.getByRole("button", { name: "Autoriser une fois", exact: true }).isDisabled(), true);
    await page.getByRole("button", { name: "Remettre", exact: true }).first().click();
    await card.getByRole("button", { name: "Autoriser une fois", exact: true }).click();
    assert.deepEqual((await page.evaluate(() => window.events)).at(-1), ["accept", 1]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test("the week card with its reason open reads well in dark and light, wide and narrow", { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    if (shots) mkdirSync(shots, { recursive: true });
    for (const theme of ["dark", "light"]) for (const width of [1440, 720]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } }), errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await mount(page, theme);
      await page.locator(".approval-card").getByRole("button", { name: "Refuser", exact: true }).click();
      await page.getByLabel("Votre raison, lue par l’équipe").fill("Semaine de fermeture.");
      await page.waitForTimeout(300);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
      if (shots) await page.screenshot({ path: `${shots}/week-refusal-${theme}-${width}.png`, fullPage: true });
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});

// ── The week on the sites' clock (review 64) ──
// The view read every hour and every day on the device's clock. An owner in Paris with sites in Fort-de-France read
// 13:00 for a visit at 08:00 on site, and found Friday evening's visit under no day at all. Each hour and day is read
// on the clock main laid the week out on; the zone is named once above the days, only when the device reads another
// (review 66).
const FDF = "America/Martinique";
async function zoned(browser, timezoneId, { theme = "dark", width = 1440, locale = "fr" } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, timezoneId, locale: locale === "fr" ? "fr-FR" : "en-GB" });
  const page = await context.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(10000);
  await mount(page, theme, { locale, scenario: "site" });
  assert.equal(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone), timezoneId, "the device reads its own zone");
  await page.getByText("OT-1 · Fuite groupe froid").waitFor();
  return { page, errors, context };
}
// Each day with the visits under it: the hour shown, then the visit.
const daysOf = (page) => page.locator(".week-day").evaluateAll((days) => days.map((d) => [d.querySelector("h5").textContent.trim(),
  ...[...d.querySelectorAll(".week-row")].map((r) => `${r.querySelector(".week-time").textContent.trim()} ${r.querySelector("strong").textContent.trim()}`.replace(/\s/g, " "))]));

for (const device of ["Pacific/Auckland", "America/St_Johns", FDF])
  test(`a week of visits reads on the sites' clock from a device in ${device}`, { skip: !url, timeout: 90000 }, async () => {
    const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
    try {
      const { page, errors } = await zoned(browser, device);
      // 08:00 and 13:30 on site, whatever the device reads; Friday evening's visit is on Friday.
      assert.deepEqual(await daysOf(page), [
        ["lundi 4 janvier", "08:00 OT-1 · Fuite groupe froid"], ["mardi 5 janvier", "13:30 OT-2 · Entretien annuel"],
        ["mercredi 6 janvier"], ["jeudi 7 janvier"], ["vendredi 8 janvier", "20:00 OT-3 · Contrôle du soir"],
      ]);
      // The zone is named once above the days, only where the device reads another.
      const named = page.locator('[data-hours-zone="week"]');
      if (device === FDF) assert.equal(await named.count(), 0, "a device on the sites' clock is told nothing");
      else assert.match(await named.textContent(), /^Heures\s: heure normale de l.Atlantique$/);
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });

test("in English the hours read 8:00 AM, and the zone is named in English", { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const { page, errors } = await zoned(browser, "Pacific/Auckland", { locale: "en" });
    assert.deepEqual((await daysOf(page)).flatMap((d) => d.slice(1)), ["8:00 AM OT-1 · Fuite groupe froid", "1:30 PM OT-2 · Entretien annuel", "8:00 PM OT-3 · Contrôle du soir"]);
    assert.equal(await page.locator('[data-hours-zone="week"]').textContent(), "Hours: Atlantic Standard Time");
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test("the week on the sites' clock reads well in dark and light, wide and narrow", { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    if (shots) mkdirSync(shots, { recursive: true });
    for (const theme of ["dark", "light"]) for (const width of [1440, 720]) {
      const { page, errors, context } = await zoned(browser, "Pacific/Auckland", { theme, width });
      await waitForFonts(page);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
      if (shots) await page.screenshot({ path: `${shots}/week-on-site-${theme}-${width}.png`, fullPage: true });
      assert.deepEqual(errors, []);
      await context.close();
    }
  } finally { await browser.close(); }
});
