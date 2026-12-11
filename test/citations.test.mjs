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

// Review 37, item 3. A period after a number or a single letter never ended a sentence, so "La facture porte le numéro
// 42. Le client a payé [1]." was one claim: the first sentence, which no record supports, was shown as sourced by the
// second one's record. The same after "plan B.", "9 h.", "12 déc.", "9 a.m.". And "[no source]" written before words
// that cite a record passed, with them, for a sourced claim.
test("a sentence ends after a number, a letter, an hour or a month when another starts, and never borrows its source", () => {
  const claims = (text) => claimsOf(text).map((c) => [c.text, c.cites, c.marked]);
  for (const [text, first, second, n] of [
    ["La facture porte le numéro 42. Le client a payé [1].", "La facture porte le numéro 42.", "Le client a payé.", 1],
    ["The invoice total is 1,200. The customer paid [1].", "The invoice total is 1,200.", "The customer paid.", 1],
    ["Il s'agit du plan B. Le client confirme [2].", "Il s'agit du plan B.", "Le client confirme.", 2],
    ["Visite prévue le 12 déc. Le client confirme [1].", "Visite prévue le 12 déc.", "Le client confirme.", 1],
    ["Le technicien passera à 9 h. Le client confirme [1].", "Le technicien passera à 9 h.", "Le client confirme.", 1],
    ["Payment received at 9 a.m. The customer confirmed [1].", "Payment received at 9 a.m.", "The customer confirmed.", 1],
    ["Objet : OT-2026-00007. Le client confirme [1].", "Objet : OT-2026-00007.", "Le client confirme.", 1],
  ]) {
    assert.deepEqual(claims(text), [[first, [], false], [second, [n], false]], text);
    const read = citeAnswer(text, { items: [{ n: 1, kind: "register", label: "a" }, { n: 2, kind: "register", label: "b" }] });
    assert.deepEqual(read.claims.map((c) => c.unsourced), [true, false], `${text}: the first sentence is said to have no source`);
  }
  // "[no source]" belongs to the claim it ends, after its full stop or before the words that follow it.
  assert.deepEqual(claims("Le devis s'élève à 1200. [no source] Le client a signé [1]."), [["Le devis s'élève à 1200.", [], true], ["Le client a signé.", [1], false]]);
  assert.deepEqual(claims("Le devis est de 1200 [no source] et le client a signé [1]."), [["Le devis est de 1200", [], true], ["et le client a signé.", [1], false]]);
  assert.deepEqual(claims("Le devis est de 1200 [no source], que le client a signé [1]."), [["Le devis est de 1200,", [], true], ["que le client a signé.", [1], false]]);
  assert.deepEqual(citeAnswer("Le devis est de 1200 [no source] et le client a signé [1].", { items: [{ n: 1, kind: "register", label: "a" }] }).claims.map((c) => c.unsourced), [true, false]);
  assert.deepEqual(claims("Il a appelé [no source]."), [["Il a appelé.", [], true]], "a mark before its own full stop splits nothing");
  // The mark as a model answering in the owner's language writes it.
  for (const mark of ["no source", "no sources", "sans source", "sin fuente", "нет источника", "без источника", "无来源", "没有来源", "出典なし", "출처 없음"])
    assert.deepEqual(claims(`Dupont a appelé [${mark}]. Il attend [1].`), [["Dupont a appelé.", [], true], ["Il attend.", [1], false]], mark);
  // What still does not end a sentence: what introduces a name or a number, a list's number, an initial, a date.
  for (const text of ["M. Dupont a signé l'art. 3 du contrat [1].", "Contactez J. Martin au plus vite [1].", "Mr. Smith signed on Dec. 12 at 9 a.m. Monday [1].", "La Sra. García llamó al núm. 12 [1].",
    "Он живёт в г. Москва, ул. Ленина, д. 5 [1].", "Env. 3 jours après la réf. 2026-114 [1].", "1. Appeler Dupont [1]", "Le montant est de 2.5 k€ [1]."])
    assert.equal(claims(text).length, 1, text);
});

