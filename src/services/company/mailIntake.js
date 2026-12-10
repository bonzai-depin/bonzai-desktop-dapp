import { routeMessage } from "../../shared/mailRouting.js";
import * as connectors from "./connectors.js";
import { chunkText, importIntakeFile } from "./intakeFiles.js";
import {
  assertMailReadRequest,
  mailWindow,
  mailListUrl,
} from "../../shared/mailIntake.js";
const decode64 = (value) =>
  Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
    c.charCodeAt(0),
  );
const decodeText = (value) => new TextDecoder().decode(decode64(value || ""));
const plainHtml = (value) => {
  const doc = new DOMParser().parseFromString(value || "", "text/html");
  doc.querySelectorAll("script,style").forEach((el) => el.remove());
  return doc.body.textContent || "";
};
async function gmailMessage(conn, id, get) {
  const m = await get(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=full`,
  );
  const h = (name) =>
    m.payload?.headers?.find((h) => h.name.toLowerCase() === name)?.value || "";
  const texts = [],
    html = [],
    files = [],
    skipped = [];
  async function visit(p) {
    if (p.filename) {
      if (p.body?.size > 30 * 1024 * 1024) {
        skipped.push(`${p.filename}: exceeds 30 MB. Import a smaller copy.`);
        return;
      }
      let data = p.body?.data;
      if (!data && p.body?.attachmentId)
        data = (
          await get(
            `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}/attachments/${encodeURIComponent(p.body.attachmentId)}`,
          )
        ).data;
      if (!data) {
        skipped.push(`${p.filename}: contents unavailable. Import the original file.`);
        return;
      }
      files.push(
        new File([decode64(data)], p.filename, { type: p.mimeType || "" }),
      );
    } else if (p.body?.data) {
      if (p.mimeType === "text/plain") texts.push(decodeText(p.body.data));
      else if (p.mimeType === "text/html")
        html.push(plainHtml(decodeText(p.body.data)));
    }
    for (const child of p.parts || []) await visit(child);
  }
  await visit(m.payload || {});
  return {
    id,
    subject: h("subject"),
    sender: h("from"),
    // When the provider received it: the date a proposal found in this message cites.
    receivedAt: Number(m.internalDate) || 0,
    // The envelope only: who it was written to and where the provider filed it.
    recipients: [h("to"), h("cc"), h("delivered-to")].join(",").split(",").map((v) => v.trim()).filter(Boolean),
    folders: m.labelIds || [],
    text: (texts.length ? texts : html).join("\n"),
    files,
    skipped,
  };
}
async function outlookMessage(m, get) {
  const files = [],
    skipped = [];
  if (m.hasAttachments) {
    let url = `https://graph.microsoft.com/v1.0/me/messages/${encodeURIComponent(m.id)}/attachments`;
    while (url) {
      const data = await get(url);
      for (const a of data.value || []) {
        if (a.isInline) continue;
        const problem =
          a["@odata.type"] !== "#microsoft.graph.fileAttachment"
            ? "linked or attached emails require a local file import."
            : a.size > 30 * 1024 * 1024
              ? "exceeds 30 MB. Import a smaller copy."
              : !a.contentBytes
                ? "contents unavailable. Import the original file."
                : "";
        if (problem) {
          skipped.push(`${a.name || "Attachment"}: ${problem}`);
          continue;
        }
        files.push(
          new File([decode64(a.contentBytes)], a.name, {
            type: a.contentType || "",
          }),
        );
      }
      url = data["@odata.nextLink"];
    }
  }
  return {
    id: m.id,
    subject: m.subject || "",
    sender: m.from?.emailAddress?.address || "",
    receivedAt: Date.parse(m.receivedDateTime || "") || 0,
    recipients: [...(m.toRecipients || []), ...(m.ccRecipients || [])].map((r) => r.emailAddress?.address || "").filter(Boolean),
    folders: [m.parentFolderId].filter(Boolean),
    text:
      m.body?.contentType?.toLowerCase() === "html"
        ? plainHtml(m.body.content)
        : m.body?.content || "",
    files,
    skipped,
  };
}
/** One persisted page per pass. Checkpoint only after every source is safely stored. */
export async function syncMailbox(
  companyId,
  mailbox,
  check,
  dependencies = {},
) {
  const api = dependencies.api || window.electronAPI.db.companyIntake;
  const conn = await (dependencies.getConnector || connectors.get)(
    companyId,
    mailbox.connectorId,
  );
  if (!conn || conn.status !== "active")
    throw new Error("Reconnect the mailbox in Tools.");
  const checkCurrent = async () => {
    const ready = await check();
    if (!ready.ok) throw new Error(ready.reason);
    if (api.snapshot) {
      const current = (await api.snapshot(companyId)).mailboxes.find(
        (m) => m.connectorId === mailbox.connectorId,
      );
      if (!current?.enabled || current.revision !== mailbox.revision)
        throw new Error("Mailbox import settings changed.");
    }
  };
  const get = async (url) => {
    await checkCurrent();
    assertMailReadRequest(conn.kind, url);
    return (dependencies.request || connectors.request)(companyId, conn, {
      url,
      method: "GET",
      headers:
        conn.kind === "outlook_mail"
          ? { Prefer: 'outlook.body-content-type="text", IdType="ImmutableId"' }
          : {},
    });
  };
  // The owner's routing rules decide, on the envelope alone, whether a message is imported and as what.
  const routes = dependencies.routes || (await globalThis.window?.electronAPI?.db?.gmao?.automation?.(companyId, "mailRoutes")) || [];
  let ignored = 0;
  const scan = mailWindow(mailbox),
    page = await get(mailListUrl(mailbox, scan));
  for (const item of page.messages || page.value || []) {
    const message =
      conn.kind === "gmail"
        ? await gmailMessage(conn, item.id, get)
        : await outlookMessage(item, get);
    // Outlook's optional filter is an exact sender address; Gmail accepts its normal search query.
    if (
      conn.kind === "outlook_mail" &&
      mailbox.filter &&
      message.sender.toLowerCase() !== mailbox.filter.trim().toLowerCase()
    )
      continue;
    const route = routeMessage(routes, message);
    if (route.action === "ignore") {
      ignored++;
      continue;
    }
    const metadata = {
      mode: route.mode,
      route: route.routeId ? { id: route.routeId, documentType: route.documentType } : undefined,
      channel: "email",
      sender: message.sender,
      receivedAt: message.receivedAt || undefined,
      messageId: message.id,
      connectorId: conn.id,
    };
    const text = `Subject: ${message.subject}\nFrom: ${message.sender}\n\n${message.text}`;
    await checkCurrent();
    const envelope = await api.ingest(companyId, {
      name: message.subject || "Email",
      chunks: chunkText(text),
      ...metadata,
      attachmentNames: message.files.map((f) => f.name),
      // The email is kept and flagged for the owner; one unusable attachment
      // must not stop the mailbox from ever advancing past this message.
      ...(message.skipped?.length
        ? { error: `Attachment not imported — ${message.skipped.join("; ")}`.slice(0, 500) }
        : {}),
    });
    for (const file of message.files) {
      await checkCurrent();
      await (dependencies.importFile || importIntakeFile)(companyId, file, {
        ...metadata,
        parentId: envelope?.id,
      });
    }
  }
  if (ignored) await (dependencies.noteIgnored || ((n) => globalThis.window?.electronAPI?.db?.gmao?.automation?.(companyId, "noteIgnoredMail", { count: n })))(ignored);
  const next = page.nextPageToken || page["@odata.nextLink"];
  return api.mailboxCheckpoint(companyId, {
    connectorId: conn.id,
    revision: mailbox.revision,
    cursor: next ? { ...scan, page: next } : null,
    since: next ? mailbox.since : scan.before,
  });
}
export async function syncIntakeMailboxes(companyId, check) {
  const api = window.electronAPI?.db?.companyIntake;
  if (!api) return;
  for (const mailbox of (await api.snapshot(companyId)).mailboxes) {
    if (
      !mailbox.enabled ||
      mailbox.retryAt > Date.now() ||
      (!mailbox.cursor && Date.now() - (mailbox.lastSync || 0) < 120000)
    )
      continue;
    try {
      await syncMailbox(companyId, mailbox, check);
    } catch (e) {
      await api.mailboxCheckpoint(companyId, {
        connectorId: mailbox.connectorId,
        revision: mailbox.revision,
        error: e.message,
      });
    }
  }
}
