<script setup>
import { ref, computed, watch } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationText, operationError } from "../../i18n/operations.js";
import * as gmaoApi from "../../services/company/gmao.js";
import { fillCerfa15497 } from "../../services/company/fluidForms.js";

/**
 * Refrigerant intervention sheets (France). The owner imports the blank official form; the
 * application writes into it what the dossier records and lists what is left to complete. The
 * result is a preparation: people complete it, check it and sign it. Nothing is declared or sent.
 */
const props = defineProps({ companyId: { type: String, required: true } });
const ui = (source, params) => operationText(source, i18n.state.locale, params);
const open = ref(false), busy = ref(false), loading = ref(false), error = ref(""), done = ref("");
const orders = ref([]), chosen = ref(""), result = ref(null), blank = ref(null), picker = ref(null);
const remembered = () => { try { return JSON.parse(localStorage.getItem("bz.fluidOperator") || "{}"); } catch { return {}; } };
const operator = ref({ name: "", address: "", siret: "", attestation: "", preparedBy: "", ...remembered() });
const missingLabel = (code) => ({
  nature: ui("la nature de l’intervention (case 4)"), charge: ui("la charge totale de l’équipement"), co2: ui("le tonnage équivalent CO2"),
  detector: ui("le détecteur de fuite et le système permanent (cases 5 et 6)"), frequency: ui("la fréquence du contrôle (cases 7 à 9)"),
  split: ui("le détail des quantités A, B, C, D et E"), destination: ui("l’installation de destination et le numéro de BSFF"), adr: ui("la dénomination ADR/RID (case 12)"),
  signatures: ui("les signatures de l’opérateur et du détenteur"), operator: ui("le nom, l’adresse et le SIRET de l’opérateur"), attestation: ui("le numéro d’attestation de capacité"),
  holder_siret: ui("le SIRET du détenteur"), equipment: ui("l’identification de l’équipement"), fluid: ui("la dénomination du fluide"), leak_result: ui("le résultat du contrôle d’étanchéité"),
})[code] || code;
const ready = computed(() => !!chosen.value && !!blank.value && !!operator.value.preparedBy.trim());

async function load() {
  loading.value = true; error.value = "";
  try { orders.value = await gmaoApi.fluidOrders(props.companyId); }
  catch (e) { error.value = operationError(e, i18n.state.locale); }
  finally { loading.value = false; }
}
watch(() => props.companyId, () => { chosen.value = ""; result.value = null; load(); }, { immediate: true });
watch(open, (v) => { if (v) load(); });
const identity = () => ({ name: operator.value.name, address: operator.value.address, siret: operator.value.siret, attestation: operator.value.attestation });
async function preview() {
  result.value = null; done.value = ""; error.value = "";
  if (!chosen.value) return;
  try { result.value = await gmaoApi.fluidSheets(props.companyId, { workOrderId: chosen.value, operator: identity() }); }
  catch (e) { error.value = operationError(e, i18n.state.locale); }
}
watch(chosen, preview);
async function prepare(sheet) {
  if (busy.value || !ready.value) return;
  busy.value = true; error.value = ""; done.value = "";
  try {
    // Read again with the operator as typed now, so the file matches what is on screen.
    const fresh = await gmaoApi.fluidSheets(props.companyId, { workOrderId: chosen.value, operator: identity() });
    result.value = fresh;
    const current = fresh.sheets.find((s) => s.key === sheet.key);
    if (!current) throw new Error("This sheet is no longer in the dossier.");
    const bytes = await fillCerfa15497(new Uint8Array(await blank.value.arrayBuffer()), current.fields);
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" })), a = document.createElement("a");
    a.href = url; a.download = `fiche-intervention-${(current.fields.Fiche_no || "a-completer").replace(/[^\w-]+/g, "_")}.pdf`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    await gmaoApi.noteFluidSheet(props.companyId, { workOrderId: chosen.value, preparedBy: operator.value.preparedBy.trim() });
    try { localStorage.setItem("bz.fluidOperator", JSON.stringify(operator.value)); } catch { /* a convenience only */ }
    done.value = ui("Fiche préparée. Complétez-la, relisez-la et faites-la signer : elle n’est ni déclarée ni envoyée.");
  } catch (e) { error.value = operationError(e, i18n.state.locale); }
  finally { busy.value = false; }
}
</script>

