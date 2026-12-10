/**
 * The approval card of any action that waits for the owner, whatever its source: a veto class, an action that
 * always waits, an operational action, a connector action of a skill manifest, or a rendering purchase. One
 * presentation for all, built by code from the action itself:
 *   - `title`, the action named in the owner's language, and `effect`, one sentence on what it does;
 *   - `args`, its exact arguments (recipient, subject, body, amount with currency, provider, files);
 *   - `undo`, whether it can be undone ("yes", "no", or null for a read), and `leaves`, where what is shown goes
 *     when it leaves this device (null when nothing leaves);
 *   - `once`, true when it is allowed once each time (pay, transfer, delete, publish, send, anything that leaves
 *     the device or cannot be undone), and `forTask`, true when "Allow for this task" may be offered;
 *   - `missing`, the figures it lacks: while one is missing, it cannot be allowed.
 */
import { approvalSummary } from "./approvalPresentation.js";
import { actOfAction, EXTERNAL_ACTIONS } from "./governance.solo.js";
import { OPERATIONAL_ACTIONS } from "./operationalActions.js";
import { SKILL_MANIFESTS } from "./skillManifests.js";
import { operationText } from "../../i18n/operations.js";
import { taskGrantClass } from "../../shared/taskGrants.js";

// A service is named as it names itself, in every language.
const SERVICES = {
  brave_search: "Brave Search", qonto: "Qonto", stripe: "Stripe", twilio: "Twilio", sendgrid: "SendGrid", quickbooks: "QuickBooks",
  sage_accounting: "Sage", google_calendar: "Google Calendar", hubspot: "HubSpot", shopify: "Shopify", printful: "Printful", printify: "Printify",
  optimoroute: "OptimoRoute", docusign: "DocuSign", google_business: "Google Business Profile", clio: "Clio", meta_ads: "Meta Ads",
  google_ads: "Google Ads", convertkit: "ConvertKit", teachable: "Teachable", calendly: "Calendly", slack: "Slack", linear: "Linear", notion: "Notion",
};
const OPERATIONAL_SERVICES = { "billing.chorusAction": "Chorus Pro" };
// The first word of an action's verb that only reads: nothing is changed.
const READS = new Set(["list", "read", "get", "fetch", "report", "check", "search", "find", "query", "lookup", "snapshot", "history", "preview", "inspect", "analyze", "summarize", "compare", "estimate", "monitor", "track", "detect", "review", "score", "forecast", "audit", "explain", "plan", "verify", "calculate", "match", "evaluate", "export", "asset", "sla", "overview", "status", "browse", "messages", "message", "document", "monographic", "approval"]);
// Records the law or a customer holds the team to once written: an issued invoice, a customer's acceptance.
const FINAL = new Set(["billing.transitionInvoice", "billing.chorusAction", "billing.reconcileChorusAction", "gmao.recordServiceAcceptance", "field.completeJob", "invoice.send"]);
// Keys that only route the action, and amounts the summary shows formatted with their currency.
const ROUTING = new Set(["type", "revision", "companyId", "teamId", "issueId", "stepId", "role", "requestedBy", "id", "pipeline", "input", "params", "targetTeamId", "workOrderId"]);
const FORMATTED = new Set(["amountCents", "amount"]);

const manifestOf = (type) => Object.values(SKILL_MANIFESTS).find((m) => (m.actions || []).some((a) => a.type === type)) || null;
const words = (type) => String(type || "").split(".").pop().split(/(?=[A-Z])|[_\-\s]+/).map((w) => w.toLowerCase()).filter(Boolean);
const text = (value) => (value == null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value));

/** Where the action acts: "here" (this device), a service's name, or "outside" (an act outside the device with no named service). */
export function actionReach(action = {}) {
  const operational = OPERATIONAL_ACTIONS[action.type];
  if (operational) return OPERATIONAL_SERVICES[action.type] || (operational.external ? "outside" : "here");
  const manifest = manifestOf(action.type);
  if (manifest?.requiredConnectors?.length) return SERVICES[manifest.requiredConnectors[0]] || manifest.requiredConnectors[0];
  if (EXTERNAL_ACTIONS.has(action.type)) return "outside";
  return "here";
}

