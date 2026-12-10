<template>
  <section ref="panel" class="production" data-i18n-skip tabindex="-1" :aria-label="$t('productionScreen.panelLabel')">
    <header class="production__head">
      <h3>{{ $t('productionScreen.title') }}</h3>
      <label class="production__task"><span>{{ $t('productionScreen.taskLabel') }}</span><select v-model="selectedId" class="bz-input"><option v-for="task in tasks" :key="task.id" :value="task.id">{{ task.title }}</option></select></label>
    </header>
    <div class="production__standing" :class="`is-${standing.tone}`">
      <div class="production__now">
        <!-- A stop is said by the headline in the screen's words; the journal's own words (English, a path) wait in its tooltip. -->
        <p v-tip="standing.detail" class="production__headline" aria-live="polite" :tabindex="standing.detail ? 0 : null"><span class="material-symbols-outlined" aria-hidden="true">{{ standing.icon }}</span><strong>{{ standing.head }}</strong></p>
        <p class="production__where">{{ standing.where }}</p>
        <p v-if="error" v-tip="errorDetail" class="production__error" role="alert" :tabindex="errorDetail ? 0 : null">{{ error }}</p>
        <div v-if="(state && canResume) || needsReview || showResults" class="production__actions">
          <button v-if="state && canResume" v-tip="$t('productionScreen.resumeTip')" class="bz-btn bz-btn--primary" :disabled="busy" @click="resume">{{ busy ? $t('productionScreen.resuming') : $t('productionScreen.resume') }}</button>
          <button v-if="needsReview" class="bz-btn" :class="state && canResume ? 'bz-btn--ghost' : 'bz-btn--primary'" @click="$emit('review-task')">{{ $t('productionScreen.reviewTask') }}</button>
          <button v-if="showResults" class="bz-btn" :class="produced ? 'bz-btn--primary' : 'bz-btn--ghost'" @click="$emit('review')">{{ resultsLabel }}</button>
        </div>
      </div>
      <dl v-if="state" class="production__figures">
        <!-- Value over its label, at the metric size, as in every workflow screen. -->
        <div v-tip="$t('productionScreen.figDoneTip')" class="production__figure" tabindex="0"><dd><b class="bz-metric">{{ $n(completed) }}</b></dd><dt>{{ $t('productionScreen.figDone') }}</dt></div>
        <div v-if="workSeconds" v-tip="$t('productionScreen.figWorkTip')" class="production__figure" tabindex="0"><dd><b class="bz-metric">{{ duration(workSeconds) }}</b></dd><dt>{{ $t('productionScreen.figWork') }}</dt></div>
        <div v-if="state.updatedAt" v-tip="$t('productionScreen.figSavedTip')" class="production__figure" tabindex="0"><dd><b class="bz-metric">{{ lastSaved }}</b></dd><dt>{{ $t('productionScreen.figSaved') }}</dt></div>
      </dl>
    </div>
    <!-- A purchase this production proposes or waits to fund: decided here, with every figure it rests on. -->
    <CompanyRenderingPurchases v-if="selectedId" :company-id="companyId" :production-key="productionKey(workflowId, { companyId, issueId: selectedId })" />
    <div v-if="stages.length" class="production__stages">
      <h4>{{ $t('productionScreen.stagesLabel') }}</h4>
      <ol tabindex="0" :aria-label="$t('productionScreen.stagesLabel')">
        <li v-for="stage in latestFirst" :key="stage.id" :class="`is-${stage.status}`">
          <span v-tip="stage.mark.tip" class="material-symbols-outlined" role="img" :aria-label="stage.mark.name">{{ stage.mark.icon }}</span>
          <span class="production__stage-name">{{ stage.name }}</span>
          <b v-if="stage.status === 'completed' && stage.completedAt && stage.startedAt" v-tip="$t('productionScreen.durTip')" class="bz-metric">{{ duration(stageSeconds(stage)) }}</b>
          <span v-else-if="stage.status === 'running' && stage.startedAt" v-tip="$t('productionScreen.startedTip')" class="production__stage-meta">{{ $t('productionScreen.started') }} <b class="bz-metric">{{ $d(stage.startedAt, { timeStyle: 'short' }) }}</b></span>
        </li>
      </ol>
    </div>
  </section>