<template>
  <section class="flu" :aria-label="ui('Fiches d’intervention fluides (France)')">
    <header class="flu-head">
      <div>
        <h3>{{ ui("Fiches d’intervention fluides (France)") }}</h3>
        <p class="flu-sub">{{ ui("Préremplit le Cerfa 15497*04 que vous importez avec ce que le dossier contient. C’est une préparation à compléter et à signer.") }}</p>
      </div>
      <div class="flu-actions">
        <button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :aria-expanded="open" @click="open = !open">
          <span class="material-symbols-outlined" aria-hidden="true">ac_unit</span>{{ open ? ui("Fermer") : ui("Préparer une fiche") }}
        </button>
      </div>
    </header>

    <div v-if="open" class="flu-body">
      <p class="flu-note">{{ ui("Formulaire vérifié le {date} : Cerfa n° 15497*04, exigé par l’article 11 de l’arrêté du 29 février 2016. Son contenu doit évoluer avec le règlement (UE) 2024/573 : un autre modèle de formulaire est refusé plutôt que rempli. Rien n’est transmis à Trackdéchets.", { date: "2026-12-02" }) }}</p>
      <p v-if="loading && !orders.length" class="flu-note">{{ ui("Chargement…") }}</p>
      <p v-else-if="!orders.length" class="flu-note">{{ ui("Aucune intervention ne porte d’opération sur un fluide.") }}</p>
      <form v-else class="flu-form" @submit.prevent>
        <label class="flu-wide"><span>{{ ui("Intervention") }}</span>
          <select v-model="chosen"><option value="">{{ ui("Choisir une intervention") }}</option><option v-for="o in orders" :key="o.id" :value="o.id">{{ o.label }} · {{ o.site }}</option></select>
        </label>
        <label><span>{{ ui("Opérateur (raison sociale)") }}</span><input v-model.trim="operator.name" type="text" maxlength="120" @change="preview" /></label>
        <label><span>{{ ui("Adresse de l’opérateur") }}</span><input v-model.trim="operator.address" type="text" maxlength="200" @change="preview" /></label>
        <label><span>{{ ui("SIRET de l’opérateur") }}</span><input v-model.trim="operator.siret" type="text" maxlength="20" inputmode="numeric" @change="preview" /></label>
        <label><span>{{ ui("N° d’attestation de capacité") }}</span><input v-model.trim="operator.attestation" type="text" maxlength="60" @change="preview" /></label>
        <label><span>{{ ui("Préparée par") }}</span><input v-model.trim="operator.preparedBy" type="text" maxlength="120" /></label>
        <label class="flu-wide"><span>{{ ui("Formulaire vierge (PDF du Cerfa 15497*04)") }}</span>
          <input ref="picker" type="file" accept=".pdf" @change="blank = $event.target.files?.[0] || null" />
          <small>{{ ui("Téléchargez le formulaire vierge sur service-public.gouv.fr, puis importez-le ici. Il reste sur cet ordinateur.") }}</small>
        </label>
      </form>
      <p v-if="error" class="flu-error" role="alert">{{ error }}</p>
      <p v-if="done" class="flu-note" role="status">{{ done }}</p>

      <ul v-if="result?.sheets?.length" class="flu-sheets">
        <li v-for="s in result.sheets" :key="s.key">
          <div>
            <strong>{{ s.fields.Fiche_no || ui("Fiche sans numéro") }} · {{ s.equipment || ui("Équipement non identifié") }}</strong>
            <small>{{ ui("Chargé : {added} kg · Récupéré : {recovered} kg", { added: s.addedKg, recovered: s.recoveredKg }) }}</small>
            <small>{{ ui("À compléter à la main : {list}.", { list: s.missing.map(missingLabel).join(" ; ") }) }}</small>
          </div>
          <div class="flu-actions"><button type="button" class="bz-btn bz-btn--primary bz-btn--sm" :class="{ 'bz-btn--running': busy }" :disabled="busy || !ready" @click="prepare(s)">{{ ui("Préremplir le formulaire") }}</button></div>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.flu { display: grid; gap: var(--bz-space-3); min-width: 0; padding: var(--bz-space-4) 0; border-top: 1px solid var(--bz-border); }
