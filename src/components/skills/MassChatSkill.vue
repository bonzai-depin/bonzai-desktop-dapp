<template>
  <!-- When fullscreen is active the whole screen is teleported to <body>, so no ancestor
       transform collapses the fixed layer. Every label comes from the catalog (`massChatScreen.*`). -->
  <Teleport to="body" :disabled="!isFullscreen">
    <div class="mass-chat-skill" :class="{ 'is-fullscreen': isFullscreen }" data-i18n-skip>
      <div class="mass-page">
        <!-- Where the comparison stands: its state, its figures, and what is said before the question leaves. -->
        <section class="mass-head">
          <div class="mass-standing">
            <p class="mass-state" :class="`is-${standing.tone}`" role="status">
              <span class="material-symbols-outlined" :class="{ 'mass-spin': isRunning }" aria-hidden="true">{{ standing.icon }}</span>
              <strong>{{ standing.title }}</strong>
            </p>
            <p v-if="standing.text" class="mass-now">{{ standing.text }}</p>
          </div>
          <div class="mass-tools">
            <button
              v-tip="$t('massChatScreen.libraryTip')"
              type="button"
              class="mass-tool"
              :class="{ 'is-on': showLibrary }"
              :aria-label="$t('massChatScreen.library')"
              :aria-expanded="showLibrary"
              @click="showLibrary = !showLibrary"
            ><span class="material-symbols-outlined" aria-hidden="true">library_books</span></button>
            <button
              v-tip="isFullscreen ? $t('massChatScreen.fullscreenExit') : $t('massChatScreen.fullscreenEnter')"
              type="button"
              class="mass-tool"
              :aria-label="isFullscreen ? $t('massChatScreen.fullscreenExit') : $t('massChatScreen.fullscreenEnter')"
              @click="isFullscreen = !isFullscreen"
            ><span class="material-symbols-outlined" aria-hidden="true">{{ isFullscreen ? 'fullscreen_exit' : 'fullscreen' }}</span></button>
          </div>
          <dl v-if="figures.length" class="mass-figures">
            <div v-for="figure in figures" :key="figure.key" v-tip="$t(figure.tipKey)" class="mass-figure" tabindex="0">
              <dd><b class="bz-metric">{{ figure.value }}</b></dd>
              <dt>{{ $t(figure.key) }}</dt>
            </div>
          </dl>
          <!-- Said before the question leaves this device, not after. -->
          <p v-if="remoteModel" class="mass-notice is-warning" role="status">
            <span class="material-symbols-outlined" aria-hidden="true">cloud_upload</span>
            <span>{{ $t('massChatScreen.remoteNotice', { model: remoteModel }) }}</span>
          </p>
          <p v-if="runError" class="mass-notice is-warning" role="alert">
            <span class="material-symbols-outlined" aria-hidden="true">warning</span>
            <span>{{ runError }}</span>
          </p>
        </section>

        <!-- Saved questions, kept on this device -->
        <section v-if="showLibrary" class="mass-section">
          <header class="mass-section__head">
            <h3>{{ $t('massChatScreen.library') }}</h3>
          </header>
          <p v-if="!savedPrompts.length" class="mass-help">{{ $t('massChatScreen.libraryEmpty') }}</p>
          <ul v-else class="mass-rows">
            <li v-for="(p, i) in savedPrompts" :key="p.id" class="mass-line mass-line--saved">
              <button v-tip="$t('massChatScreen.savedLoadTip')" type="button" class="mass-saved" @click="loadSavedPrompt(p)">
                <span class="mass-saved__text">{{ excerpt(p.prompt) }}</span>
                <small>{{ $d(p.savedAt, { dateStyle: 'medium' }) }} · {{ $t('massChatScreen.savedModels', { count: p.models?.length || 0 }) }}</small>
              </button>
              <button
                v-tip="$t('massChatScreen.savedDelete')"
                type="button"
                class="mass-tool"
                :aria-label="$t('massChatScreen.savedDelete')"
                @click.stop="deleteSavedPrompt(i)"
              ><span class="material-symbols-outlined" aria-hidden="true">delete</span></button>
            </li>
          </ul>
        </section>

        <!-- The models that can answer: only those on this device. One that is not downloaded is a download
             requirement of the workflow, listed by its parent, never a dead choice here. -->
        <section v-if="availableModels.length" class="mass-section">
          <header class="mass-section__head">
            <h3 id="mass-models-title">{{ $t('massChatScreen.models') }}</h3>
            <p v-tip="$t('massChatScreen.selectedTip')" class="mass-count" tabindex="0">
              <b class="bz-metric">{{ selectedModels.length }}</b>
              <span>{{ $t('massChatScreen.selectedOf', { total: availableModels.length }) }}</span>
            </p>
            <div class="mass-row">
              <button v-if="!allSelected" type="button" class="bz-btn bz-btn--ghost" @click="selectAll">{{ $t('massChatScreen.selectAll') }}</button>
              <button v-if="selectedModels.length" type="button" class="bz-btn bz-btn--ghost" @click="clearSelection">{{ $t('massChatScreen.clearSelection') }}</button>
            </div>
          </header>
          <!-- The column names and the rows they name, one table. -->
          <div class="mass-table">
            <div class="mass-line mass-line--model mass-line--cols" aria-hidden="true">
              <span></span>
              <span>{{ $t('massChatScreen.colModel') }}</span>
              <span v-tip="$t('massChatScreen.colParamsTip')">{{ $t('massChatScreen.colParams') }}</span>
              <span v-tip="$t('massChatScreen.colContextTip')">{{ $t('massChatScreen.colContext') }}</span>
              <span v-tip="$t('massChatScreen.colSizeTip')">{{ $t('massChatScreen.colSize') }}</span>
            </div>
            <div class="mass-models" role="group" aria-labelledby="mass-models-title">
              <label
                v-for="m in availableModels"
                :key="m.filename"
                class="mass-line mass-line--model"
                :class="{ 'is-selected': selectedModels.includes(m.filename) }"
              >
                <input v-model="selectedModels" type="checkbox" :value="m.filename" />
                <strong>{{ m.modelname }}</strong>
                <span>{{ paramsText(m) }}</span>
                <span>{{ contextText(m) }}</span>
                <span>{{ sizeText(m) }}</span>
              </label>
            </div>
          </div>
        </section>

        <!-- The question, asked once -->
        <section v-if="availableModels.length" class="mass-section">
          <header class="mass-section__head">
            <h3><label for="mass_prompt">{{ $t('massChatScreen.question') }}</label></h3>
          </header>
          <textarea
            id="mass_prompt"
            v-model="prompt"
            v-tip="isRunning ? $t('massChatScreen.questionLockedTip') : ''"
            :disabled="isRunning"
            class="mass-input"
            rows="3"
            :placeholder="$t('massChatScreen.questionPlaceholder')"
          ></textarea>
          <div class="mass-row mass-row--run">
            <p class="mass-help">{{ $t('massChatScreen.settingsLine') }}</p>
            <button
              v-if="prompt.trim()"
              v-tip="$t('massChatScreen.saveQuestionTip')"
              type="button"
              class="mass-tool"
              :aria-label="$t('massChatScreen.saveQuestion')"
              @click="saveCurrentPrompt"
            ><span class="material-symbols-outlined" aria-hidden="true">bookmark_add</span></button>
            <button
              v-tip="runTip"
              type="button"
              class="bz-btn bz-btn--primary"
              :disabled="isRunning || !prompt.trim() || selectedModels.length === 0"
              :aria-busy="isRunning"
              @click="runMassChat"
            >
              <span class="material-symbols-outlined" :class="{ 'mass-spin': isRunning }" aria-hidden="true">{{ isRunning ? 'progress_activity' : 'play_arrow' }}</span>
              {{ runLabel }}
            </button>
          </div>
        </section>

        <!-- The answers, side by side -->
        <section v-if="results.length > 0" class="mass-section">
          <header class="mass-section__head">
            <h3>{{ $t('massChatScreen.answers') }}</h3>
            <div class="mass-row">
              <button v-tip="$t('massChatScreen.exportTip')" type="button" class="bz-btn bz-btn--ghost" @click="exportMarkdown">
                <span class="material-symbols-outlined" aria-hidden="true">download</span>
                {{ $t('massChatScreen.export') }}
              </button>
            </div>
          </header>
          <div class="mass-answers" :style="gridStyle">
            <article v-for="r in results" :key="r.filename" class="mass-answer" :class="`is-${r.status}`">
              <!-- Named by the model that wrote the answer: with a remote source on, that is the remote model. -->
              <header class="mass-answer__head">
                <div class="mass-answer__who">
                  <strong>{{ answerer(r) }}</strong>
                  <small v-if="r.answeredBy">{{ $t('massChatScreen.inPlaceOf', { model: r.modelname }) }}</small>
                </div>
                <span v-tip="$t(statusMark(r).tipKey)" class="mass-mark" tabindex="0">
                  <span class="material-symbols-outlined" :class="{ 'mass-spin': r.status === 'running' }" aria-hidden="true">{{ statusMark(r).icon }}</span>
                  {{ $t(statusMark(r).key) }}
                </span>
              </header>
              <!-- Speed and time on this device mean nothing for an answer written elsewhere. -->
              <dl v-if="r.status === 'done' && !r.answeredBy" class="mass-figures mass-figures--answer">
                <div v-tip="$t('massChatScreen.speedTip')" class="mass-figure" tabindex="0">
                  <dd><b class="bz-metric">{{ speedText(r) }}</b><span>{{ $t('massChatScreen.unitSpeed') }}</span></dd>
                  <dt>{{ $t('massChatScreen.speed') }}</dt>
                </div>
                <div v-tip="$t('massChatScreen.durationTip')" class="mass-figure" tabindex="0">
                  <dd><b class="bz-metric">{{ durationText(r) }}</b><span>{{ $t('massChatScreen.unitSeconds') }}</span></dd>
                  <dt>{{ $t('massChatScreen.duration') }}</dt>
                </div>
              </dl>
              <!-- Said in the screen's language; the engine's own words wait in the tooltip. -->
              <p v-if="r.status === 'error'" v-tip="r.errorDetail || ''" class="mass-notice is-error" role="alert" :tabindex="r.errorDetail ? 0 : null">
                <span class="material-symbols-outlined" aria-hidden="true">error</span>
                <span>{{ r.error }}</span>
              </p>
              <template v-else>
                <p v-if="!r.response && r.status === 'running'" class="mass-help">{{ $t('massChatScreen.writing') }}</p>
                <vue-markdown v-else-if="r.response" :source="r.response" class="mass-text" />
                <p v-if="r.imageError" v-tip="r.imageErrorDetail || ''" class="mass-notice is-warning" :tabindex="r.imageErrorDetail ? 0 : null">
                  <span class="material-symbols-outlined" aria-hidden="true">warning</span>
                  <span>{{ r.imageError }}</span>
                </p>
                <img v-if="r.imageUrl" :src="r.imageUrl" class="mass-image" :alt="$t('massChatScreen.illustrationAlt')" />
              </template>
            </article>
          </div>
        </section>
      </div>
    </div>
  </Teleport>
