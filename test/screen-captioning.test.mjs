import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "@vue/compiler-sfc";
import * as vue from "vue";
import { captioningScreenMessages } from "../src/i18n/screen-captioning.js";
import { supportedLocales } from "../src/i18n/messages.js";
import { workflowFailureMessages } from "../src/i18n/workflow-failures.js";

const source = readFileSync(new URL("../src/components/skills/VideoCaptioningSkill.vue", import.meta.url), "utf8");
const template = source.slice(source.indexOf("<template>"), source.indexOf("<script>"));
const script = source.slice(source.indexOf("<script>"), source.indexOf("<style"));
const style = source.slice(source.indexOf("<style"));
const used = new Set([...source.matchAll(/['"`]captioningScreen\.([A-Za-z0-9]+)['"`]/g)].map((m) => m[1]));
const catalog = (code) => captioningScreenMessages[code]?.captioningScreen || {};
const failureRulesSource = readFileSync(new URL("../src/components/skills/serviceError.js", import.meta.url), "utf8").replace(/^import[^\n]*\n/m, "").replace(/^export /gm, "");

// The real setup function, in a given language, with the device and the network stubbed: nothing is fetched.
function mount(locale = "en", { fetch = async () => { throw Error("Unexpected network call"); } } = {}) {
  const { descriptor } = parse(source);
  const code = descriptor.script.content.replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, "").replace("export default", "return");
  const messages = { ...captioningScreenMessages[locale], ...workflowFailureMessages[locale] };
  const i18n = { state: { locale }, number: (value, options) => new Intl.NumberFormat(locale, options).format(value), t: (key, params = {}) => String(key.split(".").reduce((value, part) => value?.[part], messages) ?? key).replace(/\{(\w+)\}/g, (_, name) => params[name] ?? `{${name}}`) };
  // The shared failure rules, as the screen imports them, bound to this language.
  const failureRules = new Function("i18n", `${failureRulesSource}; return { screenError, serviceFailure, responseFailure, failureText, failureDetail };`)(i18n);
  const bindings = {
    ...vue, onMounted: () => {}, onUnmounted: () => {}, watch: () => {}, i18n, vTip: {}, getAuthHeaders: () => ({}), ...failureRules,
    window: { electronAPI: {} }, fetch,
    setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {}, console: { warn() {}, error() {}, log() {} },
  };
  const entries = Object.entries(bindings).filter(([key]) => /^[A-Za-z_$][\w$]*$/.test(key) && key !== "default");
  const component = new Function(...entries.map(([key]) => key), code)(...entries.map(([, value]) => value));
  return component.setup({ skill: null, modelAvailable: true }, { emit: () => {} });
}

test("the captioning screen reads in the language of the screen, in all seven", () => {
  const keys = Object.keys(catalog("en"));
  assert.ok(keys.length > 0);
  for (const key of used) assert.ok(keys.includes(key), `captioningScreen.${key} is used by the screen and missing from the catalog`);
  for (const key of keys) assert.ok(used.has(key), `captioningScreen.${key} is in the catalog and no longer used: remove it`);
  for (const { code } of supportedLocales) for (const key of keys) assert.ok(String(catalog(code)[key] || "").trim(), `${code}: captioningScreen.${key} is empty`);
  // "{count} description | {count} descriptions" is spelled the same in French and English.
  const sameWords = { fr: ["sessionCount"] };
  for (const { code } of supportedLocales) {
    if (code === "en") continue;
    for (const key of keys) if (/\s/.test(catalog("en")[key]) && !sameWords[code]?.includes(key)) assert.notEqual(catalog(code)[key], catalog("en")[key], `${code}: captioningScreen.${key} is still in English`);
  }
  const text = template
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<span[^>]*class="material-symbols-outlined[^>]*>[\s\S]*?<\/span>/g, "")
    .replace(/\{\{[\s\S]*?\}\}/g, "")
    .replace(/="[^"]*"/g, "")
    .replace(/<[^>]+>/g, "");
  assert.equal(text.replace(/\s/g, ""), "", "text written in the template instead of the catalog");
  assert.doesNotMatch(script, /new Error\(\s*["'`]/, "an error sentence written in the script instead of the catalog");
  assert.doesNotMatch(script, /(generationStatus|sourceError|analysisError)\.value = ["'`][^"'`]/, "a status written in the script instead of the catalog");
  assert.ok(template.includes('<div class="cap" data-i18n-skip>'), "the phrase bridge is not kept out");
});

test("a count reads as a sentence in every language, for none, one and several", () => {
  // French counts zero as one ("0 description"); English and Spanish do not. The screen follows the language.
  const expected = {
    en: ["0 descriptions", "1 description", "5 descriptions"],
    zh: ["0 条描述", "1 条描述", "5 条描述"],
    ko: ["설명 0개", "설명 1개", "설명 5개"],
    ja: ["説明 0 件", "説明 1 件", "説明 5 件"],
    es: ["0 descripciones", "1 descripción", "5 descripciones"],
    fr: ["0 description", "1 description", "5 descriptions"],
    ru: ["Описаний: 0", "Описаний: 1", "Описаний: 5"],
  };
  for (const { code } of supportedLocales) {
    const state = mount(code);
    assert.deepEqual([0, 1, 5].map((count) => state.sessionMeta({ entryCount: count })), expected[code], `${code}: the count of a session`);
  }
  // A session saved without a date shows none, never "Invalid Date".
  assert.equal(mount("en").sessionMeta({ entryCount: 2, createdAt: "" }), "2 descriptions");
});

test("the screen describes the picture and promises no captions of speech", () => {
  // There is no local speech recognition: the screen says it describes what is seen, always, and nothing on it
  // promises captions, subtitles or a transcript of what is said.
  const promise = /caption|subtit|transcript|sous-titr|légende|subtítulo|subtitul|субтитр|расшифровк|字幕|자막|자막|文字起こし|转写|받아쓰/i;
  for (const { code } of supportedLocales) {
    for (const [key, value] of Object.entries(catalog(code))) if (key !== "scope") assert.doesNotMatch(value, promise, `${code}: captioningScreen.${key} promises captions`);
  }
  assert.match(catalog("en").scope, /speech and sound are not transcribed/);
  const scope = template.indexOf("captioningScreen.scope");
  assert.doesNotMatch(template.slice(template.lastIndexOf("<p", scope), scope), /v-if|v-show/, "the scope of the screen is not always said");
  // What is saved and exported stays a set of visual descriptions, in the file the outcome names.
  assert.match(script, /captionType: "visual-descriptions"/);
  assert.match(template, /<button v-if="transcript\.length"[^>]*@click="exportTranscript"/);
  assert.match(script, /srt \+= `\$\{i \+ 1\}\\n\$\{startTime\} --> \$\{endTime\}\\n\$\{entry\.text\}\\n\\n`/);
});

test("the address source says before the download that it uses the network, and where", () => {
  // Opening a video from a web address downloads it: the notice stands with the address field, is always shown
  // with it, names the host once the address can be read, and is read with the field and the button.
  const details = template.slice(template.indexOf('<details v-else class="cap-more"'), template.indexOf("</details>"));
  assert.match(details, /@click="loadVideoFromUrl"/);
  assert.match(details, /<p id="caption_url_notice" class="cap-network">/);
  assert.equal((details.match(/aria-describedby="caption_url_notice"/g) || []).length, 2, "the field and the button are not described by the notice");
  for (const { code } of supportedLocales) {
    assert.ok(catalog(code).urlNoticeHost.includes("{host}"), `${code}: the notice does not name the host`);
    const state = mount(code);
    state.videoUrl.value = "https://media.example.org/clips/film.mp4";
    assert.ok(state.urlNotice.value.includes("media.example.org"), `${code}: the host typed is not named`);
    state.videoUrl.value = "not an address";
    assert.equal(state.urlNotice.value, catalog(code).urlNotice);
  }
  // Nothing is downloaded on opening the screen, and an address that is not a video file never reaches the download.
  assert.doesNotMatch(script, /onMounted\([^)]*loadVideoFromUrl/);
  assert.match(script, /if \(!isDirect\) \{\s*sourceError\.value = i18n\.t\("captioningScreen\.errorNotDirect"\);\s*return;/);
  assert.equal((script.match(/downloadVideoToTemp/g) || []).length, 1);
});

test("the head says how much of the video is described, counted by code, with stretches left out flagged", () => {
  // Delivered when no stretch longer than twice the capture interval is left undescribed: the longest stretch is a
  // figure, flagged past that limit, and the share of the video described counts a description for at most that long
  // after its frame. Cues at 0, 3, 6 and 20 of 30 s cover 0-3, 3-6, 6-12 and 20-26: 18 s, with 12-20 left out.
  const state = mount("en");
  assert.deepEqual(state.figures.value, [], "figures shown before any description");
  state.totalDuration.value = 30;
  state.captureInterval.value = 3;
  state.transcript.value = [0, 3, 6, 20].map((timestamp) => ({ timestamp, text: `At ${timestamp}` }));
  const [described, cues, gap] = state.figures.value;
  assert.equal(described.value, "60%");
  assert.equal(described.unit, "0:18 of 0:30");
  assert.equal(cues.value, 4);
  assert.equal(gap.value, "0:08");
  assert.equal(gap.warn, true);
  state.transcript.value = [0, 3, 6, 9, 12, 15, 18, 21, 24, 27].map((timestamp) => ({ timestamp, text: `At ${timestamp}` }));
  assert.equal(state.figures.value[0].value, "100%");
  assert.equal(state.figures.value[2].warn, false);
  // The share is written the reader's way: a narrow space before the sign in French.
  const french = mount("fr");
  french.totalDuration.value = 30;
  french.captureInterval.value = 3;
  french.transcript.value = [0, 3, 6, 20].map((timestamp) => ({ timestamp, text: `At ${timestamp}` }));
  assert.equal(french.figures.value[0].value, new Intl.NumberFormat("fr", { style: "percent" }).format(0.6));
  assert.notEqual(french.figures.value[0].value, "60%");
  assert.match(template, /v-for="figure in figures"[^>]*v-tip="figure\.tip"[^>]*>\s*<dd>\s*<b class="bz-metric">\{\{ figure\.value \}\}<\/b>/);
  for (const { code } of supportedLocales) assert.ok(catalog(code).figureGapTip.includes("{limit}"), `${code}: the tooltip does not give the limit`);
});

test("a shot that does not change counts as described, for the span the exported file gives it", () => {
  // A static shot is read every interval and every frame repeats the first description: none is added, and the
  // first is marked as still seen. The file covers the whole shot, and the head says the same.
  const state = mount("en");
  state.totalDuration.value = 30;
  state.captureInterval.value = 3;
  for (let at = 3; at <= 27; at += 3) state.takeDescription("A grey office wall with a clock above the door.", at);
  assert.equal(state.transcript.value.length, 1);
  assert.equal(state.transcript.value[0].seenUntil, 27);
  assert.equal(state.buildSrt(), "1\n00:00:03,000 --> 00:00:30,000\nA grey office wall with a clock above the door.\n\n");
  const [described, , gap] = state.figures.value;
  assert.equal(described.unit, "0:27 of 0:30", "the head disagrees with the exported file");
  assert.equal(gap.value, "0:03");
  assert.equal(gap.warn, false, "a shot that did not change is flagged as left out");
  // A change of picture is listed, and ends the cue before it; nothing before the change is lost.
  state.takeDescription("A man opens the door and walks in.", 29);
  assert.equal(state.transcript.value.length, 2);
  assert.match(state.buildSrt(), /^1\n00:00:03,000 --> 00:00:29,000\n/);
  // What was repeated is kept with the session, so a saved session reads the same after reopening.
  state.loadSession({ filename: "", duration: 30, captureInterval: 3, transcript: [{ timestamp: 3, text: "Wall.", seenUntil: 27 }] });
  assert.equal(state.transcript.value[0].seenUntil, 27);
  assert.equal(state.videoFilename.value, "Untitled video");
});

test("descriptions in a language written without spaces are told apart, and a repeat is still caught", () => {
  // Chinese and Japanese have no spaces between words: two different descriptions must not read as the same.
  for (const [locale, first, second] of [["zh", "一个男人在厨房里切菜。", "一只猫坐在窗台上晒太阳。"], ["ja", "男性が台所で野菜を切っている。", "猫が窓辺で日向ぼっこをしている。"], ["ru", "Мужчина режет овощи на кухне.", "Кошка греется на подоконнике."]]) {
    const state = mount(locale);
    state.captureInterval.value = 3;
    assert.equal(state.takeDescription(first, 3), true);
    assert.equal(state.takeDescription(second, 6), true, `${locale}: a new picture is taken for a repeat`);
    assert.equal(state.takeDescription(second, 9), false, `${locale}: a repeat is listed twice`);
    assert.equal(state.transcript.value.length, 2);
    assert.equal(state.transcript.value[1].seenUntil, 9);
  }
});

test("each frame is described in the screen's language, and a missing file is a download requirement", async () => {
  let body = null;
  const french = mount("fr", { fetch: async (_url, init) => { body = JSON.parse(init.body); return { ok: true, status: 200, json: async () => ({ response: "Un homme ouvre la porte." }) }; } });
  assert.equal(await french.analyzeFrame("data:image/jpeg;base64,AAAA", 3), "Un homme ouvre la porte.");
  assert.match(body.prompt, /Write in French\.$/);
  assert.equal(body.auto_download, false);
  // A missing file names Download Required in the screen's language; the service's words, with its path, wait in the tooltip.
  const missing = mount("fr", { fetch: async () => ({ ok: false, status: 412, json: async () => ({ error: "Missing /models/vision/model.gguf", code: "assets_missing" }) }) });
  assert.equal(await missing.analyzeFrame("data:image/jpeg;base64,AAAA", 3), null);
  assert.equal(missing.analysisError.value, workflowFailureMessages.fr.workflowFailure.missingFile);
  assert.doesNotMatch(missing.analysisError.value, /models|gguf/);
  assert.equal(missing.analysisErrorDetail.value, "Missing /models/vision/model.gguf");
  // Any other failure is this frame's, in the screen's language.
  const broken = mount("fr", { fetch: async () => ({ ok: false, status: 500, json: async () => ({ error: "CUDA error" }) }) });
  await broken.analyzeFrame("data:image/jpeg;base64,AAAA", 3);
  assert.equal(broken.analysisError.value, catalog("fr").errorFrame);
  assert.equal(broken.analysisErrorDetail.value, "CUDA error");
});

test("the old screen's defects stay fixed", () => {
  // The stage is a themed surface, not a dark gradient: its placeholder stays readable in the light theme.
  assert.match(style, /\.cap-screen \{[^}]*background: var\(--bz-panel\)/);
  // Four stat boxes stacked full width at 800, a framed source card and a framed caption list: gone.
  assert.doesNotMatch(template, /caption-telemetry|skill-panel|category-selector|transcript-panel|session-card/);
  assert.match(template, /<dl v-if="figures\.length" class="cap-figures">/);
  // The screen opens on the video and its state, so nothing of it waits at the bottom under the team's dock.
  assert.ok(template.indexOf('class="cap-stage"') < template.indexOf('class="cap-body"'));
  // Sections stand apart: 32px between them, 48px between the head and the body on a wide view.
  assert.match(style, /\.cap-body \{[^}]*margin-top: var\(--bz-space-6\)/);
  assert.match(style, /@container \(min-width: 901px\) \{\s*\.cap-body \{ margin-top: var\(--bz-space-7\); \}/);
  // Seldom-needed options are folded: the other source and the time between frames.
  assert.equal((template.match(/<details\b/g) || []).length, 2);
});

test("every behaviour of the screen is kept: sources, playback, saving, export", () => {
  for (const name of ["selectVideoFile", "loadVideoFromUrl", "playVideo", "pauseVideo", "togglePlayPause", "toggleCaptioning", "toggleFullscreen", "seekToEntry", "deleteEntry", "exportTranscript", "resetAll", "loadSession", "deleteSession", "onVideoLoaded", "onTimeUpdate", "onVideoEnded", "onVideoPlay", "onVideoPause"]) {
    assert.equal(typeof mount("en")[name], "function", `${name} is gone`);
  }
  assert.match(script, /window\.electronAPI\?\.selectVideoFile\?\.\(\)/);
  assert.match(script, /fetch\(`\$\{API_BASE\}\/vision\/caption`/);
  assert.match(script, /auto_download: false/, "a missing model would be downloaded from the screen instead of being listed");
  assert.match(script, /emit\("caption-created", session\)/);
  assert.match(script, /store\.set\(STORAGE_KEY, structuredClone\(plain\)\)/);
});

test("the screen draws from the design tokens only, and its controls say what they do", () => {
  assert.equal(/\sstyle="/.test(template), false, "an inline style escapes the themes");
  assert.equal(/#[0-9a-fA-F]{3,8}\b|rgba?\(|gradient\(/.test(style), false, "a colour or a gradient written by hand");
  assert.match(style, /prefers-reduced-motion: reduce/);
  assert.match(style, /:focus-visible \{ outline: 2px solid var\(--bz-accent\)/);
  assert.match(style, /container-type: inline-size/);
  for (const [, tag] of template.matchAll(/(<button\b[^>]*>)\s*<span[^>]*class="material-symbols-outlined[^>]*>[^<]*<\/span>\s*<\/button>/g)) {
    assert.match(tag, /aria-label=/, `no accessible name: ${tag}`);
    assert.match(tag, /v-tip=/, `no tooltip: ${tag}`);
  }
  for (const [tag] of template.matchAll(/<button\b[^>]*:disabled=[^>]*>/g)) assert.match(tag, /v-tip=/, `a control that can be disabled does not say why: ${tag}`);
  // No model is named on the screen: a missing one is a download requirement of the workflow.
  for (const { code } of supportedLocales) assert.doesNotMatch(Object.values(catalog(code)).join("\n"), /qwen|0\.8b|llava|florence|moondream/i, `${code}: a model name is in the catalog`);
});

test("a failure is said in the screen's language; the service's own words wait in a tooltip", () => {
  // The download and vision services answer in English: their words never stand in the screen's sentence.
  assert.doesNotMatch(script, /analysisError\.value = e\.message/, "the service's English reaches the screen");
  // One set of failure rules for every workflow screen: a missing file reads as Download Required everywhere.
  assert.match(script, /import \{ screenError, responseFailure, failureText, failureDetail \} from "\.\/serviceError\.js";/);
  assert.doesNotMatch(script, /const (?:screenError|serviceError|serviceDetail) =/, "a second copy of the shared failure rules");
  assert.match(script, /analysisError\.value = failureText\(e, "captioningScreen\.errorFrame"\);\s*analysisErrorDetail\.value = failureDetail\(e\);/);
  assert.match(script, /sourceError\.value = failureText\(e, "captioningScreen\.errorDownload"\);\s*sourceErrorDetail\.value = failureDetail\(e\);/);
  // A video with no name of its own is the catalog's untitled video, in the screen's language.
  assert.doesNotMatch(script, /\|\| "video"/);
  for (const { code } of supportedLocales) assert.doesNotMatch(catalog(code).errorDownload, /\{message\}/, `${code}: the download failure carries the raw message`);
  for (const [line, detail] of [["analysisError", "analysisErrorDetail"], ["sourceError && !videoLoaded", "sourceErrorDetail"]])
    assert.ok(template.includes(`<p v-if="${line}" v-tip="${detail}" class="cap-notice" role="alert" :tabindex="${detail} ? 0 : null">`), `${line}: the service's words are not reachable`);
});

test("one filled button at a time, titles 12px over their rows, and surfaces that show in light", () => {
  // Play leads while the video is watched; once it is over, saving the account does, and play steps back.
  assert.match(template, /<button type="button" class="bz-btn" :class="\{ 'bz-btn--primary': !exportLeads \}" @click="togglePlayPause">/);
  assert.match(template, /:class="\{ 'bz-btn--primary': exportLeads \}" @click="exportTranscript"/);
  assert.equal((template.match(/class="bz-btn bz-btn--primary"/g) || []).length, 0, "a button filled in every state");
  // Spacing: no negative margin pulls a list onto its title; the title stands 12px over it; status groups 24px apart.
  assert.doesNotMatch(style, /margin[a-z-]*: calc\(-1/);
  assert.match(style, /\.cap-section \{ display: grid; gap: var\(--bz-space-3\);/);
  assert.match(style, /\.cap-status \{ display: grid; gap: var\(--bz-space-5\);/);
  // Figures at the metric size, as on every workflow screen.
  assert.match(style, /\.cap-figure dd b \{ font-size: var\(--bz-type-metric\); line-height: var\(--bz-leading-metric\);/);
  // Panel and card are white on a near-white canvas in light: hover and the notice need a surface that shows.
  assert.match(style, /\.cap-drop:hover \{ background: var\(--bz-raised\); \}/);
  assert.match(style, /\.cap-notice \{[^}]*background: var\(--bz-danger-soft\);/);
  // Running text is never set wider or narrower than the measure by hand; only the frame of the picture has a width.
  for (const [, selector, body] of style.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/\.cap-stage\s*$/.test(selector.trim())) assert.doesNotMatch(body, /(?:^|;)\s*max-width: \d+(?:ch|px)/, `${selector.trim()}: a width written by hand`);
  }
  for (const rule of ["cap-caption", "cap-now", "cap-scope", "cap-notice", "cap-network", "cap-field"]) assert.match(style, new RegExp(`\\.${rule} \\{[^}]*max-width: var\\(--bz-measure\\)`), `${rule}: running text is not capped at the measure`);
  // A title sits 12px over its rows: its head is no taller than the title or the button beside it.
  assert.doesNotMatch(style, /\.cap-section__head \{[^}]*min-height/);
  // The play mark on the picture is quiet: it never stands as a second filled control beside the named one.
  assert.doesNotMatch(style, /\.cap-screen__toggle [^{]*\{[^}]*background: var\(--bz-accent\)/);
});
