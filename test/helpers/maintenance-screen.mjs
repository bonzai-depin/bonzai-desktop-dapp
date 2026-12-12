import { standInRecordFlow } from "./record-flow.mjs";
import { keepLocal } from "./local-host.mjs";

/**
 * The maintenance screen as the app mounts it (CompanyGmao.vue), on a bridge the test answers. A step that crosses
 * two parts of the screen (a card in the brief that opens a form; a message in the outbox that opens its review)
 * is only shown by the whole screen: each part alone would have to be told what the other does.
 *
 * `data` is what main hands the screen for the team; a list it does not name is empty. `brief` is the day's brief,
 * `bridge` what main answers to other calls, by name.
 * `saved` says what a store call answers and changes: `{ saveGmaoSite: (data, input) => … }`. Every store call is
 * kept in `window.__calls` as `[name, ...arguments]`, and `window.__data` is the team's data, reactive.
 */
export async function mountMaintenanceScreen(page, url, { locale = "fr", data = {}, brief = null, bridge = {}, props = {}, saved = {} } = {}) {
  await keepLocal(page);
  await standInRecordFlow(page);
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:28px;background:var(--bz-canvas);font-family:"Fira Sans",sans-serif}*{box-sizing:border-box}@media(max-width:700px){body{padding:16px}}</style></head><body><main id="app"></main></body></html>');
  await page.evaluate(async ({ locale, given, brief, bridge, props, saved }) => {
    const source = await fetch("/src/components/company/CompanyGmao.vue").then((r) => r.text());
    const { createApp, reactive, h } = await import(source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
    const { default: Screen } = await import("/src/components/company/CompanyGmao.vue");
    const { i18n, createI18nPlugin } = await import(source.match(/from ["']([^"']*\/src\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
    i18n.setLocale(locale);
    window.__locale = i18n;
    const lists = ["clients", "serviceContracts", "sites", "assets", "plans", "workOrders", "procurements", "suppliers", "quotes", "invoices", "documents", "events", "attachmentSheets", "notifications", "handoffs", "documentIntake", "outbox"];
    const data = (window.__data = reactive({ contract: { name: "Opérations" }, kpis: {}, timeZone: "Europe/Paris", ...Object.fromEntries(lists.map((name) => [name, []])), ...given }));
    const calls = (window.__calls = []);
    const answers = Object.fromEntries(Object.entries(saved).map(([name, body]) => [name, new Function(`return (${body})`)()]));
    const store = new Proxy({ state: { activeId: "maintenance", companies: [], issues: [] }, refreshActive: async () => {} }, {
      get: (target, name) => target[name] ?? (typeof name !== "string" ? undefined : async (...args) => { calls.push([name, ...args]); return answers[name] ? answers[name](data, ...args) : {}; }),
    });
    const empty = { generatedAt: Date.now(), since: Date.now() - 86400000, seenAt: null, empty: true, sections: { arrived: [], unplaced: [], done: [], watch: [], decide: [] } };
    // A call the test does not stand in for is refused, as a bridge that lacks it does: each panel has its own way
    // of saying so, which an answer of the wrong shape would not exercise. `bridge` adds answers by name.
    const gmao = new Proxy({ brief: async () => brief || empty, onChanged: () => () => {}, ...Object.fromEntries(Object.entries(bridge).map(([name, answer]) => [name, async () => answer])) },
      { get: (target, name) => target[name] ?? (typeof name !== "string" ? undefined : async () => { throw new Error(`The test's bridge has no answer for ${name}`); }) });
    window.electronAPI = { db: { gmao } };
    createApp({ render: () => h(Screen, { gmao: data, store, ...props }) }).use(createI18nPlugin()).mount("#app");
  }, { locale, given: data, brief, bridge, props, saved: Object.fromEntries(Object.entries(saved).map(([name, body]) => [name, String(body)])) });
}
