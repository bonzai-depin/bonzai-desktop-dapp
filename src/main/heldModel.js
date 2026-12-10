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

/**
 * The refusal for a held request while the server running here computes with linked devices without having borrowed
 * their memory: a consumer pipeline session, or a peer list chosen for other work. The model is not too large; that
 * work lends this device's model to other devices, and the team's records never go there.
 */
export const WITH_LINKED_DEVICES = "This device's model is running with linked devices right now, and this team's records never leave this device. Try again once that work has ended.";

/**
 * Why a held request may not use the model running here, or null when it may: memory pooled from linked devices
 * (refused as too large, with the version that fits), or a server started with linked devices' compute (`--rpc`).
 */
export function heldRefusal({ filename = "", pooled = false, running = false, rpcPeers = [] } = {}) {
  if (pooled) return tooLargeHere(filename);
  if (running && Array.isArray(rpcPeers) && rpcPeers.length > 0) {
    const error = new Error(WITH_LINKED_DEVICES);
    error.code = "model_with_linked_devices";
    return error;
  }
  return null;
}

/** A held start runs on this device alone: an explicit empty peer list, never the list picked for other work. */
export const launchedHere = (spec) => ({ ...spec, rpcPeers: [] });
