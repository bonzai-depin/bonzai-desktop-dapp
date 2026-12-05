import test from "node:test";
import assert from "node:assert/strict";
import { classifyRobinhoodTool, RobinhoodMcpManager } from "../src/main/robinhood-mcp.js";
import { explainBrokerageTool, brokerageClassLabel, brokerageClassReason, callsWithoutConfirmation } from "../src/shared/brokerageTools.js";

test("classifies brokerage mutations conservatively", () => {
  for (const name of ["place_order", "cancel_order", "replace_order", "update_watchlist"]) {
    assert.equal(classifyRobinhoodTool(name), "mutation");
  }
});

test("keeps reviews separate from reads and execution", () => {
  assert.equal(classifyRobinhoodTool("preview_order"), "review");
  assert.equal(classifyRobinhoodTool("get_positions"), "read");
});

test("a capability nobody recognises is treated as a change to the account", () => {
  // The broker's server decides which capabilities exist and what they are called. One that moves
  // money or closes a position under a name BonzAI has never seen must not run on a single click.
  for (const name of ["transfer_funds", "withdraw_to_bank", "close_position", "exercise_option", "enable_margin", "liquidate", "ach_deposit"]) assert.equal(callsWithoutConfirmation(classifyRobinhoodTool(name)), false, name);
  for (const name of ["rebalance_portfolio", "ach_sweep", "toggle_drip", "margin_upgrade", "roll_contract", ""]) {
    const seen = explainBrokerageTool({ name });
    assert.deepEqual([seen.classification, seen.reason], ["mutation", "unrecognised"], name);
    assert.equal(callsWithoutConfirmation(seen.classification), false);
  }
  // A reading or reviewing word does not excuse an acting one beside it.
  for (const name of ["validate_and_submit_order", "preview_then_execute", "get_and_cancel_order", "quote_and_buy", "list_orders_and_delete", "getOrCreateOrder"]) assert.equal(classifyRobinhoodTool(name), "mutation", name);
  // A reading verb must lead the name; appearing somewhere in it is not enough.
  for (const name of ["positions_get_or_close", "account_view_reset", "margin_review"]) assert.equal(classifyRobinhoodTool(name), "mutation", name);
  for (const name of ["get_positions", "list_accounts", "search_instruments", "fetch_quote", "describe_account", "lookup_symbol", "getPortfolio", "view.history"]) assert.equal(classifyRobinhoodTool(name), "read", name);
  for (const name of ["preview_order", "review_order", "simulate_trade", "quote_option", "validate_order"]) assert.equal(classifyRobinhoodTool(name), "review", name);
});

test("a name that reads and acts is an account change", () => {
  // A broker may name a capability "get_and_withdraw_cash": starting with a reading verb must not let money leave on one click.
  for (const name of ["get_and_withdraw_cash", "lookup_then_send_wire", "fetchAccountAndDeposit", "view_close_position", "read_exercise_option", "get_then_liquidate", "list_and_enable_margin", "search_approve_transfer", "get_reset_password", "preview_and_transfer", "validate_then_wire"]) {
    const seen = explainBrokerageTool({ name });
    assert.deepEqual([seen.classification, seen.reason], ["mutation", "action_word"], name);
    assert.equal(callsWithoutConfirmation(seen.classification), false);
  }
  // A reading verb followed by a word nobody has classed is not trusted either, and the console says which word.
  for (const [name, word] of [["get_and_zap_funds", "and"], ["fetch_margin_upgrade", "margin"], ["list_beneficiary_payouts", "beneficiary"], ["preview_sweep", "sweep"], ["get_order", "order"], ["get_orders", "orders"]]) {
    const seen = explainBrokerageTool({ name });
    assert.equal(seen.classification, "mutation", name);
    if (seen.reason === "unknown_word") { assert.equal(seen.word, word, name); assert.match(brokerageClassReason(seen), new RegExp(`does not know what “${word}” does.*confirmation every time`)); }
  }
  // What only reads keeps running without a confirmation.
  for (const name of ["get_positions", "list_accounts", "get_account_balances", "get_option_chain", "fetch_quotes_by_symbols", "get_portfolio_history", "search_instruments", "getDividends"]) assert.equal(classifyRobinhoodTool(name), "read", name);
});

