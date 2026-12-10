/**
 * Agent launch: the verified onchain identity of saved agents and their social token.
 *
 * Shared by the roster cards in RoleplayChat and the launch step of agent creation
 * (AgentLaunchStep, through useAgentCreator). The roster stays with its owner, which
 * passes it in with the function that saves it.
 */
import { ref, computed, watch } from "vue";
import { ethers } from "ethers";
import { CONFIG, ECONOMY_NETWORK_KEY } from "../config/web3.config.js";
import { companionTokenService } from "../services/companionToken.service.js";
import { hasMintReference } from "../services/agentMintEligibility.js";
import * as roleplayStore from "../services/roleplayStore.service.js";
import { web3Service } from "../services/web3.service.js";

export function useAgentLaunch({ companions, saveCompanions, walletAddress }) {
  const economyNetwork = CONFIG.networks[ECONOMY_NETWORK_KEY];

  // Companion Token Launch state
  const isLaunchingToken = ref(false);
  const launchingTokenCompanionId = ref(null);

  const verifiedMints = ref({});
  const mintVerificationRetry = ref(0);
  const mintReferenceKey = c => `${c?.chainId}:${c?.contractAddress?.toLowerCase()}:${c?.tokenId}`;
  const agentNeedsPersonalization = c => Boolean(c?.needsSetup) || verifiedMints.value[mintReferenceKey(c)]?.ready === false;
  const verifiedAgentToken = c => verifiedMints.value[mintReferenceKey(c)]?.tokenAddress || null;
  const isCompanionMinted = c => Boolean(verifiedMints.value[mintReferenceKey(c)]);
  const canIssueAgentToken = c => isCompanionMinted(c) && agentLaunchConfigured.value &&
    c.contractAddress?.toLowerCase() === CONFIG.smartAgentIssuance.contractAddress.toLowerCase() &&
    verifiedMints.value[mintReferenceKey(c)].owner.toLowerCase() === walletAddress.value?.toLowerCase();

  /**
   * Issue a token from the verified minted slot’s reserve
   * @param {Object} companion - The companion to launch token for
   */
  const refreshTokenIssuance = async companion => {
    try {
      const result = await companionTokenService.refreshIssuance(companion);
      Object.assign(companion, result.success ? { tokenAddress: result.tokenAddress, poolId: result.poolId, tokenLaunchStatus: result.tokenLaunchStatus } : { tokenLaunchStatus: result.tokenLaunchStatus });
      await saveCompanions();
      mintVerificationRetry.value++;
      if (result.error) alert(result.error);
    } catch (error) { alert(error.message); }
  };

  const publishAgentIdentity = async companion => {
    if (!canIssueAgentToken(companion) || isLaunchingToken.value) return;
    if (!confirm('Publish this minted agent’s profile and portrait? Public storage fees and network gas may apply. Token issuance remains a separate action.')) return;
    isLaunchingToken.value = true;
    try {
      const result = await companionTokenService.personalizeAgent(roleplayStore.serializeCompanionData(companion));
      Object.assign(companion, result);
      await saveCompanions();
      mintVerificationRetry.value++;
    } catch (error) { alert(error.message); }
    finally { isLaunchingToken.value = false; }
  };

  const launchCompanionToken = async companion => {
    if (!canIssueAgentToken(companion) || isLaunchingToken.value) return;
    isLaunchingToken.value = true; launchingTokenCompanionId.value = companion.id;
    try {
      const terms = await companionTokenService.getIssuanceTerms(companion);
      const minimum = prompt('Minimum NVDA to receive for the reserved 1 ETH (use a current swap quote):');
      if (minimum == null) return;
      const minNvdaOut = ethers.parseUnits(minimum.trim(), terms.decimals);
      if (minNvdaOut <= 0n) throw new Error('Enter a positive minimum NVDA amount.');
      if (!confirm(`Issue ${terms.name} (${terms.symbol})?\n\nUse the slot’s reserved 1 ETH to purchase at least ${minimum} NVDA. Allocate 96% of supply to permanent liquidity and 4% to ${terms.wallet}. Zero LP trading fees. Your wallet pays network gas only.`)) return;
      const result = await companionTokenService.launchToken(companion, {
        reviewedIdentity: terms, minNvdaOut: minNvdaOut.toString(), deadline: Math.floor(Date.now()/1000) + 600,
        onSubmitted: async () => saveCompanions(),
      });
      if (result.success) Object.assign(companion, { tokenAddress: result.tokenAddress, poolId: result.poolId, tokenSymbol: terms.symbol, tokenLaunchTx: result.txHash, tokenLaunchStatus: 'confirmed' });
      else if (result.tokenLaunchStatus) companion.tokenLaunchStatus = result.tokenLaunchStatus;
      await saveCompanions();
      mintVerificationRetry.value++;
      if (result.error) alert(result.error);
    } catch (error) { alert(error.message); }
    finally { isLaunchingToken.value = false; launchingTokenCompanionId.value = null; }
  };

  let mintVerificationRevision = 0;
  watch(() => [mintVerificationRetry.value, walletAddress.value, web3Service.state.currentChainId,
    ...companions.value.map(mintReferenceKey)], async () => {
    const revision = ++mintVerificationRevision;
    verifiedMints.value = {};
    const verified = {};
    await Promise.all(companions.value.filter(hasMintReference).map(async companion => {
      try { verified[mintReferenceKey(companion)] = await companionTokenService.verifyMint(companion); }
      catch { /* Unavailable RPC and unverified imports never grant issuance access. */ }
    }));
    if (revision === mintVerificationRevision) verifiedMints.value = verified;
  }, { immediate: true });

  const agentLaunchConfigured = computed(() => Boolean(CONFIG.smartAgentIssuance?.contractAddress && CONFIG.smartAgentIssuance?.factoryAddress));

  return {
    economyNetwork,
    isLaunchingToken, launchingTokenCompanionId,
    verifiedMints, mintVerificationRetry, mintReferenceKey,
    agentNeedsPersonalization, verifiedAgentToken, isCompanionMinted, canIssueAgentToken, agentLaunchConfigured,
    refreshTokenIssuance, publishAgentIdentity, launchCompanionToken,
  };
}
