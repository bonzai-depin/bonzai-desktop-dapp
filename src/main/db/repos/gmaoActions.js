import { providerName } from "../../../shared/providerName.js";
import { randomUUID } from "node:crypto";
import { get } from "../connection.js";
import { owned } from "./gmaoIntegrity.js";
import * as gmao from "./gmao.js";
import * as audit from "./audit.js";
import * as companyRegister from "./companyRegister.js";
import * as automation from "./gmaoAutomation.js";
import { actionFor, inDueMonth } from "../../../shared/maintenancePolicies.js";
import { proposeSlot } from "../../../shared/maintenanceSlots.js";
import * as availabilityRepo from "./gmaoAvailability.js";
import { normalizeLocation, travelBetween } from "../../../shared/siteTravel.js";
import { checkGrounding, groundingFacts } from "../../../shared/grounding.js";
import { unchangedStreak } from "../../../shared/earnedRule.js";
import { denialReason } from "../../../shared/denialReason.js";
import { slotProblem } from "../../../shared/proposalDay.js";
import { workOrderZone } from "./companyZone.js";
import { standingMailOf } from "./actionConsequences.js";

/**
 * What a standing instruction prepares once the owner told it to act: an acknowledgement for a
 * request, a slot for it, a date for a preventive visit. Each is a proposal with its evidence and
 * one decision. A kind the owner approved unchanged often enough can be allowed to go without
 * asking, for every client or for one; text that states something the records do not carry never
 * goes that way.
 */
export const ACTION_KINDS = Object.freeze(["acknowledge", "slot", "visit", "announce"]);
// A proposal made to a client about further work is commercial: it is prepared, never let go alone.
const DRAFT_ONLY = Object.freeze(["followup_offer"]);
export const ACTION_STREAK = 10;
// Kinds that only move the team's own calendar can be taken back; a notice prepared for a client cannot.
const REVERSIBLE = new Set(["slot", "visit"]);
const db = () => get().db;
const team = (id) => { if (!db().prepare("SELECT 1 FROM companies WHERE id=?").get(id)) throw new Error("Team not found."); };
const who = (value) => { const name = String(value || "").trim().slice(0, 120); if (!name) throw new Error("Name who approves this."); return name; };
const parse = (v, fallback) => { try { return JSON.parse(v) ?? fallback; } catch { return fallback; } };
// What the owner said when they refused an action: none without a reason (older refusals carry none).
const refusal = (r) => (r.decision === "owner_dismissed" && parse(r.result, null)?.reason ? { reason: parse(r.result, null).reason, by: r.decided_by || null, at: r.decided_at || null } : null);
const view = (r) => {
  const p = parse(r.payload, {});
  return {
    id: r.id, kind: r.kind, workOrderId: r.work_order_id, clientId: r.client_id, policyId: r.policy_id, status: r.status,
    label: p.label, subject: p.subject || null, recipient: p.recipient || null, locale: p.locale || null,
    scheduledAt: p.scheduledAt || null, slot: p.slot || null, deadline: p.deadline || null, late: !!p.late, load: p.load ?? null, sameSite: p.sameSite ?? null, ...(p.travelMinutes != null ? { travelMinutes: p.travelMinutes } : {}), policy: p.policy || null,
    draft: r.draft, drafter: r.drafter, grounded: !!r.grounded, issues: parse(r.issues, []),
    decision: r.decision, decidedBy: r.decided_by, decidedAt: r.decided_at, result: parse(r.result, null), reversible: REVERSIBLE.has(r.kind), createdAt: r.created_at,
    declined: refusal(r) || p.declined || null,
  };
};
const row = (companyId, id) => {
  const r = db().prepare("SELECT * FROM gmao_actions WHERE company_id=? AND id=?").get(companyId, id);
  if (!r) throw new Error("Proposed action not found.");
  return r;
};

