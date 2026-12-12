<script setup>
import "./company-design.css";
import MaintenanceArchiveReview from './MaintenanceArchiveReview.vue';
import { ref, computed, onMounted, onUnmounted, onBeforeUnmount, watch, nextTick } from "vue";
import { recordingType } from "../../shared/callRecording.js";
import {useCompanyDraft} from "../../services/company/viewDrafts.js";
import { i18n } from "../../i18n/index.js";
import { operationText, operationError } from "../../i18n/operations.js";
import { statusLabels as workStatusLabels } from "../../services/company/gmaoPresentation.js";
import { intakeLabel, INTAKE_FIELDS, DETERMINISTIC_FIELDS } from "../../shared/companyIntake.js";
import {
  importIntakeFile,
  extractIntakeFile,
  chunkText,
} from "../../services/company/intakeFiles.js";
import { sheetSummary } from "../../shared/intakeTables.js";
import * as connectors from "../../services/company/connectors.js";
import CompanyProviderConnect from './CompanyProviderConnect.vue';
import CompanyRegisterLayout from "./CompanyRegisterLayout.vue";
const props = defineProps({ companyId: { type: String, required: true }, openSourceId: { type: String, default: "" } });
defineEmits(["open-tools"]);
const api = () => window.electronAPI?.db?.companyIntake;
const t = (en, fr) =>
  i18n.state.locale === "fr" ? fr : operationText(en, i18n.state.locale);
const state = ref({ sources: [], mailboxes: [], counts: [] }),
  source = ref(null),
  busy = ref(false),
  error = ref(""),
  notice = ref(""),
  pasted = ref(""),
  mail = ref(false),
  available = ref([]),
  drafts = ref({}),
  query = ref(""),
  savedRecord = ref(null),
  offset = ref(0);
useCompanyDraft(()=>props.companyId+':intake',{pasted,drafts});
const partsRequests=ref([]);
const connectingMailbox = ref(null);
const importMode=ref('current'),importingBatch=ref(false);
async function nativeBatch(folder=false){importingBatch.value=true;try{await perform(async()=>{const batch=await api().importBatch(props.companyId,{folder,mode:importMode.value});if(batch)notice.value=t('Batch saved locally. Review its files below.','Lot enregistré localement. Vérifiez les fichiers ci-dessous.');});}finally{importingBatch.value=false;}}
async function loadMailboxes() {
  available.value = (await connectors.list(props.companyId)).filter(c => ['gmail', 'outlook_mail'].includes(c.kind));
}
async function connectMailbox(kind) {
  await perform(async () => {
    await loadMailboxes();
    const existing = available.value.find(c => c.kind === kind);
    connectingMailbox.value = existing || await connectors.create(props.companyId, { kind, authType: 'oauth2', label: kind === 'gmail' ? 'Gmail' : 'Outlook Mail' });
    if (!connectingMailbox.value) throw new Error(t('Connection could not be created. Try again.', 'Impossible de créer la connexion. Réessayez.'));
  });
}
async function mailboxConnected() {
  connectingMailbox.value = null;
  await perform(loadMailboxes);
}
const visible = computed(() => state.value.sources);
const statusLabel = (s) =>
  ({
    queued: t("Queued", "En attente"),
    processing: t("Analyzing", "Analyse en cours"),
    review: t("Needs your attention", "À vérifier"),
    completed: t("Processed", "Traité"),
    applied: t("Saved", "Enregistré"),
    dismissed: t("Dismissed", "Ignoré"),
  })[s] || s;
const label = (k) =>
  ({
    stage: t("Stage", "Étape"),
    workOrderNumber: t("Work order", "Intervention"),
    clientOiNumber: t("Client work-order reference", "Référence OI client"),
    assigneeHuman: t("Technician", "Technicien"),
    name: t("Name", "Nom"),
    email: "Email",
    phone: t("Phone", "Téléphone"),
    address: t("Address", "Adresse"),
    contactName: t("Contact", "Contact"),
    client: t("Client", "Client"),
    site: t("Site", "Site"),
    trigram: t("Site code", "Code du site"),
    title: t("Subject", "Objet"),
    reference: t("Reference", "Référence"),
    description: t("Description", "Description"),
    status: t("Status from source", "État dans la source"),
    scheduledAt: t("Scheduled for", "Date prévue"),
    durationMinutes: t("Duration (minutes)", "Durée (minutes)"),
    technician: t("Technician", "Technicien"),
    priority: t("Priority", "Priorité"),
    type: t("Type", "Type"),
    supplier: t("Supplier", "Fournisseur"),
    workOrderReference: t("Work-order reference", "Référence intervention"),
    requestId: t(
      "Linked parts request",
      "Demande de pièces associée",
    ),
    lines: t("Line items", "Lignes"),
    shippingCents: t("Freight (EUR)", "Transport (€)"),
    vatRate: t("VAT (%)", "TVA (%)"),
    leadDays: t("Delivery lead time (days)", "Délai de livraison (jours)"),
    totalCents: t("Total (EUR)", "Total (€)"),
    dueAt: t("Due date", "Échéance"),
    beneficiary: t("Beneficiary", "Bénéficiaire"),
    territory: t("Territory", "Territoire"),
    scheme: t("Programme", "Dispositif"),
    applicationReference: t("Application reference", "Référence dossier"),
    dueDate: t("Deadline", "Date limite"),
    nextAction: t("Next action", "Prochaine action"),
    customer: t("Customer", "Client"),
    scope: t("Request", "Demande"),
    nextAt: t("Next follow-up", "Prochain suivi"),
    role: t("Team role", "Rôle dans l’équipe"),
    equipmentType: t("Equipment type", "Type d’équipement"),
    brand: t("Brand", "Marque"),
    modelReference: t("Model", "Modèle"),
    serialNumber: t("Serial number", "Numéro de série"),
    assetCode: t("Equipment code", "Code équipement"),
    sku: t("Part reference", "Référence pièce"),
    quantity: t("Quantity", "Quantité"),
    unitPriceCents: t("Unit price (EUR)", "Prix unitaire (€)"),
    label: t("Description", "Désignation"),
  })[k] || k;
const numeric = (k) =>
  [
    "durationMinutes",
    "shippingCents",
    "vatRate",
    "leadDays",
    "totalCents",
    "quantity",
    "unitPriceCents",
  ].includes(k);
const recordStatus = (value) => ({
  qualification: t('Eligibility review', 'Vérification de l’éligibilité'),
  open: t('Open', 'Ouvert'),
  in_progress: t('In progress', 'En cours'),
  todo: t('To do', 'À faire'),
  enquiry: t('Enquiry', 'Demande reçue'),
  quoted: t('Quote recorded', 'Offre enregistrée'),
}[value] || (workStatusLabels[value]
  ? operationText(workStatusLabels[value], i18n.state.locale)
  : String(value).replace(/_/g, ' ')));
