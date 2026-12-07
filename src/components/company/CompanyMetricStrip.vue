<script setup>
import { operationText } from "../../i18n/operations.js";
import { computed } from "vue";
import { i18n } from "../../i18n/index.js";
const ui = (text) => operationText(text, i18n.state.locale);
const props = defineProps({
  items: { type: Array, default: () => [] },
  label: { type: String, default: "Overview" },
});
// A measure the records cannot give has no figure: it is not drawn as a zero.
const shown = computed(() => props.items.filter((item) => item.value != null && String(item.value).trim() !== "" && String(item.value).trim() !== "—"));
/** A figure with no digit other than zero ("0", "0,00 €", "€0.00") is a count of nothing. */
const none = (value) => /\d/.test(String(value)) && !/[1-9]/.test(String(value));
defineEmits(["select"]);
</script>
<template>
  <!-- Where the screen stands, read at a glance as in the brief: figures side by side under hairlines, no frame
       around them. A figure is shown only for what exists; a zero stays quiet. -->
  <div class="company-metrics" :aria-label="ui(label)" data-i18n-skip>
    <component
      v-for="item in shown"
      :key="item.id"
      :is="item.action ? 'button' : 'div'"
      :type="item.action ? 'button' : undefined"
      class="company-metric"
      :class="[
        none(item.value) ? 'is-none' : item.tone ? `is-${item.tone}` : '',
        { 'is-selected': item.selected },
      ]"
      :aria-pressed="
        item.action && typeof item.selected === 'boolean'
          ? item.selected
          : undefined
      "
      @click="item.action && $emit('select', item)"
    >
      <span class="company-metric__label">{{ ui(item.label) }}</span>
      <strong class="bz-metric">{{ item.value }}</strong>
      <span v-if="item.hint" class="company-metric__hint">{{
        ui(item.hint)
      }}</span>
    </component>
  </div>
</template>
<style scoped>
.company-metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(150px, 100%), 1fr));
  gap: var(--bz-space-5) 0;
  margin: 0 0 var(--bz-space-6);
}
.company-metric {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--bz-space-1);
  min-width: 0;
  margin: 0;
  padding: 0 var(--bz-space-5);
  border: 0;
  border-left: 1px solid var(--bz-border);
  border-radius: 0;
  background: transparent;
  color: var(--bz-fg);
  text-align: left;
  font: inherit;
}
.company-metric:first-child {
  padding-left: 0;
  border-left: 0;
}
.company-metric strong {
  order: -1;
  font-size: var(--bz-type-metric);
  line-height: var(--bz-leading-metric);
  font-variant-numeric: tabular-nums;
  color: var(--bz-fg);
  overflow-wrap: anywhere;
}
.company-metric.is-none strong {
  color: var(--bz-fg-low);
}
.company-metric.is-warning strong {
  color: var(--bz-warning);
}
.company-metric.is-danger strong {
  color: var(--bz-danger);
}
.company-metric.is-success strong {
  color: var(--bz-success);
}
.company-metric__label {
  font-size: var(--bz-type-label);
  line-height: var(--bz-leading-label);
  color: var(--bz-fg-mid);
  overflow-wrap: anywhere;
}
.company-metric__hint {
  font-size: var(--bz-type-meta);
  line-height: var(--bz-leading-meta);
  color: var(--bz-fg-low);
  overflow-wrap: anywhere;
}
button.company-metric {
  cursor: pointer;
}
button.company-metric:hover .company-metric__label {
  color: var(--bz-fg);
  text-decoration: underline;
  text-underline-offset: 3px;
}
.company-metric.is-selected .company-metric__label {
  color: var(--bz-fg);
  font-weight: var(--bz-weight-strong);
  text-decoration: underline;
  text-decoration-color: var(--bz-accent);
  text-decoration-thickness: 2px;
  text-underline-offset: 6px;
}
button.company-metric:focus-visible {
  outline: 2px solid var(--bz-accent);
  outline-offset: var(--bz-space-1);
}
@media (max-width: 600px) {
  .company-metrics {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .company-metric {
    padding: 0 var(--bz-space-3);
  }
  .company-metric:nth-child(odd) {
    padding-left: 0;
    border-left: 0;
  }
}
</style>
