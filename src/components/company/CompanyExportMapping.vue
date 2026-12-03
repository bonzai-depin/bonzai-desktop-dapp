<script setup>
import { ref, computed, watch } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationText, operationError } from "../../i18n/operations.js";
import * as gmaoApi from "../../services/company/gmao.js";
import { CLIENT_EXPORT_COLUMNS, CLIENT_STATES, pickClientLabel } from "../../shared/clientPortal.js";
import { MAPPING_LIMITS, MAPPING_TYPES, MAPPING_STATES } from "../../shared/exportMapping.js";

/**
 * A client's own layout for exported files: their column names and order, date format, separator
 * and words. Saved once per client; the export then also produces files in that layout.
 */
const props = defineProps({ companyId: { type: String, required: true }, clientId: { type: String, required: true }, mapping: { type: Object, default: null }, files: { type: Object, default: () => ({}) } });
const emit = defineEmits(["saved", "download"]);
const ui = (source, params) => operationText(source, i18n.state.locale, params);
const open = ref(false), busy = ref(false), error = ref(""), savedBy = ref("");
const fieldLabel = (key) => pickClientLabel(CLIENT_EXPORT_COLUMNS.find(([k]) => k === key)?.[1], i18n.state.locale) || key;
const stateLabel = (code) => pickClientLabel(CLIENT_STATES[code], i18n.state.locale);
const standard = () => ({ columns: CLIENT_EXPORT_COLUMNS.map(([key]) => ({ field: key, header: fieldLabel(key), fixed: "" })), dateFormat: "iso", delimiter: ",", values: { type: {}, status_code: {} } });
const draft = ref(standard());
const load = () => {
  const m = props.mapping;
  draft.value = m ? { columns: m.columns.map((c) => ({ field: c.field || "", header: c.header, fixed: c.fixed || "" })), dateFormat: m.dateFormat, delimiter: m.delimiter, values: { type: { ...m.values.type }, status_code: { ...m.values.status_code } } } : standard();
};
watch(() => [props.clientId, props.mapping], load, { immediate: true });
const full = computed(() => draft.value.columns.length >= MAPPING_LIMITS.columns);
const move = (i, by) => { const list = draft.value.columns, j = i + by; if (j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j], list[i]]; };
async function run(fn) {
  if (busy.value) return;
  busy.value = true; error.value = "";
  try { await fn(); emit("saved"); }
  catch (e) { error.value = operationError(e, i18n.state.locale); }
  finally { busy.value = false; }
}
const save = () => run(() => gmaoApi.saveExportMapping(props.companyId, props.clientId, { ...JSON.parse(JSON.stringify(draft.value)), columns: draft.value.columns.map((c) => (c.field ? { field: c.field, header: c.header } : { header: c.header, fixed: c.fixed })), savedBy: savedBy.value }));
const remove = () => run(() => gmaoApi.removeExportMapping(props.companyId, props.clientId, { removedBy: savedBy.value }));
</script>

