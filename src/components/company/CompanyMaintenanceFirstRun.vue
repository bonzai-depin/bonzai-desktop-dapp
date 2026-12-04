<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationText, operationError } from "../../i18n/operations.js";
import * as gmaoApi from "../../services/company/gmao.js";

/**
 * The first steps of a maintenance team. Each step is read from the records, can be left for
 * later, and holds nothing back: the rest of the screen works with or without it.
 */
const props = defineProps({ companyId: { type: String, required: true }, busy: { type: Boolean, default: false } });
const emit = defineEmits(["import", "open-intake", "open-clients", "add-client", "visible"]);
const ui = (source, params) => operationText(source, i18n.state.locale, params);
const run = ref(null), error = ref(""), working = ref(false);

async function load(work) {
  error.value = "";
  try { run.value = await (work ? work() : gmaoApi.firstRun(props.companyId)); }
  catch (e) { error.value = operationError(e, i18n.state.locale); }
}
async function act(input) {
  if (working.value) return;
  working.value = true;
  try { await load(() => gmaoApi.firstRun(props.companyId, input)); }
  finally { working.value = false; }
}
const COPY = computed(() => {
  const f = run.value?.facts || {};
  return {
    register: {
      icon: "upload_file", title: ui("Apportez votre registre"), action: ui("Importer le registre"),
      todo: ui("Le classeur de suivi ou l’export de votre outil actuel : sites, équipements et interventions en sont créés, sans modèle."),
      done: ui("{orders} intervention(s) sur {sites} site(s) sont en place.", { orders: f.orders || 0, sites: f.sites || 0 }),
    },
    layout: {
      icon: "view_column", title: ui("Dites une fois ce que veulent dire vos colonnes"), action: ui("Faire correspondre les colonnes"),
      todo: ui("{count} onglet(s) n’ont pas été reconnus. Indiquez leurs colonnes une fois : les prochains fichiers de même forme seront lus seuls.", { count: f.unmapped || 0 }),
      waiting: ui("À faire après l’import, seulement si un onglet n’est pas reconnu."),
      done: ui("Vos colonnes sont reconnues."),
    },
    mailbox: {
      icon: "mail", title: ui("Reliez la boîte des demandes"), action: ui("Relier une boîte"),
      todo: ui("Les demandes reçues par courriel arrivent alors d’elles-mêmes dans le point du jour. Les messages restent inchangés dans votre boîte."),
      done: ui("Une boîte est reliée."),
    },
    clientLink: {
      icon: "link", title: ui("Ouvrez un premier lien client"), action: ui("Ouvrir un lien client"),
      todo: ui("Un client y lit l’avancement de ses interventions, sans compte et sans prix. Le lien se révoque à tout moment."),
      waiting: ui("À faire dès qu’un client existe."),
      done: ui("Un lien client est ouvert."),
    },
  };
});
const steps = computed(() => (run.value?.steps || []).map((s) => {
  const c = COPY.value[s.key];
  return { ...s, ...c, text: s.status === "done" ? c.done : s.status === "waiting" ? c.waiting : c.todo, next: run.value.next === s.key };
}));
const stateWord = (s) => ({ done: ui("Fait"), skipped: ui("Passé"), waiting: ui("Ensuite"), todo: ui("À faire") })[s.status];
function go(step, event) {
  if (step.key === "register") emit("import", event);
  else if (step.key === "clientLink") emit(step.status === "waiting" ? "add-client" : "open-clients");
  else emit("open-intake");
}
let stop = [];
onMounted(() => {
  load();
  stop = [gmaoApi.onChanged(() => load()), window.electronAPI?.db?.companyIntake?.onChanged?.(() => load())].filter((x) => typeof x === "function");
});
onBeforeUnmount(() => stop.forEach((off) => off()));
watch(() => props.companyId, () => { run.value = null; load(); });
watch(() => !!run.value?.visible, (v) => emit("visible", v), { immediate: true });
</script>

