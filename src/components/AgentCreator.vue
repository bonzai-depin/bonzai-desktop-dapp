<template>
  <div ref="root" class="custom-companion-form" :class="managementOnly ? 'agent-creation-layout' : 'agent-creation-form'">
    <div class="companion-creation-editor" data-tour="agent-create-describe">
      <header v-if="managementOnly" class="agent-creation-heading">
        <span class="agent-stage-label">01 / {{ $t('agentScreen.createStage') }}</span>
        <h2 class="fira-sans-condensed-black-italic">{{ $t('agentScreen.purposeTitle') }}</h2>
        <p v-if="setupSlot" class="agent-slot-context">{{ $t('agentScreen.slotContext', { id: setupSlot.tokenId }) }}</p>
        <p>{{ $t('agentScreen.purposeLead') }}</p>
      </header>
      <!-- A saved companion that breaks a rule, opened here to be fixed: what is made next takes its place. -->
      <div v-if="fixingCompanion" class="bz-notice bz-notice--info agent-fix-notice" role="status">
        <span class="material-symbols-outlined bz-notice__icon" aria-hidden="true">info</span>
        <p class="bz-notice__body">{{ $t('agentScreen.companionFixing', { name: fixingCompanion.companion.name, rule: fixingCompanion.rule }) }}</p>
      </div>
      <div class="agent-creation-prompt">
        <label v-if="managementOnly" class="agent-creation-label" for="agent-creation-prompt">{{ $t('agentScreen.describeLabel') }}</label>
        <textarea
          ref="promptField"
          v-model="customCompanionPrompt"
          :id="managementOnly ? 'agent-creation-prompt' : undefined"
          :disabled="isGenerating"
          class="bz-field-textarea agent-creation-textarea"
          :placeholder="$t(managementOnly ? 'agentScreen.describePlaceholder' : 'agentScreen.companionPlaceholder')"
          :aria-label="$t(managementOnly ? 'agentScreen.describeName' : 'agentScreen.companionName')"
          v-tip="$t(managementOnly ? 'agentScreen.describeTip' : 'agentScreen.companionTip')"
          :rows="managementOnly ? 6 : 3"
        ></textarea>
      </div>
      <div class="agent-creation-controls">
        <label class="agent-identity-control">
          <span class="agent-creation-label">{{ $t('agentScreen.gender') }}</span>
          <select v-model="customCompanionGender" class="bz-field-input" :disabled="isGenerating" v-tip="$t('agentScreen.genderTip')">
            <option value="female">{{ $t('agentScreen.genderFemale') }}</option>
            <option value="male">{{ $t('agentScreen.genderMale') }}</option>
          </select>
        </label>
        <label class="agent-identity-control">
          <span class="agent-creation-label">{{ $t('agentScreen.personality') }}</span>
          <select v-model="customCompanionStyle" class="bz-field-input" :disabled="isGenerating" v-tip="$t('agentScreen.personalityTip')">
            <option v-for="style in STYLES" :key="style.value" :value="style.value">{{ $t(style.key) }}</option>
          </select>
        </label>
        <div class="agent-generate-actions">
          <!-- Generation is local and free: no access level gates it. It leads until there is something to act on. -->
          <button
            class="bz-btn agent-generate"
            :class="generateLeads ? 'bz-btn--agent-cta' : 'bz-btn--secondary'"
            :disabled="!customCompanionPrompt.trim() || isGenerating || (managementOnly && !canGenerateCompanion)"
            v-tip="$t(managementOnly && !canGenerateCompanion ? 'agentScreen.generateNeedsModels' : managementOnly ? 'agentScreen.generateTip' : 'agentScreen.generateCompanionTip')"
            @click="generateCustomCompanion"
          >
            <span class="material-symbols-outlined" :class="{ 'agent-spin': isGenerating }" aria-hidden="true">{{ isGenerating ? 'progress_activity' : 'magic_button' }}</span>
            {{ $t(isGenerating ? 'agentScreen.generating' : 'agentScreen.generate') }}
          </button>
          <!-- While the agent is written it can be stopped; a save under way is a moment, and is not. -->
          <button
            v-if="isGenerating && !agentCreation.pendingSave"
            ref="stopButton"
            class="bz-btn bz-btn--ghost"
            v-tip="$t('agentScreen.stopTip')"
            @click="stop"
          >{{ $t('agentScreen.stop') }}</button>
          <button
            v-if="!isGenerating && (!managementOnly || customCompanion || customCompanionPrompt)"
            class="bz-btn bz-btn--ghost"
            v-tip="$t(managementOnly ? 'agentScreen.resetTip' : 'agentScreen.cancelTip')"
            @click="reset"
          >
            {{ $t(managementOnly ? 'agentScreen.reset' : 'agentScreen.cancel') }}
          </button>
        </div>
      </div>
      <div v-if="generationError" class="bz-notice bz-notice--danger agent-creation-error" role="alert">
        <span class="material-symbols-outlined bz-notice__icon" aria-hidden="true">error</span>
        <p
          class="bz-notice__body"
          :tabindex="generationErrorDetail ? 0 : undefined"
          v-tip="generationErrorDetail ? { name: $t('agentScreen.errorDetail'), text: generationErrorDetail } : ''"
        >{{ generationErrorText }}</p>
        <BzCloseButton size="sm" @click="dismissError" />
      </div>
      <button v-if="retryPending" ref="retryButton" class="bz-btn bz-btn--primary agent-creation-retry" v-tip="$t('agentScreen.retryTip')" @click="retry">{{ $t('agentScreen.retryCompletion') }}</button>
      <div v-if="managementOnly && managedCompanions.length" class="agent-saved-picker">
        <label class="agent-creation-label" for="saved-smart-agents">{{ $t('agentScreen.savedAgents') }}</label>
        <select
          id="saved-smart-agents"
          class="bz-field-input"
          :aria-label="$t('agentScreen.savedAgentsName')"
          :value="managementSavedCompanion?.id || ''"
          :disabled="isGenerating"
          v-tip="$t('agentScreen.savedAgentsTip')"
          @change="selectManagedCompanion($event.target.value)"
        >
          <option value="">{{ $t('agentScreen.newAgent') }}</option>
          <option v-for="agent in managedCompanions" :key="agent.id" :value="agent.id">{{ agent.name }}</option>
        </select>
      </div>
    </div>
    <!-- The progressive preview is also the initial placeholder. -->
    <div
      v-if="managementOnly || customCompanion || isGenerating"
      class="custom-companion-preview"
      data-tour="agent-create-preview"
      :class="{ 'agent-preview-placeholder': managementOnly && !customCompanion }"
      :aria-busy="isGenerating"
    >
      <span v-if="managementOnly" class="agent-stage-label">02 / {{ $t('agentScreen.previewStage') }}</span>
      <div v-if="managementOnly" class="agent-preview-heading">
        <h3 ref="previewHeading" tabindex="-1" class="companion-name fira-sans-condensed-black-italic" :aria-label="customCompanion?.name ? undefined : $t('agentScreen.namePreview')">
          <span v-if="customCompanion?.name" class="agent-preview-name">{{ customCompanion.name }}</span>
          <span v-else class="agent-placeholder-line agent-placeholder-line--name" aria-hidden="true"></span>
        </h3>
        <span class="agent-preview-state" role="status">{{ $t(isGenerating ? 'agentScreen.previewGenerating' : isSavingCompanion ? 'agentScreen.previewSaving' : managementSavedCompanion ? 'agentScreen.previewSaved' : customCompanion?.name ? 'agentScreen.previewUnsaved' : 'agentScreen.previewEmpty') }}</span>
      </div>
      <p v-if="isGenerating && creationStep" class="generation-status">
        <span class="material-symbols-outlined agent-spin" aria-hidden="true">progress_activity</span>
        <span>{{ creationStepText }}</span>
      </p>

      <div class="agent-preview-body">
        <div class="custom-preview-portrait" :class="{ 'agent-portrait-preview': managementOnly }">
          <img
            v-if="customCompanion?.image"
            :src="getImageSrc(customCompanion.image)"
            :alt="customCompanion?.name || $t('agentScreen.portrait')"
            class="companion-preview-img"
          />
          <div v-else class="no-portrait" :class="{ 'skeleton-pulse': isGenerating && !customCompanion?.name }">
            <span class="material-symbols-outlined" aria-hidden="true">{{ customCompanion ? getAvatarIcon(customCompanion.avatar, customCompanion.gender) : 'person' }}</span>
          </div>
        </div>
        <div class="agent-preview-info">
          <h3 v-if="!managementOnly && (customCompanion?.name || isGenerating)" class="agent-preview-title fira-sans-condensed-black-italic">
            <span v-if="customCompanion?.name" class="agent-preview-name">{{ customCompanion.name }}</span>
            <span v-else class="skeleton-text agent-skeleton agent-skeleton--name"></span>
          </h3>

          <div class="agent-preview-bio">
            <p v-if="customCompanion?.shortBio || customCompanion?.description">
              {{ managementOnly ? (customCompanion.shortBio || customCompanion.description) : customCompanion.description }}
            </p>
            <div v-else-if="managementOnly" class="agent-placeholder-bio" :aria-label="$t('agentScreen.bioPreview')">
              <span v-for="index in 3" :key="index" class="agent-placeholder-line" aria-hidden="true"></span>
            </div>
            <div v-else-if="isGenerating" class="skeleton-lines" aria-hidden="true">
              <span class="skeleton-text agent-skeleton agent-skeleton--line"></span>
              <span class="skeleton-text agent-skeleton agent-skeleton--line agent-skeleton--short"></span>
            </div>
          </div>

          <figure v-if="managementOnly" class="agent-preview-spending" :data-profile="previewSpendingHabits ? 'generated' : 'placeholder'">
            <figcaption>{{ $t('agentScreen.spendingProfile') }}</figcaption>
            <canvas ref="previewSpendingChart" class="agent-preview-spending__chart" width="320" height="320" role="img" :aria-label="$t(previewSpendingHabits ? 'agentScreen.spendingProfileShown' : 'agentScreen.spendingProfileEmpty')"></canvas>
          </figure>

          <!-- Personality traits: the first five, then how many more, named in a tip -->
          <ul v-if="traits.length" class="agent-preview-traits" :aria-label="$t('agentScreen.traits')">
            <li v-for="(trait, index) in traits.slice(0, 5)" :key="index" class="agent-preview-trait">{{ trait }}</li>
            <li v-if="traits.length > 5" class="agent-preview-trait agent-preview-trait--more" tabindex="0" v-tip="traits.slice(5).join(', ')">{{ $tc('agentScreen.traitsMore', traits.length - 5) }}</li>
          </ul>
          <div v-else-if="managementOnly || isGenerating" class="agent-preview-traits" aria-hidden="true">
            <span v-for="index in 3" :key="index" class="agent-placeholder-line agent-placeholder-line--trait"></span>
          </div>

          <details v-if="customCompanion?.appearance" class="agent-preview-detail">
            <summary v-tip="$t('agentScreen.appearanceTip')"><span class="material-symbols-outlined" aria-hidden="true">visibility</span>{{ $t('agentScreen.appearance') }}</summary>
            <p>{{ customCompanion.appearance }}</p>
          </details>
          <details v-if="customCompanion?.background" class="agent-preview-detail">
            <summary v-tip="$t('agentScreen.backgroundTip')"><span class="material-symbols-outlined" aria-hidden="true">history_edu</span>{{ $t('agentScreen.background') }}</summary>
            <p>{{ customCompanion.background }}</p>
          </details>

          <!-- Once it is generated: Roleplay picks it; both can paint a new portrait. -->
          <div v-if="!isGenerating && customCompanion?.name" class="agent-preview-actions">
            <button v-if="!managementOnly" ref="pickButton" class="bz-btn bz-btn--agent-cta" v-tip="$t('agentScreen.pickTip')" @click="useCustomCompanion">
              <span class="material-symbols-outlined" aria-hidden="true">check</span>
              {{ $t('agentScreen.pick') }}
            </button>
            <button class="bz-btn bz-btn--secondary" :disabled="isRegeneratingImage" v-tip="$t('agentScreen.regenerateTip')" @click="regenerateCompanionImage(customCompanion)">
              <span class="material-symbols-outlined" :class="{ 'agent-spin': isRegeneratingImage && regeneratingId === customCompanion.id }" aria-hidden="true">{{ isRegeneratingImage && regeneratingId === customCompanion.id ? 'progress_activity' : 'image' }}</span>
              {{ $t('agentScreen.regeneratePortrait') }}
            </button>
          </div>
        </div>
      </div>
    </div>
    <slot name="launch" />
  </div>
