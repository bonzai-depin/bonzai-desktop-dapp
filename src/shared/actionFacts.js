/**
 * What each action a team can request really does, written from its executor: the dispatcher's own cases, the
 * operational record engines, the local work order engine, the team exchanges and the connector executors. One row
 * per action type. The approval card takes its effect sentence, its "what leaves" line, its "can it be undone" line
 * and the fields it cannot be allowed without from the row, so those can never disagree with each other or with what
 * runs. test/action-facts.test.mjs walks every action type a team can request and holds each row to its executor.
 *
 * Effects, and the facts each one carries:
 *   read         reads this team's records on this device: nothing is changed, nothing leaves
 *   look         reads from a service: the request leaves this device, nothing is changed there
 *   search       sends search terms to a service: only the terms leave, nothing is changed
 *   save         saved in this team's records on this device, where it can be changed afterwards
 *   final        saved on this device as a final record (an order, a signature, a payment record): cannot be undone
 *   draft        saved as a draft on this device: nothing is sent
 *   local        made on this device (a model, a workflow) and saved as a draft; a team allowed to use providers
 *                may send its request to the provider set in Network
 *   team         a message or request to another team on this device: it cannot be taken back, nothing leaves
 *   teamWrite    written on another team's record on this device: it cannot be taken back, nothing leaves
 *   send         a message to a person or a workspace outside this device: it cannot be taken back
 *   call         a phone call to a person: it cannot be taken back
 *   broadcast    a message to a list of people: it cannot be taken back
 *   publish      made public on a service: others may copy it before it is withdrawn
 *   submit       submitted to a public portal (Chorus Pro): a submission cannot be taken back
 *   pay          moves money: it cannot be taken back once made
 *   spend        commits spending at a service (an order, a campaign, bids): it cannot be taken back from here
 *   change       changes records at a service: the change cannot be taken back from here
 *   cancel       cancels something at a service: it cannot be restored from here
 *   portal       acts on the portal page open on this device: what it types or uploads is sent to the site
 *   portalRead   reads the portal page open on this device: nothing is sent
 *   portalClose  closes the portal page open on this device: nothing is sent
 *   job          acts on a job of the agent job market: recorded on the network, it cannot be taken back
 *   none         BonzAI has no way to carry it out: allowing it records the decision and does nothing else
 *
 * A row may also say `ledger`: the outflow counts in the team's ledger currency when the action names none. The gate
 * writes that currency into the action before its card is shown or it runs (withLedgerCurrency), so the card shows it
 * and the executor sends it in its body; nothing assumes it later (review 30). `ownCurrency`: the provider refuses any
 * currency but the record's own (a shop's order), so none is filled in. Any other money row counts only in the currency
 * it names: an ad platform, a card charge or an agent's token has its own.
 */
import { disagreeingAmounts } from "./actionAmounts.js";
import { sentAmount, amountsBeside } from "./sentAmounts.js";

export const EFFECTS = Object.freeze({
  read: { leaves: false, undo: null, money: false },
  look: { leaves: true, undo: null, money: false },
  search: { leaves: true, undo: null, money: false },
  save: { leaves: false, undo: "yes", money: false },
  final: { leaves: false, undo: "no", money: false },
  draft: { leaves: false, undo: "yes", money: false },
  local: { leaves: "providers", undo: "yes", money: false },
  team: { leaves: false, undo: "no", money: false },
  teamWrite: { leaves: false, undo: "no", money: false },
  send: { leaves: true, undo: "no", money: false },
  call: { leaves: true, undo: "no", money: false },
  broadcast: { leaves: true, undo: "no", money: false },
  publish: { leaves: true, undo: "no", money: false },
  submit: { leaves: true, undo: "no", money: false },
  pay: { leaves: true, undo: "no", money: true },
  subscribe: { leaves: true, undo: "no", money: true },
  spend: { leaves: true, undo: "no", money: true },
  change: { leaves: true, undo: "no", money: false },
  // A change at a service that emails someone at once: the attendees of an event, the customer of an order.
  notify: { leaves: true, undo: "no", money: false },
  cancel: { leaves: true, undo: "no", money: false },
  portal: { leaves: true, undo: "no", money: false },
  portalRead: { leaves: false, undo: null, money: false },
  portalClose: { leaves: false, undo: null, money: false },
  job: { leaves: true, undo: "no", money: false },
  none: { leaves: false, undo: null, money: false },
});

