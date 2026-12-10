<script setup>
import "./company-brief.css";
import { ref, computed, watch, nextTick, onMounted, onBeforeUnmount } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationText, operationError } from "../../i18n/operations.js";
import { vTip } from "../../services/company/guide/tooltip.js";
import { vCount } from "../../services/company/countUp.js";
import * as team from "../../services/company/teamBrief.js";
import { lineSentence, ruleSentence, ruleAction, actionKind, questionChips, outcomeText, outcomeFigures, outcomeMeasures, nothingText, countParts, markedCount, SALES_STAGE_LABELS } from "../../services/company/teamCopy.js";
import { useWrittenBrief } from "../../services/company/writtenBrief.js";
import { useSentenceReader, isNoModel } from "../../services/company/sentenceReader.js";
import CompanyReaderState from "./CompanyReaderState.vue";
import { proposalRewordPrompt, rewordedText } from "../../shared/maintenanceDrafts.js";
import { COMMAND_LABEL, commandTasks } from "../../shared/maintenanceCommands.js";
import { TEAM_RULES } from "../../shared/teamRules.js";
import { taskProgress } from "../../services/company/workflowProgress.js";
import { formatRoleTitle } from "../../services/company/presentation.js";
import { approvalSentence } from "../../services/company/approvalPresentation.js";
import { visibleText } from "../../shared/visibleText.js";
import CompanyQuestion from "./CompanyQuestion.vue";
import CompanyProposal from "./CompanyProposal.vue";
import SecondStep from "./SecondStep.vue";
import CompanyRenderingPurchases from "./CompanyRenderingPurchases.vue";
import CompanyRegisterQuestion from "./CompanyRegisterQuestion.vue";
import CompanyContextSent from "./CompanyContextSent.vue";
import CompanySourced from "./CompanySourced.vue";
import CompanyWorkFound from "./CompanyWorkFound.vue";
import ApprovalCard from "./ApprovalCard.vue";
import { salesProposalCard } from "../../services/company/approvalCard.js";
import { dateIn, validZone } from "../../shared/proposalDay.js";

/**
 * The page every team opens on, maintenance apart (it has its own, built on the same pieces): a
 * few written sentences on what came in, what the team did, what waits for the owner and what
 * could not be placed. Each line is a count from fixed queries and opens on the records it counts.
 * One field takes whatever the owner has to say: a standing instruction, a question, a new record
 * of the team's trade, or work to hand over. What it understood is always shown before anything
 * is written.
 */
const props = defineProps({
  companyId: { type: String, required: true },
  tasks: { type: Array, default: () => [] },
  roles: { type: Array, default: () => [] },
  teamPaused: { type: Boolean, default: false },
  createTask: { type: Function, default: null },
  // The model keys of the team's roles: one that is not on this device is listed as a download requirement.
  models: { type: Array, default: () => [] },
});
const emit = defineEmits(["open-view", "open-record", "open-result", "changed", "open-cited"]);
const ui = (source, params) => operationText(source, i18n.state.locale, params);
const root = ref(null);
const brief = ref(null), loading = ref(false), error = ref(""), notice = ref(""), opened = ref(""), busy = ref(false);
const standing = ref({ rules: [], autonomy: [], corrections: [] });
let serial = 0, unread = false, stop = null;
async function load() {
  const mine = ++serial;
  loading.value = !brief.value;
  try {
    const next = await team.brief(props.companyId, { locale: i18n.state.locale });
    const [rules, autonomy, corrections] = await Promise.all([team.rules(props.companyId), team.autonomy(props.companyId), team.corrections(props.companyId)]);
    if (mine !== serial) return;
    brief.value = next;
    standing.value = { rules, autonomy, corrections };
    if (unread) error.value = "";
    unread = false;
  } catch (e) {
    if (mine === serial) { error.value = operationError(e, i18n.state.locale); unread = true; }
  } finally {
    if (mine === serial) loading.value = false;
  }
}
watch(() => props.companyId, () => { brief.value = null; opened.value = ""; heard.value = null; queue.value = []; load(); });
// Several records can change in one gesture, each on its own channel: the brief is read again once, after they settle.
let settle = 0;
const later = () => { clearTimeout(settle); settle = setTimeout(load, 250); };
onMounted(() => { load(); stop = team.onBriefChanged(props.companyId, later); });
// Leaving the brief is having looked at it: the next one starts from here.
onBeforeUnmount(() => { clearTimeout(settle); stop?.(); if (brief.value) team.briefSeen(props.companyId).catch(() => {}); });
defineExpose({ load });

const SECTIONS = [["decide", "À décider", "rule"], ["watch", "Points à surveiller", "visibility"], ["unplaced", "Non classé", "help"], ["arrived", "Arrivé", "inbox"], ["done", "Fait par l’équipe", "task_alt"]];
const sections = computed(() => SECTIONS.map(([id, title, icon]) => ({ id, title, icon, lines: brief.value?.sections[id] || [] })).filter((s) => s.lines.length));
const sentence = (l) => lineSentence(ui, l);
const lineKey = (section, l) => `${section}:${l.code}:${l.params?.kind || l.params?.rule || l.params?.type || ""}:${l.params?.reason || ""}:${l.params?.nature || ""}:${l.params?.reader || ""}`;
// Distinct things in a section: a task late and stalled is one. Older briefs without the count are summed by line.
const total = (id) => brief.value?.subjects?.[id] ?? (brief.value?.sections[id] || []).reduce((n, l) => n + (l.code === "autonomy_offered" ? 1 : l.count), 0);
const hasTrade = computed(() => (brief.value?.domains || []).includes("sales"));
const windowLabel = computed(() => (brief.value?.capped ? ui("Sur les 30 derniers jours") : brief.value && brief.value.generatedAt - brief.value.since > 25 * 3600000 ? ui("Depuis votre dernier passage, le {date}", { date: new Date(brief.value.since).toLocaleDateString(i18n.state.locale, { day: "numeric", month: "long" }) }) : ui("Depuis hier")));
const summaryLines = computed(() => sections.value.flatMap((s) => s.lines.map((l) => ({ section: s.id, count: l.count, text: sentence(l) }))));
const parts = (l) => countParts(sentence({ ...l, count: markedCount(l.count) }), l.count); // the count is emphasised where the translation put it
const { written, composing, keepPlain } = useWrittenBrief(summaryLines, { team: () => props.companyId });

// The owner's name goes with every decision that is theirs; it is asked once and kept on this device.
const owner = ref("");
try { owner.value = localStorage.getItem("bz.owner.name") || ""; } catch { /* private mode */ }
watch(owner, (v) => { try { localStorage.setItem("bz.owner.name", v); } catch { /* private mode */ } });
// A proposal is decided under a name: while none is kept on this device, the field shows beside the proposals.
const ownerKnown = ref(!!owner.value.trim());

