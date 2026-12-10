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
// class and the place its engine reads them: the record engines read the action's `input` (operationalActions.js
// executeOperationalAction), the work order engine the action's own fields (gmao.js executeLocalAction). A class is
// read only where the engine reads it. A draft message is saved, never sent; a work order moves only between working
// states.
const input = (...keys) => ({ at: "input", keys }), top = (...keys) => ({ at: "top", keys });
const WORK = {
  "casework.saveRecord": input("kind"),
  "casework.saveSiteAlias": input(),
  "field.followUp": top(),
  "field.prepareWorkOrder": top(),
  "gmao.addEvidence": top(),
  "gmao.createWorkOrder": top(),
  "gmao.generateDocument": top("kind"),
  "gmao.scheduleWorkOrder": top(),
  "gmao.transitionWorkOrder": top("status"),
  "grants.attachDocument": input("documentType"),
  "grants.draftDocument": input("documentType"),
  "grants.linkDocument": input(),
  "maintenance.prepareReportTask": input(),
  "maintenance.saveRecord": input("kind"),
  "purchasing.saveEquipment": input("type"),
  "purchasing.saveItem": input(),
  "purchasing.savePreference": input(),
  "purchasing.saveRequest": input("type"),
  "purchasing.saveRfq": input(),
  "purchasing.saveSupplier": input(),
  "records.prepareMessage": input("kind", "channel"),
  "records.saveReminder": input("kind"),
  "sales.saveRecord": input("type", "stage"),
  "tenders.attachDocument": input("pieceType"),
  "tenders.draftDocument": input("pieceType"),
  "tenders.prepareResponse": input(),
  "tenders.saveNotice": input(),
  "tenders.saveResponse": input(),
  "tenders.startResponse": input(),
};
/** Where the engine of a grantable kind of work reads its class: "input" or "top". Null for a read or another type. */
export const grantClassPlace = (type) => WORK[type]?.at || null;

/** Every action type "Allow for this task" may cover. */
export const TASK_GRANTABLE = Object.freeze([...READS, ...Object.keys(WORK)].sort());

// A record moved into one of these, or of one of these kinds, commits the team or a customer: asked every time. Words
// are compared without accents, in the languages of the interface, so a state vocabulary that changes still asks.
const COMMITTING = new Set([
  "accept", "accepted", "approve", "approved", "award", "awarded", "cancel", "cancelled", "canceled", "close", "closed",
  "complete", "completed", "confirm", "confirmed", "credit", "deliver", "delivered", "file", "filed", "invoiced", "issue",
  "issued", "lost", "paid", "pay", "payment", "publish", "published", "refund", "refunded", "reject", "rejected", "restored",
  "send", "sent", "settle", "settled", "sign", "signature", "signed", "submit", "submitted", "validate", "validated", "won",
  "policy", "programme", "reschedule", "shutdown",
  "done", "finished", "finalized", "finalised", "executed", "ordered", "purchased", "billed", "charged", "transferred", "terminated",
  // French past participles, every gender and number, and their nouns.
  ...["accept", "approuv", "valid", "sign", "pay", "regl", "envoy", "expedi", "livr", "termin", "clotur", "gagn", "annul", "factur",
    "publi", "depos", "confirm", "rembours", "rejet", "refus", "attribu", "resili", "sold", "encaiss", "acquitt", "transmi", "execut", "command"]
    .flatMap((stem) => ["e", "ee", "es", "ees"].map((end) => stem + end)),
  "clos", "close", "closes", "perdu", "perdue", "perdus", "perdues", "emis", "emise", "emises", "soumis", "soumise", "soumises", "fini", "finie",
  "finis", "finies", "acquis", "signature", "paiement", "reglement", "virement", "facture", "cloture", "validation", "acceptation",
  // Spanish past participles and their nouns.
  ...["aceptad", "aprobad", "validad", "firmad", "pagad", "enviad", "entregad", "terminad", "cerrad", "ganad", "perdid", "cancelad", "anulad",
    "facturad", "emitid", "publicad", "presentad", "confirmad", "reembolsad", "rechazad", "adjudicad", "completad", "finalizad", "cobrad", "transferid"]
    .flatMap((stem) => ["o", "a", "os", "as"].map((end) => stem + end)),
  "firma", "pago", "factura", "cierre",
]);
// Russian states start with these stems, whatever their ending; Chinese, Japanese and Korean states contain these words.
const COMMITTING_STEMS = ["принят", "одобр", "утвержд", "подписан", "подпис", "оплач", "оплат", "отправлен", "доставлен", "заверш", "закрыт", "выигран",
  "проигран", "отмен", "выставлен", "опубликован", "подтвержд", "возвращ", "отклон", "выполнен", "исполнен", "перевед"];
const COMMITTING_WORDS = ["批准", "接受", "完成", "付款", "支付", "已付", "签署", "签名", "签字", "发送", "已发", "发布", "提交", "确认", "赢单", "输单", "取消",
  "开票", "交付", "成交", "关闭", "退款", "承認", "承諾", "受注", "完了", "支払", "入金", "署名", "送信", "送付", "発行", "公開", "提出", "確定", "締結", "成約",
  "失注", "取消", "キャンセル", "納品", "請求", "契約", "解約", "승인", "수락", "완료", "지급", "결제", "서명", "발송", "전송", "발행", "게시", "제출", "확정",
  "취소", "수주", "실주", "납품", "청구", "계약", "환불"];
