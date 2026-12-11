<script setup>
import { ref, computed, watch } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationText } from "../../i18n/operations.js";
import ApprovalCard from "./ApprovalCard.vue";
import { weekCard } from "../../services/company/approvalCard.js";
import { dateIn, shortTime, slotZone, zoneNote } from "../../shared/proposalDay.js";

/**
 * The coming week as the main process laid it out by fixed rules. The owner keeps it, moves a visit
 * to another day or technician, takes one out, or declines the week. Times are set by the same
 * rules when the week is accepted: a visit moved here shows no time until then. Accepting or declining is done on the
 * approval card: `blocked` says why it waits (the owner's name), `error` what a refused decision said.
 *
 * Every hour and day is read on the clock main laid the week out on and sends with it (`timeZone`: the sites'), never
 * on the device's. Read on that one, a week of Fort-de-France visits opened in Paris showed 13:00 for 08:00 on site,
 * and Friday evening's visit under no day at all. A week is on one zone: it is named once, above the days, when the
 * device reads another, and each hour stands alone (review 66).
 */
const props = defineProps({ proposal: { type: Object, required: true }, busy: { type: Boolean, default: false }, problems: { type: Array, default: () => [] },
  blocked: { type: String, default: "" }, error: { type: String, default: "" } });
const emit = defineEmits(["accept", "decline", "open-order"]);
const ui = (source, params) => operationText(source, i18n.state.locale, params);
const picks = ref({});
const reset = () => { picks.value = Object.fromEntries(props.proposal.placed.map((p) => [p.orderId, { day: p.day, technician: p.technician, kept: true }])); };
// A new week closes the refusal step: a confirm only ever refuses the week the owner was shown when they opened it.
watch(() => props.proposal, () => { reset(); }, { immediate: true });
const dayName = (day) => { const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString(i18n.state.locale, { weekday: "long", day: "numeric", month: "long" }); };
const zone = computed(() => slotZone(props.proposal.timeZone));
const time = (ms) => new Date(ms).toLocaleTimeString(i18n.state.locale, { ...shortTime(i18n.state.locale), timeZone: zone.value });
const hoursOn = computed(() => { const named = zoneNote(zone.value, i18n.state.locale); return named ? i18n.t("companyScreen.hoursOn", { zone: named }) : ""; });
const moved = (p) => picks.value[p.orderId]?.day !== p.day || picks.value[p.orderId]?.technician !== p.technician;
const days = computed(() =>
  props.proposal.week.days.map((day) => ({
    day,
    // One list per day in time order: what is already planned is fixed, a visit the owner moved comes last until its time is set.
    rows: [
      ...props.proposal.planned.filter((v) => dateIn(v.at, zone.value) === day).map((v) => ({ ...v, fixed: true })),
      ...props.proposal.placed.filter((p) => picks.value[p.orderId]?.kept && picks.value[p.orderId].day === day),
    ].sort((a, b) => (!a.fixed && moved(a)) - (!b.fixed && moved(b)) || a.at - b.at),
  })),
);
const removed = computed(() => props.proposal.placed.filter((p) => !picks.value[p.orderId]?.kept));
const kept = computed(() => props.proposal.placed.filter((p) => picks.value[p.orderId]?.kept));
const changed = computed(() => props.proposal.placed.some((p) => !picks.value[p.orderId]?.kept || moved(p)));
const reason = (code) => ({ same_site: ui("même site ce jour-là"), near: ui("proche d’une visite ce jour-là"), priority: ui("prioritaire"), deadline: ui("délai contractuel dans la semaine"), overdue: ui("visite en retard"), due: ui("échéance dans la semaine"), late: ui("après son délai") })[code];
const problem = (code) => ({ away: ui("Ce technicien est absent à ce moment-là."), no_capacity: ui("Cette journée est pleine pour ce technicien."), too_long: ui("Cette intervention dépasse une journée de travail."), not_plannable: ui("Cette intervention n’est plus à planifier."), unknown_technician: ui("Ce technicien n’est pas connu de l’équipe."), not_a_working_day: ui("Ce jour n’est pas un jour ouvré de la semaine."), duplicate: ui("Cette intervention figure deux fois.") })[code] || code;
const awayOn = (day) => (props.proposal.away || []).filter((x) => x.day === day).map((x) => (x.part === "day" ? x.technician : `${x.technician} (${x.part === "morning" ? ui("le matin") : ui("l’après-midi")})`));
const problemOf = (id) => props.problems.find((p) => p.orderId === id);
const accept = () => emit("accept", kept.value.map((p) => ({ orderId: p.orderId, day: picks.value[p.orderId].day, technician: picks.value[p.orderId].technician })));
</script>

