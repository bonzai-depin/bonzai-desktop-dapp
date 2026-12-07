<template>
  <!-- Every label comes from the catalog (`meditationScreen.*`): the phrase bridge for older screens stays out. -->
  <div class="med" data-i18n-skip>
    <!-- The voice plays from here, whatever is on the screen. -->
    <audio
      ref="audioPlayer"
      :src="audioSrc"
      @ended="onAudioEnded"
      @timeupdate="onTimeUpdate"
      @loadedmetadata="onAudioLoaded"
    ></audio>
    <div class="med-page">
      <!-- Where the session stands: its picture and player, then its state, its figures and the test a delivered session meets. -->
      <section class="med-head" :class="{ 'has-stage': meditationData || isFullscreen }">
        <!-- The stage appears with a session: before it there is no picture to show. -->
        <div v-if="meditationData || isFullscreen" class="med-stage">
          <figure class="med-figure">
            <div
              ref="meditationDisplay"
              class="med-screen"
              :class="{ 'is-playing': isPlaying, 'is-fullscreen': isFullscreen }"
            >
              <img v-if="imageSrc" class="med-picture" :src="imageSrc" :alt="$t('meditationScreen.stage')" />
              <!-- The ring grows over the breath in and shrinks over the breath out of the journey's own pattern. -->
              <div v-if="isPlaying" class="med-breath" :class="`is-${breathingPhase}`" :style="breathTiming" role="status">
                <span class="med-breath__ring" aria-hidden="true"></span>
                <strong class="med-breath__cue">{{ breathingText }}</strong>
              </div>
              <div v-else-if="!imageSrc" class="med-idle">
                <span class="material-symbols-outlined" aria-hidden="true">{{ selectedScenario?.icon || 'spa' }}</span>
              </div>
              <button
                v-tip="fullscreenLabel"
                type="button"
                class="med-fullscreen"
                :aria-label="fullscreenLabel"
                @click="toggleFullscreen"
              >
                <span class="material-symbols-outlined" aria-hidden="true">{{ isFullscreen ? 'fullscreen_exit' : 'fullscreen' }}</span>
              </button>
            </div>
            <figcaption v-if="selectedScenario && !isFullscreen">
              <strong>{{ $t(scenarioText(selectedScenario.id).name) }}</strong>
              <span>{{ lengthLabel(meditationData?.duration || selectedDuration) }}</span>
            </figcaption>
          </figure>

          <!-- The player: start, pause or end the session, and how loud it plays here. -->
          <div v-if="meditationData && !isFullscreen" class="med-player">
            <button
              v-if="isPlaying"
              type="button"
              class="bz-btn"
              :class="{ 'bz-btn--agent-cta': !useSessionLeads }"
              @click="pauseMeditation"
            >
              <span class="material-symbols-outlined" aria-hidden="true">pause</span>
              {{ $t('meditationScreen.pause') }}
            </button>
            <button
              v-else
              v-tip="playTip"
              type="button"
              class="bz-btn"
              :class="{ 'bz-btn--agent-cta': !useSessionLeads }"
              :disabled="isGenerating || !meditationData || !audioSrc"
              @click="playMeditation"
            >
              <span class="material-symbols-outlined" aria-hidden="true">play_arrow</span>
              {{ playLabel }}
            </button>
            <button
              v-if="isPlaying || (elapsedTime > 0 && !audioEnded)"
              v-tip="isGenerating ? $t('meditationScreen.lockedTip') : $t('meditationScreen.endTip')"
              type="button"
              class="bz-btn bz-btn--ghost"
              :disabled="isGenerating"
              @click="resetMeditation"
            >
              <span class="material-symbols-outlined" aria-hidden="true">stop</span>
              {{ $t('meditationScreen.end') }}
            </button>
            <div class="med-volume">
              <span class="material-symbols-outlined" aria-hidden="true">{{ volume === 0 ? 'volume_off' : volume < 0.5 ? 'volume_down' : 'volume_up' }}</span>
              <input
                v-model.number="volume"
                type="range"
                :min="0"
                :max="1"
                :step="0.1"
                :aria-label="$t('meditationScreen.volume')"
                @input="updateVolume"
              />
              <b v-tip="$t('meditationScreen.volumeTip')" class="bz-metric" tabindex="0">{{ volumeFigure }}</b>
            </div>
          </div>
        </div>

        <div v-if="!isFullscreen" class="med-status">
          <div class="med-status__text">
            <p class="med-state" :class="`is-${sessionState}`" role="status">
              <span class="med-state__dot" aria-hidden="true"></span>
              <strong>{{ stateLabel }}</strong>
            </p>
            <p v-if="nowText" class="med-now">{{ nowText }}</p>
          </div>

          <div v-if="isGenerating" class="med-progress">
            <BonzaiPulse variant="bar" :percent="generationProgress" width="100%" />
            <b v-tip="$t('meditationScreen.progressTip')" class="bz-metric" tabindex="0">{{ stepsFigure }}</b>
          </div>

          <p v-if="generationError" v-tip="generationErrorDetail" class="med-notice is-error" role="alert" :tabindex="generationErrorDetail ? 0 : null">
            <span class="material-symbols-outlined" aria-hidden="true">error</span>
            <span>{{ generationError }}</span>
          </p>

          <dl v-if="figures.length" class="med-figures">
            <div v-for="figure in figures" :key="figure.key" v-tip="$t(figure.tipKey)" class="med-fig" tabindex="0">
              <dd><b class="bz-metric">{{ figure.value }}</b></dd>
              <dt>{{ $t(figure.labelKey) }}</dt>
            </div>
          </dl>

          <div v-if="checks.length" class="med-checks">
            <p class="med-label">{{ $t('meditationScreen.checks') }}</p>
            <ul>
              <li v-for="check in checks" :key="check.key" v-tip="$t(check.tipKey)" :class="`is-${check.tone}`" tabindex="0">
                <span class="material-symbols-outlined" aria-hidden="true">{{ check.icon }}</span>
                <span>{{ $t(check.labelKey) }}</span>
              </li>
            </ul>
            <p v-if="durationNotice" class="med-meta" role="status">{{ durationNotice }}</p>
          </div>

          <!-- The picture missing and why it is missing: one group. -->
          <div v-if="meditationData && audioSrc && !imageSrc" class="med-notices">
            <p class="med-notice" role="status">
              <span class="material-symbols-outlined" aria-hidden="true">image</span>
              <span>{{ $t('meditationScreen.noticeArtworkNeeded') }}</span>
            </p>
            <p v-if="artworkError" v-tip="artworkErrorDetail" class="med-notice is-error" role="alert" :tabindex="artworkErrorDetail ? 0 : null">
              <span class="material-symbols-outlined" aria-hidden="true">error</span>
              <span>{{ artworkError }}</span>
            </p>
          </div>

          <div v-if="meditationData" class="med-actions">
            <button
              v-if="useSessionLeads"
              v-tip="busy ? $t('meditationScreen.lockedTip') : $t('meditationScreen.useSessionTip')"
              type="button"
              class="bz-btn bz-btn--primary"
              :disabled="busy"
              @click="useSavedSession"
            >
              <span class="material-symbols-outlined" aria-hidden="true">task_alt</span>
              {{ $t('meditationScreen.useSession') }}
            </button>
            <button
              v-if="audioSrc && !imageSrc"
              v-tip="busy ? $t('meditationScreen.busyTip') : null"
              type="button"
              class="bz-btn"
              :disabled="busy"
              :aria-busy="isRetryingArtwork"
              @click="retryArtwork"
            >
              <span class="material-symbols-outlined" aria-hidden="true">{{ isRetryingArtwork ? 'hourglass_top' : 'refresh' }}</span>
              {{ isRetryingArtwork ? $t('meditationScreen.retryingArtwork') : $t('meditationScreen.retryArtwork') }}
            </button>
            <button
              v-if="canExportVideo"
              v-tip="busy ? $t('meditationScreen.busyTip') : $t('meditationScreen.exportTip')"
              type="button"
              class="bz-btn"
              :disabled="busy || !meditationData || !audioSrc || !imageSrc"
              :aria-busy="isExportingVideo"
              @click="exportMeditationVideo"
            >
              <span class="material-symbols-outlined" aria-hidden="true">{{ isExportingVideo ? 'hourglass_top' : 'movie' }}</span>
              {{ isExportingVideo ? $t('meditationScreen.exporting') : $t('meditationScreen.exportVideo') }}
            </button>
            <button
              v-tip="busy ? $t('meditationScreen.lockedTip') : $t('meditationScreen.newSessionTip')"
              type="button"
              class="bz-btn bz-btn--ghost"
              :disabled="busy"
              @click="selectScenario(selectedScenario)"
            >
              <span class="material-symbols-outlined" aria-hidden="true">add</span>
              {{ $t('meditationScreen.newSession') }}
            </button>
          </div>
          <p v-if="exportStatus" v-tip="exportDetail" class="med-meta" role="status" :tabindex="exportDetail ? 0 : null">{{ exportStatus }}</p>
        </div>
      </section>

      <!-- What the next session is made of: a journey and a length. Hidden while a session is on the stage. -->
      <section v-if="!isFullscreen && !meditationData" class="med-form">
        <fieldset v-tip="choicesLocked ? $t('meditationScreen.lockedTip') : null" class="med-fields" :disabled="choicesLocked">
          <div class="med-group">
            <p id="med-journey-label" class="med-label">{{ $t('meditationScreen.journey') }}</p>
            <div class="med-journeys" role="group" aria-labelledby="med-journey-label">
              <button
                v-for="scenario in scenarios"
                :key="scenario.id"
                type="button"
                class="med-tile"
                :aria-pressed="selectedScenario?.id === scenario.id ? 'true' : 'false'"
                @click="selectScenario(scenario)"
              >
                <span class="material-symbols-outlined" aria-hidden="true">{{ scenario.icon }}</span>
                <span class="med-tile__name">{{ $t(scenarioText(scenario.id).name) }}</span>
              </button>
            </div>
            <p v-if="selectedScenario" class="med-about">
              <span>{{ $t(scenarioText(selectedScenario.id).about) }}</span>
              <span class="med-meta">{{ $t(scenarioText(selectedScenario.id).aim) }} · {{ $t(scenarioText(selectedScenario.id).place) }}</span>
            </p>
          </div>

          <div class="med-group">
            <p id="med-length-label" class="med-label">{{ $t('meditationScreen.length') }}</p>
            <div class="med-lengths" role="group" aria-labelledby="med-length-label">
              <button
                v-for="preset in durationPresets"
                :key="preset.minutes"
                type="button"
                class="med-length"
                :aria-pressed="selectedDuration === preset.minutes ? 'true' : 'false'"
                @click="setDuration(preset.minutes)"
              >
                <strong>{{ lengthLabel(preset.minutes) }}</strong>
                <span>{{ $t(preset.kindKey) }}</span>
              </button>
            </div>
          </div>
        </fieldset>

        <div class="med-create">
          <button
            v-tip="createTip"
            type="button"
            class="bz-btn bz-btn--agent-cta bz-btn--lg"
            :disabled="!selectedScenario || isGenerating || !modelsReady"
            :aria-busy="isGenerating"
            @click="generateMeditation"
          >
            <span class="material-symbols-outlined" aria-hidden="true">auto_awesome</span>
            {{ $t('meditationScreen.create') }}
          </button>
          <p v-if="spokenElsewhere" class="med-meta">{{ $t('meditationScreen.spokenEnglish') }}</p>
        </div>
      </section>

      <!-- The script stays one click away: the session is listened to, not read. -->
      <details v-if="!isFullscreen && meditationData?.script" class="med-script">
        <summary>
          <span class="material-symbols-outlined" aria-hidden="true">expand_more</span>
          {{ $t('meditationScreen.transcript') }}
        </summary>
        <p>{{ meditationData.script }}</p>
      </details>

      <section v-if="!isFullscreen && historyRows.length > 0" class="med-history">
        <h3>{{ $t('meditationScreen.history') }}</h3>
        <ul ref="historyList">
          <li v-for="session in historyRows" :key="session.id" :class="{ 'is-current': !session.removed && meditationData?.id === session.id, 'is-removed': session.removed }">
            <template v-if="session.removed">
              <p class="med-removed" role="status">{{ $t('meditationScreen.historyRemoved') }}</p>
              <button v-tip="$t('meditationScreen.historyUndoTip')" type="button" class="bz-btn bz-btn--ghost bz-btn--sm" @click="undoRemoveSession">
                <span class="material-symbols-outlined" aria-hidden="true">undo</span>
                {{ $t('meditationScreen.historyUndo') }}
              </button>
            </template>
            <template v-else>
            <button
              v-tip="$t('meditationScreen.historyOpenTip')"
              type="button"
              class="med-session"
              :aria-current="meditationData?.id === session.id ? 'true' : null"
              @click="loadSession(session.source)"
            >
              <span class="material-symbols-outlined" aria-hidden="true">{{ getScenarioIcon(session.scenarioId) }}</span>
              <span class="med-session__text">
                <strong>{{ session.name }}</strong>
                <span>{{ session.meta }}</span>
              </span>
            </button>
            <button
              v-tip="$t('meditationScreen.historyDeleteTip')"
              type="button"
              class="bz-iconbtn bz-iconbtn--sm med-delete"
              :aria-label="$t('meditationScreen.historyDelete')"
              @click="deleteSession(session.id, $event)"
            >
              <span class="material-symbols-outlined" aria-hidden="true">delete</span>
            </button>
            </template>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>