// Field paths an action may carry a requirement under, wherever the agent put it: on the action, its params, its
// input, its payload, or a record's data.
const AMOUNT = ["amount", "amountCents", "total", "totalCents", "dailyBudget", "budget", "payload.amount", "payload.TotalAmt", "payload.unit_amount"];
const CURRENCY = ["currency", "payload.currency", "payload.CurrencyRef.value"];
const money = (...extra) => [...extra, ["amount", ...AMOUNT], ["currency", ...CURRENCY]];

// Each row: effect, `to` (where it goes: the fields naming the recipient), `needs` (requirements: a label for the
// card's missing line, then the fields any one of which meets it). Rows are grouped by executor.
const ROWS = {
  // The dispatcher's own cases (services/company/dispatcher.js).
  produce: { effect: "local" },
  runFineTune: { effect: "local" },
  runWorkflow: { effect: "local", needs: [["record", "workflowId"]] },
  publishFinancialReport: { effect: "draft", needs: [["text", "text"]] },
  publishProductReport: { effect: "draft", needs: [["text", "text"]] },
  publishComplianceReport: { effect: "draft", needs: [["text", "text"]] },
  publishExperimentReport: { effect: "draft", needs: [["text", "text"]] },
  "smartAgent.runWorker": { effect: "job", needs: [["record", "jobId", "requestId", "capability"]] },
  "smartAgent.acceptJob": { effect: "job", needs: [["job", "jobId"]] },
  "smartAgent.submitResult": { effect: "job", needs: [["job", "jobId"]] },
  // Withdraws the agent's whole withdrawable balance in the job's currency: the card shows that live balance.
  // The balance is set by code from the escrow (dispatcher withWithdrawalFigures, the jobs panel): only those fields.
  // The escrow pays the hired worker's wallet; code reads it with the balance (dispatcher.js withWithdrawalFigures).
  "smartAgent.withdrawEarnings": { effect: "pay", to: ["wallet"], needs: [["job", "jobId"], ["amount", "amount"], ["currency", "currency"], ["wallet", "wallet"]] },

  // Operational record engines (services/company/operationalActions.js), on this device unless said otherwise.
  "billing.chorusAction": { effect: "submit", service: "Chorus Pro", needs: [["record", "recordId"]] },
  "billing.importLegacyInvoice": { effect: "final", needs: [["record", "recordId"]] },
  "billing.reconcileChorusAction": { effect: "final", needs: [["record", "recordId"]] },
  "billing.recordPayment": { effect: "final", needs: [["record", "recordId"]] },
  "billing.saveContractProfile": { effect: "save" },
  "billing.saveCustomer": { effect: "save" },
  "billing.saveInvoice": { effect: "save" },
  "billing.saveSubcontractorDossier": { effect: "save" },
  "billing.transitionInvoice": { effect: "final", needs: [["record", "recordId"]] },
  "billing.transitionSubcontractorDossier": { effect: "final", needs: [["record", "recordId"]] },
  "browser.close": { effect: "portalClose" },
  "browser.fillForm": { effect: "portal" },
  "browser.interact": { effect: "portal" },
  "browser.navigate": { effect: "portal" },
  "browser.uploadDocument": { effect: "portal" },
  "browser.inspect": { effect: "portalRead" },
  "casework.resolveBlocker": { effect: "save" },
  "casework.resolveFluidFollowup": { effect: "save" },
  "casework.savePricingVersion": { effect: "final" },
  "casework.saveRecord": { effect: "save" },
  "casework.saveSiteAlias": { effect: "save" },
  "grants.advanceDossier": { effect: "final" },
  "grants.attachDocument": { effect: "save" },
  "grants.draftDocument": { effect: "draft" },
  "grants.importInstallations": { effect: "save" },
  "grants.linkDocument": { effect: "save" },
  "grants.prepareBatch": { effect: "save" },
  "grants.reconcilePayment": { effect: "final" },
  "grants.recordCorrection": { effect: "final" },
  "grants.saveDossier": { effect: "save" },
  "maintenance.applyRoute": { effect: "save" },
  "maintenance.approveProgramme": { effect: "final" },
  "maintenance.importPlans": { effect: "save" },
  "maintenance.prepareReportTask": { effect: "draft" },
  "maintenance.recordReportDelivery": { effect: "final" },
  "maintenance.saveRecord": { effect: "save" },
  "maintenance.signIntervention": { effect: "final", needs: [["record", "recordId"]] },
  "purchasing.addQuote": { effect: "save" },
  "purchasing.approveRequest": { effect: "final", needs: [["record", "recordId"]] },
  "purchasing.checkoutEquipment": { effect: "save", needs: [["record", "recordId"]] },
  "purchasing.completeReview": { effect: "final", needs: [["record", "recordId"]] },
  "purchasing.confirmHistoryMatch": { effect: "final", needs: [["record", "recordId"]] },
  "purchasing.confirmTechnical": { effect: "final", needs: [["record", "recordId"]] },
  "purchasing.importHistory": { effect: "save" },
  "purchasing.issueOrder": { effect: "final", needs: [["record", "recordId"]] },
  "purchasing.preparePayment": { effect: "draft", needs: [["record", "recordId"]] },
  "purchasing.recordPayment": { effect: "final", needs: [["record", "recordId"]] },
  "purchasing.recordReceipt": { effect: "final", needs: [["record", "recordId"]] },
  "purchasing.recordRfqDispatch": { effect: "final", needs: [["record", "recordId"]] },
  "purchasing.recordSupplierReply": { effect: "final", needs: [["record", "recordId"]] },
  "purchasing.reportDefect": { effect: "save", needs: [["record", "recordId"]] },
  "purchasing.resolveRfqDelivery": { effect: "save", needs: [["record", "recordId"]] },
  "purchasing.returnEquipment": { effect: "save", needs: [["record", "recordId"]] },
  "purchasing.reviewDpgf": { effect: "save" },
  "purchasing.runReview": { effect: "save" },
  "purchasing.saveEquipment": { effect: "save" },
  "purchasing.saveItem": { effect: "save" },
  "purchasing.saveLogistics": { effect: "save" },
  "purchasing.savePreference": { effect: "save" },
  "purchasing.saveRequest": { effect: "save" },
  "purchasing.saveRfq": { effect: "draft" },
  "purchasing.saveSettings": { effect: "save" },
  "purchasing.saveSupplier": { effect: "save" },
  "purchasing.saveSupplierInvoice": { effect: "save" },
  "purchasing.saveWarranty": { effect: "save" },
  "purchasing.selectQuote": { effect: "final", needs: [["record", "recordId"]] },
  "purchasing.sendRfq": { effect: "send", needs: [["record", "recordId"]] },
  "purchasing.stockMove": { effect: "save" },
  "records.checkDelivery": { effect: "look", needs: [["record", "recordId"]] },
  "records.prepareMessage": { effect: "draft" },
  "records.reconcileMessage": { effect: "final", needs: [["record", "recordId"]] },
  "records.runReminders": { effect: "save" },
  "records.saveCollection": { effect: "save" },
  "records.saveReminder": { effect: "save" },
  "records.sendMessage": { effect: "send", needs: [["record", "recordId"]] },
  "records.setPartDisposition": { effect: "save" },
  "records.shareEvidence": { effect: "team", to: ["targetTeamId", "input.targetTeamId", "input.teamId"] },
  "sales.acceptHandoff": { effect: "save" },
  "sales.handoff": { effect: "teamWrite" },
  "sales.runReview": { effect: "save" },
  "sales.saveRecord": { effect: "save" },
  "tenders.attachDocument": { effect: "save" },
  "tenders.dismissNotice": { effect: "save" },
  "tenders.draftDocument": { effect: "draft" },
  "tenders.prepareResponse": { effect: "save" },
  "tenders.requestReview": { effect: "save" },
  "tenders.saveNotice": { effect: "save" },
  "tenders.saveResponse": { effect: "save" },
  "tenders.searchNotices": { effect: "search", service: "BOAMP" },
  "tenders.startResponse": { effect: "save" },

  // The local work order engine (services/company/gmao.js) and the field and finance actions it runs here.
  "field.completeJob": { effect: "final", needs: [["record", "jobId", "workOrderId"]] },
  "field.followUp": { effect: "draft", needs: [["record", "jobId", "workOrderId"]] },
  "field.prepareWorkOrder": { effect: "save", needs: [["record", "jobId", "workOrderId"]] },
  "field.trackJob": { effect: "read" },
  "finance.listEvidence": { effect: "read" },
  "finance.readEvidence": { effect: "read" },
  "finance.reconcilePayouts": { effect: "read" },
  "gmao.acknowledgeHandoff": { effect: "save" },
  "gmao.addEvidence": { effect: "save" },
  "gmao.bootstrap": { effect: "save" },
  "gmao.createQuote": { effect: "draft" },
  "gmao.createWorkOrder": { effect: "save" },
  "gmao.evaluateSla": { effect: "read" },
  "gmao.exportWeeklyRegister": { effect: "read" },
  "gmao.generateDocument": { effect: "draft" },
  "gmao.generatePreventive": { effect: "save" },
  "gmao.getDossier": { effect: "read" },
  "gmao.notifyClient": { effect: "draft" },
  "gmao.recommendSchedule": { effect: "read" },
  "gmao.reconcileBilling": { effect: "save" },
  "gmao.recordAttachment": { effect: "save" },
  "gmao.recordServiceAcceptance": { effect: "final" },
  "gmao.registerCompliance": { effect: "save" },
  "gmao.runAutomation": { effect: "save" },
  "gmao.saveInvoice": { effect: "save" },
  "gmao.scheduleWorkOrder": { effect: "save" },
  "gmao.searchWorkOrders": { effect: "read" },
  "gmao.transitionWorkOrder": { effect: "save" },
  "gmao.updateProcurement": { effect: "save" },
  "gmao.updateQuote": { effect: "final" },
  "gmao.validateProcessStep": { effect: "final" },

  // Team exchanges: between teams on this device.
  "team.acceptDossier": { effect: "save" },
  "team.directory": { effect: "read" },
  "team.listDossiers": { effect: "read" },
  "team.readConversation": { effect: "read" },
  "team.readDossier": { effect: "read" },
  "team.readProcurement": { effect: "read" },
  "team.reply": { effect: "team", needs: [["record", "conversationId"], ["text", "body"]] },
  "team.reportOutcome": { effect: "teamWrite", needs: [["record", "conversationId"]] },
  "team.requestInvoice": { effect: "team", to: ["targetTeamId"], needs: [["record", "workOrderId"], ["recipient", "targetTeamId"]] },
  "team.requestQuote": { effect: "team", to: ["targetTeamId"], needs: [["record", "workOrderId"], ["recipient", "targetTeamId"]] },
  "team.requestWork": { effect: "team", to: ["targetTeamId"], needs: [["recipient", "targetTeamId"], ["text", "body"]] },
  "team.updateProcurement": { effect: "teamWrite", needs: [["record", "conversationId"]] },

  // Connectors (services/company/connectorExecutors.js and finance/actions.js): each request leaves this device.
  "email.send": { effect: "send", to: ["to"], needs: [["recipient", "to"], ["text", "html", "text", "body"]] },
  "email.sendTemplate": { effect: "send", to: ["to"], needs: [["recipient", "to"], ["text", "templateId"]] },
  // The calendar requests carry sendUpdates=all: Google emails every attendee at once.
  "gcal.cancelEvent": { effect: "notify", needs: [["record", "eventId"]], audience: "the event’s attendees" },
  "gcal.createEvent": { effect: "notify", to: ["attendees"], audience: "the event’s attendees" },
  "gcal.findSlots": { effect: "look" },
  "gcal.reschedule": { effect: "notify", needs: [["record", "eventId"]], audience: "the event’s attendees" },
  "hubspot.advanceDeal": { effect: "change" },
  "hubspot.createDeal": { effect: "change" },
  "hubspot.upsertContact": { effect: "change" },
  "notion.appendBlock": { effect: "change" },
  "notion.createPage": { effect: "change" },
  "notion.queryDB": { effect: "look" },
  "qbo.createInvoice": { effect: "change" },
  "qbo.payBill": { effect: "pay", service: "QuickBooks", ledger: true, needs: money() },
  "qbo.recordPayment": { effect: "change" },
  "qbo.reportAR": { effect: "look" },
  "qbo.sendInvoice": { effect: "send", needs: [["invoice", "invoiceId"]] },
  "qonto.createClient": { effect: "change" },
  "qonto.createInvoice": { effect: "change" },
  "qonto.finalizeInvoice": { effect: "change", needs: [["invoice", "id"]] },
  "qonto.sendInvoice": { effect: "send", to: ["payload.send_to", "send_to"], needs: [["invoice", "id"], ["recipient", "payload.send_to", "send_to"]] },
  "sage.createContact": { effect: "change" },
  "sage.createInvoice": { effect: "change" },
  "sage.recordPayment": { effect: "change" },
  "shopify.createProduct": { effect: "publish" },
  // The fulfilment carries notify_customer: true: Shopify emails the order's customer at once.
  "shopify.fulfillOrder": { effect: "notify", needs: [["record", "orderId"]], audience: "the order’s customer" },
  "shopify.listOrders": { effect: "look" },
  // Shopify refunds the transaction it is given, in the currency the executor sends: both are the action's own, never
  // the team's ledger currency filled in, so the card shows the figure the shop is asked for.
  "shopify.refundOrder": { effect: "pay", ledger: true, ownCurrency: true, needs: money(["record", "orderId"], ["transaction", "transactionId"]) },
  "shopify.updateProduct": { effect: "publish", needs: [["record", "productId"]] },
  "slack.dmUser": { effect: "send", to: ["userId"], needs: [["recipient", "userId"], ["text", "text"]] },
  "slack.postMessage": { effect: "send", to: ["channel"], needs: [["recipient", "channel"], ["text", "text"]] },
  "sourcing.searchSuppliers": { effect: "search" },
  "stripe.addInvoiceItem": { effect: "change" },
  "stripe.cancelSubscription": { effect: "cancel", needs: [["record", "subscriptionId"]] },
  "stripe.chargeOnFile": { effect: "pay", to: ["customerId"], needs: money(["customer", "customerId"]) },
  "stripe.createCheckout": { effect: "change" },
  "stripe.createCustomer": { effect: "change" },
  "stripe.createInvoice": { effect: "change" },
  // Stripe bills the price it holds under priceId, each period until cancelled: the executor sends the customer and
  // the price, nothing else, so a figure the agent wrote beside them is neither sent nor shown.
  "stripe.createSubscription": { effect: "subscribe", to: ["customerId"], needs: [["customer", "customerId"], ["price", "priceId"]], only: ["customerId", "priceId"] },
  "stripe.finalizeInvoice": { effect: "change", needs: [["invoice", "id"]] },
  "stripe.refund": { effect: "pay", ledger: true, needs: money(["charge", "chargeId"]) },
  "stripe.sendInvoice": { effect: "send", needs: [["invoice", "id"]] },
  "stripe.voidInvoice": { effect: "cancel", needs: [["invoice", "id"]] },
  "twilio.broadcastSMS": { effect: "broadcast", to: ["recipients"], needs: [["recipients", "recipients"], ["text", "body"]] },
  "twilio.placeCall": { effect: "call", to: ["to"], needs: [["recipient", "to"], ["text", "script"]] },
  "twilio.sendMMS": { effect: "send", to: ["to"], needs: [["recipient", "to"], ["text", "body"]] },
  "twilio.sendSMS": { effect: "send", to: ["to"], needs: [["recipient", "to"], ["text", "body"]] },
  "whatsapp.sendMessage": { effect: "send", to: ["to"], needs: [["recipient", "to"], ["text", "body"]] },
  "whatsapp.sendTemplate": { effect: "send", to: ["to"], needs: [["recipient", "to"], ["text", "templateId"]] },
};

