/**
 * A register hold in the owner's language (review 14 R8). A team that waits on the company register says why in
 * English, the words its next model call reads (shared/registerGuard.js); the owner's screens say the same reason
 * with the keys of the company screen catalog, in the seven languages: the fact and the subject (or, when the team
 * was not told whose fact it is, the kind of record) in the owner's words.
 */
import { holdOf } from "../shared/registerGuard.js";
import { companyScreenRows } from "./screen-company.js";
import { FACT_KEYS, KIND_KEYS } from "../services/company/registerPresentation.js";

const LOCALES = ["en", "zh", "ko", "ja", "es", "fr", "ru"];
const STATUS_ROWS = { disputed: "holdDisputed", answered: "holdAnswered", unread: "holdUnread" };

/** The reason in the owner's language, or null when the message is not a register hold. */
export function holdText(message, locale = "en") {
  const hold = holdOf(message);
  if (!hold) return null;
  const i = Math.max(0, LOCALES.indexOf(String(locale || "en").slice(0, 2)));
  const word = (key) => { const row = companyScreenRows[String(key).replace(/^companyScreen\./, "")]; return row?.[i] || row?.[0] || ""; };
  const fact = FACT_KEYS[hold.fact] ? word(FACT_KEYS[hold.fact]) : hold.fact;
  const subject = hold.kind !== undefined ? (KIND_KEYS[hold.kind] ? word(KIND_KEYS[hold.kind]) : "") : hold.subject;
  // "{subject} · {fact}" is one label in every language: the fact alone when no subject may be said.
  return word(STATUS_ROWS[hold.status]).replace("{subject} · {fact}", () => (subject ? `${subject} · ${fact}` : fact));
}

/** An error as the owner reads it: a register hold in their language, any other message as it was written. */
export const shownError = (message, locale = "en") => holdText(message, locale) ?? message;
