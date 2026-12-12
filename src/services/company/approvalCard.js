/**
 * The approval card of any action that waits for the owner, whatever its source: a veto class, an action that
 * always waits, an operational action, a connector action of a skill manifest, or a rendering purchase. One
 * presentation for all, built by code from the action and its row in the fact table (shared/actionFacts.js), which
 * says what its executor really does, so the effect, what leaves and the undo line can never disagree:
 *   - `title`, the action named in the owner's language, and `effect`, one sentence on what it does;
 *   - `args`, its exact arguments (recipient, subject, body, amount with currency, provider, files);
 *   - `undo`, whether it can be undone ("yes", "no", or null for a read), and `leaves`, where what is shown goes
 *     when it leaves this device (null when nothing leaves);
 *   - `once`, true when it is allowed once each time (pay, transfer, delete, publish, send, anything that leaves
 *     the device or cannot be undone), and `forTask`, true when "Allow for this task" may be offered;
 *   - `missing`, what it lacks of what its row requires (an amount with its currency for anything that spends, a
 *     recipient, a text, the record it acts on): while one is missing, it cannot be allowed.
 */
import { amountCurrency, approvalSummary } from "./approvalPresentation.js";
import { amountValue, argumentLabel, argumentValue } from "./approvalArguments.js";
import { disagreeingAmounts } from "../../shared/actionAmounts.js";
import { sentAmount, amountsBeside, unitsText } from "../../shared/sentAmounts.js";
import { actOfAction, EXTERNAL_ACTIONS } from "./governance.solo.js";
import { OPERATIONAL_ACTIONS } from "./operationalActions.js";
import { SKILL_MANIFESTS } from "./skillManifests.js";
import { operationText } from "../../i18n/operations.js";
import { taskGrantClass } from "../../shared/taskGrants.js";
import { factsOf, fieldOf, jsonOf, missingFacts, recipientOf } from "../../shared/actionFacts.js";
import { mayUseProviders } from "../../shared/teamPrivacy.js";
import { dayProblem, slotProblem, dateDay, zoneOf, validZone, slotWords, DAY_MS } from "../../shared/proposalDay.js";

// A service is named as it names itself, in every language.
const SERVICES = {
  brave_search: "Brave Search", qonto: "Qonto", stripe: "Stripe", twilio: "Twilio", sendgrid: "SendGrid", quickbooks: "QuickBooks",
  sage_accounting: "Sage", google_calendar: "Google Calendar", hubspot: "HubSpot", shopify: "Shopify", printful: "Printful", printify: "Printify",
  optimoroute: "OptimoRoute", docusign: "DocuSign", google_business: "Google Business Profile", clio: "Clio", meta_ads: "Meta Ads",
  google_ads: "Google Ads", convertkit: "ConvertKit", teachable: "Teachable", calendly: "Calendly", slack: "Slack", linear: "Linear", notion: "Notion",
};
const OPERATIONAL_SERVICES = { "billing.chorusAction": "Chorus Pro" };
// Records the law or a customer holds the team to once written: an issued invoice, a customer's acceptance.
const FINAL = new Set(["billing.transitionInvoice", "billing.chorusAction", "billing.reconcileChorusAction", "gmao.recordServiceAcceptance", "field.completeJob", "invoice.send"]);
// Keys that only route the action. An amount is never left off: the one the summary shows is skipped as that same
// argument, and any other shows under its own label (two that disagree keep the card from being allowed).
// `currencyFrom` marks a currency the gate took from the team's ledger: the summary says so beside the currency.
const ROUTING = new Set(["type", "revision", "companyId", "teamId", "issueId", "stepId", "role", "requestedBy", "id", "pipeline", "input", "params", "targetTeamId", "workOrderId", "currencyFrom"]);

const manifestOf = (type) => Object.values(SKILL_MANIFESTS).find((m) => (m.actions || []).some((a) => a.type === type)) || null;
const words = (type) => String(type || "").split(".").pop().split(/(?=[A-Z])|[_\-\s]+/).map((w) => w.toLowerCase()).filter(Boolean);
const text = (value) => (value == null ? "" : typeof value === "object" ? jsonOf(value) : String(value));

