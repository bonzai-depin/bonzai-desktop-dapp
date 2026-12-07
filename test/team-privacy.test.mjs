import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createChatRoute } from "../src/main/chatRoute.js";
import { keepsRecords, mayUseProviders } from "../src/shared/teamPrivacy.js";
import { MEDIA_WORKFLOW_IDS } from "../src/skills/mediaProduction.js";

// The owner's sentences about customers, suppliers and guests are the team's records. A team that
// keeps them runs on this device whatever the app's network mode; the providers the owner selected
// are used only once they turn on that team's switch, and a result made there says so.
const SALES = { templateId: "sales_team", charter: { name: "Podcast studio", workspace: { profile: "revenue" } } };
const SWITCHED = { ...SALES, charter: { ...SALES.charter, privacy: { providers: true } } };
const MEDIA = { templateId: MEDIA_WORKFLOW_IDS[0], charter: { name: "Customer records" } };
const route = (teams, active = true) => createChatRoute({ active: () => active, teamOf: (id) => teams[id] ?? null });

test("a records team in consumer mode sends nothing; with its switch on it does and the result says where", () => {
  const sent = [];
  const chat = (r, input) => { const where = r(input); if (where.remote) { sent.push(input.message); return where.answer("{}"); } return "local"; };
  const r = route({ sales: SALES, switched: SWITCHED });
  assert.equal(chat(r, { team: "sales", sends: "sentence", message: "Dupont a signé le devis" }), "local");
  assert.deepEqual(sent, []);
  assert.deepEqual(chat(r, { team: "switched", sends: "sentence", message: "Dupont a signé le devis" }), { text: "{}", where: { provider: "OpenRouter", pipeline: "chat", sent: "sentence" } });
  assert.deepEqual(sent, ["Dupont a signé le devis"]);
});

test("a media team follows the app's network mode; an unknown team and a local-only call stay on this device", () => {
  assert.equal(route({ media: MEDIA })({ team: "media" }).remote, true);
  assert.equal(route({ media: MEDIA }, false)({ team: "media" }).remote, false);
  assert.equal(route({})({ team: "gone" }).remote, false);
  assert.equal(createChatRoute({ active: () => true, teamOf: () => { throw new Error("db closed"); } })({ team: "x" }).remote, false);
  assert.equal(route({ media: MEDIA })({ team: "media", localOnly: true }).remote, false);
  assert.equal(route({ switched: SWITCHED })({ team: "switched", localOnly: true }).remote, false);
  // A call that names no team keeps the app-wide rule, unchanged.
  assert.equal(route({})("plain prompt").remote, true);
  assert.equal(route({}, false)({ message: "x" }).remote, false);
});

test("whether a team keeps records is read from its profile, never from words in its name", () => {
  assert.equal(keepsRecords(SALES), true);
  assert.equal(keepsRecords(MEDIA), false);
  for (const templateId of ["hvac_residential", "purchasing_team", "government_grants", "public_markets", "bookkeeping_firm", "paperasse_accounting", "stay_short_rental", "marketing_agency", undefined])
    assert.equal(keepsRecords({ templateId, charter: { name: "Podcast media studio" } }), true, templateId);
  assert.equal(keepsRecords({ charter: { template: { id: MEDIA_WORKFLOW_IDS[1] } } }), false);
  assert.equal(mayUseProviders(null), false);
  assert.equal(mayUseProviders(SALES), false);
  assert.equal(mayUseProviders(SWITCHED), true);
  // The switch is the owner's yes: anything but true leaves it off.
  assert.equal(mayUseProviders({ ...SALES, charter: { privacy: { providers: "yes" } } }), false);
});

test("the remote check lives in one place, in main: no team view asks the network mode itself", () => {
  const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
  assert.doesNotMatch(main, /openRouter\.active\(\) && !input\?\.localOnly/);
  for (const line of main.split("\n").filter((l) => /\bremoteChat\((?:_event|event)/.test(l) && !/^\s*async function/.test(l)))
    assert.match(line, /route\.remote|chatRoute\(input\)\.remote/, line);
  for (const file of ["components/company/CompanyBrief.vue", "components/company/CompanyMaintenanceBrief.vue", "components/company/CompanySales.vue", "services/company/writtenBrief.js", "services/company/sentenceReader.js"]) {
    const source = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /openRouter\?\.status/, file);
    // Every model call of a team view names its team, so the main process can hold it to the team's rule.
    for (const call of source.match(/_completeJSON\([^;]*?\}\)/g) || []) assert.match(call, /team:/, `${file}: ${call}`);
  }
});

test("the evaluation script refuses a source that is not on this device", () => {
  for (const args of [["--server", "https://openrouter.ai/api"], ["--app", "http://192.168.1.20:9333"]]) {
    const run = spawnSync(process.execPath, ["scripts/evaluate-sentence-reading.mjs", ...args], { cwd: new URL("..", import.meta.url), encoding: "utf8", timeout: 20000 });
    assert.equal(run.status, 2, run.stderr);
    assert.match(run.stderr, /not on this device/);
  }
  const script = readFileSync(new URL("../scripts/evaluate-sentence-reading.mjs", import.meta.url), "utf8");
  assert.match(script, /localOnly: true/);
});
