<template>
  <section class="register company-screen" :aria-label="t('companyScreen.label')" :aria-busy="loading" data-i18n-skip>
    <header class="register-head" data-tour="register-head">
      <div class="register-head__top">
        <p class="brief-overline">{{ t("companyScreen.overline") }}</p>
        <button v-tip="t('companyScreen.refresh')" type="button" class="brief-tool" :aria-label="t('companyScreen.refresh')" :disabled="loading" @click="load"><span class="material-symbols-outlined" aria-hidden="true">refresh</span></button>
      </div>
      <!-- Three figures, each under its label: no sentence has to agree with a number in seven languages. -->
      <dl class="register-figures">
        <div><dt>{{ t("companyScreen.figFacts") }}</dt><dd><b v-count="facts.length" class="bz-metric">{{ facts.length }}</b></dd></div>
        <div :class="{ 'is-warn': disputed.length }"><dt>{{ t("companyScreen.figDisputed") }}</dt><dd><b v-count="disputed.length" class="bz-metric">{{ disputed.length }}</b></dd></div>
        <div><dt>{{ t("companyScreen.figTeams") }}</dt><dd><b v-count="register?.teams || 0" class="bz-metric">{{ register?.teams || 0 }}</b></dd></div>
      </dl>
      <p class="register-lead">{{ t("companyScreen.lead") }}</p>
    </header>

    <p v-if="error" class="brief-error" role="alert">{{ error }}</p>

    <section v-if="disputed.length" class="register-section register-section--disputed" data-tour="register-disputes">
      <h4><span class="material-symbols-outlined" aria-hidden="true">rule</span>{{ t("companyScreen.disputedTitle") }}</h4>
      <CompanyRegisterQuestion v-for="f in disputed" :key="f.key + f.values.map((v) => v.value).join('|')" class="register-section__item" :company-id="companyId" :fact="{ ...f, id: f.key }" @answered="load" @open-cited="emit('open-cited', $event)" />
    </section>

    <section v-if="facts.length" class="register-section" data-tour="register-list">
      <div class="register-tools" data-tour="register-filter">
        <div class="register-kinds" role="group" :aria-label="t('companyScreen.show')">
          <button v-for="k in kinds" :key="k.id" v-tip="k.id === 'all' ? t('companyScreen.showAllTip') : t('companyScreen.showKindTip')" type="button" class="register-kind" :class="{ active: kind === k.id }" :aria-pressed="kind === k.id" @click="kind = k.id">{{ k.label }} <span>{{ k.count }}</span></button>
        </div>
        <label v-tip="t('companyScreen.searchTip')" class="register-search">
          <span class="material-symbols-outlined" aria-hidden="true">search</span>
          <input v-model="query" v-tip="t('companyScreen.searchTip')" type="search" :placeholder="t('companyScreen.search')" :aria-label="t('companyScreen.search')" />
        </label>
      </div>
      <p v-if="!groups.length" class="brief-sub">{{ t("companyScreen.noMatch") }}</p>
      <article v-for="g in groups" :key="g.key" class="register-subject">
        <header><h4>{{ g.subject }}</h4><span>{{ w.kind(g.kind) }}</span></header>
        <dl>
          <div v-for="f in g.facts" :key="f.key" class="register-fact" :class="'is-' + f.status">
            <dt>{{ w.fact(f.fact) }}</dt>
            <dd>
              <template v-if="f.status === 'disputed'">
                <p class="register-fact__flag"><span class="material-symbols-outlined" aria-hidden="true">rule</span>{{ t("companyScreen.statusDisputed") }}</p>
                <div v-for="v in f.values" :key="v.value" class="register-value register-value--disputed">
                  <span>{{ w.value(f.fact, v.value) }}</span>
                  <CompanyRegisterSources :sources="v.sources" @open="emit('open-cited', $event)" />
                </div>
              </template>
              <template v-else>
                <div class="register-value">
                  <span>{{ f.status === "listed" ? f.values.map((v) => w.value(f.fact, v.value)).join(", ") : w.value(f.fact, f.value) }}</span>
                  <CompanyRegisterSources :sources="sourcesOf(f)" @open="emit('open-cited', $event)" />
                  <small v-if="f.status === 'answered'" class="register-value__chosen">{{ t("companyScreen.chosenBy", { name: f.answer.by || t("companyScreen.you"), date: w.date(f.answer.at) }) }}</small>
                </div>
                <!-- The owner's choice edits no record: the one that still says otherwise is named, to be corrected. -->
                <div v-for="o in othersOf(f)" :key="o.value" class="register-value register-value--other">
                  <span>{{ t("companyScreen.otherValue", { value: w.value(f.fact, o.value) }) }}</span>
                  <CompanyRegisterSources :sources="o.sources" @open="emit('open-cited', $event)" />
                </div>
              </template>
            </dd>
          </div>
        </dl>
      </article>
    </section>

    <div v-else-if="!loading && !error" class="brief-empty" data-tour="register-list">
      <p>{{ t("companyScreen.emptyFill") }}</p>
      <p class="brief-sub">{{ t("companyScreen.emptyAdd") }}</p>
    </div>

    <!-- The teams that read this register: one business, or teams the owner joined. Joining is undone by Separate. -->
    <section v-if="register" class="register-section" data-tour="register-teams">
      <h4><span class="material-symbols-outlined register-section__icon" aria-hidden="true">groups</span>{{ t("companyScreen.scopeTitle") }}</h4>
      <ul class="register-members">
        <li v-for="m in members" :key="m.id" class="register-member">
          <div class="register-member__body">
            <strong>{{ m.name }}</strong>
            <small>{{ memberWhy(m) }}</small>
          </div>
          <button v-if="m.joined && !m.siren" v-tip="t('companyScreen.separateTip')" type="button" class="bz-btn bz-btn--ghost" :disabled="busy" @click="separate(m.id)">{{ t("companyScreen.separate") }}</button>
        </li>
      </ul>
      <p v-if="members.length < 2" class="brief-sub">{{ t("companyScreen.scopeAlone") }}</p>
      <div v-if="others.length" class="register-join">
        <select v-model="joinWith" v-tip="t('companyScreen.joinChooseTip')" class="register-join__select" :aria-label="t('companyScreen.joinWith')" :disabled="busy">
          <option value="">{{ t("companyScreen.joinChoose") }}</option>
          <option v-for="o in others" :key="o.id" :value="o.id">{{ o.name }}</option>
        </select>
        <button v-tip="t('companyScreen.joinTip')" type="button" class="bz-btn" :disabled="busy || !joinWith" @click="join">{{ t("companyScreen.join") }}</button>
      </div>
    </section>
  </section>
