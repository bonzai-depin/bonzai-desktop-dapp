<template>
  <!-- A model that does not fit this device is never offered for download: it is said, with the smaller version that fits. -->
  <section v-if="items.length" class="model-fit" :aria-busy="busy" :aria-label="$ui('Modèles trop grands pour cet appareil')">
    <p v-for="item in items" :key="item.key" class="model-fit__row">
      <span class="material-symbols-outlined" aria-hidden="true">memory</span>
      <span class="model-fit__text">{{ item.smaller
        ? $ui('Un modèle de l’équipe ne tient pas sur cet appareil. Sa version plus petite y tient : {size} à télécharger.', { size: gigabytes(item.smaller.filesizeBytes) })
        : $ui('Un modèle de l’équipe ne tient pas sur cet appareil, et aucune version plus petite n’y tient.') }}</span>
      <button v-if="item.smaller" v-tip="$ui('Les rôles qui utilisent ce modèle passent à sa version plus petite ; elle s’ajoute ensuite aux téléchargements requis.')" type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy" @click="$emit('use-smaller', item)">{{ $ui('Utiliser la version plus petite') }}</button>
    </p>
    <p v-if="market" class="model-fit__note">{{ $ui(NAMED_MODEL_LIMIT) }}</p>
    <p v-if="error" class="model-fit__error" role="alert">{{ error }}</p>
  </section>
</template>
<script setup>
import { marketConfigured, NAMED_MODEL_LIMIT } from '../../shared/jobMarket.js';
defineProps({ items: { type: Array, default: () => [] }, busy: Boolean, error: { type: String, default: '' } });
defineEmits(['use-smaller']);
// Where the market is configured, the owner is told a paid run on this model cannot be bought there.
const market = marketConfigured();
const gigabytes = (bytes) => (Number(bytes) > 0 ? `${(Number(bytes) / 1e9).toFixed(1)} GB` : '');
</script>
<style scoped>
.model-fit { display: grid; gap: var(--bz-space-2); padding: var(--bz-space-3) var(--bz-space-4); border-inline-start: 2px solid var(--bz-warning); color: var(--bz-fg); }
.model-fit__row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--bz-space-3); margin: 0; font-size: var(--bz-type-body); line-height: var(--bz-leading-body); }
.model-fit__row > .material-symbols-outlined { color: var(--bz-warning); }
.model-fit__text { flex: 1 1 18rem; min-width: 0; overflow-wrap: anywhere; }
.model-fit__note { margin: 0; color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); }
.model-fit__error { margin: 0; color: var(--bz-danger); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); }
</style>
