/**
 * The day an owner sets on a proposal (a sales follow-up day, a maintenance slot) is to come, and within a year. Main
 * refuses any other (teamStanding.decide, gmaoActions.decide) and the approval card keeps Allow off for it, from this
 * one rule (review 25): a day the card lets through is a day main accepts.
 */
export const DAY_MS = 86400000;
export const LATEST_DAYS = 366;

/** What is wrong with a day, as the card's missing code: "date" (none, or not to come), "far" (past a year), or null. */
export function dayProblem(ms, now = Date.now()) {
  if (!Number.isFinite(ms) || ms <= now) return "date";
  if (ms > now + LATEST_DAYS * DAY_MS) return "far";
  return null;
}
