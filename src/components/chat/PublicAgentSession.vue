<template>
  <section class="public-session" :aria-label="t('publicSession.label')">
    <header class="public-session__heading">
      <div><span class="bz-eyebrow">{{ t('publicSession.eyebrow') }}</span><h3 class="fira-sans-condensed-black-italic">{{ t('publicSession.title') }}</h3><p>{{ t('publicSession.intro', { name: agent.name }) }}</p></div>
      <span class="public-session__status"><span :class="{ 'is-live': session?.settings.enabled }"></span>{{ session?.settings.enabled ? t('publicSession.listening') : t('publicSession.paused') }}</span>
    </header>
    <p v-if="!desktop" class="bz-notice" role="status">{{ t('publicSession.desktopOnly') }}</p>
    <p v-if="error" class="bz-notice bz-notice--danger" role="alert" :tabindex="error.detail ? 0 : undefined" v-tip="error.detail ? { name: t('agentScreen.errorDetail'), text: error.detail } : ''">{{ said(error) }}</p>
    <div class="public-session__grid">
      <form class="public-session__settings" @submit.prevent="save">
        <div class="public-session__section-heading"><span class="bz-eyebrow">{{ t('publicSession.identity') }}</span><strong v-if="session">@{{ session.username }}</strong></div>
        <details :open="!session"><summary>{{ t('publicSession.xApp') }}</summary>
          <label>{{ t('publicSession.clientId') }}<input v-model.trim="clientId" autocomplete="off" :placeholder="t('publicSession.clientIdPlaceholder')" /></label>
          <p class="public-session__hint">{{ t('publicSession.callback') }} <code>{{ CALLBACK }}</code></p>
          <button type="button" class="bz-btn bz-btn--secondary" :disabled="busy || !desktop || !clientId" v-tip="connectTip" @click="connect">{{ session ? t('publicSession.reconnect') : t('publicSession.connect') }}</button>
        </details>
        <label>{{ t('publicSession.persona') }}<textarea v-model="form.persona" rows="4" maxlength="2000" :placeholder="t('publicSession.personaPlaceholder')" required></textarea></label>
        <p class="public-session__hint">{{ t('publicSession.personaNote') }}</p>
        <fieldset><legend>{{ t('publicSession.replies') }}</legend><div class="public-session__media"><label v-for="item in media" :key="item.id"><input type="checkbox" :value="item.id" v-model="form.media" /><span class="material-symbols-outlined" aria-hidden="true">{{ item.icon }}</span>{{ item.label }}</label></div></fieldset>
        <fieldset><legend>{{ t('publicSession.teams') }}</legend><label v-for="workflow in assigned" :key="workflow.teamId" class="public-session__workflow"><input type="checkbox" :value="{teamId:workflow.teamId,workflowId:workflow.id}" v-model="form.teamRoutes" /><span>{{ workflow.teamName }}<small>{{ workflow.name }}</small></span></label>
          <p v-if="!assigned.length" class="public-session__hint">{{ t('publicSession.noTeams') }}</p>
          <p class="public-session__hint">{{ t('publicSession.teamsNote') }}</p>
        </fieldset>
        <div class="public-session__limits"><label>{{ t('publicSession.dailyLimit') }}<input class="bz-metric" v-model.number="form.dailyLimit" type="number" min="0" max="50" /></label><label>{{ t('publicSession.publication') }}<select v-model="form.automatic"><option :value="false">{{ t('publicSession.reviewEvery') }}</option><option :value="true">{{ t('publicSession.automatic') }}</option></select></label></div>
        <label class="public-session__check"><input type="checkbox" v-model="form.platformApproved" /><span>{{ t('publicSession.approval') }}</span></label>
        <a class="public-session__hint" href="https://help.x.com/en/rules-and-policies/x-automation" target="_blank" rel="noopener noreferrer">{{ t('publicSession.automationRules') }}</a>
        <label class="public-session__check"><input type="checkbox" v-model="form.enabled" /><span>{{ t('publicSession.listen') }}</span></label>
        <div class="public-session__actions"><button class="bz-btn bz-btn--primary" :disabled="busy || !desktop" v-tip="waiting() || t('publicSession.saveTip')">{{ busy ? t('publicSession.saving') : t('publicSession.save') }}</button><button v-if="session?.settings.enabled" type="button" class="bz-btn bz-btn--secondary" :disabled="busy" v-tip="waiting() || t('publicSession.pauseTip')" @click="pause">{{ t('publicSession.pause') }}</button></div>
        <p class="public-session__hint">{{ t('publicSession.awakeNote') }}</p>
      </form>
      <section class="public-session__inbox" :aria-label="t('publicSession.inbox')">
        <header><div><span class="bz-eyebrow">{{ t('publicSession.mentionsEyebrow') }}</span><h4>{{ t('publicSession.conversations') }} <span class="bz-metric">{{ requests.length }}</span></h4></div><button class="bz-iconbtn" :disabled="busy || !desktop" v-tip="{ name: t('publicSession.refresh'), text: waiting() || t('publicSession.refreshTip') }" @click="refresh"><span class="material-symbols-outlined">refresh</span></button></header>
        <p v-if="session?.error" class="bz-notice bz-notice--danger" role="alert" tabindex="0" v-tip="{ name: t('agentScreen.errorDetail'), text: session.error }">{{ t('publicSession.checkFailed') }}</p>
        <div v-if="!requests.length" class="public-session__empty"><span class="material-symbols-outlined">alternate_email</span><h4>{{ t('publicSession.emptyTitle') }}</h4><p>{{ t('publicSession.exampleImage', { handle }) }}</p><p>{{ t('publicSession.exampleMeditation', { handle }) }}</p><small>{{ t('publicSession.emptyNote') }}</small></div>
        <article v-for="request in requests" :key="request.id" class="public-session__request">
          <header><a :href="`https://x.com/i/status/${request.post_id}`" target="_blank" rel="noopener noreferrer">{{ t('publicSession.viewMention') }}</a><span class="public-session__request-status">{{ statusLabel(request.status) }}</span></header>
          <p class="public-session__mention">{{ request.text }}</p>
          <ChatWorkflowResult v-if="request.result?.version" :result="request.result" />
          <label v-if="request.status === 'review'">{{ t('publicSession.replyText') }}<textarea rows="2" :value="edits[request.id] ?? replyPreview(request.result)" @input="edits[request.id] = $event.target.value" maxlength="260"></textarea><small>{{ t('publicSession.replyLimit') }}</small><button v-if="edits[request.id] !== undefined" class="bz-btn bz-btn--secondary" :disabled="busy" v-tip="waiting() || t('publicSession.saveReplyTip')" @click="editReply(request)">{{ t('publicSession.saveReply') }}</button></label>
          <p v-if="request.error && request.status !== 'skipped'" role="status" tabindex="0" v-tip="{ name: t('agentScreen.errorDetail'), text: request.error }">{{ requestError(request) }}</p>
          <p v-if="request.status === 'unknown'" class="bz-notice">{{ t('publicSession.unknownNote') }}</p>
          <div class="public-session__actions">
            <button v-if="request.result?.teamTask" class="bz-btn bz-btn--secondary" @click="openTeam(request.result.teamTask.companyId)">{{ t('publicSession.openTask') }}</button>
            <button v-if="request.status === 'review'" class="bz-btn bz-btn--primary" :disabled="busy || edits[request.id] !== undefined || !session?.settings.enabled || !session?.settings.platformApproved" v-tip="publishTip(request)" @click="act('publicPublish', request.id, 'publicSession.publishFailed')">{{ t('publicSession.publish') }}</button>
            <button v-if="request.status === 'failed'" class="bz-btn bz-btn--secondary" :disabled="busy || !session?.settings.enabled" v-tip="waiting() || (session?.settings.enabled ? t('publicSession.retryTip') : t('publicSession.publishListening'))" @click="act('publicRetry', request.id, 'publicSession.retryFailed')">{{ t('publicSession.retry') }}</button>
            <button v-if="['pending','review','failed','unknown'].includes(request.status)" class="bz-btn bz-btn--ghost" :disabled="busy" v-tip="waiting() || t('publicSession.dismissTip')" @click="act('publicDismiss', request.id, 'publicSession.dismissFailed')">{{ t('publicSession.dismiss') }}</button>
            <a v-if="request.reply_id" :href="`https://x.com/i/status/${request.reply_id}`" class="bz-btn bz-btn--secondary" target="_blank" rel="noopener noreferrer">{{ t('publicSession.viewReply') }}</a>
          </div>
        </article>
      </section>
    </div>
  </section>
