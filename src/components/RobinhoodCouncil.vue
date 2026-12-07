<template>
  <!-- Every label comes from the catalog (`robinhoodScreen.*`): the phrase bridge for older screens stays out. -->
  <section class="rh" data-i18n-skip>
    <!-- Where the connection stands, and what connecting does before it is done. -->
    <header class="rh-head">
      <div class="rh-head__text">
        <p v-tip="$t('robinhoodScreen.stateTip')" class="rh-state" :class="`is-${state.status}`" role="status" tabindex="0">
          <span v-if="waiting" class="material-symbols-outlined rh-spin" aria-hidden="true">progress_activity</span>
          <span v-else class="rh-state__dot" aria-hidden="true"></span>
          <strong>{{ statusLabel }}</strong>
        </p>
        <p class="rh-now">{{ nowText }}</p>
        <!-- Said before the connection is made; once connected, the run button and the parameters field say where a call goes. -->
        <p v-if="state.status !== 'connected'" class="rh-note">{{ $t('robinhoodScreen.networkNote') }}</p>
      </div>
      <button
        v-if="state.status !== 'connected'"
        v-tip="$t('robinhoodScreen.connectTip')"
        type="button"
        class="bz-btn bz-btn--primary"
        :disabled="busy || running || !desktopAvailable"
        :aria-busy="busy"
        @click="connect"
      >
        <span class="material-symbols-outlined" aria-hidden="true">link</span>
        {{ $t('robinhoodScreen.connect') }}
      </button>
      <button v-else v-tip="$t('robinhoodScreen.disconnectTip')" type="button" class="bz-btn bz-btn--ghost" :disabled="busy || running" :aria-busy="busy" @click="disconnect">
        <span class="material-symbols-outlined" aria-hidden="true">link_off</span>
        {{ $t('robinhoodScreen.disconnect') }}
      </button>

      <dl v-if="state.tools.length" class="rh-figures">
        <div v-for="figure in figures" :key="figure.key" v-tip="$t(figure.tip)" class="rh-figure" tabindex="0">
          <dd><b class="bz-metric">{{ figure.value }}</b></dd>
          <dt>{{ $t(figure.key) }}</dt>
        </div>
      </dl>
    </header>

    <!-- Said in the screen's language; the connector's own words wait in the tooltip. -->
    <p v-if="alert" v-tip="alert.detail" class="rh-alert" role="alert" :tabindex="alert.detail ? 0 : null">
      <span class="material-symbols-outlined" aria-hidden="true">error</span>
      <span>{{ alert.text }}</span>
    </p>

    <p v-if="!state.tools.length" class="rh-empty">{{ $t('robinhoodScreen.toolsEmpty') }}</p>

    <div v-else class="rh-console">
      <div class="rh-column">
        <!-- The tool to run, with its parameters. -->
        <section class="rh-section">
          <h3>{{ $t('robinhoodScreen.sectionTool') }}</h3>
          <div class="rh-section__body">
            <div class="rh-field">
              <label for="rh_tool">{{ $t('robinhoodScreen.toolLabel') }}</label>
              <select id="rh_tool" v-model="selectedToolName" v-tip="$t('robinhoodScreen.fieldTip')" class="rh-input" :disabled="running">
                <option value="" disabled>{{ $t('robinhoodScreen.toolPlaceholder') }}</option>
                <option v-for="tool in state.tools" :key="tool.name" :value="tool.name">
                  {{ humanize(tool.name) }}
                </option>
              </select>
              <small v-if="selectedTool"><code>{{ selectedTool.name }}</code><template v-if="selectedTool.description"> · {{ selectedTool.description }}</template></small>
            </div>
            <p v-if="selectedTool" class="rh-class" :class="{ 'is-change': requiresApproval }" data-tour="rh-tool-class">
              <span v-tip="$t('robinhoodScreen.classTip')" class="rh-class__mark" tabindex="0">
                <span class="material-symbols-outlined" aria-hidden="true">{{ requiresApproval ? 'edit_square' : 'visibility' }}</span>
                <strong>{{ classLabel(selectedTool.classification) }}</strong>
              </span>
              <span>{{ classReason(selectedTool) }}</span>
            </p>
            <details class="rh-classes">
              <summary>{{ $t('robinhoodScreen.classesSummary') }} <b class="bz-metric">{{ state.tools.length }}</b></summary>
              <ul>
                <li v-for="tool in state.tools" :key="tool.name" :class="{ 'is-change': !callsWithoutConfirmation(tool.classification) }">
                  <span>{{ humanize(tool.name) }}</span><strong>{{ classLabel(tool.classification) }}</strong><small>{{ classReason(tool) }}</small>
                </li>
              </ul>
            </details>
            <div class="rh-field">
              <label for="rh_params">{{ $t('robinhoodScreen.paramsLabel') }}</label>
              <textarea
                id="rh_params"
                v-model="argumentsJson"
                v-tip="$t('robinhoodScreen.fieldTip')"
                class="rh-input rh-input--code"
                rows="8"
                spellcheck="false"
                autocomplete="off"
                :disabled="running"
                placeholder='{"symbol":"HOOD"}'
              ></textarea>
              <small>{{ $t('robinhoodScreen.paramsHelp') }}</small>
            </div>
          </div>
        </section>

        <!-- The confirmation step: asked for every tool not known to only read or review. -->
        <section class="rh-section">
          <h3>{{ $t('robinhoodScreen.sectionConfirm') }}</h3>
          <div class="rh-section__body">
            <label v-if="requiresApproval" class="rh-approval">
              <input v-model="approved" type="checkbox" />
              <span><strong>{{ $t('robinhoodScreen.confirmTitle') }}</strong><small>{{ $t('robinhoodScreen.confirmHelp') }}</small></span>
            </label>
            <div class="rh-actions">
              <span v-tip="$t('robinhoodScreen.policyTip')" class="rh-policy" :class="{ 'is-needed': requiresApproval && !approved }" tabindex="0">
                <span class="material-symbols-outlined" aria-hidden="true">{{ requiresApproval && !approved ? 'gpp_maybe' : 'verified_user' }}</span>
                {{ policyLabel }}
              </span>
              <button v-tip="runTip" type="button" class="bz-btn bz-btn--primary" :disabled="!canExecute" :aria-busy="running" @click="execute">
                <span class="material-symbols-outlined" :class="{ 'rh-spin': running }" aria-hidden="true">{{ running ? 'progress_activity' : requiresApproval ? 'check_circle' : 'play_arrow' }}</span>
                {{ running ? $t('robinhoodScreen.running') : requiresApproval ? $t('robinhoodScreen.confirmRun') : $t('robinhoodScreen.run') }}
              </button>
            </div>
          </div>
        </section>
      </div>

      <!-- What the tool answered, as the server returned it. -->
      <section class="rh-section rh-result" aria-live="polite">
        <h3>
          <span>{{ $t('robinhoodScreen.sectionResult') }}</span>
          <b v-if="lastRunAt" v-tip="$t('robinhoodScreen.resultTimeTip')" class="bz-metric" tabindex="0">{{ lastRunAt }}</b>
        </h3>
        <div class="rh-section__body">
          <pre v-if="result" tabindex="0">{{ result }}</pre>
          <p v-else class="rh-help">{{ $t('robinhoodScreen.resultEmpty') }}</p>
        </div>
      </section>
    </div>
  </section>
