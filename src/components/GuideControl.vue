<template>
  <div v-if="tourId" class="bz-guide" @keydown.esc="inviting && later()">
    <button ref="control" type="button" class="bz-guide__control" data-tour="shell-guide" v-tip="i18n.t('shellScreen.guideTip')" @click="start()">
      <span class="material-symbols-outlined" aria-hidden="true">tour</span>
      <span class="bz-guide__label">{{ i18n.t('guide.tour') }}</span>
    </button>
    <section v-if="inviting" class="bz-guide__invite" role="region" :aria-label="i18n.t('guide.tour')">
      <p class="bz-guide__invite-text">{{ i18n.t(inviting === 'shell' ? 'shellScreen.inviteApp' : 'shellScreen.invite') }}</p>
      <div class="bz-guide__invite-actions">
        <button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" @click="never">{{ i18n.t('shellScreen.inviteNever') }}</button>
        <button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" @click="later">{{ i18n.t('guide.later') }}</button>
        <button ref="accept" type="button" class="bz-btn bz-btn--primary bz-btn--sm" @click="start(inviting)">{{ i18n.t('shellScreen.inviteStart') }}</button>
      </div>
    </section>
  </div>
</template>

<script setup>
// The same "Guided tour" control on every view of the app, in the activity bar: it starts the tour of
// the view on screen, or the shell's where the view has none of its own yet. It also carries the
// one invitation an app start may show (src/services/guide/tourMemory.js decides when).
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useI18n } from "../i18n/index.js";
import { startTour } from "../services/guide/tour.js";
import { tourMemory } from "../services/guide/tourMemory.js";
import { appTour, invitationFor, memoryId, tourForView, tourLabels } from "../services/guide/tours.js";
import { viewScreens } from "../services/guide/viewScreens.js";

const props = defineProps({ view: { type: String, default: "" } });
const i18n = useI18n();
const t = (key, params) => i18n.t(key, params);
// The team screens carry their own control and tours in their header. A view with sub-screens has a tour for each.
const tourId = computed(() => (props.view === "company" ? "" : tourForView(props.view, viewScreens[props.view])));
const inviting = ref(""), control = ref(null), accept = ref(null);
let running = null, timer = 0, settle = 0, disposed = false;

function start(id = tourId.value) {
  inviting.value = "";
  if (!id || running) return;
  running = startTour(appTour(id, t), {
    labels: tourLabels(t),
    onEnd: (result) => { running = null; if (!result?.refused) tourMemory.ended(memoryId(id), result); },
  });
  if (running?.refused) running = null;
}
function later() { tourMemory.postpone(memoryId(inviting.value)); close(); }
function never() { tourMemory.dismiss(memoryId(inviting.value)); close(); }
function close() { inviting.value = ""; control.value?.focus({ preventScroll: true }); }

// At most one invitation per app start, never over a dialog or while the owner types: asked again
// when the view changes and every few seconds until one has shown.
function consider() {
  const id = invitationFor(tourId.value, tourMemory.stateOf);
  if (disposed || !id || inviting.value || running) return;
  if (!tourMemory.mayInvite(memoryId(id), document)) return;
  tourMemory.noteInvited(memoryId(id));
  inviting.value = id;
  clearInterval(timer);
}
onMounted(() => {
  tourMemory.ready.then(() => {
    if (disposed) return;
    settle = setTimeout(consider, 1500);
    timer = setInterval(consider, 15000);
  });
});
// The app's tour is offered on any view but the teams'; a view's tour only on its view.
watch(tourId, (id) => { if (inviting.value && (!id || (inviting.value !== "shell" && inviting.value !== id))) inviting.value = ""; consider(); });
onUnmounted(() => { disposed = true; clearInterval(timer); clearTimeout(settle); running?.close?.(); });
</script>

<style scoped>
.bz-guide { position: relative; display: flex; align-items: center; }
.bz-guide__control {
  display: inline-flex; align-items: center; gap: var(--bz-space-2);
  min-height: calc(var(--bz-space-6) + var(--bz-space-1)); padding: 0 var(--bz-space-3);
  border: 1px solid var(--bz-border); border-radius: var(--bz-r-md);
  background: transparent; color: var(--bz-fg-mid);
  font: var(--bz-weight-regular) var(--bz-type-label) / var(--bz-leading-label) var(--bz-font-ui);
  cursor: pointer; white-space: nowrap;
}
.bz-guide__control:hover { background: var(--bz-raised); color: var(--bz-fg); }
.bz-guide__control:focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; }
.bz-guide__control .material-symbols-outlined { font-size: var(--bz-type-18); color: var(--bz-accent); }
.bz-guide__invite {
  position: absolute; top: calc(100% + var(--bz-space-3)); right: 0; z-index: 2;
  box-sizing: border-box; width: min(calc(var(--bz-measure) * 0.6), calc(100vw - 2 * var(--bz-space-3)));
  display: grid; gap: var(--bz-space-3); padding: var(--bz-space-4);
  border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-lg);
  background: var(--bz-panel); color: var(--bz-fg); box-shadow: var(--bz-elev-2);
}
.bz-guide__invite-text { margin: 0; font: var(--bz-weight-regular) var(--bz-type-body) / var(--bz-leading-body) var(--bz-font-body); }
.bz-guide__invite-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--bz-space-2); }
@media (max-width: 900px) {
  .bz-guide__label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .bz-guide__control { padding: 0 var(--bz-space-2); }
}
</style>