/** Everything a draft about this work order may state, read from its own records. */
function factsFor(companyId, order, extra = {}) {
  const site = db().prepare("SELECT name, client_id FROM gmao_sites WHERE id=?").get(order.site_id);
  const client = site?.client_id ? db().prepare("SELECT name FROM gmao_clients WHERE id=?").get(site.client_id) : null;
  const company = db().prepare("SELECT name FROM companies WHERE id=?").get(companyId);
  const asset = order.asset_id ? db().prepare("SELECT asset_code, equipment_type, brand, model_reference FROM gmao_assets WHERE id=?").get(order.asset_id) : null;
  const names = (sql) => db().prepare(sql).all(companyId).map((r) => r.name).filter(Boolean);
  return groundingFacts({
    dates: [order.received_at || order.reported_at, order.scheduled_at, order.preventive_due_at, ...(extra.dates || [])],
    texts: [order.work_order_number, order.client_oi_number, order.title, order.location_detail, order.requester_name, order.assignee_human, site?.name, client?.name, company?.name, providerName(company?.name), asset?.asset_code, asset?.equipment_type, asset?.brand, asset?.model_reference, ...(extra.texts || [])],
    amounts: extra.amounts || [],
    // Every other client, site, machine and person the team knows: naming one of them here is a fabrication.
    vocabulary: [
      ...names("SELECT name FROM gmao_clients WHERE company_id=?"), ...names("SELECT name FROM gmao_sites WHERE company_id=?"), ...names("SELECT asset_code AS name FROM gmao_assets WHERE company_id=? LIMIT 5000"),
      ...names("SELECT DISTINCT assignee_human AS name FROM gmao_work_orders WHERE company_id=? AND assignee_human IS NOT NULL"),
      ...names("SELECT DISTINCT requester_name AS name FROM gmao_work_orders WHERE company_id=? AND requester_name IS NOT NULL"),
    ],
  });
}
const pad = (n) => String(n).padStart(2, "0");
/** The acknowledgement as fixed wording over the record: what is offered when no model drafted one. */
function acknowledgement(companyId, order, locale) {
  const fr = locale !== "en", site = db().prepare("SELECT name FROM gmao_sites WHERE id=?").get(order.site_id)?.name || "";
  const company = providerName(db().prepare("SELECT name FROM companies WHERE id=?").get(companyId)?.name);
  const d = new Date(order.received_at || order.reported_at), reference = order.client_oi_number || order.work_order_number;
  const date = fr ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return fr
    ? { subject: `Prise en compte de votre demande ${reference}`, text: `Bonjour,\n\nNous confirmons la réception de votre demande ${reference} (${order.title}) pour le site ${site}, reçue le ${date}. Nous revenons vers vous pour vous communiquer la date d’intervention.\n\nCordialement,\n${company}` }
    : { subject: `Your request ${reference} has been received`, text: `Hello,\n\nWe confirm that your request ${reference} (${order.title}) for the site ${site}, received on ${date}, has been taken in hand. We will come back to you with the date of the visit.\n\nRegards,\n${company}` };
}
/**
 * Whether a freshly prepared action may be carried out without asking: the owner let this kind go
 * for this client, the proposal is newer than that permission, and every fact in its text stands.
 */