// The card whose decision is being saved (review 25): a refused decision says why on that card, where the owner acted.
const cardKey = ref(""), cardError = ref("");
const errorOf = (key) => (cardKey.value === key ? cardError.value : "");
// Marks the card a decision comes from; false, so `mark(key) || run(...)` goes on to the decision. Anything else run
// says its error at the top of the brief.
let marked = false;
const mark = (key) => { cardKey.value = key; cardError.value = ""; marked = true; return false; };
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
    emit("changed");
    return result;
  } catch (e) {
    const message = operationError(e, i18n.state.locale);
    if (cardKey.value) cardError.value = message;
    else error.value = message;
  } finally {
    busy.value = false;
    await load();
  }
}

// ── One field: what the owner says is read, shown back, and only then acted on ──
const said = ref(""), heard = ref(null), role = ref(""), queue = ref([]), whose = ref("");
const roleName = (key) => operationText(formatRoleTitle(key), i18n.state.locale);
// A waiting agent action reads as what it wants to do, never as its kind in code.
const refLabel = (r) => (r.type === "approval" && r.action ? approvalSentence(r.action, r.role ? roleName(r.role) : "", i18n.state.locale) : visibleText(r.label));
const money = (cents) => new Intl.NumberFormat(i18n.state.locale, { style: "currency", currency: "EUR" }).format(cents / 100);
// The local model reads the sentence; the main process holds the reading to the sentence and alone
// writes what is proposed. Whether the sentence may leave this device is the team's rule, held in the
// main process: a records team's words stay here unless its switch is on. With no model loaded the
// fixed patterns read alone and the owner says how to take the words; a reading that failed is tried
// again, never replaced by the patterns.
const reader = useSentenceReader(() => props.companyId, { models: () => props.models });
const readingNow = computed(() => ["reading", "slow"].includes(reader.state.value));
let readSerial = 0;
async function read(as = null, { decided = null, again = false } = {}) {
  const fromHeard = !!(heard.value && (as || decided || again));
  const text = (fromHeard ? heard.value.text : said.value).trim();
  if (!text || busy.value) return;
  const mine = ++readSerial;
  error.value = "";
  // A late answer never speaks for a sentence the owner has since replaced in the field.
  const current = () => mine === readSerial && (fromHeard || said.value.trim() === text);
  try {
    const got = await reader.read(text, { again });
    if (!current() || !["read", "none"].includes(got.status)) return;
    const result = await team.understand(props.companyId, { text, as, reading: got.json, decided });
    if (!current()) return;
    // A sentence about two customers is taken one customer at a time.
    if (!decided) queue.value = (result.rest || []).map((r) => ({ ...r, text }));
    heard.value = result;
    // What the team understood is brought into view, clear of the dock, wherever the page was scrolled.
    nextTick(() => root.value?.querySelector(".brief-proposal, .brief-nothing, .brief-rule, .brief-answer, .brief-command")?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
    if (heard.value.kind === "task") role.value = props.roles.includes("CEO") ? "CEO" : props.roles[0] || "";
    if (heard.value.kind === "rule") heard.value.act = !!heard.value.rule.params.act;
  } catch (e) { if (mine === readSerial) error.value = operationError(e, i18n.state.locale); }
}
// After a failure or a model loaded on the owner's click, the same words are read again.
const readAgain = () => read(null, { again: true });
/** Closes what is shown: the next customer of the same sentence comes, or the box empties. */
const close = () => { heard.value = queue.value.shift() || null; if (!heard.value) reader.forget(); };
// The field empties only if it still holds the sentence just dealt with: a newer one the owner typed stays.
const done = (text) => { const dealt = String(heard.value?.text || "").trim(); close(); if (!heard.value && said.value.trim() === dealt) said.value = ""; return text; };
// The owner's own answer when the team could not hold a decision to the sentence.
function decide(stage) {
  // A decision read without its customer: the owner says whose it is before saying what it is.
  const customer = heard.value.ask.customer || whose.value;
  whose.value = "";
  if (!stage) { notice.value = customer ? ui("Rien n’est changé dans le dossier de {customer}.", { customer }) : ui("Rien n’est changé."); close(); return; }
  read(null, { decided: { customer, stage } });
}
// An order the team does not carry out is said once; it is not offered again as a record, an instruction or work.
const refusedOrder = computed(() => heard.value?.kind === "nothing" && String(heard.value.reason).startsWith("cannot_"));
// Other ways to take the same words, offered when the first reading was not what the owner meant.
// A sentence about a customer whose case is open is a new case only on the owner's word that it is a new request.
const otherReadings = computed(() => (refusedOrder.value ? [] : [["question", ui("C’est une question")], ...(hasTrade.value ? [["record", heard.value?.customer ? ui("C’est une nouvelle demande de {customer}", { customer: heard.value.customer }) : ui("C’est un nouveau dossier client")]] : []), ["rule", ui("C’est une consigne à garder")], ["task", ui("C’est un travail à confier")]].filter(([key]) => key !== ({ answer: "question", proposal: "record" }[heard.value?.kind] || heard.value?.kind))));
// Words the team cannot read as no order are handed over only on the owner's word that they ask for work; otherwise they state a fact.
const doOrNote = computed(() => [["task", ui("C’est un travail à confier")], ["statement", ui("C’est un constat, pas un ordre")]]);
// An instruction of the same kind is replaced, not added: the confirmation says which one, and what it had prepared that goes with it.
const replaced = computed(() => (heard.value?.kind === "rule" ? standing.value.rules.find((r) => r.rule === heard.value.rule.rule) || null : null));
const replacedWaiting = computed(() => {
  const old = replaced.value, kind = old && TEAM_RULES[old.rule]?.action;
  if (!kind || !old.params.act || heard.value?.act) return 0;
  return (brief.value?.sections?.decide || []).filter((l) => l.code === "actions_proposed" && l.params?.kind === kind).reduce((n, l) => n + l.count, 0);
});
const keepRule = () => run(() => team.saveRule(props.companyId, { rule: heard.value.rule.rule, params: { ...heard.value.rule.params, act: heard.value.act }, sentence: heard.value.text, approvedBy: owner.value, confirmed: true }), () => done(ui("Consigne enregistrée. Elle s’applique dès maintenant.")));
const fileProposal = (fields, kind = heard.value.proposal.kind) => run(() => team.fileProposal(props.companyId, { domain: heard.value.proposal.domain, fields, proposed: heard.value.proposal.fields, text: heard.value.text, confirmed: true }), (r) => done(r?.learned?.length ? ui("Dossier enregistré. Votre correction est retenue pour la prochaine fois.") : kind === "followup" ? ui("Prochain suivi enregistré. L’équipe prépare la relance ce jour-là ; l’envoyer reste votre décision.") : ui("Dossier enregistré.")));
async function handOver() {
  if (busy.value || !heard.value) return;
  busy.value = true;
  error.value = "";
  try {
    if (!props.createTask) throw new Error("Restart BonzAI to hand work to the team.");
    const words = heard.value.text;
    // The words are read once more where the task is created: an order to pay, send, publish or delete is never handed to an agent.
    const again = await team.understand(props.companyId, { text: words, as: "task", reading: reader.keptFor(words) });
    if (again.kind !== "task") { heard.value = again; queue.value = []; return; }
    // The task is the owner's own words, unchanged, carried out by the team's existing task loop.
    await props.createTask({ title: words.length > 120 ? `${words.slice(0, 117)}…` : words, description: words, assigneeRole: role.value, priority: "normal", createdBy: "user", labels: [COMMAND_LABEL] });
    notice.value = done(ui("Confié à {role}. Le suivi s’affiche ci-dessous.", { role: roleName(role.value) }));
    emit("changed");
  } catch (e) { error.value = operationError(e, i18n.state.locale); }
  finally { busy.value = false; }
}
const handed = computed(() =>
  commandTasks(props.tasks, brief.value?.since || 0).map((issue) => {
    const stages = taskProgress(issue), agent = issue.execution?.agent;
    return { issue, stages, asks: agent?.status === "waiting_owner" && !!agent.wait?.question, approval: stages.some((s) => s.id === "approval" && s.status === "waiting"), summary: issue.status === "done" ? agent?.completion?.summary || "" : "",
      // What the model was given for its answer, or for the question it asks the owner.
      sent: (issue.status === "done" ? agent?.completion?.sent : agent?.status === "waiting_owner" ? agent?.wait?.sent : null) || null,
      state: issue.status === "done" ? "done" : issue.status === "cancelled" ? "cancelled" : stages.some((s) => s.status === "blocked") ? "blocked" : stages.some((s) => s.status === "waiting") ? "waiting" : issue.status === "in_progress" ? "running" : "queued" };
  }),
);
const stateLabel = (state) => ({ done: ui("Terminé"), cancelled: ui("Annulé"), blocked: ui("À revoir"), waiting: ui("Vous attend"), running: ui("En cours"), queued: ui("En file") })[state];
const waiting = computed(() => total("decide"));
// Before the first record the head says what to bring; a decision that already waits for the owner is said first.
const lead = computed(() => (brief.value && standingText.value.first && waiting.value ? ui("{count} décision(s) vous attendent.", { count: waiting.value }) : ""));

// ── Lines open on their records; a decision that is the owner's is taken in place ──
const toggle = (key) => { opened.value = opened.value === key ? "" : key; };
// The brief opens on where the team stands against what it exists for; what it did comes after.
const standingText = computed(() => outcomeText(ui, brief.value?.outcome, money));
const figures = computed(() => outcomeFigures(ui, brief.value?.outcome, money));
// The "Measured by" figures, each opening the records it counts.
const measures = computed(() => outcomeMeasures(ui, brief.value?.outcome, money));
const measureOpen = ref(""), openMeasure = computed(() => measures.value.find((m) => m.code === measureOpen.value) || null);
// One part of the brief can be looked at alone; the same click brings the others back.
const only = ref("");
const shown = computed(() => (only.value && sections.value.some((s) => s.id === only.value) ? sections.value.filter((s) => s.id === only.value) : sections.value));
/** Opens the line that counts what stands in the way. */
function openLine(code) {
  for (const s of sections.value) { const l = s.lines.find((x) => x.code === code); if (l) { if (only.value && only.value !== s.id) only.value = ""; opened.value = lineKey(s.id, l); return; } }
}
// Accepted work reaches its outcome when the team that carries it out has it: handed over here, on the owner's click.
const peers = ref([]), targets = ref({});
async function loadPeers() {
  try { peers.value = hasTrade.value ? ((await window.electronAPI.db.companySales.snapshot(props.companyId)).teams || []).filter((t) => t.takesWork) : []; } catch { peers.value = []; }
}
watch(hasTrade, loadPeers);
const share = (r) => run(() => {
  const peer = peers.value.find((t) => t.id === (r.backTo || targets.value[r.id]));
  return window.electronAPI.db.companySales.handoff(props.companyId, { id: r.id, revision: r.revision, targetTeamId: peer.id, targetRole: peer.roles.includes("CEO") ? "CEO" : peer.roles[0], confirmed: true });
}, ui("Travaux transmis. Ils comptent comme livrés quand l’équipe choisie a créé son intervention : elle les trouve sous « À décider »."));
const peerName = (id) => peers.value.find((t) => t.id === id)?.name || ui("l’équipe qui réalise");
const DESTINATION = { approval: "approvals", goal: "issues", source: "intake", proposal: "intake", case: "sales", result: "deliverables", tool: "connectors", request: "purchasing", dossier: "grants", response: "tenders", notice: "tenders" };
// A record listed under a figure opens on that record where its view can show one; elsewhere on the view that lists it.
const RECORD = { request: "purchaseRequest", dossier: "grant", response: "tenderResponse" };
function openRef(r) {
  if (r.type === "task") emit("open-result", r.id);
  else if (RECORD[r.type]) emit("open-record", { kind: RECORD[r.type], id: r.id });
  else if (DESTINATION[r.type]) emit("open-view", DESTINATION[r.type]);
}
// Which proofs a closed request still lacks, by name.
const PROOFS = { quote_evidence: "le justificatif du devis retenu", approval: "l’approbation nommée", order_number: "le numéro de commande", invoice: "la facture fournisseur rapprochée", payment: "la référence du paiement" };
const missingText = (r) => (r.missing?.length ? ui("Il manque : {list}", { list: r.missing.map((m) => ui(PROOFS[m] || m)).join(", ") }) : "");
const grouped = (n) => new Intl.NumberFormat(i18n.state.locale).format(n);
// A follow-up day is said, and shown in its field, in the company's zone that main sends with it (review 32).
const day = (ms, zone) => new Date(ms).toLocaleDateString(i18n.state.locale, { weekday: "long", day: "numeric", month: "long", ...(validZone(zone) ? { timeZone: validZone(zone) } : {}) });
const drafts = ref({}), dates = ref({}), readOk = ref({});
const typed = (r) => drafts.value[r.id] != null && drafts.value[r.id].trim() !== r.draft;
const issueLabel = (i) => ({ date: ui("date"), time: ui("heure"), number: ui("chiffre"), reference: ui("référence"), name: ui("nom") })[i.kind] || i.kind;
// Taking something away takes two steps: the first button opens the second below it, a separate button that
// names the act and hears nothing for its first 400 ms (`SecondStep.vue`). The same first click closes it again.
const armed = ref("");
const arm = (key) => { armed.value = armed.value === key ? "" : key; };
// An emptied date is not the proposed date: approving needs a day.
// The day the owner chose for a follow-up, null once the field is cleared, undefined while untouched.
// The date itself, "YYYY-MM-DD", as the field holds it: main keeps it in the company's zone, never the device's (review 32).
const chosenDay = (r) => (r.draft != null || dates.value[r.id] == null ? undefined : dates.value[r.id] || null);
// Allow, or Deny with the owner's reason: main keeps it with the decision, and refuses a denial without one.
const decideAction = (r, decision, reason) =>
  mark(`action:${r.id}`) || run(
    () => team.decide(props.companyId, { id: r.id, decision, ...(decision === "dismiss" ? { reason } : {}), confirmed: true, decidedBy: owner.value, read: readOk.value[r.id] === true, draft: typed(r) ? drafts.value[r.id] : undefined, nextAt: r.draft == null && dates.value[r.id] ? dates.value[r.id] : undefined }),
    (a) => (decision === "dismiss" ? ui("Proposition écartée.") : a.result?.nextAt ? ui("Prochain suivi fixé au {date}.", { date: day(a.result.nextAt, r.timeZone) }) : ui("Message rangé dans le dossier. Rien n’a été envoyé : il vous reste à l’envoyer.")),
  );
const undoAction = (r) => run(() => team.undo(props.companyId, { id: r.id, confirmed: true, decidedBy: owner.value }), ui("Action annulée. Ce type d’action attend de nouveau votre accord."));
async function reword(r) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    const { _completeJSON } = await import("../../services/company/dispatcher.js");
    const { json, where } = await _completeJSON(proposalRewordPrompt(r, drafts.value[r.id] ?? r.draft, "a company"), { temperature: 0.4, maxTokens: 700, enableThinking: false, team: props.companyId, sends: "draft" });
    // The reworded text is checked against the record before it is shown as ready.
    await team.setDraft(props.companyId, { id: r.id, text: rewordedText(json), drafter: "model" });
    delete drafts.value[r.id];
    // A new text was not read yet: the "I have read this text" tick does not carry over to it.
    delete readOk.value[r.id];
    // A text reworded off this device says where, and that the message was sent there.
    if (where) notice.value = ui("Reformulé par {provider} : le texte du message y a été envoyé.", { provider: where.provider });
    await load();
  } catch (e) { error.value = isNoModel(e) ? ui("Reformulation impossible : chargez un modèle de texte, puis réessayez. Le texte proposé reste utilisable.") : ui("La reformulation n’a pas abouti. Le texte proposé reste utilisable."); }
  finally { busy.value = false; }
}
// The reason the owner gave when refusing (review 25): on the refused proposal in the history, and on the next one
// prepared for that case, whose rewording reads it too.
const declinedNote = (r) => (r.decision === "owner_dismissed"
  ? ui("Refusée : {reason} · par {name}", { reason: r.declined.reason, name: r.declined.by || "?" })
  : ui("Refusée avant, le {date} : {reason}", { date: day(r.declined.at), reason: r.declined.reason }));
