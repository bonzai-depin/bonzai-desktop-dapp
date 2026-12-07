import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createChatRoute, createCreationRoute } from "../src/main/chatRoute.js";
import { creationSends, keepsRecords, mayUseProviders } from "../src/shared/teamPrivacy.js";
import { executeCreation } from "../src/services/company/createCapabilities.js";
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

// A team's creations (pictures of a site, a voice message to a customer…) carry its records as much
// as its sentences do: the same rule holds them, decided in main, and a result made elsewhere says so.
test("a records team's creation in consumer mode stays here; with the switch on it may leave and the result says where", () => {
  const teams = { sales: SALES, switched: SWITCHED, media: MEDIA };
  const route = createCreationRoute((id) => teams[id] ?? null);
  assert.deepEqual(route({ pipeline: "image_turbo", params: { prompt: "Façade Dupont" }, team: "sales" }).held, true);
  assert.deepEqual(route({ pipeline: "image_turbo", params: { prompt: "Façade Dupont" }, team: "sales" }).madeAt("OpenRouter"), {});
  const switched = route({ pipeline: "image_turbo", params: { prompt: "Façade Dupont", image_base64: "AAAA" }, team: "switched" });
  assert.equal(switched.held, false);
  assert.deepEqual(switched.madeAt("OpenRouter"), { where: { provider: "OpenRouter", pipeline: "image_turbo", sent: "prompt_image" } });
  assert.deepEqual(switched.madeAt("BonzAI network", "layers").where.sent, "layers");
  assert.equal(route({ pipeline: "music", params: {}, team: "media" }).held, false);
  // A team that cannot be found is held; a request that names no team keeps the app-wide rule and says nothing.
  assert.equal(route({ pipeline: "music", params: {}, team: "gone" }).held, true);
  assert.equal(createCreationRoute(() => { throw new Error("db closed"); })({ pipeline: "music", params: {}, team: "x" }).held, true);
  assert.equal(route({ pipeline: "music", params: {} }).held, false);
  assert.deepEqual(route({ pipeline: "music", params: {} }).madeAt("OpenRouter"), {});
});

test("what a creation sends is read from what it holds", () => {
  assert.equal(creationSends({ prompt: "x" }), "prompt");
  assert.equal(creationSends({ prompt: "x", image_base64: "" }), "prompt");
  assert.equal(creationSends({ prompt: "x", image_base64: "A" }), "prompt_image");
  assert.equal(creationSends({ text: "x", reference_audio_base64: "A" }), "prompt_audio");
  assert.equal(creationSends({ prompt: "x", video_base64: "A" }), "prompt_video");
  assert.equal(creationSends({ prompt: "x", image_base64: "A", voice_base64: "B" }), "prompt_inputs");
  assert.equal(creationSends(null), "prompt");
});

test("a team's creation names its team on every call, and a result made elsewhere keeps where it was made", async () => {
  const calls = [];
  const deps = (answer) => ({ acquire: () => true, release() {},
    chat: async (_prompt, options) => { calls.push(["chat", options]); return { text: "Le devis Dupont", where: { provider: "OpenRouter", pipeline: "chat", sent: "prompt" } }; },
    request: async (endpoint, _payload, options) => { calls.push(["request", options]); return answer; },
  });
  const image = await executeCreation({ type: "produce", pipeline: "image", prompt: "Façade Dupont" }, { companyId: "sales" },
    deps({ image_base64: "AAAA", where: { provider: "OpenRouter", pipeline: "image_turbo", sent: "prompt" } }));
  assert.deepEqual(calls.pop(), ["request", { localOnly: undefined, team: "sales" }]);
  assert.deepEqual(image.meta.where, { provider: "OpenRouter", pipeline: "image_turbo", sent: "prompt" });
  const here = await executeCreation({ type: "produce", pipeline: "image", prompt: "Façade Dupont" }, { companyId: "sales" }, deps({ image_base64: "AAAA" }));
  assert.equal(here.meta.where, undefined, "a result made here says nothing about elsewhere");
  const text = await executeCreation({ type: "produce", pipeline: "text", prompt: "Relance Dupont" }, { companyId: "sales" }, deps({}));
  assert.equal(calls.pop()[1].team, "sales");
  assert.deepEqual(text.meta.where, { provider: "OpenRouter", pipeline: "chat", sent: "prompt" });
  // A worker serving a job is not a team: it keeps its own rule (local-only for an offer).
  await executeCreation({ type: "produce", pipeline: "image", prompt: "Logo" }, { companyId: "worker:agent-1", localOnly: true }, deps({ image_base64: "AAAA" }));
  assert.deepEqual(calls.pop(), ["request", { localOnly: true, team: null }]);
});

test("main holds a named team before the network mode and every result made elsewhere carries where", () => {
  const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
  const handler = main.slice(main.indexOf('ipcMain.handle("inference-request"'), main.indexOf("\n});", main.indexOf('ipcMain.handle("inference-request"')));
  assert.match(handler, /creationRoute\(\{ pipeline, params, team \}\)/);
  assert.match(handler, /if \(!held && openRouter\.active\(\)\)/);
  assert.match(handler, /const networkMode = held \? "local"/);
  for (const line of handler.split("\n").filter((l) => /return \{ ok: true[^}]*(remote: true|private: true)/.test(l)))
    assert.match(line, /madeAt\(/, line);
  // The team id is never forwarded to a provider: only the pipeline and its parameters are.
  assert.doesNotMatch(handler, /params: \{[^}]*team/);
  const preload = readFileSync(new URL("../src/preload.js", import.meta.url), "utf8");
  assert.match(preload, /"inference-request", \{ pipeline, params, team:/);
});
