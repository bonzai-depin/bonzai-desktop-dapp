// The brief of a team in a real browser: what the owner types is shown as understood before anything
// is written, a confirmation writes exactly what was shown, and nothing is taken away on one click.
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { keepLocal } from './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
const url = process.env.BONZAI_UI_URL;

test("the sentence box shows what was understood, confirming files it, and a decision is the owner's click", { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await keepLocal(page);
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas);color:var(--bz-fg);font-family:sans-serif}*{box-sizing:border-box}</style></head><body><main id="app"></main></body></html>');
    await page.evaluate(async (servedDeps) => {
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: Brief } = await import("/src/components/company/CompanyBrief.vue");
      const { i18n, createI18nPlugin } = await import("/src/i18n/index.js");
      // The real readers, so the page shows what the product would understand.
      const { readCase } = await import("/src/shared/salesDesk.js");
      i18n.setLocale("fr");
      const now = Date.now(), calls = (window.__calls = []);
      const waiting = { type: "action", id: "a1", kind: "plan_followup", recordId: "r1", label: "Atelier Roux · Pompe à chaleur", nextAt: now + 5 * 86400000, setAside: now - 6 * 86400000, rule: { rule: "next_date_within", params: { days: 5, act: true } }, draft: null, reversible: true, external: false };
      const state = { decide: [{ code: "actions_proposed", count: 1, params: { kind: "plan_followup" }, refs: [waiting] }] };
      const methods = {
        brief: () => ({ generatedAt: now, since: now - 86400000, seenAt: null, capped: false, domains: ["team", "sales"], empty: !state.decide.length,
          outcome: { domain: "sales", days: 30, first: false, won: { count: 0, cents: 0, handed: 0, taken: 0 }, waiting: { count: 1, cents: 845000 }, lost: { count: 0 }, complaints: { open: 0, closed: 0 }, blockers: [], delivered: false },
          sections: { arrived: [], done: [], decide: state.decide, unplaced: [], watch: [] } }),
        rules: () => [], autonomy: () => [], corrections: () => [], seen: () => ({}),
        understand: (input) => ({ kind: "proposal", text: input.text, proposal: readCase(input.text, { customers: ["Atelier Roux"], now }) }),
        file: () => ({ ref: { type: "case", id: "r2", label: "Garage Martin · Devis" }, learned: [] }),
        // The proposal stays listed after a decision here, so the page can be decided twice and both calls read.
        decide: (input) => ({ id: input.id, result: input.decision === "approve" ? { nextAt: waiting.nextAt } : null }),
      };
      window.electronAPI = { db: { team: { brief: async (companyId, method, input) => { calls.push({ companyId, method, input }); return structuredClone(methods[method](input)); }, onChanged: () => () => {} },
        companySales: { snapshot: async () => ({ records: [], teams: [] }), onChanged: () => () => {} } } };
      window.__app = createApp({ render: () => h(Brief, { companyId: "sales-team", tasks: [], roles: ["CEO"] }) });
      window.__app.use(createI18nPlugin());
      window.__app.mount("#app");
    }, await servedDepsVersion(url));
    const wrote = () => page.evaluate(() => window.__calls.filter((c) => !["brief", "rules", "autonomy", "corrections", "seen", "understand", "workFound"].includes(c.method)));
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

    // A decision is the approval card's, as for any waiting action: what it does in one sentence, Allow once, and Deny
    // only with the owner's reason, which goes to main with the decision.
    await page.locator(".brief-section--decide .brief-line__head").click();
    const card = page.locator(".brief-section--decide .approval-card");
    await card.waitFor();
    assert.match(await card.locator(".approval-card__effect").innerText(), /^Fixe le prochain suivi de Atelier Roux · Pompe à chaleur au .+\.$/);
    const deny = card.getByRole("button", { name: "Refuser", exact: true }), allow = card.getByRole("button", { name: "Autoriser une fois", exact: true });
    // A proposal asked again says when the owner set it aside.
    await page.locator(".brief-section--decide").getByText(/^Écartée le .+, proposée de nouveau$/).waitFor();
    // Every decision is taken under a name: until one is given, neither button acts.
    assert.deepEqual([await deny.isDisabled(), await allow.isDisabled()], [true, true], "a decision waits for the owner's name");
    await card.getByLabel("Votre nom, pour le journal").fill("Camille");
    await deny.click();
    const reason = card.getByLabel("Votre raison, lue par l’équipe"), confirm = card.getByRole("button", { name: "Confirmer le refus", exact: true });
    await reason.waitFor();
    assert.equal(await confirm.isDisabled(), true, "no denial without a reason");
    assert.equal((await wrote()).some((c) => c.method === "decide"), false, "opening Deny records nothing");
    await card.getByRole("button", { name: "Annuler", exact: true }).click();
    assert.equal(await reason.count(), 0, "Cancel closes the reason");
    // An emptied date cannot be allowed as if it were the proposed one: the card says why Allow is off.
    const date = card.locator('input[type="date"]');
    const proposed = await date.inputValue();
    await date.fill("");
    assert.equal(await allow.isDisabled(), true);
    await card.getByText("Choisissez d’abord un jour à venir.").waitFor();
    await date.fill(proposed);
    await allow.click();
    await page.waitForFunction(() => window.__calls.some((c) => c.method === "decide"));
    const decided = (await wrote()).find((c) => c.method === "decide");
    assert.deepEqual([decided.input.id, decided.input.decision, decided.input.confirmed, decided.input.decidedBy, decided.input.reason], ["a1", "approve", true, "Camille", undefined]);
    if (process.env.BONZAI_SHOTS) await card.screenshot({ path: `${process.env.BONZAI_SHOTS}/brief-proposal-card.png` });
    // Denied, the reason typed goes with the decision.
    await page.waitForFunction(() => !document.querySelector(".brief-section--decide .approval-card button[disabled]"));
    await deny.click();
    await reason.fill("Le client rappelle lui-même lundi.");
    await confirm.click();
    await page.waitForFunction(() => window.__calls.filter((c) => c.method === "decide").length === 2);
    const denied = (await wrote()).filter((c) => c.method === "decide")[1];
    assert.deepEqual([denied.input.decision, denied.input.reason, denied.input.decidedBy], ["dismiss", "Le client rappelle lui-même lundi.", "Camille"]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// A purchasing team keeps records and reads no sentence about them: its brief must still open on
// what it exists for (parts received when promised, paid for what was ordered and received), with
// what stands in the way one click from the requests concerned, in the owner's language.
test("a purchasing team's brief leads with its outcome, and each blocker opens on its requests", { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await keepLocal(page);
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas);color:var(--bz-text)}</style></head><body><div id="app"></div></body></html>');
    await page.evaluate(async (servedDeps) => {
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: Brief } = await import("/src/components/company/CompanyBrief.vue");
      const { i18n, createI18nPlugin } = await import("/src/i18n/index.js");
      // The real computation over records shaped as the purchasing repository keeps them.
      const { purchasingStanding } = await import("/src/shared/tradeOutcomes.js");
      i18n.setLocale("fr");
      window.__i18n = i18n;
      const now = Date.now(), DAY = 86400000, opened = (window.__opened = []);
      const one = (id, title, over = {}) => ({ id, title, status: "received", selectedQuoteId: `q${id}`, createdAt: now - 9 * DAY, ...over });
      const order = (id, promisedAt) => ({ id: `o${id}`, requestId: id, number: `PO-2026-0000${id}`, totalCents: 48000, promisedAt, approvals: [{ decision: "approved", approverName: "Mme Hoarau" }] });
      const snap = {
        requests: [one("1", "Compresseur scroll"), one("2", "Vanne quatre voies"), one("3", "Carte de régulation", { status: "ordered" })],
        quotes: ["1", "2", "3"].map((id) => ({ id: `q${id}`, evidenceReference: "devis.pdf" })),
        orders: [order("1", now - 2 * DAY), order("2", now - 6 * DAY), order("3", now - DAY)],
        receipts: [{ orderId: "o1", receivedAt: now - 3 * DAY }, { orderId: "o2", receivedAt: now - 4 * DAY }],
        invoices: [{ id: "i1", orderId: "o1", totalCents: 48000, status: "paid" }, { id: "i2", orderId: "o2", totalCents: 48000, status: "matched" }],
        payments: [{ invoiceId: "i1", providerReference: "VIR-2211" }],
      };
      const { outcome, lines } = purchasingStanding(snap, now, now - DAY);
      const methods = { brief: () => ({ generatedAt: now, since: now - DAY, seenAt: null, capped: false, domains: ["team"], empty: false, outcome, sections: { arrived: [], done: [], unplaced: [], ...lines } }), rules: () => [], autonomy: () => [], corrections: () => [], seen: () => ({}) };
      window.electronAPI = { db: { team: { brief: async (companyId, method, input) => structuredClone(methods[method](input)), onChanged: () => () => {} } } };
      window.__app = createApp({ render: () => h(Brief, { companyId: "buying", tasks: [], roles: ["CEO"], onOpenView: (view) => opened.push(view), onOpenRecord: (record) => opened.push(record) }) });
      window.__app.use(createI18nPlugin());
      window.__app.mount("#app");
    }, await servedDepsVersion(url));
    const head = page.locator(".brief-head, header").first();
    await page.getByText("2 commandes reçues en entier en 30 jours.").waitFor();
    // The standing is read at a glance: each figure is a count of the outcome under its own label, and
    // the orders received are split by the day promised at ordering.
    const figure = async (label) => { const b = head.locator(".brief-figure").filter({ hasText: label }).locator("dd b"); await assert.doesNotReject(page.waitForFunction((el) => /^\d+$/.test(el.textContent), await b.elementHandle())); await page.waitForTimeout(700); return b.innerText(); };
    assert.equal(await figure("commandes reçues en entier"), "2");
    assert.equal(await figure("payée, avec la référence du paiement"), "1");
    assert.equal(await figure("commande en attente de livraison"), "1");
    const parts = (await head.locator(".brief-track__legend").innerText()).replace(/\s+/g, " ");
    assert.match(parts, /1 reçue à la date promise/, "on time is counted against the day promised at ordering");
    assert.match(parts, /1 reçue après la date promise/);
    // What stands in the way is named first, and opens on the request it counts.
    const blockers = page.locator(".brief-blockers");
    assert.match((await blockers.innerText()).replace(/\s+/g, " "), /1 facture fournisseur rapprochée, à payer depuis votre banque.*1 commande non reçue en entier à la date promise/);
    await blockers.getByRole("button", { name: /commande non reçue/ }).click();
    await page.getByRole("button", { name: /PO-2026-00003 · Carte de régulation/ }).click();
    const [openedRecord] = await page.evaluate(() => window.__opened);
    assert.equal(openedRecord.kind, "purchaseRequest", "a request under a blocker opens that request, not the list it is in");
    assert.ok(openedRecord.id);
    // Measured by: the outcome's own measures under the figures. A job with no selling price is said as not checked, and each measure opens the records it counts.
    const measures = page.locator(".brief-measures");
    assert.match((await measures.innerText()).replace(/\s+/g, " "), /Mesuré par.*Facturé 960,00 € pour 960,00 € au devis, sur 2 commandes.*2 sur 2 factures rapprochées à la première lecture.*2 sans prix de vente ou aux coûts incomplets : marge non vérifiée/);
    await measures.getByRole("button", { name: /marge non vérifiée/ }).click();
    await measures.getByRole("button", { name: /Compresseur scroll/ }).click();
    assert.equal((await page.evaluate(() => window.__opened)).at(-1).kind, "purchaseRequest");
    // Kept for a person to look at, when asked: the brief at a desktop and at a constrained width.
    if (process.env.BONZAI_SHOTS) for (const width of [1280, 800]) { await page.setViewportSize({ width, height: 900 }); await page.screenshot({ path: `${process.env.BONZAI_SHOTS}/purchasing-brief-${width}.png`, fullPage: true }); }
    // The same brief in a language that puts the count last.
    await page.evaluate(() => window.__i18n.setLocale("ru"));
    await page.getByText("За 30 дней получено полностью заказов: 2.").waitFor();
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// Taking something away is never one click, nor a double click: removing an instruction, forgetting a
// correction and undoing an action each open a second step that names the act. Replacing an instruction
// says which one it replaces and what it had prepared.
test("removing, forgetting and undoing take a second step that names the act, a replaced instruction is named, and keeping one is a click under the owner’s name", { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await keepLocal(page);
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas);color:var(--bz-fg);font-family:sans-serif}*{box-sizing:border-box}</style></head><body><main id="app"></main></body></html>');
    await page.evaluate(async (servedDeps) => {
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: Brief } = await import("/src/components/company/CompanyBrief.vue");
      const { i18n, createI18nPlugin } = await import("/src/i18n/index.js");
      i18n.setLocale("fr");
      try { localStorage.setItem("bz.owner.name", "Camille"); } catch { /* none */ }
      const now = Date.now(), calls = (window.__calls = []);
      const sentence = "Toujours préparer la relance d’un devis sans réponse sous 7 jours";
      const state = {
        rules: [{ id: "rule1", rule: "followup_within", domain: "sales", params: { days: 7, act: true }, sentence }],
        corrections: [{ domain: "sales", field: "customer", heard: "Dupon", meant: "Dupont" }],
        done: [{ code: "actions_carried_out", count: 1, params: { kind: "plan_followup" }, refs: [{ type: "action", id: "d1", kind: "plan_followup", recordId: "r1", label: "Atelier Roux · Pompe à chaleur", nextAt: now + 5 * 86400000, decision: "auto", reversible: true, external: false }] }],
      };
      const proposed = { code: "actions_proposed", count: 2, params: { kind: "followup" }, refs: [] };
      const methods = {
        brief: () => ({ generatedAt: now, since: now - 86400000, seenAt: null, capped: false, domains: ["team", "sales"], empty: false,
          outcome: { domain: "sales", days: 30, first: false, won: { count: 0, cents: 0, handed: 0, taken: 0 }, waiting: { count: 0, cents: 0 }, lost: { count: 0 }, complaints: { open: 0, closed: 0 }, blockers: [], delivered: false },
          sections: { arrived: [], done: state.done, decide: [proposed], unplaced: [], watch: [] } }),
        rules: () => state.rules, autonomy: () => [], corrections: () => state.corrections, seen: () => ({}),
        understand: (input) => ({ kind: "rule", text: input.text, rule: { rule: "followup_within", domain: "sales", params: { days: 14, act: false } } }),
        removeRule: () => { state.rules = []; return []; },
        saveRule: (input) => { state.rules = [{ id: "rule2", rule: input.rule, domain: "sales", params: input.params, sentence: input.sentence }]; return state.rules; },
        forget: () => { state.corrections = []; return []; },
        undo: () => { state.done = []; return { id: "d1" }; },
      };
      window.electronAPI = { db: { team: { brief: async (companyId, method, input) => { calls.push({ companyId, method, input }); return structuredClone(methods[method](input)); }, onChanged: () => () => {} },
        companySales: { snapshot: async () => ({ records: [], teams: [] }), onChanged: () => () => {} } } };
      window.__app = createApp({ render: () => h(Brief, { companyId: "sales-team", tasks: [], roles: ["CEO"] }) });
      window.__app.use(createI18nPlugin());
      window.__app.mount("#app");
    }, await servedDepsVersion(url));
    const wrote = () => page.evaluate(() => window.__calls.filter((c) => !["brief", "rules", "autonomy", "corrections", "seen", "understand", "workFound"].includes(c.method)).map((c) => c.method));
    const standing = page.locator('[data-tour="overview-standing"]');
    await standing.waitFor();

    // A new instruction of the same kind says what it replaces, and that the proposals the old one prepared go with it.
    await page.locator('[data-tour="overview-ask"] input').fill("Toujours préparer la relance d’un devis sans réponse sous 14 jours");
    await page.getByRole("button", { name: "Dire à l’équipe", exact: true }).click();
    const rule = page.locator(".brief-rule");
    await rule.getByText(`Remplace : « ${"Toujours préparer la relance d’un devis sans réponse sous 7 jours"} »`).waitFor();
    await rule.getByText("Les 2 propositions qu’elle a préparées sont retirées.").waitFor();
    await rule.getByRole("button", { name: "Remplacer la consigne", exact: true }).waitFor();
    await rule.getByRole("button", { name: "Annuler", exact: true }).click();

    // Removing an instruction: the second step names it, and a click in its first 400 ms is not heard.
    await standing.getByRole("button", { name: "Retirer", exact: true }).click();
    const remove = standing.getByRole("button", { name: "Retirer cette consigne", exact: true });
    await remove.click({ force: true });
    assert.deepEqual(await wrote(), [], "the first click and a click right after it take nothing away");
    if (process.env.BONZAI_SHOTS) await standing.screenshot({ path: `${process.env.BONZAI_SHOTS}/brief-second-step.png` });
    await page.waitForTimeout(450);
    await remove.click();
    await page.waitForFunction(() => window.__calls.some((c) => c.method === "removeRule"));
    assert.deepEqual((await page.evaluate(() => window.__calls.find((c) => c.method === "removeRule").input)), { id: "rule1", confirmed: true });

    // Forgetting a correction.
    await standing.getByRole("button", { name: "Oublier", exact: true }).click();
    assert.deepEqual(await wrote(), ["removeRule"]);
    await page.waitForTimeout(450);
    await standing.getByRole("button", { name: "Oublier cette correction", exact: true }).click();
    await page.waitForFunction(() => window.__calls.some((c) => c.method === "forget"));

    // Undoing what went alone.
    await page.locator(".brief-section--done .brief-line__head").click();
    const done = page.locator(".brief-section--done");
    await done.getByRole("button", { name: "Annuler", exact: true }).click();
    assert.deepEqual(await wrote(), ["removeRule", "forget"]);
    await page.waitForTimeout(450);
    await done.getByRole("button", { name: "Annuler cette action", exact: true }).click();
    await page.waitForFunction(() => window.__calls.some((c) => c.method === "undo"));
    assert.deepEqual((await page.evaluate(() => window.__calls.find((c) => c.method === "undo").input)), { id: "d1", confirmed: true, decidedBy: "Camille" });

    // Keeping an instruction is one click on what was read back, under the owner's name.
    const typed = "Toujours préparer la relance d’un devis sans réponse sous 14 jours";
    await page.locator('[data-tour="overview-ask"] input').fill(typed);
    await page.getByRole("button", { name: "Dire à l’équipe", exact: true }).click();
    await page.locator(".brief-rule").getByRole("button", { name: "Garder cette consigne", exact: true }).click();
    await page.waitForFunction(() => window.__calls.some((c) => c.method === "saveRule"));
    assert.deepEqual((await page.evaluate(() => window.__calls.find((c) => c.method === "saveRule").input)), { rule: "followup_within", params: { days: 14, act: false }, sentence: typed, approvedBy: "Camille", confirmed: true });
    await page.getByText("Consigne enregistrée. Elle s’applique dès maintenant.").waitFor();
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// Before its first case a sales brief says what to bring, but a decision that already waits for the owner
// is said first: the first-day words never hide it.
test("a first-day brief leads with a decision that already waits", { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await keepLocal(page);
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"></head><body><main id="app"></main></body></html>');
    await page.evaluate(async (servedDeps) => {
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: Brief } = await import("/src/components/company/CompanyBrief.vue");
      const { i18n, createI18nPlugin } = await import("/src/i18n/index.js");
      i18n.setLocale("fr");
      const now = Date.now(), approval = { code: "approvals_waiting", count: 1, params: {}, refs: [{ type: "approval", id: "p1", label: "billing.chorusAction", role: "CEO", action: { type: "billing.chorusAction", recordId: "invoice-42", input: { operation: "submit" } } }] };
      const methods = {
        brief: () => ({ generatedAt: now, since: now - 86400000, seenAt: null, capped: false, domains: ["team", "sales"], empty: false,
          outcome: { domain: "sales", days: 30, first: true, won: { count: 0, cents: 0, handed: 0, taken: 0 }, waiting: { count: 0, cents: 0 }, lost: { count: 0 }, complaints: { open: 0, closed: 0 }, blockers: [], delivered: false },
          sections: { arrived: [], done: [], decide: [approval], unplaced: [], watch: [] } }),
        rules: () => [], autonomy: () => [], corrections: () => [], seen: () => ({}),
      };
      window.electronAPI = { db: { team: { brief: async (companyId, method, input) => structuredClone(methods[method](input)), onChanged: () => () => {} },
        companySales: { snapshot: async () => ({ records: [], teams: [] }), onChanged: () => () => {} } } };
      const app = createApp({ render: () => h(Brief, { companyId: "sales-team", tasks: [], roles: ["CEO"] }) });
      app.use(createI18nPlugin());
      app.mount("#app");
    }, await servedDepsVersion(url));
    await page.locator(".brief-head h3").getByText("1 décision vous attend.", { exact: true }).waitFor();
    assert.match(await page.locator(".brief-standing").innerText(), /^Aucun dossier client n’est encore suivi ici\./);
    // A waiting agent action reads as what it wants to do, in the owner's language, never as its kind in code.
    await page.locator(".brief-line__head").filter({ hasText: "attend" }).first().click();
    const asked = page.locator(".brief-ref strong").filter({ hasText: "demande votre accord" });
    assert.match(await asked.innerText(), /demande votre accord : Déposer la facture dans Chorus$/);
    assert.equal(await page.getByText("billing.chorusAction").count(), 0);
    await page.evaluate(async () => (await import("/src/i18n/index.js")).i18n.setLocale("ja"));
    await page.locator(".brief-ref strong").filter({ hasText: "Chorusに請求書を提出" }).waitFor();
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// A decision read without its customer is never given one by guesswork: the owner chooses whose it
// is among the customers with an offer open, and only then says what was decided.
test("a decision read without its customer asks for which customer before anything else", { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await keepLocal(page);
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas)}</style></head><body><div id="app"></div></body></html>');
    await page.evaluate(async (servedDeps) => {
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: Brief } = await import("/src/components/company/CompanyBrief.vue");
      const { i18n, createI18nPlugin } = await import("/src/i18n/index.js");
      i18n.setLocale("fr");
      const now = Date.now(), calls = (window.__calls = []);
      const methods = {
        brief: () => ({ generatedAt: now, since: now - 86400000, seenAt: null, capped: false, domains: ["team", "sales"], empty: true,
          outcome: { domain: "sales", days: 30, first: false, won: { count: 0, cents: 0, handed: 0, taken: 0 }, waiting: { count: 2, cents: 2400000 }, lost: { count: 0 }, complaints: { open: 0, closed: 0 }, blockers: [], delivered: false },
          sections: { arrived: [], done: [], decide: [], unplaced: [], watch: [] } }),
        rules: () => [], autonomy: () => [], corrections: () => [], seen: () => ({}),
        understand: (input) => (input.decided ? { kind: "nothing", text: input.text, reason: "no_case", params: { customer: input.decided.customer, stage: input.decided.stage } }
          : { kind: "ask", text: input.text, ask: { domain: "sales", customer: "", quote: "a signé le devis", stated: "who", choices: ["Atelier Roux", "Garage Martin"] } }),
      };
      window.electronAPI = { db: { team: { brief: async (companyId, method, input) => { calls.push({ companyId, method, input }); return structuredClone(methods[method](input)); }, onChanged: () => () => {} },
        companySales: { snapshot: async () => ({ records: [], teams: [] }), onChanged: () => () => {} } } };
      window.__app = createApp({ render: () => h(Brief, { companyId: "sales-team", tasks: [], roles: ["CEO"] }) });
      window.__app.use(createI18nPlugin());
      window.__app.mount("#app");
    }, await servedDepsVersion(url));
    await page.locator('[data-tour="overview-ask"] input').fill("Vu avec le voisin : il a signé le devis");
    await page.getByRole("button", { name: "Dire à l’équipe", exact: true }).click();
    const ask = page.locator(".brief-decision");
    await ask.getByText("Pour quel client ?", { exact: true }).waitFor();
    const accepted = ask.getByRole("button", { name: "Accepté", exact: true });
    assert.equal(await accepted.isDisabled(), true, "no decision is said before its customer is chosen");
    await ask.getByLabel("Client").selectOption("Garage Martin");
    await accepted.click();
    await page.waitForFunction(() => window.__calls.some((c) => c.method === "understand" && c.input.decided));
    const decided = await page.evaluate(() => window.__calls.find((c) => c.method === "understand" && c.input.decided).input.decided);
    assert.deepEqual(decided, { customer: "Garage Martin", stage: "accepted" });
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// A customer the team already follows is followed up on its own case: a follow-up day is a change of
// that case, filed on the owner's click, and with no model to read the words the team never opens a
// second case for that customer unless the owner says it is a new request.
test("a follow-up of a customer with an open case is a day on that case, and without a model a second case waits for the owner's word", { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await keepLocal(page);
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas)}</style></head><body><div id="app"></div></body></html>');
    await page.evaluate(async (servedDeps) => {
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: Brief } = await import("/src/components/company/CompanyBrief.vue");
      const { i18n, createI18nPlugin } = await import("/src/i18n/index.js");
      const { takeSentence } = await import("/src/shared/teamSentence.js");
      const { readSentence } = await import("/src/shared/salesDesk.js");
      i18n.setLocale("fr");
      const now = Date.now(), calls = (window.__calls = []);
      const records = [{ id: "case-1", type: "opportunity", stage: "proposal", customer: "Garage Martin", title: "Climatisation", amountCents: 1200000, updatedAt: now - 86400000, createdAt: now - 5 * 86400000 }];
      const trade = { read: (words, options) => readSentence(words, { ...options, records, clients: [], customers: ["Garage Martin"], corrections: [], now }) };
      // What the loaded model gave for the follow-up; the other sentence is read as if no model were loaded.
      const R = (o) => ({ kind: "case_change", customer: null, decisions: [], case_type: null, offer_sent: null, proofs: [], amount: null, follow_up: null, question: null, instruction: null, order: null, ...o });
      const modelSaid = { "Relancer Garage Martin vendredi": R({ customer: "Garage Martin", follow_up: { span: "vendredi" } }) };
      const methods = {
        brief: () => ({ generatedAt: now, since: now - 86400000, seenAt: null, capped: false, domains: ["team", "sales"], empty: false,
          outcome: { domain: "sales", days: 30, first: false, won: { count: 0, cents: 0, handed: 0, taken: 0 }, waiting: { count: 1, cents: 1200000 }, lost: { count: 0 }, complaints: { open: 0, closed: 0 }, blockers: [], delivered: false },
          sections: { arrived: [], done: [], decide: [], unplaced: [], watch: [] } }),
        rules: () => [], autonomy: () => [], corrections: () => [], seen: () => ({}),
        understand: (input) => takeSentence(input.text, { reading: input.reading || modelSaid[input.text] || null, as: input.as, decided: input.decided, now, domains: ["team", "sales"], trade }),
        file: () => ({ ref: { type: "case", id: "case-1", label: "Garage Martin · Climatisation" }, learned: [] }),
      };
      window.electronAPI = { db: { team: { brief: async (companyId, method, input) => { calls.push({ companyId, method, input }); return structuredClone(methods[method](input)); }, onChanged: () => () => {} },
        companySales: { snapshot: async () => ({ records, teams: [] }), onChanged: () => () => {} } } };
      window.__app = createApp({ render: () => h(Brief, { companyId: "sales-team", tasks: [], roles: ["CEO"] }) });
      window.__app.use(createI18nPlugin());
      window.__app.mount("#app");
    }, await servedDepsVersion(url));
    const ask = page.locator('[data-tour="overview-ask"] input');
    await ask.fill("Relancer Garage Martin vendredi");
    await page.getByRole("button", { name: "Dire à l’équipe", exact: true }).click();
    const proposal = page.locator(".brief-proposal");
    await proposal.waitFor();
    const rows = await proposal.locator(".brief-proposal__row dt").allInnerTexts();
    assert.deepEqual(rows, ["Dossier client", "Prochain suivi"], "a follow-up changes the day of the open case, nothing else");
    assert.match(await proposal.locator(".brief-proposal__row").nth(1).innerText(), /vendredi/);
    await proposal.getByRole("button", { name: "Confirmer et enregistrer", exact: true }).click();
    await page.getByText("Prochain suivi enregistré. L’équipe prépare la relance ce jour-là ; l’envoyer reste votre décision.").waitFor();
    const filed = await page.evaluate(() => window.__calls.find((c) => c.method === "file").input);
    assert.deepEqual([Object.keys(filed.fields).sort(), filed.fields.recordId, new Date(filed.fields.nextAt).getDay()], [["nextAt", "recordId"], "case-1", 5]);

    await ask.fill("Garage Martin a rappelé pour une autre pompe");
    await page.getByRole("button", { name: "Dire à l’équipe", exact: true }).click();
    const choose = page.locator(".brief-choose");
    await choose.waitFor();
    assert.equal(await page.locator(".brief-proposal").count(), 0, "no second case is proposed for a customer with an open one");
    await choose.getByRole("button", { name: "C’est une nouvelle demande de Garage Martin", exact: true }).click();
    await page.locator(".brief-proposal").waitFor();
    assert.equal(await page.evaluate(() => window.__calls.filter((c) => c.method === "understand").pop().input.as), "record");
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// An order is refused before anything is filed or handed over. Where one signal alone read it (the
// model, or the verbs), the owner may say the words state a fact; where both did, there is no way around.
test("a refusal read on one signal offers to take the words as a statement, and one read on both offers nothing", { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await keepLocal(page);
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas)}</style></head><body><div id="app"></div></body></html>');
    await page.evaluate(async (servedDeps) => {
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: Brief } = await import("/src/components/company/CompanyBrief.vue");
      const { i18n, createI18nPlugin } = await import("/src/i18n/index.js");
      const { takeSentence } = await import("/src/shared/teamSentence.js");
      i18n.setLocale("fr");
      const now = Date.now(), calls = (window.__calls = []);
      // What a loaded model gave: an order the verbs miss (a turn of phrase they do not know), and an order both read.
      const modelSaid = { "Dupont a signé, fais-le parvenir à Martin": { kind: "order", order: { act: "send", span: "fais-le parvenir" } }, "Paie Durand": { kind: "order", order: { act: "pay", span: "Paie" } } };
      const methods = {
        brief: () => ({ generatedAt: now, since: now - 86400000, seenAt: null, capped: false, domains: ["team"], empty: false, sections: { arrived: [], done: [], decide: [], unplaced: [], watch: [] } }),
        rules: () => [], autonomy: () => [], corrections: () => [], seen: () => ({}),
        understand: (input) => takeSentence(input.text, { reading: input.reading || modelSaid[input.text] || null, as: input.as, now, domains: ["team"] }),
      };
      window.electronAPI = { db: { team: { brief: async (companyId, method, input) => { calls.push({ companyId, method, input }); return structuredClone(methods[method](input)); }, onChanged: () => () => {} } } };
      window.__app = createApp({ render: () => h(Brief, { companyId: "team", tasks: [], roles: ["CEO"], createTask: async () => {} }) });
      window.__app.use(createI18nPlugin());
      window.__app.mount("#app");
    }, await servedDepsVersion(url));
    const ask = page.locator('[data-tour="overview-ask"] input'), say = page.getByRole("button", { name: "Dire à l’équipe", exact: true });
    const statement = page.getByRole("button", { name: "C’est un constat, pas un ordre", exact: true });
    await ask.fill("Dupont a signé, fais-le parvenir à Martin");
    await say.click();
    await page.getByText("L’équipe n’envoie rien hors de l’application.").waitFor();
    await statement.click();
    await page.waitForFunction(() => window.__calls.some((c) => c.method === "understand" && c.input.as === "statement"));
    // A statement is kept as said: it never becomes a task, and it no longer reads as a refused order.
    await page.locator(".brief-nothing").getByText("Cette phrase n’a rien changé.", { exact: true }).waitFor();
    assert.equal(await page.getByText("L’équipe n’envoie rien hors de l’application.").count(), 0, "taken as a statement, the words are read as such");
    assert.equal(await page.locator(".brief-command, .brief-choose").count(), 0, "a statement is not turned into a task");
    await page.getByRole("button", { name: "Annuler", exact: true }).click().catch(() => {});

    await ask.fill("Paie Durand");
    await say.click();
    await page.getByText("L’équipe ne paie rien : aucun paiement ne part de l’application.").waitFor();
    assert.equal(await statement.count(), 0, "both signals named the order: no way around");
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// The model's reading has three states said apart. A reading that failed is tried again: the fixed
// patterns never take its place and nothing of it is kept. A late answer never speaks for a sentence
// the owner has since typed, and dealing with the shown sentence never empties a newer one.
test("a failed reading is tried again and never replaced by the patterns, and a late answer never speaks for a newer sentence", { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await keepLocal(page);
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas)}</style></head><body><div id="app"></div></body></html>');
    await page.evaluate(async (servedDeps) => {
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: Brief } = await import("/src/components/company/CompanyBrief.vue");
      const { i18n, createI18nPlugin } = await import("/src/i18n/index.js");
      const { takeSentence } = await import("/src/shared/teamSentence.js");
      const { readSentence } = await import("/src/shared/salesDesk.js");
      i18n.setLocale("fr");
      const now = Date.now(), calls = (window.__calls = []), pending = (window.__pending = []), cancelled = (window.__cancelled = []);
      const records = [{ id: "case-1", type: "opportunity", stage: "proposal", customer: "Garage Martin", title: "Climatisation", amountCents: 1200000, updatedAt: now - 86400000, createdAt: now - 5 * 86400000 }];
      const trade = { read: (words, options) => readSentence(words, { ...options, records, clients: [], customers: ["Garage Martin"], corrections: [], now }) };
      const methods = {
        brief: () => ({ generatedAt: now, since: now - 86400000, seenAt: null, capped: false, domains: ["team", "sales"], empty: false,
          outcome: { domain: "sales", days: 30, first: false, won: { count: 0, cents: 0, handed: 0, taken: 0 }, waiting: { count: 1, cents: 1200000 }, lost: { count: 0 }, complaints: { open: 0, closed: 0 }, blockers: [], delivered: false },
          sections: { arrived: [], done: [], decide: [], unplaced: [], watch: [] } }),
        rules: () => [], autonomy: () => [], corrections: () => [], seen: () => ({}),
        understand: (input) => takeSentence(input.text, { reading: input.reading, as: input.as, decided: input.decided, now, domains: ["team", "sales"], trade }),
        file: () => ({ ref: { type: "case", id: "case-2", label: "Dupont" }, learned: [] }),
      };
      // The model answers when the test says so; a cancelled request ends at once, as in the main process.
      window.electronAPI = {
        chat: (prompt, opts) => new Promise((resolve, reject) => pending.push({ prompt, opts, resolve, reject })),
        cancelChat: async (id) => { cancelled.push(id); pending.find((p) => p.opts.cancelId === id)?.reject(new Error("Reading cancelled")); return true; },
        db: { team: { brief: async (companyId, method, input) => { calls.push({ companyId, method, input }); return structuredClone(methods[method](input)); }, onChanged: () => () => {} },
          companySales: { snapshot: async () => ({ records, teams: [] }), onChanged: () => () => {} } },
      };
      window.__app = createApp({ render: () => h(Brief, { companyId: "sales-team", tasks: [], roles: ["CEO"] }) });
      window.__app.use(createI18nPlugin());
      window.__app.mount("#app");
    }, await servedDepsVersion(url));
    const READING = JSON.stringify({ kind: "new_case", customer: "Dupont", decisions: [], case_type: "opportunity", offer_sent: null, proofs: [], amount: null, follow_up: null, question: null, instruction: null, order: null });
    const ask = page.locator('[data-tour="overview-ask"] input'), say = page.getByRole("button", { name: "Dire à l’équipe", exact: true });
    const understood = () => page.evaluate(() => window.__calls.filter((c) => c.method === "understand").length);
    const answer = (n, how) => page.evaluate(([n, how]) => { const p = window.__pending[n]; if (how.error) p.reject(new Error(how.error)); else p.resolve(how.value); }, [n, how]);
    const asked = (n) => page.waitForFunction((n) => window.__pending.length >= n, n);

    // A late answer: the owner typed another sentence while the first was being read.
    await ask.fill("Martin demande un devis pour une pompe");
    await say.click();
    await asked(1);
    assert.equal((await page.evaluate(() => window.__pending[0].opts)).team, "sales-team", "the reading names its team, for the main process to hold it to the team's rule");
    await page.locator(".brief-reading").getByRole("button", { name: "Annuler", exact: true }).waitFor();
    await ask.fill("Dupont demande un devis pour une pompe");
    await answer(0, { value: JSON.stringify({ kind: "new_case", customer: "Martin", case_type: "opportunity" }) });
    await page.waitForTimeout(300);
    assert.equal(await understood(), 0, "the answer for the replaced sentence is dropped");
    assert.equal(await page.locator(".brief-proposal").count(), 0);
    assert.equal(await ask.inputValue(), "Dupont demande un devis pour une pompe");

    // A failure is said as one; the patterns do not take over.
    await say.click();
    await asked(2);
    await answer(1, { error: "Error invoking remote method 'model-chat': Error: llama-server /v1/chat/completions 503: queue full" });
    await page.getByText("La lecture n’a pas abouti ; rien n’a été retenu de cette phrase.").waitFor();
    assert.equal(await understood(), 0, "nothing is read by the patterns in place of the failed reading");
    assert.equal(await page.locator(".brief-proposal").count(), 0);
    await page.getByRole("button", { name: "Réessayer", exact: true }).click();
    await asked(3);
    await answer(2, { value: { text: READING, where: { provider: "OpenRouter", pipeline: "chat", sent: "sentence" } } });
    await page.locator(".brief-proposal").waitFor();
    await page.getByText("Lu par OpenRouter : votre phrase y a été envoyée.").waitFor();

    // Dealing with the shown sentence keeps a newer one the owner typed meanwhile.
    await ask.fill("Garage Martin a rappelé");
    await page.locator(".brief-proposal").getByRole("button", { name: "Confirmer et enregistrer", exact: true }).click();
    await page.getByText("Dossier enregistré.").waitFor();
    assert.equal(await ask.inputValue(), "Garage Martin a rappelé");

    // A reading in progress is cancelled where it runs; the sentence stays.
    await say.click();
    await asked(4);
    await page.locator(".brief-reading").getByRole("button", { name: "Annuler", exact: true }).click();
    await page.locator(".brief-reading").waitFor({ state: "detached" });
    assert.deepEqual(await page.evaluate(() => window.__cancelled), [await page.evaluate(() => window.__pending[3].opts.cancelId)]);
    assert.equal(await ask.inputValue(), "Garage Martin a rappelé");
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// The sales view's new case from a sentence is read by the same reader as the brief: the model is
// asked, its reading reaches the team, and its failure is said in the same words.
test("the sales view reads a new case's sentence with the brief's reader", { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await keepLocal(page);
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas)}</style></head><body><div id="app"></div></body></html>');
    await page.evaluate(async (servedDeps) => {
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: Sales } = await import("/src/components/company/CompanySales.vue");
      const { i18n, createI18nPlugin } = await import("/src/i18n/index.js");
      const { takeSentence } = await import("/src/shared/teamSentence.js");
      const { readSentence } = await import("/src/shared/salesDesk.js");
      i18n.setLocale("fr");
      const now = Date.now(), calls = (window.__calls = []), pending = (window.__pending = []);
      const trade = { read: (words, options) => readSentence(words, { ...options, records: [], clients: [], customers: [], corrections: [], now }) };
      window.electronAPI = {
        chat: (prompt, opts) => new Promise((resolve, reject) => pending.push({ prompt, opts, resolve, reject })),
        cancelChat: async () => true,
        db: { team: { brief: async (companyId, method, input) => { calls.push({ companyId, method, input }); return structuredClone(takeSentence(input.text, { reading: input.reading, as: input.as, now, domains: ["team", "sales"], trade })); } },
          companySales: { snapshot: async () => ({ records: [], incoming: [], teams: [], clients: [] }), onChanged: () => () => {} } },
      };
      window.__app = createApp({ render: () => h(Sales, { companyId: "sales-team" }) });
      window.__app.use(createI18nPlugin());
      window.__app.mount("#app");
    }, await servedDepsVersion(url));
    await page.getByRole("button", { name: "Nouveau dossier client", exact: true }).click();
    await page.getByLabel("Le dossier en une phrase").fill("Dupont demande un devis pour une pompe");
    await page.getByRole("button", { name: "Lire", exact: true }).click();
    await page.waitForFunction(() => window.__pending.length === 1);
    assert.deepEqual(await page.evaluate(() => [window.__pending[0].opts.team, window.__pending[0].opts.sends]), ["sales-team", "sentence"]);
    await page.evaluate(() => window.__pending[0].reject(new Error("chat timeout after 300s")));
    await page.getByText("La lecture n’a pas abouti ; rien n’a été retenu de cette phrase.").waitFor();
    assert.equal(await page.evaluate(() => window.__calls.length), 0, "the patterns do not take over a failed reading");
    await page.getByRole("button", { name: "Réessayer", exact: true }).click();
    await page.waitForFunction(() => window.__pending.length === 2);
    await page.evaluate(() => window.__pending[1].resolve(JSON.stringify({ kind: "new_case", customer: "Dupont", decisions: [], case_type: "opportunity", offer_sent: null, proofs: [], amount: null, follow_up: null, question: null, instruction: null, order: null })));
    await page.locator(".brief-proposal").waitFor();
    const read = await page.evaluate(() => window.__calls.find((c) => c.method === "understand").input);
    assert.deepEqual([read.as, read.reading?.kind], ["record", "new_case"], "the model's reading reaches the team");
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// Review 37, item 5. The list of customer cases worded a follow-up day on the device's clock, the form on the team's:
// for an owner in Los Angeles with a team in Auckland the list said the 13th and the form the 14th. Both now read
// the day kept, in the team's zone.
test("a case's follow-up day reads the same in the list and in its form, far from the team's zone", { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: "America/Los_Angeles" });
    const page = await context.newPage(), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await keepLocal(page);
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas);color:var(--bz-text)}</style></head><body><div id="app"></div></body></html>');
    assert.equal(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone), "America/Los_Angeles", "the device is far from the team");
    await page.evaluate(async (servedDeps) => {
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: Sales } = await import("/src/components/company/CompanySales.vue");
      const { i18n, createI18nPlugin } = await import("/src/i18n/index.js");
      const { noonOf } = await import("/src/shared/proposalDay.js");
      i18n.setLocale("fr");
      const zone = "Pacific/Auckland";
      const record = (id, title, customer, date) => ({ id, revision: 1, type: "opportunity", stage: "proposal", title, customer, clientId: null, scope: "Contrat annuel", evidenceReference: "", amountCents: 120000, nextAt: date ? noonOf(date, zone) : null });
      // The day each case was saved with, read back as the device's own clock said it before.
      window.__device = new Date(noonOf("2026-12-14", zone)).toLocaleDateString("fr");
      window.electronAPI = { db: { team: { brief: async () => ({}) },
        companySales: { snapshot: async () => ({ timeZone: zone, records: [record("s1", "Contrat chaudières", "Dupont", "2026-12-14"), record("s2", "Renouvellement", "Martin", "2027-01-01"), record("s3", "Sans relance", "Durand", null)], incoming: [], teams: [], clients: [] }), onChanged: () => () => {} } } };
      window.__app = createApp({ render: () => h(Sales, { companyId: "sales-team" }) });
      window.__app.use(createI18nPlugin());
      window.__app.mount("#app");
    }, await servedDepsVersion(url));
    const cases = page.locator(".sales-select");
    await cases.first().waitFor();
    assert.equal(await page.evaluate(() => window.__device), "13/12/2026", "this device's own clock reads the day before");
    const said = async (i) => ((await cases.nth(i).locator(".sales-record-meta small").textContent().catch(() => "")) || "").trim();
    assert.deepEqual([await said(0), await said(1)], ["Suivi · 14/12/2026", "Suivi · 01/01/2027"], "the list says the day kept, on the team's clock");
    assert.equal(await cases.nth(2).locator(".sales-record-meta small").count(), 0, "a case with no follow-up says no day");
    // Opened, the form shows that same day.
    await cases.first().click();
    const field = page.locator('.sales-fields input[type="date"]');
    assert.equal(await field.inputValue(), "2026-12-14");
    await cases.nth(1).click();
    assert.equal(await field.inputValue(), "2027-01-01");
    const shots = process.env.BONZAI_SHOTS_DIR;
    if (shots) {
      const { mkdirSync } = await import("node:fs");
      mkdirSync(shots, { recursive: true });
      for (const theme of ["dark", "light"]) for (const width of [1440, 720]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        await page.evaluate(() => Promise.all([document.fonts.ready, ...document.getAnimations().map((a) => a.finished)]));
        await page.screenshot({ path: `${shots}/sales-followup-day-${theme}-${width}.png`, fullPage: true });
      }
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