<script>
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue';
import BonzaiPulse from '../BonzaiPulse.vue';
import { getAuthHeaders } from '../../services/auth.service.js';
import { meditationTiming, writeTimedMeditation } from '../../services/meditation/timing.js';
import { measureNarrationDuration } from '../../services/meditation/audioDuration.js';
import { meditationArtworkSource, validateMeditationArtwork } from '../../services/meditation/artwork.js';
import { startGeneration, stopGeneration } from '../../stores/generationStore.js';
import { i18n } from '../../i18n/index.js';
import { vTip } from '../../services/company/guide/tooltip.js';
import { screenError, serviceFailure, responseFailure, failureText, failureDetail } from './serviceError.js';
import { taskCall } from '../../services/heldRun.js';

const STORAGE_KEY = 'meditation-forge-sessions';

const SCRIPT_SYSTEM_PROMPT = `You are a professional guided meditation writer.
Write only the spoken transcript that a calm ASMR narrator should read.
Never include JSON, metadata, variables, labels, scene notes, system prompts, markdown headings, or implementation instructions.`;

// Each length names the kind of session it makes; the label is written from the minutes in the screen's language.
const durationPresets = [
  { minutes: 0.5, kindKey: 'meditationScreen.kindBreaths' },
  { minutes: 3, kindKey: 'meditationScreen.kindReset' },
  { minutes: 5, kindKey: 'meditationScreen.kindShort' },
  { minutes: 10, kindKey: 'meditationScreen.kindDeep' },
  { minutes: 15, kindKey: 'meditationScreen.kindImmersive' },
];

// The journeys keep their English data for the script prompt (the narration is in English); the screen shows them
// in its own language, by journey id.
const SCENARIO_TEXT = {
  'forest-calm': { name: 'meditationScreen.nameForest', about: 'meditationScreen.aboutForest', aim: 'meditationScreen.aimForest', place: 'meditationScreen.placeForest' },
  'ocean-waves': { name: 'meditationScreen.nameOcean', about: 'meditationScreen.aboutOcean', aim: 'meditationScreen.aimOcean', place: 'meditationScreen.placeOcean' },
  'mountain-peak': { name: 'meditationScreen.nameMountain', about: 'meditationScreen.aboutMountain', aim: 'meditationScreen.aimMountain', place: 'meditationScreen.placeMountain' },
  'zen-garden': { name: 'meditationScreen.nameZen', about: 'meditationScreen.aboutZen', aim: 'meditationScreen.aimZen', place: 'meditationScreen.placeZen' },
  'cosmic-journey': { name: 'meditationScreen.nameCosmic', about: 'meditationScreen.aboutCosmic', aim: 'meditationScreen.aimCosmic', place: 'meditationScreen.placeCosmic' },
  'underwater-sanctuary': { name: 'meditationScreen.nameUnderwater', about: 'meditationScreen.aboutUnderwater', aim: 'meditationScreen.aimUnderwater', place: 'meditationScreen.placeUnderwater' },
  'sleep-sanctuary': { name: 'meditationScreen.nameSleep', about: 'meditationScreen.aboutSleep', aim: 'meditationScreen.aimSleep', place: 'meditationScreen.placeSleep' },
  'energy-awakening': { name: 'meditationScreen.nameEnergy', about: 'meditationScreen.aboutEnergy', aim: 'meditationScreen.aimEnergy', place: 'meditationScreen.placeEnergy' },
  'rain-library': { name: 'meditationScreen.nameLibrary', about: 'meditationScreen.aboutLibrary', aim: 'meditationScreen.aimLibrary', place: 'meditationScreen.placeLibrary' },
  'desert-stargate': { name: 'meditationScreen.nameDesert', about: 'meditationScreen.aboutDesert', aim: 'meditationScreen.aimDesert', place: 'meditationScreen.placeDesert' },
  'glasshouse-dawn': { name: 'meditationScreen.nameGlasshouse', about: 'meditationScreen.aboutGlasshouse', aim: 'meditationScreen.aimGlasshouse', place: 'meditationScreen.placeGlasshouse' },
  'floating-lanterns': { name: 'meditationScreen.nameLanterns', about: 'meditationScreen.aboutLanterns', aim: 'meditationScreen.aimLanterns', place: 'meditationScreen.placeLanterns' },
};
const scenarioText = (id) => SCENARIO_TEXT[id] || SCENARIO_TEXT['forest-calm'];

// The services write their failures in English: the ones the screen knows are said in its own language.
const SERVICE_ERRORS = [
  [/^The image service returned no usable artwork/, 'meditationScreen.errArtworkEmpty'],
  [/^The generated artwork could not be opened/, 'meditationScreen.errArtworkOpen'],
  [/^Opening the artwork timed out/, 'meditationScreen.errArtworkTimeout'],
  [/^The narration does not yet fit this session/, 'meditationScreen.errScriptFit'],
  [/^(?:The narration (?:duration|file|contains)|The generated narration|Opening the narration)/, 'meditationScreen.errMeasure'],
];
// What the reader is told, in the screen's language: a known local failure by its own sentence, anything else
// by the shared rules (a missing file is a download). The service's words wait in a tooltip (failureDetail).
const explain = (error, fallbackKey) => {
  const known = !error?.screenText && SERVICE_ERRORS.find(([pattern]) => pattern.test(String(error?.message || '').trim()));
  return known ? i18n.t(known[1]) : failureText(error, fallbackKey);
};

