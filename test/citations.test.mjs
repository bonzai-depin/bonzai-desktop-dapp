import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { selectContext, sentList } from "../src/shared/contextSelection.js";
import { claimsOf, citeAnswer, citeAction } from "../src/shared/citations.js";
import { createTaskExecution } from "../src/services/company/taskExecution.js";
import { createAgentExecution, runAgentLoop, withSent, AGENT_PROTOCOL } from "../src/services/company/agentLoop.js";
import { companyScreenMessages } from "../src/i18n/screen-company.js";
import { company, blocks, TASKS } from "./fixtures/team-task-corpus.mjs";

// Standard 6 of docs/TEAM_OUTCOMES.md, "Sources on every answer": any answer, draft or proposal a team shows
// cites what it used, numbered and dated, each source openable; a claim without a source says so, and an
// exception the sources contain is stated. Delivered when a test over a team's answers finds, for each claim, a
// citation or a "no source" mark.

const sources = company();
const callOf = async (text) => sentList(selectContext({ text, blocks: await blocks(sources, { text }) }));

// What a local model writes back, good and bad: claims cited by number, a mark after the full stop, two numbers
// in one mark, a number it was never given, a claim it left bare, and one it marked itself.
function answerFor(task, sent) {
  const [a, b] = sent.items;
  return [
    `J’ai repris la demande : ${task.text}. [${a.n}]`,
    b ? `Le dossier concerné est ${b.label} [${a.n}, ${b.n}].` : "Le dossier ne dit rien de plus.",
    "Le client attend une réponse avant vendredi [99].",
    "Je propose de l’appeler demain matin.",
    "Il a déjà relancé deux fois [no source].",
  ].join(" ");
}

test("every claim of a team's answers carries a citation or says it has no source", async () => {
  let claims = 0, cited = 0, bare = 0;
  for (const task of TASKS) {
    const sent = await callOf(task.text);
    assert.ok(sent.items.length, `${task.text}: the call was given something to cite`);
    const read = citeAnswer(answerFor(task, sent), sent);
    for (const claim of read.claims) {
      claims++;
      // The delivery check: a citation or a "no source" mark, never neither and never both.
      assert.notEqual(claim.sources.length > 0, claim.unsourced, `${task.text}: ${claim.text}`);
      if (claim.unsourced) bare++; else cited++;
      for (const n of claim.sources) assert.ok(n >= 1 && n <= read.sources.length, "a claim points at a source the answer lists");
    }
    // A number the call was never given is no source: the claim that cites only it is marked.
    assert.equal(read.claims.find((c) => c.text.startsWith("Le client attend")).unsourced, true, "an invented number is not a source");
    assert.equal(read.claims.find((c) => c.text.startsWith("Je propose")).unsourced, true, "a bare claim says it has no source");
    // Shown sources are numbered 1, 2, 3 in the order the answer cites them, each one the call was given.
    assert.deepEqual(read.sources.map((s) => s.shown), read.sources.map((_, i) => i + 1));
    for (const s of read.sources) assert.ok(sent.items.some((i) => i.n === s.n && i.label === s.label), "only what the call received is cited");
  }
  assert.equal(claims, TASKS.length * 5);
  assert.ok(cited >= TASKS.length && bare >= TASKS.length * 3, `${cited} cited, ${bare} marked`);
});

test("the numbers a model cites are the numbers it was given", async () => {
  for (const task of TASKS) {
    const selection = selectContext({ text: task.text, blocks: await blocks(sources, { text: task.text }) });
    // Each item reaches the model with its number in front of it, numbered in the order it is sent.
    selection.sent.forEach((item, i) => {
      assert.equal(item.n, i + 1);
      assert.ok(selection.text.includes(`[${item.n}] ${item.text}`), `${task.text}: item ${item.n} is numbered in the prompt`);
    });
    assert.deepEqual(sentList(selection).items.map((i) => i.n), selection.sent.slice(0, 40).map((s) => s.n), "the kept list keeps the same numbers");
  }
});

