<script setup>
import { ref, computed, watch } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationText, operationError } from "../../i18n/operations.js";
import * as accounting from "../../services/company/accounting.js";
import { ENTRY_LIMITS } from "../../shared/salesEntries.js";

/**
 * Sales entries for the team's accounting package (Sage, EBP): invoices already sent, as a text
 * file in the structure those packages import. The account numbers are the accountant's and are
 * typed here once; the file is downloaded and imported by the owner, and nothing is sent.
 */
const props = defineProps({ companyId: { type: String, required: true }, refreshKey: { type: [Number, String], default: 0 } });
const ui = (source, params) => operationText(source, i18n.state.locale, params);
const open = ref(false), busy = ref(false), error = ref(""), notice = ref(""), by = ref("");
const data = ref({ settings: null, clients: [], waiting: [], changed: [], exports: [] });
const blank = () => ({ journalCode: "", journalLabel: "", customerAccount: "", customerLabel: "", revenueAccount: "", revenueLabel: "", vat: [{ rate: 20, account: "", label: "" }], clients: {}, separator: "tab" });
const draft = ref(blank());
const ISSUES = {
  advance: "Une avance est imputée : à saisir à la main.",
  vat_account: "Un taux de TVA de cette facture n’a pas de compte.",
  currency: "Facture dans une autre devise : à saisir à la main.",
  unbalanced: "Les totaux de cette facture ne s’équilibrent pas.",
  date: "Date d’émission manquante.",
  not_sent: "Facture non transmise.",
};
const ready = computed(() => data.value.waiting.filter((w) => !w.issue));
const money = (cents) => new Intl.NumberFormat(i18n.state.locale, { style: "currency", currency: "EUR" }).format((cents || 0) / 100);
const day = (ms, time = false) => (ms ? new Intl.DateTimeFormat(i18n.state.locale, time ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium", timeZone: "UTC" }).format(new Date(ms)) : "");

function loaded(state) {
  data.value = state;
  const s = state.settings;
  draft.value = s ? { ...blank(), ...JSON.parse(JSON.stringify(s)), clients: { ...s.clients } } : blank();
}
async function run(fn) {
  if (busy.value) return;
  busy.value = true; error.value = ""; notice.value = "";
  try { await fn(); }
  catch (e) { error.value = operationError(e, i18n.state.locale); }
  finally { busy.value = false; }
}
const load = () => run(async () => loaded(await accounting.state(props.companyId)));
watch(() => [props.companyId, props.refreshKey], load, { immediate: true });
const save = () => run(async () => { loaded(await accounting.saveSettings(props.companyId, { ...draft.value, savedBy: by.value })); notice.value = ui("Comptes enregistrés."); });
const download = (again) => run(async () => {
  const file = await accounting.exportEntries(props.companyId, { exportedBy: by.value, again: again ? [again] : [] });
  accounting.downloadEntries(file);
  loaded(file.state);
  notice.value = ui("{count} facture(s) dans {file}. Importez ce fichier une seule fois.", { count: file.invoices, file: file.filename });
});
</script>

<template>
  <section class="acc" :aria-label="ui('Écritures de ventes pour la comptabilité')">
    <header class="acc-head">
      <div>
        <h3>{{ ui("Écritures de ventes pour la comptabilité") }}</h3>
        <p class="acc-sub">{{ data.settings ? ui("{count} facture(s) transmise(s) à passer en comptabilité.", { count: ready.length }) : ui("Un fichier d’écritures que Sage et EBP savent importer. Rien n’est envoyé : vous l’importez vous-même.") }}</p>
      </div>
      <button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :aria-expanded="open" @click="open = !open">
        <span class="material-symbols-outlined" aria-hidden="true">account_balance</span>{{ open ? ui("Fermer") : ui("Ouvrir") }}
      </button>
    </header>

    <div v-if="open" class="acc-body">
      <p v-if="error" class="acc-error" role="alert">{{ error }}</p>
      <p v-if="notice" class="acc-note" role="status">{{ notice }}</p>

      <div v-if="data.changed.length" class="acc-warn" role="status">
        <strong>{{ ui("Déjà exportées, puis modifiées ici : corrigez l’écriture en comptabilité.") }}</strong>
        <ul><li v-for="c in data.changed" :key="c.id">{{ c.number }} · {{ c.client }} · {{ money(c.exportedTotalCents) }}</li></ul>
      </div>

      <template v-if="data.settings">
        <ul v-if="data.waiting.length" class="acc-list">
          <li v-for="w in data.waiting" :key="w.id" :class="{ off: w.issue }">
            <div><strong>{{ w.number }}</strong><small>{{ w.client }} · {{ day(w.issuedAt) }}</small><small v-if="w.issue">{{ ui(ISSUES[w.issue] || ISSUES.not_sent) }}</small></div>
            <span class="bz-metric">{{ money(w.totalCents) }}</span>
          </li>
        </ul>
        <p v-else class="acc-note">{{ ui("Aucune facture transmise n’attend d’être exportée.") }}</p>
        <form class="acc-grid" @submit.prevent="download()">
          <label><span>{{ ui("Exporté par") }}</span><input v-model.trim="by" type="text" maxlength="120" required /></label>
          <div class="acc-actions acc-end acc-span"><button type="submit" class="bz-btn bz-btn--primary bz-btn--sm" :class="{ 'bz-btn--running': busy }" :disabled="busy || !ready.length || !by">{{ ui("Télécharger les écritures") }}</button></div>
        </form>
        <p class="acc-note">{{ ui("Le fichier suit la structure du fichier des écritures comptables (article A. 47 A-1). Il ne remplace pas le FEC de votre exercice, que produit votre logiciel de comptabilité. Créez d’abord le journal et les comptes dans celui-ci.") }}</p>
      </template>

      <details class="acc-settings" :open="!data.settings">
        <summary>{{ ui("Comptes donnés par votre comptable") }}</summary>
        <form class="acc-form" @submit.prevent="save">
          <div class="acc-grid">
            <label><span>{{ ui("Code du journal de ventes") }}</span><input v-model.trim="draft.journalCode" type="text" :maxlength="ENTRY_LIMITS.journal" placeholder="VE" required /></label>
            <label class="acc-span"><span>{{ ui("Nom du journal") }}</span><input v-model.trim="draft.journalLabel" type="text" :maxlength="ENTRY_LIMITS.label" required /></label>
            <label><span>{{ ui("Compte clients") }}</span><input v-model.trim="draft.customerAccount" type="text" maxlength="15" placeholder="411000" required /></label>
            <label class="acc-span"><span>{{ ui("Nom du compte clients") }}</span><input v-model.trim="draft.customerLabel" type="text" :maxlength="ENTRY_LIMITS.label" required /></label>
            <label><span>{{ ui("Compte de ventes") }}</span><input v-model.trim="draft.revenueAccount" type="text" maxlength="15" placeholder="706000" required /></label>
            <label class="acc-span"><span>{{ ui("Nom du compte de ventes") }}</span><input v-model.trim="draft.revenueLabel" type="text" :maxlength="ENTRY_LIMITS.label" required /></label>
          </div>
          <ol class="acc-vat">
            <li v-for="(v, i) in draft.vat" :key="i">
              <label><span>{{ ui("Taux de TVA (%)") }}</span><input v-model.number="v.rate" type="number" min="0.1" max="100" step="0.1" required /></label>
              <label><span>{{ ui("Compte de TVA collectée") }}</span><input v-model.trim="v.account" type="text" maxlength="15" placeholder="445710" required /></label>
              <label><span>{{ ui("Nom du compte") }}</span><input v-model.trim="v.label" type="text" :maxlength="ENTRY_LIMITS.label" required /></label>
              <button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :aria-label="ui('Retirer ce taux')" @click="draft.vat.splice(i, 1)"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>
            </li>
          </ol>
          <div class="acc-actions"><button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="draft.vat.length >= ENTRY_LIMITS.vatRates" @click="draft.vat.push({ rate: null, account: '', label: '' })">{{ ui("Ajouter un taux de TVA") }}</button></div>
          <details v-if="data.clients.length" class="acc-settings">
            <summary>{{ ui("Compte auxiliaire de chaque client (facultatif)") }}</summary>
            <div class="acc-grid"><label v-for="c in data.clients" :key="c.id"><span>{{ c.name }}</span><input v-model.trim="draft.clients[c.id]" type="text" maxlength="17" /></label></div>
          </details>
          <div class="acc-grid">
            <label><span>{{ ui("Séparateur du fichier") }}</span>
              <select v-model="draft.separator"><option value="tab">{{ ui("Tabulation") }}</option><option value="pipe">{{ ui("Trait vertical") }}</option></select>
            </label>
            <label><span>{{ ui("Enregistré par") }}</span><input v-model.trim="by" type="text" maxlength="120" required /></label>
            <div class="acc-actions acc-end"><button type="submit" class="bz-btn bz-btn--primary bz-btn--sm" :class="{ 'bz-btn--running': busy }" :disabled="busy">{{ ui("Enregistrer les comptes") }}</button></div>
          </div>
        </form>
      </details>

      <ul v-if="data.exports.length" class="acc-list">
        <li v-for="e in data.exports" :key="e.id">
          <div><strong>{{ e.filename }}</strong><small>{{ ui("{count} facture(s), par {name}, le {date}", { count: e.invoices, name: e.createdBy, date: day(e.createdAt, true) }) }}</small></div>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
/* One line of the invoices screen under hairlines, as the brief's rows: no frame, no fill. */
.acc { display: grid; gap: var(--bz-space-3); min-width: 0; margin: 0 0 var(--bz-space-5); padding: var(--bz-space-4) 0; border-top: 1px solid var(--bz-border); border-bottom: 1px solid var(--bz-border); }
.acc-head { display: flex; gap: var(--bz-space-3) var(--bz-space-4); flex-wrap: wrap; align-items: center; justify-content: space-between; min-width: 0; }
.acc-head > div { min-width: 0; flex: 1 1 260px; }
.acc-head h3 { margin: 0; font: var(--bz-weight-strong) var(--bz-type-item-title)/var(--bz-leading-item-title) var(--bz-font-body); }
.acc-sub { margin: var(--bz-space-1) 0 0; color: var(--bz-fg-mid); font-size: var(--bz-type-body); line-height: var(--bz-leading-body); overflow-wrap: anywhere; }
.acc-actions { display: flex; gap: var(--bz-space-2) var(--bz-space-3); flex-wrap: wrap; align-items: center; }
.acc .bz-btn { width: auto; flex: none; display: inline-flex; align-items: center; gap: var(--bz-space-2); }
.acc .material-symbols-outlined { font-size: var(--bz-type-18); }
.acc-end { justify-content: flex-end; align-self: end; }
.acc-body, .acc-form { display: grid; gap: var(--bz-space-4); min-width: 0; }
.acc-body { padding-top: var(--bz-space-3); border-top: 1px solid var(--bz-border); }
.acc-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--bz-space-3) var(--bz-space-4); min-width: 0; }
.acc-span { grid-column: span 2; }
.acc label { display: grid; gap: var(--bz-space-1); min-width: 0; font-size: var(--bz-type-label); line-height: var(--bz-leading-label); color: var(--bz-fg-mid); align-content: start; }
.acc label > span { font-weight: var(--bz-weight-strong); color: var(--bz-fg); overflow-wrap: anywhere; }
.acc :is(input, select) { font: inherit; font-size: var(--bz-type-body); color: var(--bz-fg); background: var(--bz-bg); border: 1px solid var(--bz-border); border-radius: var(--bz-r-sm); padding: var(--bz-space-2) var(--bz-space-3); min-height: calc(var(--bz-space-6) + var(--bz-space-2)); width: 100%; min-width: 0; box-sizing: border-box; margin: 0; }
.acc :is(input, select):focus-visible { outline: 2px solid var(--bz-border-brand); outline-offset: 2px; }
.acc-vat { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--bz-space-2); }
.acc-vat li { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 2fr) auto; gap: var(--bz-space-2) var(--bz-space-3); align-items: end; min-width: 0; }
.acc-settings { min-width: 0; }
.acc-settings summary { cursor: pointer; font-weight: var(--bz-weight-strong); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); color: var(--bz-fg); margin-bottom: var(--bz-space-3); }
.acc-list { list-style: none; margin: 0; padding: 0; display: grid; border-top: 1px solid var(--bz-border); }
.acc-list li { display: flex; gap: var(--bz-space-3) var(--bz-space-4); flex-wrap: wrap; align-items: center; justify-content: space-between; padding: var(--bz-space-3) 0; border-bottom: 1px solid var(--bz-border); min-width: 0; }
.acc-list li > div { display: grid; gap: 2px; min-width: 0; flex: 1 1 220px; }
.acc-list strong { overflow-wrap: anywhere; }
.acc-list small { color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); overflow-wrap: anywhere; }
.acc-list li.off strong { color: var(--bz-fg-mid); }
.acc-note { margin: 0; color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); overflow-wrap: anywhere; }
.acc-error, .acc-warn { margin: 0; color: var(--bz-fg); font-size: var(--bz-type-body); border-left: 2px solid var(--bz-accent); padding-left: var(--bz-space-2); overflow-wrap: anywhere; }
.acc-warn ul { margin: var(--bz-space-1) 0 0; padding-left: var(--bz-space-4); color: var(--bz-fg-mid); }
@media (max-width: 720px) {
  .acc-grid, .acc-vat li { grid-template-columns: minmax(0, 1fr); }
  .acc-span { grid-column: auto; }
  .acc .bz-btn { flex: 1 1 100%; justify-content: center; }
}
</style>