export const goesWithoutAsking = (action, standing) => !!standing && action.grounded === true && !(action.createdAt < standing.enabledAt);
/** The announcement of a planned visit: the reference, the site, the day and the hour, as recorded. */
function announcement(companyId, order, locale) {
  const fr = locale !== "en", site = db().prepare("SELECT name FROM gmao_sites WHERE id=?").get(order.site_id)?.name || "";
  const company = providerName(db().prepare("SELECT name FROM companies WHERE id=?").get(companyId)?.name);
  const d = new Date(order.scheduled_at), reference = order.client_oi_number || order.work_order_number;
  const date = fr ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const time = fr ? `${pad(d.getHours())}h${pad(d.getMinutes())}` : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return fr
    ? { subject: `Intervention ${reference} : visite prévue le ${date}`, text: `Bonjour,\n\nL’intervention ${reference} (${order.title}) sur le site ${site} est prévue le ${date} à ${time}.\n\nCordialement,\n${company}` }
    : { subject: `Work order ${reference}: visit planned on ${date}`, text: `Hello,\n\nThe visit for ${reference} (${order.title}) on the site ${site} is planned on ${date} at ${time}.\n\nRegards,\n${company}` };
}
/** What a finding left to do, offered to the client in the words of the record. */
function followupOffer(companyId, order, finding, locale) {
  const fr = locale !== "en", site = db().prepare("SELECT name FROM gmao_sites WHERE id=?").get(order.site_id)?.name || "";
  const company = providerName(db().prepare("SELECT name FROM companies WHERE id=?").get(companyId)?.name);
  const reference = order.client_oi_number || order.work_order_number, label = finding.label || order.title;
  const state = fr ? (finding.outcome === "out_of_service" ? "hors service" : "en fonctionnement dégradé") : finding.outcome === "out_of_service" ? "out of service" : "in a degraded state";
  return fr
    ? { subject: `Suite à l’intervention ${reference}`, text: `Bonjour,\n\nLors de l’intervention ${reference} sur le site ${site}, l’équipement ${label} a été laissé ${state}.${finding.nextAction ? ` Action à prévoir : ${finding.nextAction}.` : ""} Souhaitez-vous que nous planifions cette intervention ?\n\nCordialement,\n${company}` }
    : { subject: `Following work order ${reference}`, text: `Hello,\n\nDuring the visit for ${reference} on the site ${site}, the equipment ${label} was left ${state}.${finding.nextAction ? ` Work to plan: ${finding.nextAction}.` : ""} Would you like us to schedule it?\n\nRegards,\n${company}` };
}
/** The fixed wording of a drafted notice and the facts it may state, by kind. */
function templateFor(companyId, kind, order, payload, locale) {
  if (kind === "acknowledge") return { ...acknowledgement(companyId, order, locale), facts: factsFor(companyId, order) };
  if (kind === "announce") return { ...announcement(companyId, order, locale), facts: factsFor(companyId, order) };
  const record = db().prepare("SELECT data FROM gmao_case_records WHERE company_id=? AND id=?").get(companyId, payload.recordId), finding = parse(record?.data, {});
  return { ...followupOffer(companyId, order, finding, locale), facts: factsFor(companyId, order, { texts: [finding.label, finding.nextAction, finding.building, finding.room] }) };
}
const autonomyRow = (companyId, kind, clientId) =>
  db().prepare("SELECT * FROM gmao_action_autonomy WHERE company_id=? AND kind=? AND client_id IN ('', ?) ORDER BY client_id DESC LIMIT 1").get(companyId, kind, clientId || "");

/** Carries an approved action out through the same functions a person's click uses. */
// The notification each message kind is filed as: its type names the moment a contract may announce by itself.
const NOTICE_TYPES = Object.freeze({ acknowledge: "triaged", announce: "assigned-announce", followup_offer: "followup" });
/**
 * `{ client, channels }` when approving this proposed message sends it at once under its contract's standing
 * approval (a text that states what the records do not carry still waits), else null: the card says which.
 */
export function mailsAtOnce(companyId, action = {}) {
  const type = action.draft != null ? NOTICE_TYPES[action.kind] : null;
  return type ? standingMailOf(companyId, action.workOrderId || action.work_order_id, type) : null;
}
function perform(companyId, action, by) {
  const p = parse(action.payload, {});
  // A value the company register holds back is not written to a work order nor sent to a client: the action stays a
  // proposal with the reason (review 14 R3), and the owner's approval is refused with it.
  companyRegister.check(companyId, { payload: p, draft: action.draft });
  if (action.draft != null) {
    if (action.kind === "acknowledge") gmao.transitionWorkOrder(companyId, action.work_order_id, "triaged", { actorRole: "Owner", actorName: by, note: "Consigne permanente : demande prise en compte", notifyCustomer: false });
    // The notice waits in the outbox; it leaves by itself only where the contract lets that moment's
    // status messages go. An offer of further work names no such moment: it always waits for a person.
    const type = NOTICE_TYPES[action.kind];
    const notice = gmao.saveNotification(companyId, { workOrderId: action.work_order_id, notificationType: `${type}-${action.id}`, subject: p.subject, message: action.draft,
      metadata: { actionId: action.id, drafter: action.drafter, grounded: !!action.grounded, ...(action.kind === "announce" ? { scheduledAt: p.slot } : {}) } });
    return { notificationId: notice.id, recipient: notice.recipient || null };
  }
  gmao.updateWorkOrder(companyId, action.work_order_id, { scheduledAt: p.scheduledAt, actorName: by, note: "Consigne permanente : créneau proposé retenu" });
  return { scheduledAt: p.scheduledAt };
}
const settle = (companyId, action, fields) => {
  const now = Date.now();
  db().prepare("UPDATE gmao_actions SET status=?, decision=?, decided_by=?, decided_at=?, result=?, updated_at=? WHERE company_id=? AND id=?")
    .run(fields.status, fields.decision, fields.by || null, now, JSON.stringify(fields.result ?? null), now, companyId, action.id);
  audit.append(companyId, { kind: "gmao", action: "gmao.action", status: fields.decision, note: action.kind, actionId: action.id, workOrderId: action.work_order_id, approvedBy: fields.by || null, grounded: !!action.grounded, result: fields.result ?? null });
};

