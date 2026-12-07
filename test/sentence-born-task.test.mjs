import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gateAction, actOfAction } from "../src/services/company/governance.solo.js";
import { commandTask, COMMAND_LABEL } from "../src/shared/maintenanceCommands.js";

/**
 * A task the owner typed on a brief is carried out by the team's task loop. Whatever words reach it,
 * it never pays, sends outside, publishes or deletes on its own: each such action waits for the
 * owner with its details, even where the team's veto modes let other work through without asking.
 */
const queued = [];
const withApprovals = async (run) => {
  const previous = globalThis.window;
  globalThis.window = { electronAPI: { db: { approvals: { enqueue: async (companyId, row) => { queued.push(row); return { id: `p${queued.length}` }; } }, audit: { append: async (companyId, entry) => ({ id: "a", ...entry }) } } } };
  try { return await run(); } finally { globalThis.window = previous; }
};
// A team that lets client notices, contact clean-ups and small spends go without asking.
const lenient = { id: "team", rules: { vetoMode: { "gmao.notifyClient": "auto-execute", "crm.deleteContact": "auto-execute", "spend.under.10": "auto-execute", "social.post": "auto-execute" } } };

test("every action that pays, sends, publishes or deletes is named as such, whatever its namespace", () => {
  for (const [type, act] of [["paySupplier", "pay"], ["transfer", "pay"], ["stripe.refund", "pay"], ["stripe.chargeOnFile", "pay"], ["smartAgent.withdrawEarnings", "pay"], ["payment.collect", "pay"],
    ["email.send", "send"], ["replyToInbox", "send"], ["gmao.notifyClient", "send"], ["x.dmUser", "send"], ["publishContent", "publish"], ["broadcastChannel", "publish"], ["social.post", "publish"],
    ["crm.deleteContact", "delete"], ["retireOutput", "delete"], ["drive.trashFile", "delete"]]) assert.equal(actOfAction({ type }), act, type);
  for (const type of ["gmao.createWorkOrder", "records.prepareMessage", "billing.recordPayment", "produce", "crm.archiveContact"]) assert.equal(actOfAction({ type }), null, type);
  assert.equal(actOfAction({ type: "gmao.saveInvoice", status: "sent" }), "send");
});

test("a sentence-born task cannot complete a payment, a sending or a deletion on its own, even where the team lets them pass", async () => {
  await withApprovals(async () => {
    for (const action of [{ type: "gmao.notifyClient", text: "Votre intervention est confirmée" }, { type: "crm.deleteContact", id: "durand" }, { type: "social.post", text: "Chantier Durand terminé" }]) {
      // Other work of the team goes through as its veto modes say.
      assert.equal((await gateAction("team", lenient, action, { issueId: "i1", stepId: "s1" })).pass, true, `${action.type} from other work`);
      const held = await gateAction("team", lenient, action, { issueId: "i1", stepId: "s1", sentenceBorn: true });
      assert.deepEqual([held.pass, held.mode, typeof held.queued], [false, "pause-for-approval", "string"], `${action.type} from a sentence`);
    }
    // A payment waits for the owner from any task, and its amount and payee are what the owner approves.
    const pay = { type: "paySupplier", amount: 5, to: "Durand" };
    const held = await gateAction("team", lenient, pay, { issueId: "i1", stepId: "s2", sentenceBorn: true });
    assert.equal(held.pass, false);
    assert.deepEqual(queued.at(-1).action, pay);
    // An action that does none of the four is the team's ordinary work.
    assert.equal((await gateAction("team", { id: "team", rules: {} }, { type: "gmao.createWorkOrder", title: "Visite" }, { sentenceBorn: true })).pass, true);
  });
});

test("the task loop knows a task from the brief, and holds it at the gate and again at dispatch", async () => {
  // The brief hands over the owner's words with the label the loop reads.
  assert.deepEqual(commandTask("Prépare le planning de la semaine", "CEO").labels, [COMMAND_LABEL]);
  const brief = readFileSync(new URL("../src/components/company/CompanyBrief.vue", import.meta.url), "utf8");
  assert.match(brief, /labels: \[COMMAND_LABEL\]/, "the team brief's task no longer carries the label the gate reads");
  globalThis.localStorage ??= { getItem: () => null, setItem() {} };
  const previous = globalThis.window;
  globalThis.window = { electronAPI: {} };
  try {
    const { dispatchAction } = await import("../src/services/company/dispatcher.js");
    // Without the owner's approval of these exact details, nothing is dispatched.
    await assert.rejects(dispatchAction({ id: "team", rules: {} }, "CEO", null, { type: "gmao.notifyClient", text: "Bonjour" }, { sentenceBorn: true }), /explicit owner approval/);
    await assert.rejects(dispatchAction({ id: "team", rules: {} }, "CEO", null, { type: "crm.deleteContact", id: "durand" }, { sentenceBorn: true }), /explicit owner approval/);
  } finally { globalThis.window = previous; }
  const dispatcher = readFileSync(new URL("../src/services/company/dispatcher.js", import.meta.url), "utf8");
  assert.match(dispatcher, /const sentenceBorn = !!issue\.labels\?\.includes\(COMMAND_LABEL\)/);
  assert.equal((dispatcher.match(/sentenceBorn[,\s}]/g) || []).length >= 3, true, "the gate or the dispatch of a task's step no longer says the task came from a sentence");
});
