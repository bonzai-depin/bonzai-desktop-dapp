<template>
  <Teleport to="body">
    <Transition name="bz-modal">
      <div
        v-if="modelPicker.state.open"
        ref="dialogRef"
        class="bz-picker"
        role="dialog"
        aria-modal="true"
        aria-labelledby="bz-picker-title"
        @click.self="close"
      >
        <div class="bz-picker__shell">
          <!-- Header — display title + hardware capsule + close -->
          <header class="bz-picker__header">
            <div class="bz-picker__heading">
              <p class="bz-eyebrow">{{ t('modelLibrary.eyebrow') }}</p>
              <h1 id="bz-picker-title" class="bz-display">{{ t('modelLibrary.title') }}</h1>
              <p class="bz-picker__subhead bz-meta">{{ t('modelLibrary.intro') }}</p>
            </div>

            <aside class="bz-hw" v-if="sysInfo">
              <div class="bz-hw__row">
                <span class="bz-eyebrow">{{ t('modelLibrary.gpu') }}</span>
                <span class="bz-hw__value bz-mono">
                  {{ sysInfo.gpu || "—" }}
                </span>
              </div>
              <div class="bz-hw__row">
                <span class="bz-eyebrow">{{ t('modelLibrary.effectiveVram') }}</span>
                <span class="bz-hw__value bz-mono">
                  {{ sizeOf(effectiveVram) }}
                </span>
              </div>
              <div class="bz-hw__row">
                <span class="bz-eyebrow">{{ t('modelLibrary.ramBudget') }}</span>
                <span class="bz-hw__value bz-mono">
                  {{ sizeOf(sysInfo.memBudget) }}
                </span>
              </div>
            </aside>

            <BzCloseButton
              class="bz-picker__close"
              size="md"
              :aria-label="t('modelLibrary.close')"
              :title="t('modelLibrary.closeTip')"
              @click="close"
            />
          </header>

          <!-- Toolbar — search + fit levels + import -->
          <div class="bz-picker__toolbar">
            <div class="bz-search">
              <span class="material-symbols-outlined bz-search__icon" aria-hidden="true">search</span>
              <input
                v-model="search"
                ref="searchInputRef"
                type="text"
                class="bz-search__input"
                :placeholder="t('modelLibrary.searchPlaceholder')"
                :aria-label="t('modelLibrary.search')"
                v-tip="t('modelLibrary.searchTip')"
              />
              <span class="bz-search__count bz-mono bz-meta">
                {{ t('modelLibrary.count', { shown: visibleModels.length, all: allModels.length }) }}
              </span>
            </div>
            <div class="bz-filters">
              <button
                v-for="tier in FIT_TIERS"
                :key="tier"
                type="button"
                class="bz-chip"
                :class="{ 'bz-chip--on': activeTiers.has(tier) }"
                :aria-pressed="activeTiers.has(tier) ? 'true' : 'false'"
                v-tip="{ name: tierLabel(tier), text: tierTip(tier) }"
                @click="toggleTier(tier)"
              >
                <span class="bz-chip__dot" :class="`bz-chip__dot--t${tier}`" aria-hidden="true"></span>
                {{ tierLabel(tier) }}
              </button>
            </div>
            <button
              type="button"
              class="bz-btn bz-btn--ghost bz-picker__import"
              v-tip="t('modelLibrary.importTip')"
              @click="onImportCustomModel"
            >
              <span class="material-symbols-outlined" aria-hidden="true">drive_folder_upload</span>
              {{ t('modelLibrary.import') }}
            </button>
            <p
              v-if="importFailure"
              class="bz-picker__notice bz-meta"
              role="alert"
              :tabindex="importFailure.detail ? 0 : undefined"
              v-tip="importFailure.detail ? { name: t('modelLibrary.errorDetail'), text: importFailure.detail } : ''"
            >{{ t('modelLibrary.importFailed') }}</p>
          </div>

          <!-- Body — grouped by fit -->
          <div class="bz-picker__body">
            <section
              v-for="group in visibleGroups"
              :key="group.tier"
              class="bz-group"
            >
              <header class="bz-group__head">
                <span
                  class="bz-group__dot"
                  :class="`bz-group__dot--t${group.tier}`"
                  aria-hidden="true"
                ></span>
                <span class="bz-eyebrow">{{ tierLabel(group.tier) }}</span>
                <span class="bz-group__count bz-mono bz-meta">
                  {{ number(group.models.length) }}
                </span>
              </header>

              <div class="bz-rows">
                <div
                  v-for="model in group.models"
                  :key="model.filename"
                  class="bz-row"
                  :class="{
                    'bz-row--current': currentFilename === model.filename,
                    'bz-row--highlighted': activeFilename === model.filename,
                    'bz-row--unfit':   model.fitTier === 3,
                    'bz-row--ready':   availability[model.filename],
                  }"
                  :data-filename="model.filename"
                  role="button"
                  tabindex="0"
                  :aria-label="rowAriaLabel(model)"
                  :aria-current="currentFilename === model.filename ? 'true' : undefined"
                  v-tip="{ name: model.modelname, text: t('modelLibrary.rowTip', { status: rowStatus(model), fit: fitReason(model) }) }"
                  @focus="setActiveModel(model)"
                  @click="onActivate(model)"
                  @keydown.enter.prevent="onActivate(model)"
                  @keydown.space.prevent="onActivate(model)"
                >
                  <!-- Status dot (left): the row's tip and name say it in words -->
                  <span
                    class="bz-row__status"
                    :class="rowStatusClass(model)"
                    aria-hidden="true"
                  ></span>

                  <!-- Title block -->
                  <div class="bz-row__title">
                    <span class="bz-h3" :class="{ 'bz-row__download-name': !availability[model.filename] }">{{ !availability[model.filename] ? model.modelname.toLowerCase() : model.modelname }}</span>
                    <span class="bz-row__meta bz-mono bz-meta">
                      {{ shortFilename(model.filename) }}
                    </span>
                    <span
                      v-if="failures[model.filename]"
                      class="bz-row__error bz-meta"
                      role="alert"
                      :tabindex="failures[model.filename].detail ? 0 : undefined"
                      v-tip="failures[model.filename].detail ? { name: t('modelLibrary.errorDetail'), text: failures[model.filename].detail } : ''"
                      @click.stop
                    >{{ failureText(model.filename) }}</span>
                  </div>

                  <!-- Stats — mono, tabular -->
                  <div class="bz-row__stats">
                    <span class="bz-stat">
                      <span class="bz-eyebrow">{{ t('modelLibrary.disk') }}</span>
                      <span class="bz-mono bz-metric">{{ diskOf(model) }}</span>
                    </span>
                    <span class="bz-stat">
                      <span class="bz-eyebrow">{{ t('modelLibrary.memory') }}</span>
                      <span class="bz-mono bz-metric">{{ memoryOf(model) }}</span>
                    </span>
                    <span class="bz-stat" v-if="model.isMoE">
                      <span class="bz-eyebrow">{{ t('modelLibrary.active') }}</span>
                      <span class="bz-mono bz-metric">{{ activeOf(model) }}</span>
                    </span>
                  </div>

                  <!-- Action -->
                  <div class="bz-row__action">
                    <span
                      v-if="currentFilename === model.filename"
                      class="bz-loaded-pill"
                    >
                      <span class="bz-loaded-pill__dot" aria-hidden="true"></span>
                      {{ t('modelLibrary.loaded') }}
                    </span>

                    <button
                      v-else-if="!availability[model.filename]"
                      type="button"
                      class="bz-btn bz-btn--ghost"
                      :class="{ 'bz-btn--running': downloading[model.filename] != null }"
                      :aria-busy="downloading[model.filename] != null ? 'true' : 'false'"
                      v-tip="downloading[model.filename] != null ? t('modelLibrary.cancelTip') : failures[model.filename]?.download ? t('modelLibrary.retryTip') : t('modelLibrary.downloadTip')"
                      @click.stop="downloading[model.filename] != null ? onCancelDownload(model) : onDownload(model)"
                    >
                      <template v-if="downloading[model.filename] != null">
                        <span class="bz-mono bz-metric">{{ percentOf(downloading[model.filename]) }}</span>
                        <span class="bz-btn__progress bz-generating" aria-hidden="true"></span>
                        <span>{{ t('modelLibrary.cancel') }}</span>
                      </template>
                      <template v-else>{{ failures[model.filename]?.download ? t('modelLibrary.retry') : t('modelLibrary.download') }}</template>
                    </button>

                    <!-- One filled button: the highlighted row's Load, the one Enter starts. -->
                    <button
                      v-else
                      type="button"
                      class="bz-btn"
                      :class="activeFilename === model.filename ? 'bz-btn--primary' : 'bz-btn--ghost'"
                      :disabled="loading[model.filename] || model.fitTier === 3"
                      v-tip="model.fitTier === 3 ? t('modelLibrary.unfitTip') : loading[model.filename] ? t('modelLibrary.loadingTip') : t('modelLibrary.loadTip')"
                      @click.stop="onLoad(model)"
                    >
                      {{ loading[model.filename] ? t('modelLibrary.loading') : t('modelLibrary.load') }}
                    </button>

                    <!-- Delete is one click away, never primary. -->
                    <button
                      v-if="availability[model.filename] && currentFilename !== model.filename"
                      type="button"
                      class="bz-iconbtn bz-row__delete"
                      :aria-label="t('modelLibrary.delete', { name: model.modelname })"
                      v-tip="t('modelLibrary.deleteTip')"
                      @click.stop="onDelete(model)"
                    >
                      <span class="material-symbols-outlined" aria-hidden="true">delete</span>
                    </button>
                  </div>
                </div>
              </div>
            </section>

            <div v-if="visibleModels.length === 0" class="bz-empty">
              <p class="bz-h2">{{ t('modelLibrary.emptyTitle') }}</p>
              <p class="bz-meta">{{ t('modelLibrary.emptyText') }}</p>
            </div>
          </div>

          <!-- Footer — keep one line of breathing room + hint -->
          <footer class="bz-picker__footer">
            <span class="bz-meta">
              <span class="bz-mono">{{ t('modelLibrary.escape') }}</span> {{ t('modelLibrary.toClose') }} ·
              <span class="bz-mono">↩</span> {{ t('modelLibrary.toActivate') }}
            </span>
          </footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
