/**
 * "Allow for this task": the owner's yes to one kind of internal, reversible work, held for the rest of one task,
 * for one role. Read by the approval card, the governance gate and, in the main process, by the approvals
 * repository, which refuses any other grant whatever the renderer asks.
 *
 * The kinds of work it can cover are named one by one below. Nothing is grantable because of the words in its
 * name: a payment, a payment record, a signature, an order, an approval of a request, a message, a publication, a
 * deletion, an outcome reported to another team or anything that leaves this device is never on the list, and so
 * is asked every time.
 *
 * A grant also holds only for the same class of arguments: the kind of record, its type, the state it moves to.
 * Allowing a work order to be acknowledged does not allow it to be put on site, and nothing that moves a record
 * into a final or committing state (accepted, completed, paid, signed, issued, approved, sent...) is ever covered.
 *
 * Bank and payee details are asked every time, wherever an action carries them: a changed bank detail or a changed
 * supplier address is how invoice fraud lands. So is any edit of an existing supplier, whose save rewrites its
 * contact addresses.
 */

// Work that only reads: nothing is changed.
const READS = [
  "billing.exportDossier", "billing.exportSubcontractorDossier", "billing.snapshot",
  "browser.inspect",
  "casework.assetHistory", "casework.findMatches", "casework.history", "casework.partCostSummary", "casework.previewQuote",
  "casework.snapshot", "casework.stockMovements",
  "finance.listEvidence", "finance.readEvidence",
  "gmao.getDossier", "gmao.searchWorkOrders",
  "grants.portalPackage", "grants.readDocument", "grants.snapshot",
  "intake.readRecord", "intake.readSource", "intake.snapshot",
  "maintenance.monographicSheet", "maintenance.planRoute", "maintenance.snapshot",
  "purchasing.snapshot",
  "records.listSharedEvidence", "records.messageTarget", "records.partsForOrders", "records.readSharedEvidence", "records.snapshot",
  "sales.snapshot",
  "team.directory", "team.listDossiers", "team.readConversation", "team.readDossier", "team.readProcurement",
  "tenders.readDocument", "tenders.snapshot",
];

// Records and drafts the team keeps on this device and can change afterwards, each with the arguments that make its
// class. A draft message is saved, never sent; a work order is moved only between working states.
const WORK = {
  "casework.saveRecord": ["kind"],
  "casework.saveSiteAlias": [],
  "doc.generateProposal": [],
  "field.followUp": [],
  "field.prepareWorkOrder": [],
  "gmao.addEvidence": [],
  "gmao.createWorkOrder": [],
  "gmao.generateDocument": ["kind"],
  "gmao.scheduleWorkOrder": [],
  "gmao.transitionWorkOrder": ["status"],
  "gmao.updateStatus": ["status"],
  "grants.attachDocument": ["documentType"],
  "grants.draftDocument": ["documentType"],
  "grants.linkDocument": [],
  "maintenance.prepareReportTask": [],
  "maintenance.saveRecord": ["kind"],
  "permit.draftApplication": [],
  "purchasing.saveEquipment": ["type"],
  "purchasing.saveItem": [],
  "purchasing.savePreference": [],
  "purchasing.saveRequest": ["type"],
  "purchasing.saveRfq": [],
  "purchasing.saveSupplier": [],
  "records.prepareMessage": ["kind", "channel"],
  "records.saveReminder": ["kind"],
  "sales.saveRecord": ["type", "stage"],
  "tenders.attachDocument": ["pieceType"],
  "tenders.draftDocument": ["pieceType"],
  "tenders.prepareResponse": [],
  "tenders.saveNotice": [],
  "tenders.saveResponse": [],
  "tenders.startResponse": [],
};

/** Every action type "Allow for this task" may cover. */
export const TASK_GRANTABLE = Object.freeze([...READS, ...Object.keys(WORK)].sort());

