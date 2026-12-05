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
// ── A sentence about a case the team already follows ─────────────────────────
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
  lost: new RegExp(`${AUX}\\b(?:refus(?:e|ee|es|ees|ent|ed|es)|declin(?:e|ee|es|ees|ent|ed|es)|rejet(?:e|ee|es|ees|ent)|rejected|rejects|turn(?:ed|s) (?:it |us |the \\w+ |our \\w+ )?down|abandonn(?:e|ee|es|ent)|perdue?s?|lost|(?:went|goes|going) with (?:another|a competitor|someone else)|(?:a |ont )?choisi (?:un autre|une autre|la concurrence|un concurrent|quelqu'un d'autre)|chose (?:another|a competitor|someone else)|annul(?:e|ee|ent) (?:le|la|sa|son|leur) (?:commande|projet|demande)|cancell?ed (?:the|their|his|her) (?:order|project|request))\\b`, "g"),
};
// Refusals French and English say with a negation: read before the negation guard, which would discard them.
const DECLINED = /\b(?:ne donne(?:nt)? pas suite|n'(?:a|ont) pas donne suite|ne (?:souhaite|veut|veulent|souhaitent) (?:pas|plus) (?:donner suite|poursuivre|continuer)|n'(?:est|sont) (?:pas|plus) interessee?s?|(?:not|no longer) interested|(?:not|isn't|aren't|won't be) going ahead|won't go ahead|will not go ahead|sans suite)\b/g;
const SENT = /\b(?:devis|offre|proposition|quote|proposal|offer|estimate)\s+(?:deja\s+)?(?:envoye|transmis|remis|sent|submitted)e?s?\b/g;
// What a customer accepts or refuses when it is not the offer itself.
const OTHER_OBJECT = /\b(?:rendez-vous|rdv|visite|reunion|entretien|meeting|visit|demo|demonstration|invitation|delai|report|echantillon|sample|appointment)\b/;
const THE_OFFER = /\b(?:devis|offre|proposition|prix|tarif|contrat|commande|bon|quote|offer|proposal|price|contract|order|estimate|deal|renouvellement|renewal)\b/;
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
    const other = after.search(OTHER_OBJECT), offer = after.search(THE_OFFER);
    if (other >= 0 && (offer < 0 || other < offer)) continue;
    out.push({ index: m.index, end: m.index + m[0].length });
  }
  if (stage === "lost") for (const m of t.matchAll(DECLINED)) if (!SUPPOSED.test(t.slice(sentenceStart(t, m.index), m.index))) out.push({ index: m.index, end: m.index + m[0].length });
  return out.sort((a, b) => a.index - b.index);
}
const hasDecisionWord = (t) => /\b(?:accept|sign|valid|approv|refus|declin|rejet|reject|turn\w* down|bon de commande|purchase order)/.test(t);

// Proof of the customer's decision: a purchase order, a signed quote, or a written or spoken message that is placed (a day, a sender, a channel).
const DATE = "(?:(?:le |the )?\\d{1,2}(?:er|st|nd|rd|th)?(?:[/.]\\d{1,2}(?:[/.]\\d{2,4})?| [a-z]{3,9}(?: \\d{4})?)|[a-z]{3,9} \\d{1,2}(?:st|nd|rd|th)?(?:,? \\d{4})?|hier|yesterday|today|aujourd'hui|ce matin|this morning)";
const PROOFS = [
  new RegExp(`\\b(?:bon de commande|purchase order)(?: (?:n[o°]? ?)?[a-z]{0,4}[- ]?\\d[\\w/-]*)?(?: (?:du|date du|dated|of|on|recu le|received on) ${DATE})?`, "g"),
  /\b(?:bc|po)[- ]?\d[\w-]*/g,
  new RegExp(`\\b(?:(?:devis|offre|proposition|quote|estimate|proposal|contrat|contract) (?:contre)?(?:signee?s?|signed)|(?:counter)?signed (?:quote|estimate|proposal|contract))(?: (?:du|le|on|of|dated) ${DATE})?`, "g"),
  new RegExp(`\\b(?:e-?mail|mail|courriel|courrier|lettre|letter|sms|texto|message)(?: (?:ecrit|written))? (?:(?:du|date du|dated|on|of|recu le|received on|sent on|envoye le) ${DATE}|(?:de|from|du client|from the customer)\\b[^,.;?!]{0,40})`, "g"),
  new RegExp(`\\b(?:par|by|via) (?:e-?mail|mail|courriel|courrier|lettre|letter|sms|texto|message ecrit|ecrit|telephone|phone)\\b(?: (?:du|le|on|of) ${DATE})?`, "g"),
  /\bin writing\b/g,
  new RegExp(`\\b(?:appel(?: telephonique)?|coup de fil|phone call|call) (?:(?:du|de ce|on|of) ${DATE}|(?:d'hier|ce matin|hier|today|yesterday|this morning)\\b|(?:de|from) \\p{L}[^,.;?!]{0,40})`, "gu"),
];
const NO_PROOF = /(?:\b(?:annule\w*|cancell?ed|attendu\w*|attend\w*|await\w*|wait\w*|en attente|pending|pas|sans|without|no|not|aucune?|manque\w*|missing|a venir|to come|promis\w*|promised|sera|will)\b|\bn'|n't\b)/;
/** The proof this sentence gives, in the owner's own words: every piece, in the order written. */
function proofIn(f) {
  const hits = [];
  for (const re of PROOFS) for (const m of f.t.matchAll(re)) {
    const { start, end } = clauseAt(f.t, m.index);
    if (!NO_PROOF.test(f.t.slice(start, end))) hits.push([m.index, m.index + m[0].length]);
  }
  hits.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged = [];
  for (const h of hits) { const last = merged[merged.length - 1]; if (last && h[0] <= last[1]) last[1] = Math.max(last[1], h[1]); else merged.push([...h]); }
  return merged.map(([a, b]) => f.span(a, b)).filter(Boolean).join(" ; ");
}
/** The capitalised name standing right before the verb: "Durand a accepté". */
function subjectBefore(words, f, index) {
  const m = f.span(0, index).match(/(\p{Lu}[\p{L}\p{N}&'’.-]*(?:\s+\p{Lu}[\p{L}\p{N}&'’.-]*){0,4})\s*$/u);
  return m ? m[1] : "";
}
const MOVES = { proposal: ["enquiry", "qualified"], accepted: ["enquiry", "qualified", "proposal"], lost: ["enquiry", "qualified", "proposal"] };
/**
 * Reads a sentence that moves a case the team already follows toward its end: the offer was sent,
 * the customer accepted, the customer declined. A decision is read only when the sentence states it
 * as made: a denial, a condition, an expectation or a question is not a decision. The proof of the
 * decision is taken from this sentence or asked, never from an earlier note and never invented.
 * Returns the proposed change, `{ kind: "none", reason }` when the sentence speaks of a decision
 * the team cannot apply, or null when it is not about a followed case at all.
 */
