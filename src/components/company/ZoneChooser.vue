<script setup>
/**
 * A time zone chosen as a place (review 74-B): "Martinique · heure de l’Atlantique", never typed or shown as the
 * identifier programs keep ("America/Martinique"), which reads as a path and is easy to get wrong. The value the
 * form keeps is still that identifier, so what reads it (contracts, duty, schedules) is unchanged.
 *
 * Every zone this device's Intl knows is offered, by place, with the zone's name in the reader's language
 * (`zoneName`). A value kept before, that the list does not hold (an older alias), is offered too, so opening a
 * record never changes it.
 */
import { computed } from "vue";
import { i18n } from "../../i18n/index.js";
import { deviceZone, validZone, zoneName } from "../../shared/proposalDay.js";

const props = defineProps({
  modelValue: { type: String, default: "" },
  required: { type: Boolean, default: false },
  tip: { type: String, default: "" },
});
const emit = defineEmits(["update:modelValue"]);

const ZONES = (() => {
  let all = [];
  try { all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : []; } catch { all = []; }
  // "Etc/GMT+4" names no place, and says the opposite of what it reads.
  return [...new Set(["UTC", ...all.filter((z) => !/^Etc\//.test(z))])];
})();
/** The place an identifier ends on, in words: "America/Port_of_Spain" is "Port of Spain". */
const placeOf = (zone) => (zone === "UTC" ? "UTC" : zone.slice(zone.lastIndexOf("/") + 1).replace(/_/g, " "));
const label = (zone, locale) => {
  // A fixed offset kept before ("Etc/GMT+4") names no place: it is said by its offset alone.
  if (/^Etc\//.test(zone)) return zoneName(zone, locale) || zone.slice(4);
  const place = placeOf(zone), name = zoneName(zone, locale);
  return !name || name === place ? place : `${place} · ${name}`;
};
const options = computed(() => {
  const locale = i18n.state.locale, kept = validZone(props.modelValue) || String(props.modelValue || "").trim();
  const zones = kept && !ZONES.includes(kept) ? [kept, ...ZONES] : ZONES;
  const here = deviceZone();
  const sorted = zones.map((value) => ({ value, label: label(value, locale) })).sort((a, b) => a.label.localeCompare(b.label, locale));
  // This device's place first: it is the one most teams choose.
  const first = sorted.find((o) => o.value === here);
  return first ? [first, ...sorted.filter((o) => o !== first)] : sorted;
});
const chosen = computed(() => validZone(props.modelValue) || String(props.modelValue || "").trim());
</script>

<template>
  <select
    v-tip="tip || i18n.t('companyScreen.zoneChooserTip')"
    class="zone-chooser"
    :value="chosen"
    :required="required"
    data-part="zone-chooser"
    @change="emit('update:modelValue', $event.target.value)"
  >
    <option v-if="!required || !chosen" value="">{{ i18n.t("companyScreen.zoneChooserNone") }}</option>
    <option v-for="o in options" :key="o.value" :value="o.value">{{ o.label }}</option>
  </select>
</template>
