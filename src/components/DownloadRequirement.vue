<template>
  <!-- In a browser nothing is downloaded: the card asks for the OpenRouter account, a model, or the desktop app. -->
  <section v-if="isWeb" class="bz-download-requirement" :aria-label="webCard.title">
    <div class="bz-download-requirement__head">
      <span class="material-symbols-outlined bz-download-requirement__icon" aria-hidden="true">{{ webCard.icon }}</span>
      <div class="bz-download-requirement__heading">
        <p class="bz-download-requirement__title fira-sans-condensed-black-italic">{{ webCard.title }}</p>
      </div>
      <div class="bz-download-requirement__actions">
        <a v-if="webCard.href" class="bz-btn bz-btn--primary bz-btn--sm" :href="webCard.href" target="_blank" rel="noopener noreferrer">{{ webCard.action }}</a>
        <button v-else type="button" class="bz-btn bz-btn--primary bz-btn--sm" @click="openInference">{{ webCard.action }}</button>
      </div>
    </div>
    <p class="bz-download-requirement__notice">{{ webCard.body }}</p>
  </section>
  <section v-else class="bz-download-requirement" :class="{ 'is-error': !!error, 'is-blocked': noSpace && !error }" :aria-busy="active" :aria-label="heading">
    <div class="bz-download-requirement__head">
      <span class="material-symbols-outlined bz-download-requirement__icon" aria-hidden="true">{{ error ? 'error_outline' : noSpace ? 'hard_drive' : updateOnly ? 'update' : 'download' }}</span>
      <div class="bz-download-requirement__heading">
        <p class="bz-download-requirement__title fira-sans-condensed-black-italic">{{ heading }}</p>
        <p v-if="totalText && !active" class="bz-download-requirement__total bz-metric fira-sans-condensed-black-italic">{{ totalText }}</p>
      </div>
      <div class="bz-download-requirement__actions">
        <span v-if="active" class="bz-download-requirement__percent bz-metric fira-sans-condensed-black-italic" role="status">{{ percent }}%</span>
        <button v-if="active && cancellable" type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="cancelling" v-tip="t(cancelling ? 'genScreen.downloadCancelling' : 'genScreen.downloadCancelTip')" @click="$emit('cancel')">{{ $t('common.cancel') }}</button>
        <!-- Off but focusable: the keyboard reaches why, in the tooltip and the description. -->
        <button v-if="!active" type="button" class="bz-btn bz-btn--primary bz-btn--sm" :aria-disabled="blocked ? 'true' : null" v-tip="disabled ? disabledReason : noSpace ? spaceText : updateOnly ? t('rcDownloads.updateTip') : t('genScreen.downloadTip')" @click="blocked || $emit(updateOnly ? 'update' : 'download')">
          {{ updateOnly ? t('rcDownloads.update') : actionLabel || $t('common.download') }}
        </button>
      </div>
    </div>
    <ul v-if="entries.length && !(active && taskEntries.length)" class="bz-download-requirement__list">
      <li v-for="(entry, index) in entries" :key="rowKey(entry)">
        <span class="material-symbols-outlined bz-download-requirement__crate" aria-hidden="true">inventory_2</span>
        <span class="bz-download-requirement__name">{{ rowLabel(entry) }}</span>
        <span class="bz-metric bz-download-requirement__meta">{{ entry.bytes ? figures.rows[index] : t('rcDownloads.sizeUnknown') }}</span>
        <span v-if="entry.damaged" class="bz-download-requirement__status bz-download-requirement__damaged"><span class="material-symbols-outlined" aria-hidden="true">error</span>{{ t('rcDownloads.damaged') }}</span>
      </li>
    </ul>
    <!-- The optional update: the owner's copy works as it is, so it is never in the total, the space check or the way. -->
    <div v-if="updateCount > 0 && !updateOnly && !active" class="bz-download-requirement__update">
      <span class="material-symbols-outlined bz-download-requirement__crate" aria-hidden="true">update</span>
      <span class="bz-download-requirement__name">{{ updateBytes > 0 ? t('rcDownloads.updateRow', { size: downloadSize(updateBytes, number) }) : t('rcDownloads.updateAvailable') }}</span>
      <button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :aria-disabled="disabled ? 'true' : null" v-tip="disabled ? disabledReason : t('rcDownloads.updateTip')" @click="disabled || $emit('update')">{{ t('rcDownloads.update') }}</button>
    </div>
    <p v-if="noSpace" class="bz-download-requirement__space" role="status">{{ spaceText }}</p>
    <!-- Why nothing was fetched when nothing failed (an update waits for a running download): read as neutral. -->
    <p v-if="notice && !error && !active" class="bz-download-requirement__notice" role="status">{{ notice }}</p>
    <progress v-if="active" class="bz-download-requirement__progress" :value="percent" max="100" :aria-label="heading" />
    <p v-if="active && currentText" class="bz-download-requirement__current">{{ currentText }}</p>
    <ul v-if="active && tasks.length" class="bz-download-requirement__list bz-download-requirement__tasks">
      <li v-for="(task, index) in taskEntries" :key="task.name || index">
        <span class="material-symbols-outlined bz-download-requirement__crate" aria-hidden="true">inventory_2</span>
        <span class="bz-download-requirement__name">{{ rowLabel(task) }}</span>
        <span v-if="task.status !== 'downloading'" class="bz-download-requirement__meta bz-download-requirement__status" data-i18n-skip>{{ taskStatusLabels[task.status] }}</span>
        <span class="bz-download-requirement__percent bz-metric fira-sans-condensed-black-italic">{{ task.progress }}%</span>
      </li>
    </ul>
    <p v-if="error" class="bz-download-requirement__error" role="alert" :tabindex="error !== displayError ? 0 : null" v-tip="error !== displayError ? error : ''">{{ displayError }}</p>
  </section>
