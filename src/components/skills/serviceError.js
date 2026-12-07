// What a workflow screen says when a service fails, in the reader's language.
// A 409 or 412, or a code saying a model or asset is missing, means a file the step reads is not on this device:
// the screen says the Download Required sentence. Anything else gets the screen's own sentence for that step.
// The service's own words, which can hold a path or a filename, are kept as a detail for a tooltip, never shown.
import { i18n } from "../../i18n/index.js";

export const MISSING_FILE_KEY = "workflowFailure.missingFile";
const MISSING_FILE_STATUSES = new Set([409, 412]);
const MISSING_FILE_CODES = new Set(["model_missing", "assets_missing", "repos_missing"]);

const rawText = (value) => {
  const text = typeof value === "string" ? value.trim() : value == null ? "" : String(value?.message ?? value).trim();
  return text || null;
};

/** Whether a service answer means a file the step needs is not on this device. */
export function isMissingFile(status, code) {
  return MISSING_FILE_STATUSES.has(Number(status)) || MISSING_FILE_CODES.has(String(code || ""));
}

/** A failure the screen words itself from its own catalog: nothing waits behind it. */
export function screenError(key, params) {
  return Object.assign(new Error(i18n.t(key, params)), { screenText: true, detail: null });
}

/** A service's answer as the screen says it; `error` is the service's own words, kept for the tooltip. */
export function serviceFailure(fallbackKey, { status, code, error } = {}, params) {
  const key = isMissingFile(status, code) ? MISSING_FILE_KEY : fallbackKey;
  return Object.assign(new Error(i18n.t(key, params)), { screenText: true, detail: rawText(error), status, code });
}

/** From a fetch Response and its parsed body: the services answer {error, code} or {error: code, message}. */
export function responseFailure(fallbackKey, response, body, params) {
  const code = body?.code || body?.error;
  return serviceFailure(fallbackKey, { status: response?.status, code, error: body?.message || body?.error }, params);
}

/** What a catch block shows: the screen's sentence; a thrown text only when the screen wrote it. */
export function failureText(error, fallbackKey, params) {
  if (error?.screenText) return error.message;
  return i18n.t(isMissingFile(error?.status, error?.code) ? MISSING_FILE_KEY : fallbackKey, params);
}

/** The service's own words behind a failure, for the tooltip; null when there are none. */
export function failureDetail(error) {
  if (error?.screenText) return error.detail || null;
  return rawText(error);
}