/** Where the action acts: "here" (this device), a service's name, or "outside" (an act outside the device with no named service). */
export function actionReach(action = {}) {
  const operational = Object.hasOwn(OPERATIONAL_ACTIONS, action.type) ? OPERATIONAL_ACTIONS[action.type] : null;
  if (operational) return (Object.hasOwn(OPERATIONAL_SERVICES, action.type) && OPERATIONAL_SERVICES[action.type]) || (operational.external ? "outside" : "here");
  const manifest = manifestOf(action.type);
  if (manifest?.requiredConnectors?.length) return SERVICES[manifest.requiredConnectors[0]] || manifest.requiredConnectors[0];
  if (EXTERNAL_ACTIONS.has(action.type)) return "outside";
  return "here";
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
  const row = factsOf(action.type);
  return taskGrantClass(action) !== null && row.leaves === false && row.undo !== "no" && !onceAct(action) && !actOfAction(action) && actionReach(action) === "here" && !FINAL.has(action.type);
}

// The record an id names, by the name the team's own records give it: the card says "Froid Service", not "sup-1".
// Read from the records the card is given, by that id, never from what the action itself says the name is: an
// action that renames a record shows the record as it is on file, and the new name on its own row.
const RECORD_LISTS = ["suppliers", "clients", "sites", "assets", "serviceContracts", "plans", "workOrders"];
function recordName(id, gmao, onFile) {
  if (!id) return "";
  // What main read for this action (actionConsequences.js onFileOf): a purchasing record is not in the snapshot.
  const filed = Array.isArray(onFile) ? onFile.find((r) => r && text(r.id) === id) : null;
  if (filed && text(filed.name)) return text(filed.name);
  for (const list of RECORD_LISTS) {
    const found = Array.isArray(gmao?.[list]) ? gmao[list].find((r) => r && text(r.id) === id) : null;
    if (found) return text(found.name || found.title || found.assetCode || found.workOrderNumber || "");
  }
  return "";
}

function argsOf(action, locale, teams, gmao, onFile) {
  const summary = approvalSummary(action, gmao, locale, teams);
  const args = summary.fields.map((f) => ({ label: f.label, value: f.value }));
  // Every other argument under its label, its value in words (approvalArguments.js): nothing the action carries is
  // left off. An argument is left out only when the summary already shows that same argument, under its own key
  // and with that value; never because another argument reads the same (a fee equal to the amount, a copy to the
  // same address). A key with no label shows as the key itself.
  const said = new Set((summary.read || []).map(([key, value]) => `${key}\u0000${text(value)}`));
  const seen = new Set();
  const currency = amountCurrency(action, teams);
  const own = Object.entries(action).filter(([k]) => !ROUTING.has(k) && !(k === "currency" && (action.amountCents != null || action.amount != null)));
  const inner = [...Object.entries(action.input && typeof action.input === "object" ? action.input : {}), ...Object.entries(action.params && typeof action.params === "object" ? action.params : {})];
  const extra = [...own.map(([key, value]) => [key, value, false]), ...inner.map(([key, value]) => [key, value, true])];
  // Review 63, D3. An action that names its record at the top (`recordId`) and again in what it saves (`input.id`)
  // names one record: it is one row, not two rows reading "Record" with the same id.
  const record = action.recordId != null && typeof action.recordId !== "object" ? text(action.recordId) : "";
  for (const [key, value, nested] of extra) {
    if (value == null || value === "") continue;
    if (nested && key === "id" && record && typeof value !== "object" && text(value) === record) continue;
    const shown = ((key === "recordId" || key === "id") && typeof value !== "object" && recordName(text(value), gmao, onFile)) || argumentValue(key, value, { locale, currency, teams });
    // The same key with the same value, at the top and in the input, is one argument; two keys are two.
    if (said.has(`${key}\u0000${text(value)}`) || seen.has(`${key}\u0000${text(value)}`)) continue;
    seen.add(`${key}\u0000${text(value)}`);
    const label = argumentLabel(key, locale);
    args.push(label ? { label, value: shown } : { label: key, value: shown, key: true });
  }
  return { title: summary.title, args };
}

