import { CONFIG } from "../config/web3.config.js";
import { keepsRecords } from "./teamPrivacy.js";

/**
 * Where the paid job market serves a team. It exists only where it is configured on the economy
 * network (escrow and token factory addresses set; unset is the default), and it only ever proposes
 * work to a media production team: a records team gets no market proposal of any kind.
 */
export const MARKET_ACTIONS = Object.freeze(["smartAgent.runWorker", "smartAgent.acceptJob", "smartAgent.submitResult", "smartAgent.withdrawEarnings"]);

/** True when the job escrow and the agent token factory are configured on the economy network. */
export function marketConfigured(config = CONFIG) {
  return Boolean(config?.contributionEconomy?.jobEscrowAddress && (config?.smartAgentIssuance?.factoryAddress || config?.companionTokenFactory?.contractAddress));
}

/** True when the market may propose work to this team: configured, and a media production team. */
export function marketServes(team, config = CONFIG) {
  return marketConfigured(config) && !keepsRecords(team);
}

/**
 * What the market cannot buy, said in the product instead of proposed. Speech captions need a
 * speech capability no provider has and audio a request cannot carry; a paid viewer request has no
 * settlement; and a job cannot name the model it runs on.
 */
export const MARKET_LIMITS = Object.freeze({
  "video-captioning": "Les sous-titres de la parole ne s’achètent pas sur le marché : aucun fournisseur ne traite la parole, et une demande ne peut pas transporter d’audio.",
  "live-streaming": "Les demandes payantes du public ne sont pas proposées : le marché n’a aucun règlement pour elles.",
});
export const NAMED_MODEL_LIMIT = "Un passage payant sur un modèle précis ne s’achète pas sur le marché : une mission ne peut pas nommer son modèle.";

/** The sentence saying what the market cannot buy for this team, or null (always null where the market is not configured). */
export function marketLimit(team, config = CONFIG) {
  if (!marketConfigured(config)) return null;
  const template = String(team?.templateId || team?.charter?.template?.id || "").replace(/-v\d+(?:\.\d+)*$/, "");
  return MARKET_LIMITS[template] || null;
}
