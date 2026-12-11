<template>
  <section class="chat-result" :aria-label="t('chatResult.label')">
    <header><span class="material-symbols-outlined" aria-hidden="true">task_alt</span><strong>{{ result.title }}</strong><span class="bz-eyebrow">{{ t('chatResult.eyebrow') }}</span></header>
    <p v-if="error" class="bz-notice bz-notice--danger" role="alert" :tabindex="error.detail ? 0 : undefined" v-tip="error.detail ? { name: t('agentScreen.errorDetail'), text: error.detail } : ''">{{ t('chatResult.unavailable') }}</p>
    <p v-if="loading" role="status">{{ t('chatResult.loading') }}</p>
    <template v-for="(artifact, index) in result.artifacts" :key="artifact.blobId || index"><div v-if="urls[index] || artifact.text" class="chat-result__artifact">
      <img v-if="artifact.kind === 'image' && urls[index]" :src="urls[index]" :alt="result.title" />
      <audio v-else-if="artifact.kind === 'audio' && urls[index]" :src="urls[index]" controls preload="metadata" />
      <video v-else-if="artifact.kind === 'video' && urls[index]" :src="urls[index]" controls preload="metadata" />
      <pre v-else-if="artifact.text">{{ artifact.text }}</pre>
      <a v-if="urls[index]" class="bz-btn bz-btn--ghost" :href="urls[index]" :download="artifact.name" v-tip="t('chatResult.saveTip', { name: artifact.name || result.title })"><span class="material-symbols-outlined" aria-hidden="true">download</span>{{ saveLabel(artifact) }}</a>
    </div></template>
    <details v-if="result.text"><summary>{{ t('chatResult.transcript') }}</summary><p class="chat-result__transcript">{{ result.text }}</p></details>
    <p v-for="warning in result.warnings || []" :key="warning" class="chat-result__warning">{{ warning }}</p>
  </section>
</template>
<script setup>
import { ref, watch } from 'vue';
import { useI18n } from '../../i18n/index.js';
import { chatArtifactUrl } from '../../services/chat/capabilities.js';
const props = defineProps({ result: { type: Object, required: true } });
const { t } = useI18n();
const urls = ref([]), error = ref(null), loading = ref(false);
const SAVE_KEYS = { image: 'chatResult.saveImage', audio: 'chatResult.saveAudio', video: 'chatResult.saveVideo' };
const saveLabel = artifact => t(SAVE_KEYS[artifact.kind] || 'chatResult.saveFile');
watch(() => props.result, async (result, _, onCleanup) => {
  let active = true; onCleanup(() => { active = false; });
  urls.value = []; error.value = null; loading.value = true;
  try { const loaded = await Promise.all(result.artifacts.map(chatArtifactUrl)); if (active) urls.value = loaded; }
  catch (cause) { if (active) error.value = { detail: String(cause?.message || cause || '').trim() || null }; }
  finally { if (active) loading.value = false; }
}, { immediate: true });
</script>
<style scoped>
.chat-result { display:grid; gap:var(--bz-space-4); margin-block:var(--bz-space-4); padding:var(--bz-space-4); background:var(--bz-surface-2, var(--bz-card)); border:1px solid var(--bz-border); border-radius:var(--bz-r-lg); color:var(--bz-fg); min-width:0; }
.chat-result header { display:flex; align-items:center; flex-wrap:wrap; gap:var(--bz-space-2); }
.chat-result header .bz-eyebrow { margin-left:auto; }
.chat-result__artifact { display:grid; gap:var(--bz-space-2); min-width:0; }
.chat-result :is(img,video) { width:100%; max-height:420px; object-fit:contain; border-radius:var(--bz-r-md); }
.chat-result audio { width:100%; }
.chat-result pre { white-space:pre-wrap; overflow-wrap:anywhere; max-height:320px; overflow:auto; color:var(--bz-fg); background:var(--bz-canvas); padding:var(--bz-space-3); }
.chat-result__transcript { white-space:pre-wrap; max-height:320px; overflow:auto; }
.chat-result__warning { color:var(--bz-fg-muted); }
.chat-result .bz-btn { justify-self:start; }
.chat-result .bz-btn--ghost { color:var(--bz-fg); background:var(--bz-canvas); border:1px solid var(--bz-border); }
</style>