// Reads of the record engines, the local engine and the finance connectors, and actions the dispatcher refuses.
const READS = ["billing.exportDossier", "billing.exportSubcontractorDossier", "billing.snapshot", "casework.assetHistory", "casework.findMatches",
  "casework.history", "casework.partCostSummary", "casework.previewQuote", "casework.snapshot", "casework.stockMovements", "grants.portalPackage",
  "grants.readDocument", "grants.snapshot", "intake.readRecord", "intake.readSource", "intake.snapshot", "maintenance.monographicSheet",
  "maintenance.planRoute", "maintenance.snapshot", "purchasing.snapshot", "records.listSharedEvidence", "records.messageTarget",
  "records.partsForOrders", "records.readSharedEvidence", "records.snapshot", "sales.snapshot", "tenders.readDocument", "tenders.snapshot"];
const LOOKS = ["qonto.getAttachment", "qonto.getInvoice", "qonto.getOrganization", "qonto.listClients", "qonto.listInvoices",
  "qonto.listSupplierInvoices", "qonto.listTransactions", "stripe.getBalance", "stripe.getInvoice", "stripe.listBalanceTransactions",
  "stripe.listCharges", "stripe.listCustomers", "stripe.listInvoices", "stripe.listPayouts", "stripe.listPrices", "stripe.listProducts",
  "stripe.listRefunds", "stripe.listSubscriptions"];
