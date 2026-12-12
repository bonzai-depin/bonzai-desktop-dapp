<template>
  <!-- A click reached something only BonzAI Desktop does: say what, and lead to the download. -->
  <Teleport to="body">
    <Transition name="fade">
      <div v-if="offer" class="desktop-offer-overlay" @click.self="close">
        <div ref="dialog" class="desktop-offer" role="dialog" aria-modal="true" :aria-labelledby="titleId" data-tour="desktop-offer">
          <header class="desktop-offer__head">
            <span class="material-symbols-outlined desktop-offer__icon" aria-hidden="true">computer</span>
            <h2 :id="titleId" class="bz-h2 fira-sans-condensed-black-italic">{{ t('web.desktopTitle') }}</h2>
            <BzCloseButton size="md" :aria-label="t('web.shell.notNow')" @click="close" />
          </header>
          <p class="desktop-offer__body">{{ reason }}</p>
          <p class="bz-meta">{{ t('web.shell.offerRest') }}</p>
          <div class="desktop-offer__actions">
            <button type="button" class="bz-btn bz-btn--ghost" @click="close">{{ t('web.shell.notNow') }}</button>
            <a class="bz-btn bz-btn--primary" :href="DESKTOP_DOWNLOAD_URL" target="_blank" rel="noopener noreferrer" v-tip="t('web.shell.downloadTip')" @click="close">
              <span class="material-symbols-outlined" aria-hidden="true">download</span>{{ t('web.shell.download') }}
            </a>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import BzCloseButton from '../BzCloseButton.vue';
import { useI18n } from '../../i18n/index.js';
import { useModalAccessibility } from '../../composables/useModalAccessibility.js';
import { DESKTOP_DOWNLOAD_URL } from '../../services/host.js';

const { t } = useI18n();
const offer = ref(null);
const dialog = ref(null);
const titleId = 'desktop-offer-title';
const REASONS = ['models', 'servers', 'files', 'network', 'agents', 'training', 'wallet', 'company', 'connectors', 'benchmark'];
const reason = computed(() => t(`web.shell.reasons.${REASONS.includes(offer.value?.reason) ? offer.value.reason : 'models'}`));
const close = () => { offer.value = null; };

// A press in the sidebar only opens a view, which then reads its state: what that view refuses is not the visitor
// asking for the desktop. A press anywhere else, the view's own dialogs included, is.
let pressed = { at: 0, inView: false };
const press = event => { pressed = { at: performance.now(), inView: !event.target?.closest?.('.bz-sidebar') }; };
const show = event => { if (pressed.inView && performance.now() - pressed.at < 3000) offer.value = event.detail || {}; };

useModalAccessibility(dialog, { onClose: close });
onMounted(() => { window.addEventListener('pointerdown', press, true); window.addEventListener('keydown', press, true); window.addEventListener('bonzai:desktop-only', show); });
onBeforeUnmount(() => { window.removeEventListener('pointerdown', press, true); window.removeEventListener('keydown', press, true); window.removeEventListener('bonzai:desktop-only', show); });
</script>

<style scoped>
.desktop-offer-overlay {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--bz-space-4);
  background: var(--bz-overlay);
  z-index: var(--bz-z-modal);
}
.desktop-offer {
  display: grid;
  gap: var(--bz-space-3);
  width: min(480px, 100%);
  padding: var(--bz-space-5);
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-r-lg);
  background: var(--bz-card);
}
.desktop-offer__head {
  display: flex;
  align-items: center;
  gap: var(--bz-space-3);
}
.desktop-offer__head h2 { flex: 1; margin: 0; }
.desktop-offer__icon { color: var(--bz-accent); }
.desktop-offer__body { margin: 0; max-width: var(--bz-measure); color: var(--bz-fg); }
.desktop-offer .bz-meta { margin: 0; }
.desktop-offer__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--bz-space-2);
  margin-top: var(--bz-space-2);
}
.desktop-offer__actions .bz-btn { text-decoration: none; }
</style>