/** Whether the action only reads. */
export function actionReads(action = {}) {
  const operational = OPERATIONAL_ACTIONS[action.type];
  if (operational) return !!operational.read;
  if (action.type === "produce" || String(action.type).startsWith("produce.")) return false;
  return READS.has(words(action.type)[0]);
}

// The verb an action starts with says its act: "records.sendMessage" sends, "purchasing.recordSupplierReply" records.
const ACT_VERBS = {
  pay: ["pay", "transfer", "refund", "reimburse", "charge", "withdraw", "wire", "settle", "payout", "remit", "buyback", "disburse"],
  send: ["send", "reply", "email", "mail", "dm", "sms", "text", "notify", "forward", "invite", "outreach", "deliver", "share"],
  publish: ["publish", "post", "tweet", "broadcast", "announce", "release", "unpublish", "respond"],
  delete: ["delete", "remove", "retire", "purge", "erase", "destroy", "wipe", "drop", "trash"],
};
// Actions whose verb says more than they do: a client message the team only prepares.
const PREPARES = new Set(["gmao.notifyClient"]);

/** The act an action performs that is allowed once each time: pay (transfers too), send, publish or delete; else null. */
export function onceAct(action = {}) {
  if (["paySupplier", "transfer", "executeBuyback"].includes(action.type) || /^spend\./.test(action.type || "")) return "pay";
  if (action.type === "scheduleBroadcast") return "publish";
  if (PREPARES.has(action.type)) return null;
  const verb = words(action.type)[0];
  for (const [act, verbs] of Object.entries(ACT_VERBS)) if (verbs.includes(verb)) return act;
  // A status that sends or pays ("sent", "paid") makes the act, whatever the verb.
  const status = actOfAction({ status: action.status });
  return status;
}

/**
 * Whether "Allow for this task" may be offered: only a kind of work named in the task-grant allowlist
 * (src/shared/taskGrants.js), with arguments that commit nothing. The main process enforces the same list.
 */
export function allowsForTask(action = {}) {
  return taskGrantClass(action) !== null && !onceAct(action) && !actOfAction(action) && actionReach(action) === "here" && !FINAL.has(action.type);
}

function argsOf(action, locale, teams, gmao) {
  const summary = approvalSummary(action, gmao, locale, teams);
  const args = summary.fields.map((f) => ({ label: f.label, value: f.value }));
  // Every other argument, exactly as the agent wrote it, under its own key: nothing the action carries is left off,
  // and nothing the summary already shows is said twice.
  const shown = new Set(args.map((a) => a.value));
  const own = Object.entries(action).filter(([k]) => !ROUTING.has(k) && !(FORMATTED.has(k) && (action.amountCents != null || action.amount != null)) && !(k === "currency" && (action.amountCents != null || action.amount != null)));
  const extra = [...own, ...Object.entries(action.input && typeof action.input === "object" ? action.input : {}), ...Object.entries(action.params && typeof action.params === "object" ? action.params : {})];
  for (const [key, value] of extra) {
    if (value == null || value === "" || shown.has(text(value))) continue;
    shown.add(text(value));
    args.push({ label: key, value: text(value), key: true });
  }
  return { title: summary.title, args };
}