</template>

<script>
import { ref, computed, onMounted, onBeforeUnmount } from "vue";
import VueMarkdown from "vue-markdown-render";
import { listAllLLMs } from "../../skills/flagship.js";
import { startGeneration, stopGeneration } from "../../stores/generationStore.js";
import { i18n } from "../../i18n/index.js";
import { vTip } from "../../services/company/guide/tooltip.js";
import { screenError, responseFailure, failureText, failureDetail } from "./serviceError.js";
import { taskCall } from "../../services/heldRun.js";

// How each state of a model's turn is marked, and what the mark means.
const STATUS_MARKS = {
  pending: { icon: "schedule", key: "massChatScreen.statusQueued", tipKey: "massChatScreen.statusQueuedTip" },
  running: { icon: "progress_activity", key: "massChatScreen.statusRunning", tipKey: "massChatScreen.statusRunningTip" },
  done: { icon: "check_circle", key: "massChatScreen.statusDone", tipKey: "massChatScreen.statusDoneTip" },
  error: { icon: "error", key: "massChatScreen.statusError", tipKey: "massChatScreen.statusErrorTip" },
};

const PROMPT_LIBRARY_KEY = "bonzai.mass-chat.library";
const VOTE_KEY = "bonzai.mass-chat.votes";
const MAX_LIBRARY = 100;

