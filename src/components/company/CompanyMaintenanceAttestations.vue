<script setup>
import { ref, computed, watch, nextTick } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationError } from "../../i18n/operations.js";
import * as gmaoApi from "../../services/company/gmao.js";
import { ATTESTATION_WORDS } from "../../shared/maintenanceAttestation.js";
import { pageTypeface } from "../../services/company/pageTypeface.js";

/**
 * Two-year maintenance attestations. For each equipment the rule may cover: its last completed preventive work
 * order, the day the next falls due, and the attestation prepared from that work order. An equipment with no
 * completed maintenance says so, and one with no power on record is not taken as inside or outside the rule. The
 * attestation is a preparation the owner completes, signs and hands over: it is made under a name, and not sent.
 * Each line also says whether one was prepared here for that maintenance, or the day it is to be handed over by.
 * A line of the brief opens the block on its equipment (`show`). An equipment with no power on record takes it
 * here, on its own line: until then the block cannot say whether the rule covers it.
 */
const props = defineProps({ companyId: { type: String, required: true } });
const t = (key, params) => i18n.t(`companyScreen.${key}`, params);
const open = ref(false), busy = ref(""), loading = ref(false), error = ref(""), done = ref(""), data = ref(null), owner = ref("");
// The company is the one the refrigerant sheets already know: entered once, kept on this computer.
const remembered = () => { try { return JSON.parse(localStorage.getItem("bz.fluidOperator") || "{}"); } catch { return {}; } };
const known = remembered(), operator = ref({ name: known.name || "", address: known.address || "", siret: known.siret || "" });

async function load() {
  loading.value = true; error.value = "";
  try { data.value = await gmaoApi.attestations(props.companyId); }
  catch (e) { error.value = operationError(e, i18n.state.locale); }
  finally { loading.value = false; }
}
watch(() => props.companyId, () => { data.value = null; done.value = ""; if (open.value) load(); });
watch(open, (v) => { if (v) load(); });
const emit = defineEmits(["changed"]);

// Opened from the brief: the block comes into view on the equipment the line was about.
const root = ref(null), focused = ref("");
watch([data, focused, open], async () => {
  if (!open.value || !focused.value || !data.value) return;
  await nextTick();
  const line = [...(root.value?.querySelectorAll("[data-asset]") || [])].find((el) => el.dataset.asset === focused.value);
  line?.closest("details")?.setAttribute("open", "");
  (line || root.value)?.scrollIntoView?.({ block: line ? "center" : "start", behavior: "smooth" });
});
function show(assetId = "") {
  focused.value = "";
  open.value = true;
  nextTick(() => { focused.value = assetId || ""; if (!assetId) root.value?.scrollIntoView?.({ block: "start", behavior: "smooth" }); });
}
defineExpose({ show });

// The power, entered on the equipment's own line.
// A refusal is said beside the field it is about.
const powering = ref(""), power = ref(""), powerError = ref("");
const askPower = (row) => { powering.value = powering.value === row.assetId ? "" : row.assetId; power.value = ""; powerError.value = ""; };
async function savePower(row) {
  if (busy.value) return;
  busy.value = row.assetId; powerError.value = ""; done.value = "";
  try {
    await gmaoApi.saveAssetPower(props.companyId, { assetId: row.assetId, powerKw: power.value });
    powering.value = "";
    focused.value = row.assetId;
    await load();
    emit("changed");
  } catch (e) { powerError.value = /The power is a number/.test(String(e?.message || e)) ? t("attestPowerBad") : operationError(e, i18n.state.locale); }
  finally { busy.value = ""; }
}