</template>

<script>
import { computed, nextTick, ref, watch } from "vue";
import BzCloseButton from "./BzCloseButton.vue";

// The five traits a personality leans on, in the order the generator knows them.
const STYLES = [
  { value: "openness", key: "agentScreen.styleOpenness" },
  { value: "conscientiousness", key: "agentScreen.styleConscientiousness" },
  { value: "extraversion", key: "agentScreen.styleExtraversion" },
  { value: "agreeableness", key: "agentScreen.styleAgreeableness" },
  { value: "neuroticism", key: "agentScreen.styleNeuroticism" },
];

// Agent creation's panels: 01 describes the agent, 02 previews it while it is made; the third stage is slotted in
// (Smart Agents' launch step). Smart Agents (managementOnly) and Roleplay's own companion setup draw these same
// panels. Their state and actions are the host's useAgentCreator instance (`creator`); the image helpers are the
// host's as well. Generation is local and free, so no access level gates it.
export default {
  name: "AgentCreator",
  components: { BzCloseButton },
  props: {
    creator: { type: Object, required: true },
    managementOnly: { type: Boolean, default: false },
    getImageSrc: { type: Function, required: true },
    getAvatarIcon: { type: Function, required: true },
  },
  setup(props) {
    const { customCompanion, isGenerating, agentCreation, canGenerateCompanion, generationError } = props.creator;
    // The generated personality, one trait per comma-separated item.
    const traits = computed(() => String(customCompanion.value?.personality || '')
      .split(',').map(trait => trait.trim()).filter(Boolean));
    // A generated agent that could not be saved: retrying the save is the one thing to do.
    const retryPending = computed(() => agentCreation.pendingSave && agentCreation.status === 'failed');
    // One filled button per state, the next usable action: the requirement card's Download while the models are
    // missing, then Generate, then Retry completion when the save failed; once an agent is made, the launch step leads.
    const generateLeads = computed(() => (!props.managementOnly || canGenerateCompanion.value)
      && !retryPending.value && !(customCompanion.value?.name && !isGenerating.value));

    // Focus follows the work, so a keyboard is never left on the page's body (review 31). It moves only when the
    // control that held it is gone or it was in the creator, never taking it from elsewhere.
    const root = ref(null), promptField = ref(null), stopButton = ref(null), retryButton = ref(null);
    const previewHeading = ref(null), pickButton = ref(null);
    const focus = async (target) => {
      await nextTick();
      const held = document.activeElement;
      if (held && held !== document.body && !root.value?.contains(held)) return;
      target()?.focus();
    };
    // What can recover from a failure: Retry completion when the agent waits to be saved, else the prompt.
    const recovering = () => retryButton.value || promptField.value;
    // A finished agent: its name, announced (Smart Agents), or Pick (Roleplay's own setup).
    const finished = () => (props.managementOnly ? previewHeading.value : pickButton.value);
    watch(isGenerating, (now, before) => {
      if (now && !before) focus(() => stopButton.value);
      else if (!now && before) focus(() => (retryPending.value || !customCompanion.value?.name ? recovering() : finished()));
    });
    const stop = () => { props.creator.stopCustomCompanion(); focus(() => promptField.value); };
    const reset = () => { props.creator.cancelCustomCompanion(); focus(() => promptField.value); };
    const dismissError = () => { generationError.value = null; focus(recovering); };
    const retry = async () => {
      focus(() => previewHeading.value);
      await props.creator.retryAgentCompletion();
      focus(() => (retryPending.value ? retryButton.value : finished()));
    };
    return {
      ...props.creator, traits, retryPending, generateLeads, STYLES,
      root, promptField, stopButton, retryButton, previewHeading, pickButton, stop, reset, dismissError, retry,
    };
  },
};
</script>

