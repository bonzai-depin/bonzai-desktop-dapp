import { get } from "../connection.js";
import * as audit from "./audit.js";
import { charterZone } from "./companyZone.js";
import { zoneOf } from "../../../shared/proposalDay.js";
import { normalizeHours, orderDeadlines } from "../../../shared/dutyHours.js";

/**
 * Who is on duty for a maintenance team: the hours its owner entered, and the on-call periods kept beside them.
 * A contract deadline counts every hour; each one is read against these by fixed rules (shared/dutyHours.js), in the
 * brief and on the intervention. Entering the hours is a named act, kept in the journal: they decide how a deadline
 * reads to the client.
 */
const db = () => get().db;
const team = (companyId) => { if (!db().prepare("SELECT 1 FROM companies WHERE id=?").get(companyId)) throw new Error("Team not found."); };
const parse = (v, fallback) => { try { return JSON.parse(v) ?? fallback; } catch { return fallback; } };

/** The clock the hours and the on-call periods are read on: the maintenance contract's, else the company's. */
export function dutyZone(companyId) {
  return zoneOf(db().prepare("SELECT timezone AS zone FROM gmao_contracts WHERE company_id=?").get(companyId)?.zone, charterZone(companyId));
}
/** The team's hours, or null until its owner enters them. */
export function hours(companyId) {
  const r = db().prepare("SELECT * FROM gmao_duty_hours WHERE company_id=?").get(companyId);
  return r ? { days: parse(r.days, []), opens: r.opens, closes: r.closes, closed: parse(r.closed_days, []), setBy: r.set_by, setAt: r.set_at } : null;
}
/** What a deadline is read against: `{ zone, hours, onCall }`. */
export function duty(companyId) {
  const onCall = db().prepare("SELECT id, site_id AS siteId, person_name AS personName, starts_at AS startsAt, ends_at AS endsAt, status FROM gmao_on_call_shifts WHERE company_id=? ORDER BY starts_at").all(companyId);
  return { zone: dutyZone(companyId), hours: hours(companyId), onCall };
}
export const read = (companyId) => { team(companyId); return { zone: dutyZone(companyId), hours: hours(companyId) }; };

export function saveHours(companyId, input = {}) {
  team(companyId);
  const h = normalizeHours(input), by = String(input.setBy || "").trim().slice(0, 120);
  if (!by) throw new Error("Name who approves this.");
  db().prepare(`INSERT INTO gmao_duty_hours(company_id,days,opens,closes,closed_days,set_by,set_at) VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(company_id) DO UPDATE SET days=excluded.days, opens=excluded.opens, closes=excluded.closes, closed_days=excluded.closed_days, set_by=excluded.set_by, set_at=excluded.set_at`)
    .run(companyId, JSON.stringify(h.days), h.opens, h.closes, JSON.stringify(h.closed), by, Date.now());
  audit.append(companyId, { kind: "gmao", action: "gmao.dutyHours", status: "set", note: `${h.days.join(",")} · ${h.opens}–${h.closes} · ${dutyZone(companyId)} · ${h.closed.length} closed`.slice(0, 200), approvedBy: by });
  return read(companyId);
}

const OPEN = "status NOT IN ('completed','cancelled')";
/**
 * What the brief says about deadlines, exceptions only: the ones running with nobody on duty before they fall due,
 * the ones that passed on work still open, and how many cannot be read because no hours are entered. Each carries
 * the instant due and who was on duty, so the screen words it without computing anything.
 */
export function drifting(companyId, { now = Date.now(), siteIds = null } = {}) {
  const scope = siteIds ? ` AND site_id IN (${siteIds.map(() => "?").join(",") || "NULL"})` : "";
  const orders = db().prepare(`SELECT id, site_id AS siteId, status, work_order_number, client_oi_number, title, received_at AS receivedAt, reported_at AS reportedAt,
      intervention_due_at AS interventionDueAt, intervention_started_at AS interventionStartedAt, restoration_due_at AS restorationDueAt, restored_at AS restoredAt
    FROM gmao_work_orders WHERE company_id=?${scope} AND ${OPEN} AND (intervention_due_at IS NOT NULL OR restoration_due_at IS NOT NULL) ORDER BY COALESCE(intervention_due_at, restoration_due_at) LIMIT 500`)
    .all(companyId, ...(siteIds || []));
  const d = duty(companyId), unattended = [], missed = [];
  let unread = 0;
  for (const o of orders) {
    for (const r of orderDeadlines(o, d, now)) {
      const ref = { type: "deadline", id: `${o.id}:${r.kind}`, workOrderId: o.id, label: `${o.client_oi_number || o.work_order_number} · ${o.title}`.slice(0, 160), zone: d.zone,
        reading: { kind: r.kind, dueAt: r.dueAt, doneAt: r.doneAt, outcome: r.outcome, known: r.known, team: r.team, onCall: r.onCall, nobody: r.nobody } };
      if (r.outcome === "met") continue;
      if (!r.known) unread += 1;
      if (r.outcome === "missed") missed.push(ref);
      else if (r.nobody) unattended.push(ref);
    }
  }
  return { unattended, missed, unread, hours: !!d.hours };
}
