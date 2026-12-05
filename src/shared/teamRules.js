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
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, ten: 10, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, sept: 7, huit: 8, dix: 10 };
function amount(t) {
  const m = t.match(/(\d{1,3})\s*(h\b|hours?|heures?|days?|jours?|j\b|weeks?|semaines?)/) || t.match(/\b(one|two|three|four|five|six|seven|eight|ten|une?|deux|trois|quatre|cinq|sept|huit|dix)\s+(hours?|heures?|days?|jours?|weeks?|semaines?)/);
  if (!m) return null;
  const n = /^\d/.test(m[1]) ? Number(m[1]) : WORDS[m[1]];
  if (/^(h|hour|heure)/.test(m[2])) return Math.max(1, Math.ceil(n / 24));
  return /^(week|semaine)/.test(m[2]) ? n * 7 : n;
}
const PATTERNS = [
  ["task_stalled", (t) => /(tache|task|travail|travaux|work\b)/.test(t) && /(bloqu|stall|stuck|train|inactiv|sans (changement|nouvelle|avancee|suite)|no (change|progress|update)|n.avance)/.test(t)],
  ["next_date_within", (t) => /(date|prochain|next)/.test(t) && /(suivi|relance|follow)/.test(t) && /(chaque|tout|toujours|every|each|always)/.test(t)],
  ["followup_within", (t) => /(relanc|follow.?up|rappel|chase)/.test(t) && /(devis|offre|proposition|quote|proposal|offer)/.test(t)],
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
    return normalizeRule({ rule: hit[0], params: { days, act: /\b(prepar|propos|draft|redig|write|ecri)/.test(t) } });
  } catch {
    return null;
  }
}
/** Whether a sentence reads as an instruction to keep, rather than a question or a one-off request. */
export const looksStanding = (text) => /(toujours|chaque|tout(e|es)?\s|tous les|systematiquement|desormais|a partir de maintenant|always|every|each|whenever|from now on|sous \d|within \d|dans les \d)/.test(fold(text));