// The dispatcher answers these with "unsupported": nothing is carried out.
export const UNSUPPORTED = ["assignWorkload", "broadcastChannel", "enqueueExperimentalProduction", "enqueueProduction", "escalateToCEO", "executeBuyback",
  "paySupplier", "proposeBuyback", "proposeCharterAmendment", "proposeFire", "proposeHire", "publishContent", "rebalanceTeam", "recordCustomerSentiment",
  "recordPerformance", "replyToInbox", "retireOutput", "reviewOutput", "runCampaign", "runPromptExperiment", "scheduleBroadcast", "sendCustomerOffer",
  "setBrandVoice", "setReserveFloor", "transfer", "updateClassifierRules", "vetoAction"];
for (const type of READS) ROWS[type] = { effect: "read" };
for (const type of LOOKS) ROWS[type] = { effect: "look", ...(/\.get(?:Invoice|Attachment)$/.test(type) ? { needs: [["record", "id"]] } : {}) };
for (const type of UNSUPPORTED) ROWS[type] = { effect: "none" };

export const ACTION_FACTS = Object.freeze(Object.fromEntries(Object.entries(ROWS).sort(([a], [b]) => a.localeCompare(b))
  .map(([type, row]) => [type, Object.freeze({ ...EFFECTS[row.effect], ...row, needs: row.needs || [], to: row.to || [] })])));

