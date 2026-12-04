<script setup>
import { withDraftWait } from "../../shared/draftWait.js";
import { ref, computed, watch, onMounted, onBeforeUnmount } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationText, operationError } from "../../i18n/operations.js";
import { intakeLabel } from "../../shared/companyIntake.js";
import { estimateText } from "../../shared/fieldReport.js";
import * as gmao from "../../services/company/gmao.js";
import { policySentence, queryReadback, queryGroupLabel, queryRefusal } from "../../services/company/maintenanceCopy.js";
import { queryPrompt } from "../../shared/maintenanceQueries.js";
import { summaryPrompt, checkSummary, summaryText, plainSummary, summaryKey } from "../../shared/maintenanceSummary.js";
import { rewordPrompt, rewordedText } from "../../shared/maintenanceDrafts.js";
import { routeCommand, commandTask, commandTasks } from "../../shared/maintenanceCommands.js";
import { taskProgress } from "../../services/company/workflowProgress.js";
import { formatRoleTitle } from "../../services/company/presentation.js";
import { visibleText } from "../../shared/visibleText.js";
import CompanyQuestion from "./CompanyQuestion.vue";
import CompanyMaintenanceWeek from "./CompanyMaintenanceWeek.vue";

/**
 * The landing view of the maintenance team: a brief instead of a table. Each line is a count the
 * main process produced from records; opening it shows those records, and a decision that belongs
 * to the owner is taken in place. Lists, planning and dossiers remain one click away as evidence.
 */
const props = defineProps({
  companyId: { type: String, required: true },
  clientId: { type: String, default: "" },
  clientName: { type: String, default: "" },
  hasClients: { type: Boolean, default: false },
  // The first-steps guide is on screen above: it already says how to start.
  guided: { type: Boolean, default: false },
  sites: { type: Array, default: () => [] },
  // The team's tasks, its role keys and the function that hands a task to its existing task loop.
  tasks: { type: Array, default: () => [] },
  roles: { type: Array, default: () => [] },
  teamPaused: { type: Boolean, default: false },
  createTask: { type: Function, default: null },
});
const emit = defineEmits(["open-order", "open-source", "go", "add-client", "changed", "open-review", "open-task", "prepare-quote", "open-report"]);
const ui = (source, params) => operationText(source, i18n.state.locale, params);
const brief = ref(null),
  loading = ref(false),
  error = ref(""),
  notice = ref(""),
  opened = ref(""),
  checked = ref(""),
  busy = ref(false);
let serial = 0, unread = false;
async function load() {
  const mine = ++serial;
  loading.value = !brief.value;
  try {
    const next = await gmao.brief(props.companyId, { clientId: props.clientId || null });
    if (mine !== serial) return;
    brief.value = next;
    // Only a failed reading is cleared by a good one: a refused decision stays on screen.
    if (unread) error.value = "";
    unread = false;
  } catch (e) {
    if (mine === serial) { error.value = operationError(e, i18n.state.locale); unread = true; }
  } finally {
    if (mine === serial) loading.value = false;
  }
}
watch(() => [props.companyId, props.clientId], () => { brief.value = null; opened.value = ""; load(); });
// Imports and reviews happen elsewhere in the app; the brief follows them without being asked.
let stop = null;
onMounted(() => {
  load();
  const db = window.electronAPI?.db;
  const offs = [db?.companyIntake, db?.gmao, db?.recordOperations].map((api) => api?.onChanged?.((e) => (!e?.companyId || e.companyId === props.companyId) && load()));
  stop = () => offs.forEach((off) => typeof off === "function" && off());
});
// Leaving the brief is having looked at it: the next one starts from here.
onBeforeUnmount(() => { stop?.(); if (brief.value) gmao.briefSeen(props.companyId).catch(() => {}); });
defineExpose({ load });

const SECTIONS = [
  ["decide", "À décider", "rule"],
  ["watch", "À surveiller", "visibility"],
  ["unplaced", "Non classé", "help"],
  ["arrived", "Arrivé", "inbox"],
  ["done", "Fait par l’équipe", "task_alt"],
];
const sections = computed(() => SECTIONS.map(([id, title, icon]) => ({ id, title, icon, lines: brief.value?.sections[id] || [] })).filter((s) => s.lines.length));
const total = (id) => (brief.value?.sections[id] || []).reduce((n, l) => n + (["autonomy_offered", "action_autonomy_offered", "week_proposed"].includes(l.code) ? 1 : l.count), 0); // an offer is one decision, whatever the streak behind it
const nature = (l) => (l.params.nature === "preventive" ? ui("préventif") : l.params.nature ? ui("correctif") : "");
const kind = (l) => [intakeLabel(l.params.type, i18n.state.locale), nature(l)].filter(Boolean).join(" · ");
function sentence(l) {
  const p = { count: l.count, kind: kind(l) };
  return (
    {
      documents_received: ui("{count} document(s) reçu(s)", p),
      documents_waiting_team: ui("{count} document(s) attendent l’analyse de l’équipe : appuyez sur Lecture si elle est en pause", p),
      filed_corrective: ui("{count} intervention(s) corrective(s) classée(s) depuis vos documents", p),
      filed_preventive: ui("{count} visite(s) préventive(s) classée(s) depuis vos documents", p),
      closed: ui("{count} intervention(s) clôturée(s)", p),
      messages_prepared: ui("{count} message(s) client préparé(s)", p),
      proposals_ready: ui("{count} proposition(s) prête(s) à confirmer · {kind}", p),
      proposals_held: ui("{count} proposition(s) impossible(s) à classer · {kind}", p),
      messages_to_send: ui("{count} message(s) client attendent votre accord avant envoi", p),
      field_reports_to_read: ui("{count} compte(s) rendu(s) de terrain à lire", p),
      ready_to_invoice: ui("{count} intervention(s) prête(s) à facturer", p),
      purchases_to_decide: ui("{count} demande(s) de pièces à arbitrer", p),
      recordings_to_hear: ui("{count} message(s) vocal(aux) à écouter", p),
      documents_unread: ui("{count} document(s) illisible(s) ou en échec d’analyse", p),
      preventive_overdue: ui("{count} visite(s) préventive(s) en retard", p),
      corrective_unplanned: ui("{count} demande(s) corrective(s) sans créneau depuis plus de deux jours", p),
      planned_today: ui("{count} intervention(s) prévue(s) aujourd’hui", p),
      preventive_next_30_days: ui("{count} visite(s) préventive(s) dans les 30 jours", p),
      auto_filed: ui("{count} enregistrement(s) classé(s) automatiquement", p),
      autonomy_offered: ui("{count} confirmations sans correction · classement automatique proposé · {kind}", p),
      client_requests: ui("{count} demande(s) client reçue(s) par lien, en attente de votre décision", p),
      policy_breach: ui("{count} intervention(s) hors consigne", p) + " · " + policySentence(ui, { rule: l.params.rule, params: l.params }),
      report_closes_dossier: ui("{count} dossier(s) encore ouvert(s) alors que le bon signé est classé", p),
      followup_needed: ui("{count} constat(s) sans suite : équipement laissé dégradé ou hors service", p),
      repeat_failures: ui("{count} équipement(s) ou site(s) en panne à répétition", p),
      deadline_drift: ui("{count} demande(s) proche(s) de leur délai contractuel sans visite avant", p),
      late_acknowledgements: ui("{count} client(s) dont les demandes sont régulièrement prises en compte en retard", p),
      duplicates_suspected: ui("{count} demande(s) probablement en double", p),
      contract_lapsing: ui("{count} contrat(s) échu(s) ou à échéance sous 60 jours", p),
      client_without_contact: ui("{count} client(s) avec des interventions ouvertes et sans coordonnées", p),
      site_without_client: ui("{count} site(s) sans client", p),
      actions_proposed: { acknowledge: ui("{count} accusé(s) de réception préparé(s) par vos consignes", p), slot: ui("{count} créneau(x) proposé(s) par vos consignes", p), visit: ui("{count} date(s) de visite préventive proposée(s) par vos consignes", p),
        announce: ui("{count} annonce(s) de visite préparée(s) par vos consignes", p), followup_offer: ui("{count} proposition(s) de suite à adresser au client", p) }[l.params.kind],
      quote_approvals: ui("{count} accord(s) de client sur devis, à accepter", p),
      quotes_to_prepare: ui("{count} constat(s) de technicien à chiffrer", p),
      reports_proposed: ui("{count} rapport(s) mensuel(s) prêt(s) pour vos clients", p),
      reports_published: ui("{count} rapport(s) mensuel(s) publié(s) sur la page du client", p),
      week_proposed: ui("{count} intervention(s) proposée(s) pour la semaine du {day}", { count: l.count, day: l.week ? weekDay(l.week.week.days[0]) : "" }),
      week_accepted: ui("{count} intervention(s) planifiée(s) par la semaine acceptée du {day}", { count: l.count, day: l.week ? weekDay(l.week.week.days[0]) : "" }),
      actions_carried_out: ui("{count} action(s) menée(s) sans vous consulter · {kind}", { count: l.count, kind: actionKind(l.params.kind) }),
      action_autonomy_offered: ui("{count} approbations sans modification · peut se faire sans vous consulter · {kind}", { count: l.count, kind: actionKind(l.params.kind) }),
    }[l.code] || `${l.count} · ${l.code}`
  );
}
// Where the rest of a line's records live, for the lines the owner settles outside the brief.
const DESTINATION = {
  messages_to_send: ["outbox"], messages_prepared: ["outbox"], ready_to_invoice: ["interventions", "open"], purchases_to_decide: ["purchasing"],
  preventive_overdue: ["planning"], preventive_next_30_days: ["planning"], planned_today: ["planning"], corrective_unplanned: ["interventions", "unplanned"],
  documents_received: ["documents"], documents_waiting_team: ["documents"], documents_unread: ["documents"], recordings_to_hear: ["documents"], proposals_held: ["documents"],
  filed_corrective: ["interventions"], filed_preventive: ["planning"], closed: ["interventions", "completed"],
  policy_breach: ["interventions", "open"], report_closes_dossier: ["interventions", "open"], duplicates_suspected: ["interventions", "open"],
  contract_lapsing: ["clients"], client_without_contact: ["clients"], site_without_client: ["clients"], autonomy_offered: ["settings"], actions_carried_out: ["settings"],
};
const lineKey = (section, l) => `${section}:${l.code}:${l.group?.key || l.policy?.id || l.autonomy?.kind || l.params?.kind || ""}`;
const day = (ms) => new Date(ms).toLocaleDateString(i18n.state.locale, { day: "numeric", month: "long" });
const windowLabel = computed(() => (brief.value && brief.value.generatedAt - brief.value.since > 25 * 3600000 ? ui("Depuis votre dernier passage, le {date}", { date: day(brief.value.since) }) : ui("Sur les dernières 24 heures")));
// The name the owner signs decisions with, typed once for this visit.
const owner = ref(""), pending = ref(""), requestSite = ref({});
// The coming week: accepted as proposed or with the owner's changes, checked again by the fixed rules in the main process.
const weekDay = (dayKey) => { const [y, m, d] = dayKey.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString(i18n.state.locale, { day: "numeric", month: "long" }); };
const weekProblems = ref([]);
async function acceptWeek(picks) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  weekProblems.value = [];
  try {
    const r = await gmao.week(props.companyId, "accept", { picks, confirmed: true, decidedBy: owner.value });
    if (!r.accepted) { weekProblems.value = r.problems; error.value = ui("La semaine n’a pas été enregistrée : {count} intervention(s) ne tiennent pas là où vous les avez placées.", { count: r.problems.length }); return; }
    notice.value = ui("{count} intervention(s) planifiée(s). Rien n’a été envoyé aux clients.", { count: r.count });
    emit("changed");
    await load();
  } catch (e) { error.value = operationError(e, i18n.state.locale); }
  finally { busy.value = false; }
}
// A monthly client report: read it, then publish it on that client's page, or not. Nothing is e-mailed.
const reportHtml = ref({});
async function toggleReport(r) {
  if (reportHtml.value[r.id]) { const { [r.id]: _closed, ...rest } = reportHtml.value; reportHtml.value = rest; return; }
  error.value = "";
  try { reportHtml.value = { ...reportHtml.value, [r.id]: (await gmao.reports(props.companyId, "preview", { id: r.id, locale: i18n.state.locale })).html }; }
  catch (e) { error.value = operationError(e, i18n.state.locale); }
}
const decideReport = (r, decision) => run(() => gmao.reports(props.companyId, "decide", { id: r.id, decision, confirmed: true, decidedBy: owner.value, locale: i18n.state.locale }),
  decision === "approve" ? ui("Rapport publié sur la page du client. Il n’a pas été envoyé par e-mail.") : ui("Rapport écarté. Il ne sera pas publié."));
