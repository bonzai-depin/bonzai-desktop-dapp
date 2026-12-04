/**
 * Search in the technical documents the owner imported (manuals, diagrams, procedures). It is
 * fixed code: words are matched against the text of each page, passages are ranked, and every
 * result names its document and its page. Nothing is written by a model, so nothing can be
 * invented: a question the documents do not answer returns nothing.
 *
 * What it cannot do is said plainly: it matches words, not meaning. A question in French does
 * not find a passage written in English, and a page with no text layer (a scan) is not indexed.
 */
export const MANUAL_KINDS = Object.freeze(["manual", "diagram", "procedure"]);
export const MANUAL_LIMITS = Object.freeze({ pages: 800, pageChars: 20000, totalChars: 8000000, title: 200, models: 20, question: 300 });

const fold = (v) => String(v ?? "").normalize("NFKC").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const STOP = new Set(("le la les un une des de du au aux et ou en dans sur pour par que qui quoi est sont ce cette ces il elle on se sa son ses ne pas plus avec sans comment quel quelle quels quelles faire " +
  "the an of to in on for and or is are what how do does when which with without this that it").split(" "));
const CJK = /[぀-ヿ㐀-鿿가-힯]/;

/** The words a text is matched by: folded, without filler words; codes like "E-04" also as "e04". */
export function terms(text) {
  const out = [];
  for (const m of fold(text).matchAll(/[\p{L}\p{N}]+(?:[-./][\p{L}\p{N}]+)*/gu)) {
    const parts = m[0].split(/[-./]/);
    if (parts.length > 1 && /\d/.test(m[0]) && m[0].length <= 24) out.push(parts.join(""));
    for (const p of parts) {
      if (CJK.test(p)) { for (let i = 0; i < p.length - 1; i++) out.push(p.slice(i, i + 2)); if (p.length === 1) out.push(p); continue; }
      if (STOP.has(p) || (p.length < 2 && !/\d/.test(p))) continue;
      out.push(p.length > 4 && p.endsWith("s") ? p.slice(0, -1) : p);
    }
  }
  return out;
}

/** The reference of a model as it is compared: letters and digits only. "RXS-35 L" is "rxs35l". */
export const modelKey = (v) => fold(v).replace(/[^\p{L}\p{N}*]/gu, "");
/** The models a document covers, as typed: separated by commas, semicolons or new lines. A trailing * covers a series. */
export function modelList(input) {
  const list = (Array.isArray(input) ? input : String(input ?? "").split(/[,;\n]/)).map((v) => String(v ?? "").normalize("NFKC").replace(/\s+/g, " ").trim().slice(0, 80)).filter((v) => modelKey(v).replace(/\*/g, "").length >= 2);
  return [...new Map(list.map((v) => [modelKey(v), v])).values()].slice(0, MANUAL_LIMITS.models);
}
/** Whether a document that covers `models` is about a machine of this model reference. */
export function coversModel(models, modelReference) {
  const key = modelKey(modelReference).replace(/\*/g, "");
  return !!key && (models || []).some((m) => { const k = modelKey(m); return k.endsWith("*") ? key.startsWith(k.slice(0, -1)) && k.length > 2 : k === key; });
}

/** A page cut into passages of a few sentences, so a result shows the lines that answer and not a whole page. */
export function passages(text, size = 700) {
  const out = [];
  let current = "";
  const push = () => { if (current.trim()) out.push(current.trim()); current = ""; };
  for (const block of String(text ?? "").replace(/\r\n?/g, "\n").split(/\n\s*\n|(?<=[.!?。])\s+(?=\p{Lu})/u)) {
    const piece = block.replace(/[ \t]+/g, " ").trim();
    if (!piece) continue;
    if (current && current.length + piece.length + 1 > size) push();
    if (piece.length > size) { push(); for (let i = 0; i < piece.length; i += size) out.push(piece.slice(i, i + size)); continue; }
    current = current ? `${current}\n${piece}` : piece;
  }
  push();
  return out;
}

/**
 * Ranks the passages of the given pages against a question.
 * @param pages `[{ manualId, page, text }]`
 * @returns `[{ manualId, page, excerpt, matched, score }]`, best first, at most `limit`, at most two per page
 */
export function searchPages(question, pages, { limit = 5 } = {}) {
  const asked = [...new Set(terms(String(question ?? "").slice(0, MANUAL_LIMITS.question)))];
  if (!asked.length) return [];
  const docs = [];
  for (const p of pages) for (const text of passages(p.text)) { const t = terms(text); if (t.length) docs.push({ manualId: p.manualId, page: p.page, text, t }); }
  if (!docs.length) return [];
  const mean = docs.reduce((n, d) => n + d.t.length, 0) / docs.length, df = new Map();
  for (const d of docs) { d.count = new Map(); for (const w of d.t) d.count.set(w, (d.count.get(w) || 0) + 1); for (const w of d.count.keys()) df.set(w, (df.get(w) || 0) + 1); }
  // A passage must carry at least two of the words asked (or the only one): one common word is not an answer.
  const need = Math.min(2, asked.length), k1 = 1.2, b = 0.75;
  const scored = docs.flatMap((d) => {
    const matched = asked.filter((w) => d.count.has(w));
    if (matched.length < need) return [];
    const score = matched.reduce((s, w) => { const f = d.count.get(w), idf = Math.log(1 + (docs.length - df.get(w) + 0.5) / (df.get(w) + 0.5)); return s + idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.t.length) / mean))); }, 0);
    return [{ manualId: d.manualId, page: d.page, excerpt: d.text.length > 500 ? `${d.text.slice(0, 500).trimEnd()}…` : d.text, matched, score: matched.length * 100 + score }];
  }).sort((x, y) => y.score - x.score || x.page - y.page);
  const perPage = new Map(), out = [];
  for (const r of scored) {
    const key = `${r.manualId}:${r.page}`, n = perPage.get(key) || 0;
    if (n >= 2) continue;
    perPage.set(key, n + 1);
    out.push(r);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * One list from two searches of the same documents: passages found by their words and passages
 * found by their meaning. A passage both found comes first; `by` says how each was found.
 */
export function mergeResults(byWords, byMeaning, limit = 5) {
  const key = (r) => `${r.manualId}|${r.page}|${String(r.excerpt).slice(0, 80)}`, seen = new Map();
  const add = (list, how) => list.forEach((r, rank) => {
    const k = key(r), had = seen.get(k);
    if (had) { had.score += 1 / (10 + rank); had.by = "both"; if (r.matched?.length) had.matched = r.matched; }
    else seen.set(k, { ...r, by: how, score: 1 / (10 + rank) });
  });
  add(byWords, "words"); add(byMeaning, "meaning");
  return [...seen.values()].sort((a, b) => b.score - a.score).slice(0, limit).map(({ score, distance, ...r }) => r);
}
