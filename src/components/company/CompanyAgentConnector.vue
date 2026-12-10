<template>
  <!-- TEAM_OUTCOMES standard 8: an optional connector for agents on this device. Off by default, it follows each
       team's privacy rule and lists what it served. The switch is the device's; the rule and the list are this team's. -->
  <section class="agent-conn" data-tour="connectors-agents" :aria-busy="busy">
    <div class="agent-conn__head">
      <h3 v-tip="t('acTip')" class="agent-conn__title">{{ t("acTitle") }}</h3>
      <label class="agent-conn__switch">
        <span>{{ t("acSwitch") }}</span>
        <button v-tip="t('acSwitchTip')" type="button" role="switch" class="agent-conn__toggle" :aria-checked="String(!!status.enabled)" :aria-label="t('acSwitch')" :disabled="busy || !api" @click="toggle"><span aria-hidden="true" /></button>
      </label>
    </div>
    <p class="agent-conn__lead">{{ t("acLead") }}</p>
    <p v-if="error" class="agent-conn__error" role="alert">{{ error }}</p>
    <p v-else-if="status.enabled && status.error" class="agent-conn__error" role="alert">{{ status.error === "in_use" ? t("acInUse", { port: status.port }) : t("acFailed") }}</p>

    <dl v-if="status.enabled" class="agent-conn__access">
      <div>
        <dt>{{ t("acAddress") }}</dt>
        <dd><code>{{ address }}</code><button type="button" class="agent-conn__copy" @click="copy('address', address)">{{ copied === "address" ? t("acCopied") : t("acCopy") }}</button></dd>
      </div>
      <div>
        <dt>{{ t("acToken") }}</dt>
        <dd v-if="token"><code class="agent-conn__token">{{ token }}</code><button type="button" class="agent-conn__copy" @click="copy('token', token)">{{ copied === "token" ? t("acCopied") : t("acCopy") }}</button></dd>
        <dd v-else class="agent-conn__muted">{{ t("acTokenHidden") }}</dd>
        <dd class="agent-conn__muted">{{ token ? t("acTokenOnce") : "" }}<button v-tip="t('acRotateTip')" type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy" @click="rotate">{{ t("acRotate") }}</button></dd>
      </div>
    </dl>

    <p class="agent-conn__rule" :class="served ? 'is-served' : 'is-kept'">
      <span class="material-symbols-outlined" aria-hidden="true">{{ served ? "share" : "lock" }}</span>
      {{ served ? t("acTeamServed") : t("acTeamKept") }}
    </p>

    <h4 class="agent-conn__sub">{{ t("acServedTitle") }}</h4>
    <p v-if="!calls.length" class="agent-conn__muted">{{ t("acServedNone") }}</p>
    <ol v-else class="agent-conn__calls">
      <li v-for="c in calls" :key="c.id" :data-call="c.tool">
        <span class="agent-conn__when">{{ when(c.at) }}</span>
        <span class="agent-conn__what">{{ toolLabel(c.tool) }}<template v-if="c.query"> · <q>{{ c.query }}</q></template></span>
        <span class="agent-conn__client">{{ c.client }}</span>
        <span class="agent-conn__count" :class="countOf(c) ? 'is-served' : 'is-withheld'">{{ countOf(c) ? t("acItems", { n: countOf(c) }) : t("acWithheld") }}</span>
      </li>
    </ol>
  </section>
</template>

<script setup>
import { computed, ref, onMounted, onBeforeUnmount, watch } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationError } from "../../i18n/operations.js";
import { vTip } from "../../services/company/guide/tooltip.js";
import { mayUseProviders } from "../../shared/teamPrivacy.js";

const props = defineProps({ charter: { type: Object, required: true } });
const t = (key, params) => i18n.t(`companyScreen.${key}`, params);
const api = window.electronAPI?.db?.agentConnector || null;
const status = ref({ enabled: false, port: 47731, address: null, error: null });
const token = ref(""), calls = ref([]), busy = ref(false), error = ref(""), copied = ref("");
// This team's rule, read as the connector reads it: a records team is served only with its providers switch on.
const served = computed(() => mayUseProviders({ templateId: props.charter.template?.id || props.charter.templateId, charter: props.charter }));
// Where the agent reaches the connector: on this device only.
const address = computed(() => status.value.address || ["http://127.0.0.1", status.value.port].join(":") + "/mcp");
const TOOL = { list_teams: "acToolTeams", search_register: "acToolRegister", list_open_tasks: "acToolTasks" };
const toolLabel = (tool) => (TOOL[tool] ? t(TOOL[tool]) : tool);
const countOf = (c) => c.served.find((s) => s.teamId === props.charter.id)?.items || 0;
const when = (ms) => new Intl.DateTimeFormat(i18n.state.locale, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(ms));

async function load() {
  if (!api) return;
  try {
    status.value = await api.status();
    calls.value = await api.served({ teamId: props.charter.id, limit: 20 });
  } catch (e) { error.value = operationError(e, i18n.state.locale); }
}
async function act(work) {
  if (busy.value || !api) return;
  busy.value = true; error.value = ""; copied.value = "";
  try { const next = await work(); token.value = next?.token || ""; status.value = next; }
  catch (e) { error.value = operationError(e, i18n.state.locale); }
  finally { busy.value = false; }
}
// The owner's click is the switch: on issues a token shown once; off forgets it and stops listening.
const toggle = () => act(() => api.setEnabled(!status.value.enabled));
const rotate = () => act(() => api.rotate());
async function copy(what, text) {
  try { await navigator.clipboard.writeText(text); copied.value = what; } catch { copied.value = ""; }
}