import { useModalAccessibility } from '../composables/useModalAccessibility.js';
const dialogRef = ref(null);
useModalAccessibility(dialogRef, { onClose: close });
import { ref, computed, nextTick, onMounted, onUnmounted, watch, reactive } from "vue";
import { listAllLLMs } from "../skills/flagship.js";
import { modelStore } from "../stores/modelStore.js";
import { selectPreferredModel } from "../config/modelDefaults.js";
import { modelPicker } from "../services/modelPicker.service.js";
import {
  computeMemoryRequirements,
  computeFitTier,
  effectiveVramBytes,
} from "../services/modelFit.service.js";
import BzCloseButton from "./BzCloseButton.vue";
import { useI18n } from "../i18n/index.js";
import { downloadSize } from "../utils/downloadPresentation.js";

const { t, number } = useI18n();

// ─────────────────────────────────────────────────────────────────────
// HARDWARE PROFILE
// ─────────────────────────────────────────────────────────────────────
const sysInfo = ref(null);
const effectiveVram = computed(() => effectiveVramBytes(sysInfo.value));
const fetchSysInfo = async () => {
  try { sysInfo.value = await window.electronAPI?.systemInformation?.(); }
  catch {}
};

// ─────────────────────────────────────────────────────────────────────
// LIST + GROUPING
// ─────────────────────────────────────────────────────────────────────
const search = ref("");
const searchInputRef = ref(null);
const availability = reactive({});
const downloading = reactive({});
const loading = reactive({});
// A row's failure, kept as a catalog key and read when drawn, so it follows the owner's language: `{ key, detail,
// download }`, where `detail` is what the system said (shown in the tip) and `download` that a retry downloads.
const failures = reactive({});
const importFailure = ref(null);
const customModels = ref([]);
const activeIndex = ref(0);
const currentFilename = computed(() => modelStore.state.current?.filename || null);

