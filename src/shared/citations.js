/**
 * The sources of a team's answer, draft or question (TEAM_OUTCOMES standard 6, "Sources on every answer").
 *
 * The model is given numbered items (src/shared/contextSelection.js) and writes [n] after each claim it draws
 * from item n, or [no source]. Code reads the answer back claim by claim: a claim keeps only the numbers the call
 * was given, and a claim with none is marked as having no source, whatever the model wrote. The sources an
 * answer cites are renumbered 1, 2, 3 in the order the answer cites them, each with its date and how it opens;
 * an exception a source holds (records that disagree, another record still saying otherwise) is stated.
 */
import { visibleText } from "./visibleText.js";

const CITE = /\[\s*(\d{1,3}(?:\s*[,;]\s*\d{1,3})*)\s*\]/g;
// "[no source]" as the protocol asks for it, and as a model answering in the owner's language may write it.
const NO_SOURCE = "no sources?|sans source|sin fuente|нет источника|без источника|无来源|無來源|没有来源|出典なし|ソースなし|출처 없음";
const NONE = new RegExp(`\\[\\s*(?:${NO_SOURCE})\\s*\\]`, "gi");
const MARK = new RegExp(`\\s*(?:${CITE.source}|${NONE.source})`, "gi");
const LEAD = new RegExp(`^(?:\\s*\\[\\s*(?:\\d{1,3}(?:\\s*[,;]\\s*\\d{1,3})*|${NO_SOURCE})\\s*\\])+`, "i");

// Review 16, E2. A period after one of these words never ends a sentence, in any of the languages owners write in:
// each introduces what follows it, a capital included. "M. Dupont a signé l'art. 3", "Réf. 2026-114", "Mr. Smith",
// "la Sra. García", "ул. Ленина". Matched without case, the word as written before its last period ("e.g", "т.е").
const INTRODUCES = new Set([
  // French
  "mm", "mme", "mmes", "mlle", "mlles", "me", "dr", "pr", "st", "ste", "art", "réf", "ref", "cf", "env", "tél", "tel", "pp", "av", "bd", "boul", "fg",
  "ex", "vol", "chap", "éd", "coll", "sté", "ets", "n", "no", "nos",
  // English
  "mr", "mrs", "ms", "prof", "vs", "e.g", "i.e", "sr", "approx", "dept", "fig", "est", "mt", "ext",
  // Spanish
  "sra", "srta", "dra", "dña", "núm", "num", "pág", "pag", "avda", "aprox", "tfno", "dpto",
  // Russian
  "ул", "кв", "т.е", "им", "тел", "стр", "см", "рис", "проф", "акад", "пр", "просп", "пер", "наб", "тыс", "млн", "млрд", "г",
]);
// Review 37. A period after one of these ends a sentence when a sentence starts after it, and not otherwise: a month
// ("le 12 déc. Le client confirme", but "Dec. 12"), an hour ("à 9 h. Le client", "9 a.m. The customer"), a unit, the
// end of a list or of a company's name.
const CLOSES = new Set([
  "min", "max", "etc", "cie", "hab", "h", "janv", "févr", "fév", "avr", "juil", "sept", "oct", "nov", "déc",
  "inc", "ltd", "co", "corp", "jr", "ave", "rd", "blvd", "ft", "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "dec", "a.m", "p.m", "am", "pm",
  "ud", "uds", "cía", "ene", "abr", "ago", "set", "dic",
  "гг", "т.д", "т.п", "руб", "коп", "обл", "р-н", "ч", "мин", "сек", "янв", "февр", "фев", "мар", "апр", "авг", "сент", "сен", "окт", "нояб", "ноя", "дек",
]);
// The words a sentence opens with that are never a surname: after "plan B." one of them starts a new sentence, where
// "J. Martin" is a name (review 16, E2).
const OPENERS = new Set(("le la les l un une des du ce cet cette ces il elle ils elles on nous vous je tu son sa ses leur leurs notre nos votre vos mon ma mes en au aux a dans pour par sur avec "
  + "sans si mais et ou donc car puis ensuite cependant toutefois aucun aucune chaque tout tous toute toutes quel quelle c d j n s qu y voici voila merci apres avant depuis pendant lors "
  + "the an this that these those he she it we they you i his her its their our your my in on at for with by from to if but and or so then however no not there here all each every when "
  + "while after before once please el los las una unos unas este esta estos estas ese esa ella ellos ellas nosotros usted ustedes su sus mi mis nuestro con por para sin pero entonces "
  + "luego cuando hay todo todos cada он она оно они мы вы я это этот эта эти в на по с к у о от для за из и но а или если когда так уже не все его ее их наш ваш после до").split(" "));