</template>
<script setup>
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { useI18n } from '../../i18n/index.js';
import ChatWorkflowResult from './ChatWorkflowResult.vue';
import * as company from '../../services/company.service.js';
import { workflowChatMode, publicTeamWorkflows } from '../../services/chat/capabilities.js';
import { tickPublicSessions } from '../../services/chat/publicRuntime.js';
import { publicReplyText } from '../../services/social/xClient.js';
const props = defineProps({ agent: { type: Object, required: true }, catalog: { type: Array, default: () => [] } });
const { t } = useI18n();
const api = window.electronAPI?.social;
const openTeam = companyId => window.dispatchEvent(new CustomEvent('bonzai:open-company', { detail: { companyId } }));
const desktop = Boolean(api?.publicList);
const session = ref(null), requests = ref([]), error = ref(null), clientId = ref(''), busy = ref(false);
const CALLBACK = 'bonzai://social/callback/x';
// The handle the example mentions use before an account is connected.
const handle = computed(() => session.value?.username || 'your_agent');
const defaults = () => ({ persona: '', media: ['image', 'audio'], workflows: [], teamRoutes: [], dailyLimit: 0, automatic: true, platformApproved: false, enabled: false });
const form = reactive(defaults());
const edits = reactive({});
const replyPreview = result => { try { return publicReplyText(result); } catch { return result.replyText || result.text || result.title; } };
const editReply = request => work(async () => { await api.publicEdit(request.id, edits[request.id]); delete edits[request.id]; }, 'publicSession.editFailed');
const media = computed(() => [{ id: 'image', label: t('publicSession.mediaImages'), icon: 'image' }, { id: 'audio', label: t('publicSession.mediaVoice'), icon: 'graphic_eq' }, { id: 'music', label: t('publicSession.mediaMusic'), icon: 'music_note' }, { id: 'video', label: t('publicSession.mediaVideo'), icon: 'movie' }]);
const memberTeams = ref([]);
const assigned = computed(() => publicTeamWorkflows(props.agent.id, memberTeams.value, props.catalog));
const STATUS_KEYS = { waiting_team: 'publicSession.statusWaitingTeam', pending: 'publicSession.statusPending', generating: 'publicSession.statusGenerating', review: 'publicSession.statusReview', preparing: 'publicSession.statusPreparing', publishing: 'publicSession.statusPublishing', posted: 'publicSession.statusPosted', failed: 'publicSession.statusFailed', skipped: 'publicSession.statusSkipped', unknown: 'publicSession.statusUnknown' };
// What a request's stored error means depends on where it stopped: a failed generation, a publication X refused (back
// to review) or one X never confirmed. A dismissed request carries the owner's dismissal, which its status already says.
const REQUEST_ERROR_KEYS = { failed: 'publicSession.generateFailed', review: 'publicSession.notPublished', unknown: 'publicSession.publishUnclear' };
const requestError = request => t(REQUEST_ERROR_KEYS[request.status] || 'publicSession.requestFailed');
const statusLabel = status => STATUS_KEYS[status] ? t(STATUS_KEYS[status]) : status;
// What a step said is the panel's sentence; what X, the runtime or the store said is its detail, in the tip. A step
// the panel refuses itself carries its own sentence (catalogKey).
const said = (notice) => t(notice.key, notice.params);
const failure = (cause, key) => cause?.catalogKey ? { key: cause.catalogKey, detail: null } : { key, detail: String(cause?.message || cause || '').trim() || null };
// Why a control waits, or what it does.
const waiting = () => busy.value ? t('publicSession.busyTip') : '';
const connectTip = computed(() => waiting() || (!desktop ? t('publicSession.desktopFirst') : !clientId.value ? t('publicSession.clientIdFirst') : t('publicSession.connectTip')));
const publishTip = (request) => waiting() || (edits[request.id] !== undefined ? t('publicSession.publishEdited') : !session.value?.settings.enabled ? t('publicSession.publishListening') : !session.value?.settings.platformApproved ? t('publicSession.publishApproval') : t('publicSession.publishTip', { handle: handle.value }));
async function refresh(loadForm = false) {
  if (!desktop) return;
  try {
    const agentId = props.agent.id;
    const charters = await Promise.all((await company.listCompanies()).map(item => company.getCompany(item.id)));
    if (props.agent.id !== agentId) return;
    memberTeams.value = charters.filter(charter => Object.values(charter?.roles || {}).some(role => role.companion === agentId));
    const [sessions, inbox, config] = await Promise.all([api.publicList(), api.publicRequests(agentId), api.xClient()]);
    if (props.agent.id !== agentId) return;
    session.value = sessions.find(item => item.agent_id === agentId) || null;
    requests.value = inbox;
    if (loadForm === true) { Object.assign(form, defaults(), session.value?.settings || {}); clientId.value = config.clientId; }
  } catch (e) { error.value = failure(e, 'publicSession.loadFailed'); }
}
async function work(fn, failKey) { busy.value = true; error.value = null; try { await fn(); await refresh(); } catch (e) { error.value = failure(e, failKey); } finally { busy.value = false; } }
const connect = () => work(async () => { await api.xClient(clientId.value); const result = await api.oauthStart({ platform: 'x', companionId: props.agent.id }); if (!result.success) throw new Error(result.error); await api.publicConfigure(props.agent.id, { ...form, enabled: false }); }, 'publicSession.connectFailed');
const save = () => work(async () => { if (new Set(form.teamRoutes.map(item => item.workflowId)).size !== form.teamRoutes.length) throw Object.assign(new Error('Choose one team for each workflow.'), { catalogKey: 'publicSession.oneTeam' }); await api.publicConfigure(props.agent.id, JSON.parse(JSON.stringify(form))); tickPublicSessions().catch(() => {}); }, 'publicSession.saveFailed');
const pause = () => work(async () => { await api.publicPause(props.agent.id); form.enabled = false; }, 'publicSession.pauseFailed');
const act = (method, id, failKey) => work(() => api[method](id), failKey);
const onError = event => { if (event.detail.agentId === props.agent.id) error.value = { key: 'publicSession.runFailed', detail: event.detail.message || null }; };
watch(() => props.agent.id, () => { error.value = null; refresh(true); }, { immediate: true });
onMounted(() => { window.addEventListener('bonzai:public-sessions-updated', refresh); window.addEventListener('bonzai:public-session-error', onError); });
onUnmounted(() => { window.removeEventListener('bonzai:public-sessions-updated', refresh); window.removeEventListener('bonzai:public-session-error', onError); });
</script>
<style scoped>
.public-session { color:var(--bz-fg); text-align:left; padding:var(--bz-space-6); border:1px solid var(--bz-border); border-radius:var(--bz-r-xl); background:var(--bz-card); }
.public-session__heading { display:flex; justify-content:space-between; align-items:flex-start; gap:24px; padding-bottom:24px; border-bottom:1px solid var(--bz-border); }
.public-session h3 { font-size:clamp(28px,3vw,42px); line-height:1.15; margin:8px 0 12px; color:var(--bz-fg); }
.public-session h4 { color:var(--bz-fg); font-size:20px; margin:8px 0; }
.public-session p { color:var(--bz-fg-muted); line-height:1.6; }
.public-session__status { display:flex; align-items:center; gap:8px; font-size:13px; white-space:nowrap; padding:10px 12px; border:1px solid var(--bz-border); border-radius:var(--bz-r-pill); }
.public-session__status>span { height:7px; width:7px; background:var(--bz-fg-muted); border-radius:50%; }.public-session__status>span.is-live { background:var(--bz-accent); }
.public-session__grid { display:grid; grid-template-columns:minmax(270px, .85fr) minmax(0,1.4fr); gap:32px; margin-top:24px; }
.public-session__settings { display:grid; align-content:start; gap:20px; }.public-session label { display:grid; gap:8px; color:var(--bz-fg); font-size:14px; }
.public-session :is(input:not([type=checkbox]),textarea,select) { width:100%; font-size:var(--bz-size-body); background:var(--bz-canvas); color:var(--bz-fg); border:1px solid var(--bz-border); border-radius:var(--bz-r-md); padding:12px; height:auto; box-shadow:none; }
.public-session :is(input,textarea,select,button) { font-family:var(--bz-font-body); box-sizing:border-box; }.public-session a:not(.bz-btn) { color:var(--bz-fg); text-decoration:underline; text-underline-offset:3px; }.public-session textarea { resize:vertical; }.public-session :is(input,textarea,select):focus-visible { outline:2px solid var(--bz-accent); outline-offset:3px; }
.public-session details { border:1px solid var(--bz-border); padding:14px; border-radius:var(--bz-r-md); }.public-session details[open]>summary { margin-bottom:16px; }
.public-session code { color:var(--bz-fg); background:var(--bz-canvas); overflow-wrap:anywhere; }
.public-session__section-heading,.public-session__inbox>header,.public-session__request>header { display:flex; justify-content:space-between; align-items:center; gap:16px; }
.public-session__hint { font-size:12px; line-height:1.6; color:var(--bz-fg-muted); }.public-session__hint a { color:inherit; }
.public-session fieldset { display:grid; gap:10px; border:0; padding:0; min-width:0; }.public-session legend { margin-bottom:12px; font-weight:600; }
.public-session__media { display:grid; grid-template-columns:1fr 1fr; gap:8px; }.public-session__media label { display:flex; gap:8px; align-items:center; padding:12px; border:1px solid var(--bz-border); border-radius:var(--bz-r-md); }
.public-session .public-session__workflow,.public-session .public-session__check { display:flex; align-items:flex-start; gap:10px; line-height:1.5; }.public-session input[type=checkbox] { accent-color:var(--bz-accent); margin-top:4px; flex-shrink:0; }
.public-session__workflow small { display:block; color:var(--bz-fg-muted); }.public-session__limits { display:grid; grid-template-columns:1fr 1fr; gap:12px; align-items:end; }
.public-session__actions { display:flex; gap:8px; flex-wrap:wrap; }.public-session__inbox { border-left:1px solid var(--bz-border); padding-left:32px; min-width:0; }
.public-session :is(.bz-btn--secondary,.bz-btn--ghost) { color:var(--bz-fg); background:var(--bz-canvas); border:1px solid var(--bz-border); }
.public-session .bz-btn:disabled { opacity:1; color:var(--bz-fg-muted); background:var(--bz-canvas); border:1px solid var(--bz-border); cursor:not-allowed; }
.public-session__empty { display:grid; gap:14px; padding:48px 16px; }.public-session__empty>.material-symbols-outlined { font-size:48px; color:var(--bz-accent); }.public-session__empty small { color:var(--bz-fg-muted); line-height:1.6; }
.public-session__request { border-top:1px solid var(--bz-border); padding-block:24px; overflow-wrap:anywhere; }.public-session__request-status { font-size:12px; color:var(--bz-fg-muted); }.public-session .public-session__mention { color:var(--bz-fg); margin-block:16px; }
@media(max-width:1000px) { .public-session__grid { grid-template-columns:1fr; }.public-session__inbox { border-left:0; border-top:1px solid var(--bz-border); padding:24px 0 0; }.public-session__heading { flex-direction:column; } }
@media(max-width:560px) { .public-session { padding:16px; }.public-session__limits { grid-template-columns:1fr; } }
</style>
