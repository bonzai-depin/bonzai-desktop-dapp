import { createHash } from "node:crypto";
import { get } from "../connection.js";
import * as sales from "./companySales.js";
import { providerName } from "../../../shared/providerName.js";
import { groundingFacts } from "../../../shared/grounding.js";
import { delayAfter } from "../../../shared/ruleDelays.js";
import { lastContact, salesNotices, breaksRule, plannedFollowup, salesNotice, stageSince, openedAt, readSentence, caseInput, updateInput, salesOutcome, toHandOver, notTakenOn, handoverState } from "../../../shared/salesDesk.js";

/**
 * The sales team behind the shared brief: what its cases show, what its standing instructions
 * prepare, and how a proposal read from a sentence becomes a case. The records stay
 * `company_sales_records`, written only through `companySales.js`.
 */
export const domain = "sales";
const db = () => get().db;
const records = (companyId) => sales.snapshot(companyId).records;
const company = (companyId) => providerName(db().prepare("SELECT name FROM companies WHERE id=?").get(companyId)?.name);
export const ref = (r) => ({ type: "case", id: r.id, revision: r.revision, label: `${r.customer} · ${r.title}`.slice(0, 160), stage: r.stage, nextAt: r.nextAt || null, amountCents: r.amountCents ?? null, handover: handoverState(r), targetTeamId: r.handoff?.targetTeamId || null, workOrderNumber: r.handoff?.workOrderNumber || null, ...(r.origin?.kind === "finding" ? { from: { team: r.origin.team, reference: r.origin.reference }, ...(r.stage === "accepted" && !r.handoff && sales.returnsTo(r) ? { backTo: sales.returnsTo(r) } : {}) } : {}) });

/** Whether this team keeps customer cases: its workspace has the sales view, or cases already exist. */
export function applies(companyId, charter) {
  const channels = charter?.workspace?.channels || [];
  return channels.some((c) => ["revenue", "pipeline"].includes(c.key) || c.view === "sales") || !!db().prepare("SELECT 1 FROM company_sales_records WHERE company_id=? LIMIT 1").get(companyId);
}
/** Lines for the brief, by section. */
export function lines(companyId, { now, since }) {
  const all = records(companyId), out = { arrived: [], watch: [], done: [], decide: [] };
  const line = (code, rows, params = {}) => rows.length && { code, count: rows.length, params, refs: rows.slice(0, 50).map(ref), keys: rows.map((r) => `case:${r.id}`) };
  const push = (section, entry) => entry && out[section].push(entry);
  push("decide", line("accepted_to_hand_over", toHandOver(all)));
  push("arrived", line("cases_opened", all.filter((r) => openedAt(r) >= since)));
  // Handed over is not delivered: the work waits until the receiving team has created its work order.
  push("watch", line("handed_not_taken", notTakenOn(all)));
  // Accepted work not yet handed over is already the first line "to decide": it is not repeated as something to watch.
  for (const n of salesNotices(all, now)) if (n.code !== "accepted_not_shared") push("watch", line(n.code, n.records));
  push("done", line("cases_won", all.filter((r) => r.stage === "accepted" && stageSince(r) >= since)));
  return out;
}
/** The cases that break each rule now. */
export function findings(companyId, rules, now) {
  const all = records(companyId);
  return rules.map((rule) => ({ rule, records: all.filter((r) => breaksRule(rule, r, now)) })).filter((f) => f.records.length);
}
/** Everything a text about this case may state, read from the case itself. */
function factsFor(companyId, record, names = records(companyId).map((r) => r.customer).filter(Boolean), provider = company(companyId)) {
  const amount = record.amountCents != null ? [record.amountCents / 100, Math.trunc(record.amountCents / 100)] : [];
  return groundingFacts({ dates: [stageSince(record), openedAt(record)], texts: [record.title, record.customer, provider, "EUR VAT"], amounts: amount, vocabulary: names });
}
const KIND = { followup_within: "followup", answer_within: "reply", next_date_within: "plan_followup" };
/** Counts the texts and facts built, so a test can hold a pass to building only what it inserts. */
export const stats = { built: 0 };
/** The cases and what every text may name, read once for a whole pass. */
export function context(companyId) {
  const all = records(companyId);
  return { companyId, all, byId: new Map(all.map((r) => [r.id, r])), names: all.map((r) => r.customer).filter(Boolean), provider: company(companyId) };
}
/**
 * What a proposal answers: the fields its text or its date is written from (stage, next follow-up
 * day, amount, label, and for a text the last contact). A dismissal holds while they stay the same;
 * a change of one of them asks again. The case's last edit is not one of them: filing a text about
 * the case does not bring back a dismissed date.
 */
