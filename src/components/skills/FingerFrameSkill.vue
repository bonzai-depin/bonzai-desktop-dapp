<template>
  <!-- Every label comes from the catalog (`fingerFrameScreen.*`): the phrase bridge for older screens stays out. -->
  <div class="finger" data-i18n-skip>
    <!-- Where the effect stands: the picture, the state, the figure, what can be done with it. -->
    <section class="finger-head">
      <figure class="finger-stage">
        <div class="finger-screen">
          <video
            v-if="resultPath || sourceUrl"
            :src="resultPath ? mediaUrl(resultPath) : sourceUrl"
            :aria-label="stageLabel"
            controls
            playsinline
          />
          <button v-else type="button" class="finger-drop" @click="selectVideo">
            <span class="material-symbols-outlined" aria-hidden="true">video_file</span>
            <strong>{{ $t('fingerFrameScreen.chooseTitle') }}</strong>
          </button>
        </div>
        <figcaption v-if="filename">
          <span>{{ stageLabel }}</span>
          <strong>{{ filename }}</strong>
        </figcaption>
      </figure>

      <div class="finger-status">
        <div class="finger-status__text">
          <p class="finger-state" :class="`is-${effectState}`" role="status">
            <span class="finger-state__dot" aria-hidden="true"></span>
            <strong>{{ stateLabel }}</strong>
          </p>
          <p class="finger-now">{{ nowText }}</p>
        </div>

        <div v-if="running" class="finger-progress">
          <BonzaiPulse variant="bar" :percent="progress" width="100%" />
          <b v-tip="$t('fingerFrameScreen.stepTip')" class="bz-metric" tabindex="0">{{ stepFigure }}</b>
        </div>

        <!-- Said in the screen's language; the service's own words wait in the tooltip. -->
        <p v-if="error" v-tip="errorDetail" class="finger-notice" role="alert" :tabindex="errorDetail ? 0 : null">
          <span class="material-symbols-outlined" aria-hidden="true">error</span>
          <span>{{ error }}</span>
        </p>

        <dl v-if="coverageFigure && !running" class="finger-figures">
          <div v-tip="$t('fingerFrameScreen.coverageTip')" class="finger-figure" :class="{ 'is-partial': effectState === 'partial' }" tabindex="0">
            <dd><b class="bz-metric">{{ coverageFigure }}</b></dd>
            <dt>{{ $t('fingerFrameScreen.coverageLabel') }}</dt>
          </div>
        </dl>

        <div v-if="sourcePath" class="finger-actions">
          <!-- While a result is looked at, saving is a quiet action: the one filled button is the run below. -->
          <button v-if="resultPath" type="button" class="bz-btn bz-btn--ghost" @click="saveResult">
            <span class="material-symbols-outlined" aria-hidden="true">save</span>
            {{ $t('fingerFrameScreen.save') }}
          </button>
          <button v-tip="running ? $t('fingerFrameScreen.lockedTip') : null" type="button" class="bz-btn bz-btn--ghost" :disabled="running" @click="selectVideo">
            <span class="material-symbols-outlined" aria-hidden="true">folder_open</span>
            {{ $t('fingerFrameScreen.replace') }}
          </button>
        </div>
      </div>
    </section>

    <!-- What plays inside the frame. -->
    <section class="finger-form">
      <h3>{{ $t('fingerFrameScreen.formTitle') }}</h3>
      <div class="finger-form__body">
        <fieldset v-tip="running ? $t('fingerFrameScreen.lockedTip') : null" class="finger-fields" :disabled="running">
          <div class="finger-field">
            <label for="finger-direction">{{ $t('fingerFrameScreen.directionLabel') }}</label>
            <textarea id="finger-direction" v-model="direction" class="finger-input" rows="4" :placeholder="$t('fingerFrameScreen.directionPlaceholder')"></textarea>
          </div>
          <div class="finger-options">
            <div class="finger-field">
              <span id="finger-style-label" class="finger-field__label">{{ $t('fingerFrameScreen.worldLabel') }}</span>
              <div class="finger-choices" role="radiogroup" aria-labelledby="finger-style-label">
                <template v-for="preset in styles" :key="preset.id">
                  <input :id="`finger-style-${preset.id}`" v-model="style" type="radio" name="finger-style" :value="preset.id" />
                  <label :for="`finger-style-${preset.id}`">{{ $t(preset.labelKey) }}</label>
                </template>
              </div>
            </div>
            <div class="finger-field">
              <span id="finger-engine-label" class="finger-field__label">{{ $t('fingerFrameScreen.renderLabel') }}</span>
              <div class="finger-choices" role="radiogroup" aria-labelledby="finger-engine-label">
                <template v-for="option in engines" :key="option.id">
                  <input :id="`finger-engine-${option.id}`" v-model="engine" type="radio" name="finger-engine" :value="option.id" />
                  <label :for="`finger-engine-${option.id}`">{{ $t(option.labelKey) }}</label>
                </template>
              </div>
            </div>
          </div>
        </fieldset>

        <div class="finger-run">
          <!-- The one network action of a run, said before it. -->
          <p class="finger-network">
            <span class="material-symbols-outlined" aria-hidden="true">cloud_download</span>
            <span>{{ $t('fingerFrameScreen.networkNotice') }}</span>
          </p>
          <div class="finger-actions">
            <button v-tip="createTip" type="button" class="bz-btn bz-btn--agent-cta bz-btn--lg" :disabled="!sourcePath || running" :aria-busy="running" @click="createEffect">
              <span class="material-symbols-outlined" aria-hidden="true">auto_awesome_motion</span>
              {{ running ? $t('fingerFrameScreen.creating') : $t('fingerFrameScreen.create') }}
            </button>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<script>