// Flags that confirm, accept, sign, pay or send whatever the type: an action carrying one is asked every time.
const COMMITTING_FLAGS = ["accepted", "approved", "authorized", "confirmed", "final", "paid", "publish", "send", "serviceAcceptance", "signed", "validated"];
// Where money goes: a key naming bank or payee details, or an address for invoices or payments, at any depth.
const PAYEE_KEYS = new Set(["aba", "accountnumber", "bankaccount", "bankdetails", "banking", "beneficiaryaccount", "bic", "iban", "payee",
  "payeedetails", "paymentdetails", "remittance", "rib", "routing", "routingnumber", "sortcode", "swift", "swiftcode"]);
const PAYEE_ADDRESS = /^(?:invoice|invoicing|billing|payment|payable|accountspayable|remittance)s?(?:email|mail|address|contact)s?$/;
// The same said in a value: an IBAN, whatever its case and spacing, that passes its check digits, or the words for
// bank details.
const IBAN_CANDIDATE = /\b[a-z]{2}\d{2}(?:[ -]?[a-z0-9]){11,30}/gi;
function hasIban(text) {
  for (const match of String(text).matchAll(IBAN_CANDIDATE)) {
    const chars = match[0].replace(/[ -]/g, "").toUpperCase();
    // The candidate may run into the words after it: every length an IBAN can have is tried.
    for (let length = Math.min(34, chars.length); length >= 15; length--) {
      const iban = chars.slice(0, length), moved = iban.slice(4) + iban.slice(0, 4);
      let rest = 0;
      for (const ch of moved) rest = Number(`${rest}${/[A-Z]/.test(ch) ? ch.charCodeAt(0) - 55 : ch}`) % 97;
      if (rest === 1) return true;
    }
  }
  return false;
}
const BANK_WORDS = /\b(?:iban|bic|swift|rib|sort code|routing number|bank details|bank account|coordonnées bancaires|relevé d'identité bancaire)\b/i;
// A kind of record or document that is bank details: an attached bank document is asked every time.
const BANK_KINDS = new Set(["bank", "banking", "banque", "bancaire", "rib", "iban", "bic", "swift", "bancario", "bancaria"]);
// Kinds of work that may be allowed for a task only when they create a record: an edit can change an existing one's addresses.
const CREATE_ONLY = new Set(["purchasing.saveSupplier"]);

function carriesPayee(value, depth = 0) {
  if (depth > 6 || value == null) return false;
  if (typeof value === "string") return hasIban(value) || BANK_WORDS.test(value);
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

const plain = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : null);
// The places an action carries its arguments: its own fields, its input and parameters, and their data.
const places = (action) => {
  const inner = plain(action.input), params = plain(action.params);
  return [["top", action], ["input", inner], ["params", params], ["input.data", plain(inner?.data)], ["params.data", plain(params?.data)]].filter(([, bag]) => bag);
};
const given = (value) => value != null && value !== "";
const norm = (value) => String(value).trim().toLowerCase();
// Every value under one of these keys, at any depth; the action's own `type` names it and is left out.
function valuesUnder(value, keys, depth = 0, out = [], top = true) {
  if (depth > 8 || value == null || typeof value !== "object") return out;
  for (const [key, inner] of Object.entries(value)) {
    if (top && key === "type") continue;
    if (keys.has(key) && given(inner) && typeof inner !== "object") out.push(inner);
    if (inner && typeof inner === "object") valuesUnder(inner, keys, depth + 1, out, false);
  }
  return out;
}
const fold = (text) => String(text).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const tokens = (value) => fold(String(value).replace(/(?<=[a-z])(?=[A-Z])/g, " ")).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const commits = (value) => {
  if (typeof value !== "string" && typeof value !== "number") return false;
  const words = tokens(value), text = String(value);
  return words.some((w) => COMMITTING.has(w) || COMMITTING_STEMS.some((stem) => w.startsWith(stem))) || COMMITTING_WORDS.some((word) => text.includes(word));
};
const flagged = (value, depth = 0) => {
  if (depth > 8 || value == null || typeof value !== "object") return false;
  return Object.entries(value).some(([key, inner]) => (COMMITTING_FLAGS.includes(key) && (inner === true || inner === "true")) || flagged(inner, depth + 1));
};

/**
 * The class of arguments a grant of this action holds for, as a string, or null when it can never be allowed for a
 * task: a type not on the list, a move into a final or committing state or a committing flag anywhere in the action,
 * a class argument that says one thing where the engine reads it and another elsewhere, bank or payee details, or an
 * edit of a record whose addresses it rewrites.
 */
export function taskGrantClass(action = {}) {
  const type = action?.type;
  if (typeof type !== "string") return null;
  if (READS.includes(type)) return type;
  const work = WORK[type];
  if (!work) return null;
  if (flagged(action) || carriesPayee(action)) return null;
  const bags = places(action);
  if (CREATE_ONLY.has(type) && (bags.some(([, bag]) => given(bag.id)) || given(action.recordId))) return null;
  // Committing words are read in every place, at any depth, under the class keys and the state keys.
  if (valuesUnder(action, new Set([...work.keys, ...STATE_KEYS])).some(commits)) return null;
  const parts = [];
  for (const key of work.keys) {
    const read = bags.find(([at]) => at === work.at)?.[1]?.[key];
    // The engine reads one place: the same key saying anything else elsewhere is not the class that was allowed.
    if (bags.some(([at, bag]) => at !== work.at && !(at === "top" && key === "type") && given(bag[key]) && (!given(read) || norm(bag[key]) !== norm(read)))) return null;
    if (given(read) && tokens(read).some((w) => BANK_KINDS.has(w))) return null;
    parts.push(`${key}=${given(read) ? norm(read) : ""}`);
  }
  return [type, ...parts].join("|");
}

/** Whether a later action runs on a grant given for `granted`: the same type and the same class of arguments. */
export function grantCovers(granted, action) {
  const held = taskGrantClass(granted);
  return held !== null && held === taskGrantClass(action);
}
