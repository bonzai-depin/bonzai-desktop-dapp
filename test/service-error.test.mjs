import assert from "node:assert/strict";
import test from "node:test";
import { workflowFailureMessages } from "../src/i18n/workflow-failures.js";
import { supportedLocales } from "../src/i18n/messages.js";

// The i18n module reads the saved language at load; a French reader is the case that shows a translation.
// Node may define both as globals without storage behind them: they are replaced, not filled in.
Object.defineProperty(globalThis, "localStorage", { value: { getItem: () => "fr", setItem() {} }, configurable: true, writable: true });
Object.defineProperty(globalThis, "navigator", { value: { language: "fr" }, configurable: true, writable: true });
const { i18n } = await import("../src/i18n/index.js");
const { isMissingFile, isBusy, isNoSpace, screenError, serviceFailure, responseFailure, failureText, failureDetail, MISSING_FILE_KEY, BUSY_KEY, NO_SPACE_KEY } = await import("../src/components/skills/serviceError.js");
i18n.state.locale = "fr";
const fr = workflowFailureMessages.fr.workflowFailure;
const path = "/Users/someone/bonzai-models/vision/hand_landmarker.task";

test("a missing file reads as the Download Required sentence, from a 412 or the service's code", () => {
  for (const answer of [{ status: 409, code: "model_missing" }, { status: 412 }, { code: "model_missing" }, { code: "assets_missing" }, { status: 500, code: "repos_missing" }]) {
    assert.equal(isMissingFile(answer.status, answer.code), true, JSON.stringify(answer));
    assert.equal(serviceFailure("tcgScreen.errorReading", { ...answer, error: path }).message, fr.missingFile);
  }
  assert.equal(isMissingFile(500, "internal"), false);
  assert.equal(isMissingFile(undefined, undefined), false);
});

// A busy device answers 409 too: telling its reader to download a file they already have sends them the wrong way.
test("a 409 that names no missing file says the device is busy, never Download Required", async () => {
  const busy = responseFailure("tcgScreen.errorReading", { status: 409 }, { error: "Local inference is busy" });
  assert.equal(busy.message, fr.busy);
  assert.equal(busy.detail, "Local inference is busy");
  assert.equal(serviceFailure("tcgScreen.errorReading", { status: 409, error: "An image generation is already running" }).message, fr.busy);
  assert.equal(failureText(Object.assign(new Error("Conflict"), { status: 409 }), "tcgScreen.errorReading"), fr.busy);
  assert.equal(isBusy(409, "model_missing"), false);
  assert.equal(isBusy(412), false);
  assert.equal(isMissingFile(409), false);
  assert.equal(BUSY_KEY, "workflowFailure.busy");
  for (const { code } of supportedLocales) {
    const sentence = workflowFailureMessages[code]?.workflowFailure?.busy;
    assert.ok(sentence && !/\{/.test(sentence), code);
  }
});

// The server refuses a download that cannot fit before it starts (507, insufficient_space). Saying a file is
// missing, or showing "Prefetch failed (507)", would send the reader to a Download button that cannot work.
test("a download refused for lack of space says it does not fit, never Download Required", () => {
  const body = { ok: false, error: "insufficient_space", message: "This download does not fit in the free space on this computer.", download_bytes: 68e9, free_bytes: 12e9 };
  const refused = responseFailure("tcgScreen.errorReading", { status: 507 }, body);
  assert.equal(refused.message, fr.noSpace);
  assert.equal(refused.detail, body.message);
  assert.equal(failureText(Object.assign(new Error("Insufficient Storage"), { status: 507 }), "tcgScreen.errorReading"), fr.noSpace);
  assert.equal(serviceFailure("tcgScreen.errorReading", { code: "insufficient_space" }).message, fr.noSpace);
  assert.equal(isNoSpace(507), true);
  assert.equal(isNoSpace(500, "insufficient_space"), true);
  assert.equal(isNoSpace(412), false);
  assert.equal(isMissingFile(507, "insufficient_space"), false);
  assert.equal(NO_SPACE_KEY, "workflowFailure.noSpace");
  for (const { code } of supportedLocales) {
    const sentence = workflowFailureMessages[code]?.workflowFailure?.noSpace;
    assert.ok(sentence && !/\{/.test(sentence) && sentence !== workflowFailureMessages[code].workflowFailure.missingFile, code);
  }
});

test("any other failure is the screen's own sentence, and the service's words wait only in the detail", () => {
  const failure = serviceFailure("tcgScreen.errorReading", { status: 500, error: `Traceback: cannot open ${path}` });
  assert.equal(failure.message, i18n.t("tcgScreen.errorReading"));
  assert.doesNotMatch(failure.message, /hand_landmarker|\/Users\//);
  assert.equal(failure.detail, `Traceback: cannot open ${path}`);
  assert.equal(failureText(failure, "tcgScreen.errorUnreachable"), failure.message);
  assert.equal(failureDetail(failure), failure.detail);
});

test("a fetch answer is read for its status and code, as the Flask routes write them", async () => {
  const refused = responseFailure("captioningScreen.errorFrame", { status: 409 }, { error: "Kokoro narration files are not on this device: config.json", code: "model_missing", pipeline: "audio_turbo" });
  assert.equal(refused.message, fr.missingFile);
  assert.equal(refused.detail, "Kokoro narration files are not on this device: config.json");
  const assets = responseFailure("captioningScreen.errorFrame", { status: 412 }, { error: "assets_missing", message: "Required assets are not available locally." });
  assert.equal(assets.message, fr.missingFile);
  assert.equal(assets.detail, "Required assets are not available locally.");
  const broken = responseFailure("captioningScreen.errorFrame", { status: 500 }, { error: "CUDA out of memory" });
  assert.equal(broken.message, i18n.t("captioningScreen.errorFrame"));
  assert.equal(broken.detail, "CUDA out of memory");
});

test("a thrown error the screen did not write is never shown as is", () => {
  const thrown = new Error(`ENOENT: no such file or directory, open '${path}'`);
  assert.equal(failureText(thrown, "tcgScreen.errorReading"), i18n.t("tcgScreen.errorReading"));
  assert.equal(failureDetail(thrown), thrown.message);
  // An error that carries a missing-file status still reads as a download.
  assert.equal(failureText(Object.assign(new Error("Precondition failed"), { status: 412 }), "tcgScreen.errorReading"), fr.missingFile);
  // The screen's own sentence has nothing behind it.
  const own = screenError("tcgScreen.errorReading");
  assert.equal(failureText(own, "tcgScreen.errorUnreachable"), i18n.t("tcgScreen.errorReading"));
  assert.equal(failureDetail(own), null);
  assert.equal(failureDetail(new Error("   ")), null);
});

test("the shared sentences exist in every language, name that language's Download Required, and hold no placeholder", () => {
  const label = { en: "Download Required", zh: "需要下载", ko: "다운로드 필요", ja: "ダウンロードが必要です", es: "Descarga necesaria", fr: "Téléchargement requis", ru: "Требуется скачивание" };
  for (const { code } of supportedLocales) {
    const messages = workflowFailureMessages[code]?.workflowFailure;
    assert.ok(messages, code);
    for (const key of ["missingFile", "waitForDownload"]) {
      assert.ok(messages[key]?.includes(label[code]), `${code}.${key}`);
      assert.doesNotMatch(messages[key], /\{/, `${code}.${key}`);
    }
  }
  assert.equal(MISSING_FILE_KEY, "workflowFailure.missingFile");
});
