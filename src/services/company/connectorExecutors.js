// The amount each money-moving executor sends is read by its own reader (shared/sentAmounts.js), the one the approval
// card and main's approval check headline: the request is built from that figure and carries the currency it was
// read in, and is refused before anything leaves the device when either is missing, unreadable, or another amount in
// the action says something else (reviews 28 and 30).
import { SENT_AMOUNT, sendable, sentAmount, sentBody, withoutAmounts, quickBooksLine, unitsText, Figure } from "../../shared/sentAmounts.js";
import { FINANCE_ACTIONS } from "./finance/actions.js";
import { executeFinanceAction } from "./finance/executor.js";
import * as connectors from "./connectors.js";
import { OPERATIONAL_ACTIONS } from './operationalActions.js';
import { searchSuppliers } from "./supplierSourcing.js";



// The actions that run on this device, declared here because their code lives elsewhere: the team exchanges (main's
// team repo), the local work order engine and field steps (gmao.executeLocalAction), the payout reconciliation and
// evidence readers (finance/), and the supplier search (supplierSourcing.js). None moves money: each saves, reads or
// searches, and no amount it carries leaves the device.
const LOCAL_ACTIONS = Object.freeze({
  "team.directory": "none", "team.readConversation": "none", "team.requestWork": "none", "team.reply": "none",
  "team.readProcurement": "none", "team.updateProcurement": "none", "team.requestInvoice": "none",
  "team.requestQuote": "none", "team.listDossiers": "none", "team.readDossier": "none", "team.acceptDossier": "none",
  "team.reportOutcome": "none", "gmao.searchWorkOrders": "none", "gmao.getDossier": "none",
  "gmao.scheduleWorkOrder": "none", "gmao.generateDocument": "none", "gmao.acknowledgeHandoff": "none",
  "gmao.bootstrap": "none", "gmao.generatePreventive": "none", "gmao.createWorkOrder": "none",
  "gmao.transitionWorkOrder": "none", "gmao.addEvidence": "none", "gmao.recordAttachment": "none",
  "gmao.updateProcurement": "none", "gmao.notifyClient": "none", "gmao.evaluateSla": "none",
  "gmao.createQuote": "none", "gmao.updateQuote": "none", "gmao.recordServiceAcceptance": "none",
  "gmao.validateProcessStep": "none", "gmao.saveInvoice": "none", "gmao.registerCompliance": "none",
  "gmao.exportWeeklyRegister": "none", "gmao.runAutomation": "none", "gmao.recommendSchedule": "none",
  "gmao.reconcileBilling": "none", "field.prepareWorkOrder": "none", "field.trackJob": "none",
  "field.completeJob": "none", "field.followUp": "none", "finance.reconcilePayouts": "none",
  "finance.listEvidence": "none", "finance.readEvidence": "none", "sourcing.searchSuppliers": "none",
});

function encodeForm(data, prefix = "", out = new URLSearchParams()) {
  for (const [key, value] of Object.entries(data || {})) {
    if (value == null) continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (Array.isArray(value)) value.forEach((item, index) => encodeForm(item, `${name}[${index}]`, out));
    else if (typeof value === "object") encodeForm(value, name, out);
    else out.append(name, String(value));
  }
  return out;
}

// A body as JSON, each Figure (shared/sentAmounts.js) written exactly as its reader read it: a JSON number with every
// digit, never a JavaScript number that rounds past 2^53 (review 30).
export function jsonBody(value) {
  const figures = [];
  const json = JSON.stringify(value, (_key, inner) => (inner instanceof Figure ? `\u0000${figures.push(inner.text) - 1}\u0000` : inner));
  return json.replace(/"\\u0000(\d+)\\u0000"/g, (_match, index) => figures[Number(index)]);
}

