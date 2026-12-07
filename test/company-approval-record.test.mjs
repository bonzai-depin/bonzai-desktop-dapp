import test from "node:test";
import assert from "node:assert/strict";
import {
  approvalRecordTarget,
  approvalRecordLabel,
  approvalRecordTitle,
} from "../src/services/company/approvalRecord.js";
import { approvalSummary, approvalSentence } from "../src/services/company/approvalPresentation.js";
import { ACTION_LABELS } from "../src/services/company/actionLabels.js";
import { ACTION_CLASSES } from "../src/services/company/charter.js";
import { EXTERNAL_ACTIONS } from "../src/services/company/governance.solo.js";
import { readFileSync } from "node:fs";
test("record-backed approvals retain their exact record and revision for owner inspection", () => {
  const invoice = {
    type: "billing.chorusAction",
    recordId: "invoice-42",
    input: { revision: 7, operation: "submit" },
  };
  assert.deepEqual(approvalRecordTarget(invoice), {
    kind: "invoice",
    id: "invoice-42",
    revision: 7,
  });
  assert.equal(
    approvalRecordLabel(approvalRecordTarget(invoice), "fr"),
    "Voir la facture",
  );
  const summary = approvalSummary(invoice, {}, "en");
  assert.equal(summary.title, "Submit invoice to Chorus");
  assert.ok(summary.fields.some((f) => f.value === "invoice-42"));
  assert.ok(summary.fields.some((f) => f.value === "7"));
  const rfq = {
    type: "purchasing.sendRfq",
    recordId: "rfq-19",
    input: { revision: 0 },
  };
  assert.deepEqual(approvalRecordTarget(rfq), {
    kind: "rfq",
    id: "rfq-19",
    revision: 0,
  });
  assert.equal(
    approvalRecordLabel(approvalRecordTarget(rfq), "en"),
    "View supplier request",
  );
  assert.equal(
    approvalRecordTitle(rfq, "fr"),
    "Envoyer la demande fournisseur",
  );
  for (const type of ["purchasing.approveRequest", "purchasing.issueOrder"]) {
    const action = {
      type,
      recordId: "purchase-8",
      input: { revision: 4, quoteRevision: 12 },
    };
    const target = approvalRecordTarget(action);
    assert.deepEqual(target, {
      kind: "purchaseRequest",
      id: "purchase-8",
      revision: 4,
    });
    assert.equal(approvalRecordLabel(target, "en"), "View purchase request");
    assert.equal(approvalRecordLabel(target, "fr"), "Voir la demande d’achat");
    assert.ok(
      approvalSummary(action, {}, "en").fields.some(
        (f) => f.value === "purchase-8",
      ),
    );
  }
  for (const action of [
    { type: "email.send", recordId: "x" },
    { type: "billing.chorusAction" },
    { type: "purchasing.sendRfq", recordId: " " },
  ])
    assert.equal(approvalRecordTarget(action), null);
});

test('message approvals inspect the exact saved message rather than another invoice draft',()=>{
 const target=approvalRecordTarget({type:'records.sendMessage',recordId:'message-42',input:{revision:1}});
 assert.deepEqual(target,{kind:'recordMessage',id:'message-42',revision:1});
 assert.equal(approvalRecordLabel(target,'fr'),'Voir le message');
});

// The brief tells the owner what an agent wants to do, in their language: never the action's kind in
// code, and never English in a Japanese, Korean, Chinese, Spanish or Russian app.
test("a waiting agent action reads as a sentence in each of the seven languages", () => {
  const chorus = { type: "billing.chorusAction", recordId: "invoice-42", input: { operation: "submit" } };
  assert.equal(approvalSentence(chorus, "Coordinateur", "fr"), "Coordinateur demande votre accord : Déposer la facture dans Chorus");
  assert.equal(approvalSentence(chorus, "Coordinator", "en"), "Coordinator asks for your approval: Submit invoice to Chorus");
  assert.equal(approvalSentence(chorus, "", "ja"), "チームがあなたの承認を求めています：Chorusに請求書を提出");
  assert.equal(approvalSentence({ type: "purchasing.approveRequest", recordId: "p-8", input: { decision: "rejected" } }, "Acheteur", "es"), "Acheteur pide su aprobación: Rechazar la solicitud de compra");
  const kinds = [...Object.keys(ACTION_LABELS), "team.requestInvoice", "team.requestQuote", "team.acceptDossier", "team.reportOutcome", "gmao.recordServiceAcceptance", "gmao.saveInvoice", "email.send", "records.sendMessage", "purchasing.issueOrder", "purchasing.sendRfq"];
  for (const locale of ["zh", "ko", "ja", "ru"]) for (const type of kinds) {
    const sentence = approvalSentence({ type, recordId: "r-1" }, "", locale);
    assert.doesNotMatch(sentence, /[a-z]{4,}/, `${locale} ${type}: ${sentence}`);
    assert.ok(!sentence.includes(type), `${locale} ${type}`);
  }
  for (const type of kinds) assert.doesNotMatch(approvalSentence({ type }, "", "es"), /\b(?:the|and|of|to|from)\b/i, type);
  for (const type of ["team.requestInvoice", "team.reportOutcome", "gmao.recordServiceAcceptance"]) assert.doesNotMatch(approvalSentence({ type }, "", "en"), /[éèàù’]/, type);
});

test("every action an agent can be stopped on reads in the owner's language, never in English", () => {
  // The veto classes, the actions that always wait, and every type the classifier names.
  const governance = readFileSync(new URL("../src/services/company/governance.solo.js", import.meta.url), "utf8");
  const classified = [...governance.slice(governance.indexOf("function _classify"), governance.indexOf("export async function gateAction")).matchAll(/action\.type === "([^"]+)"/g)].map((m) => m[1]);
  const types = [...new Set([...ACTION_CLASSES, ...EXTERNAL_ACTIONS, ...classified])];
  assert.ok(types.length >= 69, `${types.length} types`);
  const asked = (action, locale) => approvalSentence(action, "Coordinateur", locale);
  for (const type of types) {
    const action = type.startsWith("produce.") ? { type: "produce", pipeline: type.slice(8) } : { type };
    const en = approvalSummary(action, {}, "en").title;
    for (const locale of ["fr", "zh", "ko", "ja", "es", "ru"]) {
      const title = approvalSummary(action, {}, locale).title;
      assert.notEqual(title, en, `${locale} ${type} falls back to English: ${title}`);
      assert.ok(asked(action, locale).endsWith(title), `${locale} ${type}`);
    }
    // English names the act in words, never the raw type split into words.
    assert.match(en, /^[A-Z][a-z]+ /, `${type}: ${en}`);
  }
  assert.equal(asked({ type: "gmao.createWorkOrder" }, "fr"), "Coordinateur demande votre accord : Créer une intervention");
  assert.equal(asked({ type: "paySupplier", amount: 40 }, "es"), "Coordinateur pide su aprobación: Pagar a un proveedor");
  assert.equal(approvalSummary({ type: "produce", pipeline: "video" }, {}, "fr").title, "Créer une vidéo", "a creation names what it makes");
});
