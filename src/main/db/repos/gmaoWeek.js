import { randomUUID } from "node:crypto";
import { get } from "../connection.js";
import * as gmao from "./gmao.js";
import * as audit from "./audit.js";
import { denialReason } from "../../../shared/denialReason.js";
import * as availabilityRepo from "./gmaoAvailability.js";
import { comingWeek, proposeWeek, layOutWeek, CARRIED_OUT_SQL } from "../../../shared/maintenanceWeek.js";
import { normalizeLocation, travelBetween } from "../../../shared/siteTravel.js";
import { sitesZone } from "./companyZone.js";

/**
 * The coming week, proposed to the owner: open work with no slot, laid out by the fixed rules of
 * `maintenanceWeek.js`. The owner accepts it whole, changes days or technicians, or declines it.
 * Accepting only sets slots and technicians on the team's own planning. It sends nothing: telling
 * a client a visit date stays with the standing instructions and their approvals.
 *
 * The week, its days and its hours are read on the sites' clock (companyZone.js), never on the clock of the device
 * main runs on. Laid out on that one, a week proposed from Paris put a Fort-de-France visit at 08:00 Paris time,
 * 03:00 on site, and on a Sunday evening on site skipped the week about to start for the one after.
 */
const db = () => get().db;
const parse = (v, fallback) => { try { return JSON.parse(v) ?? fallback; } catch { return fallback; } };
const who = (value) => { const name = String(value || "").trim().slice(0, 120); if (!name) throw new Error("Name who approves this."); return name; };
const label = (o) => `${o.client_oi_number || o.work_order_number} · ${o.title}`.slice(0, 160);

function context(companyId, now) {
  if (!db().prepare("SELECT 1 FROM companies WHERE id=?").get(companyId)) throw new Error("Team not found.");
  const zone = sitesZone(companyId), week = comingWeek(now, zone);
  // Corrective work with no slot, and preventive visits due by the end of that week.
  const rows = db().prepare(`SELECT o.*, s.name AS site_name, s.client_id FROM gmao_work_orders o JOIN gmao_sites s ON s.id=o.site_id WHERE o.company_id=? AND o.status NOT IN (${CARRIED_OUT_SQL}) AND o.scheduled_at IS NULL AND (o.type!='preventive' OR (o.preventive_due_at IS NOT NULL AND o.preventive_due_at<?))`).all(companyId, week.end);
  const planned = db().prepare(`SELECT o.id, o.site_id, o.scheduled_at, o.duration_minutes, o.assignee_human, o.title, o.work_order_number, o.client_oi_number, s.name AS site_name FROM gmao_work_orders o JOIN gmao_sites s ON s.id=o.site_id WHERE o.company_id=? AND o.status NOT IN ('completed','cancelled') AND o.scheduled_at>=? AND o.scheduled_at<?`).all(companyId, week.start, week.end);
  const technicians = availabilityRepo.technicianNames(companyId), off = availabilityRepo.offFor(companyId);
  const orders = rows.map((o) => ({ id: o.id, siteId: o.site_id, nature: o.type === "preventive" ? "preventive" : "corrective", priority: o.priority, deadline: o.type === "preventive" ? null : o.intervention_due_at || null, dueAt: o.preventive_due_at || null, receivedAt: o.received_at || o.reported_at, durationMinutes: o.duration_minutes || 60, technician: String(o.assignee_human || "").trim() || null }));
  const existing = planned.map((o) => ({ id: o.id, at: o.scheduled_at, durationMinutes: o.duration_minutes || 60, technician: String(o.assignee_human || "").trim(), siteId: o.site_id }));
  // Travel is estimated here, from what the owner entered for each site. No address is sent anywhere.
  const locations = new Map(db().prepare("SELECT id, metadata FROM gmao_sites WHERE company_id=?").all(companyId).map((s) => [s.id, normalizeLocation(parse(s.metadata, {})?.location)]));
  const concerned = [...new Set([...rows, ...planned].map((o) => o.site_id))];
  return { week, zone, rows, planned, technicians, orders, existing, off, travel: travelBetween(locations), unlocated: concerned.filter((id) => !locations.get(id)).length, sites: concerned.length };
}
const decisionOf = (companyId, week) => db().prepare("SELECT * FROM gmao_actions WHERE company_id=? AND request_key=?").get(companyId, `week:${week.key}`) || null;
const describe = (c) => (p) => {
  const o = c.rows.find((r) => r.id === p.orderId);
  return { ...p, label: label(o), siteId: o.site_id, site: o.site_name, clientId: o.client_id, nature: o.type === "preventive" ? "preventive" : "corrective", priority: o.priority, durationMinutes: o.duration_minutes || 60, deadline: o.type === "preventive" ? null : o.intervention_due_at || null, dueAt: o.preventive_due_at || null };
};

