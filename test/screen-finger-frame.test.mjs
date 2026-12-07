import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fingerFrameScreenMessages } from "../src/i18n/screen-finger-frame.js";
import { supportedLocales } from "../src/i18n/messages.js";
import { featureMessages } from "../src/i18n/features.js";

const source = readFileSync(new URL("../src/components/skills/FingerFrameSkill.vue", import.meta.url), "utf8");
const template = source.slice(source.indexOf("<template>"), source.indexOf("<script>"));
const script = source.slice(source.indexOf("<script>"), source.indexOf("<style"));
const style = source.slice(source.indexOf("<style"));
const used = new Set([...source.matchAll(/['"`]fingerFrameScreen\.([A-Za-z]+)['"`]/g)].map((m) => m[1]));
const catalog = (code) => fingerFrameScreenMessages[code]?.fingerFrameScreen || {};

test("the finger frame screen reads in the language of the screen, in all seven", () => {
  const keys = Object.keys(catalog("en"));
  assert.ok(keys.length > 0);
  for (const key of used) assert.ok(keys.includes(key), `fingerFrameScreen.${key} is used by the screen and missing from the catalog`);
  for (const key of keys) assert.ok(used.has(key), `fingerFrameScreen.${key} is in the catalog and no longer used: remove it`);
  for (const { code } of supportedLocales) for (const key of keys) assert.ok(String(catalog(code)[key] || "").trim(), `${code}: fingerFrameScreen.${key} is empty`);
  // A sentence left in English in another language's screen is a defect: every sentence is translated.
  for (const { code } of supportedLocales) {
    if (code === "en") continue;
    for (const key of keys) if (/\s/.test(catalog("en")[key])) assert.notEqual(catalog(code)[key], catalog("en")[key], `${code}: fingerFrameScreen.${key} is still in English`);
  }
  // No sentence is written in the template itself, nor in the script outside the prompt sent to the model.
  const text = template
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<span[^>]*class="material-symbols-outlined[^>]*>[\s\S]*?<\/span>/g, "")
    .replace(/\{\{[\s\S]*?\}\}/g, "")
    .replace(/<[^>]+>/g, "");
  assert.equal(text.replace(/\s/g, ""), "", "text written in the template instead of the catalog");
  assert.doesNotMatch(script, /new Error\(\s*["'`]/, "an error sentence written in the script instead of the catalog");
  assert.doesNotMatch(script, /setStage\(\s*["'`]/, "a step name written in the script instead of the catalog");
  // The phrase bridge of older screens must not translate this screen a second time.
  assert.ok(template.includes('<div class="finger" data-i18n-skip>'), "the phrase bridge is not kept out");
});

test("the screen shows no model name and draws from the design tokens only", () => {
  // The render is chosen as fast or quality; which model serves it is a download requirement of the workflow, not a label here.
  assert.doesNotMatch(template, /LTX|Wan\s*2|MediaPipe/i, "a model name is printed on the screen");
  for (const { code } of supportedLocales) assert.doesNotMatch(Object.values(catalog(code)).join("\n"), /LTX|Wan\s*2|MediaPipe/i, `${code}: a model name is in the catalog`);
  assert.equal(/\{\{[^}]*(model|skill)[^}]*\}\}/i.test(template), false, "a model or skill name is printed on the screen");
  // The requirement itself still reaches the workflow, which lists a missing model as a download.
  assert.match(script, /emit\('model-requirements-change', \{\s*workflowId: 'finger-frame-director-v1\.0\.0', keys: \[value === 'quality' \? 'video_quality' : 'video_fast', 'hand_tracking'\]/);
  assert.equal(/\sstyle="/.test(template), false, "an inline style escapes the themes");
  assert.equal(/#[0-9a-fA-F]{3,8}\b|rgba?\(|gradient\(/.test(style), false, "a colour or a gradient written by hand");
  assert.match(style, /prefers-reduced-motion: reduce/);
  assert.match(style, /container-type: inline-size/);
  assert.match(style, /:focus-visible \{ outline: 2px solid var\(--bz-accent\)/);
});

test("icon-only controls are named, and a control that can be disabled says why", () => {
  for (const [, tag] of template.matchAll(/(<button\b[^>]*>)\s*<span[^>]*class="material-symbols-outlined[^>]*>[^<]*<\/span>\s*<\/button>/g)) {
    assert.match(tag, /aria-label=/, `no accessible name: ${tag}`);
    assert.match(tag, /v-tip=/, `no tooltip: ${tag}`);
  }
  for (const [tag] of template.matchAll(/<(?:button|fieldset)\b[^>]*:disabled=[^>]*>/g)) assert.match(tag, /v-tip=/, `disabled without a reason: ${tag}`);
  // The picture is named for a reader who cannot see it.
  assert.match(template, /<video[^>]*:aria-label="stageLabel"/);
});

test("a run never fetches the hand-tracking model: it is a download requirement, and without it the run is refused in words", () => {
  // A network action happens only when the person asks for it: the hand model comes through Download Required, with the render's model.
  const flagship = readFileSync(new URL("../src/skills/flagship.js", import.meta.url), "utf8");
  const entry = flagship.match(/\n  hand_tracking: \{([\s\S]*?)\n  \},/)?.[1] || "";
  assert.match(entry, /type: "vision",/, "the requirement is not one the workflow checks and fetches through the planner");
  assert.match(entry, /pipeline: "hand_tracking",/);
  assert.match(flagship, /"finger-frame-director-v1\.0\.0": \["video_fast", "hand_tracking"\],/);
  const service = readFileSync(new URL("../src/server/finger_frame_workflow.py", import.meta.url), "utf8");
  assert.doesNotMatch(service, /urllib|urlretrieve|requests\./, "the workflow can still reach the network on its own");
  // With the download gone from the run, so is the screen's warning about it.
  assert.doesNotMatch(source, /networkNotice|storage\.googleapis\.com|finger-network/);
  for (const { code } of supportedLocales) assert.equal(catalog(code).networkNotice, undefined, `${code}: the notice of a download that no longer happens`);
  // The service's refusal is a code; the screen says it in the reader's language and points at the panel by its name there.
  assert.match(script, /if \(payload\.code === "model_missing"\) throw screenError\("fingerFrameScreen\.errorHandModel"\);/);
  for (const { code } of supportedLocales) {
    const panel = featureMessages[code].create.downloadRequired;
    assert.ok(catalog(code).errorHandModel.includes(panel), `${code}: the sentence does not name "${panel}"`);
  }
});

test("coverage is a figure with its computation, and under half the effect is named partial", () => {
  // Delivered needs the frame tracked in at least half of the clip; below, the result is shown as partial with its figure.
  assert.match(script, /const DELIVERED_COVERAGE = 0\.5;/);
  assert.match(script, /coverage\.value < DELIVERED_COVERAGE \? "partial" : "done"/);
  // The figure is the one the run returned, never one made up when it is absent.
  assert.match(script, /typeof analysis\.value\?\.coverage === "number" \? analysis\.value\.coverage : null/);
  assert.match(template, /<dl v-if="coverageFigure && !running"/);
  assert.match(template, /v-tip="\$t\('fingerFrameScreen\.coverageTip'\)"[^>]*>\s*<dd><b class="bz-metric">\{\{ coverageFigure \}\}<\/b>/);
  for (const { code } of supportedLocales) assert.match(catalog(code).coverageTip, /50/, `${code}: the tooltip does not give the threshold`);
  // The headline never says "delivered": the screen cannot check the composite's length, only its coverage.
  assert.doesNotMatch(catalog("en").stateDone, /delivered/i);
});

test("the screen promises nothing the effect does not do", () => {
  // No transitions, no integration of the insert (occlusion, blur, colour match), no outline choice: none of them exists.
  for (const { code } of supportedLocales) assert.doesNotMatch(Object.values(catalog(code)).join("\n"), /transition|seamless|occlusion|outline|contour|переход|转场|전환|トランジション/i, `${code}: a promise the effect does not keep`);
  // A failed run shows no result: the state is "not created" and nothing is offered to save.
  assert.match(script, /if \(error\.value\) return "failed";/);
  assert.match(template, /<button v-if="resultPath"[^>]*@click="saveResult"/);
  // One way to choose the first clip, not two.
  assert.equal([...template.matchAll(/@click="selectVideo"/g)].length, 2);
  assert.match(template, /<div v-if="sourcePath" class="finger-actions">/);
});

test("one filled button at a time: while a result is looked at, saving it is a quiet action", () => {
  // Two filled buttons on one screen compete; the run stays the one strong action, saving sits beside Replace.
  assert.match(template, /<button v-if="resultPath" type="button" class="bz-btn bz-btn--ghost" @click="saveResult">/);
  assert.equal((template.match(/bz-btn--primary|bz-btn--agent-cta/g) || []).length, 1, "more than one filled button");
});

test("the form's title sits 12px over its fields, and the run is a group 24px below them", () => {
  assert.match(template, /<h3>\{\{ \$t\('fingerFrameScreen\.formTitle'\) \}\}<\/h3>\s*<div class="finger-form__body">\s*<fieldset/);
  assert.match(style, /\.finger-form \{ margin-top: var\(--bz-space-6\); display: grid; gap: var\(--bz-space-3\); min-width: 0; \}/);
  assert.match(style, /\.finger-form__body \{ display: grid; gap: var\(--bz-space-5\); min-width: 0; \}/);
  assert.doesNotMatch(style, /max-width: \d+ch;[^}]*font-size: var\(--bz-type-label\)/, "running text set wider than the measure");
  // Panel and card are white on a near-white canvas in the light theme: hover and the notice need a surface that shows.
  assert.match(style, /\.finger-drop:hover \{ background: var\(--bz-raised\); \}/);
  assert.match(style, /\.finger-notice \{[^}]*background: var\(--bz-danger-soft\);/);
});

test("a failed run is said in the screen's language; the service's own words wait in a tooltip", () => {
  // The service answers in English: the most common failure, no hand frame found, must read in the reader's language.
  assert.match(script, /\[\/no stable two-hand frame\/i, "fingerFrameScreen\.errorNoGesture"\]/);
  assert.match(script, /error\.value = known \? i18n\.t\(known\[1\]\) : failureText\(exception, "fingerFrameScreen\.errorStep", \{ step: i18n\.t\(step\) \}\);/);
  assert.match(script, /errorDetail\.value = failureDetail\(exception\);/);
  // One set of failure rules for every workflow screen: a refusal keeps its status and code, so a missing file
  // reads as Download Required here as everywhere else.
  assert.match(script, /import \{ screenError, failureText, failureDetail \} from "\.\/serviceError\.js";/);
  assert.doesNotMatch(script, /const (?:screenError|serviceDetail) =/, "a second copy of the shared failure rules");
  assert.match(script, /throw Object\.assign\(new Error\(payload\.error \|\| `HTTP \$\{response\.status\}`\), \{ status: response\.status, code: payload\.code \}\);/);
  assert.match(template, /<p v-if="error" v-tip="errorDetail" class="finger-notice" role="alert" :tabindex="errorDetail \? 0 : null">/);
  assert.doesNotMatch(script, /error\.value = exception\.message/, "the service's English reaches the screen");
  for (const { code } of supportedLocales) assert.ok(catalog(code).errorStep.includes("{step}"), `${code}: a failed step is not named`);
});

test("headline figures use the metric role of DESIGN.md, as on every workflow screen", () => {
  // One size for every workflow's headline figures: a screen set apart at 28px reads as a different product.
  assert.match(style, /\.finger-figure dd b \{ font-size: var\(--bz-type-metric\); line-height: var\(--bz-leading-metric\);/);
  assert.doesNotMatch(style, /dd b \{[^}]*font-size: var\(--bz-type-28\)/);
});
