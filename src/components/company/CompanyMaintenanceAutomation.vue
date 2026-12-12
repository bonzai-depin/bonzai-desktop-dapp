<script setup>
import { ref, reactive, computed, watch, onMounted } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationText, operationError } from "../../i18n/operations.js";
import "./company-brief.css";
import SecondStep from "./SecondStep.vue";
import { vTip } from "../../services/company/guide/tooltip.js";
import * as gmao from "../../services/company/gmao.js";
import { policySentence } from "../../services/company/maintenanceCopy.js";
import { POLICY_RULES, readInstruction } from "../../shared/maintenancePolicies.js";
import { ROUTE_DOCUMENT_TYPES } from "../../shared/mailRouting.js";
import { slotWords } from "../../shared/proposalDay.js";

/**
 * What the team may do without asking, as the owner stated it: which records it files alone, which
 * standing instructions it checks, where incoming mail goes, and which register layouts it has
 * learned. Every rule is a fixed code read back as a sentence; none is interpreted by a model.
 */
const props = defineProps({
  companyId: { type: String, required: true },
  clients: { type: Array, default: () => [] },
  // The team's clock, as the maintenance view reads it. None: the device's.
  timeZone: { type: String, default: "" },
});
const emit = defineEmits(["changed"]);
const ui = (source, params) => operationText(source, i18n.state.locale, params);
const intake = () => window.electronAPI.db.companyIntake;
const autonomy = ref([]), policies = ref([]), routes = ref([]), layouts = ref([]), actionAutonomy = ref([]);
const digest = ref(null);
// The connected calendar the team writes planned visits in, once the owner said so (repos/gmaoCalendar.js).
const calendar = ref(null), cal = reactive({ connectorId: "", calendarId: "", allow: false });
const t = (key, params) => i18n.t(`companyScreen.${key}`, params);
const counted = (forms, count) => { const v = String(forms).split(" | "); return v[Number(count) === 1 ? 0 : Math.min(1, v.length - 1)]; };
const loading = ref(true), busy = ref(false), error = ref(""), notice = ref(""), owner = ref("");
// Taking something back (a filing, a permission) is a second step under the owner's name, as in the brief: one is
// open at a time, and it carries nothing out until the name is written.
const armed = ref("");
const arm = (key) => { armed.value = armed.value === key ? "" : key; };
const nameFirst = computed(() => (owner.value.trim() ? "" : i18n.t("companyScreen.approvalNameFirst")));

async function load() {
  try {
    [autonomy.value, policies.value, routes.value, layouts.value, actionAutonomy.value] = await Promise.all([
      intake().autonomy(props.companyId),
      gmao.automation(props.companyId, "policies"),
      gmao.automation(props.companyId, "mailRoutes"),
      gmao.automation(props.companyId, "layouts"),
      // A window opened before this build has no such call yet: the rest of the settings still load.
      typeof window.electronAPI.db.gmao.actions === "function" ? gmao.actions(props.companyId, "autonomy") : [],
    ]);
    digest.value = typeof window.electronAPI.db.gmao.digest === "function" ? await gmao.digest(props.companyId) : null;
    calendar.value = typeof window.electronAPI.db.gmao.calendar === "function" ? await gmao.calendar(props.companyId, "state") : null;
  } catch (e) {
    error.value = operationError(e, i18n.state.locale);
  } finally {
    loading.value = false;
  }
}
onMounted(load);
watch(() => props.companyId, load);
// The morning digest is a notification on this computer; the language is the one in use when it is turned on.
const setDigest = (enabled) => run(async () => { digest.value = await gmao.digest(props.companyId, { enabled, locale: i18n.state.locale }); }, enabled ? ui("Activé. Un résumé vous sera notifié chaque matin où quelque chose attend.") : ui("Résumé du matin arrêté."));
async function run(fn, done) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  notice.value = "";
  try {
    await fn();
    notice.value = done;
    armed.value = "";
    emit("changed");
  } catch (e) {
    error.value = operationError(e, i18n.state.locale);
  } finally {
    busy.value = false;
    await load();
  }
}
// The day something was decided, where the team is: read on the device's clock, an instruction turned on at 22:00 on
// the 14th in Fort-de-France was "turned on the 15th" on a computer in Paris.
const day = (ms) => slotWords(ms, i18n.state.locale, props.timeZone, { day: "numeric", month: "long", year: "numeric" }, false) ?? "";
const accountName = (a) => a?.account || a?.label || t("calendarAccountUnnamed");
const calendarAccount = computed(() => { const s = calendar.value, list = s?.accounts || []; return list.find((a) => a.id === (s?.link?.connectorId || cal.connectorId)) || (!s?.link && list.length === 1 ? list[0] : null); });
// What is still missing before the instruction can be given; the button says it and carries nothing out until then.
const calendarBlocked = computed(() => (!owner.value.trim() ? t("approvalNameFirst") : !calendarAccount.value ? t("calendarChooseFirst") : !cal.allow ? t("calendarAllowFirst") : ""));
const enableCalendar = () => { if (!calendarBlocked.value) run(async () => { await gmao.calendar(props.companyId, "save", { connectorId: calendarAccount.value.id, calendarId: cal.calendarId, approvedBy: owner.value.trim(), confirmed: true }); Object.assign(cal, { connectorId: "", calendarId: "", allow: false }); }, t("calendarSaved")); };
const stopCalendar = () => run(() => gmao.calendar(props.companyId, "remove", { approvedBy: owner.value.trim(), confirmed: true }), t("calendarStopped"));