/**
 * Reads the acting instructions against the open work and keeps the proposals in step: new ones
 * are prepared, those whose reason is gone are withdrawn, and a kind the owner let go is carried
 * out at once. Deterministic; safe to run as often as the brief is opened.
 */
export function propose(companyId, { now = Date.now(), locale = null } = {}) {
  team(companyId);
  const acting = automation.policies(companyId).filter((p) => p.enabled && p.params.act === true);
  const known = new Map(db().prepare("SELECT * FROM gmao_actions WHERE company_id=? AND kind IN ('acknowledge','slot','visit','announce')").all(companyId).map((r) => [r.request_key, r]));
  const told = automation.announced(companyId);
  const out = { proposed: 0, applied: 0, withdrawn: 0 };
  if (!acting.length && ![...known.values()].some((r) => r.status === "proposed")) return out;
  const clientOfSite = new Map(db().prepare("SELECT id, client_id FROM gmao_sites WHERE company_id=?").all(companyId).map((s) => [s.id, s.client_id]));
  const orders = db().prepare("SELECT * FROM gmao_work_orders WHERE company_id=? AND status NOT IN ('completed','cancelled')").all(companyId);
  const wanted = new Map();
  for (const policy of acting)
    for (const o of orders) {
      const clientId = clientOfSite.get(o.site_id) || null;
      if (policy.clientId && policy.clientId !== clientId) continue;
      const a = actionFor(policy, { type: o.type, status: o.status, receivedAt: o.received_at, reportedAt: o.reported_at, scheduledAt: o.scheduled_at, preventiveDueAt: o.preventive_due_at, announcedFor: told.get(o.id) || null, internal: String(o.request_key || "").startsWith("followup:") }, now);
      if (!a) continue;
      // An announcement is about one date: a visit moved since gets a new one.
      const key = `${a.kind}:${o.id}${a.slot ? `:${a.slot}` : ""}`, prior = wanted.get(key);
      // Two instructions on one work order: the client's own wins, then the tighter deadline.
      if (!prior || (policy.clientId && !prior.policy.clientId) || (!!policy.clientId === !!prior.policy.clientId && a.deadline < prior.deadline)) wanted.set(key, { ...a, order: o, policy, clientId });
    }
  const tx = db().transaction(() => {
    for (const r of known.values())
      if (r.status === "proposed" && !wanted.has(r.request_key)) {
        db().prepare("UPDATE gmao_actions SET status='withdrawn', updated_at=? WHERE id=?").run(now, r.id);
        out.withdrawn++;
      }
    // What is planned already, and what this run proposes, so two proposals do not pile on one day.
    const visits = orders.filter((o) => o.scheduled_at).map((o) => ({ at: o.scheduled_at, siteId: o.site_id }));
    // A day is proposed only when its technician is there (or, with nobody assigned, when someone is).
    const off = availabilityRepo.offFor(companyId), crew = availabilityRepo.technicianNames(companyId);
    const isoDay = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
    const there = (name, ms) => !["day", "morning"].includes(off(name, isoDay(ms)));
    const availableFor = (o) => (ms) => { const who = String(o.assignee_human || "").trim(); return who ? there(who, ms) : !crew.length || crew.some((name) => there(name, ms)); };
    // Travel is estimated on this device from the positions the owner entered; with none known it is not stated.
    const located = new Map(db().prepare("SELECT id, metadata FROM gmao_sites WHERE company_id=?").all(companyId).map((x) => [x.id, normalizeLocation(parse(x.metadata, {})?.location)]));
    const between = travelBetween(located), travel = (a, b) => (located.get(a) && located.get(b) ? between(a, b) : null);
    for (const r of known.values()) if (r.status === "proposed" && wanted.has(r.request_key) && parse(r.payload, {}).scheduledAt > now) visits.push({ at: parse(r.payload, {}).scheduledAt, siteId: wanted.get(r.request_key).order.site_id });
    const language = locale ? (String(locale).startsWith("fr") ? "fr" : "en") : parse(db().prepare("SELECT payload FROM gmao_actions WHERE company_id=? AND kind='acknowledge' ORDER BY created_at DESC LIMIT 1").get(companyId)?.payload, {}).locale || "fr";
    // The owner's latest refusal of this kind of action for a work order, with its reason (review 25): the next one
    // proposed for that work order carries it, so the brief shows it and the model call that rewords it reads it.
    const refused = new Map();
    for (const r of known.values()) {
      const said = refusal(r), at = `${r.kind}:${r.work_order_id}`;
      if (said && !(refused.get(at)?.at > said.at)) refused.set(at, said);
    }
    for (const [key, w] of wanted) {
      const old = known.get(key), o = w.order;
      // Decided once, by the owner or under a standing approval: it is not proposed again.
      if (old && !["proposed", "withdrawn"].includes(old.status)) continue;
      const before = old ? parse(old.payload, {}) : null;
      if (old?.status === "proposed" && (!["slot", "visit"].includes(w.kind) || before.scheduledAt > now)) continue;
      const payload = { label: `${o.client_oi_number || o.work_order_number} · ${o.title}`.slice(0, 160), deadline: w.deadline, late: now > w.deadline, policy: { rule: w.policy.rule, ...w.policy.params, scoped: !!w.policy.clientId } };
      if (refused.has(`${w.kind}:${o.id}`)) payload.declined = refused.get(`${w.kind}:${o.id}`);
      let draft = null, check = { grounded: true, issues: [] };
      if (["acknowledge", "announce"].includes(w.kind)) {
        if (w.slot) payload.slot = w.slot;
        const text = templateFor(companyId, w.kind, o, payload, language);
        Object.assign(payload, { subject: text.subject, locale: language, recipient: db().prepare("SELECT email FROM gmao_clients WHERE id=?").get(w.clientId)?.email || null });
        draft = text.text;
        check = checkGrounding(`${text.subject}\n${draft}`, text.facts);
      } else {
        const slot = proposeSlot({ now, notBefore: w.notBefore || 0, deadline: w.deadline, visits, siteId: o.site_id, prefer: w.kind === "visit" ? "even" : "earliest", fits: w.kind === "visit" ? (ms) => inDueMonth({ preventiveDueAt: o.preventive_due_at }, ms) : undefined, available: availableFor(o), travel: (a, b) => travel(a, b) ?? Infinity });
        if (!slot) continue;
        Object.assign(payload, { scheduledAt: slot.at, late: slot.late, load: slot.load, sameSite: slot.sameSite, ...(Number.isFinite(slot.travelMinutes) ? { travelMinutes: slot.travelMinutes } : {}) });
        visits.push({ at: slot.at, siteId: o.site_id });
      }
      const id = old?.id || randomUUID();
      db().prepare(`INSERT INTO gmao_actions(id,company_id,kind,request_key,work_order_id,client_id,policy_id,payload,draft,drafter,grounded,issues,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'proposed',?,?)
        ON CONFLICT(id) DO UPDATE SET payload=excluded.payload, draft=excluded.draft, drafter=excluded.drafter, grounded=excluded.grounded, issues=excluded.issues, policy_id=excluded.policy_id, status='proposed', updated_at=excluded.updated_at`)
        .run(id, companyId, w.kind, key, o.id, w.clientId, w.policy.id, JSON.stringify(payload), draft, draft ? "template" : null, check.grounded ? 1 : 0, JSON.stringify(check.issues), now, now);
      out.proposed++;
      // Let go without asking only when the owner said so for this kind and client, since then, and only if every fact stands.
      const standing = autonomyRow(companyId, w.kind, w.clientId);
      if (!goesWithoutAsking({ grounded: check.grounded, createdAt: old?.created_at ?? now }, standing && { enabledAt: standing.enabled_at })) continue;
      const action = row(companyId, id);
      try {
        const result = perform(companyId, action, standing.enabled_by);
        settle(companyId, action, { status: "done", decision: "auto", by: standing.enabled_by, result });
        out.applied++;
        out.proposed--;
      } catch (e) {
        // What a rule of the work order refuses stays a proposal, with the reason, for a person.
        db().prepare("UPDATE gmao_actions SET payload=? WHERE id=?").run(JSON.stringify({ ...payload, refused: String(e?.message || e).slice(0, 300) }), id);
      }
    }
  });
  tx();
  return out;
}