import { computed, ref, watch } from "vue";
import BonzaiPulse from "../BonzaiPulse.vue";
import { i18n } from "../../i18n/index.js";
import { vTip } from "../../services/company/guide/tooltip.js";

const API_BASE =
  (typeof process !== "undefined" && process.env?.VITE_API_BASE) ||
  (window?.electronAPI?.env && window.electronAPI.env.API_BASE) ||
  "http://127.0.0.1:65000";

const STYLE_PRESETS = [
  { id: "anime", labelKey: "fingerFrameScreen.styleAnime", prompt: "hand-painted Japanese anime, expressive ink contours, luminous cel shading" },
  { id: "ukiyo", labelKey: "fingerFrameScreen.styleUkiyo", prompt: "living ukiyo-e print, mineral pigments, textured washi paper, elegant linework" },
  { id: "cinematic", labelKey: "fingerFrameScreen.styleCinematic", prompt: "premium cinematic world, precise art direction, volumetric natural light, tactile detail" },
  { id: "clay", labelKey: "fingerFrameScreen.styleClay", prompt: "meticulous stop-motion clay world, handcrafted surfaces, warm studio lighting" },
  { id: "watercolor", labelKey: "fingerFrameScreen.styleWatercolor", prompt: "animated watercolor painting, bleeding pigments, delicate paper grain, poetic motion" },
];
// The render is chosen by what it costs in time; which model serves it is the workflow's business.
const ENGINES = [
  { id: "fast", labelKey: "fingerFrameScreen.renderFast" },
  { id: "quality", labelKey: "fingerFrameScreen.renderQuality" },
];
// Under this share of tracked frames the effect barely appears: it is shown as partial, with its figure.
const DELIVERED_COVERAGE = 0.5;
// What the service says, matched to what the screen can say in the reader's language.
const KNOWN_ERRORS = [
  [/no stable two-hand frame/i, "fingerFrameScreen.errorNoGesture"],
  [/source video could not be opened|video file not found/i, "fingerFrameScreen.errorSourceUnreadable"],
  [/limited to 250 MB/i, "fingerFrameScreen.errorTooLarge"],
  [/failed to fetch|networkerror|load failed|ECONNREFUSED/i, "fingerFrameScreen.errorService"],
];
// A failure the screen already words itself: shown as is, with no service detail behind it.
const screenError = (key) => Object.assign(new Error(i18n.t(key)), { screenText: true });

