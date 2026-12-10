import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
import { runFixture } from "./helpers/company-fixture.mjs";
import { carried, waitReason } from "../src/shared/registerGuard.js";
import { operationText } from "../src/i18n/operations.js";
import { KIND_KEYS, FACT_KEYS, SOURCE_KEYS, VALUE_KEYS, registerWords } from "../src/services/company/registerPresentation.js";
import { companyScreenRows, companyScreenMessages } from "../src/i18n/screen-company.js";
import { VIEW_DESCRIPTIONS } from "../src/services/company/guide/viewGuide.js";
import teamTours from "../src/services/company/guide/tours/team.js";
import { lineSentence } from "../src/services/company/teamCopy.js";

const LOCALES = ["en", "fr", "es", "ja", "ko", "ru", "zh"];

// Standard 1 and 2 of docs/TEAM_OUTCOMES.md, end to end on a database that took every migration: an address
// changed in one team's record reaches every other team's prompt and screen with its source and date; two
// records that disagree make one question in the brief and hold every action that carries either value.
test("a customer's address changed in one team reaches every other team, cited, and a disagreement waits for the owner", () =>
  runFixture("test/fixtures/company/company-register.js", /Company register passed/));

test("an action that carries a disputed value is recognised however the value is written", () => {
  const guarded = [
    { key: "a", kind: "customer", subject: "Hôtel du Parc", fact: "address", value: "12, rue des Palmiers - Fort-de-France", status: "disputed", values: ["12, rue des Palmiers - Fort-de-France", "4 bd Général de Gaulle"] },
    { key: "p", kind: "customer", subject: "Hôtel du Parc", fact: "phone", value: "+596 596 12 34 56", status: "disputed", values: ["+596 596 12 34 56", "0596 65 43 21"] },
    { key: "e", kind: "supplier", subject: "Clim Pro", fact: "email", value: "Ventes@ClimPro.example", status: "answered", chosen: "achats@climpro.example", values: ["Ventes@ClimPro.example", "achats@climpro.example"] },
  ];
  // The street line alone is the address: a letter seldom repeats the town.
  assert.equal(carried({ type: "sales.saveDraft", input: { body: "Nous passerons au 12 RUE DES PALMIERS demain." } }, guarded)?.key, "a");
  // A phone written with another prefix or spacing is the same line.
  assert.equal(carried({ type: "gmao.notifyClient", input: { to: "0596 12.34.56" } }, guarded)?.key, "p");
  // An email in other capitals, deep inside the action.
  assert.equal(carried({ type: "purchasing.sendRequest", input: { recipients: [{ address: "ventes@climpro.example" }] } }, guarded)?.key, "e");
  // Work that names neither value goes on, even when it shares a word or a few digits with one.
  assert.equal(carried({ type: "sales.saveDraft", input: { body: "Rendez-vous rue de la République, 12 h. Réf 1234." } }, guarded), null);
  assert.equal(carried({ type: "x" }, []), null);
  // The reason reaches the team's next model call: it names the fact, never a value (review 14 R2).
  assert.match(waitReason(guarded[0]), /^Waiting for the owner: the address of Hôtel du Parc is disputed, waiting for the owner\./);
  assert.match(waitReason(guarded[2]), /^Waiting: the owner chose a value for the email of Clim Pro, and this action carries another one\./);
  for (const g of guarded) assert.doesNotMatch(waitReason(g), /Palmiers|Gaulle|596|climpro/i, `${g.key}: no value in the reason`);
  assert.equal(waitReason({ ...guarded[0], hidden: true }).includes("Hôtel du Parc"), false, "nor the subject, when a records team keeps it here and the request may leave");
  assert.match(waitReason({ ...guarded[0], hidden: true }), /^Waiting for the owner: the address of a customer is disputed/);
});

