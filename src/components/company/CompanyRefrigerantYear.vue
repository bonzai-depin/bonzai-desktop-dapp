<script setup>
import { ref, computed, watch, nextTick } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationError } from "../../i18n/operations.js";
import * as gmaoApi from "../../services/company/gmao.js";
import { yearLines, toCsv } from "../../shared/refrigerantYear.js";

/**
 * The year's refrigerant figures, prepared from the dossiers: what was charged and recovered, fluid by fluid, and
 * the leak checks made on each piece of equipment. The owner keeps the register and makes the yearly declaration;
 * this saves the counting. So each figure opens onto the records it is the sum of, and a record that cannot be
 * counted is named with the reason. Nothing is declared or sent: the export is a file the owner checks and files.
 *
 * The year's leak checks are also set against each equipment's charge threshold (Regulation (EU) 2024/573,
 * Article 5). The threshold is read from the plate's figures, which the owner enters here; an equipment with none
 * stands in no band and says which figure it lacks.
 */
const props = defineProps({ companyId: { type: String, required: true } });
const t = (key, params) => i18n.t(`companyScreen.${key}`, params);
const open = ref(false), busy = ref(false), loading = ref(false), error = ref(""), done = ref(""), data = ref(null), owner = ref("");

async function load(year) {
  loading.value = true; error.value = "";
  try { data.value = await gmaoApi.fluidYear(props.companyId, year ? { year } : {}); }
  catch (e) { error.value = operationError(e, i18n.state.locale); }
  finally { loading.value = false; }
}
watch(() => props.companyId, () => { data.value = null; done.value = ""; editing.value = ""; if (open.value) load(); });
watch(open, (v) => { if (v) load(data.value?.year); });
const pick = (year) => { done.value = ""; editing.value = ""; load(year); };

