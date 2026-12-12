import { get } from "../db/connection.js";
import { owned } from "../db/repos/gmaoIntegrity.js";
import { camel, carriedSent, getDossier, saveOutbox } from "../db/repos/gmaoOperations.js";
import * as gmao from "../db/repos/gmao.js";
import * as blobs from "../db/blobs.js";
import { documentHtml } from "../../services/company/gmaoDocuments.js";
import crypto from "node:crypto";
import { normalizeStatusPolicy, statusUpdateEvent, STATUS_UPDATE_CHANNELS } from "../../shared/statusUpdates.js";
const grounded = (n) => { try { return JSON.parse(n.metadata || "{}").grounded; } catch { return undefined; } };
// A notice the owner's own import queued waits for them in the outbox (review 32): it never leaves by itself.
const heldForOwner = (n) => { try { return !!JSON.parse(n.metadata || "{}").held; } catch { return true; } };
const inFlight = new Set();
const messageLocks = new Set();
const statusRuns = new Set();
// A message sent under a standing approval is attempted once per app session.
const attempted = new Set();
// A provider's answer that refuses the message (4xx, a timeout apart): nothing left. Any other settles nothing.
const refusedBy = (err) => err?.status >= 400 && err.status < 500 && err.status !== 408;
// What the owner is told when a message does not go out. A refusal names what to do: check the key or the sender,
// or, at 429, wait, since the provider is limiting the sendings. An answer that settles nothing (5xx, 408) is not
// called a refusal: the provider may have taken the message, so it is checked there before anything is sent again.
const publicError = (err) =>
  !err?.status
    ? "La connexion a été interrompue. Vérifiez le fournisseur avant de réessayer."
    : err.status === 429
      ? "Le fournisseur limite les envois pour le moment (HTTP 429). Rien n’est parti : réessayez plus tard."
      : refusedBy(err)
        ? `Le fournisseur a refusé la demande (HTTP ${err.status}). Vérifiez sa configuration.`
        : `Le fournisseur n’a pas confirmé l’envoi (HTTP ${err.status}). Vérifiez auprès de lui avant tout nouvel envoi.`;
