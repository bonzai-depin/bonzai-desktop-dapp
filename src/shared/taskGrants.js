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
export const grantClassPlace = (type) => (Object.hasOwn(WORK, type) ? WORK[type].at || null : null);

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
  "shipped", "dispatched", "agreed", "booked", "ratified", "countersigned",
  // French past participles, every gender and number, and their nouns.
  ...["accept", "approuv", "valid", "sign", "pay", "regl", "envoy", "expedi", "livr", "termin", "clotur", "gagn", "annul", "factur",
    "publi", "depos", "confirm", "rembours", "rejet", "refus", "attribu", "resili", "sold", "encaiss", "acquitt", "transmi", "execut", "command"]
    .flatMap((stem) => ["e", "ee", "es", "ees"].map((end) => stem + end)),
  "clos", "close", "closes", "perdu", "perdue", "perdus", "perdues", "emis", "emise", "emises", "soumis", "soumise", "soumises", "fini", "finie",
  "finis", "finies", "acquis", "signature", "paiement", "reglement", "virement", "facture", "cloture", "validation", "acceptation",
  "conclu", "conclue", "conclus", "conclues", "accorde", "accordee", "accordes", "accordees",
  // Spanish past participles and their nouns.
  ...["aceptad", "aprobad", "validad", "firmad", "pagad", "enviad", "entregad", "terminad", "cerrad", "ganad", "perdid", "cancelad", "anulad",
    "facturad", "emitid", "publicad", "presentad", "confirmad", "reembolsad", "rechazad", "adjudicad", "completad", "finalizad", "cobrad", "transferid",
    "vendid", "pedid"]
    .flatMap((stem) => ["o", "a", "os", "as"].map((end) => stem + end)),
  "firma", "pago", "factura", "cierre",
]);
// Russian states start with these stems, whatever their ending; Chinese, Japanese and Korean states contain these words.
const COMMITTING_STEMS = ["принят", "одобр", "утвержд", "подписан", "подпис", "оплач", "оплат", "отправлен", "доставлен", "заверш", "закрыт", "выигран",
  "проигран", "отмен", "выставлен", "опубликован", "подтвержд", "возвращ", "отклон", "выполнен", "исполнен", "перевед", "согласован", "заключен"];
const COMMITTING_WORDS = ["批准", "接受", "完成", "付款", "支付", "已付", "签署", "签名", "签字", "发送", "已发", "发布", "提交", "确认", "赢单", "输单", "取消",
  "开票", "交付", "成交", "关闭", "退款", "承認", "承諾", "受注", "完了", "支払", "入金", "署名", "送信", "送付", "発行", "公開", "提出", "確定", "締結", "成約",
  "失注", "取消", "キャンセル", "納品", "請求", "契約", "解約", "승인", "수락", "완료", "지급", "결제", "서명", "발송", "전송", "발행", "게시", "제출", "확정",
  "취소", "수주", "실주", "납품", "청구", "계약", "환불", "已签约", "已下单", "発注済", "発注", "合意", "합의", "낙찰"];
// Words that wait or deny leave a committing word uncommitted only when they come right before it, in the same
// phrase: pending_signature, awaiting payment, not_sent, ready_to_sign, not yet paid, en attente de paiement, pas encore
// signé, pendiente de pago, sin firma, не подписан, ожидает оплаты. "un" is not one (review 25): it is the French and
// Spanish article ("un paiement", "un pago"), and "un-signed" written apart is asked, like anything in doubt. A committing word followed by
// one ("paid_pending", "signed_awaiting_countersignature") is committed, and so is one denied twice ("not not signed"):
// when in doubt, the owner is asked. Chinese, Japanese and Korean say waiting with a mark before or after the word,
// as their grammar puts it: 待付款, 未承認, 承認待ち, 미결제, 승인 대기.
const NOT_YET = ["pending", "awaiting", "waiting", "waiting for", "not", "not yet", "non", "no", "ready to",
  "en attente de", "en attente d", "en attente", "attente de", "attente d", "attente", "pas", "pas encore",
  "pendiente de", "pendiente", "en espera de", "espera de", "sin",
  "не", "ожидает", "ожидают", "ожидается", "ожидание", "ожидании", "ожидания"]
  .map((phrase) => phrase.split(" ")).sort((a, b) => b.length - a.length);
const NEGATORS = new Set(["not", "non", "no", "pas", "sin", "не"]);
const NOT_YET_MARKS = { before: ["待", "未", "미", "대기"], after: ["待", "대기"] };
// Flags that confirm, accept, sign, pay or send whatever the type: an action carrying one is asked every time.
const COMMITTING_FLAGS = ["accepted", "approved", "authorized", "confirmed", "final", "paid", "publish", "send", "serviceAcceptance", "signed", "validated"];
// Where money goes: a key naming bank or payee details, or an address for invoices or payments, at any depth.
const PAYEE_KEYS = new Set(["aba", "accountnumber", "bankaccount", "bankdetails", "banking", "beneficiaryaccount", "bic", "iban", "payee",
  "payeedetails", "paymentdetails", "remittance", "rib", "routing", "routingnumber", "sortcode", "swift", "swiftcode"]);