const number = (n, options) => new Intl.NumberFormat(i18n.state.locale, { maximumFractionDigits: 6, ...options }).format(n);
const day = (date) => (date ? new Intl.DateTimeFormat(i18n.state.locale, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`)) : "");
const fluid = (name) => (name ? `R-${name}` : "");
const operation = (code) => ({ added: t("fluidYearCharged"), recovered: t("fluidYearRecovered"), leak_test: t("fluidCsvKinds").split("|")[2] })[code] || "";
const outcome = (code) => t({ found: "fluidLeakFound", not_found: "fluidLeakNone", repaired: "fluidLeakRepaired" }[code] || "fluidLeakUnknown");
const why = (u) => (u.reason === "fluid" ? (u.said ? t("fluidWhyFluid", { said: u.said }) : t("fluidWhyNoFluid")) : t({ undated: "fluidWhyUndated", quantity: "fluidWhyQuantity", equipment: "fluidWhyEquipment" }[u.reason]));
// Where a record is, as the owner looks for it: the day, the dossier, the site, the equipment, the circuit.
const where = (c) => [day(c.date), c.order, c.site, c.equipment || t("fluidYearNoEquipment"), c.circuit].filter(Boolean).join(" · ");
// What a record adds to its figure, and why one adds nothing.
const mass = (c) => `${operation(c.operation)} · ${number(c.kg)} kg`;
const left = (u) => `${operation(u.operation)} · ${why(u)}`;
const lines = computed(() => yearLines(data.value || {}));

// Leak checks against each equipment's charge threshold: highest band first, then under it, then no band.
const bandName = (band) => t({ c: "fluidBandC", b: "fluidBandB", a: "fluidBandA", below: "fluidBandBelow" }[band] || "fluidBandNone");
const lacks = (e) => (e.missing ? t(e.missing === "kg" ? "fluidPlateNoKg" : "fluidPlateNoTonnes") : "");
const groups = computed(() => {
  const found = new Map();
  for (const e of data.value?.thresholds || []) { const g = found.get(e.band) || { band: e.band, rows: [], checks: 0 }; g.rows.push(e); g.checks += e.made; found.set(e.band, g); }
  return [...found.values()];
});
// What the plate says, as entered, then what follows from it.
const plate = (e) => [e.equipment || t("fluidYearNoEquipment"), e.site, e.fluid, e.chargeKg != null && `${number(e.chargeKg)} kg`, e.co2eTonnes != null && t("fluidPlateTonnes", { tonnes: number(e.co2eTonnes) }), e.detection && t("fluidPlateDetection"), e.sealed && t("fluidPlateSealed"), e.months && t("fluidBandEvery", { months: e.months }), lacks(e)].filter(Boolean).join(" · ");
const editing = ref(""), form = ref({ fluid: "", chargeKg: "", co2eTonnes: "", detection: false, sealed: false });
// Opened from the brief: the block comes into view on the equipment the line was about, on its plate's form
// where a figure the threshold needs is missing.
const root = ref(null), focused = ref("");
watch([data, focused, open], async () => {
  if (!open.value || !focused.value || !data.value) return;
  const e = (data.value.thresholds || []).find((x) => x.assetId === focused.value);
  if (e?.missing && editing.value !== e.assetId) edit(e);
  await nextTick();
  const line = [...(root.value?.querySelectorAll("[data-asset]") || [])].find((el) => el.dataset.asset === focused.value);
  (line || root.value)?.scrollIntoView?.({ block: line ? "center" : "start", behavior: "smooth" });
});
function show(assetId = "") {
  focused.value = "";
  open.value = true;
  nextTick(() => { focused.value = assetId || ""; if (!assetId) root.value?.scrollIntoView?.({ block: "start", behavior: "smooth" }); });
}
defineExpose({ show });
const emit = defineEmits(["changed"]);
function edit(e) {
  if (editing.value === e.assetId) { editing.value = ""; return; }
  const typed = (n) => (n == null ? "" : number(n, { useGrouping: false }));
  form.value = { fluid: e.fluid || "", chargeKg: typed(e.chargeKg), co2eTonnes: typed(e.co2eTonnes), detection: !!e.detection, sealed: !!e.sealed };
  editing.value = e.assetId; error.value = ""; done.value = "";
}
async function savePlate(e) {
  if (busy.value) return;
  busy.value = true; error.value = "";
  try {
    await gmaoApi.saveFluidCharge(props.companyId, { assetId: e.assetId, ...form.value });
    editing.value = "";
    data.value = await gmaoApi.fluidYear(props.companyId, { year: data.value.year });
    emit("changed");
  } catch (err) { error.value = operationError(err, i18n.state.locale); }
  finally { busy.value = false; }
}
const nameFirst = computed(() => (owner.value.trim() ? "" : t("approvalNameFirst")));

async function exportYear() {
  if (busy.value || nameFirst.value || !data.value?.year) return;
  busy.value = true; error.value = ""; done.value = "";
  try {
    // Read again, so the file holds what the dossiers hold now.
    const fresh = await gmaoApi.fluidYear(props.companyId, { year: data.value.year });
    data.value = fresh;
    // The trace first: no file leaves without its line in the log.
    await gmaoApi.noteFluidYear(props.companyId, { year: fresh.year, preparedBy: owner.value.trim() });
    const kinds = Object.fromEntries(["total", "operation", "check", "uncounted", "equipment"].map((kind, i) => [kind, t("fluidCsvKinds").split("|")[i]]));
    const plain = (n) => (n == null ? "" : number(n, { useGrouping: false }));
    // An equipment's line says where it stands: its band, or that it has none and the figure it lacks.
    const stands = (l) => (l.kind !== "equipment" ? ["", "", "", ""] : [plain(l.co2eTonnes), l.band ? bandName(l.band) : `${bandName(null)} · ${lacks(l)}`, l.months ?? "", l.made]);
    const rows = [t("fluidCsvColumns").split("|"), ...yearLines(fresh).map((l) => [kinds[l.kind], fluid(l.fluid), operation(l.operation), l.date || "", l.order || "", l.site || "", l.equipment || "", l.circuit || "", plain(l.kg), l.result ? outcome(l.result) : "", l.reason ? why(l) : "", ...stands(l)])];
    // A spreadsheet that writes 1,5 splits its columns on ";", one that writes 1.5 on ",".
    const url = URL.createObjectURL(new Blob([toCsv(rows, number(1.5).includes(",") ? ";" : ",")], { type: "text/csv;charset=utf-8" })), a = document.createElement("a");
    a.href = url; a.download = `refrigerant-year-${fresh.year}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    done.value = t("fluidYearExported");
  } catch (e) { error.value = operationError(e, i18n.state.locale); }
  finally { busy.value = false; }
}
</script>

