<template>
  <!-- Every label comes from the catalog (`captioningScreen.*`): the phrase bridge for older screens stays out. -->
  <div class="cap" data-i18n-skip>
    <!-- Where the work stands: the video, its state, and how much of it has a description. -->
    <section class="cap-head" :class="{ 'is-open': videoLoaded }">
      <figure ref="captionDisplay" class="cap-stage" :class="{ 'is-fullscreen': isFullscreen }" :aria-label="$t('captioningScreen.stage')">
        <div class="cap-screen">
          <video
            v-if="videoSrc"
            ref="videoPlayer"
            class="cap-video"
            :src="videoSrc"
            crossorigin="anonymous"
            @loadedmetadata="onVideoLoaded"
            @timeupdate="onTimeUpdate"
            @ended="onVideoEnded"
            @play="onVideoPlay"
            @pause="onVideoPause"
            @error="onVideoError"
          ></video>
          <!-- A click on the picture plays or pauses; the named control for it stands beside the state. -->
          <div v-if="videoLoaded" class="cap-screen__toggle" :class="{ 'is-shown': showOverlayIcon || !hasEverPlayed || !isPlaying }" aria-hidden="true" @click="togglePlayPause">
            <span class="material-symbols-outlined">{{ isPlaying ? 'pause' : 'play_arrow' }}</span>
          </div>
          <canvas ref="captureCanvas" hidden></canvas>
          <p v-if="isGenerating && !videoLoaded" class="cap-screen__wait">
            <span class="material-symbols-outlined cap-spin" aria-hidden="true">progress_activity</span>
            <span>{{ generationStatus }}</span>
          </p>
          <!-- Before a video is open, the stage is where one is chosen: one way in, not two. -->
          <button v-else-if="!videoLoaded" type="button" class="cap-drop" @click="selectVideoFile">
            <span class="material-symbols-outlined" aria-hidden="true">video_file</span>
            <strong>{{ $t('captioningScreen.chooseFile') }}</strong>
          </button>
          <button v-if="videoLoaded" v-tip="fullscreenLabel" type="button" class="cap-tool cap-screen__full" :aria-label="fullscreenLabel" @click="toggleFullscreen"><span class="material-symbols-outlined" aria-hidden="true">{{ isFullscreen ? 'fullscreen_exit' : 'fullscreen' }}</span></button>
        </div>
        <div v-if="videoLoaded && totalDuration > 0" class="cap-progress">
          <span>{{ formatTime(currentTime) }}</span>
          <span class="cap-progress__track" role="progressbar" :aria-label="$t('captioningScreen.position')" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="Math.round(playbackProgress)"><span :style="{ width: playbackProgress + '%' }"></span></span>
          <span>{{ formatTime(totalDuration) }}</span>
        </div>
        <figcaption v-if="videoLoaded" class="cap-caption" :class="{ 'is-idle': !currentCaption }" aria-live="polite">{{ currentCaption || captionIdleText }}</figcaption>
      </figure>

      <div class="cap-status">
        <div class="cap-where">
          <p class="cap-state" :class="`is-${stageState}`" role="status">
            <span class="cap-state__dot" aria-hidden="true"></span>
            <strong>{{ stateLabel }}</strong>
          </p>
          <p v-if="(videoLoaded || isGenerating) && videoFilename" class="cap-file">
            <span class="material-symbols-outlined" aria-hidden="true">movie</span>
            <span>{{ videoFilename }}</span>
          </p>
          <p class="cap-now">
            <span v-if="isAnalyzing || isGenerating" class="material-symbols-outlined cap-spin" aria-hidden="true">progress_activity</span>
            <span>{{ nowText }}</span>
          </p>
          <!-- The list becomes a result to review when it is saved: the owner sees whether what is listed is what was saved. -->
          <p v-if="transcript.length" v-tip="$t('captioningScreen.savedTip')" class="cap-saved" :class="{ 'is-on': isSaved }" tabindex="0">
            <span class="material-symbols-outlined" aria-hidden="true">{{ isSaved ? 'check_circle' : 'pending' }}</span>
            <span>{{ isSaved ? $t('captioningScreen.savedYes') : $t('captioningScreen.savedNo') }}</span>
          </p>
        </div>

        <p v-if="analysisError" v-tip="analysisErrorDetail" class="cap-notice" role="alert" :tabindex="analysisErrorDetail ? 0 : null">
          <span class="material-symbols-outlined" aria-hidden="true">error</span>
          <span>{{ analysisError }}</span>
        </p>

        <div v-if="videoLoaded" class="cap-actions">
          <button type="button" class="bz-btn" :class="{ 'bz-btn--primary': !exportLeads }" @click="togglePlayPause">
            <span class="material-symbols-outlined" aria-hidden="true">{{ isPlaying ? 'pause' : 'play_arrow' }}</span>
            {{ playLabel }}
          </button>
          <button v-tip="$t('captioningScreen.startOverTip')" type="button" class="bz-btn bz-btn--destructive" @click="resetAll">
            <span class="material-symbols-outlined" aria-hidden="true">restart_alt</span>
            {{ $t('captioningScreen.startOver') }}
          </button>
        </div>

        <!-- The other source fetches from the network: it says so beside the address, before anything is downloaded. -->
        <details v-else class="cap-more" :open="selectedMode === 'url'" @toggle="selectedMode = $event.target.open ? 'url' : 'file'">
          <summary><span class="material-symbols-outlined cap-more__mark" aria-hidden="true">chevron_right</span>{{ $t('captioningScreen.sourceUrl') }}</summary>
          <div class="cap-field">
            <label for="caption_url">{{ $t('captioningScreen.urlLabel') }}</label>
            <span class="cap-inline">
              <input id="caption_url" v-model="videoUrl" type="text" class="cap-input" :placeholder="$t('captioningScreen.urlPlaceholder')" autocomplete="off" spellcheck="false" aria-describedby="caption_url_notice" @keyup.enter="loadVideoFromUrl" />
              <button v-tip="videoUrl ? '' : $t('captioningScreen.downloadTip')" type="button" class="bz-btn" :disabled="!videoUrl" aria-describedby="caption_url_notice" @click="loadVideoFromUrl">
                <span class="material-symbols-outlined" aria-hidden="true">download</span>
                {{ $t('captioningScreen.download') }}
              </button>
            </span>
            <p id="caption_url_notice" class="cap-network">
              <span class="material-symbols-outlined" aria-hidden="true">cloud_download</span>
              <span>{{ urlNotice }}</span>
            </p>
          </div>
        </details>

        <p v-if="sourceError && !videoLoaded" v-tip="sourceErrorDetail" class="cap-notice" role="alert" :tabindex="sourceErrorDetail ? 0 : null">
          <span class="material-symbols-outlined" aria-hidden="true">error</span>
          <span>{{ sourceError }}</span>
        </p>

        <details class="cap-more">
          <summary><span class="material-symbols-outlined cap-more__mark" aria-hidden="true">chevron_right</span><span id="caption_interval_label">{{ $t('captioningScreen.interval') }}</span> <b class="bz-metric">{{ captureInterval }}</b> {{ $t('captioningScreen.secondsUnit') }}</summary>
          <div class="cap-field">
            <input v-model.number="captureInterval" class="cap-range" type="range" min="1" max="10" step="1" aria-labelledby="caption_interval_label" />
            <small>{{ $t('captioningScreen.intervalHelp') }}</small>
          </div>
        </details>

        <p class="cap-scope">{{ $t('captioningScreen.scope') }}</p>
      </div>

      <dl v-if="figures.length" class="cap-figures">
        <div v-for="figure in figures" :key="figure.key" v-tip="figure.tip" class="cap-figure" :class="{ 'is-warn': figure.warn }" tabindex="0">
          <dd>
            <b class="bz-metric">{{ figure.value }}</b>
            <span v-if="figure.warn" class="material-symbols-outlined" aria-hidden="true">warning</span>
            <span v-if="figure.unit">{{ figure.unit }}</span>
          </dd>
          <dt>{{ $t(figure.key) }}</dt>
        </div>
      </dl>
    </section>

    <div class="cap-body">
      <!-- The timed account itself, and the file other tools open. -->
      <section class="cap-section">
        <header class="cap-section__head">
          <h3>{{ $t('captioningScreen.cuesTitle') }}</h3>
          <button v-if="transcript.length" type="button" class="bz-btn bz-btn--sm" :class="{ 'bz-btn--primary': exportLeads }" @click="exportTranscript">
            <span class="material-symbols-outlined" aria-hidden="true">download</span>
            {{ $t('captioningScreen.exportSrt') }}
          </button>
        </header>
        <div v-if="!transcript.length" class="cap-empty">
          <strong>{{ $t('captioningScreen.cuesEmpty') }}</strong>
          <p>{{ $t('captioningScreen.cuesEmptyHelp') }}</p>
        </div>
        <ol v-else ref="transcriptContainer" class="cap-list cap-list--cues">
          <li v-for="(entry, index) in transcript" :key="index" class="cap-line" :class="{ 'is-current': activeCueIndex === index }">
            <component :is="videoLoaded ? 'button' : 'div'" class="cap-cue" :type="videoLoaded ? 'button' : null" @click="seekToEntry(entry)">
              <time>{{ formatTime(entry.timestamp) }}</time>
              <span>{{ entry.text }}</span>
            </component>
            <button v-tip="$t('captioningScreen.cueRemove')" type="button" class="cap-tool" :aria-label="$t('captioningScreen.cueRemove')" @click="deleteEntry(index)"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>
          </li>
        </ol>
      </section>

      <section v-if="sessionHistory.length" class="cap-section">
        <header class="cap-section__head">
          <h3>{{ $t('captioningScreen.sessionsTitle') }}</h3>
        </header>
        <ul class="cap-list">
          <li v-for="(session, index) in sessionHistory.slice(0, 5)" :key="index" class="cap-line">
            <button type="button" class="cap-cue cap-cue--session" @click="loadSession(session)">
              <strong>{{ session.filename || $t('captioningScreen.sessionUntitled') }}</strong>
              <small>{{ sessionMeta(session) }}</small>
            </button>
            <button v-tip="$t('captioningScreen.sessionRemove')" type="button" class="cap-tool" :aria-label="$t('captioningScreen.sessionRemove')" @click="deleteSession(index)"><span class="material-symbols-outlined" aria-hidden="true">delete</span></button>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>

