/**
 * Questions a team's owner asks of its records, for every kind of team. The wording selects a
 * query over a fixed schema, by word patterns in French and English; fixed code runs it. The figure
 * returned is the count, or the sum of a recorded amount, of the records listed with it. Nothing
 * here asks a model, and a question the patterns do not read gets no figure.
 */
import { stageSince } from "./salesDesk.js";

const DAY = 86400000;
const fold = (v) => String(v ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

const SUBJECTS = [
  ["cases", /(dossier|devis|offre|proposition|opportunit|reclamation|plainte|renouvel|client|prospect|vente|case|quote|proposal|offer|complaint|renewal|customer|deal|sale)/],
  ["tasks", /(tache|travail|travaux|livrable|resultat|task|work\b|deliverable|result)/],
];
const CASE_TYPES = [["complaint", /(reclamation|plainte|complaint)/], ["renewal", /(renouvel|renewal)/], ["satisfaction", /(satisfaction|retour client|feedback)/], ["opportunity", /(opportunit|prospect)/]];
// A decision named in the question wins over the noun: "quotes accepted this month" asks for accepted cases, not for offers still waiting.
const CASE_STAGES = [["accepted", /\b(accepte|gagne|signe|accepted|won|signed)/], ["lost", /\b(perdu|refuse|lost|declined|rejected)/], ["closed", /\b(cloture|ferme|closed)/], ["qualified", /\b(qualifi)/], ["enquiry", /(nouvelle?s? demande|enquiry|enquiries)/], ["proposal", /\b(devis|offre|proposition|quote|proposal|offer)/]];
// "Did Dupont accept the quote?": a yes or no about one customer's decision.
const DID = /^\s*(?:did|has|have|est-ce que|est ce que)\b|\ba-t-(?:il|elle|on)\b|\bont-(?:ils|elles)\b/;
const DECISIONS = [["accepted", /\b(accept|sign|valid|approuv|approv)/], ["lost", /\b(refus|declin|reject)/]];
/** A known name is in the question when it stands there whole, and capitalised as a name when it is one word that is also a common word. */
function namedIn(text, customers) {
  const t = fold(text);
  const hits = customers.filter((name) => {
    const n = fold(name).trim();
    if (n.length < 2) return false;
    const m = t.match(new RegExp(`(?<![\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u"));
    if (!m) return false;
    // "le total des devis" does not name the customer Total: a one-word name must be written as a name.
    const written = String(text).normalize("NFC").slice(m.index, m.index + 1);
    return /\s/.test(n) || t.length !== String(text).normalize("NFC").length || written === written.toUpperCase();
  });
  return hits.sort((a, b) => b.length - a.length)[0] || null;
}
const TASK_STATES = [["blocked", /(bloqu|blocked|stuck)/], ["in_progress", /(en cours|in progress|running)/], ["done", /(termin|fini|fait|done|completed|finished)/], ["open", /(en attente|a faire|queued|waiting|to do)/]];
const PERIODS = [
  ["today", /(aujourd|today)/, (now) => { const d = new Date(now); d.setHours(0, 0, 0, 0); return d.getTime(); }],
  ["week", /(cette semaine|this week|7 derniers jours|last 7 days)/, (now) => now - 7 * DAY],
  ["month", /(ce mois|this month|30 derniers jours|last 30 days)/, (now) => now - 30 * DAY],
  ["year", /(cette annee|this year|12 derniers mois|last 12 months)/, (now) => now - 365 * DAY],
];
/** Whether a sentence asks something: a question mark, or a word that opens a question or a list. */
export const looksLikeQuestion = (text) => /\?\s*$/.test(String(text)) || /^\s*(combien|quels?|quelles?|qui|ou en|liste|montre|affiche|envoie-moi|envoyez-moi|donne-moi|donnez-moi|how many|how much|which|what|who|list|show|send me|give me)(?![\p{L}\p{N}])/u.test(fold(text));
/**
 * The question as the model described it (`sentenceReading.checkReading`), held to the same fixed
 * schema `readQuestion` fills: an unknown value was already dropped, a customer is one the team
 * knows or the words as written (which then match no record), and the period is computed here.
 * The model gives no figure: `answerQuestion` computes every one from the records.
 */
export function questionFrom(described, { customers = [], now = Date.now(), hasCases = true } = {}) {
  if (!described?.subject || (described.subject === "cases" && !hasCases)) return null;
  const period = PERIODS.find(([name]) => name === described.period);
  const q = { subject: described.subject, period: period?.[0] || null, since: period ? period[2](now) : null, customer: null };
  if (q.subject === "tasks") return { ...q, state: described.taskState || null, measure: "count" };
  if (described.customer) q.customer = customers.find((name) => fold(name).trim() === fold(described.customer).trim()) || described.customer;
  Object.assign(q, { type: described.caseType || null, stage: described.stage || null, open: described.open === true, measure: described.measure === "sum" ? "sum" : "count" });
  const ask = { accepted: "accepted", refused: "lost" }[described.asksDecision];
  if (ask && q.customer) Object.assign(q, { ask, stage: null, type: null, open: false, measure: "count", since: null, period: null });
  return q;
}
/**
 * Reads a question into `{ subject, type, stage, state, open, since, period, customer, measure }`,
 * or null when no subject is named. `customers` are the names the team knows.
 */
export function readQuestion(text, { customers = [], now = Date.now(), hasCases = true } = {}) {
  const t = fold(text);
  const subject = SUBJECTS.find(([name, re]) => (name !== "cases" || hasCases) && re.test(t))?.[0];
  if (!subject) return null;
  const pick = (table) => table.find(([, re]) => re.test(t))?.[0] || null;
  const period = PERIODS.find(([, re]) => re.test(t));
  const customer = subject === "cases" ? namedIn(text, customers) : null;
  const q = { subject, period: period?.[0] || null, since: period ? period[2](now) : null, customer };
  if (subject === "cases") {
    q.type = pick(CASE_TYPES);
    q.stage = pick(CASE_STAGES);
    q.open = /(ouvert|en cours|en attente|sans reponse|open|pending|waiting)/.test(t);
    q.measure = /(montant|total|somme|valeur|chiffre|combien d.euros|how much|amount|value|worth)/.test(t) ? "sum" : "count";
    const decision = customer && DID.test(t) ? DECISIONS.find(([, re]) => re.test(t))?.[0] : null;
    if (decision) Object.assign(q, { ask: decision, stage: null, type: null, open: false, measure: "count", since: null, period: null });
  } else {
    q.state = pick(TASK_STATES);
    q.measure = "count";
  }
  return q;
}
/** Runs a read question over the team's own records. Every figure is the count or sum of `refs`. */
export function answerQuestion(q, { cases = [], tasks = [] } = {}) {
  if (q.subject === "cases" && q.ask) {
    // The answer is the state of that customer's offers, as recorded: yes when one is in the state asked, no otherwise.
    const rows = cases.filter((r) => ["opportunity", "renewal"].includes(r.type) && fold(r.customer) === fold(q.customer)).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return { understood: q, verdict: !rows.length ? "none" : rows.some((r) => r.stage === q.ask) ? "yes" : "no", count: rows.length, sum: null, unvalued: 0,
      refs: rows.slice(0, 50).map((r) => ({ type: "case", id: r.id, label: `${r.customer} · ${r.title}`.slice(0, 160), stage: r.stage, value: null })) };
  }
  if (q.subject === "cases") {
    // A period counts a case from the day it entered the state asked for, not from its last edit.
    const at = (r) => (q.stage ? stageSince(r) : r.updatedAt || 0);
    const rows = cases.filter((r) =>
      (!q.type || r.type === q.type) && (!q.stage || r.stage === q.stage) && (!q.open || !["lost", "closed", "accepted"].includes(r.stage)) &&
      (!q.customer || fold(r.customer) === fold(q.customer)) && (!q.since || at(r) >= q.since));
    const valued = rows.filter((r) => Number.isSafeInteger(r.amountCents));
    return {
      understood: q, count: rows.length, sum: q.measure === "sum" ? valued.reduce((n, r) => n + r.amountCents, 0) : null, unvalued: q.measure === "sum" ? rows.length - valued.length : 0,
      refs: rows.slice(0, 50).map((r) => ({ type: "case", id: r.id, label: `${r.customer} · ${r.title}`.slice(0, 160), stage: r.stage, value: q.measure === "sum" ? r.amountCents ?? null : null })),
    };
  }
  const rows = tasks.filter((i) => (q.state ? i.status === q.state : i.status !== "cancelled") && (!q.since || (i.updatedAt || 0) >= q.since));
  return { understood: q, count: rows.length, sum: null, unvalued: 0, refs: rows.slice(0, 50).map((i) => ({ type: "task", id: i.id, label: String(i.title).slice(0, 160) })) };
}
