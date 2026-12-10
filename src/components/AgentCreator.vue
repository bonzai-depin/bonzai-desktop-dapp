<template>
  <div class="custom-companion-form" :class="managementOnly ? 'agent-creation-layout' : 'mt-5 p-5'">
    <div class="companion-creation-editor">
    <header v-if="managementOnly" class="agent-creation-heading">
      <span class="agent-stage-label">01 / CREATE</span>
      <h2 class="fira-sans-condensed-black-italic">Give it a purpose</h2>
      <p v-if="setupSlot" class="agent-slot-context">Agent #{{ setupSlot.tokenId }} · Generate → Saved automatically → Publish identity → Launch token</p>
      <p>Start with a role. Generate its identity, portrait and personality.</p>
    </header>
    <div class="field">
      <label v-if="managementOnly" class="agent-creation-label" for="agent-creation-prompt">Describe your agent</label>
      <div class="control">
        <textarea
          v-model="customCompanionPrompt"
          :id="managementOnly ? 'agent-creation-prompt' : undefined"
          :disabled="isGenerating"
          class="textarea is-large"
          :placeholder="managementOnly ? 'A creative director who turns product ideas into thoughtful campaigns. Curious, precise, and warm.' : 'Describe your ideal companion...'"
          :aria-label="managementOnly ? 'Describe your smart agent' : 'Describe your companion'"
          :rows="managementOnly ? 4 : 3"
        ></textarea>
      </div>
    </div>
    <div class="buttons" :class="{ 'agent-creation-controls': managementOnly }">
      <div class="agent-identity-control">
      <label v-if="managementOnly" class="agent-creation-label" for="agent-creation-gender">Gender</label>
      <div class="select is-medium mr-5">
        <select v-model="customCompanionGender" :id="managementOnly ? 'agent-creation-gender' : undefined" aria-label="Agent gender" :disabled="isGenerating">
          <option value="female">Female</option>
          <option value="male">Male</option>
        </select>
      </div>
      </div>
      <div class="agent-identity-control">
      <label v-if="managementOnly" class="agent-creation-label" for="agent-creation-style">Personality</label>
      <div class="select is-medium mr-5">
        <select v-model="customCompanionStyle" :id="managementOnly ? 'agent-creation-style' : undefined" aria-label="Personality style" :disabled="isGenerating">
          <option value="openness">Openness</option>
          <option value="conscientiousness">Conscientiousness</option>
          <option value="extraversion">Extraversion</option>
          <option value="agreeableness">Agreeableness</option>
          <option value="neuroticism">Neuroticism</option>
        </select>
      </div>
      </div>
      <div class="agent-generate-actions">
      <!-- Generate button - gated by access level -->
      <template v-if="hasAccess">
        <button
          class="bz-btn bz-btn--agent-cta is-medium mt-2 mr-5"
          @click="generateCustomCompanion"
          :disabled="!customCompanionPrompt.trim() || isGenerating || (managementOnly && !canGenerateCompanion)"
          :title="managementOnly && !canGenerateCompanion ? 'Download the required models to generate your agent' : undefined"
        >
          <span
            v-if="isGenerating"
            class="material-symbols-outlined rotating mr-1"
          >
            progress_activity
          </span>
          <span v-else class="material-symbols-outlined mr-1">
            magic_button
          </span>
          {{ isGenerating ? "Generating..." : "Generate" }}
        </button>
      </template>
      <button
        v-else
        class="bz-btn bz-btn--agent-cta is-medium mt-2 mr-5 fira-sans-condensed-black-italic"
        @click="openUnlockModal"
      >
        <span
          class="material-symbols-outlined mr-1"
          style="font-size: 18px"
        >
          lock_open
        </span>
        UNLOCK LVL4
        <span
          v-for="icon in skillContentIcons"
          :key="icon"
          class="material-symbols-outlined ml-1"
          style="font-size: 16px"
        >
          {{ icon }}
        </span>
      </button>
      <button
        v-if="!isGenerating && (!managementOnly || customCompanion || customCompanionPrompt)"
        class="bz-btn bz-btn--ghost is-medium mt-2 skill-float-right"
        @click="cancelCustomCompanion"
      >
        {{ managementOnly ? 'Reset' : 'Cancel' }}
      </button>
      </div>
    </div>
    <!-- Generation Error -->
    <div v-if="generationError" class="bz-notice bz-notice--danger mt-4 mb-0">
      <BzCloseButton size="sm" aria-label="Close" @click="generationError = null" />
      <p class="is-size-7">
        <span
          class="material-symbols-outlined mr-1"
          style="font-size: 14px; vertical-align: middle"
        >
          error
        </span>
        {{ generationError }}
      </p>
    </div>
    <button v-if="agentCreation.pendingSave && agentCreation.status === 'failed'" class="bz-btn bz-btn--primary" @click="retryAgentCompletion">Retry completion</button>
    <div v-if="managementOnly && managedCompanions.length" class="agent-saved-picker">
      <label class="agent-creation-label" for="saved-smart-agents">Your saved agents</label>
      <select id="saved-smart-agents" aria-label="Saved smart agents" :value="managementSavedCompanion?.id || ''" :disabled="isGenerating" @change="selectManagedCompanion($event.target.value)">
        <option value="">New agent</option>
        <option v-for="agent in managedCompanions" :key="agent.id" :value="agent.id">{{ agent.name }}</option>
      </select>
    </div>

    </div>
    <!-- The existing progressive preview is also the initial placeholder. -->
    <div
      v-if="managementOnly || customCompanion || isGenerating"
      class="custom-companion-preview has-text-left"
      :class="{ 'agent-preview-placeholder': managementOnly && !customCompanion, 'mt-4': !managementOnly }"
      :aria-busy="isGenerating"
    >
      <span v-if="managementOnly" class="agent-stage-label">02 / PREVIEW</span>
      <div v-if="managementOnly" class="agent-preview-heading">
        <h3 class="companion-name fira-sans-condensed-black-italic" :aria-label="customCompanion?.name ? undefined : 'Agent name preview'">
          <span class="material-symbols-outlined" aria-hidden="true">{{ customCompanion?.gender || 'person' }}</span>
          <span v-if="customCompanion?.name" class="has-text-brand">{{ customCompanion.name }}</span>
          <span v-else class="agent-placeholder-line agent-placeholder-line--name" aria-hidden="true"></span>
        </h3>
        <span class="agent-preview-state">{{ isGenerating ? 'Generating' : isSavingCompanion ? 'Saving…' : managementSavedCompanion ? 'Saved on this device' : 'Preview' }}</span>
      </div>
      <!-- Progress Status -->
      <div
        v-if="isGenerating && typingStatus"
        class="generation-status mb-3"
      >
        <span
          class="material-symbols-outlined rotating mr-2 has-text-white"
          style="font-size: 16px; vertical-align: middle"
        >
          progress_activity
        </span>
        <span class="has-text-warning is-size-7">{{ typingStatus }}</span>
      </div>

      <div class="columns is-vcentered p-5">
        <!-- Portrait image -->
        <div class="column is-narrow">
          <div class="custom-preview-portrait" :class="{ 'agent-portrait-preview': managementOnly }">
            <img
              v-if="customCompanion?.image"
              :src="getImageSrc(customCompanion.image)"
              :alt="customCompanion?.name || 'Companion'"
              class="companion-preview-img"
            />
            <div
              v-else
              class="no-portrait"
              :class="{
                'skeleton-pulse': isGenerating && !customCompanion?.name,
              }"
            >
              <span
                class="material-symbols-outlined"
                style="font-size: 64px; opacity: 0.3"
              >
                {{
                  customCompanion
                    ? getAvatarIcon(
                        customCompanion.avatar,
                        customCompanion.gender,
                      )
                    : "person"
                }}
              </span>
            </div>
          </div>
        </div>
        <!-- Info -->
        <div class="column p-4">
          <!-- Name -->
          <h5 v-if="!managementOnly && (customCompanion?.name || isGenerating)" class="fira-sans-condensed-black-italic is-size-4">
            <span v-if="customCompanion?.name" class="has-text-brand">
              {{ customCompanion.name }}
            </span>
            <span
              v-else-if="isGenerating"
              class="skeleton-text"
              style="width: 150px; height: 28px"
            ></span>
          </h5>

          <!-- Description -->
          <div class="agent-preview-bio" :class="{ 'mt-2': !managementOnly }">
            <p
              v-if="customCompanion?.shortBio || customCompanion?.description"
              class="is-size-6 has-text-grey-light"
            >
              {{ managementOnly ? (customCompanion.shortBio || customCompanion.description) : customCompanion.description }}
            </p>
            <div v-else-if="managementOnly" class="agent-placeholder-bio" aria-label="Agent biography preview">
              <span class="agent-placeholder-line" aria-hidden="true"></span>
              <span class="agent-placeholder-line" aria-hidden="true"></span>
              <span class="agent-placeholder-line" aria-hidden="true"></span>
            </div>
            <div v-else-if="isGenerating" class="skeleton-lines">
              <span
                class="skeleton-text"
                style="width: 100%; height: 16px"
              ></span>
              <span
                class="skeleton-text mt-1"
                style="width: 80%; height: 16px"
              ></span>
            </div>
          </div>

          <figure v-if="managementOnly" class="agent-preview-spending" :data-profile="previewSpendingHabits ? 'generated' : 'placeholder'">
            <figcaption>Spending profile</figcaption>
            <div class="spending-chart-container">
              <canvas ref="previewSpendingChart" width="320" height="320" role="img" :aria-label="previewSpendingHabits ? 'Agent spending profile' : 'Spending profile preview — generated interests will appear here'"></canvas>
            </div>
          </figure>

          <!-- Personality Tags -->
          <div class="tags mt-3">
            <template v-if="customCompanion?.personality">
              <span
                v-for="(trait, idx) in customCompanion.personality
                  .split(',')
                  .slice(0, 5)"
                :key="idx"
                class="skill-chip skill-chip--warning is-small mr-1"
                style="text-transform: capitalize"
              >
                {{ trait.trim() }}
              </span>
              <span
                v-if="customCompanion.personality.split(',').length > 5"
                class="skill-chip is-small"
              >
                +{{ customCompanion.personality.split(",").length - 5 }}
                more
              </span>
            </template>
            <template v-else-if="managementOnly">
              <span v-for="index in 3" :key="index" class="agent-placeholder-line agent-placeholder-line--trait" aria-hidden="true"></span>
            </template>
            <template v-else-if="isGenerating">
              <span
                class="skeleton-text mr-1"
                style="width: 60px; height: 20px; border-radius: 4px"
              ></span>
              <span
                class="skeleton-text mr-1"
                style="width: 70px; height: 20px; border-radius: 4px"
              ></span>
              <span
                class="skeleton-text"
                style="width: 50px; height: 20px; border-radius: 4px"
              ></span>
            </template>
          </div>

          <!-- Appearance (collapsible) -->
          <details v-if="customCompanion?.appearance" class="mt-3">
            <summary class="has-text-grey is-size-7 is-clickable">
              <span
                class="material-symbols-outlined mr-1"
                style="font-size: 14px; vertical-align: middle"
              >
                visibility
              </span>
              Appearance
            </summary>
            <p class="is-size-7 has-text-grey-light mt-1 pl-3">
              {{ customCompanion.appearance }}
            </p>
          </details>

          <!-- Background (collapsible) -->
          <details v-if="customCompanion?.background" class="mt-2">
            <summary class="has-text-grey is-size-7 is-clickable">
              <span
                class="material-symbols-outlined mr-1"
                style="font-size: 14px; vertical-align: middle"
              >
                history_edu
              </span>
              Background
            </summary>
            <p class="is-size-7 has-text-grey-light mt-1 pl-3">
              {{ customCompanion.background }}
            </p>
          </details>



          <!-- Action Buttons (only when generation complete) -->
          <div
            v-if="!isGenerating && customCompanion?.name"
            class="buttons mt-3"
          >
            <button
              class="bz-btn bz-btn--agent-cta is-medium mr-3"
              v-if="!managementOnly"
              @click="useCustomCompanion"
            >
              <span class="material-symbols-outlined mr-2">check</span>
              Pick
            </button>
            <button
              class="bz-btn bz-btn--agent-cta is-medium"
              aria-label="Regenerate portrait"
              @click="regenerateCompanionImage(customCompanion)"
              :disabled="isRegeneratingImage"
            >
              <span
                v-if="
                  isRegeneratingImage &&
                  regeneratingId === customCompanion.id
                "
                class="material-symbols-outlined rotating mr-1"
              >
                progress_activity
              </span>
              <span v-else class="material-symbols-outlined mr-1">
                image
              </span>
              Regenerate portrait
            </button>
          </div>

        </div>
      </div>
    </div>
    <slot name="launch" />
  </div>
