/**
 * Grounding check for drafted text. A draft is only offered as ready when every date, time,
 * amount, reference and name it states is present in the records it was drafted from. The check
 * is fixed code over the text and the facts; it never asks a model whether a draft is right. It
 * errs on the side of refusing: a draft that fails is shown as needing a read.
 *
 * What it cannot see is said plainly: numbers written as words, a name that opens a sentence, and
 * names in scripts without capital letters, unless they belong to the vocabulary passed in.
 */
const strip = (v) => String(v ?? "").normalize("NFKC").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const MONTHS = [
  ["january", "jan", "janvier", "janv", "enero", "января", "январь"],
  ["february", "feb", "fevrier", "fevr", "febrero", "февраля", "февраль"],
  ["march", "mar", "mars", "marzo", "марта", "март"],
  ["april", "apr", "avril", "avr", "abril", "апреля", "апрель"],
  ["may", "mai", "mayo", "мая", "май"],
  ["june", "jun", "juin", "junio", "июня", "июнь"],
  ["july", "jul", "juillet", "juil", "julio", "июля", "июль"],
  ["august", "aug", "aout", "agosto", "августа", "август"],
  ["september", "sep", "sept", "septembre", "septiembre", "setiembre", "сентября", "сентябрь"],
  ["october", "oct", "octobre", "octubre", "октября", "октябрь"],
  ["november", "nov", "novembre", "noviembre", "ноября", "ноябрь"],
  ["december", "dec", "decembre", "diciembre", "декабря", "декабрь"],
];
const MONTH_OF = new Map(MONTHS.flatMap((names, i) => names.map((n) => [n, i + 1])));
const MONTH_RE = [...MONTH_OF.keys()].sort((a, b) => b.length - a.length).join("|");
// Words a letter carries with a capital that name nothing in the records.
const COURTESY = new Set(
  ("madame monsieur mesdames messieurs mme mr mrs ms sir dear senor senora estimado estimada bonjour hello cordialement regards " +
    "monday tuesday wednesday thursday friday saturday sunday i oi bc pdf sms уважаемый уважаемая здравствуйте").split(" "),
);
const TOKEN = /[\p{L}\p{N}]+(?:[-_/.][\p{L}\p{N}]+)*/gu;
// A thousands separator may be a space, a no-break space or a narrow no-break space.
const GAP = ` ${String.fromCharCode(160, 8239)}`;
const NUMBER = new RegExp(`\\d+(?:[${GAP},.]\\d{3})*(?:[.,]\\d+)?`, "g");
const day = (y, m, d) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const year = (y) => (String(y).length <= 2 ? 2000 + Number(y) : Number(y));
const tokens = (text) => strip(text).match(TOKEN) || [];
const isRef = (token) => /\p{N}/u.test(token) && (/\p{L}/u.test(token) || /[-_/]/.test(token)) && token.length >= 3;
// "4h", "30min", "12kg": a figure with its unit, judged as a number.
const withUnit = (token) => /^\d+(?:[.,]\d+)?\p{L}{1,5}$/u.test(token);
const numbers = (text) =>
  (String(text ?? "").normalize("NFKC").match(NUMBER) || []).flatMap((raw) => {
    // "1 250,50", "1,250.50" and "1250.5" are one amount: a last separator before one or two digits is the decimal mark.
    const flat = raw.replace(new RegExp(`[${GAP}]`, "g"), ""), decimal = flat.match(/[.,](\d{1,2})$/);
    const whole = (decimal ? flat.slice(0, decimal.index) : flat).replace(/[.,]/g, "");
    const value = Number(decimal ? `${whole}.${decimal[1]}` : whole);
    return Number.isFinite(value) ? [value] : [];
  });

/**
 * The facts a draft may state, gathered from records by the caller.
 * `dates` are timestamps or `YYYY-MM-DD` days; a timestamp also allows its local time of day.
 * `texts` are the records' own words (titles, references, names): their words and numbers are allowed.
 * `amounts` are the figures the draft may quote. `vocabulary` lists names known to the company;
 * stating one that these records do not carry is a fabrication.
 */
