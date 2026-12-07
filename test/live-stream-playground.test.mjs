import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { liveStreamMessages } from "../src/i18n/live-stream.js";
import { supportedLocales } from "../src/i18n/messages.js";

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