</template>

<script>
import BzCloseButton from "./BzCloseButton.vue";

// Agent creation's panels: 01 describes the agent, 02 previews it while it is made; the third stage is slotted in
// (Smart Agents' launch step). Smart Agents (managementOnly) and Roleplay's own companion setup draw these same
// panels. Their state and actions are the host's useAgentCreator instance (`creator`); the access gate and the
// image helpers are the host's as well.
export default {
  name: "AgentCreator",
  components: { BzCloseButton },
  props: {
    creator: { type: Object, required: true },
    managementOnly: { type: Boolean, default: false },
    hasAccess: { type: Boolean, default: false },
    skillContentIcons: { type: Array, default: () => [] },
    openUnlockModal: { type: Function, required: true },
    getImageSrc: { type: Function, required: true },
    getAvatarIcon: { type: Function, required: true },
  },
  setup(props) {
    return { ...props.creator };
  },
};
</script>

<style scoped>
/* Smart Agents: RoleplayChat's root carries .is-agent-management. The third stage is the launch step Smart Agents slots in. */
.is-agent-management .custom-companion-form { background: var(--bz-panel); border: 1px solid var(--bz-border); border-radius: var(--bz-r-md); }
.is-agent-management .custom-companion-form .textarea,
.is-agent-management .custom-companion-form select { background: var(--bz-card); border-color: var(--bz-border-strong); color: var(--bz-fg); }
.is-agent-management .custom-companion-form .textarea::placeholder { color: var(--bz-fg-muted); opacity: 1; }
.is-agent-management .custom-companion-form :is(textarea, select):focus-visible { outline: 2px solid var(--bz-border-brand); outline-offset: 2px; }

