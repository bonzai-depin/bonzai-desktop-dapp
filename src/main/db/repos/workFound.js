/**
 * Work found in the owner's mail and calendar (TEAM_OUTCOMES standard 7). The team reads, on this device, the
 * mail its mailbox switch imported and the calendar files the owner gave it, and proposes the work it found
 * there: each proposal with its source. Reading proposes; it creates, sends and changes nothing. Only the
 * owner's decision about a proposal is kept (handed to the team, or set aside), so it is not proposed again.
 */
import { get } from "../connection.js";
import * as audit from "./audit.js";
import * as companyRegister from "./companyRegister.js";
import * as issues from "./issues.js";
import { findWork } from "../../../shared/workFound.js";

const db = () => get().db;
const parse = (value) => { try { return JSON.parse(value); } catch { return null; } };
/** Mail older than this is no longer work found: the owner has dealt with it, or it is history. */
export const MAIL_DAYS = 30;
const DAY = 86_400_000;
const PEOPLE = new Set(["customer", "supplier", "site", "person"]);

function team(companyId) {
  if (!db().prepare("SELECT 1 FROM companies WHERE id=?").get(companyId)) throw new Error("Team not found.");
}

/**
 * Who the team's business knows, from its register: a name, the addresses its records give, the name as matched.
 * Another business's customers on this device are strangers to it.
 */
function people(companyId, now) {
  const by = new Map();
  let facts = [];
  try { facts = companyRegister.factsFor(companyId, { now }); } catch { return []; }
  for (const f of facts) {
    if (!PEOPLE.has(f.kind)) continue;
    const p = by.get(f.subjectKey) || { name: f.subject, emails: [], key: companyRegister.fold(f.subject) };
    if (f.fact === "email") for (const v of f.values) p.emails.push(String(v.value).trim().toLowerCase());
    by.set(f.subjectKey, p);
  }
  return [...by.values()];
}

/** The mail and calendar files of this team's intake, as the finder reads them. */
function sources(companyId, now) {
  const mails = [], calendars = [];
  const rows = db().prepare("SELECT id, name, data, created_at FROM company_intake_sources WHERE company_id=? ORDER BY created_at DESC LIMIT 500").all(companyId);
  for (const r of rows) {
    const d = parse(r.data);
    if (!d || !Array.isArray(d.chunks)) continue;
    const m = d.metadata || {};
    const text = d.chunks.join("\n");
    // A historical import is the team's archive, not work arriving.
    if (m.mode === "historical") continue;
    if (m.channel === "email" && !m.parentId) {
      const at = m.receivedAt || r.created_at;
      if (at < now - MAIL_DAYS * DAY) continue;
      mails.push({ id: r.id, subject: r.name, sender: m.sender || "", text: text.replace(/^Subject:[^\n]*\nFrom:[^\n]*\n\n/, ""), at, attachments: m.attachmentNames || [] });
    } else if (d.ext === "ics" && text.trim()) calendars.push({ id: r.id, name: r.name, text, at: r.created_at });
  }
  return { mails, calendars };
}

const decisions = (companyId) => new Map(db().prepare("SELECT id, status, task_id FROM company_work_found WHERE company_id=?").all(companyId).map((r) => [r.id, r]));

/** The work found that the owner has not decided yet, each with its source. Reading writes nothing of the team's. */
export function list(companyId, { now = Date.now() } = {}) {
  team(companyId);
  const { mails, calendars } = sources(companyId, now);
  const decided = decisions(companyId);
  const names = new Map(calendars.map((c) => [c.id, c.name]));
  const found = findWork({ mails, calendars, people: people(companyId, now), now })
    .filter((p) => !decided.has(p.id))
    .map((p) => ({ ...p, source: { ...p.source, ...(p.source.type === "event" ? { file: names.get(p.source.id) || "" } : {}) } }));
  return { items: found, read: { mails: mails.length, calendars: calendars.length } };
}

/** The owner's decision: handed to the team (with the task it became) or set aside. Only a proposal on screen. */
export function decide(companyId, { id, status, taskId = null, now = Date.now() } = {}) {
  team(companyId);
  if (!["handed", "dismissed"].includes(status)) throw new Error("Choose to hand this work to the team or to set it aside.");
  const item = list(companyId, { now }).items.find((p) => p.id === id);
  if (!item) throw new Error("This work is no longer in the team's mail or calendar.");
  if (status === "handed" && !(typeof taskId === "string" && issues.getById(companyId, taskId)))
    throw new Error("Hand the work to the team first.");
  db().prepare("INSERT INTO company_work_found(company_id, id, status, task_id, decided_at) VALUES(?,?,?,?,?) ON CONFLICT(company_id, id) DO UPDATE SET status=excluded.status, task_id=excluded.task_id, decided_at=excluded.decided_at")
    .run(companyId, id, status, status === "handed" ? taskId : null, now);
  audit.append(companyId, { kind: "work_found", action: status === "handed" ? "work_found.handed" : "work_found.dismissed", status: "executed",
    note: `${item.kind}: ${item.source.title || item.title || ""}`.slice(0, 300) });
  return { id, status };
}