// The fit levels of src/services/modelFit.service.js, best first, and their words.
const FIT_TIERS = [0, 1, 2, 3];
const TIER_KEYS = { 0: "modelLibrary.tier0", 1: "modelLibrary.tier1", 2: "modelLibrary.tier2", 3: "modelLibrary.tier3" };
const TIER_TIPS = { 0: "modelLibrary.tier0Tip", 1: "modelLibrary.tier1Tip", 2: "modelLibrary.tier2Tip", 3: "modelLibrary.tier3Tip" };
const tierLabel = (tier) => t(TIER_KEYS[tier]);
const tierTip = (tier) => t(TIER_TIPS[tier]);

// Default: hide "Won't fit" so the user sees something useful first.
const activeTiers = ref(new Set([0, 1, 2]));
function toggleTier(tier) {
  const next = new Set(activeTiers.value);
  if (next.has(tier)) next.delete(tier); else next.add(tier);
  activeTiers.value = next;
}

const allModels = computed(() => {
  const official = listAllLLMs();
  const custom = customModels.value.map((m) => ({
    ...m,
    name: m.name || m.modelname,
    modelname: m.modelname || m.name,
    filesize: m.filesize || m.size,
    url: null,
    custom: true,
  }));

  return [...official, ...custom]
    .map((e) => {
      const m = {
        key: e.key,
        filename: e.filename,
        modelname: e.modelname || e.name,
        filesize: e.filesize || e.size,
        filesizeBytes: e.filesizeBytes,
        parameters: e.parameters,
        activeParameters: e.activeParameters,
        isMoE: e.isMoE,
        context: e.context,
        layers: e.layers,
        kvHeads: e.kvHeads,
        headDim: e.headDim,
        url: e.url,
        repo: e.repo,
        license: e.license,
        licenseUrl: e.licenseUrl,
        custom: e.custom || false,
        source: e.source || null,
        mmproj: e.mmproj || null,
        mmprojBytes: e.mmprojBytes || 0,
        draftModel: e.draftModel || null,
        specType: e.specType || null,
        specDraftNMax: e.specDraftNMax || null,
        mtp: e.mtp || false,
      };
      const mem = computeMemoryRequirements(m);
      const fit = computeFitTier(mem, sysInfo.value);
      return { ...m, mem, fitTier: fit.tier, fit };
    })
    .sort((a, b) => {
      if (a.fitTier !== b.fitTier) return a.fitTier - b.fitTier;
      const av = a.mem?.memoryGB || Number.MAX_SAFE_INTEGER;
      const bv = b.mem?.memoryGB || Number.MAX_SAFE_INTEGER;
      if (av !== bv) return av - bv;
      const as = a.filesizeBytes || Number.MAX_SAFE_INTEGER;
      const bs = b.filesizeBytes || Number.MAX_SAFE_INTEGER;
      if (as !== bs) return as - bs;
      if ((b.parameters || 0) !== (a.parameters || 0)) return (b.parameters || 0) - (a.parameters || 0);
      return a.modelname.localeCompare(b.modelname);
    });
});

