import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { robinhoodScreenMessages } from "../src/i18n/screen-robinhood.js";
import { supportedLocales } from "../src/i18n/messages.js";
import { explainBrokerageTool } from "../src/shared/brokerageTools.js";

const source = readFileSync(new URL("../src/components/RobinhoodCouncil.vue", import.meta.url), "utf8");
const template = source.slice(source.indexOf("<template>"), source.indexOf("<script setup>"));
const script = source.slice(source.indexOf("<script setup>"), source.indexOf("<style"));
const style = source.slice(source.indexOf("<style"));
const used = new Set([...source.matchAll(/['"`]robinhoodScreen\.([A-Za-z]+)['"`]/g)].map((m) => m[1]));
const catalog = robinhoodScreenMessages.en.robinhoodScreen;

test("the brokerage console reads in the language of the screen, in all seven", () => {
  // The person confirms a change to their own account on this screen: a sentence left in another language is a defect.
  const keys = Object.keys(catalog);
  for (const key of used) assert.ok(keys.includes(key), `robinhoodScreen.${key} is used by the screen and missing from the catalog`);
  for (const key of keys) assert.ok(used.has(key), `robinhoodScreen.${key} is in the catalog and no longer used: remove it`);
  for (const { code } of supportedLocales) for (const key of keys) assert.ok(String(robinhoodScreenMessages[code]?.robinhoodScreen?.[key] || "").trim(), `${code}: robinhoodScreen.${key} is empty`);
  // No sentence is written in the template itself.
  const text = template
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<span[^>]*class="material-symbols-outlined[^>]*>[\s\S]*?<\/span>/g, "")
    .replace(/\{\{[\s\S]*?\}\}/g, "")
    .replace(/<[^>]+>/g, "");
  assert.equal(text.replace(/[\s–·]/g, ""), "", "text written in the template instead of the catalog");
  assert.doesNotMatch(script, /new Error\(\s*['"`]/, "an error sentence written in the script instead of the catalog");
  // The phrase bridge of older screens must not translate this screen a second time.
  assert.ok(template.includes('<section class="rh" data-i18n-skip>'), "the phrase bridge is not kept out");
  // A placeholder keeps its braces in every language, or the word that decided the class would vanish from the reason.
  for (const { code } of supportedLocales) for (const key of ["reasonRead", "reasonReview", "reasonAction", "reasonUnknownWord"]) assert.ok(robinhoodScreenMessages[code].robinhoodScreen[key].includes("{word}"), `${code}: robinhoodScreen.${key} lost {word}`);
});

test("the console draws from the design tokens only and names no model", () => {
  assert.equal(/\{\{[^}]*(model|skill)[^}]*\}\}/i.test(template), false, "a model or skill name is printed on the screen");
  assert.equal(/\sstyle="/.test(template), false, "an inline style escapes the themes");
  assert.equal(/#[0-9a-fA-F]{3,8}\b|rgba?\(|gradient\(/.test(style), false, "a colour or a gradient written by hand");
  assert.match(style, /prefers-reduced-motion: reduce/);
  assert.match(style, /:focus-visible \{ outline: 2px solid var\(--bz-accent\)/);
  assert.match(style, /container-type: inline-size/);
});

test("controls that can be held back say why, and icon-only controls are named", () => {
  for (const [, tag] of template.matchAll(/(<button\b[^>]*>)\s*<span[^>]*class="material-symbols-outlined[^>]*>[^<]*<\/span>\s*<\/button>/g)) {
    assert.match(tag, /aria-label=/, `no accessible name: ${tag}`);
    assert.match(tag, /v-tip=/, `no tooltip: ${tag}`);
  }
  for (const [tag] of template.matchAll(/<(?:button|select|textarea)\b[^>]*:disabled=[^>]*>/g)) assert.match(tag, /v-tip=/, `a control that can be disabled does not say why: ${tag}`);
  // Every figure says what it counts.
  for (const [tag] of template.matchAll(/<b[^>]*class="bz-metric"[^>]*>/g)) assert.ok(/v-tip=/.test(tag) || /summary|rh-figure/.test(template.slice(Math.max(0, template.indexOf(tag) - 200), template.indexOf(tag))), `a figure without an explanation: ${tag}`);
});

test("the screen informs its owner and advises nobody", () => {
  // The market teams inform; they do not advise: no wording on this screen may read as a suggestion to trade.
  const advice = /\b(thesis|recommend\w*|suggest\w*|advice|advis\w*|undervalued|overvalued|should (buy|sell)|buy|sell|position size)\b/i;
  for (const [key, value] of Object.entries(catalog)) assert.doesNotMatch(value, advice, `robinhoodScreen.${key} reads as advice`);
  assert.doesNotMatch(template, advice);
  // It is a tool console: it promises no holdings summary and no analysis, which do not exist.
  for (const [key, value] of Object.entries(catalog)) assert.doesNotMatch(value, /\b(holdings?|analysis|analy[sz]e|insight|summary|mandate|council)\b/i, `robinhoodScreen.${key} promises what the screen does not do`);
});

test("a call needs the owner's confirmation unless the tool is known to only read or review", () => {
  // Nothing changes in the account unless the person approved that exact change: the screen asks for every tool
  // whose class is not a known read or review, and a class it has never seen, or none at all, counts as a change.
  assert.match(script, /const requiresApproval = computed\(\(\) => !!selectedTool\.value && !callsWithoutConfirmation\(selectedTool\.value\.classification\)\);/);
  assert.match(script, /\(!requiresApproval\.value \|\| approved\.value\)/);
  // The confirmation is for one call with these exact parameters: used up before the call leaves, cleared after, and withdrawn by any edit.
  const execute = script.slice(script.indexOf("const execute"), script.indexOf("watch(() => state.tools"));
  assert.ok(execute.indexOf("approved.value = false") < execute.indexOf("callTool("), "the confirmation is not consumed before the call");
  assert.match(execute, /finally \{\s*approved\.value = false;/);
  assert.match(script, /watch\(\[selectedToolName, argumentsJson\], \(\) => \{\s*approved\.value = false;/);
  // It is never sent for a tool that did not need one, and never invented.
  assert.match(execute, /approved: needsApproval \? onceApproved : false/);
  // The checkbox is the only way to give it, and it appears whenever it is needed.
  assert.match(template, /<label v-if="requiresApproval" class="rh-approval">\s*<input v-model="approved" type="checkbox" \/>/);
  // The shared rule the screen leans on fails closed for a name nobody has seen.
  assert.equal(explainBrokerageTool({ name: "rebalance_everything" }).classification, "mutation");
});

test("the screen says what leaves the device before it does, and holds no secret", () => {
  // Connecting opens the broker's sign-in and each run sends the parameters to the broker: both are said on the page.
  assert.match(template, /<p v-if="state\.status !== 'connected'" class="rh-note">\{\{ \$t\('robinhoodScreen\.networkNote'\) \}\}<\/p>/);
  assert.match(catalog.networkNote, /agent\.robinhood\.com/);
  assert.match(template, /v-tip="runTip"/);
  // The access is granted in the browser and kept by the main process: the screen has no field for it and stores nothing.
  assert.doesNotMatch(template, /type="password"|token/i);
  assert.doesNotMatch(script, /localStorage|sessionStorage|store\.set|console\.(log|info|warn|error|debug)/);
});

test("a failure is said in the screen's language; the connector's own words wait in a tooltip", () => {
  // The connector and Robinhood answer in English: each known failure has its sentence, every other one is named by
  // whether the connection or the call failed, and the raw words stay one hover away.
  for (const [pattern, key] of [["secure credential storage is unavailable", "errorVault"], ["access_denied", "errorAuthorization"], ["tool is unavailable or its schema changed", "errorToolChanged"], ["fresh confirmation is required", "errorConfirmAgain"]]) {
    assert.ok(script.includes(pattern), `${pattern} is not matched`);
    assert.ok(script.includes(`"robinhoodScreen.${key}"`), `${key} is not used`);
  }
  assert.match(script, /return \{ text: t\(known \? known\[1\] : errorContext\.value === "tool" \? "robinhoodScreen\.errorToolFailed" : "robinhoodScreen\.errorConnection"\), detail: raw \};/);
  assert.match(template, /<p v-if="alert" v-tip="alert\.detail" class="rh-alert" role="alert" :tabindex="alert\.detail \? 0 : null">\s*<span[^>]*>error<\/span>\s*<span>\{\{ alert\.text \}\}<\/span>/);
  assert.doesNotMatch(template, /\{\{ state\.error \}\}/, "the connector's English reaches the screen");
  // Sentences "Nothing was sent" are only used where the connector refuses before calling Robinhood.
  assert.match(catalog.errorToolChanged, /Nothing was sent/);
  assert.match(catalog.errorConfirmAgain, /Nothing was sent/);
});

test("a section's title sits 12px over its fields, and the alert shows in the light theme", () => {
  assert.match(style, /\.rh-section \{ display: grid; gap: var\(--bz-space-3\);/);
  assert.match(style, /\.rh-section__body \{ display: grid; gap: var\(--bz-space-4\);/);
  assert.equal((template.match(/<div class="rh-section__body">/g) || []).length, (template.match(/<section class="rh-section/g) || []).length);
  // Panel and card are white on a near-white canvas in the light theme: the alert takes the danger tint.
  assert.match(style, /\.rh-alert \{[^}]*background: var\(--bz-danger-soft\);/);
  assert.doesNotMatch(style, /max-width: \d+ch; color: var\(--bz-fg-mid\); font-size: var\(--bz-type-label\)/, "a note set wider than the measure");
});

test("headline figures use the metric role of DESIGN.md, as on every workflow screen", () => {
  // One size for every workflow's headline figures: a screen set apart at 28px reads as a different product.
  assert.match(style, /\.rh-figure dd b \{ font-size: var\(--bz-type-metric\); line-height: var\(--bz-leading-metric\);/);
  assert.doesNotMatch(style, /dd b \{[^}]*font-size: var\(--bz-type-28\)/);
});