const API_BASE =
  (typeof process !== "undefined" && process.env?.VITE_API_BASE) ||
  (window?.electronAPI?.env && window.electronAPI.env.API_BASE) ||
  "http://127.0.0.1:65000";

// Build a plain-object LLM spec from a flagship catalog entry. Keeping this
// as a standalone factory (rather than passing reactive model refs directly
// over IPC) is what prevents the "object could not be cloned" error — Vue
// reactive proxies are not structuredClone-able.
function specFromCatalog(entry) {
  return {
    filename: entry.filename,
    url: entry.url,
    filesizeBytes: entry.filesizeBytes,
    parameters: entry.parameters,
    context: entry.context,
    // Human-readable fields included for the loader's metadata pass.
    modelname: entry.name,
  };
}

export default {
  name: "MassChatSkill",
  components: { VueMarkdown },
  directives: { tip: vTip },
  props: {
    skill: { type: Object, default: null },
    // Set when the screen works on a company task: every request names the task's team.
    companyTask: { type: Object, default: null },
  },
  emits: ['status-update', 'result-created'],
  setup(props, { emit }) {
    const isFullscreen = ref(false);
    const showLibrary = ref(false);
    const prompt = ref("");
    const selectedModels = ref([]);
    const results = ref([]);
    const isRunning = ref(false);
    const runError = ref("");
    const generateImages = ref(false);
    const savedPrompts = ref([]);
    const votes = ref({});

    // Only the LLMs currently downloaded on disk. Undownloaded models
    // are hidden — the standard SmartAgent download banner handles gaps.
    const availableModels = ref([]);
    // Whether the device has been looked at yet: until then "no model" would be a guess.
    const catalogChecked = ref(false);

    // ─── Catalog + library loading ───────────────────────────────────────
    const hydrateCatalog = async () => {
      const catalog = listAllLLMs();
      const checks = await Promise.all(
        catalog.map(async (entry) => {
          try {
            const r = await window.electronAPI?.checkModel?.(entry.filename);
            return r?.exists || r === true ? entry : null;
          } catch {
            return null;
          }
        }),
      );
      const ready = checks.filter(Boolean).map((entry) => ({
        filename: entry.filename,
        modelname: entry.name,
        url: entry.url,
        filesize: entry.size,
        filesizeBytes: entry.filesizeBytes,
        parameters: entry.parameters,
        context: entry.context,
      }));
      // Sort by size ascending (fastest first).
      ready.sort((a, b) => (a.filesizeBytes || 0) - (b.filesizeBytes || 0));
      availableModels.value = ready;
      catalogChecked.value = true;
    };

    const loadLibrary = async () => {
      try {
        const saved = await window.electronAPI?.store?.get(
          PROMPT_LIBRARY_KEY,
          [],
        );
        savedPrompts.value = Array.isArray(saved) ? saved : [];
      } catch {
        savedPrompts.value = [];
      }
      try {
        const v = await window.electronAPI?.store?.get(VOTE_KEY, {});
        votes.value = v && typeof v === "object" ? v : {};
      } catch {
        votes.value = {};
      }
    };

    const gridStyle = computed(() => {
      const n = Math.max(1, results.value.length);
      const cols = isFullscreen.value ? Math.min(3, n) : Math.min(2, n);
      return { "--mass-cols": cols };
    });

    // ─── What the screen says ────────────────────────────────────────────
    // When remote routing is on, the questions go to that model instead of the local ones: said before they leave.
    const remoteModel = ref("");
    const readRemote = (status) => { remoteModel.value = status?.active ? String(status.model || "").trim() || "OpenRouter" : ""; };
    // The model that wrote an answer: the remote one when the question went there, otherwise the one selected.
    const answerer = (r) => r.answeredBy || r.modelname;
    // A model counts as answered once its turn is over with a text, not while it is still writing.
    const answered = computed(() => results.value.filter((r) => r.status === "done").length);
    const failed = computed(() => results.value.filter((r) => r.status === "error").length);
    const standing = computed(() => {
      const total = results.value.length;
      if (isRunning.value) {
        const index = results.value.findIndex((r) => r.status === "running");
        return {
          tone: "run", icon: "progress_activity", title: i18n.t("massChatScreen.stateRunning"),
          text: index >= 0 ? i18n.t("massChatScreen.nowRunning", { model: answerer(results.value[index]), index: index + 1, total }) : i18n.t("massChatScreen.nowStarting"),
        };
      }
      if (total) {
        // The counts are the figures below; the sentence says where to read the rest.
        if (answered.value === total) {
          // Speed and time on this device are only promised for answers written on it.
          const remote = results.value.every((r) => r.answeredBy) ? results.value[0].answeredBy : "";
          return { tone: "ok", icon: "check_circle", title: i18n.t("massChatScreen.stateDone"), text: remote ? i18n.t("massChatScreen.nowDoneRemote", { model: remote }) : i18n.t("massChatScreen.nowDone") };
        }
        if (answered.value) return { tone: "warn", icon: "error", title: i18n.t("massChatScreen.statePartial"), text: i18n.t("massChatScreen.nowPartial") };
        return { tone: "fail", icon: "error", title: i18n.t("massChatScreen.stateFailed"), text: i18n.t("massChatScreen.nowFailed") };
      }
      if (!catalogChecked.value) return { tone: "idle", icon: "hourglass_empty", title: i18n.t("massChatScreen.stateChecking"), text: "" };
      // A missing model is the workflow's download requirement, listed by its parent: this only points there.
      if (!availableModels.value.length) return { tone: "idle", icon: "download", title: i18n.t("massChatScreen.stateNoModels"), text: i18n.t("massChatScreen.nowNoModels") };
      return { tone: "idle", icon: "compare_arrows", title: i18n.t("massChatScreen.stateIdle"), text: i18n.t("massChatScreen.nowIdle") };
    });
    // Figures of the last comparison only: the models on the device are counted once, in the list's head.
    const figures = computed(() => results.value.length ? [
      { key: "massChatScreen.figureAsked", tipKey: "massChatScreen.figureAskedTip", value: results.value.length },
      { key: "massChatScreen.figureAnswered", tipKey: "massChatScreen.figureAnsweredTip", value: answered.value },
      ...(failed.value ? [{ key: "massChatScreen.figureFailed", tipKey: "massChatScreen.figureFailedTip", value: failed.value }] : []),
    ] : []);
    const allSelected = computed(() => availableModels.value.length > 0 && availableModels.value.every((m) => selectedModels.value.includes(m.filename)));
    const selectAll = () => { selectedModels.value = availableModels.value.map((m) => m.filename); };
    const clearSelection = () => { selectedModels.value = []; };
    const runLabel = computed(() => isRunning.value ? i18n.t("massChatScreen.running") : i18n.t("massChatScreen.runCount", { count: selectedModels.value.length || 0 }));
    // Why the comparison cannot start, and what starts it; nothing when it can.
    const runTip = computed(() => {
      if (isRunning.value) return i18n.t("massChatScreen.runTipRunning");
      if (selectedModels.value.length === 0) return i18n.t("massChatScreen.runTipModels");
      if (!prompt.value.trim()) return i18n.t("massChatScreen.runTipQuestion");
      return "";
    });
    const figure = (value, digits) => i18n.number(value, { minimumFractionDigits: digits, maximumFractionDigits: digits });
    const paramsText = (m) => m.parameters ? i18n.t("massChatScreen.paramsValue", { n: figure(m.parameters / 1e9, 1) }) : "–";
    const contextText = (m) => m.context ? i18n.t("massChatScreen.contextValue", { n: figure(m.context / 1024, 0) }) : "–";
    // The size on disk in the reader's own units and decimal mark (3,8 Go in French), from the byte count when known.
    const sizeText = (m) => {
      const bytes = Number(m.filesizeBytes) || 0;
      if (!bytes) return m.filesize || "–";
      const gb = bytes / 1e9;
      return gb >= 1
        ? i18n.number(gb, { style: "unit", unit: "gigabyte", unitDisplay: "short", maximumFractionDigits: 1 })
        : i18n.number(bytes / 1e6, { style: "unit", unit: "megabyte", unitDisplay: "short", maximumFractionDigits: 0 });
    };
    const speedText = (r) => figure(r.tokensPerSecond, 1);
    const durationText = (r) => figure(r.durationMs / 1000, 1);
    const statusMark = (r) => STATUS_MARKS[r.status] || STATUS_MARKS.pending;
    const excerpt = (text) => (text.length > 140 ? `${text.slice(0, 140)}…` : text);

    // Refresh catalog when a download finishes elsewhere in the app so the
    // selector picks up newly-available models without requiring a tab
    // switch. No per-row download UI — just hydrate on completion.
    let unsubDownload = null;
    let unsubRemote = null;
    onMounted(async () => {
      const remote = window.electronAPI?.openRouter;
      try { unsubRemote = remote?.onChanged?.(readRemote); } catch {}
      Promise.resolve(remote?.status?.()).then(readRemote).catch(() => {});
      unsubDownload = window.electronAPI?.onDownloadProgress?.((_e, data) => {
        if (data?.done || data?.percent >= 1 || data?.percent >= 100) {
          hydrateCatalog();
        }
      });
      await Promise.all([hydrateCatalog(), loadLibrary()]);
    });

    onBeforeUnmount(() => {
      try {
        if (typeof unsubDownload === "function") unsubDownload();
      } catch {}
      try {
        if (typeof unsubRemote === "function") unsubRemote();
      } catch {}
    });

    // ─── Per-model execution ─────────────────────────────────────────────
    const runOneModel = async (entry, runPrompt, withImage) => {
      const result = results.value.find((r) => r.filename === entry.filename);
      if (!result) return;
      result.status = "running";
      // The main process sends the question to the remote model whenever remote routing is on.
      result.answeredBy = remoteModel.value;
      const startedAt = performance.now();
      // Where the turn failed decides what the screen says; the engine's words are kept for the tooltip.
      let stage = "load";

      // Build a plain-object spec for IPC. This is critical — passing the
      // reactive `entry` (or anything derived from a Vue ref) triggers
      // "object could not be cloned" because Electron's structuredClone
      // doesn't handle Proxy wrappers.
      const modelSpec = {
        filename: entry.filename,
        url: entry.url,
        filesizeBytes: entry.filesizeBytes,
        parameters: entry.parameters,
        context: entry.context,
        modelname: entry.modelname,
      };

      let unsubToken;
      try {
        const api = window.electronAPI;
        const loaded = await api.loadModel(modelSpec, taskCall(props.companyTask));
        if (loaded?.error) throw new Error(loaded.error);
        if (loaded === false || loaded?.ok === false) throw screenError('massChatScreen.errorLoad');
        stage = "answer";
        let tokenCount = 0;
        let reply;
        if (typeof api.zhcChatStream === 'function' && typeof api.onZhcChatToken === 'function') {
          const streamId = `mass-chat-${crypto.randomUUID()}`;
          unsubToken = api.onZhcChatToken(({ streamId: id, chunk }) => {
            if (id !== streamId) return;
            const text = typeof chunk === 'string' ? chunk : chunk?.text || '';
            result.response += text;
            if (text) tokenCount += 1;
          });
          reply = await api.zhcChatStream({ streamId, prompt: runPrompt, temperature: 0.7, maxTokens: 512, ...taskCall(props.companyTask) });
        } else {
          // Never subscribe to the unscoped personal-chat token channel or reset its history.
          reply = await api.chat(runPrompt, { temperature: 0.7, maxTokens: 512, isolated: true, returnMetadata: true, ...taskCall(props.companyTask) });
        }
        const finalText = typeof reply === 'string' ? reply : reply?.text || reply?.response || '';
        if (finalText.trim()) result.response = finalText;
        tokenCount = Number(reply?.tokenCount) || tokenCount || result.response.split(/\s+/).filter(Boolean).length;
        if (!result.response.trim()) throw screenError('massChatScreen.errorEmpty');
        if (typeof unsubToken === "function") unsubToken();
        unsubToken = null;

        const durationMs = performance.now() - startedAt;
        result.durationMs = Math.round(durationMs);
        result.tokensPerSecond =
          tokenCount > 0 ? tokenCount / (durationMs / 1000) : 0;

        if (withImage) {
          await generateImageForResult(result);
        }
        result.status = "done";
      } catch (e) {
        console.error("[MassChat] run failed on", entry.filename, e);
        result.status = "error";
        result.error = failureText(e, stage === "load" ? "massChatScreen.errorLoad" : "massChatScreen.errorAnswer");
        result.errorDetail = failureDetail(e);
      } finally {
        // A failed model must never receive tokens from the next model.
        if (typeof unsubToken === "function") unsubToken();
      }
    };

    const generateImageForResult = async (result) => {
      try {
        const snippet = (result.response || "")
          .slice(0, 220)
          .replace(/\s+/g, " ");
        if (!snippet) return;
        const imgRes = await fetch(`${API_BASE}/image/turbo`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: `A visual metaphor for: ${snippet}`,
            width: 512,
            height: 512,
            num_inference_steps: 4,
            guidance_scale: 0.0,
            // A missing image model is listed under Download Required, never fetched from here.
            auto_download: false,
          }),
        });
        const body = await imgRes.json().catch(() => ({}));
        // A missing image model reads as Download Required; any other refusal as this picture's failure.
        if (!imgRes.ok || imgRes.status === 202 || body.error) throw responseFailure('massChatScreen.errorImage', imgRes, body);
        if (body?.image_base64) {
          result.imageUrl = `data:image/png;base64,${body.image_base64}`;
        } else if (body?.image_path) {
          result.imageUrl = `${API_BASE}/media/stream?path=${encodeURIComponent(body.image_path)}`;
        } else {
          throw screenError('massChatScreen.errorImageEmpty');
        }
      } catch (e) {
        console.warn("[MassChat] Image gen failed:", e?.message);
        result.imageError = failureText(e, 'massChatScreen.errorImage');
        result.imageErrorDetail = failureDetail(e);
      }
    };

    const runMassChat = async () => {
      if (isRunning.value || !prompt.value.trim() || selectedModels.value.length === 0) return;
      runError.value = '';
      if (!startGeneration('text')) {
        runError.value = i18n.t('massChatScreen.errorBusy');
        emit('status-update', runError.value);
        return;
      }
      const runPrompt = prompt.value.trim();
      const withImage = generateImages.value;

      isRunning.value = true;
      emit("status-update", i18n.t('massChatScreen.statusStarting'));

      try {
        // Build plain-object rows from the downloaded-model catalog. Each row
        // is mutated in place as the run progresses.
        results.value = selectedModels.value.map((filename) => {
          const m = availableModels.value.find((x) => x.filename === filename);
          return {
            filename,
            modelname: m?.modelname || filename,
            url: m?.url,
            filesizeBytes: m?.filesizeBytes,
            parameters: m?.parameters,
            context: m?.context,
            status: "pending",
            response: "",
            durationMs: 0,
            tokensPerSecond: 0,
            imageUrl: null,
            imageError: null,
            imageErrorDetail: null,
            answeredBy: "",
            error: null,
            errorDetail: null,
          };
        });

        // Sequential — loading multiple GGUFs concurrently would OOM on macOS.
        for (const entry of results.value) {
          emit("status-update", i18n.t('massChatScreen.statusAsking', { model: remoteModel.value || entry.modelname }));
          await runOneModel(entry, runPrompt, withImage);
        }

        const successful = results.value.filter(entry => entry.response && !entry.error).length;
        emit("status-update", successful === results.value.length ? i18n.t('massChatScreen.statusComplete') : i18n.t('massChatScreen.statusPartial', { answered: successful, total: results.value.length }));
        if (successful) emit('result-created', { prompt: runPrompt, requestedModels: results.value.length, successfulModels: successful, partial: successful < results.value.length, results: JSON.parse(JSON.stringify(results.value)) });
      } finally {
        isRunning.value = false;
        stopGeneration('text');
      }
    };

    // ─── Voting + Library + Export ───────────────────────────────────────
    const vote = async (filename, delta) => {
      votes.value = {
        ...votes.value,
        [filename]: votes.value[filename] === delta ? 0 : delta,
      };
      try {
        await window.electronAPI?.store?.set(VOTE_KEY, votes.value);
      } catch {}
    };

    const saveCurrentPrompt = async () => {
      if (!prompt.value.trim()) return;
      const entry = {
        id: `pl-${Date.now()}`,
        savedAt: Date.now(),
        prompt: prompt.value,
        models: [...selectedModels.value],
      };
      const next = [entry, ...savedPrompts.value].slice(0, MAX_LIBRARY);
      savedPrompts.value = next;
      try {
        await window.electronAPI?.store?.set(PROMPT_LIBRARY_KEY, next);
      } catch {}
    };

    const loadSavedPrompt = (p) => {
      prompt.value = p.prompt;
      selectedModels.value = [...(p.models || [])];
      showLibrary.value = false;
    };

    const deleteSavedPrompt = async (idx) => {
      savedPrompts.value = savedPrompts.value.filter((_, i) => i !== idx);
      try {
        await window.electronAPI?.store?.set(
          PROMPT_LIBRARY_KEY,
          savedPrompts.value,
        );
      } catch {}
    };

    const exportMarkdown = () => {
      if (results.value.length === 0) return;
      const lines = [
        `# ${i18n.t('massChatScreen.exportTitle')}`,
        ``,
        `**${i18n.t('massChatScreen.question')}:** ${prompt.value}`,
        ``,
        `${i18n.t('massChatScreen.exportGenerated')}: ${new Date().toISOString()}`,
        ``,
        `---`,
        ``,
      ];
      for (const r of results.value) {
        // Named by the model that wrote it; speed and time only for an answer written on this device.
        lines.push(`## ${answerer(r)}`);
        if (r.answeredBy) lines.push(`_${i18n.t('massChatScreen.inPlaceOf', { model: r.modelname })}_`);
        if (r.status === "done") {
          if (!r.answeredBy) lines.push(
            `_${speedText(r)} ${i18n.t('massChatScreen.unitSpeed')} · ${durationText(r)} ${i18n.t('massChatScreen.unitSeconds')}_`,
          );
          lines.push("");
          lines.push(r.response || `_${i18n.t('massChatScreen.exportNoAnswer')}_`);
        } else if (r.status === "error") {
          lines.push(`**${i18n.t('massChatScreen.statusError')}:** ${r.error}`);
        }
        lines.push("");
        lines.push("---");
        lines.push("");
      }
      const blob = new Blob([lines.join("\n")], { type: "text/markdown" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `mass-chat-${Date.now()}.md`;
      a.click();
      URL.revokeObjectURL(url);
    };

    return {
      runError,
      isFullscreen,
      showLibrary,
      prompt,
      selectedModels,
      availableModels,
      results,
      isRunning,
      generateImages,
      savedPrompts,
      votes,
      gridStyle,
      remoteModel, standing, figures, allSelected, selectAll, clearSelection, runLabel, runTip,
      paramsText, contextText, sizeText, speedText, durationText, statusMark, excerpt, answerer,
      runMassChat,
      vote,
      saveCurrentPrompt,
      loadSavedPrompt,
      deleteSavedPrompt,
      exportMarkdown,
    };
  },
};
</script>