// Capitalised in English inside a sentence: "9 a.m. Monday" goes on.
const CALENDAR = new Set("monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december".split(" "));
const TERMINAL = /[.!?…]+(?=\s)|[。！？]+/gu;
// What follows a full stop when a sentence starts there: its sources if any, an opening quote, then a capital or a
// letter of a script that has none (Korean, Chinese, Japanese). The first word is kept.
const OPENS = /^\s+(?:\[[^\]\n]{0,40}\]\s*)*["'«“‘(¿¡—–-]*\s*((?:\p{Lu}|\p{Lt}|\p{Lo})[\p{L}\p{M}]*)/u;
const plain = (word) => word.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * Whether a period that ends `before` closes its sentence, given what is written after it (`rest`).
 *
 * Review 37: a number or a single letter no longer keeps the sentence open whatever follows. "…le numéro 42. Le
 * client a payé [1]." was one claim, so the first sentence borrowed the source of the second.
 */
function ends(before, mark, rest) {
  if (!mark.startsWith(".") || mark.length > 1) return true;
  // A list's number or letter is not a sentence: "1. Appeler Dupont", "a) …", "- 2. …".
  if (/^\s*(?:[-*•–—]\s*)?\(?(?:\d{1,3}|\p{L})$/u.test(before)) return false;
  // The word as written, without an opening bracket or quote, nor a French elision ("l'art." is "art.").
  const word = (before.match(/(\S+)$/)?.[1] || "").replace(/^[("«“'‘[]+/u, "").replace(/^\p{L}{1,2}['’](?=\p{L})/u, "");
  const lower = word.toLowerCase(), letter = /^\p{L}$/u.test(word), number = /^\d+$/.test(word);
  // Russian "г." is a town before its name ("г. Москва") and a year after its number ("в 2026 г. Клиент оплатил").
  const year = lower === "г" && /\d\s*$/u.test(before.slice(0, before.length - word.length));
  if (INTRODUCES.has(lower) && !year) return false;
  if (!letter && !number && !CLOSES.has(lower)) return true;
  const next = rest.match(OPENS)?.[1];
  // Nothing but its sources after it: the line ends here.
  if (!next) return !/[\p{L}\p{N}]/u.test(rest.replace(new RegExp(MARK.source, "gi"), ""));
  // A capital letter before a name is its initial ("J. Martin"); before a word no one is named, the sentence's end.
  if (letter && /^\p{Lu}$/u.test(word) && /^(?:\p{Lu}|\p{Lt})/u.test(next)) return OPENERS.has(plain(next));
  if (CLOSES.has(lower) && CALENDAR.has(plain(next))) return false;
  return true;
}

// The sentences of one line, each with what was written after it: its spaces, or nothing after a Chinese or Japanese
// full stop (review 16, E1).
function sentencesOf(line) {
  const out = [];
  let start = 0;
  for (const m of line.matchAll(TERMINAL)) {
    const end = m.index + m[0].length;
    if (!/^[。！？]/u.test(m[0]) && !ends(line.slice(start, m.index), m[0], line.slice(end))) continue;
    const gap = line.slice(end).match(/^\s*/)[0];
    out.push({ raw: line.slice(start, end), after: gap });
    start = end + gap.length;
  }
  if (start < line.length) out.push({ raw: line.slice(start), after: "" });
  return out.flatMap(unsourcedApart);
}

// Review 37. "[no source]" belongs to the claim it ends: "Le devis est de 1200 [no source] et le client a signé [1]."
// is two claims, the first with no source, where the whole sentence passed for one sourced by [1].
const CLOSING = new RegExp(`(?:${NONE.source})(?:\\s*\\[[^\\]\\n]{0,40}\\])*[,;:]?`, "gi");
function unsourcedApart(piece) {
  const out = [];
  let start = 0;
  for (const m of piece.raw.matchAll(CLOSING)) {
    const end = m.index + m[0].length, gap = piece.raw.slice(end).match(/^\s*/)[0];
    // Only before more words: a full stop after the mark is its own claim's.
    if (!/[\p{L}\p{N}]/u.test(piece.raw.slice(end)) || !/[\p{L}\p{N}]/u.test(piece.raw.slice(start, m.index))) continue;
    out.push({ raw: piece.raw.slice(start, end), after: gap });
    start = end + gap.length;
  }
  out.push({ raw: piece.raw.slice(start), after: piece.after });
  return out;
}

/**
 * The claims of a text, each with the numbers written after it, whether it was marked as having no source, and what
 * was written after it (`after`: its spaces or line breaks), so the answer is shown as it was written with its sources
 * in place (review 16, E3). Reasoning a model left in its answer is removed from the whole answer first (E4).
 */
export function claimsOf(text) {
  const claims = [];
  const lines = visibleText(text).split(/(\n+)/);
  const pieces = [];
  for (let i = 0; i < lines.length; i += 2) {
    const sentences = sentencesOf(lines[i]);
    const breaks = lines[i + 1] || "";
    if (sentences.length) sentences.at(-1).after += breaks;
    else if (pieces.length) pieces.at(-1).after += breaks;
    pieces.push(...sentences);
  }
  for (const piece of pieces) {
    let raw = piece.raw;
    // Marks that open a sentence were written after the previous one's full stop: they are its sources.
    const lead = claims.length ? raw.match(LEAD)?.[0] : "";
    if (lead) {
      claims.at(-1).cites.push(...[...lead.matchAll(CITE)].flatMap((m) => m[1].split(/[,;]/).map(Number)));
      claims.at(-1).marked ||= new RegExp(NONE.source, "i").test(lead);
      raw = raw.slice(lead.length);
    }
    const cites = [...raw.matchAll(CITE)].flatMap((m) => m[1].split(/[,;]/).map(Number));
    const marked = new RegExp(NONE.source, "i").test(raw);
    // A mark goes with the space before it; the claim's own words and spacing stay as written (a French "?" keeps
    // its space, a list keeps its "- ").
    const said = raw.replace(MARK, "").replace(/^\s+/, "").replace(/\s+$/, "");
    if (!/[\p{L}\p{N}]/u.test(said)) {
      if (claims.length) { claims.at(-1).cites.push(...cites); claims.at(-1).marked ||= marked; claims.at(-1).after = piece.after; }
      continue;
    }
    claims.push({ text: said, cites, marked, after: piece.after });
  }
  return claims;
}

/** The sources a call was given, by their number. */
const given = (sent) => new Map((sent?.items || []).filter((i) => Number.isSafeInteger(i.n)).map((i) => [i.n, i]));

function numbered(order, byN) {
  const shown = new Map(order.map((n, i) => [n, i + 1]));
  const sources = order.map((n) => ({ ...byN.get(n), shown: shown.get(n) }));
  const exceptions = sources.filter((s) => s.exception).map((s) => ({ shown: s.shown, subject: s.subject, fact: s.fact, ...s.exception }));
  return { shown, sources, exceptions };
}

/**
 * An answer or a question, read claim by claim: { claims: [{ text, sources: [shown], unsourced }], sources,
 * exceptions }. Every claim has at least one source or `unsourced: true`.
 */
export function citeAnswer(text, sent) {
  const byN = given(sent);
  const read = claimsOf(text).map((c) => ({ text: c.text, after: c.after, cites: [...new Set(c.cites)].filter((n) => byN.has(n)) }));
  const order = [...new Set(read.flatMap((c) => c.cites))];
  const { shown, sources, exceptions } = numbered(order, byN);
  return { claims: read.map((c) => ({ text: c.text, after: c.after, sources: c.cites.map((n) => shown.get(n)), unsourced: !c.cites.length })), sources, exceptions };
}

/** A draft or an action: the sources its values come from, as its step recorded them; none is said as such. */
export function citeAction(numbers, sent) {
  const byN = given(sent);
  const order = [...new Set((numbers || []).map(Number))].filter((n) => byN.has(n));
  const { sources, exceptions } = numbered(order, byN);
  return { sources, exceptions, unsourced: !sources.length };
}
