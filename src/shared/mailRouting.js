/**
 * Where an incoming message goes. Routes are tried in order and the first enabled route whose every
 * stated condition holds decides; with no match the message is imported as before. Matching is
 * exact text comparison on the envelope, never on the body, and no model takes part.
 */
export const ROUTE_DOCUMENT_TYPES = Object.freeze(["request", "report", "quote", "order", "invoice", "other"]);
const lower = (v) => String(v ?? "").trim().toLowerCase();
const address = (v) => (lower(v).match(/[^\s<>"]+@[^\s<>"]+/) || [""])[0];

export function normalizeRoute(input = {}) {
  const c = input.conditions || {}, conditions = {};
  for (const key of ["sender", "senderDomain", "recipient", "subjectContains", "folder"]) {
    const value = lower(c[key]).slice(0, 200);
    if (value) conditions[key] = key === "senderDomain" ? value.replace(/^@/, "") : value;
  }
  if (!Object.keys(conditions).length) throw new Error("A route needs at least one condition.");
  const o = input.outcome || {};
  if (!["import", "ignore"].includes(o.action)) throw new Error("A route imports or ignores a message.");
  const outcome = { action: o.action };
  if (o.action === "import") {
    if (o.documentType && !ROUTE_DOCUMENT_TYPES.includes(o.documentType)) throw new Error("Unknown document type.");
    outcome.documentType = o.documentType || "other";
    outcome.mode = o.mode === "historical" ? "historical" : "current";
  }
  return { conditions, outcome };
}
export function matches(route, message) {
  const c = route.conditions, sender = address(message.sender);
  if (c.sender && sender !== c.sender) return false;
  if (c.senderDomain && sender.split("@")[1] !== c.senderDomain) return false;
  if (c.recipient && !(message.recipients || []).map(address).includes(c.recipient)) return false;
  if (c.subjectContains && !lower(message.subject).includes(c.subjectContains)) return false;
  if (c.folder && !(message.folders || []).map(lower).includes(c.folder)) return false;
  return true;
}
/** `{ routeId, action, documentType, mode }`; `routeId` is null when no route matched. */
export function routeMessage(routes, message) {
  const route = [...routes].filter((r) => r.enabled !== false).sort((a, b) => a.position - b.position).find((r) => matches(r, message));
  return route ? { routeId: route.id, ...route.outcome } : { routeId: null, action: "import", documentType: "other", mode: "current" };
}
