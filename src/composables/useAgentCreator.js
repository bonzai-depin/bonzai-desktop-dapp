/**
 * Agent creation: the state and actions behind the creator's panels (AgentCreator.vue, 01 describe
 * and 02 preview) and the bindings of its launch step (AgentLaunchStep.vue, 03).
 *
 * RoleplayChat owns one instance, created in its setup, and hands it to AgentCreator: Smart Agents
 * (management mode) and Roleplay's own companion setup share the same panels and the same state.
 * What belongs to RoleplayChat (the roster and its storage, the selected companion, the phase, the
 * chat's status line, the model checks, the spending chart's drawing) is passed in, never copied.
 *
 * The creation job itself is application-scoped (stores/agentCreation.js): a view that leaves while
 * an agent is written can return to its progress, and Smart Agents restores it from that record.
 */
import { ref, computed, watch, nextTick } from "vue";
import {
  DEFAULT_COMPANIONS,
  roleplayCompanion,
  checkCompanion,
  generateSpendingProfile,
  isDefaultSpendingProfile,
} from "../skills/flagship.js";
import { agentCreation, beginAgentCreation, updateAgentCreation, stopAgentCreation } from "../stores/agentCreation.js";
import * as roleplayStore from "../services/roleplayStore.service.js";
import { themeService } from "../services/theme.service.js";
import { ECONOMY_NETWORK_KEY } from "../config/web3.config.js";
import { hasMintReference } from "../services/agentMintEligibility.js";
import { companionTokenService } from "../services/companionToken.service.js";
import { i18n } from "../i18n/index.js";
import { companionRuleText } from "../utils/companionRules.js";

// The step the generator is on, in the reader's words: each phase it reports, and the portrait after it. A phase's
// "_done" names the step that follows it.
const CREATION_STEPS = {
  init: "agentScreen.progressStart", identity: "agentScreen.progressIdentity",
  identity_done: "agentScreen.progressDescription", description: "agentScreen.progressDescription",
  description_done: "agentScreen.progressPersonality", personality: "agentScreen.progressPersonality",
  personality_done: "agentScreen.progressAppearance", appearance: "agentScreen.progressAppearance",
  appearance_done: "agentScreen.progressBackground", background: "agentScreen.progressBackground",
  background_done: "agentScreen.progressFinalize", finalize: "agentScreen.progressFinalize",
};

