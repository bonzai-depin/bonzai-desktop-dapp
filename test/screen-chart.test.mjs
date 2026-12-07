import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "@vue/compiler-sfc";
import * as vue from "vue";
import { chartScreenMessages } from "../src/i18n/screen-chart.js";
import { supportedLocales } from "../src/i18n/messages.js";
import { workflowFailureMessages } from "../src/i18n/workflow-failures.js";
import { taskCall } from "../src/services/heldRun.js";

const source = readFileSync(new URL("../src/components/skills/ChartForecasterSkill.vue", import.meta.url), "utf8");
const template = source.slice(source.indexOf("<template>"), source.indexOf("<script>"));
const script = source.slice(source.indexOf("<script>"), source.indexOf("<style"));
const style = source.slice(source.indexOf("<style"));
const used = new Set([...source.matchAll(/['"`]chartScreen\.([A-Za-z0-9]+)['"`]/g)].map((m) => m[1]));
const catalog = (code) => chartScreenMessages[code]?.chartScreen || {};
const rule = (selector) => style.match(new RegExp(`\\n${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`))?.[1] || "";

// The real setup function, with the network and the device stubbed: a made-up price series and projection, no model.
function mount({ fetch, chat = async () => "A description.", props = {} } = {}) {
  const { descriptor } = parse(source);
  const code = descriptor.script.content.replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, "").replace("export default", "return");
  const en = chartScreenMessages.en;
  const messages = { ...en, ...workflowFailureMessages.en };
  const i18n = { state: { locale: "en" }, t: (key, params = {}) => String(key.split(".").reduce((value, part) => value?.[part], messages) ?? key).replace(/\{(\w+)\}/g, (_, name) => params[name] ?? `{${name}}`) };
  // The shared failure rules, as the screen imports them.
  const failureRules = new Function("i18n", `${readFileSync(new URL("../src/components/skills/serviceError.js", import.meta.url), "utf8").replace(/^import[^\n]*\n/m, "").replace(/^export /gm, "")}; return { screenError, serviceFailure, responseFailure, failureText, failureDetail, isMissingFile };`)(i18n);
  const prompts = [];
  const api = { loadModel: async () => true, resetChat: async () => true, chat: async (prompt) => { prompts.push(prompt); return chat(prompt); } };
  const bindings = { ...vue, onMounted: () => {}, onBeforeUnmount: () => {}, watch: () => {}, window: { electronAPI: api }, fetch, BonzaiPulse: {}, i18n, vTip: {}, taskCall, ...failureRules, console: { warn() {}, error() {}, log() {} } };
  const entries = Object.entries(bindings).filter(([key]) => /^[A-Za-z_$][\w$]*$/.test(key) && key !== "default");
  const component = new Function(...entries.map(([key]) => key), code)(...entries.map(([, value]) => value));
  const events = [];
  const state = component.setup(vue.reactive({ skill: null, modelAvailable: null, ...props }), { emit: (event, payload) => events.push([event, payload]) });
  return { state, events, prompts };
}
const reply = (data, status = 200) => ({ ok: status < 300, status, json: async () => data });
const day = 86400;
const madeUp = (url, options) => {
  const body = JSON.parse(options.body);
  if (url.endsWith("/forecast/history")) return reply({ series: Array.from({ length: body.days }, (_, i) => ({ t: 1_780_000_000 + i * day, v: 100 + i / 10 })) });
  const last = body.series.at(-1);
  const forecast = Array.from({ length: body.horizon }, (_, i) => last + i / 20);
  return reply({ forecast, lower80: forecast.map((v) => v - 2), upper80: forecast.map((v) => v + 2), lower95: forecast.map((v) => v - 3), upper95: forecast.map((v) => v + 3) });
};

test("the chart forecaster reads in the language of the screen, in all seven", () => {
  const keys = Object.keys(catalog("en"));
  assert.ok(keys.length > 0);
  for (const key of used) assert.ok(keys.includes(key), `chartScreen.${key} is used by the screen and missing from the catalog`);
  for (const key of keys) assert.ok(used.has(key), `chartScreen.${key} is in the catalog and no longer used: remove it`);
  for (const { code } of supportedLocales) for (const key of keys) assert.ok(String(catalog(code)[key] || "").trim(), `${code}: chartScreen.${key} is empty`);
  // "Mode" and "Description" are the same word in French; every sentence is translated.
  for (const { code } of supportedLocales) {
    if (code === "en") continue;
    for (const key of keys) if (/\s/.test(catalog("en")[key])) assert.notEqual(catalog(code)[key], catalog("en")[key], `${code}: chartScreen.${key} is still in English`);
  }
  // The old screen composed "Forecast BTC" in the button and wrote "Stocks", "Universe" and the mode explanation in English.
  const text = template
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<span[^>]*class="material-symbols-outlined[^>]*>[\s\S]*?<\/span>/g, "")
    .replace(/\{\{[\s\S]*?\}\}/g, "")
    .replace(/="[^"]*"/g, "")
    .replace(/<[^>]+>/g, "");
  assert.equal(text.replace(/\s/g, ""), "", "text written in the template instead of the catalog");
  assert.doesNotMatch(template, /selectedSymbols\.join/, "the action's label is composed from the symbols");
  assert.doesNotMatch(script, /new Error\(\s*["'`]/, "an error sentence written in the script instead of the catalog");
  assert.doesNotMatch(script, /emit\('status-update',\s*[`'"]/, "a status line written in the script instead of the catalog");
  assert.ok(template.includes('<div class="chart-forecaster-skill" data-i18n-skip>'), "the phrase bridge is not kept out");
  // A placeholder keeps its braces in every language, or the source and the time would vanish from the page.
  for (const { code } of supportedLocales) {
    for (const name of ["{source}", "{time}", "{date}"]) assert.ok(catalog(code).sourceLine.includes(name), `${code}: sourceLine lost ${name}`);
    assert.ok(catalog(code).network.includes("{source}"), `${code}: the notice does not name the price source`);
  }
});

test("the screen informs its owner and advises nobody", () => {
  // The market teams inform; they do not advise. A projection is a model's output: the screen says so, and its own
  // denials ("not advice", "recommends nothing") are the only places those words may appear.
  const advice = /\b(thesis|recommend\w*|suggest\w*|advice|advis\w*|undervalued|overvalued|should (buy|sell)|buy|sell|target price|position size|trader|investor)\b/i;
  const denials = /not advice|recommends nothing|not a target|no recommendation/g;
  for (const [key, value] of Object.entries(catalog("en"))) assert.doesNotMatch(value.replace(denials, ""), advice, `chartScreen.${key} reads as advice`);
  assert.match(catalog("en").nowIdle, /model’s projection from past prices\.$/);
  // "Not advice" is said once where it belongs, in the limits and under the description, not in every line of the head.
  for (const key of ["nowIdle", "nowReady"]) assert.doesNotMatch(catalog("en")[key], /advice/, `chartScreen.${key} repeats the denial`);
  assert.match(catalog("en").factLimitsText, /recommends nothing/);
  assert.match(catalog("en").descriptionNote, /recommends nothing/);
  assert.match(catalog("en").figEndTip, /A projection, not a target/);
  // The description used to be written "for a retail trader" from a prompt that ended "No disclaimers.".
  assert.doesNotMatch(script, /retail trader|No disclaimers|financial analyst/);
  assert.match(script, /Do not address the reader as a trader or an investor\. Give no recommendation, no price target and no opinion on buying, selling or holding\./);
  assert.match(catalog("en").descriptionNote, /can be wrong and recommends nothing/);
});

test("the band is named for what it is, and no model is named on the screen", () => {
  // The model's quantiles are not calibrated: the range is its own 10% to 90% range, never a confidence interval,
  // and the "95%" band the service widens from it is not drawn or shown.
  for (const [key, value] of Object.entries(catalog("en"))) {
    assert.doesNotMatch(value.replace(/is not a confidence interval/, ""), /confidence interval|\b95\s?%/i, `chartScreen.${key} names a band the model does not give`);
  }
  assert.match(catalog("en").factRangeText, /not calibrated and is not a confidence interval/);
  assert.doesNotMatch(template, /95/);
  assert.doesNotMatch(script.slice(script.indexOf("const renderChart"), script.indexOf("watch(assetResults")), /lower95|upper95/, "the widened band is drawn");
  // The forecasting model is a download requirement listed above the screen; its name is in no label of it.
  for (const { code } of supportedLocales) for (const [key, value] of Object.entries(catalog(code))) assert.doesNotMatch(value, /timesfm|qwen|gguf|\b\d+(\.\d+)?b\b/i, `${code}: chartScreen.${key} names a model`);
  assert.doesNotMatch(template, /timesfm|qwen/i);
  // The loader's spec names the file it loads; no string the screen shows or saves does.
  assert.doesNotMatch(script.replace(/const NARRATIVE_LLM_SPEC = \{[\s\S]*?\};/, "").replace(/\/\/.*$/gm, ""), /TimesFM|Qwen/, "a model name outside the loader's spec");
});

test("a call to the price service is announced before it is made, and every series keeps its source and time", async () => {
  // Opening the screen calls nobody: the notice says which service is asked and what leaves the device.
  assert.doesNotMatch(script, /onMounted\([^)]*runForecast/);
  const head = template.slice(template.indexOf('<section class="chart-head">'), template.indexOf("</section>"));
  assert.match(head, /networkText/, "the notice is not in the head, beside the action");
  const calls = [];
  const { state, events, prompts } = mount({ fetch: async (url, options) => { calls.push(url); return madeUp(url, options); } });
  assert.equal(calls.length, 0);
  assert.match(state.networkText.value, /asks CoinGecko for daily prices/);
  state.toggleSymbol("ETH");
  await state.runForecast();
  assert.equal(state.error.value, null);
  const saved = events.find(([name]) => name === "result-created")[1];
  assert.equal(saved.results.length, 2);
  for (const series of saved.results) {
    assert.equal(series.source, "CoinGecko");
    assert.ok(Number.isFinite(series.retrievedAt), "the retrieval time is not kept with the series");
    assert.equal(series.lastDataAt, 1_780_000_000 + 364 * day, "the last data date is not kept with the series");
  }
  for (const row of state.rows.value) assert.match(row.source, /^Source: CoinGecko · retrieved .+ · data to .+$/);
  // The status lines that run beside the screen name the service before the call, and the device for the projection.
  const statuses = events.filter(([name]) => name === "status-update").map(([, text]) => text);
  assert.equal(statuses[0], "Asking CoinGecko for BTC prices…");
  assert.ok(statuses.includes("Projecting ETH on this device…"));
  // The description is asked in the screen's language and from the figures alone.
  assert.match(prompts[0], /Write in English\./);
  assert.match(prompts[0], /BTC: last=/);
});

test("a backtest shows the error on past data for every series, not the first one's only", async () => {
  const { state, events, prompts } = mount({ fetch: async (url, options) => madeUp(url, options) });
  state.toggleSymbol("ETH");
  state.mode.value = "backtest";
  await state.runForecast();
  assert.equal(events.filter(([name]) => name === "result-created").length, 1);
  for (const row of state.rows.value) {
    const keys = row.figures.map((figure) => figure.key);
    assert.deepEqual(keys, ["last", "end", "actual", "error"], `${row.symbol}: the backtest figures are missing`);
    assert.notEqual(row.figures.find((figure) => figure.key === "error").value, "—");
  }
  assert.match(prompts[0], /BTC: [^\n]*error on past data=/);
  assert.match(prompts[0], /ETH: [^\n]*error on past data=/);
  assert.match(prompts[0], /one window only/);
});

test("a run that stopped says why, in the screen's words, and saves nothing", async () => {
  const { state, events } = mount({ fetch: async (url, options) => (url.endsWith("/forecast") ? reply({}, 503) : madeUp(url, options)) });
  await state.runForecast();
  assert.equal(state.error.value, "The projection could not be computed (code 503).");
  assert.match(state.errorHint.value, /download requirement above/);
  assert.equal(state.runState.value, "error");
  assert.equal(events.some(([name]) => name === "result-created"), false);
  // An unreachable local service is said as such, not as a browser's "Failed to fetch".
  const down = mount({ fetch: async () => { throw new TypeError("Failed to fetch"); } });
  await down.state.runForecast();
  assert.match(down.state.error.value, /local service on this device did not answer/);
  // A forecasting model not on this device is a download requirement: the shared sentence, no second hint,
  // and the service's words (with its path) only in the tooltip.
  const missing = mount({ fetch: async (url, options) => (url.endsWith("/forecast") ? reply({ error: "Missing /models/forecast/model.safetensors", code: "model_missing" }, 412) : madeUp(url, options)) });
  await missing.state.runForecast();
  assert.equal(missing.state.error.value, workflowFailureMessages.en.workflowFailure.missingFile);
  assert.equal(missing.state.errorHint.value, null);
  assert.equal(missing.state.errorDetail.value, "Missing /models/forecast/model.safetensors");
});

// The forecast refuses a missing model: a run started anyway would only fail after fetching prices.
test("a model missing under Download Required holds the run and says why; a check under way holds nothing", async () => {
  const calls = [];
  const fetch = async (url, options) => { calls.push(url); return madeUp(url, options); };
  const held = mount({ fetch, props: { modelAvailable: false } });
  assert.equal(held.state.canRun.value, false);
  assert.equal(held.state.runTip.value, workflowFailureMessages.en.workflowFailure.waitForDownload);
  await held.state.runForecast();
  assert.deepEqual(calls, [], "a held run asked a service");
  for (const modelAvailable of [null, true]) {
    const free = mount({ fetch, props: { modelAvailable } });
    assert.equal(free.state.canRun.value, true, String(modelAvailable));
    assert.equal(free.state.runTip.value, null, String(modelAvailable));
  }
});

test("a description that could not be written says so in its place; its engine's words wait in a tooltip", async () => {
  // The projection stands without the description: the run completes, and nothing of the engine's English or its
  // paths reaches the sentence or the saved result.
  const { state, events } = mount({ fetch: madeUp, chat: async () => { throw new Error("Failed to load /Users/someone/models/qwen.gguf"); } });
  state.selectedSymbols.value = ["BTC"];
  await state.runForecast();
  assert.equal(state.error.value, null);
  assert.equal(state.narrative.value, "");
  assert.equal(state.narrativeError.value, catalog("en").descriptionFailed);
  assert.equal(state.narrativeErrorDetail.value, "Failed to load /Users/someone/models/qwen.gguf");
  assert.equal(events.find(([name]) => name === "result-created")?.[1].narrative, "");
  for (const { code } of supportedLocales) assert.doesNotMatch(catalog(code).descriptionFailed, /\{message\}/, `${code}: the description failure carries the raw message`);
  assert.match(template, /<div v-else-if="narrativeError" v-tip="narrativeErrorDetail" class="chart-notice" role="alert" :tabindex="narrativeErrorDetail \? 0 : null">/);
});

test("the chart is drawn from the theme and drawn again when the theme changes", () => {
  // A canvas does not follow the stylesheet: its colours are read from the tokens when it is drawn, and a change of
  // theme (dark, light or another) draws it again.
  assert.doesNotMatch(script, /#[0-9a-fA-F]{3,8}\b|rgba?\(/, "a colour written by hand in the script");
  assert.match(script, /const SERIES_TONES = \['--chart-s0', '--chart-s1', '--chart-s2'\]/);
  assert.match(style, /--chart-s0: var\(--bz-info\); --chart-s1: var\(--bz-success\); --chart-s2: var\(--bz-warning\)/);
  assert.match(script, /new MutationObserver\(\(\) => \{ if \(assetResults\.value\.length\) renderChart\(\); \}\)/);
  assert.match(script, /attributeFilter: \['data-theme', 'class'\]/);
  assert.match(script, /themeWatch\?\.disconnect\(\)/);
  // A projection never looks like a recorded price, and the range has its own line.
  assert.match(script, /lineStyle: dashed/);
  assert.match(script, /lineStyle: dotted/);
});

test("one page under hairlines: no framed figures, no nested cards, sections set apart", () => {
  assert.equal(/\sstyle="/.test(template), false, "an inline style escapes the themes");
  assert.equal(/#[0-9a-fA-F]{3,8}\b|rgba?\(|gradient\(|box-shadow/.test(style), false, "a colour, a gradient or a glow written by hand");
  assert.match(style, /prefers-reduced-motion: reduce/);
  assert.match(style, /:focus-visible \{ outline: 2px solid var\(--bz-accent\)/);
  assert.match(style, /container-type: inline-size/);
  // The old screen framed every figure in a tape of cards and nested dark panels inside panels.
  assert.doesNotMatch(template, /forecast-tape|skill-panel|asset-legend/);
  const surfaces = [...style.matchAll(/\n([^{\n]+)\{[^}]*background: var\(--bz-(panel|card|canvas|raised|scrim)[^)]*\)/g)].map((m) => m[1].trim());
  assert.deepEqual(surfaces, [], "a surface frames part of the page");
  // Panel and card are white on a near-white canvas in the light theme: the notice takes the danger tint instead.
  assert.match(rule(".chart-notice"), /background: var\(--bz-danger-soft\)/);
  for (const selector of [".chart-figure", ".chart-section", ".chart-asset"]) assert.doesNotMatch(rule(selector), /border-radius|background/, `${selector} is framed`);
  // Sections 32px apart, 48px on wide views, set apart by space alone; a title sits 16px above its content.
  assert.match(rule(".chart-page"), /gap: var\(--bz-space-6\)/);
  assert.match(style, /@container \(min-width: 960px\) \{\n {2}\.chart-page \{ gap: var\(--bz-space-7\); \}/);
  assert.match(rule(".chart-section"), /gap: var\(--bz-space-4\);/);
  assert.doesNotMatch(rule(".chart-section"), /border/, "a rule across the page separates sections the space already separates");
  // The window of past prices is a setting few change: it waits behind a disclosure.
  assert.match(template, /<details class="chart-more">[\s\S]*?id="cf_lookback"[\s\S]*?<\/details>/);
  // One even grid of tiles; a name that only repeats its symbol (BNB, XRP, AMD) is not written twice.
  assert.match(rule(".chart-tickers"), /grid-template-columns: repeat\(5, minmax\(0, 1fr\)\)/);
  assert.match(template, /<span v-if="a\.name !== a\.symbol">\{\{ a\.name \}\}<\/span>/);
});

test("controls that can be held back say why, and figures say what they count", () => {
  for (const [, tag] of template.matchAll(/(<button\b[^>]*>)\s*<span[^>]*class="material-symbols-outlined[^>]*>[^<]*<\/span>\s*<\/button>/g)) {
    assert.match(tag, /aria-label=/, `no accessible name: ${tag}`);
    assert.match(tag, /v-tip=/, `no tooltip: ${tag}`);
  }
  const held = [...template.matchAll(/<button\b[^>]*(?::disabled|:aria-disabled)=[^>]*>/g)].map(([tag]) => tag);
  assert.equal(held.length, 2, "the run action and the symbol tiles are the controls that can be held back");
  for (const tag of held) assert.match(tag, /v-tip=/, `a control that can be held back does not say why: ${tag}`);
  assert.match(template, /v-tip="runTip"/);
  assert.match(template, /v-tip="isTickerOff\(a\.symbol\) \? \$t\('chartScreen\.tickerLimitTip', \{ max: maxSymbols \}\) : null"/);
  for (const [tag] of template.matchAll(/<b\b[^>]*class="bz-metric"[^>]*>/g)) {
    const before = template.slice(Math.max(0, template.indexOf(tag) - 240), template.indexOf(tag));
    assert.ok(/v-tip=/.test(tag) || /class="chart-figure"[^>]*>\s*<dt>[^<]*<\/dt>\s*<dd>$/.test(before.trimEnd() + "") || /v-tip="figure\.tip"/.test(before), `a figure without an explanation: ${tag}`);
  }
  // The one action is never disabled outright: it stays focusable and its tooltip says why it waits.
  assert.doesNotMatch(template, /<button[^>]*\s:disabled=/);
});

test("a failed run is said in the screen's language; the service's own words wait in a tooltip", () => {
  // The price proxy answers in English: its words are the detail, never the sentence.
  assert.match(script, /throw fail\('chartScreen\.errHistory', \{ status: r\.status \}, 'chartScreen\.hintSource', body\.error \? String\(body\.error\) : null\);/);
  assert.match(script, /error\.value = failureText\(e, 'chartScreen\.errOther'\);\s*errorDetail\.value = failureDetail\(e\);/);
  // One set of failure rules for every workflow screen.
  assert.match(script, /import \{ screenError, responseFailure, failureText, failureDetail, isMissingFile \} from '\.\/serviceError\.js';/);
  assert.doesNotMatch(script, /error\.value = e\?\.message/, "an engine's English reaches the screen");
  assert.match(template, /<div v-if="error" v-tip="errorDetail" class="chart-notice" role="alert" :tabindex="errorDetail \? 0 : null">/);
});

test("figures sit on the metric leading, and symbols are not spaced as code", () => {
  assert.match(rule(".chart-figure dd b"), /line-height: var\(--bz-leading-metric\)/);
  assert.doesNotMatch(style, /letter-spacing: var\(--bz-track-mono\)/);
  assert.match(rule(".chart-network"), /max-width: var\(--bz-measure\)/);
  // Running text is capped at the measure, never at a width written by hand.
  for (const selector of [".chart-now", ".chart-help", ".chart-facts dd", ".chart-narrative", ".chart-notice"]) assert.match(rule(selector), /max-width: var\(--bz-measure\)/, `${selector} is not capped at the measure`);
  assert.doesNotMatch(style, /max-width: \d+ch/);
});
