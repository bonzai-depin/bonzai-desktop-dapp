/**
 * The earned rule, in one place for every team. A kind of decision may be let go without asking
 * only after the owner approved it unchanged enough times in a row, only when the owner then turns
 * it on by name, and only for what stays inside the team and can be taken back. Whatever leaves the
 * team, moves money, publishes or deletes always waits for an explicit approval.
 */
export const UNCHANGED = "owner_unchanged";
/** The owner's most recent decisions on a kind, newest first, until one was not "approved unchanged". */
export function unchangedStreak(decisions = []) {
  const stop = decisions.findIndex((d) => (d?.decision ?? d) !== UNCHANGED);
  return stop === -1 ? decisions.length : stop;
}
/** `effect` says what an action touches: "internal" stays in the team's own records. */
export const EFFECTS = Object.freeze(["internal", "external", "financial", "publishing", "destructive"]);
/** Whether a kind can ever be earned: internal and reversible, nothing else. */
export const earnable = (spec) => !!spec && spec.effect === "internal" && spec.reversible === true;
/** Offered once: the streak is reached and the owner has not turned it on yet. */
export const offered = ({ streak, needed, enabled, spec }) => earnable(spec) && !enabled && streak >= needed;
/**
 * Whether one prepared action goes without asking: the owner let this kind go, the action was
 * prepared after that, and nothing in it is unverified.
 */
export const goesAlone = ({ spec, standing, action }) => earnable(spec) && !!standing && action.grounded !== false && !(action.createdAt < standing.enabledAt);
