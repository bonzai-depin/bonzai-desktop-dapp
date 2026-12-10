<script setup>
import { computed } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationText } from "../../i18n/operations.js";
import DownloadRequirement from "../DownloadRequirement.vue";
import { publishedNeed } from "../../utils/downloadPresentation.js";

/**
 * Where the model's reading of the owner's sentence stands, said in one line under the field, with
 * the one way forward each state has (see `useSentenceReader`): cancel while it reads, try again when
 * it failed, load or download the text model when none is loaded. A reading made off this device
 * says where it was made and that the sentence was sent there.
 *
 * `waiting` says what the team does with the words while no model is loaded; `again` offers to read
 * the shown sentence again.
 */
const props = defineProps({
  reader: { type: Object, required: true },
  waiting: { type: String, required: true },
  again: { type: Boolean, default: false },
});
const emit = defineEmits(["retry"]);
const ui = (source, params) => operationText(source, i18n.state.locale, params);
const state = computed(() => props.reader.state.value);
const files = computed(() => props.reader.models);
async function loadModel() {
  if (await props.reader.load()) emit("retry");
}
</script>

<template>
  <p v-if="state === 'reading' || state === 'slow'" class="brief-sub brief-reading" role="status">
    {{ state === "slow" ? ui("La lecture prend plus de temps que d’habitude : le modèle de texte sert peut-être une autre tâche.") : ui("Lecture…") }}
    <button type="button" class="brief-link" @click="reader.cancel()">{{ ui("Annuler") }}</button>
  </p>
  <p v-else-if="state === 'failed'" class="brief-sub brief-failed" role="alert">
    {{ ui("La lecture n’a pas abouti ; rien n’a été retenu de cette phrase.") }}
    <button type="button" class="brief-link" @click="emit('retry')">{{ ui("Réessayer") }}</button>
  </p>
  <template v-else-if="state === 'none'">
    <p class="brief-sub brief-nomodel" data-tour="brief-nomodel">
      {{ waiting }}
      <button v-if="files.present.value.length" type="button" class="brief-link" :disabled="reader.loading.value" @click="loadModel">{{ reader.loading.value ? ui("Chargement du modèle de texte…") : ui("Charger le modèle de texte") }}</button>
      <button v-else-if="again" type="button" class="brief-link" @click="emit('retry')">{{ ui("Relire") }}</button>
    </p>
    <p v-if="reader.loadError.value" class="brief-sub" role="alert">{{ ui("Le modèle de texte n’a pas pu être chargé.") }}</p>
    <DownloadRequirement
      v-if="!files.present.value.length && files.missing.value.length"
      category="language"
      :items="files.missing.value.map((m) => ({ name: m.filename }))"
      :active="files.active.value"
      cancellable
      :cancelling="files.cancelling.value"
      :tasks="files.missing.value.map((m) => ({ filename: m.filename, status: files.downloading[m.key] != null ? 'downloading' : 'pending', progress: files.downloading[m.key] || 0 }))"
      :progress="files.progress.value"
      :need-bytes="publishedNeed(files.missing.value).needBytes"
      :need-known="publishedNeed(files.missing.value).needKnown"
      :error="files.error.value"
      @download="files.download"
      @cancel="files.cancel"
    />
  </template>
  <p v-else-if="reader.where.value" class="brief-sub brief-where">{{ ui("Lu par {provider} : votre phrase y a été envoyée.", { provider: reader.where.value.provider }) }}</p>
</template>
