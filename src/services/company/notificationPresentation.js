/**
 * Client notifications waiting to be prepared, as a person is shown them.
 *
 * One state of one job is one thing to tell a client. Rows queued twice for it (the same work
 * order, the same state, the same channel and recipient) are shown as one line; nothing is removed
 * from the records, and preparing the line settles its twins with it.
 */

/** "OI OI-001" reads as a stutter: a reference that already says what it is stands alone. */
export function orderName(reference) {
  const ref = String(reference || "").trim();
  return /^(OI|OT|DI)(?![a-z])/i.test(ref) ? ref : `OI ${ref}`.trim();
}
/** Mends a subject stored before the reference was named once. */
export const notificationTitle = (subject) => String(subject || "").replace(/\b(?:OI|OT|DI)\s+((?:OI|OT|DI)(?![a-z]))/gi, "$1");

const stateOf = (n) => String(n?.metadata?.status || String(n?.notificationType || "").replace(/-[0-9a-f-]{36}$/i, "") || "");
/** What makes two waiting notifications the same thing to tell the same person. */
export const notificationKey = (n) => [n.workOrderId, stateOf(n), n.channel || "email", String(n.recipient || "").toLowerCase(), notificationTitle(n.subject)].join("\u0001");

/** The notifications still to prepare, identical ones as one line (the latest), with how many it stands for. */
export function pendingNotifications(notifications = []) {
  const seen = new Map();
  for (const n of notifications) {
    if (n.deliveryStatus !== "ready") continue;
    const key = notificationKey(n), kept = seen.get(key);
    if (!kept) { seen.set(key, { ...n, subject: notificationTitle(n.subject), repeats: 1 }); continue; }
    const latest = (n.preparedAt || n.createdAt || 0) > (kept.preparedAt || kept.createdAt || 0) ? n : kept;
    seen.set(key, { ...latest, subject: notificationTitle(latest.subject), repeats: kept.repeats + 1 });
  }
  return [...seen.values()];
}
