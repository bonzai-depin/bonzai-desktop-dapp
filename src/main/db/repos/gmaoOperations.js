/** Operational records share the company's local boundary, including maintenance ↔ purchasing. */
import * as casework from './gmaoCasework.js';
import { normalizeStatusPolicy, STATUS_UPDATE_CHANNELS } from "../../../shared/statusUpdates.js";
import { GAS_CONTRACT_TERMS, interventionProgress } from "../../../services/company/gmaoProcess.js";
import { v4 as uuid } from "uuid";
import { get } from "../connection.js";
import { owned, scopeInput } from "./gmaoIntegrity.js";
import * as gmao from "./gmao.js";
import { validatePricingProfile } from '../../../services/company/contractPricing.js';
import { dossierContext } from './gmaoMaintenance.js';
export const camel = (row) =>
  row
    ? Object.fromEntries(
        Object.entries(row).map(([k, v]) => [
          k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()),
          [
            "items",
            "settings",
            "receipt",
            "calculation",
            "metadata",
            "photo_refs",
            "measurements",
            "parts_used",
            "evidence",
          ].includes(k) && typeof v === "string"
            ? JSON.parse(v)
            : v,
        ]),
      )
    : null;
const all = (table, id) =>
  get()
    .db.prepare(
      `SELECT * FROM ${table} WHERE company_id = ? ORDER BY created_at DESC`,
    )
    .all(id)
    .map(camel);
export function operationsSnapshot(id) {
  return {
    clients: all("gmao_clients", id),
    serviceContracts: all("gmao_service_contracts", id),
    suppliers: all("gmao_suppliers", id),
    handoffs: all("gmao_handoffs", id),
    outbox: all("gmao_outbox", id),
  };
}
function save(table, companyId, input, fields) {
  scopeInput(table, companyId, input);
  if (!input.name?.trim()) throw new Error("Le nom est obligatoire.");
  const now = Date.now(),
    id = input.id || uuid(),
    existing = input.id ? owned(table, companyId, id) : {};
  const row = {
    id,
    company_id: companyId,
    ...fields,
    created_at: existing.created_at || now,
    updated_at: now,
  };
  const keys = Object.keys(row);
  get()
    .db.prepare(
      `INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map((k) => "@" + k).join(",")}) ON CONFLICT(id) DO UPDATE SET ${keys
        .filter((k) => !["id", "company_id", "created_at"].includes(k))
        .map((k) => k + "=excluded." + k)
        .join(",")}`,
    )
    .run(row);
  return camel(owned(table, companyId, id));
}
/**
 * Who wrote a customer record (review 32). An agent's save keeps the values a person last entered as
 * `person_values`, which the company register still reads, so an agent's rewrite cannot make a disagreement with
 * another team's record go away; it is cited as an agent's. Any other save (the form, intake confirmed by the owner)
 * is a person's, and the values are theirs again.
 */
