/**
 * Approvals repo. Mirrors `services/company/governance.solo.js`.
 *
 * The dispatcher's `gateAction` enqueues a row when veto-mode is
 * `pause-for-approval`. The Approvals sub-tab reads `pending(...)`
 * to render the queue. `approve(...)` returns the action so the
 * caller can dispatch it.
 */

import { eq, and, desc } from "drizzle-orm";
import { v4 as uuid } from "uuid";
import { get } from "../connection.js";
import { pendingApprovals } from "../schema/companies.js";
import { grantCovers, taskGrantClass } from "../../../shared/taskGrants.js";
import { consequencesOf } from "./actionConsequences.js";
import { denialReason } from "../../../shared/denialReason.js";
import { factsOf, missingFacts } from "../../../shared/actionFacts.js";

/**
 * What a waiting action lacks of what its row in the fact table requires to run (shared/actionFacts.js): a refund
 * without its charge, a message without its text or recipients. A ledger outflow that names no currency counts in its
 * team's, as the approval card reads it. Such an action cannot be allowed, once or for a task.
 */
export function missingOf(action = {}) {
  const row = factsOf(action?.type), team = action?.companyId || action?.teamId;
  let currency = null;
  if (row.ledger && !row.ownCurrency && team) {
    try { currency = JSON.parse(get().db.prepare("SELECT charter FROM companies WHERE id = ?").get(String(team))?.charter || "{}")?.rules?.currency || null; } catch { currency = null; }
  }
  return missingFacts(action, currency ? { currency } : {});
}

export function enqueue(companyId, { cls, action, role, requestedBy, issueId = null, stepId = null }) {
  const { orm, db } = get();
  if (issueId && stepId) {
    const existing = orm.select().from(pendingApprovals).where(and(eq(pendingApprovals.companyId, companyId), eq(pendingApprovals.issueId, issueId), eq(pendingApprovals.stepId, stepId))).get();
    if (existing) {
      if (existing.status !== 'pending' || JSON.stringify(existing.action) !== JSON.stringify(action)) throw new Error('This task step already has a different or decided approval.');
      return existing;
    }
    if (!db.prepare('SELECT id FROM issues WHERE id = ? AND company_id = ?').get(issueId, companyId)) throw new Error('Task not found.');
  }
  const row = {
    id: uuid(),
    companyId,
    cls,
    issueId, stepId,
    action,
    role: role ?? null,
    requestedBy: requestedBy ?? null,
    requestedAt: Date.now(),
    decidedAt: null,
    status: "pending",
    rejectReason: null,
  };
  orm.insert(pendingApprovals).values(row).run();
  return row;
}

export function pending(companyId) {
  const { orm } = get();
  // Each waiting action carries what it does beyond its team's records, read now: the card says it (actionConsequences.js).
  return orm.select().from(pendingApprovals)
    .where(and(eq(pendingApprovals.companyId, companyId), eq(pendingApprovals.status, "pending")))
    .orderBy(desc(pendingApprovals.requestedAt)).all()
    .map((row) => {
      const consequences = consequencesOf(companyId, row.action), missing = missingOf(row.action);
      return { ...row, ...(consequences ? { consequences } : {}), ...(missing.length ? { missing } : {}) };
    });
}

/**
 * The owner allows a waiting action. `scope` "task" also lets the same task's role run this kind of action again
 * without asking (see useTaskGrant). Only work on the task-grant allowlist can be allowed so, whatever the caller
 * asks: a payment, a signature, an order or a move into a final state is refused here, in the main process.
 */
export const INCOMPLETE = "This action lacks what it cannot run without: it cannot be allowed.";
export function approve(companyId, pendingId, scope = "once") {
  const { orm, db } = get();
  const row = db.prepare("SELECT * FROM pending_approvals WHERE id = ? AND company_id = ?")
    .get(pendingId, companyId);
  if (!row) throw new Error("pending action not found");
  if (row.status !== "pending") throw new Error(`already ${row.status}`);
  if (missingOf(JSON.parse(row.action)).length) throw new Error(INCOMPLETE);
  if (scope === "task" && !row.issue_id) throw new Error("Only an action of a task can be allowed for its task.");
  if (scope === "task" && (taskGrantClass(JSON.parse(row.action)) === null || consequencesOf(companyId, JSON.parse(row.action)))) throw new Error("This action can only be allowed once.");
  orm.update(pendingApprovals)
    .set({ status: "approved", decidedAt: Date.now(), scope: scope === "task" ? "task" : "once" })
    .where(eq(pendingApprovals.id, pendingId)).run();
  return JSON.parse(row.action);
}

