// Review 34, item 9. A brief the maintenance view could not word threw while it was drawn: the view stayed on
// "Lecture de vos dossiers…" with no reason given, and so did one whose reading failed. The owner is now told the
// brief could not be read, and reading it again shows it.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { servedDepsVersion } from "./helpers/served-deps.mjs";
import { keepLocal } from "./helpers/local-host.mjs";
const url = process.env.BONZAI_UI_URL, shots = process.env.BONZAI_SHOTS_DIR;

test("a maintenance brief that cannot be read says so, and is read again", { skip: !url, timeout: 90000 }, async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await keepLocal(page);
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas);color:var(--bz-text)}</style></head><body><div id="app"></div></body></html>');
    await page.evaluate(async (servedDeps) => {
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: Brief } = await import("/src/components/company/CompanyMaintenanceBrief.vue");
      const { i18n, createI18nPlugin } = await import("/src/i18n/index.js");
      i18n.setLocale("fr");
      const now = Date.now(), sections = { arrived: [], done: [], decide: [], unplaced: [], watch: [] };
      const drift = { type: "drift", id: "wo-9", workOrderId: "wo-9", label: "OI_000100009 · Ascenseur", deadline: now + 2 * 86400000, hoursLeft: 40, planned: null, slot: now + 86400000, timeZone: "America/Martinique" };
      // What the next reading gives: the record where its line should be, a refused reading, then a brief.
      window.__next = "malformed";
      const api = new Proxy({
        brief: async () => {
          if (window.__next === "refused") throw new Error("Team not found.");
          return { generatedAt: now, since: now - 86400000, seenAt: null, empty: window.__next === "empty", sections: { ...sections, watch: window.__next === "malformed" ? [drift] : [] } };
        },
        onChanged: () => () => {},
      }, { get: (target, key) => target[key] ?? (async () => ({})) });
      window.electronAPI = { db: { gmao: api } };
      window.__app = createApp({ render: () => h(Brief, { companyId: "maintenance", roles: ["CEO", "Technician"], createTask: async () => {} }) });
      window.__app.use(createI18nPlugin());
      window.__app.mount("#app");
    }, await servedDepsVersion(url));
    const heading = page.locator(".brief-head h3"), again = page.getByRole("button", { name: "Actualiser", exact: true });
    // The malformed brief: said once, in the heading, with the way to read again left usable.
    await heading.filter({ hasText: "Le point du jour n’a pas pu être lu." }).waitFor();
    assert.equal(await page.getByText("Lecture de vos dossiers…").count(), 0, "the view does not read on for good");
    assert.equal(await page.getByText("Le point du jour n’a pas pu être lu.").count(), 1);
    assert.equal(await again.isEnabled(), true);
    if (shots) {
      mkdirSync(shots, { recursive: true });
      for (const theme of ["dark", "light"]) for (const width of [1440, 720]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
        await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
        await page.screenshot({ path: `${shots}/maintenance-brief-unread-${theme}-${width}.png` });
      }
    }
    // A reading the application refuses: the heading says the brief was not read, the line under it says why.
    await page.evaluate(() => { window.__next = "refused"; });
    await again.click();
    await page.locator(".brief-error").waitFor();
    assert.equal(await heading.textContent(), "Le point du jour n’a pas pu être lu.");
    assert.notEqual((await page.locator(".brief-error").textContent()).trim(), "");
    // Read again, the brief shows and the failure is gone.
    await page.evaluate(() => { window.__next = "empty"; });
    await again.click();
    await heading.filter({ hasText: "Rien à signaler." }).waitFor();
    assert.equal(await page.locator(".brief-error").count(), 0);
    assert.deepEqual(errors, [], "nothing is thrown while the view is drawn");
  } finally { await browser.close(); }
});