// ── Automatic filing ─────────────────────────────────────────────────────────
const kindLabel = (kind) => ({ client: ui("Clients"), site: ui("Sites"), equipment: ui("Équipements"), work_order: ui("Demandes d’intervention reçues par une règle de tri du courrier") })[kind] || kind;
const allow = ref("");
const enable = (k) => run(() => intake().setAutonomy(props.companyId, { kind: k.kind, enabled: true, confirmed: true, approvedBy: owner.value }), ui("Classement automatique activé. Chaque classement reste annulable depuis le point du jour."));
const disable = (k) => run(() => intake().setAutonomy(props.companyId, { kind: k.kind, enabled: false, approvedBy: owner.value }), ui("Classement automatique désactivé. Les propositions attendent de nouveau votre revue."));
const undo = (f) => run(() => intake().undoAction(props.companyId, { actionId: f.actionId, confirmed: true, decidedBy: owner.value }), ui("Classement annulé. La proposition attend de nouveau votre revue, et le classement automatique est désactivé pour cette catégorie."));

// ── Standing policies ────────────────────────────────────────────────────────
const sentence = ref(""), unread = ref(false);
const policy = reactive({ rule: "acknowledge_within", hours: 4, days: 2, clientId: "", confirmed: false, act: false });
const RULES = Object.keys(POLICY_RULES);
const ruleLabel = (rule) => ({ acknowledge_within: ui("Délai de prise en compte"), schedule_within: ui("Délai de planification"), preventive_within_month: ui("Préventif dans le mois"), announce_before: ui("Annonce de la visite") })[rule];
const policyParams = computed(() => { const unit = POLICY_RULES[policy.rule].unit; return { ...(unit ? { [unit]: Number(policy[unit]) } : {}), ...(policy.act ? { act: true } : {}) }; });
// What an instruction prepares when it is told to act, in the owner's words.
const actSentence = (rule) => ({ acknowledge_within: ui("L’équipe prépare l’accusé de réception ; vous l’approuvez dans le point du jour."), schedule_within: ui("L’équipe propose un créneau ; vous le retenez dans le point du jour."), preventive_within_month: ui("L’équipe propose une date de visite dans le mois ; vous la retenez dans le point du jour."), announce_before: ui("L’équipe prépare l’annonce de la visite ; vous l’approuvez dans le point du jour.") })[rule];
const setActing = (p, act) => run(() => gmao.automation(props.companyId, "savePolicy", { id: p.id, rule: p.rule, params: { ...p.params, act }, clientId: p.clientId || null, approvedBy: owner.value, confirmed: true }), act ? ui("La consigne prépare désormais l’action pour les demandes reçues à partir de maintenant.") : ui("La consigne signale seulement. Les propositions en attente sont retirées."));
const policyValid = computed(() => { const spec = POLICY_RULES[policy.rule], n = Number(policy[spec.unit]); return !spec.unit || (Number.isInteger(n) && n >= spec.min && n <= spec.max); });
const clientName = (id) => props.clients.find((c) => c.id === id)?.name || ui("Client supprimé");
const scope = (id) => (id ? ui("Pour {client}", { client: clientName(id) }) : ui("Pour tous les clients"));
// The words of the sentence that no rule carries: said to the owner, never dropped in silence.
const unusedWords = ref([]);
function readSentence() {
  const read = readInstruction(sentence.value, props.clients);
  unread.value = !read;
  unusedWords.value = read?.unused || [];
  if (!read) return;
  policy.rule = read.policy.rule;
  Object.assign(policy, read.policy.params);
  // The sentence is read whole: the client it names and its request to prepare the action too.
  policy.clientId = read.clientId;
  policy.act = read.act;
  policy.confirmed = false;
}
const savePolicy = () =>
  run(async () => {
    await gmao.automation(props.companyId, "savePolicy", { rule: policy.rule, params: policyParams.value, clientId: policy.clientId || null, approvedBy: owner.value, confirmed: policy.confirmed });
    sentence.value = "";
    unusedWords.value = [];
    policy.confirmed = policy.act = false;
  }, ui("Consigne enregistrée. Les écarts apparaissent dans le point du jour."));

