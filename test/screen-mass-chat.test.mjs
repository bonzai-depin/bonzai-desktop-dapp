import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as vue from "vue";
import { parse } from "@vue/compiler-sfc";
import { massChatScreenMessages } from "../src/i18n/screen-mass-chat.js";
import { featureMessages } from "../src/i18n/features.js";
import { supportedLocales } from "../src/i18n/messages.js";
import { workflowFailureMessages } from "../src/i18n/workflow-failures.js";
import { taskCall } from "../src/services/heldRun.js";

const source = readFileSync(new URL("../src/components/skills/MassChatSkill.vue", import.meta.url), "utf8");
const template = source.slice(source.indexOf("<template>"), source.indexOf("<script>"));
const script = source.slice(source.indexOf("<script>"), source.indexOf("<style"));
const style = source.slice(source.indexOf("<style"));
const used = new Set([...source.matchAll(/['"`]massChatScreen\.([A-Za-z0-9]+)['"`]/g)].map((m) => m[1]));
const catalog = (code) => massChatScreenMessages[code]?.massChatScreen || {};

// The screen's own setup, with the device stubbed: no model is loaded and nothing leaves the test.
function mount(api) {
  const { descriptor } = parse(source);
  const code = descriptor.script.content.replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, "").replace("export default", "return");
  const mounted = [];
  const messages = { massChatScreen: catalog("en"), ...workflowFailureMessages.en };
  const i18n = { t: (key, params = {}) => String(key.split(".").reduce((value, part) => value?.[part], messages) ?? key).replace(/\{(\w+)\}/g, (_, n) => params[n] ?? `{${n}}`), number: (v) => String(v) };
  // The shared failure rules, as the screen imports them.
  const failureRules = new Function("i18n", `${readFileSync(new URL("../src/components/skills/serviceError.js", import.meta.url), "utf8").replace(/^import[^\n]*\n/m, "").replace(/^export /gm, "")}; return { screenError, serviceFailure, responseFailure, failureText, failureDetail };`)(i18n);
  const catalogue = [
    { filename: "big.gguf", name: "Big", size: "20 GB", filesizeBytes: 20e9, parameters: 30e9, context: 131072 },
    { filename: "small.gguf", name: "Small", size: "1 GB", filesizeBytes: 1e9, parameters: 1e9, context: 32768 },
    { filename: "absent.gguf", name: "Absent", size: "5 GB", filesizeBytes: 5e9, parameters: 8e9, context: 65536 },
  ];
  const bindings = { ...vue, onMounted: (fn) => mounted.push(fn), onBeforeUnmount: () => {}, window: { electronAPI: api }, listAllLLMs: () => catalogue, VueMarkdown: {}, vTip: {}, taskCall, i18n, ...failureRules, startGeneration: () => true, stopGeneration: () => {}, console: { warn() {}, error() {}, log() {} } };
  const entries = Object.entries(bindings).filter(([key]) => /^[A-Za-z_$][\w$]*$/.test(key) && key !== "default");
  const component = new Function(...entries.map(([key]) => key), code)(...entries.map(([, value]) => value));
  const state = component.setup({ skill: null }, { emit: () => {} });
  return { state, ready: Promise.all(mounted.map((fn) => fn())) };
}

test("the mass chat screen reads in the language of the screen, in all seven", () => {
  const keys = Object.keys(catalog("en"));
  assert.ok(keys.length > 0);
  for (const key of used) assert.ok(keys.includes(key), `massChatScreen.${key} is used by the screen and missing from the catalog`);
  for (const key of keys) assert.ok(used.has(key), `massChatScreen.${key} is in the catalog and no longer used: remove it`);
  for (const { code } of supportedLocales) for (const key of keys) assert.ok(String(catalog(code)[key] || "").trim(), `${code}: massChatScreen.${key} is empty`);
  for (const { code } of supportedLocales) {
    if (code === "en") continue;
    for (const key of keys) if (/\s/.test(catalog("en")[key])) assert.notEqual(catalog(code)[key], catalog("en")[key], `${code}: massChatScreen.${key} is still in English`);
  }
  const text = template
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<span[^>]*class="material-symbols-outlined[^>]*>[\s\S]*?<\/span>/g, "")
    .replace(/\{\{[\s\S]*?\}\}/g, "")
    .replace(/="[^"]*"/g, "")
    .replace(/<[^>]+>/g, "");
  assert.equal(text.replace(/[\s·]/g, ""), "", "text written in the template instead of the catalog");
  assert.doesNotMatch(script, /new Error\(\s*["'`]/, "an error sentence written in the script instead of the catalog");
  assert.doesNotMatch(script, /emit\(["']status-update["'],\s*["'`]/, "a status line written in the script instead of the catalog");
  assert.ok(template.includes('<div class="mass-chat-skill" :class="{ \'is-fullscreen\': isFullscreen }" data-i18n-skip>'), "the phrase bridge is not kept out");
  // What used to be composed in the template ("(0 / 119 selected)", "Run Mass Chat (0)") is one sentence per language.
  for (const { code } of supportedLocales) {
    assert.match(catalog(code).selectedOf, /\{total\}/, `${code}: the selection count lost its total`);
    assert.match(catalog(code).runCount, /\{count\}/, `${code}: the run button lost its count`);
  }
});

test("choosing among the models on this device is the screen, and nothing else is offered as a choice", async () => {
  // Model names are this screen's content. Only models whose file is on this device are listed, smallest first,
  // each a plain checkbox: no disabled option and no download here, a missing model is the workflow's download requirement.
  const { state, ready } = mount({ checkModel: async (file) => ({ exists: file !== "absent.gguf" }), store: { get: async (_k, d) => d } });
  await ready;
  assert.deepEqual(state.availableModels.value.map((m) => m.filename), ["small.gguf", "big.gguf"]);
  assert.match(template, /<input v-model="selectedModels" type="checkbox" :value="m\.filename" \/>/);
  assert.doesNotMatch(template.slice(template.indexOf('class="mass-models"')), /<input[^>]*:disabled/, "a model is offered as a choice that cannot be made");
  assert.doesNotMatch(script, /downloadModel|startDownload/, "the screen downloads models on its own");
  state.selectAll();
  assert.deepEqual(state.selectedModels.value, ["small.gguf", "big.gguf"]);
  assert.equal(state.runLabel.value, catalog("en").runCount.replace("{count}", "2"));
  state.clearSelection();
  assert.deepEqual(state.selectedModels.value, []);
  assert.match(template, /class="mass-count"[\s\S]*?<b class="bz-metric">\{\{ selectedModels\.length \}\}<\/b>/, "the count selected is not a figure");
  // With no model on the device the screen points to the download requirement by its own name, in every language.
  for (const { code } of supportedLocales) {
    assert.ok(catalog(code).nowNoModels.includes(featureMessages[code].create.downloadRequired), `${code}: the empty screen does not name the download requirement`);
  }
  assert.match(template, /<section v-if="availableModels\.length" class="mass-section">\s*<header class="mass-section__head">\s*<h3><label for="mass_prompt">/, "a question is offered with no model to ask");
});

test("the question leaving this device is said before it leaves", async () => {
  // With remote routing on, the stream of every local name is answered by the one remote model: the screen says so first.
  const { state, ready } = mount({ checkModel: async () => true, openRouter: { status: async () => ({ active: true, model: "provider/remote-model" }), onChanged: () => () => {} } });
  await ready;
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(state.remoteModel.value, "provider/remote-model");
  assert.match(template, /<p v-if="remoteModel" class="mass-notice is-warning" role="status">/);
  for (const { code } of supportedLocales) assert.ok(catalog(code).remoteNotice.includes("{model}"), `${code}: the notice does not name the remote model`);
  const local = mount({ checkModel: async () => true, openRouter: { status: async () => ({ active: false, model: "provider/remote-model" }) } });
  await local.ready;
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(local.state.remoteModel.value, "", "a local comparison is announced as remote");
});

test("figures say what they measure, and nothing promises what the team cannot yet deliver", async () => {
  const { state, ready } = mount({ checkModel: async () => true });
  await ready;
  // Speed and time include loading the model today: the label and the tooltip say so rather than claim generation speed.
  assert.match(catalog("en").speed, /loading included/);
  assert.match(catalog("en").speedTip, /loading included/);
  assert.match(catalog("en").durationTip, /loading the model included/);
  // A model still writing is not counted as having answered.
  state.results.value = [
    { filename: "a", modelname: "A", status: "done", response: "Yes", error: null },
    { filename: "b", modelname: "B", status: "running", response: "Partial", error: null },
    { filename: "c", modelname: "C", status: "error", response: "", error: "Failed" },
  ];
  assert.deepEqual(state.figures.value.map((f) => [f.key.split(".")[1], f.value]), [["figureAsked", 3], ["figureAnswered", 1], ["figureFailed", 1]]);
  // No vote, no winner, no "best" or "fastest": a recorded preference and honest speed are listed as missing.
  assert.doesNotMatch(template, /vote\(/, "a vote control is offered while preferences are not recorded");
  for (const [key, value] of Object.entries(catalog("en"))) assert.doesNotMatch(value, /\b(best|fastest|winner|vote)\b/i, `massChatScreen.${key} promises a judgement the team cannot make`);
});

test("the screen draws from the design tokens only", () => {
  assert.equal(/\sstyle="/.test(template), false, "an inline style escapes the themes");
  assert.equal(/#[0-9a-fA-F]{3,8}\b|rgba?\(|gradient\(/.test(style), false, "a colour or a gradient written by hand");
  assert.match(style, /prefers-reduced-motion: reduce/);
  assert.match(style, /:focus-visible \{ outline: 2px solid var\(--bz-accent\)/);
  assert.match(style, /container-type: inline-size/);
  // Sections stand apart: 32px, and 48px on a wide page.
  assert.match(style, /\.mass-page \{ display: grid; gap: var\(--bz-space-6\)/);
  assert.match(style, /@container \(min-width: 900px\) \{\s*\.mass-page \{ gap: var\(--bz-space-7\); \}/);
});

test("icon-only controls are named, controls that can be held back say why, and figures say what they count", () => {
  for (const [, tag] of template.matchAll(/(<button\b[^>]*>)\s*<span[^>]*class="material-symbols-outlined[^>]*>[^<]*<\/span>\s*<\/button>/g)) {
    assert.match(tag, /aria-label=/, `no accessible name: ${tag}`);
    assert.match(tag, /v-tip=/, `no tooltip: ${tag}`);
  }
  for (const [tag] of template.matchAll(/<(button|textarea)\b[^>]*:disabled=[^>]*>/g)) assert.match(tag, /v-tip=/, `a control that can be disabled does not say why: ${tag}`);
  assert.match(template, /v-for="figure in figures"[^>]*v-tip="\$t\(figure\.tipKey\)"/);
  assert.match(template, /v-tip="\$t\('massChatScreen\.speedTip'\)"/);
  assert.match(template, /v-tip="\$t\('massChatScreen\.durationTip'\)"/);
  assert.match(template, /v-tip="\$t\(statusMark\(r\)\.tipKey\)"/);
});

test("an answer is named by the model that wrote it, and only a local answer carries speed on this device", async () => {
  // With remote routing on, the main process sends every question to the remote model: naming the answer after the
  // local model selected, or showing a speed measured around a remote call, would tell the reader something false.
  let chats = 0;
  const api = {
    checkModel: async () => true,
    store: { get: async (_k, d) => d, set: async () => {} },
    openRouter: { status: async () => ({ active: true, model: "provider/remote-model" }), onChanged: () => () => {} },
    loadModel: async () => ({ ok: true, remote: true }),
    zhcChatStream: async () => { chats += 1; if (chats === 2) throw new Error("HTTP 429: Too Many Requests"); return "An answer."; },
    onZhcChatToken: () => () => {},
  };
  const { state, ready } = mount(api);
  await ready;
  await new Promise((resolve) => setTimeout(resolve, 0));
  state.selectAll();
  state.prompt.value = "Why is the sky blue?";
  await state.runMassChat();
  const [first, second] = state.results.value;
  assert.equal(first.status, "done");
  assert.equal(first.answeredBy, "provider/remote-model");
  assert.equal(state.answerer(first), "provider/remote-model");
  assert.match(template, /<strong>\{\{ answerer\(r\) \}\}<\/strong>\s*<small v-if="r\.answeredBy">\{\{ \$t\('massChatScreen\.inPlaceOf', \{ model: r\.modelname \}\) \}\}<\/small>/);
  assert.match(template, /<dl v-if="r\.status === 'done' && !r\.answeredBy" class="mass-figures mass-figures--answer">/, "a remote answer shows a speed on this device");
  assert.match(script, /if \(!r\.answeredBy\) lines\.push\(/, "the export gives a remote answer a speed on this device");
  assert.match(script, /lines\.push\(`## \$\{answerer\(r\)\}`\)/, "the export names an answer after the local model");
  // A failure is said in the screen's language; the engine's own words wait in the tooltip.
  assert.equal(second.status, "error");
  assert.equal(second.error, catalog("en").errorAnswer);
  assert.equal(second.errorDetail, "HTTP 429: Too Many Requests");
  assert.match(template, /<p v-if="r\.status === 'error'" v-tip="r\.errorDetail \|\| ''" class="mass-notice is-error" role="alert" :tabindex="r\.errorDetail \? 0 : null">/);
  for (const { code } of supportedLocales) assert.ok(catalog(code).nowDoneRemote.includes("{model}") && catalog(code).inPlaceOf.includes("{model}"), `${code}: a remote answer is not named`);
});

test("section titles take the item-title role, sit 12px over what they name, and no margin pulls a list closer", () => {
  assert.match(style, /\.mass-section__head h3 \{ font-family: var\(--bz-font-body\); font-size: var\(--bz-type-item-title\); line-height: var\(--bz-leading-item-title\); font-weight: var\(--bz-weight-strong\); color: var\(--bz-fg\); \}/);
  assert.match(style, /\.mass-section \{ display: grid; gap: var\(--bz-space-3\);/);
  assert.doesNotMatch(style, /margin[^;]*calc\(-1/, "a negative margin pulls a list into its title");
  // In the light theme panel and card are white on a near-white canvas: hover and notices need a surface or a tint that shows.
  assert.doesNotMatch(style, /var\(--bz-panel\)|var\(--bz-card\)/);
  assert.match(style, /\.mass-line--model:hover \{ background: var\(--bz-raised\); \}/);
  assert.match(style, /\.mass-notice\.is-error \{ --mass-tone: var\(--bz-danger\); --mass-tint: var\(--bz-danger-soft\); \}/);
  assert.doesNotMatch(style, /max-width: \d+ch/, "running text set wider or narrower than the measure");
});

test("headline figures use the metric role of DESIGN.md, as on every workflow screen", () => {
  // One size for every workflow's headline figures: a screen set apart at 28px reads as a different product.
  assert.match(style, /\.mass-figure dd b \{ font-size: var\(--bz-type-metric\); line-height: var\(--bz-leading-metric\);/);
  assert.doesNotMatch(style, /dd b \{[^}]*font-size: var\(--bz-type-28\)/);
});

test("a missing image model is a download requirement, never fetched from the screen", () => {
  // One set of failure rules for every workflow screen.
  assert.match(script, /import \{ screenError, responseFailure, failureText, failureDetail \} from "\.\/serviceError\.js";/);
  assert.doesNotMatch(script, /const (?:screenError|serviceDetail) =/, "a second copy of the shared failure rules");
  assert.match(script, /auto_download: false,/);
  assert.match(script, /throw responseFailure\('massChatScreen\.errorImage', imgRes, body\);/);
  assert.match(script, /result\.imageError = failureText\(e, 'massChatScreen\.errorImage'\);\s*result\.imageErrorDetail = failureDetail\(e\);/);
});