test("marks are read where a model puts them", () => {
  assert.deepEqual(claimsOf("Dupont attend une relance. [5] Son e-mail est connu [2]. Il a appelé [no source]."),
    [{ text: "Dupont attend une relance.", cites: [5], marked: false, after: " " }, { text: "Son e-mail est connu.", cites: [2], marked: false, after: " " }, { text: "Il a appelé.", cites: [], marked: true, after: "" }]);
  assert.deepEqual(claimsOf("Two sources [1][3]. Three [1, 2; 4].").map((c) => c.cites), [[1, 3], [1, 2, 4]]);
  assert.deepEqual(claimsOf("L’adresse a changé [sans source].\nLa visite reste jeudi [2]").map((c) => [c.marked, c.cites]), [[true, []], [false, [2]]]);
  assert.deepEqual(claimsOf("Faut-il écrire à l’autre adresse ? [2]").map((c) => [c.text, c.cites]), [["Faut-il écrire à l’autre adresse ?", [2]]], "a French question keeps its space");
  assert.deepEqual(claimsOf("Le montant est de 2.5 k€ [1]."), [{ text: "Le montant est de 2.5 k€.", cites: [1], marked: false, after: "" }], "a decimal point does not end a claim");
});

test("an answer from before sources were kept says, claim by claim, that it has none", () => {
  const read = citeAnswer("Relance envoyée. Le client a répondu.", null);
  assert.deepEqual(read.claims.map((c) => c.unsourced), [true, true]);
  assert.deepEqual(read.sources, []);
});

test("an exception a cited source holds is stated with the answer", () => {
  const sent = { items: [
    { n: 1, kind: "register", label: "Hôtel du Parc · address", subject: "Hôtel du Parc", fact: "address", at: Date.UTC(2026, 11, 9), open: { view: "register", query: "Hôtel du Parc" },
      exception: { kind: "other_value", values: ["12 rue des Palmiers"] } },
    { n: 2, kind: "register", label: "Hôtel du Parc · email", subject: "Hôtel du Parc", fact: "email", at: Date.UTC(2026, 11, 8), open: { view: "register", query: "Hôtel du Parc" } },
  ] };
  const read = citeAnswer("Nous passerons au 4 boulevard Général de Gaulle [1].", sent);
  assert.deepEqual(read.exceptions, [{ shown: 1, subject: "Hôtel du Parc", fact: "address", kind: "other_value", values: ["12 rue des Palmiers"] }], "an older record under other terms is said");
  // Each source shown keeps its date and where the owner opens it.
  assert.deepEqual([read.sources[0].at, read.sources[0].open], [Date.UTC(2026, 11, 9), { view: "register", query: "Hôtel du Parc" }]);
  assert.deepEqual(citeAnswer("Merci [2].", sent).exceptions, [], "a source without an exception adds none");
});

test("a draft cites the records its values come from, or says none does", async () => {
  const sent = await callOf("Relancer Dupont sur le devis de remplacement");
  const email = sent.items.find((i) => i.fact === "email");
  assert.deepEqual(citeAction([email.n, 99], sent).sources.map((s) => s.label), [email.label], "a number the call was not given is dropped");
  assert.equal(citeAction([], sent).unsourced, true);
  assert.equal(citeAction(undefined, sent).unsourced, true, "a draft from before sources were kept says it has none");

  // A planned step keeps the numbers its action listed; the tool's input never carries them.
  const plan = createTaskExecution([{ type: "email.send", to: "contact@dupont.example", sources: [email.n, "x", -1, email.n] }, { type: "note.save" }]);
  assert.deepEqual([plan.steps[0].sources, "sources" in plan.steps[0].action, "sources" in plan.steps[1]], [[email.n], false, false]);
});