<style scoped>
/* One page: a head that says where the comparison stands, then the models, the question and the answers as
   unframed sections. Sections stand 32px apart, 48px on a wide page; inside a section the title sits 12px over
   what it names, with no margin pulling anything closer. Sizes, spacing and weights come from tokens.css. */
.mass-chat-skill, .mass-chat-skill * { box-sizing: border-box; }
.mass-chat-skill { container-type: inline-size; min-width: 0; color: var(--bz-fg); text-align: start; font-size: var(--bz-type-body); line-height: var(--bz-leading-body); }
.mass-chat-skill.is-fullscreen { position: fixed; inset: 0; z-index: var(--bz-z-modal); overflow-y: auto; padding: var(--bz-space-6) var(--bz-space-7); background: var(--bz-canvas); }
.mass-page { display: grid; gap: var(--bz-space-6); min-width: 0; align-content: start; }
.mass-chat-skill :where(p, h3, dl, dd, ul) { margin: 0; padding: 0; }
.mass-chat-skill :where(ul) { list-style: none; }
.mass-chat-skill .material-symbols-outlined { font-size: var(--bz-type-20); flex: none; }
.mass-chat-skill .bz-btn { width: auto; flex: none; }
.mass-chat-skill :is(.bz-btn, .mass-tool, .mass-saved, .mass-figure, .mass-count, .mass-mark, .mass-input):focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; }

