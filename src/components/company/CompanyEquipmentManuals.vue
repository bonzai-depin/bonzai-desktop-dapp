<script setup>
import { ref, computed, watch } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationText, operationError } from "../../i18n/operations.js";
import * as gmaoApi from "../../services/company/gmao.js";
import { readManualFile, storeManualFile } from "../../services/company/manualFiles.js";

/**
 * Technical documents of the equipment: manuals, diagrams and procedures the owner imports. They
 * are read on this device and searched by fixed rules; every passage shown names its document
 * and its page. Nothing is fetched from anywhere, and no answer is written by a model.
 */
const props = defineProps({ companyId: { type: String, required: true } });
const ui = (source, params) => operationText(source, i18n.state.locale, params);
const open = ref(false), busy = ref(false), loading = ref(false), error = ref(""), progress = ref("");
const data = ref({ manuals: [], models: [], brands: [], equipment: [] });
const blank = () => ({ title: "", kind: "manual", brand: "", models: "", addedBy: "", file: null });
const form = ref(blank()), picker = ref(null);
const ask = ref({ question: "", assetId: "", manualId: "" }), found = ref(null), removing = ref("");
const ready = computed(() => !!form.value.file && !!form.value.title.trim() && !!form.value.addedBy.trim());
const kindLabel = (k) => ({ manual: ui("Notice"), diagram: ui("Schéma"), procedure: ui("Procédure") })[k] || k;

async function load() {
  loading.value = true; error.value = "";
  try { data.value = await gmaoApi.manuals(props.companyId); }
  catch (e) { error.value = operationError(e, i18n.state.locale); }
  finally { loading.value = false; }
}
watch(() => props.companyId, () => { found.value = null; form.value = blank(); load(); }, { immediate: true });

function picked(event) {
  const file = event.target.files?.[0] || null;
  form.value.file = file;
  if (file && !form.value.title) form.value.title = file.name.replace(/\.[a-z0-9]+$/i, "").slice(0, 200);
}
async function add() {
  if (busy.value || !ready.value) return;
  busy.value = true; error.value = ""; progress.value = "";
  try {
    const f = form.value;
    const read = await readManualFile(f.file, { onPage: (n, total) => { progress.value = ui("Lecture de la page {page} sur {total}…", { page: n, total }); } });
    const stored = await storeManualFile(props.companyId, f.file);
    await gmaoApi.saveManual(props.companyId, { ...stored, title: f.title.trim(), kind: f.kind, brand: f.brand.trim(), models: f.models, addedBy: f.addedBy.trim(), pageCount: read.pageCount, pages: read.pages });
    form.value = { ...blank(), addedBy: f.addedBy };
    if (picker.value) picker.value.value = "";
    await load();
  } catch (e) { error.value = operationError(e, i18n.state.locale); }
  finally { busy.value = false; progress.value = ""; }
}
async function remove(m) {
  if (busy.value) return;
  busy.value = true; error.value = "";
  try { await gmaoApi.removeManual(props.companyId, m.id, { removedBy: form.value.addedBy.trim() }); removing.value = ""; found.value = null; await load(); }
  catch (e) { error.value = operationError(e, i18n.state.locale); }
  finally { busy.value = false; }
}
async function search() {
  if (busy.value || !ask.value.question.trim()) return;
  busy.value = true; error.value = "";
  try { found.value = await gmaoApi.searchManuals(props.companyId, { question: ask.value.question, ...(ask.value.manualId ? { manualId: ask.value.manualId } : ask.value.assetId ? { assetId: ask.value.assetId } : {}) }); }
  catch (e) { error.value = operationError(e, i18n.state.locale); }
  finally { busy.value = false; }
}
// The model that compares meaning is a download like any other model of the app; nothing starts without the click.
const fetching = ref(null);
async function fetchModel() {
  const need = found.value?.requirement;
  if (!need || fetching.value != null) return;
  fetching.value = 0; error.value = "";
  const off = window.electronAPI.onDownloadProgress?.((_e, d) => { if (d?.filename === need.filename && typeof d.percent === "number") fetching.value = Math.round(d.percent * 100); });
  try {
    const result = await window.electronAPI.downloadModel(need.url, need.filename);
    if (result?.error) throw new Error(result.error);
    await window.electronAPI.db.embeddings.setAdapter();
    fetching.value = null;
    await search();
  } catch (e) { fetching.value = null; error.value = operationError(e, i18n.state.locale); }
  finally { off?.(); }
}
async function download(r) {
  try {
    const bytes = await window.electronAPI.db.blobs.read(r.blobId, r.ext), url = URL.createObjectURL(new Blob([bytes], r.ext === "pdf" ? { type: "application/pdf" } : {}));
    const a = document.createElement("a");
    a.href = url; a.download = r.originalName || `${r.title}.${r.ext}`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  } catch (e) { error.value = operationError(e, i18n.state.locale); }
}
</script>