</template>

<script setup>
import { computed, onMounted, onUnmounted, reactive, ref, watch } from "vue";
import { callsWithoutConfirmation } from "../shared/brokerageTools.js";
import { i18n } from "../i18n/index.js";
import { vTip } from "../services/company/guide/tooltip.js";

const props = defineProps({
  locked: { type: Boolean, default: false },
});
const emit = defineEmits(['result-created']);
const state = reactive({ status: "disconnected", tools: [], error: null });
const busy = ref(false);
const running = ref(false);
const selectedToolName = ref("");
const argumentsJson = ref("{}");
const approved = ref(false);
const result = ref("");
const lastRunAt = ref("");
const desktopAvailable = Boolean(window.electronAPI?.robinhood);
let unsubscribe;

const selectedTool = computed(() => state.tools.find((tool) => tool.name === selectedToolName.value));
// Anything not known to be a read or a review needs the confirmation, as the main process enforces.
const requiresApproval = computed(() => !!selectedTool.value && !callsWithoutConfirmation(selectedTool.value.classification));
const t = (key, params) => i18n.t(key, params);
const STATE_KEYS = {
  disconnected: ["robinhoodScreen.stateDisconnected", "robinhoodScreen.nowDisconnected"],
  connecting: ["robinhoodScreen.stateConnecting", "robinhoodScreen.nowConnecting"],
  authorizing: ["robinhoodScreen.stateAuthorizing", "robinhoodScreen.nowAuthorizing"],
  connected: ["robinhoodScreen.stateConnected", "robinhoodScreen.nowConnected"],
  error: ["robinhoodScreen.stateError", "robinhoodScreen.nowError"],
};
const statusLabel = computed(() => STATE_KEYS[state.status] ? t(STATE_KEYS[state.status][0]) : state.status);
const nowText = computed(() => STATE_KEYS[state.status] ? t(STATE_KEYS[state.status][1]) : "");
// A turning mark only while something is awaited from the broker or from the person's browser.
const waiting = computed(() => busy.value || state.status === "connecting" || state.status === "authorizing");
// The class and its reason, worded from the codes the main process sends with each tool.
const classLabel = (classification) => t({ read: "robinhoodScreen.classRead", review: "robinhoodScreen.classReview" }[classification] || "robinhoodScreen.classChange");
const REASON_KEYS = { read_verb: "robinhoodScreen.reasonRead", review_verb: "robinhoodScreen.reasonReview", action_word: "robinhoodScreen.reasonAction", unknown_word: "robinhoodScreen.reasonUnknownWord", server_hint: "robinhoodScreen.reasonServerHint" };
const classReason = ({ classification, reason, word } = {}) => {
  if (REASON_KEYS[reason]) return t(REASON_KEYS[reason], { word });
  return callsWithoutConfirmation(classification) ? "" : t("robinhoodScreen.reasonUnrecognised");
};
const figures = computed(() => {
  const free = state.tools.filter((tool) => callsWithoutConfirmation(tool.classification)).length;
  return [
    { key: "robinhoodScreen.figureTools", tip: "robinhoodScreen.figureToolsTip", value: state.tools.length },
    { key: "robinhoodScreen.figureFree", tip: "robinhoodScreen.figureFreeTip", value: free },
    { key: "robinhoodScreen.figureConfirm", tip: "robinhoodScreen.figureConfirmTip", value: state.tools.length - free },
  ];
});
const policyLabel = computed(() => {
  if (props.locked) return t("robinhoodScreen.policyLocked");
  if (!selectedTool.value) return t("robinhoodScreen.policyNoTool");
  if (requiresApproval.value) return approved.value ? t("robinhoodScreen.policyApproved") : t("robinhoodScreen.policyNeeded");
  return t("robinhoodScreen.policyFree");
});
// Why the run is held back, or what it sends once it is not.
const runTip = computed(() => {
  if (props.locked) return t("robinhoodScreen.runTipLocked");
  if (state.status !== "connected") return t("robinhoodScreen.runTipDisconnected");
  if (!selectedTool.value) return t("robinhoodScreen.runTipNoTool");
  if (running.value) return t("robinhoodScreen.runTipRunning");
  if (requiresApproval.value && !approved.value) return t("robinhoodScreen.runTipConfirm");
  return t("robinhoodScreen.runTipReady");
});
const canExecute = computed(() =>
  state.status === "connected" &&
  !props.locked &&
  selectedTool.value &&
  !running.value &&
  (!requiresApproval.value || approved.value),
);