function personValuesOf(old) {
  if (!old) return null;
  if (old.written_by === "agent") return old.person_values ?? null;
  return JSON.stringify({ name: old.name, contactName: old.contact_name, email: old.email, phone: old.phone, address: old.address, active: old.active !== 0 });
}
export function saveClient(id, input = {}) {
  const byAgent = input.writtenByAgent === true;
  // Read without refusing: `save` refuses a record of another team in its own words.
  const old = input.id ? get().db.prepare("SELECT * FROM gmao_clients WHERE id = ? AND company_id = ?").get(input.id, id) : null;
  // The mark is written when it changes: an agent's save sets it, a person's save clears one an agent left.
  const mark = byAgent ? { written_by: "agent", person_values: personValuesOf(old) } : old?.written_by ? { written_by: null, person_values: null } : {};
  return save("gmao_clients", id, input, {
    name: input.name?.trim(),
    contact_name: input.contactName || null,
    email: input.email || null,
    phone: input.phone || null,
    address: input.address || null,
    active: input.active === false ? 0 : 1,
    ...mark,
  });
}
export function saveServiceContract(id, input = {}) {
  owned("gmao_clients", id, input.clientId);
  for (const key of ["startsAt", "endsAt"])
    if (input[key] != null && (!Number.isFinite(input[key]) || input[key] <= 0))
      throw new Error("Dates du contrat invalides.");
  if (input.startsAt && input.endsAt && input.endsAt < input.startsAt)
    throw new Error("La fin du contrat doit suivre son début.");
  if (input.id) {
    const previous = owned("gmao_service_contracts", id, input.id);
    if (previous.client_id !== input.clientId)
      throw new Error("Le client d’un contrat existant ne peut pas changer.");
  }
  for (const policy of Object.values(input.settings?.sla || {}))
    for (const key of [
      "interventionHours",
      "restorationHours",
      "maxDowntimeHours",
    ])
      if (
        policy[key] != null &&
        (!Number.isFinite(policy[key]) || policy[key] < 0)
      )
        throw new Error("Délai contractuel invalide.");
  if (input.settings?.gasFranchise) {
    const profile = input.settings.gasFranchise;
    if (!['ST3','ST4'].includes(profile.technicalSection) || !String(profile.validatedBy || '').trim() || input.gasValidated !== true) throw new Error('Validez les conditions de franchise gaz, leur section et le responsable de validation.');
    input = {...input, settings:{...input.settings, gasFranchise:{...GAS_CONTRACT_TERMS, technicalSection:profile.technicalSection, validatedBy:profile.validatedBy.trim(), validatedAt:Date.now()}}};
  }
  // A standing approval covers plain status messages to the client's recorded
  // address only. It is given by a named person and restarts when it changes.
  if (input.settings?.statusMail?.auto) {
    const policy = normalizeStatusPolicy(input.settings.statusMail);
    const stored = input.id ? JSON.parse(owned("gmao_service_contracts", id, input.id).settings || "{}").statusMail : null;
    const previous = stored?.auto ? normalizeStatusPolicy(stored) : null;
    const scope = (p) => JSON.stringify([p.channels, p.events, p.sender, p.smsSender, p.approvedBy]);
    const same = previous && scope(previous) === scope(policy);
    if (!policy.channels.length || !policy.events.length) throw new Error("Choisissez au moins un canal et un moment à annoncer.");
    if (!policy.approvedBy) throw new Error("Indiquez le responsable qui autorise les messages d’état.");
    if (policy.channels.includes("email") && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(policy.sender)) throw new Error("Indiquez l’adresse d’expédition des messages d’état.");
    if (policy.channels.includes("sms") && !/^\+[1-9]\d{7,14}$/.test(policy.smsSender)) throw new Error("Indiquez le numéro d’expédition des SMS au format international (+…).");
    // A channel can only be approved when the team has its connector.
    for (const channel of policy.channels)
      if (!get().db.prepare("SELECT 1 FROM connectors WHERE company_id=? AND kind=? AND status='active'").get(id, STATUS_UPDATE_CHANNELS[channel]))
        throw new Error(channel === "sms" ? "Configurez le compte SMS (Twilio) avant d’autoriser ce canal." : "Configurez le compte email (SendGrid) avant d’autoriser ce canal.");
    if (!same && input.statusMailValidated !== true) throw new Error("Confirmez l’envoi automatique des messages d’état au client.");
    input = { ...input, settings: { ...input.settings, statusMail: { ...policy, approvedAt: same ? previous.approvedAt : Date.now() } } };
  } else if (input.settings?.statusMail) {
    const { statusMail, ...rest } = input.settings;
    input = { ...input, settings: rest };
  }
  if (input.settings?.pricingProfile) input = { ...input, settings: { ...input.settings,
    pricingProfile: validatePricingProfile(input.settings.pricingProfile, { confirmed: input.pricingValidated === true }),
  } };
  const vat = Number(input.vatRate ?? 0);
  if (!Number.isFinite(vat) || vat < 0 || vat > 100)
    throw new Error("TVA invalide.");
  return save("gmao_service_contracts", id, input, {
    client_id: input.clientId,
    name: input.name?.trim(),
    reference: input.reference || null,
    starts_at: input.startsAt || null,
    ends_at: input.endsAt || null,
    vat_rate: vat,
    currency: input.currency || "EUR",
    settings: JSON.stringify(input.settings || {}),
  });
}
export function saveSupplier(id, input = {}) {
  return save("gmao_suppliers", id, input, {
    name: input.name?.trim(),
    email: input.email || null,
    phone: input.phone || null,
    reference: input.reference || null,
    notes: input.notes || null,
  });
}
export function acknowledgeHandoff(companyId, id, input = {}) {
  const row = owned("gmao_handoffs", companyId, id);
  if (row.status === "completed") return camel(row);
  if (!String(input.responsible || "").trim())
    throw new Error("Identifiez le responsable achats.");
  get()
    .db.prepare(
      "UPDATE gmao_handoffs SET status = 'acknowledged', responsible = ?, note = ?, updated_at = ? WHERE id = ?",
    )
    .run(input.responsible.trim(), input.note || null, Date.now(), id);
  get()
    .db.prepare("UPDATE gmao_procurements SET responsible = ? WHERE id = ?")
    .run(input.responsible.trim(), row.procurement_id);
  gmao.addEvent(companyId, row.work_order_id, {
    eventType: "purchasing_acknowledged",
    actorName: input.responsible,
    note: "Demande prise en charge par les achats",
    evidence: { handoffId: id, procurementId: row.procurement_id },
  });
  return camel(owned("gmao_handoffs", companyId, id));
}
export function getDossier(companyId, reference) {
  const db = get().db;
  const rows = db
    .prepare(
      "SELECT id FROM gmao_work_orders WHERE company_id = ? AND (id = ? OR work_order_number = ? OR client_oi_number = ?)",
    )
    .all(companyId, reference, reference, reference);
  if (rows.length !== 1)
    throw new Error(
      rows.length
        ? "Référence ambiguë : précisez le numéro interne de l’intervention."
        : "Intervention introuvable.",
    );
  const workOrder = gmao.getWorkOrder(companyId, rows[0].id),
    site = camel(owned("gmao_sites", companyId, workOrder.siteId));
  const related = {};
  for (const [key, table] of Object.entries({
    events: "gmao_work_order_events",
    documents: "gmao_documents",
    quotes: "gmao_quotes",
    invoices: "gmao_invoices",
    procurements: "gmao_procurements",
    attachments: "gmao_attachment_sheets",
    handoffs: "gmao_handoffs",
    outbox: "gmao_outbox",
  }))
    related[key] = db
      .prepare(
        `SELECT * FROM ${table} WHERE company_id = ? AND work_order_id = ?`,
      )
      .all(companyId, workOrder.id)
      .map(camel);
  const fieldEvidence=casework.snapshot(companyId,{workOrderId:workOrder.id});
  const serializedEvidence=JSON.stringify(fieldEvidence.records);
  return {
    workOrder,
    site,
    client: site.clientId
      ? camel(owned("gmao_clients", companyId, site.clientId))
      : null,
    asset: workOrder.assetId
      ? camel(owned("gmao_assets", companyId, workOrder.assetId))
      : null,
    ...related,
    casework: fieldEvidence,
    relatedAssets: db.prepare('SELECT id,asset_code,serial_number FROM gmao_assets WHERE company_id=?').all(companyId).filter(a=>serializedEvidence.includes(a.id)).map(camel),
    maintenance: dossierContext(companyId, workOrder),
    process: interventionProgress(workOrder, { ...related, casework: fieldEvidence }),
  };
}
export function searchWorkOrders(companyId, input = {}) {
  const query = String(input.query || "").slice(0, 200),
    limit = Math.min(100, Math.max(1, Number(input.limit) || 30));
  const rows = get()
    .db.prepare(
      `SELECT w.*, s.name AS site_name, s.client_id, c.name AS client_name FROM gmao_work_orders w JOIN gmao_sites s ON s.id=w.site_id LEFT JOIN gmao_clients c ON c.id=s.client_id WHERE w.company_id=? AND (?='' OR s.client_id=?) AND (?='' OR w.status=?) AND (w.work_order_number LIKE ? OR COALESCE(w.client_oi_number,'') LIKE ? OR w.title LIKE ? OR s.name LIKE ? OR c.name LIKE ?) ORDER BY w.reported_at DESC LIMIT ?`,
    )
    .all(
      companyId,
      input.clientId || "",
      input.clientId || "",
      input.status || "",
      input.status || "",
      ...Array(5).fill("%" + query + "%"),
      limit + 1,
    );
  return {
    results: rows.slice(0, limit).map(camel),
    hasMore: rows.length > limit,
  };
}
export function saveOutbox(companyId, input = {}) {
  scopeInput("gmao_outbox", companyId, input);
  const db = get().db,
    now = Date.now(),
    existing = input.id ? owned("gmao_outbox", companyId, input.id) : null;
  if (existing && !["draft", "failed"].includes(existing.status))
    throw new Error(
      "Ce message est verrouillé : conservez son reçu et créez un nouveau brouillon.",
    );
  if (existing && input.workOrderId !== existing.work_order_id)
    throw new Error("Un message ne peut pas changer de dossier.");
  const channel = input.channel || "email",
    recipient = String(input.recipient || "").trim(),
    sender = String(input.sender || "").trim();
  const valid =
    channel === "email"
      ? (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)
      : (v) => /^\+[1-9]\d{7,14}$/.test(v);
  if (
    !["email", "sms"].includes(channel) ||
    !valid(recipient) ||
    !valid(sender)
  )
    throw new Error(
      channel === "sms"
        ? "Numéros expéditeur et destinataire au format international (+…)."
        : "Adresses expéditeur et destinataire invalides.",
    );
  if (!String(input.message || "").trim())
    throw new Error("Le message est vide.");
  if (channel === "sms" && input.documentId)
    throw new Error(
      "Les PDF se joignent aux emails ; le SMS contient uniquement le texte validé.",
    );
  owned("gmao_work_orders", companyId, input.workOrderId);
  const document = input.documentId
    ? owned("gmao_documents", companyId, input.documentId)
    : null;
  if (
    document &&
    (!document.blob_id || document.work_order_id !== input.workOrderId)
  )
    throw new Error(
      "Joignez une version locale du document de cette intervention.",
    );
  const notification = input.notificationId ? owned('gmao_customer_notifications', companyId, input.notificationId) : null;
  if (notification && notification.work_order_id !== input.workOrderId) throw new Error('La notification appartient à une autre intervention.');
  const key = existing?.request_key || (notification ? 'notification-' + notification.id : input.requestKey) || uuid();
  const duplicate = db
    .prepare("SELECT * FROM gmao_outbox WHERE company_id=? AND request_key=?")
    .get(companyId, key);
  if (!existing && duplicate) return camel(duplicate);
  const id = existing?.id || uuid();
  db.prepare(
    `INSERT INTO gmao_outbox(id,company_id,work_order_id,document_id,channel,recipient,sender,subject,message,status,revision,request_key,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,'draft',?,?,?,?) ON CONFLICT(id) DO UPDATE SET document_id=excluded.document_id,channel=excluded.channel,recipient=excluded.recipient,sender=excluded.sender,subject=excluded.subject,message=excluded.message,status='draft',revision=excluded.revision,approved_revision=NULL,approved_at=NULL,error=NULL,updated_at=excluded.updated_at`,
  ).run(
    id,
    companyId,
    input.workOrderId,
    input.documentId || null,
    channel,
    recipient,
    sender,
    String(input.subject || "Intervention").trim(),
    input.message,
    (existing?.revision || 0) + 1,
    key,
    existing?.created_at || now,
    now,
  );
  if (notification) db.prepare("UPDATE gmao_customer_notifications SET delivery_status='prepared', metadata=?,updated_at=? WHERE id=?").run(JSON.stringify({...JSON.parse(notification.metadata || '{}'),outboxId:id}),now,notification.id);
  // Rows queued twice for the same state of the same job are one thing to tell the client: once it
  // is prepared, its twins are settled with it (kept, and pointed at the same message), so none is
  // left to be prepared or sent again.
  if (notification) {
    const state = JSON.parse(notification.metadata || '{}').status;
    for (const twin of db.prepare("SELECT id, metadata FROM gmao_customer_notifications WHERE company_id=? AND work_order_id=? AND delivery_status='ready' AND id<>? AND channel=? AND subject=? AND COALESCE(recipient,'')=COALESCE(?, '')").all(companyId, notification.work_order_id, notification.id, notification.channel, notification.subject, notification.recipient)) {
      const meta = JSON.parse(twin.metadata || '{}');
      if (meta.status !== state) continue;
      db.prepare("UPDATE gmao_customer_notifications SET delivery_status='prepared', metadata=?, updated_at=? WHERE id=?").run(JSON.stringify({ ...meta, outboxId: id, duplicateOf: notification.id }), now, twin.id);
    }
  }
  return camel(owned("gmao_outbox", companyId, id));
}
export function recoverOutbox() {
  return get()
    .db.prepare(
      // The cause is kept beside the sentence, so that the screen can say it in the owner's language (review 75-A).
      // A receipt that is not JSON is replaced, never left to stop the app's start (this runs before the handlers).
      "UPDATE gmao_outbox SET status='unknown', error='Envoi interrompu : vérifiez le fournisseur avant toute nouvelle tentative.', receipt=json_set(CASE WHEN json_valid(receipt) THEN receipt ELSE '{}' END,'$.failure',json('{\"cause\":\"stopped\"}')), updated_at=? WHERE status='submitting'",
    )
    .run(Date.now()).changes;
}
/**
 * What a message that left takes with it: the quote or the invoice it carried is sent, and its work order says so.
 * Called when the provider takes the message, and when the owner states that a message of unknown result did leave.
 */
