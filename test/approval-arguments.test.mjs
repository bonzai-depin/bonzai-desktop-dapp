import test from "node:test";
import assert from "node:assert/strict";
import copy from "../src/i18n/operations-copy.json" with { type: "json" };
import locales from "../src/i18n/operations-locales.json" with { type: "json" };
import { approvalCard } from "../src/services/company/approvalCard.js";
import { ARGUMENT_LABELS, ENUM_KEYS, VALUE_WORDS, argumentLabel, argumentValue } from "../src/services/company/approvalArguments.js";
import { ARGUMENT_KEYS, DECLARED_VALUES, ENGINE_KEYS } from "./helpers/action-arguments.mjs";
import { operationText } from "../src/i18n/operations.js";
import { maintenanceViews, workspaceViews } from "../src/services/company/workspaceNavigation.js";
import { teamGettingStarted } from "../src/services/company/gettingStarted.js";

// The owner allows or refuses an action from what its card says. An argument shown as the agent's key
// ("customerId", "amountCents") with its raw value ("true", "invoice_paid", 120000, 1765360800000) asks the owner
// to read the agent's code: they cannot tell what they would allow. Each argument is shown under a label in their
// language, its value in words, and nothing the action carries is left off.
const LOCALES = ["en", "fr", "es", "ja", "ko", "ru", "zh"];
// Names written the same way in every script.
const NAMES = /WhatsApp|Chorus Pro|PDF|HTML|SMS|SIRET/g;

/** Whether the catalog holds this English sentence in this language, rather than falling back to English. */
function translated(source, locale) {
  const key = copy.keys[source];
  if (!key || !copy.en[key]) return false;
  if (locale === "en") return true;
  return Boolean(locale === "fr" ? copy.fr[key] : locales[locale]?.[key]);
}

test("every argument a team can write has a label in each of the seven languages", () => {
  assert.ok(ARGUMENT_KEYS.length > 300, `${ARGUMENT_KEYS.length} argument keys read`);
  for (const key of ARGUMENT_KEYS) {
    const source = ARGUMENT_LABELS[key];
    assert.ok(source, `${key}: a label`);
    assert.notEqual(argumentLabel(key, "en"), key, `${key}: the label is not the key`);
    for (const locale of LOCALES) {
      assert.ok(translated(source, locale), `${locale} ${key}: "${source}" is in the catalog`);
      if (["ja", "ko", "ru", "zh"].includes(locale)) {
        assert.doesNotMatch(argumentLabel(key, locale).replace(NAMES, ""), /[A-Za-z]{3,}/, `${locale} ${key}: ${argumentLabel(key, locale)}`);
      }
    }
  }
});

test("every value an enumerated argument is declared to take reads as words, and a trade's codes stay as written", () => {
  for (const [key, values] of Object.entries(DECLARED_VALUES)) {
    for (const value of values) {
      // DI, TRAVAUX, ESP: the codes the trade and its customers write.
      if (/^[A-Z]+$/.test(value)) {
        for (const locale of LOCALES) assert.equal(argumentValue(key, value, { locale }), value, `${key}=${value}`);
        continue;
      }
      assert.ok(ENUM_KEYS.has(key), `${key} is shown in words`);
      const source = VALUE_WORDS[value];
      assert.ok(source, `${key}=${value}: words`);
      assert.notEqual(argumentValue(key, value, { locale: "en" }), value, `${key}=${value}: not the raw value`);
      for (const locale of LOCALES) {
        assert.ok(translated(source, locale), `${locale} ${key}=${value}: "${source}" is in the catalog`);
        if (["ja", "ko", "ru", "zh"].includes(locale)) {
          assert.doesNotMatch(argumentValue(key, value, { locale }).replace(NAMES, ""), /[A-Za-z]{3,}/, `${locale} ${key}=${value}`);
        }
      }
    }
  }
});

const TEAMS = [
  { id: "team-sales", name: "Atelier Lumière", charter: { rules: { currency: "EUR" } } },
  { id: "team-north", name: "Maintenance Nord" },
];

test("the card shows each argument under its label, its value in words, in the owner's language", () => {
  const action = {
    type: "sales.saveRecord",
    companyId: "team-sales",
    input: { type: "opportunity", stage: "proposal", amountCents: 120000, nextAt: Date.UTC(2026, 11, 31, 9), confirmed: true, targetTeamId: "team-north" },
  };
  const en = approvalCard(action, { locale: "en", teams: TEAMS });
  const shown = Object.fromEntries(en.args.map((a) => [a.label, a.value]));
  assert.equal(shown.Type, "Opportunity");
  assert.equal(shown.Stage, "Proposal");
  assert.equal(shown.Amount, "€1,200.00");
  assert.match(shown["Next step on"], /Dec 31, 2026/);
  assert.equal(shown["Owner confirmation"], "Yes");
  assert.equal(shown["Receiving team"], "Maintenance Nord");
  assert.ok(!en.args.some((a) => a.key), `no raw key: ${en.args.filter((a) => a.key).map((a) => a.label)}`);
  for (const raw of ["opportunity", "proposal", "120000", "true", "team-north"]) assert.ok(!en.args.some((a) => a.value === raw), `${raw} is not shown raw`);

  const fr = Object.fromEntries(approvalCard(action, { locale: "fr", teams: TEAMS }).args.map((a) => [a.label, a.value]));
  assert.equal(fr.Stade, "Proposition");
  assert.equal(fr["Confirmation du propriétaire"], "Oui");
  assert.match(fr.Montant, /^1\s200,00\s€$/);
  const ja = approvalCard(action, { locale: "ja", teams: TEAMS });
  assert.ok(ja.args.some((a) => a.label === "段階" && a.value === "提案"), JSON.stringify(ja.args));
});

