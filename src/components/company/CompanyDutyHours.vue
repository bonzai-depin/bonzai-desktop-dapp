<script setup>
import { computed, nextTick, reactive, ref, watch } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationError } from "../../i18n/operations.js";
import { vTip } from "../../services/company/guide/tooltip.js";
import * as gmaoApi from "../../services/company/gmao.js";
import { clockWords, shortTime, slotWords, typedInstant, zoneNote, zoneSuffix } from "../../shared/proposalDay.js";

/**
 * The hours the team works and who is on call outside them, as the owner enters them. A contract deadline counts
 * every hour; each one is read against these (shared/dutyHours.js), in the brief and on the intervention. Every time
 * here is on the team's clock, whatever clock this device reads, and every entry is made under the owner's name.
 */
const props = defineProps({
  companyId: { type: String, required: true },
  duty: { type: Object, default: null },
  onCall: { type: Array, default: () => [] },
  sites: { type: Array, default: () => [] },
  now: { type: Number, default: () => Date.now() },
});
const emit = defineEmits(["changed"]);
const t = (key, params) => i18n.t(`companyScreen.${key}`, params);
const DAY = 86400000;
const root = ref(null), open = ref(false), busy = ref(false), error = ref(""), by = ref("");
const zone = computed(() => props.duty?.zone || "");
// The team's clock as its owner reads it, a place's time in the app's language, named only when the device reads another.
const place = computed(() => zoneNote(zone.value, i18n.state.locale)), beside = computed(() => zoneSuffix(zone.value, i18n.state.locale));
const hours = computed(() => props.duty?.hours || null);
const form = reactive({ days: [1, 2, 3, 4, 5], opens: "", closes: "", allDay: false, closed: [], closedDay: "" });
const shift = reactive({ personName: "", startsAt: "", endsAt: "" });
watch(hours, (h) => {
  if (!h) return;
  const allDay = h.opens === "00:00" && h.closes === "24:00";
  Object.assign(form, { days: [...h.days], opens: allDay ? "" : h.opens, closes: allDay ? "" : h.closes, allDay, closed: [...(h.closed || [])], closedDay: "" });
}, { immediate: true });
watch(() => props.companyId, () => { open.value = false; error.value = ""; Object.assign(shift, { personName: "", startsAt: "", endsAt: "" }); });