/* Head: the state, then its figures and notices, close together. */
.mass-head { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--bz-space-5); align-items: start; min-width: 0; }
.mass-head > :is(.mass-figures, .mass-notice) { grid-column: 1 / -1; }
.mass-standing { display: grid; gap: var(--bz-space-2); min-width: 0; }
.mass-state { display: inline-flex; align-items: center; gap: var(--bz-space-2); min-width: 0; --mass-tone: var(--bz-fg-low); }
.mass-state .material-symbols-outlined { color: var(--mass-tone); }
.mass-state strong { font-size: var(--bz-type-section-title); line-height: var(--bz-leading-section-title); font-weight: var(--bz-weight-strong); overflow-wrap: anywhere; }
.mass-state.is-run { --mass-tone: var(--bz-accent); }
.mass-state.is-ok { --mass-tone: var(--bz-success); }
.mass-state.is-warn { --mass-tone: var(--bz-warning); }
.mass-state.is-fail { --mass-tone: var(--bz-danger); }
.mass-now { max-width: var(--bz-measure); color: var(--bz-fg-mid); font-size: var(--bz-type-reading); line-height: var(--bz-leading-reading); overflow-wrap: anywhere; }
.mass-tools { display: flex; gap: var(--bz-space-2); }
.mass-tool { display: inline-grid; place-items: center; flex: none; width: 36px; height: 36px; padding: 0; background: none; border: 1px solid var(--bz-border); border-radius: var(--bz-r-sm); color: var(--bz-fg-mid); cursor: pointer; transition: background var(--bz-dur-fast) var(--bz-ease), color var(--bz-dur-fast) var(--bz-ease), border-color var(--bz-dur-fast) var(--bz-ease); }
.mass-tool:hover, .mass-tool.is-on { background: var(--bz-raised); color: var(--bz-fg); border-color: var(--bz-border-strong); }

