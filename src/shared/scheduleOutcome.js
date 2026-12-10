/**
 * A team's recurring work, read from its records (TEAM_OUTCOMES standard 5, "Schedule"): when each piece runs
 * next, computed by code, and how its last run ended, read from what that run left: the task a schedule created,
 * or the run record of a heartbeat lane. Nothing here estimates or guesses.
 */

/** The team's heartbeat lanes: planning turns goals into tasks; execution has each role work its open tasks. */
export const LANES = ["ceo", "roles"];
const WAITS = ["waiting_approval", "pending_approval", "awaiting_approval"];
const FAILED = ["failed", "unknown", "rejected", "unsupported", "requires_input"];

/**
 * How a scheduled task's run ended, read from the task: done; waiting for the owner (a question or an approval);
 * waiting for another team; failed with its reason; cancelled; still running or queued; or missing when the task
 * was deleted since.
 */
export function taskOutcome(issue) {
  if (!issue) return { outcome: "missing" };
  const steps = issue.execution?.steps || [], agent = issue.execution?.agent;
  if (issue.status === "done") return { outcome: "done" };
  if (issue.status === "cancelled") return { outcome: "cancelled", reason: issue.lastError || "" };
  if (agent?.status === "waiting_owner") return { outcome: "waiting_owner", reason: agent.wait?.question || "" };
  if (steps.some((s) => WAITS.includes(s.status))) return { outcome: "waiting_owner", reason: "" };
  if (agent?.status === "waiting_team") return { outcome: "waiting_team", reason: agent.wait?.reason || "" };
  const failed = steps.find((s) => FAILED.includes(s.status));
  if (issue.status === "blocked" || failed) return { outcome: "failed", reason: failed?.error || issue.lastError || "" };
  return { outcome: issue.status === "in_progress" ? "running" : "queued" };
}

/** How a heartbeat lane's run ended, read from its run record. A run the owner or a quit stopped is "stopped". */
export function runOutcome(run) {
  if (!run) return null;
  const outcome = run.status === "completed" ? "done" : run.status === "failed" ? "failed" : run.status === "interrupted" ? "stopped" : "running";
  return { outcome, at: run.finishedAt || run.startedAt, reason: outcome === "failed" || outcome === "stopped" ? run.error || "" : "", manual: run.triggerType === "manual" };
}

/** A lane's interval, as the heartbeat runs it. */
export function laneInterval(charter = {}, lane) {
  const minutes = lane === "ceo" ? charter.heartbeat?.ceoMin ?? 60 : charter.heartbeat?.roleMin ?? 30;
  return Math.max(1, Number(minutes) || (lane === "ceo" ? 60 : 30)) * 60_000;
}

/**
 * When a lane runs next: never while the team or the lane is paused; the time its last run set when that is still
 * ahead; otherwise the next interval after its last run. A lane that never ran has none yet: it runs soon after
 * the app opens.
 */
export function laneNext({ active, paused, lastAt, nextAt, intervalMs, now = Date.now() }) {
  if (!active || paused) return null;
  if (nextAt && nextAt > now) return nextAt;
  if (!lastAt) return null;
  return lastAt + Math.max(1, Math.ceil((now - lastAt) / intervalMs)) * intervalMs;
}
