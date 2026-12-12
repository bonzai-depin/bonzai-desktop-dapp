import crypto from "node:crypto";
import { get } from "../connection.js";
import * as audit from "./audit.js";
import { workOrderZone } from "./companyZone.js";
import { calendarName, visitEvent, HOLD_RETRY_MS } from "../../../shared/calendarHold.js";

/**
 * The team's calendar: the owner's standing instruction that planned visits are written in one connected calendar
 * account, and what that calendar was asked to hold for each work order. Giving the instruction and taking it back
 * are named acts kept in the journal. Nothing here talks to a calendar: it says what is owed to it
 * (`due`) and keeps what came back (`record`); main/gmao/calendar.js makes the requests.
 */
const db = () => get().db;
const team = (companyId) => { if (!db().prepare("SELECT 1 FROM companies WHERE id=?").get(companyId)) throw new Error("Team not found."); };
const parse = (v) => { try { return JSON.parse(v); } catch { return null; } };
const accounts = (companyId) => db().prepare("SELECT id, label, account_identifier AS account FROM connectors WHERE company_id=? AND kind='google_calendar' AND status='active' ORDER BY created_at").all(companyId);

/** The instruction with its account, only while that account is connected: nothing is written otherwise. */
export function activeLink(companyId) {
  const r = db().prepare(`SELECT l.connector_id AS connectorId, l.calendar_id AS calendarId, l.approved_by AS approvedBy, l.approved_at AS approvedAt, c.kind, c.account_identifier AS account
    FROM gmao_calendar_link l JOIN connectors c ON c.id=l.connector_id AND c.company_id=l.company_id
    WHERE l.company_id=? AND c.kind='google_calendar' AND c.status='active'`).get(companyId);
  return r || null;
}
/** What the owner reads: the accounts that could hold the visits, the instruction, and how the holds stand. */
export function state(companyId) {
  team(companyId);
  const link = db().prepare("SELECT connector_id AS connectorId, calendar_id AS calendarId, approved_by AS approvedBy, approved_at AS approvedAt FROM gmao_calendar_link WHERE company_id=?").get(companyId) || null;
  const counts = Object.fromEntries(db().prepare("SELECT status, count(*) n FROM gmao_calendar_holds WHERE company_id=? GROUP BY status").all(companyId).map((r) => [r.status, r.n]));
  return { accounts: accounts(companyId), link, connected: !!activeLink(companyId), held: counts.held || 0, failed: counts.failed || 0 };
}
/** The owner's instruction: this team's planned visits go to this connected calendar. A named, confirmed act. */
export function save(companyId, input = {}) {
  team(companyId);
  const by = String(input.approvedBy || "").trim().slice(0, 120);
  if (!by) throw new Error("Name who approves this.");
  if (input.confirmed !== true) throw new Error("Confirm that planned visits are written in this calendar.");
  const account = accounts(companyId).find((a) => a.id === input.connectorId);
  if (!account) throw new Error("Connect the calendar in Tools first.");
  const calendarId = calendarName(input.calendarId), now = Date.now();
  db().prepare(`INSERT INTO gmao_calendar_link(company_id,connector_id,calendar_id,approved_by,approved_at) VALUES(?,?,?,?,?)
    ON CONFLICT(company_id) DO UPDATE SET connector_id=excluded.connector_id, calendar_id=excluded.calendar_id, approved_by=excluded.approved_by, approved_at=excluded.approved_at`)
    .run(companyId, account.id, calendarId, by, now);
  audit.append(companyId, { kind: "gmao", action: "gmao.calendar", status: "approved", note: calendarId.slice(0, 200), connectorId: account.id, approvedBy: by });
  return state(companyId);
}
/** Taken back: nothing more is written. What the calendar already holds stays there, and stays on record. */
export function remove(companyId, input = {}) {
  team(companyId);
  const by = String(input.approvedBy || "").trim().slice(0, 120);
  if (!by) throw new Error("Name who approves this.");
  if (input.confirmed !== true) throw new Error("Confirm the decision.");
  const had = db().prepare("DELETE FROM gmao_calendar_link WHERE company_id=?").run(companyId).changes;
  if (had) audit.append(companyId, { kind: "gmao", action: "gmao.calendar", status: "withdrawn", approvedBy: by });
  return state(companyId);
}

/** The event identifier of a work order: the same for every request about it, in the alphabet calendars accept. */
export const eventId = (companyId, workOrderId) => crypto.createHash("sha256").update(`${companyId}:${workOrderId}`).digest("hex").slice(0, 40);
const versionOf = (event) => crypto.createHash("sha256").update(JSON.stringify(event)).digest("hex");

/**
 * What the calendar is owed now, under the instruction: each open work order with a slot still to come whose
 * visit it does not hold as it reads today (`write`), and each visit it holds that lost its slot or was
 * cancelled (`release`). A visit that took place stays. A write that failed waits before it is tried again.
 */
