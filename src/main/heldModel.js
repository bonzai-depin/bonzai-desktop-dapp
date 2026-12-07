/**
 * A request its team keeps on this device never borrows memory from a linked device. When the model
 * would need it, the request is refused with the version that would fit, never pooled silently.
 */
export const TOO_LARGE = Object.freeze({
  Q4: "Too large for this device: this team's records are never split across linked devices. Use the Q4 version for this team.",
  Q2: "Too large for this device: this team's records are never split across linked devices. Use the Q2 version for this team.",
  none: "Too large for this device: this team's records are never split across linked devices. Choose a smaller model for this team.",
});

/** The smaller version to name for a model file: Q4 below Q5–Q8 and full precision, Q2 below Q3–Q4, none below Q2. */
export function smallerTier(filename = "") {
  const f = String(filename).toLowerCase();
  if (/(?:^|[-_.])(?:i?q[5-8](?:_|\b)|f16|bf16|f32)/.test(f)) return "Q4";
  if (/(?:^|[-_.])i?q[34](?:_|\b)/.test(f)) return "Q2";
  return "none";
}

/** The refusal for a held request whose model would need a linked device's memory. */
export function tooLargeHere(filename = "") {
  const error = new Error(TOO_LARGE[smallerTier(filename)]);
  error.code = "model_too_large";
  return error;
}