// ── Actions that go without asking ───────────────────────────────────────────
const ACTION_LABEL = (kind) => ({ acknowledge: ui("Accusés de réception"), slot: ui("Créneaux des demandes correctives"), visit: ui("Dates des visites préventives"), announce: ui("Annonces de visite"), followup_offer: ui("Propositions de suite au client") })[kind] || kind;
const standing = reactive({ kind: "slot", clientId: "", confirmed: false });
const enableStanding = () =>
  run(async () => {
    await gmao.actions(props.companyId, "setAutonomy", { kind: standing.kind, clientId: standing.clientId || null, enabled: true, confirmed: standing.confirmed, approvedBy: owner.value });
    standing.confirmed = false;
  }, ui("Activé. Ce type d’action se fait désormais sans vous consulter ; vous pouvez l’arrêter dans les réglages."));
const stopStanding = (k, s) => run(() => gmao.actions(props.companyId, "setAutonomy", { kind: k.kind, clientId: s.clientId || null, enabled: false, approvedBy: owner.value }), ui("Arrêté. Ce type d’action attend de nouveau votre accord."));
// A standing instruction, a mail route and a learned layout are each removed in a second step, under the owner's
// name, which main checks and the log keeps: a route and a layout went at one click, the instruction with no name.
const removePolicy = (p) => run(() => gmao.automation(props.companyId, "removePolicy", { id: p.id, confirmed: true, decidedBy: owner.value }), ui("Consigne supprimée."));

// ── Mail routes ──────────────────────────────────────────────────────────────
const CONDITIONS = ["sender", "senderDomain", "recipient", "subjectContains", "folder"];
const route = reactive({ sender: "", senderDomain: "", recipient: "", subjectContains: "", folder: "", action: "import", documentType: "other", mode: "current", confirmed: false });
const conditionLabel = (key) => ({ sender: ui("Expéditeur"), senderDomain: ui("Domaine de l’expéditeur"), recipient: ui("Destinataire"), subjectContains: ui("Objet contenant"), folder: ui("Dossier de la boîte") })[key];
const typeLabel = (type) => ({ request: ui("Demande"), report: ui("Compte-rendu"), quote: ui("Devis"), order: ui("Bon de commande"), invoice: ui("Facture"), other: ui("Autre document") })[type] || type;
const routeConditions = (r) => CONDITIONS.filter((key) => r.conditions[key]).map((key) => t("labelValue", { label: conditionLabel(key), value: r.conditions[key] })).join(" · ");
const routeOutcome = (r) =>
  r.outcome.action === "ignore"
    ? ui("Non importé")
    : r.outcome.mode === "historical"
      ? ui("Importé en historique · {type}", { type: typeLabel(r.outcome.documentType) })
      : ui("Importé · {type}", { type: typeLabel(r.outcome.documentType) });
const routeFilled = computed(() => CONDITIONS.some((key) => route[key].trim()));
const routeInput = (r) => ({ id: r.id, position: r.position, conditions: r.conditions, outcome: r.outcome, enabled: r.enabled, confirmed: true });
const saveRoute = () =>
  run(async () => {
    await gmao.automation(props.companyId, "saveMailRoute", {
      conditions: Object.fromEntries(CONDITIONS.map((key) => [key, route[key]])),
      outcome: { action: route.action, documentType: route.documentType, mode: route.mode },
      confirmed: route.confirmed,
    });
    Object.assign(route, { sender: "", senderDomain: "", recipient: "", subjectContains: "", folder: "", confirmed: false });
  }, ui("Règle enregistrée. Elle s’applique aux prochains messages relevés."));
const removeRoute = (r) => run(() => gmao.automation(props.companyId, "removeMailRoute", { id: r.id, confirmed: true, decidedBy: owner.value }), ui("Règle supprimée."));
// The first matching route decides, so order is part of the rule.
const moveUp = (index) =>
  run(async () => {
    const a = routes.value[index], b = routes.value[index - 1];
    await gmao.automation(props.companyId, "saveMailRoute", { ...routeInput(a), position: b.position });
    await gmao.automation(props.companyId, "saveMailRoute", { ...routeInput(b), position: a.position });
  }, ui("Ordre modifié."));

// ── Learned layouts ──────────────────────────────────────────────────────────
const roleLabel = (role) => (role === "preventive" ? ui("Campagne préventive") : ui("Registre correctif"));
const removeLayout = (l) => run(() => gmao.automation(props.companyId, "removeLayout", { id: l.id, confirmed: true, decidedBy: owner.value }), ui("Mise en page oubliée. Les prochains classeurs de ce modèle vous seront de nouveau présentés."));
</script>