async function requestId(key) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(key)));
  return Array.from(new Uint8Array(bytes).slice(0, 20), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * {customerId, currency, lines:[{description, amount | quantity+unitPrice, itemId}], dueDate} → QuickBooks Invoice, in
 * the currency the reader read: each Line's Amount is built with the very line function and decimals the reader added
 * up (shared/sentAmounts.quickBooksLine), so the card's total is the invoice's.
 */
export function quickBooksInvoice(params) {
  if (!params.customerId) throw new Error("An invoice needs customerId");
  const lines = Array.isArray(params.lines) ? params.lines : [];
  if (!lines.length) throw new Error("An invoice needs at least one line");
  const sent = sendable("qbo.createInvoice", params);
  return {
    CustomerRef: { value: String(params.customerId) },
    CurrencyRef: { value: sent.currency },
    ...(params.dueDate ? { DueDate: String(params.dueDate).slice(0, 10) } : {}),
    Line: lines.map((line, index) => {
      const minor = quickBooksLine(line, sent.decimals);
      if (minor == null || !(BigInt(minor) > 0n)) throw new Error(`Invoice line ${index + 1} needs a positive amount`);
      const text = (value) => (typeof value === "number" ? String(value) : String(value).trim());
      return { DetailType: "SalesItemLineDetail", Amount: new Figure(unitsText({ minor, decimals: sent.decimals })),
        ...(line.description ? { Description: String(line.description).slice(0, 4000) } : {}),
        SalesItemLineDetail: { Qty: new Figure(text(line.quantity ?? 1)), UnitPrice: new Figure(text(line.unitPrice ?? line.amount)), ...(line.itemId ? { ItemRef: { value: String(line.itemId) } } : {}) } };
    }),
  };
}

// The executors two or more action types share; each type declares what it moves in the registry below.
const quickBooksDocument = async ({ actionType, params, call, connector, idempotencyKey }) => {
  const realm = connector.accountIdentifier;
  if (!realm) throw new Error("QuickBooks realm ID is missing from the connector account field");
  const entity = actionType === "qbo.createInvoice" ? "invoice" : actionType === "qbo.recordPayment" ? "payment" : "billpayment";
  // QuickBooks rejects the action's own field names; translate them to its
  // Invoice and Payment objects. A caller-built `payload` is normalised, never passed through: its total, lines and
  // currency are written from what the reader read, whatever it held there (review 32). The document built below is
  // built from the same reading (an invoice's lines are checked first, so an invoice with none says so).
  let payload = params.payload ? sentBody(actionType, params) : null;
  if (!payload && actionType === "qbo.createInvoice") payload = quickBooksInvoice(params);
  const sent = sendable(actionType, params);
  if (!payload && actionType === "qbo.recordPayment") {
    const amount = new Figure(unitsText(sent));
    if (!params.invoiceId) throw new Error("Recording a payment needs invoiceId and a positive amount");
    // The payment must name the invoice's customer; read it instead of asking the model to guess.
    const invoice = (await call({ url: `https://quickbooks.api.intuit.com/v3/company/${realm}/invoice/${encodeURIComponent(params.invoiceId)}?minorversion=75`, method: "GET" })).Invoice;
    if (!invoice?.CustomerRef?.value) throw new Error(`QuickBooks invoice ${params.invoiceId} was not found`);
    payload = { CustomerRef: { value: invoice.CustomerRef.value }, CurrencyRef: { value: sent.currency }, TotalAmt: amount,
      Line: [{ Amount: amount, LinkedTxn: [{ TxnId: String(params.invoiceId), TxnType: "Invoice" }] }],
      ...(params.method ? { PrivateNote: `Method: ${String(params.method).slice(0, 100)}` } : {}) };
  }
  if (!payload) throw new Error("A QuickBooks payload is required");
  // QuickBooks deduplicates on `requestid`, so a repeated request cannot create a second document.
  const data = await call({ url: `https://quickbooks.api.intuit.com/v3/company/${realm}/${entity}?minorversion=75&requestid=${await requestId(idempotencyKey)}`, method: "POST", headers: { "Content-Type": "application/json" }, body: jsonBody(payload) });
  const record = data[entity[0].toUpperCase() + entity.slice(1)] || data;
  return { id: record.Id || record.id, summary: `${entity} ${record.DocNumber || record.Id || "created"}` };
};
const sageDocument = async ({ actionType, params, call }) => {
  const endpoint = actionType === "sage.createContact" ? "contacts" : actionType === "sage.createInvoice" ? "sales_invoices" : "contact_payments";
  // An invoice's lines or a payment's total are sent as the reader read them, in the currency it read them in, whatever
  // the document held in those fields (review 32); nothing leaves when they cannot be read.
  // A contact moves no money: it carries no figure the agent wrote in it.
  const body = actionType === "sage.createContact" ? withoutAmounts(params.payload || params) : sentBody(actionType, params);
  const data = await call({ url: `https://api.accounting.sage.com/v3.1/${endpoint}`, method: "POST", headers: { "Content-Type": "application/json" }, body: jsonBody(body) });
  return { id: data.id || data.$uuid, summary: `Sage ${endpoint.replaceAll("_", " ")} created` };
};
const sendGridEmail = async ({ actionType, params, call, connector }) => {
  const from = params.from || connector.accountIdentifier;
  if (!from) throw new Error("A sender email is required in the connector account field");
  const personalization = { to: [{ email: params.to }] };
  if (actionType === "email.sendTemplate") personalization.dynamic_template_data = params.vars || {};
  const payload = actionType === "email.sendTemplate"
    ? { from: { email: from }, personalizations: [personalization], template_id: params.templateId }
    : { from: { email: from }, personalizations: [personalization], subject: params.subject, content: [{ type: "text/html", value: params.html || "" }] };
  if (params.attachments) {
    if (!Array.isArray(params.attachments) || params.attachments.some(a=>!a.filename||!a.content||!/^[A-Za-z0-9+/=]+$/.test(a.content))) throw new Error('Invalid email attachments');
    payload.attachments=params.attachments.map(({content,filename,type})=>({content,filename,type:type||'application/octet-stream',disposition:'attachment'}));
  }
  const response = await call({ includeResponseMetadata: true, url: "https://api.sendgrid.com/v3/mail/send", method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  return { externalId: response.headers?.['x-message-id'] || null, status: 'submitted',
    receipt: { provider: 'sendgrid', httpStatus: response.status, recipient: params.to },
    summary: `Email accepted for delivery to ${params.to}; delivery is not confirmed` };
};
const twilioMessage = async ({ actionType, params, call, connector }) => {
  if (!connector.accountIdentifier) throw new Error("Twilio Account SID is required");
  if (!params.from) throw new Error("A Twilio sender number is required");
  const whatsapp = actionType.startsWith("whatsapp.");
  const body = encodeForm({
    To: whatsapp ? `whatsapp:${String(params.to).replace(/^whatsapp:/, "")}` : params.to,
    From: whatsapp ? `whatsapp:${String(params.from).replace(/^whatsapp:/, "")}` : params.from,
    ...(actionType === "whatsapp.sendTemplate"
      ? { ContentSid: params.templateId, ContentVariables: JSON.stringify(params.vars || {}) }
      : { Body: params.body }),
    ...(params.mediaUrl ? { MediaUrl: params.mediaUrl } : {}),
  }).toString();
  const data = await call({ url: `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(connector.accountIdentifier)}/Messages.json`, method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
  return { id: data.sid, providerStatus: data.status, status: 'submitted', summary: `${whatsapp ? "WhatsApp" : "Message"} accepted (${data.status || 'queued'}) for ${params.to}` };
};
// Each connector executor declares, next to its code, whether its request moves money (review 30): "money" when it
// pays, charges, refunds or bills, or writes an amount into a provider's document, a figure its reader
// (shared/sentAmounts.js) reads, the card headlines and the request carries in the currency it was read in; "none"
// otherwise. An executor that declares neither, or moves money without a reader, never runs, and
// test/approval-card.test.mjs walks this registry to say so.
export const CONNECTOR_EXECUTORS = Object.freeze({
  "stripe.createCheckout": { moves: "none", run: async ({ params, call }) => {
    const body = encodeForm({
      mode: params.mode || "payment",
      success_url: params.successUrl,
      cancel_url: params.cancelUrl,
      line_items: [{ price: params.priceId, quantity: params.quantity || 1 }],
    }).toString();
    const data = await call({ url: "https://api.stripe.com/v1/checkout/sessions", method: "POST", authMode: "basic", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
    return { id: data.id, sessionId: data.id, shareLink: data.url, summary: `Checkout ${data.id} created` };
  } },
  "stripe.refund": { moves: "money", run: async ({ actionType, params, call }) => {
    const sent = sendable(actionType, params);
    // Minor units stay a string of digits end to end: a JavaScript number would round past 2^53 (review 30).
    const amount = sent.minor;
    if (!/^ch_[a-zA-Z0-9]+$/.test(params.chargeId || "")) throw new Error("A Stripe charge ID is required");
    const charge = await call({ url: `https://api.stripe.com/v1/charges/${params.chargeId}`, method: "GET" });
    const whole = (value) => (/^\d+$/.test(String(value ?? "")) ? BigInt(String(value)) : null);
    const refundable = whole(charge.amount) != null && whole(charge.amount_refunded ?? 0) != null ? whole(charge.amount) - whole(charge.amount_refunded ?? 0) : -1n;
    if (charge.currency !== sent.currency.toLowerCase() || BigInt(amount) > refundable) throw new Error("Refund amount or currency does not match the charge’s remaining refundable balance");
    const body = encodeForm({ charge: params.chargeId, amount }).toString();
    const data = await call({ url: "https://api.stripe.com/v1/refunds", method: "POST", authMode: "basic", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
    return { id: data.id, status: data.status === 'succeeded' ? 'completed' : 'pending', providerStatus: data.status, receipt: data, summary: `Refund ${data.id} is ${data.status}` };
  } },
  "stripe.createSubscription": { moves: "money", run: async ({ params, call }) => {
    const body = encodeForm({ customer: params.customerId, items: [{ price: params.priceId }] }).toString();
    const data = await call({ url: "https://api.stripe.com/v1/subscriptions", method: "POST", authMode: "basic", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
    return { id: data.id, providerStatus: data.status, receipt: data, status: ['active', 'trialing'].includes(data.status) ? 'completed' : 'pending', summary: `Subscription ${data.id} is ${data.status}` };
  } },
  "stripe.cancelSubscription": { moves: "none", run: async ({ params, call }) => {
    const data = await call({ url: `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(params.subscriptionId)}`, method: "DELETE", authMode: "basic" });
    return { id: data.id, summary: `Subscription ${data.id} cancelled` };
  } },
  "stripe.chargeOnFile": { moves: "money", run: async ({ actionType, params, call }) => {
    const sent = sendable(actionType, params);
    const body = encodeForm({ amount: sent.minor, currency: sent.currency.toLowerCase(), customer: params.customerId, confirm: true, off_session: true, description: params.memo }).toString();
    const data = await call({ url: "https://api.stripe.com/v1/payment_intents", method: "POST", authMode: "basic", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
    return { id: data.id, status: data.status === 'succeeded' ? 'completed' : 'pending', providerStatus: data.status, receipt: data, summary: `Payment ${data.id} is ${data.status}` };
  } },
  "hubspot.upsertContact": { moves: "none", run: async ({ params, call }) => {
    const data = await call({ url: "https://api.hubapi.com/crm/v3/objects/contacts/batch/upsert", method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ inputs: [{ idProperty: "email", id: params.email, properties: { email: params.email, ...(params.props || {}) } }] }) });
    return { id: data.results?.[0]?.id, summary: `Contact ${params.email} synchronized` };
  } },
  "hubspot.createDeal": { moves: "money", run: async ({ actionType, params, call }) => {
    // A deal may name no amount; one it names is sent as its reader reads it, with the currency it was read in.
    const sent = sentAmount(actionType, params)?.none ? null : sendable(actionType, params);
    const dealAmount = sent ? unitsText(sent) : null;
    const data = await call({ url: "https://api.hubapi.com/crm/v3/objects/deals", method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ properties: { ...(sent ? { amount: dealAmount, deal_currency_code: sent.currency } : {}), dealstage: params.stage, dealname: params.name || `Opportunity ${Date.now()}` }, associations: params.contactId ? [{ to: { id: params.contactId }, types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 3 }] }] : [] }) });
    return { id: data.id, summary: `Deal ${data.id} created` };
  } },
  "hubspot.advanceDeal": { moves: "none", run: async ({ params, call }) => {
    const data = await call({ url: `https://api.hubapi.com/crm/v3/objects/deals/${encodeURIComponent(params.dealId)}`, method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ properties: { dealstage: params.stage } }) });
    return { id: data.id, summary: `Deal ${data.id} moved to ${params.stage}` };
  } },
  "qbo.createInvoice": { moves: "money", run: quickBooksDocument },
  "qbo.recordPayment": { moves: "money", run: quickBooksDocument },
  "qbo.payBill": { moves: "money", run: quickBooksDocument },
  "qbo.sendInvoice": { moves: "none", run: async ({ params, call, connector }) => {
    const realm = connector.accountIdentifier;
    if (!realm) throw new Error("QuickBooks realm ID is missing from the connector account field");
    const data = await call({ url: `https://quickbooks.api.intuit.com/v3/company/${realm}/invoice/${encodeURIComponent(params.invoiceId)}/send?minorversion=75`, method: "POST", headers: { "Content-Type": "application/octet-stream" } });
    return { id: data.Invoice?.Id || params.invoiceId, summary: `Invoice ${params.invoiceId} sent` };
  } },
  "qbo.reportAR": { moves: "none", run: async ({ call, connector }) => {
    const realm = connector.accountIdentifier;
    if (!realm) throw new Error("QuickBooks realm ID is missing from the connector account field");
    const data = await call({ url: `https://quickbooks.api.intuit.com/v3/company/${realm}/reports/AgedReceivables?minorversion=75`, method: "GET" });
    return { id: `ar-${Date.now()}`, report: data, summary: "Accounts receivable report retrieved" };
  } },
  "sage.createContact": { moves: "none", run: sageDocument },
  "sage.createInvoice": { moves: "money", run: sageDocument },
  "sage.recordPayment": { moves: "money", run: sageDocument },
  "slack.postMessage": { moves: "none", run: async ({ params, call }) => {
    const data = await call({ url: "https://slack.com/api/chat.postMessage", method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ channel: params.channel, text: params.text }) });
    if (!data.ok) throw new Error(data.error || "Slack rejected the message");
    return { id: data.ts, summary: `Posted to ${params.channel}` };
  } },
  "slack.dmUser": { moves: "none", run: async ({ params, call }) => {
    const opened = await call({ url: "https://slack.com/api/conversations.open", method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ users: params.userId }) });
    if (!opened.ok) throw new Error(opened.error || "Slack could not open the conversation");
    const data = await call({ url: "https://slack.com/api/chat.postMessage", method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ channel: opened.channel.id, text: params.text }) });
    if (!data.ok) throw new Error(data.error || "Slack rejected the message");
    return { id: data.ts, summary: `Message sent to ${params.userId}` };
  } },
  "email.send": { moves: "none", run: sendGridEmail },
  "email.sendTemplate": { moves: "none", run: sendGridEmail },
  "gcal.findSlots": { moves: "none", run: async ({ params, call }) => {
    const calendarId = params.calendarId || "primary";
    const data = await call({ url: "https://www.googleapis.com/calendar/v3/freeBusy", method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ timeMin: params.from, timeMax: params.to, items: [{ id: calendarId }] }) });
    return { id: calendarId, busy: data.calendars?.[calendarId]?.busy || [], summary: "Calendar availability retrieved" };
  } },
  "gcal.createEvent": { moves: "none", run: async ({ params, call }) => {
    const calendarId = encodeURIComponent(params.calendarId || "primary");
    const data = await call({ url: `https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events?sendUpdates=all`, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ summary: params.title, start: { dateTime: params.start }, end: { dateTime: params.end }, attendees: (params.attendees || []).map((email) => ({ email })) }) });
    return { id: data.id, shareLink: data.htmlLink, summary: `Event ${data.summary || data.id} created` };
  } },
  "gcal.cancelEvent": { moves: "none", run: async ({ params, call }) => {
    const calendarId = encodeURIComponent(params.calendarId || "primary");
    await call({ url: `https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events/${encodeURIComponent(params.eventId)}?sendUpdates=all`, method: "DELETE" });
    return { id: params.eventId, summary: `Event ${params.eventId} cancelled` };
  } },
  "gcal.reschedule": { moves: "none", run: async ({ params, call }) => {
    const calendarId = encodeURIComponent(params.calendarId || "primary");
    const data = await call({ url: `https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events/${encodeURIComponent(params.eventId)}?sendUpdates=all`, method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ start: { dateTime: params.start }, end: { dateTime: params.end } }) });
    return { id: data.id, shareLink: data.htmlLink, summary: `Event ${data.id} rescheduled` };
  } },
  "twilio.sendSMS": { moves: "none", run: twilioMessage },
  "twilio.sendMMS": { moves: "none", run: twilioMessage },
  "whatsapp.sendMessage": { moves: "none", run: twilioMessage },
  "whatsapp.sendTemplate": { moves: "none", run: twilioMessage },
  "twilio.broadcastSMS": { moves: "none", run: async ({ params, call, connector }) => {
    const recipients = Array.isArray(params.recipients) ? params.recipients.slice(0, 100) : [];
    if (!connector.accountIdentifier) throw new Error("Twilio Account SID is required");
    if (!params.from) throw new Error("A Twilio sender number is required");
    if (!recipients.length) throw new Error("At least one recipient is required");
    const sent = [], delivered = [], failed = [];
    for (const to of recipients) {
      const body = encodeForm({ To: to, From: params.from, Body: params.body }).toString();
      // One refused number must not hide which customers were already messaged:
      // a blind retry of the whole list would message them twice.
      try {
        const data = await call({ url: `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(connector.accountIdentifier)}/Messages.json`, method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
        sent.push(data.sid); delivered.push(to);
      } catch (error) { failed.push({ to, error: String(error?.message || error).slice(0, 200) }); }
    }
    if (!sent.length) throw new Error(`No message was accepted: ${failed[0].error}`);
    return { id: sent[0], ids: sent, delivered, failed, status: 'submitted',
      summary: `${sent.length} messages accepted for delivery${failed.length ? `; ${failed.length} not sent (${failed.map(item => item.to).join(', ')}). Send only to those recipients if a retry is needed.` : ''}` };
  } },
  "twilio.placeCall": { moves: "none", run: async ({ params, call, connector }) => {
    if (!connector.accountIdentifier || !params.from) throw new Error("Twilio Account SID and sender number are required");
    const twiml = `<Response><Say>${String(params.script || "").replace(/[<>&]/g, "")}</Say></Response>`;
    const body = encodeForm({ To: params.to, From: params.from, Twiml: twiml }).toString();
    const data = await call({ url: `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(connector.accountIdentifier)}/Calls.json`, method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
    return { id: data.sid, summary: `Call placed to ${params.to}` };
  } },
  "shopify.createProduct": { moves: "none", run: async ({ params, call, connector }) => {
    const host = String(connector.accountIdentifier || "").replace(/^https?:\/\//, "").replace(/\/$/, "");
    if (!host) throw new Error("Shopify store domain is required");
    const variants = params.variants?.length ? params.variants : [{ price: String(params.price || 0) }];
    const data = await call({ url: `https://${host}/admin/api/2026-07/products.json`, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ product: { title: params.title, body_html: params.description || "", variants, images: params.imageUrl ? [{ src: params.imageUrl }] : [] } }) });
    return { id: data.product?.id, summary: `Product ${data.product?.title || params.title} created` };
  } },
  "shopify.updateProduct": { moves: "none", run: async ({ params, call, connector }) => {
    const host = String(connector.accountIdentifier || "").replace(/^https?:\/\//, "").replace(/\/$/, "");
    const data = await call({ url: `https://${host}/admin/api/2026-07/products/${encodeURIComponent(params.productId)}.json`, method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ product: { id: params.productId, ...(params.patch || {}) } }) });
    return { id: data.product?.id, summary: `Product ${data.product?.title || params.productId} updated` };
  } },
  "shopify.listOrders": { moves: "none", run: async ({ params, call, connector }) => {
    const host = String(connector.accountIdentifier || "").replace(/^https?:\/\//, "").replace(/\/$/, "");
    const query = new URLSearchParams({ status: params.status || "any", limit: "50", ...(params.since ? { created_at_min: params.since } : {}) });
    const data = await call({ url: `https://${host}/admin/api/2026-07/orders.json?${query}`, method: "GET" });
    return { id: `orders-${Date.now()}`, orders: data.orders || [], summary: `${data.orders?.length || 0} orders retrieved` };
  } },
  "shopify.fulfillOrder": { moves: "none", run: async ({ params, call, connector }) => {
    const host = String(connector.accountIdentifier || "").replace(/^https?:\/\//, "").replace(/\/$/, "");
    const orders = await call({ url: `https://${host}/admin/api/2026-07/orders/${encodeURIComponent(params.orderId)}/fulfillment_orders.json`, method: "GET" });
    const fulfillmentOrder = (orders.fulfillment_orders || []).find((item) => ["open", "in_progress"].includes(item.status));
    if (!fulfillmentOrder) throw new Error("No open fulfillment order was found");
    const data = await call({ url: `https://${host}/admin/api/2026-07/fulfillments.json`, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fulfillment: { line_items_by_fulfillment_order: [{ fulfillment_order_id: fulfillmentOrder.id }], tracking_info: { number: params.trackingNumber, company: params.carrier }, notify_customer: true } }) });
    return { id: data.fulfillment?.id, summary: `Order ${params.orderId} fulfilled` };
  } },
  "shopify.refundOrder": { moves: "money", run: async ({ actionType, params, call, connector }) => {
    const host = String(connector.accountIdentifier || "").replace(/^https?:\/\//, "").replace(/\/$/, "");
    if (!params.transactionId) throw new Error("The original Shopify transaction ID is required");
    // The amount and currency the owner approved are sent, as the reader read them together: the shop refuses a
    // refund in another currency than the order's.
    const sent = sendable(actionType, params);
    const data = await call({ url: `https://${host}/admin/api/2026-07/orders/${encodeURIComponent(params.orderId)}/refunds.json`, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ refund: { note: params.reason || "BonzAI approved refund", notify: true, currency: sent.currency, transactions: [{ parent_id: params.transactionId, amount: unitsText(sent), kind: "refund", gateway: params.gateway || undefined }] } }) });
    return { id: data.refund?.id, summary: `Order ${params.orderId} refunded` };
  } },
  "notion.createPage": { moves: "none", run: async ({ params, call, connector }) => {
    const parentId = params.databaseId || connector.accountIdentifier;
    if (!parentId) throw new Error("A Notion database or parent page ID is required");
    const titleProperty = params.titleProperty || "Name";
    const data = await call({ url: "https://api.notion.com/v1/pages", method: "POST", headers: { "Content-Type": "application/json", "Notion-Version": "2022-06-28" }, body: JSON.stringify({ parent: { database_id: parentId }, properties: { [titleProperty]: { title: [{ text: { content: params.title || "Untitled" } }] } }, children: params.body ? [{ object: "block", type: "paragraph", paragraph: { rich_text: [{ type: "text", text: { content: params.body } }] } }] : [] }) });
    return { id: data.id, shareLink: data.url, summary: `Notion page ${params.title || data.id} created` };
  } },
  "notion.appendBlock": { moves: "none", run: async ({ params, call }) => {
    const data = await call({ url: `https://api.notion.com/v1/blocks/${encodeURIComponent(params.pageId)}/children`, method: "PATCH", headers: { "Content-Type": "application/json", "Notion-Version": "2022-06-28" }, body: JSON.stringify({ children: [{ object: "block", type: "paragraph", paragraph: { rich_text: [{ type: "text", text: { content: params.body || "" } }] } }] }) });
    return { id: data.results?.[0]?.id || params.pageId, summary: "Notion page updated" };
  } },
  "notion.queryDB": { moves: "none", run: async ({ params, call }) => {
    const data = await call({ url: `https://api.notion.com/v1/databases/${encodeURIComponent(params.databaseId)}/query`, method: "POST", headers: { "Content-Type": "application/json", "Notion-Version": "2022-06-28" }, body: JSON.stringify({ filter: params.filter || undefined, page_size: 100 }) });
    return { id: params.databaseId, results: data.results || [], summary: `${data.results?.length || 0} Notion records retrieved` };
  } },
});

