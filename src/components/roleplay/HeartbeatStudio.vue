<template>
  <section class="heartbeat-studio" :aria-label="t('roleplayStudio.region')">
    <header class="studio-heading">
      <div>
        <span class="bz-eyebrow">{{ t('roleplayStudio.eyebrow') }}</span>
        <h3 class="fira-sans-condensed-black-italic">{{ showsSocial ? t('roleplayStudio.social') : t('roleplayStudio.away') }}</h3>
      </div>
      <span v-if="!showsSocial" class="studio-status">{{ active ? t('roleplayStudio.awayOn') : t('roleplayStudio.awayOff') }}</span>
    </header>
    <nav v-if="!section" class="studio-tabs" :aria-label="t('roleplayStudio.tabs')">
      <button type="button" class="bz-btn bz-btn--sm" :aria-pressed="tab === 'away' ? 'true' : 'false'" v-tip="t('roleplayStudio.awayTip')" @click="tab = 'away'">{{ t('roleplayStudio.away') }}</button>
      <button type="button" class="bz-btn bz-btn--sm" :aria-pressed="tab === 'social' ? 'true' : 'false'" v-tip="t('roleplayStudio.socialTip')" @click="tab = 'social'">{{ t('roleplayStudio.social') }}</button>
    </nav>

    <div v-if="!showsSocial" class="heartbeat-body">
      <p>{{ t('roleplayStudio.awayIntro') }}</p>
      <div class="heartbeat-fields">
        <label>{{ t('roleplayStudio.idleTimeout') }}
          <select :value="config.idleTimeout" :disabled="active" v-tip="active ? t('roleplayStudio.pauseFirst') : t('roleplayStudio.idleTimeoutTip')" @change="change('idleTimeout', $event)">
            <option v-for="n in IDLE_MINUTES" :key="n" :value="n">{{ tc('roleplayStudio.minutes', n) }}</option>
          </select>
        </label>
        <label>{{ t('roleplayStudio.interval') }}
          <select :value="config.messageInterval" :disabled="active" v-tip="active ? t('roleplayStudio.pauseFirst') : t('roleplayStudio.intervalTip')" @change="change('messageInterval', $event)">
            <option v-for="n in INTERVAL_MINUTES" :key="n" :value="n">{{ tc('roleplayStudio.minutes', n) }}</option>
          </select>
        </label>
        <label>{{ t('roleplayStudio.maxMessages') }}
          <select :value="config.maxMessages" :disabled="active" v-tip="active ? t('roleplayStudio.pauseFirst') : t('roleplayStudio.maxMessagesTip')" @change="change('maxMessages', $event)">
            <option v-for="n in MAX_UPDATES" :key="n" :value="n">{{ tc('roleplayStudio.updates', n) }}</option>
          </select>
        </label>
      </div>
      <div class="studio-footer">
        <span>{{ t('roleplayStudio.progress', { count, max: config.maxMessages }) }} · {{ generating ? t('roleplayStudio.creating') : active ? t('roleplayStudio.waiting') : t('roleplayStudio.ready') }}</span>
        <button
          v-if="inSession"
          type="button"
          class="bz-btn"
          :class="active ? 'bz-btn--secondary' : 'bz-btn--primary'"
          :disabled="busy"
          v-tip="busy ? t('roleplayStudio.busyTip') : active ? t('roleplayStudio.pauseTip') : t('roleplayStudio.enableTip')"
          @click="$emit('toggle', !active)"
        >{{ active ? t('roleplayStudio.pause') : t('roleplayStudio.enable') }}</button>
        <span v-else>{{ t('roleplayStudio.afterStart') }}</span>
      </div>
      <p class="studio-hint">{{ t('roleplayStudio.awayHint') }}</p>
    </div>

    <div v-else class="social-body">
      <p>{{ t('roleplayStudio.socialIntro') }}</p>
      <div class="social-accounts">
        <article v-for="network in NETWORKS" :key="network.id">
          <span><strong>{{ network.name }}</strong><small>{{ connected[network.id] ? t('roleplayStudio.connected') : t('roleplayStudio.notConnected') }}</small></span>
          <button
            type="button"
            class="bz-btn bz-btn--sm"
            :disabled="working"
            v-tip="working ? t('roleplayStudio.busyTip') : connected[network.id] ? t('roleplayStudio.disconnectTip', { network: network.name }) : t('roleplayStudio.connectTip', { network: network.name })"
            @click="connection(network.id)"
          >{{ connected[network.id] ? t('roleplayStudio.disconnect') : t('roleplayStudio.connect') }}</button>
        </article>
      </div>
      <slot name="connections" />
      <div class="social-editor">
        <div class="heartbeat-fields">
          <label>{{ t('roleplayStudio.publishTo') }}
            <select v-model="platform" :disabled="working" v-tip="working ? t('roleplayStudio.busyTip') : t('roleplayStudio.publishToTip')">
              <option v-for="network in NETWORKS" :key="network.id" :value="network.id">{{ network.name }}</option>
            </select>
          </label>
          <label>{{ t('roleplayStudio.format') }}
            <select v-model="format" :disabled="working" v-tip="working ? t('roleplayStudio.busyTip') : t('roleplayStudio.formatTip')">
              <option v-for="type in formats" :key="type" :value="type">{{ formatLabel(type) }}</option>
            </select>
          </label>
        </div>
        <label>{{ t('roleplayStudio.brief') }}
          <textarea v-model="brief" :disabled="working" rows="2" :placeholder="t('roleplayStudio.briefPlaceholder')" v-tip="working ? t('roleplayStudio.busyTip') : t('roleplayStudio.briefTip')" />
        </label>
        <button
          type="button"
          class="bz-btn bz-btn--secondary"
          :disabled="working || !brief.trim()"
          v-tip="working ? t('roleplayStudio.busyTip') : !brief.trim() ? t('roleplayStudio.briefFirst') : t('roleplayStudio.prepareTip')"
          @click="generate"
        >{{ working ? t('roleplayStudio.working') : t('roleplayStudio.prepare') }}</button>
        <template v-if="draft">
          <label>{{ t('roleplayStudio.caption') }}
            <textarea v-model="draft.text" :disabled="working || draft.status !== 'draft'" rows="4" v-tip="draft.status !== 'draft' ? t('roleplayStudio.captionLocked') : working ? t('roleplayStudio.busyTip') : t('roleplayStudio.captionTip')" />
          </label>
          <img v-if="draft.type === 'image' && draft.media" :src="mediaPreview" class="draft-media" :alt="t('roleplayStudio.previewAlt')" />
          <video v-if="draft.type === 'video' && draft.media" :src="mediaPreview" class="draft-media" controls preload="metadata" :aria-label="t('roleplayStudio.previewAlt')" />
          <p class="studio-hint">{{ t('roleplayStudio.destination', { platform: networkName(draft.platform), format: formatLabel(draft.type), status: statusLabel(draft.status) }) }}</p>
          <div class="studio-footer">
            <button type="button" class="bz-btn bz-btn--secondary" :disabled="working" v-tip="working ? t('roleplayStudio.busyTip') : t('roleplayStudio.saveTip')" @click="save">{{ t('roleplayStudio.save') }}</button>
            <button
              type="button"
              class="bz-btn bz-btn--primary"
              :disabled="!!publishOff"
              v-tip="publishOff || t('roleplayStudio.publishTip', { network: networkName(draft.platform) })"
              @click="publish"
            >{{ t('roleplayStudio.publish', { network: networkName(draft.platform) }) }}</button>
          </div>
          <p v-if="draft.status === 'uncertain'" class="studio-hint">{{ t('roleplayStudio.uncertainHint') }}</p>
        </template>
      </div>
      <p class="studio-hint">{{ t('roleplayStudio.socialHint') }}</p>
      <details v-if="history.length">
        <summary v-tip="t('roleplayStudio.activityTip')">{{ t('roleplayStudio.activity', { count: history.length }) }}</summary>
        <ul>
          <li v-for="item in history" :key="item.id">{{ t('roleplayStudio.historyItem', { platform: networkName(item.platform), status: statusLabel(item.status), time: date(item.time) }) }}<p>{{ item.text }}</p></li>
        </ul>
      </details>
    </div>
    <p
      v-if="failed"
      role="alert"
      class="bz-notice bz-notice--danger"
      :tabindex="failed.detail ? 0 : undefined"
      v-tip="failed.detail ? { name: t('roleplayStudio.errorDetail'), text: failed.detail } : ''"
    >{{ failureText }}</p>
    <p v-if="note" role="status">{{ noteText }}</p>
  </section>
