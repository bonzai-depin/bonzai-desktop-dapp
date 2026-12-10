import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { polymarketScreenMessages } from "../src/i18n/screen-polymarket.js";
import { supportedLocales } from "../src/i18n/messages.js";

const source = readFileSync(new URL("../src/components/skills/PolymarketSkill.vue", import.meta.url), "utf8");
const template = source.slice(source.indexOf("<template>"), source.indexOf("<script>"));
const script = source.slice(source.indexOf("<script>"), source.indexOf("<style"));
const style = source.slice(source.indexOf("<style"));
const used = new Set([...source.matchAll(/['"`]polymarketScreen\.([A-Za-z0-9]+)['"`]/g)].map((m) => m[1]));
const catalog = (code) => polymarketScreenMessages[code]?.polymarketScreen || {};

test("the prediction market screen reads in the language of the screen, in all seven", () => {
  const keys = Object.keys(catalog("en"));
  assert.ok(keys.length > 0);
  for (const key of used) assert.ok(keys.includes(key), `polymarketScreen.${key} is used by the screen and missing from the catalog`);
  for (const key of keys) assert.ok(used.has(key), `polymarketScreen.${key} is in the catalog and no longer used: remove it`);
  for (const { code } of supportedLocales) for (const key of keys) assert.ok(String(catalog(code)[key] || "").trim(), `${code}: polymarketScreen.${key} is empty`);
  for (const { code } of supportedLocales) {
    if (code === "en") continue;
    for (const key of keys) if (/\s/.test(catalog("en")[key])) assert.notEqual(catalog(code)[key], catalog("en")[key], `${code}: polymarketScreen.${key} is still in English`);
  }
  const text = template
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<span[^>]*class="material-symbols-outlined[^>]*>[\s\S]*?<\/span>/g, "")
    .replace(/\{\{[\s\S]*?\}\}/g, "")
    // An attribute's expression may hold a ">" (a comparison): its value is not text of the page.
    .replace(/="[^"]*"/g, "")
    .replace(/<[^>]+>/g, "");
  assert.equal(text.replace(/[\s·/]/g, ""), "", "text written in the template instead of the catalog");
  assert.doesNotMatch(script, /new Error\(\s*["'`]/, "an error sentence written in the script instead of the catalog");
  assert.ok(template.includes('<div class="pm" data-i18n-skip>'), "the phrase bridge is not kept out");
});

test("the screen informs its owner and advises nobody", () => {
  // The market teams inform; they do not advise. The copy size, the "investment thesis" and the "recommendation"
  // the screen used to show are gone, and nothing on it may read as a suggestion to take a position.
  const advice = /\b(thesis|recommend\w*|suggest\w*|advice|advis\w*|undervalued|overvalued|copy|should (buy|sell)|buy|sell|position size)\b/i;
  for (const [key, value] of Object.entries(catalog("en"))) assert.doesNotMatch(value, advice, `polymarketScreen.${key} reads as advice`);
  assert.doesNotMatch(template.replace(/\brec\b|rec\.\w+|recommendations/g, ""), advice);
  // No model is asked to write about a market, and the size the service computes for copying is not kept in the result.
  assert.doesNotMatch(script, /electronAPI\??\.chat\(/, "a model is asked to write about a position");
  assert.doesNotMatch(script, /suggestedSize|copyFraction/, "the screen handles a copy size");
});

// BonzAI never gives investment advice, on the screen or outside it: the service, the skill the chat runs and the chat's
// summary of it report what listed traders hold, by how many and when it was read. No size, no copy fraction, no recommendation.
test("the service and the skill report holdings, and size or recommend nothing", async () => {
  const leaderboard = [{ rank: 1, proxyWallet: "0xa", userName: "ana", pnl: 9000, vol: 1 }, { rank: 2, proxyWallet: "0xb", userName: "bo", pnl: 7000, vol: 1 }, { rank: 3, proxyWallet: "0xc", userName: "cy", pnl: -5, vol: 1 }];
  const held = (size) => ({ conditionId: "m1", title: "Will it rain in Paris on Friday?", outcome: "Yes", eventSlug: "rain-paris", curPrice: 0.42, endDate: "2026-12-12", size, avgPrice: 0.3, cashPnl: 12, redeemable: false });
  const reply = (endpoint, params) => (endpoint === "leaderboard" || endpoint === "polymarket_leaderboard" ? leaderboard : params.user === "0xc" ? [] : [held(params.user === "0xa" ? 500 : 300)]);
  const advice = /\b(recommend\w*|suggest\w*|copy|advis\w*|position siz\w*|whale)\b/i;
  const check = (out, where) => {
    assert.deepEqual(Object.keys(out).sort(), ["holdings", "meta", "topTraders"], where);
    assert.deepEqual(out.holdings.map((h) => [h.question, h.outcome, h.conviction.traderCount, h.market.currentPrice]), [["Will it rain in Paris on Friday?", "Yes", 2, 0.42]], where);
    assert.ok(out.holdings.every((h) => !("suggestedSize" in h)), `${where}: a size is proposed`);
    assert.ok(Number.isFinite(Date.parse(out.meta.analyzedAt)), `${where}: when it was read`);
  };
  const { default: agent } = await import("../src/components/polymarketAgent.js");
  const quiet = console.log;
  globalThis.window = { polymarketProxy: { fetch: async (endpoint, params) => ({ success: true, data: reply(endpoint, params) }) } };
  try { console.log = () => {}; check(await agent.execute({ numTraders: 3, timePeriod: "WEEK", minConviction: 2, copyFraction: 0.5 }, {}), "service"); }
  finally { console.log = quiet; delete globalThis.window; }
  assert.ok(!("copyFraction" in agent.inputs));
  assert.doesNotMatch(JSON.stringify(agent.inputs) + agent.description, advice);
  const { polymarketTopPerformers: skill } = await import("../src/skills/flagship.js");
  check(await skill.execution.execute({ numTraders: 3, timePeriod: "WEEK", minConviction: 2, copyFraction: 0.5 }, { fetchTool: async (name, params) => reply(name, params) }), "skill");
  assert.ok(!("copyFraction" in skill.inputs));
  assert.ok(!skill.tags.includes("copy-trading"));
  assert.doesNotMatch(skill.description + JSON.stringify(skill.inputs) + skill.prompt.task, advice);
  assert.match(skill.prompt.system, /never recommend, size/, "the model is told it informs only");
  assert.deepEqual(skill.prompt.outputFormat.fields, ["topTraders", "holdings", "meta"]);
  const handler = readFileSync(new URL("../src/services/openclaw.handler.js", import.meta.url), "utf8");
  assert.doesNotMatch(handler, /suggestedSize|Top Recommendations/, "the chat's summary proposes a size");
});

test("nothing leaves the device before the owner asks, and the source and time of the data are on the page", () => {
  // Opening the screen calls nobody: the first retrieval is the owner's click, and the page says what it sends where.
  assert.doesNotMatch(script, /onMounted\([^)]*runAnalysis/, "the screen retrieves on opening");
  assert.doesNotMatch(script, /setInterval|pollWhalePulse/, "a feed polls the service in the background");
  for (const name of ["selectCategoryAndAnalyze", "selectTimePeriodAndAnalyze", "selectConvictionAndAnalyze"]) {
    assert.match(script, new RegExp(`const ${name} = [\\s\\S]*?if \\(started\\.value\\) runAnalysis\\(\\);`), `${name} retrieves before the first retrieval`);
  }
  // Before the first result the notice is on the page; after it, on the button and the filters that call outside.
  assert.match(template, /<p v-if="bridgeReady && !result" class="pm-network">[\s\S]*?polymarketScreen\.networkNotice/);
  assert.match(script, /const networkTip = computed\(\(\) => \(result\.value \? i18n\.t\('polymarketScreen\.networkNotice', \{ host: SOURCE_HOST \}\) : null\)\);/);
  assert.match(template, /<button v-tip="retrieveTip"/);
  assert.match(script, /const lockTip = computed\(\(\) => \(isAnalyzing\.value \? [^:]+ : networkTip\.value\)\);/);
  for (const { code } of supportedLocales) assert.ok(catalog(code).networkNotice.includes("{host}"), `${code}: the notice does not name the service`);
  // What was read, from where and when: the result names its source and its time, as the team's outcome requires.
  assert.match(script, /textReady', \{ time: [^}]*host: SOURCE_HOST/);
  assert.match(script, /source: SOURCE_HOST/);
  // A trader whose positions did not come back is counted on the page and in the saved result, not dropped silently.
  assert.match(template, /polymarketScreen\.missingNote/);
  assert.match(script, /tradersWithoutPositions:/);
});

test("the screen draws from the design tokens only", () => {
  assert.equal(/\sstyle="/.test(template), false, "an inline style escapes the themes");
  assert.equal(/#[0-9a-fA-F]{3,8}\b|rgba?\(|gradient\(/.test(style), false, "a colour or a gradient written by hand");
  assert.match(style, /prefers-reduced-motion: reduce/);
  assert.match(style, /:focus-visible \{ outline: 2px solid var\(--bz-accent\)/);
  assert.match(style, /container-type: inline-size/);
});

test("controls that can be held back say why, and figures say what they count", () => {
  for (const [, tag] of template.matchAll(/(<button\b[^>]*>)\s*<span[^>]*class="material-symbols-outlined[^>]*>[^<]*<\/span>\s*<\/button>/g)) {
    assert.match(tag, /aria-label=/, `no accessible name: ${tag}`);
    assert.match(tag, /v-tip=/, `no tooltip: ${tag}`);
  }
  for (const [tag] of template.matchAll(/<button\b[^>]*:disabled=[^>]*>/g)) assert.match(tag, /v-tip=/, `a control that can be disabled does not say why: ${tag}`);
  // The filters are disabled together while a retrieval runs; their group says why.
  assert.equal((template.match(/<div v-tip="lockTip" class="pm-choices"/g) || []).length, 3);
  assert.match(template, /v-for="\(figure, index\) in figures"[^>]*v-tip="\$t\(figure\.tipKey\)"/);
});

test("the screen points nobody toward copying a trader: neutral words, no call to act on a row", () => {
  // BonzAI gives no investment advice: the result is what several listed traders hold, not something to look into.
  const en = catalog("en");
  assert.equal(en.positionsTitle, "Outcomes held by several listed traders");
  for (const { code } of supportedLocales) {
    const text = JSON.stringify(catalog(code));
    assert.doesNotMatch(text, /to look into|most profitable|à examiner|plus rentables/i, `${code}: wording points toward copying`);
  }
  // No button per row: the market's page opens from the question itself, a quiet link.
  assert.doesNotMatch(template, /polymarketScreen\.viewMarket'\)/);
  assert.equal(catalog("en").viewMarket, undefined);
  assert.match(template, /<a v-if="rec\.slug" v-tip="\$t\('polymarketScreen\.viewMarketTip'\)" :href="marketUrl\(rec\.slug\)" class="pm-position__link" @click\.prevent="openMarket\(rec\.slug\)">\{\{ rec\.question \}\}<\/a>/);
  assert.doesNotMatch(template, /<li v-for="\(rec, rIdx\) in positions"[\s\S]*?class="bz-btn[\s\S]*?<\/li>/, "a row carries a button");
  // A row's figures are dense: three of them at the full metric size crowded each row.
  assert.match(style, /\.pm-position__figures b \{ font-size: var\(--bz-type-metric-dense\);/);
});

test("a failed retrieval is said in the screen's language; the service's own words wait in a tooltip", () => {
  assert.match(script, /if \(status\) return i18n\.t\('polymarketScreen\.errorHttp', \{ status \}\);/);
  assert.match(script, /return i18n\.t\('polymarketScreen\.errorNetwork'\);/);
  assert.match(script, /return i18n\.t\('polymarketScreen\.errorOther'\);/);
  for (const { code } of supportedLocales) assert.doesNotMatch(catalog(code).errorOther, /\{message\}/, `${code}: the raw message is put in the sentence`);
  assert.match(template, /<p v-tip="errorDetail" class="pm-now" :tabindex="errorDetail \? 0 : null">/);
  // The filter names label their radio groups: field labels, not section headings.
  assert.doesNotMatch(template, /<h3 id="pm_filter_/);
  assert.match(template, /<p id="pm_filter_category" class="pm-filter__label">/);
});

test("headline figures use the metric role of DESIGN.md, as on every workflow screen", () => {
  // One size for every workflow's headline figures: a screen set apart at 28px reads as a different product.
  assert.match(style, /\.pm-figure dd b \{ font-size: var\(--bz-type-metric\); line-height: var\(--bz-leading-metric\);/);
  assert.doesNotMatch(style, /dd b \{[^}]*font-size: var\(--bz-type-28\)/);
});