// What the connector says, matched to what the screen can say in the reader's language.
const KNOWN_ERRORS = [
  [/secure credential storage is unavailable/i, "robinhoodScreen.errorVault"],
  [/access_denied|authorization returned no code/i, "robinhoodScreen.errorAuthorization"],
  [/tool is unavailable or its schema changed/i, "robinhoodScreen.errorToolChanged"],
  [/fresh confirmation is required/i, "robinhoodScreen.errorConfirmAgain"],
  [/fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|EAI_AGAIN|network|timed? ?out/i, "robinhoodScreen.errorNetwork"],
];
// A failure the screen already words itself, and whether the last one came from a call or from the connection.
const errorWorded = ref(false);
const errorContext = ref("connection");
const screenError = (key) => Object.assign(new Error(t(key)), { screenText: true });
const fail = (cause, context) => {
  errorContext.value = context;
  errorWorded.value = Boolean(cause?.screenText);
  state.error = String(cause?.message || cause || "").trim() || t("robinhoodScreen.errorToolFailed");
};
const alert = computed(() => {
  const raw = String(state.error || "").trim();
  if (!raw) return null;
  if (errorWorded.value) return { text: raw, detail: null };
  const known = KNOWN_ERRORS.find(([pattern]) => pattern.test(raw));
  return { text: t(known ? known[1] : errorContext.value === "tool" ? "robinhoodScreen.errorToolFailed" : "robinhoodScreen.errorConnection"), detail: raw };
});

