// What a workflow screen says when a service fails, in the reader's language.
// A 412, or a code saying a model or asset is missing, means a file the step reads is not on this device:
// the screen says the Download Required sentence. A 507, or the code insufficient_space, is a download the
// server refused before it started because it does not fit in the free space: the screen says so. A 409
// without a missing-file code is a device busy with other work (the inference queue, an image already
// running): the screen says to try again in a moment.
// Anything else gets the screen's own sentence for that step.
// The service's own words, which can hold a path or a filename, are kept as a detail for a tooltip, never shown.
import { i18n } from "../../i18n/index.js";

export const MISSING_FILE_KEY = "workflowFailure.missingFile";
export const BUSY_KEY = "workflowFailure.busy";
export const NO_SPACE_KEY = "workflowFailure.noSpace";
const MISSING_FILE_CODES = new Set(["model_missing", "assets_missing", "repos_missing"]);

const rawText = (value) => {
  const text = typeof value === "string" ? value.trim() : value == null ? "" : String(value?.message ?? value).trim();
  return text || null;
};

/** Whether a service answer means a file the step needs is not on this device. */
export function isMissingFile(status, code) {
  return Number(status) === 412 || MISSING_FILE_CODES.has(String(code || ""));
}

/** Whether a service answer is a download refused because it does not fit in the free space. */
export function isNoSpace(status, code) {
  return Number(status) === 507 || String(code || "") === "insufficient_space";
}

/** Whether a service answer means the device is busy with other work: a 409 that names no missing file. */
export function isBusy(status, code) {
  return Number(status) === 409 && !isMissingFile(status, code);
}

const keyFor = (status, code, fallbackKey) => (isNoSpace(status, code) ? NO_SPACE_KEY : isMissingFile(status, code) ? MISSING_FILE_KEY : isBusy(status, code) ? BUSY_KEY : fallbackKey);

/** A failure the screen words itself from its own catalog: nothing waits behind it. */
export function screenError(key, params) {
  return Object.assign(new Error(i18n.t(key, params)), { screenText: true, detail: null });
}

/** A service's answer as the screen says it; `error` is the service's own words, kept for the tooltip. */
export function serviceFailure(fallbackKey, { status, code, error } = {}, params) {
  return Object.assign(new Error(i18n.t(keyFor(status, code, fallbackKey), params)), { screenText: true, detail: rawText(error), status, code });
}

/** From a fetch Response and its parsed body: the services answer {error, code} or {error: code, message}. */
export function responseFailure(fallbackKey, response, body, params) {
  const code = body?.code || body?.error;
  return serviceFailure(fallbackKey, { status: response?.status, code, error: body?.message || body?.error }, params);
}

/** What a catch block shows: the screen's sentence; a thrown text only when the screen wrote it. */
export function failureText(error, fallbackKey, params) {
  if (error?.screenText) return error.message;
  return i18n.t(keyFor(error?.status, error?.code, fallbackKey), params);
}

/** The service's own words behind a failure, for the tooltip; null when there are none. */
export function failureDetail(error) {
  if (error?.screenText) return error.detail || null;
  return rawText(error);
}