const PAYEE_ADDRESS = /^(?:invoice|invoicing|billing|payment|payable|accountspayable|remittance)s?(?:email|mail|address|contact)s?$/;
// The same said in a value: an IBAN, wherever it sits in the text and however it is written (any case, full-width,
// with spaces, no-break spaces, dots, hyphens or invisible characters between its characters), that names a country
// issuing IBANs, has that country's exact length and passes its check digits; or the words for bank details.
const IBAN_LENGTHS = {
  AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22, BI: 27, BL: 27, BR: 29, BY: 28, CH: 21, CR: 22, CY: 28,
  CZ: 24, DE: 22, DJ: 27, DK: 18, DO: 28, EE: 20, EG: 29, ES: 24, FI: 18, FK: 18, FO: 18, FR: 27, GB: 22, GE: 22, GF: 27, GI: 23,
  GL: 18, GP: 27, GR: 27, GT: 28, HN: 28, HR: 21, HU: 28, IE: 22, IL: 23, IQ: 23, IS: 26, IT: 27, JO: 30, KW: 30, KZ: 20, LB: 28,
  LC: 32, LI: 21, LT: 20, LU: 20, LV: 21, LY: 25, MC: 27, MD: 24, ME: 22, MF: 27, MK: 19, MN: 20, MQ: 27, MR: 27, MT: 31, MU: 30,
  NC: 27, NI: 28, NL: 18, NO: 15, OM: 23, PF: 27, PK: 24, PL: 28, PM: 27, PS: 29, PT: 25, QA: 29, RE: 27, RO: 24, RS: 22, RU: 33,
  SA: 24, SC: 31, SD: 18, SE: 24, SI: 19, SK: 24, SM: 27, SO: 23, ST: 25, SV: 28, TF: 27, TL: 23, TN: 24, TR: 26, UA: 29, VA: 22,
  VG: 24, WF: 27, XK: 20, YE: 30, YT: 27,
};
// Characters that show nothing (format characters, joiners, variation selectors, tag characters, fillers) and marks
// that combine with the character before them are taken out; a digit of any script reads as its ASCII digit.
const HIDDEN = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;
const HIDDEN_OR_MARK = /[\p{Cf}\p{Default_Ignorable_Code_Point}\p{M}]/gu;
const SEPARATORS = /[\s.\-\u2010-\u2015\u2212/_,:+]/g;
const isDigit = (cp) => /\p{Nd}/u.test(String.fromCodePoint(cp));
// Unicode encodes the decimal digits of each script as runs of ten, 0 to 9: a digit's value is its place in its run.
const asciiDigits = (text) => text.replace(/\p{Nd}/gu, (digit) => {
  const cp = digit.codePointAt(0);
  let start = cp;
  while (isDigit(start - 1)) start--;
  return String((cp - start) % 10);
});
// Decomposed first, so a mark that a letter and it would compose into one character ("R" and U+0301 are "Ŕ") is
// taken out like any other, then composed again for the compatibility forms (full-width letters and digits). An
// accent goes too: the bank words below are matched without theirs.
const plainText = (text) => asciiDigits(String(text).normalize("NFKD").replace(HIDDEN_OR_MARK, "").normalize("NFKC"));
function hasIban(text) {
  const chars = plainText(text).replace(SEPARATORS, "").toUpperCase();
  for (let i = 0; i + 15 <= chars.length; i++) {
    const length = IBAN_LENGTHS[chars.slice(i, i + 2)];
    if (!length || !/^\d\d$/.test(chars.slice(i + 2, i + 4))) continue;
    const iban = chars.slice(i, i + length);
    if (iban.length !== length || !/^[A-Z0-9]+$/.test(iban)) continue;
    let rest = 0;
    for (const ch of iban.slice(4) + iban.slice(0, 4)) rest = Number(`${rest}${/[A-Z]/.test(ch) ? ch.charCodeAt(0) - 55 : ch}`) % 97;
    if (rest === 1) return true;
  }
  return false;
}
// The words for bank details name them only beside a code: a BIC as such codes are written (8 or 11 letters and
// digits, the first six letters), or at least six digits (an account, a sort code, a routing number, a RIB), right after the word or right
// before it; or when the text says they change ("payer sur le nouveau RIB", "bank details have changed"), which is
// how invoice fraud asks. "Swift", "rib cage" or "BIC pen" alone name nothing.
// Review 28, item 12: the labels are also read written letter by letter ("B I C", "I.B.A.N."), and a BIC with spaces,
// dots or hyphens between its bank, country, place and branch ("bnpa fr pp", "bnpa-fr-pp").
const BANK_WORDS = /(?<![\p{L}\p{N}])(?:i[\s.]?b[\s.]?a[\s.]?n\.?|b[\s.]?i[\s.]?c\.?|swift(?: code)?|rib|sort code|routing number|account number|account no|bank details|bank account|coordonn[eé]es bancaires|relev[eé] d['’]identit[eé] bancaire)(?![\p{L}\p{N}])/giu;
const BIC = "[A-Z]{4}[\\s.\\-]?[A-Z]{2}[\\s.\\-]?[A-Z0-9]{2}(?:[\\s.\\-]?[A-Z0-9]{3})?";
const CODE_AFTER = new RegExp(`^[\\s:=#°.()\\-–—]*(?:(?:n|no|nr|num)[°.:]?\\s*)?(?:${BIC}(?![\\p{L}\\p{N}])|(?:\\d[\\s-]?){5}\\d)`, "u");
const CODE_BEFORE = new RegExp(`(?:(?<![\\p{L}\\p{N}])${BIC}|\\d(?:[\\s-]?\\d){5})[\\s:=#()\\-–—]*$`, "u");
// After a word that only ever labels a code (BIC, IBAN, "swift code"), the BIC is read in any case (review 25:
// "bic: bnpafrpp"). After "swift" or "RIB" alone, which also read as plain words ("swift delivery"), it is read in
// capitals only, as banks print it.
// The label is read without the spaces or dots it was written with ("B I C", "swift code").
const ANY_CASE_AFTER = /^(?:bic|iban|swiftcode)$/i;
const CODE_AFTER_ANY_CASE = new RegExp(CODE_AFTER.source, "iu"), CODE_BEFORE_ANY_CASE = new RegExp(CODE_BEFORE.source, "iu");
const CHANGE_BEFORE = /(?<![\p{L}\p{N}])(?:new|updated|changed|different|nouveaux?|nouvel(?:le)?s?|autres?|changement d[eu]s?|modification d[eu]s?|nuev[oa]s?|cambio de|otr[oa]s?|нов\p{L}*|смена)\s+(?:(?:the|our|my|your|le|la|les|du|des|de|d['’]|notre|nos|votre|vos|el|los|las|sus?|nuestr[oa]s?)\s*)?$/iu;
const CHANGE_AFTER = /^\s*(?:(?:have|has|is|are|a|ont|est|sont|han|ha)\s+)?(?:changed|updated|chang[ée]e?s?|modifi[ée]e?s?|cambiad[oa]s?|actualizad[oa]s?|изменен\p{L}*)(?![\p{L}\p{N}])/iu;
function namesBankDetails(value) {
  const text = plainText(value);
  for (const match of text.matchAll(BANK_WORDS)) {
    const end = match.index + match[0].length, before = text.slice(Math.max(0, match.index - 80), match.index), after = text.slice(end, end + 80);
    const [codeAfter, codeBefore] = ANY_CASE_AFTER.test(match[0].replace(/[\s.]/g, "")) ? [CODE_AFTER_ANY_CASE, CODE_BEFORE_ANY_CASE] : [CODE_AFTER, CODE_BEFORE];
    if (codeAfter.test(after) || codeBefore.test(before) || CHANGE_BEFORE.test(before) || CHANGE_AFTER.test(after)) return true;
  }
  return false;
}
// A kind of record or document that is bank details: an attached bank document is asked every time.
const BANK_KINDS = new Set(["bank", "banking", "banque", "bancaire", "rib", "iban", "bic", "swift", "bancario", "bancaria"]);
// Kinds of work that may be allowed for a task only when they create a record: an edit can change an existing one's addresses.
const CREATE_ONLY = new Set(["purchasing.saveSupplier"]);

// Everything an action carries is read whole: every key and value at every depth, each object once. A payload
// larger, deeper or longer in text than this is not read in part: the grant is refused, before any of it is scanned.
const MAX_ENTRIES = 5000, MAX_DEPTH = 64, MAX_TEXT = 64 * 1024;
function entriesOf(action) {
  const out = [], seen = new Set(), stack = [[action, 0, null]];
  let size = 0;
  while (stack.length) {
    const [value, depth, owner] = stack.pop();
    if (seen.has(value)) continue;
    seen.add(value);
    if (depth > MAX_DEPTH) return null;
    const list = Array.isArray(value);
    for (const [key, inner] of Object.entries(value)) {
      // An element of a list is read under the key that holds the list.
      const name = list ? owner : key;
      size += String(key).length + (typeof inner === "string" ? inner.length : 0);
      if (size > MAX_TEXT || out.push({ key: name, value: inner, depth }) > MAX_ENTRIES) return null;
      if (inner && typeof inner === "object") stack.push([inner, depth + 1, name]);
    }
  }
  return out;
}
function carriesPayee(entries) {
  return entries.some(({ key, value, depth }) => {
    const name = String(key ?? "").toLowerCase().replace(/[^a-z]/g, "");
    if ((PAYEE_KEYS.has(name) || PAYEE_ADDRESS.test(name)) && value != null && value !== "") return true;
    // A key is text too: an IBAN or bank details written as a key name the same payee.
    if (typeof key === "string" && (hasIban(key) || namesBankDetails(key))) return true;
    return typeof value === "string" && !(depth === 0 && key === "type") && (hasIban(value) || namesBankDetails(value));
  });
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
const valuesUnder = (entries, keys) =>
  entries.filter(({ key, value, depth }) => keys.has(key) && given(value) && typeof value !== "object" && !(depth === 0 && key === "type")).map(({ value }) => value);
// A value is read twice: with its hidden characters taken out, and with each one breaking the text where it stood.
// It commits when either reading does, so a hidden character can neither split a committing word ("si\u200bgned")
// nor join it to the next one ("paid\u200bpending").
const readings = (value) => {
  const text = String(value).normalize("NFKC");
  return [text.replace(HIDDEN, ""), text.replace(HIDDEN, "\u0001")];
};
// The phrases of a text: words joined only by spaces, "_", "-" or a change of case. Any other mark, a digit or a
// hidden character ends a phrase, so "pending: no, paid: yes" is three phrases and "paid2" reads "paid".
const phrasesOf = (text) => text.replace(/(?<=\p{Ll})(?=\p{Lu})/gu, " ").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
  .split(/[^\p{L}\s_\-\u2010-\u2015]+/u).map((part) => part.split(/[\s_\-\u2010-\u2015]+/u).filter(Boolean)).filter((words) => words.length);
const tokens = (value) => [...new Set(readings(value).flatMap((text) => phrasesOf(text).flat()))];
const committingToken = (word) => COMMITTING.has(word) || COMMITTING_STEMS.some((stem) => word.startsWith(stem));
// A committing word is committed unless the words right before it, in its phrase, wait or deny, once.
const committedIn = (words) => words.some((word, i) => {
  if (!committingToken(word)) return false;
  const before = words.slice(0, i);
  const marker = NOT_YET.find((phrase) => phrase.length <= before.length && phrase.every((w, k) => before[before.length - phrase.length + k] === w));
  return !marker || NEGATORS.has(before[before.length - marker.length - 1]);
});
const commits = (value) => {
  if (typeof value !== "string" && typeof value !== "number") return false;
  return readings(value).some((text) => phrasesOf(text).some(committedIn) || commitsInCjk(text));
};
// Chinese, Japanese and Korean words, each occurrence read with what touches it.
const commitsInCjk = (text) => {
  return COMMITTING_WORDS.some((word) => {
    for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) {
      const before = text.slice(0, at).trimEnd(), after = text.slice(at + word.length).trimStart();
      if (!NOT_YET_MARKS.before.some((mark) => before.endsWith(mark)) && !NOT_YET_MARKS.after.some((mark) => after.startsWith(mark))) return true;
    }
    return false;
  });
};
const flagged = (entries) => entries.some(({ key, value }) => COMMITTING_FLAGS.includes(key) && (value === true || value === "true"));

/**
 * The class of arguments a grant of this action holds for, as a string, or null when it can never be allowed for a
 * task: a type not on the list, a move into a final or committing state or a committing flag anywhere in the action,
 * a payload too large or too deep to read whole,
 * a class argument that says one thing where the engine reads it and another elsewhere, bank or payee details, or an
 * edit of a record whose addresses it rewrites.
 */
export function taskGrantClass(action = {}) {
  const type = action?.type;
  if (typeof type !== "string") return null;
  if (READS.includes(type)) return type;
  // Only the table's own kinds of work: a type named like a built-in ("constructor") is none (review 32).
  const work = Object.hasOwn(WORK, type) ? WORK[type] : null;
  if (!work) return null;
  const entries = entriesOf(action);
  if (!entries || flagged(entries) || carriesPayee(entries)) return null;
  const bags = places(action);
  if (CREATE_ONLY.has(type) && (bags.some(([, bag]) => given(bag.id)) || given(action.recordId))) return null;
  // Committing words are read in every place, at any depth, under the class keys and the state keys.
  if (valuesUnder(entries, new Set([...work.keys, ...STATE_KEYS])).some(commits)) return null;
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