</template>
<script setup>
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue';
import { productionKey } from '../../services/company/mediaProduction.js';
import CompanyRenderingPurchases from './CompanyRenderingPurchases.vue';
import { getIssue, reopenIssue, tickRoleNow } from '../../services/company.service.js';
import { i18n } from '../../i18n/index.js';
import { vTip } from '../../services/company/guide/tooltip.js';
import { screenError, failureText, failureDetail, isMissingFile, MISSING_FILE_KEY } from '../skills/serviceError.js';
const props = defineProps({ companyId: String, workflowId: String, tasks: { type: Array, default: () => [] } });
const emit = defineEmits(['review', 'review-task', 'refresh']);
const panel = ref(null);
const selectedId = ref(''), state = ref(null), error = ref(''), errorDetail = ref(null), busy = ref(false);
const task = computed(() => props.tasks.find(item => item.id === selectedId.value));
// The journal names its stages in English. The screen names them itself, from the stage's id, in the owner's language
// and without the name of the model that runs them; an id it does not know keeps the journal's own label.
const STAGE_NAMES = [
  [/^outline$/, 'productionScreen.stOutline'], [/^script-(\d+)$/, 'productionScreen.stScript'], [/^speech-(\d+)$/, 'productionScreen.stSpeech'],
  [/^episode$/, 'productionScreen.stEpisode'], [/^cover$/, 'productionScreen.stCover'], [/^song-plan$/, 'productionScreen.stSongPlan'],
  [/^soundtrack$/, 'productionScreen.stSoundtrack'], [/^song-timing$/, 'productionScreen.stSongTiming'], [/^storyboard-(\d+)$/, 'productionScreen.stStoryboard'],
  [/^direction-(\d+)$/, 'productionScreen.stDirection'], [/^panel-(\d+)$/, 'productionScreen.stPanel'], [/^image-(\d+)$/, 'productionScreen.stImage'],
  [/^video-(\d+)$/, 'productionScreen.stVideo'], [/^assembly$/, 'productionScreen.stAssembly'],
];
function stageName(id, label) {
  for (const [pattern, key] of STAGE_NAMES) { const match = pattern.exec(id); if (match) return i18n.t(key, { n: i18n.number(Number(match[1] || 0) + 1) }); }
  return label || id;
}
const MARKS = {
  completed: { icon: 'check_circle', name: 'productionScreen.statusDone', tip: 'productionScreen.statusDoneTip' },
  running: { icon: 'hourglass_top', name: 'productionScreen.statusRunning', tip: 'productionScreen.statusRunningTip' },
  failed: { icon: 'error_outline', name: 'productionScreen.statusFailed', tip: 'productionScreen.statusFailedTip' },
};
const stages = computed(() => Object.entries(state.value?.stages || {}).map(([id, value]) => {
  const mark = MARKS[value.status] || MARKS.running;
  return { id, ...value, name: stageName(id, value.label), mark: { icon: mark.icon, name: i18n.t(mark.name), tip: i18n.t(mark.tip) } };
}));
// The stage the production stands on comes first; the finished ones follow, most recent first.
const latestFirst = computed(() => [...stages.value].reverse());
const completed = computed(() => stages.value.filter(stage => stage.status === 'completed').length);
const stageSeconds = stage => Math.max(1, Math.round((stage.completedAt - stage.startedAt) / 1000));
const workSeconds = computed(() => stages.value.reduce((sum, stage) => sum + (stage.status === 'completed' && stage.completedAt && stage.startedAt ? stageSeconds(stage) : 0), 0));
function duration(seconds) {
  if (seconds < 60) return i18n.t('productionScreen.durSeconds', { s: i18n.number(seconds) });
  return i18n.t('productionScreen.durMinutes', { m: i18n.number(Math.floor(seconds / 60)), s: String(seconds % 60).padStart(2, '0') });
}
const lastSaved = computed(() => state.value?.updatedAt ? i18n.relative(state.value.updatedAt) : '');
const canResume = computed(() => task.value?.status === 'blocked'
  && task.value?.execution?.steps?.some(step => step.action?.workflowId === props.workflowId && step.status === 'failed' && step.output?.status !== 'requires_input')
  && !task.value?.execution?.steps?.some(step => ['unknown', 'running', 'waiting_approval', 'rejected'].includes(step.status)));