export default {
  name: "FingerFrameSkill",
  components: { BonzaiPulse },
  directives: { tip: vTip },
  emits: ["effect-created", "status-update", "model-requirements-change"],
  setup(_props, { emit }) {
    const sourcePath = ref("");
    const sourceUrl = ref("");
    const filename = ref("");
    const style = ref("anime");
    const engine = ref("fast");
    watch(engine, value => emit('model-requirements-change', {
      workflowId: 'finger-frame-director-v1.0.0', keys: [value === 'quality' ? 'video_quality' : 'video_fast'],
    }), { immediate: true });
    const direction = ref(i18n.t("fingerFrameScreen.directionDefault"));
    const running = ref(false);
    const progress = ref(0);
    const status = ref("");
    const error = ref("");
    const errorDetail = ref(null);
    const analysis = ref(null);
    const resultPath = ref("");

    const styles = computed(() => STYLE_PRESETS);
    const engines = ENGINES;

    // Where the effect stands, from what the run returned: nothing here is written by a model.
    const coverage = computed(() => (typeof analysis.value?.coverage === "number" ? analysis.value.coverage : null));
    const effectState = computed(() => {
      if (running.value) return "running";
      if (resultPath.value) return coverage.value !== null && coverage.value < DELIVERED_COVERAGE ? "partial" : "done";
      if (error.value) return "failed";
      return sourcePath.value ? "ready" : "empty";
    });
    const STATE_LABELS = { empty: "fingerFrameScreen.stateEmpty", ready: "fingerFrameScreen.stateReady", running: "fingerFrameScreen.stateRunning", done: "fingerFrameScreen.stateDone", partial: "fingerFrameScreen.statePartial", failed: "fingerFrameScreen.stateFailed" };
    const NOW_TEXTS = { empty: "fingerFrameScreen.nowEmpty", ready: "fingerFrameScreen.nowReady", done: "fingerFrameScreen.nowDone", partial: "fingerFrameScreen.nowPartial", failed: "fingerFrameScreen.nowFailed" };
    const stateLabel = computed(() => i18n.t(STATE_LABELS[effectState.value]));
    const nowText = computed(() => (effectState.value === "running" ? status.value : i18n.t(NOW_TEXTS[effectState.value])));
    const stageLabel = computed(() => i18n.t(resultPath.value ? "fingerFrameScreen.videoResult" : "fingerFrameScreen.videoSource"));
    const coverageFigure = computed(() => (coverage.value === null ? "" : new Intl.NumberFormat(i18n.state.locale, { style: "percent", maximumFractionDigits: 0 }).format(coverage.value)));
    // The bar moves at each of the three steps; the figure says which one is reached.
    const stepFigure = computed(() => `${progress.value < 42 ? 1 : progress.value < 84 ? 2 : 3} / 3`);
    const createTip = computed(() => (running.value ? i18n.t("fingerFrameScreen.lockedTip") : sourcePath.value ? null : i18n.t("fingerFrameScreen.createNeedsClip")));
    const mediaUrl = (path) => `${API_BASE}/media/stream?path=${encodeURIComponent(path)}`;
    const setStage = (message, pct) => {
      status.value = message;
      progress.value = pct;
      emit("status-update", message);
    };

    const request = async (path, body) => {
      const response = await fetch(`${API_BASE}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await response.json().catch(() => ({}));
      if (response.status === 202) throw screenError("fingerFrameScreen.errorDownloading");
      if (!response.ok || payload.success === false || payload.error) throw new Error(payload.error || `HTTP ${response.status}`);
      return payload;
    };

    const selectVideo = async () => {
      error.value = "";
      errorDetail.value = null;
      const path = await window.electronAPI?.selectVideoFile?.();
      if (!path) return;
      sourcePath.value = path;
      filename.value = path.split(/[\\/]/).pop() || "gesture.mp4";
      sourceUrl.value = `local-video://${path}`;
      resultPath.value = "";
      analysis.value = null;
    };

    const createEffect = async () => {
      if (!sourcePath.value || running.value) return;
      running.value = true;
      error.value = "";
      errorDetail.value = null;
      resultPath.value = "";
      // The step under way names a failure the service did not word for the screen.
      let step = "fingerFrameScreen.stageFinding";
      try {
        setStage(i18n.t(step), 12);
        analysis.value = await request("/workflows/finger-frame/analyze", {
          source_path: sourcePath.value,
        });

        const preset = STYLE_PRESETS.find((item) => item.id === style.value) || STYLE_PRESETS[0];
        const directorPrompt = [
          direction.value.trim(),
          preset.prompt,
          "A cohesive alternate world seen through a hand-made rectangular portal.",
          "Continuous cinematic motion, stable composition, no text, no logos, no camera cuts.",
        ].filter(Boolean).join(" ");
        const duration = Math.max(3, Math.min(8, analysis.value.duration || 5));
        const image = analysis.value.keyframe_base64;

        step = "fingerFrameScreen.stageGenerating";
        setStage(i18n.t(step), 42);
        const generated = engine.value === "quality"
          ? await request("/video/quality", {
              prompt: directorPrompt,
              image_base64: image,
              width: 768,
              height: 432,
              num_frames: Math.round(duration * 16) + 1,
              fps: 16,
              num_inference_steps: 4,
              guidance_scale: 1,
              auto_download: false,
            })
          : await request("/video", {
              mode: "i2v",
              prompt: directorPrompt,
              image_base64: image,
              width: 768,
              height: 432,
              frames: 1 + 8 * Math.max(9, Math.round((duration * 24) / 8)),
              frame_rate: 24,
              steps: 10,
              guidance_scale: 1,
              auto_download: false,
            });

        if (!generated.video_path) throw screenError("fingerFrameScreen.errorNoScene");
        step = "fingerFrameScreen.stageProjecting";
        setStage(i18n.t(step), 84);
        const composite = await request("/workflows/finger-frame/composite", {
          source_path: sourcePath.value,
          generated_path: generated.video_path,
        });
        if (!composite.video_path) throw screenError("fingerFrameScreen.errorNoComposite");
        resultPath.value = composite.video_path;
        analysis.value = { ...analysis.value, coverage: composite.coverage };
        setStage(i18n.t("fingerFrameScreen.stageReady"), 100);
        emit("effect-created", { ...composite, title: filename.value, prompt: directorPrompt, engine: engine.value,
          generatedScene: { video_path: generated.video_path }, sourceFilename: filename.value });
      } catch (exception) {
        const raw = String(exception?.message || "").trim();
        const known = KNOWN_ERRORS.find(([pattern]) => pattern.test(raw));
        error.value = exception?.screenText ? raw : i18n.t(known ? known[1] : "fingerFrameScreen.errorStep", { step: i18n.t(step) });
        errorDetail.value = exception?.screenText ? null : raw || null;
        emit("status-update", "");
      } finally {
        running.value = false;
      }
    };

    const saveResult = async () => {
      if (!resultPath.value) return;
      await window.electronAPI?.saveVideo?.("bonzai-finger-frame.mp4", resultPath.value);
    };

    return {
      analysis, coverageFigure, createEffect, createTip, direction, effectState, engine, engines, error, errorDetail,
      filename, mediaUrl, nowText, progress, resultPath, running, saveResult, selectVideo, sourcePath,
      sourceUrl, stageLabel, stateLabel, status, stepFigure, style, styles,
    };
  },
};
</script>

<style scoped>
/* One page: a head that says where the effect stands, then what plays inside the frame.
   Sections 32px apart (48px on wide views), groups 24px, items 16px; sizes, spacing and weights from tokens.css. */
.finger, .finger * { box-sizing: border-box; }
.finger { container-type: inline-size; display: grid; gap: 0; min-width: 0; color: var(--bz-fg); text-align: start; font-size: var(--bz-type-body); line-height: var(--bz-leading-body); }
.finger :where(p, h3, dl, dd, figure, fieldset) { margin: 0; padding: 0; }
.finger .material-symbols-outlined { font-size: var(--bz-type-20); flex: none; }
.finger .bz-btn { width: auto; flex: none; }
.finger :is(.bz-btn, .finger-drop, .finger-figure, .finger-notice, .bz-metric, video):focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; }

