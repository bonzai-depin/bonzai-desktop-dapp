<template>
  <div class="generation-drafts">
    <span v-if="message" class="generation-drafts__message" role="status">{{ t(message) }}</span>
    <button type="button" class="bz-iconbtn" :disabled="disabled" :aria-label="t('genScreen.draftsOpen')" v-tip="t(disabled ? 'genScreen.draftsLocked' : 'genScreen.draftsOpenTip')" @click="open"><span class="material-symbols-outlined" aria-hidden="true">folder_open</span></button>
    <button type="button" class="bz-btn bz-btn--ghost" :disabled="saving" v-tip="t(saving ? 'genScreen.draftSaving' : 'genScreen.draftSaveTip')" @click="save"><span class="material-symbols-outlined" aria-hidden="true">save</span>{{ t(saving ? 'genScreen.savingShort' : 'genScreen.saveDraft') }}</button>
    <Teleport to="body"><dialog ref="dialog" class="generation-drafts__dialog" @click="closeOutside">
      <header><h2 class="bz-display">{{ t('genScreen.savedDrafts') }}</h2><button type="button" class="bz-iconbtn" :aria-label="t('genScreen.close')" v-tip="t('genScreen.close')" @click="dialog.close()"><span class="material-symbols-outlined" aria-hidden="true">close</span></button></header>
      <p v-if="!drafts.length">{{ t('genScreen.noDrafts') }}</p>
      <div v-for="draft in drafts" :key="draft.id" class="generation-drafts__row">
        <button type="button" class="generation-drafts__restore" @click="resume(draft)"><strong>{{ draft.title }}</strong><small>{{ date(draft.savedAt) }}</small></button>
        <button type="button" class="bz-iconbtn" :aria-label="t('genScreen.draftDelete')" v-tip="t('genScreen.draftDeleteTip')" @click="remove(draft.id)"><span class="material-symbols-outlined" aria-hidden="true">delete</span></button>
      </div>
    </dialog></Teleport>
  </div>
</template>
<script setup>
import { ref } from 'vue';
import { useI18n } from '../../i18n/index.js';
import { saveGenerationDraft, listGenerationDrafts, deleteGenerationDraft } from '../../services/generationDrafts.js';
const { t, date } = useI18n();
const props=defineProps({kind:{type:String,required:true},controller:{type:Object,required:true},disabled:Boolean});
// The status line holds a catalog key, so it follows a change of language.
const dialog=ref(null),drafts=ref([]),saving=ref(false),message=ref('');
async function save(){saving.value=true;try{await saveGenerationDraft(props.kind,props.controller.capture());message.value='genScreen.draftSaved';}catch{message.value='genScreen.draftSaveFailed';}finally{saving.value=false;}}
async function open(){try{drafts.value=await listGenerationDrafts(props.kind);dialog.value.showModal();}catch{message.value='genScreen.draftsOpenFailed';}}
async function resume(draft){try{await props.controller.restore(draft.state);dialog.value.close();message.value='genScreen.draftRestored';}catch{message.value='genScreen.draftRestoreFailed';}}
async function remove(id){try{await deleteGenerationDraft(id);drafts.value=await listGenerationDrafts(props.kind);}catch{message.value='genScreen.draftDeleteFailed';}}
function closeOutside(event){if(event.target===dialog.value){const r=dialog.value.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.value.close();}}
</script>
<style scoped>
.generation-drafts{pointer-events:auto;display:flex;align-items:center;gap:var(--bz-space-2);flex-wrap:wrap}
.generation-drafts__message{font-size:var(--bz-type-meta);color:var(--bz-muted);max-width:calc(var(--bz-measure) / 3)}
.generation-drafts__dialog{box-sizing:border-box;font-family:var(--bz-font-body);width:min(calc(var(--bz-measure) * 0.8),calc(100vw - 2 * var(--bz-space-4)));max-height:75vh;padding:var(--bz-space-5);border:1px solid var(--bz-border);border-radius:var(--bz-r-lg);background:var(--bz-surface);color:var(--bz-fg)}
.generation-drafts__dialog::backdrop{background:var(--bz-overlay)}
header{display:flex;align-items:center;justify-content:space-between;gap:var(--bz-space-4);margin-bottom:var(--bz-space-3)}
h2{margin:0;font-weight:900;font-style:italic;font-family:var(--bz-font-metric);font-size:var(--bz-size-h2)}
.generation-drafts__row{display:flex;gap:var(--bz-space-3);align-items:center;border-top:1px solid var(--bz-border);padding:var(--bz-space-3) 0}
.generation-drafts__restore{flex:1;min-width:0;font:inherit;text-align:left;background:none;border:0;padding:var(--bz-space-2);border-radius:var(--bz-r-sm);color:inherit;cursor:pointer;display:grid;gap:var(--bz-space-1)}
.generation-drafts__restore:hover{background:var(--bz-raised)}
.generation-drafts__restore strong{overflow-wrap:anywhere}.generation-drafts__restore small{color:var(--bz-muted)}
</style>