// An action no executor knows acts nowhere: the dispatcher refuses it. Its card says so.
const UNKNOWN = Object.freeze({ ...EFFECTS.none, effect: "none", needs: [], to: [], unknown: true });

/**
 * The row of an action type, or the row of an action nothing carries out. Only the table's own rows count (review 32):
 * a type named like a built-in ("constructor", "__proto__", "toString") is an action nothing carries out.
 */
export function factsOf(type) {
  return typeof type === "string" && Object.hasOwn(ACTION_FACTS, type) ? ACTION_FACTS[type] : UNKNOWN;
}

/** The value an action carries under a field path, wherever it put it (on the action, params, input, payload, data). */
export function fieldOf(action = {}, path) {
  const inner = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : null);
  const roots = [action, inner(action.params), inner(action.input), inner(action.payload), inner(action.params?.payload), inner(action.input?.payload), inner(action.input?.data)].filter(Boolean);
  for (const root of roots) {
    let value = root;
    for (const key of path.split(".")) value = inner(value) ? value[key] : undefined;
    // Blank text is no value: a recipient, a text or a reference of spaces is missing.
    if (value != null && !(typeof value === "string" && !value.trim()) && !(Array.isArray(value) && !value.length)) return value;
  }
  return null;
}

/**
 * The requirements an action lacks, by label (amount, currency, recipient, recipients, text, charge, customer, invoice,
 * record, job, price, transaction, wallet), and for its amount (review 28, shared/sentAmounts.js):
 * - "amount" when its executor reads none where it reads it: a refund that writes amountCents, or nests its amount
 *   under params, where Stripe's executor reads the action's amount, has no amount;
 * - "currency" when its executor reads no currency for it, and "currencies" when two it reads disagree (review 30);
 * - "amountZero" when a payment, charge or refund is of 0;
 * - "amountUnreadable" when the figure the executor would send cannot be read as written ("1e3", "-5");
 * - "taxAmount" when a line names a tax code or rate and no tax amount is stated: its provider would add the tax;
 * - "amountReader" when the action moves money and its executor declares no reader of the figure it sends;
 * - "amounts" when any other amount it carries, anywhere in it, says another figure than the one sent.
 * An action whose executor sends no amount is checked as before: two of its arguments that say the same amount with
 * different figures (shared/actionAmounts.js).
 */
