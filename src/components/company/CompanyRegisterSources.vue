<template>
  <!-- The records a value comes from (review 14): each one opens where it lives, in its own team. A maintenance team's
       own contract has no page that shows its fields, so it is named, not offered as a link. -->
  <span class="register-sources" :class="'register-sources--' + size">
    <template v-for="s in sources" :key="s.teamId + s.kind + s.id">
      <button v-if="opensRecord(s)" v-tip="t('companyScreen.sourceOpenTip', { team: s.team || t('companyScreen.sourceTeam') })" type="button" class="register-source" @click="emit('open', { source: s })">{{ w.source(s) }}</button>
      <small v-else>{{ w.source(s) }}</small>
    </template>
  </span>
</template>

<script setup>
import { computed } from "vue";
import { vTip } from "../../services/company/guide/tooltip.js";
import { i18n } from "../../i18n/index.js";
import { opensRecord, registerWords } from "../../services/company/registerPresentation.js";

defineProps({
  sources: { type: Array, default: () => [] },
  /** "meta" under a register value, "label" in a question's choice. */
  size: { type: String, default: "meta" },
});
const emit = defineEmits(["open"]);
const t = (key, params) => i18n.t(key, params);
const w = computed(() => registerWords(i18n.t, i18n.state.locale));
</script>

<style scoped>
.register-sources { display: grid; gap: var(--bz-space-1); justify-items: start; min-width: 0; }
.register-sources > * { color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); overflow-wrap: anywhere; }
.register-sources--label > * { font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.register-source { padding: 0; border: 0; background: none; font-family: inherit; text-align: left; text-decoration: underline; text-decoration-color: var(--bz-border-strong); text-underline-offset: 3px; cursor: pointer; }
.register-source:hover { color: var(--bz-fg); text-decoration-color: currentColor; }
.register-source:focus-visible { outline: 2px solid var(--bz-border-brand); outline-offset: 2px; border-radius: var(--bz-r-sm); }
</style>