test("the broker's own hints can make a capability stricter and never looser", () => {
  assert.equal(classifyRobinhoodTool("get_positions", { readOnlyHint: false }), "mutation");
  assert.equal(classifyRobinhoodTool("preview_order", { destructiveHint: true }), "mutation");
  assert.equal(explainBrokerageTool({ name: "get_positions", annotations: { destructiveHint: true } }).reason, "server_hint");
  // A server saying "this is only a read" is not believed for a name that does not read.
  assert.equal(classifyRobinhoodTool("transfer_funds", { readOnlyHint: true, destructiveHint: false }), "mutation");
  assert.equal(classifyRobinhoodTool("place_order", { readOnlyHint: true }), "mutation");
});

test("the connector calls only known reads and reviews without the person's confirmation", async () => {
  const called = [];
  const manager = new RobinhoodMcpManager({ store: {}, safeStorage: {}, shell: {}, onState: () => {} });
  manager.client = { callTool: async (request) => { called.push(request.name); return { ok: true }; } };
  manager.state.tools = ["get_positions", "preview_order", "place_order", "transfer_funds", "close_position"].map((name) => ({ name, ...explainBrokerageTool({ name }) }));
  await manager.callTool({ name: "get_positions" });
  await manager.callTool({ name: "preview_order" });
  for (const name of ["place_order", "transfer_funds", "close_position"]) {
    await assert.rejects(manager.callTool({ name }), /fresh confirmation/, name);
    await assert.rejects(manager.callTool({ name, approved: "yes" }), /fresh confirmation/, "only an explicit approval counts");
  }
  assert.deepEqual(called, ["get_positions", "preview_order"]);
  await manager.callTool({ name: "transfer_funds", approved: true });
  assert.deepEqual(called, ["get_positions", "preview_order", "transfer_funds"]);
  // A class the list was given by mistake does not open the door: the call is classed again from the name.
  manager.state.tools = [{ name: "withdraw_all", classification: "read" }, { name: "sweep_cash", classification: undefined }];
  await assert.rejects(manager.callTool({ name: "withdraw_all" }), /fresh confirmation/);
  await assert.rejects(manager.callTool({ name: "sweep_cash" }), /fresh confirmation/);
  await assert.rejects(manager.callTool({ name: "not_listed", approved: true }), /unavailable/);
  // The console is told the class and why, for every capability.
  assert.deepEqual(manager.publicState().tools[0], { name: "withdraw_all", description: undefined, classification: "read", reason: undefined, word: undefined });
});

test("the console names each class the way the connector enforces it, and says why", () => {
  const shown = (name, annotations) => { const tool = { name, ...explainBrokerageTool({ name, annotations }) }; return [brokerageClassLabel(tool.classification), brokerageClassReason(tool)]; };
  let [label, why] = shown("get_positions");
  assert.equal(label, "Read only"); assert.match(why, /starts with “get”.*without a confirmation/);
  [label, why] = shown("preview_order");
  assert.equal(label, "Review only"); assert.match(why, /starts with “preview”.*places nothing/);
  [label, why] = shown("place_order");
  assert.equal(label, "Account change"); assert.match(why, /contains “place”.*confirmation every time/);
  [label, why] = shown("transfer_funds");
  assert.equal(label, "Account change"); assert.match(why, /contains “transfer”.*confirmation every time/);
  [label, why] = shown("rebalance_portfolio");
  assert.equal(label, "Account change"); assert.match(why, /does not recognise.*change to your account.*confirmation every time/);
  [label, why] = shown("get_positions", { readOnlyHint: false });
  assert.equal(label, "Account change"); assert.match(why, /broker’s server marks it/);
  // A class the console has never heard of is shown as the strict one, with the strict explanation.
  assert.equal(brokerageClassLabel("something_new"), "Account change");
  assert.match(brokerageClassReason({ classification: "something_new" }), /confirmation every time/);
  for (const classification of ["read", "review", "mutation", undefined]) assert.equal(brokerageClassLabel(classification) === "Account change", !callsWithoutConfirmation(classification));
});
