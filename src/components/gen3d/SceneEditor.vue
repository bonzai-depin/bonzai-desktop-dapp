<template>
  <div ref="host" class="scene-editor" :class="{ 'is-active': active }">
    <div class="scene-editor__bar" role="group" :aria-label="$t('levelEditor.editScene')" @pointerdown.stop @click.stop>
      <button ref="toggle" type="button" class="scene-editor__tool" data-scene-edit-toggle :aria-pressed="active" :disabled="busy" @click="$emit('update:active', !active)">
        <span class="material-symbols-outlined" aria-hidden="true">edit</span>{{ $t('levelEditor.editScene') }}
      </button>
      <template v-if="active">
        <button v-if="backgrounds" type="button" class="scene-editor__tool" data-scene-edit-background :disabled="busy" :aria-pressed="popup?.kind === 'background'" @click="openBackground">
          <span class="material-symbols-outlined" aria-hidden="true">landscape</span>{{ $t('levelEditor.editBackground') }}
        </button>
        <button v-if="waiting > 0" type="button" class="scene-editor__tool" data-scene-edit-paint :disabled="busy" :title="$t('levelEditor.editPaintWaitingHint', { pixels: resolution })" @click="$emit('paint')">
          <span class="material-symbols-outlined" aria-hidden="true">format_paint</span>{{ $tc('levelEditor.editPaintWaiting', waiting) }}
        </button>
        <button type="button" class="scene-editor__tool scene-editor__tool--icon" data-scene-edit-undo :disabled="busy || !canUndo" :title="$t('levelEditor.editUndo')" :aria-label="$t('levelEditor.editUndo')" @click="$emit('undo')">
          <span class="material-symbols-outlined" aria-hidden="true">undo</span>
        </button>
      </template>
    </div>
    <!-- Work started from the bar (painting what waits) has no card to say how it goes, or to stop it from. -->
    <div v-if="active && !popup && busy" class="scene-editor__hint scene-editor__hint--running" role="status" aria-live="polite" @pointerdown.stop @click.stop>
      <span>{{ status || $t('levelEditor.busy') }}</span>
      <button type="button" class="scene-editor__tool" data-scene-edit-stop @click="$emit('cancel')">{{ $t('levelEditor.editStop') }}</button>
    </div>
    <p v-else-if="active && !popup" class="scene-editor__hint" :class="{ 'is-error': !!error }" role="status">{{ error || message || $t(backgrounds ? 'levelEditor.editHint' : 'levelEditor.editHintObject') }}</p>

    <form v-if="active && popup" ref="card" class="scene-editor__popup" role="dialog" :aria-label="heading" :style="place" :data-scene-edit-kind="popup.kind"
      @submit.prevent="submit" @pointerdown.stop @click.stop @keydown.esc.stop.prevent="close(true)">
      <header class="scene-editor__head">
        <div>
          <span class="scene-editor__eyebrow">{{ $t(`levelEditor.editKind_${popup.kind}`) }}</span>
          <strong class="scene-editor__title">{{ heading }}</strong>
        </div>
        <button type="button" class="scene-editor__close" :aria-label="$t('levelEditor.editClose')" :disabled="busy" @click="close(true)"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>
      </header>

      <div v-if="busy" class="scene-editor__running" role="status" aria-live="polite">
        <BonzaiPulse variant="strip" />
        <p>{{ status || $t('levelEditor.busy') }}</p>
        <button type="button" class="bz-btn bz-btn--ghost" data-scene-edit-stop @click="$emit('cancel')">{{ $t('levelEditor.editStop') }}</button>
      </div>
      <template v-else>
        <template v-if="popup.kind !== 'surface'">
          <div class="scene-editor__options" role="group" :aria-label="$t('levelEditor.editOptions')">
            <button v-for="option in options" :key="option.id" type="button" :data-scene-edit-option="option.id" :aria-pressed="prompt === option.label" @click="choose(option)">{{ option.label }}</button>
          </div>
          <label class="scene-editor__label" :for="fieldId">{{ $t(popup.kind === 'background' ? 'levelEditor.editPromptBackground' : 'levelEditor.editPromptObject') }}</label>
          <textarea :id="fieldId" ref="field" v-model="prompt" class="scene-editor__field" rows="2" maxlength="400" @keydown.enter.exact.prevent="submit" />
          <button type="submit" class="bz-btn bz-btn--primary scene-editor__go" data-scene-edit-regenerate :disabled="!prompt.trim() || !modelReady" :title="modelReady ? '' : $t('levelEditor.editNeedsModel')">
            <span class="material-symbols-outlined" aria-hidden="true">auto_awesome</span>{{ $t('levelEditor.editRegenerate') }}
          </button>
          <p v-if="!modelReady" class="scene-editor__note">{{ $t('levelEditor.editNeedsModel') }}</p>
        </template>
        <button v-if="popup.surface" ref="paint" type="button" class="bz-btn bz-btn--ghost scene-editor__go" data-scene-edit-repaint :title="$t('levelEditor.editRepaintHint')" @click="repaint">
          <span class="material-symbols-outlined" aria-hidden="true">format_paint</span>{{ $t('levelEditor.editRepaint') }}
        </button>
        <p v-else-if="popup.kind === 'surface'" class="scene-editor__note">{{ $t('levelEditor.editNoPaint') }}</p>
        <p v-if="error" class="scene-editor__note is-error" role="alert">{{ error }}</p>
      </template>
    </form>
  </div>
