<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationText, operationError } from "../../i18n/operations.js";
import * as gmaoApi from "../../services/company/gmao.js";

/**
 * When each technician is away: dated absences and regular days off. The proposed week and the
 * slots proposed to clients leave those times free. The reason is the owner's own note; it stays
 * on this device.
 */
const props = defineProps({ companyId: { type: String, required: true } });
const ui = (source, params) => operationText(source, i18n.state.locale, params);
const open = ref(false), busy = ref(false), error = ref("");
const absences = ref([]), names = ref([]);
const blank = (by = "") => ({ technician: "", kind: "dates", fromDay: "", toDay: "", weekday: 1, part: "day", note: "", createdBy: by });
const form = ref(blank());
const ready = computed(() => !!form.value.technician.trim() && !!form.value.createdBy.trim() && (form.value.kind === "weekly" || !!form.value.fromDay));
const weekdayName = (n) => new Date(2024, 0, n).toLocaleDateString(i18n.state.locale, { weekday: "long" }); // 1 January 2024 is a Monday
const dayText = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString(i18n.state.locale, { dateStyle: "medium" }); };
const partText = (p) => (p === "morning" ? ui("le matin") : p === "afternoon" ? ui("l’après-midi") : ui("toute la journée"));
const when = (a) => (a.kind === "weekly" ? ui("Chaque {weekday}", { weekday: weekdayName(a.weekday) }) : a.fromDay === a.toDay ? dayText(a.fromDay) : ui("Du {from} au {to}", { from: dayText(a.fromDay), to: dayText(a.toDay) }));
const loaded = (r) => { absences.value = r?.absences || []; names.value = r?.technicians || []; };
async function run(work) {
  if (busy.value) return;
  busy.value = true; error.value = "";
  try { loaded(await work()); }
  catch (e) { error.value = operationError(e, i18n.state.locale); }
  finally { busy.value = false; }
}
const load = () => run(() => gmaoApi.availability(props.companyId, "list"));
watch(() => props.companyId, () => { absences.value = []; form.value = blank(); load(); }, { immediate: true });
let off = null;
onMounted(() => { off = window.electronAPI?.db?.gmao?.onChanged?.((e) => (!e?.companyId || e.companyId === props.companyId) && !busy.value && load()); });
onBeforeUnmount(() => off?.());
const add = () => ready.value && run(async () => { const f = form.value, out = await gmaoApi.availability(props.companyId, "save", { ...f, toDay: f.toDay || f.fromDay }); form.value = blank(f.createdBy); return out; });
const remove = (a) => run(() => gmaoApi.availability(props.companyId, "remove", { id: a.id, removedBy: form.value.createdBy.trim() }));
</script>

<template>
  <section class="avail" :aria-label="ui('Disponibilité des techniciens')">
    <header class="avail-head">
      <div>
        <h3>{{ ui("Disponibilité des techniciens") }}</h3>
        <p class="avail-sub">{{ ui("Absences et jours non travaillés. La semaine proposée et les créneaux proposés aux clients laissent ces moments libres.") }}</p>
      </div>
      <div class="avail-actions">
        <span v-if="absences.length" class="avail-count">{{ ui("{count} entrée(s)", { count: absences.length }) }}</span>
        <button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :aria-expanded="open" @click="open = !open">
          <span class="material-symbols-outlined" aria-hidden="true">event_busy</span>{{ open ? ui("Fermer") : ui("Gérer les absences") }}
        </button>
      </div>
    </header>

    <div v-if="open" class="avail-body">
      <form class="avail-form" @submit.prevent="add">
        <label><span>{{ ui("Technicien") }}</span>
          <input v-model="form.technician" type="text" maxlength="120" list="avail-names" required />
          <datalist id="avail-names"><option v-for="n in names" :key="n" :value="n" /></datalist>
        </label>
        <label><span>{{ ui("Type") }}</span>
          <select v-model="form.kind"><option value="dates">{{ ui("Absence datée") }}</option><option value="weekly">{{ ui("Jour non travaillé chaque semaine") }}</option></select>
        </label>
        <label><span>{{ ui("Moment") }}</span>
          <select v-model="form.part"><option value="day">{{ ui("toute la journée") }}</option><option value="morning">{{ ui("le matin") }}</option><option value="afternoon">{{ ui("l’après-midi") }}</option></select>
        </label>
        <template v-if="form.kind === 'dates'">
          <label><span>{{ ui("Premier jour") }}</span><input v-model="form.fromDay" type="date" required /></label>
          <label><span>{{ ui("Dernier jour") }}</span><input v-model="form.toDay" type="date" :min="form.fromDay" /></label>
        </template>
        <label v-else><span>{{ ui("Jour") }}</span>
          <select v-model.number="form.weekday"><option v-for="n in 5" :key="n" :value="n">{{ weekdayName(n) }}</option></select>
        </label>
        <label><span>{{ ui("Note (reste sur cet appareil)") }}</span><input v-model="form.note" type="text" maxlength="200" /></label>
        <label><span>{{ ui("Votre nom") }}</span><input v-model="form.createdBy" type="text" maxlength="120" required /></label>
        <p v-if="error" class="avail-error avail-wide" role="alert">{{ error }}</p>
        <div class="avail-submit avail-wide"><button type="submit" class="bz-btn bz-btn--primary bz-btn--sm" :class="{ 'bz-btn--running': busy }" :disabled="busy || !ready">{{ ui("Enregistrer") }}</button></div>
      </form>

      <ul v-if="absences.length" class="avail-links">
        <li v-for="a in absences" :key="a.id">
          <div>
            <strong>{{ a.technician }}</strong>
            <small>{{ when(a) }} · {{ partText(a.part) }}</small>
            <small v-if="a.note">{{ a.note }}</small>
          </div>
          <div class="avail-actions"><button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy" @click="remove(a)">{{ ui("Retirer") }}</button></div>
        </li>
      </ul>
      <p v-else class="avail-note">{{ ui("Aucune absence enregistrée : chacun est considéré disponible du lundi au vendredi.") }}</p>
    </div>
  </section>