</template>
<script setup>
import { ref, computed, watch } from 'vue';
import { readSocialDraft, saveSocialDraft } from '../../services/social/draftStore.js';
import { heartbeatConfig } from '../../services/roleplayHeartbeat.js';
import { useI18n } from '../../i18n/index.js';

const props = defineProps({ section: { type: String, default: '' }, companion: { type: Object, required: true }, config: { type: Object, required: true }, active: Boolean, count: { type: Number, default: 0 }, generating: Boolean, inSession: Boolean, busy: Boolean });
const emit = defineEmits(['update:config', 'toggle']);
const { t, tc, date } = useI18n();

// The networks a companion can publish to: their names read the same in every language.
const NETWORKS = [{ id: 'x', name: 'X' }, { id: 'instagram', name: 'Instagram' }, { id: 'tiktok', name: 'TikTok' }];
const IDLE_MINUTES = [1, 3, 5, 10, 15, 30, 60], INTERVAL_MINUTES = [5, 10, 15, 30, 60, 120], MAX_UPDATES = [1, 3, 6, 12, 24, 48];
const FORMAT_KEYS = { text: 'roleplayStudio.formatText', image: 'roleplayStudio.formatImage', video: 'roleplayStudio.formatVideo' };
// A post's state: the draft's own, and the English words earlier versions saved in the publishing history.
const STATUS_KEYS = {
  draft: 'roleplayStudio.statusDraft',
  uncertain: 'roleplayStudio.statusUncertain', 'Delivery unconfirmed': 'roleplayStudio.statusUncertain',
  published: 'roleplayStudio.statusPublished', Published: 'roleplayStudio.statusPublished',
};

