/**
 * A proposal to buy the rendering of a production's shots left, as code builds it: the work, the
 * measured reason this device cannot do it within the owner's limit, the provider, the price exactly
 * as the provider posted it with its token symbol, and each thing that would leave, by name and size.
 * Nothing in it is written by a model. It is filed from the owner's screen (where the timings, the
 * discovery and the offer live), kept as a waiting action, and withdrawn as soon as its reason is gone.
 */
import { DEFAULT_RENDER_LIMIT_MINUTES } from "./renderEstimate.js";

export const BUY_RENDERING = "buy_rendering";
/** Music video and anime render shots; the podcast and every records team never buy rendering. */
export const RENDERING_WORKFLOWS = Object.freeze(["music-video-forge-v1.0.0", "manga-to-anime-v1.0.0"]);
/** What one job may carry: the request limit of a worker call, and the clips one delivery holds. */
export const REQUEST_BYTES = 2 * 1024 * 1024;
export const BATCH_SHOTS = 12;

export const rendersShots = (charter) => [charter?.template?.id, charter?.workspace?.executionWorkflowId, charter?.templateId].some((id) => RENDERING_WORKFLOWS.includes(id));
/** The owner's limit in minutes: their kept instruction, or one hour. */
export const limitMinutes = (rules = []) => rules.find((r) => r.rule === "render_limit")?.params?.minutes ?? DEFAULT_RENDER_LIMIT_MINUTES;
/** The subject of a production's proposal: one per production, whatever its figures become. */
export const needKey = (productionKey) => `market:${BUY_RENDERING}:${productionKey}`;

const int = (v, min = 0, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(v) && v >= min && v <= max;
const text = (v, max) => typeof v === "string" && v.trim().length > 0 && v.length <= max;
const fail = (sentence) => { throw new Error(sentence); };

/**
 * A need as the screen filed it, held to its shape: every figure a whole number from a measurement,
 * the price a decimal as posted, what leaves a list of named items with their sizes. Anything else
 * is refused rather than shown to the owner.
 */
export function checkNeed(input = {}) {
  const n = input || {};
  if (!text(n.productionKey, 300) || !n.productionKey.startsWith("media-production/")) fail("This proposal is not complete: the production.");
  if (!text(n.issueId, 120)) fail("This proposal is not complete: the task.");
  if (!RENDERING_WORKFLOWS.includes(n.workflowId)) fail("This proposal is not complete: a production that renders shots.");
  if (!int(n.shotsLeft, 1, 600) || !int(n.estimateSeconds, 1) || !(Number(n.perShotSeconds) > 0) || !text(n.settings, 60)) fail("This proposal is not complete: the measured time of the shots left.");
  const shots = n.batch?.shots;
  if (!Array.isArray(shots) || !shots.length || shots.length > BATCH_SHOTS || !shots.every((s) => int(s, 0, 599)) || new Set(shots).size !== shots.length || shots.length > n.shotsLeft) fail("This proposal is not complete: the shots of the job.");
  if (!int(n.batch.requestBytes, 1, REQUEST_BYTES)) fail("This proposal is not complete: a request within 2 MiB.");
  const p = n.provider || {};
  if (!text(p.peerId, 200) || !text(p.worker, 240) || !text(p.name, 120)) fail("This proposal is not complete: the provider.");
  const price = n.price || {};
  if (typeof price.amount !== "string" || !/^\d{1,18}(?:\.\d{1,18})?$/.test(price.amount) || !(Number(price.amount) > 0) || !/^[A-Za-z0-9]{1,11}$/.test(price.symbol || "")) fail("This proposal is not complete: the price as the provider posted it.");
  const leaves = n.leaves;
  if (!Array.isArray(leaves) || leaves.length !== shots.length * 2) fail("This proposal is not complete: what would leave.");
  for (const item of leaves) {
    if (!shots.includes(item?.shot)) fail("This proposal is not complete: what would leave.");
    if (item.what === "frame") { if (item.format !== "JPEG" || !int(item.bytes, 1, REQUEST_BYTES)) fail("This proposal is not complete: the size of each frame."); }
    else if (item.what === "prompt") { if (!int(item.chars, 1, 2000)) fail("This proposal is not complete: the length of each motion prompt."); }
    else fail("This proposal is not complete: what would leave.");
  }
  return {
    productionKey: n.productionKey, issueId: n.issueId, workflowId: n.workflowId, title: text(n.title, 160) ? n.title : "",
    shotsLeft: n.shotsLeft, estimateSeconds: n.estimateSeconds, perShotSeconds: Math.round(Number(n.perShotSeconds) * 10) / 10, settings: n.settings,
    batch: { shots: [...shots], requestBytes: n.batch.requestBytes },
    provider: { peerId: p.peerId, worker: p.worker, name: p.name.trim(), ...(text(p.agentId, 120) ? { agentId: p.agentId } : {}) },
    price: { amount: price.amount, symbol: price.symbol },
    leaves: leaves.map((item) => (item.what === "frame" ? { what: "frame", shot: item.shot, format: "JPEG", bytes: item.bytes } : { what: "prompt", shot: item.shot, chars: item.chars })),
  };
}

/** Whether a filed need still has its reason under the owner's limit as it is now. */
export function needStands(need, minutes) {
  return !!need && need.shotsLeft > 0 && need.estimateSeconds > minutes * 60;
}
