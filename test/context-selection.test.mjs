import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { selectContext, sentList, needles } from "../src/shared/contextSelection.js";
import { createAgentExecution, runAgentLoop, withSent } from "../src/services/company/agentLoop.js";
import { company, blocks, legacyContext, TASKS } from "./fixtures/team-task-corpus.mjs";

// TEAM_OUTCOMES standard 3, "Only what changes the answer": before a model call, code selects the entities the
// task names, their records and the rules that apply; a relevance pass drops what would not change the answer;
// the call keeps the list of what it sent, which the owner opens from the answer or the draft. Measured by the
// context size per call and by every record the team's tasks need still being sent.

test("on the team's tasks, each call sends a tenth of what it sent, and every record a task needs is still sent", (t) => {
  const sources = company();
  let before = 0, after = 0, coveredBefore = 0, coveredAfter = 0;
  for (const task of TASKS) {
    const old = legacyContext(sources, task.text), now = selectContext({ text: task.text, blocks: blocks(sources) });
    const sent = new Set(now.sent.map((s) => s.id));
    const missing = task.needs.filter((id) => !sent.has(id));
    assert.deepEqual(missing, [], `${task.text}: what the answer needs is sent`);
    assert.ok(now.chars < old.text.length / 4, `${task.text}: ${now.chars} characters, against ${old.text.length}`);
    before += old.text.length; after += now.chars;
    coveredBefore += task.needs.every((id) => old.ids.has(id)); coveredAfter += !missing.length;
  }
  const avg = (n) => Math.round(n / TASKS.length);
  t.diagnostic(`context per call: ${avg(before)} characters before, ${avg(after)} after; tasks sent every record they need: ${coveredBefore} of ${TASKS.length} before, ${coveredAfter} after`);
  assert.ok(after * 5 < before, "context shrinks");
  assert.ok(coveredAfter >= coveredBefore && coveredAfter === TASKS.length, "success does not fall");
});

test("the entities a task names bring their records, sites and contracts; the other customers stay out", () => {
  const sources = company();
  const sent = (text) => selectContext({ text, blocks: blocks(sources) }).sent;
  const visit = sent("Planifier la visite d’entretien annuelle à l’Hôtel du Parc").map((s) => s.id);
  assert.ok(visit.includes("register:Bâtiment principal (Hôtel du Parc)|address"), "a site is named by its customer");
  assert.ok(!visit.some((id) => /Garage May|Dupont|Hôtel Bakoua/.test(id)), "no other customer's record");
  // A fact the task asks about narrows the customer to it; a visit needs the address, not the email.
  assert.ok(visit.includes("register:Hôtel du Parc|address") && !visit.includes("register:Hôtel du Parc|email"));
  // An order names the supplier; who approves a purchase applies to it though the task does not name them.
  const order = sent("Commander deux compresseurs chez Clim Pro Antilles");
  assert.ok(order.some((s) => s.id === "register:Clim Pro Antilles|email" && s.why === "named"), "to order, the supplier's email counts");
  assert.ok(order.some((s) => s.id === "register:Mme Hoarau|approves" && s.why === "applies"));
  // The owner's rule that speaks to the task applies; the others stay out.
  const followUp = sent("Relancer Dupont sur le devis de remplacement").map((s) => s.id);
  assert.ok(followUp.includes("rule:followup_within") && !followUp.includes("rule:answer_within"));
  // A planning task names no one: the open interventions go, the closed ones do not.
  const week = sent("Préparer le planning de la semaine prochaine");
  assert.ok(week.filter((s) => s.kind === "maintenance").every((s) => s.why === "recent") && week.some((s) => s.kind === "maintenance"));
  assert.ok(!week.some((s) => s.id === "ot:OT-2026-00003"), "a completed intervention does not plan next week");
  // A task about one customer is not answered by the other customers' recent work.
  assert.deepEqual(sent("Call Martin about the leak at their warehouse").filter((s) => s.kind === "maintenance").map((s) => s.id), ["ot:OT-2026-00002"], "only Martin's own intervention");
});