// 1 January 2024 is a Monday: the week's names in the reader's language, 1 Monday … 7 Sunday.
const dayName = (n, weekday = "long") => new Intl.DateTimeFormat(i18n.state.locale, { weekday, timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, n)));
const dayText = (day) => new Intl.DateTimeFormat(i18n.state.locale, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
const clock = (hhmm) => clockWords(`2024-01-01T${hhmm}`, i18n.state.locale) || hhmm;
const at = (ms) => slotWords(ms, i18n.state.locale, zone.value, { weekday: "short", day: "numeric", month: "short", ...shortTime(i18n.state.locale) }) ?? "";
const week = (days) => {
  const run = days.length >= 3 && days.every((d, i) => i === 0 || d === days[i - 1] + 1);
  return run ? `${dayName(days[0], "short")}–${dayName(days[days.length - 1], "short")}` : days.map((d) => dayName(d, "short")).join(", ");
};
const hoursText = computed(() => (!hours.value ? t("dutyNoHours") : `${week(hours.value.days)} · ${hours.value.opens === "00:00" && hours.value.closes === "24:00" ? t("dutyAlways") : `${clock(hours.value.opens)}–${hours.value.closes === "24:00" ? "24:00" : clock(hours.value.closes)}`}`));
const live = (s) => s.status !== "cancelled";
const onNow = computed(() => props.onCall.filter((s) => live(s) && s.startsAt <= props.now && props.now < s.endsAt).sort((a, b) => b.endsAt - a.endsAt)[0] || null);
const onCallText = computed(() => (onNow.value ? t("dutyOnCallNow", { name: onNow.value.personName, until: at(onNow.value.endsAt) }) : t("dutyNoOneNow")));
// The periods that still decide a reading: the ones running or to come, and the last two weeks'.
const periods = computed(() => props.onCall.filter((s) => live(s) && s.endsAt > props.now - 14 * DAY).sort((a, b) => a.startsAt - b.startsAt));
const siteName = (id) => props.sites.find((s) => s.id === id)?.name || "";

const hoursBlocked = computed(() => (!form.days.length || (!form.allDay && (!form.opens || !form.closes || form.closes <= form.opens)) ? t("dutyHoursNeeded") : !by.value.trim() ? t("approvalNameFirst") : ""));
const starts = computed(() => typedInstant(shift.startsAt, zone.value)), ends = computed(() => typedInstant(shift.endsAt, zone.value));
const shiftBlocked = computed(() => (!shift.personName.trim() || !starts.value || !ends.value || ends.value <= starts.value ? t("dutyPeriodNeeded") : !by.value.trim() ? t("approvalNameFirst") : ""));
const nameBlocked = computed(() => (by.value.trim() ? "" : t("approvalNameFirst")));

async function run(work) {
  if (busy.value) return false;
  busy.value = true; error.value = "";
  try { await work(); emit("changed"); return true; }
  catch (e) { error.value = operationError(e, i18n.state.locale); return false; }
  finally { busy.value = false; }
}
function addClosed() {
  if (form.closedDay && !form.closed.includes(form.closedDay)) form.closed = [...form.closed, form.closedDay].sort();
  form.closedDay = "";
}
const removeClosed = (day) => { form.closed = form.closed.filter((d) => d !== day); };
const saveHours = () => !hoursBlocked.value && run(() => gmaoApi.duty(props.companyId, "saveHours", {
  days: [...form.days].sort((a, b) => a - b), opens: form.allDay ? "00:00" : form.opens, closes: form.allDay ? "24:00" : form.closes, closed: [...form.closed], setBy: by.value.trim(),
}));
const addOnCall = async () => {
  if (shiftBlocked.value) return;
  if (await run(() => gmaoApi.saveOnCallShift(props.companyId, { personName: shift.personName.trim(), startsAt: starts.value, endsAt: ends.value, enteredBy: by.value.trim() })))
    Object.assign(shift, { personName: "", startsAt: "", endsAt: "" });
};
const withdraw = (s) => !nameBlocked.value && run(() => gmaoApi.saveOnCallShift(props.companyId, { ...s, status: "cancelled", enteredBy: by.value.trim() }));

/** Opens the panel and brings it into view: where a line of the brief about deadlines leads. */
async function show() {
  open.value = true;
  await nextTick();
  root.value?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  root.value?.querySelector("button")?.focus?.({ preventScroll: true });
}
defineExpose({ show });
</script>

<template>
  <section ref="root" class="duty" :aria-label="t('dutyTitle')">
    <header class="duty-head">
      <div>
        <h3 v-tip="t('dutyTip')" tabindex="0">{{ t("dutyTitle") }}</h3>
        <p class="duty-sub" data-duty="summary"><span>{{ hoursText }}</span><span>{{ onCallText }}</span></p>
      </div>
      <div class="duty-actions">
        <button v-tip="t('dutyManageTip')" type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :aria-expanded="open" @click="open = !open">
          <span class="material-symbols-outlined" aria-hidden="true">schedule</span>{{ open ? t("dutyClose") : t("dutyManage") }}
        </button>
      </div>
    </header>

    <div v-if="open" class="duty-body">
      <p v-if="place" class="duty-note" data-duty="clock">{{ t("dutyClock", { zone: place }) }}</p>
      <label class="duty-name"><span>{{ t("ownerName") }}</span><input v-model="by" type="text" maxlength="120" autocomplete="off" /></label>

      <form class="duty-form" data-duty="hours" @submit.prevent="saveHours">
        <h4 class="duty-wide">{{ t("dutyHoursTitle") }}</h4>
        <fieldset class="duty-days duty-wide">
          <legend>{{ t("dutyDays") }}</legend>
          <label v-for="n in 7" :key="n" class="duty-day"><input v-model="form.days" type="checkbox" :value="n" /><span>{{ dayName(n) }}</span></label>
        </fieldset>
        <label class="duty-check duty-wide"><input v-model="form.allDay" type="checkbox" /><span>{{ t("dutyAllDay") }}</span></label>
        <template v-if="!form.allDay">
          <label><span>{{ t("dutyOpens") }}{{ beside }}</span><input v-model="form.opens" type="time" /></label>
          <label><span>{{ t("dutyCloses") }}{{ beside }}</span><input v-model="form.closes" type="time" /></label>
        </template>
        <div class="duty-closed-add duty-wide">
          <label><span>{{ t("dutyClosedDay") }}</span><input v-model="form.closedDay" type="date" /></label>
          <button v-tip="t('dutyAddClosedTip')" type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="!form.closedDay" @click="addClosed">{{ t("dutyAddClosed") }}</button>
        </div>
        <ul v-if="form.closed.length" class="duty-closed duty-wide">
          <li v-for="day in form.closed" :key="day">
            <span>{{ dayText(day) }}</span>
            <button v-tip="t('dutyRemoveClosed', { day: dayText(day) })" type="button" class="duty-x" :aria-label="t('dutyRemoveClosed', { day: dayText(day) })" @click="removeClosed(day)"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>
          </li>
        </ul>
        <p v-if="hours" class="duty-note duty-wide" data-duty="hours-by">{{ t("dutyHoursBy", { name: hours.setBy, date: at(hours.setAt) }) }}</p>
        <div class="duty-submit duty-wide">
          <button v-tip="hoursBlocked || t('dutySaveHoursTip')" type="submit" class="bz-btn bz-btn--primary bz-btn--sm" :class="{ 'bz-btn--running': busy }" :disabled="busy" :aria-disabled="!!hoursBlocked">{{ t("dutySaveHours") }}</button>
        </div>
      </form>

      <form class="duty-form" data-duty="on-call" @submit.prevent="addOnCall">
        <div class="duty-wide">
          <h4>{{ t("dutyOnCallTitle") }}</h4>
          <p class="duty-note">{{ t("dutyOnCallSub") }}</p>
        </div>
        <label><span>{{ t("dutyPerson") }}</span><input v-model="shift.personName" type="text" maxlength="120" autocomplete="off" /></label>
        <label><span>{{ t("dutyFrom") }}{{ beside }}</span><input v-model="shift.startsAt" type="datetime-local" /></label>
        <label><span>{{ t("dutyTo") }}{{ beside }}</span><input v-model="shift.endsAt" type="datetime-local" /></label>
        <div class="duty-submit duty-wide">
          <button v-tip="shiftBlocked || t('dutyAddOnCallTip')" type="submit" class="bz-btn bz-btn--primary bz-btn--sm" :class="{ 'bz-btn--running': busy }" :disabled="busy" :aria-disabled="!!shiftBlocked">{{ t("dutyAddOnCall") }}</button>
        </div>
      </form>
      <p v-if="error" class="duty-error" role="alert">{{ error }}</p>

      <ul v-if="periods.length" class="duty-list" data-duty="periods">
        <li v-for="s in periods" :key="s.id">
          <div>
            <strong>{{ s.personName }}</strong>
            <small>{{ at(s.startsAt) }} → {{ at(s.endsAt) }}</small>
            <small v-if="s.siteId && siteName(s.siteId)">{{ t("dutySiteOnly", { site: siteName(s.siteId) }) }}</small>
          </div>
          <div class="duty-actions"><button v-tip="nameBlocked || t('dutyWithdrawTip')" type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy" :aria-disabled="!!nameBlocked" @click="withdraw(s)">{{ t("dutyWithdraw") }}</button></div>
        </li>
      </ul>
      <p v-else class="duty-note" data-duty="no-periods">{{ t("dutyNoPeriods") }}</p>
    </div>
  </section>
</template>

<style scoped>
.duty { display: grid; gap: var(--bz-space-3); min-width: 0; padding: var(--bz-space-4) 0; border-top: 1px solid var(--bz-border); }
.duty-head { display: flex; gap: var(--bz-space-3) var(--bz-space-4); flex-wrap: wrap; align-items: center; justify-content: space-between; min-width: 0; }
.duty-head > div:first-child { min-width: 0; flex: 1 1 260px; }
.duty-head h3 { margin: 0; font: var(--bz-weight-strong) var(--bz-type-item-title)/var(--bz-leading-item-title) var(--bz-font-body); width: fit-content; }
.duty-sub { display: flex; flex-wrap: wrap; gap: var(--bz-space-1) var(--bz-space-4); margin: var(--bz-space-1) 0 0; color: var(--bz-fg-mid); font-size: var(--bz-type-body); overflow-wrap: anywhere; }
.duty-actions { display: flex; gap: var(--bz-space-2) var(--bz-space-3); flex-wrap: wrap; align-items: center; }
.duty-actions .bz-btn, .duty-submit .bz-btn, .duty-closed-add .bz-btn { width: auto; flex: none; display: inline-flex; align-items: center; gap: var(--bz-space-2); }
.duty-actions .material-symbols-outlined { font-size: var(--bz-type-18); }
.duty-body { display: grid; gap: var(--bz-space-6); padding-top: var(--bz-space-4); border-top: 1px solid var(--bz-border); min-width: 0; }
.duty-form { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--bz-space-3) var(--bz-space-4); min-width: 0; }
.duty-form h4 { margin: 0; font: var(--bz-weight-strong) var(--bz-type-body)/var(--bz-leading-item-title) var(--bz-font-body); color: var(--bz-fg); }
.duty-form label, .duty-name { display: grid; gap: var(--bz-space-1); min-width: 0; font-size: var(--bz-type-body); color: var(--bz-fg-mid); align-content: start; }
.duty-form label > span, .duty-name > span, .duty-days legend { font-weight: var(--bz-weight-strong); color: var(--bz-fg); font-size: var(--bz-type-body); }
.duty-name { max-width: 320px; }
.duty :is(input[type="text"], input[type="date"], input[type="time"], input[type="datetime-local"]) { font: inherit; font-size: var(--bz-type-body); color: var(--bz-fg); background: var(--bz-bg); border: 1px solid var(--bz-border); border-radius: var(--bz-r-sm); padding: var(--bz-space-2) var(--bz-space-3); min-width: 0; width: 100%; box-sizing: border-box; }
.duty :is(input, button):focus-visible, .duty h3:focus-visible { outline: 2px solid var(--bz-border-brand); outline-offset: 2px; }
.duty-days { display: flex; flex-wrap: wrap; gap: var(--bz-space-2) var(--bz-space-4); margin: 0; padding: 0; border: 0; min-width: 0; }
.duty-days legend { padding: 0; margin-bottom: var(--bz-space-2); }
.duty-form .duty-day, .duty-form .duty-check { display: inline-flex; grid-template-columns: none; gap: var(--bz-space-2); align-items: center; color: var(--bz-fg); }
.duty-form .duty-day > span, .duty-form .duty-check > span { font-weight: var(--bz-weight-regular); }
.duty-day input, .duty-check input { width: var(--bz-space-4); height: var(--bz-space-4); margin: 0; flex: none; accent-color: var(--bz-accent); }
.duty-closed-add { display: flex; flex-wrap: wrap; gap: var(--bz-space-3); align-items: end; }
.duty-closed-add label { flex: 0 1 320px; }
.duty-closed { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--bz-space-2); }
.duty-closed li { display: inline-flex; align-items: center; gap: var(--bz-space-1); padding: var(--bz-space-1) var(--bz-space-1) var(--bz-space-1) var(--bz-space-3); border: 1px solid var(--bz-border); border-radius: var(--bz-r-sm); font-size: var(--bz-type-body); color: var(--bz-fg); }
.duty-x { font-family: var(--bz-font-ui); display: inline-flex; align-items: center; justify-content: center; padding: var(--bz-space-1); border: 0; border-radius: var(--bz-r-sm); background: transparent; color: var(--bz-fg-mid); cursor: pointer; }
.duty-x:hover { color: var(--bz-fg); }
.duty-x .material-symbols-outlined { font-size: var(--bz-type-18); }
.duty-wide { grid-column: 1 / -1; }
.duty-submit { display: flex; justify-content: flex-end; }
.duty .bz-btn[aria-disabled="true"] { opacity: 0.55; cursor: not-allowed; }
.duty-error { margin: 0; color: var(--bz-fg); font-size: var(--bz-type-body); border-left: 2px solid var(--bz-accent); padding-left: var(--bz-space-2); overflow-wrap: anywhere; }
.duty-note { margin: 0; color: var(--bz-fg-mid); font-size: var(--bz-type-body); overflow-wrap: anywhere; }
.duty-list { list-style: none; margin: 0; padding: 0; display: grid; border-top: 1px solid var(--bz-border); }
.duty-list li { display: flex; gap: var(--bz-space-3) var(--bz-space-4); flex-wrap: wrap; align-items: center; justify-content: space-between; padding: var(--bz-space-3) 0; border-bottom: 1px solid var(--bz-border); min-width: 0; }
.duty-list li > div:first-child { display: grid; gap: var(--bz-space-1); min-width: 0; flex: 1 1 260px; }
.duty-list strong { overflow-wrap: anywhere; }
.duty-list small { font-size: var(--bz-type-body); color: var(--bz-fg-mid); overflow-wrap: anywhere; }
@media (max-width: 720px) {
  .duty-form { grid-template-columns: minmax(0, 1fr); }
  .duty-actions .bz-btn, .duty-submit .bz-btn { flex: 1 1 100%; justify-content: center; }
}
</style>
