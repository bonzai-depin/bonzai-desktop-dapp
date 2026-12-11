import { reactive } from 'vue';
import { reportOperation } from './activityStore.js';

// Application-scoped: a view may subscribe/unsubscribe without owning the job.
export const agentCreation = reactive({ id: null, status: 'idle', stage: '', step: '', prompt: '', preview: null, error: null, errorKey: '', errorDetail: '', pendingSave: false, inputs: {} });
// What the activity bar says of the record, by the catalog's keys, so it reads in the owner's language: the agent being
// made, the step being written or the save while it runs, and how it ended. Every update sends all three keys, null when
// there is none, so a key never outlives the state it named; the words beside them stay for what reads them as text.
function activityKeys(record) {
  const name = record.preview?.name;
  let stageKey = null;
  if (record.status === 'running') stageKey = record.pendingSave ? 'agentScreen.progressSaving' : record.step || null;
  else if (record.status === 'completed') stageKey = record.preview && !record.preview.image ? 'agentScreen.agentSavedNoPortrait' : 'agentScreen.agentSaved';
  return {
    titleKey: name ? 'agentScreen.activityAgentNamed' : 'agentScreen.activityCreating', titleParams: name ? { name } : null,
    stageKey, stageParams: null, errorKey: record.status === 'failed' && record.errorKey ? record.errorKey : null, errorParams: null,
  };
}
export function updateAgentCreation(patch) {
  Object.assign(agentCreation, patch);
  if (!agentCreation.id) return;
  reportOperation({ id: agentCreation.id, source: 'agent-creation', mode: 'agent',
    title: agentCreation.preview?.name ? `Smart Agent · ${agentCreation.preview.name}` : 'Creating Smart Agent',
    status: agentCreation.status, stage: agentCreation.stage, progress: null, ...activityKeys(agentCreation),
    metadata: { prompt: agentCreation.prompt, ...agentCreation.inputs }, error: agentCreation.error });
}
// The owner stops the agent being written. The record says so at once, so any view (the one that started it, or one
// opened since) stops the same job; the model's request, sent under the record's id, is cancelled; nothing it began is
// kept. A save under way is not stopped: it is a moment, and the agent it writes is whole.
export function stopAgentCreation() {
  if (agentCreation.status !== 'running' || agentCreation.pendingSave) return false;
  const id = agentCreation.id;
  updateAgentCreation({ status: 'cancelled', stage: 'Stopped', step: '', preview: null, error: null, errorKey: '', errorDetail: '' });
  Promise.resolve(globalThis.window?.electronAPI?.cancelChat?.(id)).catch(() => {});
  return true;
}
export function beginAgentCreation(prompt, inputs = {}) {
  if (agentCreation.status === 'running') return false;
  updateAgentCreation({ id: `agent-creation:${crypto.randomUUID()}`, prompt, status: 'running', stage: 'Writing identity', step: 'agentScreen.progressStart', preview: null, error: null, errorKey: '', errorDetail: '', pendingSave: false, inputs });
  return true;
}