</template>

<script setup>
// The viewer's edit mode: a toggle over the scene on show, and the small card that opens beside whatever is clicked.
// What a click selects, and what is offered for it, is decided in sceneEdits.js; what an edit does is the workspace's.
import { computed, markRaw, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import * as THREE from 'three';
import { useI18n } from '../../i18n/index.js';
import BonzaiPulse from '../BonzaiPulse.vue';
import { BACKGROUND_OPTIONS, editHits, objectOptions, resolveTarget } from './sceneEdits.js';

const props = defineProps({
  viewer: Object, active: Boolean, busy: Boolean, status: String, error: String, message: String, canUndo: Boolean,
  modelReady: { type: Boolean, default: true },
  /** Whether what surrounds the scene can be asked for: a level or a game has surroundings, a single object stands in a studio. */
  backgrounds: Boolean,
  /** Counts the times the scene was built again: what was selected in the old one is let go. */
  revision: Number,
  /** How many surfaces and pictures of the scene wait for a painting. Nothing is painted in edit mode until the person asks: the bar offers it. */
  waiting: { type: Number, default: 0 },
  /** The resolution they would be painted at, in pixels. */
  resolution: { type: Number, default: 0 },
});
const emit = defineEmits(['update:active', 'paint', 'repaint', 'regenerate', 'background', 'undo', 'cancel']);
const { t } = useI18n();

const host = ref(null), card = ref(null), field = ref(null), paint = ref(null), toggle = ref(null);
const popup = shallowRef(null), prompt = ref(''), place = ref({ left: '8px', top: '56px' });
const fieldId = `scene-edit-prompt-${Math.random().toString(36).slice(2, 8)}`;
const heading = computed(() => (popup.value?.kind === 'background' ? t('levelEditor.editBackground') : popup.value?.title || t(popup.value?.kind === 'surface' ? 'levelEditor.editKind_surface' : 'levelEditor.editUnnamed')));
const options = computed(() => {
  if (!popup.value || popup.value.kind === 'surface') return [];
  const ids = popup.value.kind === 'background' ? BACKGROUND_OPTIONS : objectOptions(popup.value.words ?? [popup.value.title]);
  return ids.map(id => ({ id, label: t(`levelEditor.${popup.value.kind === 'background' ? 'editBackground_' : 'editOption_'}${id}`) }));
});

let element = null, outline = null, pressed = null;
const root = () => props.viewer?.scene?.getObjectByName?.('GeneratedObject') ?? null;

function showOutline(box) {
  const viewer = props.viewer;
  if (!viewer?.scene) return;
  if (!outline) {
    outline = markRaw(new THREE.Box3Helper(new THREE.Box3(), 0x82aaff));
    outline.material.depthTest = false; outline.renderOrder = 1000; outline.userData.excludeFromBBox = true;
  }
  if (outline.parent !== viewer.scene) viewer.scene.add(outline);
  outline.visible = !!box && !box.isEmpty();
  if (outline.visible) outline.box.copy(box);
}

// The card opens beside the click and is kept whole inside the viewer, however narrow that is.
async function settle(x, y) {
  place.value = { left: `${Math.max(8, x + 14)}px`, top: `${Math.max(8, y + 14)}px` };
  await nextTick();
  const frame = host.value?.getBoundingClientRect(), size = card.value?.getBoundingClientRect();
  if (!frame || !size) return;
  const left = x + 14 + size.width > frame.width - 8 ? Math.max(8, Math.min(x - 14 - size.width, frame.width - size.width - 8)) : x + 14;
  const top = Math.max(8, Math.min(y + 14, frame.height - size.height - 8));
  place.value = { left: `${Math.max(8, left)}px`, top: `${top}px` };
}
// What the card says changes while it is open (a running edit, a reason it failed): it is kept whole as it grows.
async function keepInside() {
  await nextTick();
  const frame = host.value?.getBoundingClientRect(), size = card.value?.getBoundingClientRect();
  if (!frame || !size) return;
  const left = Math.max(8, Math.min(parseFloat(place.value.left) || 8, frame.width - size.width - 8)), top = Math.max(8, Math.min(parseFloat(place.value.top) || 8, frame.height - size.height - 8));
  place.value = { left: `${left}px`, top: `${top}px` };
}
async function open(target, x, y) {
  popup.value = markRaw(target); prompt.value = '';
  showOutline(target.box ?? (target.node ? new THREE.Box3().setFromObject(target.node) : null));
  await settle(x, y);
  (field.value ?? paint.value)?.focus?.({ preventScroll: true });
}
function close(refocus = false) {
  if (props.busy) return;
  popup.value = null; showOutline(null);
  if (refocus) toggle.value?.focus?.({ preventScroll: true });
}
function openBackground() {
  if (props.busy) return;
  const scene = root();
  open({ kind: 'background', title: scene ? resolveTarget(scene, null).title : '' }, 8, 44);
}

function pick(event) {
  const scene = root();
  if (!scene || !element) return;
  const rect = element.getBoundingClientRect(), frame = host.value.getBoundingClientRect(), ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1), props.viewer.camera);
  const target = resolveTarget(scene, editHits(scene, ray)[0] ?? null);
  // A single object has no surroundings to ask for: a click beside it lets go of what was selected.
  if (target.kind === 'background' && !props.backgrounds) { close(); return; }
  open(target, event.clientX - frame.left, event.clientY - frame.top);
}
const down = event => { pressed = { x: event.clientX, y: event.clientY, button: event.button }; };
const up = event => {
  const from = pressed; pressed = null;
  // A drag turns the view; only a click that stayed where it began selects.
  if (!from || from.button !== 0 || props.busy || Math.hypot(event.clientX - from.x, event.clientY - from.y) > 4) return;
  pick(event);
};
// A press anywhere else on the page lets go of the card.
const outside = event => {
  if (!popup.value || props.busy || event.target === element || card.value?.contains(event.target) || host.value?.querySelector('.scene-editor__bar')?.contains(event.target)) return;
  close();
};