const visibleModels = computed(() => {
  const q = search.value.trim().toLowerCase();
  return allModels.value.filter((m) => {
    if (!activeTiers.value.has(m.fitTier)) return false;
    if (!q) return true;
    return m.modelname.toLowerCase().includes(q) || m.filename.toLowerCase().includes(q);
  });
});

const visibleGroups = computed(() => {
  const buckets = new Map();
  for (const m of visibleModels.value) {
    if (!buckets.has(m.fitTier)) buckets.set(m.fitTier, []);
    buckets.get(m.fitTier).push(m);
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => a - b)
    .map(([tier, models]) => ({ tier, models }));
});

const activeModel = computed(() => visibleModels.value[activeIndex.value] || null);
const activeFilename = computed(() => activeModel.value?.filename || null);

function clampActiveIndex() {
  const max = visibleModels.value.length - 1;
  if (max < 0) {
    activeIndex.value = 0;
    return;
  }
  activeIndex.value = Math.min(Math.max(activeIndex.value, 0), max);
}

// ─────────────────────────────────────────────────────────────────────
// FORMATTING — keep monospace + locale-aware where it counts
// ─────────────────────────────────────────────────────────────────────
// Sizes read as every download card reads them (src/utils/downloadPresentation.js), in the owner's number format.
const sizeOf = (bytes) => downloadSize(bytes, number) || "—";
// What the model downloads: its file's bytes when known, else the size an imported model came with.
const diskOf = (model) => downloadSize(model.filesizeBytes, number) || model.filesize || "—";
// What the model takes in all, from the fit service's estimate (its file, projector and context): one source with the
// fit it is ranked by, never a typed figure. Unknown for a custom model without a size or a parameter count.
const memoryOf = (model) => (model.mem.memoryGB > 0 ? sizeOf(model.mem.memoryGB * 1e9) : "—");
// A MoE's active parameters, in billions.
const activeOf = (model) => t("modelLibrary.billions", {
  n: number((model.activeParameters || model.parameters || 0) / 1e9, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
});
const percentOf = (value) => number((value || 0) / 100, { style: "percent" });

// Show only the meaningful tail of the GGUF filename (last 38 chars
// truncated mid-string). Filenames are hashes — full paths add noise.
const shortFilename = (name) => {
  if (!name) return "";
  if (name.length <= 42) return name;
  return name.slice(0, 18) + "…" + name.slice(-22);
};

const rowStatusClass = (model) => ({
  "bz-row__status--current":   currentFilename.value === model.filename,
  "bz-row__status--ready":     currentFilename.value !== model.filename && availability[model.filename],
  "bz-row__status--available": currentFilename.value !== model.filename && !availability[model.filename] && model.fitTier !== 3,
  "bz-row__status--unfit":     model.fitTier === 3,
});

// Why the model fits as it does, in the owner's words, its figures as sizes.
const fitReason = (model) => {
  const figures = Object.fromEntries(Object.entries(model.fit.figures || {}).map(([name, bytes]) => [name, sizeOf(bytes)]));
  return t(`modelLibrary.${model.fit.key}`, figures);
};
const rowStatus = (model) => {
  if (currentFilename.value === model.filename) return t("modelLibrary.statusLoaded");
  if (availability[model.filename]) return t("modelLibrary.statusReady");
  if (downloading[model.filename] != null) return t("modelLibrary.statusDownloading", { percent: percentOf(downloading[model.filename]) });
  if (failures[model.filename]?.download) return t("modelLibrary.statusFailed");
  return t("modelLibrary.statusAvailable");
};
const rowAriaLabel = (model) => t("modelLibrary.rowLabel", {
  name: model.modelname, disk: diskOf(model), memory: memoryOf(model), fit: tierLabel(model.fitTier), status: rowStatus(model),
});
const failureText = (filename) => (failures[filename] ? t(failures[filename].key) : "");
// What the system said, without the IPC wrapper Electron puts around it.
const detailOf = (error) => String(error?.message || error || "").replace(/^Error invoking remote method '[^']+': (Error: )?/, "") || null;

const downloadSucceeded = (result) => {
  if (result === true) return true;
  if (!result || result.canceled || result.error) return false;
  return !!result.savedPath;
};

// ─────────────────────────────────────────────────────────────────────
// AVAILABILITY + ACTIONS
// ─────────────────────────────────────────────────────────────────────
async function refreshCustomModels() {
  try {
    customModels.value = await window.electronAPI?.listCustomModels?.() || [];
  } catch {
    customModels.value = [];
  }
}

async function refreshAvailability() {
  await refreshCustomModels();
  for (const m of allModels.value) {
    try {
      availability[m.filename] = await window.electronAPI?.checkModel?.(m.filename);
    } catch {
      availability[m.filename] = false;
    }
  }
}

let _unsubProgress = null;

async function onDownload(model) {
  if (!window.electronAPI?.downloadModel) return;
  if (!model.url) {
    failures[model.filename] = { key: "modelLibrary.localOnly", detail: null, download: false };
    return;
  }
  modelStore.setPreferred(model);
  downloading[model.filename] = 0;
  delete failures[model.filename];
  try {
    const result = await window.electronAPI.downloadModel(model.url, model.filename);
    if (downloadSucceeded(result)) {
      availability[model.filename] = true;
    } else if (!result?.canceled) {
      // A download the owner stopped is not a failure: the row offers Download again.
      failures[model.filename] = { key: "modelLibrary.downloadFailed", detail: detailOf(result?.error), download: true };
    }
  } catch (error) {
    failures[model.filename] = { key: "modelLibrary.downloadFailed", detail: detailOf(error), download: true };
  } finally {
    delete downloading[model.filename];
  }
}

async function onCancelDownload(model) {
  if (!window.electronAPI?.cancelModelDownload) return;
  await window.electronAPI.cancelModelDownload(model.filename);
}

async function onImportCustomModel() {
  if (!window.electronAPI?.importLocalModel) return;
  importFailure.value = null;
  let result;
  try {
    result = await window.electronAPI.importLocalModel();
  } catch (error) {
    result = { error: detailOf(error) || true };
  }
  if (!result || result.canceled) return;
  if (result.error) {
    importFailure.value = { detail: typeof result.error === "string" ? result.error : null };
    return;
  }
  await refreshCustomModels();
  await nextTick();
  availability[result.filename] = true;
  search.value = result.modelname || result.name || result.filename;
  const idx = visibleModels.value.findIndex((m) => m.filename === result.filename);
  if (idx >= 0) activeIndex.value = idx;
}

async function onLoad(model) {
  if (!window.electronAPI?.loadModel) return;
  if (model.fitTier === 3) return; // can't fit — block silently
  loading[model.filename] = true;
  delete failures[model.filename];
  try {
    await window.electronAPI.loadModel({
      modelname: model.modelname,
      filename: model.filename,
      url: model.url,
      parameters: model.parameters,
      activeParameters: model.activeParameters,
      isMoE: model.isMoE,
      context: model.context,
      mmproj: model.mmproj || null,
      draftModel: model.draftModel || null,
      specType: model.specType || null,
      specDraftNMax: model.specDraftNMax || null,
      mtp: model.mtp || false,
      custom: model.custom || false,
      license: model.license || null,
      licenseUrl: model.licenseUrl || null,
    });
    modelStore.setPreferred(model);
    modelStore.setCurrent(model);
    // Loaded: hand the model to the caller and close the picker.
    modelPicker._resolve(model);
  } catch (e) {
    console.error("[ModelPicker] Load failed:", e);
    // Stay open on failure so the reason is visible next to the model.
    failures[model.filename] = { key: "modelLibrary.loadFailed", detail: detailOf(e), download: false };
  } finally {
    loading[model.filename] = false;
  }
}

async function onDelete(model) {
  if (!window.electronAPI?.deleteModel) return;
  if (!confirm(t("modelLibrary.confirmDelete", { name: model.modelname }))) return;
  delete failures[model.filename];
  try {
    await window.electronAPI.deleteModel(model.filename);
  } catch (error) {
    failures[model.filename] = { key: "modelLibrary.deleteFailed", detail: detailOf(error), download: false };
    return;
  }
  availability[model.filename] = false;
  if (model.custom) await refreshCustomModels();
}

// Single-click row activation: download if missing, load if ready,
// noop if it's already loaded or won't fit. Mirrors the per-row CTA
// so accidental misclicks land on the right action regardless.
function onActivate(model) {
  if (model.fitTier === 3) return;
  if (currentFilename.value === model.filename) return;
  if (downloading[model.filename] != null) return;
  if (availability[model.filename]) onLoad(model);
  else if (downloading[model.filename] == null) onDownload(model);
}

function setActiveModel(model) {
  const idx = visibleModels.value.findIndex((m) => m.filename === model.filename);
  if (idx >= 0) activeIndex.value = idx;
}

function close() {
  modelPicker.hide();
}

function onKey(e) {
  if (!modelPicker.state.open) return;
  if (e.key === "Escape") {
    e.preventDefault();
    close();
  } else if (e.key === "ArrowDown") {
    e.preventDefault();
    activeIndex.value = Math.min(activeIndex.value + 1, visibleModels.value.length - 1);
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    activeIndex.value = Math.max(activeIndex.value - 1, 0);
  } else if (e.key === "Home") {
    e.preventDefault();
    activeIndex.value = 0;
  } else if (e.key === "End") {
    e.preventDefault();
    activeIndex.value = Math.max(visibleModels.value.length - 1, 0);
  } else if (e.key === "Enter") {
    const tag = document.activeElement?.tagName?.toLowerCase();
    if (tag === "button" || tag === "textarea" || tag === "select") return;
    e.preventDefault();
    if (activeModel.value) onActivate(activeModel.value);
  }
}

// ─────────────────────────────────────────────────────────────────────
// LIFECYCLE
// ─────────────────────────────────────────────────────────────────────
watch(
  () => modelPicker.state.open,
  (open) => {
    if (!open) return;
    fetchSysInfo();
    setTimeout(fetchSysInfo, 1500);
    refreshAvailability();
    const preferred = selectPreferredModel(visibleModels.value, currentFilename.value || modelStore.state.preferredFilename);
    activeIndex.value = Math.max(0, visibleModels.value.findIndex(model => model.filename === preferred?.filename));
    nextTick(() => searchInputRef.value?.focus?.());
  },
);

watch(visibleModels, clampActiveIndex);

onMounted(() => {
  window.addEventListener("keydown", onKey);
  _unsubProgress = window.electronAPI?.onDownloadProgress?.((_event, data) => {
    if (data?.filename && downloading[data.filename] !== undefined) {
      downloading[data.filename] = Math.round((data.percent || 0) * 100);
    }
  });
});

onUnmounted(() => {
  window.removeEventListener("keydown", onKey);
  if (_unsubProgress) { try { _unsubProgress(); } catch {} _unsubProgress = null; }
});
</script>

<style scoped>
/* ════════════════════════════════════════════════════════════════════
   LLM MODEL PICKER  ·  Refreshed against /DESIGN.md
   Editorial layout × purple-monochrome × monospace data.
   No glassmorphism; one cinematic transition; one brand moment
   (the Loaded pill).
   ════════════════════════════════════════════════════════════════════ */

.bz-picker {
  position: fixed;
  inset: 0;
  z-index: var(--bz-z-modal);
  background: var(--bz-overlay);
  display: flex;
  padding: var(--bz-space-5);
}

.bz-picker__shell {
  flex: 1;
  background: var(--bz-card);
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-r-lg);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-shadow: var(--bz-elev-3);
}

