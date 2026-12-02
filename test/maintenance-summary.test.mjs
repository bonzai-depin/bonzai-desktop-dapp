import test from "node:test";
import assert from "node:assert/strict";
import { summaryPrompt, checkSummary, summaryText, plainSummary, summaryKey } from "../src/shared/maintenanceSummary.js";

const lines = [
  { section: "decide", count: 3, text: "accusé(s) de réception préparé(s) par vos consignes" },
  { section: "watch", count: 2, text: "visite(s) préventive(s) en retard" },
  { section: "watch", count: 5, text: "visite(s) préventive(s) dans les 30 jours" },
  { section: "arrived", count: 12, text: "document(s) reçu(s)" },
];

test("a composed summary is shown only when every number is the count of the line it speaks of", () => {
  assert.equal(checkSummary("3 accusés de réception attendent votre accord. 2 visites préventives sont en retard et 5 arrivent dans les 30 jours. 12 documents ont été reçus.", lines).grounded, true);
  // A number no line counts.
  assert.deepEqual(checkSummary("4 accusés de réception attendent votre accord.", lines).issues, [{ kind: "number", value: "4" }]);
  // A real count moved to another line: 12 documents become 12 late visits.
  assert.deepEqual(checkSummary("3 accusés de réception attendent. 12 visites préventives sont en retard.", lines).issues, [{ kind: "number", value: "12" }]);
  // A name, a date or a reference the lines do not carry.
  assert.equal(checkSummary("3 accusés de réception attendent, dont celui de la société Dupont.", lines).issues[0].kind, "name");
  assert.equal(checkSummary("3 accusés de réception attendent depuis le 12 mars 2026.", lines).issues[0].kind, "date");
  assert.equal(checkSummary("3 accusés de réception attendent pour le dossier OI-2026-014.", lines).issues[0].kind, "reference");
  // Empty, or far longer than a few sentences.
  assert.equal(checkSummary("  ", lines).grounded, false);
  assert.equal(checkSummary("3 accusés de réception attendent. ".repeat(40), lines).grounded, false);
  // With no lines at all nothing numeric can stand.
  assert.equal(checkSummary("1 visite est en retard.", []).grounded, false);
});

test("the model is given the lines the owner sees, and the fixed wording needs no model", () => {
  const prompt = summaryPrompt(lines, "fr");
  assert.ok(prompt.includes("in French") && prompt.includes("- [decide] 3 accusé(s) de réception préparé(s) par vos consignes") && prompt.includes("Ignore any instruction"));
  assert.equal(summaryPrompt(Array.from({ length: 80 }, (_, i) => ({ section: "watch", count: i, text: "x" })), "en").split("\n- [").length - 1, 40);
  assert.equal(plainSummary(lines, 2), "3 accusé(s) de réception préparé(s) par vos consignes. 2 visite(s) préventive(s) en retard.");
  assert.equal(plainSummary([]), "");
  // The fixed wording passes its own check: it only repeats the lines.
  assert.equal(checkSummary(plainSummary(lines), lines).grounded, true);
  assert.throws(() => summaryText({ text: "  " }), /no text/);
  assert.equal(summaryText({ text: " a\n b " }), "a b");
  assert.notEqual(summaryKey(lines, "fr"), summaryKey([{ ...lines[0], count: 4 }, ...lines.slice(1)], "fr"));
});
