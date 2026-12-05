// The brief of a team in a real browser: what the owner types is shown as understood before anything
// is written, a confirmation writes exactly what was shown, and nothing is taken away on one click.
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
const url = process.env.BONZAI_UI_URL;

test("the sentence box shows what was understood, confirming files it, and a decision is the owner's click", { skip: !url, timeout: 90000 }, async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await page.route("**/*", (r) => (["127.0.0.1", "localhost"].includes(new URL(r.request().url()).hostname) ? r.continue() : r.abort()));
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas);color:var(--bz-fg);font-family:sans-serif}*{box-sizing:border-box}</style></head><body><main id="app"></main></body></html>');
    await page.evaluate(async () => {
      const { createApp, h } = await import("/node_modules/.vite/deps/vue.js");
      const { default: Brief } = await import("/src/components/company/CompanyBrief.vue");
      const { i18n, createI18nPlugin } = await import("/src/i18n/index.js");
      // The real readers, so the page shows what the product would understand.
      const { readCase } = await import("/src/shared/salesDesk.js");
      i18n.setLocale("fr");
      const now = Date.now(), calls = (window.__calls = []);
      const waiting = { type: "action", id: "a1", kind: "plan_followup", recordId: "r1", label: "Atelier Roux · Pompe à chaleur", nextAt: now + 5 * 86400000, rule: { rule: "next_date_within", params: { days: 5, act: true } }, draft: null, reversible: true, external: false };
      const state = { decide: [{ code: "actions_proposed", count: 1, params: { kind: "plan_followup" }, refs: [waiting] }] };
      const methods = {
        brief: () => ({ generatedAt: now, since: now - 86400000, seenAt: null, capped: false, domains: ["team", "sales"], empty: !state.decide.length,
          outcome: { domain: "sales", days: 30, first: false, won: { count: 0, cents: 0, handed: 0, taken: 0 }, waiting: { count: 1, cents: 845000 }, lost: { count: 0 }, complaints: { open: 0, closed: 0 }, blockers: [], delivered: false },
          sections: { arrived: [], done: [], decide: state.decide, unplaced: [], watch: [] } }),
        rules: () => [], autonomy: () => [], corrections: () => [], seen: () => ({}),
        understand: (input) => ({ kind: "proposal", text: input.text, proposal: readCase(input.text, { customers: ["Atelier Roux"], now }) }),
        file: () => ({ ref: { type: "case", id: "r2", label: "Garage Martin · Devis" }, learned: [] }),
        decide: (input) => { state.decide = []; return { id: input.id, result: input.decision === "approve" ? { nextAt: waiting.nextAt } : null }; },
      };
      window.electronAPI = { db: { team: { brief: async (companyId, method, input) => { calls.push({ companyId, method, input }); return structuredClone(methods[method](input)); }, onChanged: () => () => {} },
        companySales: { snapshot: async () => ({ records: [], teams: [] }), onChanged: () => () => {} } } };
      window.__app = createApp({ render: () => h(Brief, { companyId: "sales-team", tasks: [], roles: ["CEO"] }) });
      window.__app.use(createI18nPlugin());
      window.__app.mount("#app");
    });
    const wrote = () => page.evaluate(() => window.__calls.filter((c) => !["brief", "rules", "autonomy", "corrections", "seen", "understand"].includes(c.method)));
    await page.locator(".brief-line__head").first().waitFor();
    // The line agrees with its number and shows it once.
    assert.match((await page.locator(".brief-section--decide .brief-line__head").innerText()).replace(/\s+/g, " "), /^1 action préparée par vos consignes/);

    // A sentence is read back, value by value, before anything is written.
    await page.locator('[data-tour="overview-ask"] input').fill("Garage Martin demande un devis pour trois climatiseurs, 12 000 €");
    await page.getByRole("button", { name: "Dire à l’équipe", exact: true }).click();
    const proposal = page.locator(".brief-proposal");
    await proposal.waitFor();
    const read = await proposal.innerText();
    assert.match(read, /Garage Martin/);
    assert.match(read, /12\s000,00\s€/);
    assert.match(read, /Lu dans votre phrase : « 12 000 € »/, "each value says where it was read");
    assert.deepEqual(await wrote(), [], "understanding writes nothing");
    await proposal.getByRole("button", { name: "Confirmer et enregistrer" }).click();
    await page.locator(".brief-notice").waitFor();
    const filed = (await wrote())[0];
    assert.deepEqual([filed.method, filed.input.confirmed, filed.input.fields.customer, filed.input.fields.amountCents, filed.input.text], ["file", true, "Garage Martin", 1200000, "Garage Martin demande un devis pour trois climatiseurs, 12 000 €"], "what is filed is what was shown, with the owner's words");

    // A decision: dismissing asks twice, approving is one deliberate click.
    await page.locator(".brief-section--decide .brief-line__head").click();
    const dismiss = page.locator(".brief-section--decide").getByRole("button", { name: "Écarter", exact: true });
    await dismiss.click();
    assert.equal((await wrote()).length, 1, "the first click on Dismiss only arms it");
    await page.locator(".brief-section--decide").getByRole("button", { name: "Confirmer", exact: true }).waitFor();
    // An emptied date cannot be approved as if it were the proposed one.
    const date = page.locator('.brief-section--decide input[type="date"]'), approve = page.locator(".brief-section--decide").getByRole("button", { name: "Approuver", exact: true });
    const proposed = await date.inputValue();
    await date.fill("");
    assert.equal(await approve.isDisabled(), true);
    await date.fill(proposed);
    await approve.click();
    await page.waitForFunction(() => window.__calls.some((c) => c.method === "decide"));
    const decided = (await wrote()).find((c) => c.method === "decide");
    assert.deepEqual([decided.input.id, decided.input.decision, decided.input.confirmed], ["a1", "approve", true]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