/* Figures side by side, no frame around them. */
.mass-figures { display: flex; flex-wrap: wrap; gap: var(--bz-space-4) 0; }
.mass-figure { display: flex; flex-direction: column; gap: var(--bz-space-1); min-width: 0; padding: 0 var(--bz-space-5); border-left: 1px solid var(--bz-border); border-radius: var(--bz-r-xs); }
.mass-figure:first-child { padding-left: 0; border-left: 0; }
.mass-figure dd { display: flex; gap: var(--bz-space-2); align-items: baseline; flex-wrap: wrap; }
.mass-figure dd b { font-size: var(--bz-type-metric); line-height: var(--bz-leading-metric); color: var(--bz-fg); white-space: nowrap; }
.mass-figure dd span, .mass-figure dt { font-size: var(--bz-type-label); line-height: var(--bz-leading-label); color: var(--bz-fg-mid); overflow-wrap: anywhere; }
.mass-figures--answer .mass-figure dd b { font-size: var(--bz-type-metric); }

/* Notices: a rule of colour on the side that starts the text, over a tint of the same tone in either theme. */
.mass-notice { display: flex; gap: var(--bz-space-3); align-items: flex-start; max-width: var(--bz-measure); padding: var(--bz-space-2) var(--bz-space-4); border-left: 2px solid var(--mass-tone, var(--bz-info)); border-radius: 0 var(--bz-r-sm) var(--bz-r-sm) 0; background: var(--mass-tint, var(--bz-info-soft)); overflow-wrap: anywhere; }
.mass-notice .material-symbols-outlined { color: var(--mass-tone, var(--bz-info)); }
.mass-notice.is-warning { --mass-tone: var(--bz-warning); --mass-tint: var(--bz-warning-soft); }
.mass-notice.is-error { --mass-tone: var(--bz-danger); --mass-tint: var(--bz-danger-soft); }
.mass-notice[tabindex]:focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; }

