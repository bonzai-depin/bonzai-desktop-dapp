/**
 * A denial is recorded with the owner's reason, in the main process, whatever screen it came from: the team reads
 * why its work was set aside, and the trail keeps it. A denial without one is refused.
 */
export const NO_REASON = "Give the reason for this denial: the team reads it.";

/** The reason, trimmed and bounded, or an error when there is none. */
export function denialReason(value) {
  const reason = String(value ?? "").trim().slice(0, 1000);
  if (!reason) throw new Error(NO_REASON);
  return reason;
}