const humanize = (value) => String(value || "")
  .replace(/[_./:-]+/g, " ")
  .replace(/\b\w/g, (character) => character.toUpperCase());
// A state sent by the main process carries its own error, in the connector's words.
const apply = (next) => {
  if (next && "error" in next) { errorWorded.value = false; errorContext.value = "connection"; }
  Object.assign(state, next || {});
};
const connect = async () => {
  if (!desktopAvailable || busy.value || running.value) return;
  state.error = null;
  busy.value = true;
  try { apply(await window.electronAPI.robinhood.connect()); } catch (cause) { fail(cause, "connection"); } finally { busy.value = false; }
};
const disconnect = async () => {
  if (!desktopAvailable || busy.value || running.value) return;
  busy.value = true;
  try { apply(await window.electronAPI.robinhood.disconnect()); }
  catch (cause) { fail(cause, "connection"); }
  finally { busy.value = false; }
};
const execute = async () => {
  if (!canExecute.value) return;
  const toolName = selectedToolName.value;
  const needsApproval = requiresApproval.value;
  const onceApproved = approved.value;
  approved.value = false;
  state.error = null;
  running.value = true;
  try {
    let args;
    try { args = JSON.parse(argumentsJson.value || "{}"); } catch { throw screenError("robinhoodScreen.errorParamsJson"); }
    if (!args || Array.isArray(args) || typeof args !== 'object') throw screenError("robinhoodScreen.errorParamsObject");
    const response = await window.electronAPI.robinhood.callTool({
      name: toolName,
      arguments: args,
      approved: needsApproval ? onceApproved : false,
    });
    result.value = JSON.stringify(response, null, 2);
    if (!response || response.isError === true || response.success === false || response.error) throw response?.error ? new Error(String(response.error)) : screenError("robinhoodScreen.errorToolFailed");
    emit('result-created', { tool: toolName, arguments: args, result: response });
    lastRunAt.value = new Date().toLocaleTimeString(i18n.state.locale, { hour: "2-digit", minute: "2-digit" });
  } catch (cause) {
    fail(cause, "tool");
  } finally {
    approved.value = false;
    running.value = false;
  }
};

watch(() => state.tools, (tools) => {
  if (!tools.some((tool) => tool.name === selectedToolName.value)) {
    selectedToolName.value = tools[0]?.name || "";
  }
}, { deep: true });
watch([selectedToolName, argumentsJson], () => {
  approved.value = false;
  result.value = "";
}, { flush: "sync" });
onMounted(async () => {
  if (!desktopAvailable) { fail(screenError("robinhoodScreen.errorNoDesktop"), "connection"); return; }
  try {
    apply(await window.electronAPI.robinhood.status());
    unsubscribe = window.electronAPI.robinhood.onState(apply);
  } catch (cause) { fail(cause, "connection"); }
});
onUnmounted(() => unsubscribe?.());
</script>


<style scoped>
/* One page: where the connection stands, the tool and its parameters, the confirmation, the result.
   Unframed sections under hairlines; sizes, spacing and weights come from the roles in tokens.css. */