/* ─── Header ──────────────────────────────────────────────────── */
.bz-picker__header {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: start;
  gap: var(--bz-space-6);
  padding: var(--bz-space-6) var(--bz-space-7);
  border-bottom: 1px solid var(--bz-border);
}

.bz-picker__heading .bz-eyebrow {
  margin: 0 0 var(--bz-space-2) 0;
}
.bz-picker__heading h1 {
  margin: 0;
  color: var(--bz-fg);
}
.bz-picker__subhead {
  margin: var(--bz-space-3) 0 0 0;
  max-width: 60ch;
  color: var(--bz-fg-mid);
}

.bz-hw {
  min-width: 240px;
  padding: var(--bz-space-3) var(--bz-space-4);
  background: var(--bz-canvas);
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-r);
  display: grid;
  gap: var(--bz-space-2);
}
.bz-hw__row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: var(--bz-space-3);
}
.bz-hw__row .bz-eyebrow { white-space: nowrap; }
.bz-hw__value {
  color: var(--bz-fg);
  font-size: var(--bz-size-meta);
  text-align: right;
  max-width: 14em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bz-picker__close { align-self: start; }
.bz-row__error { color: var(--bz-danger); overflow-wrap: anywhere; }
.bz-picker__notice { flex-basis: 100%; margin: 0; color: var(--bz-danger); }

/* ─── Toolbar ─────────────────────────────────────────────────── */
.bz-picker__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--bz-space-4);
  padding: var(--bz-space-4) var(--bz-space-7);
  border-bottom: 1px solid var(--bz-border);
}