export function due(companyId, now = Date.now()) {
  const link = activeLink(companyId);
  if (!link) return [];
  const holds = new Map(db().prepare("SELECT * FROM gmao_calendar_holds WHERE company_id=?").all(companyId).map((h) => [h.work_order_id, h]));
  const waits = (h) => h?.status === "failed" && now - h.attempted_at < HOLD_RETRY_MS;
  const jobs = [];
  const visits = db().prepare(`SELECT w.id, w.work_order_number AS number, w.title, w.scheduled_at AS scheduledAt, w.duration_minutes AS durationMinutes, w.assignee_human AS technician,
      s.name AS siteName, s.address, s.commune, c.name AS clientName
    FROM gmao_work_orders w JOIN gmao_sites s ON s.id=w.site_id LEFT JOIN gmao_clients c ON c.id=s.client_id
    WHERE w.company_id=? AND w.scheduled_at IS NOT NULL AND w.status NOT IN ('completed','cancelled') ORDER BY w.scheduled_at, w.rowid`).all(companyId);
  const planned = new Set();
  for (const v of visits) {
    planned.add(v.id);
    const event = visitEvent(v), version = versionOf(event), ends = Date.parse(event.end.dateTime), h = holds.get(v.id);
    if (ends <= now || waits(h)) continue;
    const here = h && h.connector_id === link.connectorId && h.calendar_id === link.calendarId;
    if (here && h.status === "held" && h.version === version) continue;
    jobs.push({ action: "write", workOrderId: v.id, number: v.number, eventId: eventId(companyId, v.id), event, version, startsAt: v.scheduledAt, endsAt: ends,
      known: !!(here && h.held_at), moved: !!(here && h.held_at && h.starts_at !== v.scheduledAt), link });
  }
  for (const h of holds.values()) {
    if (h.status === "released" || !h.held_at || planned.has(h.work_order_id) || waits(h)) continue;
    const order = db().prepare("SELECT status, scheduled_at FROM gmao_work_orders WHERE id=? AND company_id=?").get(h.work_order_id, companyId);
    // A visit that took place is the calendar's history; one that was cancelled, or lost its slot, is not.
    if (!order || order.status === "completed") continue;
    if (h.connector_id !== link.connectorId || h.calendar_id !== link.calendarId) continue;
    jobs.push({ action: "release", workOrderId: h.work_order_id, eventId: h.event_id, link });
  }
  return jobs;
}

/** Keeps how a request went: `{ ok, httpStatus, error, standIn }` for the job `due` named. */
export function record(companyId, job, outcome = {}, now = Date.now()) {
  const receipt = JSON.stringify({ httpStatus: outcome.httpStatus ?? null, ...(outcome.standIn ? { standIn: true } : {}) });
  const error = outcome.ok ? null : String(outcome.error || "The calendar did not answer.").slice(0, 300);
  if (job.action === "release") {
    db().prepare("UPDATE gmao_calendar_holds SET status=?, error=?, receipt=?, attempted_at=?, updated_at=?, starts_at=CASE WHEN ? THEN NULL ELSE starts_at END, ends_at=CASE WHEN ? THEN NULL ELSE ends_at END WHERE company_id=? AND work_order_id=?")
      .run(outcome.ok ? "released" : "failed", error, receipt, now, now, outcome.ok ? 1 : 0, outcome.ok ? 1 : 0, companyId, job.workOrderId);
    return;
  }
  const { connectorId, calendarId } = job.link;
  if (outcome.ok) {
    db().prepare(`INSERT INTO gmao_calendar_holds(work_order_id,company_id,connector_id,calendar_id,event_id,starts_at,ends_at,version,status,error,receipt,attempted_at,held_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,'held',NULL,?,?,?,?)
      ON CONFLICT(work_order_id) DO UPDATE SET connector_id=excluded.connector_id, calendar_id=excluded.calendar_id, event_id=excluded.event_id, starts_at=excluded.starts_at, ends_at=excluded.ends_at,
        version=excluded.version, status='held', error=NULL, receipt=excluded.receipt, attempted_at=excluded.attempted_at, held_at=excluded.held_at, updated_at=excluded.updated_at`)
      .run(job.workOrderId, companyId, connectorId, calendarId, job.eventId, job.startsAt, job.endsAt, job.version, receipt, now, now, now);
    return;
  }
  // A failed write keeps what the calendar last held, if anything: the owner reads both.
  db().prepare(`INSERT INTO gmao_calendar_holds(work_order_id,company_id,connector_id,calendar_id,event_id,status,error,receipt,attempted_at,updated_at)
    VALUES(?,?,?,?,?,'failed',?,?,?,?)
    ON CONFLICT(work_order_id) DO UPDATE SET status='failed', error=excluded.error, receipt=excluded.receipt, attempted_at=excluded.attempted_at, updated_at=excluded.updated_at`)
    .run(job.workOrderId, companyId, connectorId, calendarId, job.eventId, error, receipt, now, now);
}

const view = (h) => ({ workOrderId: h.work_order_id, status: h.status, startsAt: h.starts_at, endsAt: h.ends_at, error: h.error, attemptedAt: h.attempted_at, heldAt: h.held_at, standIn: !!parse(h.receipt)?.standIn });
/** The hold of one work order, for its dossier; null when the calendar was never asked. */
export const holdOf = (companyId, workOrderId) => { const h = db().prepare("SELECT * FROM gmao_calendar_holds WHERE company_id=? AND work_order_id=?").get(companyId, workOrderId); return h ? view(h) : null; };
/** For the brief: the visits written since `since`, and the writes that failed and still wait. */
export function told(companyId, since = 0) {
  const rows = db().prepare(`SELECT h.*, w.work_order_number AS number, w.title, w.site_id AS siteId FROM gmao_calendar_holds h JOIN gmao_work_orders w ON w.id=h.work_order_id
    WHERE h.company_id=? ORDER BY h.updated_at DESC, h.rowid DESC`).all(companyId);
  const ref = (h) => ({ ...view(h), type: "calendar_hold", id: h.work_order_id, label: `${h.number} · ${h.title}`, siteId: h.siteId, zone: workOrderZone(companyId, h.work_order_id) });
  return { held: rows.filter((h) => h.status === "held" && h.held_at >= since).map(ref), failed: rows.filter((h) => h.status === "failed").map(ref) };
}
