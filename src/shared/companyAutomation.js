/** Pure policy helpers shared by the renderer scheduler and main-process DB. */

export const AUTOMATION_DEFAULTS = Object.freeze({
  maxActiveGoals: 8,
  maxOpenIssues: 30,
  maxAttempts: 3,
  retryBaseMs: 30_000,
  retryMaxMs: 30 * 60_000,
  staleRunMs: 10 * 60_000,
  leaseMs: 30 * 60_000,
});

// Workflow teams execute explicit requests with their supplied inputs. An idle
// production workspace is not permission to invent company goals or setup work.
export function allowsAutonomousPlanning(charter = {}) {
  return !charter.workspace?.executionWorkflowId;
}

/**
 * Whether a scheduled planning pass has anything to plan from. A team its owner has given no goal
 * and no task has been asked nothing: its mission alone is not an order to invent work, so the pass
 * does not run and no task appears on a team minutes old. The owner's own "plan now" always runs,
 * and a demonstration team plans by itself, which is what it demonstrates.
 */
// A goal still pursued, and a task not yet finished: what the owner asked and the team still owes. A cancelled or
// reached goal and a finished task ask nothing more of it.
export const liveGoal = (goal) => goal?.status === 'active';
export const openTask = (task) => !['done', 'cancelled'].includes(task?.status);
/**
 * Whether a scheduled planning pass has anything to work from: a live goal or an open task. `goals` and `tasks`
 * are the team's lists (a number is read as a count of live ones). A manual run and demo mode always plan.
 */
export function hasSomethingToPlan({ charter = {}, triggerType = 'scheduled', goals = 0, tasks = 0 } = {}) {
  if (triggerType !== 'scheduled' || charter.demoMode) return true;
  const count = (value, live) => (Array.isArray(value) ? value.filter(live).length : Number(value) || 0);
  return count(goals, liveGoal) > 0 || count(tasks, openTask) > 0;
}

// Keep earlier autonomous plans inspectable without running them as production
// requests. CEO-assigned work under an owner-created goal remains authorized.
export function isAutonomousWorkflowTask(charter, issue, parentGoal = null) {
  return !allowsAutonomousPlanning(charter) && issue?.createdBy === 'ceo'
    && (!issue.goalId || parentGoal?.createdBy === 'ceo');
}

export function automationPolicy(charter = {}) {
  const configured = charter.automation || {};
  return {
    maxActiveGoals: _bounded(configured.maxActiveGoals, 1, 100, AUTOMATION_DEFAULTS.maxActiveGoals),
    maxOpenIssues: _bounded(configured.maxOpenIssues, 1, 1000, AUTOMATION_DEFAULTS.maxOpenIssues),
    maxAttempts: _bounded(configured.maxAttempts, 1, 10, AUTOMATION_DEFAULTS.maxAttempts),
    retryBaseMs: _bounded(configured.retryBaseMs, 1_000, 60 * 60_000, AUTOMATION_DEFAULTS.retryBaseMs),
    retryMaxMs: _bounded(configured.retryMaxMs, 1_000, 24 * 60 * 60_000, AUTOMATION_DEFAULTS.retryMaxMs),
    staleRunMs: _bounded(configured.staleRunMs, 60_000, 60 * 60_000, AUTOMATION_DEFAULTS.staleRunMs),
    leaseMs: _bounded(configured.leaseMs, 60_000, 60 * 60_000, AUTOMATION_DEFAULTS.leaseMs),
  };
}

export function retryDelayMs(attempt, policy = AUTOMATION_DEFAULTS, jitterKey = "") {
  const exponent = Math.max(0, Number(attempt || 1) - 1);
  const base = policy.retryBaseMs * (2 ** exponent);
  if (!jitterKey) return Math.min(policy.retryMaxMs, base);
  const spread = 0.85 + (_hashFraction(jitterKey) * 0.3);
  return Math.min(policy.retryMaxMs, Math.round(base * spread));
}