<template>
  <section ref="root" class="rfy" :aria-label="t('fluidYearTitle')">
    <header class="rfy-head">
      <div>
        <h3>{{ t("fluidYearTitle") }}</h3>
        <p class="rfy-sub">{{ t("fluidYearSub") }}</p>
      </div>
      <div class="rfy-actions">
        <button v-tip="t('fluidYearOpenTip')" type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :aria-expanded="open" @click="open = !open">
          <span class="material-symbols-outlined" aria-hidden="true">calculate</span>{{ open ? t("fluidYearClose") : t("fluidYearOpen") }}
        </button>
      </div>
    </header>

    <div v-if="open" class="rfy-body">
      <p v-if="error" class="rfy-error" role="alert">{{ error }}</p>
      <p v-if="loading && !data" class="rfy-note">{{ t("fluidYearLoading") }}</p>
      <template v-else-if="data">
        <p v-if="!data.years.length && !data.uncounted.length" class="rfy-note">{{ t("fluidYearNone") }}</p>
        <template v-else>
          <label v-if="data.years.length" class="rfy-year"><span>{{ t("fluidYearYear") }}</span>
            <select :value="data.year" :disabled="loading || busy" @change="pick($event.target.value)"><option v-for="y in data.years" :key="y" :value="y">{{ y }}</option></select>
          </label>
          <p v-if="data.year && !data.fluids.length && !data.checks.length" class="rfy-note">{{ t("fluidYearNoneIn", { year: data.year }) }}</p>

          <ul v-if="data.fluids.length" class="rfy-list" data-part="fluids">
            <li v-for="f in data.fluids" :key="f.fluid">
              <strong>{{ fluid(f.fluid) }}</strong>
              <span>{{ t("fluidYearFluidLine", { added: number(f.chargedKg), addedCount: f.charged.length, recovered: number(f.recoveredKg), recoveredCount: f.recovered.length }) }}</span>
              <details>
                <summary>{{ t("fluidYearRecords") }}</summary>
                <ul class="rfy-cited">
                  <li v-for="c in [...f.charged, ...f.recovered]" :key="c.id"><span>{{ where(c) }}</span><b>{{ mass(c) }}</b></li>
                </ul>
              </details>
            </li>
          </ul>

          <template v-if="data.checks.length">
            <h4>{{ t("fluidYearChecks") }}</h4>
            <ul class="rfy-list" data-part="checks">
              <li v-for="k in data.checks" :key="k.assetId">
                <strong>{{ [k.equipment || t("fluidYearNoEquipment"), k.site].filter(Boolean).join(" · ") }}</strong>
                <span>{{ t("fluidYearCheckLine", { made: k.made, leaks: k.leaks, repaired: k.repaired }) }}</span>
                <details>
                  <summary>{{ t("fluidYearRecords") }}</summary>
                  <ul class="rfy-cited">
                    <li v-for="c in k.records" :key="c.id"><span>{{ [day(c.date), c.order, c.circuit].filter(Boolean).join(" · ") }}</span><b>{{ outcome(c.result) }}</b></li>
                  </ul>
                </details>
              </li>
            </ul>
          </template>

          <template v-if="data.year && data.thresholds.length">
            <h4>{{ t("fluidBandsTitle") }}</h4>
            <p class="rfy-note">{{ t("fluidBandsNote") }}</p>
            <ul class="rfy-list" data-part="bands">
              <li v-for="g in groups" :key="g.band || 'none'" :data-band="g.band || 'none'">
                <strong>{{ bandName(g.band) }}</strong>
                <span>{{ g.band ? t("fluidBandLine", { equipment: g.rows.length, checks: g.checks, year: data.year }) : t("fluidBandNoneNote") }}</span>
                <ul class="rfy-cited rfy-plates">
                  <li v-for="e in g.rows" :key="e.assetId" :data-asset="e.assetId" :class="{ 'is-focused': focused === e.assetId }">
                    <span>{{ plate(e) }}</span>
                    <b>{{ t("fluidBandChecks", { year: data.year, made: e.made }) }}</b>
                    <button v-tip="t('fluidPlateTip')" type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :aria-expanded="editing === e.assetId" @click="edit(e)">{{ e.missing ? t("fluidPlateEnter") : t("fluidPlateEdit") }}</button>
                    <form v-if="editing === e.assetId" class="rfy-plate" @submit.prevent="savePlate(e)">
                      <label><span>{{ t("fluidPlateFluid") }}</span><input v-model.trim="form.fluid" type="text" maxlength="40" autocomplete="off" /></label>
                      <label><span>{{ t("fluidPlateKg") }}</span><input v-model.trim="form.chargeKg" type="text" inputmode="decimal" maxlength="12" autocomplete="off" /></label>
                      <label><span>{{ t("fluidPlateCo2") }}</span><input v-model.trim="form.co2eTonnes" type="text" inputmode="decimal" maxlength="12" autocomplete="off" /></label>
                      <label class="rfy-tick"><input v-model="form.detection" type="checkbox" /><span>{{ t("fluidPlateDetectionField") }}</span></label>
                      <label class="rfy-tick"><input v-model="form.sealed" type="checkbox" /><span>{{ t("fluidPlateSealedField") }}</span></label>
                      <div class="rfy-actions">
                        <button v-tip="t('fluidPlateSaveTip')" type="submit" class="bz-btn bz-btn--primary bz-btn--sm" :class="{ 'bz-btn--running': busy }" :disabled="busy">{{ t("fluidPlateSave") }}</button>
                        <button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" @click="editing = ''">{{ t("fluidPlateCancel") }}</button>
                      </div>
                    </form>
                  </li>
                </ul>
              </li>
            </ul>
          </template>

          <template v-if="data.uncounted.length">
            <h4>{{ t("fluidYearUncounted") }}</h4>
            <p class="rfy-note">{{ t("fluidYearUncountedNote") }}</p>
            <ul class="rfy-list" data-part="uncounted">
              <li v-for="u in data.uncounted" :key="u.id"><strong>{{ where(u) }}</strong><span>{{ left(u) }}</span></li>
            </ul>
          </template>

          <p class="rfy-note">{{ t("fluidYearNotHeld") }}</p>
          <form v-if="data.year && lines.length" class="rfy-export" @submit.prevent="exportYear">
            <label><span>{{ t("ownerName") }}</span><input v-model="owner" type="text" maxlength="120" autocomplete="off" /></label>
            <div class="rfy-actions">
              <button v-tip="t('fluidYearExportTip')" type="submit" class="bz-btn bz-btn--primary bz-btn--sm" :class="{ 'bz-btn--running': busy }" :disabled="busy || !!nameFirst">{{ t("fluidYearExport") }}</button>
              <small v-if="nameFirst">{{ nameFirst }}</small>
            </div>
          </form>
          <p v-if="done" class="rfy-note" role="status">{{ done }}</p>
        </template>
      </template>
    </div>
  </section>