</template>

<script setup>
import "./company-design.css";
import "./company-brief.css";
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { vTip } from "../../services/company/guide/tooltip.js";
import { vCount } from "../../services/company/countUp.js";
import { i18n } from "../../i18n/index.js";
import { registerWords } from "../../services/company/registerPresentation.js";
import { joinRegister, readRegister, separateRegister } from "../../services/company/companyRegister.js";
import { fold } from "../../shared/registerGuard.js";
import CompanyRegisterQuestion from "./CompanyRegisterQuestion.vue";
import CompanyRegisterSources from "./CompanyRegisterSources.vue";

// `query`: the subject a cited source opens the register on.
const props = defineProps({ companyId: { type: String, required: true }, query: { type: String, default: "" } });
// A cited record, opened where it lives: `{ source: { teamId, kind, id } }`.
const emit = defineEmits(["open-cited"]);
// The company screen catalog, read through the app's translate function: it follows the language the owner picks.
const t = (key, params) => i18n.t(key, params);
const w = computed(() => registerWords(i18n.t, i18n.state.locale));

const register = ref(null), loading = ref(false), error = ref("");
async function load() {
  const id = props.companyId;
  loading.value = true;
  error.value = "";
  try {
    const read = await readRegister(id);
    if (props.companyId === id) register.value = read;
  } catch (e) {
    if (props.companyId === id) error.value = String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
  } finally {
    loading.value = false;
  }
}
watch(() => props.companyId, () => { register.value = null; load(); }, { immediate: true });
// A record saved in any team, or an answer given in any brief, changes what the register says.
// Saves come in bursts: one reading after the last.
let offs = [], timer = null;
const later = () => { clearTimeout(timer); timer = setTimeout(load, 300); };
onMounted(() => {
  const db = window.electronAPI?.db;
  offs = [db?.team?.onChanged?.(later), db?.gmao?.onChanged?.(later), db?.audit?.onChanged?.(later)].filter((f) => typeof f === "function");
});
onUnmounted(() => { clearTimeout(timer); offs.forEach((off) => off()); });

