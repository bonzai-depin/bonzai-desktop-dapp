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