<style scoped>
/* Both hosts. Roleplay draws the form on its own surface (RoleplayChat's .custom-companion-form); Smart Agents draws
   three panels (RoleplayChat's root carries .is-agent-management, and the third panel is the launch step it slots in). */
.custom-companion-form { --agent-preview-width: calc(var(--bz-space-8) * 5); --agent-portrait-size: calc(var(--bz-space-8) * 2.5); }
.agent-creation-label { display: block; margin: 0 0 var(--bz-space-2); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); color: var(--bz-fg); }
.agent-creation-textarea { display: block; border-color: var(--bz-border-strong); font-size: var(--bz-type-body); line-height: var(--bz-leading-body); }
.custom-companion-form select.bz-field-input { border-color: var(--bz-border-strong); font-size: var(--bz-type-body); }
.custom-companion-form :is(textarea, select):focus-visible { outline: 2px solid var(--bz-border-brand); outline-offset: 2px; }
.agent-creation-controls { display: flex; flex-wrap: wrap; align-items: flex-end; gap: var(--bz-space-3); margin: var(--bz-space-3) 0 0; }
.agent-identity-control { display: block; min-width: 0; }
.agent-generate-actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--bz-space-3); }
.agent-creation-error { margin: var(--bz-space-4) 0 0; }
.agent-creation-error .bz-notice__body { margin: 0; font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.agent-creation-retry { margin-top: var(--bz-space-3); }
.agent-spin { animation: bz-spin 1.2s linear infinite; }
@media (prefers-reduced-motion: reduce) { .agent-spin { animation: none; } }

/* The preview: portrait, name, biography, traits, and what is behind the two disclosures. */
.custom-companion-preview { text-align: start; }
.agent-creation-form .custom-companion-preview { margin-top: var(--bz-space-4); }
.generation-status { display: flex; align-items: center; gap: var(--bz-space-2); margin: 0 0 var(--bz-space-3); padding: var(--bz-space-2) var(--bz-space-3); border-radius: var(--bz-r-xs); background: var(--bz-scrim-soft); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); color: var(--bz-fg); }
.generation-status .material-symbols-outlined { font-size: var(--bz-type-16); }
.agent-preview-body { display: flex; align-items: center; gap: var(--bz-space-5); padding: var(--bz-space-5); }
.agent-preview-info { flex: 1; min-width: 0; }
.custom-preview-portrait { display: flex; flex: none; align-items: center; justify-content: center; width: var(--agent-portrait-size); aspect-ratio: 1; overflow: hidden; border-radius: var(--bz-r-sm); background: var(--bz-scrim); }
.companion-preview-img { display: block; width: 100%; height: 100%; object-fit: cover; }
.no-portrait { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; color: var(--bz-fg-mid); }
.no-portrait .material-symbols-outlined { font-size: calc(var(--bz-type-24) * 2); }
.agent-preview-title { margin: 0; font-size: var(--bz-type-24); line-height: var(--bz-leading-view-title); overflow-wrap: anywhere; }
.agent-preview-name { color: var(--bz-fg); }
.agent-preview-bio { margin-top: var(--bz-space-2); }
.agent-preview-bio p { margin: 0; font-size: var(--bz-type-body); line-height: var(--bz-leading-body); color: var(--bz-fg-mid); }
.skeleton-lines { display: flex; flex-direction: column; gap: var(--bz-space-1); }
.agent-skeleton { display: block; border-radius: var(--bz-r-xs); }
.agent-skeleton--name { width: calc(var(--agent-portrait-size) * 0.9); height: var(--bz-type-24); }
.agent-skeleton--line { width: 100%; height: var(--bz-type-16); }
.agent-skeleton--short { width: 80%; }
.agent-placeholder-line { display: block; height: var(--bz-space-2); border-radius: var(--bz-r-sm); background: var(--bz-border-strong); }
.agent-placeholder-line--name { width: calc(var(--bz-space-8) * 2); height: var(--bz-type-14); }
.agent-placeholder-bio { display: grid; gap: var(--bz-space-2); padding: var(--bz-space-1) 0; }
.agent-placeholder-bio .agent-placeholder-line:last-child { width: 65%; }
.agent-placeholder-line--trait { width: var(--bz-space-8); height: var(--bz-space-5); border-radius: var(--bz-r-pill); }
.agent-preview-traits { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); margin: var(--bz-space-4) 0 0; padding: 0; list-style: none; }
.agent-preview-trait { display: inline-block; padding: var(--bz-space-1) var(--bz-space-3); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-pill); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); color: var(--bz-fg); }
.agent-preview-trait::first-letter { text-transform: uppercase; }
.agent-preview-trait--more { color: var(--bz-fg-mid); cursor: help; }
.agent-preview-trait--more:focus-visible { outline: 2px solid var(--bz-border-brand); outline-offset: 2px; }
.agent-preview-detail { margin: var(--bz-space-3) 0 0; }
.agent-preview-detail summary { font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); color: var(--bz-fg-mid); cursor: pointer; }
.agent-preview-detail summary .material-symbols-outlined { margin-inline-end: var(--bz-space-1); font-size: var(--bz-type-14); vertical-align: middle; }
.agent-preview-detail p { max-width: var(--bz-measure); margin: var(--bz-space-2) 0 0; padding-inline-start: var(--bz-space-3); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); color: var(--bz-fg-mid); }
.agent-preview-actions { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); margin-top: var(--bz-space-4); }

