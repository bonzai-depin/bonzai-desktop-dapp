import { randomUUID } from "node:crypto";
import { get } from "../connection.js";
import * as audit from "./audit.js";
import * as companies from "./companies.js";
import { normalizeAbsence, availability, ABSENCE_LIMITS } from "../../../shared/technicianAvailability.js";

/**
 * When each technician is away, as the owner recorded it: dated absences and regular days off.
 * The week and slot proposals read this and nothing else about a person. Recording or removing
 * an entry is a named act; the note stays on this device and is shown to nobody else.
 */
const db = () => get().db;
const team = (companyId) => { if (!db().prepare("SELECT 1 FROM companies WHERE id=?").get(companyId)) throw new Error("Team not found."); };
const view = (r) => ({ id: r.id, technician: r.technician, kind: r.kind, fromDay: r.from_day || null, toDay: r.to_day || null, weekday: r.weekday ?? null, part: r.part, note: r.note || "", createdBy: r.created_by, createdAt: r.created_at });
const rows = (companyId) => db().prepare("SELECT * FROM gmao_technician_absences WHERE company_id=? ORDER BY kind DESC, from_day, weekday, technician").all(companyId).map(view);

/** The people the team plans with: its roster, and whoever a work order is assigned to. */
export function technicianNames(companyId) {
  const roster = (companies.getById(companyId)?.humanRoster || []).map((h) => h?.name || h?.displayName);
  return [...new Set([...roster, ...db().prepare("SELECT DISTINCT assignee_human AS name FROM gmao_work_orders WHERE company_id=? AND assignee_human IS NOT NULL AND assignee_human!=''").all(companyId).map((r) => r.name)].map((n) => String(n || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}
/** Entries still of use: regular days off, and absences that have not ended. */
export function list(companyId, { today = new Date().toISOString().slice(0, 10) } = {}) {
  team(companyId);
  return { absences: rows(companyId).filter((a) => a.kind === "weekly" || a.toDay >= today), technicians: technicianNames(companyId) };
}
export function save(companyId, input = {}) {
  team(companyId);
  const a = normalizeAbsence(input), by = String(input.createdBy || "").trim().slice(0, 120);
  if (!by) throw new Error("Name who approves this.");
  if (db().prepare("SELECT count(*) n FROM gmao_technician_absences WHERE company_id=?").get(companyId).n >= ABSENCE_LIMITS.perTeam) throw new Error("Too many entries: remove the ones that are over.");
  const id = randomUUID();
  db().prepare("INSERT INTO gmao_technician_absences(id,company_id,technician,kind,from_day,to_day,weekday,part,note,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(id, companyId, a.technician, a.kind, a.fromDay, a.toDay, a.weekday, a.part, a.note || null, by, Date.now());
  // The journal says who and when, not why: the reason is not the journal's to keep.
  audit.append(companyId, { kind: "gmao", action: "gmao.absence.added", status: "added", note: `${a.technician} · ${a.kind === "weekly" ? `chaque jour ${a.weekday}` : `${a.fromDay} → ${a.toDay}`} · ${a.part}`, actor: by });
  return list(companyId);
}
export function remove(companyId, input = {}) {
  team(companyId);
  const row = db().prepare("SELECT * FROM gmao_technician_absences WHERE id=? AND company_id=?").get(String(input.id || ""), companyId), by = String(input.removedBy || "").trim().slice(0, 120);
  if (!row) throw new Error("Entry not found in this team.");
  if (!by) throw new Error("Name who approves this.");
  db().prepare("DELETE FROM gmao_technician_absences WHERE id=?").run(row.id);
  audit.append(companyId, { kind: "gmao", action: "gmao.absence.removed", status: "removed", note: `${row.technician} · ${row.kind === "weekly" ? `chaque jour ${row.weekday}` : `${row.from_day} → ${row.to_day}`} · ${row.part}`, actor: by });
  return list(companyId);
}
/** `(technician, day) → null | "morning" | "afternoon" | "day"` for the planning rules. */
export const offFor = (companyId) => availability(rows(companyId));