<template>
  <section v-if="run?.visible" class="first" :aria-label="ui('Premiers pas')">
    <header class="first-head">
      <div>
        <h3>{{ ui("Premiers pas") }}</h3>
        <p class="first-sub">{{ ui("Quatre étapes pour un premier point du jour utile. Chacune peut attendre : rien d’autre n’en dépend.") }}</p>
      </div>
      <div class="first-actions">
        <span class="first-count">{{ ui("{done} sur {total}", { done: run.done, total: run.steps.length }) }}</span>
        <button class="bz-btn bz-btn--ghost" :disabled="working" @click="act({ dismissed: true })">{{ ui("Masquer ce guide") }}</button>
      </div>
    </header>
    <p v-if="error" class="first-error" role="alert">{{ error }}</p>
    <ol class="first-steps">
      <li v-for="(s, i) in steps" :key="s.key" :class="['is-' + s.status, { 'is-next': s.next }]">
        <span class="first-mark" aria-hidden="true"><span v-if="s.status === 'done'" class="material-symbols-outlined">check</span><template v-else>{{ i + 1 }}</template></span>
        <div class="first-body">
          <strong>{{ s.title }} <small>{{ stateWord(s) }}</small></strong>
          <p>{{ s.text }}</p>
        </div>
        <div v-if="s.status === 'todo' || s.status === 'skipped' || (s.key === 'clientLink' && s.status === 'waiting')" class="first-do">
          <label v-if="s.key === 'register'" class="bz-btn" :class="{ 'bz-btn--primary': s.next }">
            <span class="material-symbols-outlined" aria-hidden="true">{{ s.icon }}</span>{{ s.action }}
            <input class="first-file" type="file" multiple accept=".csv,.tsv,.xls,.xlsx,.xlsm" :disabled="busy || working" @change="go(s, $event)" />
          </label>
          <button v-else class="bz-btn" :class="{ 'bz-btn--primary': s.next }" :disabled="busy || working" @click="go(s)">
            <span class="material-symbols-outlined" aria-hidden="true">{{ s.status === "waiting" ? "person_add" : s.icon }}</span>{{ s.status === "waiting" ? ui("Ajouter un client") : s.action }}
          </button>
          <button class="bz-btn bz-btn--ghost" :disabled="working" @click="act({ step: s.key, skipped: s.status !== 'skipped' })">{{ s.status === "skipped" ? ui("Reprendre") : ui("Passer") }}</button>
        </div>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.first { display: grid; gap: 16px; min-width: 0; padding: 16px; border: 1px solid var(--bz-border); border-radius: 12px; background: var(--bz-surface); }
.first-head { display: flex; gap: 12px 16px; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; min-width: 0; }
.first-head > div:first-child { min-width: 0; flex: 1 1 260px; }
.first-head h3 { margin: 0; }
.first-sub { margin: 4px 0 0; color: var(--bz-fg-mid); font-size: 14px; overflow-wrap: anywhere; }
.first-actions { display: flex; gap: 8px 12px; flex-wrap: wrap; align-items: center; }
.first-count { font-size: 14px; color: var(--bz-fg-mid); }
.first-error { margin: 0; color: var(--bz-fg); font-size: 14px; border-left: 3px solid var(--bz-accent); padding-left: 8px; overflow-wrap: anywhere; }
.first-steps { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.first-steps li { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 12px 16px; align-items: center; padding: 12px 16px; border: 1px solid var(--bz-border); border-radius: 12px; min-width: 0; }
.first-steps li.is-next { border-color: var(--bz-border-brand); }
.first-mark { display: grid; place-items: center; width: 28px; height: 28px; border-radius: 50%; border: 1px solid var(--bz-border); font-size: 14px; font-weight: 600; color: var(--bz-fg-mid); }
.first-mark .material-symbols-outlined { font-size: 18px; }
.is-done .first-mark { color: var(--bz-fg); border-color: var(--bz-fg-mid); }
.first-body { display: grid; gap: 2px; min-width: 0; }
.first-body strong { overflow-wrap: anywhere; }
.first-body small { margin-left: 6px; font-weight: 400; font-size: 13px; color: var(--bz-fg-mid); }
.first-body p { margin: 0; color: var(--bz-fg-mid); font-size: 14px; overflow-wrap: anywhere; }
.is-waiting .first-body strong, .is-skipped .first-body strong { color: var(--bz-fg-mid); }
.first-do { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; justify-content: flex-end; }
.first-do .bz-btn, .first-actions .bz-btn { width: auto; flex: none; display: inline-flex; align-items: center; gap: 6px; }
.first-do .material-symbols-outlined { font-size: 18px; }
.first-file { position: absolute; width: 1px; height: 1px; opacity: 0; overflow: hidden; }
.first-do label { position: relative; cursor: pointer; }
.first-do label:focus-within { outline: 2px solid var(--bz-border-brand); outline-offset: 2px; }
@media (max-width: 720px) {
  .first-steps li { grid-template-columns: auto minmax(0, 1fr); }
  .first-do { grid-column: 1 / -1; justify-content: stretch; }
  .first-do .bz-btn { flex: 1 1 100%; justify-content: center; }
}
</style>
