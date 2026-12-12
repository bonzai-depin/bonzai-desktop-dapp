/**
 * A maintenance dossier handed to another team for a quote or an invoice. The sending team
 * shares one work order by an explicit request; the receiving team reads only that dossier,
 * accepts it into its own records, and every later outcome returns to the work order.
 */
import { get } from "../connection.js";
import * as teams from "./teamCommunication.js";
import * as casework from "./gmaoCasework.js";
import * as gmao from "./gmao.js";
import * as billing from "./companyBilling.js";
import * as sales from "./companySales.js";
import { saveClient } from "./gmaoOperations.js";

const db = () => get().db;
const norm = (v) => String(v ?? "").normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase();
export const DOSSIER_PURPOSES = Object.freeze({
  invoice: { role: ["BillingController", "CFO", "AccountingSpecialist", "CEO"], label: ["Invoice request", "Demande de facturation"] },
  quote: { role: ["BusinessDevelopment", "SalesManager", "CEO"], label: ["Quote request", "Demande de devis"] },
});

/** What the receiving team may see: the dossier's identity, place, client and declared chain. */
export function sharedDossier(sourceId, workOrderId) {
  const order = db()
    .prepare(
      `SELECT w.id,w.work_order_number,w.client_oi_number,w.title,w.description,w.status,w.type,w.priority,
        w.location_detail,w.predicted_category,w.requester_name,w.received_at,w.completed_at,w.purchase_order,
        w.service_acceptance_reference,w.quote_status,w.billing_status,
        s.name AS site_name,s.trigram AS site_trigram,s.address AS site_address,
        c.name AS client_name,c.email AS client_email,c.address AS client_address
       FROM gmao_work_orders w JOIN gmao_sites s ON s.id=w.site_id LEFT JOIN gmao_clients c ON c.id=s.client_id
       WHERE w.id=? AND w.company_id=?`,
    )
    .get(workOrderId, sourceId);
  if (!order) throw new Error("The shared work order is no longer available.");
  const records = casework.snapshot(sourceId, { workOrderId }).records;
  const declared = records.filter((r) => r.kind === "register");
  const archive = records.filter((r) => r.kind === "archive").flatMap((r) => r.documents || []);
  const lines = [...declared, ...archive.map((d) => d.register).filter(Boolean)];
  const pick = (key) => lines.map((l) => l[key]).find((v) => v != null && v !== "") ?? null;
  return {
    workOrderId: order.id,
    workOrderNumber: order.work_order_number,
    clientOrderNumber: order.client_oi_number,
    title: order.title,
    description: order.description,
    status: order.status,
    type: order.type,
    receivedAt: order.received_at,
    completedAt: order.completed_at,
    location: order.location_detail,
    category: order.predicted_category,
    contact: order.requester_name,
    site: { name: order.site_name, trigram: order.site_trigram, address: order.site_address },
    client: { name: order.client_name, email: order.client_email, address: order.client_address },
    // Evidence recorded in the work order by its own gates.
    recorded: {
      purchaseOrder: order.purchase_order,
      serviceAcceptance: order.service_acceptance_reference,
      quoteStatus: order.quote_status,
      billingStatus: order.billing_status,
    },
    // Typed in a register: to be checked against documents before any amount is issued.
    declared: {
      stage: pick("stage"),
      quoteNumber: pick("quoteNumber"),
      purchaseOrder: pick("purchaseOrder"),
      serviceAcceptance: pick("serviceAcceptance"),
      invoiceNumber: pick("invoiceNumber"),
      amountExclTaxCents: pick("amountExclTaxCents"),
      taxCents: pick("taxCents"),
      amountInclTaxCents: pick("amountInclTaxCents"),
      visitedOn: [...new Set(lines.flatMap((l) => l.visitedOn || []))].sort(),
      technicians: [...new Set(lines.flatMap((l) => l.technicians || []))],
      work: lines.map((l) => l.work).filter(Boolean),
    },
    references: records.filter((r) => r.kind === "reference").map((r) => ({ type: r.type, value: r.value, issuer: r.issuer, year: r.year })),
    equipment: records.filter((r) => r.kind === "equipment").map((r) => ({ label: r.label, building: r.building, task: r.task, outcome: r.outcome })),
  };
}

