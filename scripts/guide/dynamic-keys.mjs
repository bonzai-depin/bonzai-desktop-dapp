// The catalog keys a swept view builds at run time, and every key each one can be. The guard reads a key
// written in the template ($t('a.b'), or either side of busy ? 'a.busy' : 'a.idle'), but not one held in data
// ($t(row.label)) or put together (`agentScreen.${missing}`). Each such argument, as the template writes it, is
// declared here with the keys it produces. test/guide.test.mjs holds the list to the source: every declared
// key, or its last part when the template puts it together, is written in that file, exists in the seven
// languages, and a declaration whose argument is gone from the template is refused.
export const DYNAMIC_KEYS = {
  "src/App.vue": {
    // The measured speed of each kind of work, in the device specs dialog.
    "row.label": ["shellScreen.perfText", "nav.image", "nav.video", "nav.audio", "shellScreen.perfMusic", "nav.game"],
  },
  "src/components/ApplicationActivityBar.vue": {
    // The three timings of a companion working on its own.
    "field.label": ["shellScreen.awayAfter", "shellScreen.updateEvery", "shellScreen.stopAfter"],
  },
  "src/components/GenerativeText.vue": {
    // The follow-up chips under an answer.
    "chip.label": ["chatScreen.chipDeeper", "chatScreen.chipClarify", "chatScreen.chipCode"],
    "chip.tip": ["chatScreen.chipDeeperTip", "chatScreen.chipClarifyTip", "chatScreen.chipCodeTip"],
  },
  "src/components/generative/GenerationDrafts.vue": {
    // What became of the last save, open, restore or delete.
    "message": ["genScreen.draftSaved", "genScreen.draftSaveFailed", "genScreen.draftsOpenFailed", "genScreen.draftRestored", "genScreen.draftRestoreFailed", "genScreen.draftDeleteFailed"],
  },
  "src/components/AgentCreator.vue": {
    // The five traits a personality can lean on.
    "style.key": ["agentScreen.styleOpenness", "agentScreen.styleConscientiousness", "agentScreen.styleExtraversion", "agentScreen.styleAgreeableness", "agentScreen.styleNeuroticism"],
  },
  "src/components/AgentLaunchStep.vue": {
    // What became of the slot purchase the step shows, as the transaction journal keeps it.
    "purchaseStatus": ["agentScreen.launchTxPending", "agentScreen.launchTxDone", "agentScreen.launchReverted", "agentScreen.launchTxReplaced", "agentScreen.launchTxCancelled"],
  },
  "src/components/AgentServiceOfferEditor.vue": {
    // How a buyer may use each chosen asset, and what the service delivers.
    "useLabels[use]": ["agentScreen.offerUseKnowledge", "agentScreen.offerUseModel", "agentScreen.offerUseDelivery"],
    "cap.label": ["agentScreen.offerCapAssets", "agentScreen.offerCapText", "agentScreen.offerCap3d", "agentScreen.offerCapSkill", "agentScreen.offerCapImage", "agentScreen.offerCapVideo", "agentScreen.offerCapAudio", "agentScreen.offerCapMusic"],
    "notice": ["agentScreen.offerSaved"],
    // Why the offer cannot be published yet.
    "`agentScreen.${missing}`": ["agentScreen.whyMeasured", "agentScreen.whyH3", "agentScreen.whyAsset"],
  },
};