const labelOf = (r) => `${r.customer} · ${r.title}`.slice(0, 160);
export const stateOf = (kind, record) => JSON.stringify([record.stage, record.nextAt ?? null, record.amountCents ?? null, labelOf(record), kind === "plan_followup" ? null : lastContact(record)]);
/** The state as code before this one kept it: a number. Read so that a decision taken then still holds. */
const legacyState = (kind, record) => (kind === "plan_followup" ? 0 : lastContact(record));
export const sameState = (kind, record, state) => (typeof state === "number" ? state === legacyState(kind, record) : state === stateOf(kind, record));
/**
 * The text a proposal was written as, kept as a fingerprint: everything the wording reads (tax basis,
 * case type, title, days, the company's name) is in it, so a change of any of them is seen at
 * approval even when the state above stays the same.
 */
const writtenOf = (notice) => createHash("sha256").update(`${notice.subject}\n${notice.text}`).digest("hex").slice(0, 16);
function sameText(ctx, action, record) {
  const p = action.payload || {}, again = salesNotice(action.kind, record, ctx.provider, p.locale || "fr");
  if (p.written) return p.written === writtenOf(again);
  // Written before the fingerprint was kept: its subject, and its text while it is still the template's.
  return (p.subject == null || p.subject === again.subject) && (action.drafter !== "template" || action.draft == null || action.draft === again.text);
}
/**
 * What the acting rules call for now: one candidate per case and kind. A candidate carries what
 * deciding needs; its text and facts are built by `build()`, only for the candidates inserted.
 */
export function candidates(ctx, rules, now, locale) {
  const out = [], acting = rules.filter((r) => r.params.act);
  for (const rule of acting)
    for (const record of ctx.all) {
      if (!breaksRule(rule, record, now)) continue;
      const kind = KIND[rule.rule];
      const payload = { label: labelOf(record), customer: record.customer, rule: { rule: rule.rule, params: rule.params }, expected: record.nextAt ?? null };
      out.push({ kind, key: `sales:${kind}:${record.id}`, state: stateOf(kind, record), recordId: record.id, ruleId: rule.id, rule, payload,
        build: () => {
          stats.built++;
          if (kind === "plan_followup") return { payload: { ...payload, nextAt: plannedFollowup(rule, record, now) } };
          const text = salesNotice(kind, record, ctx.provider, locale);
          return { payload: { ...payload, subject: text.subject, locale, written: writtenOf(text) }, text: text.text, facts: factsFor(ctx.companyId, record, ctx.names, ctx.provider) };
        } });
    }
  return out;
}
/**
 * Whether a waiting proposal still has its reason, as it was written: the case still breaks the
 * instruction, the instruction says what it said then, and the fields the proposal was written from
 * have not changed. Otherwise it is withdrawn, and prepared again from the records as they are.
 */