/** The proposals waiting for the owner, and what went without asking since `since`. */
export function waiting(companyId, { clientId = null } = {}) {
  return db().prepare("SELECT * FROM gmao_actions WHERE company_id=? AND status='proposed' AND (? IS NULL OR client_id=?) ORDER BY json_extract(payload,'$.deadline'), created_at LIMIT 500").all(companyId, clientId, clientId)
    .map((r) => ({ ...view(r), refused: parse(r.payload, {}).refused || null }));
}
// What went without asking here: a decision imported with a restored copy was taken in the original, never here.
/**
 * What the owner refused since a moment, with the reason they gave, for the brief's history (review 25): prepared
 * messages and slots, reports, quotes from findings, the proposed week and the slot offered for a late work order.
 */
export function declined(companyId, { clientId = null, since = 0 } = {}) {
  return db().prepare(`SELECT a.*, w.client_oi_number, w.work_order_number, w.title FROM gmao_actions a LEFT JOIN gmao_work_orders w ON w.id=a.work_order_id
    WHERE a.company_id=? AND a.decision='owner_dismissed' AND json_extract(a.result,'$.reason') IS NOT NULL AND json_extract(a.payload,'$.imported') IS NULL AND a.decided_at>=? AND (? IS NULL OR a.client_id=?)
    ORDER BY a.decided_at DESC LIMIT 200`).all(companyId, since, clientId, clientId).map((r) => {
    const p = parse(r.payload, {}), order = r.work_order_number ? `${r.client_oi_number || r.work_order_number} · ${r.title}`.slice(0, 160) : null;
    return { type: "declined", id: r.id, kind: r.kind, workOrderId: r.work_order_id, label: p.label || order, week: p.week || null, declined: refusal(r) };
  });
}

