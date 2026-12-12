<template>
  <!-- One fact two records disagree on: each value with the records that hold it, and the owner's choice. -->
  <article class="register-question" data-tour="register-question">
    <header class="register-question__head">
      <span class="register-question__kind">{{ w.kind(fact.kind) }}</span>
      <h5>{{ subject }} · {{ w.fact(fact.fact) }}</h5>
    </header>
    <p class="register-question__ask">{{ t("companyScreen.questionAsk", { count: fact.values.length }) }}</p>
    <div class="register-question__values" role="radiogroup" :aria-label="t('companyScreen.questionValues')">
      <label v-for="v in fact.values" :key="v.value" class="register-choice" :class="{ chosen: chosen === v.value }">
        <input v-model="chosen" v-tip="t('companyScreen.questionChoiceTip')" type="radio" :name="'register-' + fact.id" :value="v.value" />
        <span class="register-choice__body">
          <strong>{{ w.value(fact.fact, v.value) }}</strong>
          <CompanyRegisterSources :sources="v.sources" size="label" @open="emit('open-cited', $event)" />
        </span>
      </label>
    </div>
    <label v-if="!named" class="register-question__name">
      <span>{{ t("companyScreen.ownerName") }}</span>
      <input v-model="owner" v-tip="t('companyScreen.ownerNameTip')" type="text" maxlength="120" autocomplete="name" />
    </label>
    <p class="register-question__note">{{ t("companyScreen.questionNote") }}</p>
    <div class="register-question__actions">
      <button v-tip="keepTip" type="button" class="bz-btn bz-btn--primary" :disabled="!!why" @click="keep">{{ t("companyScreen.keep") }}</button>
      <p v-if="error" class="register-question__error" role="alert">{{ error }}</p>
    </div>
  </article>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import { vTip } from "../../services/company/guide/tooltip.js";
import { i18n } from "../../i18n/index.js";
import { registerWords } from "../../services/company/registerPresentation.js";
import { answerRegister } from "../../services/company/companyRegister.js";
import CompanyRegisterSources from "./CompanyRegisterSources.vue";

const props = defineProps({
  companyId: { type: String, required: true },
  /** `{ id, label | subject, kind, fact, values: [{ value, sources }] }`: a brief's reference or a register fact. */
  fact: { type: Object, required: true },
});
const emit = defineEmits(["answered", "open-cited"]);
// The company screen catalog, read through the app's translate function: it follows the language the owner picks.
const t = (key, params) => i18n.t(key, params);
const w = computed(() => registerWords(i18n.t, i18n.state.locale));
const subject = computed(() => props.fact.label || props.fact.subject || "");

// The owner's name goes with the choice; it is asked once and kept on this device, as in the brief.
const owner = ref("");
try { owner.value = localStorage.getItem("bz.owner.name") || ""; } catch { /* private mode */ }
const named = ref(!!owner.value.trim());
watch(owner, (v) => { try { localStorage.setItem("bz.owner.name", v); } catch { /* private mode */ } });

const chosen = ref(""), busy = ref(false), error = ref("");
const why = computed(() => (busy.value ? "companyScreen.saving" : !chosen.value ? "companyScreen.chooseFirst" : !owner.value.trim() ? "companyScreen.nameFirst" : ""));
const keepTip = computed(() => t(why.value || "companyScreen.keepTip"));
async function keep() {
  if (why.value) return;
  busy.value = true;
  error.value = "";
  try {
    const result = await answerRegister(props.companyId, { key: props.fact.id || props.fact.key, value: chosen.value, answeredBy: owner.value.trim() });
    emit("answered", result);
  } catch (e) {
    error.value = String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.register-question { display: grid; gap: var(--bz-space-4); min-width: 0; overflow-wrap: anywhere; }
.register-question__head { display: grid; gap: var(--bz-space-1); }
.register-question__head h5 { margin: 0; color: var(--bz-fg); font: var(--bz-weight-strong) var(--bz-type-body)/var(--bz-leading-body) var(--bz-font-body); }
.register-question__kind { color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.register-question__ask, .register-question__note { margin: 0; max-width: 64ch; font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.register-question__ask { color: var(--bz-fg); }
.register-question__note { color: var(--bz-fg-mid); }
.register-question__values { display: grid; gap: var(--bz-space-2); }
.register-choice { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: start; gap: var(--bz-space-3); padding: var(--bz-space-3) var(--bz-space-4); border: 1px solid var(--bz-border); border-radius: var(--bz-r-sm); background: var(--bz-canvas); cursor: pointer; }
.register-choice.chosen { border-color: var(--bz-accent); }
/* The choice is drawn with the app's tokens (review 63, D6): the browser's own radio button kept the system's size
   and colours beside the app's. It is still a radio button: the keyboard and a screen reader find it as one. */
.register-choice input { appearance: none; -webkit-appearance: none; flex: none; display: grid; place-content: center; width: var(--bz-space-4); height: var(--bz-space-4); min-height: 0; margin: 2px 0 0; padding: 0; border: 1px solid var(--bz-fg-mid); border-radius: 50%; background: var(--bz-canvas); box-shadow: none; cursor: pointer; transition: border-color var(--bz-dur-fast) var(--bz-ease); }
.register-choice input::before { content: ""; width: var(--bz-space-2); height: var(--bz-space-2); border-radius: 50%; background: var(--bz-accent); transform: scale(0); transition: transform var(--bz-dur-fast) var(--bz-ease); }
.register-choice input:checked { border-color: var(--bz-accent); }
.register-choice input:checked::before { transform: scale(1); }
.register-choice input:focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 3px; }
@media (forced-colors: active) {
  .register-choice input { appearance: auto; -webkit-appearance: auto; }
  .register-choice input::before { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .register-choice input, .register-choice input::before { transition: none; }
}
.register-choice__body { display: grid; gap: var(--bz-space-1); min-width: 0; }
.register-choice__body strong { color: var(--bz-fg); font: var(--bz-weight-strong) var(--bz-type-body)/var(--bz-leading-body) var(--bz-font-body); }
.register-choice__body small { color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.register-question__name { display: grid; gap: var(--bz-space-2); max-width: 360px; color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.register-question__name input { padding: var(--bz-space-2) var(--bz-space-3); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-sm); background: var(--bz-canvas); color: var(--bz-fg); font: inherit; }
.register-question__actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--bz-space-3); }
.register-question__error { margin: 0; color: var(--bz-danger); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
</style>
