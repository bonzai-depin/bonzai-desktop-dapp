import test from "node:test";
import assert from "node:assert/strict";
import { summaryPrompt, chooseSummary, writeSummary, plainSummary, plainChoice, summaryKey } from "../src/shared/maintenanceSummary.js";

// The opening sentences of a brief are what an owner reads first and may act on without opening a
// line. A model that writes them can state a count, a state or an event no line carries, and no
// list of words catches every such sentence. So a model writes none of it: it may only choose which
// lines to mention, and code writes each sentence from its line.
const lines = [
  { section: "decide", count: 2, text: "2 offres acceptées à transmettre à l’équipe qui réalise" },
  { section: "watch", count: 3, text: "3 réclamations ouvertes depuis plus de 7 jours" },
  { section: "watch", count: 1, text: "1 offre sans réponse depuis plus de 14 jours" },
  { section: "arrived", count: 12, text: "12 documents reçus" },
  { section: "done", count: 4, text: "4 tâches terminées" },
];
const openings = { decide: "Votre décision est attendue.", watch: "Rien n’attend votre décision ; à surveiller :", arrived: "Rien ne vous attend. Arrivé :", done: "Rien ne vous attend. Fait :" };

test("the summary is the brief's own lines, word for word, behind a fixed opening", () => {
  assert.equal(plainSummary(lines, openings), "Votre décision est attendue. 2 offres acceptées à transmettre à l’équipe qui réalise. 3 réclamations ouvertes depuis plus de 7 jours. 1 offre sans réponse depuis plus de 14 jours.");
  assert.deepEqual(plainChoice(lines), [0, 1, 2], "the most pressing lines, in the order of the brief, three at most");
  // Each sentence of the summary is a line of the brief: nothing can be stated that no line carries.
  const body = writeSummary([0, 3], lines, openings).replace(openings.decide, "").trim();
  assert.deepEqual(body.split(". ").map((s) => s.replace(/\.$/, "")), [lines[0].text, lines[3].text]);
  assert.equal(plainSummary([], openings), "");
});

test("in Chinese and Japanese each sentence ends with the ideographic full stop, with no space between sentences", () => {
  const zh = [{ section: "decide", count: 2, text: "2 份已接受的报价待移交给执行团队" }, { section: "watch", count: 3, text: "3 项投诉已开启超过 7 天。" }];
  const open = { decide: "等待您的决定。" };
  assert.equal(plainSummary(zh, open, "zh"), "等待您的决定。2 份已接受的报价待移交给执行团队。3 项投诉已开启超过 7 天。");
  assert.equal(plainSummary([{ section: "decide", count: 1, text: "1 件の承認待ち" }], {}, "ja-JP"), "1 件の承認待ち。");
  // Korean and the alphabetic languages keep the full stop and the space.
  assert.equal(plainSummary([{ section: "decide", count: 1, text: "결정 1건" }, { section: "watch", count: 2, text: "확인 2건" }], {}, "ko"), "결정 1건. 확인 2건.");
  assert.equal(plainSummary(lines.slice(0, 2), openings, "fr"), "Votre décision est attendue. 2 offres acceptées à transmettre à l’équipe qui réalise. 3 réclamations ouvertes depuis plus de 7 jours.");
});

test("the count is said once, wherever the language places it", () => {
  // A translated line carries its own number where its language puts it: it is not said a second time in front.
  for (const [text, count] of [["文書 3 件を受信", 3], ["Получено документов: 12", 12], ["문서 3건 수신", 3], ["收到 3 份文件", 3], ["文書 ３ 件を受信", 3]]) {
    const summary = plainSummary([{ section: "arrived", count, text }]);
    assert.equal(summary, `${text}.`, text);
  }
  assert.equal(plainSummary([{ section: "arrived", count: 3, text: "documents reçus" }]), "3 documents reçus.", "a text given without its count gets it in front");
  assert.equal(plainSummary([{ section: "watch", count: 1, text: "12 offres, dont 1 en retard" }]), "12 offres, dont 1 en retard.");
});

