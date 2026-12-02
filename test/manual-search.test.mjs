import test from "node:test";
import assert from "node:assert/strict";
import { terms, modelKey, modelList, coversModel, passages, searchPages } from "../src/shared/manualSearch.js";

// A technician in front of a machine needs the line of the manual, and needs to know where it is
// written so it can be checked. The search therefore returns the document's own words with their
// page, and returns nothing rather than something approximate.
const pages = [
  { manualId: "m1", page: 3, text: "Caractéristiques générales.\n\nPression de service maximale : 42 bar côté haute pression. Fluide R32." },
  { manualId: "m1", page: 12, text: "Codes défaut.\n\nE4 : protection haute pression. Vérifier l’encrassement du condenseur et le ventilateur extérieur.\n\nE-07 : sonde de refoulement en défaut. Contrôler le connecteur CN12." },
  { manualId: "m1", page: 13, text: "Entretien annuel.\n\nNettoyer les filtres. Contrôler le serrage des connexions électriques." },
  { manualId: "m2", page: 2, text: "Wiring diagram. Terminal block X1: L, N, PE. Communication bus on terminals S1 and S2." },
];

test("words are matched without accents, filler words or plurals, and fault codes whatever their punctuation", () => {
  assert.deepEqual(terms("Quelle est la pression de service ?"), ["pression", "service"]);
  assert.deepEqual(terms("Défauts des SONDES"), ["defaut", "sonde"]);
  assert.deepEqual(terms("code E-07"), ["code", "e07", "07"]);
  assert.deepEqual(terms("E07"), ["e07"]);
  assert.deepEqual(terms("高圧保護"), ["高圧", "圧保", "保護"]);
});

test("a result is the document's own passage, with its document and page", () => {
  const r = searchPages("pression de service", pages);
  assert.deepEqual([r[0].manualId, r[0].page], ["m1", 3]);
  assert.match(r[0].excerpt, /42 bar côté haute pression/);
  const flat = (v) => v.replace(/\s+/g, " ");
  assert.ok(pages.some((p) => flat(p.text).includes(flat(r[0].excerpt))), "the excerpt is the document's words in order, only its line breaks differ");
  const fault = searchPages("défaut E07 sonde", pages)[0];
  assert.deepEqual([fault.page, /E-07 : sonde de refoulement/.test(fault.excerpt)], [12, true]);
  assert.deepEqual(searchPages("terminals S1 S2 bus", pages).map((x) => [x.manualId, x.page]), [["m2", 2]]);
});

test("a question the documents do not answer returns nothing", () => {
  assert.deepEqual(searchPages("couple de serrage du compresseur", pages.slice(0, 1)), []);
  // One common word is not an answer when several were asked.
  assert.deepEqual(searchPages("pression huile carter", pages), []);
  assert.deepEqual(searchPages("", pages), []);
  assert.deepEqual(searchPages("le la de", pages), []);
  assert.deepEqual(searchPages("pression", []), []);
});

test("results are bounded: a few passages, at most two from one page", () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ manualId: "m", page: 1 + (i % 3), text: `Section ${i}.\n\n${"Contrôler la pression du circuit avant intervention. ".repeat(12)}` }));
  const r = searchPages("pression circuit", many, { limit: 5 });
  assert.equal(r.length, 5);
  for (const page of [1, 2, 3]) assert.ok(r.filter((x) => x.page === page).length <= 2);
  assert.ok(passages("a".repeat(2000)).every((p) => p.length <= 700));
});

test("a document is tied to equipment by model reference, a trailing star covering a series", () => {
  assert.equal(modelKey("RXS-35 L3V1B"), "rxs35l3v1b");
  assert.deepEqual(modelList(" RXS35L3V1B , FTXS* ;\n rxs-35l3v1b, x"), ["rxs-35l3v1b", "FTXS*"]);
  assert.equal(coversModel(["RXS35L3V1B"], "rxs-35 l3v1b"), true);
  assert.equal(coversModel(["RXS35L3V1B"], "RXS50L3V1B"), false);
  assert.equal(coversModel(["FTXS*"], "FTXS35K2V1B"), true);
  assert.equal(coversModel(["FTXS*"], "RXS35"), false);
  // A bare star would tie the document to every machine: it is not a model.
  assert.deepEqual(modelList("*, **"), []);
  assert.equal(coversModel([], "RXS35"), false);
  assert.equal(coversModel(["RXS35"], ""), false);
});