// The sentence of each effect, from the action's row (shared/actionFacts.js); {service}, {recipient} and {team} are
// filled from the action.
function effectOf(type, row, { service, recipient, team, providers, price }, locale) {
  const t = (source, params) => operationText(source, locale, params);
  switch (row.effect) {
    case "read": return t("Reads this team’s records on this device. Nothing is changed and nothing leaves it.");
    case "look": return service ? t("Reads from {service}. Nothing is changed there; the request leaves this device.", { service })
      : t("Reads outside this device. Nothing is changed there; the request leaves this device.");
    case "search": return service ? t("Sends the search terms shown below to {service}. Nothing is changed there; only the terms leave this device.", { service })
      : t("Sends the search terms shown below outside this device. Nothing is changed there; only the terms leave it.");
    case "save": return t("Saved in this team’s records on this device, where it can be changed afterwards. Nothing leaves it.");
    case "final": return t("Saved in this team’s records on this device as a final record: it cannot be undone. Nothing leaves it.");
    case "draft": return t("Saved as a draft in this team’s records on this device. Nothing is sent and nothing leaves it.");
    case "local": return providers ? t("Made by this team and saved as a draft in its records. Its request may go to the provider selected in Network.")
      : t("Made on this device and saved as a draft in this team’s records. Nothing leaves it.");
    case "team": return team ? t("Goes to {team} on this device, which reads it. It cannot be taken back; nothing leaves this device.", { team })
      : t("Goes to another team on this device, which reads it. It cannot be taken back; nothing leaves this device.");
    case "teamWrite": return t("Writes what is shown below on another team’s record on this device. It cannot be taken back; nothing leaves this device.");
    case "send": return recipient ? t("Sends what is shown below to {recipient}. A message sent cannot be taken back.", { recipient })
      : service ? t("Sends what is shown below through {service}. A message sent cannot be taken back.", { service })
        : t("Sends what is shown below outside this device. A message sent cannot be taken back.");
    case "call": return t("Phones {recipient} and reads the script shown below. A call cannot be taken back.", { recipient: recipient || "?" });
    case "broadcast": return t("Sends what is shown below to every recipient listed, through {service}. Messages sent cannot be taken back.", { service: service || "?" });
    case "publish": return service ? t("Publishes what is shown below on {service}. Others may copy it before it is withdrawn.", { service })
      : t("Makes what is shown below public outside this device. Others may copy it before it is withdrawn.");
    case "submit": return t("Submits what is shown below to {service}. A submission cannot be taken back.", { service: service || "?" });
    case "subscribe": return t("Starts a recurring charge set by price {price}, repeated each period until cancelled.", { price: price || "?" });
    case "pay": return type === "smartAgent.withdrawEarnings" ? t("Withdraws the agent’s whole balance in this currency from the job market to its wallet. A withdrawal cannot be taken back.")
      : t("Moves money as shown below. A payment cannot be taken back once made.");
    case "spend": return t("Commits spending at {service} as shown below. Money committed cannot be taken back from here.", { service: service || "?" });
    case "change": return service ? t("Changes {service}: what is shown below leaves this device, and the change cannot be taken back from here.", { service })
      : t("Acts outside this device: what is shown below leaves it, and the act cannot be taken back from here.");
    case "cancel": return t("Cancels what is shown below in {service}. It cannot be restored from here.", { service: service || "?" });
    case "notify": return t(({
      "gcal.createEvent": "Creates the event shown below in {service}, which emails an invitation to each attendee at once. Emails sent cannot be taken back.",
      "gcal.reschedule": "Moves the event shown below in {service}, which emails the new time to each of its attendees at once. Emails sent cannot be taken back.",
      "gcal.cancelEvent": "Cancels the event shown below in {service}, which emails the cancellation to each of its attendees at once. Emails sent cannot be taken back.",
    })[type] || "Marks the order shown below as fulfilled in {service}, which emails the shipment to the order’s customer at once. An email sent cannot be taken back.", { service: service || "?" });
    case "portal": return t("Acts on the portal page open on this device: what is shown below is sent to the site, and the act cannot be taken back from here.");
    case "portalRead": return t("Reads the portal page open on this device. Nothing is changed and nothing is sent.");
    case "portalClose": return t("Closes the portal page open on this device. Nothing is sent.");
    case "job": return t("Acts on the job shown below in the agent job market. It is recorded on the network and cannot be taken back.");
    default: return t("BonzAI has no way to carry this out: allowing it records your decision and does nothing else.");
  }
}

