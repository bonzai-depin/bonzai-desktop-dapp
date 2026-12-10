<template>
  <Teleport to="body"><div class="task-review-overlay company-screen" @click.self="$emit('close')"><section ref="dialog" class="task-review" role="dialog" aria-modal="true" aria-labelledby="task-review-title">
    <header><h2 id="task-review-title" class="bz-h2">{{ $ui(received ? 'Review received result' : 'Review task outcome') }}</h2><button class="bz-iconbtn" :aria-label="$ui('Close task review')" @click="$emit('close')"><span class="material-symbols-outlined" aria-hidden="true">close</span></button></header>
    <p>{{ issue.title }}</p>
    <p class="task-review__error">{{ $ui(issue.lastError || 'Inspect the saved evidence before continuing.') }}</p>
    <template v-if="step">
      <label>{{ $ui('Step') }}<select v-model="stepId"><option v-for="item in reviewable" :key="item.id" :value="item.id">{{ item.id }} · {{ actionDisplayName(item.action, i18n.state.locale) }} · {{ item.status }}</option></select></label>
      <!-- Received, not delivered: what came back is shown here, and only a result that passed its checks can be approved. -->
      <template v-if="received">
        <ul v-if="checks.length" class="task-review__checks"><li v-for="check in checks" :key="check">{{ $ui(check) }}</li></ul>
        <p v-if="loadError" role="alert">{{ $ui(loadError) }}</p>
        <section v-for="record in records" :key="record.id" class="task-review__artifact"><h3>{{ record.meta?.title || record.prompt || $ui('Saved result') }}</h3><CompanyArtifactPreview :row="record" /></section>
        <button v-if="approvable" v-tip="$ui('Valide exactement le résultat affiché : la tâche le compte alors comme livré.')" class="bz-btn bz-btn--primary" :disabled="busy || !records.length" @click="approve">{{ $ui(busy ? 'Approving…' : 'Approve result') }}</button>
      </template>
      <details><summary>{{ $ui('Saved inputs and result') }}</summary><pre>{{ JSON.stringify({ action: step.resolvedAction || step.action, output: step.output, error: step.error }, null, 2) }}</pre></details>
      <button v-if="approvalTarget" class="bz-btn bz-btn--ghost" @click="openRecord">{{ approvalRecordLabel(approvalTarget, i18n.state.locale) }}<span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span></button>
      <button v-if="step.action.type === 'runWorkflow' && !received" class="bz-btn bz-btn--ghost" @click="openWorkflow">{{ $ui('Open workflow') }}<span class="material-symbols-outlined" aria-hidden="true">north_east</span></button>
      <!-- Paid through an escrow job, a result cannot be asked for again: what is wrong with it goes to the job's dispute. -->
      <template v-if="paid">
        <p class="task-review__hint">{{ $t('companyScreen.paidDispute', { job: paidJob }) }}</p>
        <button v-tip="$t('companyScreen.paidOpenJobsTip')" type="button" class="bz-btn bz-btn--ghost" @click="openJobs">{{ $t('companyScreen.paidOpenJobs') }}<span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span></button>
      </template>
      <label v-else-if="received">{{ $ui('What is wrong with it') }}<textarea v-model="evidence" rows="4" :placeholder="$ui('Say what to change. The task tries again, and a paid or external action asks for your approval first.')" /></label>
      <template v-else>
        <label>{{ $ui('What did you verify?') }}<select v-model="decision"><option value="completed">{{ $ui('The work completed — save my evidence') }}</option><option value="not_performed">{{ $ui('No action occurred — allow a fresh attempt') }}</option></select></label>
        <label>{{ $ui(decision === 'completed' ? 'Deliverable or verification evidence' : 'How you confirmed that no action occurred') }}<textarea v-model="evidence" rows="6" :placeholder="$ui(decision === 'completed' ? 'Paste the finished output or a verified receipt, with enough detail to review it later.' : 'Record what you checked at the destination.')" /></label>
      </template>
      <p v-if="!paid" class="task-review__hint">{{ $ui(chosen === 'completed' ? 'This is recorded as an owner-verified result.' : 'Completed steps remain saved. Any external action needs a fresh approval.') }}</p>
      <button v-if="!paid" v-tip="$ui(received ? 'Renvoie l’étape avec votre remarque : elle est refaite, et toute action payante ou externe redemande votre accord.' : 'Enregistre votre constat sur cette étape, avec la preuve saisie.')" :class="['bz-btn', received ? 'bz-btn--ghost' : 'bz-btn--primary']" :disabled="busy || evidence.trim().length < 10" @click="save">{{ $ui(busy ? 'Saving…' : received ? 'Send back' : 'Save review') }}</button>
    </template>
    <p v-else>{{ $ui('No uncertain step is recorded. Retry planning from the task list.') }}</p>
    <p v-if="error" role="alert">{{ error }}</p>
  </section></div></Teleport>