/* Sections: a title over a hairline, then what it names. */
.mass-section { display: grid; gap: var(--bz-space-3); min-width: 0; align-content: start; }
.mass-section__head { display: flex; flex-wrap: wrap; gap: var(--bz-space-2) var(--bz-space-4); align-items: center; min-height: 36px; }
.mass-section__head h3 { font-family: var(--bz-font-body); font-size: var(--bz-type-item-title); line-height: var(--bz-leading-item-title); font-weight: var(--bz-weight-strong); color: var(--bz-fg); }
.mass-section__head h3 label { cursor: pointer; }
.mass-section__head .mass-row { margin-left: auto; }
.mass-count { display: inline-flex; gap: var(--bz-space-2); align-items: baseline; color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); border-radius: var(--bz-r-xs); }
.mass-count b { font-size: var(--bz-type-metric-dense); line-height: var(--bz-leading-metric); color: var(--bz-fg); }
.mass-help { max-width: var(--bz-measure); color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-body); overflow-wrap: anywhere; }
.mass-row { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); align-items: center; min-width: 0; }
.mass-row--run { justify-content: flex-end; }
.mass-row--run .mass-help { flex: 1 1 240px; max-width: none; }

/* Rows under hairlines, 12px under the title that names them. */
.mass-line { display: grid; gap: var(--bz-space-1) var(--bz-space-4); align-items: center; min-width: 0; padding: var(--bz-space-2) 0; border-bottom: 1px solid var(--bz-border); }
.mass-line--model { grid-template-columns: var(--bz-space-5) minmax(0, 1fr) 96px 96px 96px; cursor: pointer; transition: background var(--bz-dur-fast) var(--bz-ease); }
.mass-line--model > span { color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); font-variant-numeric: tabular-nums; text-align: end; white-space: nowrap; }
.mass-line--model strong { min-width: 0; font-weight: var(--bz-weight-regular); overflow-wrap: anywhere; }
.mass-line--model.is-selected strong { font-weight: var(--bz-weight-strong); }
.mass-line--model:hover { background: var(--bz-raised); }
.mass-line--model input { width: var(--bz-space-4); height: var(--bz-space-4); margin: 0; accent-color: var(--bz-accent); cursor: pointer; }
.mass-line--model input:focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; }
/* The column names, over a list that scrolls on its own: the gutter keeps them in line with its figures. */
.mass-line--cols { cursor: default; overflow: hidden; scrollbar-gutter: stable; }
.mass-line--cols:hover { background: none; }
.mass-line--cols > span { font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); }
.mass-line--cols > span:nth-child(2) { text-align: start; }
.mass-table { display: grid; min-width: 0; }
.mass-models { display: grid; max-height: 372px; overflow-y: auto; border-bottom: 1px solid var(--bz-border-strong); scrollbar-gutter: stable; overscroll-behavior: contain; }
.mass-line--saved { grid-template-columns: minmax(0, 1fr) auto; }
.mass-saved { display: grid; gap: var(--bz-space-1); min-width: 0; padding: 0; background: none; border: 0; border-radius: var(--bz-r-xs); color: var(--bz-fg); font: inherit; text-align: start; cursor: pointer; }
.mass-saved__text { overflow-wrap: anywhere; }
.mass-saved small { font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); color: var(--bz-fg-mid); }
.mass-saved:hover .mass-saved__text { text-decoration: underline; text-underline-offset: 3px; }

