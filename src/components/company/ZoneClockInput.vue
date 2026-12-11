<template>
  {{ named }}<input type="datetime-local" v-bind="{ ...$attrs, ...scoped }" :aria-label="named" :value="modelValue" @input="typed($event.target.value)" />
  <span v-if="sentence" class="zone-clock__moved" role="status"><span class="material-symbols-outlined" aria-hidden="true">schedule</span><span>{{ sentence }}</span></span>
</template>

<script setup>
// Review 48. A date and time typed for a record is read on the record's clock (its contract's zone, else its
// company's, as main sends it), never the device's: the field shows that clock, names the zone after its label when
// the device reads another, and gives back what is typed on it. A time that clock skips, the night it goes forward,
// is set to the hour kept as soon as it is typed, and the line under the field says so, as the brief's slot field
// does (review 37): the owner never finds another hour kept than the one they read.
// Used inside the form's own <label>, which lays the three out; the field is named by its label and zone alone,
// whatever the line under it says.
import { computed, getCurrentInstance, ref, watch } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationText } from "../../i18n/operations.js";
import { clockWords, skippedClock, slotZone, zoneSuffix } from "../../shared/proposalDay.js";

defineOptions({ inheritAttrs: false });
// The input looks like the other inputs of the form it sits in. A view's scoped rules reach a child's root only, and
// this field has three nodes, so the input takes the view's scope itself.
const scope = getCurrentInstance()?.vnode.scopeId, scoped = scope ? { [scope]: "" } : {};
// `visit`: the field sets a visit's slot, and the line says so, in the brief's own words; any other time is "the time".
const props = defineProps({ modelValue: { type: String, default: "" }, label: { type: String, default: "" }, timeZone: { type: String, default: "" }, visit: Boolean });
const emit = defineEmits(["update:modelValue"]);
const named = computed(() => `${props.label}${zoneSuffix(props.timeZone, i18n.state.locale)}`);
const moved = ref(null);
function typed(value) {
  moved.value = skippedClock(value, slotZone(props.timeZone));
  emit("update:modelValue", moved.value ? moved.value.kept : value);
}
// A value set from outside (another record opened, the form cleared) is not what was typed: the line goes.
watch(() => props.modelValue, (value) => { if (moved.value && value !== moved.value.kept) moved.value = null; });
const sentence = computed(() => {
  const m = moved.value, locale = i18n.state.locale;
  if (!m) return "";
  const params = { time: clockWords(m.asked, locale), day: clockWords(m.asked, locale, { weekday: "long", day: "numeric", month: "long" }), kept: clockWords(m.kept, locale) };
  return props.visit ? operationText("{time} n’existe pas le {day} ; créneau réglé sur {kept}.", locale, params) : operationText("{time} n’existe pas le {day} ; heure réglée sur {kept}.", locale, params);
});
</script>

<style>
.zone-clock__moved { display: flex; gap: var(--bz-space-2); align-items: flex-start; color: var(--bz-warning); font-size: var(--bz-type-body); font-weight: var(--bz-weight-regular); letter-spacing: normal; text-transform: none; overflow-wrap: anywhere; }
.zone-clock__moved .material-symbols-outlined { font-size: var(--bz-type-18); flex: none; }
</style>