<template>
  <div class="week">
    <p class="week-sub">{{ ui("Du lundi au vendredi, de 8 h à 17 h, pause de 12 h à 13 h, trajet estimé entre deux sites. Les règles sont fixes ; les absences et jours non travaillés enregistrés sont laissés libres.") }}</p>
    <p v-if="proposal.travel?.unlocated" class="week-sub">{{ ui("{count} site(s) de cette semaine sans code postal ni position : 30 minutes de trajet sont comptées pour eux. Renseignez-les dans la fiche du site.", { count: proposal.travel.unlocated }) }}</p>
    <p v-if="hoursOn" class="week-sub" data-hours-zone="week">{{ hoursOn }}</p>
    <section v-for="d in days" :key="d.day" class="week-day">
      <h5>{{ dayName(d.day) }}</h5>
      <p v-if="awayOn(d.day).length" class="week-sub">{{ ui("Absent(s) : {names}", { names: awayOn(d.day).join(", ") }) }}</p>
      <p v-if="!d.rows.length" class="week-sub">{{ ui("Rien de prévu.") }}</p>
      <ul>
        <template v-for="p in d.rows" :key="p.orderId">
        <li v-if="p.fixed" class="week-row is-fixed">
          <span class="week-time">{{ time(p.at) }}</span>
          <button class="week-label" @click="emit('open-order', p.orderId)"><strong>{{ p.label }}</strong><small>{{ p.site }}<template v-if="p.technician"> · {{ p.technician }}</template> · {{ ui("déjà planifiée") }}</small></button>
        </li>
        <li v-else class="week-row" :class="{ 'is-problem': problemOf(p.orderId) }">
          <span class="week-time">{{ moved(p) ? "—" : time(p.at) }}</span>
          <button class="week-label" @click="emit('open-order', p.orderId)">
            <strong>{{ p.label }}</strong>
            <small>{{ p.site }} · {{ p.nature === "preventive" ? ui("préventif") : ui("correctif") }} · {{ ui("{minutes} min", { minutes: p.durationMinutes }) }}<template v-for="r in p.reasons" :key="r"> · {{ reason(r) }}</template></small>
            <small v-if="moved(p)">{{ ui("Heure fixée à l’acceptation.") }}</small>
            <small v-if="problemOf(p.orderId)" class="week-problem" role="alert">{{ problem(problemOf(p.orderId).code) }}</small>
          </button>
          <div class="week-controls">
            <label><span class="sr-only">{{ ui("Jour") }}</span><select v-model="picks[p.orderId].day" :disabled="busy"><option v-for="day in proposal.week.days" :key="day" :value="day">{{ dayName(day) }}</option></select></label>
            <label v-if="proposal.technicians.length"><span class="sr-only">{{ ui("Technicien") }}</span><select v-model="picks[p.orderId].technician" :disabled="busy"><option v-for="t in proposal.technicians" :key="t" :value="t">{{ t }}</option></select></label>
            <button class="bz-btn bz-btn--ghost" :disabled="busy" @click="picks[p.orderId].kept = false">{{ ui("Retirer") }}</button>
          </div>
        </li>
        </template>
      </ul>
    </section>
    <section v-if="removed.length || proposal.left.length" class="week-day">
      <h5>{{ ui("Hors de cette semaine") }}</h5>
      <ul>
        <li v-for="p in removed" :key="p.orderId" class="week-row is-fixed">
          <span class="week-time">—</span>
          <button class="week-label" @click="emit('open-order', p.orderId)"><strong>{{ p.label }}</strong><small>{{ p.site }} · {{ ui("retirée par vous") }}</small></button>
          <div class="week-controls"><button class="bz-btn bz-btn--ghost" :disabled="busy" @click="picks[p.orderId].kept = true">{{ ui("Remettre") }}</button></div>
        </li>
        <li v-for="p in proposal.left" :key="p.orderId" class="week-row is-fixed">
          <span class="week-time">—</span>
          <button class="week-label" @click="emit('open-order', p.orderId)"><strong>{{ p.label }}</strong><small>{{ p.site }} · {{ p.code === "too_long" ? ui("dépasse une journée de travail") : p.code === "technician_away" ? ui("son technicien est absent toute la semaine") : ui("aucune place cette semaine") }}</small></button>
        </li>
      </ul>
    </section>
    <div v-if="changed" class="week-actions">
      <button v-tip="ui('Remet chaque intervention au jour et au technicien proposés.')" class="bz-btn bz-btn--ghost" :disabled="busy" @click="reset">{{ ui("Revenir à la proposition") }}</button>
    </div>
    <!-- The week is decided on the approval card (review 25): what accepting books and that nothing is sent, Allow once,
         or Deny with the owner's reason, which main keeps. The view puts the owner's name in its slot. -->
    <!-- Keyed by the week: a reason typed for one week can never refuse the next one the main process lays out. -->
    <ApprovalCard :key="proposal.week.key || proposal.week.days.join()" :card="weekCard({ day: dayName(proposal.week.days[0]), count: kept.length }, { locale: i18n.state.locale })" :busy="busy" :blocked="blocked" :error="error"
      @allow="accept" @deny="(reason) => emit('decline', reason)">
      <slot />
    </ApprovalCard>
  </div>