.bz-search {
  flex: 1 1 320px;
  position: relative;
  display: flex;
  align-items: center;
  background: var(--bz-canvas);
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-r);
  padding: 0 var(--bz-space-3);
  height: 40px;
  transition: border-color var(--bz-dur-fast) var(--bz-ease-out);
}
.bz-search:focus-within { border-color: var(--bz-border-brand); }
.bz-search__icon {
  font-size: var(--bz-size-h3) !important;
  color: var(--bz-fg-low);
  margin-right: var(--bz-space-2);
}
.bz-search__input {
  flex: 1;
  background: transparent;
  border: 0;
  outline: 0;
  color: var(--bz-fg);
  font-family: var(--bz-font-body);
  font-size: var(--bz-size-body);
}
.bz-search__input::placeholder { color: var(--bz-fg-low); }
.bz-search__count { margin-left: var(--bz-space-3); white-space: nowrap; }

.bz-filters {
  display: flex;
  gap: var(--bz-space-2);
  flex-wrap: wrap;
}

.bz-picker__import {
  display: inline-flex;
  align-items: center;
  gap: var(--bz-space-2);
  white-space: nowrap;
}

.bz-picker__import .material-symbols-outlined {
  font-size: var(--bz-size-h3) !important;
}

.bz-chip {
  display: inline-flex;
  align-items: center;
  gap: var(--bz-space-2);
  height: 32px;
  padding: 0 var(--bz-space-3);
  background: var(--bz-canvas);
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-r-pill);
  color: var(--bz-fg-mid);
  font-size: var(--bz-size-meta);
  cursor: pointer;
  transition:
    background var(--bz-dur-fast) var(--bz-ease-out),
    border-color var(--bz-dur-fast) var(--bz-ease-out),
    color var(--bz-dur-fast) var(--bz-ease-out);
}
.bz-chip:hover { color: var(--bz-fg); border-color: var(--bz-border-strong); }
.bz-chip--on {
  background: var(--bz-purple-soft);
  border-color: var(--bz-border-brand);
  color: var(--bz-fg);
}
.bz-chip__dot {
  width: 6px;
  height: 6px;
  border-radius: var(--bz-r-pill);
  background: var(--bz-fg-low);
}
.bz-chip__dot--t0 { background: var(--bz-emerald-500); }
.bz-chip__dot--t1 { background: var(--bz-warning); }
.bz-chip__dot--t2 { background: var(--bz-info); }
.bz-chip__dot--t3 { background: var(--bz-danger); }