// A script ends properly when its last character closes a sentence.
const ENDS_ON_SENTENCE = /[.!?…。！？]["'”’」』)]?\s*$/;

const secondsForDuration = (minutes) => meditationTiming(minutes).seconds;

const formatDuration = (minutes) => {
  const n = Number(minutes) || 0;
  if (n < 1) return `${Math.round(n * 60)} sec`;
  const seconds = Math.round(n * 60);
  return seconds % 60 ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : `${seconds / 60} min`;
};

const formatDurationPrompt = (minutes) => {
  const n = Number(minutes) || 5;
  if (n < 1) return `${Math.round(n * 60)}-second`;
  return `${n}-minute`;
};

// A length chosen: "30 s", "5 min", in the screen's language.
const lengthLabel = (minutes) => {
  const seconds = Math.round((Number(minutes) || 0) * 60);
  return seconds < 60 || seconds % 60
    ? i18n.t('meditationScreen.lengthSeconds', { n: i18n.number(seconds) })
    : i18n.t('meditationScreen.lengthMinutes', { n: i18n.number(seconds / 60) });
};
// A length measured: minutes and seconds, so an asked and a recorded length read side by side.
const formatClock = (seconds) => {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

export default {
  name: 'MeditationForgeSkill',
  components: { BonzaiPulse },
  directives: { tip: vTip },
  props: {
    skill: {
      type: Object,
      default: null,
    },
    companyTask: { type: Object, default: null },
    // false while a listed file is missing, null while the workflow still checks: only false holds the session.
    modelAvailable: {
      type: Boolean,
      default: true,
    },
  },
  emits: ['meditation-created', 'status-update'],
  setup(props, { emit }) {
    // Refs
    const audioPlayer = ref(null);
    const meditationDisplay = ref(null);

    // State
    const selectedScenario = ref(null);
    const isGenerating = ref(false);
    const isPlaying = ref(false);
    const isFullscreen = ref(false);
    const audioEnded = ref(false);
    const generationStatus = ref('');
    const generationProgress = ref(0);
    const meditationData = ref(null);
    const audioSrc = ref('');
    const imageSrc = ref('');
    const isExportingVideo = ref(false);
    const exportStatus = ref('');
    const generationError = ref('');
    const durationNotice = ref('');
    const artworkError = ref('');
    // Each failure line keeps the service's words behind it; a new line, or none, drops them.
    const generationErrorDetail = ref(null);
    const artworkErrorDetail = ref(null);
    const exportDetail = ref(null);
    watch(generationError, () => { generationErrorDetail.value = null; }, { flush: 'sync' });
    watch(artworkError, () => { artworkErrorDetail.value = null; }, { flush: 'sync' });
    watch(exportStatus, () => { exportDetail.value = null; }, { flush: 'sync' });
    const isRetryingArtwork = ref(false);
    const loadedFromHistory = ref(false);
    const volume = ref(0.7);
    const elapsedTime = ref(0);
    const totalDuration = ref(0);
    const breathingPhase = ref('inhale');
    const breathingText = ref(i18n.t('meditationScreen.breatheIn'));
    const sessionHistory = ref([]);
    const selectedDuration = ref(5);

    // Breathing animation interval
    let breathingInterval = null;

    // 8 Meditation Scenarios with pre-written scripts (no LLM needed)
    const scenarios = [
      {
        id: 'forest-calm',
        name: 'Forest Serenity',
        icon: 'park',
        description: 'Wander through an ancient forest, feeling the soft moss beneath your feet and the gentle whisper of leaves above.',
        intention: 'Stress Relief',
        environment: 'forest',
        visualPrompt: 'mystical ancient forest, soft sunlight filtering through tall trees, moss-covered ground, peaceful clearing with soft ferns, ethereal atmosphere, photorealistic, 8k',
        script: `Welcome to your forest meditation. Find a comfortable position and gently close your eyes.

Take a deep breath in through your nose... hold... and slowly release through your mouth.

Imagine yourself standing at the edge of an ancient forest. The air is fresh and clean, carrying the gentle scent of pine and earth.

Breathe in... hold... breathe out.

As you step onto the soft, moss-covered path, feel the cushion beneath your feet. Sunlight filters through the towering trees above, creating dancing patterns of light and shadow.

Continue to breathe slowly. In... hold... and out.

Listen to the gentle rustle of leaves in the breeze. A bird calls softly in the distance. You are completely safe here, surrounded by nature's embrace.

With each breath, feel tension leaving your body. Your shoulders relax. Your jaw unclenches. Your mind grows quiet.

Breathe in peace... hold... breathe out any worry.

Walk deeper into the forest. Notice a small clearing ahead, bathed in warm, golden light. This is your sanctuary.

Rest here for a moment. You are whole. You are calm. You are at peace.

When you're ready, slowly bring your awareness back. Wiggle your fingers and toes. Take one final deep breath, and gently open your eyes.

Carry this peace with you. Namaste.`,
        breathingPattern: { inhale: 4, hold: 4, exhale: 6 },
      },
      {
        id: 'ocean-waves',
        name: 'Ocean Embrace',
        icon: 'waves',
        description: 'Rest on a pristine beach as gentle waves wash away your worries, the rhythm of the sea syncing with your breath.',
        intention: 'Deep Relaxation',
        environment: 'beach',
        visualPrompt: 'serene tropical beach at golden hour, gentle turquoise waves, soft sand, palm trees swaying, warm peaceful atmosphere, photorealistic, 8k',
        script: `Welcome to your ocean meditation. Settle into a comfortable position and let your eyes gently close.

Take a slow, deep breath... hold it... and release.

Picture yourself on a beautiful, secluded beach. The sand is soft and warm beneath you. The sky above glows with the soft colors of sunset.

Breathe in... hold... breathe out.

Listen to the gentle rhythm of the waves. In... and out. In... and out. Let your breath sync with the ocean's ancient pulse.

Feel the warm breeze on your skin, carrying the fresh salt air. Each wave that washes ashore carries away a little more tension, a little more stress.

Breathe deeply. In... hold... and release.

The water is warm and crystal clear. Imagine it gently washing over your feet, your ankles. So soothing. So peaceful.

With each wave, feel yourself sinking deeper into relaxation. Your body is heavy and calm. Your mind is clear like the horizon.

Breathe in the peace of the ocean... hold... breathe out everything that no longer serves you.

You are held by the earth. You are cleansed by the sea. You are warmed by the sun.

Stay here as long as you need. When ready, slowly return. Feel your body. Take a deep breath. And gently open your eyes.

The ocean's peace remains within you. Namaste.`,
        breathingPattern: { inhale: 4, hold: 2, exhale: 6 },
      },
      {
        id: 'mountain-peak',
        name: 'Mountain Clarity',
        icon: 'landscape',
        description: 'Ascend to a peaceful mountain peak where the air is crisp and your mind becomes clear as the endless sky.',
        intention: 'Mental Clarity',
        environment: 'mountain',
        visualPrompt: 'majestic mountain peak at sunrise, vast panoramic view, crisp clean air, snow-capped peaks in distance, golden light, photorealistic, 8k',
        script: `Welcome to your mountain meditation. Find stillness in your body and softly close your eyes.

Draw in a deep, cleansing breath... hold... and let it flow out.

You stand at the summit of a magnificent mountain. The air is crisp and pure, filling your lungs with clarity.

Breathe in... hold... breathe out.

Before you stretches an endless vista. Snow-capped peaks touch the sky. The world below seems distant, peaceful, small.

With each breath, feel your mind expanding like this vast horizon. Clear. Open. Limitless.

Breathe deeply. In... hold... release.

The morning sun rises, painting the sky in gold and rose. Its warmth touches your face, filling you with quiet strength.

Up here, above the clouds, there is only peace. Only clarity. Only the present moment.

Breathe in clarity... hold... breathe out confusion.

Feel yourself grounded like the mountain itself. Unshakeable. Peaceful. Strong.

Your thoughts settle like snow gently falling. Each one acknowledged, then released into the vast sky.

Breathe. Be still. Be clear.

When you're ready, begin your descent. Carry this mountain clarity with you. Take a deep breath. Open your eyes.

Your mind remains clear as the sky. Namaste.`,
        breathingPattern: { inhale: 5, hold: 5, exhale: 5 },
      },
      {
        id: 'zen-garden',
        name: 'Zen Garden',
        icon: 'yard',
        description: 'Find stillness in a traditional Japanese garden, where raked sand patterns and flowing water guide you to inner peace.',
        intention: 'Mindfulness',
        environment: 'garden',
        visualPrompt: 'traditional Japanese zen garden, perfectly raked sand patterns, moss-covered stones, small waterfall, cherry blossoms, peaceful atmosphere, photorealistic, 8k',
        script: `Welcome to your zen garden meditation. Allow your body to settle and your eyes to close.

Breathe in slowly... hold gently... exhale completely.

You are seated in a perfect Japanese garden. Before you, white sand has been raked into flowing patterns, like ripples on still water.

Breathe in... hold... breathe out.

Notice the moss-covered stones, placed with intention. Each one has found its perfect place. Just as you have found yours, right here, right now.

Listen to the soft trickle of water from a small bamboo fountain. Steady. Peaceful. Present.

Breathe deeply. In... hold... out.

Cherry blossoms drift slowly down, each petal a reminder of life's beautiful impermanence. You do not need to hold onto anything. Simply observe. Simply be.

In this moment, there is nothing to fix. Nothing to achieve. Only presence.

Breathe in this moment... hold... release.

Your mind becomes like the raked sand. Calm patterns emerge from stillness. Thoughts come and go like clouds reflected in a pond.

You are the garden. You are the stillness. You are peace itself.

When you feel complete, gently return. Notice your breath. Feel your body. Open your eyes with soft awareness.

Carry this stillness within. Namaste.`,
        breathingPattern: { inhale: 4, hold: 4, exhale: 8 },
      },
      {
        id: 'cosmic-journey',
        name: 'Cosmic Journey',
        icon: 'rocket_launch',
        description: 'Float through the cosmos, surrounded by stars and nebulas, feeling the infinite peace of the universe.',
        intention: 'Perspective',
        environment: 'space',
        visualPrompt: 'vast cosmic nebula, swirling galaxies, millions of stars, deep space colors purple blue gold, ethereal and infinite, photorealistic, 8k',
        script: `Welcome to your cosmic meditation. Let your body become completely still. Close your eyes.

Take a deep breath of starlight... hold... and release into the void.

You are floating gently through space. Around you, billions of stars twinkle like diamonds scattered across velvet darkness.

Breathe in... hold... breathe out.

Feel the weightlessness. No gravity. No burden. Just peaceful floating through the infinite cosmos.

A beautiful nebula swirls nearby, its colors of purple, blue, and gold painting the darkness. You are witnessing the birth of stars.

Breathe deeply. In... hold... release.

From here, you can see just how vast the universe is. And yet, you are part of it all. Made of the same stardust as the stars themselves.

Your worries seem small now. Your problems, distant galaxies. Here, there is only wonder. Only peace.

Breathe in the infinite... hold... breathe out the finite.

You are connected to everything. Every atom in your body once lived in a star. You belong to the universe, and it belongs to you.

Float here in cosmic peace. Timeless. Boundless. Free.

When ready, begin your gentle return to Earth. Feel gravity's soft embrace. Take a deep breath. Open your eyes.

You carry the universe within you. Namaste.`,
        breathingPattern: { inhale: 6, hold: 3, exhale: 6 },
      },
      {
        id: 'underwater-sanctuary',
        name: 'Underwater Sanctuary',
        icon: 'scuba_diving',
        description: 'Descend into a peaceful underwater realm where colorful coral and gentle currents cradle your consciousness.',
        intention: 'Deep Calm',
        environment: 'underwater',
        visualPrompt: 'serene underwater coral reef, bioluminescent creatures, gentle light rays from surface, colorful fish, peaceful blue-green waters, photorealistic, 8k',
        script: `Welcome to your underwater meditation. Let your body sink into comfort and close your eyes.

Take a deep breath... hold... and let it bubble away.

You are floating in warm, crystal-clear water. Sunlight filters down from above, creating dancing beams of gold and blue.

Breathe in... hold... breathe out.

Around you, a coral reef blooms with life. Soft corals sway in the gentle current like an underwater garden. Fish of every color glide peacefully past.

Feel the water support you completely. You are weightless. Held. Safe.

Breathe slowly. In... hold... out.

A sea turtle glides by, ancient and serene. It has no hurry. Neither do you. Time moves differently here in the deep.

Bioluminescent creatures pulse with soft blue light in the distance. Nature's magic, surrounding you in wonder.

Breathe in calm... hold... breathe out tension.

Let the gentle current carry away anything you wish to release. Stress dissolves like salt in the sea. Worry drifts away like seaweed.

You are cleansed. You are calm. You are one with the ocean.

When you're ready, slowly rise toward the light. Feel the surface approaching. Take a deep breath. Open your eyes.

The ocean's depth remains in your heart. Namaste.`,
        breathingPattern: { inhale: 4, hold: 4, exhale: 6 },
      },
      {
        id: 'sleep-sanctuary',
        name: 'Sleep Sanctuary',
        icon: 'bedtime',
        description: 'Drift into peaceful rest, guided through layers of relaxation into deep, restorative sleep.',
        intention: 'Better Sleep',
        environment: 'bedroom',
        visualPrompt: 'cozy bedroom at night, soft moonlight through sheer curtains, warm blankets, starry night sky visible, peaceful and dreamy atmosphere, photorealistic, 8k',
        script: `Welcome to your sleep meditation. You are safe. You are comfortable. Let your eyes close.

Take a slow breath in... hold softly... and release completely.

Feel the soft bed beneath you. The weight of warm blankets over your body. Everything is perfect for rest.

Breathe in... hold... breathe out.

Moonlight filters gently through the curtains, painting soft silver patterns on the walls. Outside, the world is quiet. Still.

Let your feet relax completely. Feel them growing heavy, sinking into the mattress. So heavy. So relaxed.

Breathe slowly. In... hold... out.

This heaviness spreads up through your legs. Your calves release. Your thighs soften. Your hips melt into the bed.

Each breath takes you deeper. Deeper into relaxation. Deeper into peace.

Your stomach is soft. Your chest is calm. Your arms are heavy, sinking down. Your hands uncurl.

Breathe in peace... hold... breathe out the day.

Your shoulders drop. Your neck releases. Your jaw unclenches. Your face softens completely.

You are drifting now. Floating on clouds of comfort. Safe. Warm. Peaceful.

There is nothing to do. Nowhere to be. Only rest. Only sleep.

Breathe... and drift... breathe... and drift...

Sleep now. Deep, restorative sleep. You deserve this rest.

Sweet dreams. Namaste.`,
        breathingPattern: { inhale: 4, hold: 2, exhale: 8 },
      },
      {
        id: 'energy-awakening',
        name: 'Energy Awakening',
        icon: 'bolt',
        description: 'Awaken your inner vitality with an energizing meditation that fills you with motivation and positive energy.',
        intention: 'Energy & Focus',
        environment: 'sunrise',
        visualPrompt: 'breathtaking sunrise over mountain valley, golden rays of light, morning mist, fresh dew on grass, vibrant colors, energizing atmosphere, photorealistic, 8k',
        script: `Welcome to your energy meditation. Sit tall. Feel alert. Let your eyes close with intention.

Take a powerful breath in... hold with strength... and release with purpose.

You stand on a hilltop as the sun begins to rise. The sky transforms from deep purple to orange to brilliant gold.

Breathe in energy... hold... breathe out stagnation.

Feel the first rays of sunlight touch your face. Warm. Vital. Alive. This light carries pure energy, and it's filling you now.

With each breath, feel your body awakening. Your spine straightens. Your shoulders open. Your chest expands.

Breathe deeply. In... hold... out with power.

Golden light pours into the crown of your head, flowing down through your entire body. Every cell is illuminated. Every fiber energized.

You are awake. You are strong. You are ready.

Breathe in motivation... hold... breathe out doubt.

The mist in the valley below begins to lift, just as fog lifts from your mind. Clarity arrives with the dawn.

Feel energy buzzing in your fingertips. Feel purpose humming in your heart. You have everything you need within you.

Breathe in possibility... hold... breathe out limitation.

You are the sunrise. You are new beginnings. You are unstoppable.

Take one final, powerful breath. Feel your energy peak. Open your eyes with fire and focus.

Go create something beautiful. Namaste.`,
        breathingPattern: { inhale: 4, hold: 2, exhale: 4 },
      },
      {
        id: 'rain-library',
        name: 'Rainlit Library',
        icon: 'local_library',
        description: 'Settle into a candlelit archive while rain traces the windows and every page-turn quiets the mind.',
        intention: 'Focus & Comfort',
        environment: 'library',
        visualPrompt: 'cozy old library during gentle rain, candlelit reading table, tall wooden shelves, rain streaking windows, warm amber lamps, peaceful scholarly atmosphere, photorealistic, 8k',
        script: `Welcome to your rainlit library meditation. Settle into stillness and let your eyes close.

Breathe in slowly... hold... breathe out.

Imagine yourself in an old library as rain taps softly against tall windows. The room is warm, quiet, and safe. Shelves rise around you like patient guardians.

Breathe in... hold... breathe out.

A candle glows beside an open book. Its small flame moves gently, never rushing. Let your attention rest there. Simple. Steady. Present.

The scent of paper, cedar, and rain fills the air. Each drop on the window reminds you that the outside world can move while you remain calm within.

Breathe in focus... hold... breathe out distraction.

Place one hand over your heart. Feel its rhythm. You do not need to force clarity. You only need to make room for it.

With each breath, your thoughts become like books returned to their shelves. One by one, they find their place.

You are quiet. You are gathered. You are at home inside yourself.

When you are ready, close the book gently in your mind. Bring your awareness back to the room around you. Take one final breath, and open your eyes.

Carry this focused calm with you. Namaste.`,
        breathingPattern: { inhale: 4, hold: 3, exhale: 6 },
      },
      {
        id: 'desert-stargate',
        name: 'Desert Stargate',
        icon: 'nightlight',
        description: 'Walk beneath a velvet desert sky where cool sand, ancient stone, and constellations restore perspective.',
        intention: 'Perspective',
        environment: 'desert',
        visualPrompt: 'peaceful desert at night, ancient stone arch, cool silver sand, vast starry sky, milky way overhead, soft moonlight, mystical calm atmosphere, photorealistic, 8k',
        script: `Welcome to your desert stargate meditation. Allow your body to become still and your breath to slow.

Breathe in the cool night air... hold... and release.

You are standing in a quiet desert beneath a sky filled with stars. The sand below your feet is soft and cool. The horizon is wide in every direction.

Breathe in... hold... breathe out.

Ahead of you stands an ancient stone arch. It has weathered wind, time, and silence. It asks nothing from you. It simply remains.

Step beneath the arch and look up. The Milky Way stretches overhead like a river of light. Your worries begin to loosen.

Breathe in space... hold... breathe out pressure.

Feel how vast the night is. Feel how gently it holds you. You are allowed to be small here, and also deeply connected.

Every star is a reminder: perspective can return in a single quiet moment.

Let the desert absorb what you no longer need. Let the sky return what you forgot: patience, wonder, and trust.

When ready, step back through the arch. Feel your breath, your body, your steady presence. Open your eyes softly.

The stars remain within you. Namaste.`,
        breathingPattern: { inhale: 5, hold: 2, exhale: 7 },
      },
      {
        id: 'glasshouse-dawn',
        name: 'Glasshouse Dawn',
        icon: 'psychiatry',
        description: 'Wake gently in a botanical glasshouse where dew, orchids, and first light invite renewal.',
        intention: 'Renewal',
        environment: 'greenhouse',
        visualPrompt: 'botanical glasshouse at dawn, orchids and tropical plants, dew on leaves, soft golden sunrise through glass panes, misty peaceful air, photorealistic, 8k',
        script: `Welcome to your glasshouse dawn meditation. Find a comfortable shape and close your eyes.

Breathe in gently... hold... breathe out.

You are inside a quiet botanical glasshouse at first light. Dew rests on broad green leaves. Orchids glow softly in the morning air.

Breathe in... hold... breathe out.

The glass panes above you catch the sunrise. Gold light spills slowly into the room, touching every plant, every petal, every quiet corner.

Feel that same light arriving inside you.

Breathe in renewal... hold... breathe out yesterday.

Notice how nothing here rushes to grow. Each leaf opens in its own time. Each stem reaches toward light without apology.

Let your shoulders soften. Let your breath become warm and easy. You are allowed to begin again without solving everything first.

A fine mist drifts through the glasshouse. It cools your skin and clears your thoughts. You feel refreshed. Rooted. Alive.

Breathe in possibility... hold... breathe out heaviness.

When you are ready, place this dawn inside your heart. Return to your body. Wiggle your fingers and toes. Open your eyes.

May this new beginning stay with you. Namaste.`,
        breathingPattern: { inhale: 4, hold: 4, exhale: 5 },
      },
      {
        id: 'floating-lanterns',
        name: 'Floating Lanterns',
        icon: 'emoji_objects',
        description: 'Release old weight onto glowing lanterns and watch them drift across a moonlit lake.',
        intention: 'Letting Go',
        environment: 'lake',
        visualPrompt: 'moonlit lake with floating paper lanterns, calm reflective water, distant forest silhouette, soft warm lantern glow, peaceful night ceremony, photorealistic, 8k',
        script: `Welcome to your floating lantern meditation. Settle in, close your eyes, and let your breath become soft.

Breathe in... hold... breathe out.

You are seated beside a still lake under moonlight. The water is dark and calm, reflecting the stars above.

In your hands is a small paper lantern. It glows with warm golden light.

Breathe in gently... hold... release.

Imagine placing one worry into the lantern. Not to judge it. Not to fight it. Simply to let it be carried.

Set the lantern on the water. Watch it drift away from shore, its light trembling softly across the lake.

Breathe in peace... hold... breathe out attachment.

Another lantern appears. Into this one, place an old expectation. Something you are ready to loosen. Let it float.

The lake receives everything without resistance. The night remains spacious. The moon remains kind.

With each breath, another small light drifts away. You are not losing yourself. You are making space.

Breathe in freedom... hold... breathe out the old weight.

When you are ready, watch the lanterns become stars on the water. Return to your body. Take one final breath. Open your eyes.

You are lighter now. Namaste.`,
        breathingPattern: { inhale: 4, hold: 2, exhale: 8 },
      },
    ];

    // Computed
    const backgroundStyle = computed(() => {
      if (imageSrc.value) {
        return {
          backgroundImage: `url(${imageSrc.value})`,
        };
      }
      return {};
    });
    const sessionProgress = computed(() => {
      if (!totalDuration.value) return meditationData.value ? 100 : 0;
      return Math.min(100, Math.round((elapsedTime.value / totalDuration.value) * 100));
    });

    // Where the session stands, from the player and what the steps returned: nothing here is written by a model.
    const busy = computed(() => isGenerating.value || isExportingVideo.value || isRetryingArtwork.value);
    const choicesLocked = busy;
    const sessionState = computed(() => {
      if (isGenerating.value) return 'preparing';
      if (isPlaying.value) return 'playing';
      if (meditationData.value) return audioEnded.value ? 'ended' : elapsedTime.value > 0 ? 'paused' : 'ready';
      return generationError.value ? 'failed' : 'none';
    });
    const STATE_LABELS = { none: 'meditationScreen.stateNone', preparing: 'meditationScreen.statePreparing', ready: 'meditationScreen.stateReady', playing: 'meditationScreen.statePlaying', paused: 'meditationScreen.statePaused', ended: 'meditationScreen.stateEnded', failed: 'meditationScreen.stateFailed' };
    const NOW_TEXTS = { none: 'meditationScreen.nowNone', ready: 'meditationScreen.nowReady', paused: 'meditationScreen.nowPaused', ended: 'meditationScreen.nowEnded', failed: 'meditationScreen.nowFailed' };
    const stateLabel = computed(() => i18n.t(STATE_LABELS[sessionState.value]));
    const nowText = computed(() => {
      if (sessionState.value === 'preparing') return generationStatus.value;
      if (sessionState.value === 'none' && !modelsReady.value) return i18n.t('workflowFailure.waitForDownload');
      if (sessionState.value === 'none' && props.modelAvailable === null) return i18n.t('workflowFailure.checkingFiles');
      return NOW_TEXTS[sessionState.value] ? i18n.t(NOW_TEXTS[sessionState.value]) : '';
    });
    // Three steps make a session: the script, the picture, the voice. The figure says how many are done.
    const stepsFigure = computed(() => `${generationProgress.value >= 100 ? 3 : generationProgress.value >= 70 ? 2 : generationProgress.value >= 40 ? 1 : 0} / 3`);
    const playLabel = computed(() => i18n.t(audioEnded.value ? 'meditationScreen.replay' : elapsedTime.value > 0 ? 'meditationScreen.resume' : 'meditationScreen.begin'));
    const playTip = computed(() => (isGenerating.value ? i18n.t('meditationScreen.lockedTip') : !audioSrc.value ? i18n.t('meditationScreen.beginTip') : null));
    // Create waits for Download Required: a run never starts while its models are still listed there.
    const modelsReady = computed(() => props.modelAvailable !== false);
    const createTip = computed(() => (isGenerating.value ? i18n.t('meditationScreen.lockedTip') : !modelsReady.value ? i18n.t('workflowFailure.waitForDownload') : selectedScenario.value ? null : i18n.t('meditationScreen.createTip')));
    // A saved session opened for a task: using it is the one strong action, so the player steps back.
    const useSessionLeads = computed(() => !!(props.companyTask && loadedFromHistory.value && audioSrc.value));
    // Only the desktop app can render the video: elsewhere the action is not offered.
    const canExportVideo = typeof window !== 'undefined' && !!window.electronAPI?.exportMeditationVideo;
    const fullscreenLabel = computed(() => i18n.t(isFullscreen.value ? 'meditationScreen.fullscreenExit' : 'meditationScreen.fullscreenEnter'));
    const volumeFigure = computed(() => i18n.number(volume.value, { style: 'percent', maximumFractionDigits: 0 }));
    // The narration is written and spoken in English: the limit is said when the screen is in another language.
    const spokenElsewhere = computed(() => i18n.state.locale !== 'en');
    const breathTiming = computed(() => {
      const pattern = meditationData.value?.breathingPattern || { inhale: 4, hold: 4, exhale: 6 };
      return { '--med-inhale': `${pattern.inhale}s`, '--med-exhale': `${pattern.exhale}s` };
    });
    // The asked length, the measured one and how much has played: each figure only once there is something to count.
    const requestedSeconds = computed(() => {
      const data = meditationData.value;
      if (!data) return 0;
      return Number(data.requestedDurationSeconds) || Math.round((Number(data.duration) || 0) * 60);
    });
    const figures = computed(() => {
      const data = meditationData.value;
      if (!data || isGenerating.value) return [];
      const list = [];
      if (requestedSeconds.value) list.push({ key: 'asked', labelKey: 'meditationScreen.figAsked', tipKey: 'meditationScreen.figAskedTip', value: formatClock(requestedSeconds.value) });
      if (Number(data.durationSeconds) > 0) list.push({ key: 'recorded', labelKey: 'meditationScreen.figRecorded', tipKey: 'meditationScreen.figRecordedTip', value: formatClock(data.durationSeconds) });
      if (totalDuration.value > 0) list.push({ key: 'played', labelKey: 'meditationScreen.figPlayed', tipKey: 'meditationScreen.figPlayedTip', value: i18n.number(sessionProgress.value / 100, { style: 'percent', maximumFractionDigits: 0 }) });
      return list;
    });
    // The test a delivered session meets (docs/TEAM_OUTCOMES.md, Meditation Forge): playable audio, paced to the
    // length asked (at or just above it), and a script that ends on a sentence.
    const checks = computed(() => {
      const data = meditationData.value;
      if (!data || isGenerating.value) return [];
      const hasAudio = !!(audioSrc.value || data.audioSrc);
      const measured = Number(data.durationSeconds) || 0;
      const asked = requestedSeconds.value;
      const pace = !data.durationPaced || !measured || !asked ? 'unpaced' : measured > asked + 1 ? 'longer' : measured < asked - 1 ? 'shorter' : 'paced';
      const ends = ENDS_ON_SENTENCE.test(String(data.script || ''));
      return [
        { key: 'audio', tone: hasAudio ? 'ok' : 'off', icon: hasAudio ? 'check_circle' : 'cancel', labelKey: hasAudio ? 'meditationScreen.checkAudio' : 'meditationScreen.checkAudioOff', tipKey: 'meditationScreen.checkAudioTip' },
        { key: 'pace', tone: pace === 'paced' ? 'ok' : 'warn', icon: pace === 'paced' ? 'check_circle' : 'error', labelKey: { paced: 'meditationScreen.checkPaced', longer: 'meditationScreen.checkLonger', shorter: 'meditationScreen.checkShorter', unpaced: 'meditationScreen.checkUnpaced' }[pace], tipKey: 'meditationScreen.checkPacedTip' },
        { key: 'ending', tone: ends ? 'ok' : 'warn', icon: ends ? 'check_circle' : 'error', labelKey: ends ? 'meditationScreen.checkEnding' : 'meditationScreen.checkEndingOff', tipKey: 'meditationScreen.checkEndingTip' },
      ];
    });

    // Fullscreen handling
    const toggleFullscreen = () => {
      if (!isFullscreen.value) {
        enterFullscreen();
      } else {
        exitFullscreen();
      }
    };

    const enterFullscreen = () => {
      const el = meditationDisplay.value;
      if (el) {
        if (el.requestFullscreen) {
          el.requestFullscreen();
        } else if (el.webkitRequestFullscreen) {
          el.webkitRequestFullscreen();
        } else if (el.msRequestFullscreen) {
          el.msRequestFullscreen();
        }
      }
      isFullscreen.value = true;
    };

    const exitFullscreen = () => {
      if (document.exitFullscreen) {
        document.exitFullscreen();
      } else if (document.webkitExitFullscreen) {
        document.webkitExitFullscreen();
      } else if (document.msExitFullscreen) {
        document.msExitFullscreen();
      }
      isFullscreen.value = false;
    };

    const handleFullscreenChange = () => {
      isFullscreen.value = !!(
        document.fullscreenElement ||
        document.webkitFullscreenElement ||
        document.msFullscreenElement
      );
    };

    const handleKeydown = (e) => {
      if (e.key === 'Escape' && isFullscreen.value) {
        // Browser handles ESC for fullscreen, but we need to update state
        isFullscreen.value = false;
      }
    };

    // Methods
    const selectScenario = (scenario) => {
      if (isGenerating.value || isExportingVideo.value || isRetryingArtwork.value) return;
      resetMeditation();
      generationError.value = '';
      durationNotice.value = '';
      artworkError.value = '';
      exportStatus.value = '';
      loadedFromHistory.value = false;
      selectedScenario.value = scenario;
      meditationData.value = null;
      audioSrc.value = '';
      imageSrc.value = '';
      audioEnded.value = false;
    };

    const createArtwork = async (scenario) => {
      const baseUrl = `http://localhost:${window.BONZAI_SERVER_PORT || 65000}`;
      const response = await fetch(`${baseUrl}/image/turbo`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          prompt: scenario.visualPrompt,
          negative_prompt: 'text, watermark, low quality, blurry, distorted, ugly, harsh, scary, people, person, face',
          width: 1280, height: 720, steps: 4, guidance_scale: 3.5, auto_download: false,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 202) throw screenError('meditationScreen.errArtworkPending');
      if (!response.ok || data.error) throw responseFailure('meditationScreen.errArtwork', response, data);
      return validateMeditationArtwork(meditationArtworkSource(data, baseUrl));
    };

    const retryArtwork = async () => {
      if (!meditationData.value || !audioSrc.value || isGenerating.value || isExportingVideo.value || isRetryingArtwork.value) return;
      if (!startGeneration('text')) {
        artworkError.value = i18n.t('meditationScreen.errBusyArtwork');
        return;
      }
      isRetryingArtwork.value = true;
      artworkError.value = '';
      emit('status-update', i18n.t('meditationScreen.statusArtworkStart'));
      try {
        const scenario = scenarios.find(item => item.id === meditationData.value.scenarioId);
        if (!scenario) throw screenError('meditationScreen.errScenery');
        const source = await createArtwork(scenario);
        imageSrc.value = source;
        meditationData.value = { ...meditationData.value, imageSrc: source, hasImage: true };
        sessionHistory.value = sessionHistory.value.map(session => session.id === meditationData.value.id ? { ...session, imageSrc: source, hasImage: true } : session);
        await saveSessionHistory();
        // Inspecting history never attaches it to a different task without the explicit action.
        if (!loadedFromHistory.value) emit('meditation-created', meditationData.value);
        emit('status-update', i18n.t('meditationScreen.statusArtworkDone'));
      } catch (error) {
        artworkError.value = explain(error, 'meditationScreen.errArtwork');
        artworkErrorDetail.value = failureDetail(error);
        emit('status-update', artworkError.value);
      } finally {
        isRetryingArtwork.value = false;
        stopGeneration('text');
      }
    };

    const generateMeditation = async () => {
      if (!selectedScenario.value || !modelsReady.value || isGenerating.value || isExportingVideo.value || isRetryingArtwork.value) return;
      if (!startGeneration('text')) {
        generationError.value = i18n.t('meditationScreen.errBusyCreate');
        return;
      }

      resetMeditation();
      isGenerating.value = true;
      generationError.value = '';
      durationNotice.value = '';
      artworkError.value = '';
      exportStatus.value = '';
      loadedFromHistory.value = false;
      meditationData.value = null;
      audioSrc.value = '';
      imageSrc.value = '';
      generationProgress.value = 0;
      generationStatus.value = i18n.t('meditationScreen.stepStart');
      emit('status-update', generationStatus.value);

      try {
        const scenario = selectedScenario.value;
        const port = window.BONZAI_SERVER_PORT || 65000;

        // Step 1: Generate dynamic meditation script with LLM
        generationStatus.value = i18n.t('meditationScreen.stepScript');
        generationProgress.value = 10;
        emit('status-update', generationStatus.value);

        const assignedModel = props.companyTask?.llm;
        if (assignedModel) {
          if (!window.electronAPI?.ensureModel) throw screenError('meditationScreen.errModelLoad');
          const ready = await window.electronAPI.ensureModel(assignedModel, taskCall(props.companyTask));
          if (ready?.declined) throw screenError('meditationScreen.errModelWaiting');
          if (!ready || ready.ok === false || ready.success === false || ready.error) throw serviceFailure('meditationScreen.errModelDownload', { error: ready?.error });
        }

        const requestedMinutes = selectedDuration.value;
        const timing = meditationTiming(requestedMinutes);
        const scriptPrompt = `Write a complete spoken transcript for a ${formatDurationPrompt(requestedMinutes)} guided meditation.
Journey: ${scenario.name}
Theme: ${scenario.intention}
Environment: ${scenario.environment}
Description: ${scenario.description}
Use about ${timing.words} words (${timing.minWords}–${timing.maxWords} words). The recording reserves time between short paragraphs for calm breathing.
Include a gentle opening, a clear guided practice and a complete closing sentence. Use sensory descriptions and natural breathing cues, without demanding breath holds. For a sleep session, end by inviting rest rather than asking the listener to wake up.
Write only what the narrator should say, in short paragraphs. No headings, labels, JSON, stage directions or instructions for the app.`;
        const meditation = {
          title: `${scenario.name} Meditation`,
          script: await writeTimedMeditation({
            minutes: requestedMinutes, prompt: scriptPrompt, system: SCRIPT_SYSTEM_PROMPT,
            write: async (prompt, options) => {
              if (!window.electronAPI?.chat) throw screenError('meditationScreen.errWriter');
              // Isolated requests preserve other chats and let the shared model manager arbitrate memory.
              // A company task's request names its team: main holds it to that team's rule.
              return window.electronAPI.chat(`${SCRIPT_SYSTEM_PROMPT}\n\n${prompt}`, {
                maxTokens: options.maxTokens, temperature: options.temperature, isolated: true, ...taskCall(props.companyTask),
              });
            },
          }),
          breathingPattern: scenario.breathingPattern,
        };

        generationStatus.value = i18n.t('meditationScreen.stepArtwork');
        generationProgress.value = 40;
        emit('status-update', generationStatus.value);

        // Get auth headers for API calls
        const authHeaders = getAuthHeaders();
        const headers = {
          'Content-Type': 'application/json',
          ...authHeaders,
        };
        // Preserve a completed narration even if artwork needs a separate retry.
        try {
          imageSrc.value = await createArtwork(scenario);
        } catch (error) {
          artworkError.value = explain(error, 'meditationScreen.errArtwork');
          artworkErrorDetail.value = failureDetail(error);
        }
        const sessionImageSrc = imageSrc.value;

        generationStatus.value = i18n.t('meditationScreen.stepVoice');
        generationProgress.value = 70;
        emit('status-update', generationStatus.value);

        // Narration is the required deliverable. Never report a script-only attempt as a session.
        const audioResponse = await fetch(`http://localhost:${port}/audio/turbo`, {
          method: 'POST', headers,
          body: JSON.stringify({ prompt: meditation.script, voice: 'af_nicole', speed: 0.85,
            target_duration_seconds: timing.seconds, auto_download: false }),
        });
        const audioData = await audioResponse.json();
        // A 409 model_missing reads as the Download Required sentence: the narration files are never fetched here.
        if (!audioResponse.ok || audioData.error) throw responseFailure('meditationScreen.errVoice', audioResponse, audioData);
        if (audioData.audio_path) audioSrc.value = `http://localhost:${port}/media/stream?path=${encodeURIComponent(audioData.audio_path)}`;
        else if (audioData.audio_base64) audioSrc.value = `data:audio/wav;base64,${audioData.audio_base64}`;
        if (!audioSrc.value) throw screenError('meditationScreen.errNoAudio');
        const reportedSeconds = Number(audioData.duration_seconds);
        const measuredSeconds = Number.isFinite(reportedSeconds) && reportedSeconds > 0 ? reportedSeconds : await measureNarrationDuration(audioSrc.value);
        meditation.durationSeconds = measuredSeconds;
        meditation.requestedDurationSeconds = timing.seconds;
        meditation.durationPaced = Number(audioData.requested_duration_seconds) > 0;
        meditation.narrationSeconds = Number(audioData.narration_seconds) || measuredSeconds;
        meditation.captionSegments = audioData.caption_segments || [];
        meditation.voice = 'af_nicole';
        totalDuration.value = measuredSeconds;
        if (!Number.isFinite(reportedSeconds) || reportedSeconds <= 0) durationNotice.value = i18n.t('meditationScreen.noticeUnpaced');
        else if (measuredSeconds > timing.seconds + 1) durationNotice.value = i18n.t('meditationScreen.noticeLonger');
        const sessionAudioSrc = audioSrc.value;

        generationProgress.value = 100;
        generationStatus.value = i18n.t('meditationScreen.stepDone');

        // Store meditation data
        const sessionId = `meditation-${Date.now()}`;
        meditationData.value = {
          ...meditation,
          id: sessionId,
          scenarioId: scenario.id,
          scenarioName: scenario.name,
          duration: requestedMinutes,
          audioSrc: sessionAudioSrc,
          imageSrc: sessionImageSrc,
          createdAt: new Date().toISOString(),
        };

        // Retain the actual script, timing and media so a prior session can be reused.
        // A new session moves every row: an undo still waiting would put the removed one back in the wrong place.
        lastRemoved.value = null;
        sessionHistory.value.unshift({
          id: sessionId,
          title: meditationData.value.title,
          scenarioId: meditationData.value.scenarioId,
          scenarioName: meditationData.value.scenarioName,
          duration: meditationData.value.duration,
          durationSeconds: meditation.durationSeconds,
          requestedDurationSeconds: meditation.requestedDurationSeconds,
          durationPaced: meditation.durationPaced,
          narrationSeconds: meditation.narrationSeconds,
          captionSegments: meditation.captionSegments,
          voice: meditationData.value.voice,
          script: meditationData.value.script,
          audioSrc: sessionAudioSrc,
          imageSrc: sessionImageSrc,
          createdAt: meditationData.value.createdAt,
          hasAudio: !!sessionAudioSrc,
          hasImage: !!sessionImageSrc,
        });

        // Keep only last 10 sessions
        if (sessionHistory.value.length > 10) {
          sessionHistory.value = sessionHistory.value.slice(0, 10);
        }

        // Save immediately after adding
        await saveSessionHistory();

        emit('meditation-created', meditationData.value);

      } catch (error) {
        console.error('[MeditationForge] Generation error:', error);
        generationError.value = explain(error, 'meditationScreen.errCreate');
        generationErrorDetail.value = failureDetail(error);
        generationStatus.value = generationError.value;
        emit('status-update', generationError.value);
      } finally {
        isGenerating.value = false;
        stopGeneration('text');
      }
    };

    const playMeditation = async () => {
      if (!meditationData.value || !audioPlayer.value || !audioSrc.value) return;
      generationError.value = '';
      audioPlayer.value.volume = volume.value;
      try { await audioPlayer.value.play(); }
      catch { generationError.value = i18n.t('meditationScreen.errPlay'); return; }
      isPlaying.value = true;
      audioEnded.value = false;

      // Enter fullscreen when starting
      enterFullscreen();

      // Start breathing animation
      startBreathingAnimation();
    };

    const pauseMeditation = () => {
      if (audioPlayer.value) {
        audioPlayer.value.pause();
      }
      isPlaying.value = false;
      stopBreathingAnimation();
    };

    const resetMeditation = () => {
      if (audioPlayer.value) {
        audioPlayer.value.pause();
        audioPlayer.value.currentTime = 0;
      }
      isPlaying.value = false;
      audioEnded.value = false;
      elapsedTime.value = 0;
      stopBreathingAnimation();

      // Exit fullscreen when ending
      if (isFullscreen.value) {
        exitFullscreen();
      }
    };

    const startBreathingAnimation = () => {
      stopBreathingAnimation();
      const pattern = meditationData.value?.breathingPattern || { inhale: 4, hold: 4, exhale: 6 };
      let phase = 'inhale';
      let counter = 0;

      breathingInterval = setInterval(() => {
        counter++;

        if (phase === 'inhale' && counter >= pattern.inhale) {
          phase = 'hold';
          counter = 0;
          breathingPhase.value = 'hold';
          breathingText.value = i18n.t('meditationScreen.breatheHold');
        } else if (phase === 'hold' && counter >= pattern.hold) {
          phase = 'exhale';
          counter = 0;
          breathingPhase.value = 'exhale';
          breathingText.value = i18n.t('meditationScreen.breatheOut');
        } else if (phase === 'exhale' && counter >= pattern.exhale) {
          phase = 'inhale';
          counter = 0;
          breathingPhase.value = 'inhale';
          breathingText.value = i18n.t('meditationScreen.breatheIn');
        }
      }, 1000);
    };

    const stopBreathingAnimation = () => {
      if (breathingInterval) {
        clearInterval(breathingInterval);
        breathingInterval = null;
      }
      breathingPhase.value = 'inhale';
      breathingText.value = i18n.t('meditationScreen.breatheIn');
    };

    const onAudioEnded = () => {
      isPlaying.value = false;
      audioEnded.value = true;
      stopBreathingAnimation();

      // Exit fullscreen when audio ends
      if (isFullscreen.value) {
        exitFullscreen();
      }
    };

    const onTimeUpdate = () => {
      if (audioPlayer.value) {
        elapsedTime.value = audioPlayer.value.currentTime;
      }
    };

    const onAudioLoaded = () => {
      if (audioPlayer.value) {
        totalDuration.value = audioPlayer.value.duration;
      }
    };

    const updateVolume = () => {
      if (audioPlayer.value) {
        audioPlayer.value.volume = volume.value;
      }
    };

    const exportMeditationVideo = async () => {
      if (!meditationData.value || !audioSrc.value || !imageSrc.value || isGenerating.value || isRetryingArtwork.value || isExportingVideo.value) return;
      if (!canExportVideo) return;

      isExportingVideo.value = true;
      exportStatus.value = i18n.t('meditationScreen.exportRendering');
      emit('status-update', exportStatus.value);

      try {
        const safeName = String(meditationData.value.scenarioName || 'meditation')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'meditation';
        const result = await window.electronAPI.exportMeditationVideo({
          title: meditationData.value.title,
          script: meditationData.value.script,
          durationSeconds: meditationData.value.durationSeconds || totalDuration.value || secondsForDuration(meditationData.value.duration || selectedDuration.value),
          requestedDurationSeconds: meditationData.value.durationPaced ? meditationData.value.requestedDurationSeconds : (meditationData.value.durationSeconds || totalDuration.value || 0),
          captionSegments: meditationData.value.captionSegments || [],
          imageSource: imageSrc.value,
          audioSource: audioSrc.value,
          defaultName: `bonzai-${safeName}-${formatDuration(meditationData.value.duration || selectedDuration.value).replace(/\s+/g, '-')}.mp4`,
          watermark: 'BonzAI',
        });

        if (result?.success) {
          meditationData.value = { ...meditationData.value, videoSrc: result.path, durationSeconds: result.durationSeconds || meditationData.value.durationSeconds };
          sessionHistory.value = sessionHistory.value.map(session => session.id === meditationData.value.id ? { ...session, videoSrc: result.path, durationSeconds: meditationData.value.durationSeconds } : session);
          if (!loadedFromHistory.value) emit('meditation-created', meditationData.value);
          exportStatus.value = i18n.t('meditationScreen.exportDone');
          emit('status-update', exportStatus.value);
        } else {
          exportStatus.value = i18n.t(result?.error ? 'meditationScreen.exportFailed' : 'meditationScreen.exportCancelled');
          exportDetail.value = result?.error ? String(result.error) : null;
        }
      } catch (error) {
        console.error('[MeditationForge] Video export failed:', error);
        exportStatus.value = i18n.t('meditationScreen.exportFailed');
        exportDetail.value = failureDetail(error);
      } finally {
        isExportingVideo.value = false;
      }
    };

    const formatDate = (dateStr) => {
      return i18n.date(dateStr, { dateStyle: 'medium', timeStyle: 'short' });
    };

    const getScenarioIcon = (scenarioId) => {
      const scenario = scenarios.find(s => s.id === scenarioId);
      return scenario?.icon || 'spa';
    };

    // An earlier session reads as its journey, its day and its length, in the screen's language.
    const historyRows = computed(() => withRemoved(sessionHistory.value.slice(0, 5).map(session => {
      const length = Number(session.duration) > 0 ? lengthLabel(session.duration) : Number(session.durationSeconds) > 0 ? formatClock(session.durationSeconds) : '';
      return {
        id: session.id,
        scenarioId: session.scenarioId,
        name: SCENARIO_TEXT[session.scenarioId] ? i18n.t(SCENARIO_TEXT[session.scenarioId].name) : session.title,
        meta: [session.createdAt ? formatDate(session.createdAt) : '', length].filter(Boolean).join(' · '),
        source: session,
      };
    })));
    // A removed session leaves "Removed · Undo" in its place until another is removed or a new one is made.
    const lastRemoved = ref(null);
    const historyList = ref(null);
    const withRemoved = (rows) => {
      const removed = lastRemoved.value;
      if (!removed || removed.index > rows.length) return rows;
      return [...rows.slice(0, removed.index), { id: removed.session.id, removed: true }, ...rows.slice(removed.index)];
    };

    const loadSession = (session) => {
      if (isGenerating.value || isExportingVideo.value || isRetryingArtwork.value) return;
      resetMeditation();
      loadedFromHistory.value = true;
      generationError.value = '';
      durationNotice.value = '';
      artworkError.value = '';
      const scenario = scenarios.find(s => s.id === session.scenarioId);
      if (scenario) {
        selectedScenario.value = scenario;
        selectedDuration.value = session.duration || selectedDuration.value;
        meditationData.value = {
          ...session,
        };
        audioSrc.value = session.audioSrc || '';
        imageSrc.value = session.imageSrc || '';
        audioEnded.value = false;
        elapsedTime.value = 0;
        totalDuration.value = 0;
        exportStatus.value = '';
        console.log('[MeditationForge] Loaded session with available media metadata.');
      }
    };

    // Nothing is taken away on one click: the row becomes an undo, and the session on the stage stays.
    const deleteSession = (sessionId, event) => {
      // Stop event propagation to prevent loadSession from being triggered
      event.stopPropagation();
      if (isGenerating.value || isExportingVideo.value || isRetryingArtwork.value) return;
      const index = sessionHistory.value.findIndex(s => s.id === sessionId);
      if (index < 0) return;
      lastRemoved.value = { session: sessionHistory.value[index], index };
      sessionHistory.value = sessionHistory.value.filter(s => s.id !== sessionId);
      // The removed button is gone: keyboard focus moves to the undo that replaced it.
      nextTick(() => historyList.value?.querySelector('li.is-removed button')?.focus());
    };

    const undoRemoveSession = () => {
      const removed = lastRemoved.value;
      if (!removed) return;
      lastRemoved.value = null;
      if (sessionHistory.value.some(s => s.id === removed.session.id)) return;
      const next = [...sessionHistory.value];
      next.splice(Math.min(removed.index, next.length), 0, removed.session);
      sessionHistory.value = next;
    };

    // Persist session history to storage
    const saveSessionHistory = async () => {
      try {
        if (window.electronAPI?.store?.set) {
          // Preserve media references alongside their measured timing.
          const dataToStore = sessionHistory.value.map(session => ({
            id: session.id,
            title: session.title,
            scenarioId: session.scenarioId,
            scenarioName: session.scenarioName,
            duration: session.duration,
            durationSeconds: session.durationSeconds,
            requestedDurationSeconds: session.requestedDurationSeconds,
            durationPaced: session.durationPaced,
            narrationSeconds: session.narrationSeconds,
            captionSegments: session.captionSegments,
            videoSrc: session.videoSrc,
            voice: session.voice,
            script: session.script,
            audioSrc: session.audioSrc,
            imageSrc: session.imageSrc,
            createdAt: session.createdAt,
            hasAudio: session.hasAudio,
            hasImage: session.hasImage,
          }));
          await window.electronAPI.store.set(STORAGE_KEY, dataToStore);
          console.log(`[MeditationForge] Saved ${dataToStore.length} sessions`);
        }
      } catch (e) {
        console.error('[MeditationForge] Failed to save session history:', e);
      }
    };

    // Load session history from storage
    const loadSessionHistory = async () => {
      try {
        const saved = await window.electronAPI?.store?.get(STORAGE_KEY, []);
        if (Array.isArray(saved) && saved.length > 0) {
          sessionHistory.value = saved;
        }
      } catch (e) {
        console.warn('[MeditationForge] Failed to load session history:', e);
      }
    };

    // Watch for changes and persist
    watch(sessionHistory, saveSessionHistory, { deep: true });

    // Lifecycle
    onMounted(() => {
      document.addEventListener('fullscreenchange', handleFullscreenChange);
      document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
      document.addEventListener('keydown', handleKeydown);
      // Load saved session history
      loadSessionHistory();
    });

    onUnmounted(() => {
      stopBreathingAnimation();
      if (audioPlayer.value) {
        audioPlayer.value.pause();
      }
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      document.removeEventListener('keydown', handleKeydown);
    });

    return {
      // Refs
      audioPlayer,
      meditationDisplay,
      // State
      scenarios,
      durationPresets,
      selectedScenario,
      selectedDuration,
      isGenerating,
      isPlaying,
      isFullscreen,
      audioEnded,
      generationStatus,
      generationProgress,
      meditationData,
      audioSrc,
      imageSrc,
      isExportingVideo,
      exportStatus,
      exportDetail,
      generationError,
      generationErrorDetail,
      artworkErrorDetail,
      durationNotice,
      artworkError,
      isRetryingArtwork,
      retryArtwork,
      loadedFromHistory,
      useSavedSession: () => { if (!isGenerating.value && !isExportingVideo.value && !isRetryingArtwork.value && meditationData.value && audioSrc.value) { emit('meditation-created', meditationData.value); loadedFromHistory.value = false; } },
      volume,
      elapsedTime,
      totalDuration,
      breathingPhase,
      breathingText,
      sessionHistory,
      // Computed
      backgroundStyle,
      sessionProgress,
      busy,
      choicesLocked,
      sessionState,
      stateLabel,
      nowText,
      stepsFigure,
      playLabel,
      playTip,
      createTip,
      fullscreenLabel,
      volumeFigure,
      spokenElsewhere,
      breathTiming,
      figures,
      checks,
      historyRows,
      // Methods
      scenarioText,
      lengthLabel,
      formatDuration,
      selectScenario,
      setDuration: (minutes) => { if (!isGenerating.value && !isExportingVideo.value && !isRetryingArtwork.value && selectedDuration.value !== minutes) { selectScenario(selectedScenario.value); selectedDuration.value = minutes; } },
      generateMeditation,
      playMeditation,
      pauseMeditation,
      resetMeditation,
      exportMeditationVideo,
      toggleFullscreen,
      updateVolume,
      formatDate,
      getScenarioIcon,
      loadSession,
      deleteSession,
      undoRemoveSession,
      historyList,
      modelsReady,
      useSessionLeads,
      canExportVideo,
      onAudioEnded,
      onTimeUpdate,
      onAudioLoaded,
    };
  },
};
</script>

<style scoped>
/* One page under hairlines: where the session stands (picture, player, state, figures, checks), then what the next
   session is made of, the script behind a disclosure, and the earlier sessions. Every size comes from tokens.css. */
.med, .med * { box-sizing: border-box; }
.med { container-type: inline-size; min-width: 0; color: var(--bz-fg); text-align: start; font-size: var(--bz-type-body); line-height: var(--bz-leading-body); }
.med :where(p, h3, h4, dl, dd, ul, li, figure, fieldset) { margin: 0; padding: 0; }
.med ul { list-style: none; }
.med .material-symbols-outlined { font-size: var(--bz-type-20); flex: none; }
.med .bz-btn { width: auto; flex: none; }
.med :is(.bz-btn, .bz-iconbtn, .med-tile, .med-length, .med-session, .med-fullscreen, .med-fig, .med-checks li, .med-notice, .med-meta, .bz-metric, summary, input):focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; }
.med-page { display: grid; gap: var(--bz-space-6); min-width: 0; }
.med-meta { color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); overflow-wrap: anywhere; }