const facts = computed(() => register.value?.facts || []);
// The teams that read this register, and the others the owner may join it with.
const members = computed(() => register.value?.members || []);
const others = computed(() => register.value?.others || []);
const joinWith = ref(""), busy = ref(false);
const siren = (s) => String(s).replace(/(\d{3})(?=\d)/g, "$1 ");
const memberWhy = (m) => [m.current && t("companyScreen.memberThis"), m.siren && t("companyScreen.memberSiren", { siren: siren(m.siren) }), m.joined && t("companyScreen.memberJoined", { date: w.value.date(m.joined.at) })].filter(Boolean).join(" · ");
async function change(run) {
  const id = props.companyId;
  busy.value = true;
  error.value = "";
  try {
    const read = await run();
    if (props.companyId === id) { register.value = read; joinWith.value = ""; }
  } catch (e) {
    if (props.companyId === id) error.value = String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
  } finally {
    busy.value = false;
  }
}
const join = () => change(() => joinRegister(props.companyId, joinWith.value));
const separate = (teamId) => change(() => separateRegister(props.companyId, teamId));
const disputed = computed(() => facts.value.filter((f) => f.status === "disputed"));
const ORDER = ["customer", "site", "person", "supplier", "term", "decider"];
const kind = ref("all"), query = ref(props.query || "");
watch(() => props.query, (q) => { if (q) { query.value = q; kind.value = "all"; } });
const kinds = computed(() => [
  { id: "all", label: t("companyScreen.all"), count: facts.value.length },
  ...ORDER.map((k) => ({ id: k, label: w.value.kind(k), count: facts.value.filter((f) => f.kind === k).length })).filter((k) => k.count),
]);
watch(kinds, (list) => { if (!list.some((k) => k.id === kind.value)) kind.value = "all"; });
// The latest record first: who said it last is shown first, never as the one that is right.
// An answered fact cites the records that hold the owner's choice; the others are listed apart, as still to correct.
const chosenOf = (f) => (f.status === "answered" ? f.values.find((v) => v.value === f.value) : null);
const sourcesOf = (f) => (chosenOf(f)?.sources || f.values.flatMap((v) => v.sources)).slice().sort((a, b) => b.at - a.at);
const othersOf = (f) => (chosenOf(f) ? f.values.filter((v) => v !== chosenOf(f)) : []);
const groups = computed(() => {
  const words = fold(query.value);
  const out = new Map();
  for (const f of facts.value) {
    if (kind.value !== "all" && f.kind !== kind.value) continue;
    if (words && ![f.subject, ...f.values.map((v) => v.value)].some((t) => fold(t).includes(words))) continue;
    const key = `${f.kind}|${f.subjectKey}`;
    if (!out.has(key)) out.set(key, { key, kind: f.kind, subject: f.subject, facts: [] });
    out.get(key).facts.push(f);
  }
  return [...out.values()].sort((a, b) => Number(b.facts.some((f) => f.status === "disputed")) - Number(a.facts.some((f) => f.status === "disputed")) || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.subject.localeCompare(b.subject));
});
</script>