export function readUpdate(text, { records = [], now = Date.now() } = {}) {
  const words = String(text ?? "").replace(/\s+/g, " ").trim(), f = folded(words), t = f.t;
  const deals = records.filter((r) => ["opportunity", "renewal"].includes(r.type));
  const accepted = decisionsIn(t, "accepted"), lost = decisionsIn(t, "lost"), sent = [...t.matchAll(SENT)].map((m) => ({ index: m.index, end: m.index + m[0].length }));
  const decided = accepted.length || lost.length;
  const everyone = [...new Set(deals.map((r) => r.customer))].map((name) => ({ name }));
  if (!decided && !sent.length) {
    // "Dupont n'a pas encore signé": the sentence speaks of a decision and states none.
    const about = hasDecisionWord(t) && named(words, everyone);
    return about ? { domain: "sales", kind: "none", reason: "no_decision", customer: about.name } : null;
  }
  // The two decisions in one sentence are not chosen between: the owner says which.
  const stage = accepted.length && lost.length ? "" : accepted.length ? "accepted" : lost.length ? "lost" : "proposal";
  const moves = stage ? MOVES[stage] : MOVES.accepted;
  const able = deals.filter((r) => !r.handoff && moves.includes(r.stage));
  const who = named(words, [...new Set(able.map((r) => r.customer))].map((name) => ({ name })));
  if (!who) return decided ? { domain: "sales", kind: "none", reason: "no_case", stage: stage || "accepted", customer: named(words, everyone)?.name || spokenName(words) || subjectBefore(words, f, [...accepted, ...lost][0].index) } : null;
  const cases = able.filter((r) => fold(r.customer) === fold(who.name)).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const one = cases.length === 1 ? cases[0] : null, fields = {}, questions = [];
  fields.recordId = one ? field(one.id, "only") : field("", "missing");
  if (!one) questions.push({ field: "recordId", code: "which" });
  const hit = (stage === "accepted" ? accepted : stage === "lost" ? lost : sent)[0];
  fields.stage = stage ? field(stage, "sentence", f.span(hit.index, hit.end)) : field("", "missing");
  if (!stage) questions.push({ field: "stage", code: "decision" });
  if (stage !== "lost") {
    const money = amountIn(words);
    fields.amountCents = money ? field(money.cents, "sentence", money.quote) : one?.amountCents != null ? field(one.amountCents, "record") : field(null, "missing");
    if (stage && fields.amountCents.value == null && (one || !cases.some((r) => r.amountCents != null))) questions.push({ field: "amountCents", code: "amount" });
  }
  if (stage !== "proposal") {
    const proof = proofIn(f);
    fields.evidenceReference = proof ? field(proof, "sentence", proof) : field("", "missing");
    if (!proof) questions.push({ field: "evidenceReference", code: "proof" });
  }
  return { domain: "sales", kind: "update", text: words, fields, questions, cases: cases.map((r) => ({ id: r.id, label: `${r.customer} · ${r.title}`.slice(0, 160) })), now };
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
