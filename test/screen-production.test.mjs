import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { productionScreenMessages } from "../src/i18n/screen-production.js";
import { supportedLocales } from "../src/i18n/messages.js";
import { measure } from "../scripts/check-design-scale.mjs";

const source = readFileSync(new URL("../src/components/company/MediaProductionProgress.vue", import.meta.url), "utf8");
const template = source.slice(source.indexOf("<template>"), source.indexOf("<script"));
const script = source.slice(source.indexOf("<script"), source.indexOf("<style"));
const style = source.slice(source.indexOf("<style"));
const used = new Set([...source.matchAll(/['"`]productionScreen\.([A-Za-z]+)['"`]/g)].map((m) => m[1]));
const en = productionScreenMessages.en.productionScreen;

test("the production panel reads in the language of the screen, in all seven", () => {
  // An owner follows a production that runs for a long time: a line left in English in a French or Japanese team is a defect.
  const keys = Object.keys(en);
  for (const key of used) assert.ok(keys.includes(key), `productionScreen.${key} is used by the panel and missing from the catalog`);
  for (const key of keys) assert.ok(used.has(key), `productionScreen.${key} is in the catalog and no longer used: remove it`);
  for (const { code } of supportedLocales) for (const key of keys) assert.ok(String(productionScreenMessages[code]?.productionScreen?.[key] || "").trim(), `${code}: productionScreen.${key} is empty`);
  // Every placeholder of a sentence survives translation, or a stage would lose its number.
  for (const { code } of supportedLocales) for (const key of keys) {
    const holes = (text) => [...String(text).matchAll(/\{([a-z]+)\}/g)].map((m) => m[1]).sort().join();
    assert.equal(holes(productionScreenMessages[code].productionScreen[key]), holes(en[key]), `${code}: productionScreen.${key} lost a placeholder`);
  }
  // No sentence is written in the template itself, and the phrase bridge of older screens stays out.
  const text = template.replace(/<!--[\s\S]*?-->/g, "").replace(/\{\{[\s\S]*?\}\}/g, "").replace(/<[^>]+>/g, "");
  assert.equal(text.replace(/\s/g, ""), "", "text written in the template instead of the catalog");
  assert.match(template, /<section ref="panel" class="production" data-i18n-skip /);
  assert.doesNotMatch(source, /\$ui\(/, "the phrase helper translates this panel a second time");
});

test("the panel draws from the design tokens only, weights and line heights included", () => {
  // It sits on the home of a team: the teams area holds font weights and line heights to the type roles too.
  assert.deepEqual(measure(source), { fontSize: 0, spacing: 0, fontWeight: 0, lineHeight: 0 });
  assert.equal(/\sstyle="/.test(template), false, "an inline style escapes the themes");
  assert.equal(/#[0-9a-fA-F]{3,8}\b|rgba?\(|gradient\(|box-shadow|text-shadow/.test(style), false, "a colour, a gradient or a glow written by hand");
  assert.match(style, /:focus-visible \{ outline: 2px solid var\(--bz-accent\)/);
  assert.match(style, /container-type: inline-size/);
  assert.doesNotMatch(style, /--bz-fg-low/, "muted text must stay readable");
});

test("status marks and figures are named and explained; the control that can be disabled says why", () => {
  // A stage's state is drawn as an icon: it carries a name for a screen reader and a tooltip that says what the state means.
  assert.match(template, /<span v-tip="stage\.mark\.tip" class="material-symbols-outlined" role="img" :aria-label="stage\.mark\.name">/);
  for (const [tag] of template.matchAll(/<b\b[^>]*class="bz-metric"[^>]*>/g)) assert.ok(tag, "a figure outside the metric face");
  for (const tip of ["figDoneTip", "figWorkTip", "figSavedTip", "durTip", "startedTip", "resumeTip"]) assert.match(template, new RegExp(`v-tip="\\$t\\('productionScreen\\.${tip}'\\)"`), `${tip} is not shown`);
  for (const [tag] of template.matchAll(/<button\b[^>]*:disabled[^>]*>/g)) assert.match(tag, /v-tip=/, `a control that can be disabled does not say why: ${tag}`);
  for (const [tag] of template.matchAll(/<span[^>]*class="material-symbols-outlined"[^>]*>/g)) assert.match(tag, /aria-hidden="true"|role="img"/, `an icon is read aloud as its glyph name: ${tag}`);
});

test("a finished production waits for the owner's ear or eye and is never called delivered", () => {
  // TEAM_OUTCOMES, Media productions: a media result is delivered when the owner has approved it after listening or
  // watching, and the app records no such approval for a managed production. The panel must not claim it.
  for (const key of ["headListen", "headWatch"]) assert.match(en[key], /before it counts as delivered/);
  assert.match(en.whereListen, /nobody has listened to it yet/);
  assert.match(en.whereWatch, /nobody has watched it yet/);
  for (const [key, value] of Object.entries(en)) if (!["headListen", "headWatch"].includes(key)) assert.doesNotMatch(value, /deliver|approved|ready to review/i, `productionScreen.${key} promises a delivery or an approval the records cannot show`);
  // A podcast is listened to, a film is watched: the wording follows the workflow.
  assert.match(script, /const heard = computed\(\(\) => String\(props\.workflowId \|\| ''\)\.startsWith\('podcast'\)\)/);
});

test("the panel shows no share of the whole and no bar: the journal only knows the stages already started", () => {
  // Stages are journaled as they begin, so "3 of 4" or a bar would be a figure for something the records cannot tell.
  assert.doesNotMatch(template, /<progress|stages\.length \+/);
  assert.doesNotMatch(template, /completed \}\} \/ /);
  // What is shown is counted from the journal: stages finished, the time they took, when it was last written.
  assert.match(script, /const completed = computed\(\(\) => stages\.value\.filter\(stage => stage\.status === 'completed'\)\.length\)/);
  assert.match(script, /stage\.completedAt - stage\.startedAt/);
});

test("stages are named by the screen, without the model that runs them, and the join is not called mastering", () => {
  // The journal labels a shot "Animating shot 1 of 6 · H3": a model name does not belong in a panel.
  assert.doesNotMatch(template, /stage\.label/);
  for (const { code } of supportedLocales) for (const [key, value] of Object.entries(productionScreenMessages[code].productionScreen)) assert.doesNotMatch(value, /\bH3\b|MiniMax|Kokoro|ACE-Step|ffmpeg/i, `${code}: productionScreen.${key} names a model or a tool`);
  // The podcast's last audio stage only joins the recordings; no loudness is measured anywhere.
  assert.doesNotMatch(en.stEpisode, /master/i);
  // Every stage id the production service journals has a name here.
  const service = readFileSync(new URL("../src/services/company/mediaProduction.js", import.meta.url), "utf8");
  const ids = [...service.matchAll(/stage\((?:'([a-z-]+)'|`([a-z-]+)\$\{)/g)].map((m) => m[1] || m[2]);
  assert.ok(ids.length >= 14, "the stage ids of the service were not found");
  for (const id of ids) assert.ok(script.includes(`/^${id}$/`) || script.includes(`/^${id}(\\d+)$/`), `stage "${id}" has no name on the screen`);
});

test("an empty journal says what is waiting and where to act; a failure says the production resumes from there", () => {
  // Before: one "queued" sentence for every task without a journal, even a finished one.
  for (const key of ["headApproval", "headNeedsYou", "headStarting", "headQueued", "headDoneNoJournal", "headCancelled"]) assert.ok(script.includes(`'productionScreen.${key}'`), `${key} is not a state of the panel`);
  assert.match(en.whereApproval, /Nothing is produced before you approve/);
  assert.match(en.whereFailed, /finished stages are kept/);
  assert.match(en.whereFailed, /without redoing the others/);
  // An uncertain outcome is reviewed, never resumed blindly: the resume control keeps its conditions.
  assert.match(script, /!task\.value\?\.execution\?\.steps\?\.some\(step => \['unknown', 'running', 'waiting_approval', 'rejected'\]\.includes\(step\.status\)\)/);
  assert.match(script, /await reopenIssue\(props\.companyId, issue\.id\)/);
  // What the parent listens to is unchanged.
  assert.match(script, /defineEmits\(\['review', 'review-task', 'refresh'\]\)/);
  assert.match(script, /defineExpose\(\{ selectTask \}\)/);
  assert.match(script, /setInterval\(\(\) => void refresh\(\), 2000\)/);
});

test("figures read as in every workflow screen: the value over its label, at the metric size", () => {
  // A label over a 24px value was the one figure laid out differently from the other screens of a team.
  const figures = template.slice(template.indexOf('class="production__figures"'), template.indexOf("</dl>"));
  const rows = figures.match(/<div [^>]*class="production__figure"[^>]*>[\s\S]*?<\/div>/g) || [];
  assert.equal(rows.length, 3);
  for (const row of rows) {
    assert.ok(row.indexOf("<dd>") < row.indexOf("<dt>"), "a label sits over its value");
    assert.match(row, /tabindex="0"/, "a figure's tooltip cannot be reached by keyboard");
  }
  assert.match(style, /\.production__figure dd b \{ font-size: var\(--bz-type-metric\); line-height: var\(--bz-leading-metric\);/);
  assert.match(style, /\.production__figure dt \{ color: var\(--bz-fg-mid\); font-size: var\(--bz-type-label\);/);
});

test("a stop is said in the screen's words; the journal's and the services' own words wait in a tooltip", () => {
  // The journal keeps a stage's error as the engine wrote it: English, and sometimes a path or a model's file name.
  // The headline says where the production stopped; those words are only in its tooltip, reachable by keyboard.
  assert.doesNotMatch(template, /\{\{\s*state\??\.error\s*\}\}/, "the journal's raw error is shown on the panel");
  assert.match(template, /<p v-tip="standing\.detail" class="production__headline" aria-live="polite" :tabindex="standing\.detail \? 0 : null">/);
  assert.match(script, /where, failureDetail\(failed\?\.error \|\| journal\.error\)\);/);
  // A failed resume or read says the panel's sentence; what the service said waits in the tooltip.
  assert.match(template, /<p v-if="error" v-tip="errorDetail" class="production__error" role="alert" :tabindex="errorDetail \? 0 : null">\{\{ error \}\}<\/p>/);
  assert.doesNotMatch(script, /error\.value = cause\.message/);
  assert.match(script, /error\.value = failureText\(cause, 'productionScreen\.errResume'\); errorDetail\.value = failureDetail\(cause\);/);
  // One set of failure rules for every workflow screen.
  assert.match(script, /import \{ screenError, failureText, failureDetail(?:, [A-Za-z_, ]+)? \} from '\.\.\/skills\/serviceError\.js';/);
  assert.doesNotMatch(script, /new Error\(i18n\.t\(/);
});

test("a stage refused for a missing file says where to get it, as every workflow screen does", () => {
  // The journal keeps the refusal's status and code beside its words (mediaProduction.js); a 412 or a missing-model
  // code reads as the Download Required sentence, unless the task first needs the owner's review.
  assert.match(script, /import \{ screenError, failureText, failureDetail, isMissingFile, MISSING_FILE_KEY \} from '\.\.\/skills\/serviceError\.js';/);
  assert.match(script, /const missing = isMissingFile\(\(failed \|\| journal\)\.errorStatus, \(failed \|\| journal\)\.errorCode\);/);
  assert.match(script, /const where = needsReview\.value \? i18n\.t\('productionScreen\.whereFailedReview'\) : missing \? i18n\.t\(MISSING_FILE_KEY\) : canResume\.value/);
});
