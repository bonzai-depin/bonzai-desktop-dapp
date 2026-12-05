/**
 * Standing instructions of any team, as fixed rules. A rule is a code and whole numbers; the screen
 * reads it back as a sentence built from those same numbers, and the checks use nothing else. No
 * model interprets an instruction at run time. Maintenance keeps its own four rules in
 * `maintenancePolicies.js`; every other team's rules are listed here, by the domain they speak of.
 */
export const TEAM_RULES = Object.freeze({
  // Every team: a task in progress that nothing changed for N days is flagged.
  task_stalled: { domain: "team", unit: "days", min: 1, max: 90, action: null },
  // Sales: an offer sent is followed up within N days.
  followup_within: { domain: "sales", unit: "days", min: 1, max: 120, action: "followup" },
  // Sales: a new enquiry or complaint is answered within N days.
  answer_within: { domain: "sales", unit: "days", min: 1, max: 60, action: "reply" },
  // Sales: every open case carries a next follow-up date, N days after its last change.
  next_date_within: { domain: "sales", unit: "days", min: 1, max: 120, action: "plan_followup" },
});
/**
 * What each prepared action touches. Only an internal, reversible kind can ever be earned
 * (`earnedRule.js`): a text for a customer is prepared and always waits for its reader.
 */
export const TEAM_ACTIONS = Object.freeze({
  followup: { domain: "sales", effect: "external", reversible: false, drafts: true },
  reply: { domain: "sales", effect: "external", reversible: false, drafts: true },
  plan_followup: { domain: "sales", effect: "internal", reversible: true, drafts: false },
});
export const ACTION_STREAK = 10;

export function normalizeRule(input = {}) {
  const spec = TEAM_RULES[input.rule];
  if (!spec) throw new Error("Unknown standing instruction.");
  const n = Number(input.params?.[spec.unit]);
  if (!Number.isInteger(n) || n < spec.min || n > spec.max) throw new Error(`Give a whole number of ${spec.unit} between ${spec.min} and ${spec.max}.`);
  const params = { [spec.unit]: n };
  // An instruction only watches until the owner tells it to act; acting starts when it is told to.
  if (input.params?.act === true && spec.action) {
    params.act = true;
    if (Number(input.params.actAt) > 0) params.actAt = Number(input.params.actAt);
  }
  return { rule: input.rule, domain: spec.domain, params };
}

const fold = (v) => String(v ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
const UNITS = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16,
  one: 1, two: 2, three: 3, four: 4, five: 5, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { vingt: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const NUMBER_WORD = Object.keys({ ...UNITS, ...TENS }).sort((a, b) => b.length - a.length).join("|");
/** A number written in words, whole: "quinze", "vingt-deux", "dix-sept", "twenty one". Null when a word is not a number. */
export function wordNumber(text) {
  let total = 0;
  for (const w of String(text).split(/[\s-]+/).filter((x) => x && x !== "et" && x !== "and")) {
    const n = UNITS[w] ?? TENS[w];
    if (n == null) return null;
    total += n;
  }
  return total || null;
}
function amount(t) {
  const unit = "(h\\b|hours?|heures?|days?|jours?|j\\b|weeks?|semaines?)";
  const m = t.match(new RegExp(`(?<![\\d.,/])(\\d{1,3})\\s*${unit}`)) || t.match(new RegExp(`(?<![\\p{L}-])((?:${NUMBER_WORD})(?:(?:-| et | and | )(?:${NUMBER_WORD}))*)\\s+${unit}`, "u"));
  if (!m) return null;
  const n = /^\d/.test(m[1]) ? Number(m[1]) : wordNumber(m[1]);
  if (!n) return null;
  if (/^(h|hour|heure)/.test(m[2])) return Math.max(1, Math.ceil(n / 24));
  return /^(week|semaine)/.test(m[2]) ? n * 7 : n;
}
const PATTERNS = [
  ["task_stalled", (t) => /(tache|task|travail|travaux|work\b)/.test(t) && /(bloqu|stall|stuck|train|inactiv|sans (changement|nouvelle|avancee|suite)|no (change|progress|update)|n.avance)/.test(t)],
  ["next_date_within", (t) => /(date|prochain|next)/.test(t) && /(suivi|relance|follow)/.test(t) && /(chaque|tout|toujours|every|each|always)/.test(t)],
  ["followup_within", (t) => /\b(relanc|follow(ed|s|ing)?.?up|rappel|chas(e|ed|es|ing)\b)/.test(t) && /(devis|offre|proposition|quote|proposal|offer)/.test(t)],
  ["answer_within", (t) => /(repon|answer|reply|respond|accus)/.test(t) && /(demande|enquiry|request|reclamation|plainte|complaint)/.test(t)],
];
/**
 * Reads a sentence the owner typed into a rule, by fixed patterns in French and English, among the
 * rules of the domains this team has. It returns null rather than guess. Whatever it returns is
 * shown back as the rule's own sentence before anything is saved.
 */
export function parseRule(text, domains = ["team"]) {
  const t = fold(text), days = amount(t);
  if (!days) return null;
  const hit = PATTERNS.find(([rule, test]) => domains.includes(TEAM_RULES[rule].domain) && test(t));
  if (!hit) return null;
  try {
    return normalizeRule({ rule: hit[0], params: { days, act: ACTS.test(t) } });
  } catch {
    return null;
  }
}
/**
 * The instruction as the model described it (`sentenceReading.checkReading`), held to the rules
 * this team has: the kind must be one of them, the delay is parsed here from the words the model
 * pointed at, and `normalizeRule` holds it to the rule's range. Null when any of it fails.
 */
export function ruleFrom(described, domains = ["team"]) {
  const spec = TEAM_RULES[described?.rule];
  if (!spec || !domains.includes(spec.domain) || !described.span) return null;
  const days = amount(fold(described.span));
  if (!days) return null;
  try {
    return normalizeRule({ rule: described.rule, params: { days, act: described.prepares === true } });
  } catch {
    return null;
  }
}
// The verb that tells the team to prepare the action, as a verb: "proposition" and "proposal" are nouns of the trade.
const ACTS = /\b(?:prepar(?:e|er|es|ez|ons)|propos(?:e|er|es|ez|ons)|draft|redig(?:e|er|es|ez)|write|ecri(?:s|t|re|vez))\b/;
/**
 * Whether a sentence reads as an instruction to keep, rather than a question or something that
 * happened once: it says "always", "every", "from now on", or it speaks of the team's records in
 * general ("les devis", "all quotes"). A delay alone ("relancer dans 5 jours") is one case's own
 * follow-up, not a rule.
 */
export const looksStanding = (text) => {
  const t = fold(text);
  return /\b(toujours|chaque|toute?s?|tous les|systematiquement|desormais|a partir de maintenant|always|every|each|whenever|from now on|any)\b/.test(t)
    || /\b(les|des|aux|nos|mes|all|our|my)\s+(nouvelles?\s+|new\s+)?(devis|offres|propositions|quotes|proposals|offers|taches|tasks|demandes|requests|enquiries|reclamations|complaints|dossiers|cases)\b/.test(t);
};
