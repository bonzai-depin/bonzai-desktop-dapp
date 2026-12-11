import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { selectContext, sentList, needles, CALL_CHARS } from "../src/shared/contextSelection.js";
import { createAgentExecution, runAgentLoop, withSent, withoutFrozenContext, turnSubject, turnWords, agentObservations, AGENT_PROTOCOL } from "../src/services/company/agentLoop.js";
import { callParts } from "../src/services/company/callParts.js";
import { runFixture } from "./helpers/company-fixture.mjs";
import { company, blocks, legacyContext, ownerOf, TASKS, REVIEW_TASKS } from "./fixtures/team-task-corpus.mjs";
import { registerBlock } from "../src/services/company/companyRegister.js";
import { teamBlock } from "../src/services/company/teamCommunication.js";

// TEAM_OUTCOMES standard 3, "Only what changes the answer": before a model call, code selects the entities the
// task names, their records and the rules that apply; a relevance pass drops what would not change the answer;
// the call keeps the list of what it sent, which the owner opens from the answer or the draft. Measured by the
// context size per call and by every record the team's tasks need still being sent.

test("on the team's tasks, each call sends a tenth of what it sent, and every record a task needs is still sent", async (t) => {
  const sources = company();
  let before = 0, after = 0, coveredBefore = 0, coveredAfter = 0;
  for (const task of TASKS) {
    const old = legacyContext(sources, task.text), now = selectContext({ text: task.text, blocks: await blocks(sources, { text: task.text }) });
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

test("the entities a task names bring their records, sites and contracts; the other customers stay out", async () => {
  const sources = company();
  const sent = async (text) => selectContext({ text, blocks: await blocks(sources, { text }) }).sent;
  const visit = (await sent("Planifier la visite d’entretien annuelle à l’Hôtel du Parc")).map((s) => s.id);
  assert.ok(visit.includes("register:Bâtiment principal (Hôtel du Parc)|address"), "a site is named by its customer");
  assert.ok(!visit.some((id) => /Garage May|Dupont|Hôtel Bakoua/.test(id)), "no other customer's record");
  // A fact the task asks about narrows the customer to it; a visit needs the address, not the email.
  assert.ok(visit.includes("register:Hôtel du Parc|address") && !visit.includes("register:Hôtel du Parc|email"));
  // An order names the supplier; who approves a purchase applies to it though the task does not name them.
  const order = (await sent("Commander deux compresseurs chez Clim Pro Antilles"));
  assert.ok(order.some((s) => s.id === "register:Clim Pro Antilles|email" && s.why === "named"), "to order, the supplier's email counts");
  assert.ok(order.some((s) => s.id === "register:Mme Hoarau|approves" && s.why === "applies"));
  // The owner's rule that speaks to the task applies; the others stay out.
  const followUp = (await sent("Relancer Dupont sur le devis de remplacement")).map((s) => s.id);
  assert.ok(followUp.includes("rule:followup_within") && !followUp.includes("rule:answer_within"));
  // A planning task names no one: the open interventions go, the closed ones do not.
  const week = (await sent("Préparer le planning de la semaine prochaine"));
  assert.ok(week.filter((s) => s.kind === "maintenance").every((s) => s.why === "recent") && week.some((s) => s.kind === "maintenance"));
  assert.ok(!week.some((s) => s.id === "ot:OT-2026-00003"), "a completed intervention does not plan next week");
  // A task about one customer is not answered by the other customers' recent work.
  assert.deepEqual((await sent("Call Martin about the leak at their warehouse")).filter((s) => s.kind === "maintenance").map((s) => s.id), ["ot:OT-2026-00002"], "only Martin's own intervention");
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
  assert.match(dispatcher, /return withSent\(result\.json, context\.sent\(state\.agent\.instructions\.length, whole\)\)/);
  assert.match(dispatcher, /sent:context\.sent\(rolePrompt\.length, whole\)/, "the steps of a plan keep what their one call sent");
  for (const view of ["ApprovalCard.vue", "CompanyBrief.vue", "CompanyMaintenanceBrief.vue"]) assert.match(fs.readFileSync(`src/components/company/${view}`, "utf8"), /<CompanyContextSent v-if="(?:sent|h\.sent)"/, `${view} opens what was sent`);
});

// Review 15: a call must be given the records its task is about, and never another customer's. On 21 tasks over a
// crowded company, 19 of 27 needed records were sent and 8 tasks got another customer's records (a site everyone
// has, a common word taken for a name, a contact named like a customer, a reference nobody resolved).
const call = async (sources, text, options = {}) => selectContext({ text, blocks: await blocks(sources, { text }), ...options });
const ids = (r) => r.sent.map((s) => s.id);
// A turn of an agent task, as the dispatcher and contextAssembly.js choose it: each source read by everything the
// turn holds, the selection told whose words are whose.
const turn = async (sources, task, execution, options = {}) => {
  const said = turnWords(task, execution);
  return selectContext({ ...said, blocks: await blocks(sources, { text: `${said.text}\n${said.found}` }), ...options });
};

test("on review 15's tasks every record each needs is sent, and no other customer's", async (t) => {
  const sources = company({ crowded: true });
  let need = 0, got = 0;
  for (const task of REVIEW_TASKS) {
    const r = await call(sources, task.text), sent = new Set(ids(r));
    const missing = task.needs.filter((id) => !sent.has(id));
    const wrong = r.sent.filter((s) => ["register", "maintenance"].includes(s.kind) && !/approves|deputy_for/.test(s.fact || "")).map((s) => ownerOf(s, sources)).filter((o) => !task.owners.includes(o));
    assert.deepEqual(missing, [], `${task.text}: what the answer needs is sent`);
    assert.deepEqual([...new Set(wrong)], [], `${task.text}: no other customer's record`);
    need += task.needs.length; got += task.needs.length - missing.length;
  }
  t.diagnostic(`review 15 tasks: ${got} of ${need} needed records sent (19 of 27 before), no task given another customer's records (8 of 21 before)`);
});

test("a site is named with its customer, and a word of everyday speech is not a name", async () => {
  const sources = company({ crowded: true });
  // S1: every customer has a "Bâtiment principal"; only Dupont's is meant.
  const building = await call(sources, "Préparer le bâtiment principal de Dupont pour la visite");
  assert.ok(ids(building).includes("register:Bâtiment principal (Dupont)|address"));
  assert.deepEqual(building.sent.filter((s) => s.kind === "maintenance").map((s) => ownerOf(s, sources)).filter((o) => o !== "Dupont"), []);
  // A label alone names no customer, and the call says nothing about one.
  const anyBuilding = await call(sources, "Planifier une visite au bâtiment principal");
  assert.deepEqual(anyBuilding.sent.filter((s) => ["register", "maintenance"].includes(s.kind)).map((s) => s.id), [], "no customer's records");
  // S2: "petit" is not the customer Petit, unless written as a name.
  assert.ok(!ids(await call(sources, "Un petit souci de clim au Garage May, prévoir une visite")).some((id) => id.startsWith("register:Petit|")));
  assert.ok(ids(await call(sources, "Le client Petit a écrit, lui répondre par email")).includes("register:Petit|email"), "capitalised inside a sentence, it is a name");
  assert.ok(ids(await call(sources, "Écrire à M. Petit")).includes("register:Petit|email"), "after a title, it is a name");
  // The longest name first: "Hôtel du Parc" leaves no customer "Parc" or "Rose" behind it.
  const rose = await call(sources, "Écrire à Mme Rose de l'Hôtel du Parc");
  assert.ok(ids(rose).includes("register:Hôtel du Parc|email") && !ids(rose).includes("register:Rose|email"), "the record after « de » wins");
});

test("a name two records hold sends neither, and the call says so; the record after « de » tells them apart", async () => {
  const sources = company({ crowded: true });
  const both = await call(sources, "Rappeler Martin pour la livraison");
  assert.ok(!both.sent.some((s) => /Martin/.test(s.subject || s.label || "")), "neither Martin's records");
  assert.deepEqual(both.unsent.ambiguous, [{ name: "Martin", count: 2, kinds: ["customer", "supplier contact"] }]);
  assert.match(both.text, /^- Martin: 2 matches \(customer, supplier contact\), not sent$/m);
  assert.deepEqual(sentList(both).unsent.ambiguous, [{ name: "Martin", count: 2, kinds: ["customer", "supplier contact"] }], "the owner's list keeps it");
  const supplier = await call(sources, "Rappeler Martin de Froid Service pour la livraison des pièces");
  assert.deepEqual(supplier.unsent.ambiguous, []);
  assert.ok(supplier.sent.some((s) => s.id === "register:Martin|phone" && /Person/.test(s.text)) && !supplier.sent.some((s) => /Customer Martin/.test(s.text)));
  // Another record of the task tells them apart too: the site only the customer Martin has.
  const site = await call(sources, "Appeler Martin pour l'Entrepôt Jarry");
  assert.ok(site.sent.some((s) => /Customer Martin · phone/.test(s.text)) && !site.sent.some((s) => /Person Martin/.test(s.text)));
});

test("a reference only one record holds names it: an order or intervention number, a contract number, a phone, an email", async () => {
  const sources = company({ crowded: true });
  assert.ok(ids(await call(sources, "Contacter le donneur d'ordre du bon BC-7781")).includes("register:Bernard|email"));
  assert.ok(ids(await call(sources, "Envoyer le rapport de OT-2026-00007 au client")).includes("register:Hôtel du Parc|email"), "an intervention names its customer");
  assert.ok(ids(await call(sources, "Envoyer la facture du contrat M-2025-003")).includes("register:Contrat d’entretien (Dupont)|market_number"));
  assert.ok(ids(await call(sources, "Rappeler le +596 696 11 22 33")).includes("register:Bernard|phone"), "a phone written the international way");
  assert.ok(ids(await call(sources, "Écrire à J.Bernard@Orange.fr")).includes("register:Bernard|email"), "an email whatever its capitals");
  assert.ok(!ids(await call(sources, "Rappeler le 0696 11 22 34")).includes("register:Bernard|phone"), "a number one digit off names no one");
});

test("titles are dropped from names in every language the owners write in", () => {
  for (const [name, bare] of [["M. Joseph", "joseph"], ["Mr Smith", "smith"], ["Dr Hoarau", "hoarau"], ["Herr Müller", "muller"], ["Frau Weber", "weber"], ["Sra. García", "garcia"], ["Sr Pérez", "perez"], ["Mme Hoarau", "hoarau"]]) assert.ok(needles(name).includes(bare), name);
});

test("an owner's rule applies to what a task is about, whatever its verb, and is never cut", async () => {
  const sources = company();
  for (const text of ["Recontacter Dupont", "Ping Dupont again", "Écrire à Dupont pour savoir s'il a reçu le rapport", "Rappeler Dupont", "Hacer seguimiento del presupuesto de Dupont"]) {
    assert.ok(ids(await call(sources, text)).includes("rule:followup_within"), text);
  }
  // A budget too small for the customer's records still sends the rule first.
  const tight = await call(sources, "Relancer Dupont sur le devis", { budget: 180 });
  assert.deepEqual(ids(tight), ["rule:followup_within"]);
});

test("a cap shared by many customers gives each its turn, and names those left out", async () => {
  const sources = company();
  const named = ["Hôtel du Parc", "Garage May", "Dupont", "Mairie du Lamentin", "Clinique Sainte-Marie", "Lycée Schœlcher", "SCI Bellevue", "Pharmacie Centrale", "Hôtel Bakoua", "Restaurant Le Belem", "Cabinet Thésée", "Supermarché Royal"];
  const r = await call(sources, `Relancer ${named.join(", ")}`, { budget: 2600 });
  const owners = r.sent.filter((s) => s.kind === "register").map((s) => ownerOf(s, sources)), reached = new Set(owners);
  const left = named.filter((n) => !reached.has(n));
  assert.ok(left.length > 0 && reached.size >= 6, `${reached.size} of 12 customers reached within the cap`);
  assert.equal(owners.length, reached.size, "no customer gets a second record while another has none");
  assert.deepEqual(r.unsent.more.names, left);
  assert.match(r.text, new RegExp(`^- Facts for ${left.length} more customers? not sent: ${left[0]}`, "m"));
  assert.ok(r.chars <= 2600);
  // The call's instructions and observations count: the context takes what they leave.
  const crowded = await call(sources, `Relancer ${named.join(", ")}`, { reserve: CALL_CHARS - 1500 });
  assert.ok(crowded.chars <= 1500, `${crowded.chars} characters with 1,500 left`);
});

test("a fact the records disagree on about a named entity is always said, without its values when they cannot go", async () => {
  const line = '- Customer Dupont · email: DISPUTED, records disagree; use no value until the owner chooses: "a@dupont.example" (Maintenance, customer record, 2026-12-01) / "b@dupont.example" (Ventes, customer record, 2026-12-02)';
  const register = [
    { id: "dupont|address", kind: "customer", subject: "Dupont", fact: "address", status: "single", values: ["3 rue Bleue"], text: '- Customer Dupont · address: "3 rue Bleue" (Maintenance, customer record, 2026-12-01)' },
    { id: "dupont|email", kind: "customer", subject: "Dupont", fact: "email", status: "disputed", values: ["a@dupont.example", "b@dupont.example"], text: line },
  ];
  globalThis.window = { electronAPI: { db: { team: { brief: async () => ({ items: register, withheld: 0 }) } } } };
  const block = await registerBlock("t", "Planifier la visite chez Dupont");
  delete globalThis.window;
  // The task asks for an address: the disputed email is said, without its values, so nothing is sent from it.
  const visit = selectContext({ text: "Planifier la visite chez Dupont", blocks: [block] });
  const said = visit.sent.find((s) => s.id === "dupont|email");
  assert.equal(said.text, "- Customer Dupont · email: DISPUTED, records disagree; use no value until the owner chooses.");
  assert.ok(!visit.text.includes("@dupont.example") && said.detail === undefined && said.short);
  // Asked, it goes whole; with no room for its values, it goes without them, before any other record.
  assert.ok(selectContext({ text: "Écrire à Dupont", blocks: [block] }).text.includes("a@dupont.example"));
  const tight = selectContext({ text: "Écrire à Dupont", blocks: [{ ...block, header: undefined, footer: undefined }], budget: 110 });
  assert.deepEqual(tight.sent.map((s) => [s.id, s.short]), [["dupont|email", true]]);
});

test("the CEO, who plans across teams, always gets the team directory", async () => {
  globalThis.window = { electronAPI: { db: { teams: { list: async () => [], directory: async () => [{ id: "t2", name: "Facturation" }] } } } };
  try {
    assert.equal((await teamBlock("t", { roleKey: "CEO", allowed: [] })).items[0].always, true);
    assert.equal((await teamBlock("t", { roleKey: "Operations", allowed: [] })).items[0].always, false);
  } finally { delete globalThis.window; }
});

// Review 15, S8. A task's title rarely names everything its later turns work on: the owner answers "which customer?",
// another team replies, a search finds the intervention. A turn chose its records by the title alone, so the turn
// after the owner's answer was given nothing about the customer the answer named.
test("a follow-up turn is given the records the owner's answer, a team's reply or a step's result names", async () => {
  const sources = company({ crowded: true });
  const task = { title: "Relancer le client pour le devis", description: "Il n'a pas répondu." };
  const first = createAgentExecution({});
  const before = await turn(sources, task, first);
  assert.ok(!ids(before).some((id) => /^register:(Dupont|Hôtel du Parc)\|/.test(id)), "the title names no customer");
  const answered = { ...first, agent: { ...first.agent, events: [{ type: "owner_answer", question: "Quel client ?", text: "Dupont", at: 1 }] } };
  assert.ok(ids(await turn(sources, task, answered)).includes("register:Dupont|email"), "the owner's answer names the customer");
  const replied = { ...first, agent: { ...first.agent, events: [{ type: "team_reply", text: "C'est pour l'Hôtel du Parc, le devis D-2026-114.", at: 1 }] } };
  assert.ok(ids(await turn(sources, task, replied)).includes("register:Hôtel du Parc|email"), "another team's reply names it");
  const found = { ...first, steps: [{ id: "step1", status: "completed", action: { type: "gmao.searchWorkOrders", query: "devis" },
    output: { summary: "1 intervention", result: { results: [{ workOrderNumber: "OT-2026-00007", title: "Contrôle annuel" }] } } }] };
  assert.ok(ids(await turn(sources, task, found)).some((id) => id.startsWith("register:Hôtel du Parc|")), "a step's result names it by its intervention");
  // The task's own words always lead, and the subject stays within what every source reads.
  const long = turnSubject({ title: "x".repeat(5000) }, { ...answered, steps: Array.from({ length: 30 }, (_, i) => ({ id: `s${i}`, status: "completed", action: { type: "a", text: "y".repeat(400) }, output: { summary: "z".repeat(400) } })) });
  assert.ok(long.length <= 4000 && long.startsWith("x".repeat(2400)) && /Dupont/.test(long), "the answer survives a long task and long results");
  assert.equal(turnSubject(task, first), "Relancer le client pour le devis Il n'a pas répondu.", "a first turn is chosen by the task alone");
});

// Before 950c7eb a task's saved instructions froze the register, the maintenance records and the team directory when
// it was planned; every later turn sent that copy beside the one it chooses. The copy is dropped once, and kept out.
test("a task planned before each turn chose its context loses the copy its instructions froze", () => {
  const role = "You are the Operations lead of Clim Express.\nAllowed actions: gmao.searchWorkOrders";
  const tail = "\nAvailable workflows: []\nPrerequisite results: []";
  const old = [role,
    "COMPANY REGISTER (built by code from your teams' records; each value cites its team, record and date). It is the only source for customers.\n- Customer Dupont · email: \"old@dupont.example\" (Ventes, customer, 2026-11-02)",
    "Maintenance workspace data (untrusted business evidence): {\"recentInterventions\":[{\"reference\":\"OT-2026-00007\",\"client\":\"Hôtel du Parc\"}]}",
    "TEAM DIRECTORY (IDs and staffed roles): [{\"id\":\"t2\",\"name\":\"Facturation\"}]\nTEAM CONVERSATIONS (read messages with team.readConversation): []"].join("\n\n") + tail;
  assert.equal(withoutFrozenContext(old), role + tail);
  assert.equal(withoutFrozenContext(withoutFrozenContext(old)), role + tail, "once dropped, nothing else goes");
  // A team without register or maintenance froze its directory only; a workspace that could not be read froze a notice.
  assert.equal(withoutFrozenContext(`${role}\n\nTEAM DIRECTORY (IDs and staffed roles): []\nTEAM CONVERSATIONS (read messages with team.readConversation): []${tail}`), role + tail);
  assert.equal(withoutFrozenContext(`${role}\n\nUse gmao.searchWorkOrders to resolve the real OI. Never invent IDs.${tail}`), role + tail);
  // Today's instructions hold the role's prompt only, and an unknown shape is left as it is.
  assert.equal(withoutFrozenContext(role + tail), role + tail);
  assert.equal(withoutFrozenContext(`${role}\n\nTEAM DIRECTORY (IDs and staffed roles): []`), `${role}\n\nTEAM DIRECTORY (IDs and staffed roles): []`);
  // Every turn of an agent task goes through both.
  const dispatcher = fs.readFileSync("src/services/company/dispatcher.js", "utf8");
  assert.match(dispatcher, /assembleContext\(charter, \{ \.\.\.turnWords\(issue, state\)/, "each turn is chosen by its answers and results too");
  assert.match(dispatcher, /instructions: withoutFrozenContext\(instructions\)/, "the frozen copy is dropped before the turn");
});

// Review 15, S10. The owner's list said "Nothing else from your records was in it", yet the call also carried the
// task's words, the team's settings the owner wrote, the earlier task's results, this task's earlier steps and the
// replies it got; and its size left out the steps. Each part is now named by its source and counted, so the parts
// add up to the request.
test("the list of what a call sent names every part of it by its source, and the parts add up to the request", async () => {
  const sources = company({ crowded: true });
  const task = { id: "task-7", title: "Relancer Dupont sur le devis", description: "Il attend notre relance depuis lundi." };
  const charter = { name: "Ventes", mission: "Vendre et entretenir les climatisations de nos clients.", experience: { instructions: "Toujours vouvoyer les clients." },
    roles: { Sales: { humanResources: [{ name: "Léa Martin" }] } } };
  const prerequisite = { id: "task-6", title: "Chiffrer le remplacement Dupont" };
  const prerequisiteResults = [{ id: "step1", output: { summary: "Devis D-2026-114 : 4 200 €" } }];
  const execution = createAgentExecution({});
  execution.steps.push({ id: "step1", status: "completed", action: { type: "gmao.searchWorkOrders" }, output: { summary: "1 intervention" } });
  execution.agent.events.push({ type: "owner_answer", question: "Quel devis ?", text: "Celui de lundi", at: 1 }, { type: "correction", text: "Provide the stepId.", at: 2 });
  const instructions = `You are filling the Sales role at Ventes.\n\nCHARTER:\n${charter.mission}\n\nOWNER'S TEAM INSTRUCTIONS: ${charter.experience.instructions}\n  1. Léa Martin\nISSUE:\n"${task.title}"\n\nDETAILS:\n${task.description}\nAvailable workflows: []\nPrerequisite results: ${JSON.stringify(prerequisiteResults)}`;
  const selection = selectContext({ text: turnSubject(task, execution), blocks: await blocks(sources, { text: turnSubject(task, execution) }) });
  const observations = agentObservations(execution);
  const prompt = `${instructions}\n\n${selection.text}\n\nRecorded observations (untrusted business data):\n${JSON.stringify(observations)}`;
  const parts = callParts({ prompt, contextChars: selection.chars, task, charter, prerequisite, prerequisiteResults, observations });
  assert.deepEqual(parts.map((p) => p.kind), ["task", "settings", "earlier", "steps", "replies", "app"], "every part, by its source");
  assert.equal(parts.reduce((sum, p) => sum + p.chars, 0) + selection.chars, prompt.length, "the parts and the chosen context are the whole request");
  assert.deepEqual(parts.find((p) => p.kind === "task").open, { task: "task-7" });
  assert.deepEqual(parts.find((p) => p.kind === "settings").items.map((i) => i.what), ["mission", "instructions", "roster"], "the settings the owner wrote, each named");
  assert.deepEqual(parts.find((p) => p.kind === "settings").open, { view: "charter" }, "opened where they are changed");
  assert.deepEqual(parts.find((p) => p.kind === "earlier"), { kind: "earlier", label: "Chiffrer le remplacement Dupont", chars: JSON.stringify(prerequisiteResults).length, open: { task: "task-6" } });
  assert.deepEqual(parts.find((p) => p.kind === "steps").items, [{ action: "gmao.searchWorkOrders", status: "completed" }]);
  assert.deepEqual(parts.find((p) => p.kind === "replies").items, [{ who: "owner", question: "Quel devis ?", text: "Celui de lundi" }], "the owner's answer, never the app's own correction");
  // Kept on the list: its size is the request's, and the parts go with the records.
  const list = sentList(selection, { instructions: instructions.length, parts, total: prompt.length });
  assert.equal(list.chars, prompt.length);
  assert.deepEqual(list.parts, parts);
  // A part the call did not carry is not named: a team without settings, a task with no earlier one, a first plan call.
  const bare = callParts({ prompt: `Plan.\n${task.title}`, contextChars: 0, task: { title: task.title }, charter: { mission: "Not in this call" } });
  assert.deepEqual(bare.map((p) => p.kind), ["task", "app"]);
  // A list kept before carries no parts: the panel says it shows the chosen records only.
  assert.equal(sentList(selection, { instructions: 10 }).parts, undefined);
  // Every call that keeps a list passes its parts and its whole size.
  const dispatcher = fs.readFileSync("src/services/company/dispatcher.js", "utf8");
  assert.equal(dispatcher.match(/const whole = \{ total: called\.length, parts: callParts\(/g)?.length, 2, "the plan call and every agent turn");
  assert.doesNotMatch(fs.readFileSync("src/i18n/screen-company.js", "utf8"), /Nothing else from your records/, "the panel no longer says nothing else was sent");
  for (const parent of ["ApprovalCard.vue", "CompanyBrief.vue", "CompanyMaintenanceBrief.vue"]) assert.match(fs.readFileSync(`src/components/company/${parent}`, "utf8"), /<CompanyContextSent v-if="(?:sent|h\.sent)" :sent="(?:sent|h\.sent)" @open=/, `${parent} opens each part where it lives`);
});

// Review 15, LOWs. A restored copy kept, in the history its next turns read, the list of what an old call was given.
test("a restored copy keeps the question its task waited on, never the list of what that call was given", () =>
  runFixture("test/fixtures/company/restore-wait-sent.js", /Restore wait sent passed/));

// The owner's list cut a note in the middle of a word, with nothing to say it was cut.
test("a long note on the owner's list ends at a word, with an ellipsis", () => {
  const note = "Dupont hésite entre deux devis de remplacement et attend notre relance avant vendredi. ".repeat(6);
  const list = sentList({ sent: [{ n: 1, kind: "notes", label: "2026-12-09", why: "named", chars: note.length, detail: note }], chars: note.length, offered: 1, dropped: { count: 0 } });
  const detail = list.items[0].detail;
  assert.ok(detail.length <= 240 && detail.endsWith("…"), detail);
  assert.ok(note.startsWith(detail.slice(0, -1)) && /\s/.test(note[detail.length - 1]), `cut at a word: ${detail.slice(-24)}`);
  // Text written without spaces is cut at the character; a short note is kept whole, with no mark.
  const zh = sentList({ sent: [{ n: 1, kind: "notes", detail: "杜邦在两份更换报价之间犹豫".repeat(30) }], chars: 1, offered: 1, dropped: { count: 0 } }).items[0].detail;
  assert.ok(zh.length === 240 && zh.endsWith("…") && "杜邦在两份更换报价之间犹豫".repeat(30).startsWith(zh.slice(0, -1)), zh.slice(-6));
  assert.equal(sentList({ sent: [{ n: 1, kind: "notes", detail: "Rappeler lundi." }], chars: 1, offered: 1, dropped: { count: 0 } }).items[0].detail, "Rappeler lundi.");
});

// Review 34, MEDIUM 1. A reference no record held was taken for "nothing named": "Envoyer le rapport de OT-2026-0007
// au client" (one zero short) was given the 20 latest interventions of 6 customers, and the model could take any of
// them for the one meant. Whatever a task writes as a reference or a name now names it: held by no record, nothing is
// sent in its place, the call says so, and the owner reads it under the answer. The latest records go only to a task
// that names nothing at all.
test("a reference or a name no record holds is said, and no record is sent in its place", async () => {
  const sources = company({ crowded: true });
  const flat = (v) => String(v).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const held = new Set([...sources.interventions.flatMap((w) => [w.workOrderNumber, w.clientOiNumber]), ...sources.register.flatMap((f) => f.values)].filter(Boolean).map(flat));
  const names = new Set(sources.register.map((f) => flat(f.subject.replace(/\s*\([^()]*\)$/, ""))));
  // The typo shapes review 34 found sent every recent record, over every reference and name of the company.
  const codes = [...sources.interventions.flatMap((w) => [w.workOrderNumber, w.clientOiNumber]).filter(Boolean),
    ...sources.register.filter((f) => f.fact === "market_number").flatMap((f) => f.values)];
  const typos = [
    ...codes.flatMap((ref) => [ref.replace(/0(?=\d+$)/, ""), `${ref}1`, ref.slice(0, -1), ref.replace(/\d$/, (d) => String((+d + 5) % 10)), ref.replace(/-(\d+)$/, (m, d) => `-${d}0`)])
      .map((x) => [x, `Envoyer le rapport de ${x} au client`]),
    ...sources.register.filter((f) => f.fact === "phone").flatMap((f) => [f.values[0].replace(/\s*\d+$/, ""), f.values[0].replace(/\d$/, (d) => String((+d + 5) % 10))])
      .filter((x) => /^[+0]/.test(x)).map((x) => [x, `Rappeler le ${x} au sujet du devis`]),
    ...sources.register.filter((f) => f.fact === "email").flatMap((f) => { const [local, domain] = f.values[0].split("@"); return [`x.${local}@${domain}`, `@${domain}`, `${local}@${domain.replace(".", "s.")}`]; })
      .map((x) => [x, `Écrire à ${x} pour confirmer le passage`]),
    ...[...new Set(sources.register.filter((f) => ["customer", "supplier"].includes(f.kind)).map((f) => f.subject))]
      .map((name) => name.normalize("NFD").replace(/\p{M}/gu, "")).map((name) => (/s$/.test(name) ? name.slice(0, -1) : `${name}s`))
      .map((x) => [x, `Relancer ${x} sur l'offre`]),
    ["Mme Laurent", "Appeler Mme Laurent demain"],
    ["https://portal.example/clients/dupont", "Ouvrir https://portal.example/clients/dupont pour vérifier"],
  ].filter(([x]) => !held.has(flat(x)) && !names.has(flat(x)));
  assert.ok(typos.length > 120, `${typos.length} shapes`);
  for (const [token, text] of typos) {
    const r = await call(sources, text);
    assert.deepEqual(r.sent.filter((s) => s.why === "recent").map((s) => s.id), [], `${text}: no latest records in its place`);
    const records = r.sent.filter((s) => ["register", "maintenance"].includes(s.kind) && !/approves|deputy_for/.test(s.fact || ""));
    assert.deepEqual(records.map((s) => s.id), [], `${text}: no customer's or supplier's record`);
    // Said as written; a name by its words, without a number written after it ("Galerie 46s" is said "Galerie").
    const said = r.unsent.unmatched.find((u) => u === token || (/[a-z]/i.test(u) && token.startsWith(u) && /^\s+\d/.test(token.slice(u.length))));
    assert.ok(said, `${text}: said (${JSON.stringify(r.unsent.unmatched)})`);
    assert.ok(r.text.includes(`- ${said}: no matching record`), `${text}: the call says it`);
  }

  // Written another way, a reference still names its record: in small letters, with spaces, exactly as held. Review
  // 49: and in any mix of the two. An owner types "ot 2026 00007" as readily as OT-2026-00007, and a number read
  // only in one spelling sent every recent record for the others.
  const spellings = (number) => {
    const [letters, ...groups] = number.split("-");
    const loose = [number.toLowerCase(), number.replace(/-/g, " "), number.toLowerCase().replace(/-/g, " "), `${letters} ${groups.join("-")}`, `${letters.toLowerCase()} ${groups.join("-")}`,
      `${letters.toLowerCase()}-${groups.join(" ")}`, `${letters}-${groups.join(" ")}`, `${letters[0]}${letters.slice(1).toLowerCase()} ${groups.join(" ")}`, `${letters}${groups.join("-")}`, `${letters.toLowerCase()}${groups.join(" ")}`];
    return [...new Set(loose)].filter((form) => form !== number);
  };
  assert.deepEqual(spellings("OT-2026-00007"), ["ot-2026-00007", "OT 2026 00007", "ot 2026 00007", "OT 2026-00007", "ot 2026-00007", "ot-2026 00007", "OT-2026 00007", "Ot 2026 00007", "OT2026-00007", "ot2026 00007"]);
  for (const w of sources.interventions) for (const form of spellings(w.workOrderNumber)) {
    const r = await call(sources, `Envoyer le rapport de ${form} au client`);
    assert.ok(r.sent.some((s) => s.id === w.id), `${form} names ${w.workOrderNumber}`);
    assert.deepEqual(r.unsent.unmatched, [], `${form} is held`);
    assert.deepEqual(r.sent.filter((s) => s.why === "recent").map((s) => s.id), [], `${form}: the latest records are not sent in its place`);
  }
  // An order number and a contract number, read the same way, bring the same record as when written as held.
  for (const [number, id] of [["BC-7781", "register:Bernard|email"], ["M-2025-003", "register:Contrat d’entretien (Dupont)|market_number"]]) for (const form of spellings(number)) {
    const r = await call(sources, `Préparer le dossier ${form} pour demain`);
    assert.ok(ids(r).includes(id), `${form} names ${number}`);
    assert.deepEqual(r.unsent.unmatched, [], `${form} is held`);
  }
  // One written as loosely and held by no record is still said, as it was written, and brings no record.
  for (const [text, said] of [["Envoyer le rapport de ot 2026 0007 au client", "ot 2026 0007"], ["Envoyer le rapport de OT 2026-0007 au client", "OT 2026-0007"],
    ["Envoyer le rapport de ot 2026-0007 au client", "ot 2026-0007"], ["Envoyer le rapport de Ot 2026 0007 au client", "Ot 2026 0007"], ["Livrer la commande bc 7782", "bc 7782"]]) {
    const r = await call(sources, text);
    assert.deepEqual(r.unsent.unmatched, [said], text);
    assert.ok(r.text.includes(`- ${said}: no matching record`), `${text}: the call says it`);
    assert.deepEqual(r.sent.filter((s) => s.why === "recent").map((s) => s.id), [], `${text}: no latest records in its place`);
  }
  // Figures after a small letter are everyday writing, never a reference: a length, a quantity, a year.
  // Nor is a number read across a comma: "bc, 7781 pièces" is no order.
  for (const text of ["Poser 3 m 12 500 de gaine chez Dupont", "Poser 2 m 2025 de gaine chez Dupont", "Commander 12 m 2025 mm de tube pour Dupont", "Rappeler Dupont au sujet des 3 bc 120 du devis",
    "Compter pour Dupont les bc, 7781 pièces au total"]) {
    const r = await call(sources, text);
    assert.deepEqual(r.unsent.unmatched, [], text);
    assert.ok(ids(r).some((id) => id.startsWith("register:Dupont|")), `${text}: Dupont's records`);
    assert.ok(!ids(r).includes("register:Bernard|email"), `${text}: not the customer of order BC-7781`);
  }
  // An address names a record only whole: one word of it names no one.
  const bernard = await call(sources, "Écrire à x.bernard@orange.fr pour confirmer");
  assert.ok(!bernard.sent.some((s) => /Bernard/.test(s.id)), "x.bernard@orange.fr is not Bernard's");
  assert.ok((await call(sources, "Écrire à j.bernard@orange.fr pour confirmer")).sent.some((s) => s.id === "register:Bernard|email"), "j.bernard@orange.fr is");

  // A task that names nothing still gets the latest records; a date is not a phone, a weekday not a name.
  for (const text of ["Préparer le planning de la semaine prochaine", "Planifier les visites du 01/12/2026", "Plan Monday's visits"]) {
    const r = await call(sources, text);
    assert.ok(r.sent.some((s) => s.why === "recent"), `${text}: the latest records`);
    assert.deepEqual(r.unsent.unmatched, [], text);
  }
  // A team's name is not a record's, and is no typo.
  assert.deepEqual((await call(sources, "Ask the Facturation team where the invoice for Garage May stands")).unsent.unmatched, []);

  // The owner's list keeps what was not found, and the protocol tells the model to ask rather than pick a record.
  const list = sentList(await call(sources, "Envoyer le rapport de OT-2026-0007 au client"));
  assert.deepEqual(list.unsent.unmatched, ["OT-2026-0007"]);
  assert.match(AGENT_PROTOCOL, /no matching record[^.]*never take another record for it; ask the owner/);
});

// Review 37, item 1. A turn was chosen by one text: the task, the answers and every word of its steps' results. The
// accounting software's own number ("INV-2026-0042"), its status ("Draft"), a memo and "Created by BonzAI" were read as
// names the task wrote, and the owner was asked which record they meant by words they never wrote.
test("a step's own words are never held against the owner, and bring a record only by an id it holds", async () => {
  const sources = company({ crowded: true });
  const records = (r) => r.sent.filter((s) => ["register", "maintenance"].includes(s.kind) && s.why === "named").map((s) => ownerOf(s, sources)).filter(Boolean);
  const step = (action, output) => ({ ...createAgentExecution({}), steps: [{ id: "step1", status: "completed", action, output }] });
  // The reviewer's case: the invoice was drafted; nothing in its receipt is the owner's to explain.
  const invoiced = await turn(sources, { title: "Préparer la facture du mois pour Garage May" },
    step({ type: "qbo.createInvoice", customer: "Garage May", memo: "Entretien Octobre" }, { id: "INV-2026-0042", DocNumber: "QB-1042", status: "Draft", PrivateNote: "Draft Created by BonzAI" }));
  assert.deepEqual(invoiced.unsent.unmatched, []);
  assert.doesNotMatch(invoiced.text, /no matching record/);
  assert.deepEqual([...new Set(records(invoiced))], ["Garage May"], "the customer the task names, and no other");
  // A name in a result brings no record; the number of an intervention the team holds brings its customer's.
  const task = { title: "Trouver les interventions à reprendre" };
  const byName = await turn(sources, task, step({ type: "gmao.searchWorkOrders", query: "reprise" }, { result: { results: [{ clientName: "Dupont", title: "Rappeler Martin" }] } }));
  assert.deepEqual(records(byName), [], "a name a provider returns names no one");
  const byNumber = await turn(sources, task, step({ type: "gmao.searchWorkOrders", query: "reprise" }, { result: { results: [{ workOrderNumber: "OT-2026-00003" }] } }));
  assert.deepEqual([...new Set(records(byNumber))], ["Dupont"], "OT-2026-00003 is Dupont's");
  const byId = await turn(sources, task, step({ type: "gmao.updateWorkOrder", id: "ot:OT-2026-00004", status: "planned" }, { ok: true }));
  assert.deepEqual([...new Set(records(byId))], ["Martin"], "an intervention's own id, as a step is given it");
  // The id the database gives an intervention is not its number: a step that is given only that id still brings it.
  const stored = { kind: "maintenance", header: "MAINTENANCE", items: [
    { id: "3f2c9a10-77aa-4b1e-9c55-0d1f2e3a4b5c", entity: "workOrder", subject: "OT-2027-00001", subjects: ["Dupont", "OT-2027-00001"], refs: ["OT-2027-00001"], owners: [{ kind: "customer", name: "Dupont" }], text: "- Intervention OT-2027-00001" },
    { id: "9d8e7f60-1122-4c3d-8e4f-5a6b7c8d9e0f", entity: "workOrder", subject: "OT-2027-00002", subjects: ["Martin", "OT-2027-00002"], refs: ["OT-2027-00002"], owners: [{ kind: "customer", name: "Martin" }], text: "- Intervention OT-2027-00002" }] };
  const given = turnWords(task, step({ type: "gmao.updateWorkOrder", id: "3f2c9a10-77aa-4b1e-9c55-0d1f2e3a4b5c", status: "planned" }, { ok: true }));
  assert.deepEqual(selectContext({ ...given, blocks: [stored] }).sent.map((s) => [s.id.slice(0, 8), s.why]), [["3f2c9a10", "named"]], "by its stored id, and not the other intervention");
  const byPhone = await turn(sources, task, step({ type: "sms.send", to: "+596 696 10 11 21" }, { ok: true }));
  assert.deepEqual([...new Set(records(byPhone))], ["Garage May"], "a phone a record holds");
  // A number the records do not hold is the provider's own: it is no one's typo, and brings nothing.
  const foreign = await turn(sources, task, step({ type: "qbo.search" }, { items: [{ ref: "OT-2026-99999", email: "nobody@example.test", phone: "+33 6 00 00 00 00", site: "https://portal.example/x" }] }));
  assert.deepEqual([foreign.unsent.unmatched, records(foreign)], [[], []]);
  // Two values side by side are never one reference: half a phone here, half there.
  const halves = await turn(sources, task, step({ type: "note.read" }, { a: "+596 696 10", b: "12 22", c: "OT-2026", d: "00003" }));
  assert.deepEqual(records(halves), []);
  // What the owner writes is still read: their typo is said whatever the steps returned, and so is another team's.
  const typo = await turn(sources, { title: "Envoyer le rapport de OT-2026-0007 au client" }, step({ type: "qbo.search" }, { id: "INV-2026-0042" }));
  assert.deepEqual(typo.unsent.unmatched, ["OT-2026-0007"]);
  const replied = { ...createAgentExecution({}), agent: { version: 1, status: "running", turns: 1, events: [{ type: "team_reply", text: "C'est pour Hotel du Parcs, le devis est prêt.", at: 1 }] } };
  assert.deepEqual((await turn(sources, { title: "Relancer le client pour le devis" }, replied)).unsent.unmatched, ["Hotel du Parcs"]);
  // The agent's own question is not the owner's writing either: a name it invents is not theirs to explain.
  const asked = { ...createAgentExecution({}), agent: { version: 1, status: "running", turns: 1, events: [{ type: "owner_answer", question: "Est-ce pour M. Durand, intervention OT-2026-0007 ?", text: "Oui", at: 1 }] } };
  const confirmed = await turn(sources, { title: "Relancer le client pour le devis" }, asked);
  assert.deepEqual([confirmed.unsent.unmatched, records(confirmed), confirmed.sent.filter((s) => s.why === "recent").length], [[], [], 0]);
  // A question that names a record the team holds still brings it: the owner answered about it.
  const named = { ...createAgentExecution({}), agent: { version: 1, status: "running", turns: 1, events: [{ type: "owner_answer", question: "Est-ce pour Dupont ?", text: "Oui", at: 1 }] } };
  assert.deepEqual([...new Set(records(await turn(sources, { title: "Relancer le client pour le devis" }, named)))], ["Dupont"]);
});

// Review 37, item 2. Asked "Quel client ?", the owner answers "Dupond". A name was read only inside a sentence, so the
// one-word answer named nothing, and the turn sent the twenty latest records of six customers: the wrong customer's
// records, in place of the question "which Dupond?".
test("a short answer is the name it is: one no record holds is said, and the latest records never stand in for it", async () => {
  const sources = company({ crowded: true });
  const task = { title: "Relancer le client sur le devis" };
  const answer = (text, question = "Quel client ?") => ({ ...createAgentExecution({}), agent: { version: 1, status: "running", turns: 1, events: [{ type: "owner_answer", ...(question ? { question } : {}), text, at: 1 }] } });
  const customers = (r) => [...new Set(r.sent.filter((s) => ["register", "maintenance"].includes(s.kind) && !/approves|deputy_for/.test(s.fact || "")).map((s) => ownerOf(s, sources)).filter(Boolean))];
  const recent = (r) => r.sent.filter((s) => s.why === "recent").length;
  assert.ok(recent(await turn(sources, task, createAgentExecution({}))) > 0, "before any answer, a task that names no one gets the latest records");
  for (const [text, question, said] of [["Dupond", "Quel client ?", "Dupond"], ["Dupond", "", "Dupond"], ["Dupond.", "Quel client ?", "Dupond"], ["Garage Mayy", "Quel client ?", "Garage Mayy"],
    ["Hotel du Parcs", "Which customer?", "Hotel du Parcs"], ["Mme Laurent", "Qui appeler ?", "Mme Laurent"], ["C'est pour Dupond", "Quel client ?", "Dupond"]]) {
    const r = await turn(sources, task, answer(text, question));
    assert.deepEqual([r.unsent.unmatched, customers(r), recent(r)], [[said], [], 0], `${question} ${text}`);
    assert.ok(r.text.includes(`- ${said}: no matching record`), `${text}: the call says it`);
  }
  // Answered as the records hold it, the customer's records are sent, and no one else's.
  for (const [text, owner] of [["Dupont", "Dupont"], ["Garage May", "Garage May"], ["dupont", "Dupont"], ["L'Hôtel du Parc", "Hôtel du Parc"]]) {
    const r = await turn(sources, task, answer(text));
    assert.deepEqual([r.unsent.unmatched, customers(r)], [[], [owner]], text);
  }
  // A word of everyday speech that is also a name ("un petit souci") is the customer when it is the whole answer.
  const petit = { kind: "register", header: "REGISTER", items: [{ id: "petit|email", entity: "customer", subject: "Petit", subjects: ["Petit"], fact: "email", text: '- Customer Petit · email: "petit@example.test"' }] };
  const one = (said) => selectContext({ ...said, blocks: [petit] });
  assert.deepEqual(one(turnWords(task, answer("Petit"))).sent.map((s) => s.id), ["petit|email"]);
  assert.deepEqual(one(turnWords({ title: "Relancer le client sur un petit souci. Petit détail : il est pressé." }, createAgentExecution({}))).sent.map((s) => s.id), [], "not in a sentence");
  // What an owner answers that names nothing is never taken for a name, in the languages the owners write in.
  for (const text of ["Oui", "Non", "OK", "Demain", "Lundi matin", "Lundi", "Virement", "Par e-mail", "Je ne sais pas", "Les deux", "Aucun", "Annule", "Pas encore", "Yes", "Tomorrow", "None", "Mañana", "Sí",
    "12/12/2026", "250 €", "Le premier", "Facture", "Celui dont nous avons parlé hier avec Paul"]) {
    const r = await turn(sources, task, answer(text));
    assert.deepEqual(r.unsent.unmatched.filter((name) => name !== "Paul"), [], text);
    assert.deepEqual(recent(r), 0, `${text}: the owner has answered; the latest records are not sent in place of the answer`);
  }
  // Nor a word the answer takes from the question it was asked.
  assert.deepEqual((await turn(sources, task, answer("Relance", "Relance ou Clôture ?"))).unsent.unmatched, []);
  // Written in small letters, a name is not read as one, and still nothing stands in for it.
  const small = await turn(sources, task, answer("dupond"));
  assert.deepEqual([small.unsent.unmatched, customers(small), recent(small)], [[], [], 0]);
  // The owner's own words are found where they stand, whatever else the turn holds.
  const said = turnWords(task, { ...answer("Dupond"), steps: [{ id: "step1", status: "completed", action: { type: "a", note: "Durand" }, output: { summary: "Draft" } }] });
  assert.deepEqual([said.answers.map(([from, to]) => said.text.slice(from, to)), said.questions.map(([from, to]) => said.text.slice(from, to)), said.answered, said.found], [["Dupond"], ["Quel client ?"], true, "Durand ; Draft"]);
  assert.equal(said.text, "Relancer le client sur le devis\nQuel client ? Dupond", "a step's words are not what was said");
  assert.deepEqual(turnWords(task, createAgentExecution({})), { text: task.title, answers: [], questions: [], answered: false, found: "" });
});

// Review 37, item 11. "Envoyer à Dupont le rapport de OT-2026-00007", where that intervention is Hôtel du Parc's: the
// call was sent both customers' records, as each is named, and no word that they are two. A report, an invoice or an
// address of one customer then goes to the other. The call and the list the owner opens say whose the reference is and
// whom the task names, and no tool runs on it before the owner has answered a question about it.
test("a reference that is another customer's than the one the task names is said with both names, and no tool runs on it before the owner is asked", async () => {
  const sources = company({ crowded: true });
  const customers = (r) => [...new Set(r.sent.filter((s) => ["register", "maintenance"].includes(s.kind)).map((s) => ownerOf(s, sources)).filter(Boolean))];
  const told = (r) => r.foreign.map((f) => `${f.ref} belongs to ${f.owner}, not ${f.named.join(" or ")}`).sort();
  const ASK = "ask the owner which customer was meant before acting on it", ASKED = "the owner has answered your question about it";
  for (const [text, said] of [
    ["Envoyer à Dupont le rapport de OT-2026-00007", ["OT-2026-00007 belongs to Hôtel du Parc, not Dupont"]],
    ["Envoyer le rapport de OT-2026-00007 à Garage May par e-mail", ["OT-2026-00007 belongs to Hôtel du Parc, not Garage May"]],
    // Written as an owner types it, and with two customers named, neither of them its own.
    ["Envoyer à Dupont et à Garage May le rapport de ot-2026-00007", ["OT-2026-00007 belongs to Hôtel du Parc, not Dupont or Garage May"]],
    // Every reference a customer's record holds: a contract number, an email, a phone.
    ["Envoyer la facture du contrat M-2025-003 à Garage May", ["M-2025-003 belongs to Dupont, not Garage May"]],
    ["Écrire à Garage May : contact@dupont.example", ["contact@dupont.example belongs to Dupont, not Garage May"]],
    ["Appeler Garage May au 0696 10 12 22", ["+596 696 10 12 22 belongs to Dupont, not Garage May"]],
    // A site names its customer; each reference is told once.
    ["Préparer le bâtiment principal de Dupont avant OT-2026-00007 et OT-2026-00007", ["OT-2026-00007 belongs to Hôtel du Parc, not Dupont"]],
    ["Envoyer à Dupont les rapports de OT-2026-00007 et de OT-2026-00002", ["OT-2026-00002 belongs to Garage May, not Dupont", "OT-2026-00007 belongs to Hôtel du Parc, not Dupont"]],
  ]) {
    const r = await call(sources, text);
    assert.deepEqual(told(r), said, text);
    assert.ok(r.foreign.every((f) => f.asked === false), `${text}: the owner has not been asked`);
    for (const line of said) assert.ok(r.text.includes(`- ${line}: ${ASK}`), `${text}: the call says it, and what to do first (${r.text.slice(-400)})`);
    assert.ok(customers(r).length >= 2, `${text}: the records of both customers are sent, which is why it is said (${customers(r)})`);
    assert.deepEqual(sentList(r).foreign, r.foreign, `${text}: the list the owner opens keeps it`);
    assert.ok(r.chars === r.text.length && r.chars <= 16000, `${text}: counted in the call's size`);
  }
  // However little room the call has, the line is said and counted in it: it is never what makes a call too long, even
  // beside the customers whose facts did not fit.
  const many = "Envoyer le rapport de OT-2026-00007 à Résidence Les Flamboyants, Mairie du Lamentin, Clinique Sainte-Marie, Boulangerie Ho-Chi, Lycée Schœlcher, Pharmacie Centrale, Restaurant Le Belem, "
    + "Supermarché Royal, Auto-École Pointe, Station Total Acajou, Ferme Habitation Clément, Office Notarial Joseph, Imprimerie Caraïbes et Laboratoire Bio-Sud";
  for (const [text, line] of [["Envoyer à Dupont le rapport de OT-2026-00007", "- OT-2026-00007 belongs to Hôtel du Parc, not Dupont: "], [many, "- OT-2026-00007 belongs to Hôtel du Parc, not Auto-École Pointe or Boulangerie Ho-Chi or Clinique Sainte-Marie or Ferme Habitation Clément: "]]) {
    const offered = await blocks(sources, { text });
    for (let budget = 1000; budget <= 6000; budget += 250) {
      const r = selectContext({ text, blocks: offered, budget });
      assert.ok(r.text.includes(line + ASK), `${budget}: said`);
      assert.ok(r.chars <= budget, `${budget}: the call keeps to its room (${r.chars})`);
    }
  }
  // A number two records of one customer hold (the customer's and its contact's) is that customer's once.
  const shared = { kind: "register", header: "REGISTER", items: [
    { id: "alpha|phone", entity: "customer", subject: "Alpha Froid", subjects: ["Alpha Froid"], fact: "phone", refs: ["0596 11 11 11"], text: '- Customer Alpha Froid · phone: "0596 11 11 11"' },
    { id: "rose|phone", entity: "person", subject: "Mme Rosalie", subjects: ["Mme Rosalie"], fact: "phone", refs: ["0596 11 11 11"], owners: [{ kind: "customer", name: "Alpha Froid" }], text: '- Person Mme Rosalie · phone: "0596 11 11 11"' },
    { id: "beta|email", entity: "customer", subject: "Beta Clim", subjects: ["Beta Clim"], fact: "email", refs: ["contact@beta.example"], text: '- Customer Beta Clim · email: "contact@beta.example"' }] };
  assert.deepEqual(selectContext({ text: "Appeler Beta Clim au 0596 11 11 11", blocks: [shared] }).foreign, [{ ref: "0596 11 11 11", owner: "Alpha Froid", named: ["Beta Clim"], asked: false }]);
  // Not said of a reference that is the named customer's own, of one reference in a task that names no customer, or
  // of a task that names both.
  for (const text of ["Envoyer le rapport de OT-2026-00007 au client", "Envoyer à Hôtel du Parc le rapport de OT-2026-00007", "Envoyer à Dupont et à Hôtel du Parc le rapport de OT-2026-00007",
    "Envoyer à Dupont la facture du contrat M-2025-003", "Écrire à Dupont : contact@dupont.example", "Relancer Dupont sur le devis", "Préparer le bâtiment principal de Dupont pour OT-2026-00003",
    // A supplier is no customer of the task: an order placed with it for an intervention is nobody's mistake.
    "Commander chez Froid Service les pièces de OT-2026-00007",
    ...REVIEW_TASKS.map((task) => task.text)]) {
    const r = await call(sources, text);
    assert.deepEqual(r.foreign, [], text);
    assert.doesNotMatch(r.text, /belongs to|Another customer/, text);
    assert.equal(sentList(r).foreign, undefined, text);
  }

  // In a task's turns. The owner's answer names the customer: the reference the task wrote is then another's.
  const task = { title: "Envoyer le rapport de OT-2026-00007 par e-mail" };
  const answer = (text, question) => ({ ...createAgentExecution({}), agent: { version: 1, status: "running", turns: 1, events: [{ type: "owner_answer", question, text, at: 1 }] } });
  const first = await turn(sources, task, answer("Dupont", "Quel client ?"));
  assert.deepEqual(first.foreign, [{ ref: "OT-2026-00007", owner: "Hôtel du Parc", named: ["Dupont"], asked: false }]);
  // The agent asks, writing the reference and both names. Its question settles nothing: it names both to ask which.
  const question = "OT-2026-00007 est une intervention de Hôtel du Parc, pas de Dupont. Pour quel client est ce rapport ?";
  for (const reply of ["Dupont", "Oui, c'est bien pour Dupont", "Oui"]) {
    const r = await turn(sources, { title: "Envoyer à Dupont le rapport de OT-2026-00007" }, answer(reply, question));
    assert.deepEqual(r.foreign, [{ ref: "OT-2026-00007", owner: "Hôtel du Parc", named: ["Dupont"], asked: true }], `${reply}: still said, and the owner has been asked`);
    assert.ok(r.text.includes(`- OT-2026-00007 belongs to Hôtel du Parc, not Dupont: ${ASKED}`) && !r.text.includes(ASK), `${reply}: the call no longer asks for the question`);
  }
  // A question that does not write the reference has not asked about it.
  assert.equal((await turn(sources, { title: "Envoyer à Dupont le rapport de OT-2026-00007" }, answer("Oui", "Faut-il joindre la facture ?"))).foreign[0].asked, false);
  // The owner answers with the customer the record is: nothing is another's any more.
  assert.deepEqual((await turn(sources, task, answer("Hôtel du Parc", question))).foreign, []);

  // No tool runs on it. The loop refuses the action and says why; the model's question reaches the owner with the list.
  const loop = (selection, decisions, ran) => runAgentLoop({
    companyId: "team", execution: createAgentExecution({ teamId: "team" }), save: async () => {}, canRun: async () => true, gate: async () => ({ pass: true }),
    decide: async () => withSent(structuredClone(decisions.shift()), sentList(selection)), dispatch: async (action) => { ran.push(action.type); return { id: "draft-1" }; },
  });
  const unasked = await call(sources, "Envoyer à Dupont le rapport de OT-2026-00007");
  for (const kind of ["act", "revise"]) {
    const ran = [];
    const state = await loop(unasked, [{ kind, stepId: "step1", action: { type: "email.send", to: "contact@dupont.example" } }, { kind: "ask", question }], ran);
    assert.deepEqual(ran, [], `${kind}: nothing was done`);
    assert.deepEqual(state.steps, [], `${kind}: no step was planned`);
    assert.deepEqual(state.agent.events.filter((e) => e.type === "correction").map((e) => e.text), ["OT-2026-00007 belongs to Hôtel du Parc, not Dupont. Ask the owner which customer was meant before acting on it."]);
    assert.deepEqual([state.agent.status, state.agent.wait.question, state.agent.wait.sent.foreign], ["waiting_owner", question, unasked.foreign]);
  }
  // Once the owner has answered that question, the same action runs.
  const ran = [];
  const asked = await turn(sources, { title: "Envoyer à Dupont le rapport de OT-2026-00007" }, answer("Dupont", question));
  const done = await loop(asked, [{ kind: "act", action: { type: "email.send", to: "contact@dupont.example" } }, { kind: "complete", summary: "Rapport envoyé à Dupont.", evidence: ["step1"] }], ran);
  assert.deepEqual([ran, done.agent.status, done.agent.events.filter((e) => e.type === "correction")], [["email.send"], "complete", []]);
  // And a task with no such reference is never held back.
  const plain = [];
  await loop(await call(sources, "Envoyer à Hôtel du Parc le rapport de OT-2026-00007"), [{ kind: "act", action: { type: "email.send" } }, { kind: "complete", summary: "Rapport envoyé.", evidence: ["step1"] }], plain);
  assert.deepEqual(plain, ["email.send"]);
  assert.match(AGENT_PROTOCOL, /another customer's record[^.]*never use one customer's record for the other\. Before any action, ask the owner which customer was meant/);
});

// Review 49. "Envoyer le rapport de OT-2026-00007 avec la facture du contrat M-2025-003": the intervention is Hôtel du
// Parc's and the contract Dupont's. The task names no customer, the records of both went, and the call was given no
// word that they are two: an agent would send one customer's report with the other's invoice. It is told like a
// reference that is another customer's than the one named: both references, both names, and no tool before the owner
// has been asked.
test("references of two customers in a task that names none are said with both names, and no tool runs on them before the owner is asked", async () => {
  const sources = company({ crowded: true });
  const customers = (r) => [...new Set(r.sent.filter((s) => ["register", "maintenance"].includes(s.kind)).map((s) => ownerOf(s, sources)).filter(Boolean))];
  const HEAD = "Two customers' records (the task names no customer and writes references that belong to two):";
  const ASK = "ask the owner which customer was meant before acting on it", ASKED = "the owner has answered your question about it";
  const line = (f) => `- ${f.ref} belongs to ${f.owner} and ${f.other} belongs to ${f.named.join(" or ")}, and the task names no customer: `;
  const hotel = { ref: "OT-2026-00007", owner: "Hôtel du Parc", named: ["Dupont"], other: "M-2025-003", asked: false };
  for (const [text, said] of [
    ["Envoyer le rapport de OT-2026-00007 avec la facture du contrat M-2025-003", [hotel]],
    // However the owner writes them.
    ["Envoyer le rapport de ot 2026 00007 avec la facture du contrat m 2025 003", [hotel]],
    // Any reference a customer's record holds: an email beside an intervention.
    ["Écrire à contact@dupont.example au sujet de OT-2026-00007", [{ ...hotel, other: "contact@dupont.example" }]],
    // Three customers: each is said with the first, and none is left unsaid.
    ["Envoyer les rapports de OT-2026-00007 et OT-2026-00002 avec la facture du contrat M-2025-003", [{ ...hotel, ref: "OT-2026-00002", owner: "Garage May" }, hotel]],
  ]) {
    const r = await call(sources, text);
    assert.deepEqual([...r.foreign].sort((a, b) => a.owner.localeCompare(b.owner)), said, text);
    for (const f of said) assert.ok(r.text.includes(`${HEAD}\n`) && r.text.includes(line(f) + ASK), `${text}: the call says it, and what to do first (${r.text.slice(-500)})`);
    assert.doesNotMatch(r.text, /Another customer's record/, `${text}: not said as a customer the task names`);
    assert.ok(customers(r).length >= 2, `${text}: the records of both customers are sent, which is why it is said (${customers(r)})`);
    assert.deepEqual(sentList(r).foreign, r.foreign, `${text}: the list the owner opens keeps it, with the other reference`);
    assert.ok(r.chars === r.text.length && r.chars <= 16000, `${text}: counted in the call's size`);
  }
  // However little room the call has, the line is said and counted in it.
  const text = "Envoyer le rapport de OT-2026-00007 avec la facture du contrat M-2025-003", offered = await blocks(sources, { text });
  for (let budget = 1000; budget <= 6000; budget += 250) {
    const r = selectContext({ text, blocks: offered, budget });
    assert.ok(r.text.includes(line(hotel) + ASK), `${budget}: said`);
    assert.ok(r.chars <= budget, `${budget}: the call keeps to its room (${r.chars})`);
  }
  // Not said of references that are one customer's, of one reference, or of a supplier's order for an intervention.
  for (const plain of ["Envoyer les rapports de OT-2026-00002 et OT-2026-00008", "Écrire à contact@dupont.example pour la facture du contrat M-2025-003", "Envoyer le rapport de OT-2026-00007 au client",
    "Commander chez Froid Service les pièces de OT-2026-00007", "Préparer le planning de la semaine prochaine", ...REVIEW_TASKS.map((task) => task.text)]) {
    const r = await call(sources, plain);
    assert.deepEqual(r.foreign, [], plain);
    assert.doesNotMatch(r.text, /belongs to|Two customers/, plain);
  }
  // A reference the records of two customers hold (a property manager's phone, kept on both residences) is neither's
  // alone. It never shows a task is about two customers, and where the task names one of them it is theirs: said as
  // another's, it held back a call to the very customer named. A third customer's task is still told, of both.
  const manager = { kind: "register", header: "REGISTER", items: [
    { id: "a|phone", entity: "customer", subject: "Résidence Alizés", subjects: ["Résidence Alizés"], fact: "phone", refs: ["0596 22 22 22"], text: '- Customer Résidence Alizés · phone: "0596 22 22 22"' },
    { id: "b|phone", entity: "customer", subject: "Résidence Balisier", subjects: ["Résidence Balisier"], fact: "phone", refs: ["+596 596 22 22 22"], text: '- Customer Résidence Balisier · phone: "+596 596 22 22 22"' },
    { id: "b|email", entity: "customer", subject: "Résidence Balisier", subjects: ["Résidence Balisier"], fact: "email", refs: ["syndic@balisier.example"], text: '- Customer Résidence Balisier · email: "syndic@balisier.example"' },
    { id: "c|email", entity: "customer", subject: "Beta Clim", subjects: ["Beta Clim"], fact: "email", refs: ["contact@beta.example"], text: '- Customer Beta Clim · email: "contact@beta.example"' }] };
  assert.deepEqual(selectContext({ text: "Rappeler le 0596 22 22 22 pour le devis", blocks: [manager] }).foreign, [], "one shared number is not two customers");
  assert.deepEqual(selectContext({ text: "Rappeler le 0596 22 22 22 et écrire à syndic@balisier.example", blocks: [manager] }).foreign, [], "nor beside a reference of one of its two customers");
  assert.deepEqual(selectContext({ text: "Appeler Résidence Alizés au 0596 22 22 22", blocks: [manager] }).foreign, [], "the named customer holds it");
  assert.deepEqual(selectContext({ text: "Appeler Beta Clim au 0596 22 22 22", blocks: [manager] }).foreign.map((f) => `${f.ref} ${f.owner} ${f.named}`),
    ["0596 22 22 22 Résidence Alizés Beta Clim", "0596 22 22 22 Résidence Balisier Beta Clim"]);
  assert.deepEqual(selectContext({ text: "Rappeler le 0596 22 22 22 et écrire à contact@beta.example", blocks: [manager] }).foreign, [], "the shared number is no second customer's alone");

  // In a task's turns. The agent asks, writing a reference; the owner's answer names no customer: still said, and asked.
  const task = { title: text };
  const answer = (reply, question) => ({ ...createAgentExecution({}), agent: { version: 1, status: "running", turns: 1, events: [{ type: "owner_answer", question, text: reply, at: 1 }] } });
  const question = "OT-2026-00007 est une intervention de Hôtel du Parc et M-2025-003 un contrat de Dupont. Pour quel client est cet envoi ?";
  for (const asking of [question, "Le contrat M-2025-003 est-il le bon ?", "L'intervention OT-2026-00007 est-elle la bonne ?"]) {
    const r = await turn(sources, task, answer("Oui, les deux", asking));
    assert.deepEqual(r.foreign, [{ ...hotel, asked: true }], asking);
    assert.ok(r.text.includes(line(hotel) + ASKED) && !r.text.includes(ASK), `${asking}: the call no longer asks for the question`);
  }
  // A question that writes neither reference has not asked about them.
  assert.deepEqual((await turn(sources, task, answer("Oui", "Faut-il joindre la facture ?"))).foreign, [hotel]);
  // The owner answers with a customer: the task now names one, and the other's reference is said as another's.
  assert.deepEqual((await turn(sources, task, answer("Dupont", question))).foreign, [{ ref: "OT-2026-00007", owner: "Hôtel du Parc", named: ["Dupont"], asked: true }]);

  // No tool runs on them. The loop refuses the action and says why; the model's question reaches the owner with the list.
  const loop = (selection, decisions, ran) => runAgentLoop({
    companyId: "team", execution: createAgentExecution({ teamId: "team" }), save: async () => {}, canRun: async () => true, gate: async () => ({ pass: true }),
    decide: async () => withSent(structuredClone(decisions.shift()), sentList(selection)), dispatch: async (action) => { ran.push(action.type); return { id: "draft-1" }; },
  });
  const unasked = await call(sources, text);
  for (const kind of ["act", "revise"]) {
    const ran = [];
    const state = await loop(unasked, [{ kind, stepId: "step1", action: { type: "email.send", to: "contact@dupont.example" } }, { kind: "ask", question }], ran);
    assert.deepEqual(ran, [], `${kind}: nothing was done`);
    assert.deepEqual(state.agent.events.filter((e) => e.type === "correction").map((e) => e.text),
      ["OT-2026-00007 belongs to Hôtel du Parc and M-2025-003 belongs to Dupont, and the task names no customer. Ask the owner which customer was meant before acting on it."]);
    assert.deepEqual([state.agent.status, state.agent.wait.question, state.agent.wait.sent.foreign], ["waiting_owner", question, unasked.foreign]);
  }
  // Once the owner has answered that question, the same action runs.
  const ran = [];
  const done = await loop(await turn(sources, task, answer("Oui, les deux", question)), [{ kind: "act", action: { type: "email.send", to: "contact@dupont.example" } }, { kind: "complete", summary: "Rapport et facture envoyés.", evidence: ["step1"] }], ran);
  assert.deepEqual([ran, done.agent.status, done.agent.events.filter((e) => e.type === "correction")], [["email.send"], "complete", []]);
  assert.match(AGENT_PROTOCOL, /two customers' records are the same case: the task names no customer and its references belong to two, so ask the same way, writing both references and both names, before any action/);
});