let held = null;
// The view is turned by dragging while things are picked by clicking, and nothing in the scene runs on meanwhile:
// a game does not play itself under the pointer, and an object does not turn away from it.
function still() {
  const viewer = props.viewer;
  if (!viewer) return;
  viewer._isEditingLevel = true;
  if (viewer.controls) viewer.controls.autoRotate = false;
}
function attach() {
  const viewer = props.viewer;
  if (element) return;
  element = viewer?.renderer?.domElement ?? null;
  if (!element) return;
  element.addEventListener('pointerdown', down, true); element.addEventListener('pointerup', up);
  document.addEventListener('pointerdown', outside, true);
  held = { paused: viewer._isEditingLevel, spin: viewer.controls?.autoRotate };
  viewer.setNavigationMode?.('orbit');
  still();
}
function detach() {
  if (element) { element.removeEventListener('pointerdown', down, true); element.removeEventListener('pointerup', up); }
  document.removeEventListener('pointerdown', outside, true);
  element = null; popup.value = null;
  if (outline) { outline.removeFromParent(); outline.geometry.dispose(); outline.material.dispose(); outline = null; }
  if (held && props.viewer) { props.viewer._isEditingLevel = held.paused; if (props.viewer.controls) props.viewer.controls.autoRotate = held.spin; }
  held = null;
}

