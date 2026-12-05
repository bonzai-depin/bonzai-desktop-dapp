/**
 * How a capability listed by a brokerage server is classed before BonzAI may call it. The class
 * decides whether the person's fresh confirmation is required, so it fails closed: a capability is
 * a read or a review only when its name says so in a known way, and anything else, including a
 * name nobody has seen before, is treated as a change to the account. The broker's own hints can
 * make a capability stricter, never looser. Shared by the main process, which enforces it, and
 * the console, which shows the class and the reason beside each capability.
 */
export const READ_VERBS = Object.freeze(["get", "list", "search", "read", "view", "fetch", "describe", "lookup"]);
export const REVIEW_VERBS = Object.freeze(["review", "preview", "simulate", "quote", "validate"]);
/** Words that act on the account. `order` is also a noun: a review of an order stays a review. */
export const ACTION_WORDS = Object.freeze(["place", "submit", "execute", "cancel", "replace", "modify", "update", "create", "delete", "buy", "sell"]);
export const ORDER_WORDS = Object.freeze([...ACTION_WORDS, "order"]);

const words = (name) => String(name ?? "").replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** `{ classification, reason, word }` for one capability. `reason` is a code the console words. */
export function explainBrokerageTool(tool = {}) {
  const parts = words(tool.name), first = parts[0] || "", hints = tool.annotations || {};
  const acting = parts.find((w) => ACTION_WORDS.includes(w)), ordering = parts.find((w) => ORDER_WORDS.includes(w));
  let out;
  if (REVIEW_VERBS.includes(first)) out = acting ? { classification: "mutation", reason: "action_word", word: acting } : { classification: "review", reason: "review_verb", word: first };
  else if (READ_VERBS.includes(first)) out = ordering ? { classification: "mutation", reason: "action_word", word: ordering } : { classification: "read", reason: "read_verb", word: first };
  else out = ordering ? { classification: "mutation", reason: "action_word", word: ordering } : { classification: "mutation", reason: "unrecognised", word: null };
  // The server's hints are untrusted: they can only take a capability out of the unconfirmed classes.
  if (out.classification !== "mutation" && (hints.destructiveHint === true || hints.readOnlyHint === false)) return { classification: "mutation", reason: "server_hint", word: null };
  return out;
}
export const classifyBrokerageTool = (name, annotations) => explainBrokerageTool({ name, annotations }).classification;
/** Whether a call may go without the person's fresh confirmation. Anything not known to be safe may not. */
export const callsWithoutConfirmation = (classification) => classification === "read" || classification === "review";

/** The class as the console names it. */
export const brokerageClassLabel = (classification) => ({ read: "Read only", review: "Review only" })[classification] || "Account change";
/** Why a capability got its class, in one sentence the person can check against its name. */
export function brokerageClassReason({ classification, reason, word } = {}) {
  if (reason === "read_verb") return `Its name starts with “${word}”, which only reads. It runs without a confirmation.`;
  if (reason === "review_verb") return `Its name starts with “${word}”: it prepares or prices, and places nothing. It runs without a confirmation.`;
  if (reason === "action_word") return `Its name contains “${word}”. It asks for your confirmation every time.`;
  if (reason === "server_hint") return "The broker’s server marks it as changing data. It asks for your confirmation every time.";
  if (callsWithoutConfirmation(classification)) return "";
  return "BonzAI does not recognise this capability’s name, so it is treated as a change to your account. It asks for your confirmation every time.";
}