let stop = null;
onMounted(() => { load(); stop = api?.onServed?.(load) || null; });
onBeforeUnmount(() => { if (typeof stop === "function") stop(); token.value = ""; });
watch(() => props.charter.id, () => { calls.value = []; load(); });
</script>

<style scoped>
.agent-conn { display: grid; gap: var(--bz-space-3); padding: var(--bz-space-5) 0; border-top: 1px solid var(--bz-border); }
.agent-conn__head { display: flex; flex-wrap: wrap; gap: var(--bz-space-3); align-items: center; justify-content: space-between; }
.agent-conn__title { margin: 0; color: var(--bz-fg); font-size: var(--bz-type-section-title); line-height: var(--bz-leading-section-title); font-weight: var(--bz-weight-strong); cursor: help; }
.agent-conn__switch { display: inline-flex; gap: var(--bz-space-2); align-items: center; color: var(--bz-fg-mid); font-size: var(--bz-type-body); line-height: var(--bz-leading-body); }
.agent-conn__toggle { position: relative; width: var(--bz-space-8); height: var(--bz-space-5); padding: 0; border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-pill); background: var(--bz-raised); cursor: pointer; }
.agent-conn__toggle span { position: absolute; top: 50%; left: var(--bz-space-1); width: var(--bz-space-3); height: var(--bz-space-3); border-radius: var(--bz-r-pill); background: var(--bz-fg-mid); transform: translateY(-50%); transition: left var(--bz-dur-fast) var(--bz-ease), background var(--bz-dur-fast) var(--bz-ease); }
.agent-conn__toggle[aria-checked="true"] { border-color: var(--bz-accent); background: var(--bz-accent); }
.agent-conn__toggle[aria-checked="true"] span { left: calc(100% - var(--bz-space-1) - var(--bz-space-3)); background: var(--bz-canvas); }
.agent-conn__toggle:focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; }
.agent-conn__toggle:disabled { opacity: 0.5; cursor: default; }
.agent-conn__lead, .agent-conn__muted { margin: 0; max-width: 72ch; color: var(--bz-fg-mid); font-size: var(--bz-type-body); line-height: var(--bz-leading-body); }
.agent-conn__error { margin: 0; color: var(--bz-danger); font-size: var(--bz-type-body); line-height: var(--bz-leading-body); }
.agent-conn__access { display: grid; gap: var(--bz-space-3); margin: 0; padding: var(--bz-space-4); border: 1px solid var(--bz-border); border-radius: var(--bz-r-md); background: var(--bz-panel); }
.agent-conn__access > div { display: grid; gap: var(--bz-space-1); min-width: 0; }
.agent-conn__access dt { color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.agent-conn__access dd { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); align-items: center; margin: 0; min-width: 0; }
.agent-conn__access code { padding: var(--bz-space-1) var(--bz-space-2); border-radius: var(--bz-r-sm); background: var(--bz-canvas); color: var(--bz-fg); font-family: var(--bz-font-mono); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); overflow-wrap: anywhere; }
.agent-conn__token { min-width: 0; max-width: 100%; }
.agent-conn__copy { padding: 0; border: 0; background: none; color: var(--bz-accent); font: inherit; font-size: var(--bz-type-label); line-height: var(--bz-leading-label); cursor: pointer; }
.agent-conn__copy:hover { text-decoration: underline; text-underline-offset: var(--bz-space-1); }
.agent-conn__copy:focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; border-radius: var(--bz-r-pill); }
.agent-conn__rule { display: flex; gap: var(--bz-space-2); align-items: flex-start; margin: 0; max-width: 72ch; font-size: var(--bz-type-body); line-height: var(--bz-leading-body); color: var(--bz-fg); }
.agent-conn__rule .material-symbols-outlined { font-size: var(--bz-type-18); }
.agent-conn__rule.is-served .material-symbols-outlined { color: var(--bz-accent); }
.agent-conn__rule.is-kept .material-symbols-outlined { color: var(--bz-success); }
.agent-conn__sub { margin: var(--bz-space-2) 0 0; color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); font-weight: var(--bz-weight-strong); }
.agent-conn__calls { display: grid; gap: 0; margin: 0; padding: 0; list-style: none; }
.agent-conn__calls li { display: grid; grid-template-columns: minmax(8rem, auto) minmax(0, 1fr) auto auto; grid-template-areas: "when what client count"; gap: var(--bz-space-2) var(--bz-space-4); align-items: baseline; padding: var(--bz-space-2) 0; border-bottom: 1px solid var(--bz-border); font-size: var(--bz-type-body); line-height: var(--bz-leading-body); }
.agent-conn__when { grid-area: when; }
.agent-conn__client { grid-area: client; }
.agent-conn__when, .agent-conn__client { color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); font-variant-numeric: tabular-nums; }
.agent-conn__what { grid-area: what; min-width: 0; color: var(--bz-fg); overflow-wrap: anywhere; }
.agent-conn__count { grid-area: count; justify-self: end; padding: 0 var(--bz-space-2); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-pill); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); white-space: nowrap; }
.agent-conn__count.is-served { border-color: var(--bz-accent); color: var(--bz-accent); }
.agent-conn__count.is-withheld { color: var(--bz-fg-mid); }
@media (max-width: 760px) {
  .agent-conn__calls li { grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "what count" "when client"; gap: var(--bz-space-1) var(--bz-space-3); }
  .agent-conn__client { justify-self: end; }
}
</style>