</template>
<script setup>
import "./company-design.css";
import { actionDisplayName } from "../../services/company/actionLabels.js";
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import CompanyArtifactPreview from './CompanyArtifactPreview.vue'
import { approvalRecordTarget, approvalRecordLabel } from '../../services/company/approvalRecord.js'
import { awaitsReview } from '../../shared/receivedResults.js'
import { i18n } from '../../i18n/index.js'
import { operationError } from '../../i18n/operations.js'
import { useModalAccessibility } from '../../composables/useModalAccessibility.js'
const props = defineProps({ companyId: String, issue: Object })
const emit = defineEmits(['close', 'saved', 'open-operational-record', 'open-jobs'])
const dialog = ref(null), stepId = ref(''), decision = ref('completed'), evidence = ref(''), error = ref(''), busy = ref(false)
const reviewable = computed(() => (props.issue.execution?.steps || []).filter(step => ['unknown', 'failed', 'unsupported', 'rejected', 'requires_input', 'simulated'].includes(step.status)))
const step = computed(() => reviewable.value.find(item => item.id === stepId.value) || reviewable.value[0])
// A result that came back from a provider or a finished production: approvable once its checks passed.
const approvable = computed(() => awaitsReview(step.value))
const checks = computed(() => (Array.isArray(step.value?.output?.checks) ? step.value.output.checks : []))
const received = computed(() => approvable.value || (step.value?.output?.received === true && step.value.status === 'requires_input'))
// What a received result failed, or a result the owner refuses, is sent back: it is never recorded as done here.
const chosen = computed(() => (received.value ? 'not_performed' : decision.value))
// A received result a funded job paid for: its job, whose dispute is the only way to contest it.
const paidJob = computed(() => (received.value ? String((step.value?.resolvedAction || step.value?.action)?.job?.jobId ?? '') : ''))
const paid = computed(() => !!paidJob.value)
function openJobs() { emit('open-jobs', paidJob.value); emit('close') }
const approvalTarget = computed(() => approvalRecordTarget(step.value?.resolvedAction || step.value?.action))
const records = ref([]), loadError = ref('')
let loadVersion = 0
async function loadRecords() {
  const version = ++loadVersion, ids = received.value ? step.value.output.contentIds || [] : []
  records.value = []; loadError.value = ''
  if (!ids.length) return
  try {
    const rows = await Promise.all(ids.map(id => window.electronAPI.db.distribution.getRecord(props.companyId, id)))
    if (version !== loadVersion) return
    if (rows.some(row => !row || row.meta?.issueId !== props.issue.id)) throw new Error('Task results are unavailable. Refresh and try again.')
    records.value = rows
  } catch (cause) { if (version === loadVersion) loadError.value = cause.message }
}
function openRecord() { emit('open-operational-record', approvalTarget.value); emit('close') }
watch(reviewable, items => { if (!items.some(item => item.id === stepId.value)) stepId.value = items[0]?.id || '' }, { immediate: true })
watch(stepId, () => { evidence.value = ''; error.value = '' })
watch(() => `${step.value?.id}:${(step.value?.output?.contentIds || []).join()}:${received.value}`, loadRecords, { immediate: true })
onBeforeUnmount(() => { loadVersion++ })
useModalAccessibility(dialog, { onClose: () => emit('close') })
function openWorkflow() { window.dispatchEvent(new CustomEvent('bonzai:run-agent-workflow', { detail: { companyId: props.companyId, issueId: props.issue.id, skillId: step.value.action.workflowId, agentId: props.issue.assigneeCompanion } })); emit('close') }
async function approve() {
  busy.value = true; error.value = ''
  try {
    const api = window.electronAPI?.db?.issues
    if (!api?.reviewWorkflowResult) throw new Error('Restart BonzAI to enable outcome review.')
    // Approve exactly the files shown, so a later result cannot be approved unseen.
    await api.reviewWorkflowResult(props.companyId, props.issue.id, step.value.id, { contentIds: records.value.map(row => row.id) })
    emit('saved'); emit('close')
  } catch (cause) { error.value = operationError(cause, i18n.state.locale) } finally { busy.value = false }
}
async function save() {
  busy.value = true; error.value = ''
  try {
    const api = window.electronAPI?.db?.issues;
    if (!api?.reconcileExecution) throw new Error('Restart BonzAI to enable outcome review.');
    await api.reconcileExecution(props.companyId, props.issue.id, step.value.id, { decision: chosen.value, evidence: evidence.value.trim() });
    emit('saved'); emit('close')
  } catch (cause) { error.value = operationError(cause, i18n.state.locale) } finally { busy.value = false }
}
</script>
<style scoped>
.task-review, .task-review * { box-sizing: border-box; }
.task-review-overlay { position: fixed; inset: 0; z-index: 1300; background: var(--bz-overlay); backdrop-filter: blur(8px); display: grid; place-items: center; padding: var(--bz-space-5); }
.task-review { width: min(720px, 100%); max-height: calc(100dvh - 48px); overflow: auto; padding: var(--bz-space-6); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-lg); background: var(--bz-panel); color: var(--bz-fg); scrollbar-width: thin; scrollbar-color: var(--bz-border-strong) transparent; animation: bz-fade-in var(--bz-dur-base) var(--bz-ease-out); }
.task-review header { display: flex; justify-content: space-between; align-items: start; gap: var(--bz-space-4); padding-bottom: var(--bz-space-5); margin-bottom: var(--bz-space-5); border-bottom: 1px solid var(--bz-border); }
.task-review h2 { margin: 0; font-size: var(--bz-size-h1); line-height: 1.3; }
.task-review > p { overflow-wrap: anywhere; line-height: 1.65; }
.task-review header + p { font-size: var(--bz-size-h3); color: var(--bz-fg); margin: 0 0 var(--bz-space-2); }
.task-review label { display: grid; gap: var(--bz-space-3); margin: var(--bz-space-5) 0; font-size: var(--bz-size-body); line-height: 1.5; }
.task-review :is(select, textarea) { background: var(--bz-canvas); color: var(--bz-fg); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r); padding: var(--bz-space-3) var(--bz-space-4); font: 400 var(--bz-size-body)/1.65 var(--bz-font-body); min-width: 0; width: 100%; }
.task-review textarea { resize: vertical; min-height: 160px; }
.task-review textarea::placeholder { color: var(--bz-fg-low); }
.task-review details { margin: var(--bz-space-5) 0; padding: var(--bz-space-3) 0; border-top: 1px solid var(--bz-border); border-bottom: 1px solid var(--bz-border); }
.task-review summary { cursor: pointer; min-height: 32px; align-content: center; color: var(--bz-fg-mid); font-size: var(--bz-size-meta); }
.task-review pre { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 280px; overflow: auto; padding: var(--bz-space-4); margin: var(--bz-space-3) 0 0; border: 1px solid var(--bz-border); border-radius: var(--bz-r); background: var(--bz-canvas); color: var(--bz-fg-mid); font: 400 13px/1.7 var(--bz-font-mono); }
.task-review__checks { margin: var(--bz-space-4) 0; padding-inline-start: var(--bz-space-5); color: var(--bz-danger); font-size: var(--bz-type-body); line-height: var(--bz-leading-body); }
.task-review__artifact { min-width: 0; margin: var(--bz-space-5) 0; padding-top: var(--bz-space-4); border-top: 1px solid var(--bz-border); }
.task-review__artifact h3 { margin: 0 0 var(--bz-space-3); font: var(--bz-weight-regular) var(--bz-type-item-title)/var(--bz-leading-item-title) var(--bz-font-body); overflow-wrap: anywhere; }
.task-review__error, .task-review__hint { color: var(--bz-fg-mid); font-size: var(--bz-size-meta); margin: var(--bz-space-3) 0 var(--bz-space-5); }
.task-review > [role="alert"] { background: var(--bz-danger-soft); color: var(--bz-danger); padding: var(--bz-space-3) var(--bz-space-4); border-radius: var(--bz-r); }
.task-review :is(button, select, textarea, summary):focus-visible { outline: 2px solid var(--bz-border-brand); outline-offset: 3px; }
@media (max-width: 600px) { .task-review-overlay { padding: var(--bz-space-3); } .task-review { padding: var(--bz-space-5); max-height: calc(100dvh - 24px); } }
@media (prefers-reduced-motion: reduce) { .task-review { animation: none; } }
</style>