<template>
  <section class="man" :aria-label="ui('Documentation technique')">
    <header class="man-head">
      <div>
        <h3>{{ ui("Documentation technique") }}</h3>
        <p class="man-sub">{{ ui("Notices, schémas et procédures que vous importez. La recherche cite le document et la page ; rien n’est cherché ailleurs.") }}</p>
      </div>
      <div class="man-actions">
        <span v-if="data.manuals.length" class="man-count">{{ ui("{count} document(s)", { count: data.manuals.length }) }}</span>
        <button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :aria-expanded="open" @click="open = !open">
          <span class="material-symbols-outlined" aria-hidden="true">menu_book</span>{{ open ? ui("Fermer") : ui("Ouvrir la documentation") }}
        </button>
      </div>
    </header>

    <div v-if="open" class="man-body">
      <p v-if="loading && !data.manuals.length" class="man-note">{{ ui("Chargement…") }}</p>
      <p v-if="error" class="man-error" role="alert">{{ error }}</p>

      <form v-if="data.manuals.length" class="man-ask" @submit.prevent="search">
        <label class="man-wide"><span>{{ ui("Votre question") }}</span>
          <input v-model="ask.question" type="text" maxlength="300" :placeholder="ui('Ex. code défaut E4, pression de service, couple de serrage')" />
        </label>
        <label><span>{{ ui("Équipement") }}</span>
          <select v-model="ask.assetId" :disabled="!!ask.manualId"><option value="">{{ ui("Tous les documents") }}</option><option v-for="e in data.equipment" :key="e.id" :value="e.id">{{ e.label }} · {{ e.site }}</option></select>
        </label>
        <label><span>{{ ui("Document") }}</span>
          <select v-model="ask.manualId"><option value="">{{ ui("Tous les documents") }}</option><option v-for="m in data.manuals" :key="m.id" :value="m.id">{{ m.title }}</option></select>
        </label>
        <div class="man-submit man-wide"><button type="submit" class="bz-btn bz-btn--primary bz-btn--sm" :class="{ 'bz-btn--running': busy }" :disabled="busy || !ask.question.trim()">{{ ui("Chercher dans la documentation") }}</button></div>
      </form>

      <div v-if="found" class="man-found" role="status">
        <p v-if="found.reason === 'no_document'" class="man-note">{{ found.scope?.kind === "equipment" ? ui("Aucun document importé ne couvre le modèle {model}.", { model: found.scope.model || "?" }) : ui("Aucun document à interroger.") }}</p>
        <p v-else-if="found.reason === 'no_match'" class="man-note">{{ found.understanding === "meaning" ? ui("Aucun passage de ces documents ne répond à cette question.") : ui("Aucun passage ne contient ces mots. La recherche compare des mots, pas le sens : essayez les termes du document, dans sa langue.") }}</p>
        <ol v-else class="man-results">
          <li v-for="(r, i) in found.results" :key="i">
            <div class="man-cite"><strong>{{ r.title }}</strong><span>{{ ui("page {page} sur {total}", { page: r.page, total: r.pageCount }) }}</span><span v-if="r.by === 'meaning'">{{ ui("trouvé par le sens") }}</span></div>
            <p class="man-excerpt">{{ r.excerpt }}</p>
            <div class="man-actions"><button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" @click="download(r)">{{ ui("Ouvrir le document") }}</button></div>
          </li>
        </ol>
        <p v-if="found.results?.length" class="man-note">{{ ui("Ce sont des extraits du document, reproduits tels quels. Lisez la page citée avant d’agir.") }}</p>
        <p v-if="found.indexing" class="man-note">{{ ui("{count} passage(s) restent à lire sur cet appareil : la recherche par le sens est encore partielle.", { count: found.indexing }) }}</p>
        <div v-if="found.requirement" class="man-need">
          <strong>{{ ui("Téléchargement requis") }}</strong>
          <code>{{ found.requirement.filename }}</code>
          <small>{{ ui("{size} Mo. Avec ce modèle sur cet appareil, la recherche comprend la question quels que soient ses mots et sa langue. Sans lui, elle compare les mots.", { size: Math.round(found.requirement.sizeBytes / 1048576) }) }}</small>
          <div class="man-actions"><button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :class="{ 'bz-btn--running': fetching != null }" :disabled="fetching != null" @click="fetchModel">{{ fetching != null ? ui("Téléchargement… {percent} %", { percent: fetching }) : ui("Télécharger") }}</button></div>
        </div>
      </div>

      <ul v-if="data.manuals.length" class="man-list">
        <li v-for="m in data.manuals" :key="m.id">
          <div>
            <strong>{{ m.title }}</strong>
            <small>{{ kindLabel(m.kind) }}<template v-if="m.brand"> · {{ m.brand }}</template><template v-if="m.models.length"> · {{ m.models.join(", ") }}</template></small>
            <small>{{ ui("{count} page(s)", { count: m.pageCount }) }} · {{ m.models.length ? ui("{count} équipement(s) de ce modèle", { count: m.equipment }) : ui("Aucun modèle indiqué : ce document n’est rattaché à aucun équipement.") }}</small>
            <small v-if="m.unreadPages.length" class="man-warn">{{ ui("{count} page(s) sans texte (numérisées) ne sont pas interrogées.", { count: m.unreadPages.length }) }}</small>
          </div>
          <div class="man-actions">
            <template v-if="removing === m.id">
              <button type="button" class="bz-btn bz-btn--destructive bz-btn--sm" :disabled="busy" @click="remove(m)">{{ ui("Retirer ce document") }}</button>
              <button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" @click="removing = ''">{{ ui("Annuler") }}</button>
            </template>
            <template v-else>
              <button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" @click="download({ ...m })">{{ ui("Ouvrir le document") }}</button>
              <button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy" @click="removing = m.id">{{ ui("Retirer") }}</button>
            </template>
          </div>
        </li>
      </ul>
      <p v-else-if="!loading" class="man-note">{{ ui("Aucun document technique n’est importé.") }}</p>

      <form class="man-form" @submit.prevent="add">
        <h4 class="man-wide">{{ ui("Importer un document") }}</h4>
        <label class="man-wide"><span>{{ ui("Fichier (PDF ou texte)") }}</span><input ref="picker" type="file" accept=".pdf,.txt,.md" @change="picked" /></label>
        <label><span>{{ ui("Titre") }}</span><input v-model="form.title" type="text" maxlength="200" required /></label>
        <label><span>{{ ui("Nature") }}</span>
          <select v-model="form.kind"><option value="manual">{{ ui("Notice") }}</option><option value="diagram">{{ ui("Schéma") }}</option><option value="procedure">{{ ui("Procédure") }}</option></select>
        </label>
        <label><span>{{ ui("Marque") }}</span><input v-model="form.brand" type="text" maxlength="80" list="man-brands" /><datalist id="man-brands"><option v-for="b in data.brands" :key="b" :value="b" /></datalist></label>
        <label class="man-wide"><span>{{ ui("Modèles couverts") }}</span>
          <input v-model="form.models" type="text" maxlength="600" list="man-models" /><datalist id="man-models"><option v-for="m in data.models" :key="m" :value="m" /></datalist>
          <small>{{ ui("Références séparées par des virgules, telles qu’elles figurent sur vos équipements. Une étoile finale couvre une série : RXS* couvre RXS35.") }}</small>
        </label>
        <label><span>{{ ui("Ajouté par") }}</span><input v-model="form.addedBy" type="text" maxlength="120" required /></label>
        <p v-if="progress" class="man-note man-wide" role="status">{{ progress }}</p>
        <div class="man-submit man-wide"><button type="submit" class="bz-btn bz-btn--primary bz-btn--sm" :class="{ 'bz-btn--running': busy }" :disabled="busy || !ready">{{ ui("Importer et indexer") }}</button></div>
      </form>
    </div>
  </section>