export function carriedOut(companyId, { clientId = null, since = 0 } = {}) {
  return db().prepare("SELECT * FROM gmao_actions WHERE company_id=? AND status='done' AND decision='auto' AND json_extract(payload,'$.imported') IS NULL AND decided_at>=? AND (? IS NULL OR client_id=?) ORDER BY decided_at DESC LIMIT 200").all(companyId, since, clientId, clientId).map(view);
}

/**
 * Replaces the text of a proposed notice, by the owner or by a model, and checks it again against
 * the records. A text that fails stays a proposal the owner must read; it is never marked ready.
 */
export function setDraft(companyId, input = {}) {
  const r = row(companyId, input.id);
  if (r.status !== "proposed" || r.draft == null) throw new Error("This proposal carries no text to rewrite.");
  if (!["owner", "model", "template"].includes(input.drafter)) throw new Error("Say who wrote this text.");
  const order = owned("gmao_work_orders", companyId, r.work_order_id), p = parse(r.payload, {});
  const base = templateFor(companyId, r.kind, order, p, p.locale);
  // Going back to the fixed wording is always possible: it is rebuilt from the records as they are now.
  const text = input.drafter === "template" ? base.text : String(input.text || "").trim().slice(0, 4000);
  if (!text) throw new Error("The message is empty.");
  const check = checkGrounding(`${p.subject}\n${text}`, base.facts);
  db().prepare("UPDATE gmao_actions SET draft=?, drafter=?, grounded=?, issues=?, updated_at=? WHERE id=?").run(text, input.drafter, check.grounded ? 1 : 0, JSON.stringify(check.issues), Date.now(), r.id);
  return view(row(companyId, r.id));
}

/**
 * Prepares, for the owner to decide, a message offering the client the work a finding left to do.
 * Once per finding; it is a proposal like any other and tells the client nothing by itself.
 */
export function offerFollowup(companyId, { recordId, locale = "fr" } = {}) {
  const record = owned("gmao_case_records", companyId, recordId), order = owned("gmao_work_orders", companyId, record.work_order_id);
  const key = `followup_offer:${recordId}`, old = db().prepare("SELECT id FROM gmao_actions WHERE company_id=? AND request_key=?").get(companyId, key);
  if (old) return view(row(companyId, old.id));
  const clientId = db().prepare("SELECT client_id FROM gmao_sites WHERE id=?").get(order.site_id)?.client_id || null, language = String(locale).startsWith("fr") ? "fr" : "en";
  const payload = { label: `${order.client_oi_number || order.work_order_number} · ${order.title}`.slice(0, 160), recordId, locale: language, recipient: (clientId && db().prepare("SELECT email FROM gmao_clients WHERE id=?").get(clientId)?.email) || null };
  const text = templateFor(companyId, "followup_offer", order, payload, language), check = checkGrounding(`${text.subject}\n${text.text}`, text.facts), id = randomUUID(), now = Date.now();
  db().prepare("INSERT INTO gmao_actions(id,company_id,kind,request_key,work_order_id,client_id,payload,draft,drafter,grounded,issues,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,'proposed',?,?)")
    .run(id, companyId, "followup_offer", key, order.id, clientId, JSON.stringify({ ...payload, subject: text.subject }), text.text, "template", check.grounded ? 1 : 0, JSON.stringify(check.issues), now, now);
  return view(row(companyId, id));
}