const withdrawReport = (r) => run(() => gmao.reports(props.companyId, "withdraw", { id: r.id, decidedBy: owner.value }), (x) => (x.standingEnded ? ui("Rapport retiré de la page du client. Les prochains vous seront de nouveau proposés.") : ui("Rapport retiré de la page du client.")));
const standingReport = (r, enabled) => run(() => gmao.reports(props.companyId, "setStanding", { clientId: r.clientId, enabled, confirmed: true, enabledBy: owner.value }),
  enabled ? ui("Les prochains rapports de ce client seront publiés sans vous consulter. Vous pouvez arrêter à tout moment.") : ui("Les prochains rapports de ce client vous seront proposés."));
const declineWeek = () => run(() => gmao.week(props.companyId, "decline", { decidedBy: owner.value }), ui("Semaine refusée. Elle ne sera plus proposée ; chaque demande reste traitée par vos consignes."));
const undoWeek = () => run(() => gmao.week(props.companyId, "undo", { confirmed: true, decidedBy: owner.value }), (r) => ui("{undone} créneau(x) retiré(s) ; {kept} déjà modifié(s) depuis sont restés en place.", r));
// A finding that calls for a quote: start the ordinary quote on that dossier, or set it aside by name.
const findingState = (f) => [f.finding === "fault" && ui("défaut constaté"), f.outcome === "out_of_service" ? ui("laissé hors service") : f.outcome === "degraded" ? ui("laissé en fonctionnement dégradé") : ""].filter(Boolean).join(" · ");
const dismissQuote = (r) => run(() => gmao.dismissQuoteFinding(props.companyId, { workOrderId: r.workOrderId, decidedBy: owner.value }), ui("Constat écarté : aucun devis ne sera proposé pour lui."));
async function run(fn, done) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    const result = await fn();
    notice.value = typeof done === "function" ? done(result) : done;
    pending.value = "";
    emit("changed");
  } catch (e) {
    error.value = operationError(e, i18n.state.locale);
  } finally {
    busy.value = false;
    await load();
  }
}
const undo = (r) => run(() => window.electronAPI.db.companyIntake.undoAction(props.companyId, { actionId: r.id, confirmed: true }), ui("Classement annulé. La proposition attend de nouveau votre revue, et le classement automatique est désactivé pour cette catégorie."));
const enableAutonomy = (l) => run(() => window.electronAPI.db.companyIntake.setAutonomy(props.companyId, { kind: l.autonomy.kind, enabled: true, confirmed: true, approvedBy: owner.value }), ui("Classement automatique activé. Chaque classement reste annulable depuis le point du jour."));
// What the history shows: each finding is read back from its own numbers, with one prepared next step.
const historyNote = (r) =>
  ({
    repeat: () => (r.onSite ? ui("{count} pannes sur ce site en {days} jours, sans équipement désigné", r) : ui("{count} pannes en {days} jours", r)),
    drift: () => [ui("Délai contractuel : {date} · {hours} h restantes", { date: when(r.deadline), hours: r.hoursLeft }), r.planned ? ui("visite prévue après, le {date}", { date: when(r.planned) }) : ui("aucune visite prévue"), !r.slot && ui("aucun jour ouvré avant l’échéance")].filter(Boolean).join(" · "),
    late_ack: () => ui("{late} prise(s) en compte tardive(s) sur {total} demande(s) en {days} jours · votre consigne : {hours} h", r),
  })[r.type]?.() || "";