test("an agent's question, answer and action keep their sources, and the protocol asks for them", async () => {
  assert.match(AGENT_PROTOCOL, /\[no source\]/);
  assert.match(AGENT_PROTOCOL, /Never cite a number you were not given/);
  assert.match(AGENT_PROTOCOL, /another record disagrees or holds another value, say so/);
  assert.match(fs.readFileSync("src/services/company/dispatcher.js", "utf8"), /lists in "sources" the numbers of the context items its values come from/, "a planned action is asked for its sources too");

  const sent = await callOf("Relancer Dupont sur le devis de remplacement");
  const email = sent.items.find((i) => i.fact === "email");
  const run = (decisions) => runAgentLoop({
    companyId: "team", execution: createAgentExecution({ teamId: "team" }), save: async () => {}, canRun: async () => true, gate: async () => ({ pass: true }),
    decide: async () => (decisions.length ? withSent(decisions.shift(), sent) : null), dispatch: async () => ({ id: "mail-1" }),
  });
  // A model that writes the numbers inside the action is read the same way.
  for (const action of [{ type: "findInvoice" }, { type: "findInvoice", sources: [email.n] }]) {
    const acted = await run([{ kind: "act", action, ...(action.sources ? {} : { sources: [email.n, "x"] }) }, { kind: "complete", summary: `Relance préparée pour Dupont [${email.n}]. Envoi demain.`, evidence: ["step1"] }]);
    assert.deepEqual(acted.steps[0].sources, [email.n], "the step keeps the numbers the decision gave");
    assert.equal("sources" in acted.steps[0].action, false, "the tool's input never carries them");
    const read = citeAnswer(acted.agent.completion.summary, acted.agent.completion.sent);
    assert.deepEqual(read.claims.map((c) => c.unsourced), [false, true], "the answer is read claim by claim");
    assert.deepEqual(read.sources.map((s) => s.label), [email.label]);
  }
  const asked = await run([{ kind: "ask", question: `Faut-il relancer par téléphone plutôt que par e-mail ? [${email.n}]` }]);
  assert.deepEqual(citeAnswer(asked.agent.wait.question, asked.agent.wait.sent).sources.map((s) => s.label), [email.label], "the owner reads the question's source");
});

test("the owner reads sources in their own language", () => {
  const keys = ["sourcesLabel", "sourceCited", "noSource", "noSourceTip", "noSourceValues", "openSource", "exceptionDisputed", "exceptionDisputedUnsent", "teamDirectory", "otherValue"];
  for (const locale of ["en", "fr", "es", "ja", "ko", "ru", "zh"]) for (const key of keys) {
    const said = companyScreenMessages[locale].companyScreen[key];
    assert.ok(said, `${locale}: ${key}`);
    // "Sources" and "Source" are French words too.
    if (locale !== "en" && !(locale === "fr" && ["sourcesLabel", "sourceCited"].includes(key))) assert.notEqual(said, companyScreenMessages.en.companyScreen[key], `${locale}: ${key} is translated`);
  }
  const view = fs.readFileSync("src/components/company/CompanySourced.vue", "utf8");
  for (const key of keys) assert.ok(view.includes(`companyScreen.${key}`), `the view says ${key}`);
});