test("a status the summary shows is in words too, and a result reported to another team says what happened", () => {
  const action = { type: "team.reportOutcome", conversationId: "conv-1", status: "invoice_paid", reference: "F-2026-12", amountCents: 120000, currency: "EUR" };
  for (const [locale, words] of [["en", "Invoice paid"], ["fr", "Facture réglée"], ["ru", "Счёт оплачен"]]) {
    const card = approvalCard(action, { locale });
    assert.ok(card.args.some((a) => a.value === words), `${locale}: ${JSON.stringify(card.args)}`);
    assert.ok(!card.args.some((a) => a.value === "invoice_paid"), `${locale}: the raw status is not shown`);
  }
  const move = approvalCard({ type: "gmao.transitionWorkOrder", workOrderId: "wo-1", status: "waiting_parts" }, { locale: "fr" });
  assert.ok(move.args.some((a) => a.value === "Pièces attendues"), JSON.stringify(move.args));
});

test("nothing the action carries is left off: two arguments with the same value both show, and a key with no label shows as the key", () => {
  const card = approvalCard({ type: "sales.saveRecord", companyId: "team-sales", input: { confirmed: true, transportConfirmed: true, agentNote: "rush" } }, { locale: "en", teams: TEAMS });
  assert.ok(card.args.some((a) => a.label === "Owner confirmation" && a.value === "Yes"));
  assert.ok(card.args.some((a) => a.label === "Transport confirmed" && a.value === "Yes"));
  assert.ok(card.args.some((a) => a.label === "agentNote" && a.value === "rush" && a.key), "an argument no catalog knows is shown under its key");
});

test("dates read as dates, a day alone stays that day, and an amount keeps its currency", () => {
  assert.equal(argumentValue("dueDate", "2026-12-31", { locale: "en" }), "Dec 31, 2026");
  assert.equal(argumentValue("dueDate", "2026-12-31", { locale: "fr" }), "31 déc. 2026");
  assert.equal(argumentValue("unitPriceCents", 4550, { locale: "en", currency: "USD" }), "$45.50");
  assert.equal(argumentValue("amountCents", 4550, { locale: "en", currency: "" }), "45.5", "no currency is made up");
  assert.equal(argumentValue("requiredPieces", ["technical", "insurance"], { locale: "en" }), "Technical offer, Insurance");
  // A figure that is not a date, and free text, stay as the agent wrote them.
  assert.equal(argumentValue("dueDate", "next week", { locale: "en" }), "next week");
  assert.equal(argumentValue("subject", "draft", { locale: "en" }), "draft");
});

test("an argument's French label never renames a word the team's views already show in English", () => {
  // The catalog is looked up by its English and its French text alike. "Mission" is the French for the
  // argument label "Job" and also the English name of a team view: filed as a key, it renamed that view
  // "Job" in English and gave it the argument's translation everywhere else.
  const names = [...workspaceViews, ...maintenanceViews].map((view) => view.label)
    .concat(teamGettingStarted({}).steps.map(([title]) => title));
  assert.ok(names.includes("Mission"));
  for (const name of names) {
    const key = copy.keys[name];
    assert.ok(!key || copy.en[key] === name, `${name} is filed under the row of "${copy.en[key]}"`);
    assert.equal(operationText(name, "en"), name);
  }
  assert.equal(operationText("Job", "fr"), "Mission", "the argument keeps its French label");
});