// The analysis of a repeating failure is handed to the team like any instruction: read back first, in the owner's hands.
function analyse(r) {
  question.value = ui("Analyse les {count} pannes de {name} sur {days} jours et propose une suite.", r);
  prepareCommand();
  window.scrollTo?.({ top: 0, behavior: "smooth" });
}
const fixSlot = (r) => run(() => gmao.updateWorkOrder(props.companyId, r.workOrderId, { scheduledAt: r.slot, note: "Créneau fixé depuis le point du jour" }), ui("Créneau fixé : {date}. Le client n’est pas informé.", { date: when(r.slot) }));
const actOnPolicy = (r) => run(() => gmao.automation(props.companyId, "savePolicy", { id: r.policy.id, rule: r.policy.rule, params: { ...r.policy.params, act: true }, clientId: r.policy.clientId, approvedBy: owner.value, confirmed: true }), ui("La consigne prépare désormais les accusés de réception des nouvelles demandes ; chacun attend votre accord."));
const followup = (r) => run(() => gmao.prepareFollowup(props.companyId, { recordId: r.id, confirmed: true, locale: i18n.state.locale }), (w) => ui("Suite préparée : {number}. Le client n’est pas informé.", { number: w.workOrderNumber }));
const sitesOf = (clientId) => props.sites.filter((s) => s.clientId === clientId);
// A client's agreement to a quote, given on its page: accepting it is the owner's act.
const givenWhen = (ms) => new Intl.DateTimeFormat(i18n.state.locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(ms));
const decideApproval = (r, decision) => run(() => gmao.decideQuoteApproval(props.companyId, { id: r.id, decision, confirmed: true, decidedBy: owner.value }), decision === "accept" ? ui("Devis accepté sur accord du client.") : ui("Accord non retenu : le devis reste en attente."));
const decideRequest = (r, decision) => run(() => gmao.decideClientRequest(props.companyId, { id: r.id, decision, confirmed: true, decidedBy: owner.value, siteId: requestSite.value[r.id] || sitesOf(r.clientId)[0]?.id }), decision === "accept" ? (d) => ui("Demande acceptée : {number}.", { number: d.workOrder.workOrderNumber }) : ui("Demande rejetée."));
// What standing instructions prepared: the evidence is shown, the text or the slot can be changed, one decision settles it.
const actionKind = (kind) => ({ acknowledge: ui("Accusés de réception"), slot: ui("Créneaux des demandes correctives"), visit: ui("Dates des visites préventives"), announce: ui("Annonces de visite"), followup_offer: ui("Propositions de suite au client") })[kind] || kind;
const when = (ms) => new Date(ms).toLocaleString(i18n.state.locale, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
const two = (n) => String(n).padStart(2, "0");
const localInput = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`; };
const drafts = ref({}), slots = ref({}), readOk = ref({});
const typed = (r) => drafts.value[r.id] != null && drafts.value[r.id].trim() !== r.draft;
function actionEvidence(r) {
  if (r.kind === "followup_offer") return ui("Proposition de suite au constat de ce dossier. Elle ne part jamais seule.");
  if (r.kind === "announce") return ui("Visite prévue le {date}. À annoncer avant le {deadline}.", { date: when(r.slot), deadline: day(r.deadline) });
  if (r.draft != null) return r.late ? ui("Délai de prise en compte dépassé depuis le {date}.", { date: when(r.deadline) }) : ui("À prendre en compte avant le {date}.", { date: when(r.deadline) });
  return [
    ui("Proposé : {date}", { date: when(r.scheduledAt) }),
    r.late ? ui("Aucun jour ouvré avant l’échéance du {date} : premier jour possible.", { date: day(r.deadline) }) : ui("Échéance : {date}", { date: day(r.deadline) }),
    r.sameSite ? ui("{count} intervention(s) déjà prévue(s) sur ce site ce jour-là", { count: r.sameSite }) : ui("{count} intervention(s) déjà prévue(s) ce jour-là", { count: r.load || 0 }),
    !r.sameSite && r.travelMinutes != null ? ui("environ {minutes} min de trajet depuis la visite la plus proche ce jour-là", { minutes: r.travelMinutes }) : "",
  ].join(" · ");
}
const decideAction = (r, decision) =>
  run(
    () => gmao.actions(props.companyId, "decide", { id: r.id, decision, confirmed: true, read: readOk.value[r.id] === true, draft: typed(r) ? drafts.value[r.id] : undefined, scheduledAt: r.draft == null && slots.value[r.id] ? new Date(slots.value[r.id]).getTime() : undefined }),
    (a) =>
      decision === "dismiss"
        ? ui("Proposition écartée.")
        : a.result?.scheduledAt
          ? ui("Créneau retenu : {date}.", { date: when(a.result.scheduledAt) })
          : [
              a.kind === "acknowledge" ? ui("Demande prise en compte.") : ui("Message approuvé."),
              !a.result?.recipient
                ? ui("Aucune adresse client : le message attend dans la boîte d’envoi.")
                : a.result.grounded && a.kind !== "followup_offer"
                  ? ui("Le message pour {recipient} part seul si le contrat l’autorise ; sinon il attend dans la boîte d’envoi.", a.result)
                  : ui("Le message pour {recipient} attend dans la boîte d’envoi : il ne part jamais seul.", a.result),
            ].join(" "),
  );
// Rewording is asked of whichever text model is loaded; its answer is checked against the records
// in the main process before it is shown, and the fixed wording is one click away.
async function reword(r) {
  if (busy.value) return;
  busy.value = true;
  pending.value = "reword:" + r.id;
  error.value = "";
  try {
    const { _completeJSON } = await import("../../services/company/dispatcher.js");
    const { json } = await _completeJSON(rewordPrompt(r.draft), { temperature: 0.4, maxTokens: 900, enableThinking: false });
    await gmao.actions(props.companyId, "setDraft", { id: r.id, text: rewordedText(json), drafter: "model" });
    delete drafts.value[r.id];
    delete readOk.value[r.id];
  } catch {
    error.value = ui("Reformulation impossible : chargez un modèle de texte, puis réessayez. Le texte proposé reste utilisable.");
  } finally {
    busy.value = false;
    pending.value = "";
    await load();
  }
}
const baseText = (r) => run(async () => { await gmao.actions(props.companyId, "setDraft", { id: r.id, drafter: "template" }); delete drafts.value[r.id]; }, ui("Texte de base rétabli."));
const undoAction = (r) => run(() => gmao.actions(props.companyId, "undo", { id: r.id, confirmed: true }), ui("Créneau annulé. Ce type d’action attend de nouveau votre accord."));
const enableActionAutonomy = (l) => run(() => gmao.actions(props.companyId, "setAutonomy", { kind: l.actionAutonomy.kind, enabled: true, confirmed: true, approvedBy: owner.value }), ui("Activé. Ce type d’action se fait désormais sans vous consulter ; vous pouvez l’arrêter dans les réglages."));
// The opening sentences. The fixed wording is shown at once; a local model may then compose them
// from the same lines, and its text replaces the fixed wording only if every number is a line's
// count. With a remote model configured nothing is sent unless the owner asks for it.
const summaryLines = computed(() => sections.value.flatMap((s) => s.lines.map((l) => ({ section: s.id, count: l.count, text: sentence(l).replace(/^\d+\s/, "") }))));
const written = ref(null), composing = ref(false), remoteModel = ref(false), composed = new Map();
let composeSerial = 0;
async function compose(asked = false) {
  const lines = summaryLines.value, key = summaryKey(lines, i18n.state.locale), mine = ++composeSerial;
  if (!lines.length) { written.value = null; return; }
  if (composed.has(key)) { written.value = composed.get(key); return; }
  written.value = { text: plainSummary(lines), by: "rules" };
  try {
    remoteModel.value = !!(await window.electronAPI?.openRouter?.status?.())?.active;
    if (remoteModel.value && !asked) return;
    composing.value = true;
    const { _completeJSON } = await import("../../services/company/dispatcher.js");
    // Past the bound the screen stops saying it is writing. It names no cause: a busy model, one still
    // loading and none at all look the same from here.
    const { json } = await withDraftWait(
      () => _completeJSON(summaryPrompt(lines, i18n.state.locale), { temperature: 0.3, maxTokens: 400, enableThinking: false }),
      () => { if (mine === composeSerial) { composing.value = false; written.value = { text: plainSummary(lines), by: "rules", late: true }; } },
    );
    const text = summaryText(json);
    // A text that states anything the lines do not is dropped without a word: the fixed wording stays.
    const result = checkSummary(text, lines).grounded ? { text, by: "model" } : { text: plainSummary(lines), by: "rules", refused: true };
    composed.set(key, result);
    if (composed.size > 20) composed.delete(composed.keys().next().value);
    if (mine === composeSerial) written.value = result;
  } catch {
    // No model loaded: the fixed wording is the brief.
  } finally {
    if (mine === composeSerial) composing.value = false;
  }
}
function keepPlain() {
  written.value = { text: plainSummary(summaryLines.value), by: "rules", kept: true };
  composed.set(summaryKey(summaryLines.value, i18n.state.locale), written.value);
}
watch(() => summaryKey(summaryLines.value, i18n.state.locale), () => compose(), { immediate: true });
// Questions: the wording selects a query over a fixed schema, by word patterns first. When those
// do not read the question, a loaded model may describe it; its description is validated and run
// in the main process like any other input, and no figure is ever taken from the model.
const question = ref(""), answer = ref(null);
async function ask(viaModel = false) {
  if (!question.value.trim() || busy.value) return;
  busy.value = true;
  error.value = "";
  command.value = null;
  const text = question.value;
  try {
    let a = viaModel === true ? null : await gmao.ask(props.companyId, text);
    if (!a || (!a.understood && !a.refused)) {
      try {
        const { _completeJSON } = await import("../../services/company/dispatcher.js");
        const { json } = await _completeJSON(queryPrompt(text), { temperature: 0, maxTokens: 400, enableThinking: false });
        if (!json || typeof json !== "object") throw new Error("no description");
        a = await gmao.ask(props.companyId, text, json);
      } catch {
        a = { understood: null, count: null, refs: [], noModel: true };
      }
    }
    answer.value = { ...a, question: text };
  } catch (e) { error.value = operationError(e, i18n.state.locale); }
  finally { busy.value = false; }
}
const money = (cents) => new Intl.NumberFormat(i18n.state.locale, { style: "currency", currency: "EUR" }).format(Number(cents || 0) / 100);
const readback = computed(() => (answer.value?.understood?.kind === "query" ? queryReadback(ui, answer.value.understood) : []));
// Instructions: the owner's words become one task for one role of the team. The role is read from
// the words by fixed patterns and shown before anything is handed over; the task then runs through
// the team's own task loop, and this view only follows it.
const command = ref(null);
const roleName = (key) => operationText(formatRoleTitle(key), i18n.state.locale);
function prepareCommand() {
  if (!question.value.trim() || busy.value) return;
  error.value = "";
  answer.value = null;
  const routed = routeCommand(question.value, props.roles);
  command.value = { text: question.value.replace(/\s+/g, " ").trim(), role: routed.role || "", matched: routed.matched };
}
async function handOver() {
  if (busy.value || !command.value) return;
  busy.value = true;
  error.value = "";
  try {
    if (!props.createTask) throw new Error("Restart BonzAI to hand work to the team.");
    await props.createTask(commandTask(command.value.text, command.value.role));
    notice.value = ui("Confié à {role}. Le suivi s’affiche ci-dessous.", { role: roleName(command.value.role) });
    command.value = null;
    question.value = "";
  } catch (e) { error.value = operationError(e, i18n.state.locale); }
  finally { busy.value = false; }
}
const handed = computed(() =>
  commandTasks(props.tasks, brief.value?.since || 0).map((issue) => {
    const stages = taskProgress(issue), agent = issue.execution?.agent;
    return {
      issue,
      stages,
      asks: agent?.status === "waiting_owner" && !!agent.wait?.question,
      approval: stages.some((s) => s.id === "approval" && s.status === "waiting"),
      summary: issue.status === "done" ? agent?.completion?.summary || "" : "",
      state: issue.status === "done" ? "done" : issue.status === "cancelled" ? "cancelled" : stages.some((s) => s.status === "blocked") ? "blocked" : stages.some((s) => s.status === "waiting") ? "waiting" : issue.status === "in_progress" ? "running" : "queued",
    };
  }),
);
// A handed-over task that stops for the owner is a decision like any other line of the brief.
const waiting = computed(() => total("decide") + handed.value.filter((h) => h.state === "waiting").length);
const stateLabel = (state) => ({ done: ui("Terminé"), cancelled: ui("Annulé"), blocked: ui("À revoir"), waiting: ui("Vous attend"), running: ui("En cours"), queued: ui("En file") })[state];
const understood = computed(() => {
  const u = answer.value?.understood;
  if (!u) return [];
  const state = { open: ui("ouvertes"), closed: ui("clôturées"), overdue: ui("en retard"), unplanned: ui("sans créneau"), planned: ui("planifiées") }[u.state];
  const period = u.period && { today: ui("aujourd’hui"), this_week: ui("cette semaine"), this_month: ui("ce mois"), last_month: ui("le mois dernier"), this_year: ui("cette année"), last_days: ui("{days} derniers jours", { days: u.period.days }) }[u.period.code];
  return [u.nature && (u.nature === "preventive" ? ui("préventif") : ui("correctif")), state, period, u.client, u.site].filter(Boolean);
});
function toggle(key) {
  opened.value = opened.value === key ? "" : key;
  checked.value = "";
}
function openRef(r) {
  if (r.type === "field_report") emit("open-report", r.sourceId);
  else if (r.type === "work_order") emit("open-order", r.id);
  else if (r.workOrderId) emit("open-order", r.workOrderId);
  else if (r.type === "source") emit("open-source", r.id);
  else if (r.sourceId) emit("open-source", r.sourceId);
}
async function decide(l, decision) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    const done = await window.electronAPI.db.companyIntake.decideGroup(props.companyId, { key: l.group.key, decision, confirmed: true, expected: l.group.expected });
    notice.value =
      decision === "apply"
        ? ui("{applied} enregistrement(s) confirmé(s) ; {left} à revoir un par un.", done)
        : ui("{dismissed} proposition(s) écartée(s).", done);
    opened.value = "";
    checked.value = "";
    emit("changed");
    await load();
  } catch (e) {
    error.value = operationError(e, i18n.state.locale);
    await load();
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="brief" :aria-label="ui('Point du jour')" :aria-busy="loading">
    <header class="brief-head">
      <div>
        <p class="brief-overline">{{ ui("POINT DU JOUR") }}</p>
        <h3 v-if="!brief">{{ ui("Lecture de vos dossiers…") }}</h3>
        <h3 v-else-if="brief.empty">{{ ui("Rien à signaler.") }}</h3>
        <h3 v-else>
          {{ waiting ? ui("{count} décision(s) vous attendent.", { count: waiting }) : ui("Aucune décision en attente.") }}
          <span v-if="total('watch')">{{ ui("{count} point(s) à surveiller.", { count: total("watch") }) }}</span>
        </h3>
        <p class="brief-sub">{{ clientName || ui("Tous vos clients") }} · {{ windowLabel }} · {{ ui("Chaque chiffre s’ouvre sur les dossiers qu’il compte.") }}</p>
      </div>
      <button class="bz-btn bz-btn--ghost" :disabled="loading" @click="load">
        <span class="material-symbols-outlined" aria-hidden="true">refresh</span>{{ ui("Actualiser") }}
      </button>
    </header>
    <div v-if="written?.text" class="brief-written" :aria-busy="composing">
      <p>{{ written.text }}</p>
      <p class="brief-sub">
        <template v-if="written.by === 'model'">{{ ui("Rédigé par le modèle à partir des lignes ci-dessous ; chaque chiffre a été vérifié contre sa ligne.") }} <button class="brief-link" @click="keepPlain">{{ ui("Texte de base") }}</button></template>
        <template v-else-if="composing">{{ ui("Rédaction en cours…") }}</template>
        <template v-else-if="written.late">{{ ui("Le résumé rédigé n’est pas encore prêt : le texte de base est affiché, et sera remplacé si la rédaction aboutit.") }}</template>
        <template v-else-if="written.refused">{{ ui("Le texte rédigé par le modèle citait autre chose que ces lignes : il a été écarté.") }}</template>
        <button v-else-if="remoteModel && !written.kept" class="brief-link" @click="compose(true)">{{ ui("Rédiger avec le modèle") }}</button>
      </p>
    </div>
    <form class="brief-ask" @submit.prevent="ask()">
      <label class="brief-ask__field"><span class="material-symbols-outlined" aria-hidden="true">search</span>
        <input v-model="question" type="text" maxlength="500" :placeholder="ui('Posez une question, ou dites à l’équipe quoi faire : « préventif en retard », « prépare les visites du site nord »…')" :aria-label="ui('Question ou consigne pour l’équipe')" /></label>
      <button class="bz-btn" :disabled="busy || !question.trim()">{{ ui("Demander") }}</button>
      <button v-if="roles.length" type="button" class="bz-btn bz-btn--primary" :disabled="busy || !question.trim()" @click="prepareCommand">{{ ui("Confier à l’équipe") }}</button>
    </form>
    <article v-if="command" class="brief-line open brief-command">
      <div class="brief-line__body">
        <p class="brief-sub">{{ ui("L’équipe recevra cette tâche, mot pour mot :") }}</p>
        <p class="brief-command__text">{{ command.text }}</p>
        <label class="brief-command__role"><span>{{ ui("Rôle chargé de la tâche") }}</span>
          <select v-model="command.role"><option v-for="key in roles" :key="key" :value="key">{{ roleName(key) }}</option></select></label>
        <p v-if="!command.matched" class="brief-sub">{{ ui("Aucun rôle n’a été reconnu dans vos mots : vérifiez celui proposé.") }}</p>
        <p class="brief-sub">{{ teamPaused ? ui("L’équipe est en pause : la tâche attendra sa reprise.") : ui("Tout envoi à un client et toute action extérieure attendront votre accord.") }}</p>
        <div class="brief-actions">
          <button class="bz-btn bz-btn--primary" :disabled="busy || !command.role" @click="handOver">{{ ui("Confier") }}</button>
          <button class="bz-btn bz-btn--ghost" :disabled="busy" @click="command = null">{{ ui("Annuler") }}</button>
        </div>
      </div>
    </article>
    <article v-if="answer" class="brief-line open brief-answer">
      <div class="brief-line__body">
        <template v-if="answer.understood?.kind === 'query'">
          <p class="brief-answer__figure">
            <b class="bz-metric">{{ answer.sum != null ? money(answer.sum) : answer.count }}</b>
            <span v-if="answer.sum != null">{{ ui("sur {count} enregistrement(s)", { count: answer.count }) }}</span>
            <span v-for="chip in readback" :key="chip" class="brief-chip">{{ chip }}</span>
          </p>
          <p class="brief-sub">{{ answer.sum != null ? ui("Ce montant est la somme des enregistrements listés ci-dessous.") : ui("Ce chiffre est le nombre d’enregistrements listés ci-dessous.") }}</p>
          <table v-if="answer.groups?.length" class="brief-groups">
            <tbody><tr v-for="g in answer.groups" :key="g.key"><th scope="row">{{ queryGroupLabel(ui, answer.understood, g) }}</th><td>{{ g.count }}</td><td v-if="g.sum != null">{{ money(g.sum) }}</td></tr></tbody>
          </table>
          <ul><li v-for="r in answer.refs" :key="r.key">
            <button v-if="r.type === 'work_order'" class="brief-ref" @click="openRef(r)"><strong>{{ r.label }}</strong><span v-if="r.value != null">{{ money(r.value) }}</span></button>
            <p v-else class="brief-ref brief-ref--plain"><strong>{{ r.label }}</strong></p>
          </li></ul>
          <p v-if="answer.count > answer.refs.length" class="brief-sub">{{ ui("Les {shown} premiers sur {count}.", { shown: answer.refs.length, count: answer.count }) }}</p>
        </template>
        <template v-else-if="answer.understood">
          <p class="brief-answer__figure"><b class="bz-metric">{{ answer.count }}</b> {{ ui("intervention(s)") }} <span v-for="chip in understood" :key="chip" class="brief-chip">{{ chip }}</span></p>
          <p class="brief-sub">{{ ui("Ce chiffre est le nombre de dossiers listés ci-dessous.") }}</p>
          <ul><li v-for="r in answer.refs" :key="r.id"><button class="brief-ref" @click="openRef(r)"><strong>{{ r.label }}</strong></button></li></ul>
          <p v-if="answer.count > answer.refs.length" class="brief-sub">{{ ui("Les {shown} premiers sur {count}.", { shown: answer.refs.length, count: answer.count }) }}</p>
        </template>
        <p v-else-if="answer.refused">{{ queryRefusal(ui, answer.refused) }} {{ ui("Aucun chiffre n’est donné.") }}</p>
        <template v-else>
          <p>{{ ui("Question non comprise. Nommez ce que vous cherchez (interventions, devis, factures, pièces, contrats, équipements), un état, une période (ce mois, 30 derniers jours), un client, un site ou un équipement.") }}</p>
          <p v-if="answer.noModel" class="brief-sub">{{ ui("Une question libre demande un modèle de texte chargé. Sans lui, les mots ci-dessus suffisent.") }}</p>
        </template>
        <div class="brief-actions">
          <button v-if="answer.understood && answer.understood.via !== 'model'" class="bz-btn" :disabled="busy" @click="ask(true)">{{ ui("Ce n’est pas ma question") }}</button>
          <button class="bz-btn bz-btn--ghost" @click="answer = null">{{ ui("Fermer") }}</button>
        </div>
      </div>
    </article>
    <p v-if="brief?.hidden && (brief.hidden.documents || brief.hidden.proposals)" class="brief-sub brief-hidden">
      <span class="material-symbols-outlined" aria-hidden="true">filter_alt</span>{{ ui("{documents} document(s) et {proposals} proposition(s) ne sont rattachés à aucun client : affichez tous les clients pour les voir.", brief.hidden) }}
    </p>
    <p v-if="error" class="brief-error" role="alert">{{ error }}</p>
    <p v-if="notice" class="brief-notice" role="status">{{ notice }}<button :aria-label="ui('Fermer le message')" @click="notice = ''">×</button></p>
    <div v-if="brief?.empty && !guided" class="brief-empty">
      <span class="material-symbols-outlined" aria-hidden="true">task_alt</span>
      <p>{{ hasClients ? ui("Importez un registre, un rapport ou un message : l’équipe le classe et vous dit ce qui attend.") : ui("Ajoutez un client, ou importez votre registre : les sites, équipements et interventions en sont créés.") }}</p>
      <div class="brief-actions">
        <button class="bz-btn bz-btn--primary" @click="emit('go', 'documents')">{{ ui("Importer des documents") }}</button>
        <button v-if="!hasClients" class="bz-btn" @click="emit('add-client')">{{ ui("Ajouter un client") }}</button>
      </div>
    </div>
    <section v-if="handed.length" class="brief-section brief-section--handed">
      <h4><span class="material-symbols-outlined" aria-hidden="true">assignment_ind</span>{{ ui("Confié à l’équipe") }}</h4>
      <article v-for="h in handed" :key="h.issue.id" class="brief-line open brief-handed" :class="'is-' + h.state">
        <div class="brief-line__body">
          <p class="brief-handed__head"><strong>{{ visibleText(h.issue.title) }}</strong><span class="brief-chip">{{ roleName(h.issue.assigneeRole) }}</span><span class="brief-chip brief-handed__state">{{ stateLabel(h.state) }}</span></p>
          <ol class="brief-stages">
            <li v-for="st in h.stages" :key="st.id" :class="'is-' + st.status">
              <span class="material-symbols-outlined" aria-hidden="true">{{ st.status === "done" ? "check_circle" : st.status === "active" ? "progress_activity" : st.status === "waiting" ? "pending" : ["blocked", "cancelled"].includes(st.status) ? "error" : "radio_button_unchecked" }}</span>{{ ui(st.label) }}
              <small v-if="st.detail && !(h.asks && st.status === 'waiting')">{{ ui(visibleText(st.detail)) }}</small>
            </li>
          </ol>
          <CompanyQuestion v-if="h.asks" :issue="h.issue" :company-id="companyId" inline @answered="emit('changed')" />
          <p v-if="h.summary" class="brief-handed__summary">{{ visibleText(h.summary) }}</p>
          <p v-if="h.state !== 'done' && h.state !== 'cancelled' && teamPaused" class="brief-sub">{{ ui("L’équipe est en pause : la tâche attendra sa reprise.") }}</p>
          <div class="brief-actions">
            <button v-if="h.approval" class="bz-btn bz-btn--primary" @click="emit('open-review')">{{ ui("Voir ce qui attend votre accord") }}</button>
            <button class="bz-btn bz-btn--ghost" @click="emit('open-task', h.issue.id)">{{ ui("Ouvrir la tâche") }}</button>
          </div>
        </div>
      </article>
    </section>
    <section v-for="s in sections" :key="s.id" class="brief-section" :class="'brief-section--' + s.id">
      <h4><span class="material-symbols-outlined" aria-hidden="true">{{ s.icon }}</span>{{ ui(s.title) }}</h4>
      <article v-for="l in s.lines" :key="lineKey(s.id, l)" class="brief-line" :class="{ open: opened === lineKey(s.id, l) }">
        <button class="brief-line__head" :aria-expanded="opened === lineKey(s.id, l)" @click="toggle(lineKey(s.id, l))">
          <b class="bz-metric">{{ l.count }}</b>
          <span>{{ sentence(l).replace(/^\d+\s/, "") }}</span>
          <span class="material-symbols-outlined" aria-hidden="true">{{ opened === lineKey(s.id, l) ? "expand_less" : "expand_more" }}</span>
        </button>
        <div v-if="opened === lineKey(s.id, l)" class="brief-line__body">
          <p v-if="l.group" class="brief-sub">
            {{ l.code === "proposals_ready" ? ui("Échantillon de {shown} sur {count}. Vérifiez-le, puis décidez pour l’ensemble.", { shown: l.refs.length, count: l.count }) : ui("Ces lignes se corrigent une par une dans les documents entrants.") }}
            <template v-if="l.group.sources.length"> · {{ l.group.sources.map((x) => x.name).join(", ") }}</template>
          </p>
          <CompanyMaintenanceWeek v-if="l.code === 'week_proposed' && l.week" :proposal="l.week" :busy="busy" :problems="weekProblems" @accept="acceptWeek" @decline="declineWeek" @open-order="(id) => emit('open-order', id)" />
          <div v-else-if="l.code === 'week_accepted'" class="brief-decision">
            <p class="brief-sub">{{ ui("Les créneaux sont dans votre planning. Annuler retire ceux qui n’ont pas été modifiés depuis.") }}</p>
            <div class="brief-actions">
              <button class="bz-btn" :disabled="busy" @click="undoWeek">{{ ui("Annuler la semaine acceptée") }}</button>
              <button class="bz-btn bz-btn--ghost" @click="emit('go', 'planning')">{{ ui("Voir le planning") }}</button>
            </div>
          </div>
          <ul>
            <li v-for="r in l.refs" :key="r.id" class="brief-item">
              <button class="brief-ref" @click="openRef(r)">
                <strong>{{ r.label }}</strong>
                <small v-if="r.type === 'field_report'">{{ [ui("Envoyé par {name} pour le {date}", { name: r.technician, date: r.day }), r.site, r.photos ? ui("{count} photo(s)", { count: r.photos }) : "", r.signed ? ui("signé sur place") : ""].filter(Boolean).join(" · ") }}</small>
                <small v-else-if="r.error">{{ operationError(r.error, i18n.state.locale) }}</small>
                <small v-else-if="r.evidence" class="brief-evidence">{{ r.evidence }}</small>
                <small v-else-if="r.details" class="brief-evidence">{{ r.details }}</small>
                <small v-else-if="historyNote(r)">{{ historyNote(r) }}</small>
                <small v-else-if="r.endsOn">{{ r.endsOn }}</small>
              </button>
              <div v-if="r.type === 'field_report'" class="brief-action">
                <small>{{ ui("Rien n’est classé avant votre lecture : la visite, les pièces et les photos rejoignent le dossier quand vous le confirmez.") }}</small>
                <div class="brief-actions"><button class="bz-btn bz-btn--primary bz-btn--sm" @click="emit('open-report', r.sourceId)">{{ ui("Lire ce compte rendu") }}</button></div>
              </div>
              <div v-if="r.type === 'quote_needed'" class="brief-action">
                <ul class="brief-findings">
                  <li v-for="(f, i) in r.findings" :key="i">
                    <strong>{{ f.label }}</strong><span v-if="findingState(f)"> · {{ findingState(f) }}</span>
                    <small class="brief-evidence">{{ f.nextAction }}</small>
                    <small v-if="f.estimate">{{ ui("À prévoir selon le technicien : {values}", { values: estimateText(f.estimate) }) }}</small>
                    <small v-if="f.measurements">{{ ui("Mesures : {values}", { values: f.measurements }) }}</small>
                    <small>{{ f.by ? ui("Constat du {date} par {name}, classé au dossier", { date: f.on || "", name: f.by }) : ui("Constat du {date}, classé au dossier", { date: f.on || "" }) }}</small>
                  </li>
                </ul>
                <small>{{ ui("Aucun montant n’est proposé : le devis se chiffre avec les règles tarifaires de ce client, et reste un brouillon jusqu’à votre envoi.") }}</small>
                <label class="brief-field">{{ ui("Votre nom") }}<input v-model="owner" type="text" maxlength="120" /></label>
                <div class="brief-actions">
                  <button class="bz-btn bz-btn--primary bz-btn--sm" :disabled="busy" @click="emit('prepare-quote', r.workOrderId, r.findings[0])">{{ ui("Préparer le devis") }}</button>
                  <button class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy || !owner.trim()" @click="dismissQuote(r)">{{ ui("Pas de devis pour ce constat") }}</button>
                </div>
              </div>
              <div v-if="r.type === 'report'" class="brief-action">
                <small>{{ ui("{requested} demandée(s), {finished} terminée(s), {open} en cours à la fin du mois.", r.counts) }}</small>
                <small v-if="r.published">{{ r.auto ? ui("Publié sans vous consulter · autorisé par {name}", { name: r.decidedBy }) : ui("Publié · autorisé par {name}", { name: r.decidedBy }) }}</small>
                <small v-else>{{ ui("Le rapport n’est pas envoyé par e-mail : une fois publié, il apparaît sur la page de ce client, derrière son lien.") }}</small>
                <iframe v-if="reportHtml[r.id]" class="brief-report" sandbox="" :srcdoc="reportHtml[r.id]" :title="r.label"></iframe>
                <label class="brief-field">{{ ui("Votre nom") }}<input v-model="owner" type="text" maxlength="120" /></label>
                <div class="brief-actions">
                  <button class="bz-btn bz-btn--ghost bz-btn--sm" @click="toggleReport(r)">{{ reportHtml[r.id] ? ui("Masquer le rapport") : ui("Lire le rapport") }}</button>
                  <template v-if="!r.published">
                    <button class="bz-btn bz-btn--primary bz-btn--sm" :disabled="busy || !owner.trim()" @click="decideReport(r, 'approve')">{{ ui("Publier sur la page du client") }}</button>
                    <button class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy || !owner.trim()" @click="decideReport(r, 'dismiss')">{{ ui("Ne pas publier") }}</button>
                  </template>
                  <template v-else>
                    <button class="bz-btn bz-btn--sm" :disabled="busy || !owner.trim()" @click="withdrawReport(r)">{{ ui("Retirer de la page du client") }}</button>
                    <button v-if="!r.standing" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy || !owner.trim()" @click="standingReport(r, true)">{{ ui("Publier les prochains sans me consulter") }}</button>
                    <button v-else class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy" @click="standingReport(r, false)">{{ ui("Me redemander pour ce client") }}</button>
                  </template>
                </div>
              </div>
              <div v-if="r.type === 'action' && l.code === 'actions_proposed'" class="brief-action">
                <small>{{ actionEvidence(r) }}</small>
                <small v-if="r.refused" class="brief-warn">{{ operationError(r.refused, i18n.state.locale) }}</small>
                <template v-if="r.draft != null">
                  <small>{{ r.recipient ? ui("Destinataire : {recipient}", r) : ui("Aucune adresse enregistrée pour ce client : le message attendra dans la boîte d’envoi.") }}</small>
                  <label class="brief-field">{{ r.subject }}<textarea :value="drafts[r.id] ?? r.draft" rows="7" maxlength="4000" @input="drafts[r.id] = $event.target.value"></textarea></label>
                  <p v-if="pending === 'reword:' + r.id" class="brief-sub" role="status">{{ ui("Reformulation en cours…") }}</p>
                  <p v-else-if="typed(r)" class="brief-sub">{{ ui("Texte modifié par vous : il est vérifié de nouveau à l’approbation.") }}</p>
                  <p v-else-if="r.grounded" class="brief-sub brief-ready"><span class="material-symbols-outlined" aria-hidden="true">verified</span>{{ ui("Chaque date, référence et nom de ce texte figure dans le dossier.") }}</p>
                  <template v-else>
                    <p class="brief-warn" role="note"><span class="material-symbols-outlined" aria-hidden="true">report</span>{{ ui("À relire : ce texte cite ce que le dossier ne contient pas : {items}.", { items: r.issues.map((i) => i.value).filter(Boolean).join(", ") }) }}</p>
                    <label class="brief-check"><input v-model="readOk[r.id]" type="checkbox" /><span>{{ ui("J’ai relu ce message.") }}</span></label>
                  </template>
                </template>
                <label v-else class="brief-field">{{ ui("Créneau proposé") }}<input type="datetime-local" :value="slots[r.id] ?? localInput(r.scheduledAt)" @input="slots[r.id] = $event.target.value" /></label>
                <div class="brief-actions">
                  <button class="bz-btn bz-btn--primary bz-btn--sm" :disabled="busy || (r.draft != null && !r.grounded && !readOk[r.id] && !typed(r))" @click="decideAction(r, 'approve')">{{ r.draft == null ? ui("Retenir ce créneau") : r.kind === "acknowledge" ? ui("Approuver : prendre en compte") : ui("Approuver le message") }}</button>
                  <button v-if="r.draft != null" class="bz-btn bz-btn--sm" :disabled="busy || typed(r)" @click="reword(r)">{{ ui("Reformuler") }}</button>
                  <button v-if="r.draft != null && r.drafter !== 'template'" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy" @click="baseText(r)">{{ ui("Revenir au texte de base") }}</button>
                  <button class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy" @click="decideAction(r, 'dismiss')">{{ ui("Écarter") }}</button>
                </div>
              </div>
              <div v-else-if="r.type === 'action'" class="brief-action">
                <small>{{ r.scheduledAt ? ui("Retenu : {date} · autorisé par {name}", { date: when(r.scheduledAt), name: r.decidedBy }) : ui("Pris en compte · autorisé par {name}", { name: r.decidedBy }) }}</small>
                <div v-if="r.reversible" class="brief-actions">
                  <button v-if="pending !== 'undo:' + r.id" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy" @click="pending = 'undo:' + r.id">{{ ui("Annuler ce créneau") }}</button>
                  <button v-else class="bz-btn bz-btn--destructive bz-btn--sm" :disabled="busy" @click="undoAction(r)">{{ ui("Confirmer l’annulation") }}</button>
                </div>
              </div>
              <div v-else-if="r.type === 'auto'" class="brief-actions">
                <button v-if="pending !== 'undo:' + r.id" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy" @click="pending = 'undo:' + r.id">{{ ui("Annuler ce classement") }}</button>
                <button v-else class="bz-btn bz-btn--destructive bz-btn--sm" :disabled="busy" @click="undo(r)">{{ ui("Confirmer l’annulation") }}</button>
              </div>
              <div v-else-if="r.type === 'repeat'" class="brief-action">
                <ul class="brief-cited"><li v-for="o in r.orders" :key="o.id"><button class="brief-link" @click="emit('open-order', o.id)">{{ o.label }}</button></li></ul>
                <div class="brief-actions"><button v-if="roles.length" class="bz-btn bz-btn--sm" :disabled="busy" @click="analyse(r)">{{ ui("Confier l’analyse à l’équipe") }}</button></div>
              </div>
              <div v-else-if="r.type === 'drift'" class="brief-actions">
                <button v-if="r.slot" class="bz-btn bz-btn--sm" :disabled="busy" @click="fixSlot(r)">{{ ui("Fixer le créneau proposé : {date}", { date: when(r.slot) }) }}</button>
                <button class="bz-btn bz-btn--ghost bz-btn--sm" @click="emit('open-order', r.workOrderId)">{{ ui("Ouvrir le dossier") }}</button>
              </div>
              <div v-else-if="r.type === 'late_ack'" class="brief-action">
                <ul class="brief-cited"><li v-for="o in r.orders" :key="o.id"><button class="brief-link" @click="emit('open-order', o.id)">{{ o.label }}</button></li></ul>
                <small v-if="r.acting">{{ ui("Votre consigne prépare déjà ces accusés : ils attendent votre accord dans « À décider ».") }}</small>
                <template v-else>
                  <label class="brief-field">{{ ui("Votre nom") }}<input v-model="owner" type="text" maxlength="120" /></label>
                  <div class="brief-actions"><button class="bz-btn bz-btn--sm" :disabled="busy || !owner.trim()" @click="actOnPolicy(r)">{{ ui("Faire préparer les accusés par la consigne") }}</button></div>
                </template>
              </div>
              <div v-else-if="r.type === 'finding'" class="brief-actions">
                <button class="bz-btn bz-btn--sm" :disabled="busy" @click="followup(r)">{{ ui("Préparer la suite") }}</button>
              </div>
              <div v-else-if="r.type === 'quote_approval'" class="brief-request">
                <small>{{ ui("Accord donné sur la page du client par {name} le {date}, pour {amount} TTC. Nom saisi par le client, non vérifié.", { name: r.signer, date: givenWhen(r.givenAt), amount: money(r.totalCents) }) }}</small>
                <small v-if="r.changed" class="brief-warn-text">{{ ui("Ce devis a changé depuis cet accord : il ne peut plus être accepté sur cette base.") }}</small>
                <small>{{ ui("Accepter marque le devis comme accepté, avec cet accord pour preuve. Ce n’est pas un bon de commande.") }}</small>
                <label>{{ ui("Votre nom") }}<input v-model="owner" type="text" maxlength="120" /></label>
                <div class="brief-actions">
                  <button class="bz-btn bz-btn--primary bz-btn--sm" :disabled="busy || !owner.trim() || r.changed" @click="decideApproval(r, 'accept')">{{ ui("Accepter le devis") }}</button>
                  <button class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy || !owner.trim()" @click="decideApproval(r, 'decline')">{{ ui("Ne pas retenir cet accord") }}</button>
                </div>
              </div>
              <div v-else-if="r.type === 'client_request'" class="brief-request">
                <small>{{ ui("Texte saisi par le client, non vérifié.") }}</small>
                <label>{{ ui("Site") }}<select :value="requestSite[r.id] || sitesOf(r.clientId)[0]?.id" @change="requestSite[r.id] = $event.target.value"><option v-for="site in sitesOf(r.clientId)" :key="site.id" :value="site.id">{{ site.name }}</option></select></label>
                <label>{{ ui("Votre nom") }}<input v-model="owner" type="text" maxlength="120" /></label>
                <div class="brief-actions">
                  <button class="bz-btn bz-btn--primary bz-btn--sm" :disabled="busy || !owner.trim() || !sitesOf(r.clientId).length" @click="decideRequest(r, 'accept')">{{ ui("Accepter : créer l’intervention") }}</button>
                  <button class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy || !owner.trim()" @click="decideRequest(r, 'reject')">{{ ui("Rejeter") }}</button>
                </div>
              </div>
            </li>
          </ul>
          <p v-if="!l.group && l.refs.length && l.count > l.refs.length" class="brief-sub">{{ ui("Les {shown} premiers sur {count}.", { shown: l.refs.length, count: l.count }) }}</p>
          <div v-if="l.code === 'proposals_ready'" class="brief-decision">
            <label><input type="checkbox" :checked="checked === lineKey(s.id, l)" @change="checked = $event.target.checked ? lineKey(s.id, l) : ''" />
              <span>{{ ui("J’ai vérifié l’échantillon ; les {count} propositions peuvent être enregistrées.", { count: l.count }) }}</span></label>
            <div class="brief-actions">
              <button class="bz-btn bz-btn--primary" :disabled="busy || checked !== lineKey(s.id, l)" @click="decide(l, 'apply')">{{ ui("Confirmer les {count}", { count: l.count }) }}</button>
              <button class="bz-btn bz-btn--ghost" @click="emit('go', 'documents')">{{ ui("Revoir une par une") }}</button>
              <button class="bz-btn bz-btn--ghost" :disabled="busy || checked !== lineKey(s.id, l)" @click="decide(l, 'dismiss')">{{ ui("Écarter les {count}", { count: l.count }) }}</button>
            </div>
          </div>
          <div v-else-if="l.code === 'autonomy_offered'" class="brief-decision">
            <p class="brief-sub">{{ ui("Vous avez confirmé cette catégorie {count} fois de suite sans rien corriger. Activé, le classement se fait sans vous ; chaque enregistrement reste annulable, et une annulation désactive le classement automatique.", { count: l.count }) }}</p>
            <label class="brief-field">{{ ui("Votre nom") }}<input v-model="owner" type="text" maxlength="120" /></label>
            <label><input type="checkbox" :checked="checked === lineKey(s.id, l)" @change="checked = $event.target.checked ? lineKey(s.id, l) : ''" />
              <span>{{ ui("J’autorise le classement automatique de cette catégorie.") }}</span></label>
            <div class="brief-actions"><button class="bz-btn bz-btn--primary" :disabled="busy || !owner.trim() || checked !== lineKey(s.id, l)" @click="enableAutonomy(l)">{{ ui("Activer") }}</button></div>
          </div>
          <div v-else-if="l.code === 'action_autonomy_offered'" class="brief-decision">
            <p class="brief-sub">{{ ui("Vous avez approuvé ce type d’action {count} fois de suite sans rien changer. Activé, il se fait sans vous consulter, pour tous vos clients. Un texte qui cite ce que le dossier ne contient pas attend toujours votre lecture, et vous pouvez arrêter à tout moment dans les réglages.", { count: l.count }) }}</p>
            <label class="brief-field">{{ ui("Votre nom") }}<input v-model="owner" type="text" maxlength="120" /></label>
            <label><input type="checkbox" :checked="checked === lineKey(s.id, l)" @change="checked = $event.target.checked ? lineKey(s.id, l) : ''" />
              <span>{{ ui("J’autorise ce type d’action sans me consulter.") }}</span></label>
            <div class="brief-actions"><button class="bz-btn bz-btn--primary" :disabled="busy || !owner.trim() || checked !== lineKey(s.id, l)" @click="enableActionAutonomy(l)">{{ ui("Activer") }}</button></div>
          </div>
          <div v-else-if="DESTINATION[l.code]" class="brief-actions">
            <button class="bz-btn" @click="emit('go', ...DESTINATION[l.code])">{{ ui("Ouvrir la liste complète") }}<span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span></button>
          </div>
        </div>
      </article>
    </section>
  </section>
</template>

<style scoped>
.brief { display: grid; gap: 24px; min-width: 0; }
.brief-warn-text { color: var(--bz-fg); font-weight: 600; }
.brief-findings { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.brief-findings li { display: grid; gap: 2px; min-width: 0; overflow-wrap: anywhere; }
.brief-report { width: 100%; height: 420px; border: 1px solid var(--bz-border); border-radius: 8px; background: var(--bz-bg); }
.brief-head { display: flex; gap: 16px; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; }
.brief-head h3 { margin: 4px 0; font-size: 24px; line-height: 1.25; overflow-wrap: anywhere; }
.brief-head h3 span { color: var(--bz-fg-mid); }
.brief-overline { margin: 0; font-size: 12px; letter-spacing: 0.08em; color: var(--bz-fg-mid); }
.brief-sub { margin: 0; color: var(--bz-fg-mid); font-size: 14px; overflow-wrap: anywhere; }
.brief-written { display: grid; gap: 4px; }
.brief-line__body ul.brief-cited { display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; font-size: 14px; max-height: none; overflow: visible; }
.brief-cited .brief-link { color: var(--bz-fg-mid); text-align: left; overflow-wrap: anywhere; }
.brief-written > p:first-child { margin: 0; font-size: 16px; line-height: 1.6; overflow-wrap: anywhere; max-width: 72ch; }
.brief-link { padding: 0; background: none; border: 0; color: var(--bz-fg); font: inherit; text-decoration: underline; cursor: pointer; }
.brief-link:focus-visible { outline: 2px solid var(--bz-border-brand); outline-offset: 2px; }
.brief-error { margin: 0; color: var(--bz-warning); }
.brief-notice { margin: 0; display: flex; gap: 12px; justify-content: space-between; padding: 12px 16px; border: 1px solid var(--bz-border); border-radius: 12px; background: var(--bz-panel); }
.brief-notice button { background: none; border: 0; color: inherit; cursor: pointer; font-size: 18px; line-height: 1; }
.brief-empty { display: grid; gap: 12px; justify-items: start; padding: 24px; border: 1px dashed var(--bz-border); border-radius: 16px; }
.brief-empty p { margin: 0; max-width: 60ch; }
.brief-section { display: grid; gap: 8px; }
.brief-section h4 { display: flex; gap: 8px; align-items: center; margin: 0 0 4px; font-size: 14px; color: var(--bz-fg-mid); font-weight: 600; }
.brief-line { border: 1px solid var(--bz-border); border-radius: 12px; background: var(--bz-panel); min-width: 0; }
.brief-section--decide .brief-line { border-color: var(--bz-accent); }
.brief-line__head { display: grid; grid-template-columns: minmax(40px, auto) 1fr auto; gap: 12px; align-items: center; width: 100%; padding: 12px 16px; background: none; border: 0; color: inherit; font: inherit; text-align: left; cursor: pointer; min-height: 48px; }
.brief-line__head b { font-size: 20px; }
.brief-line__head > span:nth-child(2) { overflow-wrap: anywhere; }
.brief-line__head:focus-visible, .brief-ref:focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; border-radius: 12px; }
.brief-line__body { display: grid; gap: 12px; padding: 0 16px 16px; }
.brief-line__body ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; max-height: 320px; overflow: auto; }
.brief-ref { display: grid; gap: 2px; width: 100%; padding: 8px 12px; background: none; border: 0; border-top: 1px solid var(--bz-border); color: inherit; font: inherit; text-align: left; cursor: pointer; }
.brief-ref strong { font-weight: 600; overflow-wrap: anywhere; }
.brief-ref small { color: var(--bz-fg-mid); overflow-wrap: anywhere; }
.brief-evidence { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.brief-decision { display: grid; gap: 12px; padding-top: 12px; border-top: 1px solid var(--bz-border); }
.brief-decision label { display: flex; gap: 8px; align-items: flex-start; }
.brief-decision input { accent-color: var(--bz-accent); width: 16px; height: 16px; flex: 0 0 16px; margin-top: 4px; }
.brief-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.brief-ask { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.brief-ask__field { flex: 1 1 280px; display: flex; gap: 8px; align-items: center; padding: 0 12px; min-height: 44px; border: 1px solid var(--bz-border); border-radius: 12px; background: var(--bz-panel); color: var(--bz-fg-mid); }
.brief-ask__field input { flex: 1; min-width: 0; background: none; border: 0; outline: 0; color: var(--bz-fg); font: inherit; min-height: 40px; }
.brief-ask__field:focus-within { border-color: var(--bz-accent); }
.brief-ask .bz-btn { width: auto; flex: none; }
.brief-command__text, .brief-handed__summary { margin: 0; padding: 8px 12px; border-left: 3px solid var(--bz-accent); background: var(--bz-canvas); border-radius: var(--bz-r-sm); overflow-wrap: anywhere; white-space: pre-wrap; }
.brief-command .brief-line__body, .brief-handed .brief-line__body { padding-top: 16px; }
.brief-command__role { display: grid; gap: 4px; font-size: 14px; color: var(--bz-fg-mid); max-width: 360px; }
.brief-handed__head { margin: 0; display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
.brief-handed__head strong { overflow-wrap: anywhere; flex: 1 1 240px; }
.brief-handed.is-waiting .brief-handed__state, .brief-handed.is-blocked .brief-handed__state { border-color: var(--bz-accent); color: var(--bz-fg); }
.brief-stages { list-style: none; margin: 0; padding: 0; display: flex; gap: 4px 16px; flex-wrap: wrap; font-size: 13px; color: var(--bz-fg-mid); }
.brief-stages li { display: flex; gap: 4px; align-items: center; flex-wrap: wrap; }
.brief-stages .material-symbols-outlined { font-size: 16px; }
.brief-stages .is-done, .brief-stages .is-active, .brief-stages .is-waiting { color: var(--bz-fg); }
.brief-stages .is-waiting .material-symbols-outlined, .brief-stages .is-active .material-symbols-outlined { color: var(--bz-accent); }
.brief-stages small { flex-basis: 100%; color: var(--bz-fg-mid); overflow-wrap: anywhere; }
.brief-answer__figure { margin: 12px 0 0; display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
.brief-answer__figure b { font-size: 28px; }
.brief-groups { border-collapse: collapse; font-size: 14px; max-width: 520px; width: 100%; }
.brief-groups th, .brief-groups td { padding: 4px 8px 4px 0; text-align: left; border-bottom: 1px solid var(--bz-border); font-weight: 400; overflow-wrap: anywhere; }
.brief-groups td { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.brief-ref--plain { margin: 0; cursor: default; }
.brief-ref span { color: var(--bz-fg-mid); font-variant-numeric: tabular-nums; }
.brief-chip { padding: 2px 8px; border: 1px solid var(--bz-border); border-radius: 8px; font-size: 13px; color: var(--bz-fg-mid); }
.brief-hidden { display: flex; gap: 8px; align-items: flex-start; }
.brief-item { display: grid; gap: 4px; }
.brief-item > .brief-actions { padding: 0 12px 8px; }
.brief-request { display: grid; gap: 8px; padding: 0 12px 12px; }
.brief-request label, .brief-field { display: grid; gap: 4px; font-size: 13px; color: var(--bz-fg-mid); }
.brief-request select, .brief-command select, .brief-request input, .brief-field input { font: inherit; color: var(--bz-fg); background: var(--bz-bg); border: 1px solid var(--bz-border); border-radius: 8px; padding: 8px 12px; min-height: 40px; max-width: 360px; width: 100%; }
.brief-request small { color: var(--bz-fg-mid); }
.brief-action { display: grid; gap: 8px; padding: 0 12px 12px; min-width: 0; }
.brief-action small { color: var(--bz-fg-mid); overflow-wrap: anywhere; }
.brief-action textarea { font: inherit; color: var(--bz-fg); background: var(--bz-bg); border: 1px solid var(--bz-border); border-radius: 8px; padding: 8px 12px; width: 100%; max-width: 640px; box-sizing: border-box; resize: vertical; }
.brief-action textarea:focus-visible, .brief-field input:focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; }
.brief-ready, .brief-warn { display: flex; gap: 8px; align-items: flex-start; margin: 0; font-size: 14px; overflow-wrap: anywhere; }
.brief-warn { color: var(--bz-warning); }
.brief-ready .material-symbols-outlined, .brief-warn .material-symbols-outlined { font-size: 18px; flex: none; }
.brief-check { display: flex; gap: 8px; align-items: flex-start; font-size: 14px; }
.brief-check input { accent-color: var(--bz-accent); width: 16px; height: 16px; flex: 0 0 16px; margin-top: 4px; }
.brief-request select, .brief-command select, .brief-request input, .brief-field input { box-sizing: border-box; }
/* A request is decided in place: its form is never cut by the list's scroll area. */
.brief-line__body ul:has(.brief-request), .brief-line__body ul:has(.brief-action) { max-height: none; overflow: visible; }
.brief-actions .bz-btn { width: auto; flex: none; }
@media (max-width: 640px) {
  .brief-head h3 { font-size: 20px; }
  .brief-actions .bz-btn { flex: 1 1 100%; }
}
</style>
