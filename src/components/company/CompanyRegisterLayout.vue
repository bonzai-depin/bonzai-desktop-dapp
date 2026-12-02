<script setup>
import { reactive, ref, computed } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationText, operationError } from "../../i18n/operations.js";
import * as gmao from "../../services/company/gmao.js";
import { REGISTER_FIELDS } from "../../shared/maintenanceRegister.js";

/**
 * A register tab nothing recognised: the owner says once which column carries which fact. The
 * layout is remembered by its header row, so later files of the same model are read directly.
 */
const props = defineProps({
  companyId: { type: String, required: true },
  sheet: { type: Object, required: true },
});
const emit = defineEmits(["saved"]);
const ui = (source, params) => operationText(source, i18n.state.locale, params);
const FIELD = {
  client: "Client", reference: "N° de demande", requestedOn: "Date de la demande", eureka: "Référence du client", sheet: "N° de bon d’intervention",
  visitedOn: "Date d’intervention", siteCode: "Code du site", location: "Lieu", equipment: "Équipement", request: "Demande", category: "Catégorie",
  technician: "Technicien", work: "Travail réalisé", state: "État", quote: "N° de devis", purchaseOrder: "N° de bon de commande", acceptance: "N° de service fait",
  contact: "Contact", todo: "Travaux à faire", invoicedOn: "Date de facturation", invoice: "N° de facture", costExcludingTax: "Coût HT", costIncludingTax: "Coût TTC",
};
const fields = REGISTER_FIELDS.filter((f) => FIELD[f]);
const role = ref("corrective"), chosen = reactive({}), busy = ref(false), error = ref("");
const sample = (index) => props.sheet.samples?.[index] || "";
// Headers as the file wrote them, with the position they hold among the non-empty ones.
const headers = computed(() => props.sheet.headers.map((name, index) => ({ name, index })));
const taken = (field, header) => Object.entries(chosen).some(([h, f]) => f === field && h !== header);
const columns = computed(() => Object.fromEntries(Object.entries(chosen).filter(([, f]) => f).map(([h, f]) => [f, h])));
const ready = computed(() => columns.value.location && (columns.value.request || columns.value.work || columns.value.state));
async function save() {
  if (busy.value || !ready.value) return;
  busy.value = true;
  error.value = "";
  try {
    await gmao.automation(props.companyId, "saveLayout", { headers: [...props.sheet.headers], role: role.value, columns: { ...columns.value }, sample: props.sheet.name });
    emit("saved", props.sheet.name);
  } catch (e) {
    error.value = operationError(e, i18n.state.locale);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <form class="layout" data-i18n-skip @submit.prevent="save">
    <h4>{{ ui("Onglet non reconnu : {name}", { name: sheet.name }) }}</h4>
    <p class="layout-sub">{{ ui("Indiquez ce que contient chaque colonne. Les prochains classeurs du même modèle seront lus sans vous le redemander.") }}</p>
    <label class="layout-field">{{ ui("Cet onglet est") }}<select v-model="role"><option value="corrective">{{ ui("Registre correctif") }}</option><option value="preventive">{{ ui("Campagne préventive") }}</option></select></label>
    <ul class="layout-columns">
      <li v-for="h in headers" :key="h.name">
        <span class="layout-header"><strong>{{ h.name }}</strong><small v-if="sample(h.index)">{{ sample(h.index) }}</small></span>
        <select :value="chosen[h.name] || ''" :aria-label="ui('Contenu de la colonne {name}', { name: h.name })" @change="chosen[h.name] = $event.target.value">
          <option value="">{{ ui("Ne pas utiliser") }}</option>
          <option v-for="f in fields" :key="f" :value="f" :disabled="taken(f, h.name)">{{ ui(FIELD[f]) }}</option>
        </select>
      </li>
    </ul>
    <p v-if="!ready" class="layout-sub">{{ ui("Indiquez au moins le lieu, et la demande, le travail réalisé ou l’état.") }}</p>
    <p v-if="error" class="layout-error" role="alert">{{ error }}</p>
    <button class="bz-btn bz-btn--primary" :disabled="busy || !ready">{{ ui("Retenir cette mise en page et relire") }}</button>
  </form>
</template>

<style scoped>
.layout { display: grid; gap: 12px; padding: 16px; border: 1px solid var(--bz-border); border-radius: 12px; background: var(--bz-panel); min-width: 0; }
.layout h4 { margin: 0; overflow-wrap: anywhere; }
.layout-sub { margin: 0; color: var(--bz-fg-mid); font-size: 14px; }
.layout-error { margin: 0; color: var(--bz-warning); }
.layout-field { display: grid; gap: 4px; font-size: 13px; color: var(--bz-fg-mid); max-width: 320px; }
.layout-columns { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; max-height: 420px; overflow: auto; }
.layout-columns li { display: grid; grid-template-columns: minmax(0, 1fr) minmax(160px, 240px); gap: 12px; align-items: center; }
.layout-header { display: grid; gap: 4px; min-width: 0; overflow-wrap: anywhere; }
.layout-header small { color: var(--bz-fg-mid); font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.layout select { font: inherit; font-size: 14px; color: var(--bz-fg); background: var(--bz-bg); border: 1px solid var(--bz-border); border-radius: 8px; padding: 0 12px; height: 40px; width: 100%; min-width: 0; box-sizing: border-box; }
.layout select:focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; }
.layout .bz-btn { justify-self: start; width: auto; }
@media (max-width: 560px) { .layout-columns { max-height: none; } .layout-columns li { grid-template-columns: 1fr; } }
</style>
