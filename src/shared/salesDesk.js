/**
 * The sales team's fixed rules: reading a sentence into a customer case, noticing what the cases
 * show, checking them against standing instructions, and wording the two notices of the trade.
 * Everything here is deterministic. A value read from a sentence carries the words it was read
 * from, so the owner sees where it came from before confirming it.
 */
const DAY = 86400000;
const fold = (v) => String(v ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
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
const FOLLOW_CUE = /\b(?:relanc|rappel|recontact|suivi|revoir|follow.?up|call back|chas(?:e|ing)\b|remind)/;
const WEEKDAYS = [["dimanche", "sunday"], ["lundi", "monday"], ["mardi", "tuesday"], ["mercredi", "wednesday"], ["jeudi", "thursday"], ["vendredi", "friday"], ["samedi", "saturday"]];
const MONTHS = [["janvier", "january", "jan"], ["fevrier", "february", "feb", "fev"], ["mars", "march", "mar"], ["avril", "april", "apr", "avr"], ["mai", "may"], ["juin", "june", "jun"], ["juillet", "july", "jul", "juil"], ["aout", "august", "aug"], ["septembre", "september", "sep", "sept"], ["octobre", "october", "oct"], ["novembre", "november", "nov"], ["decembre", "december", "dec"]];
const MONTH_RE = MONTHS.flat().sort((x, y) => y.length - x.length).join("|");
const monthOf = (w) => MONTHS.findIndex((names) => names.includes(w));
/** Noon of the calendar day `days` after `now`: counted in days of the calendar, so a clock change never shifts it. */
const dayFrom = (now, days) => { const d = new Date(now); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, 12).getTime(); };
const noon = (ms) => dayFrom(ms, 0);
/**
 * Every day the sentence names, after `now`, each as `{ at, quote, index, ambiguous }`: tomorrow, a
 * weekday, "in N days", a written date ("le 15 janvier", "March 3"), or a numeric one read day
 * first ("04/12"). A figure that is a measure or an expression ("8.5 kW", "24/7") is not a date.
 */
function daysIn(text, now) {
  // Expressions that look like a date and are not one are blanked, keeping every position.
  const t = fold(text).replace(/\b(?:24\s*h?\s*\/\s*24|7\s*j?\s*\/\s*7|24\s*\/\s*7)\b/g, (m) => " ".repeat(m.length)), out = [], today = dayFrom(now, 0) - 12 * 3600000;
  const add = (m, at, extra = {}) => out.push({ at, quote: m[0], index: m.index, ...extra });
  // A date with no year is the next such day: one already past this year is next year's. When that
  // lands more than half a year away, the day was most likely just passed: no date is read and the owner is asked.
  const dated = (m, day, month, year) => {
    let d = new Date(year ?? new Date(now).getFullYear(), month, day, 12);
    if (year == null && d.getTime() < today) { d = new Date(d.getFullYear() + 1, month, day, 12); if (d.getTime() - today > 183 * 86400000) return null; }
    if (d.getMonth() === month && d.getDate() === day) return d.getTime();
    return null;
  };
  for (const m of t.matchAll(/apres[- ]demain|day after tomorrow/g)) add(m, dayFrom(now, 2));
  for (const m of t.matchAll(/\b(demain|tomorrow)\b/g)) if (!out.some((o) => m.index >= o.index && m.index < o.index + o.quote.length)) add(m, dayFrom(now, 1));
  for (const m of t.matchAll(/\b(?:dans|in|sous|within)\s+(\d{1,3})\s*(jours?|days?|semaines?|weeks?)\b/g)) add(m, dayFrom(now, Number(m[1]) * (/^(s|w)/.test(m[2]) ? 7 : 1)));
  for (const m of t.matchAll(new RegExp(`\\b(\\d{1,2})(?:er|st|nd|rd|th)?\\s+(?:de\\s+|of\\s+)?(${MONTH_RE})\\b(?:\\s+(\\d{4}))?`, "g"))) { const at = dated(m, Number(m[1]), monthOf(m[2]), m[3] ? Number(m[3]) : null); if (at) add(m, at); }
  for (const m of t.matchAll(new RegExp(`\\b(${MONTH_RE})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4}))?`, "g"))) { const at = dated(m, Number(m[2]), monthOf(m[1]), m[3] ? Number(m[3]) : null); if (at && !out.some((o) => m.index < o.index + o.quote.length && o.index < m.index + m[0].length)) add(m, at); }
  // Numeric: "04/12", "04/12/2026", "04.12.2026". A dot without a year is a decimal ("8.5"), and a number followed by a unit is a measure.
  for (const m of t.matchAll(/(?<![\d.,/])(\d{1,2})(?:\/(\d{1,2})(?:\/(\d{4}|\d{2}))?|\.(\d{1,2})\.(\d{4}|\d{2}))(?![\d/]|[.,]\d|\s*(?:kw|kg|k€|m2|m3|mm|cm|km|h\b|%|€|eur|euros?|v\b|a\b|w\b|l\b))/g)) {
    const day = Number(m[1]), month = Number(m[2] ?? m[4]), y = m[3] ?? m[5], year = y ? (y.length === 2 ? 2000 + Number(y) : Number(y)) : null;
    const at = dated(m, day, month - 1, year);
    // Both numbers could be a month: the reading (day first) is said beside the date.
    if (at) add(m, at, { ambiguous: day <= 12 && month <= 12 && day !== month });
  }
  for (let i = 0; i < 7; i++)
    for (const w of WEEKDAYS[i]) for (const m of t.matchAll(new RegExp(`\\b${w}\\b`, "g"))) add(m, dayFrom(now, (i - new Date(now).getDay() + 7) % 7 || 7));
  return out.sort((x, y) => x.index - y.index);
}
/**
 * The day the sentence gives for the follow-up: the one said with the follow-up verb. A day said of
 * something else ("devis envoyé lundi, relancer vendredi") is not it, and "ne pas rappeler" gives none.
 */