/** The sending team asks another team to quote or invoice one of its own work orders. */
export function requestDossier(companyId, input = {}, actor = {}) {
  return db().transaction(() => {
    const purpose = DOSSIER_PURPOSES[input.purpose];
    if (!purpose) throw new Error("Choose a quote or an invoice request.");
    const dossier = sharedDossier(companyId, input.workOrderId);
    const target = teams.directory(companyId).find((t) => t.id === input.targetTeamId);
    if (!target) throw new Error("Choose a different team.");
    const role = input.targetRole || purpose.role.find((r) => target.roles.includes(r)) || target.roles[0];
    if (!role) throw new Error("Choose an assigned member of the receiving team.");
    const number = dossier.clientOrderNumber || dossier.workOrderNumber;
    // One request per dossier, purpose and team: asking again returns the same conversation.
    const key = `dossier:${input.purpose}:${dossier.workOrderId}:${target.id}`;
    const sent = db()
      .prepare("SELECT id FROM team_threads WHERE source_company_id=? AND request_key=?")
      .get(companyId, key);
    if (sent) return teams.read(companyId, sent.id);
    const amount = dossier.declared.amountExclTaxCents;
    const body = [
      input.purpose === "invoice"
        ? "Invoice request / Demande de facturation"
        : "Quote request / Demande de devis",
      `${number} — ${dossier.title}`,
      dossier.client.name && `Client: ${dossier.client.name}`,
      `Site: ${dossier.site.name}${dossier.location ? ` — ${dossier.location}` : ""}`,
      amount != null && `Declared amount excl. tax / Montant HT déclaré: EUR ${amount / 100}`,
      String(input.note || "").trim(),
      input.purpose === "invoice"
        ? "Read the dossier with team.readDossier, check the quote, purchase order and service acceptance against their documents, then team.acceptDossier creates a draft invoice in this team. Nothing is issued or sent without its own approval."
        : "Read the dossier with team.readDossier, then team.acceptDossier opens a customer opportunity in this team. Prepare the quote; nothing is sent without approval.",
    ]
      .filter(Boolean)
      .join("\n");
    const thread = teams.request(
      companyId,
      {
        targetTeamId: target.id,
        targetRole: role,
        subject: `${purpose.label[1]} — ${number}`.slice(0, 200),
        body,
        requestKey: key,
        dossier: { workOrderId: dossier.workOrderId, purpose: input.purpose },
      },
      actor,
    );
    gmao.addEvent(companyId, dossier.workOrderId, {
      id: `team-request:${thread.id}`,
      eventType: "team_request",
      actorRole: actor.role || "owner",
      note: `${purpose.label[1]} transmise à l’équipe ${target.name}.`,
      evidence: { conversationId: thread.id, purpose: input.purpose, targetTeamId: target.id },
    });
    return thread;
  })();
}

function dossierThread(companyId, conversationId) {
  const thread = teams.read(companyId, conversationId);
  if (!thread.context.workOrderId || !thread.context.purpose)
    throw new Error("No maintenance dossier is shared in this conversation.");
  return thread;
}
export function readDossier(companyId, conversationId) {
  const thread = dossierThread(companyId, conversationId);
  return {
    conversationId: thread.id,
    purpose: thread.context.purpose,
    sourceTeam: thread.source_team_name,
    accepted: thread.context.accepted || null,
    outcomes: thread.context.outcomes || [],
    dossier: sharedDossier(thread.source_company_id, thread.context.workOrderId),
  };
}
const saveContext = (thread, context) =>
  db().prepare("UPDATE team_threads SET context=? WHERE id=?").run(JSON.stringify(context), thread.id);