/* Head: the picture and, beside it, where the work stands. */
.finger-head, .finger-fields { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); gap: var(--bz-space-5) var(--bz-space-6); align-items: start; }
.finger-stage { display: grid; gap: var(--bz-space-2); min-width: 0; }
.finger-screen { position: relative; aspect-ratio: 16 / 9; overflow: hidden; border: 1px solid var(--bz-border); border-radius: var(--bz-r); background: var(--bz-panel); }
.finger-screen video { display: block; width: 100%; height: 100%; object-fit: contain; animation: finger-in var(--bz-dur-slow) var(--bz-ease-out) both; }
.finger-drop { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: var(--bz-space-2); width: 100%; padding: var(--bz-space-4); background: none; border: 0; border-radius: var(--bz-r); color: var(--bz-fg-mid); font: inherit; text-align: center; cursor: pointer; transition: color var(--bz-dur-fast) var(--bz-ease), background var(--bz-dur-fast) var(--bz-ease); }
.finger-drop .material-symbols-outlined { font-size: var(--bz-type-28); color: var(--bz-accent); }
.finger-drop strong { font-size: var(--bz-type-item-title); line-height: var(--bz-leading-item-title); font-weight: var(--bz-weight-strong); color: var(--bz-fg); }
.finger-drop:hover { background: var(--bz-raised); }
.finger-drop:focus-visible { outline-offset: -2px; }
.finger-stage figcaption { display: flex; flex-wrap: wrap; gap: var(--bz-space-1) var(--bz-space-2); align-items: baseline; font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); color: var(--bz-fg-mid); }
.finger-stage figcaption strong { color: var(--bz-fg); font-weight: var(--bz-weight-strong); overflow-wrap: anywhere; }