<style scoped>
.register { display: grid; gap: var(--bz-space-6); min-width: 0; }
.register-head { display: grid; gap: var(--bz-space-3); min-width: 0; }
.register-head__top { display: flex; gap: var(--bz-space-3); justify-content: space-between; align-items: center; }
.register-figures { display: flex; flex-wrap: wrap; gap: var(--bz-space-6); margin: 0; }
.register-figures > div { display: grid; gap: var(--bz-space-1); }
.register-figures dt { color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.register-figures dd { margin: 0; }
.register-figures b { font-size: var(--bz-type-metric); line-height: var(--bz-leading-metric); color: var(--bz-fg); font-variant-numeric: tabular-nums; }
.register-figures .is-warn b { color: var(--bz-warning); }
.register-lead { margin: 0; max-width: var(--bz-measure); color: var(--bz-fg-mid); font-size: var(--bz-type-body); line-height: var(--bz-leading-body); }
.register-section { display: grid; gap: var(--bz-space-5); min-width: 0; }
.register-section > h4 { display: flex; gap: var(--bz-space-2); align-items: center; margin: 0; padding-bottom: var(--bz-space-2); border-bottom: 1px solid var(--bz-border); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.register-section > h4 .material-symbols-outlined { font-size: var(--bz-type-18); color: var(--bz-warning); }
.register-section__item + .register-section__item { padding-top: var(--bz-space-5); border-top: 1px solid var(--bz-border); }
.register-tools { display: flex; flex-wrap: wrap; gap: var(--bz-space-3); justify-content: space-between; align-items: center; }
.register-kinds { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); }
.register-kind { display: inline-flex; gap: var(--bz-space-2); align-items: center; padding: var(--bz-space-1) var(--bz-space-3); border: 1px solid var(--bz-border); border-radius: var(--bz-r-pill); background: none; color: var(--bz-fg-mid); font: inherit; font-size: var(--bz-type-label); line-height: var(--bz-leading-label); cursor: pointer; }
.register-kind span { color: var(--bz-fg-low); font-variant-numeric: tabular-nums; }
.register-kind.active { border-color: var(--bz-accent); color: var(--bz-fg); }
.register-kind:focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; }
.register-search { flex: 0 1 320px; display: flex; gap: var(--bz-space-2); align-items: center; padding: 0 var(--bz-space-3); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-sm); background: var(--bz-canvas); color: var(--bz-fg-mid); }
.register-search input { flex: 1; min-width: 0; padding: var(--bz-space-2) 0; border: 0; background: none; color: var(--bz-fg); font: inherit; outline: 0; }
.register-subject { display: grid; gap: var(--bz-space-3); min-width: 0; padding-top: var(--bz-space-4); border-top: 1px solid var(--bz-border); }
.register-subject header { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); align-items: baseline; }
.register-subject h4 { margin: 0; font-size: var(--bz-type-item-title); line-height: var(--bz-leading-item-title); overflow-wrap: anywhere; }
.register-subject header span { color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); }
.register-subject dl { display: grid; gap: var(--bz-space-3); margin: 0; }
.register-fact { display: grid; grid-template-columns: minmax(120px, 200px) minmax(0, 1fr); gap: var(--bz-space-5); }
.register-fact dt { color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); padding-top: 2px; }
.register-fact dd { display: grid; gap: var(--bz-space-2); margin: 0; min-width: 0; }
.register-fact__flag { display: flex; gap: var(--bz-space-1); align-items: center; margin: 0; color: var(--bz-warning); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.register-fact__flag .material-symbols-outlined { font-size: var(--bz-type-16); }
.register-value { display: grid; gap: var(--bz-space-1); min-width: 0; overflow-wrap: anywhere; }
.register-value > span { color: var(--bz-fg); font-size: var(--bz-type-body); line-height: var(--bz-leading-body); }
.register-value small { color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); }
.register-value--disputed { padding-left: var(--bz-space-3); border-left: 2px solid var(--bz-warning); }
.register-value__chosen { color: var(--bz-fg) !important; }
.register-value--other { margin-top: var(--bz-space-2); }
.register-value--other > span { color: var(--bz-fg-mid); }
.register-section > h4 .register-section__icon { color: var(--bz-fg-mid); }
.register-members { display: grid; gap: var(--bz-space-3); max-width: var(--bz-measure); margin: 0; padding: 0; list-style: none; }
.register-member { display: flex; flex-wrap: wrap; gap: var(--bz-space-3); align-items: center; justify-content: space-between; min-width: 0; }
.register-member__body { display: grid; gap: var(--bz-space-1); min-width: 0; overflow-wrap: anywhere; }
.register-member__body strong { color: var(--bz-fg); font-size: var(--bz-type-body); line-height: var(--bz-leading-body); }
.register-member__body small { color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); }
.register-join { display: flex; flex-wrap: wrap; gap: var(--bz-space-3); align-items: center; }
.register-join__select { flex: 0 1 320px; min-width: 0; padding: var(--bz-space-2) var(--bz-space-3); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-sm); background: var(--bz-canvas); color: var(--bz-fg); font: inherit; }
.register-join__select:focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; }
@media (max-width: 700px) {
  .register-fact { grid-template-columns: minmax(0, 1fr); gap: var(--bz-space-1); }
  .register-search { flex: 1 1 100%; }
}
</style>