test("an argument is left out only when the summary shows that same argument, never because another reads the same", () => {
  // A fee equal to the refund, a deposit equal to the bill, a copy to the same address: each is its own argument.
  const count = (card, value) => card.args.filter((a) => a.value === value).length;
  const refund = approvalCard({ type: "stripe.refund", chargeId: "ch_1", amount: 100, currency: "EUR", feeCents: 10000 }, { locale: "en", teams: TEAMS });
  assert.equal(count(refund, "€100.00"), 2, JSON.stringify(refund.args));
  const bill = approvalCard({ type: "qbo.payBill", companyId: "team-sales", amountCents: 25000, depositCents: 25000, currency: "EUR" }, { locale: "en", teams: TEAMS });
  assert.equal(count(bill, "€250.00"), 2, JSON.stringify(bill.args));
  const mail = approvalCard({ type: "email.send", to: "a@example.invalid", cc: "a@example.invalid", body: "Bonjour" }, { locale: "en", teams: TEAMS });
  assert.equal(count(mail, "a@example.invalid"), 2, JSON.stringify(mail.args));
  // The same argument, at the top and in the input, is still said once.
  const twice = approvalCard({ type: "email.send", to: "a@example.invalid", input: { to: "a@example.invalid" }, body: "Bonjour" }, { locale: "en", teams: TEAMS });
  assert.equal(count(twice, "a@example.invalid"), 1, JSON.stringify(twice.args));
  // The same key with another value in the input is a second argument, shown.
  const other = approvalCard({ type: "email.send", to: "a@example.invalid", input: { to: "b@example.invalid" }, body: "Bonjour" }, { locale: "en", teams: TEAMS });
  assert.equal(count(other, "b@example.invalid"), 1, JSON.stringify(other.args));
});

// Review 23 R4. What the engine would read differently from what the card shows is shown as written and marked: a
// day the calendar does not have, a figure that is not plain digits. Digits past 2^53 keep every digit. Every key an
// engine reads has a label in each language, so the owner never has to read the agent's code.
test("an impossible date or an unreadable amount is shown as written and marked, and every key an engine reads is named", () => {
  const en = { locale: "en", currency: "EUR" };
  assert.equal(argumentValue("dueDate", "2026-02-30", en), "2026-02-30 · not a valid date", "30 February is not read as 2 March");
  assert.equal(argumentValue("dueDate", "2024-02-29", en), "Feb 29, 2024");
  assert.equal(argumentValue("dueDate", "2026-12-10T25:00", en), "2026-12-10T25:00 · not a valid date");
  assert.equal(argumentValue("happenedAt", 1e20, en), "100000000000000000000 · not a valid date", "a time past the calendar does not break the card");
  assert.equal(argumentValue("dueDate", "2026-02-30", { locale: "fr" }), "2026-02-30 · date impossible");
  for (const value of [" ", "0x10", "1e3", "12,50", "Infinity"]) assert.equal(argumentValue("amountCents", value, en), `${value} · unreadable amount`, JSON.stringify(value));
  assert.equal(argumentValue("amount", "0x10", { locale: "fr", currency: "EUR" }), "0x10 · montant illisible");
  assert.equal(argumentValue("amountCents", "9007199254740993", en), "€90,071,992,547,409.93", "every digit past 2^53 is kept");
  assert.equal(argumentValue("amount", "9007199254740993", en), "€9,007,199,254,740,993.00");
  assert.equal(argumentValue("amountCents", -5, en), "-€0.05");
  const card = approvalCard({ type: "stripe.refund", chargeId: "ch_1", amountCents: "0x10", currency: "EUR" }, { locale: "en", teams: TEAMS });
  assert.ok(card.args.some((a) => a.label === "Amount" && a.value === "0x10 · unreadable amount"), JSON.stringify(card.args));
  assert.ok(ENGINE_KEYS.length > 90, `${ENGINE_KEYS.length} keys read by the engines`);
  for (const key of ["notifyCustomer", "billId", ...ENGINE_KEYS]) {
    assert.ok(ARGUMENT_LABELS[key], `${key}: a label`);
    for (const locale of LOCALES) assert.ok(translated(ARGUMENT_LABELS[key], locale), `${locale} ${key}: "${ARGUMENT_LABELS[key]}" is in the catalog`);
  }
  for (const source of ["{value} · not a valid date", "{value} · unreadable amount"]) for (const locale of LOCALES) assert.ok(translated(source, locale), `${locale}: ${source}`);
});

test("an action that refers to itself still opens its card, the repeat written as a cycle", () => {
  const loop = { note: "boucle" };
  loop.self = loop;
  const visit = approvalCard({ type: "maintenance.saveRecord", input: { kind: "visit", data: loop } }, { locale: "en", teams: TEAMS });
  assert.ok(visit.args.some((a) => a.value === '{"note":"boucle","self":"[cycle]"}'), JSON.stringify(visit.args));
  const mail = approvalCard({ type: "email.send", to: loop, body: "Bonjour" }, { locale: "en", teams: TEAMS });
  assert.match(mail.effect, /\[cycle\]/);
  const own = { type: "casework.saveRecord" };
  own.input = own;
  assert.doesNotThrow(() => approvalCard(own, { locale: "fr", teams: TEAMS }));
  // The same object twice, side by side, is no cycle: both are written out.
  const part = { ref: "P-1" };
  const twice = approvalCard({ type: "maintenance.saveRecord", input: { kind: "visit", data: { a: part, b: part } } }, { locale: "en", teams: TEAMS });
  assert.ok(twice.args.some((a) => a.value === '{"a":{"ref":"P-1"},"b":{"ref":"P-1"}}'), JSON.stringify(twice.args));
});