function followUpDay(text, now) {
  const t = fold(text), cue = t.match(FOLLOW_CUE);
  if (!cue) return null;
  const { start, end } = clauseAt(t, cue.index);
  if (NEGATED.test(t.slice(start, cue.index))) return null;
  const days = daysIn(text, now), f = folded(text);
  const pick = days.find((d) => d.index >= cue.index && d.index < end) || [...days].reverse().find((d) => d.index >= start && d.index < cue.index) || (days.length === 1 && days[0].index > cue.index ? days[0] : null);
  return pick ? { at: pick.at, quote: f.span(pick.index, pick.index + pick.quote.length), ambiguous: !!pick.ambiguous } : null;
}
/** An amount written with its currency: "12 000 €", "1 250,50 EUR", "12k€", "12'000 €". Cents, or null. A negative figure is not an offer's amount. */
function amountIn(text) {
  const m = String(text).normalize("NFKC").match(/(?<![\d.,'’\-−–])(\d{1,3}(?:[   .,'’]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(k)?\s*(€|eur\b|euros?\b)/i);
  if (!m) return null;
  const flat = m[1].replace(/[   '’]/g, ""), decimal = flat.match(/[.,](\d{1,2})$/);
  const whole = (decimal ? flat.slice(0, decimal.index) : flat).replace(/[.,]/g, "");
  const value = Number(decimal ? `${whole}.${decimal[1]}` : whole) * (m[2] ? 1000 : 1);
  return Number.isFinite(value) ? { cents: Math.round(value * 100), quote: m[0].trim() } : null;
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
/** Whether a sentence speaks of a customer case at all: a cue of the trade, an amount, or a known customer. */
export function looksLikeCase(text, { clients = [], customers = [], corrections = [] } = {}) {
  const t = fold(text);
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
  const money = feedback ? null : amountIn(words);
  fields.amountCents = money ? field(money.cents, "sentence", money.quote) : field(null, "missing");
  const sent = !feedback && t.match(/(devis|offre|proposition|quote|proposal|offer)\s+(deja\s+)?(envoye|transmis|remis|sent|submitted)e?s?/);
  fields.stage = sent && money ? field("proposal", "sentence", said_(sent)) : field("enquiry", "rule");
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
  const follow = followUpDay(words, now);
  fields.nextAt = follow ? { ...field(follow.at, "sentence", follow.quote), ...(follow.ambiguous ? { source: { kind: "sentence", quote: follow.quote, note: "day_first" } } : {}) } : field(null, "missing");
  // The subject is the first sentence: a period after an abbreviation or inside a figure ("M. Dupont", "8.5 kW") does not end it.
  const head = words.split(/[;!?\n]|,\s|(?<!\b(?:M|Mme|Mlle|Mr|Mrs|Ms|Dr|Me|St|Ste|Ets|etc))\.(?=\s|$)/u)[0].trim();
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
  return { t, span: (start, end) => src.slice(at[start], at[end]).trim() };
}
/** The stretch of the sentence a word belongs to: between two marks of punctuation or a "but". */
function clauseAt(t, index) {
  const cut = /[,;:.!?()\n]|\s(?:mais|but|however|pourtant|cependant|puis|then)\s/g;
  let start = 0, end = t.length, m;
  while ((m = cut.exec(t))) { if (m.index + m[0].length <= index) start = m.index + m[0].length; else if (m.index >= index) { end = m.index; break; } }
  return { start, end };
}
const sentenceStart = (t, index) => Math.max(t.lastIndexOf(".", index - 1), t.lastIndexOf("!", index - 1), t.lastIndexOf("?", index - 1), t.lastIndexOf("\n", index - 1)) + 1;
const NEGATED = /(?:\b(?:ne|not|never|no|sans|without|pas|jamais|aucune?|ni|neither|nor|non|cannot)\b|\bn'|n't\b)/;
const UNSURE = /\b(?:peut-etre|maybe|perhaps|probablement|probably|devrai(?:t|ent)|pourrai(?:t|ent)|should|might|may|would|could|va|vont|will|doit|doivent|must|espere|esperons|hopes?|hoping|attend|attends|attendons|attendre|waiting|awaiting|en attente|veut|veulent|souhaite|souhaitent|compte|comptent|pense|pensent|wants|plans|intends|going to|about to|sur le point|pret a|prete a|ready to|faut|faudrait|pour que|afin que|avant que|before|until|jusqu'a|quand|lorsque|when|des que|once)\b/;
const SUPPOSED = /(?:\b(?:si|if|whether|unless|sauf si|a condition|au cas ou|in case)\b|\bs'ils?\b|\bs'elles?\b)/;
const AUX = "(?:\\b(?:a|ont|as|has|have|had|est|sont|is|was)\\s+(?:(?:bien|enfin|finalement|deja|donc|just|now|finally|already)\\s+)?)?";
const DECIDED = {
  accepted: new RegExp(`${AUX}\\b(?:accept(?:e|ee|es|ees|ent|ed|s)|sign(?:e|ee|es|ees|ent|ed|s)|valid(?:e|ee|es|ees|ent)|approved?s?|donne(?:nt)? (?:son|leur) accord|(?:goes|went|going) ahead|commande (?:confirmee|ferme|passee|recue|signee)|order (?:confirmed|placed|received)|(?:bon de commande|purchase order) (?:recu|signe|received|signed)|(?:recu|received|got) (?:(?:le|un|the|a|their|son|leur) )?(?:bon de commande|purchase order))\\b`, "g"),
  lost: new RegExp(`${AUX}\\b(?:refus(?:e|ee|es|ees|ent|ed|es)|declin(?:e|ee|es|ees|ent|ed|es)|rejet(?:e|ee|es|ees|ent)|rejected|rejects|turn(?:ed|s) (?:it |us |the \\w+ |our \\w+ )?down|abandonn(?:e|ee|es|ent)|perdue?s?|lost|(?:went|goes|going) with (?:another|a competitor|someone else)|(?:a |ont )?choisi (?:un autre|une autre|la concurrence|un concurrent|quelqu'un d'autre)|chose (?:another|a competitor|someone else)|annul(?:e|ee|ent) (?:le|la|sa|son|leur) (?:commande|projet|demande)|cancell?ed (?:the|their|his|her) (?:order|project|request)|signe (?:chez|avec) (?:un concurrent|la concurrence|un autre|quelqu'un d'autre)|signed with (?:a competitor|another|someone else)|accepte (?:un autre|une autre) (?:devis|offre|proposition)|accepted another (?:quote|offer|proposal)|(?:s'est|se sont) retractee?s?|backed out|pulled out|changed (?:his|her|their) mind)\\b`, "g"),
};
// Refusals French and English say with a negation: read before the negation guard, which would discard them.
const DECLINED = /\b(?:ne donne(?:nt)? pas suite|n'(?:a|ont) pas donne suite|ne (?:souhaite|veut|veulent|souhaitent) (?:pas|plus) (?:donner suite|poursuivre|continuer)|n'(?:est|sont) (?:pas|plus) interessee?s?|(?:not|no longer) interested|(?:not|isn't|aren't|won't be) going ahead|won't go ahead|will not go ahead|sans suite|ne signer(?:a|ont) pas|ne v(?:a|ont) pas signer|won't sign|will not sign|(?:a|ont) dit non|said no)\b/g;
// What a customer accepts or refuses when it is not the offer itself.
const OTHER_OBJECT = /\b(?:rendez-vous|rdv|visite|reunion|entretien|meeting|visit|demo|demonstration|invitation|delai|report|echantillon|sample|appointment)\b/;
const THE_OFFER = /\b(?:devis|offre|proposition|prix|tarif|contrat|commande|bon pour accord|quote|offer|proposal|price|contract|order|estimate|deal|renouvellement|renewal)\b/;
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
    if (t[m.index + t.slice(m.index).search(/[.!?\n]|$/)] === "?") continue; // a question states nothing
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
const hasDecisionWord = (t) => /\b(?:accept|acept|sign|valid|approuv|approv|refus|declin|rejet|reject|turn\w* down|bon de commande|purchase order|commande|order\b|accord|agree|d'accord|oui\b|yes\b|non\b|\bno\b|ok\b|gagn|won\b|perdu|lost\b|annul|cancel|retract|backed out|concurren|competitor|confirm)/.test(t);

// What the words around a proof say when it is not in hand: cancelled, awaited, promised, to follow, absent.
const NO_PROOF = /(?:\b(?:annule\w*|cancell?ed|attendu\w*|attend\w*|await\w*|wait\w*|en attente|pending|pas|sans|without|no|not|aucune?|manque\w*|missing|a venir|to come|promis\w*|promised|sera|will|suivra|suivront|a suivre|to follow|expected|doit|doivent|must|a confirmer|to be confirmed|to confirm|rien|nothing)\b|\bn'|n't\b)/;
// The states an offer can be in for each change a sentence may propose.
const MOVES = { proposal: ["enquiry", "qualified"], accepted: ["enquiry", "qualified", "proposal"], lost: ["enquiry", "qualified", "proposal"] };
// ── A sentence read by the model, held to the sentence by code ───────────────
// Words that keep a decision from being read as made, beyond the guards above. They decide nothing: each only turns a proposal into a question.
const HEDGED = /\b(?:rien|nothing|nobody|personne|no one|presque|almost|nearly|hasnt|havent|didnt|doesnt|wont|isnt|demain|tomorrow|aurai(?:t|ent)|crois|croit|croyons|think|thinks|believe|believes|parait|semble|apparently|seems|supposedly|verifier|verifie|verifiez|check|sous reserve|subject to|in principle|en principe|provided|pourvu|as soon as|une fois|faire signer|en interne|internally)\b|\bpour qu'|\bdes qu'|^\s*get\b/;
// The sentence asks: "Est-ce que Dupont a signé", "Has Dupont signed", "Dupont a-t-il accepté".
const ASKED = /^\s*(?:est-ce qu\w*|est ce qu\w*|has|have|had|did|does|do|is|are|was|were)\b|-t-(?:il|elle|on|ils|elles)\b|\?/;
// Someone other than the customer acts: "J'ai validé le devis", "we approved". What we received or won is the customer's doing.
const FIRST_PERSON = /(?:\b(?:je|nous|on|i|we)\b|\bj')/;
const OURS = /\b(?:won|gagne|gagnee?s?|remporte|recu|recue?s?|received|got)\b/;
// A complaint, thanks or a request states what a customer asks for or thinks, whatever words it uses ("il a perdu la télécommande").
const REQUESTS = /\b(?:reclamation|plainte|se plaint|complain\w*|mecontent\w*|remerci\w*|thanks?|demande (?:un|une|le|la|des|du)\b|asks? for|wants? an?\b|needs? an?\b|would like)/;
// What follows the verb is its object: a decision about "nos excuses", "the NDA", "le créneau" is not one about the offer.
const OBJECT = /^\s*(?:(?:nos|notre|le|la|les|un|une|des|du|the|a|an|my|our|mon|ma|mes|son|sa|ses|leur|leurs|their|his|her|its|this|that|ce|cet|cette|ces)\s+|l')\p{L}/u;
const DEPOSIT = /\b(?:acompte|arrhes|avance|deposit|down payment|part payment|versement)\b/;
const escape = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The folded sentence with every given name blanked, so that "Pas-de-Calais Habitat", "Non Stop Services" or "Lost & Found" never read as a guard word. */
function withoutNames(f, names) {
  let t = f.t;
  for (const name of [...new Set(names.filter(Boolean))].sort((a, b) => b.length - a.length)) {
    const n = folded(name).t.trim();
    if (n.length >= 2) t = t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(n)}(?![\\p{L}\\p{N}])`, "gu"), (m) => "_".repeat(m.length));
  }
  return t;
}
/** As `clauseAt`, and also cut at "et" and "and": "n'a pas hésité et a signé" denies nothing of the signature. */
function clauseOf(t, index) {
  const cut = /[,;:.!?()\n]|\s(?:mais|but|however|pourtant|cependant|puis|then|et|and)\s/g;
  let start = 0, end = t.length, m;
  while ((m = cut.exec(t))) { if (m.index + m[0].length <= index) start = m.index + m[0].length; else if (m.index >= index) { end = m.index; break; } }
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
  const said = refusal && [...t.matchAll(DECLINED)].some((m) => m.index < stop && m.index + m[0].length > start);
  if (!said && (NEGATED.test(upTo) || /^\s*(?:pas|jamais|not|plus|rien|nothing)\b/.test(after))) return "denied";
  if (!said && UNSURE.test(upTo)) return "expected";
  if (SUPPOSED.test(sentence) || /\b(?:sous reserve|subject to|in principle|en principe|provided|pourvu)\b/.test(after)) return "conditional";
  if (HEDGED.test(sentence)) return "hearsay";
  if (ASKED.test(t.slice(sentenceStart(t, index), index + t.slice(index).search(/[.!\n]|$/)))) return "asked";
  if (FIRST_PERSON.test(t.slice(start, index)) && !OURS.test(span)) return "other_party";
  if (/^\s*(?:(?:de|d')\s*\p{L}+(?:er|ir|re)\b|to\s+\p{L}+)/u.test(after)) return "other_object";
  // The model may hand the whole clause as its span: "a accepté de recevoir notre devis" accepts receiving, not the offer.
  if (!said && /\b(?:accept\p{L}*|agree\p{L}*|consent\p{L}*)\s+(?:(?:de|d')\s*\p{L}+(?:er|ir|re)\b|to\s+\p{L}+)/u.test(span)) return "other_object";
  const other = (span + after).search(OTHER_OBJECT), offer = (span + after).search(THE_OFFER);
  if (other >= 0 && (offer < 0 || other < offer)) return "other_object";
  if (OBJECT.test(after) && !THE_OFFER.test(span + after)) return "other_object";
  if (REQUESTS.test(t)) return "other_object";
  return null;
}
/** A span of the owner's words as a position in the folded sentence, or null. */
const placeOf = (f, span) => { const n = folded(span).t.trim(), at = n ? f.t.indexOf(n) : -1; return at < 0 ? null : { index: at, end: at + n.length }; };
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
  const told = [reading?.customer, ...(reading?.decisions || []).map((d) => d.customer)].filter(Boolean);
  const t = withoutNames(f, [...everyone, ...clients.map((c) => c.name), ...customers, ...told]);
  // The customer the model named, matched to a followed customer by its whole name, or the words as written.
  const known = (span, names) => (span ? names.find((n) => sameName(n, span)) || named(span, names.map((name) => ({ name })))?.name || null : null);
  const mentioned = (names) => named(words, names.map((name) => ({ name })))?.name || null;

  const proposal = (name, stage, stageField) => {
    const cases = able(stage).filter((r) => sameName(r.customer, name)).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const one = cases.length === 1 ? cases[0] : null, fields = {}, questions = [];
    fields.recordId = one ? field(one.id, "only") : field("", "missing");
    if (!one) questions.push({ field: "recordId", code: "which" });
    fields.stage = stageField;
    if (stage !== "lost") {
      const a = reading?.amount, at = a ? placeOf(f, a.span) : null, clause = at ? clauseOf(t, at.index) : null;
      // The offer's amount is the one the model read as such, parsed here from its own words; a deposit never is.
      const money = a?.of === "offer" && clause && !DEPOSIT.test(t.slice(clause.start, clause.end)) ? amountIn(a.span) : null;
      fields.amountCents = money ? field(money.cents, "sentence", money.quote) : one?.amountCents != null ? field(one.amountCents, "record") : field(null, "missing");
      if (fields.amountCents.value == null && (one || !cases.some((r) => r.amountCents != null))) questions.push({ field: "amountCents", code: "amount" });
    }
    if (stage !== "proposal") {
      const proof = proofsInHand().join(" ; ");
      fields.evidenceReference = proof ? field(proof, "sentence", proof) : field("", "missing");
      if (!proof) questions.push({ field: "evidenceReference", code: "proof" });
    }
    return { domain: "sales", kind: "update", text: words, fields, questions, cases: cases.map((r) => ({ id: r.id, label: `${r.customer} · ${r.title}`.slice(0, 160) })), now };
  };
  // Proof the model read as in hand, unless the words around it say it is still to come or absent.
  const proofsInHand = () => (reading?.proofs || []).filter((p) => {
    if (p.status !== "in_hand") return false;
    const at = placeOf(f, p.span);
    if (!at) return false;
    // "je n'ai que le mail" restricts, it does not deny; "no 2231" is a number.
    const { start, end } = clauseOf(t, at.index), clause = t.slice(start, Math.max(end, at.end)).replace(/\bn'(?:ai|a|as|avons|avez|ont) que\b/g, " ").replace(/\bn[o°]\.? ?(?=\d)/g, " ");
    if (NO_PROOF.test(clause) || /^\s*[:–-]?\s*(?:non|no|none|aucune?|pas)\b/.test(t.slice(at.end))) return false;
    // How our offer was sent, or a call of ours, says nothing of what the customer decided.
    const before = t.slice(start, at.index), span = t.slice(at.index, at.end);
    return !/(?:envoy|sent|transmis|remis|adress)\w*\s*$/.test(before) && !/\b(?:mon|ma|mes|notre|nos|my|our)\b/.test(`${before.split(/\s+/).slice(-2).join(" ")} ${span}`);
  }).map((p) => p.span);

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
    const fields = { ...base.fields }, questions = base.questions.filter((q) => !["customer", "amountCents"].includes(q.field));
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
    const money = !feedback && reading.amount?.of === "offer" ? amountIn(reading.amount.span) : null;
    fields.amountCents = money ? field(money.cents, "sentence", money.quote) : field(null, "missing");
    const sent = !feedback && reading.offerSent;
    fields.stage = sent && money ? field("proposal", "sentence", reading.offerSent) : field("enquiry", "rule");
    if (sent && !money) questions.push({ field: "amountCents", code: "amount" });
    const day = reading.followUp ? daysIn(reading.followUp.span, now)[0] : null;
    fields.nextAt = day ? { value: day.at, source: { kind: "sentence", quote: reading.followUp.span, ...(day.ambiguous ? { note: "day_first" } : {}) } } : field(null, "missing");
    return { ...base, fields, questions };
  };
  if (fresh) return [freshCase()];

  if (!reading) {
    // No model has read the sentence. A decision word is never read by patterns alone: the owner is asked.
    if (hasDecisionWord(t) || t.search(DECLINED) >= 0 || /\b(?:go(?:es|ing)?|went) ahead\b/.test(t)) {
      const name = mentioned([...new Set([...able("accepted"), ...able("lost")].map((r) => r.customer))]);
      if (name) return [{ domain: "sales", kind: "ask", customer: name, quote: "", stated: null }];
      return mentioned(everyone) || looksLikeCase(words, { clients, customers, corrections }) ? [{ domain: "sales", kind: "unread" }] : null;
    }
    return looksLikeCase(words, { clients, customers, corrections }) ? [readCase(words, { clients, customers, corrections, now })] : null;
  }

  const out = [], asked = new Set();
  const ask = (name, d, stated) => { if (!asked.has(fold(name))) { asked.add(fold(name)); out.push({ domain: "sales", kind: "ask", customer: name, quote: d?.span || "", stated: stated || null }); } };
  const followed = [...new Set([...able("accepted"), ...able("lost")].map((r) => r.customer))];
  // One reading per customer: two decisions read for the same customer are not chosen between.
  const byCustomer = new Map();
  for (const d of reading.decisions) {
    const name = known(d.customer || reading.customer, everyone) || (reading.decisions.length === 1 ? mentioned(followed) : null) || d.customer || reading.customer || "";
    byCustomer.set(fold(name), [...(byCustomer.get(fold(name)) || []), { ...d, name }]);
  }
  for (const group of byCustomer.values()) {
    const d = group[0], name = d.name, stage = d.decision === "accepted" ? "accepted" : "lost";
    const open = followed.some((n) => sameName(n, name));
    if (!open) {
      // No offer of this customer can move: a decision read as made is said to have no case, anything else changes nothing.
      if (name || d.stated === "made") out.push({ domain: "sales", kind: "none", reason: d.stated === "made" ? "no_case" : "no_decision", stage, customer: name });
      continue;
    }
    if (group.some((x) => x.decision !== d.decision)) { ask(name, d, "both"); continue; }
    const at = d.span ? placeOf(f, d.span) : null;
    // A customer the model named in words that are not the sentence's: the reading is not held, whoever the sentence names.
    if (d.stated !== "made" || !at || d.renamed) { ask(name, d, d.stated === "made" ? null : d.stated); continue; }
    const veto = heldBack(t, at.index, at.end, stage === "lost"), { start } = clauseOf(t, at.index), stop = clauseOf(t, Math.max(at.index, at.end - 1)).end;
    // An acceptance is the costly mistake: with one customer in the sentence, a refusal read anywhere in it is a doubt ("the bank refused the financing, Dupont keeps the order").
    const opposite = decisionsIn(t, stage === "accepted" ? "lost" : "accepted").some((x) => (stage === "accepted" && byCustomer.size === 1) || (x.index >= start && x.index < stop));
    if (veto || opposite) { ask(name, d, veto || "both"); continue; }
    if (!able(stage).some((r) => sameName(r.customer, name))) { out.push({ domain: "sales", kind: "none", reason: "no_case", stage, customer: name }); continue; }
    out.push(proposal(name, stage, field(stage, "sentence", d.span)));
  }
  if (out.length) return out;

  // No decision was read. Where the patterns read one for a customer whose offer is open, the two signals disagree and the owner is asked.
  const name = known(reading.customer, everyone) || mentioned(everyone);
  if (reading.kind !== "new_case" && name && followed.some((n) => sameName(n, name))) {
    if (decisionsIn(t, "accepted").length || decisionsIn(t, "lost").length) return [{ domain: "sales", kind: "ask", customer: name, quote: "", stated: null }];
  }
  if (reading.kind === "case_change" && reading.offerSent && name) {
    const at = placeOf(f, reading.offerSent), cases = able("proposal").filter((r) => sameName(r.customer, name));
    if (cases.length && at && !NEGATED.test(t.slice(clauseOf(t, at.index).start, at.end))) return [proposal(name, "proposal", field("proposal", "sentence", reading.offerSent))];
  }
  if (reading.kind === "new_case" || (reading.kind === "case_change" && reading.offerSent)) return [freshCase()];
  if (reading.kind === "case_change") return [{ domain: "sales", kind: "none", reason: "no_decision", customer: name || reading.customer || "" }];
  return null;
}
/**
 * The case as it stands once a confirmed update is applied. A missing amount keeps the recorded
 * one. The proof of a decision is the one confirmed now: a reference the case carried before (a
 * quote number, a note) says nothing of what the customer decided.
 */
export const updateInput = (record, fields) => ({
  ...record, stage: fields.stage, amountCents: fields.stage === "lost" ? record.amountCents ?? null : fields.amountCents ?? record.amountCents ?? null,
  evidenceReference: ["accepted", "lost"].includes(fields.stage) ? String(fields.evidenceReference || "").trim() : record.evidenceReference || "", nextAt: ["accepted", "lost"].includes(fields.stage) ? null : record.nextAt ?? null,
});

/** The proposal's values as the record the repository saves. */
export const caseInput = (fields) => ({
  type: fields.type, stage: fields.stage, title: fields.title, customer: fields.customer, clientId: fields.clientId || null, scope: fields.scope,
  amountCents: fields.amountCents ?? null, nextAt: fields.nextAt ?? null, evidenceReference: fields.evidenceReference || "",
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
  if (!open(record) || record.handoff) return false;
  const days = rule.params.days * DAY;
  if (rule.rule === "followup_within") return record.stage === "proposal" && now - lastContact(record) >= days;
  if (rule.rule === "answer_within") return record.stage === "enquiry" && !(record.messages || []).length && now - openedAt(record) >= days;
  // A date of next follow-up is owed while the customer has not decided; an accepted case is carried out, not followed up.
  if (rule.rule === "next_date_within") return !record.nextAt && ["enquiry", "qualified", "proposal"].includes(record.stage);
  return false;
}
/** The follow-up date a rule gives a case that has none: N days after its last change, never in the past. */
export function plannedFollowup(rule, record, now) {
  const base = Math.max(lastContact(record), record.updatedAt || 0) || now;
  return noon(Math.max(base + rule.params.days * DAY, now + DAY));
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
    const amount = record.amountCents != null ? (fr ? `, d’un montant de ${euros(record.amountCents, true)} € hors taxes` : `, for ${euros(record.amountCents, false)} EUR excluding VAT`) : "";
    return fr
      ? { subject: `Notre proposition : ${record.title}`, text: `Bonjour,\n\nNous revenons vers vous au sujet de notre proposition « ${record.title} » du ${dayText(stageSince(record), true)}${amount}. Avez-vous pu en prendre connaissance ?\n\nCordialement,\n${company}` }
      : { subject: `Our proposal: ${record.title}`, text: `Hello,\n\nWe are coming back to you about our proposal "${record.title}" of ${dayText(stageSince(record), false)}${amount}. Have you had the chance to read it?\n\nRegards,\n${company}` };
  }
  const complaint = record.type === "complaint";
  return fr
    ? { subject: `${complaint ? "Votre réclamation" : "Votre demande"} : ${record.title}`, text: `Bonjour,\n\nNous avons bien reçu ${complaint ? "votre réclamation" : "votre demande"} « ${record.title} » le ${dayText(openedAt(record), true)}. Nous revenons vers vous.\n\nCordialement,\n${company}` }
    : { subject: `Your ${complaint ? "complaint" : "request"}: ${record.title}`, text: `Hello,\n\nWe have received your ${complaint ? "complaint" : "request"} "${record.title}" on ${dayText(openedAt(record), false)}. We will come back to you.\n\nRegards,\n${company}` };
}