</template>

<style scoped>
.avail { display: grid; gap: var(--bz-space-3); min-width: 0; padding: var(--bz-space-4) 0; border-top: 1px solid var(--bz-border); }
.avail-head { display: flex; gap: var(--bz-space-3) var(--bz-space-4); flex-wrap: wrap; align-items: center; justify-content: space-between; min-width: 0; }
.avail-head > div:first-child { min-width: 0; flex: 1 1 260px; }
.avail-head h3 { margin: 0; font: var(--bz-weight-strong) var(--bz-type-item-title)/var(--bz-leading-item-title) var(--bz-font-body); }
.avail-sub { margin: var(--bz-space-1) 0 0; color: var(--bz-fg-mid); font-size: var(--bz-type-body); overflow-wrap: anywhere; }
.avail-actions { display: flex; gap: var(--bz-space-2) var(--bz-space-3); flex-wrap: wrap; align-items: center; }
.avail-actions .bz-btn, .avail-submit .bz-btn { width: auto; flex: none; display: inline-flex; align-items: center; gap: var(--bz-space-2); }
.avail-actions .material-symbols-outlined { font-size: var(--bz-type-18); }
.avail-count { font-size: var(--bz-type-body); color: var(--bz-fg-mid); }
.avail-body { display: grid; gap: var(--bz-space-4); padding-top: var(--bz-space-3); border-top: 1px solid var(--bz-border); min-width: 0; }
.avail-form { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--bz-space-3) var(--bz-space-4); min-width: 0; }
.avail-form label { display: grid; gap: var(--bz-space-1); min-width: 0; font-size: var(--bz-type-body); color: var(--bz-fg-mid); align-content: start; }
.avail-form label > span { font-weight: var(--bz-weight-strong); color: var(--bz-fg); }
.avail-form small, .avail-links small, .avail-form input[type="text"], .avail-form input[type="date"], .avail-form select { font: inherit; font-size: var(--bz-type-body); color: var(--bz-fg); background: var(--bz-bg); border: 1px solid var(--bz-border); border-radius: var(--bz-r-sm); padding: var(--bz-space-2) var(--bz-space-3); height: calc(var(--bz-space-6) + var(--bz-space-2)); width: 100%; min-width: 0; max-width: 100%; box-sizing: border-box; margin: 0; }
.avail-form :is(input, select):focus-visible { outline: 2px solid var(--bz-border-brand); outline-offset: 2px; }
.avail-form .avail-check { display: flex; gap: var(--bz-space-3); align-items: flex-start; }
.avail-check input { width: 18px; height: 18px; margin-top: 2px; flex: 0 0 auto; }
.avail-form .avail-check > span { font-weight: var(--bz-weight-regular); overflow-wrap: anywhere; }
.avail-wide { grid-column: 1 / -1; }
.avail-submit { display: flex; justify-content: flex-end; }
.avail-error { margin: 0; color: var(--bz-fg); font-size: var(--bz-type-body); border-left: 2px solid var(--bz-accent); padding-left: var(--bz-space-2); overflow-wrap: anywhere; }
.avail-note { margin: 0; color: var(--bz-fg-mid); font-size: var(--bz-type-body); }
.avail-links { list-style: none; margin: 0; padding: 0; display: grid; border-top: 1px solid var(--bz-border); }
.avail-links li { display: flex; gap: var(--bz-space-3) var(--bz-space-4); flex-wrap: wrap; align-items: center; justify-content: space-between; padding: var(--bz-space-3) 0; border-bottom: 1px solid var(--bz-border); min-width: 0; }
.avail-links li > div:first-child { display: grid; gap: 2px; min-width: 0; flex: 1 1 260px; }
.avail-links strong { overflow-wrap: anywhere; }
.avail-links li.off strong { color: var(--bz-fg-mid); }
.avail-links small.avail-refused { color: var(--bz-fg); border-left: 2px solid var(--bz-accent); padding-left: var(--bz-space-2); }
@media (max-width: 720px) {
  .avail-form { grid-template-columns: minmax(0, 1fr); }
  .avail-actions .bz-btn, .avail-submit .bz-btn { flex: 1 1 100%; justify-content: center; }
}
</style>
