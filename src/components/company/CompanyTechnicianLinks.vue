<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationText, operationError } from "../../i18n/operations.js";
import * as gmaoApi from "../../services/company/gmao.js";

/**
 * Field access for technicians. The owner opens one revocable link per technician; on a phone it
 * shows that technician's open work orders and takes back visit reports and nameplate photos.
 * Everything sent waits in the review. The link's secret is shown once, here, and never again.
 */
const props = defineProps({ companyId: { type: String, required: true } });
const emit = defineEmits(["open-review"]);
const ui = (source, params) => operationText(source, i18n.state.locale, params);
const open = ref(false), busy = ref(false), loading = ref(false), error = ref(""), created = ref(""), copied = ref(false);
const links = ref([]), names = ref([]), portal = ref(null);
const form = ref({ technician: "", approvedBy: "", days: 30, confirmed: false });
const ready = computed(() => !!form.value.technician.trim() && !!form.value.approvedBy.trim() && form.value.confirmed);
const stateOf = (l) => (l.revokedAt ? "revoked" : l.expiresAt <= Date.now() ? "expired" : "active");
const active = computed(() => links.value.filter((l) => stateOf(l) === "active").length);
// Entries this device did not take in the last day: said even while the panel is closed.
const refusedText = (l) => (l.refusedReason === "space" ? ui("{count} envoi(s) non reçu(s) faute d’espace disque sur cet appareil, le dernier le {date}. Le téléphone les garde : libérez de l’espace.", { count: l.refusedCount, date: day(l.refusedAt, true) }) : ui("{count} envoi(s) non reçu(s) : trop d’envois attendent votre relecture, le dernier le {date}. Le téléphone les garde.", { count: l.refusedCount, date: day(l.refusedAt, true) }));
const recentRefusal = computed(() => links.value.find((l) => l.refusedAt && Date.now() - l.refusedAt < 86400000));
const day = (ms, time = false) => (ms ? new Intl.DateTimeFormat(i18n.state.locale, time ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" }).format(new Date(ms)) : "");

function loaded(result) {
  if (result?.links) links.value = result.links;
  if (result?.technicians) names.value = result.technicians;
  if (result?.portal) portal.value = result.portal;
}
async function load() {
  loading.value = true; error.value = "";
  try { loaded(await gmaoApi.technicianLinks(props.companyId)); }
  catch (e) { error.value = operationError(e, i18n.state.locale); }
  finally { loading.value = false; }
}
watch(() => props.companyId, () => { created.value = ""; links.value = []; load(); }, { immediate: true });
// What a phone does (a report sent, another device turned away) reaches this panel without a reload.
let off = null;
onMounted(() => { off = window.electronAPI?.db?.companyIntake?.onChanged?.((e) => (!e?.companyId || e.companyId === props.companyId) && load()); });
onBeforeUnmount(() => off?.());
watch(open, (shown) => shown && load());

async function create() {
  if (busy.value || !ready.value) return;
  busy.value = true; error.value = ""; copied.value = false;
  try {
    const f = form.value, result = await gmaoApi.createTechnicianLink(props.companyId, { technician: f.technician.trim(), approvedBy: f.approvedBy.trim(), days: f.days, confirmed: f.confirmed });
    created.value = result.url;
    form.value = { technician: "", approvedBy: f.approvedBy, days: f.days, confirmed: false };
    await load();
  } catch (e) { error.value = operationError(e, i18n.state.locale); }
  finally { busy.value = false; }
}
async function revoke(link) {
  if (busy.value) return;
  busy.value = true; error.value = "";
  try { await gmaoApi.revokeTechnicianLink(props.companyId, link.id, { revokedBy: form.value.approvedBy.trim() || "Owner" }); created.value = ""; await load(); }
  catch (e) { error.value = operationError(e, i18n.state.locale); }
  finally { busy.value = false; }
}
// One click gives the link back to the technician's next phone; the name above is who decided it.
async function release(link) {
  if (busy.value) return;
  busy.value = true; error.value = "";
  try { await gmaoApi.releaseTechnicianLink(props.companyId, link.id, { releasedBy: form.value.approvedBy.trim() }); await load(); }
  catch (e) { error.value = operationError(e, i18n.state.locale); }
  finally { busy.value = false; }
}
const otherDevice = computed(() => links.value.find((l) => stateOf(l) === "active" && l.otherDeviceAt && Date.now() - l.otherDeviceAt < 86400000));
const otherText = (l) => ui("{count} tentative(s) depuis un autre appareil que son téléphone, la dernière le {date}. Rien n’a été ouvert. S’il a changé de téléphone, libérez le lien ; sinon, révoquez-le.", { count: l.otherDeviceCount, date: day(l.otherDeviceAt, true) });
async function copy() {
  try { await navigator.clipboard.writeText(created.value); copied.value = true; }
  catch (e) { error.value = operationError(e, i18n.state.locale); }
}
</script>

<template>
  <section class="tech" :aria-label="ui('Accès terrain des techniciens')">
    <header class="tech-head">
      <div>
        <h3>{{ ui("Accès terrain des techniciens") }}</h3>
        <p class="tech-sub">{{ ui("Un lien par technicien ouvre ses interventions sur son téléphone. Ce qu’il envoie attend votre lecture.") }}</p>
      </div>
      <div class="tech-actions">
        <span v-if="active" class="tech-count">{{ ui("{count} lien(s) actif(s)", { count: active }) }}</span>
        <button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :aria-expanded="open" @click="open = !open">
          <span class="material-symbols-outlined" aria-hidden="true">phone_iphone</span>{{ open ? ui("Fermer") : ui("Gérer les accès") }}
        </button>
      </div>
    </header>

    <p v-if="recentRefusal && !open" class="tech-error" role="alert">{{ recentRefusal.technician }} · {{ refusedText(recentRefusal) }}</p>

    <p v-if="otherDevice && !open" class="tech-error" role="alert">{{ otherDevice.technician }} · {{ otherText(otherDevice) }}</p>

    <div v-if="open" class="tech-body">
      <p v-if="loading && !links.length" class="tech-note">{{ ui("Chargement…") }}</p>
      <form class="tech-form" @submit.prevent="create">
        <label><span>{{ ui("Technicien") }}</span>
          <input v-model="form.technician" type="text" maxlength="120" list="tech-names" required />
          <datalist id="tech-names"><option v-for="n in names" :key="n" :value="n" /></datalist>
          <small>{{ ui("Le nom tel qu’il figure sur les interventions qui lui sont attribuées.") }}</small>
        </label>
        <label><span>{{ ui("Responsable qui ouvre l’accès") }}</span><input v-model="form.approvedBy" type="text" maxlength="120" required /></label>
        <label><span>{{ ui("Validité") }}</span>
          <select v-model.number="form.days"><option :value="7">{{ ui("7 jours") }}</option><option :value="30">{{ ui("30 jours") }}</option><option :value="90">{{ ui("90 jours") }}</option></select>
        </label>
        <label class="tech-check tech-wide"><input v-model="form.confirmed" type="checkbox" required /><span>{{ ui("J’ouvre à ce technicien, depuis son téléphone, l’accès à ses interventions et l’envoi de comptes rendus.") }}</span></label>
        <p v-if="error" class="tech-error tech-wide" role="alert">{{ error }}</p>
        <div class="tech-submit tech-wide"><button type="submit" class="bz-btn bz-btn--primary bz-btn--sm" :class="{ 'bz-btn--running': busy }" :disabled="busy || !ready">{{ ui("Créer un lien") }}</button></div>
      </form>

      <div v-if="created" class="tech-new" role="status">
        <strong>{{ ui("Lien créé. Copiez-le maintenant : il ne sera plus affiché.") }}</strong>
        <code>{{ created }}</code>
        <div class="tech-actions">
          <button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" @click="copy">{{ copied ? ui("Lien copié.") : ui("Copier le lien") }}</button>
        </div>
        <small>{{ ui("Le premier téléphone qui utilise ce lien le prend, et il ne s’ouvre plus ailleurs. Transmettez-le par un canal sûr, et révoquez-le au moindre doute.") }}</small>
        <small v-if="!portal?.publicUrl">{{ ui("Sans adresse publique, ce lien ne fonctionne que sur cet ordinateur.") }}</small>
      </div>

      <ul v-if="links.length" class="tech-links">
        <li v-for="l in links" :key="l.id" :class="{ off: stateOf(l) !== 'active' }">
          <div>
            <strong>{{ l.technician }}</strong>
            <small>{{ stateOf(l) === "active" ? ui("Actif") : stateOf(l) === "revoked" ? ui("Révoqué") : ui("Expiré") }} · {{ ui("Ouvert par {name} le {date}, valable jusqu’au {until}", { name: l.createdBy, date: day(l.createdAt), until: day(l.expiresAt) }) }}</small>
            <small>{{ l.accessCount ? ui("{count} consultation(s), la dernière le {date}", { count: l.accessCount, date: day(l.lastAccessAt, true) }) : ui("Jamais consulté") }}</small>
            <small v-if="l.entries">{{ ui("{count} envoi(s) reçu(s), le dernier le {date}", { count: l.entries, date: day(l.lastEntryAt, true) }) }}</small>
            <small v-if="l.pending">{{ ui("{count} envoi(s) en attente de relecture", { count: l.pending }) }}</small>
            <small v-if="l.refusedAt" class="tech-refused">{{ refusedText(l) }}</small>
            <small v-if="stateOf(l) === 'active'">{{ l.boundAt ? ui("Lié à un téléphone depuis le {date} : il ne s’ouvre sur aucun autre.", { date: day(l.boundAt) }) : ui("Pas encore de téléphone : le premier qui l’utilise le prend.") }}</small>
            <small v-if="stateOf(l) === 'active' && l.otherDeviceAt" class="tech-refused">{{ otherText(l) }}</small>
          </div>
          <div class="tech-actions">
            <button v-if="l.entries" type="button" class="bz-btn bz-btn--ghost bz-btn--sm" @click="emit('open-review')">{{ ui("Ouvrir la relecture") }}</button>
            <button v-if="stateOf(l) === 'active' && l.boundAt" type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy" @click="release(l)">{{ ui("Libérer ce lien") }}</button>
            <button v-if="stateOf(l) === 'active'" type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy" @click="revoke(l)">{{ ui("Révoquer") }}</button>
          </div>
        </li>
      </ul>
      <p v-else-if="!loading" class="tech-note">{{ ui("Aucun accès terrain n’est ouvert.") }}</p>
    </div>
  </section>
</template>

<style scoped>
.tech { display: grid; gap: var(--bz-space-3); min-width: 0; padding: var(--bz-space-4) 0; border-top: 1px solid var(--bz-border); }
.tech-head { display: flex; gap: var(--bz-space-3) var(--bz-space-4); flex-wrap: wrap; align-items: center; justify-content: space-between; min-width: 0; }
.tech-head > div:first-child { min-width: 0; flex: 1 1 260px; }
.tech-head h3 { margin: 0; font: var(--bz-weight-strong) var(--bz-type-item-title)/var(--bz-leading-item-title) var(--bz-font-body); }
.tech-sub { margin: var(--bz-space-1) 0 0; color: var(--bz-fg-mid); font-size: var(--bz-type-body); overflow-wrap: anywhere; }
.tech-actions { display: flex; gap: var(--bz-space-2) var(--bz-space-3); flex-wrap: wrap; align-items: center; }
.tech-actions .bz-btn, .tech-submit .bz-btn { width: auto; flex: none; display: inline-flex; align-items: center; gap: var(--bz-space-2); }
.tech-actions .material-symbols-outlined { font-size: var(--bz-type-18); }
.tech-count { font-size: var(--bz-type-body); color: var(--bz-fg-mid); }
.tech-body { display: grid; gap: var(--bz-space-4); padding-top: var(--bz-space-3); border-top: 1px solid var(--bz-border); min-width: 0; }
.tech-form { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--bz-space-3) var(--bz-space-4); min-width: 0; }
.tech-form label { display: grid; gap: var(--bz-space-1); min-width: 0; font-size: var(--bz-type-body); color: var(--bz-fg-mid); align-content: start; }
.tech-form label > span { font-weight: var(--bz-weight-strong); color: var(--bz-fg); }
.tech-form small, .tech-links small, .tech-new small { color: var(--bz-fg-mid); font-size: var(--bz-type-label); overflow-wrap: anywhere; }
.tech-form input[type="text"], .tech-form select { font: inherit; font-size: var(--bz-type-body); color: var(--bz-fg); background: var(--bz-bg); border: 1px solid var(--bz-border); border-radius: var(--bz-r-sm); padding: var(--bz-space-2) var(--bz-space-3); height: calc(var(--bz-space-6) + var(--bz-space-2)); width: 100%; min-width: 0; max-width: 100%; box-sizing: border-box; margin: 0; }
.tech-form :is(input, select):focus-visible { outline: 2px solid var(--bz-border-brand); outline-offset: 2px; }
.tech-form .tech-check { display: flex; gap: var(--bz-space-3); align-items: flex-start; }
.tech-check input { width: 18px; height: 18px; margin-top: 2px; flex: 0 0 auto; }
.tech-form .tech-check > span { font-weight: var(--bz-weight-regular); overflow-wrap: anywhere; }
.tech-wide { grid-column: 1 / -1; }
.tech-submit { display: flex; justify-content: flex-end; }
.tech-error { margin: 0; color: var(--bz-fg); font-size: var(--bz-type-body); border-left: 2px solid var(--bz-accent); padding-left: var(--bz-space-2); overflow-wrap: anywhere; }
.tech-note { margin: 0; color: var(--bz-fg-mid); font-size: var(--bz-type-body); }
.tech-new { display: grid; gap: var(--bz-space-2); padding: var(--bz-space-3) 0 var(--bz-space-3) var(--bz-space-3); border-left: 2px solid var(--bz-accent); min-width: 0; }
.tech-new code { font-size: var(--bz-type-label); color: var(--bz-fg); background: var(--bz-bg); border: 1px solid var(--bz-border); border-radius: var(--bz-r-sm); padding: var(--bz-space-2) var(--bz-space-3); overflow-wrap: anywhere; user-select: all; }
.tech-links { list-style: none; margin: 0; padding: 0; display: grid; border-top: 1px solid var(--bz-border); }
.tech-links li { display: flex; gap: var(--bz-space-3) var(--bz-space-4); flex-wrap: wrap; align-items: center; justify-content: space-between; padding: var(--bz-space-3) 0; border-bottom: 1px solid var(--bz-border); min-width: 0; }
.tech-links li > div:first-child { display: grid; gap: 2px; min-width: 0; flex: 1 1 260px; }
.tech-links strong { overflow-wrap: anywhere; }
.tech-links li.off strong { color: var(--bz-fg-mid); }
.tech-links small.tech-refused { color: var(--bz-fg); border-left: 2px solid var(--bz-accent); padding-left: var(--bz-space-2); }
@media (max-width: 720px) {
  .tech-form { grid-template-columns: minmax(0, 1fr); }
  .tech-actions .bz-btn, .tech-submit .bz-btn { flex: 1 1 100%; justify-content: center; }
}
</style>