async function load() {
  if (!api())
    throw new Error(
      t(
        "Restart BonzAI to enable incoming files and email.",
        "Redémarrez BonzAI pour activer les imports et les emails.",
      ),
    );
  state.value = await api().snapshot(props.companyId, {
    offset: offset.value,
    query: query.value,
  });
  if (source.value)
    source.value = await api().readSource(props.companyId, {
      id: source.value.id,
    });
}
async function perform(fn) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    await fn();
    await load();
  } catch (e) {
    error.value = operationError(e, i18n.state.locale);
  } finally {
    busy.value = false;
  }
}
// Asked to open on one source (a report to read): it is selected as soon as it can be.
watch(() => props.openSourceId, (id) => { if (id && source.value?.id !== id) select({ id }); });
// The photos a technician sent with a report, shown beside the report they belong to.
const fieldPhotos = ref({ sourceId: "", photos: [], large: -1 });
// What the office did to a report's work order before the report arrived, as the receiving device noted it.
const lateReport = computed(() => {
  const late = source.value?.metadata?.capture?.kind === "field_report" ? source.value.metadata.capture.late : null;
  return !late ? "" : late.reason === "closed" ? i18n.t("companyScreen.reportLateClosed")
    : late.to ? i18n.t("companyScreen.reportLateReassigned", { name: late.to }) : i18n.t("companyScreen.reportLateUnassigned");
});
watch(
  () => [source.value?.id || "", source.value?.metadata?.capture?.kind === "field_report" ? source.value.metadata.capture.photos?.length || 0 : 0],
  async ([id, count]) => {
    if (!id || !count) { fieldPhotos.value = { sourceId: id, photos: [], large: -1 }; return; }
    if (fieldPhotos.value.sourceId === id && fieldPhotos.value.photos.length === count) return;
    fieldPhotos.value = { sourceId: id, photos: [], large: -1 };
    try {
      const photos = await window.electronAPI.db.gmao.fieldPhotos(props.companyId, { id });
      if (source.value?.id === id) fieldPhotos.value = { sourceId: id, photos, large: -1 };
    } catch { /* the report stays reviewable from its text */ }
  },
);
async function select(row) {
  await perform(async () => {
    source.value = await api().readSource(props.companyId, { id: row.id });
    savedRecord.value = null;
  });
}
// What a tab of a workbook can be. "auto" keeps what the reader recognised.
const sheetRoleLabel = (role) =>
  ({
    auto: t("Automatic", "Automatique"),
    corrective: t("Corrective register", "Suivi correctif"),
    preventive: t("Preventive campaign", "Campagne préventive"),
    slip: t("Intervention slip", "Bon d’intervention"),
    equipment: t("Equipment sheet", "Fiche équipement"),
    inventory: t("Equipment inventory", "Inventaire des équipements"),
    checklist: t("Maintenance checklist", "Gamme de maintenance"),
    ignore: t("Do not import", "Ne pas importer"),
  })[role] || role;
const SHEET_CHOICES = ["auto", "corrective", "preventive", "slip", "equipment", "inventory", "checklist", "ignore"];
const detectedLabel = (sheet) => (sheet.detected ? sheetRoleLabel(sheet.detected) : t("not recognised", "non reconnu"));
const pendingImport = ref(null);
async function importFiles(event) {
  const files = [...event.target.files];
  event.target.value = "";
  // A workbook with several tabs, or a tab the reader does not recognise, is shown first so each
  // tab can be given its meaning. Nothing is saved until the import is confirmed.
  const books = [];
  for (const file of files) {
    if (!/\.(xlsx|xlsm|xls)$/i.test(file.name)) continue;
    try {
      const sheets = sheetSummary(await extractIntakeFile(file, { team: props.companyId }));
      if (sheets.length > 1 || sheets.some((x) => !x.detected)) books.push({ file, sheets: sheets.map((x) => ({ ...x, role: "auto" })) });
    } catch { /* an unreadable workbook is imported as before and reported by the analysis */ }
  }
  if (books.length) pendingImport.value = { files, books };
  else await saveFiles(files);
}
async function confirmImport() {
  const { files, books } = pendingImport.value;
  pendingImport.value = null;
  await saveFiles(files, new Map(books.map((b) => [b.file, Object.fromEntries(b.sheets.map((x) => [x.name, x.role]))])));
}
async function saveFiles(files, roles = new Map()) {
  await perform(async () => {
    let duplicates = 0, read = 0; const failures=[];const batchId=crypto.randomUUID();
    for (const f of files) {
      try { const s = await importIntakeFile(props.companyId, f,{mode:importMode.value,batchId,relativePath:f.webkitRelativePath||f.name,sheets:roles.get(f)}); duplicates += Number(!!s.duplicate);read += Number(!s.duplicate && s.chunkCount > 0 && s.cursor >= s.chunkCount);source.value = s; }
      catch(e){failures.push(f.name+': '+e.message);}
    }
    if(failures.length) error.value=failures.join('\n');
    notice.value = t(
      `${files.length} file(s) saved locally; ${duplicates} already imported; ${read} read at once. Other documents are analysed by the team while it runs.`,
      `${files.length} fichier(s) enregistré(s) ; ${duplicates} déjà importé(s) ; ${read} lu(s) immédiatement. Les autres documents sont analysés par l’équipe lorsqu’elle est en marche.`,
    );
  });
}
const sheetDraft = ref({});
watch(() => source.value?.id, () => { sheetDraft.value = {}; removal.value = null; });
// A voicemail: played from the saved file, then written down by whoever listened.
const heard = ref({ by: "", text: "" }), recordingUrl = ref(""), unplayable = ref(false);
const recording = computed(() => source.value?.metadata?.recording || null);
const dropRecording = () => { if (recordingUrl.value) URL.revokeObjectURL(recordingUrl.value); recordingUrl.value = ""; unplayable.value = false; };
watch(() => source.value?.id, () => { dropRecording(); heard.value = { by: heard.value.by, text: "" }; });
onBeforeUnmount(dropRecording);
async function listen() {
  await perform(async () => {
    const bytes = await window.electronAPI.db.blobs.read(source.value.blobId, source.value.ext);
    dropRecording();
    recordingUrl.value = URL.createObjectURL(new Blob([bytes], { type: recordingType(source.value.ext) }));
  });
}
const hear = (nothing) => perform(async () => {
  source.value = await api().hearRecording(props.companyId, { id: source.value.id, heardBy: heard.value.by, ...(nothing ? { nothing: true } : { text: heard.value.text }) });
});
const heardOn = (ms) => new Intl.DateTimeFormat(i18n.state.locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(ms));
const canReread = computed(() => !!source.value?.sheets?.length && !source.value.actions?.some((a) => a.status === "applied"));
async function reread() {
  await perform(async () => {
    source.value = await api().rereadTables(props.companyId, { id: source.value.id, sheets: { ...sheetDraft.value } });
    sheetDraft.value = {};
  });
}
// A layout the owner just mapped applies at once: the file is read again with it.
async function layoutSaved() {
  await perform(async () => {
    source.value = await api().rereadTables(props.companyId, { id: source.value.id, sheets: {} });
    notice.value = t("Layout remembered. The file was read again with it.", "Mise en page retenue. Le fichier a été relu avec elle.");
  });
}
// Deleting is two steps: the count of what would go is shown before anything is removed.
const removal = ref(null);
async function askRemoval() {
  await perform(async () => {
    removal.value = { preview: await api().removalPreview(props.companyId, { id: source.value.id }), records: false };
  });
}
async function removeImport() {
  await perform(async () => {
    const done = await api().removeSource(props.companyId, { id: source.value.id, records: removal.value.records, confirmed: true });
    const d = done.deleted, k = done.keptRecords;
    notice.value = done.records
      ? t(
          `Import deleted with ${d.workOrders} work order(s), ${d.tasks} task(s), ${d.equipment} equipment item(s), ${d.sites} site(s). Kept because still in use: ${k.workOrders + k.tasks + k.equipment + k.sites + k.clients}.`,
          `Import supprimé avec ${d.workOrders} intervention(s), ${d.tasks} tâche(s), ${d.equipment} équipement(s), ${d.sites} site(s). Conservés car encore utilisés : ${k.workOrders + k.tasks + k.equipment + k.sites + k.clients}.`,
        )
      : operationText("Import supprimé. Les dossiers créés sont conservés, avec leur état.", i18n.state.locale);
    removal.value = null;
    source.value = null;
  });
}
async function importText() {
  await perform(async () => {
    source.value = await api().ingest(props.companyId, {
      name: pasted.value.split("\n")[0].slice(0, 100),
      chunks: chunkText(pasted.value),
    });
    pasted.value = "";
  });
}
// Proposals nobody objected to (finished work, reference sheets) can be decided together.
const pendingClean = computed(() =>
  (source.value?.actions || []).filter((a) => a.status === "review" && !a.error),
);
const retryable = computed(() =>
  (source.value?.actions || []).filter(
    (a) =>
      a.status === "review" && a.error && !a.data.reason && a.data.confidence >= 0.9 &&
      !["maintenance_document", "inventory_import", "plan_import"].includes(a.data.type),
  ),
);
const batchArmed = ref(false);
async function confirmBatch() {
  if (!batchArmed.value) {
    batchArmed.value = true;
    return;
  }
  batchArmed.value = false;
  await perform(async () => {
    source.value = await api().reviewBatch(props.companyId, {
      sourceId: source.value.id,
      decision: "apply",
      confirmed: true,
    });
  });
}
async function retryHeld() {
  await perform(async () => {
    source.value = await api().reapply(props.companyId, { sourceId: source.value.id });
  });
}
const editable = (type) =>
  (INTAKE_FIELDS[type] || []).filter(
    (k) => !DETERMINISTIC_FIELDS.includes(k) && !(type === "work_order" && k === "references"),
  );