export function missingFacts(action = {}, extra = {}) {
  const row = factsOf(action.type);
  const sent = sentAmount(action.type, action);
  const has = (label, paths) => extra[label] != null || (label === "amount" && sent
    ? !sent.none
    : paths.some((path) => fieldOf(action, path) != null));
  const missing = row.needs.filter(([label, ...paths]) => !has(label, paths)).map(([label]) => label);
  if (row.money && !sent) missing.push("amountReader");
  // A money action whose executor reads no figure, where it reads one, sends nothing: it cannot be allowed (review 32).
  if (sent?.none && !sent.optional) missing.push("amount");
  if (sent?.noCurrency) missing.push("currency");
  if (sent?.currencies) missing.push("currencies");
  if (sent?.zero) missing.push("amountZero");
  else if (sent?.taxNeeded) missing.push("taxAmount");
  else if (sent?.unreadable) missing.push("amountUnreadable");
  if (sent ? amountsBeside(action.type, action, sent).length : disagreeingAmounts(action).length) missing.push("amounts");
  return [...new Set(missing)];
}

/**
 * A ledger outflow that names no currency is prepared in its team's ledger currency (`ledger`, an ISO code): the gate
 * writes it into the action, marked `currencyFrom: "ledger"`, before the card is shown or the action runs, so the card
 * shows it and the executor sends it in the body. A row whose provider takes only the record's own currency, an
 * action that names one, or a team without a ledger currency, is left as it is: its card then says the currency is
 * missing. Returns whether the action was changed.
 */
