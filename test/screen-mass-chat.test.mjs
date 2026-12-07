import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as vue from "vue";
import { parse } from "@vue/compiler-sfc";
import { massChatScreenMessages } from "../src/i18n/screen-mass-chat.js";
import { featureMessages } from "../src/i18n/features.js";
import { supportedLocales } from "../src/i18n/messages.js";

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
  const i18n = { t: (key, params = {}) => String(catalog("en")[key.split(".")[1]] ?? key).replace(/\{(\w+)\}/g, (_, n) => params[n] ?? `{${n}}`), number: (v) => String(v) };
  const catalogue = [
    { filename: "big.gguf", name: "Big", size: "20 GB", filesizeBytes: 20e9, parameters: 30e9, context: 131072 },
    { filename: "small.gguf", name: "Small", size: "1 GB", filesizeBytes: 1e9, parameters: 1e9, context: 32768 },
    { filename: "absent.gguf", name: "Absent", size: "5 GB", filesizeBytes: 5e9, parameters: 8e9, context: 65536 },
  ];
  const bindings = { ...vue, onMounted: (fn) => mounted.push(fn), onBeforeUnmount: () => {}, window: { electronAPI: api }, listAllLLMs: () => catalogue, VueMarkdown: {}, vTip: {}, i18n, startGeneration: () => true, stopGeneration: () => {}, console: { warn() {}, error() {}, log() {} } };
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