async function edit(a) {
  if(INTAKE_FIELDS[a.data.type]?.includes('requestId')) {
    try { partsRequests.value=(await window.electronAPI.db.purchasing.snapshot(props.companyId)).requests; }
    catch(e) { error.value=operationError(e,i18n.state.locale);return; }
  }
  drafts.value[a.id] = JSON.parse(JSON.stringify(a.data.data));
}
async function review(a, decision) {
  await perform(async () => {
    const data = drafts.value[a.id] || a.data.data;
    for (const k of Object.keys(data)) if (data[k] === "") delete data[k];
    source.value = await api().review(props.companyId, {
      actionId: a.id,
      revision: a.revision,
      decision,
      confirmed: true,
      data,
    });
    delete drafts.value[a.id];
  });
}
// Review 30, item 7: a row a source proposes is the owner's own imported row, so setting it aside needs no card. It
// stays in this source's history, marked as theirs, and is brought back from there; main keeps both in the trail.
// The focus goes on to the next row to review (or to the row's own way back), never to the page.
const rowControl = (id, selector) => document.querySelector(`[data-intake-action="${id}"] ${selector}`);
async function dismiss(a) {
  const before = source.value.actions.map((x) => x.id), at = before.indexOf(a.id);
  await review(a, "dismiss");
  if (error.value) return;
  await nextTick();
  const rows = source.value?.actions || [];
  const next = [...rows.slice(at + 1), ...rows.slice(0, Math.max(at, 0))].find((x) => x.status === "review" && x.id !== a.id);
  (next ? rowControl(next.id, ".intake-buttons button") : rowControl(a.id, "[data-restore]"))?.focus();
}
async function restore(a) {
  await perform(async () => {
    source.value = await api().restoreDismissed(props.companyId, { actionId: a.id, revision: a.revision });
  });
  if (error.value) return;
  await nextTick();
  rowControl(a.id, ".intake-buttons button")?.focus();
}
async function mailbox(conn) {
  await perform(async () => {
    const old = state.value.mailboxes.find((m) => m.connectorId === conn.id);
    await api().saveMailbox(props.companyId, {
      connectorId: conn.id,
      enabled: !old?.enabled,
      filter: conn.intakeFilter ?? old?.filter ?? "",
    });
  });
}
async function showMail() {
  mail.value = !mail.value;
  if (mail.value)
    await perform(loadMailboxes);
}
async function download() {
  await perform(async () => {
    const bytes = await window.electronAPI.db.blobs.read(
        source.value.blobId,
        source.value.ext,
      ),
      url = URL.createObjectURL(new Blob([bytes]));
    const a = document.createElement("a");
    a.href = url;
    a.download = source.value.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  });
}
async function inspect(a, r) {
  await perform(async () => {
    savedRecord.value = await api().readRecord(props.companyId, {
      actionId: a.id,
      recordId: r.id,
    });
  });
}
let unsubscribe, timer, searchTimer;
watch(query, () => {
  offset.value = 0;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => perform(load), 250);
});
watch(
  () => props.companyId,
  () => {
    source.value = null;
    savedRecord.value = null;
    offset.value = 0;
    perform(load);
  },
);
onMounted(async () => {
  await perform(load);
  if (props.openSourceId) await select({ id: props.openSourceId });
  unsubscribe = api()?.onChanged?.((e) => {
    if (e.companyId === props.companyId && (!busy.value||importingBatch.value))
      load().catch((e) => (error.value = e.message));
  });
  timer = setInterval(() => {
    if (!busy.value) load().catch(() => {});
  }, 10000);
});
onUnmounted(() => {
  unsubscribe?.();
  clearInterval(timer);
  clearTimeout(searchTimer);
});
</script>
<template>
  <section class="intake company-screen" data-i18n-skip>
    <header class="intake-head">
      <div>
        <h3>{{ t("Files & email", "Fichiers et emails") }}</h3>
        <p>
          {{
            t(
              "Import once. The team identifies records, reuses existing information and prepares the next steps.",
              "Importez une fois. L’équipe identifie les dossiers, réutilise les informations et prépare la suite.",
            )
          }}
        </p>
      </div>
      <div class="intake-buttons" data-tour="approvals-files-import">
        <label>{{t('Import mode','Mode d’import')}}<select v-model="importMode" v-tip="i18n.t('companyScreen.intakeTipMode')"><option value="current">{{t('Current operations','Opérations courantes')}}</option><option value="historical">{{t('Historical records · review only','Reprise historique · vérification obligatoire')}}</option></select></label>
        <button v-tip="i18n.t('companyScreen.intakeTipFolder')" class="bz-btn" :disabled="busy" @click="nativeBatch(true)">{{t('Import folder','Importer un dossier')}}</button>
        <button v-tip="i18n.t('companyScreen.intakeTipFiles')" class="bz-btn" :disabled="busy" @click="nativeBatch(false)">{{t('Files / ZIP','Fichiers / ZIP')}}</button>
        <button v-tip="i18n.t('companyScreen.intakeTipMailboxes')" class="bz-btn bz-btn--ghost" @click="showMail">
          <span class="material-symbols-outlined" aria-hidden="true">mail</span
          >{{ t("Mailboxes", "Boîtes email") }}</button
        ><label v-tip="i18n.t('companyScreen.intakeTipImportFiles')" class="bz-btn bz-btn--primary"
          ><span class="material-symbols-outlined" aria-hidden="true"
            >upload_file</span
          >{{ t("Import files", "Importer des fichiers")
          }}<input
            v-tip="i18n.t('companyScreen.intakeTipImportFiles')"
            type="file"
            multiple
            accept=".docx,.pdf,.txt,.md,.csv,.tsv,.xlsx,.xls,.xlsm,.png,.jpg,.jpeg,.mp3,.wav,.m4a,.aac,.ogg,.oga,.opus,.flac,.amr,.wma"
            :disabled="busy"
            @change="importFiles"
            class="intake-file"
        /></label>
      </div>
    </header>
    <p v-if="error" class="intake-error" role="alert">{{ error }}</p>
    <p v-if="notice" role="status">{{ notice }}</p>
    <section v-if="pendingImport" class="intake-card intake-sheets" role="dialog" :aria-label="t('Workbook tabs', 'Onglets du classeur')">
      <h3>{{ t("What does each tab contain?", "Que contient chaque onglet ?") }}</h3>
      <p>{{ t("Leave a tab on Automatic to keep what was recognised.", "Laissez Automatique pour garder ce qui a été reconnu.") }}</p>
      <div v-for="book in pendingImport.books" :key="book.file.name">
        <strong>{{ book.file.name }}</strong>
        <label v-for="sheet in book.sheets" :key="sheet.name" class="intake-sheet">
          <span>{{ sheet.name }} <small>· {{ sheet.rows }} {{ t("rows", "lignes") }} · {{ detectedLabel(sheet) }}</small></span>
          <select v-model="sheet.role" v-tip="i18n.t('companyScreen.intakeTipTabRole')"><option v-for="role in SHEET_CHOICES" :key="role" :value="role">{{ sheetRoleLabel(role) }}</option></select>
        </label>
      </div>
      <div class="intake-buttons">
        <button v-tip="i18n.t('companyScreen.intakeTipImportTabs')" class="bz-btn bz-btn--primary" :disabled="busy" @click="confirmImport">{{ t("Import", "Importer") }}</button>
        <button v-tip="i18n.t('companyScreen.intakeTipCancelImport')" class="bz-btn bz-btn--ghost" :disabled="busy" @click="pendingImport = null">{{ t("Cancel", "Annuler") }}</button>
      </div>
    </section>
    <details v-if="state.batches?.length" class="intake-card"><summary v-tip="i18n.t('companyScreen.intakeTipBatches')">{{t('Import batches','Lots d’import')}}</summary><section v-for="batch in state.batches" :key="batch.id"><strong>{{batch.items.filter(i=>i.status==='saved').length}} {{t('saved','enregistrés')}} · {{batch.items.filter(i=>i.status==='duplicate').length}} {{t('duplicates','doublons')}} · {{batch.items.filter(i=>i.status==='failed').length}} {{t('failed','échecs')}}</strong><p v-if="batch.error">{{batch.error}}</p><ul><li v-for="(item,index) in batch.items" :key="index">{{item.name}} · {{item.error || ({saved:t('Saved','Enregistré'),duplicate:t('Already imported','Déjà importé'),pending:t('Pending','En attente'),skipped:t('Skipped','Ignoré')})[item.status]}}</li></ul></section></details>
    <section v-if="mail" class="intake-card">
      <header class="intake-head">
        <h4>{{ t("Email intake", "Import des emails") }}</h4>
        <div class="company-actions">
          <button v-if="!available.some(c=>c.kind==='gmail' && c.status==='active')" v-tip="i18n.t('companyScreen.intakeTipConnectMail', { provider: 'Gmail' })" class="bz-btn" :disabled="busy" @click="connectMailbox('gmail')"><span class="material-symbols-outlined" aria-hidden="true">mail</span>{{ t('Connect Gmail', 'Connecter Gmail') }}</button>
          <button v-if="!available.some(c=>c.kind==='outlook_mail' && c.status==='active')" v-tip="i18n.t('companyScreen.intakeTipConnectMail', { provider: 'Outlook' })" class="bz-btn" :disabled="busy" @click="connectMailbox('outlook_mail')"><span class="material-symbols-outlined" aria-hidden="true">mail</span>{{ t('Connect Outlook', 'Connecter Outlook') }}</button>
        </div>
      </header>
      <p>
        {{
          t(
            "Enable an inbox to import new messages and attachments while this team is running. Messages stay unchanged in your mailbox.",
            "Activez une boîte pour importer les nouveaux messages et pièces jointes pendant que l’équipe fonctionne. Les messages ne sont pas modifiés.",
          )
        }}
      </p>
      <div v-for="conn in available" :key="conn.id" class="intake-mail">
        <div>
          <strong>{{ conn.label }}</strong>
          <p v-if="conn.accountIdentifier">{{ conn.accountIdentifier }}</p>
          <p v-if="conn.status !== 'active'">{{ t('Sign in to enable email intake.', 'Connectez-vous pour activer l’import des emails.') }}</p>
          <p
            v-if="state.mailboxes.find((m) => m.connectorId === conn.id)?.error"
            role="alert"
          >
            {{ state.mailboxes.find((m) => m.connectorId === conn.id).error }}
          </p>
          <details v-if="conn.status === 'active'" class="intake-mail-filter"><summary v-tip="i18n.t('companyScreen.intakeTipMailFilter')">{{ t('Filter incoming mail (optional)', 'Filtrer les emails entrants (facultatif)') }}</summary><label
            >{{
              conn.kind === "gmail"
                ? t("Gmail search (optional)", "Recherche Gmail (facultative)")
                : t("Sender email (optional)", "Email expéditeur (facultatif)")
            }}<input
              v-model="conn.intakeFilter"
              v-tip="i18n.t('companyScreen.intakeTipMailFilter')"
              :placeholder="
                state.mailboxes.find((m) => m.connectorId === conn.id)
                  ?.filter || ''
              "
              :disabled="
                state.mailboxes.find((m) => m.connectorId === conn.id)?.enabled
              "
          /></label></details>
        </div>
        <button
          v-tip="i18n.t('companyScreen.intakeTipMailSwitch')"
          class="bz-btn intake-switch"
          role="switch"
          :aria-checked="
            !!state.mailboxes.find((m) => m.connectorId === conn.id)?.enabled
          "
          :disabled="busy || conn.status !== 'active'"
          @click="mailbox(conn)"
        >
          {{
            state.mailboxes.find((m) => m.connectorId === conn.id)?.enabled
              ? t("Pause import", "Suspendre l’import")
              : t("Enable import", "Activer l’import")
          }}
        </button>
      </div>
    </section>
    <CompanyProviderConnect v-if="connectingMailbox" :key="connectingMailbox.id" :company-id="companyId" :connector="connectingMailbox" @close="connectingMailbox=null" @connected="mailboxConnected" />
    <details class="intake-paste">
      <summary v-tip="i18n.t('companyScreen.intakeTipPaste')">
        {{
          t(
            "Or paste a message or client description",
            "Ou coller un message ou une fiche client",
          )
        }}
      </summary>
      <textarea
        v-model="pasted"
        v-tip="i18n.t('companyScreen.intakeTipPasteText')"
        rows="4"
        :aria-label="t('Text to import', 'Texte à importer')"
      ></textarea
      ><button
        v-tip="i18n.t('companyScreen.intakeTipSendText')"
        class="bz-btn"
        :disabled="busy || !pasted.trim()"
        @click="importText"
      >
        {{ t("Send to the team", "Transmettre à l’équipe") }}
      </button>
    </details>
    <div class="intake-layout">
      <aside data-tour="approvals-files-list">
        <input
          v-model="query"
          v-tip="i18n.t('companyScreen.intakeTipFind')"
          :placeholder="t('Find an import', 'Rechercher un import')"
          :aria-label="t('Find an import', 'Rechercher un import')"
        />
        <p v-if="!visible.length">
          {{
            t(
              "PDFs, spreadsheets, images and text. Your original files stay on this device.",
              "PDF, tableurs, images et textes. Vos fichiers originaux restent sur cet appareil.",
            )
          }}
        </p>
        <button
          v-for="s in visible"
          :key="s.id"
          v-tip="i18n.t('companyScreen.intakeTipOpenSource')"
          class="intake-source"
          :aria-current="source?.id === s.id ? 'true' : undefined"
          @click="select(s)"
        >
          <span class="material-symbols-outlined" aria-hidden="true">{{
            s.status === "completed"
              ? "task_alt"
              : s.status === "review"
                ? "fact_check"
                : "description"
          }}</span
          ><span
            ><strong>{{ s.name }}</strong
            ><small>{{ statusLabel(s.status) }}</small></span
          >
        </button>
        <div v-if="state.total > 50" class="intake-pages">
          <button
            v-tip="i18n.t('companyScreen.intakeTipPrevious')"
            class="bz-btn"
            :disabled="busy || offset === 0"
            @click="
              offset -= 50;
              perform(load);
            "
          >
            {{ t("Previous", "Précédent") }}</button
          ><span
            >{{ offset + 1 }}–{{ Math.min(offset + 50, state.total) }} /
            {{ state.total }}</span
          ><button
            v-tip="i18n.t('companyScreen.intakeTipNext')"
            class="bz-btn"
            :disabled="busy || offset + 50 >= state.total"
            @click="
              offset += 50;
              perform(load);
            "
          >
            {{ t("Next", "Suivant") }}
          </button>
        </div>
      </aside>
      <article v-if="source" class="intake-card intake-detail">
        <header class="intake-head">
          <div>
            <h3>{{ source.name }}</h3>
            <p>{{ statusLabel(source.status) }}</p>
          </div>
          <button
            v-if="source.blobId"
            v-tip="i18n.t('companyScreen.intakeTipOriginal')"
            class="bz-btn bz-btn--ghost"
            :disabled="busy"
            @click="download"
          >
            {{ t("Original file", "Fichier original") }}
          </button>
          <button
            v-if="source.metadata?.parentId"
            v-tip="i18n.t('companyScreen.intakeTipRelatedEmail')"
            class="bz-btn bz-btn--ghost"
            :disabled="busy"
            @click="select({ id: source.metadata.parentId })"
          >
            {{ t("Related email", "Email associé") }}
          </button>
        </header>
        <ol class="intake-progress">
          <li class="done">{{ t("Saved", "Enregistré") }}</li>
          <li :class="{ done: source.cursor >= source.chunkCount }">
            {{ t("Analyzed", "Analysé") }}
            <span class="bz-metric"
              >{{ source.cursor }}/{{ source.chunkCount }}</span
            >
          </li>
          <li :class="{ done: source.status === 'completed' }">
            {{ t("Records prepared", "Dossiers préparés") }}
          </li>
        </ol>
        <p v-if="source.error" class="intake-error">
          {{ operationError(source.error, i18n.state.locale) }}
        </p>
        <section v-if="recording" class="intake-sheets intake-recording">
          <h4>{{ t("Voice message", "Message vocal") }}</h4>
          <template v-if="recording.state === 'to_hear'">
            <p>{{ t("Nothing on this computer turns speech into text. Listen to the recording, then write down what it says: your text is analysed like a message, and the recording stays as the original.", "Rien sur cet ordinateur ne transforme la parole en texte. Écoutez l’enregistrement, puis écrivez ce qu’il dit : votre texte est analysé comme un message, et l’enregistrement reste l’original.") }}</p>
            <audio v-if="recordingUrl && !unplayable" controls preload="metadata" :src="recordingUrl" @error="unplayable = true"></audio>
            <div v-else-if="!unplayable" class="intake-buttons"><button v-tip="i18n.t('companyScreen.intakeTipListen')" type="button" class="bz-btn" :disabled="busy" @click="listen"><span class="material-symbols-outlined" aria-hidden="true">play_circle</span>{{ t("Listen", "Écouter") }}</button></div>
            <p v-if="unplayable" class="intake-error" role="alert">{{ t("This sound format cannot be played here. Open the original file in another player.", "Ce format sonore ne peut pas être lu ici. Ouvrez le fichier original dans un autre lecteur.") }}</p>
            <label class="intake-field">{{ t("Who listened", "Qui a écouté") }}<input v-model.trim="heard.by" type="text" maxlength="120" /></label>
            <label class="intake-field">{{ t("What the recording says", "Ce que dit l’enregistrement") }}<textarea v-model="heard.text" rows="5" maxlength="20000"></textarea></label>
            <div class="intake-buttons">
              <button v-tip="i18n.t('companyScreen.intakeTipAnalyseHeard')" type="button" class="bz-btn bz-btn--primary" :disabled="busy || !heard.by || heard.text.trim().length < 10" @click="hear(false)">{{ t("Analyse this text", "Analyser ce texte") }}</button>
              <button v-tip="i18n.t('companyScreen.intakeTipNothingHeard')" type="button" class="bz-btn bz-btn--ghost" :disabled="busy || !heard.by" @click="hear(true)">{{ t("Nothing to do with it", "Rien à en faire") }}</button>
            </div>
          </template>
          <p v-else>{{ recording.state === "nothing"
            ? t("Listened to by {name} on {date}: nothing to do with it.", "Écouté par {name} le {date} : rien à en faire.").replace("{name}", recording.heardBy).replace("{date}", heardOn(recording.heardAt))
            : t("Listened to and written down by {name} on {date}. The text below is theirs.", "Écouté et transcrit par {name} le {date}. Le texte ci-dessous est le sien.").replace("{name}", recording.heardBy).replace("{date}", heardOn(recording.heardAt)) }}</p>
        </section>
        <section v-if="source.sheets?.length" class="intake-sheets">
          <h4>{{ t("Tabs", "Onglets") }}</h4>
          <label v-for="sheet in source.sheets" :key="sheet.name" class="intake-sheet">
            <span>{{ sheet.name }} <small>· {{ sheet.rows }} {{ t("rows", "lignes") }} · {{ sheet.role === 'auto' ? detectedLabel(sheet) : sheetRoleLabel(sheet.role) }}</small></span>
            <select v-if="canReread" v-tip="i18n.t('companyScreen.intakeTipTabRole')" :value="sheetDraft[sheet.name] ?? sheet.role" @change="sheetDraft[sheet.name] = $event.target.value"><option v-for="role in SHEET_CHOICES" :key="role" :value="role">{{ sheetRoleLabel(role) }}</option></select>
          </label>
          <button v-if="canReread" v-tip="i18n.t('companyScreen.intakeTipReread')" class="bz-btn" :disabled="busy || !Object.keys(sheetDraft).length" @click="reread">{{ t("Read again with these tabs", "Relire avec ces onglets") }}</button>
          <p v-else><small>{{ t("This import created records. To read it differently, delete it with its records and import the file again.", "Cet import a créé des dossiers. Pour le lire autrement, supprimez-le avec ses dossiers puis réimportez le fichier.") }}</small></p>
        </section>
        <section v-if="source.unmapped?.length && !source.actions?.some((x) => x.status === 'applied')" class="intake-sheets">
          <CompanyRegisterLayout v-for="sheet in source.unmapped" :key="sheet.name" :company-id="companyId" :sheet="sheet" @saved="layoutSaved" />
        </section>
        <section class="intake-sheets">
          <button v-if="!removal" v-tip="i18n.t('companyScreen.intakeTipAskRemoval')" class="bz-btn bz-btn--ghost" :disabled="busy || source.status === 'processing'" @click="askRemoval">
            <span class="material-symbols-outlined" aria-hidden="true">delete</span>{{ t("Delete this import", "Supprimer cet import") }}
          </button>
          <template v-else>
            <h4>{{ t("Delete this import?", "Supprimer cet import ?") }}</h4>
            <p>{{ operationText("Ce qui part : le fichier, ses propositions en attente et ses lectures archivées. Ce qui reste, sauf si vous cochez la case : les interventions, sites, équipements et clients qu’il a créés, chaque intervention avec l’état et les références que le fichier lui donnait. Cette action est définitive.", i18n.state.locale) }}</p>
            <label class="intake-sheet intake-sheet--check"><input type="checkbox" v-model="removal.records" />
              <span>{{ t(
                `Also delete what it created: ${removal.preview.workOrders} work order(s), ${removal.preview.tasks} task(s), ${removal.preview.equipment} equipment item(s), ${removal.preview.sites} site(s), ${removal.preview.clients} client(s).`,
                `Supprimer aussi ce qu’il a créé : ${removal.preview.workOrders} intervention(s), ${removal.preview.tasks} tâche(s), ${removal.preview.equipment} équipement(s), ${removal.preview.sites} site(s), ${removal.preview.clients} client(s).`) }}</span></label>
            <p v-if="removal.preview.shared || removal.preview.financial"><small>{{ t(
              `Always kept: ${removal.preview.shared} record(s) another import also confirmed, ${removal.preview.financial} invoice or purchasing record(s).`,
              `Toujours conservés : ${removal.preview.shared} dossier(s) confirmé(s) par un autre import, ${removal.preview.financial} facture(s) ou pièce(s) d’achat.`) }}</small></p>
            <div class="intake-buttons">
              <button v-tip="i18n.t('companyScreen.intakeTipRemove')" class="bz-btn bz-btn--destructive" :disabled="busy" @click="removeImport">{{ t("Delete permanently", "Supprimer définitivement") }}</button>
              <button v-tip="i18n.t('companyScreen.intakeTipKeepImport')" class="bz-btn bz-btn--ghost" :disabled="busy" @click="removal = null">{{ t("Cancel", "Annuler") }}</button>
            </div>
          </template>
        </section>
        <button
          v-if="source.status === 'review' && source.cursor < source.chunkCount && !recording"
          v-tip="i18n.t('companyScreen.intakeTipRetryAnalysis')"
          class="bz-btn"
          :disabled="busy"
          @click="perform(() => api().retry(companyId, { id: source.id }))"
        >
          {{ t("Retry analysis", "Relancer l’analyse") }}
        </button>
        <p v-if="!source.actions?.length && !(recording && recording.state !== 'written')">
          {{
            source.status === "completed"
              ? t(
                  "No actionable records found. The original remains available.",
                  "Aucun dossier à créer identifié. L’original reste disponible.",
                )
              : t(
                  "This document needs the team's analysis. It is processed while the team runs: press Play if the team is paused.",
                  "Ce document demande l’analyse de l’équipe. Il est traité lorsque l’équipe est en marche : appuyez sur Lecture si elle est en pause.",
                )
          }}
        </p>
        <button v-if="source.blobId && source.status !== 'processing' && !source.actions?.some(a=>a.data.type==='maintenance_document' && a.status!=='dismissed')" v-tip="i18n.t('companyScreen.intakeTipArchive')" class="bz-btn" :disabled="busy" @click="perform(async()=>{source=await api().prepareArchive(companyId,{id:source.id});})">{{t('Enter archive from the original','Saisir l’archive depuis l’original')}}</button>
        <div v-if="pendingClean.length > 1 || retryable.length" class="intake-batch">
          <p v-if="pendingClean.length > 1">
            {{
              batchArmed
                ? t(
                    `Confirm ${pendingClean.length} proposals as read from the file? Archives become history only; rows with a reservation stay to review one by one.`,
                    `Valider ${pendingClean.length} propositions telles que lues dans le fichier ? Les archives deviennent de l’historique seulement ; les lignes avec réserve restent à examiner une à une.`,
                  )
                : t(
                    `${pendingClean.length} proposals wait with no reservation.`,
                    `${pendingClean.length} propositions attendent sans réserve.`,
                  )
            }}
          </p>
          <div class="intake-buttons">
            <button v-if="pendingClean.length > 1" v-tip="i18n.t('companyScreen.intakeTipBatchReview')" class="bz-btn" :class="{ 'bz-btn--primary': batchArmed }" :disabled="busy" @click="confirmBatch">
              {{ batchArmed ? t("Confirm all", "Tout valider") : t("Review together", "Valider ensemble") }}
            </button>
            <button v-if="batchArmed" v-tip="i18n.t('companyScreen.intakeTipBatchCancel')" class="bz-btn" :disabled="busy" @click="batchArmed = false">{{ t("Cancel", "Annuler") }}</button>
            <button v-if="retryable.length" v-tip="i18n.t('companyScreen.intakeTipRetryHeld')" class="bz-btn" :disabled="busy" @click="retryHeld">
              {{ t(`Retry ${retryable.length} rows after adding sites`, `Réessayer ${retryable.length} lignes après ajout des sites`) }}
            </button>
          </div>
        </div>
        <section v-for="a in source.actions" :key="a.id" class="intake-action" :data-intake-action="a.id">
          <header class="intake-head">
            <h4>
              {{ intakeLabel(a.data.type, i18n.state.locale) }} ·
              {{
                a.data.data.name || a.data.data.title || a.data.data.reference
              }}
            </h4>
            <span>{{ statusLabel(a.status) }}</span>
          </header>
          <!-- Set aside by the owner (review 28): their own imported row, so the reason is theirs to give or not. -->
          <p v-if="a.status === 'dismissed' && a.decision === 'owner_dismissed'" class="intake-note">{{ a.reason ? operationText("Ignoré par le propriétaire : {reason}", i18n.state.locale, { reason: a.reason }) : operationText("Ignoré par le propriétaire", i18n.state.locale) }}</p>
          <!-- A technician's report sent again before it was decided: the later one stands in its place in the review. -->
          <p v-if="a.status === 'dismissed' && a.decision === 'replaced_report'" class="intake-note">{{ operationText("Remplacé par un envoi plus récent du technicien", i18n.state.locale) }}</p>
          <!-- A report from the field that arrived after the office closed its work order or gave it to someone else
               (review 73-A): said where the owner decides it, with what filing it does and does not do. -->
          <p v-if="a.data.type === 'maintenance_document' && a.status === 'review' && lateReport" class="intake-note" data-part="report-late">{{ lateReport }} · {{ i18n.t("companyScreen.reportLateNote") }}</p>
          <p v-if="a.error" class="intake-error">
            {{ operationError(a.error, i18n.state.locale) }}
          </p>
          <div v-if="a.origin" class="intake-origin">
            <small>{{ a.origin.sheet ? operationText("Feuille « {sheet} », ligne {row}", i18n.state.locale, { sheet: a.origin.sheet, row: a.origin.row }) : operationText("Ligne {row} du fichier", i18n.state.locale, { row: a.origin.row }) }}</small>
            <dl>
              <div v-for="(c, i) in a.origin.cells" :key="i"><dt>{{ c.label }}</dt><dd>{{ c.value }}</dd></div>
            </dl>
          </div>
          <blockquote v-else>{{ a.data.evidence }}</blockquote>
          <div v-if="a.data.type === 'maintenance_document' && fieldPhotos.sourceId === source.id && fieldPhotos.photos.length" class="intake-photos">
            <small>{{ t("Sent with this report", "Envoyé avec ce compte rendu") }}</small>
            <ul>
              <li v-for="(p, i) in fieldPhotos.photos" :key="i" :class="{ 'is-large': fieldPhotos.large === i }">
                <button v-if="p.url" v-tip="i18n.t('companyScreen.intakeTipPhoto')" type="button" :aria-pressed="fieldPhotos.large === i" :aria-label="p.role === 'signature' ? t('Signature of the site representative', 'Signature du représentant du site') : t('Enlarge or reduce this photo', 'Agrandir ou réduire cette photo')" @click="fieldPhotos.large = fieldPhotos.large === i ? -1 : i">
                  <img :src="p.url" alt="" />
                </button>
                <span v-else class="intake-error">{{ t("This image is no longer on this device.", "Cette image n’est plus sur cet appareil.") }}</span>
                <small>{{ p.role === "signature" ? t("Signature of the site representative", "Signature du représentant du site") : `${t("Photo", "Photo")} ${i + 1}` }}</small>
              </li>
            </ul>
          </div>
          <p v-for="r in (a.result || []).filter((r) => r.pending)" :key="r.id">
            {{
              t(
                r.pending,
                "Pièces et demande enregistrées. Le transport, la TVA ou le délai fournisseur restent à compléter avant de choisir une offre.",
              )
            }}
          </p>
          <form v-if="drafts[a.id]" @submit.prevent="review(a, 'apply')">
            <MaintenanceArchiveReview v-if="a.data.type==='maintenance_document'" v-model="drafts[a.id]" :company-id="companyId" :source="source" />
            <div v-else class="intake-fields">
              <template v-for="key in editable(a.data.type)" :key="key"
                ><fieldset v-if="key === 'lines'" class="intake-lines">
                  <legend>{{ label(key) }}</legend>
                  <div
                    v-for="(line, index) in drafts[a.id].lines || []"
                    :key="index"
                    class="intake-fields"
                  >
                    <label v-for="lk in Object.keys(line)" :key="lk"
                      >{{ label(lk)
                      }}<input
                        v-if="numeric(lk)"
                        :value="lk.endsWith('Cents') ? line[lk]/100 : line[lk]" @input="line[lk]=lk.endsWith('Cents') ? Math.round(Number($event.target.value)*100) : Number($event.target.value)"
                        type="number"
                        step="any" /><input v-else v-model="line[lk]"
                    /></label>
                  </div>
                </fieldset>
                <label v-else
                  >{{ label(key)
                  }}<input
                    v-if="numeric(key)"
                    :value="key.endsWith('Cents') ? drafts[a.id][key]/100 : drafts[a.id][key]" @input="drafts[a.id][key]=key.endsWith('Cents') ? Math.round(Number($event.target.value)*100) : Number($event.target.value)"
                    type="number"
                    step="any" /><select
                    v-else-if="key === 'requestId'" v-model="drafts[a.id][key]">
                    <option value="">{{ t('Unassigned','Sans affectation') }}</option><option v-for="request in partsRequests" :key="request.id" :value="request.id">{{ request.title }}</option>
                  </select><select v-else-if="key === 'status' && a.data.type === 'work_order'"
                    v-model="drafts[a.id][key]"
                  >
                    <option value="">{{ t('Choose', 'Choisir') }}</option>
                    <option v-if="drafts[a.id][key] && !['reported','triaged','assigned'].includes(drafts[a.id][key])" :value="drafts[a.id][key]">{{ recordStatus(drafts[a.id][key]) }}</option>
                    <option v-for="value in ['reported','triaged','assigned']" :key="value" :value="value">{{ recordStatus(value) }}</option>
                  </select><textarea
                    v-else-if="['description', 'scope'].includes(key)"
                    v-model="drafts[a.id][key]"
                    rows="3"
                  ></textarea
                  ><input v-else v-model="drafts[a.id][key]" /></label
              ></template>
            </div>
            <button v-tip="i18n.t('companyScreen.intakeTipSaveRow')" class="bz-btn bz-btn--primary" :disabled="busy">
              {{ t("Confirm and save", "Vérifier et enregistrer") }}
            </button>
          </form>
          <div v-else class="intake-buttons">
            <template v-if="a.status === 'review'"
              ><button v-tip="i18n.t('companyScreen.intakeTipReviewFields')" class="bz-btn" :disabled="busy" @click="edit(a)">
                {{ t("Review fields", "Vérifier les champs") }}</button
              ><button
                v-tip="i18n.t('companyScreen.intakeTipDismiss')"
                class="bz-btn bz-btn--ghost"
                :disabled="busy"
                @click="dismiss(a)"
              >
                {{ t("Dismiss", "Ignorer") }}
              </button></template
            ><button v-if="a.status === 'dismissed' && a.decision === 'owner_dismissed'" v-tip="i18n.t('companyScreen.intakeTipReviewAgain')"
              data-restore type="button" class="bz-btn bz-btn--ghost" :disabled="busy" @click="restore(a)">{{ i18n.t("companyScreen.intakeReviewAgain") }}</button
            ><button
              v-for="r in (a.result || []).filter((r) => r.type !== 'part')"
              :key="r.id"
              v-tip="i18n.t('companyScreen.intakeTipOpenFiled')"
              class="bz-btn bz-btn--ghost"
              @click="inspect(a, r)"
            >
              {{ intakeLabel(r.type, i18n.state.locale)
              }}<span class="material-symbols-outlined" aria-hidden="true"
                >arrow_forward</span
              >
            </button>
          </div>
        </section>
        <section v-if="savedRecord" class="intake-action">
          <h4>{{ t("Saved record", "Dossier enregistré") }}</h4>
          <dl class="intake-fields">
            <template
              v-for="key in [
                'name',
                'title',
                'status',
                'stage',
                'reference',
                'email',
                'phone',
                'address',
                'description',
                'assigneeHuman',
                'beneficiary',
                'scheme',
                'workOrderNumber',
                'clientOiNumber',
              ]"
              :key="key"
              ><div v-if="savedRecord[key]">
                <dt>{{ label(key) }}</dt>
                <dd>{{ ['status', 'stage'].includes(key) ? recordStatus(savedRecord[key]) : savedRecord[key] }}</dd>
              </div></template
            >
          </dl>
          <button v-tip="i18n.t('companyScreen.intakeTipCloseRecord')" class="bz-btn bz-btn--ghost" @click="savedRecord = null">
            {{ t("Close", "Fermer") }}
          </button>
        </section>
        <details>
          <summary v-tip="i18n.t('companyScreen.intakeTipSourceText')">{{ t("Source text", "Texte source") }}</summary>
          <div v-for="page in source.pages||[]" :key="page.page"><strong>{{t('Page','Page')}} {{page.page}} · {{page.method==='ocr'?'OCR':t('Text','Texte')}}</strong><pre>{{page.text}}</pre></div><pre v-if="!source.pages?.length">{{ source.text }}</pre>
        </details>
      </article>
      <article v-else class="intake-card intake-empty">
        <span class="material-symbols-outlined" aria-hidden="true"
          >move_to_inbox</span
        >
        <h3>
          {{
            t(
              "Start with the information you already have",
              "Commencez par les informations que vous avez déjà",
            )
          }}
        </h3>
        <p>
          {{
            t(
              "A client description, a supplier proforma or a schedule can become linked records. Only uncertain matches and missing evidence need your attention.",
              "Une fiche client, une proforma fournisseur ou un planning peuvent devenir des dossiers liés. Seuls les rapprochements incertains et justificatifs manquants demandent votre attention.",
            )
          }}
        </p>
      </article>
    </div>
  </section>