const day = (date) => (date ? new Intl.DateTimeFormat(i18n.state.locale, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`)) : "");
const named = (row) => [row.equipment || t("fluidYearNoEquipment"), row.powerKw != null && `${new Intl.NumberFormat(i18n.state.locale).format(row.powerKw)} kW`].filter(Boolean).join(" · ");
const place = (row) => [row.site, row.client].filter(Boolean).join(" · ");
const last = (row) => (row.last ? [t("attestLast", { date: day(row.last.date), order: row.last.order }), row.last.technician].filter(Boolean).join(" · ") : t("attestNoLast"));
const due = (row) => (row.last ? t(row.late ? "attestLate" : "attestDue", { date: day(row.dueDate) }) : "");
// Equipment inside the rule's range first; equipment with no power on record apart, closed until asked for.
const groups = computed(() => [{ key: "in", rows: (data.value?.rows || []).filter((r) => r.scope === "in") }, { key: "unknown", rows: (data.value?.rows || []).filter((r) => r.scope === "unknown") }].filter((g) => g.rows.length));
const nameFirst = computed(() => (owner.value.trim() ? "" : t("approvalNameFirst")));
// Main's own refusals for this block, in the reader's words; any other goes through the shared catalog.
const refusal = (e) => (/No completed maintenance is on record/.test(String(e?.message || e)) ? t("attestNoLast") : /Name who prepares/.test(String(e?.message || e)) ? t("approvalNameFirst") : operationError(e, i18n.state.locale));
// Whether an attestation was prepared here for that maintenance, and otherwise the day it is to be handed over by.
const handed = (row) => (!row.last ? "" : row.prepared ? t("attestMade", { date: day(row.prepared.date), name: row.prepared.by }) : t("attestOwed", { date: day(row.attestBy) }));
// How much of the page the technician's filed report already fills: the six items, counted, so the owner knows
// before printing what is left to write by hand. A visit reported in free text only says that it holds none.
const counted = (forms, count) => { const v = String(forms).split(" | "); return v[Number(count) === 1 ? 0 : Math.min(1, v.length - 1)]; };
const items = (row) => { const held = Number(row.last?.itemsHeld) || 0; return held ? counted(t("attestItemsHeld", { count: held }), held) : t("attestItemsNone"); };
// The printed document's words, in the reader's language: main writes them into the page, escaped.
const documentWords = () => Object.fromEntries(ATTESTATION_WORDS.map((key) => [key, t(`attestDoc${key[0].toUpperCase()}${key.slice(1)}`)]));

async function prepare(row) {
  if (busy.value || nameFirst.value || !row.last) return;
  busy.value = row.assetId; error.value = ""; done.value = "";
  try {
    const made = await gmaoApi.prepareAttestation(props.companyId, { assetId: row.assetId, operator: { ...operator.value }, preparedBy: owner.value.trim(), words: documentWords(), lang: i18n.state.locale, font: await pageTypeface() });
    const url = URL.createObjectURL(new Blob([made.bytes], { type: "application/pdf" })), a = document.createElement("a");
    a.href = url; a.download = made.filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    try { localStorage.setItem("bz.fluidOperator", JSON.stringify({ ...remembered(), ...operator.value })); } catch { /* a convenience only */ }
    done.value = t("attestPrepared", { order: made.order });
    load();
  } catch (e) { error.value = refusal(e); }
  finally { busy.value = ""; }
}
</script>

<template>
  <section ref="root" class="att" :aria-label="t('attestTitle')">
    <header class="att-head">
      <div>
        <h3>{{ t("attestTitle") }}</h3>
        <p class="att-sub">{{ t("attestSub") }}</p>
      </div>
      <div class="att-actions">
        <button v-tip="t('attestOpenTip')" type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :aria-expanded="open" @click="open = !open">
          <span class="material-symbols-outlined" aria-hidden="true">verified</span>{{ open ? t("attestClose") : t("attestOpen") }}
        </button>
      </div>
    </header>

    <div v-if="open" class="att-body">
      <p v-if="error" class="att-error" role="alert">{{ error }}</p>
      <p v-if="loading && !data" class="att-note">{{ t("attestLoading") }}</p>
      <template v-else-if="data">
        <p v-if="!data.rows.length" class="att-note">{{ t("attestNone") }}</p>
        <template v-else>
          <form class="att-form" @submit.prevent>
            <label><span>{{ t("attestOperator") }}</span><input v-model.trim="operator.name" type="text" maxlength="120" autocomplete="off" /></label>
            <label><span>{{ t("attestOperatorAddress") }}</span><input v-model.trim="operator.address" type="text" maxlength="200" autocomplete="off" /></label>
            <label><span>{{ t("attestDocSiret") }}</span><input v-model.trim="operator.siret" type="text" maxlength="20" inputmode="numeric" autocomplete="off" /></label>
            <label><span>{{ t("ownerName") }}</span><input v-model="owner" type="text" maxlength="120" autocomplete="off" /><small v-if="nameFirst">{{ nameFirst }}</small></label>
          </form>
          <p v-if="done" class="att-note" role="status">{{ done }}</p>
          <p class="att-note" data-part="scope">{{ t("attestScopeNote") }}</p>
          <component :is="group.key === 'unknown' ? 'details' : 'div'" v-for="group in groups" :key="group.key" class="att-group" :data-part="group.key">
            <summary v-if="group.key === 'unknown'">{{ t("attestUnknown", { count: group.rows.length }) }}</summary>
            <p v-if="group.key === 'unknown'" class="att-note">{{ t("attestNoPower") }}</p>
            <ul class="att-list">
              <li v-for="row in group.rows" :key="row.assetId" :data-asset="row.assetId" :class="{ 'is-focused': focused === row.assetId }" :data-state="!row.last ? 'none' : row.late ? 'late' : 'due'">
                <div>
                  <strong>{{ named(row) }}</strong>
                  <small>{{ place(row) }}</small>
                  <span :class="{ 'att-flag': !row.last }">{{ last(row) }}</span>
                  <span v-if="row.last" :class="{ 'att-flag': row.late }">{{ due(row) }}</span>
                  <span v-if="row.last" data-part="handed">{{ handed(row) }}</span>
                  <span v-if="row.last" data-part="items">{{ items(row) }}</span>
                </div>
                <div v-if="row.last || row.scope === 'unknown'" class="att-actions">
                  <button v-if="row.scope === 'unknown'" v-tip="t('attestPowerTip')" type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :aria-expanded="powering === row.assetId" @click="askPower(row)">{{ t("attestPowerEnter") }}</button>
                  <button v-if="row.last" v-tip="t('attestPrepareTip')" type="button" class="bz-btn bz-btn--primary bz-btn--sm" :class="{ 'bz-btn--running': busy === row.assetId && powering !== row.assetId }" :disabled="!!busy || !!nameFirst" @click="prepare(row)">{{ t("attestPrepare") }}</button>
                </div>
                <form v-if="powering === row.assetId" class="att-power" @submit.prevent="savePower(row)">
                  <label><span>{{ t("attestPowerField") }}</span><input v-model.trim="power" type="text" inputmode="decimal" maxlength="12" autocomplete="off" /></label>
                  <div class="att-actions">
                    <button v-tip="t('attestPowerSaveTip')" type="submit" class="bz-btn bz-btn--primary bz-btn--sm" :class="{ 'bz-btn--running': busy === row.assetId }" :disabled="!!busy || !power">{{ t("fluidPlateSave") }}</button>
                    <button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" @click="powering = ''">{{ t("fluidPlateCancel") }}</button>
                  </div>
                  <p v-if="powerError" class="att-error" role="alert">{{ powerError }}</p>
                </form>
              </li>
            </ul>
          </component>
        </template>
      </template>
    </div>
  </section>
</template>

<style scoped>
.att { display: grid; gap: var(--bz-space-3); min-width: 0; padding: var(--bz-space-4) 0; border-top: 1px solid var(--bz-border); }
.att-head { display: flex; gap: var(--bz-space-3) var(--bz-space-4); flex-wrap: wrap; align-items: center; justify-content: space-between; min-width: 0; }
.att-head > div:first-child { min-width: 0; flex: 1 1 260px; }
.att-head h3 { margin: 0; font: var(--bz-weight-strong) var(--bz-type-item-title)/var(--bz-leading-item-title) var(--bz-font-body); }
.att-sub { margin: var(--bz-space-1) 0 0; color: var(--bz-fg-mid); font-size: var(--bz-type-body); overflow-wrap: anywhere; }
.att-actions { display: flex; gap: var(--bz-space-2) var(--bz-space-3); flex-wrap: wrap; align-items: center; }
.att-actions .bz-btn { width: auto; flex: none; display: inline-flex; align-items: center; gap: var(--bz-space-2); }
.att-actions .material-symbols-outlined { font-size: var(--bz-type-18); }
.att-body { display: grid; gap: var(--bz-space-4); padding-top: var(--bz-space-3); border-top: 1px solid var(--bz-border); min-width: 0; }
.att-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--bz-space-3) var(--bz-space-4); min-width: 0; }
.att-form label { display: grid; gap: var(--bz-space-1); min-width: 0; font-size: var(--bz-type-body); color: var(--bz-fg-mid); align-content: start; }
.att-form label > span { font-weight: var(--bz-weight-strong); color: var(--bz-fg); }
.att-form input { font: inherit; font-size: var(--bz-type-body); color: var(--bz-fg); background: var(--bz-bg); border: 1px solid var(--bz-border); border-radius: var(--bz-r-sm); padding: var(--bz-space-2) var(--bz-space-3); min-width: 0; width: 100%; box-sizing: border-box; }
.att :is(input, summary):focus-visible { outline: 2px solid var(--bz-border-brand); outline-offset: 2px; }
.att-group { display: grid; gap: var(--bz-space-3); min-width: 0; }
.att summary { width: fit-content; cursor: pointer; font-weight: var(--bz-weight-strong); font-size: var(--bz-type-body); border-radius: var(--bz-r-sm); }
.att details[open] > summary { margin-bottom: var(--bz-space-3); }
.att details > .att-note { margin-bottom: var(--bz-space-3); }
.att small { color: var(--bz-fg-mid); font-size: var(--bz-type-label); overflow-wrap: anywhere; }
.att-error { margin: 0; color: var(--bz-fg); font-size: var(--bz-type-body); border-left: 2px solid var(--bz-accent); padding-left: var(--bz-space-2); overflow-wrap: anywhere; }
.att-note { margin: 0; color: var(--bz-fg-mid); font-size: var(--bz-type-body); overflow-wrap: anywhere; }
.att-list { list-style: none; margin: 0; padding: 0; display: grid; border-top: 1px solid var(--bz-border); min-width: 0; }
.att-list li { display: flex; gap: var(--bz-space-3) var(--bz-space-4); flex-wrap: wrap; align-items: center; justify-content: space-between; padding: var(--bz-space-3) 0; border-bottom: 1px solid var(--bz-border); min-width: 0; }
.att-list li > div:first-child { display: grid; gap: var(--bz-space-1); min-width: 0; flex: 1 1 260px; font-size: var(--bz-type-body); }
.att-list span { color: var(--bz-fg-mid); overflow-wrap: anywhere; }
.att-list li.is-focused { box-shadow: inset 2px 0 0 var(--bz-border-brand); padding-left: var(--bz-space-3); }
.att-power { flex: 1 1 100%; display: flex; gap: var(--bz-space-3) var(--bz-space-4); flex-wrap: wrap; align-items: end; min-width: 0; }
.att-power label { display: grid; gap: var(--bz-space-1); min-width: 0; flex: 0 1 220px; font-size: var(--bz-type-body); color: var(--bz-fg-mid); }
.att-power label > span { font-weight: var(--bz-weight-strong); color: var(--bz-fg); }
.att-power .att-error { flex: 1 1 100%; }
.att-power input { font: inherit; font-size: var(--bz-type-body); color: var(--bz-fg); background: var(--bz-bg); border: 1px solid var(--bz-border); border-radius: var(--bz-r-sm); padding: var(--bz-space-2) var(--bz-space-3); min-width: 0; width: 100%; box-sizing: border-box; }
.att-list .att-flag { color: var(--bz-fg); border-left: 2px solid var(--bz-accent); padding-left: var(--bz-space-2); }
.att strong { overflow-wrap: anywhere; }
@media (max-width: 720px) {
  .att-form { grid-template-columns: minmax(0, 1fr); }
  .att-actions .bz-btn { flex: 1 1 100%; justify-content: center; }
  .att-list li > .att-actions { flex: 1 1 100%; }
}
</style>
