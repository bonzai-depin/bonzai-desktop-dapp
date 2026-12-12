<template>
  <!-- The web's two ways to chat, side by side: on this device (WebGPU), or with the OpenRouter account. -->
  <section class="chat-sources" :class="{ 'chat-sources--compact': compact }" data-tour="chat-sources">
    <article class="chat-source" :class="{ 'is-active': browser.active }" data-source="device">
      <header class="chat-source__head">
        <span class="material-symbols-outlined chat-source__icon" aria-hidden="true">memory</span>
        <h3 class="chat-source__title fira-sans-condensed-black-italic">{{ t('web.sources.deviceTitle') }}</h3>
        <span v-if="browser.active" class="chat-source__badge">{{ t('web.sources.inUse') }}</span>
      </header>
      <p class="chat-source__body">{{ t('web.sources.deviceBody') }}</p>
      <p v-if="browser.supported === null" class="bz-meta" role="status">{{ t('web.sources.deviceChecking') }}</p>
      <p v-else-if="!browser.supported" class="chat-source__notice" role="status">{{ t('web.sources.deviceUnsupported') }}</p>
      <template v-else>
        <label class="chat-source__field">
          <span class="bz-meta">{{ t('web.sources.deviceModel') }}</span>
          <select v-model="chosen" class="bz-field-input" :disabled="browser.loading" :aria-label="t('web.sources.deviceModel')">
            <option v-for="model in browser.models" :key="model.id" :value="model.id" :disabled="!model.fits">{{ model.name }}{{ model.fits ? '' : ` (${t('web.sources.deviceTooLarge')})` }}</option>
          </select>
        </label>
        <p v-if="model" class="bz-meta">{{ t('web.sources.deviceSize', { size: model.size, memory: model.memory }) }}</p>
        <div v-if="browser.loading" class="chat-source__progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="percent" :aria-label="t('web.sources.devicePreparing')">
          <span class="chat-source__bar" :style="{ width: `${percent}%` }"></span>
          <span class="bz-metric chat-source__percent">{{ percent }}%</span>
        </div>
        <p v-if="error" class="chat-source__notice" role="alert">{{ error }}</p>
        <div class="chat-source__actions">
          <button type="button" class="bz-btn bz-btn--primary" :disabled="browser.loading || !model?.fits || (browser.active && browser.selected === chosen)" v-tip="t('web.sources.deviceTip')" @click="useDevice">
            <span class="material-symbols-outlined" aria-hidden="true">{{ model?.cached ? 'chat' : 'download' }}</span>{{ t(model?.cached ? 'web.sources.deviceUse' : 'web.sources.deviceGet') }}
          </button>
          <button v-if="compact && hasDownloads" type="button" class="bz-btn bz-btn--ghost" :disabled="browser.loading" v-tip="t('web.sources.forgetTip')" @click="forget">{{ t('web.sources.forget') }}</button>
        </div>
      </template>
    </article>

    <p class="chat-sources__or" aria-hidden="true"><span>{{ t('web.sources.or') }}</span></p>

    <article class="chat-source" :class="{ 'is-active': usingAccount }" data-source="account">
      <header class="chat-source__head">
        <span class="material-symbols-outlined chat-source__icon" aria-hidden="true">cloud</span>
        <h3 class="chat-source__title fira-sans-condensed-black-italic">{{ t('web.sources.accountTitle') }}</h3>
        <span v-if="usingAccount" class="chat-source__badge">{{ t('web.sources.inUse') }}</span>
      </header>
      <p class="chat-source__body">{{ t('web.sources.accountBody') }}</p>
      <div class="chat-source__actions">
        <button v-if="remoteInference.signedIn && remoteInference.accountModel && browser.active" type="button" class="bz-btn bz-btn--primary" v-tip="t('web.sources.accountTip')" @click="useAccount">
          <span class="material-symbols-outlined" aria-hidden="true">chat</span>{{ t('web.sources.accountUse', { model: remoteInference.accountModel }) }}
        </button>
        <button v-if="!compact" type="button" class="bz-btn" :class="remoteInference.signedIn && remoteInference.accountModel && browser.active ? 'bz-btn--ghost' : 'bz-btn--primary'" v-tip="t('web.sources.accountTip')" @click="openSettings">
          <span class="material-symbols-outlined" aria-hidden="true">{{ remoteInference.signedIn ? 'tune' : 'login' }}</span>{{ t(remoteInference.signedIn ? (remoteInference.accountModel ? 'web.sources.accountSettings' : 'web.choose') : 'web.signInTitle') }}
        </button>
      </div>
    </article>
  </section>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from '../../i18n/index.js';
