/**
 * Standing instructions of any team, as fixed rules. A rule is a code and whole numbers; the screen
 * reads it back as a sentence built from those same numbers, and the checks use nothing else. No
 * model interprets an instruction at run time. Maintenance keeps its own four rules in
 * `maintenancePolicies.js`; every other team's rules are listed here, by the domain they speak of.
 */
import { amountsIn } from "./salesDesk.js";
import { unreadAct, JOINS } from "./teamOrders.js";

export const TEAM_RULES = Object.freeze({
  // Every team: a task in progress that nothing changed for N days is flagged.
  task_stalled: { domain: "team", unit: "days", min: 1, max: 90, action: null },
  // Sales: an offer sent is followed up within N days.
  followup_within: { domain: "sales", unit: "days", min: 1, max: 120, action: "followup" },
  // Sales: a new enquiry or complaint is answered within N days.
  answer_within: { domain: "sales", unit: "days", min: 1, max: 60, action: "reply" },
  // Sales: every open case carries a next follow-up date, N days after its last change.
  next_date_within: { domain: "sales", unit: "days", min: 1, max: 120, action: "plan_followup" },
  // Music video and anime, where the job market is configured: when the shots left would take this
  // device more than N minutes, buying their rendering is proposed. It never goes alone.
  render_limit: { domain: "market", unit: "minutes", min: 5, max: 1440, action: null },
});
/**
 * What each prepared action touches. Only an internal, reversible kind can ever be earned
 * (`earnedRule.js`): a text for a customer is prepared and always waits for its reader.
 */
export const TEAM_ACTIONS = Object.freeze({
  followup: { domain: "sales", effect: "external", reversible: false, drafts: true },
  reply: { domain: "sales", effect: "external", reversible: false, drafts: true },
  plan_followup: { domain: "sales", effect: "internal", reversible: true, drafts: false },
  // Paying a provider: the owner's wallet step, after the owner's approval, every time.
  buy_rendering: { domain: "market", effect: "financial", reversible: false, drafts: false },
});
export const ACTION_STREAK = 10;

export function normalizeRule(input = {}) {
  const spec = TEAM_RULES[input.rule];
  if (!spec) throw new Error("Unknown standing instruction.");
  const n = Number(input.params?.[spec.unit]);
  if (!Number.isInteger(n) || n < spec.min || n > spec.max) throw new Error(`Give a whole number of ${spec.unit} between ${spec.min} and ${spec.max}.`);
  const params = { [spec.unit]: n };
  // Working days, and the amounts the instruction speaks of, are part of the rule: the checks count with them.
  if (input.params?.working === true) params.working = true;
  for (const key of ["minCents", "maxCents"]) {
    const v = input.params?.[key];
    if (v == null) continue;
    if (!Number.isSafeInteger(v) || v <= 0 || !AMOUNT_RULES.includes(input.rule)) throw new Error("This instruction cannot carry that amount.");
    params[key] = v;
  }
  // An instruction only watches until the owner tells it to act; acting starts when it is told to.
  if (input.params?.act === true && spec.action) {
    params.act = true;
    if (Number(input.params.actAt) > 0) params.actAt = Number(input.params.actAt);
  }
  return { rule: input.rule, domain: spec.domain, params };
}