.flu-head { display: flex; gap: var(--bz-space-3) var(--bz-space-4); flex-wrap: wrap; align-items: center; justify-content: space-between; min-width: 0; }
.flu-head > div:first-child { min-width: 0; flex: 1 1 260px; }
.flu-head h3 { margin: 0; font: var(--bz-weight-strong) var(--bz-type-item-title)/var(--bz-leading-item-title) var(--bz-font-body); }
.flu-sub { margin: var(--bz-space-1) 0 0; color: var(--bz-fg-mid); font-size: var(--bz-type-body); overflow-wrap: anywhere; }
.flu-actions { display: flex; gap: var(--bz-space-2) var(--bz-space-3); flex-wrap: wrap; align-items: center; }
.flu-actions .bz-btn { width: auto; flex: none; display: inline-flex; align-items: center; gap: var(--bz-space-2); }
.flu-actions .material-symbols-outlined { font-size: var(--bz-type-18); }
.flu-body { display: grid; gap: var(--bz-space-4); padding-top: var(--bz-space-3); border-top: 1px solid var(--bz-border); min-width: 0; }
.flu-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--bz-space-3) var(--bz-space-4); min-width: 0; }
.flu-form label { display: grid; gap: var(--bz-space-1); min-width: 0; font-size: var(--bz-type-body); color: var(--bz-fg-mid); align-content: start; }
.flu-form label > span { font-weight: var(--bz-weight-strong); color: var(--bz-fg); }
.flu small { color: var(--bz-fg-mid); font-size: var(--bz-type-label); overflow-wrap: anywhere; }
.flu-form :is(input[type="text"], select) { font: inherit; font-size: var(--bz-type-body); color: var(--bz-fg); background: var(--bz-bg); border: 1px solid var(--bz-border); border-radius: var(--bz-r-sm); padding: var(--bz-space-2) var(--bz-space-3); height: calc(var(--bz-space-6) + var(--bz-space-2)); width: 100%; min-width: 0; max-width: 100%; box-sizing: border-box; margin: 0; }
.flu-form input[type="file"] { font: inherit; font-size: var(--bz-type-body); color: var(--bz-fg); max-width: 100%; min-width: 0; }
.flu :is(input, select):focus-visible { outline: 2px solid var(--bz-border-brand); outline-offset: 2px; }
.flu-wide { grid-column: 1 / -1; }
.flu-error { margin: 0; color: var(--bz-fg); font-size: var(--bz-type-body); border-left: 2px solid var(--bz-accent); padding-left: var(--bz-space-2); overflow-wrap: anywhere; }
.flu-note { margin: 0; color: var(--bz-fg-mid); font-size: var(--bz-type-body); overflow-wrap: anywhere; }
.flu-sheets { list-style: none; margin: 0; padding: 0; display: grid; border-top: 1px solid var(--bz-border); }
.flu-sheets li { display: flex; gap: var(--bz-space-3) var(--bz-space-4); flex-wrap: wrap; align-items: center; justify-content: space-between; padding: var(--bz-space-3) 0; border-bottom: 1px solid var(--bz-border); min-width: 0; }
.flu-sheets li > div:first-child { display: grid; gap: 2px; min-width: 0; flex: 1 1 260px; }
.flu strong { overflow-wrap: anywhere; }
@media (max-width: 720px) {
  .flu-form { grid-template-columns: minmax(0, 1fr); }
  .flu-actions .bz-btn { flex: 1 1 100%; justify-content: center; }
}
</style>