/* Head: the stage and its player, and beside them where the session stands. */
.med-head { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--bz-space-5) var(--bz-space-6); align-items: start; }
.med-head.has-stage { grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); }
.med-stage { display: grid; gap: var(--bz-space-4); min-width: 0; }
.med-figure { display: grid; gap: var(--bz-space-2); min-width: 0; }
.med-screen { position: relative; aspect-ratio: 16 / 9; overflow: hidden; border: 1px solid var(--bz-border); border-radius: var(--bz-r); background: var(--bz-panel); }
.med-screen.is-fullscreen { position: fixed; inset: 0; z-index: 9999; width: 100vw; height: 100vh; aspect-ratio: auto; border: 0; border-radius: 0; background: var(--bz-canvas); }
.med-picture { position: absolute; inset: 0; display: block; width: 100%; height: 100%; object-fit: cover; animation: med-in var(--bz-dur-slow) var(--bz-ease-out) both; }
.med-idle { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: var(--bz-space-3); padding: var(--bz-space-5); text-align: center; color: var(--bz-fg-mid); }
.med-idle .material-symbols-outlined { font-size: calc(var(--bz-type-28) * 2); color: var(--bz-accent); }
.med-fullscreen { position: absolute; right: var(--bz-space-3); bottom: var(--bz-space-3); display: inline-grid; place-items: center; width: 36px; height: 36px; padding: 0; border: 1px solid var(--bz-border); border-radius: var(--bz-r-sm); background: color-mix(in srgb, var(--bz-panel) 88%, transparent); color: var(--bz-fg); cursor: pointer; transition: background var(--bz-dur-fast) var(--bz-ease); }
.med-fullscreen:hover { background: var(--bz-raised); border-color: var(--bz-border-strong); }
.med-figure figcaption { display: flex; flex-wrap: wrap; gap: var(--bz-space-1) var(--bz-space-2); align-items: baseline; color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.med-figure figcaption strong { color: var(--bz-fg); font-weight: var(--bz-weight-strong); overflow-wrap: anywhere; }

/* The breath: a ring that grows over the breath in and shrinks over the breath out, with the cue written under it.
   The cue sits on the panel colour so it reads on any picture, in both themes. */
.med-breath { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: var(--bz-space-5); padding: var(--bz-space-5); }
.med-breath__ring { width: 128px; height: 128px; border: 2px solid var(--bz-accent); border-radius: 50%; background: color-mix(in srgb, var(--bz-accent) 18%, transparent); transform: scale(0.8); }
.med-breath.is-inhale .med-breath__ring { animation: med-breathe-in var(--med-inhale, 4s) var(--bz-ease) both; }
.med-breath.is-hold .med-breath__ring { transform: scale(1.15); }
.med-breath.is-exhale .med-breath__ring { animation: med-breathe-out var(--med-exhale, 6s) var(--bz-ease) both; }
.med-breath__cue { padding: var(--bz-space-2) var(--bz-space-4); border-radius: var(--bz-r-pill); background: color-mix(in srgb, var(--bz-panel) 90%, transparent); color: var(--bz-fg); font-size: var(--bz-type-section-title); line-height: var(--bz-leading-section-title); font-weight: var(--bz-weight-strong); }
.med-screen.is-fullscreen .med-breath__ring { width: 192px; height: 192px; }

/* The player */
.med-player { display: flex; flex-wrap: wrap; gap: var(--bz-space-2) var(--bz-space-4); align-items: center; }
.med-volume { display: flex; gap: var(--bz-space-2); align-items: center; margin-inline-start: auto; min-width: 0; color: var(--bz-fg-mid); }
.med-volume input { width: 120px; min-width: 0; accent-color: var(--bz-accent); }
.med-volume .bz-metric { min-width: 5ch; font-size: var(--bz-type-label); line-height: var(--bz-leading-label); color: var(--bz-fg); border-radius: var(--bz-r-xs); text-align: end; }

/* Where the session stands */
.med-status { display: grid; gap: var(--bz-space-5); align-content: start; min-width: 0; }
.med-status__text { display: grid; gap: var(--bz-space-2); min-width: 0; }
.med-head:not(.has-stage) .med-status { max-width: var(--bz-measure); }
.med-state { display: inline-flex; align-items: center; gap: var(--bz-space-2); --med-tone: var(--bz-fg-low); }
.med-state strong { font-size: var(--bz-type-section-title); line-height: var(--bz-leading-section-title); font-weight: var(--bz-weight-strong); overflow-wrap: anywhere; }
.med-state.is-ready, .med-state.is-paused { --med-tone: var(--bz-fg-mid); }
.med-state.is-preparing, .med-state.is-playing { --med-tone: var(--bz-accent); }
.med-state.is-ended { --med-tone: var(--bz-success); }
.med-state.is-failed { --med-tone: var(--bz-danger); }
.med-state__dot { position: relative; flex: none; width: var(--bz-space-2); height: var(--bz-space-2); border-radius: 50%; background: var(--med-tone); }
.med-state.is-none .med-state__dot { background: none; border: 1px solid var(--med-tone); }
/* While the session is prepared, a ring leaves the dot. It stops with the work. */
.med-state.is-preparing .med-state__dot::after { content: ""; position: absolute; inset: 0; border: 1px solid var(--med-tone); border-radius: 50%; animation: med-working 1.6s var(--bz-ease-out) infinite; }
.med-now { max-width: var(--bz-measure); color: var(--bz-fg-mid); font-size: var(--bz-type-reading); line-height: var(--bz-leading-reading); overflow-wrap: anywhere; }
.med-progress { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--bz-space-3); align-items: center; }
.med-progress .bz-metric { font-size: var(--bz-type-metric-dense); line-height: var(--bz-leading-metric); color: var(--bz-fg); border-radius: var(--bz-r-xs); white-space: nowrap; }
/* Panel and card are white on a near-white canvas in the light theme: a notice takes its own tint. */
.med-notice { --med-notice-tone: var(--bz-info); display: flex; gap: var(--bz-space-3); align-items: flex-start; max-width: var(--bz-measure); padding: var(--bz-space-2) var(--bz-space-4); border-left: 2px solid var(--med-notice-tone); border-radius: 0 var(--bz-r-sm) var(--bz-r-sm) 0; background: var(--bz-info-soft); overflow-wrap: anywhere; }
.med-notice .material-symbols-outlined { color: var(--med-notice-tone); }
.med-notice.is-error { --med-notice-tone: var(--bz-danger); background: var(--bz-danger-soft); }
.med-notices { display: grid; gap: var(--bz-space-2); min-width: 0; }

