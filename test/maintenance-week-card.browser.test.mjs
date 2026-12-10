// The proposed maintenance week: refusing it takes a second step, and that step only ever refuses the week the owner
// was shown. While it is open, its confirm is the one filled button: accepting is never the most prominent choice
// beside an act that takes the week away. Fixture data only.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { servedDepsVersion } from './helpers/served-deps.mjs';
const url = process.env.BONZAI_UI_URL;
const shots = process.env.BONZAI_SHOTS_DIR;

async function mount(page, theme = "dark") {
  await page.route("**/*", (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/components/company/company-brief.css"></head><body style="margin:0;padding:var(--bz-space-6);background:var(--bz-canvas);color:var(--bz-fg)"><div id="app"></div></body></html>`);
  await page.evaluate(async (servedDeps) => {
    const { createApp, h, ref } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
    const { default: Week } = await import("/src/components/company/CompanyMaintenanceWeek.vue");
    const { i18n, createI18nPlugin } = await import("/src/i18n/index.js");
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
    createApp({ render: () => h(Week, { proposal: proposal.value, onAccept: (v) => window.events.push(["accept", v.length]), onDecline: () => window.events.push(["decline"]) }) }).use(createI18nPlugin()).mount("#app");
  }, await servedDepsVersion(url));
}
const filled = (page) => page.locator("button.bz-btn--primary:visible, button.bz-btn--destructive:visible").allInnerTexts();

test("a refusal step closes when another week arrives, and its confirm is the one filled button", { skip: !url, timeout: 90000 }, async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await mount(page);
    await page.getByText("S1 · Entretien annuel").waitFor();
    assert.deepEqual(await filled(page), ["Accepter la semaine (2)"], "accepting is the step offered first");
    await page.getByRole("button", { name: "Refuser la semaine", exact: true }).click();
    const second = page.getByRole("group", { name: "Refuser cette semaine" });
    await second.waitFor();
    assert.deepEqual(await filled(page), ["Refuser cette semaine"], "beside the act that takes the week away, only its confirm is filled");
    // The main process lays out another week while the step is open: the step closes, and nothing is refused.
    await page.evaluate(() => window.nextWeek());
    await page.getByText("S2 · Entretien annuel").waitFor();
    assert.equal(await second.count(), 0, "the step that named the first week is gone");
    assert.equal(await page.getByRole("button", { name: "Refuser la semaine", exact: true }).getAttribute("aria-expanded"), "false");
    assert.deepEqual(await filled(page), ["Accepter la semaine (2)"]);
    // Refusing the new week takes its own second step.
    await page.getByRole("button", { name: "Refuser la semaine", exact: true }).click();
    await page.waitForTimeout(450);
    await second.getByRole("button", { name: "Refuser cette semaine", exact: true }).click();
    assert.deepEqual(await page.evaluate(() => window.events), [["decline"]]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test("the week card with its refusal step reads well in dark and light, wide and narrow", { skip: !url, timeout: 90000 }, async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    if (shots) mkdirSync(shots, { recursive: true });
    for (const theme of ["dark", "light"]) for (const width of [1440, 720]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } }), errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await mount(page, theme);
      await page.getByRole("button", { name: "Refuser la semaine", exact: true }).click();
      await page.getByRole("group", { name: "Refuser cette semaine" }).waitFor();
      // Past the step's 400 ms guard and the buttons' transitions: the picture is what the owner sees when they can confirm.
      await page.waitForTimeout(600);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
      if (shots) await page.screenshot({ path: `${shots}/week-refusal-${theme}-${width}.png`, fullPage: true });
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});
