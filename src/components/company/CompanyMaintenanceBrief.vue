<script setup>
import "./company-brief.css";
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from "vue";
import { vTip } from "../../services/company/guide/tooltip.js";
import { vCount } from "../../services/company/countUp.js";
import { i18n } from "../../i18n/index.js";
import { operationText, operationError } from "../../i18n/operations.js";
import { readableBrief, unreadLine } from "../../shared/briefShape.js";
import { clockAt, clockWords, instantAt, shortTime, skippedClock, slotWords, slotZone, zoneSuffix } from "../../shared/proposalDay.js";
import { deadlineWords } from "../../services/company/deadlineWords.js";
import { intakeLabel } from "../../shared/companyIntake.js";
import { estimateText } from "../../shared/fieldReport.js";
import { MAINTENANCE_SOON_DAYS } from "../../shared/regulatedDue.js";
import * as gmao from "../../services/company/gmao.js";
import { policySentence, queryReadback, queryGroupLabel, queryRefusal } from "../../services/company/maintenanceCopy.js";
import { queryPrompt } from "../../shared/maintenanceQueries.js";
import { summaryPrompt } from "../../shared/maintenanceSummary.js";
import { countParts, markedCount, nothingText } from "../../services/company/teamCopy.js";
import { orderIn } from "../../shared/teamOrders.js";
import { checkReading } from "../../shared/sentenceReading.js";
import { useSentenceReader, isNoModel } from "../../services/company/sentenceReader.js";
import CompanyReaderState from "./CompanyReaderState.vue";
import BriefLineGuard from "./BriefLineGuard.js";
import { useWrittenBrief } from "../../services/company/writtenBrief.js";
import { proposalRewordPrompt, rewordedText } from "../../shared/maintenanceDrafts.js";
import { routeCommand, commandTask, commandTasks } from "../../shared/maintenanceCommands.js";
import { taskProgress } from "../../services/company/workflowProgress.js";
import { formatRoleTitle } from "../../services/company/presentation.js";
import { approvalSentence } from "../../services/company/approvalPresentation.js";
import { visibleText } from "../../shared/visibleText.js";
import CompanyQuestion from "./CompanyQuestion.vue";
import CompanyMaintenanceWeek from "./CompanyMaintenanceWeek.vue";
import CompanyRegisterQuestion from "./CompanyRegisterQuestion.vue";
import CompanyContextSent from "./CompanyContextSent.vue";
import CompanySourced from "./CompanySourced.vue";
import CompanyWorkFound from "./CompanyWorkFound.vue";
import SecondStep from "./SecondStep.vue";
import ApprovalCard from "./ApprovalCard.vue";
import { sendFailureText } from "../../services/company/sendFailure.js";
import { clientReportCard, clientRequestCard, maintenanceProposalCard, proposalGroupCard, quoteAgreementCard, quoteFindingCard, standingReportCard } from "../../services/company/approvalCard.js";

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
  // The text models the team's roles run on: the one the owner's sentences are read with.
  models: { type: Array, default: () => [] },
  teamPaused: { type: Boolean, default: false },
  createTask: { type: Function, default: null },
});
const emit = defineEmits(["open-order", "open-source", "go", "add-client", "add-site", "changed", "open-review", "open-task", "prepare-quote", "open-report", "open-cited"]);
// A source an answer cites opens where it lives: an intervention here, anything else in its own view.
const openCited = (target) => (target?.record?.kind === "workOrder" ? emit("open-order", target.record.id) : emit("open-cited", target));
const ui = (source, params) => operationText(source, i18n.state.locale, params);
const brief = ref(null),
  loading = ref(false),
  error = ref(""),
  notice = ref(""),
  opened = ref(""),
  checked = ref(""),
  busy = ref(false);
