// The proposed maintenance week is decided on the approval card (review 25): what accepting books and that nothing is
// sent, Allow once, or Deny with the owner's reason. A reason typed for one week never refuses the next one the main
// process lays out, and a week the owner emptied cannot be accepted. Fixture data only.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
const url = process.env.BONZAI_UI_URL;
const shots = process.env.BONZAI_SHOTS_DIR;

async function mount(page, theme = "dark") {
  await page.route("**/*", (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/components/company/company-brief.css"></head><body style="margin:0;padding:var(--bz-space-6);background:var(--bz-canvas);color:var(--bz-fg)"><div id="app"></div></body></html>`);
  await page.evaluate(async (servedDeps) => {
    const { createApp, h, ref } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
    const { default: Week } = await import("/src/components/company/CompanyMaintenanceWeek.vue");
    // The app's i18n as the view imports it: one copy, whatever the server re-served after another file changed.
    const served = await fetch("/src/components/company/CompanyMaintenanceWeek.vue").then((r) => r.text());
    const { i18n, createI18nPlugin } = await import(served.match(/from ["']([^"']*\/src\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
    i18n.setLocale("fr");
    const at = (d, h) => new Date(2027, 0, d, h).getTime();
    const weekOf = (first, label) => ({
      week: { days: [`2027-01-${String(first).padStart(2, "0")}`, `2027-01-${String(first + 1).padStart(2, "0")}`] },
      placed: [
        { orderId: `${label}-1`, day: `2027-01-${String(first).padStart(2, "0")}`, technician: "Léa Martin", at: at(first, 9), label: `${label} · Entretien annuel`, site: "Site nord", nature: "preventive", durationMinutes: 60, reasons: ["due"] },
        { orderId: `${label}-2`, day: `2027-01-${String(first + 1).padStart(2, "0")}`, technician: "Karim Benali", at: at(first + 1, 14), label: `${label} · Fuite chaufferie`, site: "Site sud", nature: "corrective", durationMinutes: 90, reasons: ["priority"] },
      ],
      planned: [], technicians: ["Léa Martin", "Karim Benali"], away: [], left: [],
    });
    const proposal = ref(weekOf(4, "S1"));
    window.events = [];
    window.nextWeek = () => { proposal.value = weekOf(11, "S2"); };
    createApp({ render: () => h(Week, { proposal: proposal.value, onAccept: (v) => window.events.push(["accept", v.length]), onDecline: (reason) => window.events.push(["decline", reason]) }) }).use(createI18nPlugin()).mount("#app");
  }, await servedDepsVersion(url));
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