</template>
<style scoped>
.intake {
  display: grid;
  gap: 24px;
  color: var(--bz-fg);
  min-width: 0;
}
.intake h3 {
  font: 400 26px/1.2 var(--bz-font-display);
  margin: 0;
}
.intake h4 {
  margin: 0;
  font-size: 17px;
}
.intake p {
  color: var(--bz-fg-mid);
  line-height: 1.55;
  margin: 10px 0;
}
.intake-head,
.intake-buttons {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
}
.intake-head > div {
  min-width: 0;
}
.intake-head h3 {
  overflow-wrap: anywhere;
}
.intake-buttons {
  justify-content: flex-start;
}
.intake .bz-btn {
  width: auto;
  flex: none;
  white-space: normal;
  min-height: 40px;
}
.intake-file {
  position: absolute;
  left: 50%;
  bottom: 0;
  width: 1px;
  height: 1px;
  opacity: 0;
}
/* The file input is the picker's keyboard stop: it sits inside its button, so its tip opens under the button and the
   button shows the focus ring (review 32). */
.intake label.bz-btn:has(> .intake-file) { position: relative; }
.intake label.bz-btn:has(> .intake-file:focus-visible) { outline: 2px solid var(--bz-fg); outline-offset: -3px; }
.intake-layout {
  display: grid;
  grid-template-columns: minmax(240px, 30%) minmax(0, 1fr);
  gap: 24px;
}
.intake-card {
  padding: 28px;
  border: 1px solid var(--bz-border);
  border-radius: 16px;
  background: var(--bz-panel);
  min-width: 0;
}
.intake-source {
  display: flex;
  align-items: center;
  gap: 14px;
  border: 1px solid transparent;
  border-radius: 12px;
  background: transparent;
  color: var(--bz-fg);
  width: 100%;
  padding: 16px;
  text-align: left;
  margin-top: 8px;
  min-width: 0;
}
.intake-source span:last-child {
  min-width: 0;
}
.intake-source strong {
  display: block;
  overflow-wrap: anywhere;
}
.intake-source small {
  display: block;
  color: var(--bz-fg-mid);
  margin-top: 6px;
}
.intake-source:hover,
.intake-source[aria-current="true"] {
  background: var(--bz-panel);
  border-color: var(--bz-accent);
}
.intake-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  margin: 16px 0;
}
.intake label {
  display: grid;
  gap: 8px;
  font-size: 14px;
  color: var(--bz-fg-mid);
}
.intake label.bz-btn {
  display: flex;
  color: var(--bz-on-accent);
}
.intake input:not([type="file"]),
.intake select,
.intake textarea {
  display: block;
  width: 100%;
  max-width: 100%;
  padding: 12px 14px;
  border: 1px solid var(--bz-border);
  border-radius: 10px;
  color: var(--bz-fg);
  background: var(--bz-canvas);
  font: inherit;
  box-shadow: none;
  outline: none;
}
.intake input:focus,
.intake select:focus,
.intake textarea:focus {
  border-color: var(--bz-accent);
}
.intake-paste summary,
.intake summary {
  cursor: pointer;
  color: var(--bz-fg-mid);
  padding: 8px 0;
}
.intake-paste textarea {
  margin: 12px 0;
}
.intake-progress {
  display: flex;
  list-style: none;
  gap: 8px;
  flex-wrap: wrap;
  padding: 0;
  margin: 24px 0;
}
.intake-progress li {
  flex: 1;
  min-width: 100px;
  border-top: 2px solid var(--bz-border);
  padding-top: 12px;
  font-size: 13px;
  color: var(--bz-fg-mid);
}
.intake-progress .done {
  border-color: var(--bz-accent);
  color: var(--bz-fg);
}
.intake-progress .bz-metric {
  margin-left: 5px;
}
.intake-batch {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--bz-space-3);
  padding: var(--bz-space-3) 0;
  border-bottom: 1px solid var(--bz-border, currentColor);
}
.intake-batch p {
  margin: 0;
  flex: 1 1 260px;
}
.intake-photos { display: grid; gap: 8px; margin: 8px 0; }
.intake-photos small { color: var(--bz-fg-mid); font-size: 13px; }
.intake-photos ul { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 10px; }
.intake-photos li { display: grid; gap: 4px; width: 132px; }
.intake-photos li.is-large { width: 100%; }
.intake-photos button { padding: 0; border: 1px solid var(--bz-border); border-radius: 8px; background: none; cursor: zoom-in; overflow: hidden; line-height: 0; }
.intake-photos li.is-large button { cursor: zoom-out; }
.intake-photos button:focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; }
.intake-photos img { width: 100%; height: 96px; object-fit: cover; }
.intake-photos li.is-large img { height: auto; max-height: 70vh; object-fit: contain; }
.intake-action {
  padding: 22px 0;
  border-top: 1px solid var(--bz-border);
}
.intake blockquote {
  padding: 12px 16px;
  margin: 14px 0;
  border-left: 2px solid var(--bz-border);
  color: var(--bz-fg-mid);
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: 14px;
  max-height: 170px;
  overflow: auto;
}
.intake-origin {
  padding: 12px 16px;
  margin: 14px 0;
  border-left: 2px solid var(--bz-border);
  font-size: 14px;
  line-height: 1.5;
  max-height: 220px;
  overflow: auto;
}
.intake-origin small {
  color: var(--bz-fg-mid);
}
.intake-origin dl {
  margin: 8px 0 0;
  display: grid;
  gap: 4px;
}
.intake-origin dl div {
  display: grid;
  grid-template-columns: minmax(96px, 30%) 1fr;
  gap: 12px;
}
.intake-origin dt {
  color: var(--bz-fg-mid);
  overflow-wrap: anywhere;
}
.intake-origin dd {
  margin: 0;
  color: var(--bz-fg);
  white-space: pre-line;
  overflow-wrap: anywhere;
}
.intake pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 350px;
  overflow: auto;
  color: var(--bz-fg-mid);
  background: var(--bz-canvas);
  padding: 16px;
}
.intake-error {
  color: var(--bz-warning) !important;
}
.intake-note {
  margin: 0;
  color: var(--bz-fg-mid);
  font-size: var(--bz-type-label);
  line-height: var(--bz-leading-label);
}
.intake-sheets {
  display: grid;
  gap: 12px;
  margin: 16px 0;
}
.intake-sheet {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
}
.intake-field { display: grid; gap: 4px; min-width: 0; font-size: 14px; color: var(--bz-fg-mid); }
.intake-field :is(input, textarea) { font: inherit; font-size: 14px; color: var(--bz-fg); background: var(--bz-bg); border: 1px solid var(--bz-border); border-radius: 8px; padding: 8px 12px; width: 100%; max-width: 100%; min-width: 0; box-sizing: border-box; margin: 0; }
.intake-field input { height: 40px; }
.intake-field textarea { resize: vertical; min-height: 96px; }
.intake-field :is(input, textarea):focus-visible { outline: 2px solid var(--bz-border-brand); outline-offset: 2px; }
.intake-recording audio { width: 100%; max-width: 480px; }
.intake-recording p { margin: 0; overflow-wrap: anywhere; }
.intake-sheet--check {
  justify-content: flex-start;
}
.intake-sheet small {
  color: var(--bz-text-muted);
}
.intake-mail {
  display: flex;
  gap: 20px;
  justify-content: space-between;
  align-items: center;
  padding: 18px 0;
  border-top: 1px solid var(--bz-border);
}
.intake-mail > div {
  flex: 1;
  min-width: 0;
}
.intake-pages {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 16px;
  font-size: 13px;
}
.intake dd {
  margin: 4px 0 0;
  overflow-wrap: anywhere;
}
.intake dt {
  color: var(--bz-fg-mid);
  font-size: 13px;
}
.intake-switch::before {
  content: "";
  display: block;
  flex: none;
  width: 32px;
  height: 20px;
  border: 1px solid var(--bz-border);
  border-radius: 20px;
  background: radial-gradient(
      circle at 9px 50%,
      var(--bz-fg-mid) 5px,
      transparent 6px
    )
    var(--bz-canvas);
}
.intake-switch[aria-checked="true"]::before {
  background: radial-gradient(
      circle at 22px 50%,
      var(--bz-on-accent) 5px,
      transparent 6px
    )
    var(--bz-accent);
  border-color: var(--bz-accent);
}
.intake-lines {
  grid-column: 1/-1;
  min-width: 0;
  border: 0;
  padding: 0;
}
.intake-empty {
  display: grid;
  align-content: center;
  gap: 16px;
  min-height: 340px;
}
.intake-empty > .material-symbols-outlined {
  font-size: 36px;
  color: var(--bz-accent);
}
@media (max-width: 780px) {
  .intake-layout {
    grid-template-columns: 1fr;
  }
  .intake-card {
    padding: 20px;
  }
  .intake-fields {
    grid-template-columns: 1fr;
  }
  .intake-mail {
    align-items: stretch;
    flex-direction: column;
  }
}
</style>
