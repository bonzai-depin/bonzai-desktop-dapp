import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { runFixture } from "./helpers/company-fixture.mjs";
import { companyScreenMessages } from "../src/i18n/screen-company.js";

// Standard 8 of docs/TEAM_OUTCOMES.md, "Agents elsewhere": company context is never sent to an outside assistant.
// A connector for agents on this device is off by default, honours each team's privacy rule, and lists what it served.
test("an agent on this device reads only what each team's privacy rule allows, with the owner's token, and every call is listed", () =>
  runFixture("test/fixtures/company/agent-connector.js", /Agent connector passed/));

const read = (path) => fs.readFileSync(path, "utf8");
const code = (path) => read(path).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");

test("the connector listens on this device only and opens no connection of its own", () => {
  const server = code("src/main/agentConnectorServer.js"), repo = code("src/main/db/repos/agentConnector.js");
  assert.match(server, /export const HOST = "127\.0\.0\.1";/);
  assert.match(server, /next\.listen\(wanted, HOST,/, "bound to the loopback address, never to every interface");
  for (const source of [server, repo]) assert.doesNotMatch(source, /\bfetch\(|https?\.request\(|https?\.get\(|net\.connect|tls\.connect|WebSocket\(/, "it answers; it never calls out");
  assert.match(server, /sessionIdGenerator: undefined/, "no session kept between calls");
  const written = [...repo.matchAll(/\b(?:INSERT INTO|DELETE FROM)\s+(\w+)|(?<!DO )\bUPDATE\s+(\w+)/g)].map((m) => m[1] || m[2]);
  assert.deepEqual([...new Set(written)].sort(), ["agent_connector", "agent_connector_served"], "it writes only its own switch and its own list");
});

test("its tools only read, and say so to the agent", async () => {
  const source = read("src/main/agentConnectorServer.js");
  assert.match(source, /const READ_ONLY = \{ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false \};/);
  assert.equal(source.match(/annotations: READ_ONLY/g).length, 3);
  assert.match(read("src/main/db/repos/agentConnector.js"), /export const TOOLS = \["list_teams", "search_register", "list_open_tasks"\];/);
});

test("the switch is the owner's, off on a new device, and the token is kept only as a hash", () => {
  const migration = read("src/main/db/migrations/0050_agent_connector.sql").replace(/--[^\n]*/g, "");
  assert.match(migration, /enabled INTEGER NOT NULL DEFAULT 0/);
  assert.match(migration, /token_hash TEXT/);
  assert.doesNotMatch(migration, /\btoken TEXT/);
  const statements = migration.split(";").map((x) => x.trim()).filter(Boolean).map((x) => x.split("(")[0].trim().replace(/\s+/g, " "));
  assert.deepEqual(statements, ["CREATE TABLE agent_connector", "CREATE TABLE agent_connector_served", "CREATE INDEX agent_connector_served_at ON agent_connector_served"], "additive only");
  const ipc = read("src/main/ipc/db.js");
  assert.match(ipc, /ipcMain\.handle\("db:agentConnector:setEnabled", async \(_e, enabled\) => \{ const \{ token \} = agentConnector\.setEnabled\(enabled === true\)/, "only an explicit true switches it on");
  assert.match(read("src/preload.js"), /setEnabled: \(enabled\) => ipcRenderer\.invoke\("db:agentConnector:setEnabled", enabled === true\)/);
  const view = read("src/components/company/CompanyAgentConnector.vue");
  assert.match(view, /const toggle = \(\) => act\(\(\) => api\.setEnabled\(!status\.value\.enabled\)\);/, "the owner's click on the switch");
  assert.doesNotMatch(view, /setEnabled\(true\)/, "nothing in the view switches it on by itself");
  assert.match(read("src/components/company/CompanyConnectors.vue"), /<CompanyAgentConnector :key="charter\.id" :charter="charter" \/>/, "each team's Connectors shows it");
});

test("the connector reads in every language", () => {
  const keys = Object.keys(companyScreenMessages.en.companyScreen).filter((k) => k.startsWith("ac") && /^ac[A-Z]/.test(k));
  assert.equal(keys.length, 24);
  for (const locale of ["zh", "ko", "ja", "es", "fr", "ru"]) for (const key of keys) {
    const en = companyScreenMessages.en.companyScreen[key], said = companyScreenMessages[locale].companyScreen[key];
    assert.ok(said, `${locale}.${key}`);
    assert.deepEqual([...said.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), [...en.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), `${locale}.${key} keeps its values`);
    if (!(locale === "es" && key === "acToken")) assert.notEqual(said, en, `${locale}.${key}`);
  }
});