/* Custom companion preview portrait */
.custom-preview-portrait {
  width: 150px;
  height: 150px;
  border-radius: 8px;
  overflow: hidden;
  background: var(--bz-scrim);
  display: flex;
  align-items: center;
  justify-content: center;
}

.companion-preview-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.no-portrait {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}

.is-agent-management :slotted(.agent-launch-section) { margin-top: var(--bz-space-6); padding-top: var(--bz-space-5); border-top: 1px solid var(--bz-border-strong); }
.is-agent-management .custom-companion-form.agent-creation-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(260px, 320px);
  align-items: start;
  gap: var(--bz-space-7);
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
}
.is-agent-management .companion-creation-editor { min-width: 0; padding: 0; }
.is-agent-management .agent-creation-heading { margin: 0 0 var(--bz-space-6); }
.is-agent-management .agent-creation-heading h2 { margin: 0 0 var(--bz-space-2); font-size: 30px; line-height: 1.15; color: var(--bz-fg); }
.is-agent-management .agent-creation-heading p { margin: 0; color: var(--bz-fg-muted); font-size: 13px; line-height: 1.5; }
.is-agent-management .agent-creation-label { display: block; margin: 0 0 var(--bz-space-2); color: var(--bz-fg); font-weight: 500; font-size: 12px; }
.is-agent-management .custom-companion-form .textarea { width: 100%; min-height: 136px; padding: var(--bz-space-4); font-size: 14px; line-height: 1.65; border-radius: var(--bz-r-md); resize: vertical; }
.is-agent-management .agent-creation-controls { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: start; gap: var(--bz-space-4); margin: var(--bz-space-4) 0 0; }
.is-agent-management .agent-identity-control { min-width: 0; }
.is-agent-management .agent-identity-control .select { display: block; margin: 0 !important; width: 100%; font-size: 13px; }
.is-agent-management .agent-identity-control select { width: 100%; height: 40px; border-radius: var(--bz-r-md); }
.is-agent-management .agent-generate-actions { grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: var(--bz-space-3); padding-top: var(--bz-space-2); }
.is-agent-management .agent-generate-actions .bz-btn { margin: 0 !important; font-size: 13px; min-height: 40px; }
.is-agent-management .agent-generate-actions .bz-btn--agent-cta { min-width: 160px; padding-inline: var(--bz-space-5); }
.is-agent-management .agent-generate-actions .bz-btn--ghost { min-width: 80px; }
.is-agent-management .agent-saved-picker { margin-top: var(--bz-space-6); padding-top: var(--bz-space-5); border-top: 1px solid var(--bz-border); }
.is-agent-management .agent-saved-picker select { width: 100%; padding: 10px 12px; border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-md); font: inherit; font-size: 13px; }
.is-agent-management .custom-companion-preview { min-width: 0; width: 100%; max-width: 340px; margin: 0; padding: 0; border: 0; background: transparent; border-radius: 0; overflow: visible; }
.is-agent-management .agent-preview-heading { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: var(--bz-space-2); margin-bottom: var(--bz-space-4); }
.is-agent-management .agent-preview-heading .companion-name { display: flex; align-items: center; gap: var(--bz-space-2); min-width: 0; margin: 0; font-size: 22px; line-height: 1.25; overflow-wrap: anywhere; }
.is-agent-management .agent-preview-heading .companion-name > .material-symbols-outlined { flex: none; font-size: 20px; color: var(--bz-accent); }
.is-agent-management .agent-preview-state { font-size: 10px; color: var(--bz-fg-muted); }
.is-agent-management .custom-companion-preview .columns { display: flex; flex-direction: column; align-items: stretch; padding: 0 !important; margin: 0; }
.is-agent-management .custom-companion-preview .column { width: 100%; min-width: 0; padding: 0 !important; }
.is-agent-management .custom-companion-preview .column + .column { margin-top: var(--bz-space-4); }
/* Show the actual square artwork without adding a printed-photo frame. */
.is-agent-management .custom-preview-portrait.agent-portrait-preview { position: relative; display: block; box-sizing: border-box; width: 100%; height: auto; aspect-ratio: 1 / 1; padding: 0; border: 0; border-radius: var(--bz-r-sm); overflow: hidden; background: var(--bz-card); }
.is-agent-management .agent-portrait-preview img, .is-agent-management .agent-portrait-preview .no-portrait { display: flex; width: 100%; height: auto; aspect-ratio: 1 / 1; box-sizing: border-box; object-fit: cover; border-radius: 0; }
.is-agent-management .agent-portrait-preview .no-portrait { min-height: 0; color: var(--bz-fg-muted); background: var(--bz-card); }
.is-agent-management .no-portrait .material-symbols-outlined { font-size: 48px !important; opacity: 0.6 !important; }
.is-agent-management .custom-companion-preview h5 { margin: 0; line-height: 1.2; font-size: 24px !important; overflow-wrap: anywhere; }
.is-agent-management .agent-placeholder-line { display: block; height: 8px; border-radius: var(--bz-r-sm); background: var(--bz-border-strong); }
.is-agent-management .agent-placeholder-line--name { width: 120px; height: 14px; }
.is-agent-management .agent-placeholder-bio { display: grid; gap: 10px; padding: 4px 0; }
.is-agent-management .agent-placeholder-bio .agent-placeholder-line:last-child { width: 65%; }
.is-agent-management .agent-placeholder-line--trait { width: 62px; height: 20px; }
.is-agent-management .agent-preview-bio { padding-top: var(--bz-space-4); border-top: 1px solid var(--bz-border); }
.is-agent-management .agent-preview-bio p { margin: 0; }
.is-agent-management .agent-preview-spending { margin: var(--bz-space-4) 0 0; padding: var(--bz-space-3) 0 0; border-block: 1px solid var(--bz-border); }
.is-agent-management .agent-preview-spending figcaption { font-size: 11px; font-weight: 500; color: var(--bz-fg-mid); }
.is-agent-management .agent-preview-spending .spending-chart-container { margin: 0; padding: 0; }
.is-agent-management .agent-preview-spending canvas { display: block; max-width: 280px; }
.is-agent-management .custom-companion-preview .is-size-6 { font-size: 13px !important; line-height: 1.55; }
.is-agent-management .custom-companion-preview .buttons { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); margin-bottom: 0; }
.is-agent-management .custom-companion-preview .buttons .bz-btn { margin: 0 !important; font-size: 12px; }
.is-agent-management .generation-status { color: var(--bz-fg); font-size: 12px; }
/* Three continuous, equal-height stages occupy the full creation workspace. */
.is-agent-management .agent-creation-layout {
  grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
  align-items: stretch !important;
  gap: var(--bz-space-4) !important;
  min-height: max(640px, calc(100dvh - 350px));
  min-width: 0;
}
.is-agent-management .companion-creation-editor,
.is-agent-management .custom-companion-preview,
.is-agent-management :slotted(.agent-launch-section) {
  box-sizing: border-box; min-width: 0; max-width: none; width: 100%;
  margin: 0; padding: clamp(16px, 2cqw, 28px);
  border: 1px solid var(--bz-border); border-radius: var(--bz-r-md);
  background: var(--bz-panel); display: flex; flex-direction: column;
}
.is-agent-management .agent-stage-label { display: block; font-size: 10px; font-weight: 600; letter-spacing: .08em; color: var(--bz-accent); margin-bottom: 16px; }
.is-agent-management .agent-creation-heading h2,
.is-agent-management .agent-launch-heading h2 { font-size: clamp(23px, 2.4cqw, 32px); line-height: 1.15; }
.is-agent-management .agent-creation-heading { margin-bottom: 24px; }
.is-agent-management .companion-creation-editor > .field { display: flex; flex-direction: column; flex: 1; }
.is-agent-management .companion-creation-editor > .field > .control { display: flex; flex: 1; }
.is-agent-management .custom-companion-form .textarea { min-height: 220px; resize: vertical; background: var(--bz-canvas); }
.is-agent-management .agent-creation-controls { gap: 12px; }
.is-agent-management .agent-generate-actions .bz-btn--agent-cta { width: 100%; min-width: 0; min-height: 44px; }
.is-agent-management .agent-preview-heading { min-height: 28px; margin-bottom: 20px; }
.is-agent-management .agent-preview-heading .companion-name > .material-symbols-outlined { display: none; }
.is-agent-management .agent-portrait-preview { max-width: 320px; margin-inline: auto; }
.is-agent-management .agent-preview-spending canvas { max-width: 200px; margin-inline: auto; }
.is-agent-management .agent-preview-spending .spending-chart-container { display: flex; justify-content: center; }
@container (max-width: 900px) {
  .is-agent-management .agent-creation-layout { grid-template-columns:1fr !important; min-height:0; }
  .is-agent-management .agent-creation-controls { grid-template-columns: 1fr; }
}
.is-agent-management .custom-companion-form .textarea { min-height:180px; height:220px; max-height:400px; }
.is-agent-management .agent-creation-heading h2 { font-family:var(--bz-font-metric); font-weight:900; font-style:italic; }
.is-agent-management .agent-creation-heading h2 { font:900 italic 28px/1.2 var(--bz-font-metric); margin:8px 0 12px; }
.agent-slot-context { padding-block:8px; color:var(--bz-accent); }
</style>