const actionConnector = (actionType) => ({
  qonto: "qonto", stripe: "stripe", hubspot: "hubspot", qbo: "quickbooks",
  sage: "sage_accounting", twilio: "twilio", whatsapp: "twilio",
  slack: "slack", gcal: "google_calendar", email: "sendgrid",
  shopify: "shopify", notion: "notion", sourcing: "brave_search",
})[actionType.split(".")[0]];

/** Nothing left this device until the first provider request. A validation or
 * configuration error before that point is safe to correct and retry, unlike
 * a failure after a request that may have been accepted. */
export async function executeConnectorAction(companyId, actionType, params, idempotencyKey) {
  const progress = { requests: 0, writes: 0, failed: null };
  try { return await runConnectorAction(companyId, actionType, params, idempotencyKey, progress); }
  catch (error) {
    // Nothing changed at the provider, so the step can be revised and run again: no request that writes went out (a
    // read, as a refund's look at its charge, changes nothing), or the only write never reached the provider (offline)
    // or was refused outright by it (review 32). Once a write stood, a later failure leaves it standing.
    const message = String(error?.message || '');
    const refused = /NOT_SENT:/.test(message) || /\bHTTP (400|401|403|404|422)\b/.test(message);
    const writeRefused = progress.writes === 1 && progress.failed?.error === error && progress.failed.write && refused;
    if ((progress.writes === 0 || writeRefused) && error && typeof error === 'object') error.beforeDispatch = true;
    throw error;
  }
}

