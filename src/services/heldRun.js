/**
 * While a workflow of a team whose rule keeps it on this device runs, every request the shared
 * workflow helpers make says it comes from company code. Those helpers serve every screen and know
 * no team; main holds a company request that names no team on this device: no provider, no peer, no
 * memory borrowed from a linked device. A request made by another screen during that run stays here
 * too: the run fails closed, never open.
 */
const runs = new Set();

/** Starts a held run; the returned function ends it. */
export function beginHeldRun() {
  const run = Symbol("held run");
  runs.add(run);
  return () => { runs.delete(run); };
}

/** What a request made now carries: `{ origin: "company" }` while a held run is active, else nothing. */
export const heldRun = () => (runs.size ? { origin: "company" } : {});

/**
 * What every bridge call a screen makes for a company task carries: the task's team, that it comes
 * from company code, and the task. Main holds the call to that team's rule (a records team stays on
 * this device), and holds on this device a call that names a task but no team. Without a task,
 * nothing: the screen keeps the app-wide rule.
 */
export function taskCall(task) {
  if (!task || typeof task !== "object") return {};
  return {
    ...(task.companyId ? { team: String(task.companyId) } : {}),
    origin: "company",
    ...(task.issueId ? { taskId: String(task.issueId) } : {}),
  };
}
