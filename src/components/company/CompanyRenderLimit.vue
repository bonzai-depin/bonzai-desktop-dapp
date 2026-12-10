<template>
  <!-- The owner's rendering limit: past it, buying the rendering of the shots left is proposed. Shown only where the market weighs this team. -->
  <div v-if="weighs" class="render-limit" data-tour="charter-render-limit">
    <div class="render-limit__row">
      <label class="charter-field render-limit__field">
        <span v-tip="t('renderLimitTip')">{{ t("renderLimit") }}</span>
        <input v-model.number="minutes" class="bz-field-input" type="number" :min="spec.min" :max="spec.max" step="1" inputmode="numeric" :disabled="!loaded || busy" />
      </label>
      <label v-if="!ownerKnown" class="charter-field render-limit__field">
        <span>{{ t("renderLimitName") }}</span>
        <input v-model="owner" class="bz-field-input" type="text" maxlength="120" autocomplete="name" :disabled="busy" />
      </label>
      <button v-tip="t(valid ? 'renderLimitSaveTip' : 'renderLimitInvalid')" type="button" class="bz-btn bz-btn--ghost render-limit__save" :disabled="!loaded || busy || !changed || !valid || !owner.trim()" @click="save">{{ t("renderLimitSave") }}</button>
    </div>
    <p class="render-limit__state" :class="{ 'is-error': !!error }" :role="error ? 'alert' : 'status'">{{ error || t(valid ? "renderLimitNow" : "renderLimitInvalid", { minutes: valid ? minutes : saved }) }}</p>
  </div>
</template>
<script setup>
/**
 * The rendering limit of a music video or anime team, in the team's settings: when the shots left in a
 * production would take this device longer, the team proposes buying their rendering. It is the same
 * standing instruction the owner can write as a sentence (render_limit), saved with the owner's name;
 * every purchase still waits for the owner's approval.
 */
import { computed, ref, watch } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationError } from "../../i18n/operations.js";
import { vTip } from "../../services/company/guide/tooltip.js";
import { weighsMarket } from "../../services/company/renderingMarket.js";
import { rules as readRules, saveRule } from "../../services/company/teamBrief.js";
import { DEFAULT_RENDER_LIMIT_MINUTES } from "../../shared/renderEstimate.js";
import { TEAM_RULES } from "../../shared/teamRules.js";

const props = defineProps({ charter: { type: Object, required: true } });
const t = (key, params) => i18n.t(`companyScreen.${key}`, params);
const spec = TEAM_RULES.render_limit;
const weighs = computed(() => weighsMarket(props.charter));
const minutes = ref(DEFAULT_RENDER_LIMIT_MINUTES), saved = ref(DEFAULT_RENDER_LIMIT_MINUTES);
const loaded = ref(false), busy = ref(false), error = ref("");
const owner = ref("");
try { owner.value = localStorage.getItem("bz.owner.name") || ""; } catch { /* private mode */ }
const ownerKnown = ref(!!owner.value.trim());
const valid = computed(() => Number.isInteger(minutes.value) && minutes.value >= spec.min && minutes.value <= spec.max);
const changed = computed(() => minutes.value !== saved.value);

async function load() {
  loaded.value = false; error.value = "";
  if (!weighs.value) return;
  try {
    const rule = (await readRules(props.charter.id) || []).find((r) => r.rule === "render_limit");
    saved.value = minutes.value = Number(rule?.params?.minutes) || DEFAULT_RENDER_LIMIT_MINUTES;
    loaded.value = true;
  } catch (e) { error.value = operationError(e, i18n.state.locale); }
}
watch(() => [props.charter.id, weighs.value], load, { immediate: true });

async function save() {
  if (busy.value || !valid.value || !owner.value.trim()) return;
  busy.value = true; error.value = "";
  try {
    try { localStorage.setItem("bz.owner.name", owner.value.trim()); } catch { /* private mode */ }
    const rule = await saveRule(props.charter.id, { rule: "render_limit", params: { minutes: minutes.value }, sentence: t("renderLimitNow", { minutes: minutes.value }), confirmed: true, approvedBy: owner.value.trim() });
    saved.value = minutes.value = Number(rule?.params?.minutes) || minutes.value;
    ownerKnown.value = true;
  } catch (e) { error.value = operationError(e, i18n.state.locale); } finally { busy.value = false; }
}
</script>
<style scoped>
.render-limit, .render-limit * { box-sizing: border-box; }
.render-limit { display: grid; gap: var(--bz-space-2); margin-top: var(--bz-space-5); min-width: 0; }
.render-limit__row { display: flex; flex-wrap: wrap; align-items: flex-end; gap: var(--bz-space-3) var(--bz-space-4); }
/* A number of minutes needs a short field; the name a longer one. Each label sits over its field. */
.render-limit__field { display: grid; gap: var(--bz-space-2); flex: 0 1 14rem; min-width: 0; }
.render-limit__field + .render-limit__field { flex: 1 1 14rem; max-width: 24rem; }
.render-limit__save { flex-shrink: 0; }
.render-limit__state { margin: 0; max-width: var(--bz-measure); color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); }
.render-limit__state.is-error { color: var(--bz-danger); }
</style>
