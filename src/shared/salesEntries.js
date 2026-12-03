/**
 * Sales entries for an accounting package, from invoices already sent.
 *
 * The file has the structure the French tax code fixes for accounting entries (article A. 47 A-1
 * of the Livre des procédures fiscales, VI, VII and XII): eighteen named fields in a fixed order,
 * a first line carrying their names, zones separated by a tabulation or "|", dates as AAAAMMJJ,
 * a comma before the decimals and no thousands separator. Sage 50, Sage Active and EBP
 * Comptabilité each document importing a text file of that structure.
 *
 * It is not the company's "fichier des écritures comptables": that one covers every journal of a
 * financial year and comes out of the accounting package itself. This one carries one journal's
 * sales, to be imported there.
 *
 * Account numbers are the accountant's: nothing here chooses one. An invoice the settings cannot
 * book is left out with its reason, never booked approximately.
 */

export const FEC_FIELDS = Object.freeze(["JournalCode", "JournalLib", "EcritureNum", "EcritureDate", "CompteNum", "CompteLib", "CompAuxNum", "CompAuxLib", "PieceRef", "PieceDate", "EcritureLib", "Debit", "Credit", "EcritureLet", "DateLet", "ValidDate", "Montantdevise", "Idevise"]);
export const ENTRY_SEPARATORS = Object.freeze({ tab: "\t", pipe: "|" });
/** Invoices that can no longer return to a draft without the client refusing them. */
export const BOOKABLE_STATES = Object.freeze(["submitted", "accepted", "paid"]);
export const ENTRY_LIMITS = Object.freeze({ vatRates: 8, label: 60, journal: 10 });

const REPLACED = { "œ": "oe", "Œ": "OE", "€": "EUR", "’": "'", "‘": "'", "“": '"', "”": '"', "–": "-", "—": "-", "…": "...", "\u00a0": " ", "\u202f": " " };
// Code points that ISO 8859-15 and Windows-1252 do not share with ISO 8859-1.
const NOT_SHARED = new Set([0xa4, 0xa6, 0xa8, 0xb4, 0xb8, 0xbc, 0xbd, 0xbe]);

/**
 * Text that reads the same in ISO 8859-15 (allowed by the tax code) and in Windows "ANSI" (what
 * Sage 50 asks for), with nothing that could be taken for a separator.
 */
export function latinText(value, max = 200) {
  let out = "";
  for (const ch of String(value ?? "").normalize("NFC").replace(/[\t|\r\n]+/g, " ")) {
    const mapped = REPLACED[ch] ?? ch;
    for (const c of mapped) {
      const code = c.codePointAt(0);
      out += code < 0x20 || code === 0x7f || (code >= 0x80 && code < 0xa0) || code > 0xff || NOT_SHARED.has(code) ? "?" : c;
    }
  }
  return out.replace(/ +/g, " ").trim().slice(0, max);
}

const account = (value) => String(value ?? "").replace(/\s+/g, "").toUpperCase();
// "dont les trois premiers caractères doivent correspondre à des chiffres" (A. 47 A-1, VII).
const ACCOUNT = /^\d{3}[0-9A-Z]{0,12}$/;
const AUXILIARY = /^[0-9A-Z][0-9A-Z._-]{0,16}$/;

/** The accountant's settings, checked. Throws on what an accounting package would refuse. */
export function normalizeAccounting(input = {}) {
  const journalCode = latinText(input.journalCode, ENTRY_LIMITS.journal).toUpperCase(), journalLabel = latinText(input.journalLabel, ENTRY_LIMITS.label);
  if (!/^[0-9A-Z]{1,10}$/.test(journalCode) || !journalLabel) throw new Error("Give the sales journal a code and a name.");
  const side = (number, label) => {
    const n = account(number), l = latinText(label, ENTRY_LIMITS.label);
    if (!ACCOUNT.test(n) || !l) throw new Error("Each account needs a number starting with three digits, and a name.");
    return [n, l];
  };
  const [customerAccount, customerLabel] = side(input.customerAccount, input.customerLabel);
  const [revenueAccount, revenueLabel] = side(input.revenueAccount, input.revenueLabel);
  const seen = new Set(), vat = (Array.isArray(input.vat) ? input.vat : []).map((row) => {
    const rate = Number(row?.rate), [n, l] = side(row?.account, row?.label);
    if (!Number.isFinite(rate) || rate <= 0 || rate > 100 || seen.has(rate)) throw new Error("Each VAT rate is listed once, above zero.");
    seen.add(rate);
    return { rate, account: n, label: l };
  });
  if (vat.length > ENTRY_LIMITS.vatRates) throw new Error("Too many VAT rates.");
  const clients = {};
  for (const [id, code] of Object.entries(input.clients && typeof input.clients === "object" ? input.clients : {})) {
    const c = account(code);
    if (!c) continue;
    if (!AUXILIARY.test(c)) throw new Error("A client account code holds letters, digits, dots and dashes only.");
    clients[String(id).slice(0, 100)] = c;
  }
  return { journalCode, journalLabel, customerAccount, customerLabel, revenueAccount, revenueLabel, vat, clients, separator: input.separator === "pipe" ? "pipe" : "tab" };
}

