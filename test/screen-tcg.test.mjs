import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "@vue/compiler-sfc";
import * as vue from "vue";
import { tcgScreenMessages } from "../src/i18n/screen-tcg.js";
import { workflowFailureMessages } from "../src/i18n/workflow-failures.js";
import { supportedLocales } from "../src/i18n/messages.js";

const file = new URL("../src/components/skills/TCGScannerSkill.vue", import.meta.url);
const source = readFileSync(file, "utf8");
const template = source.slice(source.indexOf("<template>"), source.indexOf("<script>"));
const script = source.slice(source.indexOf("<script>"), source.indexOf("<style"));
const style = source.slice(source.indexOf("<style"));
const used = new Set([...source.matchAll(/['"`]tcgScreen\.([A-Za-z0-9]+)['"`]/g)].map((m) => m[1]));
const catalog = (code) => tcgScreenMessages[code]?.tcgScreen || {};
const en = catalog("en");

// The screen's real setup, with the device, the network and the wallet stubbed: nothing reaches the app or outside.
const i18n = { state: { locale: "en" }, t: (key, params = {}) => String(key.split(".").reduce((v, part) => v?.[part], { tcgScreen: en, ...workflowFailureMessages.en }) ?? key).replace(/\{(\w+)\}/g, (_, name) => params[name] ?? `{${name}}`) };
// The shared failure rules, run as written, against this catalog.
const failureRules = new Function("i18n", `${readFileSync(new URL("../src/components/skills/serviceError.js", import.meta.url), "utf8").replace(/^import[^\n]*\n/m, "").replace(/^export /gm, "")}; return { screenError, serviceFailure, responseFailure, failureText, failureDetail };`)(i18n);
function loadScreen({ fetch, connected = false } = {}) {
  const { descriptor } = parse(source);
  const code = descriptor.script.content.replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, "").replace("export default", "return");
  const timeline = [], saved = [];
  const bindings = {
    ...vue, onMounted: () => {}, onUnmounted: () => {}, watch: () => {},
    window: { electronAPI: { store: { get: async () => null, set: async (key, value) => saved.push([key, value]) } } },
    fetch: async (url, options) => { timeline.push(["fetch", String(url)]); return fetch(String(url), options); },
    getAuthHeaders: () => ({ Authorization: "Bearer local" }), BonzaiPulse: {}, MintModal: {}, uuid: () => "mint-id", i18n, vTip: {}, ...failureRules,
    web3Service: { state: vue.reactive({ isConnected: connected }) },
    setTimeout: () => 0, clearTimeout: () => {}, console: { warn() {}, error() {}, log() {} },
  };
  const entries = Object.entries(bindings).filter(([key]) => /^[A-Za-z_$][\w$]*$/.test(key) && key !== "default");
  const component = new Function(...entries.map(([key]) => key), code)(...entries.map(([, value]) => value));
  const state = component.setup({ skill: null, downloadsManaged: true, modelAvailable: true }, { emit: (event, payload) => timeline.push([event, payload]) });
  state.modelReady.value = true; // the watch on the prop is stubbed
  state.frontBase64.value = state.frontPreview.value = "data:image/png;base64,AAAA";
  return { state, timeline, saved, wallet: bindings.web3Service.state };
}
const reply = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data });
const READ = "NAME: Example Card ex\nSTAGE: Stage 2\nHP: 330\nCOLLECTOR: 125/197\nRARITY: Double Rare";
const GRADE = "Centering: 840\nCorners: 905\nSurface: 880\nEdges: 846";
const local = (url, n) => (url.endsWith("/vision/analyze") ? reply({ response: n === 0 ? READ : GRADE }) : null);
function service(priceReply) {
  let vision = 0;
  return async (url) => local(url, vision++ === 0 ? 0 : 1) || (url.startsWith("https://api.pokemontcg.io/") ? priceReply() : reply({}, 404));
}

test("the card screen reads in the language of the screen, in all seven", () => {
  const keys = Object.keys(en);
  assert.ok(keys.length > 0);
  for (const key of used) assert.ok(keys.includes(key), `tcgScreen.${key} is used by the screen and missing from the catalog`);
  for (const key of keys) assert.ok(used.has(key), `tcgScreen.${key} is in the catalog and no longer used: remove it`);
  for (const { code } of supportedLocales) for (const key of keys) assert.ok(String(catalog(code)[key] || "").trim(), `${code}: tcgScreen.${key} is empty`);
  for (const { code } of supportedLocales) {
    if (code === "en") continue;
    for (const key of keys) if (/\s/.test(en[key])) assert.notEqual(catalog(code)[key], en[key], `${code}: tcgScreen.${key} is still in English`);
    for (const key of keys) for (const name of en[key].match(/\{\w+\}/g) || []) assert.ok(catalog(code)[key].includes(name), `${code}: tcgScreen.${key} lost ${name}`);
  }
  const text = template
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<span[^>]*class="material-symbols-outlined[^>]*>[\s\S]*?<\/span>/g, "")
    .replace(/\{\{[\s\S]*?\}\}/g, "")
    .replace(/="[^"]*"/g, "")
    .replace(/<[^>]+>/g, "");
  assert.equal(text.replace(/[\s·/]/g, ""), "", "text written in the template instead of the catalog");
  assert.doesNotMatch(script, /new Error\(\s*["'`]/, "an error sentence written in the script instead of the catalog");
  assert.ok(template.includes('<div class="tcg" data-i18n-skip>'), "the phrase bridge is not kept out");
});

test("a grade is an estimate from one photo and a price is a dated reference; nothing reads as advice", () => {
  // The team informs a collector; it does not tell anyone to buy, sell or keep a card, and it does not grade.
  const advice = /\b(recommend\w*|suggest\w*|advice|advis\w*|undervalued|overvalued|bargain|invest\w*|should (buy|sell|keep|hold)|buy|sell|verified|certified|guaranteed)\b/i;
  for (const [key, value] of Object.entries(en)) assert.doesNotMatch(value, advice, `tcgScreen.${key} reads as advice or as a verified grade`);
  // The old "PGT Condition Grade" with a verified icon is gone; the condition is titled and saved as an estimate.
  assert.doesNotMatch(template, /verified|PGT/);
  assert.match(en.condition, /^Estimated/);
  assert.match(script, /return \{ grade, score: avgScore, subGrades, estimate: true \};/);
  assert.match(script, /metadata\.grading = \{[\s\S]*?estimate: true,/);
  // Each price carries its source and the time it was retrieved, on screen, in the copy and in the token's metadata.
  for (const { code } of supportedLocales) assert.ok(/\{source\}/.test(catalog(code).priceSource) && /\{time\}/.test(catalog(code).priceSource), `${code}: the price line lost its source or its time`);
  assert.match(script, /source: PRICE_SOURCE,\s*checkedAt: new Date\(\)\.toISOString\(\),/);
  assert.match(script, /checkedAt: c\.pricing\.checkedAt \|\| null/);
  assert.match(template, /<b v-tip="\$t\('tcgScreen\.priceTip'\)" class="bz-metric"/);
  assert.match(template, /\{\{ priceSourceLine \}\}[\s\S]*?tcgScreen\.priceBasis/);
});

test("nothing is asked of the price service until the owner turns it on, and the step is named before the request leaves", async () => {
  // Off by default: a reading with the lookup off sends nothing outside and says why there is no price.
  const off = loadScreen({ fetch: service(() => assert.fail("the price service was called with the lookup off")) });
  await off.state.analyzeCard();
  assert.equal(off.timeline.some(([kind, url]) => kind === "fetch" && /pokemontcg/.test(url)), false);
  assert.equal(off.state.scannedCard.value.pricing.status, "off");
  assert.equal(off.state.canLookUp.value, true, "a price that was not asked for can be asked for on the owner's click");
  // On: the screen says it is asking pokemontcg.io, then asks; the local auth header never goes there.
  let headers;
  const on = loadScreen({ fetch: async (url, options) => {
    if (url.startsWith("https://api.pokemontcg.io/")) headers = options?.headers;
    return service(() => reply({ totalCount: 1, data: [{ id: "sv3-125", name: "Example Card ex", set: { name: "Set One" }, tcgplayer: { url: "https://example.invalid", prices: { holofoil: { low: 1, high: 3, market: 2 } } } }] }))(url);
  } });
  on.state.setPriceLookup(true);
  assert.deepEqual(on.saved.at(-1), ["tcg-analysis-price-lookup", true]);
  await on.state.analyzeCard();
  const announced = on.timeline.findIndex(([kind, text]) => kind === "status-update" && text === en.stepPrices);
  const asked = on.timeline.findIndex(([kind, url]) => kind === "fetch" && url.startsWith("https://api.pokemontcg.io/"));
  assert.ok(announced >= 0 && asked > announced, "the price request left before the screen named it");
  assert.equal(headers, undefined, "the local service's credentials were sent to the price service");
  const result = on.timeline.find(([kind]) => kind === "card-scanned")[1];
  assert.equal(result.pricing.variants[0].market, 2);
  assert.ok(result.pricing.checkedAt && result.pricing.source, "the saved price has no source or time");
  // The page names the host and what is sent, beside the switch and beside the button that asks later.
  assert.equal((template.match(/tcgScreen\.priceSends/g) || []).length, 2);
  for (const { code } of supportedLocales) assert.match(catalog(code).priceSends, /api\.pokemontcg\.io/);
});

test("a failed price request is not told as a missing price, and several printings never yield one price", async () => {
  const down = loadScreen({ fetch: service(async () => { throw new TypeError("Failed to fetch"); }) });
  down.state.setPriceLookup(true);
  await down.state.analyzeCard();
  assert.equal(down.state.scannedCard.value.pricing.status, "unreachable");
  assert.equal(down.state.priceReason.value, en.priceUnreachable);
  assert.equal(down.state.canLookUp.value, true);
  const several = loadScreen({ fetch: service(() => reply({ totalCount: 2, data: [
    { id: "sv3-125", name: "Example Card ex", set: { name: "Set One" }, tcgplayer: { prices: { holofoil: { market: 1000 } } } },
    { id: "svp-077", name: "Example Card ex", set: { name: "Set Two" }, tcgplayer: { prices: { normal: { market: 1 } } } },
  ] })) });
  several.state.setPriceLookup(true);
  await several.state.analyzeCard();
  assert.equal(several.state.scannedCard.value.pricing.variants, undefined);
  assert.deepEqual(several.state.priceCandidates.value.map((c) => [c.set, c.code]), [["Set One", "sv3-125"], ["Set Two", "svp-077"]]);
  // The printing cannot be confirmed on this screen: the candidates are listed, none is offered as a choice.
  const candidates = template.slice(template.indexOf('v-for="candidate in priceCandidates"'), template.indexOf("</ul>", template.indexOf('v-for="candidate in priceCandidates"')));
  assert.doesNotMatch(candidates, /@click|<button|<input/);
  assert.match(en.markUnconfirmed, /not confirmed/);
});

test("a reading that could not run is said as such: no card is laid out and nothing is saved", async () => {
  const failed = loadScreen({ fetch: async (url) => (url.endsWith("/vision/analyze") ? reply({}, 500) : assert.fail(url)) });
  await failed.state.analyzeCard();
  assert.equal(failed.state.scannedCard.value, null);
  assert.equal(failed.state.scanError.value, en.errorReading);
  // The vision model missing (409 model_missing) is a download, said in the shared words.
  const missing = loadScreen({ fetch: async (url) => (url.endsWith("/vision/analyze") ? reply({ error: "Vision model not found at /Users/someone/bonzai-models/vision", code: "model_missing" }, 409) : assert.fail(url)) });
  await missing.state.analyzeCard();
  assert.equal(missing.state.scanError.value, workflowFailureMessages.en.workflowFailure.missingFile);
  assert.equal(missing.state.scanErrorDetail.value, "Vision model not found at /Users/someone/bonzai-models/vision");
  assert.equal(failed.state.stage.value, "failed");
  assert.equal(failed.timeline.some(([kind]) => kind === "card-scanned"), false);
  const unreachable = loadScreen({ fetch: async () => { throw new TypeError("Failed to fetch"); } });
  await unreachable.state.analyzeCard();
  assert.equal(unreachable.state.scanError.value, en.errorUnreachable);
});

test("tokenizing is offered only with a reading and a wallet, and only opens the form", async () => {
  const screen = loadScreen({ fetch: service(() => assert.fail("no price was asked for")) });
  assert.equal(screen.state.canMint.value, false, "offered with no card");
  await screen.state.analyzeCard();
  assert.equal(screen.state.canMint.value, false, "offered with no wallet connected");
  screen.wallet.isConnected = true;
  assert.equal(screen.state.canMint.value, true);
  const calls = screen.timeline.length;
  screen.state.mintCard();
  assert.equal(screen.state.showMintModal.value, true);
  assert.equal(screen.timeline.length, calls, "minting did more than open the form");
  assert.equal(screen.state.mintGeneration.value.metadata.grading.estimate, true);
  // Not a disabled "unavailable" option: absent when it cannot be made, held only while a price lookup runs, with why.
  assert.match(template, /<button v-if="canMint" v-tip="pricingBusy \? \$t\('tcgScreen\.tokenizeBusyTip'\) : \$t\('tcgScreen\.tokenizeTip'\)"[^>]*:disabled="pricingBusy"/);
});

test("the screen draws from the design tokens only and spaces its sections as one page", () => {
  assert.equal(/\sstyle="/.test(template), false, "an inline style escapes the themes");
  assert.equal(/#[0-9a-fA-F]{3,8}\b|rgba?\(|gradient\(/.test(style), false, "a colour or a gradient written by hand");
  assert.match(style, /prefers-reduced-motion: reduce/);
  assert.match(style, /:focus-visible \{ outline: 2px solid var\(--bz-accent\)/);
  assert.match(style, /container-type: inline-size/);
  assert.match(style, /:root\[data-theme|var\(--bz-fg-mid\)/);
  // Sections 32px apart, 48px on wide views; a title sits closer to its content than to the section above.
  assert.match(style, /\.tcg-page \{ display: grid; gap: var\(--bz-space-6\);/);
  assert.match(style, /@container \(min-width: 901px\) \{\s*\.tcg-page \{ gap: var\(--bz-space-7\); \}/);
  // A title stands 12px over its body, the items of a body 16px apart; no negative margin pulls a list onto its title.
  assert.match(style, /\.tcg-section \{ display: grid; gap: var\(--bz-space-3\);/);
  assert.match(style, /\.tcg-section__body \{ display: grid; gap: var\(--bz-space-4\);/);
  assert.doesNotMatch(style, /margin[a-z-]*: calc\(-1/);
  for (const [, body] of template.matchAll(/<\/h3>\s*<div class="([a-z_-]+)"/g)) assert.ok(["tcg-section__body", "tcg-choices"].includes(body), `a section body outside the wrapper: ${body}`);
  // No model name in the screen: a missing model is listed by the team as a download requirement.
  assert.equal(/\{\{[^}]*(model|skill)\b[^}]*\}\}/i.test(template), false);
});

test("controls that can be held back say why, and figures and marks say what they mean", () => {
  for (const [, tag] of template.matchAll(/(<button\b[^>]*>)\s*<span[^>]*class="material-symbols-outlined[^>]*>[^<]*<\/span>\s*<\/button>/g)) {
    assert.match(tag, /aria-label=/, `no accessible name: ${tag}`);
    assert.match(tag, /v-tip=/, `no tooltip: ${tag}`);
  }
  for (const [tag] of template.matchAll(/<button\b[^>]*:disabled=[^>]*>/g)) assert.match(tag, /v-tip=/, `a control that can be disabled does not say why: ${tag}`);
  for (const [tag] of template.matchAll(/<b\b[^>]*class="bz-metric"[^>]*>/g)) assert.match(tag, /v-tip=/, `a figure does not say what it counts: ${tag}`);
  assert.match(template, /v-for="mark in marks"[^>]*v-tip="mark\.tip"/);
});

test("earlier readings and the price choice are kept through the app's settings store, without the full photos", () => {
  // The bridge offers store.get / store.set; a call to a method it does not have saves nothing and loses the history.
  assert.doesNotMatch(script, /electronAPI\?\.store(Get|Set)\b/);
  assert.match(script, /const store = window\.electronAPI\?\.store;\s*const stored = await store\?\.get\?\.\(STORE_KEY\);/);
  assert.match(script, /priceLookup\.value = \(await store\?\.get\?\.\(PRICE_CHOICE_KEY\)\) === true;/);
  assert.match(script, /window\.electronAPI\?\.store\?\.set\?\.\(PRICE_CHOICE_KEY, priceLookup\.value\)/);
  // Twenty full-size photos would weigh down the settings file: the saved reading keeps its thumbnail.
  assert.match(script, /scanHistory\.value\.map\(\(\{ fullImage, frontBase64, \.\.\.entry \}\) => entry\)/);
  assert.match(script, /frontPreview\.value = entry\.fullImage \|\| entry\.thumbnail;/);
});

test("a failure is said in the screen's language; the service's own words wait in a tooltip", () => {
  // The vision and download services answer in English: their words never stand in the screen's sentence.
  assert.doesNotMatch(script, /: e\.message;/, "the service's English reaches the screen");
  assert.match(script, /import \{ screenError, serviceFailure, responseFailure, failureText, failureDetail \} from "\.\/serviceError\.js";/);
  assert.doesNotMatch(script, /const (?:screenError|serviceDetail) =/, "a second copy of the shared failure rules");
  assert.match(script, /scanError\.value = unreachable \? i18n\.t\("tcgScreen\.errorUnreachable"\) : failureText\(e, "tcgScreen\.errorReading"\);\s*scanErrorDetail\.value = failureDetail\(e\);/);
  assert.match(script, /downloadStatus\.value = i18n\.t\("tcgScreen\.downloadFailed"\);\s*downloadDetail\.value = failureDetail\(e\);/);
  for (const { code } of supportedLocales) for (const [key, value] of Object.entries(catalog(code))) assert.doesNotMatch(value, /\{(?:message|status|error)\}/, `${code}: tcgScreen.${key} puts a service's words or a status on the screen`);
  for (const { code } of supportedLocales) assert.equal(catalog(code).downloadError, undefined, `${code}: a download sentence carrying the raw message`);
  assert.match(template, /<p v-tip="stage === 'failed' \? scanErrorDetail : null" class="tcg-now" :tabindex="stage === 'failed' && scanErrorDetail \? 0 : null">/);
  assert.match(template, /<p v-tip="downloadDetail" :tabindex="downloadDetail \? 0 : null">/);
});

test("one filled button at a time, a grade in the reader's numbers, and surfaces that show in light", () => {
  // While the camera is open, Capture is the strong action and choosing a photo steps back.
  assert.match(template, /<button type="button" class="bz-btn" :class="\{ 'bz-btn--primary': !cameraActive \}" @click="pickFile">/);
  // A band such as 8.5 reads 8,5 in French.
  assert.match(template, /\{\{ gradeFigure\(scannedCard\.grading\.grade\) \}\}/);
  assert.match(script, /new Intl\.NumberFormat\(i18n\.state\.locale, \{ maximumFractionDigits: 1 \}\)/);
  assert.match(style, /\.tcg-band \.bz-metric \{ font-size: var\(--bz-type-metric\); line-height: var\(--bz-leading-metric\); \}/);
  // Panel is white on a near-white canvas in light: hover and notices need a surface that shows.
  assert.match(style, /\.tcg-tool:hover \{ background: var\(--bz-raised\);/);
  assert.match(style, /\.tcg-notice \{[^}]*background: var\(--tcg-tint, var\(--bz-info-soft\)\);/);
  assert.doesNotMatch(style, /max-width: \d+ch/);
});

test("a grade keeps the reader's decimal mark wherever it shows, saved readings included", () => {
  const helpers = script.slice(script.indexOf("const gradeFigure"), script.indexOf("const API_BASE"));
  const make = new Function("i18n", `${helpers}; return { gradeFigure, gradeText };`);
  const { gradeFigure, gradeText } = make({ state: { locale: "fr" } });
  assert.equal(gradeFigure("8.5"), "8,5");
  assert.equal(gradeFigure("10"), "10");
  // A reading saved before today carries "8.5 NM MT+": the number follows the reader and the band name is dropped.
  assert.equal(gradeText("8.5 NM MT+"), "8,5");
  assert.equal(gradeText("8.5"), "8,5");
  assert.equal(gradeText("Gem Mint"), "");
  assert.match(script, /markEstimate", \{ grade: gradeFigure\(card\.grading\.grade\) \}/);
  assert.match(script, /const grade = gradeText\(entry\.grade\);\s*return \[entry\.date, grade \? i18n\.t\("tcgScreen\.markEstimate", \{ grade \}\)/);
});

test("a grade is \"estimate N of 10\": no grader's band names, and \"not a grade\" is said once, beside the figure", () => {
  // Band names (Gem Mint, NM MT+…) are a grading company's vocabulary: next to a 10 they contradict "not a grade".
  assert.doesNotMatch(script, /Pristine|Gem Mint|NM MT|EX MT|VG EX|label: "(?:Mint|Good|Fair|Poor)"/);
  assert.doesNotMatch(source, /grading\.label|g\.label/);
  assert.match(template, /<strong>\{\{ \$t\('tcgScreen\.bandOf'\) \}\}<\/strong>/);
  for (const { code } of supportedLocales) assert.match(catalog(code).markEstimate, /\{grade\}.*10|10.*\{grade\}/, `${code}: the estimate does not say its scale`);
  assert.equal(catalog("en").markEstimate, "estimate {grade} of 10");
  // The statement stands once, in the condition section; the headline and the band's tooltip no longer repeat it.
  const says = (text) => /not a grade|professional|not an appraisal/i.test(text);
  assert.deepEqual(Object.entries(en).filter(([, text]) => says(text)).map(([key]) => key), ["conditionBasis"]);
  assert.match(template, /<p class="tcg-help">\{\{ \$t\('tcgScreen\.conditionBasis'\) \}\}<\/p>/);
});

test("a detail is shown only when it was read: an unread retreat cost is not 0 and an unread ink well is not \"No\"", async () => {
  const pokemon = script.slice(script.indexOf("function buildPokemonDetails"), script.indexOf("function buildYugiohDetails"));
  const lorcana = script.slice(script.indexOf("function buildLorcanaDetails"), script.indexOf("// Fallback zones"));
  const run = (body, name) => new Function(`${body}; return ${name};`)();
  const retreat = (fields) => run(pokemon, "buildPokemonDetails")(fields).find((d) => d.label === "Retreat Cost");
  assert.equal(retreat({ NAME: "Example" }), undefined);
  assert.equal(retreat({ RETREAT: "none" }), undefined);
  assert.deepEqual(retreat({ RETREAT: "2" }), { label: "Retreat Cost", value: "2 Colorless" });
  const inkable = (fields) => run(lorcana, "buildLorcanaDetails")(fields).find((d) => d.label === "Inkable");
  assert.equal(inkable({}), undefined);
  assert.deepEqual(inkable({ INKABLE: "yes" }), { label: "Inkable", value: "Yes" });
  assert.deepEqual(inkable({ INKABLE: "no" }), { label: "Inkable", value: "No" });
  // "Colorless" is named from the catalog in the reader's language.
  const { state } = loadScreen({ fetch: async () => assert.fail("no request") });
  assert.equal(state.detailValue("2 Colorless"), "2 Colorless");
  assert.equal(tcgScreenMessages.fr.tcgScreen.vColorless.replace("{n}", "2"), "2 incolore");
});

test("the token form opens with the reading named in the screen's language", () => {
  assert.doesNotMatch(script, /`TCG Analysis:|"Unknown Game"/);
  assert.match(script, /mintPrompt\.value = i18n\.t\("tcgScreen\.mintPrompt", \{ card: /);
  for (const { code } of supportedLocales) assert.match(catalog(code).mintPrompt, /\{card\}/, code);
});