<template>
  <section class="auto company-screen" data-i18n-skip :aria-busy="loading">
    <header>
      <p class="ops-overline">{{ ui("AUTOMATISATION") }}</p>
      <h3>{{ ui("Ce que l’équipe fait sans vous demander") }}</h3>
      <p class="auto-sub">{{ ui("Rien n’est automatique tant que vous ne l’avez pas autorisé ici. Les envois aux clients, les achats et la facturation attendent toujours votre accord.") }}</p>
    </header>
    <label class="auto-field auto-owner">{{ ui("Votre nom") }}<input v-model="owner" type="text" maxlength="120" autocomplete="name" /><small>{{ ui("Inscrit au journal avec chaque autorisation.") }}</small></label>
    <p v-if="error" class="auto-error" role="alert">{{ error }}</p>
    <p v-if="notice" class="auto-notice" role="status">{{ notice }}</p>
    <p v-if="loading" class="auto-sub">{{ ui("Chargement…") }}</p>

    <template v-else>
      <article class="auto-card">
        <h4>{{ ui("Classement automatique") }}</h4>
        <p class="auto-sub">{{ ui("Proposé après {needed} confirmations de suite sans correction : fiches clients, sites et équipements, et demandes d’intervention arrivées par une de vos règles de tri du courrier. Une demande classée seule n’informe pas le client. Les messages, les achats et les factures attendent toujours votre accord.", { needed: autonomy[0]?.needed || 20 }) }}</p>
        <ul class="auto-list">
          <li v-for="k in autonomy" :key="k.kind" class="auto-row">
            <div class="auto-row__main">
              <strong>{{ kindLabel(k.kind) }}</strong>
              <small v-if="k.enabled">{{ ui("Activé le {date} par {name}", { date: day(k.enabledAt), name: k.enabledBy }) }}</small>
              <small v-else>{{ ui("{streak} confirmation(s) de suite sur {needed}", k) }}</small>
            </div>
            <button v-if="k.enabled" class="bz-btn bz-btn--ghost" :disabled="busy" :aria-expanded="armed === 'off:' + k.kind" @click="arm('off:' + k.kind)">{{ ui("Désactiver") }}</button>
            <SecondStep v-if="k.enabled && armed === 'off:' + k.kind" class="auto-second" :busy="busy" :label="$t('companyScreen.takeBackFilingOff')" :note="$t('companyScreen.takeBackFilingOffNote')" :blocked="nameFirst" @confirm="disable(k)" @cancel="armed = ''">
              <label class="brief-field">{{ $t("companyScreen.ownerName") }}<input v-model="owner" type="text" maxlength="120" /></label>
            </SecondStep>
            <template v-else-if="k.offered">
              <label class="auto-check"><input type="checkbox" :checked="allow === k.kind" @change="allow = $event.target.checked ? k.kind : ''" /><span>{{ ui("J’autorise le classement automatique de cette catégorie.") }}</span></label>
              <button class="bz-btn bz-btn--primary" :disabled="busy || !owner.trim() || allow !== k.kind" @click="enable(k)">{{ ui("Activer") }}</button>
            </template>
            <ul v-if="k.filed.length" class="auto-filed">
              <li v-for="f in k.filed" :key="f.actionId">
                <span>{{ f.title }} <small>· {{ day(f.decidedAt) }}</small></span>
                <button class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy" :aria-expanded="armed === 'undo:' + f.actionId" @click="arm('undo:' + f.actionId)">{{ ui("Annuler ce classement") }}</button>
                <SecondStep v-if="armed === 'undo:' + f.actionId" class="auto-second" :busy="busy" :label="$t('companyScreen.takeBackFiling')" :note="$t('companyScreen.takeBackFilingNote')" :blocked="nameFirst" @confirm="undo(f)" @cancel="armed = ''">
                  <label class="brief-field">{{ $t("companyScreen.ownerName") }}<input v-model="owner" type="text" maxlength="120" /></label>
                </SecondStep>
              </li>
            </ul>
          </li>
        </ul>
      </article>

      <article class="auto-card">
        <h4>{{ ui("Consignes permanentes") }}</h4>
        <p class="auto-sub">{{ ui("Une consigne est une règle fixe et un nombre. Elle signale les interventions qui s’en écartent. Si vous le demandez, elle prépare aussi l’action — l’accusé de réception, le créneau, la date de visite — que vous décidez dans le point du jour.") }}</p>
        <ul v-if="policies.length" class="auto-list">
          <li v-for="p in policies" :key="p.id" class="auto-row">
            <div class="auto-row__main"><strong>{{ policySentence(ui, p) }}</strong><small>{{ scope(p.clientId) }} · {{ ui("Approuvée par {name}", { name: p.approvedBy }) }}</small><small>{{ p.params.act ? actSentence(p.rule) : ui("Signale seulement.") }}</small></div>
            <button class="bz-btn bz-btn--ghost" :disabled="busy || !owner.trim()" @click="setActing(p, !p.params.act)">{{ p.params.act ? ui("Seulement signaler") : ui("Préparer l’action") }}</button>
            <button class="bz-btn bz-btn--ghost" :disabled="busy" :aria-expanded="armed === 'policy:' + p.id" @click="arm('policy:' + p.id)">{{ ui("Supprimer") }}</button>
            <SecondStep v-if="armed === 'policy:' + p.id" class="auto-second" :busy="busy" :label="$t('companyScreen.removeInstruction')" :note="$t('companyScreen.removeInstructionNote')" :blocked="nameFirst" @confirm="removePolicy(p)" @cancel="armed = ''">
              <label class="brief-field">{{ $t("companyScreen.ownerName") }}<input v-model="owner" type="text" maxlength="120" /></label>
            </SecondStep>
          </li>
        </ul>
        <p v-else class="auto-empty">{{ ui("Aucune consigne. L’équipe applique seulement les délais de vos contrats.") }}</p>
        <form class="auto-form" @submit.prevent="savePolicy">
          <label class="auto-field auto-field--wide">{{ ui("Écrivez la consigne") }}
            <span class="auto-inline"><input v-model="sentence" type="text" maxlength="300" :placeholder="ui('Exemple : prendre en compte toute demande sous 4 heures')" /><button type="button" class="bz-btn" :disabled="!sentence.trim()" @click="readSentence">{{ ui("Lire") }}</button></span>
            <small v-if="unread" class="auto-error">{{ ui("Consigne non reconnue : choisissez la règle ci-dessous.") }}</small>
            <small v-else-if="unusedWords.length" class="auto-error" role="status">{{ ui("Partie de la phrase non utilisée : {words}. La consigne ci-dessous ne la porte pas.", { words: unusedWords.map((w) => `« ${w} »`).join(", ") }) }}</small>
          </label>
          <label class="auto-field">{{ ui("Règle") }}<select v-model="policy.rule" @change="policy.confirmed = false"><option v-for="rule in RULES" :key="rule" :value="rule">{{ ruleLabel(rule) }}</option></select></label>
          <label v-if="policy.rule === 'acknowledge_within'" class="auto-field">{{ ui("Heures") }}<input v-model.number="policy.hours" type="number" min="1" max="720" step="1" @input="policy.confirmed = false" /></label>
          <label v-if="['schedule_within', 'announce_before'].includes(policy.rule)" class="auto-field">{{ ui("Jours") }}<input v-model.number="policy.days" type="number" min="1" :max="POLICY_RULES[policy.rule].max" step="1" @input="policy.confirmed = false" /></label>
          <label class="auto-field">{{ ui("Client") }}<select v-model="policy.clientId" @change="policy.confirmed = false"><option value="">{{ ui("Tous les clients") }}</option><option v-for="c in clients" :key="c.id" :value="c.id">{{ c.name }}</option></select></label>
          <div class="auto-readback">
            <small>{{ ui("LA RÈGLE QUI SERA APPLIQUÉE") }}</small>
            <p>{{ policySentence(ui, { rule: policy.rule, params: policyParams }) }} {{ scope(policy.clientId) }}. <template v-if="policy.act">{{ actSentence(policy.rule) }}</template></p>
            <label class="auto-check"><input v-model="policy.act" type="checkbox" @change="policy.confirmed = false" /><span>{{ ui("Préparer aussi l’action, pour les demandes reçues à partir de maintenant.") }}</span></label>
            <label class="auto-check"><input v-model="policy.confirmed" type="checkbox" /><span>{{ ui("C’est bien la consigne que je donne.") }}</span></label>
          </div>
          <button class="bz-btn bz-btn--primary" :disabled="busy || !owner.trim() || !policy.confirmed || !policyValid">{{ ui("Enregistrer la consigne") }}</button>
        </form>
      </article>

      <article v-if="digest" class="auto-card">
        <h4>{{ ui("Résumé du matin") }}</h4>
        <p class="auto-sub">{{ ui("Une notification par jour sur cet ordinateur, à partir de {hour} h, quand une décision attend ou qu’un point est à surveiller. Elle ne contient que le nom de l’équipe et deux nombres ; rien n’est envoyé ailleurs.", { hour: digest.hour }) }}</p>
        <p v-if="!digest.supported" class="auto-sub">{{ ui("Les notifications ne sont pas disponibles sur ce système.") }}</p>
        <label class="auto-check"><input type="checkbox" :checked="digest.enabled" :disabled="busy || !digest.supported" @change="setDigest($event.target.checked)" /><span>{{ ui("Me notifier le résumé du matin pour cette équipe.") }}</span></label>
      </article>

      <article class="auto-card">
        <h4>{{ ui("Actions sans vous consulter") }}</h4>
        <p class="auto-sub">{{ ui("Un type d’action préparé par vos consignes peut se faire sans vous consulter après {needed} approbations de suite sans modification, pour tous vos clients ou pour un seul. Un accusé de réception ne part seul que si le contrat du client autorise les messages d’état ; un texte qui cite ce que le dossier ne contient pas attend toujours votre lecture.", { needed: actionAutonomy[0]?.needed || 10 }) }}</p>
        <ul class="auto-list">
          <li v-for="k in actionAutonomy" :key="k.kind" class="auto-row">
            <div class="auto-row__main"><strong>{{ ACTION_LABEL(k.kind) }}</strong><small>{{ k.earnable ? ui("{streak} approbation(s) de suite sur {needed}", k) : ui("Toujours décidé par vous.") }}</small>
              <small v-if="k.record">{{ ui("{unchanged} approuvée(s) telle(s) quelle(s) · {corrected} corrigée(s) · {rejected} écartée(s) · {alone} menée(s) sans consultation", k.record) }}</small></div>
            <ul v-if="k.scopes.length" class="auto-filed">
              <li v-for="s in k.scopes" :key="s.clientId || 'all'">
                <span>{{ s.clientId ? ui("Pour {client}", { client: s.clientName || clientName(s.clientId) }) : ui("Pour tous les clients") }} <small>· {{ ui("Activé le {date} par {name}", { date: day(s.enabledAt), name: s.enabledBy }) }}</small></span>
                <button class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy" :aria-expanded="armed === 'stop:' + k.kind + ':' + (s.clientId || 'all')" @click="arm('stop:' + k.kind + ':' + (s.clientId || 'all'))">{{ ui("Arrêter") }}</button>
                <SecondStep v-if="armed === 'stop:' + k.kind + ':' + (s.clientId || 'all')" class="auto-second" :busy="busy" :label="$t('companyScreen.takeBackStandingOff')" :note="$t('companyScreen.takeBackStandingOffNote')" :blocked="nameFirst" @confirm="stopStanding(k, s)" @cancel="armed = ''">
                  <label class="brief-field">{{ $t("companyScreen.ownerName") }}<input v-model="owner" type="text" maxlength="120" /></label>
                </SecondStep>
              </li>
            </ul>
          </li>
        </ul>
        <form class="auto-form" @submit.prevent="enableStanding">
          <label class="auto-field">{{ ui("Type d’action") }}<select v-model="standing.kind" @change="standing.confirmed = false"><option v-for="k in actionAutonomy.filter((x) => x.earnable)" :key="k.kind" :value="k.kind">{{ ACTION_LABEL(k.kind) }}</option></select></label>
          <label class="auto-field">{{ ui("Client") }}<select v-model="standing.clientId" @change="standing.confirmed = false"><option value="">{{ ui("Tous les clients") }}</option><option v-for="c in clients" :key="c.id" :value="c.id">{{ c.name }}</option></select></label>
          <label class="auto-check auto-field--wide"><input v-model="standing.confirmed" type="checkbox" /><span>{{ ui("J’autorise ce type d’action sans me consulter.") }}</span></label>
          <button class="bz-btn bz-btn--primary" :disabled="busy || !owner.trim() || !standing.confirmed">{{ ui("Activer") }}</button>
        </form>
      </article>

      <article class="auto-card">
        <h4>{{ ui("Tri du courrier") }}</h4>
        <p class="auto-sub">{{ ui("Les règles sont essayées dans l’ordre ; la première qui correspond décide. Elles comparent l’expéditeur, le destinataire, l’objet et le dossier, jamais le contenu. Sans règle, tout message est importé.") }}</p>
        <ol v-if="routes.length" class="auto-list">
          <li v-for="(r, index) in routes" :key="r.id" class="auto-row">
            <div class="auto-row__main"><strong>{{ routeConditions(r) }}</strong><small>{{ routeOutcome(r) }}</small></div>
            <button v-if="index" class="bz-btn bz-btn--ghost" :disabled="busy" :aria-label="ui('Monter cette règle')" @click="moveUp(index)"><span class="material-symbols-outlined" aria-hidden="true">arrow_upward</span></button>
            <button class="bz-btn bz-btn--ghost" :disabled="busy" :aria-expanded="armed === 'route:' + r.id" @click="arm('route:' + r.id)">{{ ui("Supprimer") }}</button>
            <SecondStep v-if="armed === 'route:' + r.id" class="auto-second" :busy="busy" :label="$t('companyScreen.removeMailRule')" :note="$t('companyScreen.removeMailRuleNote')" :blocked="nameFirst" @confirm="removeRoute(r)" @cancel="armed = ''">
              <label class="brief-field">{{ $t("companyScreen.ownerName") }}<input v-model="owner" type="text" maxlength="120" /></label>
            </SecondStep>
          </li>
        </ol>
        <p v-else class="auto-empty">{{ ui("Aucune règle. Tous les messages relevés sont importés pour lecture.") }}</p>
        <form class="auto-form" @submit.prevent="saveRoute">
          <label v-for="key in CONDITIONS" :key="key" class="auto-field">{{ conditionLabel(key) }}<input v-model="route[key]" type="text" maxlength="200" /></label>
          <label class="auto-field">{{ ui("Que faire du message") }}<select v-model="route.action" @change="route.confirmed = false"><option value="import">{{ ui("L’importer") }}</option><option value="ignore">{{ ui("Ne pas l’importer") }}</option></select></label>
          <template v-if="route.action === 'import'">
            <label class="auto-field">{{ ui("Type de document") }}<select v-model="route.documentType"><option v-for="type in ROUTE_DOCUMENT_TYPES" :key="type" :value="type">{{ typeLabel(type) }}</option></select></label>
            <label class="auto-field">{{ ui("Lecture") }}<select v-model="route.mode"><option value="current">{{ ui("Travail en cours") }}</option><option value="historical">{{ ui("Historique, sans action") }}</option></select></label>
          </template>
          <label v-else class="auto-check auto-field--wide"><input v-model="route.confirmed" type="checkbox" /><span>{{ ui("Je confirme : ces messages ne seront ni importés ni lus. Seul leur nombre est inscrit au journal.") }}</span></label>
          <button class="bz-btn bz-btn--primary" :disabled="busy || !routeFilled || (route.action === 'ignore' && !route.confirmed)">{{ ui("Ajouter la règle") }}</button>
        </form>
      </article>

      <article class="auto-card">
        <h4>{{ ui("Mises en page apprises") }}</h4>
        <p class="auto-sub">{{ ui("Quand vous indiquez les colonnes d’un classeur non reconnu, les suivants du même modèle sont lus sans vous le redemander.") }}</p>
        <ul v-if="layouts.length" class="auto-list">
          <li v-for="l in layouts" :key="l.id" class="auto-row">
            <div class="auto-row__main"><strong>{{ l.sample || roleLabel(l.role) }}</strong><small>{{ roleLabel(l.role) }} · {{ ui("{count} colonne(s) reconnue(s)", { count: Object.keys(l.columns).length }) }} · {{ day(l.updatedAt) }}</small></div>
            <button class="bz-btn bz-btn--ghost" :disabled="busy" :aria-expanded="armed === 'layout:' + l.id" @click="arm('layout:' + l.id)">{{ ui("Oublier") }}</button>
            <SecondStep v-if="armed === 'layout:' + l.id" class="auto-second" :busy="busy" :label="$t('companyScreen.forgetLayout')" :note="$t('companyScreen.forgetLayoutNote')" :blocked="nameFirst" @confirm="removeLayout(l)" @cancel="armed = ''">
              <label class="brief-field">{{ $t("companyScreen.ownerName") }}<input v-model="owner" type="text" maxlength="120" /></label>
            </SecondStep>
          </li>
        </ul>
        <p v-else class="auto-empty">{{ ui("Aucune mise en page apprise. Elles se créent depuis un import dont un onglet n’est pas reconnu.") }}</p>
      </article>

      <article v-if="calendar" class="auto-card" data-part="calendar">
        <h4>{{ t("calendarTitle") }}</h4>
        <p class="auto-sub">{{ t("calendarSub") }}</p>
        <div v-if="calendar.link" class="auto-row">
          <div class="auto-row__main">
            <strong>{{ calendar.connected ? t("calendarOnFor", { account: accountName(calendarAccount) }) : t("calendarGone") }}</strong>
            <small>{{ t("calendarSince", { date: day(calendar.link.approvedAt), name: calendar.link.approvedBy }) }}</small>
            <small v-if="calendar.link.calendarId !== 'primary'">{{ t("calendarNamed", { calendar: calendar.link.calendarId }) }}</small>
            <small data-part="calendar-held">{{ counted(t("calendarHeldCount", { count: calendar.held }), calendar.held) }}</small>
            <small v-if="calendar.failed" class="auto-warn" data-part="calendar-failed">{{ counted(t("calendarFailedCount", { count: calendar.failed }), calendar.failed) }}</small>
          </div>
          <button class="bz-btn bz-btn--ghost" :aria-expanded="armed === 'calendar'" @click="arm('calendar')">{{ t("calendarStopOpen") }}</button>
          <SecondStep v-if="armed === 'calendar'" class="auto-second" :busy="busy" :label="t('calendarStop')" :note="t('calendarStopNote')" :blocked="nameFirst" @confirm="stopCalendar" @cancel="armed = ''">
            <label class="brief-field">{{ $t("companyScreen.ownerName") }}<input v-model="owner" type="text" maxlength="120" /></label>
          </SecondStep>
        </div>
        <p v-else-if="!calendar.accounts.length" class="auto-sub" data-part="calendar-none">{{ t("calendarNone") }}</p>
        <div v-else class="auto-form" data-part="calendar-form">
          <label v-if="calendar.accounts.length > 1" class="auto-field">{{ t("calendarAccount") }}<select v-model="cal.connectorId"><option value="">{{ t("calendarChoose") }}</option><option v-for="a in calendar.accounts" :key="a.id" :value="a.id">{{ accountName(a) }}</option></select></label>
          <label v-else class="auto-field">{{ t("calendarAccount") }}<input type="text" :value="accountName(calendar.accounts[0])" readonly /></label>
          <label class="auto-field">{{ t("calendarWhich") }}<input v-model.trim="cal.calendarId" type="text" maxlength="200" autocomplete="off" /></label>
          <label class="auto-check auto-field--wide"><input v-model="cal.allow" type="checkbox" /><span>{{ t("calendarAllow") }}</span></label>
          <button v-tip="calendarBlocked || t('calendarEnableTip')" class="bz-btn bz-btn--primary" :aria-disabled="!!calendarBlocked" @click="enableCalendar">{{ t("calendarEnable") }}</button>
        </div>
      </article>
    </template>
  </section>