<template>
  <section class="map">
    <header class="map-head">
      <div>
        <h3>{{ ui("Format d’export de ce client") }}</h3>
        <p class="map-sub">{{ mapping ? ui("{count} colonne(s) au format de ce client. Les fichiers standard restent disponibles.", { count: mapping.columns.length }) : ui("Donnez aux fichiers les colonnes, l’ordre et les mots que ce client attend. Aucun format de logiciel tiers n’est supposé.") }}</p>
      </div>
      <button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :aria-expanded="open" @click="open = !open">{{ open ? ui("Fermer") : mapping ? ui("Modifier le format") : ui("Définir un format") }}</button>
    </header>
    <div v-if="mapping" class="map-actions">
      <button v-if="files.mappedPlanningCsv" type="button" class="bz-btn bz-btn--ghost bz-btn--sm" @click="emit('download', 'mappedPlanningCsv')">{{ ui("Planning au format client (CSV)") }}</button>
      <button v-if="files.mappedWorkOrdersCsv" type="button" class="bz-btn bz-btn--ghost bz-btn--sm" @click="emit('download', 'mappedWorkOrdersCsv')">{{ ui("Interventions au format client (CSV)") }}</button>
      <button v-if="files.mappedWorkbook" type="button" class="bz-btn bz-btn--primary bz-btn--sm" @click="emit('download', 'mappedWorkbook')">{{ ui("Classeur au format client (XLSX)") }}</button>
    </div>

    <form v-if="open" class="map-body" @submit.prevent="save">
      <ol class="map-columns">
        <li v-for="(c, i) in draft.columns" :key="i">
          <label><span>{{ ui("Donnée") }}</span>
            <select v-model="c.field"><option value="">{{ ui("Texte fixe") }}</option><option v-for="[key] in CLIENT_EXPORT_COLUMNS" :key="key" :value="key">{{ fieldLabel(key) }}</option></select>
          </label>
          <label><span>{{ ui("Nom de la colonne chez le client") }}</span><input v-model="c.header" type="text" :maxlength="MAPPING_LIMITS.header" required /></label>
          <label v-if="!c.field"><span>{{ ui("Texte sur chaque ligne") }}</span><input v-model="c.fixed" type="text" :maxlength="MAPPING_LIMITS.value" /></label>
          <div class="map-actions">
            <button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="i === 0" :aria-label="ui('Monter la colonne')" @click="move(i, -1)"><span class="material-symbols-outlined" aria-hidden="true">arrow_upward</span></button>
            <button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="i === draft.columns.length - 1" :aria-label="ui('Descendre la colonne')" @click="move(i, 1)"><span class="material-symbols-outlined" aria-hidden="true">arrow_downward</span></button>
            <button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="draft.columns.length < 2" :aria-label="ui('Retirer la colonne')" @click="draft.columns.splice(i, 1)"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>
          </div>
        </li>
      </ol>
      <div class="map-actions"><button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="full" @click="draft.columns.push({ field: '', header: '', fixed: '' })">{{ ui("Ajouter une colonne") }}</button></div>

      <div class="map-grid">
        <label><span>{{ ui("Format des dates") }}</span>
          <select v-model="draft.dateFormat"><option value="iso">2026-11-18</option><option value="dmy">18/11/2026</option><option value="mdy">11/18/2026</option></select>
        </label>
        <label><span>{{ ui("Séparateur du CSV") }}</span>
          <select v-model="draft.delimiter"><option value=",">{{ ui("Virgule") }}</option><option value=";">{{ ui("Point-virgule") }}</option><option :value="'\t'">{{ ui("Tabulation") }}</option></select>
        </label>
        <label><span>{{ ui("Enregistré par") }}</span><input v-model.trim="savedBy" type="text" maxlength="120" /></label>
      </div>
      <details class="map-words">
        <summary>{{ ui("Mots de ce client pour les natures et les états") }}</summary>
        <div class="map-grid">
          <label v-for="code in MAPPING_TYPES" :key="code"><span>{{ code }}</span><input v-model="draft.values.type[code]" type="text" :maxlength="MAPPING_LIMITS.value" :placeholder="code" /></label>
          <label v-for="code in MAPPING_STATES" :key="code"><span>{{ stateLabel(code) }}</span><input v-model="draft.values.status_code[code]" type="text" :maxlength="MAPPING_LIMITS.value" :placeholder="code" /></label>
        </div>
      </details>
      <p v-if="error" class="map-error" role="alert">{{ error }}</p>
      <div class="map-actions map-end">
        <button v-if="mapping" type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy" @click="remove">{{ ui("Supprimer ce format") }}</button>
        <button type="submit" class="bz-btn bz-btn--primary bz-btn--sm" :class="{ 'bz-btn--running': busy }" :disabled="busy">{{ ui("Enregistrer le format") }}</button>
      </div>
    </form>
  </section>
</template>

<style scoped>
.map { display: grid; gap: 12px; min-width: 0; padding: 16px; border: 1px solid var(--bz-border); border-radius: 12px; background: var(--bz-surface); }
.map-head { display: flex; gap: 12px 16px; flex-wrap: wrap; align-items: center; justify-content: space-between; min-width: 0; }
.map-head > div { min-width: 0; flex: 1 1 260px; }
.map-head h3 { margin: 0; }
.map-sub { margin: 4px 0 0; color: var(--bz-fg-mid); font-size: 14px; overflow-wrap: anywhere; }
.map-actions { display: flex; gap: 8px 12px; flex-wrap: wrap; align-items: center; }
.map-actions .bz-btn, .map-head .bz-btn { width: auto; flex: none; display: inline-flex; align-items: center; gap: 6px; }
.map-actions .material-symbols-outlined { font-size: 18px; }
.map-end { justify-content: flex-end; }
.map-body { display: grid; gap: 16px; padding-top: 12px; border-top: 1px solid var(--bz-border); min-width: 0; }
.map-columns { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.map-columns li { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto; gap: 8px 12px; align-items: end; padding: 12px; border: 1px solid var(--bz-border); border-radius: 12px; min-width: 0; }
.map-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px 16px; min-width: 0; }
.map label { display: grid; gap: 4px; min-width: 0; font-size: 14px; color: var(--bz-fg-mid); align-content: start; }
.map label > span { font-weight: 600; color: var(--bz-fg); overflow-wrap: anywhere; }
.map :is(input[type="text"], select) { font: inherit; font-size: 14px; color: var(--bz-fg); background: var(--bz-bg); border: 1px solid var(--bz-border); border-radius: 8px; padding: 8px 12px; height: 40px; width: 100%; min-width: 0; max-width: 100%; box-sizing: border-box; margin: 0; }
.map :is(input, select, summary):focus-visible { outline: 2px solid var(--bz-border-brand); outline-offset: 2px; }
.map-words summary { cursor: pointer; font-size: 14px; color: var(--bz-fg); margin-bottom: 12px; }
.map-error { margin: 0; color: var(--bz-fg); font-size: 14px; border-left: 3px solid var(--bz-accent); padding-left: 8px; overflow-wrap: anywhere; }
@media (max-width: 720px) {
  .map-columns li, .map-grid { grid-template-columns: minmax(0, 1fr); }
}
</style>