</template>

<style scoped>
.man { display: grid; gap: var(--bz-space-3); min-width: 0; padding: var(--bz-space-4) 0; border-top: 1px solid var(--bz-border); }
.man-head { display: flex; gap: var(--bz-space-3) var(--bz-space-4); flex-wrap: wrap; align-items: center; justify-content: space-between; min-width: 0; }
.man-head > div:first-child { min-width: 0; flex: 1 1 260px; }
.man-head h3, .man-form h4 { margin: 0; font: var(--bz-weight-strong) var(--bz-type-item-title)/var(--bz-leading-item-title) var(--bz-font-body); }
.man-sub { margin: var(--bz-space-1) 0 0; color: var(--bz-fg-mid); font-size: var(--bz-type-body); overflow-wrap: anywhere; }
.man-actions { display: flex; gap: var(--bz-space-2) var(--bz-space-3); flex-wrap: wrap; align-items: center; }
.man-actions .bz-btn, .man-submit .bz-btn { width: auto; flex: none; display: inline-flex; align-items: center; gap: var(--bz-space-2); }
.man-actions .material-symbols-outlined { font-size: var(--bz-type-18); }
.man-count { font-size: var(--bz-type-body); color: var(--bz-fg-mid); }
.man-body { display: grid; gap: var(--bz-space-4); padding-top: var(--bz-space-3); border-top: 1px solid var(--bz-border); min-width: 0; }
.man-form, .man-ask { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--bz-space-3) var(--bz-space-4); min-width: 0; }
.man-ask { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.man-form { padding-top: var(--bz-space-4); border-top: 1px solid var(--bz-border); }
:is(.man-form, .man-ask) label { display: grid; gap: var(--bz-space-1); min-width: 0; font-size: var(--bz-type-body); color: var(--bz-fg-mid); align-content: start; }
:is(.man-form, .man-ask) label > span { font-weight: var(--bz-weight-strong); color: var(--bz-fg); }
.man small { color: var(--bz-fg-mid); font-size: var(--bz-type-label); overflow-wrap: anywhere; }
:is(.man-form, .man-ask) :is(input[type="text"], select) { font: inherit; font-size: var(--bz-type-body); color: var(--bz-fg); background: var(--bz-bg); border: 1px solid var(--bz-border); border-radius: var(--bz-r-sm); padding: var(--bz-space-2) var(--bz-space-3); height: calc(var(--bz-space-6) + var(--bz-space-2)); width: 100%; min-width: 0; max-width: 100%; box-sizing: border-box; margin: 0; }
.man-form input[type="file"] { font: inherit; font-size: var(--bz-type-body); color: var(--bz-fg); max-width: 100%; min-width: 0; }
.man :is(input, select):focus-visible { outline: 2px solid var(--bz-border-brand); outline-offset: 2px; }
.man-wide { grid-column: 1 / -1; }
.man-submit { display: flex; justify-content: flex-end; }
.man-error { margin: 0; color: var(--bz-fg); font-size: var(--bz-type-body); border-left: 2px solid var(--bz-accent); padding-left: var(--bz-space-2); overflow-wrap: anywhere; }
.man-note { margin: 0; color: var(--bz-fg-mid); font-size: var(--bz-type-body); overflow-wrap: anywhere; }
.man-warn { color: var(--bz-fg) !important; }
.man-found { display: grid; gap: var(--bz-space-3); min-width: 0; }
.man-results, .man-list { list-style: none; margin: 0; padding: 0; display: grid; border-top: 1px solid var(--bz-border); }
.man-results li { display: grid; gap: var(--bz-space-2); padding: var(--bz-space-3) 0 var(--bz-space-3) var(--bz-space-3); border-left: 2px solid var(--bz-accent); min-width: 0; }
.man-cite { display: flex; gap: var(--bz-space-1) var(--bz-space-3); flex-wrap: wrap; align-items: baseline; }
.man-cite span { font-size: var(--bz-type-body); color: var(--bz-fg-mid); }
.man-excerpt { margin: 0; font-size: var(--bz-type-body); color: var(--bz-fg); white-space: pre-line; overflow-wrap: anywhere; }
.man-list li { display: flex; gap: var(--bz-space-3) var(--bz-space-4); flex-wrap: wrap; align-items: center; justify-content: space-between; padding: var(--bz-space-3) 0; border-bottom: 1px solid var(--bz-border); min-width: 0; }
.man-list li > div:first-child { display: grid; gap: 2px; min-width: 0; flex: 1 1 260px; }
.man strong { overflow-wrap: anywhere; }
@media (max-width: 720px) {
  .man-form, .man-ask { grid-template-columns: minmax(0, 1fr); }
  .man-actions .bz-btn, .man-submit .bz-btn { flex: 1 1 100%; justify-content: center; }
}
.man-need { display: grid; gap: var(--bz-space-1); padding: var(--bz-space-3) 0; border-bottom: 1px solid var(--bz-border); min-width: 0; overflow-wrap: anywhere; }
.man-need small { color: var(--bz-fg-mid); }
</style>