/** Whether an action's executor moves money ("money"), or not ("none"), as it declares; undefined when it declares neither. */
export function movesOf(type) {
  for (const registry of [CONNECTOR_EXECUTORS, FINANCE_ACTIONS, OPERATIONAL_ACTIONS]) if (Object.hasOwn(registry, type)) return registry[type].moves;
  return Object.hasOwn(LOCAL_ACTIONS, type) ? LOCAL_ACTIONS[type] : undefined;
}

/** Every action type an executor carries out: the registry the approval card's tests walk. */
export const SUPPORTED_CONNECTOR_ACTIONS = new Set([
  ...Object.keys(CONNECTOR_EXECUTORS), ...Object.keys(FINANCE_ACTIONS), ...Object.keys(OPERATIONAL_ACTIONS), ...Object.keys(LOCAL_ACTIONS),
]);

/** The connector an executor's requests go through, by the prefix of its action type; null when none is known. */
export const connectorKindOf = (actionType) => actionConnector(String(actionType)) || null;

async function runConnectorAction(companyId, actionType, params, idempotencyKey, progress) {
  // An executor that does not say whether it moves money, or moves money without a reader of the amount it sends,
  // never runs: nothing leaves the device (review 30).
  const moves = movesOf(actionType);
  if (moves !== "money" && moves !== "none") throw new Error(`NOT_SENT: ${actionType} does not declare whether it moves money.`);
  if (moves === "money" && !Object.hasOwn(SENT_AMOUNT, actionType)) throw new Error(`NOT_SENT: ${actionType} moves money, and nothing reads the amount it would send.`);
  const kind = actionConnector(actionType);
  if (!kind) throw new Error(`No production executor is registered for ${actionType}`);
  if (!params.connectorId && ["stripe", "qonto"].includes(kind)) {
    const accounts = (await connectors.list(companyId)).filter(item => item.kind === kind && item.status === "active");
    if (accounts.length > 1) throw new Error(`Choose connectorId: multiple ${kind} accounts are connected`);
  }
  const connector = params.connectorId ? await connectors.get(companyId, params.connectorId) : await connectors.getByKind(companyId, kind);
  if (connector && connector.kind !== kind) throw new Error("Connector kind does not match action");
  if (!connector) throw new Error(`${kind} connector is not active`);
  // Each request is counted, and whether it writes: a GET reads and changes nothing (main/connectors/http.js).
  const call = async (spec) => {
    const write = (spec?.method || "GET").toUpperCase() !== "GET";
    progress.requests++; if (write) progress.writes++;
    try { return await connectors.request(companyId, connector, { ...spec, idempotencyKey }); }
    catch (error) { progress.failed = { error, write }; throw error; }
  };

  if (FINANCE_ACTIONS[actionType]) return executeFinanceAction(actionType, params, call, idempotencyKey);
  if (actionType === "sourcing.searchSuppliers") return searchSuppliers(params, call);

  const executor = CONNECTOR_EXECUTORS[actionType];
  if (!executor) throw new Error(`Production executor is not implemented for ${actionType}`);
  return executor.run({ actionType, params, call, connector, idempotencyKey, companyId });
}