const fold = (v) => String(v ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[’‘`´]/g, "'");
// The rules that speak of records carrying an amount.
const AMOUNT_RULES = ["followup_within", "next_date_within"];
const UNITS = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16,
  one: 1, two: 2, three: 3, four: 4, five: 5, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { vingt: 20, vingts: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const HUNDREDS = ["cent", "cents", "hundred"];
const NUMBER_WORD = [...Object.keys({ ...UNITS, ...TENS }), ...HUNDREDS].sort((a, b) => b.length - a.length).join("|");
/**
 * A number written in words, whole, as French and English build it: "quinze", "vingt-deux",
 * "dix-sept", "soixante-dix", "quatre-vingts", "quatre-vingt-dix", "cent vingt", "twenty one",
 * "one hundred and twenty". Null when a word is not a number or the words build none ("vingt-vingt").
 */
export function wordNumber(text) {
  const words = fold(text).split(/[\s-]+/).filter((x) => x && x !== "et" && x !== "and");
  let total = 0, last = null, tail = 0;
  for (const w of words) {
    if (HUNDREDS.includes(w)) {
      if (last === "tens" || last === "hundred" || (last === "unit" && !(total >= 1 && total <= 9))) return null;
      total = (total || 1) * 100; last = "hundred"; tail = 0;
    } else if (w in TENS) {
      const n = TENS[w];
      // "quatre-vingt": four twenties.
      if (last === "unit" && tail === 4 && n === 20 && w.startsWith("vingt")) { total += 76; tail = 80; last = "tens"; continue; }
      if (last === "unit" || last === "tens" || w === "vingts") return null;
      total += n; tail = n; last = "tens";
    } else if (w in UNITS) {
      const n = UNITS[w];
      if (last === "unit") {
        // "dix-sept", "dix-huit", "dix-neuf".
        if (!(tail === 10 && n >= 7 && n <= 9)) return null;
        total += n; tail = 10 + n; continue;
      }
      // "soixante-dix" and "quatre-vingt-dix" take the teens; every other ten takes one to nine.
      if (last === "tens" && n > (tail === 60 || tail === 80 ? 19 : 9)) return null;
      total += n; tail = n; last = "unit";
    } else return null;
  }
  return total || null;
}
// Units in the words they are written in: French and English, and Spanish, German and Dutch (folded: "días" is "dias").
// A unit written otherwise is not read here; a rule the model names with such a delay is asked, never kept as less.
const UNIT = "(h\\b|hours?|heures?|horas?|stunden?|uur|uren|days?|jours?|j\\b|dias?|tage|tagen|tag|dagen|dag|werktage|werktagen|werktag|arbeitstage|arbeitstagen|arbeitstag|werkdagen|werkdag|weeks?|semaines?|semanas?|wochen?|weken|months?|mois|meses|monate|monaten|monat|maanden|maand)";
const HOURS = /^(h|hour|heure|hora|stunde|uur|uren)/, WEEKS = /^(week|semaine|semana|woche|weken)/, MONTHS = /^(month|mois|meses|monat|maand)/;
// A day, and the units that are working days by themselves ("Werktage", "werkdagen").
const DAYS = /^(day|jour|j$|dia|tag|dag|werktag|arbeitstag|werkdag)/, WORKING_UNIT = /^(werktag|arbeitstag|werkdag)/;
const NUM = `(?:\\d{1,4}|(?:${NUMBER_WORD})(?:(?:-| et | and | )(?:${NUMBER_WORD}))*)`;
/**
 * Every delay the sentence gives, each as `{ days, working, quote }` or `{ unread, quote }` when its
 * words could not be read whole: a range ("7 à 10 jours"), number words that build no number, a
 * vague quantity ("quelques jours"), working hours. Hours are rounded up to days, a week is 7 days
 * and a month 30.
 */
function delaysIn(t) {
  const out = [];
  for (const m of t.matchAll(new RegExp(`(?<![\\p{L}\\d.,/-])(${NUM})(\\s*(?:a|-|–|to|ou|or|o|y|bis|oder|und|tot|of|en)\\s*${NUM})?\\s*(working\\s+|business\\s+)?${UNIT}(\\s+(?:ouvres?|ouvrables?|habiles|laborables))?(?![\\p{L}])`, "gu"))) {
    const quote = m[0].trim(), n = /^\d/.test(m[1]) ? Number(m[1]) : wordNumber(m[1]), unit = m[4], working = !!(m[3] || m[5]) || WORKING_UNIT.test(unit);
    const days = n === 0 ? 0 : !n ? null : HOURS.test(unit) ? Math.max(1, Math.ceil(n / 24)) : WEEKS.test(unit) ? n * 7 : MONTHS.test(unit) ? n * 30 : n;
    if (m[2] || days == null || (working && !DAYS.test(unit))) out.push({ unread: true, quote, index: m.index });
    else out.push({ days, working, quote, index: m.index });
  }
  for (const m of t.matchAll(new RegExp(`(?<![\\p{L}])(?:quelques|plusieurs|several|a few|a couple of|some|unos|unas|algunos|algunas|varios|varias|einige|ein paar|mehrere|enkele|een paar|meerdere)\\s+${UNIT}(?![\\p{L}])`, "gu"))) out.push({ unread: true, quote: m[0].trim(), index: m.index });
  return out;
}
const MORE = /(?:plus de|superieure?s? a|au-dessus de|au dela de|au-dela de|depassant|d'au moins|over|above|more than|greater than|exceeding|at least|>|≥)\s*$/;
const LESS = /(?:moins de|inferieure?s? a|en dessous de|en-dessous de|d'au plus|under|below|less than|at most|<|≤)\s*$/;
// French and English, and Spanish, German and Dutch, folded.
const PATTERNS = [
  ["task_stalled", (t) => /(tache|task|travail|travaux|work\b|tarea|aufgabe|taak|taken\b)/.test(t) && /(bloqu|stall|stuck|train|inactiv|sans (changement|nouvelle|avancee|suite)|no (change|progress|update)|n.avance|estancad|sin (cambios|avance)|blockiert|stockt|ohne (anderung|fortschritt)|geblokkeerd|vastgelopen|zonder (wijziging|voortgang))/.test(t)],
  ["next_date_within", (t) => /(date|prochain|next|fecha|proxim|datum|nachst|volgende)/.test(t) && /(suivi|relance|follow|seguimiento|wiedervorlage|nachfass|opvolg)/.test(t) && /(chaque|tout|toujours|every|each|always|siempre|cada|todo|immer|jede|alle|altijd|elke|iedere)/.test(t)],
  ["followup_within", (t) => /\b(relanc|follow(ed|s|ing)?.?up|rappel|chas(e|ed|es|ing)\b|seguimiento|nachfass|nachhak|opvolg|nabell)/.test(t) && /(devis|offre|proposition|quote|proposal|offer|presupuesto|propuesta|angebot|offerte)/.test(t)],
  ["answer_within", (t) => /(repon|answer|reply|respond|accus|contest|antwort|beantwort|antwoord|reageer|reageren)/.test(t) && /(demande|enquiry|request|reclamation|plainte|complaint|solicitud|consulta|reclamacion|queja|anfrage|reklamation|beschwerde|aanvraag|verzoek|klacht)/.test(t)],
];
/**
 * Reads a sentence into one of this team's rules, by fixed code. `described` is the instruction as
 * the model described it (`sentenceReading.checkReading`): it then names the kind, and the delay it
 * points at must be one the sentence gives; without it the kind comes from word patterns. The
 * delay, the working days and the amount condition are always read here, from the whole sentence.
 *
 * Returns `{ rule }`, `{ problem, kind }` when the sentence is an instruction that cannot be kept
 * as written, or null when it reads as none. A problem is `{ code: "unread", words }` (words the
 * team could not take into the rule: nothing is saved rather than a rule that says less than the
 * sentence) or `{ code: "range", days, min, max }`.
 */
export function readRule(text, domains = ["team"], described = null) {
  const words = String(text ?? "").normalize("NFC").replace(/\s+/g, " ").trim(), t = fold(words);
  // The rendering limit is a duration on this device, not a delay in days: read on its own.
  if (domains.includes("market") && (described ? described.rule === "render_limit" : RENDER_WORDS.test(t))) return readRenderLimit(words, t);
  let kind = null;
  if (described) {
    const spec = TEAM_RULES[described.rule];
    if (!spec || !domains.includes(spec.domain) || !described.span) return null;
    kind = described.rule;
  } else kind = PATTERNS.find(([rule, test]) => domains.includes(TEAM_RULES[rule].domain) && test(t))?.[0] || null;
  if (!kind) return null;
  const delays = delaysIn(t);
  // The model names a rule whose delay stands in the words, written in a way code does not read ("siete días", "7天"):
  // the instruction is said back with those words, never kept as less and never handed to an agent as work.
  const pointed = described ? fold(described.span).trim() : "";
  if (!delays.length) return described && pointed && t.includes(pointed) ? { problem: { code: "unread", words: described.span }, kind } : null;
  if (described && !delays.some((d) => pointed.includes(d.quote) || d.quote.includes(pointed))) return null;
  const unread = (list) => ({ problem: { code: "unread", words: list.join(" … ") }, kind });
  // The words are given back as the owner wrote them.
  const written = (d) => (words.length === t.length ? words.slice(d.index, d.index + d.quote.length) : d.quote);
  const off = delays.filter((d) => d.unread);
  if (off.length) return unread(off.map(written));
  if (delays.length > 1) return unread(delays.map(written));
  // An amount is a condition only with its comparison: "de plus de 5 000 €".
  const params = { days: delays[0].days, ...(delays[0].working ? { working: true } : {}) };
  let rest = t.replace(delays[0].quote, " ");
  for (const a of amountsIn(words)) {
    // A rule's figures are in euros, like the records it applies to: another currency is never converted.
    if (a.currency !== "EUR") return unread([a.quote]);
    const quote = fold(a.quote), at = rest.indexOf(quote), before = at < 0 ? "" : rest.slice(0, at);
    const key = MORE.test(before) ? "minCents" : LESS.test(before) ? "maxCents" : null;
    if (!key || key in params || !AMOUNT_RULES.includes(kind)) return unread([a.quote]);
    params[key] = a.cents;
    rest = rest.replace(quote, " ");
  }
  // Any other figure qualifies the instruction in a way no rule carries: "du lot 12".
  const stray = rest.match(/(?:\p{L}+\s+)?\d[\d.,]*/u);
  if (stray) return unread([words.length === t.length && t.indexOf(stray[0]) >= 0 ? words.slice(t.indexOf(stray[0]), t.indexOf(stray[0]) + stray[0].length).trim() : stray[0].trim()]);
  // Every other clause is read too, and must be read as no order: "… sous 7 jours et les payer", "…, puis rembourse
  // Martin", "… and wire Durand his money". Keeping the rule never rests on the verb list spotting the order.
  const mine = PATTERNS.find(([rule]) => rule === kind)?.[1];
  for (const clause of clausesOf(words)) {
    const c = fold(clause);
    if (c.includes(delays[0].quote) || mine?.(c)) continue;
    if (unreadAct(clause)) return unread([clause]);
  }
  const spec = TEAM_RULES[kind];
  if (params.days < spec.min || params.days > spec.max) return { problem: { code: "range", days: params.days, min: spec.min, max: spec.max }, kind };
  try {
    return { rule: normalizeRule({ rule: kind, params: { ...params, act: described ? described.prepares === true : ACTS.test(t) } }) };
  } catch {
    return null;
  }
}
// "limite de rendu 2 heures", "render limit 90 minutes", "límite de renderizado 1 h 30": a music video or anime team's
// rendering limit, in hours and minutes. French and English, and Spanish, German and Dutch, folded.
const RENDER_WORDS = /\b(rendu|render|rendering|renderizado|rendern|renderen)\b/;
const RENDER_HOURS = "h|hr|hrs|heure|heures|hour|hours|hora|horas|stunde|stunden|std|uur";
const DURATION = new RegExp(`(?<![\\p{L}\\d.,/-])(\\d+)\\s*(${RENDER_HOURS})\\s*([0-5]\\d)(?![\\p{L}\\d])|(?<![\\p{L}\\d.,/-])(\\d+(?:[.,]\\d+)?)\\s*(${RENDER_HOURS}|min|mn|mins|minute|minutes|minuto|minutos|minuten)(?![\\p{L}])`, "gu");
const HOUR_UNIT = new RegExp(`^(?:${RENDER_HOURS})$`);
function readRenderLimit(words, t) {
  const kind = "render_limit", unread = (list) => ({ problem: { code: "unread", words: list.join(" … ") }, kind });
  const found = [...t.matchAll(DURATION)];
  if (!found.length) return null;
  let minutes = 0, rest = t;
  for (const m of found) {
    minutes += m[1] ? Number(m[1]) * 60 + Number(m[3]) : Number(m[4].replace(",", ".")) * (HOUR_UNIT.test(m[5]) ? 60 : 1);
    rest = rest.replace(m[0], " ");
  }
  const quotes = found.map((m) => m[0].trim());
  // Two durations ("2 heures ou 90 minutes") are not one limit; a duration in seconds or a part minute is none.
  if (found.length > 1 || !Number.isInteger(minutes)) return unread(quotes);
  // Any other figure qualifies the instruction in a way the rule does not carry: "pour le clip 3".
  const stray = rest.match(/(?:\p{L}+\s+)?\d[\d.,]*/u);
  if (stray) return unread([stray[0].trim()]);
  // Every other clause must read as no order: "… et paie le fournisseur" is never kept as a limit.
  for (const clause of clausesOf(words)) {
    const c = fold(clause);
    if (RENDER_WORDS.test(c) || quotes.some((q) => c.includes(q))) continue;
    if (unreadAct(clause)) return unread([clause]);
  }
  const spec = TEAM_RULES[kind];
  // Out of its range, nothing is kept: the duration is given back as written.
  if (minutes < spec.min || minutes > spec.max) return unread(quotes);
  return { rule: normalizeRule({ rule: kind, params: { minutes } }) };
}
/** The sentences and coordinated clauses of an instruction, in the owner's words. */
const clausesOf = (words) => words.split(new RegExp(`[.!?;\\n]+|,\\s*|\\s(?:${JOINS})\\s+`, "iu")).map((c) => c.trim().replace(new RegExp(`^(?:${JOINS})\\s+`, "iu"), "")).filter(Boolean);
/** The rule a sentence reads as by word patterns, or null: also when it cannot be kept as written. */
export const parseRule = (text, domains = ["team"]) => readRule(text, domains)?.rule || null;
/** The rule the model described, held to the sentence (`text`; the model's own span when no sentence is given), or null. */
export const ruleFrom = (described, domains = ["team"], text = null) => (described ? readRule(text ?? described.span, domains, described)?.rule || null : null);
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
  return /\b(toujours|chaque|toute?s?|tous les|systematiquement|desormais|a partir de maintenant|always|every|each|whenever|from now on|any|siempre|cada|todos los|todas las|a partir de ahora|de ahora en adelante|immer|jede[nrsm]?|ab sofort|ab jetzt|kunftig|altijd|elke|iedere|voortaan|vanaf nu)\b/.test(t)
    || /\b(les|des|aux|nos|mes|all|our|my)\s+(nouvelles?\s+|new\s+)?(devis|offres|propositions|quotes|proposals|offers|taches|tasks|demandes|requests|enquiries|reclamations|complaints|dossiers|cases)\b/.test(t)
    || /\b(los|las|nuestros|nuestras|die|alle|unsere|de|onze)\s+(nuevos\s+|nuevas\s+|neuen\s+|nieuwe\s+)?(presupuestos|ofertas|propuestas|solicitudes|reclamaciones|tareas|angebote|anfragen|reklamationen|aufgaben|offertes|aanvragen|klachten|taken)\b/.test(t);
};