/* The question */
.mass-input { display: block; width: 100%; min-width: 0; min-height: 96px; padding: var(--bz-space-2) var(--bz-space-3); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-sm); background: var(--bz-bg); color: var(--bz-fg); font: inherit; resize: vertical; }
.mass-input::placeholder { color: var(--bz-fg-low); }
.mass-input:disabled { color: var(--bz-fg-mid); cursor: default; }

/* Answers: one column per model, each under its own hairline. */
.mass-answers { display: grid; grid-template-columns: repeat(var(--mass-cols, 2), minmax(0, 1fr)); gap: var(--bz-space-4) var(--bz-space-6); align-items: start; }
.mass-answer { display: grid; gap: var(--bz-space-3); align-content: start; min-width: 0; padding: 0 0 var(--bz-space-5); border-bottom: 1px solid var(--bz-border); }
.mass-answer__head { display: flex; flex-wrap: wrap; gap: var(--bz-space-1) var(--bz-space-3); align-items: baseline; justify-content: space-between; min-width: 0; }
.mass-answer__who { display: grid; gap: var(--bz-space-1); min-width: 0; }
.mass-answer__who small { color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); overflow-wrap: anywhere; }
.mass-answer__head strong { min-width: 0; font-size: var(--bz-type-item-title); line-height: var(--bz-leading-item-title); font-weight: var(--bz-weight-strong); overflow-wrap: anywhere; }
.mass-mark { display: inline-flex; gap: var(--bz-space-1); align-items: center; align-self: center; color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); border-radius: var(--bz-r-xs); --mass-tone: var(--bz-fg-low); }
.mass-mark .material-symbols-outlined { font-size: var(--bz-type-18); color: var(--mass-tone); }
.is-running > .mass-answer__head .mass-mark { --mass-tone: var(--bz-accent); }
.is-done > .mass-answer__head .mass-mark { --mass-tone: var(--bz-success); }
.is-error > .mass-answer__head .mass-mark { --mass-tone: var(--bz-danger); }
.mass-image { display: block; width: 100%; max-width: 320px; border: 1px solid var(--bz-border); border-radius: var(--bz-r-sm); }

/* The answer itself, as the model wrote it, in the colours of the theme. */
.mass-text { min-width: 0; color: var(--bz-fg); overflow-wrap: anywhere; }
.mass-text :deep(:is(p, ul, ol, pre, blockquote, table)) { margin: 0 0 var(--bz-space-3); }
.mass-text :deep(:last-child) { margin-bottom: 0; }
.mass-text :deep(:is(h1, h2, h3, h4)) { margin: var(--bz-space-4) 0 var(--bz-space-2); font-family: var(--bz-font-body); font-size: var(--bz-type-item-title); line-height: var(--bz-leading-item-title); font-weight: var(--bz-weight-strong); color: var(--bz-fg); }
.mass-text :deep(:is(h1, h2, h3, h4):first-child) { margin-top: 0; }
.mass-text :deep(strong) { color: var(--bz-fg); font-weight: var(--bz-weight-strong); }
.mass-text :deep(ul) { padding-left: var(--bz-space-5); list-style: disc; }
.mass-text :deep(ol) { padding-left: var(--bz-space-5); list-style: decimal; }
.mass-text :deep(li) { margin: var(--bz-space-1) 0; }
.mass-text :deep(code) { padding: 0 var(--bz-space-1); border: 1px solid var(--bz-border); border-radius: var(--bz-r-xs); background: var(--bz-raised); color: var(--bz-fg); font-family: var(--bz-font-mono); font-size: var(--bz-type-label); }
.mass-text :deep(pre) { padding: var(--bz-space-3); border: 1px solid var(--bz-border); border-radius: var(--bz-r-sm); background: var(--bz-raised); color: var(--bz-fg); overflow-x: auto; white-space: pre; overflow-wrap: normal; }
.mass-text :deep(pre code) { padding: 0; border: 0; background: none; }
.mass-text :deep(blockquote) { padding-left: var(--bz-space-3); border-left: 2px solid var(--bz-border-strong); color: var(--bz-fg-mid); }
.mass-text :deep(a) { color: var(--bz-fg); text-decoration: underline; text-underline-offset: 3px; }
.mass-text :deep(table) { display: block; max-width: 100%; overflow-x: auto; border-collapse: collapse; }
.mass-text :deep(:is(th, td)) { padding: var(--bz-space-1) var(--bz-space-2); border: 1px solid var(--bz-border); color: var(--bz-fg); font-size: var(--bz-type-label); text-align: start; }
.mass-text :deep(th) { color: var(--bz-fg-mid); font-weight: var(--bz-weight-strong); }

/* The turning mark says a model is at work, and stops with it. */
.mass-spin { animation: mass-turn 1s linear infinite; }
@keyframes mass-turn { to { transform: rotate(360deg); } }

@container (min-width: 900px) {
  .mass-page { gap: var(--bz-space-7); }
}
/* Side by side, a long answer scrolls in its own column so the next row of answers stays in reach. */
@container (min-width: 761px) {
  .mass-answers .mass-text { max-height: 600px; overflow-y: auto; overscroll-behavior: contain; padding-right: var(--bz-space-2); }
}
@container (max-width: 760px) {
  .mass-answers { grid-template-columns: minmax(0, 1fr); }
}
@container (max-width: 620px) {
  .mass-figure { padding: 0 var(--bz-space-3); }
  .mass-line--model { grid-template-columns: var(--bz-space-5) minmax(0, 1fr) 56px 56px 64px; gap: var(--bz-space-1) var(--bz-space-2); }
  .mass-row--run .bz-btn { flex: 1 1 auto; }
}
@media (prefers-reduced-motion: reduce) {
  .mass-spin { animation: none; }
  .mass-tool, .mass-line--model { transition: none; }
}
</style>
