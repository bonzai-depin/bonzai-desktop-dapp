import { CONFIG } from "../config/web3.config.js";

/**
 * Whether the paid job market exists on the economy network: the job escrow and an agent token
 * factory are configured (unset is the default). Kept apart from `jobMarket.js` so the main process
 * reads it without the renderer's catalog of teams.
 */
export function marketConfigured(config = CONFIG) {
  return Boolean(config?.contributionEconomy?.jobEscrowAddress && (config?.smartAgentIssuance?.factoryAddress || config?.companionTokenFactory?.contractAddress));
}