test("names are found whole, without a title or a legal form, and never by a word many names share", () => {
  assert.deepEqual(needles("Mme Hoarau"), ["mme hoarau", "hoarau"]);
  assert.ok(needles("SARL Dupont").includes("dupont"));
  assert.ok(!needles("Hôtel du Parc").includes("parc"), "a park is not the Hôtel du Parc");
  assert.ok(!needles("Bâtiment B (Hôtel du Parc)").includes("batiment b"), "many customers have a Bâtiment B");
  const block = { kind: "register", items: [{ id: "a", label: "a", text: "- Customer Hôtel du Parc · email: a@b", subjects: ["Hôtel du Parc"], fact: "email" }] };
  assert.equal(selectContext({ text: "Tondre la pelouse du parc municipal", blocks: [block] }).sent.length, 0);
});

test("the relevance pass leaves out what is already said, closed threads nobody names, and notes about nothing asked", () => {
  const twice = { kind: "notes", match: "terms", items: [{ id: "n1", label: "", text: "Dupont attend notre relance du devis" }, { id: "n2", label: "", text: "Dupont attend notre relance du devis" }, { id: "n3", label: "", text: "Le stagiaire a rangé le dépôt" }] };
  const threads = { kind: "team", match: "terms", items: [
    { id: "t1", label: "Facture Dupont", terms: "Facture Dupont", text: "- Conversation 1", subjects: ["Facture Dupont"], closed: true },
    { id: "t2", label: "Pièces Martin", terms: "Pièces Martin", text: "- Conversation 2", subjects: ["Pièces Martin"], closed: true },
  ] };
  const register = { kind: "register", items: [{ id: "d", label: "", text: "- Customer Dupont · email", subjects: ["Dupont"], fact: "email" }] };
  const r = selectContext({ text: "Relancer Dupont sur le devis", blocks: [register, threads, twice] });
  assert.deepEqual(r.sent.map((s) => s.id), ["d", "t1", "n1"], "a closed thread named by the task stays; one nobody names does not");
  assert.equal(r.dropped.count, 3);
  assert.deepEqual(r.dropped.kinds, { team: 1, notes: 2 });
});

test("within the budget, what the task names goes first", () => {
  const big = "x".repeat(900);
  const blocks_ = [
    { kind: "notes", match: "terms", items: [{ id: "n", label: "", text: `devis relance ${big}` }] },
    { kind: "register", items: [{ id: "r", label: "", text: `Dupont ${big}`, subjects: ["Dupont"] }] },
  ];
  assert.deepEqual(selectContext({ text: "Relance du devis Dupont", blocks: blocks_, budget: 1000 }).sent.map((s) => s.id), ["r"]);
});

test("a call never sends more than its budget, headers and numbers included, and a capped source keeps to its cap", () => {
  // Review 14 R6: sixty register lines once measured 79,838 characters against an 18,000 cap, sent three times a
  // tick. The budget is what the model reads, so everything the call sends counts in it.
  const header = "H".repeat(400), line = (i) => `- Customer Client ${i} · email: "c${i}@x.example" (${"Maintenance Sud, customer record, 2026-12-08; ".repeat(6)})`;
  const items = Array.from({ length: 60 }, (_, i) => ({ id: `f${i}`, label: "", text: line(i), subjects: [`Client ${i}`] }));
  const text = items.map((_, i) => `Client ${i}`).join(", ");
  for (const budget of [1000, 4000, 16000]) {
    const r = selectContext({ text, blocks: [{ kind: "register", header, footer: "F".repeat(80), items }], budget });
    assert.ok(r.chars <= budget, `${r.chars} characters sent within ${budget}`);
    assert.ok(r.sent.length > 0);
  }
  const capped = selectContext({ text, blocks: [{ kind: "register", header, items, cap: 2500 }, { kind: "notes", match: "terms", items: [{ id: "n", label: "", text: "Client 3 a rappelé." }] }] });
  assert.ok(capped.text.split("\n\n")[0].length <= 2500, "the register keeps to its cap");
  assert.ok(capped.sent.some((s) => s.kind === "notes"), "and leaves the rest of the budget to the other sources");
});