/** Dossier requests waiting for this team, and those it sent, with their latest outcome. */
export function listDossiers(companyId) {
  return teams
    .list(companyId)
    .filter((t) => !t.archived && t.context?.workOrderId && t.context?.purpose)
    .map((t) => ({
      conversationId: t.id,
      direction: t.target_company_id === companyId ? "incoming" : "outgoing",
      purpose: t.context.purpose,
      subject: t.subject,
      team: t.target_company_id === companyId ? t.source_team_name : t.target_team_name,
      workOrderId: t.target_company_id === companyId ? null : t.context.workOrderId,
      accepted: t.context.accepted || null,
      outcome: (t.context.outcomes || []).at(-1) || null,
      createdAt: t.created_at,
    }));
}

/** Whether a member of the team acts, and not the owner: the same reading as the conversation's `identity`. */
const byAgent = (actor) => Boolean(actor?.role) && actor.role !== "owner";
/** The receiving team takes the dossier into its own records: a draft invoice or an opportunity. */
export function acceptDossier(companyId, input = {}, actor = {}) {
  return db().transaction(() => {
    if (input.confirmed !== true) throw new Error("Confirm the dossier before accepting it.");
    const thread = dossierThread(companyId, input.conversationId);
    if (thread.target_company_id !== companyId) throw new Error("Only the receiving team can accept this dossier.");
    if (thread.context.accepted) return thread.context.accepted;
    const dossier = sharedDossier(thread.source_company_id, thread.context.workOrderId),
      number = dossier.clientOrderNumber || dossier.workOrderNumber,
      link = { conversationId: thread.id, sourceTeam: thread.source_team_name, workOrderNumber: number };
    let accepted;
    if (thread.context.purpose === "invoice") {
      // The customer must exist in the billing team: reuse an exact name, else create it from the dossier.
      const clients = db().prepare("SELECT id,name FROM gmao_clients WHERE company_id=?").all(companyId);
      const client = input.clientId
        ? clients.find((c) => c.id === input.clientId)
        : clients.find((c) => norm(c.name) === norm(dossier.client.name)) ||
          (dossier.client.name
            ? // Created by whoever accepts: a team's agent leaves its mark, so the register cites the customer as an
              // agent's and what it wrote cannot settle a disagreement with a person's record (review 34).
              saveClient(companyId, { name: dossier.client.name, email: dossier.client.email || undefined, address: dossier.client.address || undefined, writtenByAgent: byAgent(actor) })
            : null);
      if (!client) throw new Error("Choose the customer to invoice in this team.");
      const excl = input.amountExclTaxCents ?? dossier.declared.amountExclTaxCents ?? 0,
        tax = dossier.declared.taxCents,
        // The rate is the one given, else the one the dossier's declared tax implies. With neither, none is passed
        // and the invoice is refused: a draft is never made at 0 % because nobody said the rate.
        vatRate = input.vatRate ?? (excl > 0 && tax != null ? Math.round((tax / excl) * 1000) / 10 : undefined);
      const invoice = billing.saveInvoice(companyId, {
        clientId: client.id,
        kind: "standalone",
        lines: [
          {
            description: `${number} — ${dossier.title}`.slice(0, 300),
            quantity: 1,
            unitCents: excl,
            vatRate,
          },
        ],
        notes: [
          `Dossier ${number} — ${thread.source_team_name}.`,
          dossier.declared.quoteNumber && `Devis déclaré : ${dossier.declared.quoteNumber}`,
          (dossier.recorded.purchaseOrder || dossier.declared.purchaseOrder) && `Bon de commande : ${dossier.recorded.purchaseOrder || `${dossier.declared.purchaseOrder} (déclaré)`}`,
          (dossier.recorded.serviceAcceptance || dossier.declared.serviceAcceptance) && `Service fait : ${dossier.recorded.serviceAcceptance || `${dossier.declared.serviceAcceptance} (déclaré)`}`,
          "Montant repris du registre : à vérifier sur les pièces avant validation.",
        ]
          .filter(Boolean)
          .join("\n"),
        teamRequest: link,
      });
      accepted = { type: "invoice", id: invoice.id };
    } else {
      const record = sales.saveRecord(companyId, {
        type: "opportunity",
        stage: "enquiry",
        title: `${number} — ${dossier.title}`.slice(0, 200),
        customer: dossier.client.name || dossier.site.name,
        scope: [dossier.description, dossier.location && `Lieu : ${dossier.location}`, ...dossier.declared.work].filter(Boolean).join("\n").slice(0, 20000) || dossier.title,
      });
      sales.linkTeamRequest(companyId, record.id, link);
      accepted = { type: "sales", id: record.id };
    }
    saveContext(thread, { ...thread.context, accepted });
    reportOutcome(companyId, thread.id, {
      status: "accepted_by_team",
      reference: accepted.id,
      note:
        accepted.type === "invoice"
          ? "Draft invoice created / Brouillon de facture créé"
          : "Opportunity opened / Dossier commercial ouvert",
    }, actor);
    return accepted;
  })();
}