/* ─── Body / Groups ───────────────────────────────────────────── */
.bz-picker__body {
  flex: 1;
  overflow-y: auto;
  padding: var(--bz-space-5) var(--bz-space-7) var(--bz-space-7);
}

.bz-group + .bz-group { margin-top: var(--bz-space-7); }

.bz-group__head {
  display: flex;
  align-items: center;
  gap: var(--bz-space-3);
  margin-bottom: var(--bz-space-4);
  padding-bottom: var(--bz-space-3);
  border-bottom: 1px solid var(--bz-border);
}
.bz-group__dot {
  width: 8px; height: 8px;
  border-radius: var(--bz-r-pill);
}
.bz-group__dot--t0 { background: var(--bz-emerald-500); }
.bz-group__dot--t1 { background: var(--bz-warning); }
.bz-group__dot--t2 { background: var(--bz-info); }
.bz-group__dot--t3 { background: var(--bz-danger); }
.bz-group__count { margin-left: auto; }

.bz-rows { display: flex; flex-direction: column; gap: var(--bz-space-2); }

/* ─── Row ─────────────────────────────────────────────────────── */
.bz-row {
  display: grid;
  grid-template-columns: 8px minmax(0, 1.4fr) minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--bz-space-5);
  padding: var(--bz-space-4) var(--bz-space-5);
  background: var(--bz-canvas);
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-r);
  cursor: pointer;
  transition:
    background var(--bz-dur-fast) var(--bz-ease-out),
    border-color var(--bz-dur-fast) var(--bz-ease-out);
}
.bz-row:hover {
  background: var(--bz-raised);
  border-color: var(--bz-border-strong);
}
.bz-row:focus-visible,
.bz-row--highlighted {
  outline: none;
  border-color: var(--bz-border-brand);
  box-shadow: 0 0 0 1px var(--bz-border-brand);
}
.bz-row--current {
  border-color: var(--bz-border-brand);
  background: var(--bz-purple-soft);
}
.bz-row--unfit {
  cursor: not-allowed;
  opacity: 0.55;
}
.bz-row--unfit:hover { background: var(--bz-canvas); }

/* Status dot — leftmost column. Color = state at a glance. */
.bz-row__status {
  width: 8px; height: 8px;
  border-radius: var(--bz-r-pill);
  background: var(--bz-fg-faint);
  align-self: center;
  justify-self: center;
}
.bz-row__status--current   { background: var(--bz-purple-300); box-shadow: 0 0 0 4px var(--bz-purple-soft); }
.bz-row__status--ready     { background: var(--bz-emerald-500); }
.bz-row__status--available { background: var(--bz-fg-low); }
.bz-row__status--unfit     { background: var(--bz-danger); }