const tab = ref('away'), connected = ref({}), working = ref(false), brief = ref(''), platform = ref('x'), format = ref('text'), draft = ref(null), history = ref([]);
// A failure and a note, kept as catalog keys and read when drawn, so they follow the owner's language. A failure is
// `{ key, detail }`: `detail` is what the system said, shown in the notice's tip.
const failed = ref(null), note = ref('');
const failureText = computed(() => (failed.value ? t(failed.value.key) : ''));
const noteText = computed(() => (note.value ? t(note.value) : ''));
const showsSocial = computed(() => props.section === 'social' || (!props.section && tab.value === 'social'));
const networkName = (id) => NETWORKS.find((network) => network.id === id)?.name || id;
const formatLabel = (type) => (FORMAT_KEYS[type] ? t(FORMAT_KEYS[type]) : type);
const statusLabel = (status) => (STATUS_KEYS[status] ? t(STATUS_KEYS[status]) : status);
// Why Approve & publish is off, in words; empty when it is on.
const publishOff = computed(() => {
  if (!draft.value) return '';
  if (working.value) return t('roleplayStudio.busyTip');
  if (draft.value.status !== 'draft') return t('roleplayStudio.publishSent');
  if (!connected.value[draft.value.platform]) return t('roleplayStudio.publishNeedsAccount', { network: networkName(draft.value.platform) });
  if (!draft.value.text?.trim()) return t('roleplayStudio.publishNeedsText');
  return '';
});
const mediaPreview = computed(() => draft.value?.media ? `data:${draft.value.mediaType || (draft.value.type === 'image' ? 'image/jpeg' : 'video/mp4')};base64,${draft.value.media}` : '');
const formats = computed(() => platform.value === 'x' ? ['text', 'image', 'video'] : platform.value === 'instagram' ? ['image', 'video'] : ['video']);
watch(formats, (types) => { if (!types.includes(format.value)) format.value = types[0]; });