export function withLedgerCurrency(action, ledger) {
  const row = factsOf(action?.type), code = String(ledger || "").trim().toUpperCase();
  const fills = !!row.ledger && !row.ownCurrency && /^[A-Z]{3}$/.test(code);
  // Only this gate marks a currency as the ledger's, together with the currency it fills (review 32): a mark the
  // agent wrote, or one that no longer says the truth (another currency, or one the action names elsewhere), is
  // taken out. A mark this gate wrote before is kept as it is.
  if (action && Object.hasOwn(action, "currencyFrom")) {
    const without = { ...action };
    delete without.currencyFrom;
    delete without.currency;
    const genuine = fills && action.currencyFrom === "ledger" && String(action.currency ?? "").trim().toUpperCase() === code && !!sentAmount(action.type, without)?.noCurrency;
    if (!genuine) delete action.currencyFrom;
  }
  if (!fills || !sentAmount(action.type, action)?.noCurrency) return false;
  action.currency = code;
  action.currencyFrom = "ledger";
  return !sentAmount(action.type, action)?.noCurrency;
}

/**
 * An object as JSON text, where an object met again inside itself is written "[cycle]": an agent's payload that refers
 * to itself is still shown, never a card that fails to open. An object used twice side by side is written twice.
 */
export function jsonOf(value) {
  const open = [];
  return JSON.stringify(value, function (key, inner) {
    if (inner && typeof inner === "object") {
      while (open.length && open[open.length - 1] !== this) open.pop();
      if (open.includes(inner)) return "[cycle]";
      open.push(inner);
    }
    return inner;
  });
}

/** Where the action goes, as the fields naming it say, or "". */
export function recipientOf(action = {}) {
  for (const path of factsOf(action.type).to) {
    const value = fieldOf(action, path);
    if (value != null) return Array.isArray(value) ? value.map((v) => (v && typeof v === "object" ? v.email || v.name || jsonOf(v) : v)).join(", ")
      : typeof value === "object" ? value.email || value.name || jsonOf(value) : String(value);
  }
  return "";
}