.rh, .rh * { box-sizing: border-box; }
.rh { container-type: inline-size; display: grid; gap: 0; min-width: 0; color: var(--bz-fg); text-align: start; font-size: var(--bz-type-body); line-height: var(--bz-leading-body); }
.rh :where(p, h3, dl, dd, ul, pre) { margin: 0; padding: 0; }
.rh ul { list-style: none; }
.rh .material-symbols-outlined { font-size: var(--bz-type-20); flex: none; }
.rh .bz-btn { width: auto; flex: none; }
.rh :is(.bz-btn, .rh-input, summary, pre, [tabindex="0"]):focus-visible, .rh-approval input:focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; border-radius: var(--bz-r-sm); }

/* Head. Sections sit 32px apart (48px before the console on wide views); groups inside one 24px. */
.rh-head { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--bz-space-5); align-items: start; }
.rh-head__text { display: grid; gap: var(--bz-space-2); min-width: 0; justify-items: start; }
.rh-state { display: inline-flex; align-items: center; gap: var(--bz-space-2); --rh-tone: var(--bz-fg-low); }
.rh-state strong { font-size: var(--bz-type-section-title); line-height: var(--bz-leading-section-title); font-weight: var(--bz-weight-strong); }
.rh-state.is-connected { --rh-tone: var(--bz-success); }
.rh-state.is-error { --rh-tone: var(--bz-danger); }
.rh-state__dot { flex: none; width: var(--bz-space-2); height: var(--bz-space-2); border-radius: 50%; background: var(--rh-tone); }
.rh-state.is-disconnected .rh-state__dot { background: none; border: 1px solid var(--rh-tone); }
.rh-state .material-symbols-outlined { color: var(--bz-accent); }
.rh-now { color: var(--bz-fg-mid); font-size: var(--bz-type-reading); line-height: var(--bz-leading-reading); overflow-wrap: anywhere; }
.rh-note { max-width: var(--bz-measure); color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-body); overflow-wrap: anywhere; }

/* Figures side by side, no frame around them. */
.rh-figures { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
.rh-figure { display: flex; flex-direction: column; gap: var(--bz-space-1); min-width: 0; padding: 0 var(--bz-space-5); border-left: 1px solid var(--bz-border); }
.rh-figure:first-child { padding-left: 0; border-left: 0; }
.rh-figure dd b { font-size: var(--bz-type-metric); line-height: var(--bz-leading-metric); color: var(--bz-fg); }
.rh-figure dt { font-size: var(--bz-type-label); line-height: var(--bz-leading-label); color: var(--bz-fg-mid); overflow-wrap: anywhere; }

/* What went wrong, said once. */
.rh-alert { margin-top: var(--bz-space-6); display: flex; gap: var(--bz-space-3); align-items: flex-start; padding: var(--bz-space-2) var(--bz-space-4); border-left: 2px solid var(--bz-danger); border-radius: 0 var(--bz-r-sm) var(--bz-r-sm) 0; background: var(--bz-danger-soft); overflow-wrap: anywhere; }
.rh-alert .material-symbols-outlined { color: var(--bz-danger); }
.rh-empty { margin-top: var(--bz-space-7); max-width: var(--bz-measure); color: var(--bz-fg-mid); }

/* The console: the form on one column, the answer on the other. */
.rh-console { margin-top: var(--bz-space-6); display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--bz-space-6) var(--bz-space-7); align-items: start; }
.rh-column { display: grid; gap: var(--bz-space-6); min-width: 0; }
/* A section: its title 12px over what it names, the fields inside 16px apart. */
.rh-section { display: grid; gap: var(--bz-space-3); align-content: start; min-width: 0; }
.rh-section__body { display: grid; gap: var(--bz-space-4); align-content: start; min-width: 0; }
.rh-section h3 { display: flex; gap: var(--bz-space-3); align-items: baseline; justify-content: space-between; font-family: var(--bz-font-body); font-size: var(--bz-type-item-title); line-height: var(--bz-leading-item-title); font-weight: var(--bz-weight-strong); color: var(--bz-fg); }
.rh-section h3 .bz-metric { font-size: var(--bz-type-metric-dense); line-height: var(--bz-leading-metric); color: var(--bz-fg); }
.rh-help { max-width: var(--bz-measure); color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-body); overflow-wrap: anywhere; }

