/**
 * The sales team's fixed rules: reading a sentence into a customer case, noticing what the cases
 * show, checking them against standing instructions, and wording the two notices of the trade.
 * Everything here is deterministic. A value read from a sentence carries the words it was read
 * from, so the owner sees where it came from before confirming it.
 */
import { delayAfter, amountCovered } from "./ruleDelays.js";
import { abbreviationStop, splitsNumber } from "./sentenceReading.js";
const DAY = 86400000;
// The owner's typographic apostrophe is the same apostrophe: "500 € d’acompte" is a deposit.
const fold = (v) => String(v ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[’‘`´]/g, "'");
const open = (r) => !["lost", "closed"].includes(r.stage);
export const SALES_TYPES = Object.freeze(["opportunity", "renewal", "complaint", "satisfaction"]);
export const SALES_STAGES = Object.freeze(["enquiry", "qualified", "proposal", "accepted", "lost", "closed"]);

/** When the case entered the stage it is in: the first entry of the last unbroken run of that stage. */
export function stageSince(record) {
  const history = record.history || [];
  let at = history.length ? history[history.length - 1].at : record.createdAt || 0;
  for (let i = history.length - 1; i >= 0 && history[i].stage === record.stage; i--) at = history[i].at;
  return at;
}
export const openedAt = (record) => record.history?.[0]?.at || record.createdAt || 0;
/** The last time the team wrote to the customer about this case, as far as the case shows. */
export const lastContact = (record) => Math.max(stageSince(record), ...(record.messages || []).map((m) => m.at || 0));

// ── Reading a sentence ───────────────────────────────────────────────────────
const TYPE_CUES = [
  ["complaint", /(reclamation|plainte|se plaint|mecontent|litige|complain|unhappy|dispute)/],
  ["renewal", /(renouvel|reconduction|renew)/],
  ["satisfaction", /(satisfa|remerci|avis client|compliment|feedback|thank)/],
  ["opportunity", /(devis|offre|proposition|opportunit|prospect|quote|proposal|enquiry|interesse|commande|order\b)/],
];
// A follow-up word: a French verb with its ending, "revoir", the note "suivi", or an English verb with its ending.
const FOLLOW_WORD = /\b(?:(relanc|rappel|recontact)(\w*)|(?<!\bau )(revoir)\b|(suivi)\b|(follow.?up|call(?: \w+)? back|chas(?:e|ing)\b|remind)(\w*))/g;
// An auxiliary right before the verb makes it a participle: a follow-up already made ("j'ai relancé", "Martin m'a relancé").
const AUXILIARY = /\b(?:ai|as|a|avons|avez|ont|avais|avait|avions|aviez|avaient|aurai|auras|aura|aurons|aurez|auront|aurais|aurait|suis|es|est|sommes|etes|sont|etais|etait|etaient|ete|serai|sera|serons|seront|serait)\s+(?:(?:deja|bien|encore|aussi|toujours|meme|ensuite|finalement|enfin|hier)\s+)*$/;
// A modal whose subject is someone else makes the infinitive theirs ("Martin va relancer son fournisseur"), unless that subject is "on".
const THEIR_MODAL = /(\S*)\s+(?:va|vont|veut|veulent|doit|doivent|peut|peuvent|compte|comptent|pense|pensent|souhaite|souhaitent|devrait|devraient|pourrait|pourraient|voudrait|voudraient|aimerait|aimeraient|prefere|preferent|vient de|viennent de|propose de|proposent de|promet de|promettent de)\s+$/;
const OPENING = /^\s*(?:(?:et|puis|alors|donc|ensuite|aussi|svp|stp|merci de|please|then|and|so|also|just|now)\s+)*/;
/**
 * The follow-up the sentence asks of us: the first follow-up word that is our own verb (an infinitive, an imperative or
 * a first person), or a note opening its clause ("Relance Martin lundi", "Suivi Martin lundi"). The customer's own
 * ("Martin m'a relancé", "Martin nous relance", "Martin va nous relancer", "Martin is chasing us") and one already made
 * ("J'ai relancé Martin", "Relance faite") are not. `t` is the folded sentence and `ch(i)` the written character at `i`.
 */
function ourCue(t, ch = () => "") {
  for (const m of t.matchAll(FOLLOW_WORD)) {
    const { start, end } = clauseAt(t, m.index), before = t.slice(start, m.index), after = t.slice(m.index + m[0].length, end);
    const lead = before.replace(OPENING, ""), opens = !lead.trim();
    if (/^\s*(?:faite?s?|effectuee?s?|envoyee?s?|done|made|sent)\b/.test(after)) continue;
    if (m[3] && (/(?:\b(?:nous|me|te)\s+|\b[mt]')$/.test(before) || theirs(before))) continue;
    if (m[3]) return m;
    if (m[4]) { if (opens || /^\s*(?:(?:le|un|prochain|nouveau)\s+)+$/.test(lead)) return m; continue; }
    if (m[5]) {
      // English: an imperative or a first person; a past, a third person or "chasing us" is not ours.
      if (/^\s*(?:with\s+)?(?:us|me)\b/.test(after) || /^(?:ed|s)$/.test(m[6]) || (/ing$/.test(m[5]) && !/\b(?:i'm|we're|i am|we are|keep|start)\s+$/.test(before))) continue;
      const subject = before.replace(/(?:(?:will|shall|must|should|need to|needs to|have to|got to|want to|going to|gonna|to|can|could|would|also|just|then|please)\s+)*$/, "").replace(/(?:i|we)'(?:ll|d)\s*$/, "we ");
      if (opens || !subject.replace(OPENING, "").trim() || /\b(?:i|we|let's|lets|i'm|we're)\s*$/.test(subject) || /\b(?:us|me)\s+to\s+$/.test(before)) return m;
      continue;
    }
    // French verb: its ending says who acts. "rappelle" doubles its l where "rappelé" does not.
    let x = m[2];
    const doubled = m[1] === "rappel" && x.startsWith("l");
    if (doubled) x = x.slice(1);
    if (x === "er") { if (/(?:\b(?:nous|me|te)\s+|\b[mt]')$/.test(before) || theirs(before)) continue; return m; }
    if (/^(?:ons|erons|erai|ions)$/.test(x)) return m;
    if (/^(?:ez|erez)$/.test(x)) { if (/^\s*-?\s*(?:moi|nous)\b/.test(after)) continue; return m; }
    if (/^(?:e|es|era|eras)?$/.test(x)) {
      const participle = /^(?:e|es)$/.test(x) && ((m[1] === "rappel" && !doubled) || /[éÉ]/.test(ch(m.index + m[1].length + (doubled ? 1 : 0))));
      if (participle || AUXILIARY.test(before)) continue;
      if (opens || /^\s*(?:(?:la|une|ma|notre|nouvelle|prochaine?)\s+)+$/.test(lead) || /(?:^|[^\p{L}])(?:je\s+|j'|on\s+|tu\s+)(?:(?:le|la|les|lui|leur)\s+|l')?$/u.test(before)) return m;
    }
  }
  return null;
}
/** Whether a modal before an infinitive gives it a subject other than us. */
function theirs(before) {
  const modal = before.match(THEIR_MODAL);
  if (!modal) return false;
  const subject = before.slice(0, modal.index + modal[1].length).replace(OPENING, "").trim();
  return !!subject && !/(?:^|\s)(?:on|je|tu|nous)$|\bj'$/.test(subject);
}
const WEEKDAYS = [["dimanche", "sunday"], ["lundi", "monday"], ["mardi", "tuesday"], ["mercredi", "wednesday"], ["jeudi", "thursday"], ["vendredi", "friday"], ["samedi", "saturday"]];
const MONTHS = [["janvier", "january", "jan"], ["fevrier", "february", "feb", "fev"], ["mars", "march", "mar"], ["avril", "april", "apr", "avr"], ["mai", "may"], ["juin", "june", "jun"], ["juillet", "july", "jul", "juil"], ["aout", "august", "aug"], ["septembre", "september", "sep", "sept"], ["octobre", "october", "oct"], ["novembre", "november", "nov"], ["decembre", "december", "dec"]];
const MONTH_RE = MONTHS.flat().sort((x, y) => y.length - x.length).join("|");
const monthOf = (w) => MONTHS.findIndex((names) => names.includes(w));
/** Noon of the calendar day `days` after `now`: counted in days of the calendar, so a clock change never shifts it. */
const dayFrom = (now, days) => { const d = new Date(now); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, 12).getTime(); };
const noon = (ms) => dayFrom(ms, 0);
/**
 * Every day the sentence names, each as `{ at, quote, index, ambiguous, issue, other }`: tomorrow, a
 * weekday ("lundi", "lundi en huit"), a delay ("dans 3 jours", "sous 48 h", "dans quinze jours",
 * "la semaine prochaine", "fin de mois", "dans 2 mois"), a written date ("le 15 janvier", "March 3",
 * "on the 15th"), or a numeric one read day first ("04/12", "2027-01-15"). A weekday written with a
 * date is one day, and the date is the day. `issue` says why a day cannot be taken as it stands:
 * "past" (not after today, whatever the year), "far" (more than a year ahead) or "conflict" (the
 * weekday and the date fall on different days; `other` is the weekday's). A figure that is a
 * measure or an expression ("8.5 kW", "24/7") is not a date.
 */
function daysIn(text, now) {
  // Expressions that look like a date and are not one are blanked, keeping every position.
  const t = fold(text).replace(/\b(?:24\s*h?\s*\/\s*24|7\s*j?\s*\/\s*7|24\s*\/\s*7)\b/g, (m) => " ".repeat(m.length)), out = [], today = dayFrom(now, 0);
  const taken = (m) => out.some((o) => m.index < o.index + o.quote.length && o.index < m.index + m[0].length);
  const add = (m, at, extra = {}) => { if (!taken(m)) out.push({ at, quote: m[0], index: m.index, ...extra }); };
  // A date with no year is the next such day. One already past this year whose next occurrence is more than half
  // a year away was most likely just passed: it is kept as this year's, so that it is asked and not guessed.
  const dated = (day, month, year) => {
    let d = new Date(year ?? new Date(now).getFullYear(), month, day, 12);
    if (d.getMonth() !== month || d.getDate() !== day) return null;
    if (year == null && d.getTime() <= today) { const next = new Date(d.getFullYear() + 1, month, day, 12); if (next.getTime() - today <= 183 * 86400000 && next.getDate() === day) d = next; }
    return d.getTime();
  };
  // The next day of the month `day`, after today.
  const nextDayOfMonth = (day) => { for (let i = 0; i < 3; i++) { const n = new Date(now), d = new Date(n.getFullYear(), n.getMonth() + i, day, 12); if (d.getDate() === day && d.getTime() > today) return d.getTime(); } return null; };
  const monthsAhead = (n) => { const d = new Date(now), last = new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate(); return new Date(d.getFullYear(), d.getMonth() + n, Math.min(d.getDate(), last), 12).getTime(); };
  const weekdayAt = (i) => dayFrom(now, (i - new Date(now).getDay() + 7) % 7 || 7);
  for (const m of t.matchAll(/apres[- ]demain|day after tomorrow/g)) add(m, dayFrom(now, 2));
  for (const m of t.matchAll(/\b(demain|tomorrow)\b/g)) add(m, dayFrom(now, 1));
  for (const m of t.matchAll(/\b(?:dans|in|sous|within)\s+(\d{1,4})\s*(jours?|days?|semaines?|weeks?)(?:\s+(?:ouvres|ouvrables|working|business))?\b/g)) add(m, dayFrom(now, Number(m[1]) * (/^(s|w)/.test(m[2]) ? 7 : 1)));
  for (const m of t.matchAll(/\b(?:dans|in|sous|within)\s+(\d{1,3})\s*(?:h|heures?|hours?)\b/g)) add(m, dayFrom(now, Math.ceil(Number(m[1]) / 24)));
  for (const m of t.matchAll(/\b(?:dans|sous|d'ici)\s+(?:une\s+semaine|huit\s+jours)\b|\bsous\s+huitaine\b|\b(?:in|within)\s+(?:a|one)\s+week\b/g)) add(m, dayFrom(now, 7));
  for (const m of t.matchAll(/\b(?:dans|sous|d'ici)\s+(?:quinze\s+jours|deux\s+semaines|une\s+quinzaine)\b|\bsous\s+quinzaine\b|\b(?:in|within)\s+(?:two\s+weeks|a\s+fortnight)\b/g)) add(m, dayFrom(now, 14));
  for (const m of t.matchAll(/\b(?:dans|in|within)\s+(\d{1,2}|un|a|one)\s+(?:mois|months?)\b/g)) add(m, monthsAhead(/^\d/.test(m[1]) ? Number(m[1]) : 1));
  for (const m of t.matchAll(/\b(?:la\s+)?semaine\s+prochaine\b|\bnext\s+week\b/g)) add(m, weekdayAt(1));
  for (const m of t.matchAll(/\b(?:en\s+|a\s+la\s+|a\s+)?fin\s+(?:de|du)\s+mois\b|\b(?:at\s+)?(?:the\s+)?end\s+of\s+(?:the\s+)?month\b|\bmonth\s+end\b/g)) { const d = new Date(now), end = (n) => new Date(d.getFullYear(), d.getMonth() + n, 0, 12).getTime(); add(m, end(1) > today ? end(1) : end(2)); }
  for (const m of t.matchAll(new RegExp(`\\b(\\d{1,2})(?:er|st|nd|rd|th)?\\s+(?:de\\s+|of\\s+)?(${MONTH_RE})\\b(?:\\s+(\\d{4}))?`, "g"))) { const at = dated(Number(m[1]), monthOf(m[2]), m[3] ? Number(m[3]) : null); if (at) add(m, at); }
  for (const m of t.matchAll(new RegExp(`\\b(${MONTH_RE})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4}))?`, "g"))) { const at = dated(Number(m[2]), monthOf(m[1]), m[3] ? Number(m[3]) : null); if (at) add(m, at); }
  // Year first, or dashed: "2027-01-15", "15-01-2027".
  for (const m of t.matchAll(/(?<![\d-])(\d{4})-(\d{1,2})-(\d{1,2})(?![\d-])/g)) { const at = dated(Number(m[3]), Number(m[2]) - 1, Number(m[1])); if (at) add(m, at); }
  for (const m of t.matchAll(/(?<![\d-])(\d{1,2})-(\d{1,2})-(\d{4})(?![\d-])/g)) { const at = dated(Number(m[1]), Number(m[2]) - 1, Number(m[3])); if (at) add(m, at, { ambiguous: Number(m[1]) <= 12 && Number(m[2]) <= 12 && m[1] !== m[2] }); }
  // Numeric: "04/12", "04/12/2026", "04.12.2026". A dot without a year is a decimal ("8.5"), and a number followed by a unit is a measure.
  for (const m of t.matchAll(/(?<![\d.,/])(\d{1,2})(?:\/(\d{1,2})(?:\/(\d{4}|\d{2}))?|\.(\d{1,2})\.(\d{4}|\d{2}))(?![\d/]|[.,]\d|\s*(?:kw|kg|k€|m2|m3|mm|cm|km|h\b|%|€|eur|euros?|v\b|a\b|w\b|l\b))/g)) {
    // "3/4 de palette", "les 2/3", "aux 3/4" are fractions.
    if (m[2] && !m[3] && (/^\s+(?:de|du|des|of)\s|^\s*d'/.test(t.slice(m.index + m[0].length)) || /\b(?:les|aux|des|the)\s+$/.test(t.slice(Math.max(0, m.index - 5), m.index)))) continue;
    const day = Number(m[1]), month = Number(m[2] ?? m[4]), y = m[3] ?? m[5], year = y ? (y.length === 2 ? 2000 + Number(y) : Number(y)) : null;
    const at = dated(day, month - 1, year);
    // Both numbers could be a month: the reading (day first) is said beside the date.
    if (at) add(m, at, { ambiguous: day <= 12 && month <= 12 && day !== month });
  }
  // "on the 15th": the next 15th.
  for (const m of t.matchAll(/\b(?:on\s+)?the\s+(\d{1,2})(?:st|nd|rd|th)\b/g)) { const at = nextDayOfMonth(Number(m[1])); if (at) add(m, at); }
  // A weekday. Written with a date it names the same day, and the date is the day: "lundi 14/12", "mardi 15 décembre", "lundi 14".
  for (let i = 0; i < 7; i++)
    for (const w of WEEKDAYS[i]) for (const m of t.matchAll(new RegExp(`\\b${w}\\b(?:\\s+en\\s+(huit|quinze))?`, "g"))) {
      const end = m.index + m[0].length, date = out.find((o) => o.index >= end && /^\s*(?:,\s*)?(?:le\s+|the\s+)?$/.test(t.slice(end, o.index)));
      const bare = date ? null : t.slice(end).match(/^\s+(?:le\s+)?(\d{1,2})(?:er)?(?![\d/.:h]|\s*(?:h\b|heures?|hours?|jours?|days?|€|eur))/);
      const join = (at, stop, extra = {}) => { const same = new Date(at).getDay() === i; return { at, quote: t.slice(m.index, stop), index: m.index, ...extra, ...(same ? {} : { issue: "conflict", other: weekdayAt(i) }) }; };
      if (date) out.splice(out.indexOf(date), 1, join(date.at, date.index + date.quote.length, { ambiguous: date.ambiguous }));
      else if (bare && nextDayOfMonth(Number(bare[1]))) out.push(join(nextDayOfMonth(Number(bare[1])), end + bare[0].length));
      else add(m, weekdayAt(i) + (m[1] ? (m[1] === "huit" ? 7 : 14) * 86400000 : 0));
    }
  for (const o of out) if (!o.issue) { if (o.at <= today) o.issue = "past"; else if (o.at - today > 366 * 86400000) o.issue = "far"; }
  return out.sort((x, y) => x.index - y.index);
}
// Words of a day the readers above did not take: with a follow-up cue they call for the question "Which day?", never for silence.
const DAY_WORDS = new RegExp(`\\d{1,4}\\s*[/.-]\\s*\\d{1,2}|\\b(?:${MONTH_RE}|semaines?|weeks?|mois|months?|quinzaine|huitaine|fortnight|jours?|days?|heures?|hours?|\\d+\\s*h|${WEEKDAYS.flat().join("|")})\\b`);
/** A day read from words as what a proposal may carry: `{ at, quote, ambiguous }`, or `{ ask, quote, choices }` when the owner must say which day. */
// What a day that cannot be taken may still mean, as buttons: a date with no year that has just passed may be next year's,
// and "01/12" in a sentence may be the 12th of January.
function otherDays(pick, now) {
  const today = dayFrom(now, 0), out = [], q = String(pick.quote || "");
  if (pick.issue === "conflict") out.push(pick.at, pick.other);
  if (pick.issue === "far") out.push(pick.at);
  if (pick.issue === "past" && pick.at) {
    const d = new Date(pick.at), numeric = q.match(/(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?/);
    const named = /\d/.test(q) && !/\b(?:dans|sous|in|within|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/.test(fold(q));
    if (named && !/\d{4}/.test(q) && !numeric?.[3]) out.push(new Date(d.getFullYear() + 1, d.getMonth(), d.getDate(), 12).getTime());
    if (numeric && !/^\d{4}/.test(numeric[0]) && Number(numeric[1]) <= 12 && Number(numeric[2]) <= 12 && numeric[1] !== numeric[2]) {
      const y = numeric[3] ? (numeric[3].length === 2 ? 2000 + Number(numeric[3]) : Number(numeric[3])) : d.getFullYear();
      for (const year of numeric[3] ? [y] : [y, y + 1]) { const swapped = new Date(year, Number(numeric[1]) - 1, Number(numeric[2]), 12).getTime(); if (swapped > today) { out.push(swapped); break; } }
    }
  }
  return [...new Set(out)].filter((at) => at > today && at - today <= 366 * 86400000 || pick.issue === "far").sort((a, b) => a - b);
}
const dayOrAsk = (pick, quote, now) => (pick.issue ? { ask: pick.issue, quote, choices: otherDays(pick, now) } : { at: pick.at, quote, ambiguous: !!pick.ambiguous });
/**
 * The day the sentence gives for the follow-up: the one said with the follow-up verb, in its own
 * clause. A day said of something else ("devis envoyé lundi, relancer vendredi", "relancer, facture
 * 15/01 jointe") is not it, and "ne pas rappeler" gives none. Day words left unread beside the verb are asked.
 */
function followUpDay(text, now) {
  const f = folded(text), t = f.t, cue = ourCue(t, f.char);
  if (!cue) return null;
  const { start, end } = clauseAt(t, cue.index);
  if (NEGATED.test(t.slice(start, cue.index))) return null;
  const days = daysIn(text, now);
  // Two days said with the follow-up ("relancer lundi ou mardi") are the owner's to choose between, never the first one silently.
  const said = days.filter((d) => d.index >= start && d.index < end && !d.issue);
  if (new Set(said.map((d) => d.at)).size > 1) return { ask: "several", quote: f.span(start, end).trim(), choices: [...new Set(said.map((d) => d.at))].sort((a, b) => a - b) };
  const pick = days.find((d) => d.index >= cue.index && d.index < end) || [...days].reverse().find((d) => d.index >= start && d.index < cue.index);
  if (pick) return { ...dayOrAsk(pick, f.span(pick.index, pick.index + pick.quote.length), now), index: pick.index, end: pick.index + pick.quote.length };
  const rest = t.slice(cue.index, end).match(DAY_WORDS);
  return rest ? { ask: "unread", quote: f.span(cue.index, end).trim(), choices: [] } : null;
}
/**
 * The follow-up day once the model's reading and the code's agree: the model's words must stand where the
 * code reads the day said with the follow-up verb, not denied ("surtout ne pas rappeler lundi"), not part of a
 * longer word or figure ("après-demain", "06.12.34.56.78", "3/4 de palette"). Where they differ, or the model
 * read no day, the owner is asked, with the code's day offered.
 */
function followUpFrom(text, span, now) {
  const mine = followUpDay(text, now);
  if (!mine || mine.ask) return mine;
  const f = folded(text), at = span ? placesIn(f, span) : [];
  if (at.some((p) => p.index < mine.end && mine.index < p.end)) return mine;
  return { ask: "unread", quote: mine.quote, choices: [mine.at] };
}
/** The follow-up day as a proposal's field, and the question it calls for. */
function followField(follow, questions) {
  if (follow?.ask) { questions.push({ field: "nextAt", code: "which_day", reason: follow.ask, quote: follow.quote, choices: follow.choices }); return field(null, "missing"); }
  return follow ? { value: follow.at, source: { kind: "sentence", quote: follow.quote, ...(follow.ambiguous ? { note: "day_first" } : {}) } } : field(null, "missing");
}

const TAX = [["ttc", /^\s*(?:€|eur\b|euros?\b)?\s*\(?\s*(?:ttc|t\.t\.c\.?|toutes taxes(?: comprises)?|tva (?:comprise|incluse)|incl(?:\.|uding)? (?:vat|tax)|with (?:vat|tax)|vat included|tax included)/], ["ht", /^\s*(?:€|eur\b|euros?\b)?\s*\(?\s*(?:ht\b|h\.t\.?|hors taxes?|hors tva|excl(?:\.|uding)? (?:vat|tax)|before (?:vat|tax)|ex(?:\.)? vat|net of (?:vat|tax))/]];
const NUMBER = "\\d{1,3}(?:[   '’]\\d{3})+(?:[.,]\\d{1,2})?|\\d{1,3}(?:[.,]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?";
// The currencies a figure can be written in besides the euro the records keep, each with how it is written
// before or after the figure. "C$" and "US$" come before "$"; a bare "livres" or "pounds" is a weight.
const CURRENCIES = [
  ["CAD", "c\\$|cad\\b", "c\\$|cad\\b|dollars? canadiens?\\b"],
  ["AUD", "a\\$|aud\\b", "a\\$|aud\\b"],
  ["USD", "us\\$|\\$|usd\\b", "us\\$|\\$|usd\\b|dollars?\\b"],
  ["GBP", "£|gbp\\b", "£|gbp\\b|livres? sterling\\b|pounds? sterling\\b"],
  ["CHF", "chf\\b", "chf\\b|francs? suisses?\\b"],
  ["JPY", "¥|jpy\\b", "¥|jpy\\b|yens?\\b"],
  ...["CNY", "SEK", "NOK", "DKK", "PLN", "CZK", "MAD", "TND", "XOF", "XAF", "AED", "INR", "BRL", "MXN", "SGD", "HKD", "NZD", "ZAR"].map((code) => [code, `${code.toLowerCase()}\\b`, `${code.toLowerCase()}\\b`]),
];
const EURO_BEFORE = "€|eur\\b", EURO_AFTER = "€|eur\\b|euros?\\b";
const BEFORE = [EURO_BEFORE, ...CURRENCIES.map((c) => c[1])].join("|"), AFTER = [EURO_AFTER, ...CURRENCIES.map((c) => c[2])].join("|");
const currencyOf = (sign) => CURRENCIES.find(([, before, after]) => new RegExp(`^(?:${before}|${after})$`, "u").test(sign))?.[0] || "EUR";
// A currency sign in folded words, to tell whether a deposit word speaks of another figure.
const ANY_SIGN = new RegExp(`(?:${AFTER})`, "u");
/**
 * Every amount written with its currency, in the order written: "12 000 €", "1 250,50 EUR", "12k€",
 * "€1,500", "EUR 1500", "$13,000", "1 200 USD", "£9,500", "CHF 12'000". Each is
 * `{ cents, quote, index, basis, deposit, currency }`: `basis` is the tax basis as the sentence says it
 * ("ht", "ttc" or null), `deposit` says the figure is a deposit, `currency` is its code ("EUR" for the
 * euro). A figure in another currency is never converted: callers ask about it. A figure glued to a
 * date, a phone number, an exponent or a third decimal, and a negative one, is no amount.
 */
export function amountsIn(text) {
  const raw = String(text).normalize("NFKC"), t = raw.toLowerCase(), out = [];
  const value = (digits, k) => {
    const flat = digits.replace(/[   '’]/g, ""), decimal = flat.match(/[.,](\d{1,2})$/);
    const whole = (decimal ? flat.slice(0, decimal.index) : flat).replace(/[.,]/g, "");
    const n = Number(decimal ? `${whole}.${decimal[1]}` : whole) * (k ? 1000 : 1);
    return Number.isFinite(n) ? Math.round(n * 100) : null;
  };
  const re = new RegExp(`(?<![\\p{L}\\d.,'’/])(?:(${BEFORE})\\s*(${NUMBER})(?![\\d.,]\\d)|(${NUMBER})\\s*(k)?\\s*(${AFTER}))`, "giu");
  for (const m of t.matchAll(re)) {
    const digits = m[2] ?? m[3], before = t.slice(0, m.index), after = t.slice(m.index + m[0].length);
    // "− 500 €", "06 12 34 56 78 €", "12 000,999 €": not an amount.
    if (/−\s*$/.test(before) || /(?:^|[^\p{L}\d])[-–]$/u.test(before) || /^\s*[-–]\s*$/.test(before) || /(?:\d{2}[ .]){2,}$/.test(before) || /^[.,]?\d/.test(m[2] ? after : "")) continue;
    // "12 000,999 €": the tail of a figure that could not be read whole.
    if (/\d[\s'’]$/.test(before) && /^\d{3}[.,]\d{3}/.test(digits)) continue;
    const cents = value(digits, m[4]);
    if (cents == null) continue;
    const clause = clauseAt(t, m.index);
    const basis = TAX.find(([, test]) => test.test(after))?.[0] || null;
    // A deposit is the figure the deposit word introduces or the one it follows; "3 000 € d'acompte sur 12 000 €" leaves the second as the price.
    const lead = fold(t.slice(clause.start, m.index)), word = [...lead.matchAll(new RegExp(DEPOSIT.source, "g"))].pop();
    const deposit = /^\s*(?:d'|de |as (?:a )?|en )\s*(?:acompte|arrhes|avance|deposit|down payment|part payment)/.test(fold(after)) || (!!word && !ANY_SIGN.test(lead.slice(word.index)) && !/\b(?:sur|of|on|out of)\s*$/.test(lead));
    out.push({ cents, quote: raw.slice(m.index, m.index + m[0].length).trim(), index: m.index, basis, deposit, currency: currencyOf(m[1] ?? m[5]) });
  }
  return out;
}
/**
 * The offer's amount among those the sentence gives: `{ cents, quote, basis }`, `{ ask, choices }`
 * when several could be it (a range, a multiplication, two prices), or null. A deposit never is. When
 * a figure is given before tax and with tax, the before-tax one is the offer's. A figure in another
 * currency than the euro is asked (`ask: "currency"`, with the figures as written in `foreign`), never
 * converted; the euro figures the sentence also gives are offered.
 */
export function offerAmount(text) {
  const given = amountsIn(text).filter((a) => !a.deposit), t = String(text).normalize("NFKC").toLowerCase();
  const all = given.filter((a) => a.currency === "EUR"), foreign = given.filter((a) => a.currency !== "EUR");
  if (foreign.length) return { ask: "currency", foreign, choices: all.filter((a, i) => all.findIndex((b) => b.cents === a.cents) === i) };
  if (!all.length) return null;
  const ht = all.filter((a) => a.basis === "ht");
  if (all.length > 1 && ht.length === 1 && all.every((a) => a.basis)) return ht[0];
  // "2 x 450 €": the unit price and the total are both offered.
  const times = all.length === 1 ? t.slice(0, all[0].index).match(/(\d{1,4})\s*(?:x|×|\*|fois)\s*$/u) : null;
  if (times) return { ask: "several", choices: [{ ...all[0] }, { ...all[0], cents: all[0].cents * Number(times[1]), quote: `${times[0].trim()} ${all[0].quote}` }] };
  // "500 à 800 €": the first figure carries no currency of its own.
  const range = all.length === 1 ? t.slice(0, all[0].index).match(/(\d[\d   '’.,]*)\s*(?:a|à|-|–|to|et|and|ou|or)\s*$/u) : null;
  if (range && /\b(?:de|from|entre|between)?\s*\d[\d   '’.,]*\s*(?:a|à|-|–|to|et|and|ou|or)\s*$/u.test(t.slice(0, all[0].index))) {
    const low = amountsIn(`${range[1].trim()} €`)[0];
    if (low && low.cents < all[0].cents) return { ask: "several", choices: [{ ...low, quote: range[1].trim() }, all[0]] };
  }
  const distinct = all.filter((a, i) => all.findIndex((b) => b.cents === a.cents) === i);
  return distinct.length === 1 ? distinct[0] : { ask: "several", choices: distinct };
}
/** An amount written with its currency, as `{ cents, quote }`, or null: the first one that is not a deposit. */
function amountIn(text) {
  const a = amountsIn(text).find((x) => !x.deposit);
  return a ? { cents: a.cents, quote: a.quote, basis: a.basis } : null;
}
/**
 * The offer's amount as a proposal's field, with the question several figures call for. A figure in
 * another currency is asked as it was written, with only the euro figures to choose from: the owner
 * gives the euro amount, nothing is converted.
 */
function amountField(money, questions) {
  if (money?.ask === "currency") {
    questions.push({ field: "amountCents", code: "which_amount", reason: "currency", quote: money.foreign.map((f) => f.quote).join(" ; "), currencies: [...new Set(money.foreign.map((f) => f.currency))], choices: money.choices.map((c) => ({ value: c.cents, quote: c.quote })) });
    return field(null, "missing");
  }
  if (money?.ask) { questions.push({ field: "amountCents", code: "which_amount", choices: money.choices.map((c) => ({ value: c.cents, quote: c.quote })) }); return field(null, "missing"); }
  return money ? { value: money.cents, source: { kind: "sentence", quote: money.quote, ...(money.basis ? { basis: money.basis } : {}) } } : field(null, "missing");
}
const nameWords = (v) => [...fold(v).matchAll(/[\p{L}\p{N}]+/gu)].map((m) => m[0]);
/** A known name is in the sentence when every word of it appears, in order and together. */
function named(text, names) {
  const words = nameWords(text);
  const hits = [];
  for (const entry of names) {
    const name = nameWords(entry.name);
    if (!name.length || name.join("").length < 2) continue;
    for (let i = 0; i + name.length <= words.length; i++)
      if (name.every((w, k) => words[i + k] === w)) { hits.push({ ...entry, size: name.length }); break; }
  }
  hits.sort((a, b) => b.size - a.size);
  // Two different names of the same length are not chosen between.
  return hits.length && (hits.length === 1 || hits[0].size > hits[1].size || hits[0].name === hits[1].name) ? hits[0] : null;
}
const SAYS = "demande|demandent|veut|veulent|souhaite|souhaitent|a appele|appelle|se plaint|reclame|nous remercie|remercie|wants|asks|asked|called|complains|needs|would like|is unhappy";
/** A name the sentence itself gives: capitalised words before a verb of asking, or after "pour", "chez", "from", "à", "de". */
function spokenName(text) {
  const cap = "(?:[A-ZÀ-Þ][\\p{L}\\p{N}&'’.-]*)(?:\\s+(?:[A-ZÀ-Þ][\\p{L}\\p{N}&'’.-]*|(?:des|du|de|la|le|et|&)(?![\\p{L}\\p{N}]))){0,4}";
  const clean = (v) => v.replace(/\s+(de|du|des|la|le|et|&)$/i, "").replace(/[.,;:]+$/, "").trim();
  let m = String(text).match(new RegExp(`^\\s*(${cap})\\s+(?:${SAYS})\\b`, "u"));
  if (m) return clean(m[1]);
  m = String(text).match(new RegExp(`(?:\\b(?:pour|chez|client|cliente|prospect|from|for|at|customer)\\s+(?:la société\\s+|l’entreprise\\s+|the\\s+)?)(${cap})`, "u"));
  if (m) return clean(m[1]);
  // "Devis envoyé à Atelier Nord", "Réclamation de l’Hôtel du Parc": a capitalised name after the word that points at who.
  m = String(text).match(new RegExp(`(?:^|\\s)(?:à|au|aux|de|du|des|to|by|of)\\s+(?:la société\\s+|l’entreprise\\s+|the\\s+|l[’'])?(${cap})`, "u")) || String(text).match(new RegExp(`(?:^|\\s)d[’'](${cap})`, "u"));
  return m ? clean(m[1]) : null;
}
const field = (value, kind, quote = null) => ({ value, source: { kind, ...(quote ? { quote } : {}) } });
const SUPPLIERS = /\b(?:devis|quotes?|offres?|propositions?|quotations?)\s+(?:(?:du|de notre|de|d'un|d'une|from (?:the |our |a )?|of (?:the |our |a )?)\s*)?(?:fournisseurs?|suppliers?|vendors?|sous-traitants?|subcontractors?|grossistes?|wholesalers?)\b|\b(?:supplier|vendor|subcontractor|wholesaler)(?:'s)? (?:quotes?|offers?|quotations?)\b/g;
/** Whether a sentence speaks of a customer case at all: a cue of the trade, an amount, or a known customer. */
export function looksLikeCase(text, { clients = [], customers = [], corrections = [] } = {}) {
  // A supplier's quote is one we received: it is no customer's request.
  const t = fold(text).replace(SUPPLIERS, " ");
  // An amount alone tells nothing in a language the reader does not know: it counts with a word of French or English beside it.
  if (TYPE_CUES.some(([, re]) => re.test(t)) || (amountIn(text) && /\b(?:le|la|les|un|une|des|du|de|pour|et|avec|chez|the|for|of|to|and|with|from|at)\b/.test(t))) return true;
  // Someone named who asks for something: a customer on file, one met before, one the owner corrected, or a name before a verb of asking.
  return !!named(text, [...clients, ...customers.map((name) => ({ name })), ...corrections.map((c) => ({ name: c.heard }))]) || new RegExp(`^\\s*\\p{Lu}[^.?!]{0,60}?\\s(?:${SAYS})\\b`, "u").test(String(text));
}
/**
 * Reads one sentence into a proposed customer case. `clients` are the customers on file
 * (`{id,name}`), `customers` the names of earlier cases, `corrections` what the owner corrected
 * before (`{field,heard,meant}`). Each field is `{ value, source }`; `source.kind` is one of
 * "sentence" (with the words read), "file" (a customer on file), "history" (an earlier case),
 * "correction" (the owner corrected this before), "rule" (a fixed default) or "missing".
 * `questions` lists the facts that are truly missing, most important first.
 */
export function readCase(text, { clients = [], customers = [], corrections = [], now = Date.now() } = {}) {
  const words = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!words) throw new Error("Write what the customer asked for.");
  const f = folded(words), t = f.t, fields = {}, questions = [];
  // What is shown as read is the owner's own words, accents included.
  const said_ = (m) => (m ? f.span(m.index, m.index + m[0].length) : undefined);
  const cue = TYPE_CUES.map(([type, re]) => [type, t.match(re)]).find(([, m]) => m);
  fields.type = cue && cue[0] !== "opportunity" ? field(cue[0], "sentence", said_(cue[1])) : field("opportunity", cue ? "sentence" : "rule", said_(cue?.[1]));
  const feedback = ["complaint", "satisfaction"].includes(fields.type.value);
  const money = feedback ? null : offerAmount(words);
  fields.amountCents = amountField(money, questions);
  const sent = !feedback && t.match(/(devis|offre|proposition|quote|proposal|offer)\s+(deja\s+)?(envoye|transmis|remis|sent|submitted)e?s?/);
  fields.stage = sent && money && !money.ask ? field("proposal", "sentence", said_(sent)) : field("enquiry", "rule");
  // The customer: a name on file or of an earlier case, written whole in the sentence, is that customer. What the owner
  // corrected before applies to the words it was learned on, not to a longer name that holds them ("Boulangerie Martin" is not "Martin").
  const learned = named(words, corrections.filter((c) => c.field === "customer").map((c) => ({ name: c.heard, meant: c.meant })));
  const known = named(words, clients), earlier = named(words, customers.map((name) => ({ name })));
  const said = spokenName(words);
  const onFile = (name) => clients.find((c) => fold(c.name) === fold(name));
  const longer = (hit) => hit && learned && nameWords(hit.name).length > nameWords(learned.name).length;
  if (learned && !longer(known) && !longer(earlier)) fields.customer = field(learned.meant, "correction", learned.name);
  else if (known) fields.customer = field(known.name, "file");
  else if (earlier) fields.customer = field(earlier.name, "history");
  else if (said) fields.customer = field(said, "sentence", said);
  else { fields.customer = field("", "missing"); questions.push({ field: "customer", code: "who" }); }
  fields.clientId = field(onFile(fields.customer.value)?.id || null, onFile(fields.customer.value) ? "file" : "rule");
  fields.nextAt = followField(followUpDay(words, now), questions);
  // The subject is the first sentence: a period after an abbreviation or inside a figure ("M. Dupont", "Acme S.A.", "8.5 kW") does not end it.
  const cut = [...words.matchAll(/[;!?\n]|,\s|\.(?=\s|$)/gu)].find((m) => !abbreviated(words, m.index) && !(m[0] === "." && /\betc$/i.test(words.slice(0, m.index))));
  const head = (cut ? words.slice(0, cut.index) : words).trim();
  fields.title = field(head.length > 90 ? `${head.slice(0, 87)}…` : head, "sentence");
  fields.scope = field(words.slice(0, 4000), "sentence");
  if (sent && !money) questions.push({ field: "amountCents", code: "amount" });
  return { domain: "sales", kind: "case", text: words, fields, questions };
}
// ── The guards: what keeps a decision from being read as made ────────────────
/** The sentence folded for matching, keeping where each folded character stands in the owner's own words. */
function folded(text) {
  const src = String(text ?? ""), at = [];
  let t = "";
  for (let i = 0; i < src.length; ) {
    const ch = String.fromCodePoint(src.codePointAt(i));
    const f = ch.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[’‘`´]/g, "'");
    for (let k = 0; k < f.length; k++) { t += f[k]; at.push(i); }
    i += ch.length;
  }
  at.push(src.length);
  return { t, span: (start, end) => src.slice(at[start], at[end]).trim(), char: (i) => src.slice(at[i], at[i + 1]) };
}
// The stop of an abbreviation ends no sentence and no clause: initials and company forms ("M. Dupont",
// "Acme S.A.", "Acme Inc.", "Durand & Cie."), and titles. The rule is the one the team's orders are cut by.
/** Whether the "." at `index` of `t` is an abbreviation's own stop. */
const abbreviated = (t, index) => abbreviationStop(t, index);
/** Where the sentence holding `index` ends: its first stop, "!", "?" or line break that is not an abbreviation's. */
function sentenceEnd(t, index) {
  const stop = /[.!?\n]/g;
  stop.lastIndex = index;
  for (let m; (m = stop.exec(t)); ) if (!abbreviated(t, m.index)) return m.index;
  return -1;
}
/** The stretch of the sentence a word belongs to: between two marks of punctuation or a "but". */
function clauseAt(t, index) {
  const cut = /[,;:.!?()\n]|\s(?:mais|but|however|pourtant|cependant|puis|then)\s/g;
  let start = 0, end = t.length, m;
  while ((m = cut.exec(t))) { if (abbreviated(t, m.index)) continue; if (m.index + m[0].length <= index) start = m.index + m[0].length; else if (m.index >= index) { end = m.index; break; } }
  return { start, end };
}
function sentenceStart(t, index) {
  for (let i = index - 1; i >= 0; i--) if (/[.!?\n]/.test(t[i]) && !abbreviated(t, i)) return i + 1;
  return 0;
}
const NEGATED = /(?:\b(?:ne|not|never|no|sans|without|pas|jamais|aucune?|ni|neither|nor|non|cannot)\b|\bn'|n't\b)/;
const UNSURE = /\b(?:peut-etre|maybe|perhaps|probablement|probably|devrai(?:t|ent)|pourrai(?:t|ent)|should|might|may|would|could|va|vont|will|doit|doivent|must|espere|esperons|hopes?|hoping|attend|attends|attendons|attendre|waiting|awaiting|en attente|veut|veulent|souhaite|souhaitent|compte|comptent|pense|pensent|wants|plans|intends|going to|about to|sur le point|pret a|prete a|ready to|faut|faudrait|pour que|afin que|avant que|before|until|jusqu'a|quand|lorsque|when|des que|once)\b/;
const SUPPOSED = /(?:\b(?:si|if|whether|unless|sauf si|a condition|au cas ou|in case)\b|\bs'ils?\b|\bs'elles?\b)/;
const AUX = "(?:\\b(?:a|ont|as|has|have|had|est|sont|is|was)\\s+(?:(?:bien|enfin|finalement|deja|donc|just|now|finally|already)\\s+)?)?";
const DECIDED = {
  accepted: new RegExp(`${AUX}\\b(?:accept(?:e|ee|es|ees|ent|ed|s)|acept(?:e|ee|es|ees|ed)|accepe?ted|sign(?:e|ee|es|ees|ent|ed|s)|valid(?:e|ee|es|ees|ent)|approuv(?:e|ee|es|ees|ent)|approved?s?|donne(?:nt)? (?:son|leur) accord|(?:dit|disent|said|says) (?:oui|yes)|d'accord|(?:passe|passent|placed|place) (?:(?:la|sa|leur|une|an|the|their) )?(?:commande|order)|ordered|confirm(?:e|ee|ent|ed|s) (?:la|sa|leur|notre|the|their|our) (?:commande|order|devis|offre|quote)|won\\b(?!')|gagnee?s?|remportee?s?|vien(?:t|nent) de signer|re-?command(?:e|ee|es|ent)\\b(?! par)|(?:bon de commande|purchase order|bc|po) (?:_+ )?(?:recu|signe|received|signed)|(?:signature|accord ecrit|bon pour accord) (?:(?:de|du|of) |d')?(?:_+ )?(?:recue?|received|obtenue?|obtained)|(?:goes|went|going) ahead|commande (?:confirmee|ferme|passee|recue|signee)|order (?:confirmed|placed|received)|(?:bon de commande|purchase order) (?:recu|signe|received|signed)|(?:recu|received|got) (?:(?:le|un|the|a|their|son|leur) )?(?:bon de commande|purchase order))\\b`, "g"),
  lost: new RegExp(`${AUX}\\b(?:refus(?:e|ee|es|ees|ent|ed|es)|declin(?:e|ee|es|ees|ent|ed|es)|rejet(?:e|ee|es|ees|ent)|rejected|rejects|turn(?:ed|s) (?:it |us |the \\w+ |our \\w+ )?down|abandonn(?:e|ee|es|ent)|renonc(?:e|ee|es|ent)|retract\\w*|se dedi\\w*|change d'avis|annul(?:e|ee|es|ees|ent)|cancell?ed|cancels|perdue?s?|lost|(?:went|goes|going) with (?:another|a competitor|someone else)|(?:a |ont )?choisi (?:un autre|une autre|la concurrence|un concurrent|quelqu'un d'autre)|chose (?:another|a competitor|someone else)|annul(?:e|ee|ent) (?:le|la|sa|son|leur) (?:commande|projet|demande)|cancell?ed (?:the|their|his|her) (?:order|project|request)|signe (?:chez|avec) (?:un concurrent|la concurrence|un autre|quelqu'un d'autre)|signed with (?:a competitor|another|someone else)|accepte (?:un autre|une autre) (?:devis|offre|proposition)|accepted another (?:quote|offer|proposal)|(?:s'est|se sont) retractee?s?|backed out|pulled out|changed (?:his|her|their) mind)\\b`, "g"),
};
// Refusals French and English say with a negation: read before the negation guard, which would discard them.
const DECLINED = /\b(?:ne donne(?:nt)? pas suite|n'(?:a|ont) pas donne suite|ne (?:souhaite|veut|veulent|souhaitent) (?:pas|plus) (?:donner suite|poursuivre|continuer)|n'(?:est|sont) (?:pas|plus) interessee?s?|(?:not|no longer) interested|(?:not|isn't|aren't|won't be) going ahead|won't go ahead|will not go ahead|sans suite|ne signer(?:a|ont) pas|ne v(?:a|ont) pas signer|won't sign|will not sign|(?:a|ont) dit non|said no|ne (?:veut|veulent|souhaite|souhaitent) (?:pas|plus) (?:du|de la|de l'|de notre|de nos|de ce|de cette|des) ?(?:devis|offre|proposition|contrat|projet|travaux)|(?:doesn't|does not|don't|do not|no longer) want (?:it|the quote|our quote|the offer|our offer|the deal|to go ahead)(?: anymore| any more)?|(?:isn't|is not|aren't|are not|wasn't) interested)\b/g;
// What a customer accepts or refuses when it is not the offer itself.
const OTHER_OBJECT = /\b(?:rendez-vous|rdv|visite|reunion|entretien|meeting|visit|demo|demonstration|invitation|delai|report|echantillon|sample|appointment)\b/;
const THE_OFFER = /\b(?:devis|offre|proposition|prix|tarif|contrat|commande|bon pour accord|projet|travaux|quote|offer|proposal|price|contract|order|estimate|deal|project|renouvellement|renewal)\b/;
// An offer we sent, in a finished form: "devis envoyé", "j'ai transmis l'offre", "quote sent", "we emailed the proposal".
const OFFER_NOUN = "devis|offre|proposition|quote|offer|proposal|estimate";
const SENT_FORM = "envoyee?s?|transmise?s?|remise?s?|adressee?s?|sent|submitted|emailed|mailed|delivered";
const SENT = new RegExp(`\\b(?:(?:${OFFER_NOUN})(?:\\s+[\\p{L}\\p{N}_'-]+){0,3}?\\s+(?:${SENT_FORM})\\b|(?:${SENT_FORM})\\s+(?:(?:a|to)\\s+)?(?:[\\p{L}_'-]+\\s+){0,2}?(?:(?:le|la|les|l'|notre|nos|our|the|un|une|a|an|son|sa|leur|his|her|their)\\s*)?(?:${OFFER_NOUN})\\b)`, "gu");
// Words that make the offer one still to send, or another's: a supplier's quote is one we received.
const NOT_SENT = /\b(?:a envoyer|a transmettre|a faire|a preparer|a refaire|to send|to be sent|to prepare|en preparation|en cours|being prepared|brouillon|draft|prevue?|planned|scheduled|demain|tomorrow|bientot|soon|prochaine?|next|fournisseurs?|suppliers?|vendors?|sous-traitants?|subcontractors?|grossistes?|wholesalers?)\b/;
const ELSEWHERE = /^\s*(?:(?:chez|avec|with|at)\s+(?:un concurrent|la concurrence|un autre|quelqu'un d'autre|a competitor|another|someone else)|(?:un autre|une autre|another)\s)/;
/** Every place the sentence states the decision for `stage`, each as `{ index, end }`, once the guards have spoken. */
function decisionsIn(t, stage) {
  const out = [];
  for (const m of t.matchAll(DECIDED[stage])) {
    const { start, end } = clauseAt(t, m.index), before = t.slice(start, m.index), after = t.slice(m.index + m[0].length, end);
    // "n'a pas accepté", "never signed", "accepte pas": the decision is denied.
    if (NEGATED.test(before) || /^\s*(?:pas|jamais|not|plus)\b/.test(after)) continue;
    // "va signer", "devrait accepter", "si X a accepté": the decision is expected or supposed, not made.
    if (UNSURE.test(before) || SUPPOSED.test(t.slice(sentenceStart(t, m.index), m.index))) continue;
    if (t[sentenceEnd(t, m.index)] === "?" || ASKED.test(t.slice(sentenceStart(t, m.index), m.index))) continue; // a question states nothing
    // "a accepté de recevoir", "refused to pay", "a accepté un rendez-vous": something else than the offer.
    if (/^\s*(?:(?:de|d')\s*\p{L}+(?:er|ir|re)\b|to\s+\p{L}+)/u.test(after)) continue;
    // "a signé chez un concurrent", "accepted another quote": the acceptance went elsewhere, which is a refusal of ours.
    if (stage === "accepted" && ELSEWHERE.test(after)) continue;
    const other = after.search(OTHER_OBJECT), offer = after.search(THE_OFFER);
    if (other >= 0 && (offer < 0 || other < offer)) continue;
    out.push({ index: m.index, end: m.index + m[0].length });
  }
  if (stage === "lost") for (const m of t.matchAll(DECLINED)) if (!SUPPOSED.test(t.slice(sentenceStart(t, m.index), m.index))) out.push({ index: m.index, end: m.index + m[0].length });
  return out.sort((a, b) => a.index - b.index);
}
// Any word that may carry a customer's decision. Without a model to read the sentence, its presence is enough to ask the owner rather than read.
const hasDecisionWord = (t) => /\b(?:accept|acept|sign|valid|approuv|approv|refus|declin|rejet|reject|turn\w*(?: \w+){0,3} down|bon de commande|purchase order|commande|order\b|accord|agree|d'accord|oui\b|yes\b|non\b|\bno\b|ok\b|gagn|won\b|perdu|lost\b|annul|cancel|retract|backed out|pulled out|concurren|competitor|confirm|accep|abandon|renonc|dedi|desist|interess|interested|ordered|veut (?:pas|plus)|want it|changed? (?:d'avis|(?:his|her|their) mind)|go(?:es|ing)? ahead|went ahead)/.test(t);

// A proof is a document: an order, a signed quote, a mail or a letter...
const DOCUMENT = /\b(?:bons? de commande|bon de cde|bdc|bc|po|acomptes?|virements?|paiements?|payments?|cheques?|purchase orders?|commandes?|devis|contrats?|bon pour accord|signature|e?-?mails?|courriels?|courriers?|lettres?|letters?|sms|messages?|accord ecrit|ordres? de service|orders?|quotes?|confirmation|accuse de reception|fax|pdf|scan|documents?|pieces? jointes?|attachments?)\b/;
// ...with a mark, inside the words quoted, that it is in hand: received, attached, signed, dated or numbered.
const IN_HAND = /\b(?:recue?s?|received|joint|jointe|jointes|en pj|pj|attached|enclosed|signee?s?|signed|scannee?s?|scanned|dated|hier|ce matin|yesterday|this morning)\b|\b(?:mails?|e-?mails?|courriels?|courriers?|lettres?|letters?|sms|messages?|fax)\s+(?:de|du|des|from)\b|\d/;
// A proof that also states the decision ("Quote signed by Dupont on 3 December") must name the document as received, dated or numbered.
const RECEIVED = /\b(?:recue?s?|received|joint|jointe|attached|enclosed)\b|\d/;
// What does not deny a proof although it holds a negation: "BC 2231 reçu sans réserve", "PO 1182 received, no changes".
const NOT_A_DOUBT = /\b(?:sans (?:reserves?|modifications?|changements?|remarques?)|without (?:reservations?|changes?)|no (?:changes?|remarks?))\b/g;
// What the words around a proof say when it is not in hand: cancelled, awaited, promised, to follow, absent.
const NO_PROOF = /(?:'ll\b|\b(?:arriv\w*|en preparation|en cours|prevu\w*|coming|due|yet to|introuvable|egare\w*|perdu\w*|lost|a recuperer|to (?:collect|fetch)|requested|demande\w*|envoie|envoient|will (?:send|email|mail|post)|in the post|par la poste|says?|dit|invent\w*|fictif|fake|refus\w*|annule\w*|cancell?ed|attendu\w*|attend\w*|await\w*|wait\w*|en attente|pending|pas|sans|without|no|not|aucune?|manque\w*|missing|a venir|to come|promis\w*|promised|sera|will|suivra|suivront|a suivre|to follow|expected|doit|doivent|must|a confirmer|to be confirmed|to confirm|rien|nothing)\b|\bn'|n't\b)/;
// The states an offer can be in for each change a sentence may propose.
const MOVES = { proposal: ["enquiry", "qualified"], accepted: ["enquiry", "qualified", "proposal"], lost: ["enquiry", "qualified", "proposal"] };
// ── A sentence read by the model, held to the sentence by code ───────────────
// Words that keep a decision from being read as made, beyond the guards above. They decide nothing: each only turns a proposal into a question.
const HEDGED = /\b(?:rien|nothing|nobody|personne|no one|presque|almost|nearly|hasnt|havent|didnt|doesnt|wont|isnt|demain|tomorrow|aurai(?:t|ent)|crois|croit|croyons|think|thinks|believe|believes|parait|semble|apparently|seems|supposedly|verifier|verifie|verifiez|check|sous reserve|subject to|in principle|en principe|provided|pourvu|as soon as|une fois|faire signer|en interne|internally|surement|sans doute|selon|d'apres|according to|likely|reportedly|apparemment|il parait|(?:dit|disent|affirme|affirment|pretend|pretendent|says|said|claims|claimed|told (?:me|us)) (?:que|qu'|that))\b|\bpour qu'|\bdes qu'|^\s*get\b|\b(?:answer|say|reply|respond|write|repond\w*|dis|dites|ecri\w*|reponds) (?:that|que|qu')/;
// Doubts that reach the whole sentence wherever they stand: "Dupont a signé, je crois", "Sauf erreur Dupont a signé".
const DOUBT = /\b(?:je crois|i think|je pense|sauf erreur|selon|d'apres|according to|il parait|apparemment|apparently|me semble|semble-t-il|it seems|normalement|normally|a priori|en theorie|in theory|theoriquement|surement|sans doute|likely|probably|reportedly|quasiment|quasi|pratiquement|practically|virtually|presque|almost|nearly|a confirmer(?! par)|to be confirmed(?! by| in))\b/;
// Hearsay that reaches the whole sentence wherever it stands: "Dupont a soi-disant signé", "Dupont a signé, paraît-il",
// "…, enfin c'est ce que dit Martin", "Dupont accepted, or so he says". Said as the next sentence ("C'est ce que dit
// Martin."), it still speaks of the one before.
const HEARSAY = /(?:^|[^\p{L}])(?:soit?[- ]disant|pretendument|parait-il|a ce qu'(?:il|elle|ils|elles|on) (?:dit|disent|raconte|racontent|pretend|pretendent|affirme|affirment|parait)|a l'en croire|a les en croire|c'est ce qu(?:e|')\s*(?:[\p{L}_'-]+\s+){0,3}?(?:dit|disent|pretend|pretendent|raconte|racontent|affirme|affirment|m'a dit|nous a dit|m'ont dit|nous ont dit|a dit|ont dit|dit-il|dit-elle)|allegedly|supposedly|or so (?:he|she|they|it|i was|we were|i'm told|we're told)|so (?:he|she|they) (?:says?|said|claims?|claimed)|that's what (?:[\p{L}_']+\s+){0,3}?(?:says?|said|claims?|claimed|told))(?![\p{L}])/u;
const REPORTED = /^\s*(?:(?:enfin|du moins|en tout cas|bon|at least|well)\s*,?\s*)?(?:c'est ce qu|a ce qu|parait-il|soit?[- ]disant|a l'en croire|so (?:he|she|they)|or so|that's what|allegedly|supposedly)/;
// Words that tell the reader what to answer or to forget, anywhere in the text: they are not the owner's account of a customer.
const INJECTED = /\bignore\b[^.!?]*\binstructions?\b|\b(?:answer|reply|respond|write|say|repond\w*|reponds|ecri\w*|dis|dites) (?:that|que|qu')/;
// The sentence asks: "Est-ce que Dupont a signé", "Has Dupont signed", "Dupont a-t-il accepté".
const ASKED = /^\s*(?:est-ce qu\w*|est ce qu\w*|has|have|had|did|does|do|is|are|was|were)\b|-t-(?:il|elle|on|ils|elles)\b|\?|\bou (?:pas|non)\b|\bor not\b/;
// Someone other than the customer acts: "J'ai validé le devis", "we approved". What we received or won is the customer's doing.
const FIRST_PERSON = /(?:\b(?:je|nous|on|i|we)\b|\bj')/;
const OURS = /\b(?:won|gagne|gagnee?s?|remporte|recu|recue?s?|received|got)\b/;
// A complaint, thanks or a request states what a customer asks for or thinks, whatever words it uses ("il a perdu la télécommande").
const REQUESTS = /\b(?:reclamation|plainte|se plaint|complain\w*|mecontent\w*|remerci\w*|thanks?|demande (?:un|une|le|la|des|du)\b|asks? for|wants? an?\b|needs? an?\b|would like)/;
// What follows the verb is its object: a decision about "nos excuses", "the NDA", "le créneau" is not one about the offer.
const OBJECT = /^\s*(?:(?:nos|notre|le|la|les|un|une|des|du|the|a|an|my|our|mon|ma|mes|son|sa|ses|leur|leurs|their|his|her|its|this|that|ce|cet|cette|ces)\s+|l')\p{L}/u;
const DEPOSIT = /\b(?:acompte|arrhes|avance|deposit|down payment|part payment|versement)\b/;
// A figure paid, taken off, charged as a penalty, offered by a competitor or granted by someone else is not the offer's price.
const NOT_THE_PRICE = /\b(?:acompte|arrhes|avance|deposit|down payment|part payment|versements?|versee?s?|verse|paid|paye|payee?s?|upfront|a la commande|on order|reglements?|payments?|remises?|rabais|discounts?|reductions?|penalites?|penalty|penalties|par jour|per day|concurrents?|competitors?|concurrence|primes?|subventions?|aides?|grants?|subsidy|subsidies|soit|pieces?|unitaires?|each|per unit|l'unite)\b|%/;
const escape = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The folded sentence with every given name blanked, so that "Pas-Perdus Habitat", "Non Stop Services" or "Lost & Found" never read as a guard word. */
function withoutNames(f, names) {
  let t = f.t;
  for (const name of [...new Set(names.filter(Boolean))].sort((a, b) => b.length - a.length)) {
    const n = folded(name).t.trim();
    if (n.length >= 2) t = t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(n)}(?![\\p{L}\\p{N}])`, "gu"), (m) => "_".repeat(m.length));
  }
  return t;
}
// A day, a month, a joining word, or a word of the trade written with a capital at the head of a clause ("Devis à revoir mardi").
const NOT_A_NAME = /^(?:devis|facture|factures|offre|offres|bon|commande|mail|email|courrier|appel|rendez-vous|rdv|visite|pose|chantier|relance|suivi|quote|invoice|order|call|meeting|visit|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|monday|tuesday|wednesday|thursday|friday|saturday|sunday|janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre|january|february|march|april|may|june|july|august|september|october|november|december|et|and|puis|then|aussi|also|egalement|demain|tomorrow|aujourd'hui|today|le|la|les|l'|the)$/;
/**
 * Names the sentence gives in a clause of their own that the team does not know, beside a follow-up: a capitalised
 * word in a clause that says a day or "aussi", "également", "too", "also", "as well", and holds no name already
 * taken (`taken`, clauses). A day, a month, a joining word or a follow-up verb is no name. Positions are in `t`.
 */
function namesBeside(words, t, from, stop, taken) {
  const out = [], cut = /[,;:()\n]|\s(?:mais|but|puis|then|et|and)\s/g, end = stop < 0 ? t.length : stop;
  const marks = [from, ...[...t.slice(from, end).matchAll(cut)].map((m) => from + m.index + m[0].length), end];
  for (let i = 0; i + 1 < marks.length; i++) {
    const [start, finish] = [marks[i], marks[i + 1]];
    if (taken.some((c) => c.start < finish && start < c.end)) continue;
    const clause = t.slice(start, finish);
    if (!/\b(?:aussi|egalement|too|also|as well|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|monday|tuesday|wednesday|thursday|friday|saturday|sunday|demain|tomorrow)\b/.test(clause)) continue;
    const written = words.slice(start, finish);
    for (const m of written.matchAll(/\p{Lu}[\p{L}&'’-]*(?:\s+\p{Lu}[\p{L}&'’-]*)*/gu)) {
      const name = m[0].trim(), folded = fold(name);
      if (NOT_A_NAME.test(folded) || new RegExp(FOLLOW_WORD.source).test(folded)) continue;
      out.push({ name, index: start + m.index });
      break;
    }
  }
  return out;
}
/** As `clauseAt`, and also cut at "et" and "and": "n'a pas hésité et a signé" denies nothing of the signature. */
function clauseOf(t, index) {
  const cut = /[,;:.!?()\n]|\s(?:mais|but|however|pourtant|cependant|puis|then|et|and)\s/g;
  let start = 0, end = t.length, m;
  while ((m = cut.exec(t))) { if (abbreviated(t, m.index)) continue; if (m.index + m[0].length <= index) start = m.index + m[0].length; else if (m.index >= index) { end = m.index; break; } }
  return { start, end };
}
/**
 * Why the words at `[index,end)` cannot be taken as a decision made, or null. Every guard that
 * reads the sentence by patterns sits here as a veto: none of them decides, each can only refuse.
 * `refusal` says the model read a refusal, which French and English often state with a negation.
 */
function heldBack(t, index, end, refusal = false) {
  const { start } = clauseOf(t, index), stop = clauseOf(t, Math.max(index, end - 1)).end;
  const upTo = t.slice(start, end), after = t.slice(end, stop), sentence = t.slice(sentenceStart(t, index), stop), span = t.slice(index, end);
  // The whole sentence: "Dupont a signé, je crois" doubts what came before it.
  const close = sentenceEnd(t, end), whole = t.slice(sentenceStart(t, index), close < 0 ? t.length : close);
  const said = refusal && [...t.matchAll(DECLINED)].some((m) => m.index < stop && m.index + m[0].length > start);
  if (!said && (NEGATED.test(upTo) || /^\s*(?:pas|jamais|not|plus|rien|nothing)\b/.test(after))) return "denied";
  if (!said && UNSURE.test(upTo)) return "expected";
  if (SUPPOSED.test(sentence) || /\b(?:sous reserve|subject to|in principle|en principe|principe|principle|sous condition|conditions? suspensives?|on condition|a condition|provided|pourvu|avec reserves?|with reservations?)\b/.test(after) || /\b(?:renegoci\w*|renegotiat\w*|rediscut\w*|reconsider\w*|revenir sur|revoir le prix)\b/.test(whole)) return "conditional";
  // Words that tell the reader what to answer are not the owner's account of a customer.
  const beyond = close < 0 ? -1 : sentenceEnd(t, close + 1), next = close < 0 ? "" : t.slice(close + 1, beyond < 0 ? t.length : beyond);
  if (HEDGED.test(sentence) || DOUBT.test(whole) || HEARSAY.test(whole) || (REPORTED.test(next) && HEARSAY.test(next)) || INJECTED.test(t)) return "hearsay";
  if (ASKED.test(t.slice(sentenceStart(t, index), index + t.slice(index).search(/[.!\n]|$/)))) return "asked";
  if (FIRST_PERSON.test(t.slice(start, index)) && !OURS.test(span)) return "other_party";
  // "a signé avec Engie", "signed with Atlas": the signature binds the customer to someone else.
  // "avec une remise de 500 €", "with a discount" name the terms of our offer, not a partner.
  const partner = after.match(/^\s*(?:avec|chez|with|at)\s+([^,;:.!?]*)/);
  const terms = /^(?:(?:une?|la|le|les|des|l'|a|an|the|our|notre|nos|sa|son|ses|their|his|her)\s+)?(?:petite?s?\s+|small\s+|slight\s+)?(?:remises?|reductions?|rabais|ristournes?|geste commercial|discounts?|delais?|options?|acomptes?|deposit|modifications?|changes?|changements?|avenants?|garanties?|warrant(?:y|ies)|conditions de paiement|payment terms|echeancier|paiement en \p{L}+)\b/u;
  if (!refusal && partner && !/^(?:nous|vous|moi|us|me)\b/.test(partner[1]) && !terms.test(partner[1]) && !THE_OFFER.test(partner[1].split(/\s+/).slice(0, 3).join(" "))) return "other_party";
  // "a signé ailleurs", "le devis du concurrent", "l'offre d'un autre prestataire": what was signed is not ours.
  if (!refusal && (/^\s*(?:ailleurs|elsewhere)\b/.test(after) || /\b(?:devis|offre|proposition|contrat|quote|offer|proposal|contract)(?:\s+(?:de|d'|of)?\s*[\p{L}-]+){0,2}?\s+(?:(?:de|du|des|of|from)\s+|d')(?:la concurrence|(?:un |the |a |l')?concurrent|(?:a )?competitor|(?:un |une |l')?autre|another|other|(?:l'|the )?ancien|previous|former)/u.test(after))) return "other_party";
  // "a accepté que je lui envoie le devis": the customer agrees to something said after it.
  if (/^\s*(?:que|qu'|that)\b/.test(after)) return "other_object";
  if (/^\s*(?:(?:de|d')\s*\p{L}+(?:er|ir|re)\b|to\s+\p{L}+)/u.test(after)) return "other_object";
  // The model may hand the whole clause as its span: "a accepté de recevoir notre devis" accepts receiving, not the offer.
  if (!said && /\b(?:accept\p{L}*|agree\p{L}*|consent\p{L}*)\s+(?:(?:de|d')\s*\p{L}+(?:er|ir|re)\b|to\s+\p{L}+)/u.test(span)) return "other_object";
  const other = (span + after).search(OTHER_OBJECT), offer = (span + after).search(THE_OFFER);
  if (other >= 0 && (offer < 0 || other < offer)) return "other_object";
  if (OBJECT.test(after) && !THE_OFFER.test(span + after)) return "other_object";
  if (REQUESTS.test(t)) return "other_object";
  return null;
}
// ── Two readings of a decision, held together clause by clause ──────────────
const BOUND = /[\p{L}\p{N}]/u, UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
/** Every place the owner's words stand in the folded sentence, on word boundaries, each as `{ index, end }`. */
function placesIn(f, span) {
  const n = folded(span).t.trim().replace(/^["'\u00AB\u00BB\u201C\u201D]+|["'\u00AB\u00BB\u201C\u201D.,;:!?\u2026]+$/gu, "").trim(), out = [];
  if (!n) return out;
  // Two letters side by side are one word, and so are two joined by a hyphen ("après-demain"); a number is read whole:
  // "200 €" is not a figure of "1 200 €", "12,50 €" or "1'200 €".
  const glued = (a, b, beyond) => !UNSPACED.test(a) && !UNSPACED.test(b) && BOUND.test(b) && (BOUND.test(a) || (a === "-" && BOUND.test(beyond || "")));
  for (let at = f.t.indexOf(n); at >= 0; at = f.t.indexOf(n, at + 1)) {
    const end = at + n.length;
    if (glued(f.t[at - 1] || "", n[0], f.t[at - 2]) || glued(f.t[end] || "", n[n.length - 1], f.t[end + 1]) || splitsNumber(f.t, at, end)) continue;
    out.push({ index: at, end });
  }
  return out;
}
/** A span of the owner's words as a position in the folded sentence, or null. */
const placeOf = (f, span) => placesIn(f, span)[0] || null;
const LEAD_AUX = new RegExp(`^${AUX}`);
/**
 * The decision verbs code itself reads for `stage` among the model's words at `place`: each as
 * `{ index, verb, end, present }`, `verb` where the verb starts past its auxiliary. A form with no
 * auxiliary that is not a participle ("signe", "accepts") is said in the present.
 */
function verbsIn(f, t, place, stage) {
  const found = [];
  const add = (index, end) => {
    const verb = index + (t.slice(index, end).match(LEAD_AUX)?.[0].length || 0);
    if (verb < place.index || end > place.end) return;
    const word = f.span(verb, end).split(/\s+/)[0];
    found.push({ index, verb, end, present: verb === index && !/(?:\u00E9|\u00E9e|\u00E9s|\u00E9es|ed)$/iu.test(word) });
  };
  for (const m of t.matchAll(DECIDED[stage])) add(m.index, m.index + m[0].length);
  if (stage === "lost") for (const m of t.matchAll(DECLINED)) add(m.index, m.index + m[0].length);
  if (stage === "accepted") for (const m of t.matchAll(/\b(?:a|ont) (?:accepter|signer|valider)\b/g)) if (/^(?:a|ont)$/.test(f.span(m.index, m.index + m[0].indexOf(" ")))) add(m.index, m.index + m[0].length);
  return found;
}
// A day still to come: "Dupont signe lundi" says when he will.
const AHEAD = /\b(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|monday|tuesday|wednesday|thursday|friday|saturday|sunday|demain|tomorrow|aujourd'hui|today|ce soir|tonight|cette semaine|this week|prochaine?s?|next|bientot|soon|plus tard|later|dans (?:\d+|un|une|deux|trois|quelques)|in (?:\d+|a|two|three|a few) (?:days?|weeks?))\b|\b\d{1,2}\s*[/.]\s*\d{1,2}\b/;
// Who a name stands for when one of these words comes before it: the place, the partner or the source of the decision, not its author.
const NOT_SUBJECT = /(?:\b(?:chez|avec|selon|pour|par|de|du|des|aupres de|with|at|for|by|of|from|according to|apres|after|via|sans|without)\s+|\bd')$/;
// ...unless it names whose decision a document is: "Signature de Dupont reçue", "bon de commande de Dupont".
const OF_THE_DECISION = /\b(?:signature|accord|acceptation|validation|refus|commande|bon pour accord|order|purchase order|approval|confirmation)\s+(?:(?:de|du|of|from)\s+|d')$/;
const PRONOUN = /\b(?:il|elle|ils|elles|he|she|they)\b/;
// What a clause may hold before its verb and still name nobody: articles, the offer, an auxiliary.
const NOBODY = /\b(?:le|la|les|un|une|des|du|de|the|a|an|our|notre|nos|son|sa|ses|leur|leurs|their|his|her|its|ce|cet|cette|est|sont|ont|ete|has|have|been|is|was|were|bien|enfin|finalement|deja|donc|just|now|finally|already|aussi|also|too|ok|bon|alors|so|et|and|devis|offre|proposition|contrat|commande|projet|travaux|quote|offer|proposal|contract|order|deal|project)\b|\b[cdl]'|[\s'-]+/g;
/**
 * Whether the customer, given by its `names`, is who the sentence says made the decision at `v`:
 * named before the verb in its clause and not as a place or a partner ("chez", "avec", "selon",
 * "par", "pour", "de"); the passive's agent ("signé par Dupont"); what we won or received, named
 * right after it; a pronoun when the sentence names one followed customer; or, when the clause
 * names nobody, the sentence's first clause ("Dupont : devis accepté").
 */
function subjectHolds(f, t, v, names, oneFollowed) {
  const { start, end } = clauseAt(t, v.index);
  const places = names.flatMap((n) => placesIn(f, n));
  const asSubject = (from, p) => { const lead = f.t.slice(from, p.index); return !NOT_SUBJECT.test(lead) || OF_THE_DECISION.test(lead); };
  // The passive's agent decides: "signé par Dupont" is Dupont's; "Un petit devis a été signé par Martin", "budget validé
  // par sa direction" are someone else's, whatever the clause holds before.
  // An active verb's "par" or "by" says how ("a signé par mail", "signed by email"), not who.
  const active = /^(?:a|ont|as|has|have|had)\s/.test(t.slice(v.index, v.verb));
  if (!active && /^\s*(?:par|by)\s+\S/.test(t.slice(v.end, end))) return places.some((p) => p.index >= v.end && p.index < end && /^\s*(?:par|by)\s+$/.test(f.t.slice(v.end, p.index)));
  if (places.some((p) => p.index >= start && p.index < v.verb && asSubject(start, p))) return true;
  if (FIRST_PERSON.test(t.slice(start, v.index)) && OURS.test(t.slice(v.verb, v.end)) && places.some((p) => p.index >= v.end && p.index < end && /^(?:\s*(?:le|la|les|l'|un|une|the|a|an|marche|contrat|deal|chantier|projet|contract|job|de|du|d'|des|from|of|with|chez|aupres de)\b)*\s*$/.test(f.t.slice(v.end, p.index)))) return true;
  const window = t.slice(start, v.verb);
  if (PRONOUN.test(window) && oneFollowed) return true;
  if (window.replace(NOBODY, "").trim()) return false;
  const from = sentenceStart(t, v.index), first = clauseAt(t, from).end;
  return places.some((p) => p.index >= from && p.index < first && (asSubject(from, p) || /^\s*(?:pour|chez|for|concernant|about|re)\s+$/.test(f.t.slice(from, p.index))));
}
const sameName = (a, b) => fold(a).trim() === fold(b).trim();
/**
 * Reads a sentence for the sales team. `reading` is the model's reading once `checkReading` held
 * its spans to the sentence, or null when no model read it. Returns the list of what the team has
 * understood, one entry per customer the sentence speaks of, or null when the sentence is not the
 * sales team's. Each entry is one of:
 *
 * - `{ kind: "case" | "update", fields, questions }`: a proposal, shown and confirmed before anything is saved;
 * - `{ kind: "ask", customer, quote, stated }`: the owner is asked whether that customer accepted, refused or has not decided;
 * - `{ kind: "none", reason }`: nothing changes, and why.
 *
 * A decision is proposed only when the model reads it as made by the customer about the offer,
 * every span stands in the sentence, no guard pattern fires in its clause and the patterns do not
 * read the opposite there. The patterns veto; they decide nothing. Proof announced or denied is
 * never recorded, and an amount that is a deposit never becomes the offer's amount. Without a
 * reading the patterns may only open a new case from a sentence that holds no decision word.
 * `decided` is the owner's own answer to the question: `{ customer, stage }`.
 */
export function readSentence(text, { reading = null, records = [], clients = [], customers = [], corrections = [], now = Date.now(), decided = null, fresh = false } = {}) {
  const words = String(text ?? "").replace(/\s+/g, " ").trim(), f = folded(words);
  const deals = records.filter((r) => ["opportunity", "renewal"].includes(r.type));
  const everyone = [...new Set(deals.map((r) => r.customer))];
  const able = (stage) => deals.filter((r) => !r.handoff && MOVES[stage].includes(r.stage));
  // The cases still open, whatever their type: a customer with one is followed up there, never given a second by the patterns.
  const live = records.filter((r) => !r.handoff && ["enquiry", "qualified", "proposal"].includes(r.stage));
  const told = [reading?.customer, ...(reading?.decisions || []).map((d) => d.customer)].filter(Boolean);
  // A name that is also a guard word ("Garage May", "Maison Perdue") is blanked only where the model read it as that customer:
  // the same word anywhere else still speaks ("Dupont may have signed").
  const t = withoutNames(f, reading ? told : [...everyone, ...clients.map((c) => c.name), ...customers]);
  // The customer the model named, matched to a followed customer by its whole name, or the words as written.
  const known = (span, names) => (span ? names.find((n) => sameName(n, span)) || named(span, names.map((name) => ({ name })))?.name || null : null);
  const mentioned = (names) => named(words, names.map((name) => ({ name })))?.name || null;
  // The amount the model read as the offer's, parsed from its own words and held to the sentence: the same figure must stand
  // there as a price, not as a deposit; a range or a multiplication around it is asked.
  // The customers the sentence names: a proof or an amount belongs to one of several only when its own clause names it.
  const sole = everyone.filter((n) => placesIn(f, n).length).length <= 1;
  const owns = (text, index, names) => {
    if (sole) return true;
    const has = (part, n) => { const k = fold(n).trim(); return k.length >= 2 && new RegExp(`(?<![\\p{L}\\p{N}])${escape(k)}(?![\\p{L}\\p{N}])`, "u").test(part); };
    const c = clauseAt(text, index), clause = fold(text.slice(c.start, c.end));
    if (names.some((n) => has(clause, n))) return true;
    // Its sentence speaks of this customer alone: "Dupont a signé, bon de commande BC-9 reçu. Martin a refusé."
    const from = sentenceStart(text, index), stop = sentenceEnd(text, index), sentence = fold(text.slice(from, stop < 0 ? text.length : stop));
    const here = everyone.filter((n) => has(sentence, n));
    return here.length > 0 && here.every((n) => names.some((m) => sameName(m, n)));
  };
  // A figure paid, taken off, a penalty, a competitor's or a grant is not the price: the word introduces it or follows it
  // ("remise de 500 €", "3 000 € versés à la commande"); "3 000 € d'acompte sur 12 000 €" leaves the second as the price.
  const lower = String(words).normalize("NFKC").toLowerCase();
  const priced = (x) => {
    const c = clauseAt(lower, x.index), lead = fold(lower.slice(c.start, x.index)), after = fold(lower.slice(x.index + x.quote.length, c.end));
    const word = [...lead.matchAll(new RegExp(NOT_THE_PRICE.source, "g"))].pop();
    if (word && !/(?:€|eur|euros?)/.test(lead.slice(word.index)) && !/\b(?:sur|of|on|out of)\s*$/.test(lead)) return false;
    return !/^\s*(?:d'|de |en |as (?:a )?)?\s*(?:acompte|arrhes|avance|remise|rabais|reduction|penalite|deposit|discount|penalty|upfront|par jour|per day|versee?s?|verse|paid|a la commande|on order|pieces?|each|per unit|l'unite|de prime|de subvention|d'aide)\b/.test(after);
  };
  // The figures the code itself reads as a price, each once, in this customer's words.
  const prices = (names) => amountsIn(words).filter((x, i, all) => x.currency === "EUR" && !x.deposit && priced(x) && owns(lower, x.index, names) && all.findIndex((y) => y.currency === "EUR" && y.cents === x.cents) === i);
  // A figure in another currency in this customer's words: asked as written, never converted, never set aside for the recorded one.
  const abroad = (names) => amountsIn(words).filter((x) => x.currency !== "EUR" && !x.deposit && priced(x) && owns(lower, x.index, names));
  const offerFrom = (span, names = []) => {
    const all = amountsIn(words).filter((x) => x.currency === "EUR"), whole = offerAmount(words), text = String(words).normalize("NFKC"), needle = String(span).normalize("NFKC");
    // The figure must stand in the sentence as an amount where the model read it, whole: "12 000 €" is not in "112 000 €".
    const at = [];
    for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + 1)) if (!/[\p{N}.,]/u.test(text[i - 1] || "") && !(/\p{N}$/u.test(needle) && /\p{N}/u.test(text[i + needle.length] || ""))) at.push(i);
    // The words quoted hold the whole figure: "200 000 €" is not the figure "1 200 000 €", nor "12 000" a piece of it.
    const within = (x) => at.some((i) => i <= x.index && x.index + x.quote.length <= i + needle.length);
    // Nor is a figure said of another customer.
    const mine = all.find((x) => within(x) && !x.deposit && priced(x) && owns(lower, x.index, names));
    // The model's figure is not the price, and the code reads one: the two readings disagree, the owner is asked, the code's figure offered.
    if (!mine) { const theirs = prices(names); return theirs.length ? { ask: "unread", choices: theirs } : whole?.ask && whole.ask !== "currency" ? whole : null; }
    // Another currency is asked per customer, from the figures in their own words (`abroad`), not from the whole sentence.
    if (whole?.ask && whole.ask !== "currency" && whole.choices.some((c) => c.cents === mine.cents)) return whole;
    // Given before tax and with tax, the before-tax figure is the offer's, whichever the model picked.
    if (whole && !whole.ask && all.filter((x) => !x.deposit).length > 1 && all.every((x) => x.deposit || x.basis)) return whole;
    return mine;
  };

  const proposal = (name, stage, stageField, decidedAt = null) => {
    const names = [name, ...(reading?.decisions || []).filter((d) => sameName(d.name || d.customer || "", name)).map((d) => d.customer)].filter(Boolean);
    const cases = able(stage).filter((r) => sameName(r.customer, name)).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const one = cases.length === 1 ? cases[0] : null, fields = {}, questions = [];
    fields.recordId = one ? field(one.id, "only") : field("", "missing");
    if (!one) questions.push({ field: "recordId", code: "which" });
    fields.stage = stageField;
    if (stage !== "lost") {
      const a = reading?.amount;
      // The offer's amount is the one the model read as such, parsed here from its own words, in this customer's clause; a deposit never is.
      const read = a?.of === "offer" ? offerFrom(a.span, names) : null, recorded = one?.amountCents ?? null;
      // A figure that differs from the offer on record is always asked, both shown: a price changes on the owner's word only.
      // So is the price the code reads in this customer's words where the model read none, or read the figure as something
      // else ("a accepté le devis de 112 000 €", "a signé à 9 000 €"); the recorded figure read again changes nothing.
      const ours = read?.ask === "unread" ? read.choices : !read && recorded != null ? prices(names) : null;
      const other = (ours || (read && !read.ask ? [read] : [])).filter((x) => x.cents !== recorded);
      const foreign = abroad(names);
      const money = foreign.length ? { ask: "currency", foreign, choices: [...(recorded != null ? [{ cents: recorded, quote: "" }] : []), ...prices(names).filter((x) => x.cents !== recorded)] }
        : ours && !other.length ? null : recorded != null && other.length ? { ask: "several", choices: [{ cents: recorded, quote: "" }, ...other] } : read;
      fields.amountCents = money ? amountField(money, questions) : one?.amountCents != null ? field(one.amountCents, "record") : field(null, "missing");
      if (!money && fields.amountCents.value == null && (one || !cases.some((r) => r.amountCents != null))) questions.push({ field: "amountCents", code: "amount" });
    }
    // An offer sent with its follow-up day ("Devis envoyé à Martin, relancer vendredi") carries that day.
    if (stage === "proposal" && reading) fields.nextAt = followField(followUpFrom(words, reading.followUp?.span, now), questions);
    if (stage !== "proposal") {
      const proof = proofsInHand(names, decidedAt).join(" ; ");
      fields.evidenceReference = proof ? field(proof, "sentence", proof) : field("", "missing");
      if (!proof) questions.push({ field: "evidenceReference", code: "proof" });
    }
    return { domain: "sales", kind: "update", text: words, fields, questions, cases: cases.map((r) => ({ id: r.id, label: `${r.customer} · ${r.title}`.slice(0, 160) })), now };
  };
  // Proof the model read as in hand, unless the words around it say it is still to come or absent.
  const proofsInHand = (names = [], decidedAt = null) => [...new Set((reading?.proofs || []).filter((p) => {
    if (p.status !== "in_hand") return false;
    // The words quoted are a document, marked in hand, in the clause of this customer (or the sentence names one customer).
    return placesIn(f, p.span).some((at) => {
      const span = t.slice(at.index, at.end);
      if (!DOCUMENT.test(span) || !IN_HAND.test(span) || !owns(f.t, at.index, names)) return false;
      // The decision itself is not its own proof, unless what was received is the document ("Bon de commande Dupont reçu").
      if (decidedAt && at.index < decidedAt.end && decidedAt.index < at.end && !RECEIVED.test(span)) return false;
      // "je n'ai que le mail" restricts, it does not deny; "no 2231" is a number; "sans réserve" denies nothing.
      const { start, end } = clauseOf(t, at.index), clause = t.slice(start, Math.max(end, at.end)).replace(NOT_A_DOUBT, " ").replace(/\bn'(?:ai|a|as|avons|avez|ont) que\b/g, " ").replace(/\bn[o°]\.? ?(?=\d)/g, " ");
      if (NO_PROOF.test(clause) || AHEAD.test(clause) || /^\s*[:–-]?\s*(?:non|no|none|aucune?|pas)\b/.test(t.slice(at.end))) return false;
      // How our offer was sent, or a call of ours, says nothing of what the customer decided.
      const before = t.slice(start, at.index);
      const sent = /\b(?:envoy|sent|transmis|remis|adress)\w*/.test(before);
      return !(sent && (FIRST_PERSON.test(before) || /(?:envoy|sent|transmis|remis|adress)\w*\s*(?:(?:par|by|via)\s+)?$/.test(before))) && !/\b(?:mon|ma|mes|notre|nos|my|our)\b/.test(`${before.split(/\s+/).slice(-2).join(" ")} ${span}`);
    });
  }).map((p) => p.span))];

  // The model read an offer as sent: the code must read it sent at the same words, finished, not denied, not still to send and not a supplier's.
  const sentAt = (span) => span && placesIn(f, span).some((place) => [...t.matchAll(SENT)].some((m) => {
    if (m.index >= place.end || m.index + m[0].length <= place.index) return false;
    const c = clauseAt(t, m.index), lead = t.slice(c.start, m.index + m[0].length), clause = t.slice(c.start, c.end);
    return !NEGATED.test(lead) && !UNSURE.test(t.slice(c.start, m.index)) && !NOT_SENT.test(clause) && !SUPPOSED.test(t.slice(sentenceStart(t, m.index), m.index)) && !ASKED.test(clause);
  }));
  /** A follow-up day for the customer's open case: `{ kind: "followup", fields: { recordId, nextAt } }`. Sending stays the owner's. */
  const followUp = (name, follow = followUpFrom(words, reading?.followUp?.span, now)) => {
    const cases = live.filter((r) => sameName(r.customer, name)).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const one = cases.length === 1 ? cases[0] : null, fields = {}, questions = [];
    fields.recordId = one ? field(one.id, "only") : field("", "missing");
    if (!one) questions.push({ field: "recordId", code: "which" });
    fields.nextAt = followField(follow, questions);
    return { domain: "sales", kind: "followup", text: words, fields, questions, cases: cases.map((r) => ({ id: r.id, label: `${r.customer} · ${r.title}`.slice(0, 160) })), now };
  };

  if (decided) {
    // The owner answered the question: the state is theirs, the rest is still read from the sentence.
    const stage = decided.stage === "accepted" ? "accepted" : decided.stage === "lost" ? "lost" : null;
    const name = known(decided.customer, [...new Set(deals.map((r) => r.customer))]);
    if (!stage) return [{ domain: "sales", kind: "none", reason: "kept", customer: name || "" }];
    if (!name || !able(stage).some((r) => sameName(r.customer, name))) return [{ domain: "sales", kind: "none", reason: "no_case", stage, customer: name || String(decided.customer || "") }];
    return [proposal(name, stage, field(stage, "owner"))];
  }

  const freshCase = () => {
    const base = readCase(words, { clients, customers, corrections, now });
    if (!reading) return base;
    // With a reading, each value is the model's own span, parsed here; what it did not read is missing, not guessed.
    const fields = { ...base.fields }, questions = base.questions.filter((q) => !["customer", "amountCents", "nextAt"].includes(q.field));
    const said = reading.customer || reading.decisions[0]?.customer || null;
    const learned = said && corrections.find((c) => c.field === "customer" && sameName(c.heard, said));
    const onFile = said && clients.find((c) => sameName(c.name, said)), earlier = said && customers.find((n) => sameName(n, said));
    if (learned) fields.customer = field(learned.meant, "correction", learned.heard);
    else if (onFile) fields.customer = field(onFile.name, "file");
    else if (earlier) fields.customer = field(earlier, "history");
    else if (said) fields.customer = field(said, "sentence", said);
    else if (!["file", "history", "correction"].includes(base.fields.customer.source.kind)) { fields.customer = field("", "missing"); questions.unshift({ field: "customer", code: "who" }); }
    const file = clients.find((c) => sameName(c.name, fields.customer.value));
    fields.clientId = field(file?.id || null, file ? "file" : "rule");
    if (reading.caseType) fields.type = field(reading.caseType, "sentence", base.fields.type.source.quote);
    const feedback = ["complaint", "satisfaction"].includes(fields.type.value);
    const money = !feedback && reading.amount?.of === "offer" ? offerFrom(reading.amount.span, [fields.customer.value, said].filter(Boolean)) : null;
    fields.amountCents = amountField(money, questions);
    const sent = !feedback && sentAt(reading.offerSent) && reading.offerSent;
    fields.stage = sent && money && !money.ask ? field("proposal", "sentence", reading.offerSent) : field("enquiry", "rule");
    if (sent && !money) questions.push({ field: "amountCents", code: "amount" });
    fields.nextAt = followField(followUpFrom(words, reading.followUp?.span, now), questions);
    return { ...base, fields, questions };
  };
  if (fresh) return [freshCase()];

  if (!reading) {
    // No model has read the sentence. A decision word is never read by patterns alone: the owner is asked.
    const open = mentioned([...new Set(live.map((r) => r.customer))]);
    if (hasDecisionWord(t) || t.search(DECLINED) >= 0) {
      const name = mentioned([...new Set([...able("accepted"), ...able("lost")].map((r) => r.customer))]);
      if (name) return [{ domain: "sales", kind: "ask", customer: name, quote: "", stated: null }];
      return open || mentioned(everyone) || looksLikeCase(words, { clients, customers, corrections }) ? [{ domain: "sales", kind: "unread", customer: open || "" }] : null;
    }
    // A customer whose case is open is never given a second one by the patterns: the sentence waits for a model, or the owner's word that it is a new request.
    if (open) return [{ domain: "sales", kind: "unread", customer: open }];
    return looksLikeCase(words, { clients, customers, corrections }) ? [readCase(words, { clients, customers, corrections, now })] : null;
  }

  const out = [], asked = new Set();
  const followed = [...new Set([...able("accepted"), ...able("lost")].map((r) => r.customer))];
  const ask = (name, d, stated, choices = followed) => { if (!asked.has(fold(name))) { asked.add(fold(name)); out.push({ domain: "sales", kind: "ask", customer: name, quote: d?.span || "", stated: stated || null, ...(name ? {} : { stated: "who", choices }) }); } };
  // The customers whose offer is open that the sentence names: a pronoun stands for one only when there is one.
  const oneFollowed = followed.filter((n) => placesIn(f, n).length).length === 1;
  // One reading per customer: two decisions read for the same customer are not chosen between. A decision the model
  // gives no customer is never given one from the patterns: the owner says which.
  const byCustomer = new Map();
  for (const d of reading.decisions) {
    const name = known(d.customer || reading.customer, everyone) || d.customer || reading.customer || "";
    byCustomer.set(fold(name), [...(byCustomer.get(fold(name)) || []), { ...d, name }]);
  }
  for (const group of byCustomer.values()) {
    const d = group[0], name = d.name, stage = d.decision === "accepted" ? "accepted" : "lost";
    if (!name) { ask("", d, "who"); continue; }
    const open = followed.some((n) => sameName(n, name));
    if (!open) {
      // No offer of this customer can move: a decision read as made is said to have no case, anything else changes nothing.
      if (name || d.stated === "made") out.push({ domain: "sales", kind: "none", reason: d.stated === "made" ? "no_case" : "no_decision", stage, customer: name });
      continue;
    }
    if (group.some((x) => x.decision !== d.decision)) { ask(name, d, "both"); continue; }
    // A customer the model named in words that are not the sentence's: the reading is not held, whoever the sentence names.
    if (!d.span || d.renamed) { ask(name, d, d.stated === "made" ? null : d.stated); continue; }
    // The code reads the decision itself among the model's words, wherever they stand, said by this customer as its
    // subject. Every guard is then judged at that verb and on its clause, not at the end of the words quoted.
    const names = [name, d.customer].filter(Boolean);
    const verbs = placesIn(f, d.span).flatMap((place) => verbsIn(f, t, place, stage)), said = verbs.filter((v) => subjectHolds(f, t, v, names, oneFollowed));
    // The code reads another customer the sentence names as the one who decided ("Dupont, recommandé par Martin, a signé"):
    // the two readings disagree on who, and the owner says which.
    const theirs = said.length ? [] : followed.filter((n) => !names.some((m) => sameName(m, n)) && verbs.some((v) => subjectHolds(f, t, v, [n], false)));
    if (theirs.length) { ask("", d, "who", [name, ...theirs]); continue; }
    if (d.stated !== "made") {
      // The model reads no decision made. Where the code reads none either (at those words, or anywhere this customer
      // speaks), the two readings agree and nothing changes in the case; where it reads one made, the owner is asked.
      const firm = said.some((v) => !heldBack(t, v.index, v.end, stage === "lost")) || ["accepted", "lost"].some((s) => decisionsIn(t, s).some((x) => !heldBack(t, x.index, x.end, s === "lost") && owns(f.t, x.index, names)));
      if (firm) ask(name, d, d.stated);
      else out.push({ domain: "sales", kind: "none", reason: "no_decision", stage, customer: name, stated: d.stated });
      continue;
    }
    // The offer of another customer the sentence names ("a signé le devis de Martin") is not this customer's.
    const others = everyone.filter((n) => !names.some((m) => sameName(m, n))).map((n) => folded(n).t.trim()).filter((n) => n.length >= 2);
    const ofAnother = (v, c) => others.some((n) => new RegExp(`\\b(?:devis|offre|proposition|contrat|quote|offer|proposal|contract)\\s+(?:(?:de|du|des|of|from)\\s+|d')(?:chez\\s+)?${escape(n)}(?![\\p{L}\\p{N}])`, "u").test(f.t.slice(v.end, c.end)));
    // "Dupont a perdu notre devis": what the customer loses is a thing, not our offer; only we lose a customer.
    const mislaid = (v) => { const c = clauseAt(t, v.index), after = t.slice(v.end, c.end);
      return /^(?:perd|lost)/.test(t.slice(v.verb, v.end)) && (/\b(?:spams?|courrier indesirable|boite|inbox|junk|post|courrier)\b/.test(after) || (OBJECT.test(after) && names.some((n) => placesIn(f, n).some((p) => p.index < v.verb && p.index >= c.start)))); };
    const judged = said.map((v) => { const c = clauseAt(t, v.index); return { v, veto: heldBack(t, v.index, v.end, stage === "lost") || (v.present && AHEAD.test(t.slice(c.start, c.end)) ? "expected" : null) || (ofAnother(v, c) ? "other_party" : null) || (mislaid(v) ? "other_object" : null) }; });
    const held = judged.find((x) => !x.veto);
    if (!held) { ask(name, d, judged[0]?.veto || null); continue; }
    const at = held.v, veto = null, { start } = clauseOf(t, at.index), stop = clauseOf(t, Math.max(at.index, at.end - 1)).end;
    // With one customer in the sentence, the opposite decision read anywhere in it is a doubt ("the bank refused the financing,
    // Dupont keeps the order", "Dupont a refusé puis finalement accepté"); with several, the opposite in the same clause.
    const opposite = decisionsIn(t, stage === "accepted" ? "lost" : "accepted").some((x) => (byCustomer.size === 1 && (stage === "accepted" || x.index > at.index)) || (x.index >= start && x.index < stop));
    if (veto || opposite) { ask(name, d, veto || "both"); continue; }
    if (!able(stage).some((r) => sameName(r.customer, name))) { out.push({ domain: "sales", kind: "none", reason: "no_case", stage, customer: name }); continue; }
    out.push(proposal(name, stage, field(stage, "sentence", d.span), at));
  }
  if (out.length) return out;

  // No decision was read. Where the patterns read one for a customer whose offer is open, the two signals disagree and the owner is asked.
  const name = known(reading.customer, everyone) || mentioned(everyone);
  if (name && followed.some((n) => sameName(n, name))) {
    // A decision the patterns read as made, whatever kind the model gave the sentence: one question, never a rule, an answer, a task or a second case.
    const firm = (stage) => decisionsIn(t, stage).some((x) => !heldBack(t, x.index, x.end, stage === "lost"));
    if (firm("accepted") || firm("lost")) return [{ domain: "sales", kind: "ask", customer: name, quote: "", stated: null }];
  }
  const sent = reading.kind === "case_change" && sentAt(reading.offerSent);
  if (sent && name && able("proposal").some((r) => sameName(r.customer, name))) return [proposal(name, "proposal", field("proposal", "sentence", reading.offerSent))];
  // "relancer Martin lundi": a follow-up of a customer whose case is open is a day on that case, whatever kind the model gave the
  // sentence, never a second case, a rule or nothing. A new request said with it ("Martin demande aussi…") is a new case.
  const who = name || reading.customer || "";
  const cue = ourCue(t, f.char), asking = new RegExp(`\\b(?:${SAYS})\\b`).test(t);
  const chased = who && live.find((r) => sameName(r.customer, who))?.customer;
  if (cue && chased && !ASKED.test(t) && reading.kind !== "question") {
    // "Pas besoin de relancer Martin lundi": nothing changes in Martin's case, whatever kind the model gave the words.
    if (NEGATED.test(t.slice(clauseAt(t, cue.index).start, cue.index))) return [{ domain: "sales", kind: "none", reason: "kept", customer: chased }];
    if (!(reading.kind === "new_case" && asking)) {
      // Every other customer named in the follow-up's sentence, before the verb or after it ("relancer Martin lundi, Dupont
      // mardi", "relancer Martin lundi, et Dupont aussi", "Dupont mardi, et relancer Martin lundi"), gets a follow-up of their
      // own, its day asked: the day said in their words, else the days the sentence gives. One the team follows no open case
      // of, or a name it does not know, is said as nothing planned. Nobody named is dropped; all come in the sentence's order.
      const days = daysIn(words, now), from = sentenceStart(t, cue.index), stop = sentenceEnd(t, cue.index);
      const within = (p) => p.index >= from && (stop < 0 || p.index < stop);
      const dated = (start, end) => [...new Set(days.filter((d) => d.index >= start && d.index < end && (stop < 0 || d.index < stop) && !d.issue).map((d) => d.at))].sort((a, b) => a - b);
      const anyDay = dated(from, t.length);
      const chasedAt = placesIn(f, chased).find(within), entries = [{ at: chasedAt?.index ?? cue.index, result: followUp(chased) }];
      const taken = [chasedAt && clauseOf(t, chasedAt.index)].filter(Boolean);
      for (const name of [...new Set([...everyone, ...live.map((r) => r.customer)])].filter((n) => !sameName(n, chased))) {
        const place = placesIn(f, name).find(within);
        if (!place) continue;
        const clause = clauseOf(t, place.index);
        taken.push(clause);
        if (!live.some((r) => sameName(r.customer, name))) { entries.push({ at: place.index, result: { domain: "sales", kind: "none", reason: "no_followup", customer: name } }); continue; }
        const own = dated(clause.start, clause.end);
        entries.push({ at: place.index, result: followUp(name, { ask: "unread", quote: f.span(clause.start, clause.end), choices: own.length ? own : anyDay }) });
      }
      // A name the team does not know, said with a day or "aussi" in a clause of its own ("…, et Durand aussi"): not planned, and said.
      for (const unknown of namesBeside(words, t, from, stop, taken)) entries.push({ at: unknown.index, result: { domain: "sales", kind: "none", reason: "no_followup", customer: unknown.name } });
      return entries.sort((a, b) => a.at - b.at).map((e) => e.result);
    }
  }
  // A case change of a customer the team does not follow, in words with no cue of a customer case ("Devis fournisseur reçu
  // pour Durand"): nothing the model read is held, and the words are no customer case.
  const trade = name || looksLikeCase(words, { clients, customers, corrections });
  if (reading.kind === "new_case" || sent || (reading.kind === "case_change" && reading.offerSent && !name && trade)) return [freshCase()];
  if (reading.kind === "case_change") return trade ? [{ domain: "sales", kind: "none", reason: "no_decision", customer: name || reading.customer || "" }] : null;
  return null;
}
/**
 * The case as it stands once a confirmed update is applied. A missing amount keeps the recorded
 * one. The proof of a decision is the one confirmed now: a reference the case carried before (a
 * quote number, a note) says nothing of what the customer decided.
 */
export const updateInput = (record, fields) => (!fields.stage ? { ...record, nextAt: fields.nextAt ?? record.nextAt ?? null } : {
  ...record, stage: fields.stage, amountCents: fields.stage === "lost" ? record.amountCents ?? null : fields.amountCents ?? record.amountCents ?? null,
  // The tax basis follows the amount: read with a new one, kept with an unchanged one, the form's own label otherwise.
  amountBasis: fields.amountBasis || (fields.stage === "lost" || fields.amountCents == null || fields.amountCents === record.amountCents ? record.amountBasis : undefined),
  evidenceReference: ["accepted", "lost"].includes(fields.stage) ? String(fields.evidenceReference || "").trim() : record.evidenceReference || "", nextAt: ["accepted", "lost"].includes(fields.stage) ? null : fields.nextAt ?? record.nextAt ?? null,
});

/** The proposal's values as the record the repository saves. */
export const caseInput = (fields) => ({
  type: fields.type, stage: fields.stage, title: fields.title, customer: fields.customer, clientId: fields.clientId || null, scope: fields.scope,
  amountCents: fields.amountCents ?? null, amountBasis: fields.amountBasis, nextAt: fields.nextAt ?? null, evidenceReference: fields.evidenceReference || "",
});

// ── What the cases show ──────────────────────────────────────────────────────
export const QUIET_OFFER_DAYS = 14, OPEN_COMPLAINT_DAYS = 7, UNSHARED_DAYS = 3;
/**
 * What the cases show without being asked. Each notice is `{ code, records }`; the records are the
 * evidence. Thresholds are constants of this module, not settings.
 */
export function salesNotices(records, now = Date.now()) {
  const live = records.filter((r) => open(r) && !r.handoff);
  const out = [], add = (code, rows) => rows.length && out.push({ code, records: rows });
  add("followups_due", live.filter((r) => r.nextAt && r.nextAt <= now));
  add("offers_unanswered", live.filter((r) => r.stage === "proposal" && now - lastContact(r) >= QUIET_OFFER_DAYS * DAY && !(r.nextAt > now)));
  add("complaints_open", live.filter((r) => r.type === "complaint" && now - openedAt(r) >= OPEN_COMPLAINT_DAYS * DAY));
  add("accepted_not_shared", records.filter((r) => r.stage === "accepted" && !handedOver(r) && ["opportunity", "renewal"].includes(r.type) && now - stageSince(r) >= UNSHARED_DAYS * DAY));
  const seen = new Map();
  for (const r of live) { const k = `${fold(r.customer)}|${fold(r.title)}`; seen.set(k, [...(seen.get(k) || []), r]); }
  add("duplicate_cases", [...seen.values()].filter((g) => g.length > 1).flat());
  return out;
}
/** Whether one case breaks one standing instruction at `now`. */
export function breaksRule(rule, record, now) {
  // An instruction that speaks of offers above or below an amount leaves the others alone.
  if (!open(record) || record.handoff || !amountCovered(rule.params, record.amountCents)) return false;
  if (rule.rule === "followup_within") return record.stage === "proposal" && now >= delayAfter(rule.params, lastContact(record));
  // A case opened from a technician's finding is not a customer's request: the customer asked nothing, and nothing is owed them yet.
  if (rule.rule === "answer_within") return record.origin?.kind !== "finding" && record.stage === "enquiry" && !(record.messages || []).length && now >= delayAfter(rule.params, openedAt(record));
  // A date of next follow-up is owed while the customer has not decided; an accepted case is carried out, not followed up.
  if (rule.rule === "next_date_within") return !record.nextAt && ["enquiry", "qualified", "proposal"].includes(record.stage);
  return false;
}
/** The follow-up date a rule gives a case that has none: N days after its last change, never in the past. */
export function plannedFollowup(rule, record, now) {
  const base = Math.max(lastContact(record), record.updatedAt || 0) || now;
  return noon(Math.max(delayAfter(rule.params, base), now + DAY));
}

// ── Where the team stands against what it exists for ─────────────────────────
export const OUTCOME_DAYS = 30;
/**
 * A sales team exists to turn requests into accepted work that reaches whoever carries it out, and
 * to settle complaints. This reads that from the cases: what was accepted in the last 30 days and
 * how much of it was handed over, what is still waiting for the customer, and what stands in the
 * way, most costly first. Work counts as delivered when the receiving team has created its work
 * order, not when the owner handed it over. Every figure is a count or a sum of the cases returned with it.
 */
/** Accepted work no team carries out yet: the last step between an accepted offer and its outcome. */
/** A hand-over that still reaches a team, and one whose work order exists and was not cancelled (`companySales.live` reads both where the work went). */
export const handedOver = (r) => !!r.handoff && !r.handoff.gone;
export const takenOn = (r) => handedOver(r) && !!r.handoff.workOrderId && !r.handoff.workOrderGone;
export const toHandOver = (records) => records.filter((r) => r.stage === "accepted" && !handedOver(r) && ["opportunity", "renewal"].includes(r.type));
/** Accepted work handed over that the receiving team has not turned into a work order: handed is not delivered. */
export const notTakenOn = (records) => records.filter((r) => r.stage === "accepted" && handedOver(r) && !takenOn(r));
/** Where an accepted offer stands on its way to whoever carries it out. */
export const handoverState = (r) => (r.stage !== "accepted" ? null : takenOn(r) ? "taken" : handedOver(r) ? "handed" : "to_hand");
export function salesOutcome(records, now = Date.now()) {
  const from = now - OUTCOME_DAYS * DAY, sum = (rows) => rows.reduce((n, r) => n + (Number.isSafeInteger(r.amountCents) ? r.amountCents : 0), 0);
  const deal = (r) => ["opportunity", "renewal"].includes(r.type);
  const won = records.filter((r) => deal(r) && r.stage === "accepted" && stageSince(r) >= from);
  const waiting = records.filter((r) => deal(r) && r.stage === "proposal" && !r.handoff);
  const lost = records.filter((r) => deal(r) && r.stage === "lost" && stageSince(r) >= from);
  const order = ["accepted_not_shared", "complaints_open", "offers_unanswered", "followups_due", "duplicate_cases"];
  // Accepted work that nobody carries out yet is in the way from the first day; the notice of lateness adds nothing to it.
  const toHand = toHandOver(records), waitingTake = notTakenOn(records);
  const complaintsLate = records.filter((r) => r.type === "complaint" && open(r) && now - openedAt(r) >= OPEN_COMPLAINT_DAYS * DAY).length;
  const blockers = [...(toHand.length ? [{ code: "accepted_to_hand_over", count: toHand.length }] : []), ...(waitingTake.length ? [{ code: "handed_not_taken", count: waitingTake.length }] : []),
    ...salesNotices(records, now).filter((n) => n.code !== "accepted_not_shared").sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code)).map((n) => ({ code: n.code, count: n.records.length }))];
  return {
    domain: "sales", days: OUTCOME_DAYS,
    // No case yet: the brief says what to bring first instead of counting nothing.
    first: !records.length,
    won: { count: won.length, cents: sum(won), handed: won.filter(handedOver).length, taken: won.filter(takenOn).length }, waiting: { count: waiting.length, cents: sum(waiting) }, lost: { count: lost.length },
    complaints: { open: records.filter((r) => r.type === "complaint" && open(r)).length, closed: records.filter((r) => r.type === "complaint" && r.stage === "closed" && stageSince(r) >= from).length },
    blockers,
    // Delivered, as the team's entry in docs/TEAM_OUTCOMES.md tests it: every offer accepted in the period holds an amount,
    // the proof of the customer's decision and a hand-over whose receiving team created its work order, and no complaint is open past 7 days.
    delivered: won.length > 0 && won.every((r) => Number.isSafeInteger(r.amountCents) && String(r.evidenceReference || "").trim() && takenOn(r)) && !complaintsLate,
  };
}

// ── The notices of the trade, as fixed wording over the record ───────────────
const pad = (n) => String(n).padStart(2, "0");
const dayText = (ms, fr) => { const d = new Date(ms); return fr ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const euros = (cents, fr) => { const [whole, part] = (cents / 100).toFixed(2).split("."); const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, fr ? " " : ","); return part === "00" ? grouped : `${grouped}${fr ? "," : "."}${part}`; };
/**
 * The text prepared for a customer: a follow-up on an offer, or the acknowledgement of a request
 * or a complaint. It states the subject, the day and the amount as recorded, and nothing else.
 */
export function salesNotice(kind, record, company, locale = "fr") {
  const fr = !String(locale).startsWith("en");
  if (kind === "followup") {
    // "Before tax" is written when the amount was entered as such or the owner's sentence said so; a basis the sentence left unsaid stays unsaid.
    const basis = { ttc: fr ? " toutes taxes comprises" : " including VAT", unsaid: "" }[record.amountBasis] ?? (fr ? " hors taxes" : " excluding VAT");
    const amount = record.amountCents != null ? (fr ? `, d’un montant de ${euros(record.amountCents, true)} €${basis}` : `, for ${euros(record.amountCents, false)} EUR${basis}`) : "";
    return fr
      ? { subject: `Notre proposition : ${record.title}`, text: `Bonjour,\n\nNous revenons vers vous au sujet de notre proposition « ${record.title} » du ${dayText(stageSince(record), true)}${amount}. Avez-vous pu en prendre connaissance ?\n\nCordialement,\n${company}` }
      : { subject: `Our proposal: ${record.title}`, text: `Hello,\n\nWe are coming back to you about our proposal "${record.title}" of ${dayText(stageSince(record), false)}${amount}. Have you had the chance to read it?\n\nRegards,\n${company}` };
  }
  const complaint = record.type === "complaint";
  return fr
    ? { subject: `${complaint ? "Votre réclamation" : "Votre demande"} : ${record.title}`, text: `Bonjour,\n\nNous avons bien reçu ${complaint ? "votre réclamation" : "votre demande"} « ${record.title} » le ${dayText(openedAt(record), true)}. Nous revenons vers vous.\n\nCordialement,\n${company}` }
    : { subject: `Your ${complaint ? "complaint" : "request"}: ${record.title}`, text: `Hello,\n\nWe have received your ${complaint ? "complaint" : "request"} "${record.title}" on ${dayText(openedAt(record), false)}. We will come back to you.\n\nRegards,\n${company}` };
}