// The act an effect performs, for the "allowed once each time" note.
const ACTS = { pay: "pay", subscribe: "pay", spend: "pay", send: "send", call: "send", broadcast: "send", submit: "send", notify: "send", publish: "publish", cancel: "delete" };

/**
 * The card of a waiting action, from its row in the fact table (shared/actionFacts.js): the effect sentence, what
 * leaves and whether it can be undone all come from that one row, and so do the fields it cannot be allowed
 * without. `teams` and `gmao` resolve names and work orders; `team` is the id of the team that asks; `locale` is the
 * owner's language; `inTask` is false for an action that belongs to no task, which can only be allowed once.
 */
export function approvalCard(action = {}, { locale = "en", teams = [], gmao = {}, inTask = true, team = null, consequences = null, onFile = null } = {}) {
  const row = factsOf(action.type);
  // What main read on the records the action touches (actionConsequences.js): a write on another team's dossier, or
  // a status message a contract's standing approval sends at once. Either is asked every time.
  const writesTo = consequences?.writesTo, emails = consequences?.emails;
  // The disputed facts of the record an agent's save writes (review 32): saving it settles none of them.
  const disputes = Array.isArray(consequences?.disputes) ? consequences.disputes : [];
  // A contract profile that bills as another SIREN (review 34): the register this team reads changes with it.
  const register = consequences?.register && typeof consequences.register === "object" ? consequences.register : null;
  const reach = actionReach(action);
  const service = row.service || (reach !== "here" && reach !== "outside" ? reach : "");
  const recipient = recipientOf(action);
  const target = fieldOf(action, "targetTeamId") || fieldOf(action, "input.targetTeamId");
  const teamName = target ? (teams.find((item) => item.id === target)?.name || "") : "";
  const own = teams.find((item) => item.id === (team || action.companyId));
  // A team that keeps its work on this device makes it here; any other, or one not known here, may use a provider.
  const providers = row.leaves === "providers" ? !own || mayUseProviders({ templateId: own.templateId || own.template?.id || own.charter?.template?.id, charter: own.charter || own }) : false;
  const leaves = row.leaves === "providers" ? providers : row.leaves;
  // A row that names what its executor sends shows only that: nothing else the action carries reaches the provider.
  const shown = row.only ? { type: action.type, ...Object.fromEntries(row.only.map((key) => [key, fieldOf(action, key)]).filter(([, v]) => v != null)) } : action;
  const { title, args } = argsOf(shown, locale, teams, gmao, onFile);
  const forTask = allowsForTask(action) && inTask && !writesTo && !emails && !disputes.length && !register;
  const t = (source, params) => operationText(source, locale, params);
  return {
    type: action.type,
    title,
    effect: writesTo ? t("Saved in this team’s records, and its stage and amount are written on {team}’s dossier on this device. That cannot be taken back; nothing leaves this device.", { team: writesTo.name || "?" })
      : emails ? t("Moves the work order to “{status}”, and the contract’s standing approval sends {client} this status at once. A message sent cannot be taken back.", { client: emails.client || "?", status: argumentValue("status", emails.status, { locale }) || "?" })
        : effectOf(action.type, row, { service, recipient, team: teamName, providers, price: fieldOf(action, "priceId") }, locale),
    args,
    // A draft made through a provider stays changeable here, but the request that left cannot be called back.
    undo: writesTo || emails || (leaves && row.undo === "yes") ? "no" : row.undo,
    leaves: emails ? { to: emails.client || "" } : leaves ? { to: recipient || (row.audience ? t(row.audience) : "") || teamName || service || (providers ? t("the provider selected in Network") : "") } : null,
    act: emails ? "send" : ACTS[row.effect] || null,
    money: row.money,
    disputes,
    register,
    once: !forTask,
    forTask,
    // An amount counts in the currency its reader reads, the one its body carries: a ledger outflow that named none
    // was given its team's by the gate, in the action itself (review 30). Nothing else is assumed here.
    missing: missingFacts(action),
    // The amounts that disagree, each as the owner reads it: the figure the executor sends first, then every other
    // amount the action carries that says something else (review 28). While they disagree it cannot be allowed
    // (`missing` holds "amounts"), here and in main.
    amounts: disagreeing(action, teams, locale),
  };
}

