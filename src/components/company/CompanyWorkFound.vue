<template>
  <!-- TEAM_OUTCOMES standard 7: the work the team found in the owner's mail and calendar, each with its source. It does none of it. -->
  <section v-if="items.length || notice" class="brief-section found" data-tour="overview-found" :aria-busy="busy !== ''">
    <h4>
      <span class="material-symbols-outlined" aria-hidden="true">travel_explore</span>
      <span v-tip="t('foundTip')">{{ t("foundTitle") }}</span>
      <b v-if="items.length" class="found__count">{{ items.length }}</b>
    </h4>
    <p v-if="notice" class="found__notice" role="status">{{ notice }}</p>
    <p v-if="error" class="found__error" role="alert">{{ error }}</p>
    <ul v-if="items.length" class="found__list">
      <li v-for="p in items" :key="p.id" class="found__item" :data-found="p.kind">
        <div class="found__body">
          <p class="found__head">
            <span class="found__kind" :class="'is-' + p.kind">{{ kindLabel(p.kind) }}</span>
            <strong>{{ headline(p) }}</strong>
          </p>
          <p class="found__source">
            <span class="material-symbols-outlined" aria-hidden="true">{{ p.source.type === "mail" ? "mail" : "event" }}</span>
            <span>{{ sourceLine(p) }}</span>
          </p>
          <p v-if="p.source.type === 'mail' && p.source.title" class="found__quote"><q>{{ p.source.title }}</q></p>
          <button v-tip="t('foundOpenTip')" type="button" class="found__open" @click="emit('open-cited', { intake: p.source.id })">
            {{ t("foundOpen") }}<span class="material-symbols-outlined" aria-hidden="true">arrow_outward</span>
          </button>
        </div>
        <div class="found__actions">
          <button v-tip="t('foundHandTip', { role: roleName(roleOf(p)) })" type="button" class="bz-btn bz-btn--sm found__hand" :disabled="busy !== '' || !createTask" @click="hand(p)"><span class="material-symbols-outlined" aria-hidden="true">assignment_ind</span>{{ t("foundHand") }}</button>
          <button v-tip="t('foundSetAsideTip')" type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy !== ''" @click="setAside(p)">{{ t("foundSetAside") }}</button>
        </div>
      </li>
    </ul>
  </section>
</template>

<script setup>
import "./company-brief.css";
import { ref, watch, onMounted } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationText, operationError } from "../../i18n/operations.js";
import { formatRoleTitle } from "../../services/company/presentation.js";
import { vTip } from "../../services/company/guide/tooltip.js";
import { roleFor } from "../../shared/workFound.js";

const props = defineProps({
  companyId: { type: String, required: true },
  // The team's role keys, and the function that hands a task to its existing task loop.
  roles: { type: Array, default: () => [] },
  createTask: { type: Function, default: null },
});
const emit = defineEmits(["open-cited", "changed"]);
const t = (key, params) => i18n.t(`companyScreen.${key}`, params);
const items = ref([]), busy = ref(""), notice = ref(""), error = ref("");
const api = (method, input) => window.electronAPI?.db?.team?.brief?.(props.companyId, method, input);

const KIND = { quote: "foundKindQuote", breakdown: "foundKindBreakdown", complaint: "foundKindComplaint", reminder: "foundKindReminder", invoice: "foundKindInvoice", meeting: "foundKindMeeting", visit: "foundKindVisit", event: "foundKindEvent" };
const TASK = { quote: "foundTaskQuote", breakdown: "foundTaskBreakdown", complaint: "foundTaskComplaint", reminder: "foundTaskReminder", invoice: "foundTaskInvoice", meeting: "foundTaskMeeting", visit: "foundTaskVisit", event: "foundTaskEvent" };
const kindLabel = (kind) => t(KIND[kind] || "foundKindEvent");
const when = (ms) => (ms ? new Intl.DateTimeFormat(i18n.state.locale, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(ms)) : "");
const roleName = (key) => operationText(formatRoleTitle(key), i18n.state.locale);
const roleOf = (p) => roleFor(p.kind, props.roles);
const headline = (p) => (p.source.type === "event" ? (p.who ? `${p.who} · ${p.title}` : p.title) : p.who);
const sourceLine = (p) => (p.source.type === "mail"
  ? [t("foundMailFrom", { from: p.source.from }), when(p.source.at)]
  : [when(p.at), t("foundCalendar", { file: p.source.file || "" })]).filter(Boolean).join(" · ");