/** The proposal for the coming week, with what is already planned that week and what does not fit. */
export function propose(companyId, { now = Date.now() } = {}) {
  const c = context(companyId, now), decided = decisionOf(companyId, c.week);
  const plan = proposeWeek({ now, zone: c.zone, orders: c.orders, existing: c.existing, technicians: c.technicians, travel: c.travel, off: c.off });
  const applied = decided?.status === "done" ? parse(decided.result, {}).applied || [] : [];
  return {
    week: c.week,
    // The clock the week was laid out on: the view reads every hour and day of it on this one.
    timeZone: c.zone,
    technicians: c.technicians,
    // Who is away that week, so the owner sees why a day stays empty.
    away: c.technicians.flatMap((technician) => c.week.days.flatMap((day) => { const part = c.off(technician, day); return part ? [{ technician, day, part }] : []; })),
    // How many of the week's sites have no position: between those, travel is the flat half hour.
    travel: { sites: c.sites, unlocated: c.unlocated },
    declined: decided?.status === "dismissed",
    // An accepted week can be taken back while its visits are still where it put them.
    accepted: decided?.status === "done" ? { count: applied.length, at: decided.decided_at, by: decided.decided_by, undoable: applied.some((a) => db().prepare("SELECT 1 FROM gmao_work_orders WHERE id=? AND company_id=? AND scheduled_at=? AND status NOT IN ('completed','cancelled')").get(a.orderId, companyId, a.at)) } : null,
    placed: plan.placed.map(describe(c)),
    left: plan.left.map((l) => ({ ...describe(c)({ orderId: l.orderId }), code: l.code })),
    planned: c.planned.map((o) => ({ orderId: o.id, at: o.scheduled_at, technician: String(o.assignee_human || "").trim(), label: label(o), site: o.site_name, durationMinutes: o.duration_minutes || 60 })).sort((a, b) => a.at - b.at),
  };
}

/**
 * Accepts the week: `picks` are the days and technicians the owner kept or changed. They are laid
 * out again by the fixed rules; if any does not fit, nothing is written and the reasons come back.
 *
 * A person's act, under their name, checked here and not only on the card (review 67): accepted with none, every
 * visit's history and the log said nobody had planned the week.
 */