const choose = option => { prompt.value = option.label; field.value?.focus?.({ preventScroll: true }); };
function submit() {
  const asked = prompt.value.trim(), target = popup.value;
  if (!asked || !target || target.kind === 'surface' || props.busy || !props.modelReady) return;
  showOutline(null);
  emit(target.kind === 'background' ? 'background' : 'regenerate', { target, prompt: asked });
}
function repaint() {
  if (!popup.value?.surface || props.busy) return;
  showOutline(null);
  emit('repaint', { target: popup.value });
}

watch(() => props.active, on => { if (on) attach(); else detach(); }, { flush: 'post' });
onMounted(() => { if (props.active) attach(); });
watch(() => [props.busy, props.error, props.modelReady], keepInside, { flush: 'post' });
// An edit that ended well lets go of its card; one that failed keeps it, with the reason on it.
watch(() => props.busy, (now, before) => { if (before && !now && !props.error) { popup.value = null; showOutline(null); } });
// The scene was built again: the nodes that were selected are no longer the ones on show.
watch(() => props.revision, () => { if (!props.busy) { popup.value = null; } showOutline(null); if (props.active && element) still(); });
onBeforeUnmount(detach);
defineExpose({ open: (target, x = 8, y = 44) => open(target, x, y), close });
</script>