// A failure this view says in its own words; anything else reads as the step's own sentence, with what was said in the tip.
const said = (key) => Object.assign(new Error(key), { catalogKey: key });
function fail(error, fallback) {
  failed.value = error?.catalogKey ? { key: error.catalogKey, detail: null } : { key: fallback, detail: error?.message || (typeof error === 'string' ? error : null) };
}

let generation = 0;
watch(() => props.companion.id, async () => {
  const token = ++generation; draft.value = null; history.value = []; connected.value = {}; failed.value = null; note.value = '';
  try {
    const saved = await readSocialDraft(props.companion.id) || {};
    if (token !== generation) return;
    draft.value = saved.draft || null; history.value = saved.history || [];
    const result = await window.electronAPI?.social?.getConnected({ companionId: props.companion.id });
    if (token === generation) connected.value = Object.fromEntries(NETWORKS.map((n) => [n.id, !!result?.[n.id]?.connected && !result?.[n.id]?.isExpired]));
  } catch (e) { if (token === generation) fail(e, 'roleplayStudio.failRead'); }
}, { immediate: true });

function change(name, event) { emit('update:config', { ...props.config, ...heartbeatConfig({ ...props.config, [name]: event.target.value }) }); }
function persist() { return saveSocialDraft(props.companion.id, { draft: draft.value, history: history.value.slice(0, 30) }); }
async function save() { failed.value = null; note.value = ''; try { await persist(); note.value = 'roleplayStudio.saved'; } catch (e) { fail(e, 'roleplayStudio.failSave'); } }
async function run(fn, fallback) { if (working.value) return; working.value = true; failed.value = null; note.value = ''; try { await fn(); } catch (e) { fail(e, fallback); } finally { working.value = false; } }

async function connection(id) {
  await run(async () => {
    const api = window.electronAPI?.social;
    if (!api) throw said('roleplayStudio.failDesktop');
    const token = generation; const companionId = props.companion.id;
    if (connected.value[id]) {
      await api.disconnect({ platform: id, companionId });
      if (token === generation) connected.value[id] = false;
    } else {
      const result = await api.oauthStart({ platform: id, companionId });
      if (!result?.success) throw result?.error ? new Error(result.error) : said('roleplayStudio.connectCancelled');
      if (token === generation) connected.value[id] = true;
    }
  }, connected.value[id] ? 'roleplayStudio.failDisconnect' : 'roleplayStudio.failConnect');
}

async function generate() {
  await run(async () => {
    const token = generation; const target = platform.value, type = format.value;
    const { ContentPipeline } = await import('../../services/social/content-pipeline.js');
    const content = await new ContentPipeline().generateBaseContent(props.companion, type, { topic: { title: brief.value }, platform: target });
    if (token !== generation) return;
    if (!content?.text) throw said('roleplayStudio.failDraft');
    const media = content.media ? await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1]);
      reader.onerror = () => reject(said('roleplayStudio.failMedia'));
      reader.readAsDataURL(new Blob([content.media]));
    }) : null;
    if (token !== generation) return;
    draft.value = { ...content, media, id: crypto.randomUUID(), platform: target, type, status: 'draft' };
    await persist();
  }, 'roleplayStudio.failPrepare');
}