export function stands(ctx, action, rules, now) {
  const record = ctx.byId.get(action.recordId), rule = rules.find((r) => r.id === action.ruleId && r.params.act);
  if (!record || !rule || !breaksRule(rule, record, now)) return false;
  if (action.payload?.rule && JSON.stringify(action.payload.rule.params) !== JSON.stringify(rule.params)) return false;
  if (action.payload?.state != null && !sameState(action.kind, record, action.payload.state)) return false;
  // A text is held to what it would say now: a basis corrected to TTC, or an enquiry become a complaint, writes it again.
  return action.kind === "plan_followup" || sameText(ctx, action, record);
}
/** The day a waiting date proposal should say now: the one it holds while that is still ahead, else a fresh one. */
export function refreshed(ctx, action, rules, now) {
  if (action.kind !== "plan_followup" || (action.payload.nextAt || 0) > now) return null;
  const record = ctx.byId.get(action.recordId), rule = rules.find((r) => r.id === action.ruleId);
  return record && rule ? plannedFollowup(rule, record, now) : null;
}
/** The instruction's own period, from a day: a proposal set aside is asked again once it has passed. */
export const periodAfter = (rule, from) => delayAfter(rule.params, from);
export const facts = (companyId, action) => factsFor(companyId, records(companyId).find((r) => r.id === action.recordId) || {});
/** Carries an approved action out through the functions a person's click uses. */
export function perform(companyId, action, by) {
  const p = action.payload;
  if (action.kind === "plan_followup") { sales.planFollowup(companyId, { id: action.recordId, nextAt: p.nextAt, expected: p.expected }); return { nextAt: p.nextAt, previous: p.expected }; }
  sales.fileMessage(companyId, { id: action.recordId, kind: action.kind, subject: p.subject, text: action.draft, by, grounded: action.grounded });
  return { filed: true, sent: false };
}
/** Takes a planned date back, as long as nobody changed it since. */
export function undo(companyId, action) {
  sales.planFollowup(companyId, { id: action.recordId, nextAt: action.result?.previous ?? null, expected: action.result?.nextAt });
}
/**
 * A sentence read for this team: `reading` is the model's checked reading or null, `decided` the
 * owner's own answer to "accepted, refused or not yet", `fresh` their word that it is a new case.
 * Returns what `salesDesk.readSentence` returns: proposals, questions for the owner, or nothing.
 */
export function read(companyId, text, corrections, now, { fresh = false, reading = null, decided = null } = {}) {
  const snap = sales.snapshot(companyId);
  return readSentence(text, { reading, decided, fresh, records: snap.records, clients: snap.clients, customers: [...new Set(snap.records.map((r) => r.customer))], corrections, now });
}
/** Files a confirmed proposal as a case, keeping the owner's sentence as its origin. */
export function file(companyId, fields, text) {
  if (fields.recordId) {
    const old = records(companyId).find((r) => r.id === fields.recordId);
    if (!old) throw new Error("Sales record not found.");
    const saved = sales.saveRecord(companyId, updateInput(old, fields));
    return { type: "case", id: saved.id, label: ref(saved).label, stage: saved.stage };
  }
  const saved = sales.saveFromSentence(companyId, caseInput(fields), text);
  return { type: "case", id: saved.id, label: ref(saved).label };
}
/** What a correction teaches: the words read for the customer, and the customer the owner meant. */
export function learn(proposed, fields) {
  const read = proposed?.customer, meant = String(fields?.customer || "").trim();
  // Only a name read from the sentence can be corrected: a name already applied from a correction, or none at all, teaches nothing.
  if (!read || !meant || !["sentence", "history", "file"].includes(read.source?.kind)) return [];
  const heard = String(read.source.quote || read.value || "").trim();
  return heard && heard.toLowerCase() !== meant.toLowerCase() ? [{ field: "customer", heard, meant }] : [];
}
export const questionData = (companyId) => { const all = records(companyId); return { cases: all, customers: [...new Set(all.map((r) => r.customer))] }; };
/** Where the team stands against what it exists for, read from its cases. */
export const outcome = (companyId, { now }) => salesOutcome(records(companyId), now);