export function normalizeIntent(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOP_WORDS.has(word))
    .sort()
    .join(" ");
}

export function intentSimilarity(left, right) {
  const a = new Set(normalizeIntent(left).split(" ").filter(Boolean));
  const b = new Set(normalizeIntent(right).split(" ").filter(Boolean));
  if (!a.size || !b.size) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection++;
  return intersection / new Set([...a, ...b]).size;
}

export function isDuplicateIntent(title, existingTitles, threshold = 0.72) {
  const normalized = normalizeIntent(title);
  if (!normalized) return true;
  return (existingTitles || []).some((candidate) => {
    const other = normalizeIntent(candidate);
    return other === normalized || intentSimilarity(normalized, other) >= threshold;
  });
}

/** The fixed reviews of purchasing and sales read records, not goals: a team with those roles keeps its scheduled pass when asked nothing. */
export function keepsRecordReviews(charter = {}) {
  return !!(charter.roles?.PurchasingManager || charter.roles?.BusinessDevelopment);
}

/**
 * What a team's automation says to its owner. A runtime error is said first. A team the owner paused reads
 * "Paused": the pause is the owner's, not a failure, and a failure from before the pause is said inside it.
 * Then, for a team that runs, a failure before anything that would read as "Ready" (repeated failures or a
 * run to review), a run in progress, and a team asked nothing whose pass does not run; a sales or
 * purchasing team still runs its record reviews, so it shows the health of its last run instead. `health`
 * is `automationHealth` of the team's state, or null.
 */
export function teamAutomationStatus({ charter = {}, goals = [], tasks = [], health = null, runtimeError = "" } = {}) {
  if (runtimeError) return { level: "error", label: "Needs attention", detail: runtimeError };
  if (charter.status !== "active") {
    return health && ["error", "warning"].includes(health.level)
      ? { level: "warning", label: "Paused", detail: "This team is paused. Its last run before the pause needs review.", reviewBeforePause: true }
      : { level: "idle", label: "Paused", detail: "This team is paused." };
  }
  if (health && ["error", "warning"].includes(health.level)) return health;
  if (health?.level === "running") return health;
  if (allowsAutonomousPlanning(charter) && !keepsRecordReviews(charter) && !hasSomethingToPlan({ charter, goals, tasks })) return { level: "idle", label: "Ready", detail: "Nothing asked yet: give the team a goal or a task." };
  return health || { level: "idle", label: "Ready", detail: "No run recorded yet" };
}

/**
 * The reasons a run ended because the owner paused, deleted or reconfigured the team, or quit the app.
 * They are events, not failures; earlier versions recorded them as a team's last error, so they are read past.
 */
export const OWNER_STOPS = new Set([
  "Team paused before this run finished.",
  "This team was stopped or reconfigured.",
  "Team execution stopped.",
  "This team is paused.",
  "This team no longer exists.",
  "Team configuration changed. Review the remaining task steps before continuing.",
]);

export function automationHealth(state, now = Date.now()) {
  if (!state) return { level: "idle", label: "Ready", detail: "No run recorded yet" };
  if (state.leaseExpiresAt > now) return { level: "running", label: "Running", detail: state.activeLane || "automation" };
  if ((state.consecutiveFailures || 0) >= 3) return { level: "error", label: "Needs attention", detail: state.lastError || "Repeated failures" };
  if (state.lastError && !OWNER_STOPS.has(state.lastError) && (!state.lastSuccessAt || state.updatedAt > state.lastSuccessAt)) {
    return { level: "warning", label: "Needs review", detail: state.lastError };
  }
  return { level: "healthy", label: "Ready", detail: "Waiting for the next task" };
}

function _bounded(value, min, max, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback;
}

function _hashFraction(value) {
  let hash = 2166136261;
  for (const char of String(value)) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 0xffffffff;
}

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "from", "into", "this", "that",
  "les", "des", "pour", "avec", "dans", "une", "sur", "aux",
]);