<style scoped>
.scene-editor { position: absolute; inset: 0; z-index: 6; pointer-events: none; color: var(--bz-fg); font-size: 13px; container-type: inline-size; }
.scene-editor * { box-sizing: border-box; }
.scene-editor__bar { position: absolute; top: 16px; left: 50%; transform: translateX(-50%); display: flex; gap: 4px; padding: 4px; max-width: calc(100% - 16px); border: 1px solid var(--bz-border); border-radius: 10px; background: var(--bz-panel); pointer-events: auto; }
.scene-editor__tool { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 6px 12px; border: 1px solid transparent; border-radius: 7px; background: transparent; color: var(--bz-fg); font: inherit; font-size: 13px; white-space: nowrap; cursor: pointer; }
.scene-editor__tool--icon { padding: 6px 8px; }
.scene-editor__tool:hover:not(:disabled) { background: var(--bz-accent-soft); }
.scene-editor__tool[aria-pressed="true"] { color: var(--bz-accent); background: var(--bz-accent-soft); border-color: var(--bz-accent); }
.scene-editor__tool:disabled { opacity: .5; cursor: default; }
.scene-editor .material-symbols-outlined { font-size: 18px; font-variation-settings: 'wght' 300; }
.scene-editor__hint { position: absolute; top: 66px; left: 50%; transform: translateX(-50%); max-width: calc(100% - 16px); margin: 0; padding: 6px 12px; border: 1px solid var(--bz-border); border-radius: 8px; background: var(--bz-panel); color: var(--bz-fg-mid); font-size: 12px; line-height: 1.4; text-align: center; }
.scene-editor__hint.is-error { color: var(--bz-danger); }
.scene-editor__hint--running { display: flex; align-items: center; gap: 10px; padding: 4px 4px 4px 12px; text-align: left; pointer-events: auto; }
.scene-editor__hint--running span { min-width: 0; overflow-wrap: anywhere; }
.scene-editor__hint--running .scene-editor__tool { flex: none; min-height: 28px; padding: 4px 10px; border-color: var(--bz-border); font-size: 12px; }
.scene-editor__popup { position: absolute; display: grid; gap: 10px; width: min(320px, calc(100% - 16px)); max-height: calc(100% - 16px); overflow: auto; padding: 14px; border: 1px solid var(--bz-border); border-radius: 12px; background: var(--bz-panel); box-shadow: 0 12px 32px rgb(0 0 0 / .28); pointer-events: auto; scrollbar-width: thin; }
.scene-editor__head { display: flex; align-items: start; justify-content: space-between; gap: 10px; }
.scene-editor__eyebrow { display: block; font-size: 10px; color: var(--bz-fg-mid); text-transform: uppercase; letter-spacing: .08em; }
.scene-editor__title { display: block; margin-top: 2px; font-family: var(--bz-font-metric); font-size: 18px; font-weight: 900; font-style: italic; line-height: 1.2; overflow-wrap: anywhere; }
.scene-editor__close { display: grid; place-items: center; flex: none; width: 28px; height: 28px; border: 0; border-radius: 6px; background: transparent; color: var(--bz-fg-mid); cursor: pointer; }
.scene-editor__close:hover:not(:disabled) { color: var(--bz-fg); background: var(--bz-accent-soft); }
.scene-editor__options { display: flex; flex-wrap: wrap; gap: 6px; }
.scene-editor__options button { padding: 5px 10px; border: 1px solid var(--bz-border); border-radius: 999px; background: var(--bz-bg); color: var(--bz-fg); font: inherit; font-size: 12px; line-height: 1.3; cursor: pointer; }
.scene-editor__options button:hover, .scene-editor__options [aria-pressed="true"] { border-color: var(--bz-accent); color: var(--bz-accent); background: var(--bz-accent-soft); }
.scene-editor__label { font-size: 12px; color: var(--bz-fg-mid); }
.scene-editor__field { width: 100%; min-height: 56px; padding: 9px 10px; border: 1px solid var(--bz-border); border-radius: 8px; background: var(--bz-bg); color: var(--bz-fg); font: inherit; font-size: 13px; line-height: 1.4; resize: vertical; }
.scene-editor__field:focus { outline: 0; border-color: var(--bz-accent); }
.scene-editor__go { width: 100%; min-height: 36px; justify-content: center; gap: 6px; }
.scene-editor__note { margin: 0; font-size: 12px; line-height: 1.45; color: var(--bz-fg-mid); }
.scene-editor__note.is-error { color: var(--bz-danger); }
.scene-editor__running { display: grid; gap: 10px; }
.scene-editor__running p { margin: 0; font-size: 12px; line-height: 1.45; color: var(--bz-fg-mid); overflow-wrap: anywhere; }
.scene-editor button:focus-visible, .scene-editor textarea:focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; }
/* A narrow viewer has its own controls across the top: the bar takes the row beneath them. */
@container (max-width: 960px) {
  .scene-editor__bar { top: 72px; left: 16px; transform: none; max-width: calc(100% - 32px); }
  .scene-editor__hint { top: 122px; left: 16px; transform: none; max-width: calc(100% - 32px); text-align: left; }
}
@container (max-width: 520px) {
  .scene-editor__tool { padding: 6px 9px; font-size: 12px; }
  .scene-editor__popup { padding: 12px; }
}
</style>