/**
 * A later step of a task the owner allowed "for this task": same task, same role, same kind of action and the same
 * class of arguments as an approval granted with scope "task" (see shared/taskGrants.js). An action off the
 * allowlist, or one moving a record into a final state, never runs on a grant, even one written straight into the
 * table. The run is recorded as its own approved row naming that grant, so the trail shows each run and who allowed
 * it. Null when no grant holds, or when the step already has another approval.
 */
export function useTaskGrant(companyId, { issueId, stepId, cls, action, role = null, requestedBy = null }) {
  // Work that writes on another team's record or messages a client through a standing approval is asked every time.
  if (!issueId || !stepId || !action?.type || taskGrantClass(action) === null || consequencesOf(companyId, action) || missingOf(action).length) return null;
  const { db } = get();
  return db.transaction(() => {
    const grant = db.prepare(`SELECT id, action FROM pending_approvals WHERE company_id = ? AND issue_id = ? AND status = 'approved'
      AND scope = 'task' AND grant_id IS NULL AND json_extract(action, '$.type') = ? AND role IS ? ORDER BY decided_at`)
      .all(companyId, issueId, action.type, role ?? null).find((row) => grantCovers(JSON.parse(row.action), action));
    if (!grant) return null;
    const json = JSON.stringify(action);
    const existing = db.prepare("SELECT * FROM pending_approvals WHERE company_id = ? AND issue_id = ? AND step_id = ?").get(companyId, issueId, stepId);
    if (existing) return existing.status === "approved" && existing.grant_id === grant.id && existing.action === json ? { id: existing.id, grantId: grant.id } : null;
    const id = uuid(), now = Date.now();
    db.prepare(`INSERT INTO pending_approvals (id, company_id, issue_id, step_id, cls, action, role, requested_by, requested_at, decided_at, status, scope, grant_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', 'task', ?)`).run(id, companyId, issueId, stepId, cls || action.type, json, role ?? null, requestedBy ?? null, now, now, grant.id);
    return { id, grantId: grant.id };
  })();
}

/** The owner denies a waiting action, always with a reason: the task's step and the trail keep it. */
export function reject(companyId, pendingId, reason) {
  const why = denialReason(reason);
  return get().db.transaction(() => rejectInTransaction(companyId, pendingId, why))();
}

function rejectInTransaction(companyId, pendingId, reason) {
  const { orm, db } = get();
  const row = db.prepare("SELECT * FROM pending_approvals WHERE id = ? AND company_id = ?")
    .get(pendingId, companyId);
  if (!row) throw new Error("pending action not found");
  if (row.status !== "pending") throw new Error(`already ${row.status}`);
  orm.update(pendingApprovals)
    .set({ status: "rejected", decidedAt: Date.now(), rejectReason: reason ?? null })
    .where(eq(pendingApprovals.id, pendingId)).run();
  if (row.issue_id) {
    const issue = db.prepare('SELECT execution FROM issues WHERE company_id = ? AND id = ?').get(companyId, row.issue_id);
    const execution = issue?.execution ? JSON.parse(issue.execution) : null;
    const step = execution?.steps.find(step => step.id === row.step_id);
    if (step) {
      step.status = 'rejected'; step.error = reason || 'Owner rejected this action.';
      db.prepare("UPDATE issues SET status = 'blocked', execution = ?, execution_revision = execution_revision + 1, last_error = ?, updated_at = ? WHERE company_id = ? AND id = ?")
        .run(JSON.stringify(execution), step.error, Date.now(), companyId, row.issue_id);
    }
  }
  return { ...row, action: JSON.parse(row.action), status: "rejected", rejectReason: reason ?? null };
}

export function clear(companyId) {
  const { orm } = get();
  orm.delete(pendingApprovals).where(eq(pendingApprovals.companyId, companyId)).run();
}

export function bulkInsert(rows) {
  const { db } = get();
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO pending_approvals (
      id, company_id, cls, action, role, requested_by,
      requested_at, decided_at, status, reject_reason
    ) VALUES (
      @id, @companyId, @cls, @action, @role, @requestedBy,
      @requestedAt, @decidedAt, @status, @rejectReason
    )
  `);
  const tx = db.transaction((items) => {
    for (const r of items) stmt.run({
      id: r.id || uuid(),
      companyId: r.companyId,
      cls: r.cls,
      action: r.action ? JSON.stringify(r.action) : "{}",
      role: r.role ?? null,
      requestedBy: r.requestedBy ?? null,
      requestedAt: r.requestedAt || Date.now(),
      decidedAt: r.decidedAt ?? null,
      status: r.status || "pending",
      rejectReason: r.rejectReason ?? null,
    });
  });
  tx(rows);
  return rows.length;
}