// The figure sent and each amount beside it that says something else, as the owner reads them; for an action whose
// executor sends no amount, its arguments that say the same amount with different figures.
function disagreeing(action, teams, locale) {
  const sent = sentAmount(action.type, action);
  if (!sent) {
    const currency = amountCurrency(action, teams);
    return disagreeingAmounts(action).map(([key, value]) => amountValue(key === "amountCents" ? key : "amount", value, { locale, currency }));
  }
  const beside = amountsBeside(action.type, action, sent);
  if (!beside.length) return [];
  // Each in the currency the reader read with the figure sent: the one the body carries.
  const currency = sent.decimals == null ? "" : sent.currency;
  return [amountValue("amount", unitsText(sent), { locale, currency }),
    ...beside.map((b) => amountValue("amount", b.units ?? b.value, { locale, currency }))];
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

// ── What a team's standing instructions prepared, decided in the briefs ─────────────────────────────────────────
// Each is decided on the same card as any waiting action: the effect in one sentence, its figures, what leaves,
// whether it can be undone, Allow once, or Deny with a reason main keeps. `state` is what the owner set on the page.
// A day as the owner reads it: a date picked, "YYYY-MM-DD", is that date; a kept day is read in the zone main sent with
// it (review 32), never the device's.
const dayOf = (day, locale, zone) => {
  const words = { weekday: "long", day: "numeric", month: "long", year: "numeric" };
  if (typeof day === "string") return Number.isFinite(dateDay(day)) ? new Date(dateDay(day) * DAY_MS + DAY_MS / 2).toLocaleDateString(locale, { ...words, timeZone: "UTC" }) : "";
  return Number.isFinite(day) ? new Date(day).toLocaleDateString(locale, { ...words, timeZone: zoneOf(zone) }) : "";
};
const proposal = (fields) => ({ forTask: false, once: true, act: null, leaves: null, undo: null, missing: [], ...fields, args: fields.args.filter((arg) => arg.value) });

/**
 * A sales proposal: a text filed in the case (never sent from here), or the case's next follow-up day. `nextAt` is
 * the day chosen on the page (null when the field was cleared); `read` that a text stating what the records do not
 * carry was read or rewritten by the owner.
 */
export function salesProposalCard(r = {}, { locale = "en", nextAt, read = false, now = Date.now() } = {}) {
  const t = (source, params) => operationText(source, locale, params);
  const label = text(r.label);
  if (r.draft != null)
    return proposal({
      type: `team.${r.kind}`, title: label,
      effect: t("Files this text in the case of {case}. Nothing is sent: you send it yourself.", { case: label || "?" }),
      args: [{ label: t("Customer case"), value: label }, { label: argumentLabel("subject", locale), value: text(r.subject) }],
      undo: "no", missing: r.grounded || read ? [] : ["read"],
    });
  const day = nextAt === undefined ? r.nextAt : nextAt;
  return proposal({
    type: `team.${r.kind}`, title: label,
    effect: t("Sets the next follow-up of {case} to {date}.", { case: label || "?", date: dayOf(day, locale, r.timeZone) || "?" }),
    args: [{ label: t("Customer case"), value: label }, { label: t("Next follow-up"), value: dayOf(day, locale, r.timeZone) }],
    // A day main would refuse keeps Allow off: the same rule (review 25), in the zone main sent with it (review 30).
    undo: "yes", missing: [dayProblem(day, now, r.timeZone)].filter(Boolean),
  });
}

/**
 * A maintenance proposal: a message for the client put in the outbox, or a slot booked in the planning. `r.mails`
 * (main, gmaoActions.mailsAtOnce) names the client when the contract's standing approval sends that message at once.
 */
export function maintenanceProposalCard(r = {}, { locale = "en", scheduledAt, read = false, now = Date.now() } = {}) {
  const t = (source, params) => operationText(source, locale, params);
  const order = { label: t("Work order"), value: text(r.label) };
  if (r.draft != null) {
    const client = r.mails?.client || "", ack = r.kind === "acknowledge";
    const effect = client
      ? t(ack ? "Marks the request as taken into account and puts this message in the outbox. {client}’s contract sends it at once, unless the text approved states something the records do not carry. A message sent cannot be taken back."
        : "Puts this message in the outbox. {client}’s contract sends it at once, unless the text approved states something the records do not carry. A message sent cannot be taken back.", { client })
      : t(ack ? "Marks the request as taken into account and puts this message in the outbox. Nothing is sent: it waits there for you."
        : "Puts this message in the outbox. Nothing is sent: it waits there for you.");
    return proposal({
      type: `maintenance.${r.kind}`, title: text(r.label), effect,
      args: [order, { label: argumentLabel("recipient", locale), value: text(r.recipient) }, { label: argumentLabel("subject", locale), value: text(r.subject) }],
      undo: "no", leaves: client ? { to: client } : null, act: client ? "send" : null, missing: r.grounded || read ? [] : ["read"],
    });
  }
  const when = scheduledAt === undefined ? r.scheduledAt : scheduledAt;
  // The slot as the contract's clock reads it, named with its zone when the owner's device reads another (review 34).
  const shown = !Number.isFinite(when) ? "" : validZone(r.timeZone) && Math.abs(when) < 8.64e15 ? slotWords(when, locale, r.timeZone) : argumentValue("scheduledAt", when, { locale });
  return proposal({
    type: `maintenance.${r.kind}`, title: text(r.label),
    effect: t("Books this work order for {date} in the planning. Nothing is sent.", { date: shown || "?" }),
    args: [order, { label: t("Proposed slot"), value: shown }],
    // Still to come by the clock and within a year, in the zone main judges it in (review 30): the same rule as main's.
    undo: "yes", missing: [slotProblem(when, now, r.timeZone)].filter(Boolean),
  });
}

/** A client's monthly report, published on that client's page behind its link. Nothing is emailed. */
export function clientReportCard(r = {}, { locale = "en" } = {}) {
  const t = (source, params) => operationText(source, locale, params);
  const client = text(r.client);
  return proposal({
    type: "maintenance.clientReport", title: text(r.label),
    effect: t("Publishes this monthly report on {client}’s page, where anyone holding that client’s link can read it. Nothing is emailed; you can take it off the page later.", { client: client || "?" }),
    args: [{ label: t("Client"), value: client }, { label: t("Period"), value: text(r.period?.key) }],
    leaves: { to: client }, act: "publish",
  });
}

/**
 * A finding a technician filed that calls for a quote (review 28, item 4), decided on its card like any proposal.
 * Allow prepares the quote on that work order, a draft priced with the client's rules that nothing sends; when the
 * team that sells already has this work order's customer case open, Allow adds the finding to that case, which keeps
 * its price. Deny sets the finding aside with the owner's reason, which the brief's history shows; a newer finding on
 * the work order asks again.
 */
export function quoteFindingCard(r = {}, { locale = "en" } = {}) {
  const t = (source, params) => operationText(source, locale, params);
  const order = text(r.label), open = r.sales?.state === "open";
  return proposal({
    type: "maintenance.quoteFinding", title: order,
    effect: open
      ? t("Adds this finding to the customer case {team} has open for {order}, which keeps its price. Nothing is sent to the client.", { team: text(r.sales?.team) || "?", order: order || "?" })
      : t("Prepares a draft quote on {order}, priced with this client’s rules. Nothing is sent: the quote stays a draft until you send it.", { order: order || "?" }),
    args: [{ label: t("Work order"), value: order }, { label: t("Findings"), value: (r.findings || []).map((f) => text(f.label)).filter(Boolean).join(", ") }],
    undo: "yes",
  });
}

/**
 * A standing approval of one client's monthly reports (review 28, item 5): Allow lets the next ones be published on
 * that client's page without asking, which the owner stops at any time from that client's report in the brief; its
 * scope is said in words. Deny keeps asking, with the owner's reason in the trail.
 */
export function standingReportCard(r = {}, { locale = "en" } = {}) {
  const t = (source, params) => operationText(source, locale, params);
  const client = text(r.client);
  return proposal({
    type: "maintenance.clientReportStanding", title: client,
    effect: t("Publishes each next monthly report of {client} on their page without asking you first. Nothing is emailed.", { client: client || "?" }),
    args: [{ label: t("Client"), value: client }, { label: t("Scope"), value: t("The monthly reports of {client} only: other clients’ reports, and everything else, still wait for you.", { client: client || "?" }) }],
    // A standing approval (review 30): allowed for this client, not once, and stopped from the client's report. Its
    // card says nothing of a one-time decision or of what cannot be undone.
    leaves: { to: client }, act: "publish", undo: null, once: false, standing: true,
  });
}

/**
 * The week the planning proposes, as the owner left it on the page (review 25): `count` work orders it books from
 * `day`. Allow books them; Deny refuses the week, with the owner's reason, and it is not proposed again.
 */
export function weekCard({ day = "", count = 0 } = {}, { locale = "en" } = {}) {
  const t = (source, params) => operationText(source, locale, params);
  return proposal({
    type: "maintenance.week", title: t("Week"),
    effect: t("Books {count} [[count|one=work order|other=work orders]] in the planning for the week of {day}, as shown above. Nothing is sent to clients; you can take the week back afterwards.", { count, day: day || "?" }),
    args: [{ label: t("Week"), value: text(day) }, { label: t("Work orders"), value: count ? String(count) : "" }],
    undo: "yes", missing: count ? [] : ["week"],
  });
}

/**
 * Proposals read from documents, decided as one group (review 25): Allow records them all, Deny dismisses them all
 * with one reason, kept with each. The view lists every one of them under the card.
 */
export function proposalGroupCard({ count = 0, kind = "", sources = [] } = {}, { locale = "en", checked = true } = {}) {
  const t = (source, params) => operationText(source, locale, params);
  return proposal({
    type: "intake.group", title: text(kind),
    effect: t("Records the {count} [[count|one=proposal|other=proposals]] read from your documents, listed below, in this team’s records. Nothing leaves this device.", { count }),
    args: [{ label: t("Document type"), value: text(kind) }, { label: t("Documents"), value: sources.map(text).join(", ") }],
    // Recorded only once the owner says the list was read.
    undo: "yes", missing: checked ? [] : ["checked"],
  });
}

/**
 * A client's agreement to a quote, given on the client's page (review 25): Allow marks the quote accepted with that
 * agreement as its evidence; Deny does not retain it, with the owner's reason. A quote changed since cannot be accepted.
 */
export function quoteAgreementCard(r = {}, { locale = "en", amount = "", given = "" } = {}) {
  const t = (source, params) => operationText(source, locale, params);
  return proposal({
    type: "maintenance.quoteAgreement", title: text(r.label),
    effect: t("Marks this quote as accepted, with the agreement {name} gave on the client’s page as its evidence. It is not a purchase order, and nothing is sent.", { name: text(r.signer) || "?" }),
    args: [{ label: t("Quote"), value: text(r.label) }, { label: t("Agreement given by (name typed by the client)"), value: text(r.signer) },
      { label: t("Amount incl. tax"), value: text(amount) }, { label: t("Given on"), value: text(given) }],
    missing: r.changed ? ["changed"] : [],
  });
}

/**
 * A request a client typed on its page (review 25): Allow creates a corrective work order on the site chosen; Deny
 * rejects the request, with the owner's reason.
 */
export function clientRequestCard(r = {}, { locale = "en", site = "" } = {}) {
  const t = (source, params) => operationText(source, locale, params), client = text(r.clientName);
  // A client with no site: the request cannot become a work order yet. The sentence said "on ?" above a card that
  // could not be allowed. It now says what is missing and who it is missing for (review 63, D4).
  const effect = site ? t("Creates a corrective work order on {site} from the request this client typed on its page. Nothing is sent from here.", { site: text(site) })
    : client ? t("{client} has no site yet. Add a site for this client first: this request can then become a corrective work order. Nothing is sent from here.", { client })
    : t("This client has no site yet. Add a site for this client first: this request can then become a corrective work order. Nothing is sent from here.");
  return proposal({
    type: "maintenance.clientRequest", title: text(r.label),
    effect,
    args: [{ label: t("Request"), value: text(r.label) }, { label: t("Site"), value: text(site) }],
    // No site: Allow stays off, and the sentence above has said why, so the card does not say it a second time
    // above its buttons (review 74-D2). The screen offers the next step: add a site for this client.
    missing: site ? [] : ["site"], stated: site ? [] : ["site"],
  });
}
