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
const NONE = /\[\s*(?:no sources?|sans source|sin fuente)\s*\]/gi;
const MARK = new RegExp(`\\s*(?:${CITE.source}|${NONE.source})`, "gi");
const LEAD = /^(?:\s*\[\s*(?:\d{1,3}(?:\s*[,;]\s*\d{1,3})*|no sources?|sans source|sin fuente)\s*\])+/i;

// Review 16, E2. A period after one of these words does not end a sentence, in any of the languages owners write in:
// "M. Dupont a signé l'art. 3", "Réf. 2026-114", "Mr. Smith, Dec. 12", "la Sra. García", "ул. Ленина". Matched without
// case, the word as written before its last period ("e.g", "т.е").
const ABBREVIATIONS = new Set([
  // French
  "mm", "mme", "mmes", "mlle", "mlles", "me", "dr", "pr", "st", "ste", "art", "réf", "ref", "cf", "env", "tél", "tel", "pp", "av", "bd", "boul", "fg", "min", "max",
  "etc", "ex", "vol", "chap", "éd", "coll", "cie", "sté", "ets", "hab", "n", "no", "nos", "janv", "févr", "fév", "avr", "juil", "sept", "oct", "nov", "déc",
  // English
  "mr", "mrs", "ms", "prof", "vs", "e.g", "i.e", "inc", "ltd", "co", "corp", "jr", "sr", "approx", "dept", "fig", "est", "ave", "rd", "blvd", "mt", "ft", "ref",
  "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "dec", "tel", "ext", "a.m", "p.m",
  // Spanish
  "sra", "srta", "dra", "dña", "ud", "uds", "núm", "num", "pág", "pag", "avda", "cía", "aprox", "tfno", "dpto", "ene", "abr", "ago", "dic",
  // Russian
  "гг", "ул", "кв", "т.е", "т.д", "т.п", "им", "руб", "коп", "тел", "стр", "см", "рис", "проф", "акад", "пр", "просп", "пер", "наб", "обл", "р-н",
]);
const TERMINAL = /[.!?…]+(?=\s)|[。！？]+/gu;

// Whether a period that ends `before` closes its sentence: not after a single letter, a number or an abbreviation.
function ends(before, mark) {
  if (!mark.startsWith(".") || mark.length > 1) return true;
  // The word as written, without an opening bracket or quote, nor a French elision ("l'art." is "art.").
  const word = (before.match(/(\S+)$/)?.[1] || "").replace(/^[("«“'‘[]+/u, "").replace(/^\p{L}{1,2}['’](?=\p{L})/u, "");
  if (/^\p{L}$/u.test(word) || /^\d+$/.test(word)) return false;
  return !ABBREVIATIONS.has(word.toLowerCase());
}

// The sentences of one line, each with what was written after it: its spaces, or nothing after a Chinese or Japanese
// full stop (review 16, E1).
function sentencesOf(line) {
  const out = [];
  let start = 0;
  for (const m of line.matchAll(TERMINAL)) {
    const end = m.index + m[0].length;
    if (!/^[。！？]/u.test(m[0]) && !ends(line.slice(start, m.index), m[0])) continue;
    const gap = line.slice(end).match(/^\s*/)[0];
    out.push({ raw: line.slice(start, end), after: gap });
    start = end + gap.length;
  }
  if (start < line.length) out.push({ raw: line.slice(start), after: "" });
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