const needsReview = computed(() => task.value?.execution?.steps?.some(step => ['unknown', 'requires_input', 'rejected'].includes(step.status)));
const waitsApproval = computed(() => task.value?.execution?.steps?.some(step => step.status === 'waiting_approval'));
const heard = computed(() => String(props.workflowId || '').startsWith('podcast'));
const produced = computed(() => state.value?.status === 'completed');
// Where the production stands against the outcome, read from the task and its stage journal. Nothing here says
// "delivered": a finished production still waits for the owner's ear or eye.
const standing = computed(() => {
  const at = (tone, icon, head, where, detail = null) => ({ tone, icon, head, where, detail });
  const current = task.value, journal = state.value;
  if (!current) return at('idle', 'inbox', i18n.t('productionScreen.headNoTask'), i18n.t('productionScreen.whereNoTask'));
  if (!journal || (!stages.value.length && !journal.status)) {
    if (current.status === 'cancelled') return at('idle', 'block', i18n.t('productionScreen.headCancelled'), i18n.t('productionScreen.whereCancelled'));
    if (current.status === 'done') return at('idle', 'inventory_2', i18n.t('productionScreen.headDoneNoJournal'), i18n.t('productionScreen.whereDoneNoJournal'));
    if (waitsApproval.value) return at('wait', 'fact_check', i18n.t('productionScreen.headApproval'), i18n.t('productionScreen.whereApproval'));
    if (needsReview.value) return at('wait', 'error_outline', i18n.t('productionScreen.headNeedsYou'), i18n.t('productionScreen.whereNeedsYou'));
    if (current.status === 'in_progress' || current.execution?.steps?.some(step => step.status === 'running')) return at('run', 'hourglass_top', i18n.t('productionScreen.headStarting'), i18n.t('productionScreen.whereStarting'));
    return at('idle', 'schedule', i18n.t('productionScreen.headQueued'), i18n.t('productionScreen.whereQueued'));
  }
  if (produced.value) return heard.value
    ? at('ready', 'headphones', i18n.t('productionScreen.headListen'), i18n.t('productionScreen.whereListen'))
    : at('ready', 'play_circle', i18n.t('productionScreen.headWatch'), i18n.t('productionScreen.whereWatch'));
  if (journal.status === 'failed') {
    const failed = stages.value.find(stage => stage.status === 'failed');
    // A stage refused for a file that is not on this device says where to get it; the finished stages are kept either way.
    const stop = failed || journal, missing = isMissingFile(stop.errorStatus, stop.errorCode);
    // A model that is on this device but did not start is never a download: it is said as itself, with the version that fits when known.
    const model = stop.errorCode === 'model_start_failed' ? i18n.t('productionScreen.whereModelStart')
      : stop.errorCode === 'model_too_large' ? (stop.errorTier ? i18n.t('productionScreen.whereModelTooLarge', { tier: stop.errorTier }) : i18n.t('productionScreen.whereModelTooLargeNone')) : '';
    const where = needsReview.value ? i18n.t('productionScreen.whereFailedReview') : missing ? i18n.t(MISSING_FILE_KEY) : model || (canResume.value ? i18n.t('productionScreen.whereFailed') : i18n.t('productionScreen.whereFailedWaiting'));
    return at('fail', 'error_outline', failed ? i18n.t('productionScreen.headFailed', { stage: failed.name }) : i18n.t('productionScreen.headFailedNoStage'), where, failureDetail(failed?.error || journal.error));
  }
  const running = stages.value.find(stage => stage.status !== 'completed');
  if (running) return at('run', 'hourglass_top', i18n.t('productionScreen.headRunning', { stage: running.name }), i18n.t('productionScreen.whereRunning'));
  return at('run', 'save', i18n.t('productionScreen.headSaving'), i18n.t('productionScreen.whereSaving'));
});
const showResults = computed(() => Boolean(state.value) || task.value?.status === 'done');
const resultsLabel = computed(() => !produced.value ? i18n.t('productionScreen.results') : heard.value ? i18n.t('productionScreen.resultsListen') : i18n.t('productionScreen.resultsWatch'));
watch(() => props.tasks, tasks => { if (!tasks.some(task => task.id === selectedId.value)) selectedId.value = tasks.at(-1)?.id || ''; }, { immediate: true });
let timer, reading = false;
async function refresh() {
  if (!selectedId.value || reading) return;
  const id = selectedId.value; reading = true;
  try { const value = await window.electronAPI?.store?.get(productionKey(props.workflowId, { companyId: props.companyId, issueId: id }), null); if (id === selectedId.value) state.value = value; }
  catch (cause) { error.value = failureText(cause, 'productionScreen.errRefresh'); errorDetail.value = failureDetail(cause); }
  finally { reading = false; }
}
watch(selectedId, () => { state.value = null; void refresh(); });
onMounted(() => { void refresh(); timer = setInterval(() => void refresh(), 2000); });
onUnmounted(() => clearInterval(timer));
async function selectTask(id) {
  selectedId.value = id;
  await nextTick();
  panel.value?.focus({ preventScroll: true });
  panel.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
defineExpose({ selectTask });
async function resume() {
  if (busy.value) return;
  busy.value = true; error.value = ''; errorDetail.value = null;
  try {
    const issue = await getIssue(props.companyId, selectedId.value);
    if (!issue || issue.status !== 'blocked') throw screenError('productionScreen.errNotBlocked');
    const step = issue.execution?.steps?.find(step => step.action?.workflowId === props.workflowId && step.status === 'failed' && step.output?.status !== 'requires_input');
    if (!step) throw screenError('productionScreen.errNoStage');
    // Use the owner's existing atomic reopen path. It preserves completed
    // actions and rejects uncertain outcomes, which still need explicit review.
    await reopenIssue(props.companyId, issue.id);
    void tickRoleNow(props.companyId, issue.assigneeRole).catch(() => {});
    emit('refresh');
  } catch (cause) { error.value = failureText(cause, 'productionScreen.errResume'); errorDetail.value = failureDetail(cause); }
  finally { busy.value = false; }
}
</script>
<style scoped>
.production, .production * { box-sizing: border-box; }
/* Sections 32px apart, groups 24px, items 16px; the title sits closer to what it names than to what came before. */
.production { container-type: inline-size; display: grid; gap: 0; min-width: 0; padding-top: var(--bz-space-6); border-top: 1px solid var(--bz-border); color: var(--bz-fg); font-size: var(--bz-type-body); line-height: var(--bz-leading-body); text-align: start; }
.production:focus-visible, .production ol:focus-visible, .production :is(.bz-btn, select, .production__figure, .production__headline, .production__error):focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; }
.production :is(h3, h4, p, dl, dd, ol) { margin: 0; }
.production__head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: var(--bz-space-3) var(--bz-space-5); }
.production h3 { font-family: var(--bz-font-body); font-size: var(--bz-type-item-title); line-height: var(--bz-leading-item-title); font-weight: var(--bz-weight-strong); }
.production__task { display: flex; align-items: center; gap: var(--bz-space-3); min-width: 0; max-width: 100%; color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.production__task select { width: 360px; max-width: 100%; min-width: 0; color: var(--bz-fg); }
.production__standing { margin-top: var(--bz-space-5); display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: start; gap: var(--bz-space-5) var(--bz-space-6); }
.production__now { display: grid; gap: var(--bz-space-2); min-width: 0; justify-items: start; }
.production__headline { display: flex; align-items: start; gap: var(--bz-space-3); font-size: var(--bz-type-lead); line-height: var(--bz-leading-lead); overflow-wrap: anywhere; }
.production__headline strong { font-weight: var(--bz-weight-strong); }
.production__headline .material-symbols-outlined { flex-shrink: 0; font-size: var(--bz-type-24); line-height: inherit; color: var(--bz-fg-mid); }
.is-run .production__headline .material-symbols-outlined { color: var(--bz-accent); }
.is-wait .production__headline .material-symbols-outlined { color: var(--bz-warning); }
.is-fail .production__headline .material-symbols-outlined { color: var(--bz-danger); }
.is-ready .production__headline .material-symbols-outlined { color: var(--bz-success); }
.production__where { max-width: var(--bz-measure); color: var(--bz-fg-mid); }
.production__error { max-width: var(--bz-measure); color: var(--bz-danger); overflow-wrap: anywhere; }
.production__actions { display: flex; flex-wrap: wrap; gap: var(--bz-space-3); margin-top: var(--bz-space-4); }
/* Figures side by side, no frame around them: the value over its label, a hairline between two. */
.production__figures { display: flex; flex-wrap: wrap; gap: var(--bz-space-4) 0; }
.production__figure { display: flex; flex-direction: column; gap: var(--bz-space-1); min-width: 0; padding: 0 var(--bz-space-5); border-left: 1px solid var(--bz-border); border-radius: var(--bz-r-xs); }
.production__figure:first-child { padding-left: 0; border-left: 0; }
.production__figure dd b { font-size: var(--bz-type-metric); line-height: var(--bz-leading-metric); color: var(--bz-fg); white-space: nowrap; }
.production__figure dt { color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); overflow-wrap: anywhere; }
.production__stages { margin-top: var(--bz-space-6); display: grid; gap: var(--bz-space-2); min-width: 0; }
.production h4 { font-family: var(--bz-font-body); color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); font-weight: var(--bz-weight-regular); }
.production ol { max-height: 336px; overflow: auto; padding: 0; list-style: none; }
.production li { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: var(--bz-space-3); padding-block: var(--bz-space-3); }
.production li + li { border-top: 1px solid var(--bz-border); }
.production li > .material-symbols-outlined { font-size: var(--bz-type-20); color: var(--bz-accent); }
.production li.is-completed > .material-symbols-outlined { color: var(--bz-success); }
.production li.is-failed > .material-symbols-outlined { color: var(--bz-danger); }
.production__stage-name { overflow-wrap: anywhere; }
.production li.is-completed .production__stage-name { color: var(--bz-fg-mid); }
.production li > .bz-metric, .production__stage-meta .bz-metric { font-size: var(--bz-type-item-title); white-space: nowrap; }
.production__stage-meta { color: var(--bz-fg-mid); font-size: var(--bz-type-meta); white-space: nowrap; }
.production__stage-meta .bz-metric { color: var(--bz-fg); }
@container (max-width: 720px) {
  .production__standing { grid-template-columns: minmax(0, 1fr); }
  .production__task { width: 100%; }
  .production__task select { flex: 1; width: auto; }
}
</style>