export function carriedSent(companyId, row) {
  if (!row.document_id) return;
  const { db } = get(), doc = owned("gmao_documents", companyId, row.document_id), meta = JSON.parse(doc.metadata || "{}"), now = Date.now();
  if (meta.kind === "quote") {
    db.prepare("UPDATE gmao_quotes SET status='sent',sent_at=?,updated_at=? WHERE id=? AND company_id=? AND status='draft'").run(now, now, meta.recordId, companyId);
    const latest = db.prepare("SELECT id FROM gmao_quotes WHERE company_id=? AND work_order_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1").get(companyId, row.work_order_id);
    if (latest?.id === meta.recordId) db.prepare("UPDATE gmao_work_orders SET quote_status='sent',updated_at=? WHERE id=? AND quote_status='draft'").run(now, row.work_order_id);
  }
  if (meta.kind === "invoice") {
    db.prepare("UPDATE gmao_invoices SET status='sent',sent_at=?,updated_at=? WHERE id=? AND company_id=? AND status='draft'").run(now, now, meta.recordId, companyId);
    db.prepare("UPDATE gmao_work_orders SET billing_status='invoice_sent' WHERE id=?").run(row.work_order_id);
  }
}
export function resolveOutbox(companyId, id, input = {}) {
  const row = owned("gmao_outbox", companyId, id);
  if (row.status !== "unknown")
    throw new Error(
      "Seul un résultat incertain peut être rapproché manuellement.",
    );
  if (
    !["submitted", "failed"].includes(input.status) ||
    !String(input.evidence || "").trim()
  )
    throw new Error("Indiquez le résultat vérifié et sa preuve fournisseur.");
  // It is the owner's statement, not the provider's: it is kept and journalled under their name (review 75-C). The
  // provider's receipt is kept when they have one; a message checked with the client has none, and is not left
  // "to check" for ever for the lack of it.
  const statedBy = String(input.statedBy || "").trim().slice(0, 120);
  if (!statedBy) throw new Error("Indiquez votre nom : ce résultat est votre déclaration.");
  const { db } = get(), now = Date.now(), left = input.status === "submitted";
  const { failure: _was, ...kept } = JSON.parse(row.receipt || "{}");
  db.transaction(() => {
    db.prepare("UPDATE gmao_outbox SET status=?,provider_id=?,receipt=?,error=?,submitted_at=CASE WHEN ?=1 THEN COALESCE(submitted_at,?) ELSE submitted_at END,approved_revision=NULL,updated_at=? WHERE id=?").run(
      input.status,
      String(input.providerId || "").trim() || null,
      JSON.stringify({ ...kept, manuallyReconciled: true, evidence: input.evidence, statedBy, statedAt: now, ...(left ? {} : { failure: { cause: "stated_unsent", by: statedBy } }) }),
      left ? null : `Vérifié par ${statedBy} : il n’est pas parti. Vous pouvez le renvoyer.`,
      left ? 1 : 0, now, now, id,
    );
    // Said to have left, it takes with it what it carried, as a message the provider took does.
    if (left) carriedSent(companyId, row);
    gmao.addEvent(companyId, row.work_order_id, {
      eventType: "delivery_reconciled",
      actorRole: "Owner",
      actorName: statedBy,
      note: input.evidence,
      evidence: { outboxId: id, status: input.status, channel: row.channel, recipient: row.recipient, statedBy },
    });
  })();
  return camel(owned("gmao_outbox", companyId, id));
}