async function load() {
  try {
    const found = await api("workFound");
    items.value = Array.isArray(found?.items) ? found.items : [];
  } catch (e) { items.value = []; error.value = operationError(e, i18n.state.locale); }
}

async function run(p, work) {
  if (busy.value) return;
  busy.value = p.id; error.value = ""; notice.value = "";
  try { await work(); emit("changed"); }
  catch (e) { error.value = operationError(e, i18n.state.locale); }
  finally { busy.value = ""; await load(); }
}

// The owner's click hands the work over: a task in the owner's language, assigned to the role that does this kind
// of work, saying where it was found. What the task then does still asks the owner before it sends or pays.
const hand = (p) => run(p, async () => {
  if (!props.createTask) throw new Error("Restart BonzAI to hand work to the team.");
  const role = roleOf(p), who = p.who || p.source.from;
  const title = t(TASK[p.kind] || "foundTaskEvent", { who, title: p.title || p.source.title, when: when(p.at) });
  const description = p.source.type === "mail"
    ? t("foundTaskFromMail", { from: p.source.from, when: when(p.source.at), subject: p.source.title })
    : t("foundTaskFromEvent", { file: p.source.file || "", title: p.source.title, when: when(p.at) });
  const task = await props.createTask({ title: title.length > 120 ? `${title.slice(0, 117)}…` : title, description, assigneeRole: role, priority: p.kind === "breakdown" ? "high" : "normal", createdBy: "user", labels: ["work-found"] });
  if (!task?.id) throw new Error("The task could not be created. Try again.");
  await api("workFoundDecide", { id: p.id, status: "handed", taskId: task.id });
  notice.value = t("foundHanded", { role: roleName(role) });
});
const setAside = (p) => run(p, () => api("workFoundDecide", { id: p.id, status: "dismissed" }));

onMounted(load);
watch(() => props.companyId, () => { items.value = []; notice.value = ""; error.value = ""; load(); });
</script>

<style scoped>
.found { gap: 0; --brief-tone: var(--bz-accent); }
.found h4 > span:not(.material-symbols-outlined) { cursor: help; }
.found__count { margin-left: var(--bz-space-1); color: var(--bz-fg); font-variant-numeric: tabular-nums; }
.found__notice, .found__error { margin: var(--bz-space-2) 0 0; font-size: var(--bz-type-body); line-height: var(--bz-leading-body); }
.found__notice { color: var(--bz-success); }
.found__error { color: var(--bz-danger); }
.found__list { display: grid; gap: 0; margin: 0; padding: 0; list-style: none; }
.found__item { display: flex; flex-wrap: wrap; gap: var(--bz-space-3) var(--bz-space-6); align-items: flex-start; justify-content: space-between; padding: var(--bz-space-4) 0; border-bottom: 1px solid var(--bz-border); }
.found__body { display: grid; gap: var(--bz-space-1); flex: 1 1 22rem; min-width: 0; }
.found__head { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); align-items: center; margin: 0; font-size: var(--bz-type-body); line-height: var(--bz-leading-body); overflow-wrap: anywhere; }
.found__head strong { color: var(--bz-fg); font-weight: var(--bz-weight-strong); }
.found__kind { padding: 0 var(--bz-space-2); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-pill); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); color: var(--bz-fg-mid); white-space: nowrap; }
.found__kind.is-breakdown, .found__kind.is-complaint { border-color: var(--bz-danger); color: var(--bz-danger); }
.found__kind.is-reminder { border-color: var(--bz-warning); color: var(--bz-warning); }
.found__kind.is-quote, .found__kind.is-visit { border-color: var(--bz-accent); color: var(--bz-accent); }
.found__source { display: flex; gap: var(--bz-space-1); align-items: center; margin: 0; color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); overflow-wrap: anywhere; }
.found__source .material-symbols-outlined { font-size: var(--bz-type-label); }
.found__quote { margin: 0; color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); overflow-wrap: anywhere; }
.found__open { display: inline-flex; align-items: center; justify-self: start; gap: var(--bz-space-1); padding: 0; border: 0; background: none; color: var(--bz-accent); font: inherit; font-size: var(--bz-type-label); line-height: var(--bz-leading-label); cursor: pointer; }
.found__open .material-symbols-outlined { font-size: var(--bz-type-label); }
.found__open:hover { text-decoration: underline; text-underline-offset: var(--bz-space-1); }
.found__open:focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; border-radius: var(--bz-r-pill); }
.found__actions { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); }
.found__hand { border-color: var(--bz-accent); color: var(--bz-accent); }
.found__hand .material-symbols-outlined { font-size: var(--bz-type-18); }
</style>
