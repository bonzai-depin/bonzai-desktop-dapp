import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { meditationScreenMessages } from "../src/i18n/screen-meditation.js";
import { supportedLocales } from "../src/i18n/messages.js";
import { measure } from "../scripts/check-design-scale.mjs";

const source = readFileSync(new URL("../src/components/skills/MeditationForgeSkill.vue", import.meta.url), "utf8");
const template = source.slice(source.indexOf("<template>"), source.indexOf("<script>"));
const script = source.slice(source.indexOf("<script>"), source.indexOf("<style"));
const style = source.slice(source.indexOf("<style"));
const used = new Set([...source.matchAll(/['"`]meditationScreen\.([A-Za-z]+)['"`]/g)].map((m) => m[1]));
const catalog = (code) => meditationScreenMessages[code]?.meditationScreen || {};
const all = (code) => Object.values(catalog(code)).join("\n");
// Units written the same way in several languages ("5 min", "30 s") are not English left behind.
const SAME_IN_SEVERAL = new Set(["lengthSeconds", "lengthMinutes"]);

test("the meditation screen reads in the language of the screen, in all seven", () => {
  const keys = Object.keys(catalog("en"));
  assert.ok(keys.length > 0);
  for (const key of used) assert.ok(keys.includes(key), `meditationScreen.${key} is used by the screen and missing from the catalog`);
  for (const key of keys) assert.ok(used.has(key), `meditationScreen.${key} is in the catalog and no longer used: remove it`);
  for (const { code } of supportedLocales) for (const key of keys) assert.ok(String(catalog(code)[key] || "").trim(), `${code}: meditationScreen.${key} is empty`);
  for (const { code } of supportedLocales) {
    if (code === "en") continue;
    for (const key of keys) {
      if (SAME_IN_SEVERAL.has(key) || !/\s/.test(catalog("en")[key])) continue;
      assert.notEqual(catalog(code)[key], catalog("en")[key], `${code}: meditationScreen.${key} is still in English`);
    }
  }
  // No sentence is written in the template itself, nor thrown from the script outside the catalog.
  const text = template
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<span[^>]*class="material-symbols-outlined[^>]*>[\s\S]*?<\/span>/g, "")
    .replace(/\{\{[\s\S]*?\}\}/g, "")
    .replace(/="[^"]*"/g, "")
    .replace(/<[^>]+>/g, "");
  assert.equal(text.replace(/[\s·]/g, ""), "", "text written in the template instead of the catalog");
  assert.doesNotMatch(script, /new Error\(\s*["'`]/, "an error sentence written in the script instead of the catalog");
  assert.doesNotMatch(script, /emit\('status-update',\s*["'`]/, "a progress sentence sent to the team view in English");
  const written = script.match(/(generationStatus|exportStatus|durationNotice|generationError|artworkError|breathingText)\.value = ["'`][A-Za-z][^\n]*/);
  assert.equal(written?.[0], undefined, "a sentence of the screen written in the script");
  assert.ok(template.includes('<div class="med" data-i18n-skip>'), "the phrase bridge is not kept out");
});

test("the journeys are shown in the screen's language while the narration keeps its English brief", () => {
  // Scenario data stays in English for the script prompt; the screen translates name, description, aim and place by id.
  const ids = [...script.matchAll(/^\s{8}id: '([a-z-]+)',$/gm)].map((m) => m[1]);
  assert.equal(ids.length, 12, "twelve journeys");
  for (const id of ids) assert.match(script, new RegExp(`'${id}': \\{ name: 'meditationScreen\\.name\\w+', about: 'meditationScreen\\.about\\w+', aim: 'meditationScreen\\.aim\\w+', place: 'meditationScreen\\.place\\w+' \\}`), `${id} is not translated on the screen`);
  assert.match(script, /Journey: \$\{scenario\.name\}\nTheme: \$\{scenario\.intention\}/, "the script prompt lost its English brief");
  assert.doesNotMatch(template, /scenario\.(name|description|intention|environment)\b|selectedScenario\.(name|description)|session\.title|meditationData\.title/, "English scenario data printed on the screen");
  // The narration is English only (Missing 4): the limit is said in every other language, never hidden.
  assert.match(template, /<p v-if="spokenElsewhere" class="med-meta">\{\{ \$t\('meditationScreen\.spokenEnglish'\) \}\}<\/p>/);
  assert.match(script, /const spokenElsewhere = computed\(\(\) => i18n\.state\.locale !== 'en'\);/);
  const english = { zh: "英语", ko: "영어", ja: "英語", es: "inglés", fr: "anglais", ru: "английск" };
  for (const [code, word] of Object.entries(english)) assert.ok(catalog(code).spokenEnglish.includes(word), `${code}: the language limit does not name English`);
});

test("the screen shows the test a delivered session meets, computed from the session, and never says delivered", () => {
  // TEAM_OUTCOMES, Meditation Forge: playable audio, paced to the length asked (at or just above it), a script that ends on a sentence.
  assert.match(script, /const pace = !data\.durationPaced \|\| !measured \|\| !asked \? 'unpaced' : measured > asked \+ 1 \? 'longer' : measured < asked - 1 \? 'shorter' : 'paced';/);
  assert.match(script, /const ENDS_ON_SENTENCE = /);
  assert.match(script, /key: 'audio'[\s\S]*key: 'pace'[\s\S]*key: 'ending'/);
  assert.match(template, /<li v-for="check in checks" :key="check\.key" v-tip="\$t\(check\.tipKey\)"/);
  // A figure is shown only once there is something to count, and each says how it is computed.
  assert.match(template, /<div v-for="figure in figures" :key="figure\.key" v-tip="\$t\(figure\.tipKey\)" class="med-fig" tabindex="0">\s*<dd><b class="bz-metric">\{\{ figure\.value \}\}<\/b><\/dd>/);
  assert.match(script, /if \(totalDuration\.value > 0\) list\.push\(\{ key: 'played'/);
  // No empty picture before a session exists: the stage comes with the session, the voice plays from outside it.
  assert.match(template, /<div v-if="meditationData \|\| isFullscreen" class="med-stage">/);
  assert.ok(template.indexOf("<audio") < template.indexOf('<div class="med-page">'), "the voice depends on the stage being shown");
  // The headline names the state of the session; it is never "delivered", which only the owner's approval gives.
  for (const key of Object.keys(catalog("en")).filter((k) => k.startsWith("state"))) assert.doesNotMatch(catalog("en")[key], /deliver/i);
  // A failed voice step is never shown as a session: the state says nothing was saved, and the result is emitted after the audio exists.
  assert.match(script, /return generationError\.value \? 'failed' : 'none';/);
  const generate = script.slice(script.indexOf("const generateMeditation"), script.indexOf("const playMeditation"));
  assert.ok(generate.indexOf("if (!audioSrc.value) throw") < generate.indexOf("emit('meditation-created'"), "the result is emitted before the audio is checked");
});

test("every behaviour of the session stays: create, play, pause, end, volume, full screen, export, history and the task result", () => {
  for (const name of ["generateMeditation", "playMeditation", "pauseMeditation", "resetMeditation", "exportMeditationVideo", "toggleFullscreen", "updateVolume", "loadSession", "deleteSession", "retryArtwork", "useSavedSession", "setDuration", "selectScenario", "saveSessionHistory", "loadSessionHistory", "startBreathingAnimation"]) {
    assert.match(script, new RegExp(`\\b${name}\\b`), `${name} is gone`);
  }
  assert.match(script, /emits: \['meditation-created', 'status-update'\]/);
  assert.equal((script.match(/emit\('meditation-created'/g) || []).length, 4, "a saved result is no longer emitted, or emitted from a new place");
  // Looking at an earlier session never attaches it to the task: only the explicit control does.
  const load = script.slice(script.indexOf("const loadSession"), script.indexOf("const deleteSession"));
  assert.doesNotMatch(load, /emit\(/);
  for (const handler of ['@click="generateMeditation"', '@click="playMeditation"', '@click="pauseMeditation"', '@click="resetMeditation"', '@click="exportMeditationVideo"', '@click="toggleFullscreen"', '@input="updateVolume"', '@click="loadSession(session.source)"', '@click="deleteSession(session.id, $event)"', '@click="retryArtwork"', '@click="useSavedSession"', '@click="setDuration(preset.minutes)"', '@click="selectScenario(scenario)"', '@click="selectScenario(selectedScenario)"', '@ended="onAudioEnded"', '@timeupdate="onTimeUpdate"', '@loadedmetadata="onAudioLoaded"']) {
    assert.ok(template.includes(handler), `${handler} is no longer on the screen`);
  }
  // The request bodies the services receive are unchanged.
  assert.match(script, /body: JSON\.stringify\(\{ prompt: meditation\.script, voice: 'af_nicole', speed: 0\.85,\s*target_duration_seconds: timing\.seconds, auto_download: false \}\)/);
  assert.match(script, /width: 1280, height: 720, steps: 4, guidance_scale: 3\.5, auto_download: false,/);
  assert.match(script, /watermark: 'BonzAI',/);
});

test("personal practice comes first: the video is an optional export and the breath cue demands no hold", () => {
  // The outcome is a session to close one's eyes to; the vertical video is a second use, so it is not the primary action.
  const exportButton = template.match(/<button\b[^>]*@click="exportMeditationVideo"[^>]*>/)[0];
  assert.doesNotMatch(exportButton, /bz-btn--(agent-cta|primary)/);
  for (const { code } of supportedLocales) assert.doesNotMatch(all(code), /tiktok/i, `${code}: a length is named after a platform`);
  // The script is written "without demanding breath holds"; the on-screen cue at that phase is a rest, not a held breath (Missing 6).
  assert.doesNotMatch(catalog("en").breatheHold, /hold/i);
  const held = { fr: /retenez|bloquez/i, es: /mantén|aguanta/i, ru: /задерж/i, zh: /屏息|憋气/, ja: /止めて/, ko: /멈추세요|참으세요/ };
  for (const [code, pattern] of Object.entries(held)) assert.doesNotMatch(catalog(code).breatheHold, pattern, `${code}: the cue demands a held breath`);
  // No model or voice name on the screen or in its catalog: a missing model is a download requirement of the workflow.
  assert.doesNotMatch(template, /kokoro|af_nicole|qwen|flux|llama/i);
  for (const { code } of supportedLocales) assert.doesNotMatch(all(code), /kokoro|af_nicole|qwen|flux|llama|nicole/i, `${code}: a model name is in the catalog`);
});

test("the screen draws from the design tokens only and stays readable in light", () => {
  assert.deepEqual(measure(source), { fontSize: 0, spacing: 0, fontWeight: 0, lineHeight: 0 });
  assert.equal(/\sstyle="/.test(template), false, "an inline style escapes the themes");
  assert.doesNotMatch(template, /:style="backgroundStyle"/, "the picture is painted as a background behind text");
  assert.equal(/#[0-9a-fA-F]{3,8}\b|rgba?\(|gradient\(/.test(style), false, "a colour or a gradient written by hand");
  // The breath cue sits on the panel colour, so it reads on any picture in both themes.
  assert.match(style, /\.med-breath__cue \{[^}]*background: color-mix\(in srgb, var\(--bz-panel\) 90%, transparent\); color: var\(--bz-fg\);/);
  assert.match(style, /prefers-reduced-motion: reduce/);
  assert.match(style, /:focus-visible \{ outline: 2px solid var\(--bz-accent\)/);
  assert.match(style, /container-type: inline-size/);
  // Sections stand 32 px apart, 48 px on a wide view.
  assert.match(style, /\.med-page \{ display: grid; gap: var\(--bz-space-6\);/);
  assert.match(style, /@container \(min-width: 900px\) \{\s*\.med-page \{ gap: var\(--bz-space-7\); \}/);
});

test("icon-only controls are named, and a control that can be disabled says why", () => {
  const iconOnly = [...template.matchAll(/(<button\b[^>]*>)\s*<span[^>]*class="material-symbols-outlined[^>]*>[^<]*<\/span>\s*<\/button>/g)];
  assert.equal(iconOnly.length, 2, "full screen and remove");
  for (const [, tag] of iconOnly) {
    assert.match(tag, /aria-label=/, `no accessible name: ${tag}`);
    assert.match(tag, /v-tip=/, `no tooltip: ${tag}`);
  }
  for (const [tag] of template.matchAll(/<(?:button|fieldset)\b[^>]*:disabled=[^>]*>/g)) assert.match(tag, /v-tip=/, `disabled without a reason: ${tag}`);
  // The choices are locked together while a session is prepared; their group says why.
  assert.match(template, /<fieldset v-tip="choicesLocked \? \$t\('meditationScreen\.lockedTip'\) : null" class="med-fields" :disabled="choicesLocked">/);
  // A choice states that it is chosen to assistive technology, not only by colour.
  assert.equal((template.match(/:aria-pressed=/g) || []).length, 2);
});

test("a failure is said in the screen's language; the service's own words wait in a tooltip", () => {
  // The services answer in English: an unknown message is replaced by the step's sentence, never shown as is.
  // Known local failures by their own sentence; anything else through the shared rules, where a 409 is a download.
  assert.match(script, /import \{ screenError, serviceFailure, responseFailure, failureText, failureDetail \} from '\.\/serviceError\.js';/);
  assert.match(script, /return known \? i18n\.t\(known\[1\]\) : failureText\(error, fallbackKey\);/);
  assert.doesNotMatch(script, /known \? i18n\.t\(known\[1\]\) : message/, "the service's English reaches the screen");
  assert.doesNotMatch(script, /const (?:screenError|serviceError|serviceDetail) =/, "a second copy of the shared failure rules");
  // The narration's refusal (409 model_missing) is read from the answer, not from its English.
  assert.match(script, /throw responseFailure\('meditationScreen\.errVoice', audioResponse, audioData\);/);
  assert.match(script, /throw responseFailure\('meditationScreen\.errArtwork', response, data\);/);
  assert.doesNotMatch(script, /exportStatus\.value = result\?\.error \|\|/, "the exporter's English reaches the screen");
  for (const { code } of supportedLocales) assert.doesNotMatch(catalog(code).exportFailed, /\{message\}/, `${code}: the export failure carries the raw message`);
  for (const [line, detail] of [["generationError", "generationErrorDetail"], ["artworkError", "artworkErrorDetail"], ["exportStatus", "exportDetail"]])
    assert.match(template, new RegExp(`<p v-if="${line}" v-tip="${detail}"[^>]*:tabindex="${detail} \\? 0 : null">`), `${line}: the service's words are not reachable`);
});

test("one heading role for sections, labels for choices, and surfaces that show in light", () => {
  // Every workflow screen titles its sections in the item-title role; the name of a group of choices is its label.
  assert.doesNotMatch(template, /<h4/);
  assert.equal((template.match(/<h3/g) || []).length, 1, "only the history is a titled section");
  assert.match(style, /\.med-history h3 \{[^}]*font-size: var\(--bz-type-item-title\);/);
  assert.match(style, /\.med-history \{ display: grid; gap: var\(--bz-space-3\);/, "a title stands 12px over what it names");
  assert.match(template, /<p id="med-journey-label" class="med-label">/);
  // Panel and card are white on a near-white canvas in the light theme: hover and notices need a surface that shows.
  assert.doesNotMatch(style, /\.med-(?:tile|length|session)[^{]*:hover \{[^}]*var\(--bz-panel\)/);
  assert.doesNotMatch(style, /\.is-current \.med-session \{[^}]*var\(--bz-panel\)/);
  assert.match(style, /\.med-notice \{[^}]*background: var\(--bz-info-soft\);/);
  assert.match(style, /\.med-notice\.is-error \{[^}]*background: var\(--bz-danger-soft\);/);
  // Running text is never set wider than the measure.
  assert.doesNotMatch(style, /[{;]\s*max-width: \d+(?:ch|px)/, "a width written by hand, outside a container query");
  assert.doesNotMatch(style, /:hover \{[^}]*background: var\(--bz-(?:panel|card)\)/);
});

test("a session is never created while Download Required still lists its models", () => {
  assert.match(script, /const modelsReady = computed\(\(\) => props\.modelAvailable !== false\);/);
  assert.match(template, /:disabled="!selectedScenario \|\| isGenerating \|\| !modelsReady"/);
  assert.match(script, /if \(!selectedScenario\.value \|\| !modelsReady\.value \|\| isGenerating\.value/);
  // The held button and the line under the state say why, in the shared Download Required words.
  assert.match(script, /!modelsReady\.value \? i18n\.t\('workflowFailure\.waitForDownload'\)/);
  assert.match(script, /if \(sessionState\.value === 'none' && !modelsReady\.value\) return i18n\.t\('workflowFailure\.waitForDownload'\);/);
  // The team view hands the screen the Download Required state, as it does for the card scanner. While it is
  // still checking, the screen gets null: it says so quietly and holds nothing, since only a missing file holds.
  const agent = readFileSync(new URL("../src/components/SmartAgent.vue", import.meta.url), "utf8");
  assert.match(agent, /<MeditationForgeSkill\s+:skill="selectedSkill"\s+:model-available="modelAvailabilityChecked \? !hasMissingModels : null"/);
  assert.match(script, /if \(sessionState\.value === 'none' && props\.modelAvailable === null\) return i18n\.t\('workflowFailure\.checkingFiles'\);/);
});

test("removing a past session leaves an undo in its place, and the export is offered only where it can run", () => {
  const remove = script.slice(script.indexOf("const deleteSession"), script.indexOf("// Persist session history"));
  assert.match(remove, /lastRemoved\.value = \{ session: sessionHistory\.value\[index\], index \};/);
  assert.doesNotMatch(remove, /meditationData\.value = null/, "removing a row clears the stage, which undo cannot bring back");
  assert.match(remove, /next\.splice\(Math\.min\(removed\.index, next\.length\), 0, removed\.session\);/);
  assert.match(template, /<template v-if="session\.removed">[\s\S]*?@click="undoRemoveSession"[\s\S]*?<\/template>/);
  assert.match(template, /<section v-if="!isFullscreen && historyRows\.length > 0" class="med-history">/, "the last row removed takes its undo with it");
  // The undo row, behaving as the screen does: removed, shown in place, put back in place.
  const withRemoved = new Function("lastRemoved", `${script.match(/const withRemoved = \(rows\) => \{[\s\S]*?\n    \};/)[0]}; return withRemoved;`);
  const rows = [{ id: "a" }, { id: "c" }];
  assert.deepEqual(withRemoved({ value: { session: { id: "b" }, index: 1 } })(rows).map((r) => r.removed ? `-${r.id}` : r.id), ["a", "-b", "c"]);
  assert.deepEqual(withRemoved({ value: null })(rows), rows);
  // Export: the desktop app renders the video; anywhere else the button is absent rather than refusing.
  assert.match(template, /<button\s+v-if="canExportVideo"\s+v-tip="busy \? \$t\('meditationScreen\.busyTip'\) : \$t\('meditationScreen\.exportTip'\)"/);
  assert.match(script, /const canExportVideo = typeof window !== 'undefined' && !!window\.electronAPI\?\.exportMeditationVideo;/);
});

test("one filled button at a time: the player steps back while using a saved session leads", () => {
  assert.match(script, /const useSessionLeads = computed\(\(\) => !!\(props\.companyTask && loadedFromHistory\.value && audioSrc\.value\)\);/);
  assert.match(template, /<button\s+v-if="useSessionLeads"[^>]*class="bz-btn bz-btn--primary"/);
  for (const player of template.match(/<button\s+v-(?:if="isPlaying"|else)[^>]*>/g)) assert.match(player, /:class="\{ 'bz-btn--agent-cta': !useSessionLeads \}"/, player);
});
