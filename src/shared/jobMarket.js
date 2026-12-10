import { CONFIG } from "../config/web3.config.js";
import { keepsRecords } from "./teamPrivacy.js";
import { marketConfigured } from "./marketConfig.js";

/**
 * Where the paid job market serves a team. It exists only where it is configured on the economy
 * network (escrow and token factory addresses set; unset is the default), and it only ever proposes
 * work to a media production team: a records team gets no market proposal of any kind.
 */
export const MARKET_ACTIONS = Object.freeze(["smartAgent.runWorker", "smartAgent.acceptJob", "smartAgent.submitResult", "smartAgent.withdrawEarnings"]);

/**
 * Selling (taking a job, sending its result) waits for the selling test: the team's "Delivered when" test passed
 * ten times in a row with nobody watching, on the owner's own material (docs/TEAM_OUTCOMES.md). Nothing counts
 * those passes yet, so no role sells.
 */
export const SELLING_ACTIONS = Object.freeze(["smartAgent.acceptJob", "smartAgent.submitResult"]);
/** What a media team's roles may propose on the market. */
export function roleMarketActions({ sellingTestPassed = false } = {}) {
  return MARKET_ACTIONS.filter((type) => sellingTestPassed || !SELLING_ACTIONS.includes(type));
}
/**
 * A role buys only what the owner bought: the video batch of a purchase the owner filed, approved and funded,
 * named by its funded job. Any other capability, or a job the owner did not fund, is refused.
 */
export function workerRunAllowed(action, fundedJobIds = []) {
  const jobId = String(action?.job?.jobId ?? "");
  return action?.capability === "video" && !!jobId && fundedJobIds.map(String).includes(jobId);
}

export { marketConfigured };

/** True when the market may propose work to this team: configured, and a media production team. */
export function marketServes(team, config = CONFIG) {
  return marketConfigured(config) && !keepsRecords(team);
}

/**
 * What the market cannot buy, said in the product instead of proposed. Speech captions need a
 * transcription no provider offers, and more sound than a request carries (2 MiB, about thirty seconds); a paid viewer request has no
 * settlement; and a job cannot name the model it runs on.
 */
export const MARKET_LIMITS = Object.freeze({
  "video-captioning": "Les sous-titres de la parole ne s’achètent pas sur le marché : aucun fournisseur ne transcrit la parole, et une demande ne transporte qu’environ trente secondes de son (2 Mio).",
  "live-streaming": "Les demandes payantes du public ne sont pas proposées : le marché n’a aucun règlement pour elles.",
});
export const NAMED_MODEL_LIMIT = "Un passage payant sur un modèle précis ne s’achète pas sur le marché : une mission ne peut pas nommer son modèle.";

/** The sentence saying what the market cannot buy for this team, or null (always null where the market is not configured). */
export function marketLimit(team, config = CONFIG) {
  if (!marketConfigured(config)) return null;
  const template = String(team?.templateId || team?.charter?.template?.id || "").replace(/-v\d+(?:\.\d+)*$/, "");
  return MARKET_LIMITS[template] || null;
}
