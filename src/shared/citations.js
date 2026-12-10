/**
 * The sources of a team's answer, draft or question (TEAM_OUTCOMES standard 6, "Sources on every answer").
 *
 * The model is given numbered items (src/shared/contextSelection.js) and writes [n] after each claim it draws
 * from item n, or [no source]. Code reads the answer back claim by claim: a claim keeps only the numbers the call
 * was given, and a claim with none is marked as having no source, whatever the model wrote. The sources an
 * answer cites are renumbered 1, 2, 3 in the order the answer cites them, each with its date and how it opens;
 * an exception a source holds (records that disagree, another record still saying otherwise) is stated.
 */
const CITE = /\[\s*(\d{1,3}(?:\s*[,;]\s*\d{1,3})*)\s*\]/g;
const NONE = /\[\s*(?:no sources?|sans source|sin fuente)\s*\]/gi;
const MARK = new RegExp(`\\s*(?:${CITE.source}|${NONE.source})`, "gi");
const LEAD = /^(?:\s*\[\s*(?:\d{1,3}(?:\s*[,;]\s*\d{1,3})*|no sources?|sans source|sin fuente)\s*\])+/i;
// A claim ends with its sentence; the marks written after the full stop still belong to it.
const SENTENCE = /(?<=[.!?…。！？])\s+/u;

/** The claims of a text, each with the numbers written after it and whether it was marked as having no source. */
export function claimsOf(text) {
  const claims = [];
  for (let raw of String(text ?? "").split(/\n+/).flatMap((line) => line.split(SENTENCE))) {
    // Marks that open a sentence were written after the previous one's full stop: they are its sources.
    const lead = claims.length ? raw.match(LEAD)?.[0] : "";
    if (lead) {
      claims.at(-1).cites.push(...[...lead.matchAll(CITE)].flatMap((m) => m[1].split(/[,;]/).map(Number)));
      claims.at(-1).marked ||= new RegExp(NONE.source, "i").test(lead);
      raw = raw.slice(lead.length);
    }
    const cites = [...raw.matchAll(CITE)].flatMap((m) => m[1].split(/[,;]/).map(Number));
    const marked = new RegExp(NONE.source, "i").test(raw);
    // A mark goes with the space before it; the claim's own spacing stays (a French "?" keeps its space).
    const said = raw.replace(MARK, "").replace(/\s{2,}/g, " ").trim();
    if (!/[\p{L}\p{N}]/u.test(said)) {
      if (claims.length) { claims.at(-1).cites.push(...cites); claims.at(-1).marked ||= marked; }
      continue;
    }
    claims.push({ text: said, cites, marked });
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
  const read = claimsOf(text).map((c) => ({ text: c.text, cites: [...new Set(c.cites)].filter((n) => byN.has(n)) }));
  const order = [...new Set(read.flatMap((c) => c.cites))];
  const { shown, sources, exceptions } = numbered(order, byN);
  return { claims: read.map((c) => ({ text: c.text, sources: c.cites.map((n) => shown.get(n)), unsourced: !c.cites.length })), sources, exceptions };
}

/** A draft or an action: the sources its values come from, as its step recorded them; none is said as such. */
export function citeAction(numbers, sent) {
  const byN = given(sent);
  const order = [...new Set((numbers || []).map(Number))].filter((n) => byN.has(n));
  const { sources, exceptions } = numbered(order, byN);
  return { sources, exceptions, unsourced: !sources.length };
}