/** The owner's decision on one proposal: approve it as it stands, approve it changed, or dismiss it. */
export function decide(companyId, input = {}) {
  const r = row(companyId, input.id);
  if (r.status !== "proposed") throw new Error("This proposal was already decided.");
  if (input.confirmed !== true) throw new Error("Confirm the decision.");
  if (input.decision === "dismiss") {
    // A denial keeps the owner's reason with the decision, for the team and the log; there is none without one.
    const reason = denialReason(input.reason);
    settle(companyId, r, { status: "dismissed", decision: "owner_dismissed", by: input.decidedBy, result: { reason } });
    return view(row(companyId, r.id));
  }
  if (input.decision !== "approve") throw new Error("Approve or dismiss the proposal.");
  return db().transaction(() => {
    let action = r, edited = r.drafter === "owner", typed = false;
    if (r.draft != null && input.draft != null && String(input.draft).trim() !== r.draft) {
      setDraft(companyId, { id: r.id, text: input.draft, drafter: "owner" });
      action = row(companyId, r.id);
      edited = typed = true;
    }
    // The rule the approval card applies too (shared/proposalDay.js): still to come, and within a year, for the slot
    // that would be booked, whether or not the owner changed it (review 28), read in the work order's contract's zone
    // (review 30), as the card is.
    if (r.draft == null) {
      const problem = slotProblem(input.scheduledAt ?? parse(r.payload, {}).scheduledAt, Date.now(), workOrderZone(companyId, r.work_order_id));
      if (problem) throw new Error(problem === "far" ? "Choose a slot within a year." : "Choose a slot in the future.");
    }
    if (r.draft == null && input.scheduledAt != null && input.scheduledAt !== parse(r.payload, {}).scheduledAt) {
      db().prepare("UPDATE gmao_actions SET payload=? WHERE id=?").run(JSON.stringify({ ...parse(r.payload, {}), scheduledAt: input.scheduledAt, late: !!parse(r.payload, {}).deadline && input.scheduledAt > parse(r.payload, {}).deadline }), r.id);
      action = row(companyId, r.id);
      edited = true;
    }
    // A text that states what the records do not carry goes out only after a person said they read
    // it, or typed it themselves just now. Either way it stays marked, and never leaves by itself.
    if (!action.grounded && input.read !== true && !typed) throw new Error("Read this message before approving it: it states something the records do not carry.");
    const result = perform(companyId, action, String(input.decidedBy || "").trim().slice(0, 120) || undefined);
    settle(companyId, action, { status: "done", decision: edited ? "owner_edited" : !action.grounded ? "owner_read" : "owner_unchanged", by: input.decidedBy, result: { ...result, grounded: !!action.grounded } });
    return view(row(companyId, r.id));
  })();
}

/**
 * Takes back a slot the team's calendar received from a proposal, as long as nobody moved it since.
 * Undoing one that went without asking also stops that kind from going without asking: the trust
 * it rested on was wrong.
 *
 * It is a person's act, taken under their name like every decision of the brief: the slot went without asking under
 * the name of whoever allowed it, and a take-back with no name left the log, the dossier's history and the end of
 * that permission saying nobody did it.
 */
export function undo(companyId, input = {}) {
  const r = row(companyId, input.id);
  if (input.confirmed !== true) throw new Error("Confirm the undo.");
  if (r.status !== "done" || !REVERSIBLE.has(r.kind)) throw new Error("This action cannot be undone here: correct it where it lives.");
  const order = owned("gmao_work_orders", companyId, r.work_order_id), at = parse(r.result, {})?.scheduledAt;
  if (["completed", "cancelled"].includes(order.status) || order.scheduled_at !== at) throw new Error("This slot was changed since: correct it in the planning.");
  const by = who(input.decidedBy);
  return db().transaction(() => {
    gmao.updateWorkOrder(companyId, r.work_order_id, { scheduledAt: null, actorName: by, note: "Créneau proposé annulé" });
    if (r.decision === "auto") {
      db().prepare("DELETE FROM gmao_action_autonomy WHERE company_id=? AND kind=? AND client_id IN ('', ?)").run(companyId, r.kind, r.client_id || "");
      audit.append(companyId, { kind: "gmao", action: "gmao.actionAutonomy", status: "disabled", note: r.kind, reason: "undo", approvedBy: by });
    }
    settle(companyId, r, { status: "undone", decision: "undone", by, result: parse(r.result, null) });
    return view(row(companyId, r.id));
  })();
}

