<template>
  <!-- What an import did, in the section whose button started it: the catalog's sentences, with what the reader or the
       rules said in the tip. A failure is an alert; the rest is a status. -->
  <div class="bz-notice roleplay-import-notice" :class="'bz-notice--' + notice.tone" :role="notice.tone === 'danger' ? 'alert' : 'status'">
    <span class="material-symbols-outlined bz-notice__icon" aria-hidden="true">{{ ICONS[notice.tone] || 'error' }}</span>
    <p class="bz-notice__body" :tabindex="notice.detail ? 0 : undefined"
      v-tip="notice.detail ? { name: $t('agentScreen.errorDetail'), text: notice.detail } : ''">{{ text }}</p>
    <BzCloseButton size="sm" @click="$emit('close')" />
  </div>
</template>

<script setup>
import BzCloseButton from "../BzCloseButton.vue";

defineProps({
  // { tone: 'success' | 'warning' | 'info' | 'danger', detail?: string }
  notice: { type: Object, required: true },
  text: { type: String, required: true },
});
defineEmits(["close"]);
const ICONS = { success: "check_circle", warning: "warning", info: "info" };
</script>
