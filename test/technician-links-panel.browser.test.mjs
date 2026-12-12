// The owner's panel for technicians' links says what becomes of what a technician sends, and counts it per link.
// A report is checked against its work order when it arrives (shared/fieldReport.js): complete, it is filed with
// nobody reading it. So the panel must not promise that everything waits for the owner's reading, and a link's
// "waiting to be read" is only what was not filed: here three reports received, one of them waiting.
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
const SAID = {
  fr: { sub: "Un lien par technicien ouvre ses interventions sur son téléphone. Un compte rendu complet est classé à son arrivée ; le reste attend votre lecture.", manage: "Gérer les accès", received: /^3 envois reçus, le dernier le /, waiting: "1 envoi en attente de relecture" },
  en: { sub: "One link per technician opens their work orders on their phone. A complete report is filed when it arrives; anything else waits for your reading.", manage: "Manage access", received: /^3 entries received, the last on /, waiting: "1 entry waiting for review" },
};
async function mount(page, deps, locale) {
  await page.evaluate(async ([deps, locale]) => {
    window.__app?.unmount();
    const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${deps}`);
    const { default: Links } = await import("/src/components/company/CompanyTechnicianLinks.vue");
    const { i18n, createI18nPlugin } = await import("/src/i18n/index.js");
    i18n.setLocale(locale);
    const now = Date.now(), day = 86400000;
    // As main lists a link (gmaoTechnicianLinks.listLinks): what it received, and what of it still waits.
    const link = { id: "l1", technician: "A. Martin", createdBy: "Camille Durand", createdAt: now - 3 * day, expiresAt: now + 27 * day, revokedAt: null, revokedBy: null, lastAccessAt: now - 3600000, accessCount: 5,
      refusedCount: 0, refusedAt: null, boundAt: now - 3 * day, otherDeviceCount: 0, otherDeviceAt: null, entries: 3, lastEntryAt: now - 3600000, pending: 1 };
    const api = new Proxy({ technicianLinks: async () => ({ links: [link], technicians: ["A. Martin", "B. Durand"], portal: { publicUrl: "https://atelier.example.invalid" } }) }, { get: (target, key) => target[key] ?? (async () => ({})) });
    window.electronAPI = { db: { gmao: api, companyIntake: { onChanged: () => () => {} } } };
    window.__thrown = [];
    window.__app = createApp({ render: () => h(Links, { companyId: "maintenance" }) });
    window.__app.config.errorHandler = (e) => window.__thrown.push(String(e?.message || e));
    window.__app.use(createI18nPlugin());
    window.__app.mount("#app");
  }, [deps, locale]);
  await page.locator(".tech-sub").waitFor();
}

test("the technicians' panel says a complete report is filed on arrival, and counts only what waits as waiting", { skip: !url, timeout: 180000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(15000);
    await keepLocal(page);
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent(HTML);
    const deps = await servedDepsVersion(url);
    for (const [locale, said] of Object.entries(SAID)) {
      await mount(page, deps, locale);
      assert.equal((await page.locator(".tech-sub").innerText()).trim(), said.sub, locale);
      await page.getByRole("button", { name: said.manage }).click();
      const lines = (await page.locator(".tech-links li small").allInnerTexts()).map((x) => x.trim());
      assert.ok(lines.some((x) => said.received.test(x)), `${locale}: ${lines.join(" | ")}`);
      assert.ok(lines.includes(said.waiting), `${locale}: ${lines.join(" | ")}`);
      for (const theme of ["dark", "light"]) for (const width of [1440, 720, 420]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
        await waitForFonts(page);
        await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
        const wide = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth, ...[...document.querySelectorAll(".tech-head, .tech-sub, .tech-links li")].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.className || el.tagName)]);
        assert.deepEqual([wide[0] <= wide[1], wide.slice(2)], [true, []], `${locale} ${theme} ${width}: ${wide.join(" ")}`);
        if (shots && width !== 420) {
          mkdirSync(shots, { recursive: true });
          await page.waitForTimeout(400); // a theme's colours fade in
          await page.screenshot({ path: `${shots}/technician-links-${locale}-${theme}-${width}.png`, fullPage: true });
        }
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    assert.deepEqual([errors, await page.evaluate(() => window.__thrown)], [[], []]);
  } finally { await browser.close(); }
});