export const entryDay = (ms) => new Date(ms).toISOString().slice(0, 10).replaceAll("-", "");
/** Cents as the tax code writes a number: comma before the decimals, no thousands separator. */
export const entryAmount = (cents) => `${Math.trunc(cents / 100)},${String(cents % 100).padStart(2, "0")}`;

/** Why an invoice cannot be booked from these settings, or "" when it can. */
export function entryIssue(invoice, settings) {
  if (!invoice?.number || !BOOKABLE_STATES.includes(invoice.status)) return "not_sent";
  if ((invoice.currency || "EUR") !== "EUR") return "currency";
  if (!Number.isFinite(invoice.issuedAt)) return "date";
  // An advance already received is booked against its own account, which is not ours to choose.
  if (invoice.advanceAppliedCents) return "advance";
  for (const line of invoice.lines || []) if (line.vatCents && !settings.vat.some((v) => v.rate === Number(line.vatRate))) return "vat_account";
  return "";
}

/**
 * One balanced entry for one invoice: the client owes the total, the sale and each rate of VAT
 * are credited. Amounts are the invoice's own cents, never recomputed from a rate.
 */
export function invoiceEntry(invoice, settings, clientName = "") {
  const issue = entryIssue(invoice, settings);
  if (issue) return { issue, lines: [] };
  const day = entryDay(invoice.issuedAt), piece = latinText(invoice.number, 40), label = latinText(`Facture ${invoice.number} ${clientName}`, ENTRY_LIMITS.label);
  const aux = settings.clients[invoice.clientId] || "";
  const row = (accountNumber, accountLabel, debit, credit, auxiliary = "") => ({
    JournalCode: settings.journalCode, JournalLib: settings.journalLabel, EcritureNum: piece, EcritureDate: day, CompteNum: accountNumber, CompteLib: accountLabel,
    CompAuxNum: auxiliary, CompAuxLib: auxiliary ? latinText(clientName, ENTRY_LIMITS.label) : "", PieceRef: piece, PieceDate: day, EcritureLib: label,
    Debit: entryAmount(debit), Credit: entryAmount(credit), EcritureLet: "", DateLet: "", ValidDate: day, Montantdevise: "", Idevise: "",
  });
  const byRate = new Map();
  for (const line of invoice.lines || []) if (line.vatCents) byRate.set(Number(line.vatRate), (byRate.get(Number(line.vatRate)) || 0) + line.vatCents);
  const vatLines = [...byRate].sort((a, b) => a[0] - b[0]).map(([rate, cents]) => { const v = settings.vat.find((x) => x.rate === rate); return { cents, line: row(v.account, v.label, 0, cents) }; });
  const vatCents = vatLines.reduce((s, v) => s + v.cents, 0);
  if (!(invoice.totalCents > 0) || invoice.subtotalCents + vatCents !== invoice.totalCents) return { issue: "unbalanced", lines: [] };
  return { issue: "", lines: [row(settings.customerAccount, settings.customerLabel, invoice.totalCents, 0, aux), row(settings.revenueAccount, settings.revenueLabel, 0, invoice.subtotalCents), ...vatLines.map((v) => v.line)] };
}

/** The file's text: the field names, then one record per line of entry. */
export function entriesText(lines, separator = "tab") {
  const sep = ENTRY_SEPARATORS[separator] || "\t";
  return [FEC_FIELDS.join(sep), ...lines.map((l) => FEC_FIELDS.map((f) => l[f] ?? "").join(sep))].join("\r\n") + "\r\n";
}

/** One byte per character: every character left by latinText is below U+0100. */
export function entriesBytes(text) {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); out[i] = c > 0xff ? 0x3f : c; }
  return out;
}