// Review 16, E1 and E2. A claim is a sentence: a Chinese or Japanese answer was one claim however many sentences it
// had, and "M. Dupont a signé l'art. 3 [1]" was cut after "M." and "art.", the number landing on a fragment.
test("claims end where a sentence ends in every language owners write in, never after an abbreviation or a number", () => {
  const claims = (text) => claimsOf(text).map((c) => [c.text, c.cites]);
  assert.deepEqual(claims("杜邦先生已签字[1]。他在等我们的回复[2]。"), [["杜邦先生已签字。", [1]], ["他在等我们的回复。", [2]]], "Chinese: after 。, with no space");
  assert.deepEqual(claims("デュポン様が署名しました。[1]返信を待っています！[2]"), [["デュポン様が署名しました。", [1]], ["返信を待っています！", [2]]], "Japanese: a mark after 。 is the sentence's");
  assert.deepEqual(claims("1. 점검 일정을 확인했습니다 [1]. 고객이 답을 기다립니다 [2]."), [["1. 점검 일정을 확인했습니다.", [1]], ["고객이 답을 기다립니다.", [2]]], "Korean: a list number is not a sentence");
  assert.deepEqual(claims("M. Dupont a signé l'art. 3 [1]. Réf. 2026-114 jointe [2]."), [["M. Dupont a signé l'art. 3.", [1]], ["Réf. 2026-114 jointe.", [2]]], "French");
  assert.deepEqual(claims("Mr. Smith signed on Dec. 12 [1]. He wants a visit, e.g. on Monday [2]."), [["Mr. Smith signed on Dec. 12.", [1]], ["He wants a visit, e.g. on Monday.", [2]]], "English");
  assert.deepEqual(claims("La Sra. García llamó al Dr. Pérez [1]. Pide una visita [2]."), [["La Sra. García llamó al Dr. Pérez.", [1]], ["Pide una visita.", [2]]], "Spanish");
  assert.deepEqual(claims("Иванов живёт на ул. Ленина, д. 5 [1]. Он ждёт ответа [2]."), [["Иванов живёт на ул. Ленина, д. 5.", [1]], ["Он ждёт ответа.", [2]]], "Russian");
  assert.deepEqual(claims("J. Martin rappellera [1]. Il est d'accord [2]."), [["J. Martin rappellera.", [1]], ["Il est d'accord.", [2]]], "an initial");
  assert.deepEqual(claims("Faut-il écrire ? [2] Oui ! [3]"), [["Faut-il écrire ?", [2]], ["Oui !", [3]]], "a question and an exclamation still end their sentence");
});

// Review 16, E3. The answer was rebuilt from its claims joined by spaces: its line breaks and its lists were lost.
test("an answer keeps its own words and line breaks, each claim's sources marked in place", () => {
  const answer = "Relance préparée [1].\n\n- Dupont : e-mail envoyé [2]\n- Martin : à rappeler [no source]\n\nRéponse attendue lundi. [1]";
  const read = citeAnswer(answer, { items: [{ n: 1, kind: "rules", label: "Relancer sous 5 jours" }, { n: 2, kind: "register", label: "Dupont · email" }] });
  assert.deepEqual(read.claims.map((c) => [c.text, c.after]), [["Relance préparée.", "\n\n"], ["- Dupont : e-mail envoyé", "\n"], ["- Martin : à rappeler", "\n\n"], ["Réponse attendue lundi.", ""]]);
  assert.equal(read.claims.map((c) => c.text + c.after).join(""), answer.replace(/ ?\[(?:\d|no source)\]/g, ""), "the answer as written, without its marks");
  assert.deepEqual(read.claims.map((c) => c.sources), [[1], [2], [], [1]]);
  const view = fs.readFileSync("src/components/company/CompanySourced.vue", "utf8");
  assert.match(view, /<span v-if="claim\.after">\{\{ claim\.after \}\}<\/span>/, "the view writes what followed each claim");
  assert.match(view, /\.sourced__text \{[^}]*white-space: pre-wrap/, "and keeps its line breaks");
});

// Review 16, E4. Reasoning tags were stripped claim by claim, so a reasoning block of several sentences left its
// inner sentences in the answer, each marked "no source".
test("reasoning a model left in its answer is removed from the whole answer before it is read", () => {
  const read = citeAnswer("<think>Le client semble pressé. Je devrais vérifier [1]. Peut-être appeler.</think>Relance envoyée à Dupont [1].", { items: [{ n: 1, kind: "rules", label: "Relancer" }] });
  assert.deepEqual(read.claims.map((c) => [c.text, c.sources]), [["Relance envoyée à Dupont.", [1]]]);
  assert.deepEqual(claimsOf("Bonjour.<thinking>\nPlan: call.\nThen write.\n</thinking> Au revoir [no source].").map((c) => c.text), ["Bonjour.", "Au revoir."]);
});