.finger-status { display: grid; gap: var(--bz-space-5); align-content: start; min-width: 0; }
.finger-status__text { display: grid; gap: var(--bz-space-2); min-width: 0; }
.finger-state { display: inline-flex; align-items: center; gap: var(--bz-space-2); --finger-tone: var(--bz-fg-low); }
.finger-state strong { font-size: var(--bz-type-section-title); line-height: var(--bz-leading-section-title); font-weight: var(--bz-weight-strong); overflow-wrap: anywhere; }
.finger-state.is-ready { --finger-tone: var(--bz-fg-mid); }
.finger-state.is-running { --finger-tone: var(--bz-accent); }
.finger-state.is-done { --finger-tone: var(--bz-success); }
.finger-state.is-partial { --finger-tone: var(--bz-warning); }
.finger-state.is-failed { --finger-tone: var(--bz-danger); }
.finger-state__dot { position: relative; flex: none; width: var(--bz-space-2); height: var(--bz-space-2); border-radius: 50%; background: var(--finger-tone); }
.finger-state.is-empty .finger-state__dot { background: none; border: 1px solid var(--finger-tone); }
/* While the effect is made, a ring leaves the dot. It stops with the run. */
.finger-state.is-running .finger-state__dot::after { content: ""; position: absolute; inset: 0; border-radius: 50%; border: 1px solid var(--finger-tone); animation: finger-running 1.6s var(--bz-ease-out) infinite; }
.finger-now { max-width: 56ch; color: var(--bz-fg-mid); font-size: var(--bz-type-reading); line-height: var(--bz-leading-reading); overflow-wrap: anywhere; }
.finger-progress { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--bz-space-3); align-items: center; }
.finger-progress .bz-metric { font-size: var(--bz-type-metric-dense); line-height: var(--bz-leading-metric); color: var(--bz-fg); border-radius: var(--bz-r-xs); white-space: nowrap; }
.finger-notice { display: flex; gap: var(--bz-space-3); align-items: flex-start; padding: var(--bz-space-2) var(--bz-space-4); border-left: 2px solid var(--bz-danger); border-radius: 0 var(--bz-r-sm) var(--bz-r-sm) 0; background: var(--bz-danger-soft); overflow-wrap: anywhere; }
.finger-notice .material-symbols-outlined { color: var(--bz-danger); }
.finger-figure { display: inline-flex; flex-direction: column; gap: var(--bz-space-1); min-width: 0; border-radius: var(--bz-r-xs); animation: finger-in var(--bz-dur-slow) var(--bz-ease-out) both; }
.finger-figure dd b { font-size: var(--bz-type-28); line-height: var(--bz-leading-metric); color: var(--bz-fg); }
.finger-figure.is-partial dd b { color: var(--bz-warning); }
.finger-figure dt { font-size: var(--bz-type-label); line-height: var(--bz-leading-label); color: var(--bz-fg-mid); overflow-wrap: anywhere; }
.finger-actions { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); align-items: center; }