</template>

<style scoped>
.week { display: grid; gap: 12px; min-width: 0; }
.week-sub { margin: 0; color: var(--bz-fg-mid); font-size: 14px; overflow-wrap: anywhere; }
.week-day { display: grid; gap: 4px; min-width: 0; }
.week-day h5 { margin: 0; font-size: 14px; font-weight: 600; color: var(--bz-fg); }
.week-day h5::first-letter { text-transform: uppercase; }
.week-day ul { list-style: none; margin: 0; padding: 0; display: grid; max-height: none; overflow: visible; }
.week-row { display: grid; grid-template-columns: 56px minmax(0, 1fr) auto; gap: 8px 12px; align-items: start; padding: 8px 0; border-top: 1px solid var(--bz-border); }
.week-row.is-fixed { color: var(--bz-fg-mid); }
.week-row.is-problem { border-left: 3px solid var(--bz-accent); padding-left: 8px; }
.week-time { font-variant-numeric: tabular-nums; font-size: 14px; color: var(--bz-fg-mid); padding-top: 2px; }
.week-label { display: grid; gap: 2px; min-width: 0; padding: 0; background: none; border: 0; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.week-label strong { font-weight: 600; overflow-wrap: anywhere; }
.week-label small { color: var(--bz-fg-mid); font-size: 13px; overflow-wrap: anywhere; }
.week-label .week-problem { color: var(--bz-fg); }
.week-label:focus-visible { outline: 2px solid var(--bz-border-brand); outline-offset: 2px; }
.week-controls { display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end; align-items: center; }
.week-controls select { font: inherit; font-size: 14px; color: var(--bz-fg); background: var(--bz-bg); border: 1px solid var(--bz-border); border-radius: 8px; padding: 4px 12px; min-height: 36px; max-width: 220px; box-sizing: border-box; }
.week-controls .bz-btn, .week-actions .bz-btn { width: auto; flex: none; }
.week-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
@media (max-width: 640px) {
  .week-row { grid-template-columns: 48px minmax(0, 1fr); }
  .week-controls { grid-column: 1 / -1; justify-content: flex-start; }
  .week-controls select { max-width: none; flex: 1 1 140px; }
  .week-actions .bz-btn { flex: 1 1 100%; }
}
</style>