// The same, as a word the screen turns into the owner's language (review 75-A). The sentence above stays on the
// message for a reader with no screen (an export, a log); the cause and the provider's status are kept beside it.
const causeOf = (err) => !err?.status ? "interrupted" : err.status === 429 ? "limited" : refusedBy(err) ? "refused" : "unconfirmed";
function connector(companyId, kind) {
  const rows = get()
    .db.prepare(
      "SELECT * FROM connectors WHERE company_id=? AND kind=? AND status='active'",
    )
    .all(companyId, kind);
  if (rows.length !== 1)
    throw new Error(
      `Configurez un seul compte ${kind} actif pour les envois maintenance.`,
    );
  return rows[0];
}
export function createDeliveryService({ request, printPdf }) {
  async function generateDocument(companyId, input = {}) {
    const dossier = getDossier(companyId, input.workOrderId);
    const kind = input.kind || "intervention";
    const record =
      kind === "quote"
        ? camel(owned("gmao_quotes", companyId, input.recordId))
        : kind === "invoice"
          ? camel(owned("gmao_invoices", companyId, input.recordId))
          : dossier.workOrder;
    if (kind !== "intervention" && record.workOrderId !== dossier.workOrder.id)
      throw new Error("Ce document appartient à une autre intervention.");
    const issuer = get()
      .db.prepare("SELECT name FROM companies WHERE id=?")
      .get(companyId)?.name;
    const html = documentHtml({ kind, record, dossier, issuer });
    const version = crypto.createHash("sha256").update(html).digest("hex");
    const existing = get()
      .db.prepare(
        "SELECT * FROM gmao_documents WHERE company_id=? AND work_order_id=? AND json_extract(metadata,'$.version')=?",
      )
      .get(companyId, dossier.workOrder.id, version);
    if (existing) return camel(existing);
    const bytes = await printPdf(html);
    const concurrent = get()
      .db.prepare(
        "SELECT * FROM gmao_documents WHERE company_id=? AND work_order_id=? AND json_extract(metadata,'$.version')=?",
      )
      .get(companyId, dossier.workOrder.id, version);
    if (concurrent) return camel(concurrent);
    const blob = blobs.write(bytes, "pdf", {
      mimeType: "application/pdf",
      source: "gmao",
      sourceId: companyId,
    });
    const filename = `${record.quoteNumber || record.invoiceNumber || record.workOrderNumber}-${version.slice(0, 8)}.pdf`;
    return gmao.addDocument(companyId, {
      workOrderId: dossier.workOrder.id,
      siteId: dossier.site.id,
      category: kind,
      filename,
      mimeType: "application/pdf",
      blobId: blob.id,
      blobExt: "pdf",
      metadata: { version, kind, recordId: record.id },
    });
  }
  async function sendOutbox(companyId, id, approval = {}) {
    const db = get().db,
      row = owned("gmao_outbox", companyId, id);
    if (["submitted", "delivered"].includes(row.status)) return camel(row);
    if (inFlight.has(id) || row.status === "submitting")
      throw new Error("Envoi déjà en cours.");
    if (!["draft", "failed"].includes(row.status))
      throw new Error(
        "Vérifiez le résultat incertain avant tout nouvel envoi.",
      );
    if (approval.confirmed !== true || approval.revision !== row.revision)
      throw new Error(
        "Validez cette version exacte, son destinataire et sa pièce jointe.",
      );
    // A real sending is the owner's (review 75-C): it goes under a name, theirs on the screen, or the name of the
    // owner whose standing approval the team's pass goes under. The work order's journal names them on the attempt
    // that leaves and on the one that does not.
    const sentBy = String(approval.sentBy || "").trim().slice(0, 120);
    if (!sentBy) throw new Error("Indiquez votre nom : cet envoi part sous votre nom.");
    const actor = { actorRole: "Owner", actorName: sentBy };
    const conn = connector(
      companyId,
      row.channel === "email" ? "sendgrid" : "twilio",
    );
    const base = {
      companyId,
      connectorId: conn.id,
      connectorKind: conn.kind,
      accountIdentifier: conn.account_identifier,
    };
    let spec;
    if (row.channel === "email") {
      const payload = {
        personalizations: [{ to: [{ email: row.recipient }] }],
        from: { email: row.sender },
        subject: row.subject,
        content: [{ type: "text/plain", value: row.message }],
        custom_args: { bonzai_outbox_id: row.id },
      };
      if (row.document_id) {
        const doc = owned("gmao_documents", companyId, row.document_id);
        if (
          doc.work_order_id !== row.work_order_id ||
          !doc.blob_id ||
          !doc.blob_ext
        )
          throw new Error("Pièce jointe indisponible.");
        if (
          !/^[a-f0-9]{64}$/.test(doc.blob_id) ||
          !/^[a-z0-9]+$/i.test(doc.blob_ext)
        )
          throw new Error("Référence de fichier invalide.");
        const meta = JSON.parse(doc.metadata || "{}");
        if (["quote", "invoice"].includes(meta.kind)) {
          const current = camel(
            owned(
              meta.kind === "quote" ? "gmao_quotes" : "gmao_invoices",
              companyId,
              meta.recordId,
            ),
          );
          if (current.workOrderId !== row.work_order_id)
            throw new Error("Le document ne correspond plus au dossier.");
          const issuer = db
            .prepare("SELECT name FROM companies WHERE id=?")
            .get(companyId)?.name;
          const version = crypto
            .createHash("sha256")
            .update(
              documentHtml({
                kind: meta.kind,
                record: current,
                dossier: getDossier(companyId, row.work_order_id),
                issuer,
              }),
            )
            .digest("hex");
          if (version !== meta.version)
            throw new Error(
              "Les données ont changé. Générez et relisez le PDF actualisé avant l’envoi.",
            );
        }
        const bytes = blobs.read(doc.blob_id, doc.blob_ext);
        if (bytes.length > 20 * 1024 * 1024)
          throw new Error("La pièce jointe dépasse 20 Mo.");
        payload.attachments = [
          {
            content: bytes.toString("base64"),
            filename: doc.filename,
            type: doc.mime_type || "application/octet-stream",
            disposition: "attachment",
          },
        ];
      }
      spec = {
        url: "https://api.sendgrid.com/v3/mail/send",
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      };
    } else {
      if (!/^AC[a-f0-9]{32}$/i.test(conn.account_identifier || ""))
        throw new Error("Compte Twilio invalide.");
      spec = {
        url: `https://api.twilio.com/2010-04-01/Accounts/${conn.account_identifier}/Messages.json`,
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          To: row.recipient,
          From: row.sender,
          Body: row.message,
        }).toString(),
      };
    }
    // A provider without idempotency must never receive an automatic retry.
    inFlight.add(id);
    try {
      const changed = db
        .prepare(
          "UPDATE gmao_outbox SET status='submitting',approved_revision=?,approved_at=?,attempt_started_at=?,error=NULL,updated_at=? WHERE id=? AND revision=? AND status IN ('draft','failed')",
        )
        .run(
          row.revision,
          Date.now(),
          Date.now(),
          Date.now(),
          id,
          row.revision,
        ).changes;
      if (!changed) throw new Error("Le brouillon a changé. Relisez-le.");
      db.prepare("UPDATE gmao_outbox SET receipt=? WHERE id=?").run(
        JSON.stringify({ connectorId: conn.id, provider: conn.kind }),
        id,
      );
      let result;
      try {
        result = await request({
          ...base,
          ...spec,
          idempotencyKey: row.request_key,
        });
        if (result.status < 200 || result.status >= 300) {
          const error = new Error("Provider refused");
          error.status = result.status;
          throw error;
        }
      } catch (err) {
        const rejected = refusedBy(err), failure = { cause: causeOf(err), ...(err?.status ? { httpStatus: err.status } : {}) };
        db.transaction(() => {
          db.prepare(
            "UPDATE gmao_outbox SET status=?,error=?,receipt=?,updated_at=? WHERE id=?",
          ).run(
            rejected ? "failed" : "unknown",
            publicError(err),
            JSON.stringify({ connectorId: conn.id, provider: conn.kind, failure }),
            Date.now(),
            id,
          );
          // An attempt that did not go out is in the journal too: a message sent again is a new attempt, and the
          // work order shows each one, with its reason.
          gmao.addEvent(companyId, row.work_order_id, {
            eventType: "message_not_sent",
            ...actor,
            note: `${row.channel === "email" ? "Email" : "SMS"} à ${row.recipient} : ${publicError(err)}`,
            evidence: { outboxId: id, channel: row.channel, recipient: row.recipient, ...failure, ...(approval.standing ? { standing: true } : {}) },
          });
        })();
        throw new Error(publicError(err));
      }
      const providerId =
        row.channel === "email"
          ? result.headers?.["x-message-id"]
          : result.data?.sid;
      const providerStatus = result.data?.status || "accepted";
      db.transaction(() => {
        db.prepare(
          "UPDATE gmao_outbox SET status='submitted',provider_id=?,provider_status=?,receipt=?,submitted_at=?,updated_at=? WHERE id=?",
        ).run(
          providerId || null,
          providerStatus,
          JSON.stringify({
            connectorId: conn.id,
            provider: conn.kind,
            httpStatus: result.status,
            id: providerId || null,
            // A rehearsal against a local stand-in is never read as a delivery: the transport says so, and it is kept.
            ...(result.standIn ? { standIn: true } : {}),
          }),
          Date.now(),
          Date.now(),
          id,
        );
        carriedSent(companyId, row);
        gmao.addEvent(companyId, row.work_order_id, {
          eventType: "message_submitted",
          ...actor,
          note: `${row.channel === "email" ? "Email" : "SMS"} accepté pour envoi à ${row.recipient}`,
          evidence: {
            outboxId: id,
            providerId: providerId || null,
            documentId: row.document_id,
            ...(result.standIn ? { standIn: true } : {}),
          },
        });
      })();
      return camel(owned("gmao_outbox", companyId, id));
    } catch (error) {
      db.prepare(
        "UPDATE gmao_outbox SET status='unknown',error='Résultat à vérifier auprès du fournisseur avant tout nouvel envoi.',receipt=json_set(COALESCE(receipt,'{}'),'$.failure',json('{\"cause\":\"unverified\"}')),updated_at=? WHERE id=? AND status='submitting'",
      ).run(Date.now(), id);
      throw error;
    } finally {
      inFlight.delete(id);
    }
  }
  async function checkDelivery(companyId, id) {
    const row = owned("gmao_outbox", companyId, id);
    if (!["submitted", "delivered"].includes(row.status) || !row.provider_id)
      throw new Error("Aucun reçu fournisseur consultable.");
    if (messageLocks.has(id)) throw new Error("Vérification en cours.");
    const saved = JSON.parse(row.receipt || "{}");
    const conn = saved.connectorId
      ? owned("connectors", companyId, saved.connectorId)
      : connector(companyId, row.channel === "sms" ? "twilio" : "sendgrid");
    if (conn.status !== "active")
      throw new Error("Reconnectez le compte utilisé pour cet envoi.");
    messageLocks.add(id);
    try {
      let status;
      if (row.channel === "sms") {
        if (
          !/^AC[a-f0-9]{32}$/i.test(conn.account_identifier || "") ||
          !/^SM[a-f0-9]{32}$/i.test(row.provider_id)
        )
          throw new Error("Identifiant Twilio invalide.");
        const response = await request({
          companyId,
          connectorId: conn.id,
          url: `https://api.twilio.com/2010-04-01/Accounts/${conn.account_identifier}/Messages/${row.provider_id}.json`,
          method: "GET",
        });
        if (response.data?.to !== row.recipient)
          throw new Error("Le reçu ne correspond pas au destinataire.");
        status = response.data.status;
      } else {
        const query = `msg_id LIKE "${String(row.provider_id).replace(/[^a-zA-Z0-9_.-]/g, "")}%"`;
        const response = await request({
          companyId,
          connectorId: conn.id,
          url: `https://api.sendgrid.com/v3/messages?limit=10&query=${encodeURIComponent(query)}`,
          method: "GET",
        });
        const matches = (response.data?.messages || []).filter(
          (m) =>
            m.to_email === row.recipient &&
            String(m.msg_id).startsWith(row.provider_id),
        );
        if (matches.length !== 1)
          throw new Error(
            "Livraison non confirmée. Vérifiez le journal SendGrid ; l’accès Email Activity peut être requis.",
          );
        status = matches[0].status;
      }
      const next = ["delivered", "read"].includes(status)
        ? "delivered"
        : [
              "failed",
              "undelivered",
              "not_delivered",
              "bounced",
              "dropped",
            ].includes(status)
          ? "failed"
          : "submitted";
      get()
        .db.prepare(
          "UPDATE gmao_outbox SET status=?,provider_status=?,delivered_at=?,updated_at=? WHERE id=?",
        )
        .run(
          next,
          status,
          next === "delivered" ? Date.now() : null,
          Date.now(),
          id,
        );
      return camel(owned("gmao_outbox", companyId, id));
    } finally {
      messageLocks.delete(id);
    }
  }
  /**
   * Sends the status messages a contract's standing approval covers: text
   * only, to the client's recorded address, prepared after the approval. Each
   * message is attempted once; a refusal stays in the outbox for a person.
   */
  async function sendStatusMails(companyId) {
    if (statusRuns.has(companyId)) return { sent: 0, held: 0 };
    statusRuns.add(companyId);
    let sent = 0,
      held = 0;
    try {
      const rows = get()
        .db.prepare(
          `SELECT n.*, c.email AS client_email, c.phone AS client_phone, sc.id AS contract_id, sc.settings AS contract_settings
           FROM gmao_customer_notifications n
           JOIN gmao_work_orders w ON w.id=n.work_order_id AND w.company_id=n.company_id
           JOIN gmao_sites s ON s.id=w.site_id
           JOIN gmao_clients c ON c.id=s.client_id
           JOIN gmao_service_contracts sc ON sc.id=s.service_contract_id
           WHERE n.company_id=? AND n.delivery_status='ready' AND n.channel='email'
           ORDER BY n.created_at`,
        )
        .all(companyId);
      const connectors = new Set(
        get().db.prepare("SELECT kind FROM connectors WHERE company_id=? AND status='active'").all(companyId).map((c) => c.kind),
      );
      for (const n of rows) {
        let policy;
        try {
          policy = normalizeStatusPolicy(JSON.parse(n.contract_settings || "{}").statusMail);
        } catch {
          policy = null;
        }
        if (
          !policy?.auto ||
          !policy.approvedAt ||
          n.created_at < policy.approvedAt ||
          !policy.events.includes(statusUpdateEvent(n.notification_type)) ||
          // A text that states what the records do not carry never leaves under a standing approval.
          grounded(n) === false ||
          heldForOwner(n) ||
          // A message a person readdressed is theirs to send.
          String(n.recipient || "").toLowerCase() !== String(n.client_email || "").toLowerCase()
        )
          continue;
        const targets = policy.channels
          .map((channel) => ({
            channel,
            recipient: channel === "sms" ? n.client_phone : n.client_email,
            sender: channel === "sms" ? policy.smsSender : policy.sender,
          }))
          .filter((t) => t.recipient && t.sender && connectors.has(STATUS_UPDATE_CHANNELS[t.channel]));
        for (const target of targets) {
          try {
            const draft = saveOutbox(companyId, {
              workOrderId: n.work_order_id,
              // The notification is tied to its first channel; the other is its own message.
              notificationId: target === targets[0] ? n.id : undefined,
              requestKey: target === targets[0] ? undefined : `notification-${target.channel}-${n.id}`,
              channel: target.channel,
              recipient: target.recipient,
              sender: target.sender,
              subject: n.subject,
              message: n.message,
            });
            if (draft.status !== "draft" || attempted.has(draft.id)) continue;
            attempted.add(draft.id);
            await sendOutbox(companyId, draft.id, { confirmed: true, revision: draft.revision, sentBy: policy.approvedBy, standing: true });
            gmao.addEvent(companyId, n.work_order_id, {
              eventType: "status_mail_sent",
              actorRole: "Owner",
              actorName: policy.approvedBy,
              note: n.subject,
              evidence: { outboxId: draft.id, notificationId: n.id, channel: target.channel, standingApproval: { contractId: n.contract_id, approvedBy: policy.approvedBy, approvedAt: policy.approvedAt } },
            });
            sent++;
          } catch {
            held++;
          }
        }
        // Covered by the approval but no usable channel: it waits in the outbox for a person.
      }
    } finally {
      statusRuns.delete(companyId);
    }
    return { sent, held };
  }
  return { generateDocument, sendOutbox, checkDelivery, sendStatusMails };
}