import { remoteInference, refreshRemoteInference } from '../../stores/remoteInference.js';

// `compact` is the card inside the inference settings: the OpenRouter form sits right under it.
defineProps({ compact: { type: Boolean, default: false } });
const { t } = useI18n();
const api = window.electronAPI?.browserModel;
const none = { available: false, supported: false, models: [], loading: false, percent: 0, active: false, selected: null };
const browser = computed(() => remoteInference.browser || none);
const chosen = ref(null), error = ref('');
const model = computed(() => browser.value.models.find(entry => entry.id === chosen.value) || null);
const percent = computed(() => Math.max(0, Math.min(100, Math.round(browser.value.percent || 0))));
const hasDownloads = computed(() => browser.value.models.some(entry => entry.cached));
const usingAccount = computed(() => !browser.value.active && remoteInference.signedIn === true && Boolean(remoteInference.accountModel) && remoteInference.active === true);
// The model in use, else the one this browser fits best.
watch(() => [browser.value.selected, browser.value.suggested, browser.value.models.length], () => {
  if (!chosen.value || !browser.value.models.some(entry => entry.id === chosen.value)) chosen.value = browser.value.selected || browser.value.suggested || browser.value.models.find(entry => entry.fits)?.id || null;
}, { immediate: true });

async function useDevice() {
  error.value = '';
  try {
    if (!model.value?.cached) await api.prepare(chosen.value);
    await api.use(chosen.value);
  } catch (failure) { error.value = failure?.message || String(failure); }
}
async function useAccount() { await api.use(null); }
async function forget() { error.value = ''; try { await api.forget(); } catch (failure) { error.value = failure?.message || String(failure); } }
const openSettings = () => window.dispatchEvent(new CustomEvent('bonzai:open-network'));

onMounted(async () => { await refreshRemoteInference(); await api?.describe?.(); });
</script>

<style scoped>
.chat-sources { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); gap: var(--bz-space-5); align-items: stretch; width: 100%; container-type: inline-size; }
.chat-source { display: flex; flex-direction: column; gap: var(--bz-space-3); padding: var(--bz-space-5); background: var(--bz-panel); border: 1px solid var(--bz-border); border-radius: var(--bz-r-lg); min-width: 0; }
.chat-source.is-active { border-color: var(--bz-accent); }
.chat-source__head { display: flex; align-items: center; gap: var(--bz-space-3); flex-wrap: wrap; }
.chat-source__icon { color: var(--bz-accent); }
.chat-source__title { margin: 0; font-size: var(--bz-type-section-title); color: var(--bz-fg); }
.chat-source__badge { margin-left: auto; padding: var(--bz-space-1) var(--bz-space-2); border: 1px solid var(--bz-accent); border-radius: var(--bz-r); color: var(--bz-accent); font-size: var(--bz-type-meta); }
.chat-source__body { margin: 0; color: var(--bz-fg-mid); font-size: var(--bz-type-body); line-height: 1.5; }
.chat-source__notice { margin: 0; color: var(--bz-fg); font-size: var(--bz-type-body); }
.chat-source__field { display: grid; gap: var(--bz-space-1); }
.chat-source__field .bz-field-input { width: 100%; }
.chat-source__actions { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); margin-top: auto; padding-top: var(--bz-space-2); }
.chat-source__progress { position: relative; height: var(--bz-space-5); background: var(--bz-raised); border: 1px solid var(--bz-border); border-radius: var(--bz-r); overflow: hidden; }
.chat-source__bar { position: absolute; inset: 0 auto 0 0; background: var(--bz-gradient-brand); transition: width var(--bz-dur-fast); }
.chat-source__percent { position: relative; display: block; text-align: center; line-height: var(--bz-space-5); color: var(--bz-fg); font-size: var(--bz-type-meta); }
.chat-sources__or { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--bz-space-2); margin: 0; color: var(--bz-fg-mid); font-size: var(--bz-type-meta); text-transform: uppercase; letter-spacing: 0.08em; }
.chat-sources__or::before, .chat-sources__or::after { content: ''; flex: 1; width: 1px; background: var(--bz-border); }
/* One column when the two cards no longer fit side by side: the divider turns to a line across. */
@container (max-width: 640px) {
  .chat-source { grid-column: 1 / -1; }
  .chat-sources__or { grid-column: 1 / -1; flex-direction: row; }
  .chat-sources__or::before, .chat-sources__or::after { width: auto; height: 1px; }
}
</style>