function effectOf({ act, reach, reads, final, recipient, produce }, locale) {
  const service = reach !== "here" && reach !== "outside" ? reach : "";
  const t = (source, params) => operationText(source, locale, params);
  if (act === "pay") return t("Moves money as shown below. A payment cannot be taken back once made.");
  if (act === "send") return recipient ? t("Sends what is shown below to {recipient}. A message sent cannot be taken back.", { recipient })
    : service ? t("Sends what is shown below through {service}. A message sent cannot be taken back.", { service })
      : t("Sends what is shown below outside this device. A message sent cannot be taken back.");
  if (act === "publish") return service ? t("Publishes what is shown below on {service}. Others may copy it before it is withdrawn.", { service })
    : t("Makes what is shown below public outside this device. Others may copy it before it is withdrawn.");
  if (act === "delete") return service ? t("Deletes what is shown below in {service}. It cannot be restored.", { service }) : t("Deletes what is shown below. It cannot be restored.");
  if (reads) return reach === "here" ? t("Reads this team’s records on this device. Nothing is changed and nothing leaves it.")
    : service ? t("Reads from {service}. Nothing is changed there; the request leaves this device.", { service })
      : t("Reads outside this device. Nothing is changed there; the request leaves this device.");
  if (produce) return t("Made on this device with a local model. Nothing leaves it.");
  if (reach === "here") return final ? t("Saved in this team’s records on this device as a final record: it cannot be undone. Nothing leaves it.")
    : t("Saved in this team’s records on this device, where it can be changed afterwards. Nothing leaves it.");
  return service ? t("Changes {service}: what is shown below leaves this device, and the change cannot be taken back from here.", { service })
    : t("Acts outside this device: what is shown below leaves it, and the act cannot be taken back from here.");
}

/**
 * The card of a waiting action. `teams` and `gmao` resolve names and work orders; `locale` is the owner's language;
 * `inTask` is false for an action that belongs to no task, which can only be allowed once.
 */
export function approvalCard(action = {}, { locale = "en", teams = [], gmao = {}, inTask = true } = {}) {
  const act = onceAct(action), reach = actionReach(action), reads = actionReads(action), final = FINAL.has(action.type);
  const produce = action.type === "produce" || String(action.type).startsWith("produce.");
  const recipient = text(action.recipient || action.to || action.input?.to || action.params?.to || "");
  const { title, args } = argsOf(action, locale, teams, gmao);
  const missing = [];
  if (act === "pay" && action.amountCents == null && action.amount == null && action.input?.amountCents == null && action.params?.amount == null) missing.push("amount");
  // A message is sent to someone the card names, or as the saved message it opens.
  if (act === "send" && !recipient && !action.recordId && !action.targetTeamId && !action.conversationId && !action.outboxId && !action.input?.recipient && !action.params?.phone && !action.params?.email && !action.params?.channel) missing.push("recipient");
  // Anything that reaches a service or acts outside sends what is shown there: a read sends its request.
  const leavesDevice = reach !== "here";
  return {
    type: action.type,
    title,
    effect: effectOf({ act, reach, reads, final, recipient, produce }, locale),
    args,
    undo: reads ? null : act || final || reach !== "here" ? "no" : "yes",
    leaves: leavesDevice ? { to: recipient || (reach === "outside" ? "" : reach) } : null,
    act,
    once: !allowsForTask(action) || !inTask,
    forTask: allowsForTask(action) && inTask,
    missing,
  };
}

/**
 * The card of a rendering purchase, from the figures its proposal shows (`shownFigures`): the provider, the price
 * as posted, the shots, what leaves. Paying is allowed once; a figure missing keeps it from being allowed.
 */
export function purchaseCard(need, figures, locale = "en") {
  const t = (source, params) => operationText(source, locale, params);
  const args = [
    { label: t("Provider"), value: text(need?.provider?.name) },
    { label: t("Price as posted"), value: need?.price ? `${need.price.amount} ${need.price.symbol}` : "" },
    { label: t("Shots in this job"), value: text(need?.batch?.shots?.length) },
  ];
  return {
    type: "market.rendering",
    title: t("Buy the rendering of {count} [[count|one=shot|other=shots]]", { count: need?.batch?.shots?.length || 0 }),
    effect: t("Allows paying {provider} the price as posted for this job. Nothing is paid until you fund it, and a payment made cannot be taken back.", { provider: text(need?.provider?.name) }),
    args,
    undo: "no",
    leaves: { to: text(need?.provider?.name) },
    act: "pay",
    once: true,
    forTask: false,
    missing: figures ? [] : ["figures"],
  };
}