<script>
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from "vue";
import { getAuthHeaders } from "../../services/auth.service.js";
import { i18n } from "../../i18n/index.js";
import { vTip } from "../../services/company/guide/tooltip.js";
import { screenError, responseFailure, failureText, failureDetail } from "./serviceError.js";

const STORAGE_KEY = "video-captioning-sessions";
const MAX_FRAME_WIDTH = 960;
const JPEG_QUALITY = 0.88;
const SIMILARITY_THRESHOLD = 0.7;

const API_BASE =
  (typeof process !== "undefined" && process.env?.VITE_API_BASE) ||
  (window?.electronAPI?.env && window.electronAPI.env.API_BASE) ||
  "http://127.0.0.1:65000";

// The words of a description, in any language: Chinese and Japanese are not written with spaces, and
// letters outside a-z are words too, so two different descriptions never read as the same empty set.
function wordsOf(text) {
  const lower = String(text || "").toLocaleLowerCase();
  if (typeof Intl.Segmenter === "function") {
    return new Set([...new Intl.Segmenter(undefined, { granularity: "word" }).segment(lower)].filter((part) => part.isWordLike).map((part) => part.segment));
  }
  return new Set(lower.replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean));
}

/**
 * Simple word-overlap similarity (Jaccard) to detect near-duplicate captions.
 */
function textSimilarity(a, b) {
  if (!a || !b) return 0;
  const wordsA = wordsOf(a);
  const wordsB = wordsOf(b);
  let intersection = 0;
  for (const w of wordsA) {
    if (wordsB.has(w)) intersection++;
  }
  const union = new Set([...wordsA, ...wordsB]).size;
  return union === 0 ? 0 : intersection / union;
}

// A frame that shows the same picture as the last description adds none: it marks that description as still
// seen at that frame. A description stands from its frame until the next one, for at most twice the capture
// interval after the last frame that still showed it, and never past the end of the video. The exported file
// and the share described on the head both use this one rule.
const lastSeen = (entry) => Math.max(Number(entry.timestamp) || 0, Number(entry.seenUntil) || 0);
function cueEnd(entries, index, interval, total) {
  const reach = lastSeen(entries[index]) + interval * 2;
  return Math.min(entries[index + 1]?.timestamp ?? Infinity, reach, total > 0 ? total : Infinity);
}
// What is kept of a description: its time, its text and, when later frames repeated it, the last of them.
const keptEntry = (entry) => ({
  timestamp: Number(entry.timestamp || 0),
  text: String(entry.text || ""),
  ...(Number(entry.seenUntil) > Number(entry.timestamp || 0) ? { seenUntil: Number(entry.seenUntil) } : {}),
});