</template>

<style scoped>
.rfy { display: grid; gap: var(--bz-space-3); min-width: 0; padding: var(--bz-space-4) 0; border-top: 1px solid var(--bz-border); }
.rfy-head { display: flex; gap: var(--bz-space-3) var(--bz-space-4); flex-wrap: wrap; align-items: center; justify-content: space-between; min-width: 0; }
.rfy-head > div:first-child { min-width: 0; flex: 1 1 260px; }
.rfy-head h3 { margin: 0; font: var(--bz-weight-strong) var(--bz-type-item-title)/var(--bz-leading-item-title) var(--bz-font-body); }
.rfy h4 { margin: var(--bz-space-2) 0 0; font: var(--bz-weight-strong) var(--bz-type-body)/var(--bz-leading-item-title) var(--bz-font-body); color: var(--bz-fg); }
.rfy-sub { margin: var(--bz-space-1) 0 0; color: var(--bz-fg-mid); font-size: var(--bz-type-body); overflow-wrap: anywhere; }
.rfy-actions { display: flex; gap: var(--bz-space-2) var(--bz-space-3); flex-wrap: wrap; align-items: center; }
.rfy-actions .bz-btn { width: auto; flex: none; display: inline-flex; align-items: center; gap: var(--bz-space-2); }
.rfy-actions .material-symbols-outlined { font-size: var(--bz-type-18); }
.rfy-body { display: grid; gap: var(--bz-space-4); padding-top: var(--bz-space-3); border-top: 1px solid var(--bz-border); min-width: 0; }
.rfy :is(.rfy-year, .rfy-export label) { display: grid; gap: var(--bz-space-1); min-width: 0; font-size: var(--bz-type-body); color: var(--bz-fg-mid); justify-items: start; }
.rfy :is(.rfy-year, .rfy-export label) > span { font-weight: var(--bz-weight-strong); color: var(--bz-fg); }
.rfy :is(input[type="text"], select) { font: inherit; font-size: var(--bz-type-body); color: var(--bz-fg); background: var(--bz-bg); border: 1px solid var(--bz-border); border-radius: var(--bz-r-sm); padding: var(--bz-space-2) var(--bz-space-3); min-width: 0; max-width: 100%; box-sizing: border-box; }
.rfy-export { display: flex; gap: var(--bz-space-3) var(--bz-space-4); flex-wrap: wrap; align-items: end; min-width: 0; padding-top: var(--bz-space-3); border-top: 1px solid var(--bz-border); }
.rfy-export label { flex: 1 1 260px; }
.rfy-export input { width: 100%; }
.rfy :is(input, select, summary):focus-visible { outline: 2px solid var(--bz-border-brand); outline-offset: 2px; }
.rfy small { color: var(--bz-fg-mid); font-size: var(--bz-type-label); overflow-wrap: anywhere; }
.rfy-error { margin: 0; color: var(--bz-fg); font-size: var(--bz-type-body); border-left: 2px solid var(--bz-accent); padding-left: var(--bz-space-2); overflow-wrap: anywhere; }
.rfy-note { margin: 0; color: var(--bz-fg-mid); font-size: var(--bz-type-body); overflow-wrap: anywhere; }
.rfy-list { list-style: none; margin: 0; padding: 0; display: grid; border-top: 1px solid var(--bz-border); min-width: 0; }
.rfy-list > li { display: grid; gap: var(--bz-space-1); padding: var(--bz-space-3) 0; border-bottom: 1px solid var(--bz-border); min-width: 0; font-size: var(--bz-type-body); }
.rfy-list > li > span { color: var(--bz-fg-mid); overflow-wrap: anywhere; }
.rfy strong { overflow-wrap: anywhere; }
.rfy summary { width: fit-content; cursor: pointer; color: var(--bz-fg-mid); font-size: var(--bz-type-label); border-radius: var(--bz-r-sm); }
.rfy-cited { list-style: none; margin: var(--bz-space-2) 0 0; padding: 0 0 0 var(--bz-space-3); display: grid; gap: var(--bz-space-2); border-left: 1px solid var(--bz-border); min-width: 0; }
.rfy-cited li { display: flex; gap: var(--bz-space-1) var(--bz-space-4); flex-wrap: wrap; justify-content: space-between; min-width: 0; font-size: var(--bz-type-label); color: var(--bz-fg-mid); }
.rfy-cited li > span { flex: 1 1 260px; min-width: 0; overflow-wrap: anywhere; }
.rfy-cited b { font-weight: var(--bz-weight-strong); color: var(--bz-fg); font-variant-numeric: tabular-nums; }
.rfy-plates li { align-items: center; }
.rfy-plates li.is-focused { box-shadow: inset 2px 0 0 var(--bz-border-brand); padding-left: var(--bz-space-3); }
.rfy-plates .bz-btn { width: auto; flex: none; }
.rfy-plate { flex: 1 1 100%; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--bz-space-3) var(--bz-space-4); min-width: 0; padding: var(--bz-space-3) 0 var(--bz-space-2); }
.rfy-plate label { display: grid; gap: var(--bz-space-1); min-width: 0; font-size: var(--bz-type-body); align-content: start; }
.rfy-plate label > span { font-weight: var(--bz-weight-strong); color: var(--bz-fg); overflow-wrap: anywhere; }
.rfy-plate input[type="text"] { width: 100%; }
.rfy-plate .rfy-tick { grid-column: 1 / -1; display: flex; gap: var(--bz-space-2); align-items: center; }
.rfy-plate .rfy-tick > span { font-weight: var(--bz-weight-regular); }
.rfy-plate .rfy-actions { grid-column: 1 / -1; }
@media (max-width: 720px) {
  .rfy-plate { grid-template-columns: minmax(0, 1fr); }
  .rfy-actions .bz-btn { flex: 1 1 100%; justify-content: center; }
  .rfy-export .rfy-actions { flex: 1 1 100%; }
}
</style>
