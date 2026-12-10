import test from "node:test";
import assert from "node:assert/strict";
import copy from "../src/i18n/operations-copy.json" with { type: "json" };
import locales from "../src/i18n/operations-locales.json" with { type: "json" };
import { approvalCard } from "../src/services/company/approvalCard.js";
import { ARGUMENT_LABELS, ENUM_KEYS, VALUE_WORDS, argumentLabel, argumentValue } from "../src/services/company/approvalArguments.js";
import { ARGUMENT_KEYS, DECLARED_VALUES } from "./helpers/action-arguments.mjs";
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