</template>

<script setup>
import { computed } from 'vue';
import { useI18n } from '../i18n/index.js';
import { downloadCard, downloadItems, downloadTasks, downloadPercent, downloadSize } from '../utils/downloadPresentation.js';
import { isWeb, REMOTE_KINDS, DESKTOP_DOWNLOAD_URL } from '../services/host.js';
import { remoteInference } from '../stores/remoteInference.js';

const props = defineProps({
  items: { type: Array, default: () => [] },
  category: { type: String, default: 'resources' },
  active: Boolean,
  cancellable: Boolean,
  cancelling: Boolean,
  progress: { type: Number, default: 0 },
  tasks: { type: Array, default: () => [] },
  disabled: Boolean,
  // Why the download cannot start now, shown in the button's tooltip.
  disabledReason: { type: String, default: '' },
  // The raw error stays out of the card: it is read in the tooltip of the short message.
  error: { type: String, default: '' },
  notice: { type: String, default: '' },
  title: { type: String, default: '' },
  actionLabel: { type: String, default: '' },
  // What is still to download, from the plan's pinned sizes; a lower bound when needKnown is false.
  needBytes: { type: Number, default: 0 },
  needKnown: { type: Boolean, default: true },
  // Free space on the model disk: a download that cannot fit says so instead of starting.
  freeBytes: { type: Number, default: null },
  // The part being fetched now, named beneath the one figure for the whole download: { name, category, part }.
  current: { type: Object, default: null },
  // The optional update the plan offers (downloadNeed's updateCount and updateBytes): files the owner holds from
  // another revision. Usable as they are, so never needed: one row of its own, with its own Update action.
  updateCount: { type: Number, default: 0 },
  updateBytes: { type: Number, default: 0 },
});
defineEmits(['download', 'cancel', 'update']);
const { t, number } = useI18n();
// What the card says in a browser: sign in, choose a model for this kind of work, or get the desktop app.
const webCard = computed(() => {
  // A 3D scene is written by the language model.
  const kind = props.category === '3d' ? 'language' : props.category;
  const what = t(`web.kinds.${REMOTE_KINDS.includes(kind) ? kind : 'resources'}`);
  if (!REMOTE_KINDS.includes(kind)) return { icon: 'computer', title: t('web.desktopTitle'), body: t('web.desktopBody', { what }), action: t('web.getDesktop'), href: DESKTOP_DOWNLOAD_URL };
  if (!(remoteInference.signedIn ?? remoteInference.connected)) return { icon: 'login', title: t('web.signInTitle'), body: t('web.signInBody'), action: t('web.signIn') };
  return { icon: 'tune', title: t('web.chooseTitle'), body: t('web.chooseBody', { what }), action: t('web.choose') };
});
const openInference = () => window.dispatchEvent(new CustomEvent('bonzai:open-network'));
// Nothing to download, only the update to offer: the card is about the update, and its one action is Update.
const updateOnly = computed(() => !props.active && props.updateCount > 0 && !props.items.length && !(props.needBytes > 0));
const heading = computed(() => props.title || t(props.active ? 'create.downloading' : updateOnly.value ? 'rcDownloads.updateAvailable' : 'create.downloadRequired'));
// A row its caller left unsized takes what the published total says is left of it.
// Every figure on the card is read once, here, at one precision: the total's (see downloadCard).
// The free space too: a need that does not fit takes the decimals that tell them apart, on every figure of the card.
// An update alone is such a card, without rows: its heading and its space line quote one figure.
const card = computed(() => downloadCard(updateOnly.value ? [] : props.items, { category: props.category, needBytes: updateOnly.value ? props.updateBytes : props.needBytes,
  needKnown: updateOnly.value || props.needKnown, number, freeBytes: props.active ? null : props.freeBytes }));