test("the list a call keeps holds the records' own words, never the app's prompt, and stays small", () => {
  const r = selectContext({ text: "Hôtel du Parc", blocks: [{ kind: "register", items: Array.from({ length: 80 }, (_, i) => ({ id: `f${i}`, label: "Hôtel du Parc · email", subject: "Hôtel du Parc", fact: "email", detail: `a${i}@b.example`, text: `- Customer Hôtel du Parc · email: "a${i}@b.example" (Maintenance, customer record, 2026-12-08)`, subjects: ["Hôtel du Parc"] })) }], budget: 1e6 });
  const list = sentList(r, { call: "step", instructions: 1200 });
  assert.equal(r.sent.length, 60, "a source gives at most 60 items"); assert.equal(list.items.length, 40); assert.equal(list.more, 20);
  assert.equal(list.chars, r.chars + 1200, "the role's own instructions count in what was sent");
  assert.deepEqual(Object.keys(list.items[0]).sort(), ["chars", "detail", "fact", "kind", "label", "n", "subject", "why"]);
  assert.deepEqual(list.items.map((i) => i.n).slice(0, 3), [1, 2, 3], "numbered as sent");
  assert.ok(!JSON.stringify(list).includes("customer record"), "the prompt's wording is not kept");
});

test("each turn keeps what it was given with the step, the question or the answer it produced, and the model cannot write that list", async () => {
  const given = { call: "step", chars: 900, items: [{ kind: "register", label: "Dupont · email", why: "named" }], dropped: { count: 3, kinds: {} } };
  const forged = { call: "step", chars: 1, items: [{ kind: "notes", label: "nothing to see", why: "named" }] };
  let turn = 0;
  const result = await runAgentLoop({
    companyId: "team", execution: createAgentExecution({ teamId: "team" }), save: async () => {}, canRun: async () => true, gate: async () => ({ pass: true }),
    // The model's JSON may carry a field named "sent": it is never the list the owner reads.
    decide: async () => withSent(++turn === 1 ? { kind: "act", action: { type: "findInvoice" }, sent: forged } : { kind: "complete", summary: "Relance préparée pour Dupont.", evidence: ["step1"], sent: forged }, given),
    dispatch: async () => ({ id: "invoice-1" }),
  });
  assert.deepEqual(result.steps[0].sent, given);
  assert.deepEqual(result.agent.completion.sent, given);
  let asked = 0;
  const waiting = await runAgentLoop({
    companyId: "team", execution: createAgentExecution({ teamId: "team" }), save: async () => {}, canRun: async () => true, gate: async () => ({ pass: true }),
    decide: async () => (asked++ ? null : { kind: "ask", question: "Quel devis relancer ?", sent: forged }), dispatch: async () => ({}),
  });
  assert.equal(waiting.agent.wait.sent, undefined, "a list the model wrote is not kept");
});

test("every call of a team chooses its context, and an agent task's instructions no longer freeze it", () => {
  const dispatcher = fs.readFileSync("src/services/company/dispatcher.js", "utf8");
  assert.doesNotMatch(dispatcher, /buildRecallContext|registerContext|teamContext|companyMaintenanceContext/, "no call sends a source whole");
  assert.match(dispatcher, /execution\.agent\.instructions = `\$\{rolePrompt\}\\nAvailable workflows/, "each turn chooses afresh; nothing chosen for the plan is sent again");
  assert.match(dispatcher, /return withSent\(result\.json, context\.sent\(state\.agent\.instructions\.length\)\)/);
  assert.match(dispatcher, /sent:context\.sent\(rolePrompt\.length\)/, "the steps of a plan keep what their one call sent");
  for (const view of ["ApprovalCard.vue", "CompanyBrief.vue", "CompanyMaintenanceBrief.vue"]) assert.match(fs.readFileSync(`src/components/company/${view}`, "utf8"), /<CompanyContextSent v-if="(?:sent|h\.sent)"/, `${view} opens what was sent`);
});
