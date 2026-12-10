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
 * A row may also say `ledger`: the outflow counts in the team's ledger currency when the action names none, as the
 * spending gate reads it (skillsRegistry checkOutflow). Any other money row counts only in the currency it names:
 * an ad platform, a card charge or an agent's token has its own.
 */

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
  spend: { leaves: true, undo: "no", money: true },
  change: { leaves: true, undo: "no", money: false },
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
  "smartAgent.withdrawEarnings": { effect: "pay", needs: [["job", "jobId"], ["amount", "amount"], ["currency", "currency"]] },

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
  "doc.generateProposal": { effect: "draft" },
  "field.completeJob": { effect: "final", needs: [["record", "jobId", "workOrderId"]] },
  "field.followUp": { effect: "draft", needs: [["record", "jobId", "workOrderId"]] },
  "field.prepareWorkOrder": { effect: "save", needs: [["record", "jobId", "workOrderId"]] },
  "field.trackJob": { effect: "read" },
  "finance.listEvidence": { effect: "read" },
  "finance.readEvidence": { effect: "read" },
  "finance.reconcilePayouts": { effect: "read" },
  "fulfillment.assignToHuman": { effect: "send", to: ["humanId"], needs: [["recipient", "humanId"]] },
  "fulfillment.recordShipment": { effect: "save" },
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
  "permit.checkStatus": { effect: "look" },
  "permit.draftApplication": { effect: "draft" },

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
  "calendly.cancelEvent": { effect: "cancel", needs: [["record", "eventId"]] },
  "calendly.reportNoShows": { effect: "look" },
  "calendly.shareLink": { effect: "send", to: ["to"], needs: [["recipient", "to"]] },
  "clio.createMatter": { effect: "change" },
  "clio.draftEngagementLetter": { effect: "change" },
  "clio.logTime": { effect: "change" },
  "clio.recordTrustDeposit": { effect: "change" },
  "clio.runConflictCheck": { effect: "look" },
  "clio.scheduleCourtDate": { effect: "change" },
  "course.createLesson": { effect: "publish", needs: [["text", "body"]] },
  "course.enrollStudent": { effect: "change", to: ["email"], needs: [["recipient", "email"]] },
  "course.issueCertificate": { effect: "send", to: ["studentId"], needs: [["recipient", "studentId"]] },
  "course.scheduleDrip": { effect: "change" },
  "email.send": { effect: "send", to: ["to"], needs: [["recipient", "to"], ["text", "html", "text", "body"]] },
  "email.sendTemplate": { effect: "send", to: ["to"], needs: [["recipient", "to"], ["text", "templateId"]] },
  "esign.checkStatus": { effect: "look" },
  "esign.sendEnvelope": { effect: "send", to: ["signers"], needs: [["recipients", "signers"], ["record", "templateId"]] },
  "gads.adjustBids": { effect: "spend", needs: money(["record", "campaignId"]) },
  "gads.createCampaign": { effect: "spend", needs: money() },
  "gads.pauseKeyword": { effect: "change" },
  "gads.reportPerformance": { effect: "look" },
  "gbp.listReviews": { effect: "look" },
  "gbp.requestReview": { effect: "send", to: ["customerContact"], needs: [["recipient", "customerContact"]] },
  "gbp.respondReview": { effect: "publish", needs: [["record", "reviewId"], ["text", "body"]] },
  "gcal.cancelEvent": { effect: "cancel", needs: [["record", "eventId"]] },
  "gcal.createEvent": { effect: "change" },
  "gcal.findSlots": { effect: "look" },
  "gcal.reschedule": { effect: "change", needs: [["record", "eventId"]] },
  "hubspot.advanceDeal": { effect: "change" },
  "hubspot.createDeal": { effect: "change" },
  "hubspot.upsertContact": { effect: "change" },
  "linear.assignIssue": { effect: "change" },
  "linear.createIssue": { effect: "change" },
  "linear.moveToCycle": { effect: "change" },
  "meta.createCampaign": { effect: "spend", needs: money() },
  "meta.pauseAdSet": { effect: "change" },
  "meta.reportPerformance": { effect: "look" },
  "meta.uploadCreative": { effect: "change" },
  "newsletter.publish": { effect: "broadcast", to: ["segmentId"], needs: [["recipients", "segmentId"], ["text", "html", "text", "body"]] },
  "newsletter.reportPerformance": { effect: "look" },
  "newsletter.scheduleSequence": { effect: "change" },
  "newsletter.tagSubscriber": { effect: "change" },
  "notion.appendBlock": { effect: "change" },
  "notion.createPage": { effect: "change" },
  "notion.queryDB": { effect: "look" },
  "printful.cancelOrder": { effect: "cancel", needs: [["record", "orderId"]] },
  "printful.getStatus": { effect: "look" },
  "printful.submitOrder": { effect: "spend", needs: money(["recipient", "recipient"]) },
  "printful.syncProduct": { effect: "change" },
  "printify.getStatus": { effect: "look" },
  "printify.submitOrder": { effect: "spend", needs: money(["recipient", "recipient"]) },
  "printify.syncProduct": { effect: "change" },
  "qbo.createInvoice": { effect: "change" },
  "qbo.payBill": { effect: "pay", service: "QuickBooks", ledger: true, needs: money() },
  "qbo.recordPayment": { effect: "change" },
  "qbo.reportAR": { effect: "look" },
  "qbo.sendInvoice": { effect: "send", needs: [["invoice", "invoiceId"]] },
  "qonto.createClient": { effect: "change" },
  "qonto.createInvoice": { effect: "change" },
  "qonto.finalizeInvoice": { effect: "change", needs: [["invoice", "id"]] },
  "qonto.sendInvoice": { effect: "send", to: ["payload.send_to", "send_to"], needs: [["invoice", "id"], ["recipient", "payload.send_to", "send_to"]] },
  "route.assignStop": { effect: "change" },
  "route.notifyEta": { effect: "send", to: ["stopId"], needs: [["record", "stopId"]] },
  "route.optimizeDay": { effect: "change" },
  "sage.createContact": { effect: "change" },
  "sage.createInvoice": { effect: "change" },
  "sage.recordPayment": { effect: "change" },
  "shopify.createProduct": { effect: "publish" },
  "shopify.fulfillOrder": { effect: "change", needs: [["record", "orderId"]] },
  "shopify.listOrders": { effect: "look" },
  "shopify.refundOrder": { effect: "pay", ledger: true, needs: money(["record", "orderId"]) },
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
  "stripe.createSubscription": { effect: "pay", to: ["customerId"], needs: money(["customer", "customerId"]) },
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
const LOOKS = ["esign.checkStatus", "qonto.getAttachment", "qonto.getInvoice", "qonto.getOrganization", "qonto.listClients", "qonto.listInvoices",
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

/** The row of an action type, or the row of an action nothing carries out. */
export function factsOf(type) {
  return ACTION_FACTS[type] || UNKNOWN;
}

/** The value an action carries under a field path, wherever it put it (on the action, params, input, payload, data). */
export function fieldOf(action = {}, path) {
  const inner = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : null);
  const roots = [action, inner(action.params), inner(action.input), inner(action.payload), inner(action.params?.payload), inner(action.input?.payload), inner(action.input?.data)].filter(Boolean);
  for (const root of roots) {
    let value = root;
    for (const key of path.split(".")) value = inner(value) ? value[key] : undefined;
    if (value != null && value !== "" && !(Array.isArray(value) && !value.length)) return value;
  }
  return null;
}

/** The requirements an action lacks, by label (amount, currency, recipient, recipients, text, charge, customer, invoice, record, job). */
export function missingFacts(action = {}, extra = {}) {
  const row = factsOf(action.type);
  return [...new Set(row.needs.filter(([label, ...paths]) => extra[label] == null && !paths.some((path) => fieldOf(action, path) != null)).map(([label]) => label))];
}

/** Where the action goes, as the fields naming it say, or "". */
export function recipientOf(action = {}) {
  for (const path of factsOf(action.type).to) {
    const value = fieldOf(action, path);
    if (value != null) return Array.isArray(value) ? value.map((v) => (v && typeof v === "object" ? v.email || v.name || JSON.stringify(v) : v)).join(", ")
      : typeof value === "object" ? value.email || value.name || JSON.stringify(value) : String(value);
  }
  return "";
}
