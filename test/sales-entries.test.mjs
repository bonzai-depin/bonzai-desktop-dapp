import test from "node:test";
import assert from "node:assert/strict";
import { FEC_FIELDS, normalizeAccounting, invoiceEntry, entriesText, entriesBytes, latinText, entryAmount } from "../src/shared/salesEntries.js";

const settings = () => normalizeAccounting({ journalCode: "ve", journalLabel: "Ventes", customerAccount: "411000", customerLabel: "Clients", revenueAccount: "706000", revenueLabel: "Prestations de services", vat: [{ rate: 20, account: "445710", label: "TVA collectée 20 %" }, { rate: 10, account: "445712", label: "TVA collectée 10 %" }], clients: { c1: "acme" } });
const invoice = (over = {}) => ({ id: "i1", clientId: "c1", number: "BZF-2026-00007", status: "submitted", currency: "EUR", issuedAt: Date.parse("2026-11-18T12:00:00Z"), lines: [{ vatRate: 20, subtotalCents: 100000, vatCents: 20000 }, { vatRate: 10, subtotalCents: 3333, vatCents: 333 }], subtotalCents: 103333, vatCents: 20333, totalCents: 123666, ...over });
const cents = (s) => Math.round(Number(s.replace(",", ".")) * 100);

test("the file carries the eighteen fields of article A. 47 A-1 in its order, written its way", () => {
  // An accounting package imports this structure and no other: order, names, date and number format are the law's.
  assert.deepEqual(FEC_FIELDS.slice(0, 5), ["JournalCode", "JournalLib", "EcritureNum", "EcritureDate", "CompteNum"]);
  assert.equal(FEC_FIELDS.length, 18);
  const { lines } = invoiceEntry(invoice(), settings(), "ACME");
  const text = entriesText(lines, "tab"), rows = text.split("\r\n").slice(0, -1).map((r) => r.split("\t"));
  assert.deepEqual(rows[0], [...FEC_FIELDS]);
  assert.ok(rows.every((r) => r.length === 18));
  assert.deepEqual([rows[1][3], rows[1][9], rows[1][15]], ["20261118", "20261118", "20261118"]);
  assert.deepEqual([rows[1][11], rows[1][12]], ["1236,66", "0,00"]);
  assert.equal(entryAmount(123456789), "1234567,89");
  assert.equal(entriesText(lines, "pipe").split("\r\n")[0], FEC_FIELDS.join("|"));
});

test("an invoice becomes one balanced entry: the client owes the total, the sale and each VAT rate are credited", () => {
  const { lines, issue } = invoiceEntry(invoice(), settings(), "ACME");
  assert.equal(issue, "");
  assert.deepEqual(lines.map((l) => [l.CompteNum, l.Debit, l.Credit]), [["411000", "1236,66", "0,00"], ["706000", "0,00", "1033,33"], ["445712", "0,00", "3,33"], ["445710", "0,00", "200,00"]]);
  assert.equal(lines.reduce((s, l) => s + cents(l.Debit), 0), lines.reduce((s, l) => s + cents(l.Credit), 0));
  // The client's own account is named only where the accountant gave one.
  assert.deepEqual([lines[0].CompAuxNum, lines[0].CompAuxLib, lines[1].CompAuxNum], ["ACME", "ACME", ""]);
  assert.ok(lines.every((l) => l.EcritureNum === "BZF-2026-00007" && l.PieceRef === "BZF-2026-00007" && l.JournalCode === "VE"));
});

test("an invoice the accounts cannot book is left out with its reason, never booked approximately", () => {
  const s = settings();
  assert.equal(invoiceEntry(invoice({ status: "validated" }), s).issue, "not_sent");
  assert.equal(invoiceEntry(invoice({ status: "draft" }), s).issue, "not_sent");
  assert.equal(invoiceEntry(invoice({ currency: "USD" }), s).issue, "currency");
  assert.equal(invoiceEntry(invoice({ advanceAppliedCents: 5000 }), s).issue, "advance");
  assert.equal(invoiceEntry(invoice({ lines: [{ vatRate: 5.5, subtotalCents: 1000, vatCents: 55 }], subtotalCents: 1000, totalCents: 1055 }), s).issue, "vat_account");
  assert.equal(invoiceEntry(invoice({ totalCents: 123667 }), s).issue, "unbalanced");
  // No VAT at all needs no VAT account.
  assert.equal(invoiceEntry(invoice({ lines: [{ vatRate: 0, subtotalCents: 1000, vatCents: 0 }], subtotalCents: 1000, totalCents: 1000 }), normalizeAccounting({ ...s, vat: [] })).lines.length, 2);
});

test("account numbers are the accountant's and are refused when a package would refuse them", () => {
  const base = { journalCode: "VE", journalLabel: "Ventes", customerAccount: "411000", customerLabel: "Clients", revenueAccount: "706000", revenueLabel: "Ventes" };
  assert.throws(() => normalizeAccounting({ ...base, journalCode: "" }), /sales journal/);
  assert.throws(() => normalizeAccounting({ ...base, revenueAccount: "VENTES" }), /three digits/);
  assert.throws(() => normalizeAccounting({ ...base, vat: [{ rate: 20, account: "445710", label: "TVA" }, { rate: 20, account: "445711", label: "TVA" }] }), /once/);
  assert.throws(() => normalizeAccounting({ ...base, clients: { c1: "a b/c" } }), /client account code/);
  assert.deepEqual(normalizeAccounting({ ...base, customerAccount: " 411 000 ", clients: { c1: "", c2: "c-200" } }).clients, { c2: "C-200" });
});

test("text reads the same in ISO 8859-15 and in Windows ANSI, and can never be taken for a separator", () => {
  assert.equal(latinText("Société\tGénérale | Cœur à 5 € – « test » 維修"), "Société Générale Coeur à 5 EUR - « test » ??");
  const bytes = entriesBytes("é|à\r\n");
  assert.deepEqual([...bytes], [0xe9, 0x7c, 0xe0, 0x0d, 0x0a]);
});