.med-figures { display: grid; grid-template-columns: repeat(auto-fit, minmax(96px, 1fr)); gap: var(--bz-space-4); }
.med-fig { display: flex; flex-direction: column; gap: var(--bz-space-1); min-width: 0; border-radius: var(--bz-r-xs); }
.med-fig dd b { font-size: var(--bz-type-metric); line-height: var(--bz-leading-metric); color: var(--bz-fg); }
.med-fig dt { color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); overflow-wrap: anywhere; }

.med-checks { display: grid; gap: var(--bz-space-2); }
.med-checks ul { display: grid; gap: var(--bz-space-1); }
.med-checks li { display: flex; gap: var(--bz-space-2); align-items: flex-start; width: fit-content; max-width: 100%; border-radius: var(--bz-r-xs); overflow-wrap: anywhere; --med-tone: var(--bz-success); }
.med-checks li .material-symbols-outlined { font-size: var(--bz-type-18); color: var(--med-tone); }
.med-checks li.is-warn { --med-tone: var(--bz-warning); }
.med-checks li.is-off { --med-tone: var(--bz-danger); }

.med-actions { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); align-items: center; }

/* What the next session is made of */
.med-form { display: grid; gap: var(--bz-space-5); min-width: 0; }
.med-fields { display: grid; gap: var(--bz-space-5); min-width: 0; border: 0; }
.med-group { display: grid; gap: var(--bz-space-3); min-width: 0; }
/* A group's name labels its choices, as a field label does; a section's title takes the item-title role on every workflow screen. */
.med-label { color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); font-weight: var(--bz-weight-strong); }
.med-history h3 { font-family: var(--bz-font-body); font-size: var(--bz-type-item-title); line-height: var(--bz-leading-item-title); font-weight: var(--bz-weight-strong); color: var(--bz-fg); }
.med-journeys { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: var(--bz-space-2); }
.med-lengths { display: grid; grid-template-columns: repeat(auto-fit, minmax(112px, 1fr)); gap: var(--bz-space-2); }
.med-tile, .med-length { display: flex; min-width: 0; min-height: 48px; padding: var(--bz-space-2) var(--bz-space-3); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-sm); background: none; color: var(--bz-fg); font: inherit; text-align: start; cursor: pointer; transition: background var(--bz-dur-fast) var(--bz-ease), border-color var(--bz-dur-fast) var(--bz-ease), color var(--bz-dur-fast) var(--bz-ease); }
.med-tile { gap: var(--bz-space-2); align-items: center; }
.med-tile .material-symbols-outlined { font-size: var(--bz-type-18); color: var(--bz-accent); }
.med-tile__name { min-width: 0; overflow-wrap: anywhere; }
.med-length { flex-direction: column; justify-content: center; gap: var(--bz-space-1); }
.med-length strong { font-size: var(--bz-type-item-title); line-height: var(--bz-leading-item-title); font-weight: var(--bz-weight-strong); }
.med-length span { color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); overflow-wrap: anywhere; }
.med-tile:hover, .med-length:hover { border-color: var(--bz-fg-low); background: var(--bz-raised); }
.med-tile[aria-pressed="true"], .med-length[aria-pressed="true"] { border-color: var(--bz-control-selected-border); background: var(--bz-control-selected-bg); color: var(--bz-control-selected-fg); font-weight: var(--bz-weight-strong); }
.med-tile[aria-pressed="true"] .material-symbols-outlined, .med-length[aria-pressed="true"] span { color: inherit; }
.med-fields:disabled :is(.med-tile, .med-length) { cursor: default; }
.med-fields:disabled :is(.med-tile, .med-length):not([aria-pressed="true"]) { color: var(--bz-fg-mid); background: none; border-color: var(--bz-border); }
.med-about { display: grid; gap: var(--bz-space-1); max-width: var(--bz-measure); font-size: var(--bz-type-reading); line-height: var(--bz-leading-reading); overflow-wrap: anywhere; }
.med-create { display: flex; flex-wrap: wrap; gap: var(--bz-space-2) var(--bz-space-4); align-items: center; }