async function publish() {
  await run(async () => {
    const token = generation, companionId = props.companion.id, item = JSON.parse(JSON.stringify(draft.value));
    if (item.status !== 'draft') throw said('roleplayStudio.failNotReady');
    const { socialScheduler } = await import('../../services/social/scheduler.js'); const adapter = socialScheduler.getAdapter(companionId, item.platform);
    if (!await adapter.isAuthenticated()) throw said('roleplayStudio.failReconnect');
    if (token !== generation) return;
    // Persist an uncertain state before sending: a timeout/restart must never cause an automatic duplicate.
    const adapted = adapter.adaptContent(item, item.type);
    if (adapted.text !== item.text || (item.platform === 'x' && Array.from(item.text).length > 130)) throw said(item.platform === 'x' ? 'roleplayStudio.failTooLongX' : 'roleplayStudio.failTooLong');
    // The history keeps a state, not words, so it reads in the owner's language (STATUS_KEYS).
    draft.value.status = 'uncertain'; history.value.unshift({ id: item.id, platform: item.platform, text: item.text, status: 'uncertain', time: Date.now() }); await persist();
    const { ContentPipeline } = await import('../../services/social/content-pipeline.js');
    const payload = { ...item, media: item.media ? Uint8Array.from(atob(item.media), (c) => c.charCodeAt(0)).buffer : null };
    const result = await new ContentPipeline()._adaptAndPost(adapter, payload, item.type);
    if (!result?.postId) throw said('roleplayStudio.failPublish');
    if (token !== generation) return;
    draft.value.status = 'published'; history.value = history.value.map((entry) => entry.id === item.id ? { ...entry, status: 'published' } : entry); await persist(); note.value = 'roleplayStudio.published';
  }, 'roleplayStudio.failPublish');
}
</script>
<style scoped>
.heartbeat-studio { min-width: 0; color: var(--bz-fg); padding: var(--bz-space-5) 0; }
.studio-heading, .studio-footer { display: flex; align-items: center; justify-content: space-between; gap: var(--bz-space-4); flex-wrap: wrap; }
.studio-heading h3 { font-size: var(--bz-size-h2); margin: var(--bz-space-1) 0; }
.studio-status, small { color: var(--bz-fg-mid); font-size: var(--bz-size-meta); }
.studio-hint { color: var(--bz-fg-mid); font-size: var(--bz-size-body); margin: var(--bz-space-3) 0; }
.studio-tabs { display: flex; gap: var(--bz-space-2); margin: var(--bz-space-5) 0; }
.studio-tabs [aria-pressed=true] { border-color: var(--bz-accent); background: var(--bz-panel); }
.heartbeat-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr)); gap: var(--bz-space-4); margin: var(--bz-space-5) 0; }
label { display: flex; flex-direction: column; gap: var(--bz-space-2); font-size: var(--bz-size-body); }
select, textarea { width: 100%; min-width: 0; border: 1px solid var(--bz-border); background: var(--bz-canvas); color: var(--bz-fg); border-radius: var(--bz-r); padding: var(--bz-space-3); font: inherit; box-sizing: border-box; }
textarea { resize: vertical; }
.studio-footer { margin: var(--bz-space-5) 0; }
.social-accounts { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 230px), 1fr)); gap: var(--bz-space-3); margin: var(--bz-space-5) 0; }
.social-accounts article { display: flex; align-items: center; justify-content: space-between; gap: var(--bz-space-3); padding: var(--bz-space-4); border: 1px solid var(--bz-border); border-radius: var(--bz-r-lg); }
.social-accounts small { display: block; margin-top: var(--bz-space-1); }
.social-editor { display: grid; gap: var(--bz-space-4); }
.social-editor > .bz-btn { justify-self: start; }
.draft-media { max-width: 100%; max-height: 280px; object-fit: contain; border-radius: var(--bz-r); }
summary { cursor: pointer; }
li { padding: var(--bz-space-3) 0; border-bottom: 1px solid var(--bz-border); overflow-wrap: anywhere; }
.bz-notice { margin-top: var(--bz-space-4); }
button:disabled { opacity: .55; }
</style>