// A reading that failed: with no brief to show, the heading says so instead of reading on for good.
const unread = ref(false);
let serial = 0;
async function load() {
  const mine = ++serial;
  loading.value = !brief.value;
  try {
    // A brief the screen cannot word fails as a reading does (review 34): it threw while rendering, and stayed loading.
    const next = readableBrief(await gmao.brief(props.companyId, { clientId: props.clientId || null }));
    if (mine !== serial) return;
    brief.value = next;
    // Only a failed reading is cleared by a good one: a refused decision stays on screen.
    if (unread.value) error.value = "";
    unread.value = false;
  } catch (e) {
    // The heading already says a brief could not be read; the line under it gives any other reason.
    if (mine === serial) { error.value = e?.unreadable && !brief.value ? "" : operationError(e, i18n.state.locale); unread.value = true; }
  } finally {
    if (mine === serial) loading.value = false;
  }
}
watch(() => [props.companyId, props.clientId], () => { brief.value = null; unread.value = false; opened.value = ""; load(); });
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
  ["watch", "Points à surveiller", "visibility"],
  ["unplaced", "Non classé", "help"],
  ["arrived", "Arrivé", "inbox"],
  ["done", "Fait par l’équipe", "task_alt"],
];
// A line this screen has no sentence for cannot be shown either (review 37): it says so where it stood, and its code
// is never put on screen in place of words.
const wordable = (l) => { try { return Boolean(worded(l)); } catch { return false; } };
const sections = computed(() => SECTIONS.map(([id, title, icon]) => ({ id, title, icon, lines: (brief.value?.sections[id] || []).map((l, at) => (l.unreadable || wordable(l) ? l : unreadLine(at))) })).filter((s) => s.lines.length));
// One part of the brief can be looked at alone; the same click brings the others back.
const only = ref("");
const shown = computed(() => (only.value && sections.value.some((s) => s.id === only.value) ? sections.value.filter((s) => s.id === only.value) : sections.value));
const total = (id) => (sections.value.find((s) => s.id === id)?.lines || []).reduce((n, l) => n + (["autonomy_offered", "action_autonomy_offered", "week_proposed"].includes(l.code) ? 1 : l.count), 0); // an offer is one decision, whatever the streak behind it
const nature = (l) => (l.params.nature === "preventive" ? ui("préventif") : l.params.nature ? ui("correctif") : "");
const kind = (l) => [intakeLabel(l.params.type, i18n.state.locale), nature(l)].filter(Boolean).join(" · ");
// A line the screen cannot word says so, wherever its sentence is read: on its own line, and in the written brief.
const UNREAD = "Cette ligne n’a pas pu être lue.";
function sentence(l) {
  if (l.unreadable) return ui(UNREAD);
  try { return worded(l) || ui(UNREAD); } catch { return ui(UNREAD); }
}
// A catalog sentence written "one | several": the form is chosen by the count's value, and the count is placed as it
// was given, so the brief can emphasise it (`parts`).
const counted = (forms, count) => { const v = String(forms).split(" | "); return v[Number(count) === 1 ? 0 : Math.min(1, v.length - 1)]; };
function worded(l) {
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
      messages_failed: counted(i18n.t("companyScreen.briefMessagesFailed", p), l.count),
      messages_unconfirmed: counted(i18n.t("companyScreen.briefMessagesUnconfirmed", p), l.count),
      field_reports_to_read: ui("{count} compte(s) rendu(s) de terrain à lire", p),
      // Checked at receipt against what the work order asks: one lacking something is an exception to read, a
      // complete one was filed by code and is only reported.
      field_reports_incomplete: counted(i18n.t("companyScreen.briefReportsIncomplete", p), l.count),
      field_reports_filed: counted(i18n.t("companyScreen.briefReportsFiled", p), l.count),
      field_reports_times: counted(i18n.t("companyScreen.briefReportsTimes", p), l.count),
      // Review 73-A: a report that reached the office after its work order was closed or given to someone else.
      field_reports_late: counted(i18n.t("companyScreen.briefReportsLate", p), l.count),
      field_entries_refused: counted(i18n.t("companyScreen.briefEntriesRefused", p), l.count),
      calendar_visits_held: counted(i18n.t("companyScreen.briefCalendarHeld", p), l.count),
      calendar_writes_failed: counted(i18n.t("companyScreen.briefCalendarFailed", p), l.count),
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
      // Contract deadlines against who is on duty (shared/dutyHours.js): the catalog words them, in every language.
      deadlines_unattended: counted(i18n.t("companyScreen.briefDeadlinesUnattended", p), l.count),
      deadlines_missed: counted(i18n.t("companyScreen.briefDeadlinesMissed", p), l.count),
      duty_hours_missing: counted(i18n.t("companyScreen.briefDutyHoursMissing", p), l.count),
      // Regulated outputs (shared/regulatedDue.js): what is due, each record opening its block on its equipment.
      maintenance_overdue: counted(i18n.t("companyScreen.briefMaintenanceOverdue", p), l.count),
      maintenance_due_soon: counted(i18n.t("companyScreen.briefMaintenanceSoon", { ...p, days: MAINTENANCE_SOON_DAYS }), l.count),
      maintenance_unrecorded: counted(i18n.t("companyScreen.briefMaintenanceUnrecorded", p), l.count),
      attestations_to_prepare: counted(i18n.t("companyScreen.briefAttestToPrepare", p), l.count),
      attestations_late: counted(i18n.t("companyScreen.briefAttestLate", p), l.count),
      leak_checks_overdue: counted(i18n.t("companyScreen.briefLeakOverdue", p), l.count),
      regulated_to_complete: counted(i18n.t("companyScreen.briefRegulatedToComplete", p), l.count),
      actions_proposed: { acknowledge: ui("{count} accusé(s) de réception préparé(s) par vos consignes", p), slot: ui("{count} créneau(x) proposé(s) par vos consignes", p), visit: ui("{count} date(s) de visite préventive proposée(s) par vos consignes", p),
        announce: ui("{count} annonce(s) de visite préparée(s) par vos consignes", p), followup_offer: ui("{count} proposition(s) de suite à adresser au client", p) }[l.params.kind],
      quote_approvals: ui("{count} accord(s) de client sur devis, à accepter", p),
      quotes_to_prepare: ui("{count} constat(s) de technicien à chiffrer", p),
      findings_at_sales: ui("{count} constat(s) proposé(s) à l’équipe qui vend, sans réponse du client", p),
      findings_sold: ui("{count} constat(s) vendu(s) : travaux repris sur leur intervention", p),
      work_received: ui("{count} travaux acceptés par un client, transmis par une autre équipe : à prendre en charge", p),
      facts_disputed: ui("{count} fait(s) sur lesquels vos dossiers ne s’accordent pas : l’équipe attend votre choix", p),
      reports_proposed: ui("{count} rapport(s) mensuel(s) prêt(s) pour vos clients", p),
      reports_published: ui("{count} rapport(s) mensuel(s) publié(s) sur la page du client", p),
      week_proposed: ui("{count} intervention(s) proposée(s) pour la semaine du {day}", { count: l.count, day: l.week ? weekDay(l.week.week.days[0]) : "" }),
      week_accepted: ui("{count} intervention(s) planifiée(s) par la semaine acceptée du {day}", { count: l.count, day: l.week ? weekDay(l.week.week.days[0]) : "" }),
      actions_carried_out: ui("{count} action(s) menée(s) sans vous consulter · {kind}", { count: l.count, kind: actionKind(l.params.kind) }),
      actions_declined: ui("{count} proposition(s) refusée(s), avec votre raison", { count: l.count }),
      action_autonomy_offered: ui("{count} approbations sans modification · peut se faire sans vous consulter · {kind}", { count: l.count, kind: actionKind(l.params.kind) }),
    }[l.code]
  );
}
// Where the rest of a line's records live, for the lines the owner settles outside the brief.
const DESTINATION = {
  messages_to_send: ["outbox"], messages_prepared: ["outbox"], messages_failed: ["outbox"], messages_unconfirmed: ["outbox"], ready_to_invoice: ["interventions", "open"], purchases_to_decide: ["purchasing"],
  preventive_overdue: ["planning"], preventive_next_30_days: ["planning"], planned_today: ["planning"], corrective_unplanned: ["interventions", "unplanned"],
  documents_received: ["documents"], documents_waiting_team: ["documents"], documents_unread: ["documents"], recordings_to_hear: ["documents"], proposals_held: ["documents"],
  filed_corrective: ["interventions"], filed_preventive: ["planning"], closed: ["interventions", "completed"],
  policy_breach: ["interventions", "open"], report_closes_dossier: ["interventions", "open"], duplicates_suspected: ["interventions", "open"],
  contract_lapsing: ["clients"], client_without_contact: ["clients"], site_without_client: ["clients"], autonomy_offered: ["settings"], actions_carried_out: ["settings"],
};
// A deadline's line in the owner's words: when it falls due, its state, who was on duty (deadlineWords.js).
const deadlineNote = (r) => { const w = deadlineWords(r.reading, r.zone); return { tone: w.tone, text: [w.due, w.state, w.detail].filter(Boolean).join(" · ") }; };
// The owner has something to enter when the hours are missing or a deadline has nobody on duty. The hours and the
// on-call periods are the team's: one client's brief shows the line, and leads nowhere.
const dutyToEnter = (l) => !props.clientId && (l.code === "duty_hours_missing" || (["deadlines_unattended", "deadlines_missed"].includes(l.code) && l.refs.some((r) => r.reading?.nobody || r.reading?.known === false)));
const lineKey = (section, l) => `${section}:${l.code}:${l.unreadable ? l.at : l.group?.key || l.policy?.id || l.autonomy?.kind || l.params?.kind || ""}`;
// A day or a time of a work order is worded on its contract's clock (`zone`, sent with the line), not the device's.
// A record that holds no date says so (review 37): wording nothing threw, and froze the line it was on.
const day = (ms, zone) => slotWords(ms, i18n.state.locale, zone, { day: "numeric", month: "long" }) ?? ui("date inconnue");
const windowLabel = computed(() => (brief.value && brief.value.generatedAt - brief.value.since > 25 * 3600000 ? ui("Depuis votre dernier passage, le {date}", { date: day(brief.value.since) }) : ui("Sur les dernières 24 heures")));
// The name the owner signs decisions with, typed once for this visit.
const owner = ref(""), pending = ref(""), requestSite = ref({});
// Taking something away takes two steps: the first button opens the second below it, a separate button that
// names the act and hears nothing for its first 400 ms (`SecondStep.vue`). The same first click closes it again.
const armed = ref("");
const arm = (key) => { armed.value = armed.value === key ? "" : key; };
// The coming week: accepted as proposed or with the owner's changes, checked again by the fixed rules in the main process.
const weekDay = (dayKey) => {
  const [y, m, d] = /^\d{4}-\d{2}-\d{2}$/.test(dayKey) ? dayKey.split("-").map(Number) : [];
  const date = new Date(y, m - 1, d);
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString(i18n.state.locale, { day: "numeric", month: "long" }) : ui("date inconnue");
};
const weekProblems = ref([]);
async function acceptWeek(picks) {
  if (busy.value) return;
  mark("week");
  marked = false;
  busy.value = true;
  error.value = "";
  weekProblems.value = [];
  try {
    const r = await gmao.week(props.companyId, "accept", { picks, confirmed: true, decidedBy: owner.value });
    if (!r.accepted) { weekProblems.value = r.problems; cardError.value = ui("La semaine n’a pas été enregistrée : {count} intervention(s) ne tiennent pas là où vous les avez placées.", { count: r.problems.length }); return; }
    notice.value = ui("{count} intervention(s) planifiée(s). Rien n’a été envoyé aux clients.", { count: r.count });
    emit("changed");
    await load();
  } catch (e) { failed(e); }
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
// Publish, or decline with the owner's reason: main keeps it, and refuses a refusal without one.
const decideReport = (r, decision, reason) => mark(`report:${r.id}`) || run(() => gmao.reports(props.companyId, "decide", { id: r.id, decision, ...(decision === "dismiss" ? { reason } : {}), confirmed: true, decidedBy: owner.value, locale: i18n.state.locale }),
  decision === "approve" ? ui("Rapport publié sur la page du client. Il n’a pas été envoyé par e-mail.") : ui("Rapport écarté. Il ne sera pas publié."));
const withdrawReport = (r) => run(() => gmao.reports(props.companyId, "withdraw", { id: r.id, decidedBy: owner.value }), (x) => (x.standingEnded ? ui("Rapport retiré de la page du client. Les prochains vous seront de nouveau proposés.") : ui("Rapport retiré de la page du client.")));
// A standing approval of one client's reports is granted on its card, or declined there with the owner's reason, which
// main keeps in the trail; stopping it is one click, from this client's report.
const grantStanding = (r) => mark(`standing:${r.id}`) || run(() => gmao.reports(props.companyId, "setStanding", { clientId: r.clientId, enabled: true, confirmed: true, enabledBy: owner.value }),
  ui("Les prochains rapports de ce client seront publiés sans vous consulter. Vous pouvez arrêter à tout moment."));
// The card stays open while its decision is saved, so an error shows on it; a decline closes it.
const standingOpen = ref("");
const declineStanding = (r, reason) => mark(`standing:${r.id}`) || run(async () => { const x = await gmao.reports(props.companyId, "setStanding", { clientId: r.clientId, enabled: false, declined: true, reason, enabledBy: owner.value }); standingOpen.value = ""; return x; },
  ui("Les prochains rapports de ce client vous seront proposés."));
const stopStanding = (r) => run(() => gmao.reports(props.companyId, "setStanding", { clientId: r.clientId, enabled: false, enabledBy: owner.value }), ui("Les prochains rapports de ce client vous seront proposés."));
// Declined on its approval card, with the owner's reason: main keeps it, and refuses a refusal without one.
const declineWeek = (reason) => mark("week") || run(() => gmao.week(props.companyId, "decline", { decidedBy: owner.value, reason }), ui("Semaine refusée. Elle ne sera plus proposée ; chaque demande reste traitée par vos consignes."));
const undoWeek = () => run(() => gmao.week(props.companyId, "undo", { confirmed: true, decidedBy: owner.value }), (r) => ui("{undone} créneau(x) retiré(s) ; {kept} déjà modifié(s) depuis sont restés en place.", r));
// A finding that calls for a quote: start the ordinary quote on that dossier, or set it aside by name.
// Where a finding proposed to the sales team stands, read from its case there.
const caseState = (r) => {
  const v = { team: r.team, amount: r.amountCents != null ? money(r.amountCents) : "" };
  if (r.stage === "accepted") return r.handed ? ui("Accepté par le client pour {amount} · transmis par {team}", v) : ui("Accepté par le client pour {amount} · {team} ne vous a pas encore transmis les travaux", v);
  if (r.stage === "proposal") return ui("Chiffré {amount} par {team} · le client n’a pas répondu", v);
  return ui("Chez {team} · pas encore chiffré", v);
};
// Why a finding once proposed to the sales team is in front of the owner again, or what is new on it.
const salesNote = (r) => ({ lost: ui("Le dossier ouvert chez {team} est perdu : ce constat attend de nouveau votre décision.", r.sales), gone: ui("{team} ne suit plus ce dossier : ce constat attend de nouveau votre décision.", r.sales),
  open: ui("Classé depuis la proposition à {team} : à ajouter à son dossier client, qui garde son prix.", r.sales),
  settled: ui("Classé après que {team} a conclu son dossier, qui garde son prix : ce constat se chiffre à part, ici ou dans un nouveau dossier client.", r.sales) })[r.sales?.state] || "";
const findingState = (f) => [f.finding === "fault" && ui("défaut constaté"), f.outcome === "out_of_service" ? ui("laissé hors service") : f.outcome === "degraded" ? ui("laissé en fonctionnement dégradé") : ""].filter(Boolean).join(" · ");
// Decided on the finding's card: no quote, with the owner's reason, which main keeps and the history shows.
const dismissQuote = (r, reason) => mark(`quote:${r.workOrderId}`) || run(() => gmao.dismissQuoteFinding(props.companyId, { workOrderId: r.workOrderId, decidedBy: owner.value, reason }), ui("Constat écarté : aucun devis ne sera proposé pour lui."));
// Allow on the finding's card: the quote is prepared here (a draft, nothing sent), or the finding joins the case open at
// the team that sells.
const allowFinding = (r) => (r.sales?.state === "open" ? mark(`quote:${r.workOrderId}`) || proposeToSales(r) : emit("prepare-quote", r.workOrderId, r.findings[0]));
// When the owner also has a team that keeps customer cases, the finding can go there as a case instead: selling is that team's work.
const salesTeams = ref([]), salesTarget = ref({});
const hasQuoteFindings = computed(() => !!brief.value?.sections?.decide?.some((l) => l.code === "quotes_to_prepare"));
watch(hasQuoteFindings, async (yes) => { if (yes) try { salesTeams.value = await gmao.quoteFindingTeams(props.companyId); } catch { salesTeams.value = []; } }, { immediate: true });
const salesTeamFor = (r) => (r.sales?.state === "open" ? { id: r.sales.teamId, name: r.sales.team } : salesTeams.value.length === 1 ? salesTeams.value[0] : salesTeams.value.find((t) => t.id === salesTarget.value[r.workOrderId]));
const proposeToSales = (r) => run(() => gmao.proposeFindingToSales(props.companyId, { workOrderId: r.workOrderId, targetTeamId: salesTeamFor(r).id, decidedBy: owner.value, confirmed: true }), r.sales?.state === "open" ? () => ui("Constat ajouté au dossier de {team}.", r.sales) :
  (x) => ui("Constat proposé à {team} : un dossier client y est ouvert avec les mots du technicien. Aucun montant n’est fixé.", { team: x.team }));
// Accepted work handed over by another team becomes a work order here, on a site of this team; nothing is carried out before.
const handoverSites = ref({});
const takeOn = (r, createSite = false) => run(async () => {
  const done = await gmao.takeOnHandoff(props.companyId, { conversationId: r.id, ...(createSite ? { createSite: true } : r.workOrderId ? {} : { siteId: handoverSites.value[r.id] }), confirmed: true });
  emit("open-order", done.workOrderId);
  return done;
}, (done) => (done?.sameOrder ? ui("Travaux repris sur l’intervention {number}. L’équipe qui les a vendus les voit pris en charge.", { number: done.workOrderNumber || "" }) : done?.workOrderNumber ? ui("Intervention {number} créée. L’équipe qui a vendu ces travaux les voit pris en charge.", { number: done.workOrderNumber }) : ui("Intervention créée. L’équipe qui a vendu ces travaux les voit pris en charge.")));
// The card whose decision is being saved (review 25): a refused decision says why on that card, where the owner acted.
const cardKey = ref(""), cardError = ref("");
const errorOf = (key) => (cardKey.value === key ? cardError.value : "");
// Marks the card a decision comes from; false, so `mark(key) || run(...)` goes on to the decision. Anything else run
// says its error at the top of the brief.
let marked = false;
const mark = (key) => { cardKey.value = key; cardError.value = ""; marked = true; return false; };
const failed = (e) => { const message = operationError(e, i18n.state.locale); if (cardKey.value) cardError.value = message; else error.value = message; };
async function run(fn, done) {
  if (busy.value) return;
  if (!marked) { cardKey.value = ""; cardError.value = ""; }
  marked = false;
  busy.value = true;
  error.value = "";
  armed.value = "";
  try {
    const result = await fn();
    notice.value = typeof done === "function" ? done(result) : done;
    pending.value = "";
    emit("changed");
  } catch (e) {
    failed(e);
  } finally {
    busy.value = false;
    await load();
  }
}
const undo = (r) => run(() => window.electronAPI.db.companyIntake.undoAction(props.companyId, { actionId: r.id, confirmed: true, decidedBy: owner.value }), ui("Classement annulé. La proposition attend de nouveau votre revue, et le classement automatique est désactivé pour cette catégorie."));
const enableAutonomy = (l) => run(() => window.electronAPI.db.companyIntake.setAutonomy(props.companyId, { kind: l.autonomy.kind, enabled: true, confirmed: true, approvedBy: owner.value }), ui("Classement automatique activé. Chaque classement reste annulable depuis le point du jour."));
// What the history shows: each finding is read back from its own numbers, with one prepared next step.
const historyNote = (r) =>
  ({
    repeat: () => (r.onSite ? ui("{count} pannes sur ce site en {days} jours, sans équipement désigné", r) : ui("{count} pannes en {days} jours", r)),
    // A deadline the record does not hold has no hours left to count: it is said unknown, alone.
    drift: () => [Number.isFinite(r.deadline) && Number.isFinite(r.hoursLeft) ? ui("Délai contractuel : {date} · {hours} h restantes", { date: when(r.deadline, r.timeZone), hours: r.hoursLeft }) : ui("Délai contractuel : {date}", { date: when(r.deadline, r.timeZone) }), r.planned ? ui("visite prévue après, le {date}", { date: when(r.planned, r.timeZone) }) : ui("aucune visite prévue"), !r.slot && ui("aucun jour ouvré avant l’échéance")].filter(Boolean).join(" · "),
    late_ack: () => ui("{late} prise(s) en compte tardive(s) sur {total} demande(s) en {days} jours · votre consigne : {hours} h", r),
  })[r.type]?.() || "";
// The analysis of a repeating failure is handed to the team like any instruction: read back first, in the owner's hands.
function analyse(r) {
  question.value = ui("Analyse les {count} pannes de {name} sur {days} jours et propose une suite.", r);
  prepareCommand();
  window.scrollTo?.({ top: 0, behavior: "smooth" });
}
// The slot the history offers a drifting work order, decided on its approval card: fixed, or set aside with a reason.
const decideDrift = (r, decision, reason) => mark(`drift:${r.workOrderId}`) || run(() => gmao.decideDriftSlot(props.companyId, { workOrderId: r.workOrderId, slot: r.slot, decision, reason, decidedBy: owner.value, confirmed: true }),
  decision === "accept" ? ui("Créneau fixé : {date}. Le client n’est pas informé.", { date: when(r.slot, r.timeZone) }) : ui("Créneau écarté : il ne sera plus proposé pour cette intervention."));
const actOnPolicy = (r) => run(() => gmao.automation(props.companyId, "savePolicy", { id: r.policy.id, rule: r.policy.rule, params: { ...r.policy.params, act: true }, clientId: r.policy.clientId, approvedBy: owner.value, confirmed: true }), ui("La consigne prépare désormais les accusés de réception des nouvelles demandes ; chacun attend votre accord."));
const followup = (r) => run(() => gmao.prepareFollowup(props.companyId, { recordId: r.id, confirmed: true, locale: i18n.state.locale }), (w) => ui("Suite préparée : {number}. Le client n’est pas informé.", { number: w.workOrderNumber }));
const sitesOf = (clientId) => props.sites.filter((s) => s.clientId === clientId);
// A client's agreement to a quote, given on its page: accepting it is the owner's act.
const givenWhen = (ms) => new Intl.DateTimeFormat(i18n.state.locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(ms));
const decideApproval = (r, decision, reason) => mark(`quote:${r.id}`) || run(() => gmao.decideQuoteApproval(props.companyId, { id: r.id, decision, reason, confirmed: true, decidedBy: owner.value }), decision === "accept" ? ui("Devis accepté sur accord du client.") : ui("Accord non retenu : le devis reste en attente."));
const requestSiteName = (r) => { const id = requestSite.value[r.id] || sitesOf(r.clientId)[0]?.id; return sitesOf(r.clientId).find((s) => s.id === id)?.name || ""; };
const decideRequest = (r, decision, reason) => mark(`request:${r.id}`) || run(() => gmao.decideClientRequest(props.companyId, { id: r.id, decision, reason, confirmed: true, decidedBy: owner.value, siteId: requestSite.value[r.id] || sitesOf(r.clientId)[0]?.id }), decision === "accept" ? (d) => ui("Demande acceptée : {number}.", { number: d.workOrder.workOrderNumber }) : ui("Demande rejetée."));
// What standing instructions prepared: the evidence is shown, the text or the slot can be changed, one decision settles it.
const actionKind = (kind) => ({ acknowledge: ui("Accusés de réception"), slot: ui("Créneaux des demandes correctives"), visit: ui("Dates des visites préventives"), announce: ui("Annonces de visite"), followup_offer: ui("Propositions de suite au client") })[kind] || kind;
// Named with its zone when the owner's device reads another (review 34): the hour said is the one kept on site.
const when = (ms, zone) => slotWords(ms, i18n.state.locale, zone, { weekday: "long", day: "numeric", month: "long", ...shortTime(i18n.state.locale) }) ?? ui("date inconnue");
// The slot field shows the contract's clock, and what is typed in it is read on that clock.
const localInput = (r) => clockAt(r.scheduledAt, slotZone(r.timeZone));
const typedSlot = (r) => instantAt(slots.value[r.id], slotZone(r.timeZone));
const slotLabel = (r) => `${ui("Créneau proposé")}${zoneSuffix(r.timeZone, i18n.state.locale)}`;
const drafts = ref({}), slots = ref({}), readOk = ref({});
// A time the contract's clock skips, the night it goes forward, is kept past the change: the field shows the hour
// kept as soon as the missing one is typed, and the line under it says so (review 37), where 03:30 was booked for a
// visit typed at 02:30 with nothing said. Typing any time that exists takes the line away.
const moved = ref({});
function typeSlot(r, value) {
  const skipped = skippedClock(value, slotZone(r.timeZone));
  slots.value[r.id] = skipped ? skipped.kept : value;
  moved.value = { ...moved.value, [r.id]: skipped };
}
function movedSlot(r) {
  const m = moved.value[r.id];
  if (!m) return "";
  const locale = i18n.state.locale;
  return ui("{time} n’existe pas le {day} ; créneau réglé sur {kept}.", { time: clockWords(m.asked, locale), day: clockWords(m.asked, locale, { weekday: "long", day: "numeric", month: "long" }), kept: clockWords(m.kept, locale) });
}
const typed = (r) => drafts.value[r.id] != null && drafts.value[r.id].trim() !== r.draft;
// What a prepared text cites that its record does not hold. A text that comes with no such list was not checked at all,
// and says so (review 37): reading a list that is not there threw, and froze the line.
const cited = (r) => (Array.isArray(r.issues) ? r.issues.map((i) => i?.value).filter(Boolean).join(", ") : "");
function actionEvidence(r) {
  if (r.kind === "followup_offer") return ui("Proposition de suite au constat de ce dossier. Elle ne part jamais seule.");
  if (r.kind === "announce") return ui("Visite prévue le {date}. À annoncer avant le {deadline}.", { date: when(r.slot, r.timeZone), deadline: day(r.deadline, r.timeZone) });
  if (r.draft != null) return r.late ? ui("Délai de prise en compte dépassé depuis le {date}.", { date: when(r.deadline, r.timeZone) }) : ui("À prendre en compte avant le {date}.", { date: when(r.deadline, r.timeZone) });
  return [
    ui("Proposé : {date}", { date: when(r.scheduledAt, r.timeZone) }),
    r.late ? ui("Aucun jour ouvré avant l’échéance du {date} : premier jour possible.", { date: day(r.deadline, r.timeZone) }) : ui("Échéance : {date}", { date: day(r.deadline, r.timeZone) }),
    r.sameSite ? ui("{count} intervention(s) déjà prévue(s) sur ce site ce jour-là", { count: r.sameSite }) : ui("{count} intervention(s) déjà prévue(s) ce jour-là", { count: r.load || 0 }),
    !r.sameSite && r.travelMinutes != null ? ui("environ {minutes} min de trajet depuis la visite la plus proche ce jour-là", { minutes: r.travelMinutes }) : "",
  ].filter(Boolean).join(" · ");
}
// The slot the owner chose, null once the field is cleared, undefined while untouched.
const chosenSlot = (r) => (r.draft != null || slots.value[r.id] == null ? undefined : slots.value[r.id] ? typedSlot(r) : null);
const decideAction = (r, decision, reason) =>
  mark(`action:${r.id}`) || run(
    () => gmao.actions(props.companyId, "decide", { id: r.id, decision, ...(decision === "dismiss" ? { reason } : {}), confirmed: true, decidedBy: owner.value, read: readOk.value[r.id] === true, draft: typed(r) ? drafts.value[r.id] : undefined, scheduledAt: r.draft == null && slots.value[r.id] ? typedSlot(r) : undefined }),
    (a) =>
      decision === "dismiss"
        ? ui("Proposition écartée.")
        : a.result?.scheduledAt
          ? ui("Créneau retenu : {date}.", { date: when(a.result.scheduledAt, r.timeZone) })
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
    const { json, where } = await _completeJSON(proposalRewordPrompt(r, r.draft), { temperature: 0.4, maxTokens: 900, enableThinking: false, team: props.companyId, sends: "draft" });
    await gmao.actions(props.companyId, "setDraft", { id: r.id, text: rewordedText(json), drafter: "model" });
    delete drafts.value[r.id];
    delete readOk.value[r.id];
    // A text reworded off this device says where, and that the message was sent there.
    if (where) notice.value = ui("Reformulé par {provider} : le texte du message y a été envoyé.", { provider: where.provider });
  } catch (e) {
    error.value = isNoModel(e) ? ui("Reformulation impossible : chargez un modèle de texte, puis réessayez. Le texte proposé reste utilisable.") : ui("La reformulation n’a pas abouti. Le texte proposé reste utilisable.");
  } finally {
    busy.value = false;
    pending.value = "";
    await load();
  }
}
const baseText = (r) => run(async () => { await gmao.actions(props.companyId, "setDraft", { id: r.id, drafter: "template" }); delete drafts.value[r.id]; }, ui("Texte de base rétabli."));
// Taken back under the owner's name, as it was allowed under one: main refuses a take-back that names nobody.
const undoAction = (r) => run(() => gmao.actions(props.companyId, "undo", { id: r.id, confirmed: true, decidedBy: owner.value }), ui("Créneau annulé. Ce type d’action attend de nouveau votre accord."));
const enableActionAutonomy = (l) => run(() => gmao.actions(props.companyId, "setAutonomy", { kind: l.actionAutonomy.kind, enabled: true, confirmed: true, approvedBy: owner.value }), ui("Activé. Ce type d’action se fait désormais sans vous consulter ; vous pouvez l’arrêter dans les réglages."));
// The opening sentences. The fixed wording is shown at once; a local model may then compose them
// from the same lines, and its text replaces the fixed wording only if every number is a line's
// count. The lines stay on this device unless the team's switch for the selected providers is on.
// A line that could not be read stays in the written brief, as one sentence that counts nothing: left out, a decision
// nobody can read would let the brief open on "nothing waits for your decision".
const summaryLines = computed(() => sections.value.flatMap((s) => s.lines.map((l) => {
  const text = sentence(l);
  return text === ui(UNREAD) ? { section: s.id, count: l.count, text: ui("Une ligne du point du jour n’a pas pu être lue."), bare: true } : { section: s.id, count: l.count, text };
})));
const parts = (l) => countParts(sentence({ ...l, count: markedCount(l.count) }), l.count); // the count is emphasised where the translation put it
const { written, composing, keepPlain } = useWrittenBrief(summaryLines, { prompt: summaryPrompt, team: () => props.companyId });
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
        const { json } = await _completeJSON(queryPrompt(text), { temperature: 0, maxTokens: 400, enableThinking: false, team: props.companyId, sends: "question" });
        if (!json || typeof json !== "object") throw new Error("no description");
        a = await gmao.ask(props.companyId, text, json);
      } catch (e) {
        // No model loaded and a model that gave no usable answer are said apart.
        a = { understood: null, count: null, refs: [], ...(isNoModel(e) ? { noModel: true } : { readFailed: true }) };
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
// What the team understood opens below the question box: it is brought into view, above the dock.
const root = ref(null);
watch([answer, command], ([a, c]) => { if (a || c) nextTick(() => root.value?.querySelector(".brief-nothing, .brief-command, .brief-answer")?.scrollIntoView({ block: "nearest", behavior: "smooth" })); });
const roleName = (key) => operationText(formatRoleTitle(key), i18n.state.locale);
// A waiting agent action reads as what it wants to do, never as its kind in code.
// A regulated line cites the record it is read from: the last maintenance and the day the next falls due, the
// visit an attestation is owed for, the last leak check and what the band asks, or the figures to complete.
const fullDay = (date) => (/^\d{4}-\d{2}-\d{2}$/.test(date || "") ? new Intl.DateTimeFormat(i18n.state.locale, { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`)) : "");
const PLANNABLE = ["maintenance_overdue", "maintenance_due_soon", "maintenance_unrecorded"];
const regulatedNote = (code, r) => {
  const t = (key, params) => i18n.t(`companyScreen.${key}`, params), visit = { date: fullDay(r.lastDate), order: r.lastOrder };
  if (code === "maintenance_overdue") return t("briefMaintLate", { ...visit, due: fullDay(r.dueDate) });
  if (code === "maintenance_due_soon") return t("briefMaintLast", { ...visit, due: fullDay(r.dueDate) });
  if (code === "maintenance_unrecorded") return t("attestNoLast");
  if (code === "attestations_to_prepare") return t("briefAttestOwed", { ...visit, by: fullDay(r.attestBy) });
  if (code === "attestations_late") return t("briefAttestPast", { ...visit, by: fullDay(r.attestBy) });
  if (code === "leak_checks_overdue") return r.lastDate ? t("briefLeakLast", { date: fullDay(r.lastDate), months: r.months }) : t("briefLeakNone", { months: r.months });
  if (code === "regulated_to_complete") return t("briefNeeds", { list: (r.needs || []).map((n) => t(n === "power" ? "briefNeedsPower" : "briefNeedsPlate")).join(", ") });
  return "";
};
// A maintenance that is due becomes a preventive work order on the owner's click, under their name; the work
// order's words are the owner's language. Nothing is scheduled or sent by it. One already late keeps its due day,
// and that day is said as what it is: the day it has been late since, not a day to do it by.
const planMaintenance = (r, late = false) => run(() => gmao.planMaintenance(props.companyId, { assetId: r.assetId, plannedBy: owner.value.trim(),
  title: i18n.t("companyScreen.maintenanceOrderTitle", { equipment: r.equipment || r.label }),
  description: r.lastDate ? i18n.t("companyScreen.maintenanceOrderDescLast", { date: fullDay(r.lastDate), order: r.lastOrder }) : i18n.t("companyScreen.maintenanceOrderDescNone") }),
  (x) => i18n.t(x?.existing ? "companyScreen.briefMaintenanceAlready" : late ? "companyScreen.briefMaintenancePlannedLate" : "companyScreen.briefMaintenancePlanned", { number: x?.number || "", date: fullDay(x?.dueDate || r.dueDate) }));
// What a report from the field came with, and what the receiving device found lacking against its contract.
const reportNote = (r) => (r.technician && r.day ? [ui("Envoyé par {name} pour le {date}", { name: r.technician, date: weekDay(r.day) }), r.site, r.photos ? ui("{count} photo(s)", { count: r.photos }) : "", r.signed ? ui("signé sur place") : ""].filter(Boolean).join(" · ") : "");
const LACKS = { report: "briefReportLackReport", photo: "briefReportLackPhoto", acceptance: "briefReportLackAcceptance" };
const reportLacks = (r) => {
  const list = (Array.isArray(r.missing) ? r.missing : []).filter((m) => LACKS[m]).map((m) => i18n.t(`companyScreen.${LACKS[m]}`));
  return list.length ? i18n.t("companyScreen.briefReportLacks", { list: list.join(", ") }) : "";
};
// A report whose times cannot be, against the two instants the receiving device knows.
const TIMES = { visit_ahead: "briefReportTimesAhead", visit_early: "briefReportTimesEarly" };
const hourOf = (clock) => (/^\d{2}:\d{2}$/.test(clock || "") ? new Intl.DateTimeFormat(i18n.state.locale, { ...shortTime(i18n.state.locale), timeZone: "UTC" }).format(new Date(`2024-01-01T${clock}:00Z`)) : "");
const reportTimes = (r) => (Array.isArray(r.missing) ? r.missing : []).filter((m) => TIMES[m])
  .map((m) => i18n.t(`companyScreen.${TIMES[m]}`, { date: fullDay(r.day), end: hourOf(r.end), opened: fullDay(r.openedOn) })).join(" ");
// A report that arrived after the office moved its work order: what the office did meanwhile, in the owner's words.
const reportLate = (r) => (!r.late ? "" : r.late.reason === "closed" ? i18n.t("companyScreen.reportLateClosed")
  : r.late.to ? i18n.t("companyScreen.reportLateReassigned", { name: r.late.to }) : i18n.t("companyScreen.reportLateUnassigned"));
// An entry the receiving device refused: why, and where the report is now.
const refusalNote = (r) => i18n.t(`companyScreen.${{ closed: "briefRefusedClosed", reassigned: r.assignee ? "briefRefusedReassigned" : "briefRefusedUnassigned", unknown_order: "briefRefusedUnknown", photo: "briefRefusedPhoto" }[r.reason] || "briefRefusedInvalid"}`, { name: r.technician, assignee: r.assignee });
const refusalNext = (r) => [i18n.t("companyScreen.briefRefusedKept", { name: r.technician }), r.reason === "reassigned" ? i18n.t("companyScreen.briefRefusedResend") : ""].filter(Boolean).join(" ");
const refLabel = (r) => (r.type === "approval" && r.action ? approvalSentence(r.action, r.role ? roleName(r.role) : "", i18n.state.locale)
  : r.type === "declined" && !r.label && r.week ? ui("Semaine du {day}", { day: weekDay(r.week) }) : r.label);
// The reason the owner gave when refusing (review 25): on the refused item in the history, and on the next proposal
// of that kind for the work order, whose rewording reads it too.
const declinedNote = (r) => (r.type === "declined"
  ? ui("Refusée : {reason} · par {name}", { reason: r.declined.reason, name: r.declined.by || "?" })
  : ui("Refusée avant, le {date} : {reason}", { date: day(r.declined.at), reason: r.declined.reason }));
// An order to pay, send, publish or delete is never handed to an agent: the verbs are read at once,
// and a loaded local model reads the sentence too. Either signal refuses, as on every team's brief.
let commandSerial = 0;
const reader = useSentenceReader(() => props.companyId, { models: () => props.models });
const refusal = (text, reading = null) => { const order = orderIn(text, reading); return order ? nothingText(ui, { reason: `cannot_${order.order}`, params: {} }) : null; };
async function prepareCommand() {
  if (!question.value.trim() || busy.value) return;
  error.value = "";
  answer.value = null;
  const text = question.value.replace(/\s+/g, " ").trim(), routed = routeCommand(question.value, props.roles), mine = ++commandSerial;
  command.value = { text, role: routed.role || "", matched: routed.matched, refused: refusal(text), reading: null, read: false };
  if (command.value.refused) return;
  // The team's rule decides in the main process whether the words may leave this device.
  const got = await reader.read(text);
  if (mine !== commandSerial || !command.value) return;
  if (got.status === "read") {
    command.value.reading = checkReading(text, got.json);
    command.value.refused = refusal(text, command.value.reading);
  }
  // With no model loaded the verbs alone were read; a failed reading is tried again, never skipped.
  if (got.status === "read" || got.status === "none") command.value.read = true;
  if (got.status === "cancelled") command.value = null;
}
async function handOver() {
  // Nothing is handed over before the model's reading is back (or known to be absent): both signals are checked first.
  if (busy.value || !command.value?.read) return;
  command.value.refused = refusal(command.value.text, command.value.reading);
  if (command.value.refused) return;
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
      // What the model was given for its answer, or for the question it asks the owner.
      sent: (issue.status === "done" ? agent?.completion?.sent : agent?.status === "waiting_owner" ? agent?.wait?.sent : null) || null,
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
  if (r.type === "regulated") emit("go", r.block, r.assetId);
  else if (r.type === "field_report") emit("open-report", r.sourceId);
  else if (r.type === "work_order") emit("open-order", r.id);
  else if (r.workOrderId) emit("open-order", r.workOrderId);
  else if (r.type === "source") emit("open-source", r.id);
  else if (r.sourceId) emit("open-source", r.sourceId);
}
async function decide(l, decision, reason) {
  if (busy.value) return;
  mark(`group:${l.group.key}`);
  marked = false;
  busy.value = true;
  error.value = "";
  armed.value = "";
  try {
    const done = await window.electronAPI.db.companyIntake.decideGroup(props.companyId, { key: l.group.key, decision, reason, decidedBy: owner.value, confirmed: true, expected: l.group.expected });
    notice.value =
      decision === "apply"
        ? ui("{applied} enregistrement(s) confirmé(s) ; {left} à revoir un par un.", done)
        : ui("{dismissed} proposition(s) écartée(s).", done);
    opened.value = "";
    checked.value = "";
    emit("changed");
    await load();
  } catch (e) {
    failed(e);
    await load();
  } finally {
    busy.value = false;
    marked = false;
  }
}
</script>

<template>
  <section ref="root" class="brief" :aria-label="ui('Point du jour')" :aria-busy="loading">
    <header class="brief-head">
      <div class="brief-head__top">
        <p class="brief-overline">{{ ui("POINT DU JOUR") }} · {{ clientName || ui("Tous vos clients") }} · {{ windowLabel }}</p>
        <div class="brief-tools">
          <button v-tip="ui('Actualiser')" class="brief-tool" :aria-label="ui('Actualiser')" :disabled="loading" @click="load"><span class="material-symbols-outlined" aria-hidden="true">refresh</span></button>
        </div>
      </div>
      <h3 v-if="!brief">{{ unread && !loading ? ui("Le point du jour n’a pas pu être lu.") : ui("Lecture de vos dossiers…") }}</h3>
      <h3 v-else-if="brief.empty">{{ ui("Rien à signaler.") }}</h3>
      <h3 v-else>
        {{ waiting ? ui("{count} décision(s) vous attendent.", { count: waiting }) : ui("Aucune décision en attente.") }}
        <span v-if="total('watch')">{{ ui("{count} point(s) à surveiller.", { count: total("watch") }) }}</span>
      </h3>
    </header>
    <form class="brief-ask" :class="{ 'is-reading': busy }" @submit.prevent="ask()">
      <label class="brief-ask__field"><span class="material-symbols-outlined" aria-hidden="true">search</span>
        <input v-model="question" v-tip="ui('Une question sur vos fiches, ou une consigne à confier à l’équipe.')" type="text" maxlength="500" :placeholder="ui('Posez une question, ou dites à l’équipe quoi faire : « préventif en retard », « prépare les visites du site nord »…')" :aria-label="ui('Question ou consigne pour l’équipe')" /></label>
      <button v-tip="ui('Cherche la réponse dans vos fiches. Rien n’est modifié.')" class="bz-btn" :disabled="busy || !question.trim()">{{ ui("Demander") }}</button>
      <button v-if="roles.length" type="button" class="bz-btn bz-btn--primary" :disabled="busy || !question.trim()" @click="prepareCommand">{{ ui("Confier à l’équipe") }}</button>
    </form>
    <article v-if="command?.refused" class="brief-line open brief-nothing" data-tour="brief-nothing">
      <div class="brief-line__body">
        <p class="brief-command__text">{{ command.refused.head }}</p>
        <p class="brief-sub">{{ command.refused.next }}</p>
        <div class="brief-actions"><button class="bz-btn bz-btn--ghost" @click="command = null">{{ ui("Fermer") }}</button></div>
      </div>
    </article>
    <article v-else-if="command" class="brief-line open brief-command">
      <div class="brief-line__body">
        <p class="brief-sub">{{ ui("L’équipe recevra cette tâche, mot pour mot :") }}</p>
        <p class="brief-command__text">{{ command.text }}</p>
        <label class="brief-command__role"><span>{{ ui("Rôle chargé de la tâche") }}</span>
          <select v-model="command.role"><option v-for="key in roles" :key="key" :value="key">{{ roleName(key) }}</option></select></label>
        <p v-if="!command.matched" class="brief-sub">{{ ui("Aucun rôle n’a été reconnu dans vos mots : vérifiez celui proposé.") }}</p>
        <p class="brief-sub">{{ teamPaused ? ui("L’équipe est en pause : la tâche attendra sa reprise.") : ui("Tout envoi à un client et toute action extérieure attendront votre accord.") }}</p>
        <CompanyReaderState :reader="reader" :waiting="ui('Sans modèle de texte chargé, seuls les verbes de votre phrase sont lus.')" @retry="prepareCommand" />
        <div class="brief-actions">
          <button class="bz-btn bz-btn--primary" :disabled="busy || !command.role || !command.read" @click="handOver">{{ ui("Confier") }}</button>
          <button class="bz-btn bz-btn--ghost" :disabled="busy" @click="reader.cancel(); command = null">{{ ui("Annuler") }}</button>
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
            <button v-if="r.type === 'work_order'" v-tip="ui('Ouvre la fiche dont vient cette ligne.')" class="brief-ref" @click="openRef(r)"><strong>{{ r.label }}</strong><span v-if="r.value != null">{{ money(r.value) }}</span></button>
            <p v-else class="brief-ref brief-ref--plain"><strong>{{ r.label }}</strong></p>
          </li></ul>
          <p v-if="answer.count > answer.refs.length" class="brief-sub">{{ ui("Les {shown} premiers sur {count}.", { shown: answer.refs.length, count: answer.count }) }}</p>
        </template>
        <template v-else-if="answer.understood">
          <p class="brief-answer__figure"><b class="bz-metric">{{ answer.count }}</b> {{ ui("intervention(s)") }} <span v-for="chip in understood" :key="chip" class="brief-chip">{{ chip }}</span></p>
          <p class="brief-sub">{{ ui("Ce chiffre est le nombre de dossiers listés ci-dessous.") }}</p>
          <ul><li v-for="r in answer.refs" :key="r.id"><button v-tip="ui('Ouvre la fiche dont vient cette ligne.')" class="brief-ref" @click="openRef(r)"><strong>{{ r.label }}</strong></button></li></ul>
          <p v-if="answer.count > answer.refs.length" class="brief-sub">{{ ui("Les {shown} premiers sur {count}.", { shown: answer.refs.length, count: answer.count }) }}</p>
        </template>
        <p v-else-if="answer.refused">{{ queryRefusal(ui, answer.refused) }} {{ ui("Aucun chiffre n’est donné.") }}</p>
        <template v-else>
          <p>{{ ui("Question non comprise. Nommez ce que vous cherchez (interventions, devis, factures, pièces, contrats, équipements), un état, une période (ce mois, 30 derniers jours), un client, un site ou un équipement.") }}</p>
          <p v-if="answer.noModel" class="brief-sub">{{ ui("Une question libre demande un modèle de texte chargé. Sans lui, les mots ci-dessus suffisent.") }}</p>
          <p v-else-if="answer.readFailed" class="brief-sub" role="alert">{{ ui("La lecture n’a pas abouti ; rien n’a été retenu de cette phrase.") }} <button class="brief-link" :disabled="busy" @click="ask(true)">{{ ui("Réessayer") }}</button></p>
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
    <p v-if="notice" class="brief-notice" role="status">{{ notice }}<button v-tip="ui('Fermer le message')" :aria-label="ui('Fermer le message')" @click="notice = ''">×</button></p>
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
          <CompanyQuestion v-if="h.asks" :issue="h.issue" :company-id="companyId" inline @answered="emit('changed')" @open-cited="openCited" />
          <CompanySourced v-if="h.summary" class="brief-handed__summary" :text="h.summary" :sent="h.sent" @open="openCited" />
          <CompanyContextSent v-if="h.sent" :sent="h.sent" @open="openCited" />
          <p v-if="h.state !== 'done' && h.state !== 'cancelled' && teamPaused" class="brief-sub">{{ ui("L’équipe est en pause : la tâche attendra sa reprise.") }}</p>
          <div class="brief-actions">
            <button v-if="h.approval" class="bz-btn bz-btn--primary" @click="emit('open-review')">{{ ui("Voir ce qui attend votre accord") }}</button>
            <button class="bz-btn bz-btn--ghost" @click="emit('open-task', h.issue.id)">{{ ui("Ouvrir la tâche") }}</button>
          </div>
        </div>
      </article>
    </section>
    <CompanyWorkFound :company-id="companyId" :roles="roles" :create-task="createTask" @open-cited="openCited" @changed="emit('changed')" />
    <div v-if="written?.text" class="brief-written" :aria-busy="composing">
      <p>{{ written.text }}</p>
      <p class="brief-sub">
        <template v-if="written.by === 'model'">{{ written.where ? ui("{provider} a choisi l’ordre ; les lignes du point du jour y ont été envoyées. Chaque phrase et chaque chiffre est une ligne ci-dessous.", { provider: written.where.provider }) : ui("Le modèle a choisi l’ordre ; chaque phrase et chaque chiffre est une ligne ci-dessous.") }} <button class="brief-link" @click="keepPlain">{{ ui("Ordre de base") }}</button></template>
        <template v-else-if="composing">{{ ui("Choix de l’ordre en cours…") }}</template>
      </p>
    </div>
    <nav v-if="sections.length > 1" class="brief-rail" :aria-label="ui('Parties du point du jour')">
      <button v-for="s in sections" :key="s.id" v-tip="ui('N’afficher que cette partie. Cliquez de nouveau pour tout revoir.')" class="brief-rail__item" :class="['is-' + s.id, { active: only === s.id }]" :aria-pressed="only === s.id" @click="only = only === s.id ? '' : s.id">
        <b v-count="total(s.id)" class="bz-metric">{{ total(s.id) }}</b><span>{{ ui(s.title) }}</span>
      </button>
    </nav>
    <section v-for="s in shown" :key="s.id" class="brief-section" :class="'brief-section--' + s.id">
      <h4><span class="material-symbols-outlined" aria-hidden="true">{{ s.icon }}</span>{{ ui(s.title) }}</h4>
      <article v-for="(l, i) in s.lines" :key="lineKey(s.id, l)" class="brief-line" :class="{ open: opened === lineKey(s.id, l) && !l.unreadable }" :style="{ '--i': i }">
        <!-- Review 37: a line that cannot be drawn says so in its place, and the rest of the brief shows. -->
        <BriefLineGuard :line="l" :unread="l.unreadable === true" :said="ui(UNREAD)">
        <button v-tip="opened === lineKey(s.id, l) ? ui('Replier cette ligne') : ui('Voir ce que compte cette ligne')" class="brief-line__head" :class="{ 'brief-line__head--inline': !parts(l).lead }" :aria-expanded="opened === lineKey(s.id, l)" @click="toggle(lineKey(s.id, l))">
          <template v-if="parts(l).lead"><b class="bz-metric">{{ l.count }}</b><span>{{ parts(l).after }}</span></template>
          <span v-else class="brief-line__text">{{ parts(l).before }}<b v-if="parts(l).found" class="bz-metric">{{ l.count }}</b>{{ parts(l).after }}</span>
          <span class="material-symbols-outlined" aria-hidden="true">expand_more</span>
        </button>
        <div v-if="opened === lineKey(s.id, l)" class="brief-line__body">
          <p v-if="l.group" class="brief-sub">
            {{ l.code === "proposals_ready" ? ui("Échantillon de {shown} sur {count}. Vérifiez-le, puis décidez pour l’ensemble.", { shown: l.refs.length, count: l.count }) : ui("Ces lignes se corrigent une par une dans les documents entrants.") }}
            <template v-if="l.group.sources.length"> · {{ l.group.sources.map((x) => x.name).join(", ") }}</template>
          </p>
          <CompanyMaintenanceWeek v-if="l.code === 'week_proposed' && l.week" :proposal="l.week" :busy="busy" :problems="weekProblems" :blocked="owner.trim() ? '' : 'companyScreen.approvalNameFirst'" :error="errorOf('week')" @accept="acceptWeek" @decline="declineWeek" @open-order="(id) => emit('open-order', id)">
            <label class="brief-field">{{ ui("Votre nom") }}<input v-model="owner" type="text" maxlength="120" /></label>
          </CompanyMaintenanceWeek>
          <div v-else-if="l.code === 'week_accepted'" class="brief-decision">
            <p class="brief-sub">{{ ui("Les créneaux sont dans votre planning. Annuler retire ceux qui n’ont pas été modifiés depuis.") }}</p>
            <div class="brief-actions">
              <button class="bz-btn" :disabled="busy" :aria-expanded="armed === 'week'" @click="arm('week')">{{ ui("Annuler la semaine acceptée") }}</button>
              <button class="bz-btn bz-btn--ghost" @click="emit('go', 'planning')">{{ ui("Voir le planning") }}</button>
            </div>
            <SecondStep v-if="armed === 'week'" :busy="busy" :label="ui('Retirer ces créneaux du planning')" :blocked="owner.trim() ? '' : $t('companyScreen.approvalNameFirst')" @confirm="undoWeek" @cancel="armed = ''">
              <label class="brief-field">{{ $t("companyScreen.ownerName") }}<input v-model="owner" type="text" maxlength="120" /></label>
            </SecondStep>
          </div>
          <!-- Two records disagree: each fact is one question, answered here for every team. -->
          <div v-else-if="l.code === 'facts_disputed'" class="brief-questions">
            <CompanyRegisterQuestion v-for="r in l.refs" :key="r.id + r.values.map((v) => v.value).join('|')" :company-id="companyId" :fact="r" @answered="load" @open-cited="openCited" />
          </div>
          <ul v-if="l.code !== 'facts_disputed'">
            <li v-for="r in l.refs" :key="r.id" class="brief-item">
              <button v-tip="ui('Ouvre la fiche dont vient cette ligne.')" class="brief-ref" @click="openRef(r)">
                <strong>{{ refLabel(r) }}</strong>
                <small v-if="r.type === 'field_report' || l.code === 'field_reports_filed'" data-part="report-note">{{ reportNote(r) }}</small>
                <small v-else-if="r.type === 'regulated'" data-part="regulated-note">{{ regulatedNote(l.code, r) }}</small>
                <small v-else-if="r.type === 'message' && r.failure" class="brief-deadline" data-tone="warning" data-part="send-note">{{ sendFailureText(r.failure, i18n.t) }}</small>
                <small v-else-if="r.type === 'field_refusal'" class="brief-deadline" data-tone="warning" data-part="refusal-note">{{ refusalNote(r) }}</small>
                <small v-else-if="r.type === 'calendar_hold' && r.status === 'held'" data-part="calendar-note">{{ i18n.t("companyScreen.briefCalendarHeldNote", { when: when(r.startsAt, r.zone) }) }}</small>
                <small v-else-if="r.type === 'calendar_hold'" class="brief-deadline" data-tone="warning" data-part="calendar-note">{{ i18n.t("companyScreen.briefCalendarFailedNote") }}</small>
                <small v-else-if="r.type === 'finding_case'">{{ caseState(r) }}</small>
                <small v-else-if="r.type === 'deadline'" class="brief-deadline" :data-tone="deadlineNote(r).tone">{{ deadlineNote(r).text }}</small>
                <small v-else-if="r.declined">{{ declinedNote(r) }}</small>
                <small v-else-if="r.error">{{ operationError(r.error, i18n.state.locale) }}</small>
                <small v-else-if="r.evidence" class="brief-evidence">{{ r.evidence }}</small>
                <small v-else-if="r.details" class="brief-evidence">{{ r.details }}</small>
                <small v-else-if="historyNote(r)">{{ historyNote(r) }}</small>
                <small v-else-if="r.endsOn">{{ r.endsOn }}</small>
                <small v-if="r.type === 'calendar_hold' && r.standIn" class="brief-deadline" data-tone="warning" data-part="stand-in">{{ i18n.t("companyScreen.standInRun") }}</small>
                <small v-if="r.type === 'field_report' && reportLate(r)" class="brief-deadline" data-tone="warning" data-part="report-late">{{ reportLate(r) }}</small>
                <small v-if="reportLacks(r)" class="brief-deadline" data-tone="warning" data-part="report-lacks">{{ reportLacks(r) }}</small>
                <small v-if="r.type === 'field_report' && reportTimes(r)" class="brief-deadline" data-tone="warning" data-part="report-times">{{ reportTimes(r) }}</small>
              </button>
              <div v-if="r.type === 'field_refusal'" class="brief-action" data-part="refusal-action">
                <small>{{ refusalNext(r) }}</small>
                <div v-if="r.workOrderId" class="brief-actions"><button class="bz-btn bz-btn--sm" @click="emit('open-order', r.workOrderId)">{{ i18n.t("companyScreen.briefOpenOrder") }}</button></div>
              </div>
              <div v-if="r.type === 'field_report'" class="brief-action">
                <small>{{ r.late ? i18n.t("companyScreen.reportLateNote") : reportLacks(r) ? i18n.t("companyScreen.briefReportIncompleteNote") : reportTimes(r) ? i18n.t("companyScreen.briefReportTimesNote") : ui("Rien n’est classé avant votre lecture : la visite, les pièces et les photos rejoignent le dossier quand vous le confirmez.") }}</small>
                <div class="brief-actions"><button class="bz-btn bz-btn--primary bz-btn--sm" @click="emit('open-report', r.sourceId)">{{ ui("Lire ce compte rendu") }}</button></div>
              </div>
              <!-- Regulated outputs: the block that shows the record, and for a maintenance that is due, its work order on the owner's click. -->
              <div v-if="r.type === 'regulated'" class="brief-action" data-part="regulated-action">
                <small v-if="r.planned" data-part="regulated-planned">{{ i18n.t("companyScreen.briefMaintPlanned", { order: r.planned.order }) }}</small>
                <div class="brief-actions">
                  <button v-if="PLANNABLE.includes(l.code) && !r.planned" v-tip="i18n.t('companyScreen.briefPlanMaintenanceTip')" class="bz-btn bz-btn--primary bz-btn--sm" :disabled="busy" :aria-expanded="armed === 'plan:' + r.assetId" @click="arm('plan:' + r.assetId)">{{ i18n.t("companyScreen.briefPlanMaintenance") }}</button>
                  <button v-if="r.planned" class="bz-btn bz-btn--sm" @click="emit('open-order', r.planned.workOrderId)">{{ i18n.t("companyScreen.briefOpenOrder") }}</button>
                  <button v-tip="i18n.t('companyScreen.briefRegulatedOpenTip')" class="bz-btn bz-btn--ghost bz-btn--sm" @click="emit('go', r.block, r.assetId)">{{ i18n.t(r.block === "fluids" ? "companyScreen.briefOpenFluids" : "companyScreen.briefOpenAttestations") }}<span class="material-symbols-outlined" aria-hidden="true">arrow_downward</span></button>
                </div>
                <div v-if="armed === 'plan:' + r.assetId" class="brief-action brief-plan" role="group" :aria-label="i18n.t('companyScreen.briefPlanMaintenance')">
                  <small>{{ i18n.t(l.code === "maintenance_overdue" ? "companyScreen.briefPlanMaintenanceLateNote" : "companyScreen.briefPlanMaintenanceNote", { date: fullDay(r.dueDate) }) }}</small>
                  <label class="brief-field">{{ i18n.t("companyScreen.ownerName") }}<input v-model="owner" type="text" maxlength="120" /></label>
                  <div class="brief-actions">
                    <button v-tip="owner.trim() ? i18n.t('companyScreen.briefPlanMaintenanceConfirmTip') : i18n.t('companyScreen.approvalNameFirst')" class="bz-btn bz-btn--primary bz-btn--sm" :disabled="busy" :aria-disabled="!owner.trim()" @click="owner.trim() && planMaintenance(r, l.code === 'maintenance_overdue')">{{ i18n.t("companyScreen.briefPlanMaintenanceConfirm") }}</button>
                    <button class="bz-btn bz-btn--ghost bz-btn--sm" @click="armed = ''">{{ i18n.t("companyScreen.fluidPlateCancel") }}</button>
                  </div>
                </div>
              </div>
              <div v-if="r.type === 'handover'" class="brief-action" data-tour="brief-handover">
                <dl class="brief-facts">
                  <div><dt>{{ ui("Transmis par") }}</dt><dd>{{ r.team }}</dd></div>
                  <div><dt>{{ ui("Client") }}</dt><dd>{{ r.customer }}</dd></div>
                  <div v-if="r.amountCents != null"><dt>{{ ui("Montant hors taxes") }}</dt><dd>{{ money(r.amountCents) }}</dd></div>
                  <div><dt>{{ ui("Preuve de la décision du client") }}</dt><dd>{{ r.proof || ui("Non renseigné") }}</dd></div>
                  <div><dt>{{ ui("Demande") }}</dt><dd>{{ r.scope }}</dd></div>
                </dl>
                <template v-if="r.workOrderId">
                  <small>{{ ui("Ces travaux viennent d’un constat de cette équipe : ils reprennent sur l’intervention où il a été fait. Aucune seconde intervention n’est créée.") }}</small>
                  <div class="brief-actions"><button class="bz-btn bz-btn--primary bz-btn--sm" :disabled="busy" @click="takeOn(r)">{{ ui("Reprendre sur l’intervention {number}", { number: r.workOrderNumber || "" }) }}</button></div>
                </template>
                <template v-else-if="sites.length">
                  <label class="brief-field"><span>{{ ui("Site où les travaux sont réalisés") }}</span>
                    <select v-model="handoverSites[r.id]"><option :value="undefined" disabled>{{ ui("Choisir un site") }}</option><option v-for="s in sites" :key="s.id" :value="s.id">{{ s.name }}</option></select></label>
                  <div class="brief-actions">
                    <button class="bz-btn bz-btn--primary bz-btn--sm" :disabled="busy || !handoverSites[r.id]" @click="takeOn(r)">{{ ui("Créer l’intervention") }}</button>
                    <button class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy" @click="takeOn(r, true)">{{ ui("Créer le site « {name} » et l’intervention", { name: r.customer }) }}</button>
                  </div>
                </template>
                <template v-else>
                  <small>{{ ui("Cette équipe n’a encore aucun site. Le site et son client peuvent être créés au nom de « {name} » ; vous les complétez ensuite.", { name: r.customer }) }}</small>
                  <div class="brief-actions"><button class="bz-btn bz-btn--primary bz-btn--sm" :disabled="busy" @click="takeOn(r, true)">{{ ui("Créer le site « {name} » et l’intervention", { name: r.customer }) }}</button></div>
                </template>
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
                <small v-if="salesNote(r)">{{ salesNote(r) }}</small>
                <small v-if="r.sales?.state !== 'open'">{{ ui("Aucun montant n’est proposé : le devis se chiffre avec les règles tarifaires de ce client, et reste un brouillon jusqu’à votre envoi.") }}</small>
                <!-- Decided on its card (review 28): Allow prepares the quote, or adds the finding to the case the team that sells
                     already has open; Deny sets it aside with the owner's reason, which the history shows. -->
                <ApprovalCard :card="quoteFindingCard(r, { locale: i18n.state.locale })" :busy="busy" :error="errorOf('quote:' + r.workOrderId)" :blocked="owner.trim() ? '' : 'companyScreen.approvalNameFirst'"
                  :once-tip="r.sales?.state === 'open' ? 'companyScreen.approvalFindingCaseTip' : 'companyScreen.approvalFindingQuoteTip'"
                  @allow="allowFinding(r)" @deny="dismissQuote(r, $event)">
                  <label class="brief-field">{{ ui("Votre nom") }}<input v-model="owner" type="text" maxlength="120" /></label>
                </ApprovalCard>
                <div v-if="r.sales?.state !== 'open' && salesTeams.length" class="brief-actions">
                  <label v-if="salesTeams.length > 1" class="brief-field">{{ ui("Équipe qui vend") }}
                    <select v-model="salesTarget[r.workOrderId]"><option :value="undefined" disabled>{{ ui("Choisir une équipe") }}</option><option v-for="t in salesTeams" :key="t.id" :value="t.id">{{ t.name }}</option></select></label>
                  <button class="bz-btn bz-btn--sm" :disabled="busy || !owner.trim() || !salesTeamFor(r)" v-tip="ui('Ouvre un dossier client dans cette équipe, avec le constat et ce que le technicien prévoit. Le dossier d’intervention reste ici.')" @click="proposeToSales(r)">
                    {{ salesTeams.length === 1 ? ui("Proposer à {team}", { team: salesTeams[0].name }) : ui("Proposer à l’équipe qui vend") }}</button>
                </div>
              </div>
              <div v-if="r.type === 'report'" class="brief-action">
                <small>{{ ui("{requested} demandée(s), {finished} terminée(s), {open} en cours à la fin du mois.", r.counts) }}</small>
                <small v-if="r.published">{{ r.auto ? ui("Publié sans vous consulter · autorisé par {name}", { name: r.decidedBy }) : ui("Publié · autorisé par {name}", { name: r.decidedBy }) }}</small>
                <!-- The report is read first, then decided: on the approval card while it waits (what publishing does, who can
                     read it, Allow once or Deny with a reason), or withdrawn once it is on the client's page. -->
                <div class="brief-actions">
                  <button v-tip="ui('Affiche le rapport tel que le client le lira sur sa page.')" class="bz-btn bz-btn--ghost bz-btn--sm" :aria-expanded="Boolean(reportHtml[r.id])" @click="toggleReport(r)">{{ reportHtml[r.id] ? ui("Masquer le rapport") : ui("Lire le rapport") }}</button>
                </div>
                <iframe v-if="reportHtml[r.id]" class="brief-report" sandbox="" :srcdoc="reportHtml[r.id]" :title="r.label"></iframe>
                <ApprovalCard v-if="!r.published" :card="clientReportCard(r, { locale: i18n.state.locale })" :busy="busy" :error="errorOf('report:' + r.id)" :blocked="owner.trim() ? '' : 'companyScreen.approvalNameFirst'"
                  @allow="decideReport(r, 'approve')" @deny="decideReport(r, 'dismiss', $event)">
                  <label class="brief-field">{{ ui("Votre nom") }}<input v-model="owner" type="text" maxlength="120" /></label>
                </ApprovalCard>
                <template v-else>
                  <label class="brief-field">{{ ui("Votre nom") }}<input v-model="owner" type="text" maxlength="120" /></label>
                  <div class="brief-actions">
                    <button v-tip="ui('Retire ce rapport de la page du client : son lien ne le montre plus. Un accord permanent pour ce client prend fin.')" class="bz-btn bz-btn--sm" :disabled="busy || !owner.trim()" :aria-expanded="armed === 'withdraw:' + r.id" @click="arm('withdraw:' + r.id)">{{ ui("Retirer de la page du client") }}</button>
                    <!-- A standing approval is granted on its card (review 28), which says what it covers; stopping it is one click. -->
                    <button v-if="!r.standing" v-tip="ui('Montre ce que couvrirait un accord permanent pour ce client : vous le décidez sur sa carte.')" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy" :aria-expanded="standingOpen === r.id" @click="standingOpen = standingOpen === r.id ? '' : r.id">{{ ui("Publier les prochains sans me consulter") }}</button>
                    <button v-else v-tip="ui('Les prochains rapports de ce client vous seront de nouveau proposés avant d’être publiés.')" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy || !owner.trim()" @click="stopStanding(r)">{{ ui("Me redemander pour ce client") }}</button>
                  </div>
                  <SecondStep v-if="armed === 'withdraw:' + r.id" :busy="busy" :label="ui('Retirer ce rapport de la page du client')" @confirm="withdrawReport(r)" @cancel="armed = ''" />
                  <ApprovalCard v-if="!r.standing && standingOpen === r.id" :card="standingReportCard(r, { locale: i18n.state.locale })" :busy="busy" :error="errorOf('standing:' + r.id)"
                    :blocked="owner.trim() ? '' : 'companyScreen.approvalNameFirst'" once-tip="companyScreen.approvalStandingTip" @allow="grantStanding(r)" @deny="declineStanding(r, $event)" />
                </template>
              </div>
              <div v-if="r.type === 'action' && l.code === 'actions_proposed'" class="brief-action">
                <small>{{ actionEvidence(r) }}</small>
                <small v-if="r.refused" class="brief-warn">{{ operationError(r.refused, i18n.state.locale) }}</small>
                <!-- A prepared message or slot is decided on the approval card like any other: whether it leaves at once, Allow once or Deny with a reason. -->
                <ApprovalCard :card="maintenanceProposalCard(r, { locale: i18n.state.locale, scheduledAt: chosenSlot(r), read: readOk[r.id] === true || typed(r) })" :busy="busy" :error="errorOf('action:' + r.id)" :blocked="owner.trim() ? '' : 'companyScreen.approvalNameFirst'"
                  @allow="decideAction(r, 'approve')" @deny="decideAction(r, 'dismiss', $event)">
                  <template v-if="r.draft != null">
                    <small v-if="!r.recipient">{{ ui("Aucune adresse enregistrée pour ce client : le message attendra dans la boîte d’envoi.") }}</small>
                    <label class="brief-field">{{ ui("Texte préparé") }}<textarea :value="drafts[r.id] ?? r.draft" rows="7" maxlength="4000" @input="drafts[r.id] = $event.target.value"></textarea></label>
                    <p v-if="pending === 'reword:' + r.id" class="brief-sub" role="status">{{ ui("Reformulation en cours…") }}</p>
                    <p v-else-if="typed(r)" class="brief-sub">{{ ui("Texte modifié par vous : il est vérifié de nouveau à l’approbation.") }}</p>
                    <p v-else-if="r.grounded" class="brief-sub brief-ready"><span class="material-symbols-outlined" aria-hidden="true">verified</span>{{ ui("Chaque date, référence et nom de ce texte figure dans le dossier.") }}</p>
                    <template v-else>
                      <p class="brief-warn" role="note"><span class="material-symbols-outlined" aria-hidden="true">report</span>{{ cited(r) ? ui("À relire : ce texte cite ce que le dossier ne contient pas : {items}.", { items: cited(r) }) : ui("À relire : ce texte n’a pas été vérifié contre le dossier.") }}</p>
                      <label class="brief-check"><input v-model="readOk[r.id]" type="checkbox" /><span>{{ ui("J’ai relu ce message.") }}</span></label>
                    </template>
                    <div class="brief-actions">
                      <button v-if="r.draft != null" v-tip="typed(r) ? ui('Votre texte reste tel que vous l’avez écrit : la reformulation ne part que du texte proposé.') : ui('Fait reformuler ce texte par le modèle ; chaque date, montant et nom est de nouveau vérifié contre le dossier.')" class="bz-btn bz-btn--sm" :disabled="busy || typed(r)" @click="reword(r)">{{ ui("Reformuler") }}</button>
                      <button v-if="r.draft != null && r.drafter !== 'template'" v-tip="ui('Remet le texte préparé par la consigne, sans la formulation du modèle.')" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy" :aria-expanded="typed(r) ? armed === 'base:' + r.id : undefined" @click="typed(r) ? arm('base:' + r.id) : baseText(r)">{{ ui("Revenir au texte de base") }}</button>
                    </div>
                    <!-- The owner's own text is never thrown away on one click: the base text replaces it in a second step. -->
                    <SecondStep v-if="armed === 'base:' + r.id && typed(r)" :busy="busy" :label="ui('Remplacer votre texte par le texte de base')" :note="ui('Ce que vous avez tapé sera perdu.')" @confirm="armed = ''; baseText(r)" @cancel="armed = ''" />
                  </template>
                  <template v-else>
                    <label class="brief-field">{{ slotLabel(r) }}<input type="datetime-local" :value="slots[r.id] ?? localInput(r)" @input="typeSlot(r, $event.target.value)" /></label>
                    <p v-if="movedSlot(r)" class="brief-warn" role="status"><span class="material-symbols-outlined" aria-hidden="true">schedule</span>{{ movedSlot(r) }}</p>
                  </template>
                  <!-- Allowed or refused under a name, like every other decision of this brief: the log and the refusal's line say whose it was. -->
                  <label class="brief-field">{{ ui("Votre nom") }}<input v-model="owner" type="text" maxlength="120" /></label>
                </ApprovalCard>
              </div>
              <div v-else-if="r.type === 'action'" class="brief-action">
                <small>{{ r.scheduledAt ? ui("Retenu : {date} · autorisé par {name}", { date: when(r.scheduledAt, r.timeZone), name: r.decidedBy }) : ui("Pris en compte · autorisé par {name}", { name: r.decidedBy }) }}</small>
                <div v-if="r.reversible" class="brief-actions">
                  <button v-tip="ui('Retire ce créneau du planning ; ce type d’action attend ensuite de nouveau votre accord.')" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy" :aria-expanded="armed === 'undo:' + r.id" @click="arm('undo:' + r.id)">{{ ui("Annuler ce créneau") }}</button>
                </div>
                <SecondStep v-if="r.reversible && armed === 'undo:' + r.id" :busy="busy" :label="ui('Retirer ce créneau du planning')" :note="ui('Ce type d’action attend ensuite de nouveau votre accord.')" :blocked="owner.trim() ? '' : $t('companyScreen.approvalNameFirst')" @confirm="undoAction(r)" @cancel="armed = ''">
                  <label class="brief-field">{{ $t("companyScreen.ownerName") }}<input v-model="owner" type="text" maxlength="120" /></label>
                </SecondStep>
              </div>
              <div v-else-if="r.type === 'auto'" class="brief-action">
                <div class="brief-actions">
                  <button v-tip="ui('La proposition revient dans votre revue, et le classement automatique s’arrête pour cette catégorie.')" class="bz-btn bz-btn--ghost bz-btn--sm" :disabled="busy" :aria-expanded="armed === 'undo:' + r.id" @click="arm('undo:' + r.id)">{{ ui("Annuler ce classement") }}</button>
                </div>
                <SecondStep v-if="armed === 'undo:' + r.id" :busy="busy" :label="ui('Défaire ce classement')" :note="ui('La proposition revient dans votre revue, et le classement automatique s’arrête pour cette catégorie.')" :blocked="owner.trim() ? '' : $t('companyScreen.approvalNameFirst')" @confirm="undo(r)" @cancel="armed = ''">
                  <label class="brief-field">{{ $t("companyScreen.ownerName") }}<input v-model="owner" type="text" maxlength="120" /></label>
                </SecondStep>
              </div>
              <div v-else-if="r.type === 'repeat'" class="brief-action">
                <ul class="brief-cited"><li v-for="o in r.orders" :key="o.id"><button class="brief-link" @click="emit('open-order', o.id)">{{ o.label }}</button></li></ul>
                <div class="brief-actions"><button v-if="roles.length" class="bz-btn bz-btn--sm" :disabled="busy" @click="analyse(r)">{{ ui("Confier l’analyse à l’équipe") }}</button></div>
              </div>
              <div v-else-if="r.type === 'drift'" class="brief-action">
                <!-- The slot the history offers is decided on the approval card (review 25): fixed, or set aside with a reason. -->
                <ApprovalCard v-if="r.slot" :card="maintenanceProposalCard({ kind: 'slot', label: refLabel(r), scheduledAt: r.slot, timeZone: r.timeZone }, { locale: i18n.state.locale })" :busy="busy" :error="errorOf('drift:' + r.workOrderId)" :blocked="owner.trim() ? '' : 'companyScreen.approvalNameFirst'"
                  @allow="decideDrift(r, 'accept')" @deny="decideDrift(r, 'dismiss', $event)">
                  <label class="brief-field">{{ ui("Votre nom") }}<input v-model="owner" type="text" maxlength="120" /></label>
                </ApprovalCard>
                <div class="brief-actions"><button class="bz-btn bz-btn--ghost bz-btn--sm" @click="emit('open-order', r.workOrderId)">{{ ui("Ouvrir le dossier") }}</button></div>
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
                <!-- A client's agreement is accepted, or not retained with a reason, on the approval card (review 25). -->
                <ApprovalCard :card="quoteAgreementCard(r, { locale: i18n.state.locale, amount: money(r.totalCents), given: givenWhen(r.givenAt) })" :busy="busy" :error="errorOf('quote:' + r.id)" :blocked="owner.trim() ? '' : 'companyScreen.approvalNameFirst'"
                  @allow="decideApproval(r, 'accept')" @deny="decideApproval(r, 'decline', $event)">
                  <label class="brief-field">{{ ui("Votre nom") }}<input v-model="owner" type="text" maxlength="120" /></label>
                </ApprovalCard>
              </div>
              <div v-else-if="r.type === 'client_request'" class="brief-request">
                <small>{{ ui("Texte saisi par le client, non vérifié.") }}</small>
                <!-- A client's request is accepted on a site, or rejected with a reason, on the approval card (review 25). -->
                <ApprovalCard :card="clientRequestCard(r, { locale: i18n.state.locale, site: requestSiteName(r) })" :busy="busy" :error="errorOf('request:' + r.id)" :blocked="owner.trim() ? '' : 'companyScreen.approvalNameFirst'"
                  @allow="decideRequest(r, 'accept')" @deny="decideRequest(r, 'reject', $event)">
                  <label v-if="sitesOf(r.clientId).length">{{ ui("Site") }}<select :value="requestSite[r.id] || sitesOf(r.clientId)[0]?.id" @change="requestSite[r.id] = $event.target.value"><option v-for="site in sitesOf(r.clientId)" :key="site.id" :value="site.id">{{ site.name }}</option></select></label>
                  <!-- No site to choose: no empty list is drawn. The next step is offered instead, with this client
                       chosen in the site's form; once the site is saved the request can be allowed (review 74-A). -->
                  <button v-else v-tip="i18n.t('companyScreen.briefAddSiteTip')" type="button" class="bz-btn brief-next" data-part="add-site" @click="emit('add-site', r.clientId)">{{ r.clientName ? i18n.t("companyScreen.briefAddSiteFor", { name: r.clientName }) : i18n.t("companyScreen.briefAddSite") }}</button>
                  <label class="brief-field">{{ ui("Votre nom") }}<input v-model="owner" type="text" maxlength="120" /></label>
                </ApprovalCard>
              </div>
            </li>
          </ul>
          <p v-if="!l.group && l.refs.length && l.count > l.refs.length" class="brief-sub">{{ ui("Les {shown} premiers sur {count}.", { shown: l.refs.length, count: l.count }) }}</p>
          <!-- A whole group is decided on one approval card that lists every item (review 25): one Allow, or one Deny whose
               reason is kept with each of them. -->
          <div v-if="l.code === 'proposals_ready'" class="brief-decision">
            <div class="brief-actions"><button v-tip="ui('Ouvre ces propositions dans les documents entrants, pour les décider une par une.')" class="bz-btn bz-btn--ghost" @click="emit('go', 'documents')">{{ ui("Revoir une par une") }}</button></div>
            <ApprovalCard :card="proposalGroupCard({ count: l.count, kind: kind(l), sources: l.group.sources.map((x) => x.name) }, { locale: i18n.state.locale, checked: checked === lineKey(s.id, l) })" :busy="busy" :error="errorOf('group:' + l.group.key)" :blocked="owner.trim() ? '' : 'companyScreen.approvalNameFirst'"
              @allow="decide(l, 'apply')" @deny="decide(l, 'dismiss', $event)">
              <ol class="brief-group-items"><li v-for="x in l.group.items" :key="x.actionId">{{ x.title }}</li></ol>
              <label class="brief-check"><input type="checkbox" :checked="checked === lineKey(s.id, l)" @change="checked = $event.target.checked ? lineKey(s.id, l) : ''" />
                <span>{{ ui("J’ai lu la liste ; les {count} propositions peuvent être enregistrées.", { count: l.count }) }}</span></label>
              <label class="brief-field">{{ ui("Votre nom") }}<input v-model="owner" type="text" maxlength="120" /></label>
            </ApprovalCard>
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
          <!-- A deadline nobody is entered on duty for is settled where the hours and the on-call periods are entered. -->
          <div v-else-if="dutyToEnter(l)" class="brief-actions">
            <button v-tip="$t('companyScreen.briefDutyOpenTip')" class="bz-btn" @click="emit('go', 'duty')">{{ $t("companyScreen.briefDutyOpen") }}<span class="material-symbols-outlined" aria-hidden="true">arrow_downward</span></button>
          </div>
          <div v-else-if="DESTINATION[l.code]" class="brief-actions">
            <button class="bz-btn" @click="emit('go', ...DESTINATION[l.code])">{{ ui("Ouvrir la liste complète") }}<span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span></button>
          </div>
        </div>
        </BriefLineGuard>
      </article>
    </section>
  </section>
</template>