const entries = computed(() => card.value.entries);
const taskEntries = computed(() => downloadTasks(props.tasks, props.items, props.category));
const taskStatusLabels = computed(() => ({ downloading: t('rcDownloads.downloading'), completed: t('rcDownloads.completed'), failed: t('rcDownloads.failed') }));
// A row names its part, never a file or repository: those are model identifiers.
const partLabel = row => row.label || (row.part === 'model' ? t(`rcDownloads.models.${row.category}`) : t(`rcDownloads.parts.${row.part}`));
const rowLabel = row => row.count > 1 ? t('rcDownloads.partFiles', { name: partLabel(row), count: number(row.count) }) : partLabel(row);
const rowKey = row => row.label || `${row.part}:${row.category}`;
const displayError = computed(() => props.error === t('rcDownloads.authRequired') ? props.error : t('rcDownloads.downloadFailed'));
const percent = computed(() => downloadPercent(props.progress));
// The total is the sum of the rows, in the same format, so the card never disagrees with itself. A row without a
// pinned size makes it a lower bound; a card without rows (a refusal carries only totals) shows the plan's.
const totalBytes = computed(() => card.value.totalBytes);
const totalKnown = computed(() => card.value.totalKnown);
// The rows are read to the total's last decimal and add up to it exactly; a total above the rows' sum (a lower bound
// whose missing row the plan could not size) is read on its own, at the card's precision.
const figures = computed(() => card.value);
const needSize = computed(() => card.value.total);
const totalText = computed(() => needSize.value && (totalKnown.value ? needSize.value : t('rcDownloads.totalAtLeast', { size: needSize.value })));
// The figure the free space is held against, and whether it is a lower bound: the total's own when it is the larger.
const spaceBytes = computed(() => card.value.spaceBytes);
const spaceKnown = computed(() => spaceBytes.value === totalBytes.value ? totalKnown.value : props.needKnown);
const noSpace = computed(() => !props.active && Number.isFinite(props.freeBytes) && spaceBytes.value > props.freeBytes);
const blocked = computed(() => props.disabled || noSpace.value);
// The same figure noSpace compared, beside the free space, told apart from it. A lower bound reads as one, as the
// total above it does: "At least 30 GB" and "Needs at least 30 GB".
// Nothing free is said in words, never as "0 kB is free".
const spaceText = computed(() => {
  // The card's own figures, its total quoted when it is what the space is held against.
  const sizes = card.value.space;
  if (sizes?.justUnder) return t('rcDownloads.noSpaceJustUnder');
  if (sizes) return t(spaceKnown.value ? 'rcDownloads.noSpace' : 'rcDownloads.noSpaceAtLeast', sizes);
  // The figure the check compared: the total when it is the larger, else what the plan says is needed.
  const size = spaceBytes.value === totalBytes.value ? needSize.value : downloadSize(spaceBytes.value, number, card.value.precision);
  return t(spaceKnown.value ? 'rcDownloads.noSpaceNone' : 'rcDownloads.noSpaceNoneAtLeast', { size });
});
const currentText = computed(() => {
  const row = props.current && downloadItems([props.current], props.category)[0];
  return row ? t('rcDownloads.currentPart', { part: rowLabel({ ...row, count: 1 }) }) : '';
});
</script>