</template>

<style scoped>
.auto { display: grid; gap: 24px; min-width: 0; margin-bottom: 32px; }
.auto header { display: grid; gap: 4px; }
.auto h3, .auto h4 { margin: 0; }
.auto-sub { margin: 0; color: var(--bz-fg-mid); font-size: 14px; overflow-wrap: anywhere; }
.auto-error { margin: 0; color: var(--bz-warning); }
.auto-notice { margin: 0; color: var(--bz-fg); }
.auto-empty { margin: 0; padding: 12px 16px; border: 1px dashed var(--bz-border); border-radius: 12px; color: var(--bz-fg-mid); }
.auto-card { display: grid; gap: 16px; padding: 20px; border: 1px solid var(--bz-border); border-radius: 12px; background: var(--bz-panel); min-width: 0; }
.auto-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.auto-row { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; padding: 12px 0; border-top: 1px solid var(--bz-border); min-width: 0; }
.auto-row:first-child { border-top: 0; padding-top: 0; }
.auto-row__main { flex: 1 1 240px; display: grid; gap: 4px; min-width: 0; overflow-wrap: anywhere; }
.auto-row small, .auto-field small, .auto-filed small { color: var(--bz-fg-mid); font-size: 13px; }
.auto-row .bz-btn, .auto-form .bz-btn, .auto-inline .bz-btn { width: auto; flex: none; }
.auto-filed { flex: 1 1 100%; list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; max-height: 240px; overflow: auto; }
.auto-filed li { display: flex; gap: 12px; align-items: center; justify-content: space-between; flex-wrap: wrap; overflow-wrap: anywhere; }
/* A take-back's second step opens under its row, across it; its name field keeps a field's width. */
.auto-second { flex: 1 1 100%; }
.auto-row small.auto-warn { color: var(--bz-warning); }
.auto-second .brief-field { max-width: 360px; }
.auto-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px 16px; align-items: end; padding-top: 16px; border-top: 1px solid var(--bz-border); }
.auto-form > .bz-btn { justify-self: start; }
.auto-field { display: grid; gap: 4px; font-size: 13px; color: var(--bz-fg-mid); min-width: 0; }
.auto-field--wide, .auto-readback { grid-column: 1 / -1; }
.auto-field input, .auto-field select { font: inherit; font-size: 14px; color: var(--bz-fg); background: var(--bz-bg); border: 1px solid var(--bz-border); border-radius: 8px; padding: 0 12px; height: 40px; width: 100%; min-width: 0; box-sizing: border-box; margin: 0; }
.auto-field input:focus-visible, .auto-field select:focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; }
.auto-owner { max-width: 360px; }
.auto-inline { display: flex; gap: 8px; }
.auto-check { display: flex; gap: 8px; align-items: flex-start; font-size: 14px; color: var(--bz-fg); }
.auto-check input { accent-color: var(--bz-accent); width: 16px; height: 16px; flex: 0 0 16px; margin-top: 4px; }
.auto-readback { display: grid; gap: 8px; padding: 12px 16px; border: 1px solid var(--bz-border); border-radius: 12px; background: var(--bz-bg); }
.auto-readback p { margin: 0; color: var(--bz-fg); font-size: 16px; overflow-wrap: anywhere; }
.auto-readback small { color: var(--bz-fg-mid); font-size: 12px; letter-spacing: 0.06em; }
@media (max-width: 560px) { .auto-card { padding: 16px; } .auto-inline { flex-wrap: wrap; } }
</style>