const copy = async (r) => { try { await navigator.clipboard.writeText(drafts.value[r.id] ?? r.draft); notice.value = ui("Texte copié."); } catch { error.value = ui("La copie a échoué : sélectionnez le texte."); } };
const enable = (l) => run(() => team.setAutonomy(props.companyId, { kind: l.autonomy.kind, enabled: true, confirmed: true, approvedBy: owner.value }), ui("C’est noté : ces actions se feront sans vous demander. Chacune reste annulable ici."));
const revoke = (k) => run(() => team.setAutonomy(props.companyId, { kind: k.kind, enabled: false }), ui("Ce type d’action attend de nouveau votre accord."));
const ruleOf = (l) => standing.value.rules.find((r) => r.id === l.rule?.id);
const actOn = (rule) => run(() => team.saveRule(props.companyId, { rule: rule.rule, params: { ...rule.params, act: true }, sentence: rule.sentence, approvedBy: owner.value, confirmed: true }), ui("La consigne prépare désormais l’action. Chaque proposition attend votre accord."));
const removeRule = (rule) => run(() => team.removeRule(props.companyId, { id: rule.id, confirmed: true }), ui("Consigne retirée."));
const forget = (c) => run(() => team.forget(props.companyId, { ...c, confirmed: true }), ui("Correction oubliée."));
const alone = computed(() => standing.value.autonomy.filter((k) => k.enabled));
const examples = computed(() => (hasTrade.value
  ? [ui("Dupont demande un devis pour trois climatiseurs, 12 000 €, relancer vendredi"), ui("Toujours préparer la relance d’un devis sans réponse sous 7 jours"), ui("Quel est le montant des devis en attente ?")]
  : [ui("Prépare la synthèse des demandes de la semaine"), ui("Signale toute tâche en cours sans changement depuis 3 jours"), ui("Combien de tâches bloquées ?")]));
