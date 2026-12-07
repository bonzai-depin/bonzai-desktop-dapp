import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { liveStreamMessages } from "../src/i18n/live-stream.js";
import { supportedLocales } from "../src/i18n/messages.js";
import { workflowFailureMessages } from "../src/i18n/workflow-failures.js";

const source = readFileSync(new URL("../src/components/skills/LiveStreamerSkill.vue", import.meta.url), "utf8");
const template = source.slice(source.indexOf("<template>"), source.indexOf("<script>"));
const style = source.slice(source.indexOf("<style"));
const used = new Set([...source.matchAll(/['"`]liveStream\.([A-Za-z]+)['"`]/g)].map((m) => m[1]));

test("the live streaming playground reads in the language of the screen, in all seven", () => {
  // A streamer follows this screen while on air: a label left in English in a French or Japanese screen is a defect.
  const keys = Object.keys(liveStreamMessages.en.liveStream);
  for (const key of used) assert.ok(keys.includes(key), `liveStream.${key} is used by the playground and missing from the catalog`);
  for (const key of keys) assert.ok(used.has(key), `liveStream.${key} is in the catalog and no longer used: remove it`);
  for (const { code } of supportedLocales) for (const key of keys) assert.ok(String(liveStreamMessages[code]?.liveStream?.[key] || "").trim(), `${code}: liveStream.${key} is empty`);
  // No sentence is written in the template itself: what is left between the tags is punctuation and one address.
  const text = template
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<span[^>]*class="material-symbols-outlined[^>]*>[\s\S]*?<\/span>/g, "")
    .replace(/\{\{[\s\S]*?\}\}/g, "")
    .replace(/<[^>]+>/g, "")
    .replace("twitchapps.com/tmi", "");
  assert.equal(text.replace(/[\s–·]/g, ""), "", "text written in the template instead of the catalog");
  // The phrase bridge of older screens must not translate this screen a second time ("Chat" would become a verb in French).
  assert.ok(template.includes('<div class="stream" data-i18n-skip>'), "the phrase bridge is not kept out");
});

test("the playground shows no model name and draws from the design tokens only", () => {
  // The model is chosen elsewhere; a missing one is listed as a download requirement by the workflow, not named here.
  assert.equal(/\{\{[^}]*(model|skill)[^}]*\}\}/i.test(template), false, "a model or skill name is printed in the playground");
  assert.equal(/\sstyle="/.test(template), false, "an inline style escapes the themes");
  assert.equal(/#[0-9a-fA-F]{3,8}\b|rgba?\(|gradient\(/.test(style), false, "a colour or a gradient written by hand");
  assert.match(style, /prefers-reduced-motion: reduce/);
});

test("icon-only controls of the playground are named and explained", () => {
  for (const [, tag] of template.matchAll(/(<button\b[^>]*>)\s*<span[^>]*class="material-symbols-outlined[^>]*>[^<]*<\/span>\s*<\/button>/g)) {
    assert.match(tag, /aria-label=/, `no accessible name: ${tag}`);
    assert.match(tag, /v-tip=/, `no tooltip: ${tag}`);
  }
});

test('the playground shows no figure and no choice for what it cannot do', () => {
  const source = readFileSync(new URL('../src/components/skills/LiveStreamerSkill.vue', import.meta.url), 'utf8');
  const template = source.slice(0, source.indexOf('<script'));
  // Paid viewer requests are refused: no revenue figure, no "paid" option.
  assert.doesNotMatch(source, /figureRevenue|liveStream\.paid\b/);
  // A platform that cannot be connected is not offered as a disabled option.
  assert.match(template, /v-for="p in availablePlatforms"/);
  assert.doesNotMatch(template, /p\.unavailable/);
});

test('the chat token and the OBS password are typed hidden and never saved or logged', () => {
  const source = readFileSync(new URL('../src/components/skills/LiveStreamerSkill.vue', import.meta.url), 'utf8');
  assert.match(source, /model: 'twitchToken'[^}]*secret: true/);
  assert.match(source, /id="stream_obs_password" v-model="obsPassword" type="password"/);
  const save = source.slice(source.indexOf('async function saveConfig'), source.indexOf('async function loadConfig'));
  assert.doesNotMatch(save, /token|password/i);
  for (const call of source.matchAll(/logActivity\([^\n]*/g)) assert.doesNotMatch(call[0], /twitchToken|discordToken|obsPassword/);
  assert.doesNotMatch(source, /console\.(log|info|warn|error|debug)/);
});

test("the playground names nothing it cannot do, not even to say it is missing", () => {
  // What is not available is not mentioned: a line about a missing platform or paid requests is a promise in disguise.
  const catalog = (code) => liveStreamMessages[code]?.liveStream || {};
  assert.equal(catalog("en").platformsLater, undefined);
  assert.equal(catalog("en").paidHelp, "Requests from your audience are free.");
  for (const { code } of supportedLocales) {
    assert.doesNotMatch(catalog(code).paidHelp, /\.\s+\S/u, `${code}: the payments line says more than that requests are free`);
  }
  // Nothing in the screen as drawn says what is missing; a platform saved by an older version is answered only when connected.
  const said = [...template.matchAll(/\$t\('liveStream\.([A-Za-z]+)'/g)].map((m) => m[1]);
  for (const key of said) assert.doesNotMatch(catalog("en")[key] || "", /not available|not yet/i, `liveStream.${key} names what the playground cannot do`);
});

test("a section's title sits 12px over what it names, and no margin pulls a list into the rail or its title", () => {
  assert.match(style, /\.stream-section \{ display: grid; gap: var\(--bz-space-3\);/);
  assert.match(style, /\.stream-section__body \{ display: grid; gap: var\(--bz-space-4\);/);
  assert.equal((template.match(/<section class="stream-section">\s*<h3>[^\n]*<\/h3>\s*<div class="stream-section__body">/g) || []).length, (template.match(/<section class="stream-section">/g) || []).length, "a section has no body under its title");
  assert.doesNotMatch(style, /margin[^;]*calc\(-1/, "a negative margin pulls a list into the rail or its title");
});

test("a failure is said in the playground's words; what a service or platform said waits in a tooltip", () => {
  // Chat platforms, OBS and the local services answer in English, sometimes with a path: never on the notice or the log.
  const script = source.slice(source.indexOf("<script"), source.indexOf("<style"));
  assert.doesNotMatch(script, /err\.message|showStatus\(err/, "a service's own words reach the notice or the log");
  assert.match(script, /import \{ screenError, responseFailure, failureText, failureDetail \} from '\.\/serviceError\.js';/);
  assert.doesNotMatch(script, /new Error\(/, "a sentence thrown outside the shared failure rules");
  assert.match(script, /showStatus\(failureText\(err, 'liveStream\.noticeConnectFailed', \{ platform \}\), 'error', failureDetail\(err\)\);/);
  assert.match(script, /showStatus\(failureText\(err, 'liveStream\.noticeObsError'\), 'error', failureDetail\(err\)\);/);
  assert.match(script, /throw responseFailure\('liveStream\.logFailed', res, data\);/);
  assert.match(template, /<p v-if="statusMessage" v-tip="statusDetail" class="stream-notice" :class="`is-\$\{statusType\}`" role="status" :tabindex="statusDetail \? 0 : null">/);
  assert.match(template, /<span v-tip="entry\.detail \|\| null" class="stream-line__text" :tabindex="entry\.detail \? 0 : null">/);
  // A notice with words behind it stays until the next one, so its tooltip can be reached by keyboard.
  assert.match(script, /statusTimeout = detail \? null : setTimeout\(/);
  const catalog = (code) => liveStreamMessages[code]?.liveStream || {};
  for (const { code } of supportedLocales) for (const [key, value] of Object.entries(catalog(code))) assert.doesNotMatch(value, /\{message\}/, `${code}: liveStream.${key} carries a service's raw words`);
  // A platform that is never offered has no notice of its own.
  assert.equal(catalog("en").noticeSoon, undefined);
  assert.doesNotMatch(script, /noticeSoon/);
});

test("notices take their tone's tint, hovers the raised surface, figures the metric size, text the measure", () => {
  // Panel and card are white on a near-white canvas in the light theme: only a tint or the raised surface shows.
  assert.match(style, /\.stream-notice \{[^}]*background: var\(--stream-tint, var\(--bz-info-soft\)\);/);
  assert.match(style, /\.stream-notice\.is-error \{ --stream-tone: var\(--bz-danger\); --stream-tint: var\(--bz-danger-soft\); \}/);
  assert.match(style, /\.stream-tool:hover \{ background: var\(--bz-raised\);/);
  assert.match(style, /\.stream-chips button:hover \{[^}]*background: var\(--bz-raised\);/);
  assert.doesNotMatch(style, /:hover[^{]*\{[^}]*background: var\(--bz-panel\)/);
  assert.match(style, /\.stream-figure dd b \{ font-size: var\(--bz-type-metric\); line-height: var\(--bz-leading-metric\);/);
  for (const selector of ["stream-notice", "stream-help", "stream-empty p"]) assert.match(style, new RegExp(`\\.${selector} \\{[^}]*max-width: var\\(--bz-measure\\)`), `${selector}: running text is not capped at the measure`);
  for (const [, selector, body] of style.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/\.stream-monitor\s*$/.test(selector.trim())) assert.doesNotMatch(body, /(?:^|;)\s*max-width: \d+(?:ch|px)/, `${selector.trim()}: a width written by hand`);
  }
});

test("a viewer's request never downloads a model; a missing one reads as Download Required", async () => {
  // The playground's own request function, run against a service that refuses for a missing file.
  const script = source.slice(source.indexOf("<script"), source.indexOf("<style"));
  const start = script.indexOf("    async function requestMedia(");
  const body = script.slice(start, script.indexOf("\n    }\n", start) + 6);
  const messages = { liveStream: liveStreamMessages.en.liveStream, ...workflowFailureMessages.en };
  const i18n = { t: (key, params = {}) => String(key.split(".").reduce((value, part) => value?.[part], messages) ?? key).replace(/\{(\w+)\}/g, (_, n) => params[n] ?? `{${n}}`) };
  const rules = new Function("i18n", `${readFileSync(new URL("../src/components/skills/serviceError.js", import.meta.url), "utf8").replace(/^import[^\n]*\n/m, "").replace(/^export /gm, "")}; return { screenError, responseFailure, failureText, failureDetail };`)(i18n);
  const sent = [];
  const answer = { status: 412, ok: false, json: async () => ({ code: "assets_missing", error: "Required assets missing: z-image-turbo" }) };
  const fetch = async (url, init) => { sent.push({ url, body: JSON.parse(init.body) }); return answer; };
  const requestMedia = new Function("fetch", "API_BASE", "screenError", "responseFailure", `${body}; return requestMedia;`)(fetch, "http://service", rules.screenError, rules.responseFailure);
  for (const [endpoint, type] of [["/image/turbo", "image"], ["/audio/turbo", "audio"], ["/audio/music", "audio"], ["/video", "video"]]) {
    const failure = await requestMedia(endpoint, { prompt: "a lighthouse at dusk" }, type).then(() => null, (error) => error);
    assert.ok(failure, `${endpoint}: a refusal was taken for media`);
    assert.equal(rules.failureText(failure, "liveStream.logFailed"), workflowFailureMessages.en.workflowFailure.missingFile, `${endpoint}: a missing file is not a download requirement`);
    assert.equal(rules.failureDetail(failure), "Required assets missing: z-image-turbo", `${endpoint}: the service's words are lost from the tooltip`);
  }
  assert.deepEqual(sent.map((request) => request.body.auto_download), [false, false, false, false], "a request lets the service download a model");
  assert.equal(sent[0].body.prompt, "a lighthouse at dusk");
});