test("no team prompt says that a newer record supersedes an older one; every prompt carries the register", () => {
  const dispatcher = fs.readFileSync("src/services/company/dispatcher.js", "utf8");
  assert.doesNotMatch(dispatcher, /supersede/i, "a newer record never silently replaces an older one");
  // The coordinator, the role and each turn of a task choose their context, the register among its sources.
  assert.equal(dispatcher.match(/await assembleContext\(charter/g)?.length, 3, "the coordinator, the role and the task prompts all read the register");
  assert.match(fs.readFileSync("src/services/company/contextAssembly.js", "utf8"), /registerBlock\(companyId/);
  const gate = fs.readFileSync("src/services/company/governance.solo.js", "utf8");
  assert.match(gate, /registerWait\(companyId, action\)/, "the gate before every action checks the register, whatever the veto mode");
  assert.match(fs.readFileSync("src/services/company.service.js", "utf8"), /registerWait\(id, pending\.action\)/, "an approval waiting since before the disagreement is held too");
});

test("the register's migration only adds tables, and the frozen migrations are unchanged", () => {
  const sql = fs.readFileSync("src/main/db/migrations/0048_company_register.sql", "utf8").replace(/--.*$/gm, "");
  assert.deepEqual([...sql.matchAll(/CREATE (?:UNIQUE )?(?:TABLE|INDEX) (\w+)/g)].map((m) => m[1]), ["company_register", "idx_company_register_source", "idx_company_register_fact", "company_register_answers"]);
  assert.doesNotMatch(sql, /^\s*(ALTER|DROP|UPDATE|DELETE|INSERT)\b/im, "no existing row or table is touched");
  const sha = (f) => crypto.createHash("sha256").update(fs.readFileSync(`src/main/db/migrations/${f}`)).digest("hex");
  assert.equal(sha("0045_company_team_brief.sql").slice(0, 8), "8ffe6cad");
  assert.equal(sha("0046_company_team_rule_unique.sql"), "9f8673b8031edbd5d7a27e434b8aedf109087191387352a961bfeff03c0d4c5c");
  assert.equal(sha("0047_approval_scope.sql"), "fc79883b7e0bb7f50867873c25c1b7d0b3c7a14cb107f85f3bef7f1f79dfc620");
  // Registers kept per business (review 14 R1): one column with a default, a non-unique index, two new tables.
  const scope = fs.readFileSync("src/main/db/migrations/0051_company_register_scope.sql", "utf8").replace(/--.*$/gm, "");
  assert.deepEqual([...scope.matchAll(/^\s*(ALTER TABLE \w+ ADD COLUMN \w+|CREATE (?:UNIQUE )?(?:TABLE|INDEX) \w+)/gm)].map((m) => m[1]),
    ["ALTER TABLE company_register ADD COLUMN scope", "CREATE INDEX idx_company_register_scope", "CREATE TABLE company_register_scoped_answers", "CREATE TABLE company_register_joins"]);
  assert.match(scope, /ADD COLUMN scope TEXT NOT NULL DEFAULT ''/, "every existing row takes the default");
  assert.doesNotMatch(scope, /^\s*(DROP|UPDATE|DELETE|INSERT)\b/im, "no existing row is touched");
});

test("the owner reads the register, its question and its tour in their own language", () => {
  // Every word of the register's screens is a key of the company screen catalog, in the seven languages.
  const order = ["en", "zh", "ko", "ja", "es", "fr", "ru"];
  const keys = [...Object.values(KIND_KEYS), ...Object.values(FACT_KEYS), ...Object.values(SOURCE_KEYS), ...Object.values(VALUE_KEYS).flatMap(Object.values)];
  for (const file of ["src/components/company/CompanyRegister.vue", "src/components/company/CompanyRegisterQuestion.vue", "src/components/company/ApprovalCard.vue", "src/components/company/CompanyContextSent.vue"])
    for (const [, k] of fs.readFileSync(file, "utf8").matchAll(/["'](companyScreen\.\w+)["']/g)) keys.push(k);
  assert.ok(keys.length > 60);
  for (const k of new Set(keys)) {
    const row = companyScreenRows[k.replace("companyScreen.", "")];
    assert.ok(row && row.length === 7 && row.every(Boolean), `${k} is in the catalog in seven languages`);
    // A brand keeps its name; a one-word label may be the same word in two languages; a sentence is translated.
    if (row[0] !== "WhatsApp" && row[0].includes(" ")) row.slice(1).forEach((v, i) => assert.notEqual(v, row[0], `${order[i + 1]}: ${k}`));
  }
  // The view's tip, its tour and its brief line are read through the operations catalog, in every language.
  const sources = ["Company register", VIEW_DESCRIPTIONS.register, ...teamTours.register.steps.flatMap((s) => [s.title, s.text])];
  for (const source of sources) for (const locale of LOCALES.slice(1)) assert.notEqual(operationText(source, locale), operationText(source, "en"), `${locale}: ${source}`);
  for (const locale of LOCALES) {
    const ui = (s, p) => operationText(s, locale, p);
    const one = lineSentence(ui, { code: "facts_disputed", count: 1, params: {} }), two = lineSentence(ui, { code: "facts_disputed", count: 2, params: {} });
    assert.match(one, /1/); assert.match(two, /2/);
    if (["en", "fr", "es"].includes(locale)) assert.notEqual(one.replace("1", ""), two.replace("2", ""), `${locale} agrees with the number`);
  }
  assert.equal(operationText("{count} fait(s) sur lesquels vos dossiers ne s’accordent pas : l’équipe attend votre choix", "en", { count: 1 }), "1 fact your records disagree on: the team waits for your choice");
  // A source is cited with its team, its record and its date, in the owner's words.
  const es = (key) => key.split(".").reduce((o, p) => o?.[p], companyScreenMessages.es);
  const w = registerWords(es, "es");
  assert.match(w.source({ team: "Ventas", kind: "client", at: Date.UTC(2026, 11, 8, 12) }), /^Ventas · ficha de cliente · 8 de diciembre de 2026$/);
  assert.equal(w.value("approves", "purchases_direction"), "las compras, incluso por encima del umbral de dirección");
  assert.equal(w.value("address", "12 rue des Palmiers"), "12 rue des Palmiers", "a record's own words are shown as written");
});