// A record moved into one of these, or of one of these kinds, commits the team or a customer: asked every time.
const COMMITTING = new Set([
  "accept", "accepted", "approve", "approved", "award", "awarded", "cancel", "cancelled", "canceled", "close", "closed",
  "complete", "completed", "confirm", "confirmed", "credit", "deliver", "delivered", "file", "filed", "invoiced", "issue",
  "issued", "lost", "paid", "pay", "payment", "publish", "published", "refund", "refunded", "reject", "rejected", "restored",
  "send", "sent", "settle", "settled", "sign", "signature", "signed", "submit", "submitted", "validate", "validated", "won",
  "policy", "programme", "reschedule", "shutdown",
]);
// Flags that confirm, accept, sign, pay or send whatever the type: an action carrying one is asked every time.
const COMMITTING_FLAGS = ["accepted", "approved", "authorized", "confirmed", "final", "paid", "publish", "send", "serviceAcceptance", "signed", "validated"];
// Where money goes: a key naming bank or payee details, or an address for invoices or payments, at any depth.
const PAYEE_KEYS = new Set(["aba", "accountnumber", "bankaccount", "bankdetails", "banking", "beneficiaryaccount", "bic", "iban", "payee",
  "payeedetails", "paymentdetails", "remittance", "rib", "routing", "routingnumber", "sortcode", "swift", "swiftcode"]);
const PAYEE_ADDRESS = /^(?:invoice|invoicing|billing|payment|payable|accountspayable|remittance)s?(?:email|mail|address|contact)s?$/;
// The same said in a value: an IBAN, or the words for bank details.
const IBAN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]){11,30}\b/;
const BANK_WORDS = /\b(?:iban|bic|swift|rib|sort code|routing number|bank details|bank account|coordonnées bancaires|relevé d'identité bancaire)\b/i;
// Kinds of work that may be allowed for a task only when they create a record: an edit can change an existing one's addresses.
const CREATE_ONLY = new Set(["purchasing.saveSupplier"]);

function carriesPayee(value, depth = 0) {
  if (depth > 6 || value == null) return false;
  if (typeof value === "string") return IBAN.test(value) || BANK_WORDS.test(value);
  if (typeof value !== "object") return false;
  for (const [key, inner] of Object.entries(value)) {
    const name = key.toLowerCase().replace(/[^a-z]/g, "");
    if ((PAYEE_KEYS.has(name) || PAYEE_ADDRESS.test(name)) && inner != null && inner !== "") return true;
    if (key !== "type" && carriesPayee(inner, depth + 1)) return true;
  }
  return false;
}
// State words read wherever the action carries them, listed or not in its class.
const STATE_KEYS = ["status", "stage", "state", "to", "toStatus", "nextStatus", "outcome", "decision"];

const bags = (action) => {
  const inner = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : null);
  const input = inner(action.input), params = inner(action.params);
  return [action, input, params, inner(input?.data), inner(params?.data)].filter(Boolean);
};
const valueOf = (action, key) => {
  for (const bag of bags(action)) {
    // The action's own `type` names it; a record type is read from its input or parameters only.
    if (key === "type" && bag === action) continue;
    if (bag[key] != null && bag[key] !== "") return bag[key];
  }
  return null;
};
const tokens = (value) => String(value).split(/[^A-Za-z]+|(?<=[a-z])(?=[A-Z])/).map((w) => w.toLowerCase()).filter(Boolean);
const commits = (value) => typeof value === "string" && tokens(value).some((w) => COMMITTING.has(w));

/**
 * The class of arguments a grant of this action holds for, as a string, or null when it can never be allowed for a
 * task: a type not on the list, a move into a final or committing state, a committing kind or flag, bank or payee
 * details, or an edit of a record whose addresses it rewrites.
 */
export function taskGrantClass(action = {}) {
  const type = action?.type;
  if (typeof type !== "string") return null;
  if (READS.includes(type)) return type;
  const keys = WORK[type];
  if (!keys) return null;
  for (const bag of bags(action)) if (COMMITTING_FLAGS.some((flag) => bag[flag] === true || bag[flag] === "true")) return null;
  if (carriesPayee(action)) return null;
  if (CREATE_ONLY.has(type) && (valueOf(action, "id") || action.recordId)) return null;
  for (const key of new Set([...keys, ...STATE_KEYS])) if (commits(valueOf(action, key))) return null;
  const parts = keys.map((key) => `${key}=${String(valueOf(action, key) ?? "").toLowerCase()}`);
  return [type, ...parts].join("|");
}

/** Whether a later action runs on a grant given for `granted`: the same type and the same class of arguments. */
export function grantCovers(granted, action) {
  const held = taskGrantClass(granted);
  return held !== null && held === taskGrantClass(action);
}
