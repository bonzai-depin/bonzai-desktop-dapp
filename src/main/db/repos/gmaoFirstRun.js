import { get } from "../connection.js";
import { firstRun, FIRST_RUN_STEPS } from "../../../shared/maintenanceFirstRun.js";
import { unmappedSheets } from "../../../shared/intakeTables.js";

/**
 * Where a maintenance team stands in its first steps. Everything is counted from this team's own
 * records; the only things kept are the steps the owner skipped and whether the guide is put away.
 */
const db = () => get().db;
const team = (companyId) => { if (!db().prepare("SELECT 1 FROM companies WHERE id=?").get(companyId)) throw new Error("Team not found."); };
const RECENT_SOURCES = 12;

function facts(companyId) {
  const n = (sql) => db().prepare(sql).get(companyId).n;
  // Tabs of the latest imports that nothing recognised and nobody mapped yet.
  let unmapped = 0;
  for (const s of db().prepare("SELECT id, data FROM company_intake_sources WHERE company_id=? AND status<>'processing' ORDER BY created_at DESC, id DESC LIMIT ?").all(companyId, RECENT_SOURCES)) {
    let chunks = [];
    try { chunks = JSON.parse(s.data).chunks || []; } catch { continue; }
    if (!chunks.some((c) => String(c).startsWith("{"))) continue;
    if (db().prepare("SELECT 1 FROM company_intake_actions WHERE company_id=? AND source_id=? AND status='applied' LIMIT 1").get(companyId, s.id)) continue;
    unmapped += unmappedSheets(chunks).length;
  }
  return {
    orders: n("SELECT count(*) n FROM gmao_work_orders WHERE company_id=?"),
    sites: n("SELECT count(*) n FROM gmao_sites WHERE company_id=?"),
    clients: n("SELECT count(*) n FROM gmao_clients WHERE company_id=?"),
    clientLinks: n("SELECT count(*) n FROM gmao_client_links WHERE company_id=?"),
    mailboxes: db().prepare("SELECT data FROM company_intake_mailboxes WHERE company_id=?").all(companyId).filter((r) => { try { return JSON.parse(r.data).enabled === true; } catch { return false; } }).length,
    unmapped,
  };
}

export function state(companyId) {
  team(companyId);
  const row = db().prepare("SELECT * FROM gmao_first_run WHERE company_id=?").get(companyId);
  let skipped = [];
  try { skipped = JSON.parse(row?.skipped || "[]"); } catch { skipped = []; }
  return firstRun(facts(companyId), { skipped, dismissed: !!row?.dismissed_at });
}

const write = (companyId, skipped, dismissedAt) =>
  db().prepare("INSERT INTO gmao_first_run(company_id,skipped,dismissed_at,updated_at) VALUES(?,?,?,?) ON CONFLICT(company_id) DO UPDATE SET skipped=excluded.skipped, dismissed_at=excluded.dismissed_at, updated_at=excluded.updated_at")
    .run(companyId, JSON.stringify(skipped), dismissedAt, Date.now());

/** Leaves a step for later, or takes it back. Nothing else changes: the step stays available everywhere. */
export function skip(companyId, { step, skipped = true } = {}) {
  team(companyId);
  if (!FIRST_RUN_STEPS.includes(step)) throw new Error("Unknown first step.");
  const row = db().prepare("SELECT * FROM gmao_first_run WHERE company_id=?").get(companyId);
  let list = [];
  try { list = JSON.parse(row?.skipped || "[]"); } catch { list = []; }
  const next = FIRST_RUN_STEPS.filter((k) => (k === step ? skipped !== false : list.includes(k)));
  write(companyId, next, row?.dismissed_at ?? null);
  return state(companyId);
}

/** Puts the guide away, or brings it back. */
export function dismiss(companyId, { dismissed = true } = {}) {
  team(companyId);
  const row = db().prepare("SELECT * FROM gmao_first_run WHERE company_id=?").get(companyId);
  let list = [];
  try { list = JSON.parse(row?.skipped || "[]"); } catch { list = []; }
  write(companyId, list, dismissed === false ? null : Date.now());
  return state(companyId);
}