const OUTCOMES = {
  accepted_by_team: "Dossier pris en charge",
  quote_prepared: "Devis préparé",
  quote_accepted: "Devis accepté par le client",
  quote_lost: "Devis refusé ou perdu",
  invoice_draft: "Brouillon de facture mis à jour",
  invoice_validated: "Facture validée",
  invoice_submitted: "Facture transmise au client",
  invoice_accepted: "Facture acceptée",
  invoice_rejected: "Facture rejetée",
  invoice_paid: "Facture réglée",
};
/**
 * Returns a result to the dossier it came from: a line in the shared conversation and an event
 * on the work order. The work order's own evidence gates are not bypassed.
 */
export function reportOutcome(companyId, conversationId, outcome = {}, actor = {}) {
  const thread = dossierThread(companyId, conversationId);
  if (thread.target_company_id !== companyId) throw new Error("Only the receiving team reports an outcome.");
  if (!OUTCOMES[outcome.status]) throw new Error("Unknown dossier outcome.");
  const entry = {
    status: outcome.status,
    reference: outcome.reference ? String(outcome.reference).slice(0, 120) : null,
    amountCents: Number.isSafeInteger(outcome.amountCents) ? outcome.amountCents : null,
    note: outcome.note ? String(outcome.note).slice(0, 1000) : null,
    at: Date.now(),
  };
  const key = `dossier-outcome:${thread.id}:${entry.status}:${entry.reference || ""}:${entry.amountCents ?? ""}`;
  if ((thread.context.outcomes || []).some((o) => o.key === key)) return entry;
  const current = teams.read(companyId, conversationId).context;
  saveContext(thread, { ...current, outcomes: [...(current.outcomes || []), { ...entry, key }].slice(-50) });
  const text = [
    `${OUTCOMES[entry.status]}`,
    entry.reference && `Référence : ${entry.reference}`,
    entry.amountCents != null && `Montant : EUR ${entry.amountCents / 100}`,
    entry.note,
  ]
    .filter(Boolean)
    .join("\n");
  teams.reply(companyId, { conversationId: thread.id, body: text, requestKey: key }, actor);
  gmao.addEvent(thread.source_company_id, thread.context.workOrderId, {
    eventType: "team_update",
    actorRole: `${thread.target_team_name} · ${actor.role || "owner"}`,
    note: text,
    evidence: { conversationId: thread.id, ...entry },
  });
  return entry;
}

/** Called by the billing and sales repositories whenever a linked record changes state. */
export function recordLinkedOutcome(companyId, link, outcome) {
  if (!link?.conversationId) return;
  try {
    reportOutcome(companyId, link.conversationId, outcome);
  } catch {
    // The conversation may have been archived with its team: the local record still saves.
  }
}