/* Roleplay: one surface, the controls in a row under the description. */
.agent-creation-form { margin-top: var(--bz-space-5); padding: var(--bz-space-5); }

/* Smart Agents: three equal panels, 01 describe, 02 preview, 03 the launch step, a section's distance apart. Where
   the view (RoleplayChat's .is-agent-management, the query container) is narrower than three panels need, they stack,
   and so do the identity controls. A container query cannot read a token, so the switch is made without one: under
   --agent-panels-fit, --agent-stack is a basis wider than the row, and each panel takes a row of its own; over it, the
   basis is nothing and the panels share the row. */
.is-agent-management .agent-creation-layout {
  --agent-panels-fit: calc(var(--bz-space-8) * 14 + var(--bz-space-1));
  --agent-stack: calc((var(--agent-panels-fit) - 100cqw) * 999);
  display: flex; flex-wrap: wrap; align-items: stretch; gap: var(--bz-space-6); min-width: 0;
  /* At least a screen's worth under the app's header and the view's own. */
  min-height: max(calc(var(--bz-space-8) * 10), calc(100dvh - var(--bz-space-8) * 5 - var(--bz-space-6)));
  margin: 0; padding: 0; border: 0; background: transparent;
}
.is-agent-management .companion-creation-editor,
.is-agent-management .custom-companion-preview,
.is-agent-management :slotted(.agent-launch-section) {
  box-sizing: border-box; display: flex; flex: 1 1 var(--agent-stack); flex-direction: column; min-width: 0; max-width: none; margin: 0;
  padding: clamp(var(--bz-space-4), 2cqw, var(--bz-space-5));
  border: 1px solid var(--bz-border); border-radius: var(--bz-r-md); background: var(--bz-panel); overflow: visible;
}
.is-agent-management .agent-creation-heading { margin: 0 0 var(--bz-space-5); }
.is-agent-management .agent-creation-heading h2 { margin: var(--bz-space-2) 0 var(--bz-space-3); font-size: var(--bz-type-28); line-height: var(--bz-leading-view-title); color: var(--bz-fg); }
.is-agent-management .agent-creation-heading p { margin: 0; font-size: var(--bz-type-body); line-height: var(--bz-leading-body); color: var(--bz-fg-mid); }
.is-agent-management .agent-creation-heading .agent-slot-context { margin-bottom: var(--bz-space-2); color: var(--bz-fg); }
.is-agent-management .agent-creation-controls { align-items: flex-start; margin-top: var(--bz-space-4); }
.is-agent-management .agent-identity-control { flex: 1 1 var(--agent-stack); }
.is-agent-management .agent-generate-actions { flex-basis: 100%; padding-top: var(--bz-space-2); }
.is-agent-management .agent-generate { flex: 1; }
.is-agent-management .agent-saved-picker { margin-top: auto; padding-top: var(--bz-space-5); border-top: 1px solid var(--bz-border); }
.is-agent-management .agent-preview-heading { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--bz-space-2); min-height: var(--bz-space-6); margin: var(--bz-space-2) 0 var(--bz-space-5); }
.is-agent-management .agent-preview-heading .companion-name { display: flex; align-items: center; min-width: 0; margin: 0; font-size: var(--bz-type-section-title); line-height: var(--bz-leading-section-title); overflow-wrap: anywhere; }
.is-agent-management .agent-preview-state { font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); color: var(--bz-fg-mid); }
.is-agent-management .agent-preview-body { flex-direction: column; align-items: stretch; gap: var(--bz-space-4); padding: 0; }
/* The square artwork as it is, without a printed-photo frame, as wide as the spending chart. */
.is-agent-management .agent-portrait-preview { width: 100%; max-width: var(--agent-preview-width); margin-inline: auto; background: var(--bz-card); }
.is-agent-management .agent-preview-bio { margin-top: 0; padding-top: var(--bz-space-4); border-top: 1px solid var(--bz-border); }
.is-agent-management .agent-preview-spending { display: grid; gap: var(--bz-space-3); margin: var(--bz-space-5) 0 0; padding-block: var(--bz-space-4); border-block: 1px solid var(--bz-border); }
.is-agent-management .agent-preview-spending figcaption { font-size: var(--bz-type-meta); font-weight: var(--bz-weight-strong); line-height: var(--bz-leading-meta); color: var(--bz-fg-mid); }
/* Drawn at the width it is shown (RoleplayChat's drawSpendingChart), so its labels keep the micro type size. */
.agent-preview-spending__chart { display: block; width: 100%; max-width: var(--agent-preview-width); height: auto; aspect-ratio: 1; margin-inline: auto; }
</style>