export default {
  name: "VideoCaptioningSkill",
  directives: { tip: vTip },

  props: {
    skill: { type: Object, default: null },
    modelAvailable: { type: [Function, Boolean], default: true },
  },

  emits: ["caption-created", "status-update"],

  setup(props, { emit }) {
    // ─── Refs ────────────────────────────────────────────────────────
    const videoPlayer = ref(null);
    const captureCanvas = ref(null);
    const captionDisplay = ref(null);
    const transcriptContainer = ref(null);
    const activeCueEl = ref(null);

    // ─── State ───────────────────────────────────────────────────────
    const selectedMode = ref("file");
    const videoSrc = ref("");
    const videoUrl = ref("");
    const videoFilename = ref("");
    const videoLoaded = ref(false);
    const isPlaying = ref(false);
    const isFullscreen = ref(false);
    const videoEnded = ref(false);
    const isGenerating = ref(false);
    const isAnalyzing = ref(false);
    const analysisError = ref("");
    // Why a source could not be opened, said beside the source until the next attempt.
    const sourceError = ref("");
    // Each failure line keeps the service's words behind it; a new line, or none, drops them.
    const analysisErrorDetail = ref(null);
    const sourceErrorDetail = ref(null);
    watch(analysisError, () => { analysisErrorDetail.value = null; }, { flush: "sync" });
    watch(sourceError, () => { sourceErrorDetail.value = null; }, { flush: "sync" });
    // The cues as last saved: the screen says whether what is listed is what was saved.
    const savedSnapshot = ref("");
    const generationStatus = ref("");
    const generationProgress = ref(0);
    const showOverlayIcon = ref(false);
    const hasEverPlayed = ref(false);
    const modelLoading = ref(false);
    const modelReady = ref(false);

    const captioningActive = ref(true);
    const captureInterval = ref(3);
    const currentTime = ref(0);
    const totalDuration = ref(0);
    const currentCaption = ref("");
    const transcript = ref([]);
    const sessionHistory = ref([]);

    let captureTimer = null;
    let captureInFlight = false;
    let sourceRevision = 0;
    let overlayTimeout = null;

    // ─── Active Cue Tracking ─────────────────────────────────────────
    const activeCueIndex = computed(() => {
      const t = currentTime.value;
      const entries = transcript.value;
      if (entries.length === 0) return -1;
      let best = -1;
      for (let i = 0; i < entries.length; i++) {
        if (entries[i].timestamp <= t) best = i;
        else break;
      }
      return best;
    });

    // Scroll transcript to bottom when new entries are added (not on cue change)
    watch(
      () => transcript.value.length,
      () => {
        nextTick(() => {
          if (transcriptContainer.value) {
            transcriptContainer.value.scrollTop =
              transcriptContainer.value.scrollHeight;
          }
        });
      },
    );

    // ─── Computed ────────────────────────────────────────────────────
    const playbackProgress = computed(() => {
      if (!totalDuration.value) return 0;
      return (currentTime.value / totalDuration.value) * 100;
    });

    // ─── Video Loading ───────────────────────────────────────────────
    const selectVideoFile = async () => {
      sourceError.value = "";
      try {
        const filePath = await window.electronAPI?.selectVideoFile?.();
        if (filePath) {
          sourceRevision++;
          videoFilename.value = filePath.split(/[\\/]/).pop() || i18n.t("captioningScreen.sessionUntitled");
          videoSrc.value = `local-video://${filePath}`;
          return;
        }
      } catch (e) {
        console.warn(
          "[VideoCaptioning] IPC file select unavailable, using fallback:",
          e,
        );
      }
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "video/*";
      input.onchange = (event) => {
        const file = event.target.files[0];
        if (file) {
          sourceRevision++;
          videoFilename.value = file.name;
          videoSrc.value = URL.createObjectURL(file);
        }
      };
      input.click();
    };

    const loadVideoFromUrl = async () => {
      if (!videoUrl.value) return;
      const url = videoUrl.value.trim();
      sourceError.value = "";

      let urlPath;
      try {
        urlPath = new URL(url).pathname.toLowerCase();
      } catch {
        sourceError.value = i18n.t("captioningScreen.errorUrl");
        return;
      }

      const directExts = [
        ".mp4",
        ".webm",
        ".mov",
        ".avi",
        ".mkv",
        ".ogv",
        ".m4v",
      ];
      const isDirect = directExts.some((ext) => urlPath.endsWith(ext));

      if (!isDirect) {
        sourceError.value = i18n.t("captioningScreen.errorNotDirect");
        return;
      }

      videoFilename.value = url.split("/").pop()?.split("?")[0] || i18n.t("captioningScreen.sessionUntitled");
      isGenerating.value = true;
      generationStatus.value = i18n.t("captioningScreen.downloading");
      generationProgress.value = 20;

      try {
        const tempPath = await window.electronAPI?.downloadVideoToTemp?.(url);
        if (tempPath) {
          sourceRevision++;
          videoSrc.value = `local-video://${tempPath}`;
          generationProgress.value = 100;
        } else {
          throw screenError("captioningScreen.errorDownload");
        }
      } catch (e) {
        console.error("[VideoCaptioning] Failed to download video:", e);
        isGenerating.value = false;
        generationStatus.value = "";
        sourceError.value = failureText(e, "captioningScreen.errorDownload");
        sourceErrorDetail.value = failureDetail(e);
      }
    };

    // ─── Frame Extraction ────────────────────────────────────────────
    const captureFrame = () => {
      const video = videoPlayer.value;
      const canvas = captureCanvas.value;
      if (!video || !canvas) return null;

      const scale = Math.min(1, MAX_FRAME_WIDTH / video.videoWidth);
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);

      const ctx = canvas.getContext("2d");
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", JPEG_QUALITY);
    };

    // ─── Vision Analysis ─────────────────────────────────────────────
    const analyzeFrame = async (imageDataUrl, frameTime) => {
      if (isAnalyzing.value || !captioningActive.value) return null;
      isAnalyzing.value = true;
      modelLoading.value = !modelReady.value;
      analysisError.value = "";

      try {
        const base64Data = imageDataUrl.includes(",")
          ? imageDataUrl.split(",")[1]
          : imageDataUrl;

        // The descriptions are read on the screen and in the file, in the screen's language.
        let language = "English";
        try { language = new Intl.DisplayNames(["en"], { type: "language" }).of(i18n.state.locale) || language; } catch { /* English */ }
        const prompt = `Describe this video frame at ${frameTime.toFixed(1)}s. Focus on visible action, people, objects, text on screen, and scene composition. Keep it concise and factual in 1-2 sentences. Write in ${language}.`;

        const response = await fetch(`${API_BASE}/vision/caption`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...getAuthHeaders() },
          body: JSON.stringify({
            image_base64: base64Data,
            prompt,
            max_tokens: 200,
            auto_download: false,
          }),
        });

        const data = await response.json().catch(() => ({}));
        // A missing file (409, 412, model_missing) is said as a download requirement; anything else as this frame's failure.
        if (!response.ok || response.status === 202 || data.success === false || !String(data.response || "").trim()) {
          throw responseFailure("captioningScreen.errorFrame", response, data);
        }
        modelReady.value = true;
        return data.response.trim();
      } catch (e) {
        console.error("[VideoCaptioning] Frame analysis error:", e);
        analysisError.value = failureText(e, "captioningScreen.errorFrame");
        analysisErrorDetail.value = failureDetail(e);
        videoPlayer.value?.pause();
        stopCaptionLoop();
        return null;
      } finally {
        isAnalyzing.value = false;
        modelLoading.value = false;
      }
    };

    // A new description is listed; one that repeats the last (the picture has not changed) only marks that the
    // last still holds at this frame, so the time it covers counts as described.
    const takeDescription = (text, frameTime) => {
      const entries = transcript.value;
      const last = entries[entries.length - 1];
      if (last && textSimilarity(text, last.text) >= SIMILARITY_THRESHOLD) {
        if (frameTime > lastSeen(last)) last.seenUntil = frameTime;
        return false;
      }
      currentCaption.value = text;
      entries.push({ timestamp: frameTime, text });
      entries.sort((a, b) => a.timestamp - b.timestamp);
      return true;
    };

    // ─── Caption Loop ────────────────────────────────────────────────
    const startCaptionLoop = () => {
      stopCaptionLoop();
      captureTimer = setInterval(async () => {
        if (captureInFlight || !isPlaying.value || !captioningActive.value)
          return;
        captureInFlight = true;
        const revision = sourceRevision;

        try {
          const frame = captureFrame();
          if (!frame) return;

          const frameTime = videoPlayer.value?.currentTime || 0;
          const caption = await analyzeFrame(frame, frameTime);

          if (caption && revision === sourceRevision) {
            takeDescription(caption, frameTime);
            // The final inference can finish after playback has ended/paused.
            // Save that last result too; it is part of the requested result.
            if (!isPlaying.value) saveSession();
          }
        } finally {
          captureInFlight = false;
        }
      }, captureInterval.value * 1000);
    };

    const stopCaptionLoop = () => {
      if (captureTimer) {
        clearInterval(captureTimer);
        captureTimer = null;
      }
      captureInFlight = false;
    };

    // ─── Playback Controls ───────────────────────────────────────────
    const playVideo = () => {
      const video = videoPlayer.value;
      if (!video || !videoLoaded.value) return;
      if (videoEnded.value) {
        video.currentTime = 0;
        videoEnded.value = false;
      }
      video.play();
    };

    const pauseVideo = () => {
      videoPlayer.value?.pause();
    };

    const togglePlayPause = () => {
      if (!videoLoaded.value) return;
      if (isPlaying.value) {
        pauseVideo();
      } else {
        playVideo();
      }
      // Flash overlay icon briefly
      showOverlayIcon.value = true;
      clearTimeout(overlayTimeout);
      overlayTimeout = setTimeout(() => {
        showOverlayIcon.value = false;
      }, 800);
    };

    const toggleCaptioning = () => {
      captioningActive.value = !captioningActive.value;
      if (captioningActive.value && isPlaying.value) {
        startCaptionLoop();
      } else {
        stopCaptionLoop();
      }
    };

    const seekToEntry = (entry) => {
      const video = videoPlayer.value;
      if (!video) return;
      video.currentTime = entry.timestamp;
      currentCaption.value = entry.text;
    };

    const deleteEntry = (index) => {
      transcript.value.splice(index, 1);
      if (transcript.value.length === 0) {
        currentCaption.value = "";
      }
    };

    // ─── Video Events ────────────────────────────────────────────────
    const onVideoLoaded = () => {
      const video = videoPlayer.value;
      if (!video) return;
      videoLoaded.value = true;
      totalDuration.value = video.duration;
      isGenerating.value = false;
      hasEverPlayed.value = false;
    };

    const onTimeUpdate = () => {
      currentTime.value = videoPlayer.value?.currentTime || 0;
      // Only sync caption from cue index when NOT actively captioning
      // (i.e. during scrubbing/seeking through existing transcript).
      // While captioning is live, the caption loop sets currentCaption directly.
      if (!captioningActive.value || !isPlaying.value) {
        const idx = activeCueIndex.value;
        if (idx >= 0 && transcript.value[idx]) {
          currentCaption.value = transcript.value[idx].text;
        }
      }
    };

    // A file the player cannot read is said beside the source, and the source is offered again.
    const onVideoError = () => {
      if (videoLoaded.value) return;
      if (videoSrc.value?.startsWith("blob:")) URL.revokeObjectURL(videoSrc.value);
      videoSrc.value = "";
      isGenerating.value = false;
      generationStatus.value = "";
      sourceError.value = i18n.t("captioningScreen.errorPlay");
    };

    const onVideoEnded = () => {
      isPlaying.value = false;
      videoEnded.value = true;
      stopCaptionLoop();
      saveSession();
    };

    const onVideoPlay = () => {
      isPlaying.value = true;
      hasEverPlayed.value = true;
      videoEnded.value = false;
      if (captioningActive.value) startCaptionLoop();
    };

    const onVideoPause = () => {
      isPlaying.value = false;
      stopCaptionLoop();
      saveSession();
    };

    // ─── Fullscreen ──────────────────────────────────────────────────
    const toggleFullscreen = () => {
      if (isFullscreen.value) exitFullscreen();
      else enterFullscreen();
    };

    const enterFullscreen = () => {
      const el = captionDisplay.value;
      if (!el) return;
      if (el.requestFullscreen) el.requestFullscreen();
      else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
      isFullscreen.value = true;
    };

    const exitFullscreen = () => {
      if (document.exitFullscreen) document.exitFullscreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      isFullscreen.value = false;
    };

    const handleFullscreenChange = () => {
      if (!document.fullscreenElement && !document.webkitFullscreenElement) {
        isFullscreen.value = false;
      }
    };

    const handleKeydown = (e) => {
      if (e.key === "Escape" && isFullscreen.value) exitFullscreen();
      if (e.key === " " && videoLoaded.value && !e.target.closest('input, textarea, select, button, [contenteditable="true"]')) {
        e.preventDefault();
        togglePlayPause();
      }
    };

    // ─── Transcript Export ───────────────────────────────────────────
    const buildSrt = () => {
      let srt = "";
      transcript.value.forEach((entry, i) => {
        const startTime = formatSRT(entry.timestamp);
        const endTime = formatSRT(cueEnd(transcript.value, i, captureInterval.value, totalDuration.value));
        srt += `${i + 1}\n${startTime} --> ${endTime}\n${entry.text}\n\n`;
      });
      return srt;
    };

    const exportTranscript = () => {
      if (transcript.value.length === 0) return;
      saveSession();

      const blob = new Blob([buildSrt()], { type: "text/srt" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${videoFilename.value || i18n.t("captioningScreen.sessionUntitled")}_captions.srt`;
      a.click();
      URL.revokeObjectURL(url);
    };

    const formatSRT = (seconds) => {
      const total = Math.max(0, Math.round(Number(seconds || 0) * 1000));
      const h = Math.floor(total / 3600000);
      const m = Math.floor(total / 60000) % 60;
      const s = Math.floor(total / 1000) % 60;
      const ms = total % 1000;
      return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
    };

    const formatTime = (seconds) => {
      if (!seconds || isNaN(seconds)) return "0:00";
      const m = Math.floor(seconds / 60);
      const s = Math.floor(seconds % 60);
      return `${m}:${String(s).padStart(2, "0")}`;
    };

    const formatDuration = (seconds) => {
      if (!seconds || isNaN(seconds)) return "";
      return formatTime(seconds);
    };

    const formatDate = (iso) => {
      try {
        // A session saved without a date shows none, not "Invalid Date".
        if (!iso || Number.isNaN(new Date(iso).getTime())) return "";
        return new Date(iso).toLocaleDateString(i18n.state.locale, {
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });
      } catch {
        return iso;
      }
    };

    // ─── Session Persistence ─────────────────────────────────────────
    let lastSavedSession = "";
    const saveSession = () => {
      if (transcript.value.length === 0) return;

      const session = {
        filename: videoFilename.value,
        entryCount: transcript.value.length,
        duration: totalDuration.value,
        captureInterval: captureInterval.value,
        captionType: "visual-descriptions",
        transcript: transcript.value.map(keptEntry),
        createdAt: new Date().toISOString(),
      };
      const signature = JSON.stringify({ ...session, createdAt: undefined });
      if (signature === lastSavedSession) return;
      lastSavedSession = signature;
      savedSnapshot.value = JSON.stringify(session.transcript);

      sessionHistory.value.unshift(session);
      if (sessionHistory.value.length > 10) {
        sessionHistory.value = sessionHistory.value.slice(0, 10);
      }

      emit("caption-created", session);
    };

    const loadSession = (session) => {
      transcript.value = (session.transcript || []).map(keptEntry);
      videoFilename.value = session.filename || i18n.t("captioningScreen.sessionUntitled");
      totalDuration.value = Number(session.duration) || 0;
      captureInterval.value = Number(session.captureInterval) || 3;
      currentCaption.value =
        transcript.value.length > 0
          ? transcript.value[transcript.value.length - 1].text
          : "";
      savedSnapshot.value = JSON.stringify(transcript.value);
    };

    const deleteSession = (index) => {
      sessionHistory.value.splice(index, 1);
    };

    const saveSessionHistory = async () => {
      try {
        const store = window.electronAPI?.store;
        if (store?.set) {
          const plain = sessionHistory.value.map((s) => ({
            filename: String(s.filename || ""),
            entryCount: Number(s.entryCount || 0),
            duration: Number(s.duration || 0),
            captureInterval: Number(s.captureInterval || 3),
            captionType: s.captionType || "visual-descriptions",
            createdAt: String(s.createdAt || ""),
            transcript: (s.transcript || []).map(keptEntry),
          }));
          await store.set(STORAGE_KEY, structuredClone(plain));
        }
      } catch (e) {
        console.error("[VideoCaptioning] Failed to save session history:", e);
      }
    };

    const loadSessionHistory = async () => {
      try {
        const store = window.electronAPI?.store;
        if (store?.get) {
          const data = await store.get(STORAGE_KEY, []);
          if (Array.isArray(data)) {
            sessionHistory.value = data;
          }
        }
      } catch (e) {
        console.warn("[VideoCaptioning] Failed to load session history:", e);
      }
    };

    // ─── Reset ───────────────────────────────────────────────────────
    const resetAll = () => {
      sourceRevision++;
      stopCaptionLoop();
      if (videoPlayer.value) {
        videoPlayer.value.pause();
        videoPlayer.value.currentTime = 0;
      }
      if (isFullscreen.value) exitFullscreen();

      if (transcript.value.length > 0) saveSession();

      videoSrc.value = "";
      videoLoaded.value = false;
      isPlaying.value = false;
      videoEnded.value = false;
      hasEverPlayed.value = false;
      currentCaption.value = "";
      transcript.value = [];
      currentTime.value = 0;
      totalDuration.value = 0;
      lastSavedSession = "";
      savedSnapshot.value = "";
    };

    // ─── Where the work stands ───────────────────────────────────────
    // The team exists to deliver a timed written account of the picture: the head says how much of
    // the video has one. Every figure is counted here from the cues, never written by a model.
    const STATE_KEYS = {
      idle: "captioningScreen.stateIdle",
      loading: "captioningScreen.stateLoading",
      session: "captioningScreen.stateSession",
      ready: "captioningScreen.stateReady",
      live: "captioningScreen.stateLive",
      paused: "captioningScreen.statePaused",
      ended: "captioningScreen.stateEnded",
    };
    // Once the video is over, saving the account is the one strong action; until then, playing it is.
    const exportLeads = computed(() => transcript.value.length > 0 && ["ended", "session"].includes(stageState.value));
    const stageState = computed(() => {
      if (videoLoaded.value) return isPlaying.value ? "live" : videoEnded.value ? "ended" : hasEverPlayed.value ? "paused" : "ready";
      if (isGenerating.value) return "loading";
      return transcript.value.length ? "session" : "idle";
    });
    const stateLabel = computed(() => i18n.t(STATE_KEYS[stageState.value]));
    const nowText = computed(() => {
      const seconds = captureInterval.value;
      if (stageState.value === "live") {
        if (modelLoading.value) return i18n.t("captioningScreen.nowFirst");
        return isAnalyzing.value ? i18n.t("captioningScreen.nowReading") : i18n.t("captioningScreen.nowLive", { seconds });
      }
      if (stageState.value === "session") return i18n.t("captioningScreen.nowSession", { name: videoFilename.value });
      return i18n.t({
        idle: "captioningScreen.nowIdle",
        loading: "captioningScreen.nowLoading",
        ready: "captioningScreen.nowReady",
        paused: "captioningScreen.nowPaused",
        ended: "captioningScreen.nowEnded",
      }[stageState.value], { seconds });
    });
    const playLabel = computed(() => i18n.t(
      isPlaying.value ? "captioningScreen.pause"
        : videoEnded.value ? "captioningScreen.replay"
          : hasEverPlayed.value ? "captioningScreen.resume" : "captioningScreen.play",
    ));
    const fullscreenLabel = computed(() => i18n.t(isFullscreen.value ? "captioningScreen.fullscreenExit" : "captioningScreen.fullscreenEnter"));
    const captionIdleText = computed(() => i18n.t(
      isAnalyzing.value ? "captioningScreen.nowReading"
        : isPlaying.value ? "captioningScreen.captionWaiting" : "captioningScreen.captionIdle",
    ));
    const isSaved = computed(() => transcript.value.length > 0 && savedSnapshot.value === JSON.stringify(transcript.value));
    // The time the descriptions cover is the time the exported file gives them (cueEnd): a stretch beyond
    // it counts as left undescribed, which is the team's own test of a delivered file.
    const describedSeconds = computed(() => {
      const entries = transcript.value;
      return entries.reduce((sum, entry, index) => sum + Math.max(0, cueEnd(entries, index, captureInterval.value, totalDuration.value) - entry.timestamp), 0);
    });
    // The longest part of the video no description covers, its start and its end included.
    const longestGap = computed(() => {
      const entries = transcript.value, total = totalDuration.value || 0;
      let longest = 0, covered = 0;
      entries.forEach((entry, index) => {
        longest = Math.max(longest, entry.timestamp - covered);
        covered = Math.max(covered, cueEnd(entries, index, captureInterval.value, total));
      });
      return Math.max(longest, total - covered);
    });
    const figures = computed(() => {
      const total = totalDuration.value, limit = captureInterval.value * 2, list = [];
      // Until a first description arrives the list says so; figures of nothing would only repeat it.
      if (!transcript.value.length) return list;
      if (total > 0) list.push({
        key: "captioningScreen.figureDescribed",
        value: i18n.number(Math.min(1, describedSeconds.value / total), { style: 'percent', maximumFractionDigits: 0 }),
        unit: i18n.t("captioningScreen.describedUnit", { done: formatTime(describedSeconds.value), total: formatTime(total) }),
        tip: i18n.t("captioningScreen.figureDescribedTip", { limit }),
      });
      list.push({ key: "captioningScreen.figureCues", value: transcript.value.length, tip: i18n.t("captioningScreen.figureCuesTip") });
      if (total > 0) list.push({
        key: "captioningScreen.figureGap",
        value: formatTime(longestGap.value),
        warn: longestGap.value > limit,
        tip: i18n.t("captioningScreen.figureGapTip", { limit }),
      });
      return list;
    });
    // A count in the grammar of the screen's language, 0 included: French says "0 description", English
    // "0 descriptions". A row lists its forms as "one | other"; a language without plural forms gives one.
    const countText = (key, count) => {
      const forms = i18n.t(key, { count }).split("|").map((form) => form.trim());
      const one = new Intl.PluralRules(i18n.state.locale).select(count) === "one";
      return forms[one || forms.length === 1 ? 0 : 1];
    };
    // The source that downloads names the host it downloads from, as soon as the address can be read.
    const urlNotice = computed(() => {
      let host = "";
      try { host = new URL(videoUrl.value.trim()).host; } catch { host = ""; }
      return host ? i18n.t("captioningScreen.urlNoticeHost", { host }) : i18n.t("captioningScreen.urlNotice");
    });
    const sessionMeta = (session) => [
      countText("captioningScreen.sessionCount", Number(session.entryCount || 0)),
      formatDuration(session.duration),
      formatDate(session.createdAt),
    ].filter(Boolean).join(" · ");

    // ─── Watchers ────────────────────────────────────────────────────
    watch(sessionHistory, saveSessionHistory, { deep: true });

    watch(captureInterval, () => {
      if (isPlaying.value && captioningActive.value) startCaptionLoop();
    });

    // ─── Lifecycle ───────────────────────────────────────────────────
    onMounted(() => {
      document.addEventListener("fullscreenchange", handleFullscreenChange);
      document.addEventListener(
        "webkitfullscreenchange",
        handleFullscreenChange,
      );
      document.addEventListener("keydown", handleKeydown);
      loadSessionHistory();
    });

    onUnmounted(() => {
      stopCaptionLoop();
      clearTimeout(overlayTimeout);
      if (videoPlayer.value) videoPlayer.value.pause();
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      document.removeEventListener(
        "webkitfullscreenchange",
        handleFullscreenChange,
      );
      document.removeEventListener("keydown", handleKeydown);
      if (videoSrc.value?.startsWith("blob:"))
        URL.revokeObjectURL(videoSrc.value);
    });

    return {
      videoPlayer,
      captureCanvas,
      captionDisplay,
      transcriptContainer,
      activeCueEl,
      selectedMode,
      videoSrc,
      videoUrl,
      videoFilename,
      videoLoaded,
      isPlaying,
      isFullscreen,
      videoEnded,
      isGenerating,
      isAnalyzing,
      analysisError,
      analysisErrorDetail,
      sourceError,
      sourceErrorDetail,
      exportLeads,
      generationStatus,
      generationProgress,
      showOverlayIcon,
      hasEverPlayed,
      modelLoading,
      modelReady,
      captioningActive,
      captureInterval,
      currentTime,
      totalDuration,
      currentCaption,
      transcript,
      activeCueIndex,
      sessionHistory,
      stageState,
      stateLabel,
      nowText,
      playLabel,
      fullscreenLabel,
      captionIdleText,
      isSaved,
      figures,
      urlNotice,
      sessionMeta,
      playbackProgress,
      selectVideoFile,
      loadVideoFromUrl,
      playVideo,
      pauseVideo,
      togglePlayPause,
      toggleCaptioning,
      toggleFullscreen,
      seekToEntry,
      deleteEntry,
      exportTranscript,
      buildSrt,
      takeDescription,
      analyzeFrame,
      resetAll,
      loadSession,
      deleteSession,
      formatTime,
      formatDuration,
      formatDate,
      onVideoLoaded,
      onTimeUpdate,
      onVideoError,
      onVideoEnded,
      onVideoPlay,
      onVideoPause,
    };
  },
};
</script>

<style scoped>
/* One page: a head that says where the description of the video stands, then the timed account and past
   sessions as rows under hairlines. Sections stand apart (32px, 48px on wide views); a title sits with its
   content. Sizes, spacing and weights come from the roles in tokens.css. */
.cap, .cap * { box-sizing: border-box; }
.cap { --cap-columns: minmax(0, 3fr) minmax(0, 2fr); container-type: inline-size; display: block; min-width: 0; color: var(--bz-fg); text-align: start; font-size: var(--bz-type-body); line-height: var(--bz-leading-body); }
.cap :where(p, h3, dl, dd, ul, ol, figure) { margin: 0; padding: 0; }
.cap :where(ul, ol) { list-style: none; }
.cap .material-symbols-outlined { font-size: var(--bz-type-20); flex: none; }
.cap .bz-btn { width: auto; flex: none; }
.cap :is(.bz-btn, .cap-tool, .cap-cue, .cap-drop, .cap-input, .cap-range, .cap-figure, .cap-saved, .cap-notice, summary):focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; }

/* Head: the video and, beside it, the state and the next step; the figures under both. */
.cap-head { display: grid; grid-template-columns: var(--cap-columns); gap: var(--bz-space-5) var(--bz-space-6); align-items: start; }
.cap-stage { display: grid; gap: var(--bz-space-2); min-width: 0; }
.cap-screen { position: relative; aspect-ratio: 16 / 9; overflow: hidden; border: 1px solid var(--bz-border); border-radius: var(--bz-r); background: var(--bz-panel); }
.cap-video { display: block; width: 100%; height: 100%; object-fit: contain; }
.cap-drop, .cap-screen__wait { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: var(--bz-space-2); width: 100%; padding: var(--bz-space-4); color: var(--bz-fg-mid); text-align: center; overflow-wrap: anywhere; }
.cap-drop { background: none; border: 0; border-radius: var(--bz-r); font: inherit; cursor: pointer; transition: background var(--bz-dur-fast) var(--bz-ease); }
.cap-drop .material-symbols-outlined { font-size: var(--bz-type-28); color: var(--bz-accent); }
.cap-drop strong { font-size: var(--bz-type-item-title); line-height: var(--bz-leading-item-title); font-weight: var(--bz-weight-strong); color: var(--bz-fg); }
.cap-drop:hover { background: var(--bz-raised); }
.cap-drop:focus-visible { outline-offset: -2px; }
.cap-screen__wait { font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.cap-screen__wait .material-symbols-outlined { font-size: var(--bz-type-28); color: var(--bz-accent); }
/* The picture's own play mark stays quiet: the named button beside the state, or Export once the video is
   over, is the one filled control. */
.cap-screen__toggle { position: absolute; inset: 0; display: grid; place-items: center; cursor: pointer; }
.cap-screen__toggle .material-symbols-outlined { display: grid; place-items: center; width: 64px; height: 64px; border: 1px solid var(--bz-border-strong); border-radius: 50%; background: var(--bz-card); color: var(--bz-fg); font-size: var(--bz-type-28); opacity: 0; transition: opacity var(--bz-dur-base) var(--bz-ease); }
.cap-screen__toggle:hover .material-symbols-outlined, .cap-screen__toggle.is-shown .material-symbols-outlined { opacity: 1; }
.cap-screen__full { position: absolute; right: var(--bz-space-3); bottom: var(--bz-space-3); border: 1px solid var(--bz-border-strong); background: var(--bz-card); color: var(--bz-fg); }
.cap-progress { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: var(--bz-space-3); align-items: center; color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); font-variant-numeric: tabular-nums; }
.cap-progress__track { height: var(--bz-space-1); border-radius: var(--bz-r-sm); background: var(--bz-border-strong); overflow: hidden; }
.cap-progress__track span { display: block; height: 100%; background: var(--bz-accent); transition: width var(--bz-dur-base) linear; }
/* What the picture shows now, on the page and not over the picture. Two lines are kept so the page does not jump. */
.cap-caption { min-height: calc(2 * var(--bz-type-reading) * var(--bz-leading-reading)); max-width: var(--bz-measure); padding-left: var(--bz-space-3); border-left: 2px solid var(--bz-accent); font-size: var(--bz-type-reading); line-height: var(--bz-leading-reading); overflow-wrap: anywhere; }
.cap-caption.is-idle { border-left-color: var(--bz-border-strong); color: var(--bz-fg-mid); }

/* On the whole screen: the picture, its position and its description, nothing else. */
.cap-stage.is-fullscreen { position: fixed; inset: 0; z-index: var(--bz-z-modal); grid-template-rows: minmax(0, 1fr) auto auto; gap: 0; background: var(--bz-canvas); }
.cap-stage.is-fullscreen .cap-screen { aspect-ratio: auto; border: 0; border-radius: 0; }
.cap-stage.is-fullscreen .cap-progress { padding: var(--bz-space-3) var(--bz-space-5) 0; }
.cap-stage.is-fullscreen .cap-caption { margin: var(--bz-space-3) var(--bz-space-5) var(--bz-space-4); font-size: var(--bz-type-lead); line-height: var(--bz-leading-lead); }

/* The state, then what to do: groups 24px apart, the lines of a group closer. */
.cap-status { display: grid; gap: var(--bz-space-5); min-width: 0; align-content: start; }
.cap-where { display: grid; gap: var(--bz-space-2); min-width: 0; }
.cap-state { display: inline-flex; align-items: center; gap: var(--bz-space-2); --cap-tone: var(--bz-fg-low); }
.cap-state strong { font-size: var(--bz-type-section-title); line-height: var(--bz-leading-section-title); font-weight: var(--bz-weight-strong); overflow-wrap: anywhere; }
.cap-state.is-live { --cap-tone: var(--bz-accent); }
.cap-state.is-paused, .cap-state.is-loading { --cap-tone: var(--bz-warning); }
.cap-state.is-ended, .cap-state.is-ready { --cap-tone: var(--bz-success); }
.cap-state__dot { position: relative; flex: none; width: var(--bz-space-2); height: var(--bz-space-2); border-radius: 50%; background: var(--cap-tone); }
.cap-state:is(.is-idle, .is-session) .cap-state__dot { background: none; border: 1px solid var(--cap-tone); }
/* While frames are being described a ring leaves the dot; it stops with the video. */
.cap-state.is-live .cap-state__dot::after { content: ""; position: absolute; inset: 0; border-radius: 50%; border: 1px solid var(--cap-tone); animation: cap-running 1.6s var(--bz-ease-out) infinite; }
.cap-file { display: flex; gap: var(--bz-space-2); align-items: flex-start; min-width: 0; color: var(--bz-fg); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); overflow-wrap: anywhere; }
.cap-file .material-symbols-outlined { font-size: var(--bz-type-18); color: var(--bz-fg-low); }
.cap-now { display: flex; gap: var(--bz-space-2); align-items: flex-start; max-width: var(--bz-measure); min-width: 0; color: var(--bz-fg-mid); font-size: var(--bz-type-reading); line-height: var(--bz-leading-reading); overflow-wrap: anywhere; }
.cap-now .material-symbols-outlined { color: var(--bz-accent); }
.cap-saved { display: inline-flex; gap: var(--bz-space-2); align-items: center; justify-self: start; border-radius: var(--bz-r-sm); color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.cap-saved .material-symbols-outlined { font-size: var(--bz-type-18); color: var(--bz-fg-low); }
.cap-saved.is-on { color: var(--bz-fg); }
.cap-saved.is-on .material-symbols-outlined { color: var(--bz-success); }
.cap-actions { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); align-items: center; }

/* Options that are seldom needed stay folded: the summary says what is set. */
.cap-more { min-width: 0; font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.cap-more summary { display: flex; flex-wrap: wrap; gap: var(--bz-space-1); align-items: baseline; width: fit-content; max-width: 100%; border-radius: var(--bz-r-sm); color: var(--bz-fg-mid); cursor: pointer; list-style: none; }
.cap-more summary::-webkit-details-marker { display: none; }
.cap-more__mark { align-self: center; color: var(--bz-fg-low); transition: transform var(--bz-dur-fast) var(--bz-ease); }
.cap-more .cap-more__mark { font-size: var(--bz-type-18); }
.cap-more[open] .cap-more__mark { transform: rotate(90deg); }
.cap-more summary:hover { color: var(--bz-fg); }
.cap-more summary .bz-metric { font-size: var(--bz-type-label); color: var(--bz-fg); }
.cap-more > .cap-field { margin-top: var(--bz-space-3); }
.cap-scope { max-width: var(--bz-measure); color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-body); overflow-wrap: anywhere; }

/* Figures side by side, no frame around them. */
.cap-figures { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
.cap-figure { display: flex; flex-direction: column; gap: var(--bz-space-1); min-width: 0; padding: 0 var(--bz-space-5); border-left: 1px solid var(--bz-border); border-radius: var(--bz-r-sm); }
.cap-figure:first-child { padding-left: 0; border-left: 0; }
.cap-figure dd { display: flex; gap: var(--bz-space-2); align-items: baseline; flex-wrap: wrap; }
.cap-figure dd b { font-size: var(--bz-type-metric); line-height: var(--bz-leading-metric); color: var(--bz-fg); }
.cap-figure dd span { font-size: var(--bz-type-label); line-height: var(--bz-leading-label); color: var(--bz-fg-mid); }
.cap-figure dd .material-symbols-outlined { align-self: center; font-size: var(--bz-type-18); color: var(--bz-warning); }
.cap-figure dt { font-size: var(--bz-type-label); line-height: var(--bz-leading-label); color: var(--bz-fg-mid); overflow-wrap: anywhere; }

/* What went wrong, said once where it happened. */
/* Panel and card are white on a near-white canvas in the light theme: the notice takes the danger tint. */
.cap-notice { display: flex; gap: var(--bz-space-3); align-items: flex-start; max-width: var(--bz-measure); padding: var(--bz-space-2) var(--bz-space-4); border-left: 2px solid var(--bz-danger); border-radius: 0 var(--bz-r-sm) var(--bz-r-sm) 0; background: var(--bz-danger-soft); overflow-wrap: anywhere; }
.cap-notice .material-symbols-outlined { color: var(--bz-danger); }

/* Body: the same two columns as the head. */
.cap-body { display: grid; grid-template-columns: var(--cap-columns); gap: var(--bz-space-6); align-items: start; min-width: 0; margin-top: var(--bz-space-6); }
/* A title stands 12px over what it names. */
.cap-section { display: grid; gap: var(--bz-space-3); align-content: start; min-width: 0; }
.cap-section__head { display: flex; flex-wrap: wrap; gap: var(--bz-space-2) var(--bz-space-4); align-items: center; justify-content: space-between; }
.cap-section h3 { font-family: var(--bz-font-body); font-size: var(--bz-type-item-title); line-height: var(--bz-leading-item-title); font-weight: var(--bz-weight-strong); color: var(--bz-fg); }

/* Fields */
.cap-field { display: grid; gap: var(--bz-space-2); min-width: 0; max-width: var(--bz-measure); }
.cap-field > label { font-size: var(--bz-type-label); line-height: var(--bz-leading-label); color: var(--bz-fg-mid); }
.cap-field > small { font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); color: var(--bz-fg-mid); overflow-wrap: anywhere; }
.cap-inline { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); align-items: center; min-width: 0; }
.cap-input { flex: 1 1 200px; width: 100%; min-width: 0; min-height: 40px; padding: var(--bz-space-2) var(--bz-space-3); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-sm); background: var(--bz-bg); color: var(--bz-fg); font: inherit; }
.cap-input::placeholder { color: var(--bz-fg-low); }
.cap-range { width: 100%; min-width: 0; height: 24px; margin: 0; accent-color: var(--bz-accent); cursor: pointer; border-radius: var(--bz-r-sm); }
.cap-network { display: flex; gap: var(--bz-space-2); align-items: flex-start; max-width: var(--bz-measure); color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); overflow-wrap: anywhere; }
.cap-network .material-symbols-outlined { font-size: var(--bz-type-16); color: var(--bz-fg-low); }

/* Rows under hairlines. */
.cap-list { display: grid; min-width: 0; }
.cap-list--cues { max-height: 420px; overflow-y: auto; }
.cap-line { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--bz-space-2); align-items: center; min-width: 0; border-bottom: 1px solid var(--bz-border); }
.cap-cue { display: grid; grid-template-columns: 48px minmax(0, 1fr); gap: var(--bz-space-1) var(--bz-space-4); align-items: baseline; width: 100%; min-width: 0; padding: var(--bz-space-3) 0; background: none; border: 0; border-radius: var(--bz-r-sm); color: var(--bz-fg-mid); font: inherit; text-align: start; overflow-wrap: anywhere; }
button.cap-cue { cursor: pointer; transition: color var(--bz-dur-fast) var(--bz-ease); }
button.cap-cue:hover { color: var(--bz-fg); }
.cap-cue time { color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-body); font-variant-numeric: tabular-nums; }
/* The description of the moment on screen stands out from the others. */
.cap-line.is-current .cap-cue { color: var(--bz-fg); }
.cap-line.is-current time { color: var(--bz-accent); font-weight: var(--bz-weight-strong); }
.cap-cue--session { grid-template-columns: minmax(0, 1fr); }
.cap-cue--session strong { color: var(--bz-fg); font-weight: var(--bz-weight-strong); overflow-wrap: anywhere; }
.cap-cue--session small { font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); color: var(--bz-fg-mid); }
.cap-tool { display: inline-grid; place-items: center; width: 36px; height: 36px; background: none; border: 0; border-radius: var(--bz-r); color: var(--bz-fg-mid); cursor: pointer; transition: background var(--bz-dur-fast) var(--bz-ease), color var(--bz-dur-fast) var(--bz-ease); }
.cap-tool:hover { background: var(--bz-raised); color: var(--bz-fg); }

/* Nothing to show yet: what is missing, and how it arrives. */
.cap-empty { display: grid; gap: var(--bz-space-1); justify-items: start; padding: var(--bz-space-4) 0; border-bottom: 1px solid var(--bz-border); }
.cap-empty strong { font-size: var(--bz-type-item-title); line-height: var(--bz-leading-item-title); font-weight: var(--bz-weight-strong); }
.cap-empty p { max-width: var(--bz-measure); color: var(--bz-fg-mid); overflow-wrap: anywhere; }

.cap-spin { animation: cap-turn 1s linear infinite; }
@keyframes cap-turn { to { transform: rotate(360deg); } }
@keyframes cap-running { from { transform: scale(1); opacity: 0.9; } to { transform: scale(2.6); opacity: 0; } }

/* Wide: the head and the body are the two major sections, 48px apart. Before a video is open, the frame
   where one is chosen takes the height of the column beside it, so no empty band opens under it. */
@container (min-width: 901px) {
  .cap-body { margin-top: var(--bz-space-7); }
  .cap-head:not(.is-open) { align-items: stretch; }
  .cap-head:not(.is-open) .cap-screen { width: 100%; height: 100%; }
}
@container (max-width: 900px) {
  /* Before a video is open the stage is a small frame beside the state; once open it takes the width. */
  .cap-head { grid-template-columns: minmax(180px, 260px) minmax(0, 1fr); gap: var(--bz-space-5) var(--bz-space-6); }
  .cap-head.is-open, .cap-body { grid-template-columns: minmax(0, 1fr); }
}
@container (max-width: 620px) {
  .cap-head { grid-template-columns: minmax(0, 1fr); }
  .cap-head:not(.is-open) .cap-stage { max-width: 320px; }
  .cap-figure { padding: 0 var(--bz-space-3); }
  .cap-actions .bz-btn { flex: 1 1 auto; }
}
@media (prefers-reduced-motion: reduce) {
  .cap-spin, .cap-state.is-live .cap-state__dot::after { animation: none; }
  .cap-progress__track span, .cap-screen__toggle .material-symbols-outlined, .cap-drop, .cap-more__mark, button.cap-cue, .cap-tool { transition: none; }
}
</style>
