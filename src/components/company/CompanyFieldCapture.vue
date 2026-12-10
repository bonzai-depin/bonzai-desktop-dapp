<script setup>
import { ref, computed, watch, onBeforeUnmount } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationText, operationError } from "../../i18n/operations.js";
import { importIntakeFile } from "../../services/company/intakeFiles.js";
import { getAuthHeaders } from "../../services/auth.service.js";
import DownloadRequirement from "../DownloadRequirement.vue";
import { downloadNeed } from "../../utils/downloadPresentation.js";

/**
 * Capture from the field. A photo of a nameplate or a technician's typed note is filed in the
 * ordinary intake queue with the place its author chose; the team reads it and one proposal waits
 * in the review. Nothing is written to the register from here.
 */
const props = defineProps({
  companyId: { type: String, required: true },
  sites: { type: Array, default: () => [] },
  orders: { type: Array, default: () => [] },
  assets: { type: Array, default: () => [] },
  teamPaused: { type: Boolean, default: false },
});
const emit = defineEmits(["open-review", "changed"]);
const ui = (source, params) => operationText(source, i18n.state.locale, params);
const mode = ref(""), busy = ref(false), error = ref(""), received = ref("");
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const plate = ref({ siteId: "", equipmentType: "", file: null });
const note = ref({ workOrderId: "", day: today(), technician: "", text: "" });
const kinds = computed(() => [...new Set(props.assets.map((a) => String(a.equipmentType || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)).slice(0, 60));
const technicians = computed(() => [...new Set(props.orders.map((o) => String(o.technician || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)));
const siteName = (id) => props.sites.find((s) => s.id === id)?.name || "";
const openOrders = computed(() => props.orders.filter((o) => !["cancelled"].includes(o.status)).slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 200));
const plateReady = computed(() => !!plate.value.siteId && !!plate.value.equipmentType.trim() && !!plate.value.file);
const noteReady = computed(() => !!note.value.workOrderId && /^\d{4}-\d{2}-\d{2}$/.test(note.value.day) && note.value.text.trim().length >= 8);

// Reading a photo uses the local vision model. When it is not on this device it is a download, listed as such.
// `plan` is the service's answer, or its refusal of a download that does not fit: what the card says it takes.
const vision = ref({ state: "unknown", items: [], active: false, error: "", plan: null });
const visionNeed = computed(() => downloadNeed(vision.value.plan));
const api = () => window.electronAPI?.env?.API_BASE || "http://127.0.0.1:65000";
let poll = null;
async function checkVision() {
  try {
    if ((await window.electronAPI?.openRouter?.status?.())?.active) { vision.value = { state: "ready", items: [], active: false, error: "" }; return; }
    const res = await fetch(`${api()}/pipelines/plan`, { method: "POST", headers: { "Content-Type": "application/json", ...getAuthHeaders() }, body: JSON.stringify({ pipeline: "vision" }), signal: AbortSignal.timeout(10000) });
    const data = await res.json();
    if (data.ok === true) { vision.value = { state: "ready", items: [], active: false, error: "" }; stopPoll(); return; }
    const items = [...(data.required_files || []), ...(data.repos || [])].filter((x) => !x.ok).map((x) => ({ name: x.name || x.repo_id || x.repo || "" })).filter((x) => x.name);
    vision.value = { ...vision.value, state: "missing", items: items.length ? items : [{ category: "vision" }], error: "", plan: data };
  } catch {
    // The local media service is not answering: the photo can still be queued and is read once it is.
    vision.value = { state: "unknown", items: [], active: false, error: "" };
  }
}
const stopPoll = () => { if (poll) clearInterval(poll); poll = null; };
async function downloadVision() {
  vision.value = { ...vision.value, active: true, error: "" };
  try {
    const res = await fetch(`${api()}/pipelines/prefetch`, { method: "POST", headers: { "Content-Type": "application/json", ...getAuthHeaders() }, body: JSON.stringify({ pipeline: "vision" }) });
    // It does not fit: the card says how much it takes and how much is free, and nothing starts.
    if (res.status === 507) { vision.value = { ...vision.value, active: false, plan: await res.json().catch(() => ({})) }; return; }
    if (!res.ok && res.status !== 202) throw new Error("Download could not start.");
    stopPoll();
    poll = setInterval(checkVision, 5000);
  } catch (e) {
    vision.value = { ...vision.value, active: false, error: operationError(e, i18n.state.locale) };
  }
}
onBeforeUnmount(stopPoll);
watch(mode, (m) => { error.value = ""; if (m === "nameplate") checkVision(); else stopPoll(); });

function open(kind) { mode.value = mode.value === kind ? "" : kind; received.value = ""; }
function pick(event) {
  const file = event.target.files?.[0] || null;
  error.value = file && !/^image\/(png|jpeg)$/.test(file.type) ? ui("Choisissez une photo JPEG ou PNG.") : "";
  plate.value.file = error.value ? null : file;
}
async function send(kind) {
  if (busy.value) return;
  busy.value = true; error.value = "";
  try {
    let result;
    if (kind === "nameplate") {
      const p = plate.value;
      result = await importIntakeFile(props.companyId, p.file, { capture: { kind, siteId: p.siteId, site: siteName(p.siteId), equipmentType: p.equipmentType.trim() } });
      plate.value = { siteId: p.siteId, equipmentType: "", file: null };
    } else {
      const n = note.value, order = props.orders.find((o) => o.id === n.workOrderId);
      // The note is kept as its own text file: it is the original a filed visit points back to.
      const file = new File([n.text.trim()], `note-${n.day}.txt`, { type: "text/plain" });
      result = await importIntakeFile(props.companyId, file, { capture: { kind, siteId: order.siteId, site: siteName(order.siteId), workOrderId: order.id, day: n.day, technician: n.technician.trim(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "" } });
      note.value = { workOrderId: "", day: today(), technician: n.technician, text: "" };
    }
    received.value = result?.duplicate ? "duplicate" : kind;
    mode.value = "";
    emit("changed");
  } catch (e) {
    error.value = operationError(e, i18n.state.locale);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="capture" :aria-label="ui('Depuis le terrain')">
    <header class="capture-head">
      <div>
        <h3>{{ ui("Depuis le terrain") }}</h3>
        <p class="capture-sub">{{ ui("Une photo de plaque ou une note de technicien devient une proposition à relire.") }}</p>
      </div>
      <div class="capture-actions">
        <button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :aria-expanded="mode === 'nameplate'" @click="open('nameplate')"><span class="material-symbols-outlined" aria-hidden="true">photo_camera</span>{{ ui("Photo de plaque") }}</button>
        <button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :aria-expanded="mode === 'note'" @click="open('note')"><span class="material-symbols-outlined" aria-hidden="true">edit_note</span>{{ ui("Note de technicien") }}</button>
      </div>
    </header>

    <p v-if="received" class="capture-received" role="status">
      <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
      <span>{{ received === "duplicate" ? ui("Cette capture est déjà enregistrée.") : teamPaused ? ui("Reçu. L’équipe est en pause : la capture sera lue à sa reprise.") : ui("Reçu. L’équipe la lit, puis la proposition attend votre lecture.") }}</span>
      <button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" @click="emit('open-review')">{{ ui("Ouvrir les éléments à vérifier") }}</button>
    </p>

    <form v-if="mode === 'nameplate'" class="capture-form" @submit.prevent="send('nameplate')">
      <p v-if="!sites.length" class="capture-empty">{{ ui("Ajoutez un site avant d’y rattacher un équipement.") }}</p>
      <template v-else>
        <DownloadRequirement v-if="vision.state === 'missing'" category="vision" :items="vision.items" :active="vision.active" :need-bytes="visionNeed.needBytes" :need-known="visionNeed.needKnown" :free-bytes="visionNeed.freeBytes" :error="vision.error" @download="downloadVision" />
        <label><span>{{ ui("Site") }}</span>
          <select v-model="plate.siteId" required><option value="" disabled>{{ ui("Choisir un site") }}</option><option v-for="s in sites" :key="s.id" :value="s.id">{{ s.name }}</option></select>
        </label>
        <label><span>{{ ui("Type d’équipement") }}</span>
          <input v-model="plate.equipmentType" type="text" maxlength="120" list="capture-kinds" required :placeholder="ui('Par exemple : groupe froid')" />
          <datalist id="capture-kinds"><option v-for="k in kinds" :key="k" :value="k" /></datalist>
        </label>
        <label class="capture-wide"><span>{{ ui("Photo de la plaque") }}</span>
          <input type="file" accept="image/jpeg,image/png" capture="environment" @change="pick" />
          <small>{{ ui("La photo est conservée comme preuve de la proposition. Le site et le type sont ceux que vous indiquez ici.") }}</small>
        </label>
        <p v-if="error" class="capture-error" role="alert">{{ error }}</p>
        <div class="capture-submit"><button type="submit" class="bz-btn bz-btn--primary bz-btn--sm" :class="{ 'bz-btn--running': busy }" :disabled="busy || !plateReady || vision.state === 'missing'">{{ ui("Proposer l’équipement") }}</button></div>
      </template>
    </form>

    <form v-if="mode === 'note'" class="capture-form" @submit.prevent="send('note')">
      <p v-if="!openOrders.length" class="capture-empty">{{ ui("Aucune intervention à laquelle rattacher une note.") }}</p>
      <template v-else>
        <label class="capture-wide"><span>{{ ui("Intervention") }}</span>
          <select v-model="note.workOrderId" required><option value="" disabled>{{ ui("Choisir une intervention") }}</option><option v-for="o in openOrders" :key="o.id" :value="o.id">{{ [siteName(o.siteId), o.title].filter(Boolean).join(" · ") }}</option></select>
        </label>
        <label><span>{{ ui("Jour de la visite") }}</span><input v-model="note.day" type="date" required /></label>
        <label><span>{{ ui("Technicien") }}</span>
          <input v-model="note.technician" type="text" maxlength="120" list="capture-technicians" />
          <datalist id="capture-technicians"><option v-for="t in technicians" :key="t" :value="t" /></datalist>
        </label>
        <label class="capture-wide"><span>{{ ui("Note") }}</span>
          <textarea v-model="note.text" rows="4" maxlength="6000" required :placeholder="ui('Par exemple : sur place 9h-11h30, rechargé 2 kg de R32, remplacé 1 filtre.')"></textarea>
          <small>{{ ui("La note est conservée telle quelle. Les horaires et les masses de fluide sont lus par des règles fixes ; rien n’est classé avant votre lecture. La dictée vocale n’est pas disponible : aucun modèle de transcription n’est installé sur l’appareil.") }}</small>
        </label>
        <p v-if="error" class="capture-error" role="alert">{{ error }}</p>
        <div class="capture-submit"><button type="submit" class="bz-btn bz-btn--primary bz-btn--sm" :class="{ 'bz-btn--running': busy }" :disabled="busy || !noteReady">{{ ui("Proposer le compte rendu") }}</button></div>
      </template>
    </form>
  </section>
</template>

<style scoped>
.capture { display: grid; gap: var(--bz-space-3); min-width: 0; padding: var(--bz-space-4) 0; border-top: 1px solid var(--bz-border); }
.capture-head { display: flex; gap: var(--bz-space-3) var(--bz-space-4); flex-wrap: wrap; align-items: center; justify-content: space-between; min-width: 0; }
.capture-head > div:first-child { min-width: 0; flex: 1 1 260px; }
.capture-head h3 { margin: 0; font: var(--bz-weight-strong) var(--bz-type-item-title)/var(--bz-leading-item-title) var(--bz-font-body); }
.capture-sub { margin: var(--bz-space-1) 0 0; color: var(--bz-fg-mid); font-size: var(--bz-type-body); overflow-wrap: anywhere; }
.capture-actions { display: flex; gap: var(--bz-space-2); flex-wrap: wrap; }
.capture-actions .bz-btn, .capture-submit .bz-btn, .capture-received .bz-btn { width: auto; flex: none; display: inline-flex; align-items: center; gap: var(--bz-space-2); }
.capture-actions .material-symbols-outlined { font-size: var(--bz-type-18); }
.capture-received { display: flex; gap: var(--bz-space-2) var(--bz-space-3); flex-wrap: wrap; align-items: center; margin: 0; font-size: var(--bz-type-body); color: var(--bz-fg); }
.capture-received .material-symbols-outlined { font-size: var(--bz-type-18); color: var(--bz-fg-mid); }
.capture-received > span:nth-child(2) { flex: 1 1 240px; min-width: 0; overflow-wrap: anywhere; }
.capture-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--bz-space-3) var(--bz-space-4); padding-top: var(--bz-space-3); border-top: 1px solid var(--bz-border); min-width: 0; }
.capture-form label { display: grid; gap: var(--bz-space-1); min-width: 0; font-size: var(--bz-type-body); color: var(--bz-fg-mid); }
.capture-form label > span { font-weight: var(--bz-weight-strong); color: var(--bz-fg); }
.capture-form small { color: var(--bz-fg-mid); font-size: var(--bz-type-label); overflow-wrap: anywhere; }
.capture-form input[type="text"], .capture-form input[type="date"], .capture-form select, .capture-form textarea { font: inherit; font-size: var(--bz-type-body); color: var(--bz-fg); background: var(--bz-bg); border: 1px solid var(--bz-border); border-radius: var(--bz-r-sm); padding: var(--bz-space-2) var(--bz-space-3); min-height: calc(var(--bz-space-6) + var(--bz-space-2)); width: 100%; box-sizing: border-box; }
.capture-form textarea { resize: vertical; min-height: calc(var(--bz-space-8) + var(--bz-space-6)); }
.capture-form input[type="file"] { font: inherit; font-size: var(--bz-type-body); color: var(--bz-fg); max-width: 100%; }
.capture-form input[type="file"]::file-selector-button { font: inherit; font-size: var(--bz-type-body); color: var(--bz-fg); background: var(--bz-bg); border: 1px solid var(--bz-border); border-radius: var(--bz-r-sm); padding: var(--bz-space-1) var(--bz-space-3); margin-right: var(--bz-space-3); cursor: pointer; }
.capture-form :is(input, select, textarea):focus-visible { outline: 2px solid var(--bz-border-brand); outline-offset: 2px; }
.capture-wide, .capture-submit, .capture-error, .capture-empty, .capture-form :deep(.bz-download-requirement) { grid-column: 1 / -1; }
.capture-error { margin: 0; color: var(--bz-fg); font-size: var(--bz-type-body); border-left: 2px solid var(--bz-accent); padding-left: var(--bz-space-2); overflow-wrap: anywhere; }
.capture-empty { margin: 0; color: var(--bz-fg-mid); font-size: var(--bz-type-body); }
.capture-submit { display: flex; justify-content: flex-end; }
@media (max-width: 640px) {
  .capture-form { grid-template-columns: minmax(0, 1fr); }
  .capture-actions .bz-btn, .capture-submit .bz-btn { flex: 1 1 100%; justify-content: center; }
}
</style>
