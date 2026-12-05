<script setup>
import "./company-brief.css";
import { ref, computed, watch } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationText } from "../../i18n/operations.js";
import { sourceLabel, proposalSchema, questionWhy } from "../../services/company/teamCopy.js";

/**
 * A record the team filled from what the owner gave it: a sentence today, a file or a message
 * tomorrow. Every value shows where it came from; the owner confirms it or corrects it in place.
 * A fact that is truly missing is asked as one plain question. Nothing is written before "confirm".
 */
const props = defineProps({
  proposal: { type: Object, required: true },
  busy: { type: Boolean, default: false },
});
const emit = defineEmits(["confirm", "cancel"]);
const ui = (source, params) => operationText(source, i18n.state.locale, params);
const values = ref({}), editing = ref(""), answering = ref("");
const rows = computed(() => proposalSchema(ui, props.proposal, values.value));
const two = (n) => String(n).padStart(2, "0");
const toInput = (row, value) => {
  if (value == null || value === "") return "";
  if (row.type === "money") return String(value / 100);
  if (row.type === "date") { const d = new Date(value); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; }
  return String(value);
};
const fromInput = (row, text) => {
  const v = String(text ?? "").trim();
  if (row.type === "money") return v === "" || !Number.isFinite(Number(v.replace(",", "."))) ? null : Math.round(Number(v.replace(",", ".")) * 100);
  if (row.type === "date") return v ? new Date(`${v}T12:00:00`).getTime() : null;
  return v;
};
const filled = (row) => !!String(values.value[row.key] ?? "").trim();
// A row that only shows once another value is chosen (the proof, once the state is a decision) still starts from what was read.
const LATER = [{ key: "amountCents", type: "money" }, { key: "evidenceReference", type: "text" }];
watch(() => props.proposal, (p) => { values.value = Object.fromEntries([...LATER.filter((row) => p.fields[row.key]), ...proposalSchema(ui, p)].map((row) => [row.key, toInput(row, p.fields[row.key]?.value)])); editing.value = ""; answering.value = ""; }, { immediate: true });
const changed = (row) => values.value[row.key] !== toInput(row, props.proposal.fields[row.key]?.value);
const shown = (row) => {
  const v = values.value[row.key];
  if (v === "" || v == null) return "";
  if (row.type === "select") return row.options.find((o) => o.value === v)?.label || v;
  if (row.type === "money") return new Intl.NumberFormat(i18n.state.locale, { style: "currency", currency: "EUR" }).format(Number(String(v).replace(",", ".")));
  if (row.type === "date") return new Date(`${v}T12:00:00`).toLocaleDateString(i18n.state.locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return v;
};
// What is truly missing is asked, one question at a time; the rest is confirmed as read.
const asked = computed(() => rows.value.filter((row) => row.question && props.proposal.questions.some((q) => q.field === row.key)));
// What is asked is every required value that is empty, whether the sentence lacked it or a correction now calls for it.
const missing = computed(() => rows.value.filter((row) => row.question && (row.required || asked.value.includes(row)) && !filled(row)));
// The question stays on the value being typed until the owner leaves the field; only then does the next one come.
const open = computed(() => rows.value.find((row) => row.key === answering.value) || missing.value[0]);
const next = () => { answering.value = ""; };
// A value the sentence gave in a way that cannot be taken as it stands: why, and each reading as a button.
const doubt = computed(() => props.proposal.questions.find((q) => q.field === open.value?.key && ["which_day", "which_amount"].includes(q.code)));
const money = (cents) => new Intl.NumberFormat(i18n.state.locale, { style: "currency", currency: "EUR" }).format(cents / 100);
const choices = computed(() => (doubt.value?.choices || []).map((c) => (doubt.value.code === "which_day"
  ? { value: toInput({ type: "date" }, c), label: new Date(c).toLocaleDateString(i18n.state.locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) }
  : { value: String(c.value / 100), label: c.quote ? `${money(c.value)} · « ${c.quote} »` : ui("{amount}, déjà dans le dossier", { amount: money(c.value) }) })));
const incomplete = computed(() => rows.value.some((row) => (row.required || asked.value.includes(row)) && !filled(row)));
function confirm() {
  if (incomplete.value || props.busy) return;
  const fields = Object.fromEntries(rows.value.map((row) => [row.key, fromInput(row, values.value[row.key])]));
  // A customer on file stays linked only while the owner did not change the name.
  for (const [key, f] of Object.entries(props.proposal.fields)) if (!(key in fields)) fields[key] = key === "clientId" && changed(rows.value.find((r) => r.key === "customer")) ? null : f.value;
  emit("confirm", fields);
}
</script>
<template>
  <article class="brief-line open brief-proposal" data-tour="brief-proposal">
    <div class="brief-line__body">
      <p class="brief-sub">{{ ui("Voici ce que l’équipe a compris. Rien n’est enregistré avant votre confirmation.") }}</p>
      <label v-if="open" class="brief-field brief-proposal__question">
        <strong>{{ doubt?.code === "which_amount" ? questionWhy(ui, doubt) : open.question }}</strong>
        <span v-if="doubt?.code === 'which_day'">{{ questionWhy(ui, doubt) }}</span>
        <select v-if="open.type === 'select'" v-model="values[open.key]" @change="next"><option value="" disabled>—</option><option v-for="o in open.options" :key="o.value" :value="o.value">{{ o.label }}</option></select>
        <input v-else v-model="values[open.key]" :type="open.type === 'money' ? 'number' : open.type === 'date' ? 'date' : 'text'" :min="open.type === 'money' ? 0 : undefined" :step="open.type === 'money' ? '0.01' : undefined" maxlength="200" @focus="answering = open.key" @blur="next" @keydown.enter.prevent="next" />
        <span v-if="choices.length" class="brief-actions"><button v-for="c in choices" :key="c.value" type="button" class="bz-btn" @click="values[open.key] = c.value; next()">{{ c.label }}</button></span>
        <button v-if="open.offer && !filled(open)" type="button" class="brief-link" @click="values[open.key] = open.offer.value; next()">{{ open.offer.label }}</button>
      </label>
      <dl class="brief-proposal__rows">
        <div v-for="row in rows" :key="row.key" class="brief-proposal__row" :class="{ 'is-missing': !shown(row) }">
          <dt>{{ row.label }}</dt>
          <dd>
            <template v-if="editing === row.key">
              <select v-if="row.type === 'select'" v-model="values[row.key]" :aria-label="row.label"><option v-for="o in row.options" :key="o.value" :value="o.value">{{ o.label }}</option></select>
              <textarea v-else-if="row.type === 'longtext'" v-model="values[row.key]" rows="3" maxlength="4000" :aria-label="row.label" />
              <input v-else v-model="values[row.key]" :type="row.type === 'money' ? 'number' : row.type === 'date' ? 'date' : 'text'" :min="row.type === 'money' ? 0 : undefined" :step="row.type === 'money' ? '0.01' : undefined" maxlength="200" :aria-label="row.label" />
            </template>
            <span v-else class="brief-proposal__value">{{ shown(row) || ui("Non renseigné") }}</span>
            <small>{{ changed(row) ? ui("Corrigé par vous") : sourceLabel(ui, proposal.fields[row.key]?.source) }}</small>
          </dd>
          <button type="button" class="brief-link" @click="editing = editing === row.key ? '' : row.key">{{ editing === row.key ? ui("Terminé") : shown(row) ? ui("Corriger") : ui("Ajouter") }}</button>
        </div>
      </dl>
      <div class="brief-actions">
        <button class="bz-btn bz-btn--primary" :disabled="busy || incomplete" @click="confirm">{{ ui("Confirmer et enregistrer") }}</button>
        <button class="bz-btn bz-btn--ghost" :disabled="busy" @click="emit('cancel')">{{ ui("Annuler") }}</button>
      </div>
    </div>
  </article>
</template>