test("a model chooses lines by their number and writes nothing", () => {
  const prompt = summaryPrompt(lines, "fr");
  assert.match(prompt, /maintenance manager/);
  assert.match(prompt, /1\. \[decide\] 2 offres acceptées/);
  assert.match(prompt, /5\. \[done\] 4 tâches terminées/);
  assert.match(prompt, /You write no sentence/);
  assert.deepEqual(chooseSummary({ lines: [1, 3] }, lines), [0, 2]);
  assert.equal(writeSummary(chooseSummary({ lines: [1, 3] }, lines), lines, openings), "Votre décision est attendue. 2 offres acceptées à transmettre à l’équipe qui réalise. 1 offre sans réponse depuis plus de 14 jours.");
  // Whatever else the model returns is not read: a sentence of its own never reaches the screen.
  for (const text of ["Aucune réclamation n’est ouverte.", "Tout est terminé.", "3 réclamations ne sont plus ouvertes.", "2 offres acceptées sont transmises à l’équipe qui réalise.", "Une réclamation est ouverte depuis plus de 7 semaines."]) {
    assert.equal(chooseSummary({ text }, lines), null, text);
    assert.ok(!writeSummary(chooseSummary({ lines: [1, 2], text }, lines), lines, openings).includes(text));
  }
});

test("a choice that is not of these lines is dropped for the fixed order", () => {
  for (const picks of [[], [0], [6], [1, 1], [1, 2, 3, 4], ["1"], [1.5], null, "1,2", [2, 1]]) assert.equal(chooseSummary({ lines: picks }, lines), null, JSON.stringify(picks));
  assert.equal(chooseSummary(null, lines), null);
  assert.equal(chooseSummary({ lines: [41] }, Array.from({ length: 60 }, (_, i) => ({ section: "watch", count: i + 1, text: `${i + 1} points` }))), null, "a line the model was not shown cannot be chosen");
});

test("the summary never says nothing waits for a decision while the brief lists one", () => {
  // The first line mentioned comes from the most pressing section that holds a line, and the opening follows from it.
  assert.equal(chooseSummary({ lines: [2, 1] }, lines), null, "a line to watch cannot come before what waits for a decision");
  for (const picks of [[1], [1, 4], [1, 5, 2]]) assert.ok(writeSummary(chooseSummary({ lines: picks }, lines), lines, openings).startsWith(openings.decide));
  const calm = lines.filter((l) => l.section !== "decide");
  assert.ok(writeSummary(chooseSummary({ lines: [2, 1] }, calm), calm, openings).startsWith(openings.watch));
  assert.equal(chooseSummary({ lines: [3] }, calm), null);
  const quiet = lines.filter((l) => ["arrived", "done"].includes(l.section));
  assert.ok(plainSummary(quiet, openings).startsWith(openings.arrived));
  // A line the team could not place is watched, not decided.
  assert.ok(plainSummary([{ section: "unplaced", count: 1, text: "1 document non classé" }, lines[4]], openings).startsWith(openings.watch));
});

test("a summary is composed once per state of the brief", () => {
  assert.equal(summaryKey(lines, "fr"), summaryKey(lines.map((l) => ({ ...l })), "fr"));
  assert.notEqual(summaryKey(lines, "fr"), summaryKey(lines, "en"));
  assert.notEqual(summaryKey(lines, "fr"), summaryKey([{ ...lines[0], count: 3 }, ...lines.slice(1)], "fr"));
});

test("a line that could not be read is said as it is, with no count in front, and still counts as a decision that waits", () => {
  // Review 37: a line the screen cannot word is kept in the brief. Its sentence counts nothing, so the count its
  // line carried is not put in front of it ("3 Une ligne…"); and it is not left out, or a decision nobody can read
  // would let the brief open on "nothing waits for your decision".
  const unread = { section: "decide", count: 3, text: "Une ligne du point du jour n’a pas pu être lue.", bare: true };
  const calm = lines.filter((l) => l.section !== "decide");
  assert.equal(plainSummary([unread, ...calm], openings), "Votre décision est attendue. Une ligne du point du jour n’a pas pu être lue. 3 réclamations ouvertes depuis plus de 7 jours. 1 offre sans réponse depuis plus de 14 jours.");
  assert.match(summaryPrompt([unread, ...calm]), /^1\. \[decide\] Une ligne du point du jour n’a pas pu être lue\.$/m);
  // The same sentence without the mark is a line like any other: its count goes in front, as before.
  assert.ok(plainSummary([{ ...unread, bare: false }], openings).includes("3 Une ligne"));
});