/* Fields */
.rh-field { display: grid; gap: var(--bz-space-2); min-width: 0; }
.rh-field > label { font-size: var(--bz-type-label); line-height: var(--bz-leading-label); color: var(--bz-fg-mid); }
.rh-field > small { font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); color: var(--bz-fg-mid); overflow-wrap: anywhere; }
.rh-field code { font-family: var(--bz-font-mono); color: var(--bz-fg); background: none; padding: 0; font-size: inherit; }
.rh-input { width: 100%; min-width: 0; min-height: 40px; padding: var(--bz-space-2) var(--bz-space-3); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-sm); background: var(--bz-bg); color: var(--bz-fg); font: inherit; }
.rh-input::placeholder { color: var(--bz-fg-low); }
.rh-input--code { min-height: 160px; resize: vertical; font-family: var(--bz-font-mono); font-size: var(--bz-type-label); line-height: var(--bz-leading-body); }

/* How the chosen tool is treated, and the same for every tool. */
.rh-class { display: grid; gap: var(--bz-space-1); font-size: var(--bz-type-label); line-height: var(--bz-leading-body); color: var(--bz-fg-mid); overflow-wrap: anywhere; }
.rh-class__mark { display: inline-flex; gap: var(--bz-space-2); align-items: center; justify-self: start; color: var(--bz-fg); }
.rh-class__mark strong { font-weight: var(--bz-weight-strong); }
.rh-class__mark .material-symbols-outlined { font-size: var(--bz-type-18); color: var(--bz-success); }
.rh-class.is-change .rh-class__mark .material-symbols-outlined { color: var(--bz-warning); }
.rh-classes { font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.rh-classes summary { cursor: pointer; color: var(--bz-fg-mid); justify-self: start; }
.rh-classes summary .bz-metric { color: var(--bz-fg); }
.rh-classes li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--bz-space-1) var(--bz-space-3); padding: var(--bz-space-3) 0; border-bottom: 1px solid var(--bz-border); overflow-wrap: anywhere; }
.rh-classes li strong { font-weight: var(--bz-weight-regular); color: var(--bz-fg-mid); }
.rh-classes li.is-change strong { font-weight: var(--bz-weight-strong); color: var(--bz-fg); }
.rh-classes li small { grid-column: 1 / -1; color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); }

/* The confirmation step */
.rh-approval { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: var(--bz-space-3); align-items: start; padding-left: var(--bz-space-3); border-left: 2px solid var(--bz-warning); cursor: pointer; }
.rh-approval input { width: 18px; height: 18px; margin: 0; margin-top: var(--bz-space-1); accent-color: var(--bz-accent); }
.rh-approval strong, .rh-approval small { display: block; }
.rh-approval strong { font-weight: var(--bz-weight-strong); }
.rh-approval small { color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-body); }
.rh-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--bz-space-3) var(--bz-space-4); }
.rh-policy { display: inline-flex; align-items: center; gap: var(--bz-space-2); min-width: 0; color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.rh-policy .material-symbols-outlined { font-size: var(--bz-type-18); color: var(--bz-fg-low); }
.rh-policy.is-needed .material-symbols-outlined { color: var(--bz-warning); }

/* The answer, as returned. */
.rh-result pre { max-height: 560px; overflow: auto; background: none; color: var(--bz-fg); font-family: var(--bz-font-mono); font-size: var(--bz-type-label); line-height: var(--bz-leading-body); white-space: pre-wrap; overflow-wrap: anywhere; }

.rh-spin { animation: rh-turn 1s linear infinite; }
@keyframes rh-turn { to { transform: rotate(360deg); } }

@container (min-width: 1100px) {
  .rh-console { margin-top: var(--bz-space-7); }
}
@container (max-width: 900px) {
  .rh-console { grid-template-columns: minmax(0, 1fr); }
}
@container (max-width: 620px) {
  .rh-head { grid-template-columns: minmax(0, 1fr); }
  .rh-head > .bz-btn { justify-self: start; }
  .rh-figure { padding: 0 var(--bz-space-3); }
  .rh-actions .bz-btn { flex: 1 1 auto; }
}
@media (prefers-reduced-motion: reduce) {
  .rh-spin { animation: none; }
}
</style>