</script>
<template>
  <section ref="root" class="brief company-screen" :aria-label="ui('Point du jour')" :aria-busy="loading" data-i18n-skip>
    <header class="brief-head" data-tour="overview-brief">
      <div class="brief-head__top">
        <p class="brief-overline">{{ ui("POINT DU JOUR") }}<template v-if="brief && !standingText.first"> · {{ windowLabel }}</template><template v-if="figures"> · {{ ui("Sur {days} jours", { days: figures.days }) }}</template></p>
        <div class="brief-tools">
          <button v-tip="ui('Importer des documents')" class="brief-tool" :aria-label="ui('Importer des documents')" @click="emit('open-view', 'intake')"><span class="material-symbols-outlined" aria-hidden="true">upload_file</span></button>
          <button v-tip="ui('Actualiser')" class="brief-tool" :aria-label="ui('Actualiser')" :disabled="loading" @click="load"><span class="material-symbols-outlined" aria-hidden="true">refresh</span></button>
        </div>
      </div>
      <h3 v-if="!brief">{{ error ? ui("Le point du jour n’a pas pu être lu.") : ui("Lecture de vos dossiers…") }}</h3>
      <template v-else>
        <h3>{{ lead || standingText.head }}</h3>
        <!-- Without figures the standing is said in words; with them, each figure carries its own. -->
        <p v-if="!figures && (lead || standingText.next || standingText.tail)" class="brief-standing">{{ [lead ? standingText.head : "", standingText.tail, standingText.next].filter(Boolean).join(" ") }}</p>
        <dl v-if="figures" class="brief-figures" :aria-label="ui('Où en est l’équipe')">
          <div v-for="(f, i) in figures.figures" :key="f.code" class="brief-figure" :class="[f.count ? 'is-' + (f.tone || 'plain') : 'is-none', { 'brief-figure--whole': i === 0 && figures.track.length }]" :style="{ '--i': i }">
            <dt>{{ f.label }}</dt>
            <dd><b v-count="f.count" class="bz-metric">{{ f.count }}</b><span v-if="f.note" class="bz-metric">{{ f.note }}</span></dd>
            <small v-if="f.detail">{{ f.detail }}</small>
            <!-- The parts of the first figure: how much of it has reached the outcome. -->
            <div v-if="i === 0 && figures.track.length" class="brief-track">
              <div class="brief-track__bar" aria-hidden="true"><span v-for="(t, n) in figures.track" :key="t.code" :class="'is-' + t.tone" :style="{ flexGrow: t.count, '--i': n }" /></div>
              <ul class="brief-track__legend"><li v-for="t in figures.track" :key="t.code" :class="'is-' + t.tone"><i aria-hidden="true" /><span><b class="bz-metric">{{ t.count }}</b> {{ t.label }}</span></li></ul>
            </div>
          </div>
        </dl>
        <p v-if="brief.empty && !standingText.first" class="brief-sub">{{ ui("Rien à signaler.") }}</p>
        <p v-if="standingText.action && standingText.first" class="brief-actions"><button class="bz-btn" @click="emit('open-view', standingText.action.view)">{{ standingText.action.label }}</button></p>
        <p v-if="standingText.needsGoal" class="brief-actions"><button class="bz-btn" @click="emit('open-view', 'mission')">{{ ui("Fixer un objectif") }}</button></p>
        <div v-if="measures.length" class="brief-measures">
          <p><strong v-tip="ui('Les mesures de ce que l’équipe livre, sur la même période. Chacune ouvre les dossiers qu’elle compte, d’abord ceux qui la manquent.')">{{ ui("Mesuré par") }}</strong>
            <template v-for="m in measures" :key="m.code"><button v-if="m.refs.length" type="button" class="brief-link" :aria-expanded="measureOpen === m.code" @click="measureOpen = measureOpen === m.code ? '' : m.code">{{ m.text }}</button><span v-else>{{ m.text }}</span></template></p>
          <ul v-if="openMeasure" class="brief-measures__records">
            <li v-for="r in openMeasure.refs" :key="r.id"><button v-tip="ui('Ouvre la fiche dont vient cette ligne.')" type="button" class="brief-ref" @click="openRef(r)"><strong>{{ visibleText(r.label) }}</strong><small v-if="missingText(r)">{{ missingText(r) }}</small></button></li>
          </ul>
        </div>
        <p v-if="brief.outcome?.blockers.length" class="brief-blockers"><strong><span class="material-symbols-outlined" aria-hidden="true">block</span>{{ ui("Ce qui bloque") }}</strong>
          <button v-for="b in brief.outcome.blockers" :key="b.code" class="brief-link" @click="openLine(b.code)">{{ sentence(b) }}</button></p>
      </template>
    </header>
    <form class="brief-ask" :class="{ 'is-reading': readingNow }" data-tour="overview-ask" @submit.prevent="read()">
      <label class="brief-ask__field"><span class="material-symbols-outlined" aria-hidden="true">edit_note</span>
        <input v-model="said" v-tip="ui('Ce qui est arrivé, une question, une consigne ou un travail à confier, en une phrase.')" type="text" maxlength="2000" :placeholder="ui('Dites-le en une phrase : ce qui est arrivé, une question, une consigne, un travail à confier…')" :aria-label="ui('Votre phrase pour l’équipe')" /></label>
      <button v-tip="ui('L’équipe lit votre phrase et vous montre ce qu’elle en a compris.')" class="bz-btn bz-btn--primary" :disabled="busy || !said.trim()">{{ ui("Dire à l’équipe") }}</button>
    </form>
    <CompanyReaderState :reader="reader" :again="!!heard" :waiting="ui('L’équipe lit vos phrases une fois le modèle de texte chargé. En attendant, dites-lui comment prendre la vôtre.')" @retry="readAgain" />
    <p v-if="!heard && brief?.empty" class="brief-sub">{{ ui("Par exemple :") }} <template v-for="(e, i) in examples" :key="e"><button class="brief-link" @click="said = e">{{ e }}</button><template v-if="i < examples.length - 1"> · </template></template>
      <template v-if="!['fr', 'en'].includes(String(i18n.state.locale).slice(0, 2))"><br />{{ ui("Les consignes, les questions et les dossiers se lisent en français ou en anglais pour l’instant.") }}</template></p>

    <CompanyProposal v-if="heard?.kind === 'proposal'" :proposal="heard.proposal" :busy="busy" @confirm="fileProposal" @cancel="close" />
    <article v-else-if="heard?.kind === 'ask'" class="brief-line open brief-nothing brief-decision" data-tour="brief-decision">
      <div class="brief-line__body">
        <template v-if="heard.ask.customer">
          <p class="brief-command__text">{{ ui("{customer} a-t-il accepté ou refusé votre offre ?", { customer: heard.ask.customer }) }}</p>
          <p class="brief-sub">{{ ui("Votre phrase : « {text} ».", { text: heard.text }) }} {{ ui("L’équipe n’y lit pas une décision ferme du client sur l’offre : elle vous le demande plutôt que de le supposer.") }}</p>
        </template>
        <template v-else>
          <p class="brief-command__text">{{ ui("Pour quel client ?") }}</p>
          <p class="brief-sub">{{ ui("Votre phrase : « {text} ».", { text: heard.text }) }} {{ ui("L’équipe y lit une décision sans savoir de quel client elle parle : choisissez-le, puis dites ce qu’il a décidé.") }}</p>
          <label class="brief-request"><span>{{ ui("Client") }}</span>
            <select v-model="whose"><option value="" disabled>{{ ui("Choisir un client") }}</option><option v-for="c in heard.ask.choices" :key="c" :value="c">{{ c }}</option></select></label>
        </template>
        <div class="brief-actions">
          <button class="bz-btn" :disabled="busy || (!heard.ask.customer && !whose)" @click="decide('accepted')">{{ ui("Accepté") }}</button>
          <button class="bz-btn" :disabled="busy || (!heard.ask.customer && !whose)" @click="decide('lost')">{{ ui("Refusé") }}</button>
          <button class="bz-btn bz-btn--ghost" :disabled="busy" @click="decide(null)">{{ ui("Pas encore de décision") }}</button>
        </div>
      </div>
    </article>
    <article v-else-if="heard?.kind === 'choose'" class="brief-line open brief-nothing brief-choose">
      <div class="brief-line__body">
        <p class="brief-command__text">{{ heard.ask === "do_or_note" ? ui("Un travail à confier, ou un constat ?") : ui("Comment l’équipe doit-elle prendre cette phrase ?") }}</p>
        <p class="brief-sub">{{ ui("Votre phrase : « {text} ».", { text: heard.text }) }}</p>
        <div class="brief-actions">
          <button v-for="[key, label] in (heard.ask === 'do_or_note' ? doOrNote : otherReadings)" :key="key" class="bz-btn" :disabled="busy" @click="read(key)">{{ label }}</button>
          <button class="bz-btn bz-btn--ghost" :disabled="busy" @click="close">{{ ui("Annuler") }}</button>
        </div>
      </div>
    </article>
    <article v-else-if="heard?.kind === 'rule'" class="brief-line open brief-rule">
      <div class="brief-line__body">
        <p class="brief-sub">{{ ui("Consigne comprise ainsi :") }}</p>
        <p class="brief-rule__sentence">{{ ruleSentence(ui, heard.rule, money) }}</p>
        <label v-if="TEAM_RULES[heard.rule.rule].action" class="brief-check"><input v-model="heard.act" type="checkbox" /><span>{{ ruleAction(ui, heard.rule) }}</span></label>
        <template v-if="replaced">
          <p class="brief-warn-text">{{ ui("Remplace : « {sentence} »", { sentence: replaced.sentence || ruleSentence(ui, replaced, money) }) }}</p>
          <p v-if="replacedWaiting" class="brief-sub">{{ ui("Les {count} proposition(s) qu’elle a préparée(s) sont retirée(s).", { count: replacedWaiting }) }}</p>
        </template>
        <label class="brief-field"><span>{{ ui("Votre nom, pour le journal") }}</span><input v-model="owner" type="text" maxlength="120" autocomplete="name" /></label>
        <div class="brief-actions">
          <button class="bz-btn bz-btn--primary" :disabled="busy || !owner.trim()" @click="keepRule">{{ replaced ? ui("Remplacer la consigne") : ui("Garder cette consigne") }}</button>
          <button class="bz-btn bz-btn--ghost" :disabled="busy" @click="close">{{ ui("Annuler") }}</button>
        </div>
      </div>
    </article>
    <article v-else-if="heard?.kind === 'answer'" class="brief-line open brief-answer">
      <div class="brief-line__body">
        <template v-if="heard.understood && heard.verdict">
          <p class="brief-answer__figure"><b class="bz-metric">{{ { yes: ui("Oui"), no: ui("Non"), none: ui("Aucun dossier") }[heard.verdict] }}</b><span v-for="chip in questionChips(ui, heard.understood)" :key="chip" class="brief-chip">{{ chip }}</span></p>
          <p class="brief-sub">{{ heard.verdict === "none" ? ui("L’équipe ne suit aucune offre pour ce client.") : ui("La réponse est l’état enregistré de ses offres, listées ci-dessous.") }}</p>
          <ul><li v-for="r in heard.refs" :key="r.id"><button v-tip="ui('Ouvre la fiche dont vient cette ligne.')" class="brief-ref" @click="openRef(r)"><strong>{{ r.label }}</strong><span>{{ ui(SALES_STAGE_LABELS[r.stage]) }}</span></button></li></ul>
        </template>
        <template v-else-if="heard.understood">
          <p class="brief-answer__figure">
            <b class="bz-metric">{{ heard.sum != null ? money(heard.sum) : heard.count }}</b>
            <span v-if="heard.sum != null">{{ ui("sur {count} enregistrement(s)", { count: heard.count }) }}</span>
            <span v-for="chip in questionChips(ui, heard.understood)" :key="chip" class="brief-chip">{{ chip }}</span>
          </p>
          <p class="brief-sub">{{ heard.sum != null ? ui("Ce montant est la somme des enregistrements listés ci-dessous.") : ui("Ce chiffre est le nombre d’enregistrements listés ci-dessous.") }}<template v-if="heard.unvalued"> {{ ui("{count} dossier(s) sans montant ne sont pas dans la somme.", { count: heard.unvalued }) }}</template></p>
          <ul><li v-for="r in heard.refs" :key="r.id"><button v-tip="ui('Ouvre la fiche dont vient cette ligne.')" class="brief-ref" @click="openRef(r)"><strong>{{ r.label }}</strong><span v-if="r.value != null">{{ money(r.value) }}</span></button></li></ul>
          <p v-if="heard.count > heard.refs.length" class="brief-sub">{{ ui("Les {shown} premiers sur {count}.", { shown: heard.refs.length, count: grouped(heard.count) }) }}</p>
        </template>
        <p v-else>{{ hasTrade ? ui("Question non comprise. Nommez ce que vous cherchez (dossiers, devis, réclamations, tâches), un état, une période ou un client.") : ui("Question non comprise. Nommez ce que vous cherchez (tâches), un état (bloquées, en cours, terminées) ou une période.") }} {{ ui("Aucun chiffre n’est donné.") }}</p>
        <div class="brief-actions"><button class="bz-btn bz-btn--ghost" @click="close">{{ ui("Fermer") }}</button></div>
      </div>
    </article>
    <article v-else-if="heard?.kind === 'nothing'" class="brief-line open brief-nothing" data-tour="brief-nothing">
      <div class="brief-line__body">
        <p class="brief-command__text">{{ nothingText(ui, heard).head }}</p>
        <p v-if="nothingText(ui, heard).next" class="brief-sub">{{ nothingText(ui, heard).next }}</p>
        <div class="brief-actions">
          <button class="bz-btn bz-btn--ghost" @click="close">{{ ui("Fermer") }}</button>
          <!-- One signal alone read an order: the owner may say the words state a fact. Where both did, there is no way around. -->
          <button v-if="refusedOrder && heard.params?.both === false" class="brief-link" :disabled="busy" @click="read('statement')">{{ ui("C’est un constat, pas un ordre") }}</button>
        </div>
      </div>
    </article>
    <article v-else-if="heard?.kind === 'task'" class="brief-line open brief-command">
      <div class="brief-line__body">
        <p class="brief-sub">{{ ui("L’équipe recevra cette tâche, mot pour mot :") }}</p>
        <p class="brief-command__text">{{ heard.text }}</p>
        <label class="brief-command__role"><span>{{ ui("Rôle chargé de la tâche") }}</span>
          <select v-model="role"><option v-for="key in roles" :key="key" :value="key">{{ roleName(key) }}</option></select></label>
        <p class="brief-sub">{{ teamPaused ? ui("L’équipe est en pause : la tâche attendra sa reprise.") : ui("Tout envoi à un client et toute action extérieure attendront votre accord.") }}</p>
        <div class="brief-actions">
          <button class="bz-btn bz-btn--primary" :disabled="busy || !role" @click="handOver">{{ ui("Confier") }}</button>
          <button class="bz-btn bz-btn--ghost" :disabled="busy" @click="close">{{ ui("Annuler") }}</button>
        </div>
      </div>
    </article>
    <p v-if="heard && heard.kind !== 'choose' && otherReadings.length" class="brief-sub brief-kinds">{{ ui("Ce n’est pas ce que vous vouliez dire ?") }} <button v-for="[key, label] in otherReadings" :key="key" class="brief-link" :disabled="busy" @click="read(key)">{{ label }}</button></p>

    <p v-if="error" class="brief-error" role="alert">{{ error }}</p>
    <p v-if="notice" class="brief-notice" role="status">{{ notice }}<button v-tip="ui('Fermer le message')" :aria-label="ui('Fermer le message')" @click="notice = ''">×</button></p>

    <section v-if="handed.length" class="brief-section brief-section--handed">
      <h4><span class="material-symbols-outlined" aria-hidden="true">assignment_ind</span>{{ ui("Confié à l’équipe") }}</h4>
      <article v-for="h in handed" :key="h.issue.id" class="brief-line open brief-handed" :class="'is-' + h.state">
        <div class="brief-line__body">
          <p class="brief-handed__head"><strong>{{ visibleText(h.issue.title) }}</strong><span class="brief-chip">{{ roleName(h.issue.assigneeRole) }}</span><span class="brief-chip brief-handed__state">{{ stateLabel(h.state) }}</span></p>
          <CompanyQuestion v-if="h.asks" :issue="h.issue" :company-id="companyId" inline @answered="emit('changed')" @open-cited="emit('open-cited', $event)" />
          <CompanySourced v-if="h.summary" class="brief-handed__summary" :text="h.summary" :sent="h.sent" @open="emit('open-cited', $event)" />
          <CompanyContextSent v-if="h.sent" :sent="h.sent" @open="emit('open-cited', $event)" />
          <div class="brief-actions">
            <button v-if="h.approval" class="bz-btn bz-btn--primary" @click="emit('open-view', 'approvals')">{{ ui("Voir ce qui attend votre accord") }}</button>
            <button class="bz-btn bz-btn--ghost" @click="emit('open-result', h.issue.id)">{{ ui("Ouvrir la tâche") }}</button>
          </div>
        </div>
      </article>
    </section>

    <CompanyWorkFound :company-id="companyId" :roles="roles" :create-task="createTask" @open-cited="emit('open-cited', $event)" @changed="emit('changed')" />

    <div data-tour="overview-lines" class="brief-lines">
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
        <article v-for="(l, i) in s.lines" :key="lineKey(s.id, l)" class="brief-line" :class="{ open: opened === lineKey(s.id, l) }" :style="{ '--i': i }">
          <button v-tip="opened === lineKey(s.id, l) ? ui('Replier cette ligne') : ui('Voir ce que compte cette ligne')" class="brief-line__head" :class="{ 'brief-line__head--inline': !parts(l).lead }" :aria-expanded="opened === lineKey(s.id, l)" @click="toggle(lineKey(s.id, l))">
            <template v-if="parts(l).lead"><b class="bz-metric">{{ l.count }}</b><span>{{ parts(l).after }}</span></template>
            <span v-else class="brief-line__text">{{ parts(l).before }}<b v-if="parts(l).found" class="bz-metric">{{ l.count }}</b>{{ parts(l).after }}</span>
            <span class="material-symbols-outlined" aria-hidden="true">expand_more</span>
          </button>
          <div v-if="opened === lineKey(s.id, l)" class="brief-line__body">
            <div v-if="l.autonomy" class="brief-decision">
              <p class="brief-sub">{{ ui("Vous avez approuvé ces actions {count} fois de suite sans rien changer. Vous pouvez les laisser se faire sans vous demander : elles restent dans l’équipe, s’annulent ici, et la permission se retire à tout moment.", { count: l.count }) }}</p>
              <label class="brief-field"><span>{{ ui("Votre nom, pour le journal") }}</span><input v-model="owner" type="text" maxlength="120" autocomplete="name" /></label>
              <div class="brief-actions"><button class="bz-btn bz-btn--primary" :disabled="busy || !owner.trim()" @click="enable(l)">{{ ui("Laisser faire sans demander") }}</button></div>
            </div>
            <!-- Two records disagree: each fact is one question, answered here for every team. -->
            <div v-else-if="l.code === 'facts_disputed'" class="brief-questions">
              <CompanyRegisterQuestion v-for="r in l.refs" :key="r.id + r.values.map((v) => v.value).join('|')" :company-id="companyId" :fact="r" @answered="load" @open-cited="emit('open-cited', $event)" />
            </div>
            <template v-else-if="l.code === 'rule_breach'">
              <ul><li v-for="r in l.refs" :key="r.id"><button v-tip="ui('Ouvre la fiche dont vient cette ligne.')" class="brief-ref" @click="openRef(r)"><strong>{{ r.label }}</strong><small v-if="r.missing">{{ missingText(r) }}</small></button></li></ul>
              <div v-if="ruleOf(l)" class="brief-decision">
                <template v-if="TEAM_RULES[l.params.rule].action && !l.params.act">
                  <p class="brief-sub">{{ ruleAction(ui, { rule: l.params.rule }) }}</p>
                  <label class="brief-field"><span>{{ ui("Votre nom, pour le journal") }}</span><input v-model="owner" type="text" maxlength="120" autocomplete="name" /></label>
                </template>
                <div class="brief-actions">
                  <button v-if="TEAM_RULES[l.params.rule].action && !l.params.act" class="bz-btn bz-btn--primary" :disabled="busy || !owner.trim()" @click="actOn(ruleOf(l))">{{ ui("Faire préparer l’action") }}</button>
                </div>
              </div>
            </template>
            <ul v-else>
              <li v-for="r in l.refs" :key="r.id" class="brief-item">
                <template v-if="r.type === 'action'">
                  <button v-tip="ui('Ouvre les ventes, où ce dossier est suivi.')" class="brief-ref" @click="emit('open-view', 'sales')"><strong>{{ r.label }}</strong><small v-if="r.rule">{{ ruleSentence(ui, r.rule, money) }}</small><small v-if="r.setAside">{{ ui("Écartée le {date}, proposée de nouveau", { date: day(r.setAside) }) }}</small><small v-if="r.declined">{{ declinedNote(r) }}</small></button>
                  <!-- A purchase is decided on its own figures, with no follow-up date: the same panel as the studio's. -->
                  <CompanyRenderingPurchases v-if="s.id === 'decide' && r.need" :company-id="companyId" :production-key="r.need.productionKey" />
                  <div v-else-if="s.id === 'decide'" class="brief-action">
                    <!-- A prepared action is decided on the approval card like any other: what it does, what leaves, Allow once or Deny with a reason. -->
                    <ApprovalCard :card="salesProposalCard(r, { locale: i18n.state.locale, nextAt: chosenDay(r), read: readOk[r.id] === true || typed(r) })" :busy="busy" :error="errorOf('action:' + r.id)"
                      :blocked="owner.trim() ? '' : 'companyScreen.approvalNameFirst'" @allow="decideAction(r, 'approve')" @deny="decideAction(r, 'dismiss', $event)">
                      <template v-if="r.draft != null">
                        <textarea v-model="drafts[r.id]" rows="7" maxlength="4000" :aria-label="ui('Texte préparé')" :placeholder="r.draft" @focus="drafts[r.id] ??= r.draft" />
                        <p v-if="typed(r)" class="brief-sub">{{ ui("Texte modifié par vous : il est vérifié de nouveau à l’approbation.") }}</p>
                        <p v-else-if="r.grounded" class="brief-ready"><span class="material-symbols-outlined" aria-hidden="true">verified</span>{{ r.drafter === "model" ? ui("Reformulé par le modèle ; chaque date, montant et nom a été vérifié contre le dossier.") : ui("Chaque date, montant et nom de ce texte vient du dossier.") }}</p>
                        <template v-else>
                          <p class="brief-warn"><span class="material-symbols-outlined" aria-hidden="true">warning</span>{{ ui("Ce texte affirme ce que le dossier ne porte pas :") }} {{ r.issues.map((i) => `${issueLabel(i)} « ${i.value} »`).join(", ") }}</p>
                          <label class="brief-check"><input v-model="readOk[r.id]" type="checkbox" /><span>{{ ui("J’ai lu ce texte et je le garde tel quel.") }}</span></label>
                        </template>
                        <div class="brief-actions">
                          <button v-if="r.draft != null" v-tip="typed(r) ? ui('Votre texte reste tel que vous l’avez écrit : la reformulation ne part que du texte proposé.') : ui('Fait reformuler ce texte par le modèle ; chaque date, montant et nom est de nouveau vérifié contre le dossier.')" class="bz-btn" :disabled="busy || typed(r)" @click="reword(r)">{{ ui("Reformuler") }}</button>
                          <button v-if="r.draft != null" v-tip="ui('Copie le texte dans le presse-papiers, pour l’envoyer vous-même.')" class="bz-btn bz-btn--ghost" :disabled="busy" @click="copy(r)">{{ ui("Copier") }}</button>
                        </div>
                      </template>
                      <label v-else class="brief-field"><span>{{ ui("Prochain suivi proposé") }}</span><input type="date" :value="dates[r.id] ?? dateIn(r.nextAt, r.timeZone)" :aria-label="ui('Prochain suivi proposé')" @input="dates[r.id] = $event.target.value" /></label>
                      <label v-if="!ownerKnown" class="brief-field"><span>{{ ui("Votre nom, pour le journal") }}</span><input v-model="owner" type="text" maxlength="120" autocomplete="name" /></label>
                      <p class="brief-sub">{{ ui("Refusée, elle revient si le dossier change, ou quand le délai de la consigne est de nouveau passé.") }}</p>
                    </ApprovalCard>
                  </div>
                  <template v-else>
                    <div class="brief-actions">
                      <span v-if="r.decision === 'auto'" class="brief-chip">{{ ui("Fait sans vous demander") }}</span>
                      <span v-if="r.nextAt" class="brief-chip">{{ day(r.nextAt, r.timeZone) }}</span>
                      <button v-if="r.reversible" v-tip="ui('Remet comme avant ce que cette action a changé ; ce type d’action attend ensuite de nouveau votre accord.')" class="bz-btn bz-btn--ghost" :disabled="busy" :aria-expanded="armed === 'undo:' + r.id" @click="arm('undo:' + r.id)">{{ ui("Annuler") }}</button>
                    </div>
                    <SecondStep v-if="armed === 'undo:' + r.id" :busy="busy" :label="ui('Annuler cette action')" :note="ui('Ce qu’elle a changé est remis comme avant, et ce type d’action attend de nouveau votre accord.')" @confirm="undoAction(r)" @cancel="armed = ''" />
                  </template>
                </template>
                <button v-else v-tip="ui('Ouvre la fiche dont vient cette ligne.')" class="brief-ref" @click="openRef(r)">
                  <strong>{{ refLabel(r) }}</strong>
                  <small v-if="r.evidence" class="brief-evidence">{{ r.evidence }}</small>
                  <small v-if="r.error">{{ visibleText(r.error) }}</small>
                  <small v-if="r.from">{{ ui("Constat de {team} · {reference}", r.from) }}</small>
                  <small v-if="r.nextAt">{{ ui("Suivi") }} · {{ day(r.nextAt, r.timeZone) }}</small>
                  <small v-if="r.handover === 'taken'">{{ r.workOrderNumber ? ui("Pris en charge par {team} · intervention {number}", { team: peerName(r.targetTeamId), number: r.workOrderNumber }) : ui("Pris en charge par {team}", { team: peerName(r.targetTeamId) }) }}</small>
                  <small v-else-if="r.handover === 'handed'">{{ ui("Transmis à {team} · pas encore d’intervention", { team: peerName(r.targetTeamId) }) }}</small>
                </button>
                <p v-if="l.code === 'handed_not_taken'" class="brief-sub brief-action">{{ ui("Ouvrez l’équipe {team} : ces travaux y attendent sous « À décider », jusqu’à la création de l’intervention.", { team: peerName(r.targetTeamId) }) }}</p>
                <div v-if="l.code === 'accepted_to_hand_over'" class="brief-action">
                  <template v-if="r.backTo && peers.some((t) => t.id === r.backTo)">
                    <p class="brief-sub">{{ ui("Ces travaux viennent d’un constat de {team} : ils retournent sur l’intervention où il a été fait, avec le montant et la preuve de l’accord.", { team: peerName(r.backTo) }) }}</p>
                    <div class="brief-actions"><button class="bz-btn bz-btn--primary" :disabled="busy" @click="share(r)">{{ ui("Transmettre à {team}", { team: peerName(r.backTo) }) }}</button></div>
                  </template>
                  <template v-else-if="peers.length">
                    <label class="brief-field"><span>{{ ui("Équipe qui réalise") }}</span>
                      <select v-model="targets[r.id]"><option :value="undefined" disabled>{{ ui("Choisir une équipe") }}</option><option v-for="t in peers" :key="t.id" :value="t.id">{{ t.name }}</option></select></label>
                    <p class="brief-sub">{{ ui("L’équipe choisie reçoit le client, la demande, le montant et la preuve de l’accord. Elle crée l’intervention de son côté.") }}</p>
                    <div class="brief-actions"><button class="bz-btn bz-btn--primary" :disabled="busy || !targets[r.id]" @click="share(r)">{{ ui("Transmettre les travaux acceptés") }}</button></div>
                  </template>
                  <p v-else class="brief-sub">{{ ui("Aucune de vos équipes ne tient d’interventions : créez une équipe Maintenance, puis transmettez-lui ces travaux ici.") }}</p>
                </div>
              </li>
            </ul>
            <p v-if="l.count > l.refs.length && !l.autonomy" class="brief-sub">{{ ui("Les {shown} premiers sur {count}.", { shown: l.refs.length, count: grouped(l.count) }) }}</p>
            <div v-if="['approvals_waiting', 'proposals_ready', 'proposals_held', 'documents_unread'].includes(l.code)" class="brief-actions">
              <button class="bz-btn bz-btn--primary" @click="emit('open-view', l.code === 'approvals_waiting' ? 'approvals' : 'intake')">{{ l.code === "approvals_waiting" ? ui("Décider dans la boîte de réception") : ui("Revoir dans les documents entrants") }}</button>
            </div>
          </div>
        </article>
      </section>
    </div>

    <section v-if="standing.rules.length || alone.length || standing.corrections.length" class="brief-section" data-tour="overview-standing">
      <h4><span class="material-symbols-outlined" aria-hidden="true">gavel</span>{{ ui("Vos consignes et ce que l’équipe a retenu") }}</h4>
      <ul class="brief-instructions">
        <li v-for="r in standing.rules" :key="r.id">
          <span>{{ ruleSentence(ui, r, money) }} <small v-if="r.params.act" class="brief-chip">{{ ui("prépare l’action") }}</small></span>
          <button class="brief-link" :disabled="busy" :aria-expanded="armed === 'rule:' + r.id" @click="arm('rule:' + r.id)">{{ ui("Retirer") }}</button>
          <SecondStep v-if="armed === 'rule:' + r.id" :busy="busy" :label="ui('Retirer cette consigne')" :note="ui('Ce qu’elle a préparé et que vous n’avez pas décidé est retiré avec elle.')" @confirm="removeRule(r)" @cancel="armed = ''" />
        </li>
        <li v-for="k in alone" :key="k.kind">
          <span>{{ ui("Se fait sans vous demander :") }} {{ actionKind(ui, k.kind) }}</span>
          <button class="brief-link" :disabled="busy" @click="revoke(k)">{{ ui("Reprendre la main") }}</button>
        </li>
        <li v-for="c in standing.corrections" :key="c.domain + c.field + c.heard">
          <span>{{ ui("« {heard} » se lit « {meant} »", c) }}</span>
          <button class="brief-link" :disabled="busy" :aria-expanded="armed === 'forget:' + c.field + c.heard" @click="arm('forget:' + c.field + c.heard)">{{ ui("Oublier") }}</button>
          <SecondStep v-if="armed === 'forget:' + c.field + c.heard" :busy="busy" :label="ui('Oublier cette correction')" :note="ui('L’équipe lira de nouveau ces mots tels qu’ils sont écrits.')" @confirm="forget(c)" @cancel="armed = ''" />
        </li>
      </ul>
    </section>
  </section>
</template>