/* The script, behind its disclosure */
.med-script { border-top: 1px solid var(--bz-border); border-bottom: 1px solid var(--bz-border); }
.med-script summary { display: flex; gap: var(--bz-space-2); align-items: center; padding: var(--bz-space-3) 0; color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); font-weight: var(--bz-weight-strong); cursor: pointer; border-radius: var(--bz-r-xs); }
.med-script summary { list-style: none; }
.med-script summary::-webkit-details-marker { display: none; }
.med-script summary .material-symbols-outlined { transition: transform var(--bz-dur-fast) var(--bz-ease); }
.med-script[open] summary .material-symbols-outlined { transform: rotate(180deg); }
.med-script summary:hover { color: var(--bz-fg); }
.med-script p { max-width: var(--bz-measure); padding-bottom: var(--bz-space-5); color: var(--bz-fg); font-size: var(--bz-type-reading); line-height: var(--bz-leading-reading); white-space: pre-wrap; overflow-wrap: anywhere; }

/* Earlier sessions: one row each, under hairlines. */
.med-history { display: grid; gap: var(--bz-space-3); min-width: 0; }
.med-history li { display: flex; gap: var(--bz-space-2); align-items: center; padding: var(--bz-space-1) 0; border-bottom: 1px solid var(--bz-border); }
.med-session { display: flex; flex: 1; gap: var(--bz-space-3); align-items: center; min-width: 0; padding: var(--bz-space-2) var(--bz-space-3); border: 0; border-radius: var(--bz-r-sm); background: none; color: var(--bz-fg); font: inherit; text-align: start; cursor: pointer; transition: background var(--bz-dur-fast) var(--bz-ease); }
.med-session:hover { background: var(--bz-raised); }
.med-session .material-symbols-outlined { color: var(--bz-accent); }
.med-session__text { display: grid; gap: var(--bz-space-1); min-width: 0; }
.med-session__text strong { font-size: var(--bz-type-item-title); line-height: var(--bz-leading-item-title); font-weight: var(--bz-weight-strong); overflow-wrap: anywhere; }
.med-session__text span { color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); overflow-wrap: anywhere; }
.med-history li.is-current .med-session { background: var(--bz-raised); }
.med-history li.is-current .med-session__text strong { color: var(--bz-accent); }
.med-delete { flex: none; color: var(--bz-fg-mid); }
.med-delete:hover { color: var(--bz-danger); }
.med-removed { flex: 1; min-width: 0; padding: var(--bz-space-2) var(--bz-space-3); color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }

@keyframes med-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes med-working { from { transform: scale(1); opacity: 0.9; } to { transform: scale(2.6); opacity: 0; } }
@keyframes med-breathe-in { from { transform: scale(0.8); } to { transform: scale(1.15); } }
@keyframes med-breathe-out { from { transform: scale(1.15); } to { transform: scale(0.8); } }

/* Major sections stand further apart on a wide view. */
@container (min-width: 900px) {
  .med-page { gap: var(--bz-space-7); }
}
@container (max-width: 720px) {
  .med-head.has-stage { grid-template-columns: minmax(0, 1fr); }
}
@container (max-width: 460px) {
  .med-journeys { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .med-volume { margin-inline-start: 0; }
  .med-create .bz-btn { flex: 1 1 auto; }
}
@media (prefers-reduced-motion: reduce) {
  .med-picture, .med-breath__ring, .med-state.is-preparing .med-state__dot::after { animation: none; }
  .med-breath__ring { transform: none; }
  .med-fullscreen, .med-tile, .med-length, .med-session, .med-script summary .material-symbols-outlined { transition: none; }
}
</style>