/* The world inside the frame: its title 12px over the fields, the run a group (24px) below them. */
.finger-form { margin-top: var(--bz-space-6); display: grid; gap: var(--bz-space-3); min-width: 0; }
.finger-form__body { display: grid; gap: var(--bz-space-5); min-width: 0; }
.finger-run { display: grid; gap: var(--bz-space-3); justify-items: start; min-width: 0; }
.finger-form h3 { font-family: var(--bz-font-body); font-size: var(--bz-type-item-title); line-height: var(--bz-leading-item-title); font-weight: var(--bz-weight-strong); color: var(--bz-fg); }
.finger-fields { min-width: 0; border: 0; }
.finger-options { display: grid; gap: var(--bz-space-5); align-content: start; min-width: 0; }
.finger-field { display: grid; gap: var(--bz-space-2); align-content: start; min-width: 0; }
.finger-field > label, .finger-field__label { font-size: var(--bz-type-label); line-height: var(--bz-leading-label); color: var(--bz-fg-mid); }
.finger-input { width: 100%; min-width: 0; min-height: 132px; padding: var(--bz-space-2) var(--bz-space-3); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-sm); background: var(--bz-bg); color: var(--bz-fg); font: inherit; resize: vertical; }
.finger-input::placeholder { color: var(--bz-fg-low); }
.finger-input:focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; }
.finger-input:disabled { color: var(--bz-fg-mid); cursor: default; }

/* A choice among a few: the real radio keeps the keyboard, its label is what is seen. */
.finger-choices { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); }
.finger-choices input { position: absolute; opacity: 0; width: 1px; height: 1px; pointer-events: none; }
.finger-choices label { display: inline-flex; align-items: center; min-height: 36px; padding: var(--bz-space-1) var(--bz-space-3); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-sm); color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); cursor: pointer; transition: background var(--bz-dur-fast) var(--bz-ease), border-color var(--bz-dur-fast) var(--bz-ease), color var(--bz-dur-fast) var(--bz-ease); }
.finger-choices label:hover { color: var(--bz-fg); border-color: var(--bz-fg-low); }
.finger-choices input:checked + label { background: var(--bz-control-selected-bg); border-color: var(--bz-control-selected-border); color: var(--bz-control-selected-fg); font-weight: var(--bz-weight-strong); }
.finger-choices input:disabled + label { cursor: default; }
.finger-choices input:disabled:not(:checked) + label:hover { color: var(--bz-fg-mid); border-color: var(--bz-border-strong); }
.finger-choices input:focus-visible + label { outline: 2px solid var(--bz-accent); outline-offset: 2px; }

.finger-network { display: flex; gap: var(--bz-space-2); align-items: flex-start; max-width: var(--bz-measure); color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-body); overflow-wrap: anywhere; }
.finger-network .material-symbols-outlined { font-size: var(--bz-type-18); color: var(--bz-fg-low); }

@keyframes finger-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
@keyframes finger-running { from { transform: scale(1); opacity: 0.9; } to { transform: scale(2.6); opacity: 0; } }

@container (min-width: 1100px) {
  .finger-form { margin-top: var(--bz-space-7); }
}
@container (max-width: 720px) {
  .finger-head, .finger-fields { grid-template-columns: minmax(0, 1fr); }
  .finger-actions .bz-btn { flex: 1 1 auto; }
}
@media (prefers-reduced-motion: reduce) {
  .finger-screen video, .finger-figure, .finger-state.is-running .finger-state__dot::after { animation: none; }
  .finger-drop, .finger-choices label { transition: none; }
}
</style>