// The same over generated answers, in the seven languages an answer is read in. Each sentence is written with its own
// source, with "[no source]" or with nothing, before or after its full stop; read back, each claim is one sentence
// with exactly what was written for it.
test("in every language, each sentence of an answer is one claim with its own sources and no other's", () => {
  // closes: sentences that end on a number, a letter, an hour, a month or a unit. letter: on a capital letter, which
  // only a sentence opened by a word no one is named ends ("opener"). holds: periods inside that end nothing.
  const LANGUAGES = {
    fr: { join: " ", stop: ".", sentences: [
      ["La facture porte le numéro 42", "closes"], ["Il s'agit du plan B", "letter"], ["La visite est prévue le 12 déc", "closes"], ["Le technicien passera à 9 h", "closes"], ["Il reste 3 filtres, 2 courroies, etc", "closes"],
      ["Le client a payé", "opener"], ["Il attend notre réponse", "opener"], ["Une relance est prête", "opener"], ["Dupont a signé le devis", ""], ["M. Dupont a signé l'art. 3 du contrat", "holds"],
      ["Mme Laurent a écrit à J. Martin", "holds"], ["La réf. 2026-114 est jointe", "holds opener"], ["Relance prévue env. 3 jours après", ""]] },
    en: { join: " ", stop: ".", sentences: [
      ["The invoice total is 1,200", "closes opener"], ["We chose plan B", "letter opener"], ["The visit is on 12 Dec", "closes opener"], ["Payment came at 9 a.m", "closes"], ["Acme Ltd", "closes"],
      ["The customer paid", "opener"], ["He is waiting for our answer", "opener"], ["A reminder is ready", ""], ["Dupont signed the quote", ""], ["Mr. Smith signed on Dec. 12", "holds"],
      ["Mrs. Lee wrote to J. Smith", "holds"], ["They want a visit, e.g. on Monday", "holds opener"], ["Call back at 9 a.m. Monday", "holds"]] },
    es: { join: " ", stop: ".", sentences: [
      ["La factura lleva el número 42", "closes opener"], ["Elegimos el plan B", "letter"], ["La visita es el 12 dic", "closes opener"], ["El técnico pasará a las 9 h", "closes opener"],
      ["El cliente pagó", "opener"], ["Su respuesta llegó ayer", "opener"], ["Una visita está prevista", "opener"], ["Dupont firmó el presupuesto", ""], ["La Sra. García llamó al Dr. Pérez", "holds opener"],
      ["Llame al núm. 12 de la lista", ""], ["El Sr. López escribió a J. García", "holds opener"]] },
    ru: { join: " ", stop: ".", sentences: [
      ["Счёт выставлен на 1200 руб", "closes"], ["Мы выбрали план B", "letter"], ["Договор подписан в 2026 г", "closes"], ["Мастер придёт в 9 ч", "closes"], ["Номер счёта 42", "closes"],
      ["Он ждёт ответа", "opener"], ["Это подтверждено", "opener"], ["Клиент оплатил", ""], ["Иванов живёт на ул. Ленина, д. 5", "holds"], ["Офис находится в г. Москва", "holds"],
      ["Письмо получил И. Иванов", "holds"]] },
    ko: { join: " ", stop: ".", sentences: [
      ["송장 번호는 42", "closes"], ["플랜 B", "letter"], ["고객이 결제했습니다", "opener"], ["기술자가 내일 도착합니다", "opener"], ["점검 일정을 확인했습니다", "opener"], ["총액은 1,200", "closes"]] },
    zh: { join: "", stop: "。", sentences: [
      ["发票号码是42", "closes"], ["我们选了方案B", "letter"], ["客户已付款", "opener"], ["技术员明天到", "opener"], ["杜邦先生已签字", "opener"], ["总额为1,200", "closes"]] },
    ja: { join: "", stop: "。", sentences: [
      ["請求書番号は42", "closes"], ["プランB", "letter"], ["お客様が支払いました", "opener"], ["技術者は明日到着します", "opener"], ["デュポン様が署名しました", "opener"], ["合計は1,200", "closes"]] },
  };
  assert.deepEqual(Object.keys(LANGUAGES).sort(), ["en", "es", "fr", "ja", "ko", "ru", "zh"]);
  let state = 0x9e3779b9;
  const next = () => { state |= 0; state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (list) => list[Math.floor(next() * list.length)];
  for (const [language, { join, stop, sentences }] of Object.entries(LANGUAGES)) {
    const seen = { closes: 0, letter: 0, holds: 0 }, space = join === " ";
    for (let run = 0; run < 400; run++) {
      const chosen = [];
      for (let i = 0, count = 2 + Math.floor(next() * 3); i < count; i++) {
        // After a sentence that ends on a capital letter, only a word no one is named opens the next. In a script
        // with no capitals, every sentence does.
        const after = chosen.at(-1)?.[1].includes("letter") && space && language !== "ko";
        chosen.push(pick(after ? sentences.filter(([, kind]) => kind.includes("opener")) : sentences));
      }
      let text = "";
      const expected = [];
      chosen.forEach(([words, kind], i) => {
        for (const key of Object.keys(seen)) if (kind.includes(key)) seen[key]++;
        const mode = Math.floor(next() * 5), n = 1 + Math.floor(next() * 9), mark = mode === 1 || mode === 2 ? `[${n}]` : mode ? "[no source]" : "";
        // Before the full stop, or after it: both are the sentence's own.
        const written = !mark ? `${words}${stop}` : mode === 1 || mode === 3 ? `${words}${space ? " " : ""}${mark}${stop}` : `${words}${stop}${space ? " " : ""}${mark}`;
        text += (i ? (space && next() < 0.15 ? "\n" : join) : "") + written;
        expected.push([`${words}${stop}`, mode === 1 || mode === 2 ? [n] : [], mode === 3 || mode === 4]);
      });
      assert.deepEqual(claimsOf(text).map((c) => [c.text, c.cites, c.marked]), expected, `${language}: ${JSON.stringify(text)}`);
    }
    assert.ok(seen.closes > 100 && seen.letter > 50, `${language}: ${JSON.stringify(seen)} sentences that end on a number or a letter`);
  }
});