/** The owner's most recent decisions on a kind, newest first, until one was not "approved unchanged". */
function streak(companyId, kind, clientId) {
  // A decision imported with a restored copy was taken in the original: it counts for nothing here.
  const decisions = db().prepare("SELECT decision FROM gmao_actions WHERE company_id=? AND kind=? AND (?='' OR client_id=?) AND json_extract(payload,'$.imported') IS NULL AND decision IN ('owner_unchanged','owner_edited','owner_read','owner_dismissed','undone') ORDER BY decided_at DESC, rowid DESC LIMIT 200").all(companyId, kind, clientId, clientId);
  return unchangedStreak(decisions);
}
/** How the owner decided each kind so far: approved as prepared, corrected, or turned down. */
function record(companyId, kind) {
  const n = Object.fromEntries(db().prepare("SELECT decision, count(*) n FROM gmao_actions WHERE company_id=? AND kind=? AND json_extract(payload,'$.imported') IS NULL AND decision IS NOT NULL GROUP BY decision").all(companyId, kind).map((r) => [r.decision, r.n]));
  return { unchanged: n.owner_unchanged || 0, corrected: (n.owner_edited || 0) + (n.owner_read || 0), rejected: (n.owner_dismissed || 0) + (n.undone || 0), alone: n.auto || 0 };
}
export function autonomy(companyId) {
  team(companyId);
  const rows = db().prepare("SELECT a.*, c.name AS client_name FROM gmao_action_autonomy a LEFT JOIN gmao_clients c ON c.id=a.client_id WHERE a.company_id=?").all(companyId);
  return ACTION_KINDS.map((kind) => {
    const scopes = rows.filter((r) => r.kind === kind).map((r) => ({ clientId: r.client_id || null, clientName: r.client_name || null, enabledAt: r.enabled_at, enabledBy: r.enabled_by }));
    const run = streak(companyId, kind, "");
    return { kind, streak: run, needed: ACTION_STREAK, scopes, offered: !scopes.some((s) => !s.clientId) && run >= ACTION_STREAK, earnable: true, record: record(companyId, kind) };
  }).concat(DRAFT_ONLY.map((kind) => ({ kind, streak: 0, needed: ACTION_STREAK, scopes: [], offered: false, earnable: false, record: record(companyId, kind) })));
}
export function setAutonomy(companyId, input = {}) {
  team(companyId);
  if (!ACTION_KINDS.includes(input.kind)) throw new Error("This kind of action always waits for your decision.");
  const clientId = input.clientId ? owned("gmao_clients", companyId, input.clientId).id : "";
  // Ending a permission is a person's act like granting it: the log names who ended it.
  if (!input.enabled) {
    const by = who(input.approvedBy);
    db().prepare("DELETE FROM gmao_action_autonomy WHERE company_id=? AND kind=? AND client_id=?").run(companyId, input.kind, clientId);
    audit.append(companyId, { kind: "gmao", action: "gmao.actionAutonomy", status: "disabled", note: input.kind, clientId: clientId || null, approvedBy: by });
    return autonomy(companyId);
  }
  if (input.confirmed !== true) throw new Error("Name who lets this kind of action go without asking and confirm it.");
  const by = who(input.approvedBy);
  if (streak(companyId, input.kind, clientId) < ACTION_STREAK) throw new Error("An action can go without asking after 10 approvals in a row without a change.");
  db().prepare("INSERT INTO gmao_action_autonomy(company_id,kind,client_id,enabled_at,enabled_by) VALUES(?,?,?,?,?) ON CONFLICT(company_id,kind,client_id) DO UPDATE SET enabled_at=excluded.enabled_at, enabled_by=excluded.enabled_by").run(companyId, input.kind, clientId, Date.now(), by);
  audit.append(companyId, { kind: "gmao", action: "gmao.actionAutonomy", status: "enabled", note: input.kind, clientId: clientId || null, approvedBy: by });
  return autonomy(companyId);
}