/* Title block */
.bz-row__title {
  display: flex;
  flex-direction: column;
  gap: var(--bz-space-1);
  min-width: 0;
}
.bz-row__title .bz-h3 {
  color: var(--bz-fg);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.bz-row__meta { color: var(--bz-fg-low); }

/* Stats */
.bz-row__stats {
  display: flex;
  gap: var(--bz-space-5);
  align-items: baseline;
  flex-wrap: wrap;
}
.bz-stat {
  display: flex;
  flex-direction: column;
  gap: var(--bz-space-1);
  min-width: 60px;
}
.bz-stat .bz-mono { color: var(--bz-fg); }

/* Action column */
.bz-row__action {
  display: flex;
  align-items: center;
  gap: var(--bz-space-2);
  justify-content: flex-end;
}

/* ─── Loaded brand moment ────────────────────────────────────── */
.bz-loaded-pill {
  display: inline-flex;
  align-items: center;
  gap: var(--bz-space-2);
  padding: var(--bz-space-1) var(--bz-space-3);
  background: var(--bz-gradient-brand);
  color: var(--bz-on-accent);
  border-radius: var(--bz-r-pill);
  font-size: var(--bz-size-micro);
  letter-spacing: var(--bz-track-eyebrow);
  text-transform: uppercase;
  font-weight: var(--bz-weight-regular);
}
.bz-loaded-pill__dot {
  width: 6px; height: 6px;
  border-radius: var(--bz-r-pill);
  background: #fff;
}

/* ─── Buttons ─────────────────────────────────────────────────── */
.bz-btn {
  height: 36px;
  padding: 0 var(--bz-space-4);
  background: transparent;
  border: 1px solid var(--bz-border-strong);
  color: var(--bz-fg);
  border-radius: var(--bz-r);
  font-family: var(--bz-font-body);
  font-size: var(--bz-size-body);
  cursor: pointer;
  position: relative;
  overflow: hidden;
  transition:
    background var(--bz-dur-fast) var(--bz-ease-out),
    border-color var(--bz-dur-fast) var(--bz-ease-out),
    color var(--bz-dur-fast) var(--bz-ease-out);
}
.bz-btn:hover:not(:disabled) {
  background: var(--bz-raised);
  border-color: var(--bz-purple-300);
}
.bz-btn:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}
.bz-btn--primary {
  background: var(--bz-purple-500);
  border-color: var(--bz-purple-500);
  color: var(--bz-on-accent);
}
.bz-btn--primary:hover:not(:disabled) {
  filter: brightness(1.08);
  border-color: var(--bz-purple-300);
}
.bz-btn--ghost { background: var(--bz-canvas); }
.bz-btn--running { padding-bottom: var(--bz-space-1); }
.bz-btn__progress {
  position: absolute;
  left: 0; right: 0; bottom: 0;
  height: 2px;
  border-radius: 0 0 var(--bz-r) var(--bz-r);
}

.bz-iconbtn {
  width: 36px; height: 36px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: 1px solid var(--bz-border);
  color: var(--bz-fg-mid);
  border-radius: var(--bz-r);
  cursor: pointer;
  transition: background var(--bz-dur-fast), color var(--bz-dur-fast);
}
.bz-iconbtn:hover {
  background: var(--bz-raised);
  color: var(--bz-fg);
  border-color: var(--bz-border-strong);
}
.bz-iconbtn .material-symbols-outlined { font-size: var(--bz-size-h3) !important; }

.bz-row__delete:hover {
  color: var(--bz-danger);
  border-color: var(--bz-danger-soft);
}

/* ─── Empty state ─────────────────────────────────────────────── */
.bz-empty {
  text-align: center;
  padding: var(--bz-space-8) var(--bz-space-5);
  color: var(--bz-fg-mid);
}
.bz-empty .bz-h2 { color: var(--bz-fg); margin-bottom: var(--bz-space-3); }

/* ─── Footer ──────────────────────────────────────────────────── */
.bz-picker__footer {
  padding: var(--bz-space-3) var(--bz-space-7);
  border-top: 1px solid var(--bz-border);
  text-align: center;
  color: var(--bz-fg-low);
}

/* ─── Modal transition (one motion language) ────────────────── */
.bz-modal-enter-active,
.bz-modal-leave-active {
  transition:
    opacity var(--bz-dur-base) var(--bz-ease-out),
    transform var(--bz-dur-base) var(--bz-ease-out);
}
.bz-modal-enter-from,
.bz-modal-leave-to {
  opacity: 0;
  transform: scale(0.97);
}

/* ─── Responsive ─────────────────────────────────────────────── */
@media (max-width: 960px) {
  /* The close button stays top right; the hardware reads in one line below the title. */
  .bz-picker__header {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .bz-picker__close { grid-column: 2; grid-row: 1; }
  .bz-hw {
    grid-column: 1 / -1;
    grid-row: 2;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--bz-space-4);
  }
  .bz-hw__row {
    flex-direction: column;
    align-items: flex-start;
    gap: var(--bz-space-1);
  }
  .bz-hw__value { text-align: left; max-width: 100%; }
  .bz-row {
    grid-template-columns: 8px 1fr auto;
  }
  .bz-row__stats { display: none; }
}
/* In a short window the header and filters scroll away with the list, so the list is never a sliver. */
@media (max-height: 760px) {
  .bz-picker__shell { overflow-y: auto; }
  .bz-picker__body { flex: none; overflow: visible; }
}
</style>
