/**
 * What comes back to a team from elsewhere, a provider agent's answer or a finished managed
 * production, is received, not delivered. Code checks it first; then it waits for the owner's
 * review like any other result, and the task is done only once they approve it.
 *
 * A received result that fails its checks is kept as evidence, but it is never offered for
 * approval: the task says what is wrong with it.
 */
export const REVIEWED_ACTIONS = Object.freeze(["runWorkflow", "smartAgent.runWorker"]);

/** True when this step holds a received result the owner has not reviewed yet. */
export function awaitsReview(step) {
  return REVIEWED_ACTIONS.includes(step?.action?.type) && step.status === "requires_input"
    && step.output?.status === "ready_for_review" && Array.isArray(step.output.contentIds) && step.output.contentIds.length > 0;
}

// The kind of file each capability asks for; a capability not listed asks for text.
const FILE_KIND = Object.freeze({ image: "image/", audio: "audio/", music: "audio/", video: "video/", "3d": "model/", fineTune: "application/" });

/**
 * The checks code makes on a provider's answer before the owner sees it: something came back, each
 * file holds bytes, and each file is the kind of work that was asked for. Returns the problems found,
 * as sentences, or an empty list.
 */
export function receivedProblems({ capability, text, artifacts } = {}) {
  const files = Array.isArray(artifacts) ? artifacts : [];
  const kind = FILE_KIND[capability];
  const problems = [];
  if (!String(text ?? "").trim() && !files.length) problems.push("Nothing came back: the answer is empty.");
  if (kind && !files.length && String(text ?? "").trim()) problems.push("The work asked for a file and none came back.");
  if (files.some((file) => !(Number(file?.size) > 0))) problems.push("A file that came back is empty.");
  if (kind && files.some((file) => !String(file?.mimeType || "").toLowerCase().startsWith(kind))) problems.push("A file that came back is not the kind of work asked for.");
  return problems;
}
