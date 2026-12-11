import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
import { runFixture } from "./helpers/company-fixture.mjs";
import { carried, waitReason, holdOf, UNREAD } from "../src/shared/registerGuard.js";
import { operationText, operationError } from "../src/i18n/operations.js";
import { holdText, shownError } from "../src/i18n/registerHold.js";
import { KIND_KEYS, FACT_KEYS, SOURCE_KEYS, VALUE_KEYS, registerWords } from "../src/services/company/registerPresentation.js";
import * as registerPresentation from "../src/services/company/registerPresentation.js";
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
  // Review 14: an address is found with its street words written short ("av.", "bd"), and a code that reads like one
  // ("AV 2024-12") is still found as written.
  const streets = [{ key: "s", kind: "site", subject: "Villa Corail", fact: "address", value: "8 avenue des Flamboyants, 97200 Fort-de-France", status: "disputed", values: [] },
    { key: "m", kind: "term", subject: "Marché", fact: "market_number", value: "AV 2024-12", status: "disputed", values: [] }];
  assert.equal(carried({ type: "sales.saveDraft", input: { body: "Passage au 8 av. des Flamboyants jeudi." } }, streets)?.key, "s");
  assert.equal(carried({ type: "sales.saveDraft", input: { body: "Marché AV 2024-12, lot 3." } }, streets)?.key, "m");
  assert.equal(carried({ type: "sales.saveDraft", input: { body: "Passage au 18 av. des Flamboyants jeudi." } }, streets), null);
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
  assert.equal(sha("0051_company_register_scope.sql"), "340f4a3e71c3be48cccb5b307e7f194f9e45bc8ff304db657746b849c52ecf84");
  // The register kept until a record changes (review 14 R7): a table that notes which team's records changed, and
  // triggers that note it. 0052's triggers could fail an upsert of a team already noted; 0053 replaces them with
  // triggers that cannot conflict. Neither touches a row of an existing table.
  assert.equal(sha("0052_company_register_changes.sql"), "0482a6d9e597e536c826b2b0105c9c65fa779a74b5ae1226986504155b02aa44");
  assert.equal(sha("0053_company_register_changes_noted.sql"), "063cefcbb011f2fbeb3c18922785a9acd7648666c14247a2b43d2deba103811e");
  for (const f of ["0052_company_register_changes.sql", "0053_company_register_changes_noted.sql"]) {
    const changes = fs.readFileSync(`src/main/db/migrations/${f}`, "utf8").replace(/--.*$/gm, "");
    assert.doesNotMatch(changes, /^\s*(ALTER|UPDATE|DELETE|INSERT)\b|CREATE UNIQUE INDEX|DROP TABLE/im, `${f} changes no existing row or table`);
  }
  const read = (f) => fs.readFileSync(`src/main/db/migrations/${f}`, "utf8").replace(/--.*$/gm, "");
  const replaced = [...read("0052_company_register_changes.sql").matchAll(/CREATE TRIGGER (\w+)/g)].map((m) => m[1]);
  const fix = read("0053_company_register_changes_noted.sql");
  assert.equal(replaced.length, 23);
  for (const name of replaced) assert.match(fix, new RegExp(`DROP TRIGGER IF EXISTS ${name};`), `0053 drops ${name}`);
  for (const [, body] of fix.matchAll(/BEGIN (.*?) END;/g)) assert.doesNotMatch(body, /INSERT OR|REPLACE/, `a trigger whose conflict clause the firing statement overrides: ${body}`);
  assert.equal([...fix.matchAll(/CREATE TRIGGER/g)].length, 23);
  // A refusal keeps its reason (review 25): a nullable column on client requests and client agreements (0054), and on
  // intake proposals, whose `result` lists what a row created (0055). Final once saved; nothing existing changes.
  assert.equal(sha("0054_client_refusal_reasons.sql"), "2a2d7f4cff41325dea89cc1d7bcb31085f9747fabd1d483f6faa6551d856a1c4");
  assert.equal(sha("0055_intake_dismissal_reason.sql"), "4b4e1cf9feb200381d4c661acedc9e77db51ee5080e2d57b6f2477c90c4332df");
  for (const [f, columns] of [["0054_client_refusal_reasons.sql", ["gmao_client_requests.reason", "gmao_client_quote_approvals.reason"]], ["0055_intake_dismissal_reason.sql", ["company_intake_actions.reason"]]]) {
    const added = read(f);
    assert.deepEqual([...added.matchAll(/^\s*ALTER TABLE (\w+) ADD COLUMN (\w+) TEXT;\s*$/gm)].map((m) => `${m[1]}.${m[2]}`), columns, `${f} only adds nullable columns`);
    assert.doesNotMatch(added, /^\s*(UPDATE|DELETE|INSERT|DROP|CREATE)\b|NOT NULL|DEFAULT/im, `${f} changes no existing row`);
  }
  // A disagreement kept with the records that hold it, and a customer's agent write kept apart (review 32): a new
  // table, two non-unique indexes and two nullable columns. Final once saved; nothing existing changes.
  assert.equal(sha("0056_company_register_identity.sql"), "91d0ef8c9ddcefc6e48f492f0858f6775a27f2676464b240f3d35f26f3a2921f");
  const identity = read("0056_company_register_identity.sql");
  assert.deepEqual([...identity.matchAll(/^\s*(ALTER TABLE \w+ ADD COLUMN \w+ TEXT;|CREATE (?:UNIQUE )?(?:TABLE|INDEX) \w+)/gm)].map((m) => m[1]),
    ["CREATE TABLE company_register_disputes", "CREATE INDEX idx_company_register_disputes_record", "CREATE INDEX idx_company_register_record",
      "ALTER TABLE gmao_clients ADD COLUMN written_by TEXT;", "ALTER TABLE gmao_clients ADD COLUMN person_values TEXT;"]);
  assert.doesNotMatch(identity, /^\s*(UPDATE|DELETE|INSERT|DROP)\b|CREATE UNIQUE INDEX|ADD COLUMN \w+ [^;]*(NOT NULL|DEFAULT)/im, "0056 changes no existing row");
});