<style scoped>
.bz-download-requirement {
  --download-accent: var(--bz-accent);
  --download-icon: calc(var(--bz-space-6) + var(--bz-space-3));
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  container-type: inline-size;
  margin-block: var(--bz-space-6);
  padding: var(--bz-space-4);
  border: 1px solid color-mix(in srgb, var(--download-accent) 65%, var(--bz-border-strong));
  border-inline-start: var(--bz-space-1) solid var(--download-accent);
  border-radius: var(--bz-radius-md);
  background: color-mix(in srgb, var(--download-accent) 12%, var(--bz-panel));
  color: var(--bz-fg);
  font-family: var(--bz-font-body);
  font-size: var(--bz-size-body);
  line-height: var(--bz-leading-lead);
}
/* The margin parts the card from what is beside it, not from the edge of the panel that holds it. */
.bz-download-requirement:first-child { margin-block-start: 0; }
.bz-download-requirement:last-child { margin-block-end: 0; }
.bz-download-requirement.is-error { --download-accent: var(--bz-danger); }
.bz-download-requirement.is-blocked { --download-accent: var(--bz-warning); }
.bz-download-requirement__head { display: grid; grid-template-columns: var(--download-icon) minmax(0, 1fr) auto; align-items: center; gap: var(--bz-space-3); }
.bz-download-requirement__actions { display: flex; align-items: center; justify-content: flex-end; gap: var(--bz-space-3); }
.bz-download-requirement__actions button { flex-shrink: 0; }
.bz-download-requirement__icon {
  display: grid;
  place-items: center;
  width: var(--download-icon);
  height: var(--download-icon);
  border-radius: var(--bz-radius-sm);
  background: color-mix(in srgb, var(--download-accent) 18%, var(--bz-panel));
  color: var(--download-accent);
  font-size: var(--bz-type-20);
}
.is-error .bz-download-requirement__icon { color: var(--bz-danger); }
.bz-download-requirement__heading { min-width: 0; display: grid; gap: var(--bz-space-1); }
.bz-download-requirement__title { margin: 0; min-width: 0; font-size: var(--bz-type-18); line-height: var(--bz-leading-item-title); color: var(--bz-fg); }
/* The headline figure: what the download takes. Row sizes stay smaller beside their names. */
.bz-download-requirement__total { margin: 0; font-size: var(--bz-type-metric); line-height: var(--bz-leading-metric); color: var(--bz-fg); }
/* Sentences under the head start at the name column. */
.bz-download-requirement__space,
.bz-download-requirement__notice,
.bz-download-requirement__error { margin: var(--bz-space-4) 0 0; padding-inline-start: calc(var(--download-icon) + var(--bz-space-3)); max-width: var(--bz-measure); font-size: var(--bz-size-meta); line-height: var(--bz-leading-meta); }
.bz-download-requirement__space, .bz-download-requirement__notice { color: var(--bz-fg); }
.bz-download-requirement__error { color: color-mix(in srgb, var(--bz-danger) 70%, var(--bz-fg)); overflow-wrap: anywhere; }
.bz-download-requirement__list { list-style: none; margin: var(--bz-space-4) 0 0; padding: 0; display: grid; gap: var(--bz-space-2); font-size: var(--bz-size-meta); line-height: var(--bz-leading-meta); }
.bz-download-requirement__list li { display: grid; grid-template-columns: var(--download-icon) minmax(0, 1fr) auto; column-gap: var(--bz-space-3); row-gap: var(--bz-space-1); align-items: start; min-width: 0; padding-block: var(--bz-space-1); }
.bz-download-requirement__name { min-width: 0; overflow-wrap: anywhere; }
.bz-download-requirement__percent { font-size: var(--bz-type-16); }
.bz-download-requirement__crate { font-size: var(--bz-type-16); color: var(--bz-fg-mid); justify-self: center; }
.bz-download-requirement__meta { color: var(--bz-fg-mid); text-align: end; }
.bz-download-requirement__list .bz-download-requirement__meta,
.bz-download-requirement__list .bz-download-requirement__percent { grid-column: 3; grid-row: 1; }
.bz-download-requirement__list .bz-download-requirement__status { grid-column: 2; grid-row: 2; text-align: start; }
/* A damaged file is downloaded again: said in the text colour, readable on every theme; its icon carries the hue. */
.bz-download-requirement__damaged { display: inline-flex; align-items: center; gap: var(--bz-space-1); color: var(--bz-fg); }
.bz-download-requirement__damaged .material-symbols-outlined { font-size: var(--bz-type-16); color: var(--bz-danger); }
.bz-download-requirement__update { display: grid; grid-template-columns: var(--download-icon) minmax(0, 1fr) auto; column-gap: var(--bz-space-3); align-items: center; margin-top: var(--bz-space-4); padding-top: var(--bz-space-3); border-top: 1px solid var(--bz-border); font-size: var(--bz-size-meta); line-height: var(--bz-leading-meta); }
.bz-download-requirement__tasks { max-height: calc(var(--bz-space-8) * 3 - var(--bz-space-3)); overflow: auto; }
.bz-download-requirement__progress { display: block; width: 100%; height: calc(var(--bz-space-1) * 1.5); margin-top: var(--bz-space-4); border: 0; accent-color: var(--download-accent); border-radius: var(--bz-radius-pill); overflow: hidden; }
.bz-download-requirement__current { margin: var(--bz-space-3) 0 0; max-width: var(--bz-measure); font-size: var(--bz-size-meta); line-height: var(--bz-leading-meta); color: var(--bz-fg-mid); }
.bz-download-requirement__progress::-webkit-progress-bar { background: var(--bz-raised); }
.bz-download-requirement__progress::-webkit-progress-value { background: var(--download-accent); }
@container (max-width: 440px) {
  .bz-download-requirement__head { grid-template-columns: var(--download-icon) minmax(0, 1fr); }
  .bz-download-requirement__actions { grid-column: 2; justify-content: flex-start; flex-wrap: wrap; }
}
</style>