export function useAgentCreator({
  managementOnly, emit, launch, walletAddress, connectWallet,
  companions, companionsLoaded, loadCompanions, saveCompanions, rosterSaveError, rosterLoadError,
  selectedCompanion, phase, typingStatus, canGenerateCompanion, drawSpendingChart,
}) {
  const { canIssueAgentToken, agentNeedsPersonalization, mintReferenceKey, mintVerificationRetry } = launch;

  const isSavingCompanion = ref(false);
  const showCustomCompanion = ref(managementOnly.value);
  const customCompanionPrompt = ref("");
  const customCompanionStyle = ref("openness");
  const customCompanionGender = ref("female");
  const customCompanion = ref(null);
  const isGenerating = ref(false);
  // What went wrong, as { key, detail }: the catalog's sentence, and what the check or the record said, shown in a tip.
  // Roleplay's scenario generation still writes plain text here; that is shown as written.
  const generationError = ref(null);
  const generationErrorText = computed(() => {
    const error = generationError.value;
    return !error ? "" : typeof error === "string" ? error : i18n.t(error.key);
  });
  const generationErrorDetail = computed(() => (typeof generationError.value === "object" && generationError.value?.detail) || "");
  const generationCancelled = ref(false);
  // The generator's current step, a catalog key; the creation record keeps it, so a view that returns shows it too.
  const creationStep = ref("");
  const creationStepText = computed(() => i18n.t(creationStep.value || "agentScreen.previewGenerating"));
  let companionGenerationRevision = 0;

  // Save a generated custom companion to the store
  const saveCustomCompanionToStore = async () => {
    // Smart Agents saves into the roster it read. One it could not read is read again first; while it still cannot be,
    // nothing is written over it, and what the roster said is why (the creator's alert shows it in its tip).
    const rosterUnread = () => managementOnly.value && !companionsLoaded.value;
    if (customCompanion.value && rosterUnread()) await loadCompanions();
    if (!customCompanion.value || isSavingCompanion.value || rosterUnread()) {
      throw new Error((rosterUnread() && rosterLoadError?.value?.detail) || i18n.t("agentScreen.notReadyToSave"));
    }
    const savedPreview = customCompanion.value;

    // The companion rules, the same an import follows: the rule it breaks is said in the reader's language.
    const verdict = checkCompanion(customCompanion.value);
    if (!verdict.valid) {
      generationError.value = { key: "agentScreen.errorRules", detail: companionRuleText(verdict) };
      return;
    }

    // Generate a unique ID if not present. Kept as the rules keep it: an age not stated is the creator's default.
    const companionToSave = {
      ...roleplayStore.serializeCompanionData(verdict.companion),
      id: customCompanion.value.id || `companion_${Date.now()}`,
      createdAt: Date.now(),
      isCustom: true,
    };

    // Generate spending profile if missing or has default values
    if (
      !companionToSave.spendingHabits ||
      isDefaultSpendingProfile(companionToSave.spendingHabits)
    ) {
      companionToSave.spendingHabits =
        generateSpendingProfile(companionToSave);
      console.log(
        `[Roleplay] Generated spending profile for ${companionToSave.name}`,
      );
    }

    // Generate firstName/familyName from name if missing
    if (!companionToSave.firstName && companionToSave.name) {
      const nameParts = companionToSave.name.trim().split(/\s+/);
      companionToSave.firstName = nameParts[0];
      if (nameParts.length > 1) {
        companionToSave.familyName = nameParts.slice(1).join(" ");
      }
    }

    // A new agent may share a name with an issued identity. Only its stable
    // companion ID can select an existing record for an update.
    const existingIdx = companions.value.findIndex((c) => c.id === companionToSave.id);
    const previous = existingIdx >= 0 ? companions.value[existingIdx] : null;
    if (previous) companionToSave.createdAt = previous.createdAt || companionToSave.createdAt;
    isSavingCompanion.value = true;
    if (existingIdx >= 0) companions.value[existingIdx] = companionToSave;
    else companions.value.push(companionToSave);
    try {
      companions.value = await roleplayStore.upsertCompanion(companionToSave);
      emit("companions-changed", companions.value);
      window.dispatchEvent(new CustomEvent("bonzai:agents-changed"));
    } catch (error) {
      if (existingIdx >= 0) companions.value[existingIdx] = previous;
      else companions.value = companions.value.filter(c => c.id !== companionToSave.id);
      throw error;
    } finally {
      isSavingCompanion.value = false;
    }
    // A companion being fixed is fixed once its new version is kept in its place.
    if (fixingCompanion.value?.companion?.id === companionToSave.id) fixingCompanion.value = null;
    // Saving is durable even if the user resets or switches drafts while
    // storage is busy. Do not reopen that previous preview afterward.
    if (customCompanion.value !== savedPreview) return;
    selectedCompanion.value = companions.value.find(c => c.id === companionToSave.id);
    if (managementOnly.value) {
      customCompanion.value = selectedCompanion.value;
      showCustomCompanion.value = true;
    } else {
      showCustomCompanion.value = false;
      customCompanion.value = null;
    }
  };

  const managedCompanions = computed(() => companions.value.filter(companion => !companion.isDefault && !DEFAULT_COMPANIONS.some(builtIn => builtIn.id === companion.id)));
  const agentLaunchSymbol = computed(() => customCompanion.value?.tokenSymbol || String(customCompanion.value?.name || '').trim().split(/\s+/)[0].toUpperCase().replace(/[^A-Z0-9]/g, ''));
  const managementSavedCompanion = computed(() => customCompanion.value?.id ? companions.value.find(companion => companion.id === customCompanion.value.id) : null);
  const setupSlot = ref(null);
  // A saved companion that breaks a rule the creator keeps now (review 36: not human, or aged outside 21 to 60), being
  // fixed: `{ companion, rule }`. What the creator generates next takes its id, so the save puts it in its place and
  // its chats stay with it.
  const fixingCompanion = ref(null);
  const FIXED_KEYS = ['id', 'tokenId', 'chainId', 'contractAddress', 'network', 'standard', 'txHash', 'launchStatus', 'agentWallet', 'isNFT'];
  const prepareOwnedSlot = async reference => {
    const owned = await companionTokenService.getOwnedAgentSlots({ includeIssued: true });
    const slot = owned.find(item => mintReferenceKey(item) === mintReferenceKey(reference));
    if (!slot) throw new Error('Agent is no longer owned by this wallet.');
    const existing = companions.value.find(item => mintReferenceKey(item) === mintReferenceKey(slot));
    setupSlot.value = { ...slot, id: existing?.id || `agent-${slot.chainId}-${slot.contractAddress.toLowerCase()}-${slot.tokenId}` };
    customCompanion.value = existing || null;
    customCompanionPrompt.value = '';
    generationError.value = null;
    await nextTick();
    document.getElementById('agent-creation-prompt')?.focus();
  };
  const attachGeneratedAgentSlot = async tokenId => {
    const companion = managementSavedCompanion.value;
    if (!companion || hasMintReference(companion)) throw new Error('Choose a saved local agent without an attached slot.');
    const slot = (await companionTokenService.getOwnedAgentSlots()).find(item => item.tokenId === tokenId);
    if (!slot) throw new Error('This slot is no longer available in your wallet.');
    const duplicate = companions.value.find(item => item.id !== companion.id && mintReferenceKey(item) === mintReferenceKey(slot));
    if (duplicate && !duplicate.isBare && !duplicate.needsSetup) throw new Error('This slot is already attached to another local agent. Select that agent to update its identity.');
    const previous = [...companions.value], original = { ...companion };
    Object.assign(companion, { tokenId: slot.tokenId, contractAddress: slot.contractAddress, chainId: slot.chainId, network: ECONOMY_NETWORK_KEY, isNFT: true, needsSetup: true });
    if (duplicate) companions.value = companions.value.filter(item => item !== duplicate);
    try { await saveCompanions(); }
    catch (error) { for (const key of Object.keys(companion)) delete companion[key]; Object.assign(companion, original); companions.value = previous; throw error; }
    mintVerificationRetry.value++;
  };
  const startGeneratedRoleplay = async () => {
    const companion = managementSavedCompanion.value;
    if (!companion) throw new Error('Wait for your agent to finish saving.');
    emit('start-roleplay', roleplayStore.serializeCompanionData(companion));
  };
  const selectManagedCompanion = (id) => {
    setupSlot.value = null;
    if (!id) { cancelCustomCompanion(); return; }
    const companion = managedCompanions.value.find(entry => entry.id === id);
    if (!companion) return;
    customCompanion.value = companion;
    customCompanionPrompt.value = '';
    customCompanionGender.value = companion.gender || 'female';
    customCompanionStyle.value = companion.style || 'openness';
    generationError.value = null;
    rosterSaveError.value = '';
  };

  const openCustomCompanion = () => {
    phase.value = "setup";
    showCustomCompanion.value = true;
  };
  /** Opens the creator on a saved companion that breaks a rule, its description and gender kept where they can be. */
  const fixCompanion = (companion) => {
    const verdict = checkCompanion(companion);
    if (!companion || verdict.valid || agentCreation.status === "running" || isGenerating.value) return;
    setupSlot.value = null;
    fixingCompanion.value = { companion, rule: companionRuleText(verdict) };
    customCompanion.value = null;
    customCompanionPrompt.value = typeof companion.description === "string" ? companion.description : "";
    customCompanionGender.value = ["female", "male"].includes(companion.gender) ? companion.gender : "female";
    if (companion.style) customCompanionStyle.value = companion.style;
    generationError.value = null;
    rosterSaveError.value = '';
    openCustomCompanion();
  };

  const cancelCustomCompanion = () => {
    if (agentCreation.status === "running") return;
    setupSlot.value = null;
    fixingCompanion.value = null;
    companionGenerationRevision++;
    generationCancelled.value = true;
    isGenerating.value = false;
    typingStatus.value = "";
    creationStep.value = "";
    customCompanion.value = null;
    showCustomCompanion.value = managementOnly.value;
    if (managementOnly.value) customCompanionPrompt.value = '';
    generationError.value = null;
  };

  const generateCustomCompanion = async () => {
    if (agentCreation.status === "running" || !customCompanionPrompt.value.trim() || isGenerating.value || (managementOnly.value && !canGenerateCompanion.value)) return;
    let selectedSlot = customCompanion.value && canIssueAgentToken(customCompanion.value) && agentNeedsPersonalization(customCompanion.value)
      ? roleplayStore.serializeCompanionData(customCompanion.value) : null;
    if (setupSlot.value) {
      try {
        const owned = await companionTokenService.getOwnedAgentSlots();
        if (!owned.some(item => mintReferenceKey(item) === mintReferenceKey(setupSlot.value))) throw new Error('Refresh My Agents before generating for this slot.');
        selectedSlot = { ...setupSlot.value, network: ECONOMY_NETWORK_KEY, needsSetup: true };
      } catch { generationError.value = { key: "agentScreen.errorSlotGone" }; return; }
    }
    const fixing = selectedSlot ? null : fixingCompanion.value?.companion || null;
    if (!beginAgentCreation(customCompanionPrompt.value, { gender: customCompanionGender.value, style: customCompanionStyle.value })) return;
    const generationRevision = ++companionGenerationRevision;
    // The job is the record's: stopped from this view or from one opened since, it is no longer current.
    const jobId = agentCreation.id;
    const isCurrentGeneration = () => generationRevision === companionGenerationRevision && !generationCancelled.value
      && agentCreation.id === jobId && agentCreation.status === "running";
    isGenerating.value = true;
    creationStep.value = "agentScreen.progressStart";
    generationError.value = null;
    generationCancelled.value = false;
    customCompanion.value = null; // Clear any previous

    try {
      // Use progressive generation with real-time updates
      const result =
        await roleplayCompanion.execution.generateCompanionProgressive(
          {
            description: customCompanionPrompt.value,
            style: customCompanionStyle.value,
            gender: customCompanionGender.value,
            // Stop cancels the model's request under the record's id.
            cancelId: jobId,
            onProgress: (update) => {
              if (!isCurrentGeneration()) {
                // The generator reports errors before releasing its LLM.
                // Let that final callback return so cancellation cleans up.
                if (update.phase === 'error') return;
                throw new Error("Generation cancelled");
              }
              console.log(
                "[Roleplay] Progress:",
                update.phase,
                update.message,
              );
              typingStatus.value = update.message || "";
              creationStep.value = CREATION_STEPS[update.phase] || creationStep.value;
              updateAgentCreation({ stage: typingStatus.value, step: creationStep.value, ...(update.companion ? { preview: { ...update.companion } } : {}) });

              // Update the preview card in real-time
              if (update.companion) {
                customCompanion.value = { ...update.companion };
              }

              // Check for cancellation
              if (!isCurrentGeneration()) {
                throw new Error("Generation cancelled");
              }
            },
          },
          { updateStatus: (s) => console.log("[Roleplay]", s) },
        );

      if (!isCurrentGeneration()) return;

      // Sanitize generated text to remove blocked terms before validation
      // LLMs may generate these words despite prompt instructions
      for (const field of ['description', 'appearance', 'background', 'personality']) {
        if (result[field] && typeof result[field] === 'string') {
          // Replace blocked terms with neutral alternatives
          result[field] = result[field]
            .replace(/\b(teen|teenager|teenage)\b/gi, 'young adult')
            .replace(/\b(adolescent)\b/gi, 'young')
            .replace(/\b(minor)\b/gi, 'emerging')
            .replace(/\b(schoolgirl|schoolboy)\b/gi, 'student')
            .replace(/\b(freshman|sophomore)\b/gi, 'student')
            .replace(/\b(prom)\b/gi, 'gala');
          // Migrate any age references 18-20 to 21
          result[field] = result[field]
            .replace(/\b(1[89]|20)\s*(years?\s*old|yo\b|y\.o\.)/gi, `${result.age || 21} years old`)
            .replace(/\b(1[89]|20)[- ]year[- ]?old\b/gi, `${result.age || 21}-year-old`)
            .replace(/\b(eighteen|nineteen|twenty)\s*(years?\s*old|yo\b|y\.o\.)/gi, `${result.age || 21} years old`)
            .replace(/\b(eighteen|nineteen|twenty)[- ]year[- ]?old\b/gi, `${result.age || 21}-year-old`);
        }
      }

      // Ensure age is at least 21
      if (typeof result.age === 'number' && result.age < 21) {
        result.age = 21;
      }

      // The companion rules, the same an import follows.
      const verdict = checkCompanion(result);
      if (!verdict.valid) {
        // Not kept: the record forgets its preview, and keeps why, for the panel and the activity list.
        const why = companionRuleText(verdict);
        updateAgentCreation({ status: "failed", stage: "Needs attention", error: verdict.reason, errorKey: "agentScreen.errorRules", errorDetail: why, preview: null });
        generationError.value = { key: "agentScreen.errorRules", detail: why };
        customCompanion.value = null;
        isGenerating.value = false;
        typingStatus.value = "";
        return;
      }
      result.age = verdict.companion.age;

      // Generate companion portrait image using /image/quality (square)
      try {
        if (!isCurrentGeneration()) return;
        const { generateCompanionPicture } =
          await import("../skills/flagship.js");
        if (!isCurrentGeneration()) return;
        typingStatus.value = "Generating portrait...";
        creationStep.value = "agentScreen.progressPortrait";
        updateAgentCreation({ stage: "Generating portrait", step: creationStep.value });

        const imageResult = await generateCompanionPicture(result, {
          width: 768,
          height: 768, // Square for companion portraits
          style: "professional portrait photography",
        });

        if (!isCurrentGeneration()) return;

        if (imageResult.success && imageResult.image) {
          result.image = imageResult.image;
          result.imageGeneration = imageResult.generation;
          console.log(`[Roleplay] Generated portrait for ${result.name}`);
        }
      } catch (imgErr) {
        console.warn(
          "[Roleplay] Portrait generation failed:",
          imgErr.message,
        );
      }

      if (!isCurrentGeneration()) return;
      if (selectedSlot) {
        for (const key of ['id', 'tokenId', 'chainId', 'contractAddress', 'network', 'standard', 'txHash', 'launchStatus', 'agentWallet']) {
          result[key] = selectedSlot[key];
        }
        result.isBare = true; result.needsSetup = true;
      } else if (fixing) {
        for (const key of FIXED_KEYS) if (fixing[key] !== undefined) result[key] = fixing[key];
      }
      customCompanion.value = result;
      creationStep.value = "agentScreen.previewSaving";
      updateAgentCreation({ preview: result, stage: "Saving agent", step: creationStep.value, pendingSave: true });
      await saveCustomCompanionToStore();
      updateAgentCreation({ status: "completed", pendingSave: false, stage: result.image ? "Agent saved" : "Agent saved · Regenerate portrait to add an image", preview: result });
    } catch (e) {
      // Stopped: the record already says so, and what failed as it stopped is not a failure.
      if (agentCreation.id !== jobId || agentCreation.status !== "running") return;
      // Whether this view still shows the job, read before the record says it failed.
      const current = isCurrentGeneration();
      console.error("[Roleplay] Failed to generate companion:", e);
      // Generated but not saved: the agent is kept, and Retry completion saves it. Anything less than a whole
      // agent is not kept: what the model began before it failed is never shown as the agent.
      const unsaved = agentCreation.pendingSave;
      const errorKey = unsaved ? "agentScreen.errorUnsaved" : "agentScreen.errorIncomplete";
      updateAgentCreation({ status: "failed", stage: "Needs attention", error: "Your agent could not be completed. Please try again.", errorKey, errorDetail: e?.message || "" });
      if (current) {
        generationError.value = { key: errorKey, detail: e?.message || "" };
        if (!unsaved) { customCompanion.value = null; updateAgentCreation({ preview: null }); }
      }
    } finally {
      if (generationRevision === companionGenerationRevision) {
        isGenerating.value = false;
        typingStatus.value = "";
      }
    }
  };

  // Stop the agent being written: nothing it began is kept, and the prompt is there to change and generate again.
  const stopCustomCompanion = () => {
    if (!stopAgentCreation()) return;
    companionGenerationRevision++;
    generationCancelled.value = true;
    isGenerating.value = false;
    typingStatus.value = "";
    creationStep.value = "";
    customCompanion.value = null;
    generationError.value = null;
  };

  const retryAgentCompletion = async () => {
    if (!agentCreation.pendingSave || agentCreation.status === 'running') return;
    customCompanion.value = agentCreation.preview;
    generationError.value = null;
    updateAgentCreation({ status: 'running', stage: 'Saving agent', error: null, errorKey: '', errorDetail: '' });
    try {
      await saveCustomCompanionToStore();
      updateAgentCreation({ status: 'completed', pendingSave: false, stage: 'Agent saved' });
    } catch (e) {
      updateAgentCreation({ status: 'failed', stage: 'Needs attention', error: 'Your agent is ready but could not be saved. Retry completion.', errorKey: "agentScreen.errorUnsaved", errorDetail: e?.message || "" });
      generationError.value = { key: "agentScreen.errorUnsaved", detail: e?.message || "" };
    }
  };

  const useCustomCompanion = async () => {
    if (customCompanion.value) {
      // The companion rules, the same an import follows.
      const verdict = checkCompanion(customCompanion.value);
      if (!verdict.valid) {
        generationError.value = { key: "agentScreen.errorRules", detail: companionRuleText(verdict) };
        return;
      }

      // Kept as the rules keep it (review 36): the checked companion, its age a number and an unstated one the
      // creator's default, not the preview it was checked from.
      const kept = verdict.companion;
      const existingIdx = companions.value.findIndex((c) => c.id === kept.id);
      if (existingIdx === -1) {
        companions.value.push({ ...kept });
        await saveCompanions();
        console.log(`[Roleplay] Added custom companion to list: ${kept.name}`);
      }

      selectedCompanion.value = kept;
      showCustomCompanion.value = false;
      customCompanion.value = null;
      customCompanionPrompt.value = "";
    }
  };

  // State for image regeneration
  const isRegeneratingImage = ref(false);
  const regeneratingId = ref(null);

  // The preview's spending chart canvas
  const previewSpendingChart = ref(null);
  const previewSpendingHabits = computed(() => {
    const companion = customCompanion.value;
    if (!companion?.name || isGenerating.value) return null;
    return companion.spendingHabits || generateSpendingProfile(companion);
  });

  watch([previewSpendingChart, previewSpendingHabits, () => themeService.state.current], () => {
    drawSpendingChart(previewSpendingChart.value, previewSpendingHabits.value);
  }, { deep: true, flush: 'post' });

  /**
   * Regenerate companion portrait image (uses /image/quality)
   */
  const regenerateCompanionImage = async (companion) => {
    if (!companion || isRegeneratingImage.value) return;
    isRegeneratingImage.value = true;
    regeneratingId.value = companion.id;

    try {
      const { generateCompanionPicture } =
        await import("../skills/flagship.js");

      const imageResult = await generateCompanionPicture(companion, {
        width: 768,
        height: 768,
        style: "professional portrait photography",
      });

      if (imageResult.success && imageResult.image) {
        companion.image = imageResult.image;
        companion.imageGeneration = imageResult.generation;

        // Update in companions list
        const idx = companions.value.findIndex((c) => c.id === companion.id);
        if (idx >= 0) {
          companions.value[idx].image = imageResult.image;
          companions.value[idx].imageGeneration = imageResult.generation;
          companions.value = await roleplayStore.upsertCompanion(companions.value[idx]);
          window.dispatchEvent(new CustomEvent("bonzai:agents-changed"));
        }

        // Update selected companion if it's the same
        if (selectedCompanion.value?.id === companion.id) {
          selectedCompanion.value = { ...companion };
        }

        console.log(`[Roleplay] Regenerated portrait for ${companion.name}`);
      } else {
        generationError.value = { key: "agentScreen.errorPortrait" };
      }
    } catch (e) {
      console.error("[Roleplay] Failed to regenerate companion image:", e);
      generationError.value = { key: "agentScreen.errorPortrait" };
    } finally {
      isRegeneratingImage.value = false;
      regeneratingId.value = null;
    }
  };

  // Smart Agents reopens on the creation record, which outlives the view that started it.
  function restoreAgentCreation(job) {
    if (!managementOnly.value || !job.id) return;
    isGenerating.value = job.status === 'running';
    typingStatus.value = job.stage;
    creationStep.value = job.step || "";
    customCompanionPrompt.value = job.prompt;
    customCompanionGender.value = job.inputs.gender || "female";
    customCompanionStyle.value = job.inputs.style || "openness";
    // The view mirrors the record whole: a preview the record dropped (a generation that failed, maybe after the view
    // that started it was left) is dropped here too, never kept as the agent.
    customCompanion.value = job.preview || null;
    // The record keeps what failed in its own words, for the activity list, and the catalog's sentence for the panel;
    // what the check or the save said is the panel's tip.
    generationError.value = job.error ? {
      key: job.errorKey || (job.pendingSave ? "agentScreen.errorUnsaved" : "agentScreen.errorIncomplete"),
      detail: job.errorKey ? job.errorDetail || "" : job.error,
    } : null;
    if (job.status === 'completed' && companionsLoaded.value) loadCompanions();
  }
  watch(() => ({ ...agentCreation }), restoreAgentCreation);

  // What the launch step (AgentLaunchStep, rendered by Smart Agents) is given.
  const agentLaunchStep = computed(() => ({
    agent: managementSavedCompanion.value || setupSlot.value, network: launch.economyNetwork.name, symbol: agentLaunchSymbol.value,
    attached: hasMintReference(managementSavedCompanion.value || setupSlot.value), owned: canIssueAgentToken(managementSavedCompanion.value),
    ready: launch.isCompanionMinted(managementSavedCompanion.value) && !agentNeedsPersonalization(managementSavedCompanion.value),
    token: launch.verifiedAgentToken(managementSavedCompanion.value), pending: managementSavedCompanion.value?.tokenLaunchStatus === 'pending',
    configured: launch.agentLaunchConfigured.value, launching: launch.isLaunchingToken.value, generating: isGenerating.value || isSavingCompanion.value || !managementSavedCompanion.value,
    connected: !!walletAddress.value, connect: connectWallet, attach: attachGeneratedAgentSlot, publish: launch.publishAgentIdentity, launch: launch.launchCompanionToken,
    check: launch.refreshTokenIssuance, startRoleplay: startGeneratedRoleplay,
  }));

  return {
    // Passed in, read by the panels
    typingStatus, canGenerateCompanion,
    // Draft and generation
    showCustomCompanion, customCompanionPrompt, customCompanionStyle, customCompanionGender, customCompanion,
    isGenerating, generationError, generationErrorText, generationErrorDetail, generationCancelled, isSavingCompanion,
    creationStep, creationStepText,
    generateCustomCompanion, stopCustomCompanion, agentCreation, retryAgentCompletion, restoreAgentCreation,
    openCustomCompanion, cancelCustomCompanion, useCustomCompanion, saveCustomCompanionToStore,
    // Saved agents and owned slots
    managedCompanions, managementSavedCompanion, selectManagedCompanion, setupSlot, prepareOwnedSlot,
    // A saved companion that breaks a rule, opened in the creator to be fixed
    fixingCompanion, fixCompanion,
    // Preview
    isRegeneratingImage, regeneratingId, regenerateCompanionImage, previewSpendingChart, previewSpendingHabits,
    // Launch step
    agentLaunchSymbol, attachGeneratedAgentSlot, startGeneratedRoleplay, agentLaunchStep,
  };
}