export function groundingFacts({ dates = [], texts = [], amounts = [], vocabulary = [] } = {}) {
  const days = new Set(), times = new Set(), figures = new Set(amounts.map(Number).filter(Number.isFinite));
  for (const value of dates) {
    if (value == null || value === "") continue;
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) { days.add(value); figures.add(Number(value.slice(0, 4))); continue; }
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) continue;
    days.add(day(d.getFullYear(), d.getMonth() + 1, d.getDate()));
    times.add(`${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`);
    figures.add(d.getFullYear());
  }
  const corpus = texts.filter((t) => String(t ?? "").trim()).map(String);
  const words = new Set(corpus.flatMap(tokens));
  // A reference is also allowed piece by piece: "OI-2026-014" lets "2026" and "014" stand.
  for (const token of [...words]) for (const part of token.split(/[-_/.]/)) words.add(part);
  for (const n of corpus.flatMap(numbers)) figures.add(n);
  for (const token of words) if (/^\d+$/.test(token)) figures.add(Number(token));
  const known = ` ${strip(corpus.join(" \n ")).replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  // A date a record states in its own words (a title, a note) may be repeated as written.
  const quoted = strip(corpus.join(" \n ")).replace(/\s+/g, " ");
  return { days, times, tokens: words, figures, known, quoted, vocabulary: [...new Set(vocabulary.map((v) => strip(v).replace(/[^\p{L}\p{N}]+/gu, " ").trim()).filter((v) => v.length >= 3))] };
}

/**
 * Checks one drafted text against its facts. Returns `{ grounded, issues }`, each issue naming
 * what the draft states that the records do not:
 * `{ kind: "date" | "time" | "number" | "reference" | "name" | "empty", value }`.
 */
export function checkGrounding(text, facts) {
  const f = facts?.days ? facts : groundingFacts(facts || {});
  const source = String(text ?? "").normalize("NFKC");
  if (!source.trim()) return { grounded: false, issues: [{ kind: "empty", value: "" }] };
  const issues = [], seen = new Set();
  const flag = (kind, value) => {
    const v = String(value).trim().slice(0, 80), k = `${kind}:${v.toLowerCase()}`;
    if (!seen.has(k)) { seen.add(k); issues.push({ kind, value: v }); }
  };
  const has = (y, m, d) => m >= 1 && m <= 12 && d >= 1 && d <= 31 && (y == null ? [...f.days].some((x) => x.endsWith(day(0, m, d).slice(1))) : f.days.has(day(y, m, d)));
  const inMonth = (y, m) => [...f.days].some((x) => x.startsWith(`${y}-${String(m).padStart(2, "0")}`));
  const hour = (h, half) => (/pm/i.test(half || "") ? (+h % 12) + 12 : /am/i.test(half || "") ? +h % 12 : +h);
  // Each recognised date or time is judged as such, then blanked so its digits are not read again as amounts.
  let rest = source;
  const take = (pattern, check, kind = "date", folded = false) => {
    const base = folded ? strip(rest) : rest;
    // Folding accents keeps positions for composed text; if it ever does not, month names simply go unmatched.
    if (base.length !== rest.length) return;
    let out = rest, m;
    const scan = new RegExp(pattern, "giu");
    while ((m = scan.exec(base))) {
      if (!check(m) && !f.quoted.includes(strip(m[0]).replace(/\s+/g, " "))) flag(kind, rest.slice(m.index, m.index + m[0].length));
      out = out.slice(0, m.index) + " ".repeat(m[0].length) + out.slice(m.index + m[0].length);
    }
    rest = out;
  };
  take("(\\d{4})-(\\d{2})-(\\d{2})", (m) => has(+m[1], +m[2], +m[3]));
  take("(\\d{4})\\s*[年년]\\s*(\\d{1,2})\\s*[月월]\\s*(\\d{1,2})\\s*[日일]", (m) => has(+m[1], +m[2], +m[3]));
  take("(\\d{1,2})\\s*[月월]\\s*(\\d{1,2})\\s*[日일]", (m) => has(null, +m[1], +m[2]));
  // 03/04/2026 reads day first or month first depending on the reader: either must be a recorded day.
  take("(?<![\\p{L}\\p{N}])(\\d{1,2})[/.](\\d{1,2})[/.](\\d{4}|\\d{2})(?![\\p{L}\\p{N}])", (m) => has(year(m[3]), +m[2], +m[1]) || has(year(m[3]), +m[1], +m[2]));
  take(`(?<![\\p{L}\\p{N}])(\\d{1,2})(?:er|st|nd|rd|th|º|°)?\\s+(?:de\\s+)?(${MONTH_RE})(?![\\p{L}])(?:\\.?(?:\\s+de)?,?\\s+(\\d{4})(?![\\p{N}]))?`, (m) => has(m[3] ? +m[3] : null, MONTH_OF.get(m[2]), +m[1]), "date", true);
  take(`(?<![\\p{L}\\p{N}])(${MONTH_RE})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?![\\p{L}\\p{N}:])(?:,?\\s+(\\d{4})(?![\\p{N}]))?`, (m) => has(m[3] ? +m[3] : null, MONTH_OF.get(m[1]), +m[2]), "date", true);
  take(`(?<![\\p{L}\\p{N}])(${MONTH_RE})\\.?\\s+(?:de\\s+)?(\\d{4})(?![\\p{L}\\p{N}])`, (m) => inMonth(+m[2], MONTH_OF.get(m[1])), "date", true);
  take("(?<![\\p{L}\\p{N}/])(\\d{1,2})/(\\d{1,2})(?![\\p{L}\\p{N}/])", (m) => has(null, +m[2], +m[1]) || has(null, +m[1], +m[2]));
  take("(?<![\\p{L}\\p{N}])(\\d{1,2})\\s*(?::|h)\\s*(\\d{2})(?![\\p{N}])(?:\\s*(am|pm)(?![\\p{L}]))?", (m) => f.times.has(`${hour(m[1], m[3])}:${m[2]}`), "time");
  // "à 14 h" is a time of day, "sous 4 h" a duration: a bare hour stands if either is recorded.
  take("(?<![\\p{L}\\p{N}.,])(\\d{1,2})\\s*(am|pm|h)(?![\\p{L}\\p{N}])", (m) => f.times.has(`${hour(m[1], m[2])}:00`) || f.figures.has(+m[1]), "time");

  rest = rest.replace(TOKEN, (found) => {
    const token = strip(found);
    if (!isRef(token) || withUnit(token)) return found;
    if (!f.tokens.has(token) && !token.split(/[-_/.]/).every((part) => f.tokens.has(part))) flag("reference", found);
    return " ".repeat(found.length);
  });
  for (const n of numbers(rest)) if (!f.figures.has(n)) flag("number", n);

  const said = ` ${strip(source).replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  for (const name of f.vocabulary) if (said.includes(` ${name} `) && !f.known.includes(` ${name} `)) flag("name", name);
  // A capitalised word inside a sentence names someone or something: the records must carry it.
  const word = /(^|[.!?:;\n]\s*|[-•*]\s+)?(?<![\p{L}\p{N}])(\p{Lu}[\p{L}'’-]*)/gu;
  let m;
  while ((m = word.exec(source))) {
    const opens = m[1] !== undefined || !source.slice(0, m.index).trim();
    const w = strip(m[2]).replace(/^[ldjnsmtc]['’]/, "").replace(/['’-]+$/, "");
    if (opens || !w || COURTESY.has(w) || MONTH_OF.has(w) || f.tokens.has(w) || f.known.includes(` ${w} `) || w.split(/['’-]/).every((p) => f.tokens.has(p))) continue;
    flag("name", m[2]);
  }
  return { grounded: !issues.length, issues };
}