export function accept(companyId, { picks, confirmed, decidedBy, now = Date.now() } = {}) {
  if (!confirmed) throw new Error("Confirmation is required.");
  const actor = who(decidedBy);
  const c = context(companyId, now), proposal = proposeWeek({ now, zone: c.zone, orders: c.orders, existing: c.existing, technicians: c.technicians, travel: c.travel, off: c.off });
  const plan = layOutWeek({ now, zone: c.zone, orders: c.orders, existing: c.existing, technicians: c.technicians, picks, travel: c.travel, off: c.off });
  if (!plan.ok) return { accepted: false, problems: plan.problems.map((p) => ({ ...p, label: c.rows.find((r) => r.id === p.orderId) ? label(c.rows.find((r) => r.id === p.orderId)) : "" })) };
  const same = plan.placed.length === proposal.placed.length && plan.placed.every((p) => proposal.placed.some((q) => q.orderId === p.orderId && q.at === p.at && q.technician === p.technician));
  return db().transaction(() => {
    const applied = plan.placed.map((p) => {
      const o = c.rows.find((r) => r.id === p.orderId);
      gmao.updateWorkOrder(companyId, p.orderId, { scheduledAt: p.at, ...(p.technician ? { assigneeHuman: p.technician } : {}), actorName: actor, note: "Semaine proposée, acceptée" });
      return { orderId: p.orderId, at: p.at, technician: p.technician, previous: { assigneeHuman: o.assignee_human || null } };
    });
    const old = decisionOf(companyId, c.week), earlier = old?.status === "done" ? parse(old.result, {}).applied || [] : [];
    const result = JSON.stringify({ applied: [...earlier, ...applied] }), payload = JSON.stringify({ week: c.week.key, proposed: proposal.placed.length });
    if (old) db().prepare("UPDATE gmao_actions SET payload=?, status='done', decision=?, decided_by=?, decided_at=?, result=?, updated_at=? WHERE id=?").run(payload, same ? "owner_unchanged" : "owner_edited", actor, now, result, now, old.id);
    else db().prepare("INSERT INTO gmao_actions(id,company_id,kind,request_key,payload,status,decision,decided_by,decided_at,result,created_at,updated_at) VALUES(?,?,'week',?,?,'done',?,?,?,?,?,?)").run(randomUUID(), companyId, `week:${c.week.key}`, payload, same ? "owner_unchanged" : "owner_edited", actor, now, result, now, now);
    audit.append(companyId, { kind: "gmao", action: "gmao.weekAccepted", status: same ? "unchanged" : "edited", note: c.week.key, records: applied.length, actor });
    return { accepted: true, count: applied.length, unchanged: same };
  })();
}

/**
 * Declines the week: it is not proposed again. Single requests keep being handled by the standing instructions.
 * Under the name of who refuses it, like its acceptance.
 */
export function decline(companyId, { decidedBy, reason: said, now = Date.now() } = {}) {
  const actor = who(decidedBy), c = context(companyId, now), old = decisionOf(companyId, c.week);
  if (old?.status === "done") throw new Error("This week was already accepted.");
  const reason = denialReason(said);
  if (!old) db().prepare("INSERT INTO gmao_actions(id,company_id,kind,request_key,payload,status,decision,decided_by,decided_at,result,created_at,updated_at) VALUES(?,?,'week',?,?,'dismissed','owner_dismissed',?,?,?,?,?)").run(randomUUID(), companyId, `week:${c.week.key}`, JSON.stringify({ week: c.week.key }), actor, now, JSON.stringify({ reason }), now, now);
  audit.append(companyId, { kind: "gmao", action: "gmao.weekDeclined", status: "dismissed", note: `${c.week.key} · ${reason}`, actor });
  return { declined: true };
}

/**
 * Takes an accepted week back: each visit still where the week put it loses its slot again; the others are left alone and counted.
 *
 * It is a person's act, under their name like the take-back of a single slot (gmaoActions.undo): with none, the log
 * and the history of every visit that lost its slot said nobody withdrew them.
 */
export function undo(companyId, { confirmed, decidedBy, now = Date.now() } = {}) {
  if (!confirmed) throw new Error("Confirmation is required.");
  const actor = who(decidedBy), c = context(companyId, now), old = decisionOf(companyId, c.week);
  if (old?.status !== "done") throw new Error("There is no accepted week to take back.");
  return db().transaction(() => {
    let undone = 0, kept = 0;
    for (const a of parse(old.result, {}).applied || []) {
      const o = db().prepare("SELECT status, scheduled_at FROM gmao_work_orders WHERE id=? AND company_id=?").get(a.orderId, companyId);
      if (!o || ["completed", "cancelled"].includes(o.status) || o.scheduled_at !== a.at) { kept++; continue; }
      gmao.updateWorkOrder(companyId, a.orderId, { scheduledAt: null, assigneeHuman: a.previous?.assigneeHuman ?? null, actorName: actor, note: "Semaine acceptée, annulée" });
      undone++;
    }
    db().prepare("DELETE FROM gmao_actions WHERE id=?").run(old.id);
    audit.append(companyId, { kind: "gmao", action: "gmao.weekUndone", status: "undone", note: c.week.key, records: undone, actor });
    return { undone, kept };
  })();
}
