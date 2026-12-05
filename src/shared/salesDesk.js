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
const FOLLOW_CUE = /(relanc|rappel|recontact|suivi|revoir|follow.?up|call back|chase|remind)/;
const WEEKDAYS = [["dimanche", "sunday"], ["lundi", "monday"], ["mardi", "tuesday"], ["mercredi", "wednesday"], ["jeudi", "thursday"], ["vendredi", "friday"], ["samedi", "saturday"]];
const noon = (ms) => { const d = new Date(ms); d.setHours(12, 0, 0, 0); return d.getTime(); };
/** A day named in the sentence, after `now`: tomorrow, a weekday, "in N days", or a written date. */
function dayIn(text, now) {
  const t = fold(text);
  let m;
  if ((m = t.match(/apres[- ]demain|day after tomorrow/))) return { at: noon(now + 2 * DAY), quote: m[0] };
  if ((m = t.match(/\b(demain|tomorrow)\b/))) return { at: noon(now + DAY), quote: m[0] };
  if ((m = t.match(/\b(?:dans|in|sous)\s+(\d{1,3})\s*(jours?|days?|semaines?|weeks?)/))) return { at: noon(now + Number(m[1]) * (/^(s|w)/.test(m[2]) ? 7 : 1) * DAY), quote: m[0] };
  if ((m = t.match(/\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{4}|\d{2}))?\b/))) {
    const year = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : new Date(now).getFullYear();
    let d = new Date(year, Number(m[2]) - 1, Number(m[1]), 12);
    if (!m[3] && d.getTime() < now - DAY) d = new Date(year + 1, Number(m[2]) - 1, Number(m[1]), 12);
    if (d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[1])) return { at: d.getTime(), quote: m[0] };
  }
  for (let i = 0; i < 7; i++) {
    const hit = WEEKDAYS[i].map((w) => t.match(new RegExp(`\\b${w}\\b`))).find(Boolean);
    if (!hit) continue;
    const ahead = (i - new Date(now).getDay() + 7) % 7 || 7;
    return { at: noon(now + ahead * DAY), quote: hit[0] };
  }
  return null;
}
/** An amount written with its currency: "12 000 €", "1 250,50 EUR", "12k€". Cents, or null. */
function amountIn(text) {
  const m = String(text).normalize("NFKC").match(/(\d{1,3}(?:[   .,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(k)?\s*(€|eur\b|euros?\b)/i);
  if (!m) return null;
  const flat = m[1].replace(/[   ]/g, ""), decimal = flat.match(/[.,](\d{1,2})$/);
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
  if (TYPE_CUES.some(([, re]) => re.test(t)) || amountIn(text)) return true;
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
  const t = fold(words), fields = {}, questions = [];
  const cue = TYPE_CUES.map(([type, re]) => [type, t.match(re)]).find(([, m]) => m);
  fields.type = cue && cue[0] !== "opportunity" ? field(cue[0], "sentence", cue[1][0]) : field("opportunity", cue ? "sentence" : "rule", cue?.[1][0]);
  const feedback = ["complaint", "satisfaction"].includes(fields.type.value);
  const money = feedback ? null : amountIn(words);
  fields.amountCents = money ? field(money.cents, "sentence", money.quote) : field(null, "missing");
  const sent = !feedback && t.match(/(devis|offre|proposition|quote|proposal|offer)\s+(deja\s+)?(envoye|transmis|remis|sent|submitted)e?s?/);
  fields.stage = sent && money ? field("proposal", "sentence", sent[0]) : field("enquiry", "rule");
  // The customer: what the owner corrected before wins, then a customer on file, then an earlier case, then the sentence's own words.
  const learned = named(words, corrections.filter((c) => c.field === "customer").map((c) => ({ name: c.heard, meant: c.meant })));
  const known = named(words, clients), earlier = named(words, customers.map((name) => ({ name })));
  const said = spokenName(words);
  const onFile = (name) => clients.find((c) => fold(c.name) === fold(name));
  if (learned) fields.customer = field(learned.meant, "correction", learned.name);
  else if (known) fields.customer = field(known.name, "file");
  else if (earlier) fields.customer = field(earlier.name, "history");
  else if (said) fields.customer = field(said, "sentence", said);
  else { fields.customer = field("", "missing"); questions.push({ field: "customer", code: "who" }); }
  fields.clientId = field(onFile(fields.customer.value)?.id || null, onFile(fields.customer.value) ? "file" : "rule");
  const follow = FOLLOW_CUE.test(t) ? dayIn(words, now) : null;
  fields.nextAt = follow ? field(follow.at, "sentence", follow.quote) : field(null, "missing");
  const head = words.split(/[.;!?\n]|,\s/)[0].trim();
  fields.title = field(head.length > 90 ? `${head.slice(0, 87)}…` : head, "sentence");
  fields.scope = field(words.slice(0, 4000), "sentence");
  if (sent && !money) questions.push({ field: "amountCents", code: "amount" });
  return { domain: "sales", kind: "case", text: words, fields, questions };
}
// ── A sentence about a case the team already follows ─────────────────────────
const UPDATE_CUES = [
  ["accepted", /(a accepte|ont accepte|accepte (le|la|notre|l.)|a signe|ont signe|signe (le|la|notre)|bon de commande|commande confirmee|a valide|donne son accord|accepted|has signed|signed (the|our)|purchase order|goes ahead|approved (the|our))/],
  ["lost", /(a refuse|ont refuse|refuse (le|la|notre|l.)|decline|ne donne pas suite|a choisi un autre|est perdu|abandonne|declined|rejected|turned down|went with|is lost)/],
  ["proposal", /(devis|offre|proposition|quote|proposal|offer)\s+(deja\s+)?(envoye|transmis|remis|sent|submitted)e?s?/],
];
const EVIDENCE = /((?:bon de commande|commande|purchase order|e-?mail|courriel|courrier|lettre|appel|call|letter)\b[^,.;]{0,80}|\b(?:BC|PO)[- ]?\d[\w-]*)/i;
const MOVES = { proposal: ["enquiry", "qualified"], accepted: ["enquiry", "qualified", "proposal"], lost: ["enquiry", "qualified", "proposal"] };
/**
 * Reads a sentence that moves a case the team already follows toward its end: the offer was sent,
 * the customer accepted, the customer declined. It applies only when the sentence names a customer
 * with a case that can make that move; otherwise it returns null and the sentence is read as a new
 * case. The proof of the customer's decision is taken from the sentence or asked, never invented.
 */
export function readUpdate(text, { records = [], now = Date.now() } = {}) {
  const words = String(text ?? "").replace(/\s+/g, " ").trim(), t = fold(words);
  const cue = UPDATE_CUES.map(([stage, re]) => [stage, t.match(re)]).find(([, m]) => m);
  if (!cue) return null;
  const [stage, hit] = cue;
  const able = records.filter((r) => !r.handoff && ["opportunity", "renewal"].includes(r.type) && MOVES[stage].includes(r.stage));
  const who = named(words, [...new Set(able.map((r) => r.customer))].map((name) => ({ name })));
  if (!who) return null;
  const cases = able.filter((r) => fold(r.customer) === fold(who.name)).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const one = cases.length === 1 ? cases[0] : null, fields = {}, questions = [];
  fields.recordId = one ? field(one.id, "only") : field("", "missing");
  if (!one) questions.push({ field: "recordId", code: "which" });
  fields.stage = field(stage, "sentence", words.length === t.length ? words.slice(hit.index, hit.index + hit[0].length) : hit[0]); // the owner's own spelling when positions line up
  if (stage !== "lost") {
    const money = amountIn(words);
    fields.amountCents = money ? field(money.cents, "sentence", money.quote) : one?.amountCents != null ? field(one.amountCents, "record") : field(null, "missing");
    if (fields.amountCents.value == null && (one || !cases.some((r) => r.amountCents != null))) questions.push({ field: "amountCents", code: "amount" });
  }
  if (stage !== "proposal") {
    const proof = words.match(EVIDENCE);
    fields.evidenceReference = proof ? field(proof[0].trim(), "sentence", proof[0].trim()) : field("", "missing");
    if (!proof) questions.push({ field: "evidenceReference", code: "proof" });
  }
  return { domain: "sales", kind: "update", text: words, fields, questions, cases: cases.map((r) => ({ id: r.id, label: `${r.customer} · ${r.title}`.slice(0, 160) })), now };
}
/** The case as it stands once a confirmed update is applied. A missing amount keeps the recorded one. */
export const updateInput = (record, fields) => ({
  ...record, stage: fields.stage, amountCents: fields.stage === "lost" ? record.amountCents ?? null : fields.amountCents ?? record.amountCents ?? null,
  evidenceReference: fields.evidenceReference || record.evidenceReference || "", nextAt: ["accepted", "lost"].includes(fields.stage) ? null : record.nextAt ?? null,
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
  add("accepted_not_shared", records.filter((r) => r.stage === "accepted" && !r.handoff && ["opportunity", "renewal"].includes(r.type) && now - stageSince(r) >= UNSHARED_DAYS * DAY));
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
  if (rule.rule === "next_date_within") return !record.nextAt;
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
 * way, most costly first. Every figure is a count or a sum of the cases returned with it.
 */
/** Accepted work no team carries out yet: the last step between an accepted offer and its outcome. */
export const toHandOver = (records) => records.filter((r) => r.stage === "accepted" && !r.handoff && ["opportunity", "renewal"].includes(r.type));
export function salesOutcome(records, now = Date.now()) {
  const from = now - OUTCOME_DAYS * DAY, sum = (rows) => rows.reduce((n, r) => n + (Number.isSafeInteger(r.amountCents) ? r.amountCents : 0), 0);
  const deal = (r) => ["opportunity", "renewal"].includes(r.type);
  const won = records.filter((r) => deal(r) && r.stage === "accepted" && stageSince(r) >= from);
  const waiting = records.filter((r) => deal(r) && r.stage === "proposal" && !r.handoff);
  const lost = records.filter((r) => deal(r) && r.stage === "lost" && stageSince(r) >= from);
  const order = ["accepted_not_shared", "complaints_open", "offers_unanswered", "followups_due", "duplicate_cases"];
  // Accepted work that nobody carries out yet is in the way from the first day; the notice of lateness adds nothing to it.
  const toHand = toHandOver(records);
  const blockers = [...(toHand.length ? [{ code: "accepted_to_hand_over", count: toHand.length }] : []),
    ...salesNotices(records, now).filter((n) => n.code !== "accepted_not_shared").sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code)).map((n) => ({ code: n.code, count: n.records.length }))];
  return {
    domain: "sales", days: OUTCOME_DAYS,
    won: { count: won.length, cents: sum(won), handed: won.filter((r) => r.handoff).length }, waiting: { count: waiting.length, cents: sum(waiting) }, lost: { count: lost.length },
    complaints: { open: records.filter((r) => r.type === "complaint" && open(r)).length, closed: records.filter((r) => r.type === "complaint" && r.stage === "closed" && stageSince(r) >= from).length },
    blockers,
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