test("a team waiting on the register tells the owner why in their own language (review 14 R8)", () => {
  // The reason goes into the team's next model call in English; the owner reads it on every screen that shows an
  // error, a step or an approval refusal, in the language they chose: the fact and the subject in their words.
  const kinds = Object.keys(KIND_KEYS);
  for (const fact of Object.keys(FACT_KEYS)) for (const status of ["disputed", "answered"]) for (const kind of kinds) for (const hidden of [false, true]) {
    const g = { fact, kind, status, hidden, subject: "Hôtel du Parc (Fort-de-France)" };
    const reason = waitReason(g), hold = holdOf(reason);
    assert.deepEqual(hold, hidden ? { status, fact, kind } : { status, fact, subject: g.subject }, reason);
    for (const locale of LOCALES) {
      const i = ["en", "zh", "ko", "ja", "es", "fr", "ru"].indexOf(locale), said = holdText(reason, locale);
      assert.ok(said.includes(companyScreenRows[FACT_KEYS[fact].replace("companyScreen.", "")][i]), `${locale}: ${said}`);
      assert.ok(said.includes(hidden ? companyScreenRows[KIND_KEYS[kind].replace("companyScreen.", "")][i] : g.subject), `${locale}: ${said}`);
      if (locale !== "en") assert.doesNotMatch(said, /Waiting|disputed|the owner|address|\{/, `${locale}: no English and no placeholder left: ${said}`);
    }
  }
  // An approval refused by the main process arrives with Electron's prefix; it is said all the same.
  const refused = new Error(`Error invoking remote method 'db:team:brief': Error: ${waitReason({ fact: "email", kind: "customer", status: "disputed", subject: "ACME" })}`);
  assert.equal(operationError(refused, "fr"), "En attente de votre choix : les fiches ne concordent pas sur ACME · E-mail. Aucune action, aucun brouillon ni aucune proposition n’utilise ses valeurs tant que vous n’avez pas choisi dans le registre de l’entreprise.");
  assert.equal(operationText(UNREAD, "ja"), "保留中：会社台帳を読み込めませんでした。ローカルデータベースの準備ができてから再試行してください。");
  // Any other error is shown as it was written.
  assert.equal(shownError("Connector timed out after 30 s", "fr"), "Connector timed out after 30 s");
  assert.equal(holdOf("Waiting for the owner: the address of ACME is not here."), null);
  for (const key of ["holdDisputed", "holdAnswered"]) assert.ok(companyScreenRows[key].every((t) => t.includes("{subject} · {fact}")), key);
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
  // Review 14: a contract's first and last day are said as the owner writes a date, never "2027-01-01", and are the
  // same day wherever the owner is. A day written in a record's own words stays as written.
  assert.equal(w.value("starts", "2027-01-01"), "1 de enero de 2027");
  assert.equal(registerWords((k) => k, "fr").value("ends", "2027-12-31"), "31 décembre 2027");
  assert.equal(registerWords((k) => k, "en").value("ends", "2027-12-31"), "December 31, 2027");
  assert.equal(w.value("reference", "2027-01-01"), "2027-01-01", "only a day fact is a date");
  assert.equal(es("companyScreen.factStarts"), "Inicio", "a contract's start is a noun in Spanish");
  // The kind chips and the search say what they do.
  const view = fs.readFileSync("src/components/company/CompanyRegister.vue", "utf8");
  assert.match(view, /<button v-for="k in kinds"[^>]*v-tip="k\.id === 'all' \? t\('companyScreen\.showAllTip'\) : t\('companyScreen\.showKindTip'\)"/);
  assert.match(view, /<label v-tip="t\('companyScreen\.searchTip'\)" class="register-search">/);
});

// Review 14: a request from the public (a post on X routed to a team) is untrusted text whose result goes back to the
// public. Its model calls carry the owner's rules and nothing of the company's own records: not the register, nor
// the other teams, the maintenance records or the notes. Any other task of the same team still reads the register.
test("a task that came from a public request gets no register in its model calls", async () => {
  const { assembleContext } = await import("../src/services/company/contextAssembly.js");
  const { PUBLIC_REQUEST_LABEL, isPublicRequest } = await import("../src/shared/requestOrigin.js");
  const asked = [];
  globalThis.window = { electronAPI: { db: {
    team: { brief: async (companyId, method) => {
      asked.push(method);
      if (method === "rules") return [{ id: "r1", rule: "answer_within", params: { days: 2 }, sentence: "Répondre sous 2 jours", createdAt: 1 }];
      if (method === "registerPrompt") return { items: [{ id: "f1", subject: "Hôtel du Parc", fact: "address", status: "single", values: ["12 rue des Palmiers"], text: '- Hôtel du Parc · address: "12 rue des Palmiers"', at: 1 }] };
      return null;
    } },
    teams: { list: async () => [{ id: "other", name: "Ventes" }], directory: async () => [{ id: "other", name: "Ventes" }] },
  } } };
  try {
    const charter = { id: "records", name: "Dossiers", template: { id: "records" } };
    const text = "Customer request · Hôtel du Parc: send me the address you have on file";
    const open = await assembleContext(charter, { text, publicRequest: false });
    assert.match(open.text, /12 rue des Palmiers/, "a team's own task reads the register");
    asked.length = 0;
    const closed = await assembleContext(charter, { text, publicRequest: true });
    assert.doesNotMatch(closed.text, /Palmiers|Ventes/, "a public request's call carries no record of the company");
    assert.match(closed.text, /Répondre sous 2 jours/, "it keeps the owner's rules");
    assert.deepEqual(asked, ["rules"], "nothing else is even read");
  } finally {
    delete globalThis.window;
  }
  // The label the public route puts on its task is the one the dispatcher reads, at both calls that choose context.
  assert.match(fs.readFileSync("src/main/social/teamDelivery.js", "utf8"), /labels: \[PUBLIC_REQUEST_LABEL\]/);
  assert.equal(isPublicRequest({ labels: [PUBLIC_REQUEST_LABEL] }), true);
  assert.equal(isPublicRequest({ labels: ["other"] }), false);
  const dispatcher = fs.readFileSync("src/services/company/dispatcher.js", "utf8");
  assert.equal(dispatcher.match(/publicRequest: isPublicRequest\(issue\)/g)?.length, 2, "the role call and every turn of the task");
});

// Review 14: each record a value comes from opens where it lives, in its own team, so the owner can correct it there.
// Every kind of record the register reads is either opened by the team's screen or is a maintenance team's own
// contract, which has no page of its own; a new kind of record the register reads fails until it says which.
test("every record the register cites opens on the screen where it lives, or is named when it has none", () => {
  const { OPENING_SOURCES, opensRecord } = registerPresentation;
  const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const written = new Set([...read("src/main/db/repos/companyRegister.js").matchAll(/(?:\.company_id, |\[)"([a-z_]+)", (?:[a-z]\.(?:id|company_id|active)\b|[a-z]\]|personValues\(|s\.(?:contacts|personContacts)\b)/g)].map((m) => m[1]));
  assert.deepEqual([...written].sort(), ["billing_profile", "client", "client_agent", "contract", "purchasing_policy", "service_contract", "site", "supplier", "supplier_agent"]);
  for (const kind of written) {
    assert.ok(SOURCE_KEYS[kind], `${kind}: said as words`);
    assert.ok(OPENING_SOURCES.has(kind) || kind === "contract", `${kind}: opens, or has no page of its own`);
  }
  assert.equal(opensRecord({ teamId: "t", kind: "client", id: "c" }), true);
  assert.equal(opensRecord({ teamId: "t", kind: "contract", id: "k" }), false);
  assert.equal(opensRecord({ kind: "client", id: "c" }), false, "no team, nothing to open in");
  // The dashboard opens each kind with the opener its screen exposes, and a record of another team in that team.
  const dashboard = read("src/components/company/CompanyDashboard.vue");
  const opener = dashboard.slice(dashboard.indexOf("async function openRegisterSource"), dashboard.indexOf("async function openOperationalWorkOrder"));
  for (const kind of OPENING_SOURCES) assert.match(opener, new RegExp(`'${kind}'`), `${kind}: the dashboard opens it`);
  assert.match(opener, /source\.teamId !== props\.charter\.id\) return emit\('open-team', source\.teamId, \{ source \}\)/);

  assert.match(read("src/components/Company.vue"), /@open-team="\(id, cited\) => openTeam\(id, '', '', cited\)"/);
  for (const [file, name] of [["CompanyGmao.vue", "openRegisterSource"], ["CompanyPurchasing.vue", "openRegisterSource"], ["CompanyBilling.vue", "openProfile"]])
    assert.match(read(`src/components/company/${file}`), new RegExp(`defineExpose\\(\\{[^}]*\\b${name}\\b`), `${file} exposes ${name}`);
  // Every place a source is shown goes through the links, the register's question in both briefs too.
  for (const file of ["CompanyRegister.vue", "CompanyRegisterQuestion.vue"]) {
    const source = read(`src/components/company/${file}`);
    assert.doesNotMatch(source, /<small v-for="s in/, `${file}: a source shown as plain text`);
    assert.match(source, /<CompanyRegisterSources /);
  }
  const tags = (source, name) => source.match(new RegExp(`<${name}\\b(?:[^>"']|"[^"]*"|'[^']*')*>`, "g")) || [];
  for (const file of ["CompanyRegister.vue", "CompanyBrief.vue", "CompanyMaintenanceBrief.vue"]) {
    const found = tags(read(`src/components/company/${file}`), "CompanyRegisterQuestion");
    assert.ok(found.length && found.every((tag) => /@open-cited=/.test(tag)), `${file}: the question's sources open`);
  }
  assert.ok(tags(dashboard, "CompanyRegister").some((tag) => /@open-cited="openCited"/.test(tag)), "the register's sources reach the dashboard");
  for (const locale of LOCALES) assert.match(companyScreenMessages[locale].companyScreen?.sourceOpenTip || companyScreenMessages[locale].sourceOpenTip, /\{team\}/, locale);
});

// Review 14: a supplier's contacts an agent wrote are cited as written by an agent and cannot settle a disagreement
// with what a person entered; the owner's own save makes them theirs again.
test("a supplier contact an agent wrote is cited as such and cannot settle a disagreement with a person's record", () =>
  runFixture("test/fixtures/company/register-agent-suppliers.js", /Agent-written suppliers passed/));

// Review 32: a disagreement belongs to the records that disagree, not to the name they share. An agent renaming or
// re-saving a record does not settle it and is cited as an agent's; a person's rename keeps the question where it was
// asked; it ends when the records agree or are gone; the owner's card says which disputed fact an agent's save touches.
test("a disagreement stays with its records through a rename or a save, and an agent's write never settles it", () =>
  runFixture("test/fixtures/company/register-identity.js", /Register identity passed/));

// Review 32: a disagreement is flagged, and the brief counts what waits, in colours the owner can read in every
// theme. Seven light themes kept the dark default amber (2.1:1 on latte), and nord drew it at 4.2:1 on its panels;
// the brief drew its figures in the accent itself, 4.3:1 on the default panel, and in green at 2.7:1 on warm's. Text needs 4.5:1 on the canvas, the
// panel and the card of every theme, as the browser would compute it.
test("the register's flag and the brief's figures read at 4.5:1 or more on every theme's canvas, panel and card", () => {
  const css = (path) => fs.readFileSync(path, "utf8");
  const vars = (block) => Object.fromEntries([...block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  const root = vars(/:root\s*\{([\s\S]*?)\n\}/.exec(css("src/assets/tokens.css"))[1]);
  const themes = Object.fromEntries([...css("src/assets/themes.css").matchAll(/\[data-theme="([\w-]+)"\]\s*\{([\s\S]*?)\n\s*\}/g)].map((m) => [m[1], vars(m[2])]));
  themes.default = {};
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const resolve = (theme, value, depth = 0) => {
    const ref = /^var\((--[\w-]+)\)$/.exec(value);
    if (ref && depth < 8) return resolve(theme, theme[ref[1]] ?? root[ref[1]], depth + 1);
    return /^#[0-9a-f]{6}$/i.test(value || "") ? hex(value) : null;
  };
  const token = (theme, name) => resolve(theme, theme[name] ?? root[name]);
  const lum = (rgb) => { const [r, g, b] = rgb.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  // color-mix(in srgb, tone 60%, fg): the brief's figure colour (company-brief.css).
  const figure = (tone, fg) => tone.map((v, i) => Math.round(v * 0.6 + fg[i] * 0.4));
  const low = [];
  for (const [name, theme] of Object.entries(themes)) {
    const fg = token(theme, "--bz-fg"), grounds = ["--bz-canvas", "--bz-panel", "--bz-card"].map((g) => [g, token(theme, g)]).filter(([, rgb]) => rgb);
    assert.ok(fg && grounds.length, `${name}: its text and grounds are named`);
    const read = { warning: token(theme, "--bz-warning") };
    for (const tone of ["--bz-accent", "--bz-warning", "--bz-success", "--bz-fg-low"]) { const rgb = token(theme, tone); if (rgb) read[`figure ${tone}`] = figure(rgb, fg); }
    for (const [what, rgb] of Object.entries(read)) for (const [ground, bg] of grounds) {
      const r = ratio(rgb, bg);
      if (r < 4.5) low.push(`${name} ${what} on ${ground}: ${r.toFixed(2)}`);
    }
  }
  assert.deepEqual(low, []);
  // Where these colours are drawn: the flag and the disputed count in the warning, the brief's figures in the mix.
  const register = css("src/components/company/CompanyRegister.vue"), brief = css("src/components/company/company-brief.css");
  assert.match(register, /\.register-fact__flag \{[^}]*color: var\(--bz-warning\)/);
  assert.match(register, /\.register-figures \.is-warn b \{ color: var\(--bz-warning\); \}/);
  assert.match(brief, /--brief-figure: color-mix\(in srgb, var\(--brief-tone, var\(--bz-fg\)\) 60%, var\(--bz-fg\)\)/);
  assert.match(brief, /\.brief-line__head b \{[^}]*color: var\(--brief-figure, var\(--bz-fg\)\)/);
  assert.match(brief, /\.brief-rail__item b \{[^}]*color: var\(--brief-figure\)/);
  assert.match(brief, /\.brief-figure dd b \{[^}]*color: var\(--brief-figure\); \}/);
  assert.doesNotMatch(brief, /\.brief-figure\.is-\w+ dd b \{ color: var\(--bz-/, "no summary figure in a raw status colour");
});

// Review 34, MEDIUM 2. An agent's contract profile that bills as another SIREN moved a team out of its register, or
// into another business's, without the owner.
test("a contract profile that bills as another SIREN says what it does to the register, and is always asked", () =>
  runFixture("test/fixtures/company/register-siren-change.js", /Register SIREN change passed/));

// Review 37, item 8. The number typed on a contract profile decides which register a team reads. A VAT number is
// one of the three writings of a business's SIREN, and the one an invoice shows: read as no SIREN, it took the team
// out of the register it shares. Its key is checked, because a mistyped digit would join another business's records.
test("a registration number names its SIREN as a SIREN, a SIRET or a French VAT number whose key holds", async () => {
  const { sirenOf, vatSiren, writtenAsVat } = await import("../src/shared/registration.js");
  // The three writings of one business, as people type them.
  for (const same of ["552100554", "552 100 554", "55210055400013", "552 100 554 00013", "FR96552100554", "fr96552100554", "FR 96 552 100 554", "FR96 552.100.554", "FR96-552-100-554", "FR\u00a096\u202f552100554"])
    assert.equal(sirenOf(same), "552100554", same);
  // Published numbers: a two-digit key, a key with a letter first, a key with a letter second.
  assert.deepEqual(["FR40303265045", "FR23334175221", "FRK7399859412", "FR4Z123456782"].map(sirenOf), ["303265045", "334175221", "399859412", "123456782"]);
  // A key that does not match names no business, whichever of the two was mistyped; I and O are never key characters.
  for (const wrong of ["FR40552100554", "FR84323140391", "FR97552100554", "FR96552100555", "FRK7399859413", "FR4Z123456783", "FRIO334175221", "FR4O123456784", "FR4I123456784", "FRK0399859412"])
    assert.deepEqual([sirenOf(wrong), vatSiren(wrong), writtenAsVat(wrong)], [null, null, true], wrong);
  // Every two-digit key but the one that matches is refused, for any SIREN: a single mistyped key digit is always caught.
  for (const siren of ["552100554", "732829320", "404833048", "000000001", "999999999"]) {
    const holds = Array.from({ length: 100 }, (_, k) => String(k).padStart(2, "0")).filter((key) => sirenOf(`FR${key}${siren}`) === siren);
    assert.deepEqual(holds, [String((12 + 3 * (Number(siren) % 97)) % 97).padStart(2, "0")], siren);
  }
  // What is no such number names none, as before: a VAT number without its country, another country's, too few digits.
  for (const none of ["", null, undefined, "40303265045", "FR9655210055", "FR965521005541", "12345678", "1234567890", "Sud Services SAS"]) assert.equal(sirenOf(none), null, String(none));
  // Words around a SIREN or a SIRET are still read through, as before.
  assert.equal(sirenOf("SIREN 552 100 554"), "552100554");
  assert.equal(sirenOf("RCS Fort-de-France 552100554"), "552100554");
});

// Review 37, item 7. An agent's save of a contract profile says on its card what it does to the registers, and is
// always asked. The owner's own save said nothing: a new SIREN closed the questions asked across a register without
// a word. The billing form now reads the same consequence from the main process before it saves, says it in the
// card's sentences, and asks only when the change reaches another team or an open question.
test("the owner's own save of a contract profile says what it does to the registers in the card's words, and reading it writes nothing", async () => {
  const { registerChangeLines, registerChangeAsks } = registerPresentation;
  // Node may define both as globals without storage behind them: they are replaced, not filled in.
  Object.defineProperty(globalThis, "localStorage", { value: { getItem: () => "en", setItem() {} }, configurable: true, writable: true });
  Object.defineProperty(globalThis, "navigator", { value: { language: "en" }, configurable: true, writable: true });
  const { i18n } = await import("../src/i18n/index.js");
  const SUD = "552100554", NORD = "732829320", nothing = { from: SUD, to: NORD, joins: [], leaves: [], closes: 0 };

  // What is asked: a change that reaches another team or an open question. A SIREN nobody else bills as is saved at once.
  assert.equal(registerChangeAsks(null), false, "the same business: nothing to say");
  assert.equal(registerChangeAsks(nothing), false, "a SIREN no other team bills as reaches nobody");
  for (const reached of [{ joins: ["Atelier Nord"] }, { leaves: ["Maintenance Sud"] }, { closes: 1 }])
    assert.equal(registerChangeAsks({ ...nothing, ...reached }), true, JSON.stringify(reached));

  for (const locale of LOCALES) {
    i18n.state.locale = locale;
    const words = { t: i18n.t, tc: i18n.tc, locale };
    const catalog = companyScreenMessages[locale].companyScreen;
    const said = (change) => registerChangeLines(change, words);
    assert.deepEqual(said(null), [], locale);
    // Joining one register and leaving another: each is said with its teams, and the questions that close with their number.
    const both = said({ from: SUD, to: NORD, joins: ["Atelier Nord", "Agence Est"], leaves: ["Maintenance Sud"], closes: 2 });
    assert.equal(both.length, 2, locale);
    assert.ok(both[0].includes("Atelier Nord") && both[0].includes("Agence Est"), `${locale}: ${both[0]}`);
    assert.ok(both[1].includes("Maintenance Sud") && both[1].includes("2"), `${locale}: ${both[1]}`);
    // One question is said as one: the plural form is the catalog's own.
    const [single] = said({ ...nothing, leaves: ["Maintenance Sud"], closes: 1 }), [, plural] = both;
    assert.equal(single, catalog.approvalRegisterCloses.split("|")[0].trim().replace("{count}", "1").replace("{teams}", "Maintenance Sud"), locale);
    assert.equal(plural, catalog.approvalRegisterCloses.split("|").at(-1).trim().replace("{count}", "2").replace("{teams}", "Maintenance Sud"), locale);
    // Leaving with no open question, and a change that reaches nobody, each have their own sentence.
    assert.deepEqual(said({ ...nothing, leaves: ["Maintenance Sud"] }), [catalog.approvalRegisterLeaves.replace("{teams}", "Maintenance Sud")], locale);
    assert.deepEqual(said({ ...nothing, to: null }), [catalog.approvalRegisterSiren.replace("{from}", SUD).replace("{to}", catalog.approvalRegisterNone)], locale);
    for (const line of [...both, single]) assert.doesNotMatch(line, /[{}|]/, `${locale}: ${line}`);
    // What the form says above them, and what its second step is called.
    for (const key of ["profileRegisterAsk", "profileRegisterConfirm", "profileRegisterUnread"]) assert.ok(catalog[key] && (locale === "en" || catalog[key] !== companyScreenMessages.en.companyScreen[key]), `${locale}: ${key}`);
  }

  const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  // The card and the form say it through the one function.
  for (const file of ["ApprovalCard.vue", "CompanyBilling.vue"]) assert.match(read(`src/components/company/${file}`), /registerChangeLines\(/, file);
  // The main process reads it as the card's consequence is read: the profile the save writes, resolved by the save's
  // own rule. A reading tells no window that anything changed.
  const ipc = read("src/main/ipc/db.js");
  assert.match(ipc, /registerChange: \(id, o\) => registerOf\(id, \{ type: "billing\.saveContractProfile", input: /);
  const quiet = ipc.match(/if \(!\[([^\]]+)\]\.includes\(method\)\) \{ broadcast\("db:team:changed"/);
  assert.ok(quiet && quiet[1].includes('"registerChange"'), "reading what a save would do broadcasts nothing");
  // The form reads before it saves, and its save waits for the second step.
  const form = read("src/components/company/CompanyBilling.vue");
  const save = form.slice(form.indexOf("async function save()"), form.indexOf("async function action("));
  assert.ok(save.indexOf("await registerChange(company, form.value)") > 0 && save.indexOf("await registerChange(company, form.value)") < save.indexOf("api.saveContractProfile(company, form.value)"));
});

