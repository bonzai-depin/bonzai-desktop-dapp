import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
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
  }
});

// Company code that forgets its team must stay on this device: main refuses a provider, a peer and a linked
// device's memory to a company request that names no team, and every call in company code names its team.
const SOURCES = (dir) => readdirSync(new URL(`../src/${dir}`, import.meta.url), { recursive: true }).filter((f) => /\.(js|vue)$/.test(f)).map((f) => `${dir}/${f}`);
/** Every call of `name(` in the source, with its whole argument list. */
function callsOf(source, name) {
  const out = [];
  for (let at = source.indexOf(name + "("); at >= 0; at = source.indexOf(name + "(", at + 1)) {
    if (/[\w$]/.test(source[at - 1] ?? "") && source[at - 1] !== ".") continue;
    if (/function\s+$|async\s+function\s+$/.test(source.slice(Math.max(0, at - 16), at))) continue;
    let depth = 0, end = at + name.length;
    for (; end < source.length; end++) { if (source[end] === "(") depth++; else if (source[end] === ")" && --depth === 0) break; }
    out.push(source.slice(at, end + 1));
  }
  return out;
}
test("every call that can leave the device, in company code, names its team", () => {
  // The local pool (`poolChat`) runs on this device only, whatever the team: it is not one of them.
  const NAMES = ["_completeJSON", "electronAPI.chat", "deps.chat", "zhcChatStream", "inferenceRequest", "routeFlaskRequest", "executeSkill", "ensureModel", "extractLocalText", "extractIntakeFile"];
  let seen = 0;
  for (const file of [...SOURCES("services/company"), ...SOURCES("components/company")]) {
    const source = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
    for (const name of NAMES) for (const call of callsOf(source, name)) {
      seen++;
      // A call made inside the shared completion helper carries the route it stamped; a reader passes on its caller's options.
      assert.match(call, /\bteam\b|teamRoute|\.\.\.options\b/, `${file}: ${call.slice(0, 160)}`);
    }
  }
  assert.ok(seen >= 20, `${seen} calls read`);
});

test("main holds a company request that names no team on this device, and lets a team that may leave go", () => {
  const r = route({ sales: SALES, switched: SWITCHED, media: MEDIA });
  assert.deepEqual(r({ origin: "company", message: "Plan of the CEO with the maintenance records" }), { remote: false, held: true });
  assert.deepEqual(r({ origin: "company", team: "sales", message: "x" }), { remote: false, held: true });
  assert.equal(r({ origin: "company", team: "media", message: "x" }).remote, true);
  assert.equal(r({ origin: "company", team: "switched", message: "x" }).held, false);
  assert.equal(r({ message: "the owner's own chat" }).remote, true, "a request that is not company code keeps the app-wide rule");
  // Held is held whatever the network mode: it decides about peers and linked devices too.
  assert.equal(route({}, false)({ origin: "company" }).held, true);
  const creation = createCreationRoute((id) => ({ sales: SALES, media: MEDIA })[id] ?? null);
  assert.equal(creation({ pipeline: "ocr", params: {}, origin: "company" }).held, true, "maintenance OCR without its team stays here");
  assert.equal(creation({ pipeline: "ocr", params: {}, team: "sales", origin: "company" }).held, true);
  assert.equal(creation({ pipeline: "music", params: {}, team: "media", origin: "company" }).held, false);
  assert.equal(creation({ pipeline: "music", params: {} }).held, false);
});

// A screen opened with a company task works for that task's team: every request it makes carries the
// team and says it is company code, and main holds a request that names a task but no team here.
test("a request that names a company task is company code: without its team it stays on this device", async () => {
  const { taskCall } = await import("../src/services/heldRun.js");
  assert.deepEqual(taskCall({ companyId: "sales", issueId: "i-1", skillId: "mass-chat-v1.0.0" }), { team: "sales", origin: "company", taskId: "i-1" });
  assert.deepEqual(taskCall(null), {}, "a screen without a task keeps the app-wide rule");
  const r = route({ sales: SALES, media: MEDIA });
  assert.deepEqual(r({ taskId: "i-1", message: "x" }), { remote: false, held: true }, "a task id alone is company code");
  assert.equal(r({ taskId: "i-1", team: "media", message: "x" }).remote, true, "with its team, the team's rule decides");
  assert.equal(r({ ...taskCall({ companyId: "sales", issueId: "i-1" }), message: "x" }).held, true);
  const creation = createCreationRoute((id) => ({ media: MEDIA })[id] ?? null);
  assert.equal(creation({ pipeline: "music", params: {}, taskId: "i-1" }).held, true);
});

/** Every call a skill screen makes on the bridge that can run a model, with its whole argument list. */
function bridgeCalls(source) {
  const out = [];
  for (const m of source.matchAll(/\.(chat|zhcChatStream|ensureModel|loadModel|inferenceRequest|chatWithVision|chatStream)\s*(?:\?\.)?\(/g)) {
    let depth = 0, end = m.index + m[0].length - 1;
    for (; end < source.length; end++) { if (source[end] === "(") depth++; else if (source[end] === ")" && --depth === 0) break; }
    out.push(source.slice(m.index, end + 1));
  }
  return out;
}

test("every skill screen's model request names its company task, and the screen is handed the task", () => {
  const smartAgent = readFileSync(new URL("../src/components/SmartAgent.vue", import.meta.url), "utf8");
  const workflowTask = readFileSync(new URL("../src/components/company/CompanyWorkflowTask.vue", import.meta.url), "utf8");
  let seen = 0;
  for (const file of SOURCES("components/skills").filter((f) => f.endsWith(".vue"))) {
    const source = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
    const calls = bridgeCalls(source);
    if (!calls.length) continue;
    for (const call of calls) { seen++; assert.match(call, /taskCall\(props\.companyTask\)/, `${file}: ${call.slice(0, 160)}`); }
    assert.match(source, /companyTask: \{ type: Object, default: null \}/, `${file} takes the task`);
    // Every place that opens the screen hands it the task it works on.
    const name = file.split("/").pop().replace(/\.vue$/, "");
    const tags = [...`${smartAgent}\n${workflowTask}`.matchAll(new RegExp(`<${name}\\b[^>]*>`, "g"))].map((t) => t[0]);
    assert.ok(tags.length, `${name} is opened somewhere`);
    for (const tag of tags) assert.match(tag, /:company-task="/, `${name}: ${tag.slice(0, 120)}`);
  }
  assert.ok(seen >= 7, `${seen} calls read`);
});

test("a held team's task screen holds every shared helper's request while it is open", async () => {
  const { createWorkflowResultCapture } = await import("../src/services/company/workflowResults.js");
  const task = { companyId: "sales", issueId: "i-1", skillId: "mass-chat-v1.0.0" };
  assert.equal(createWorkflowResultCapture({ taskContext: { ...task, held: true }, save: async () => ({}) }).context.held, true);
  assert.equal(createWorkflowResultCapture({ taskContext: task, save: async () => ({}) }).context.held, false);
  const studio = readFileSync(new URL("../src/components/company/CompanyWorkflowStudio.vue", import.meta.url), "utf8");
  assert.match(studio, /held: !mayUseProviders\(\{ templateId: props\.charter\.template\?\.id, charter: props\.charter \}\)/);
  const smartAgent = readFileSync(new URL("../src/components/SmartAgent.vue", import.meta.url), "utf8");
  assert.match(smartAgent, /const endHeldRun = companyTaskContext\?\.held \? beginHeldRun\(\) : null;\s*onBeforeUnmount\(\(\) => endHeldRun\?\.\(\)\);/);
  // A model a held task loads never runs on a linked device's memory: main reads the route, not the renderer's options.
  const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
  assert.match(main, /ipcMain\.handle\("model-load", \(event, model, route\) => loadModel\(event, model, chatRoute\(route && typeof route === "object" \? route : \{\}\)\.held \? \{ pool: false \} : \{\}\)\);/);
});

test("the bridge forwards a team's request with its team and where it comes from", async () => {
  const { build } = await import("esbuild");
  const vm = await import("node:vm");
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const out = await build({ entryPoints: [new URL("../src/preload.js", import.meta.url).pathname], bundle: true, write: false, platform: "node", format: "cjs", external: ["electron"], logLevel: "silent" });
  const invoked = [], exposed = {};
  const ipcRenderer = { invoke: (...args) => { invoked.push(args); return Promise.resolve(null); }, on() {}, once() {}, removeListener() {}, removeAllListeners() {}, send() {}, sendSync: () => null };
  const electron = { contextBridge: { exposeInMainWorld: (name, api) => { exposed[name] = api; } }, ipcRenderer, webFrame: { executeJavaScript: async () => {}, setZoomFactor() {}, getZoomFactor: () => 1 } };
  const module = { exports: {} };
  vm.runInNewContext(out.outputFiles[0].text, { require: (id) => (id === "electron" ? electron : require(id)), module, exports: module.exports, process, console, setTimeout, clearTimeout, URL, TextEncoder, TextDecoder, Buffer, window: { addEventListener() {} }, document: { addEventListener() {} } });
  const api = exposed.__bonzaiBridge;
  await api.zhcChatStream({ streamId: "s", prompt: "records", team: "hvac", sends: "sentence", origin: "company", cancelId: "c" });
  await api.inferenceRequest("ocr", { image_base64: "A" }, { team: "hvac", origin: "company" });
  await api.inferenceRequest("ocr", { image_base64: "A" }, { origin: "company" });
  await api.chat("records", { team: "hvac", origin: "company" });
  await api.zhcChatStream({ streamId: "t", prompt: "records", team: "hvac", origin: "company", taskId: "i-1" });
  await api.loadModel({ filename: "m.gguf" }, { team: "hvac", origin: "company", taskId: "i-1", pool: true });
  await api.inferenceRequest("ocr", { image_base64: "A" }, { origin: "company", taskId: "i-1" });
  // The calls come from the bundle's own realm: compare them as plain data.
  const sent = JSON.parse(JSON.stringify(invoked));
  assert.equal(sent[4][1].taskId, "i-1");
  assert.deepEqual(sent[5], ["model-load", { filename: "m.gguf" }, { team: "hvac", origin: "company", taskId: "i-1" }], "only the route reaches main, never a loader option");
  assert.equal(sent[6][1].taskId, "i-1");
  assert.deepEqual(sent[0], ["zhc-chat-stream", { streamId: "s", message: "records", isolated: true, team: "hvac", sends: "sentence", origin: "company", cancelId: "c" }]);
  assert.deepEqual(sent[1], ["inference-request", { pipeline: "ocr", params: { image_base64: "A" }, team: "hvac", origin: "company", taskId: null }]);
  assert.equal(sent[2][1].origin, "company");
  assert.deepEqual([invoked[3][0], invoked[3][1].team, invoked[3][1].origin], ["model-chat", "hvac", "company"]);
});

test("the shared completion helper says every call is company code and names the stream's team", async () => {
  const calls = [];
  globalThis.window = { electronAPI: {
    openRouter: { status: async () => ({ active: true }) },
    chat: async (_prompt, options) => { calls.push(["chat", options]); return '{"goals":[]}'; },
    zhcChatStream: async (options) => { calls.push(["zhcChatStream", options]); return '{"goals":[]}'; },
    onZhcChatToken: () => () => {},
  } };
  globalThis.localStorage ??= { getItem: () => null, setItem() {} };
  try {
    const { _completeJSON } = await import("../src/services/company/dispatcher.js");
    await _completeJSON("records", { streamContext: { companyId: "hvac-team", role: "CEO", action: "tickCEO" } });
    await _completeJSON("records", {});
    assert.deepEqual([calls[0][0], calls[0][1].team, calls[0][1].origin], ["zhcChatStream", "hvac-team", "company"]);
    assert.deepEqual([calls[1][0], calls[1][1].team, calls[1][1].origin], ["chat", undefined, "company"], "a call that names no team still says it is company code: main keeps it here");
  } finally { delete globalThis.window; }
});

test("a held team's workflow makes every shared helper's request say it is company code, and only while it runs", async () => {
  const { beginHeldRun, heldRun } = await import("../src/services/heldRun.js");
  const { routeFlaskRequest } = await import("../src/services/inferenceRouter.service.js");
  const sent = [];
  globalThis.window = { electronAPI: { inferenceRequest: async (pipeline, params, options) => { sent.push(options ?? null); return { useLocal: true }; } } };
  try {
    await routeFlaskRequest("/image/turbo", { prompt: "Façade" });
    const end = beginHeldRun();
    assert.deepEqual(heldRun(), { origin: "company" });
    await routeFlaskRequest("/image/turbo", { prompt: "Façade" });
    end();
    await routeFlaskRequest("/image/turbo", { prompt: "Façade" });
    assert.deepEqual(sent, [null, { origin: "company" }, null]);
  } finally { delete globalThis.window; }
  // The company workflow run opens the held run for a records team and closes it, also on failure.
  const source = readFileSync(new URL("../src/services/company/workflowExecution.js", import.meta.url), "utf8");
  assert.match(source, /mayUseProviders\(\{ templateId: charter\.template\?\.id, charter \}\) \? null : beginHeldRun\(\)/);
  assert.match(source, /finally \{ held\?\.\(\); release\(\); \}/);
});

test("a held request never borrows a linked device's memory: it is refused with the version that fits", async () => {
  const { createMeshController } = await import("../src/main/meshController.js");
  const { tooLargeHere, smallerTier } = await import("../src/main/heldModel.js");
  const mesh = (pooling, linked) => createMeshController({ devices: { list: () => linked, settings: () => ({ pooling }) }, node: () => ({ isStarted: true }), systemInformation: async () => ({}), version: "test", networkMode: () => "local", startRpcServer: async () => {}, rpcServerRunning: () => false });
  const GB = 1e9;
  assert.equal(mesh("auto", [{ peerId: "p" }]).wouldPool({ filesizeBytes: 40 * GB, localBudget: 24 * GB }), true);
  assert.equal(mesh("auto", [{ peerId: "p" }]).wouldPool({ filesizeBytes: 8 * GB, localBudget: 24 * GB }), false, "a model that fits stays here");
  assert.equal(mesh("off", [{ peerId: "p" }]).wouldPool({ filesizeBytes: 40 * GB, localBudget: 24 * GB }), false);
  assert.equal(mesh("auto", []).wouldPool({ filesizeBytes: 40 * GB, localBudget: 24 * GB }), false);
  assert.deepEqual(["qwen3.5-122b-a10b-ud-q8_k_xl.gguf", "qwen3.5-27b-ud-q4_k_xl.gguf", "model-q2_k.gguf"].map(smallerTier), ["Q4", "Q2", "none"]);
  const refused = tooLargeHere("qwen3.5-122b-a10b-ud-q8_k_xl.gguf");
  assert.equal(refused.code, "model_too_large");
  assert.match(refused.message, /^Too large for this device: .*Q4 version/);
  // Main asks before the running model is stopped, never prepares a pool for a held request, and marks a pooled model.
  const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
  const load = main.slice(main.indexOf("async function loadModel(_event, currentModel, options = {})"), main.indexOf("currentLoadedModel = {\n    ...currentModel,\n    pooled"));
  assert.ok(load.indexOf("meshController.wouldPool") > 0 && load.indexOf("meshController.wouldPool") < load.indexOf("await llamaServer.stopModel()"));
  assert.match(load, /if \(options\?\.pool !== false\) try \{\s*meshPool = await meshController\.preparePool/);
  for (const fn of ["chat", "chatStream", "chatStreamStateless"]) {
    const body = main.slice(main.indexOf(`async function ${fn}(`), main.indexOf("\n}", main.indexOf(`async function ${fn}(`)));
    assert.match(body, /holding\(input, route\.held\)/, fn);
  }
});

test("a held request never runs on a linked device's compute: a server started with a peer list refuses it, and a held start names none", async () => {
  const { heldRefusal, launchedHere, WITH_LINKED_DEVICES } = await import("../src/main/heldModel.js");
  const { buildArgs } = await import("../src/services/llamaServer.manager.js");
  const { operationError } = await import("../src/i18n/operations.js");
  // A consumer pipeline session (or a peer list chosen for other work) runs this device's model with `--rpc`: the
  // model is not too large, the work is lent out. A held request is refused while it runs, and the owner is told why.
  const pipeline = heldRefusal({ filename: "qwen3.5-9b-q4_k_m.gguf", pooled: false, running: true, rpcPeers: ["127.0.0.1:50052"] });
  assert.equal(pipeline?.code, "model_with_linked_devices");
  assert.equal(pipeline.message, WITH_LINKED_DEVICES);
  assert.match(operationError(pipeline, "fr"), /^Le modèle de cet appareil travaille en ce moment avec des appareils liés/, "the owner reads it in the app's language");
  // Borrowed memory keeps its refusal, with the version that fits.
  assert.equal(heldRefusal({ filename: "qwen3.5-122b-a10b-ud-q8_k_xl.gguf", pooled: true, running: true, rpcPeers: ["127.0.0.1:50052"] }).code, "model_too_large");
  // This device alone, or nothing running yet (the start itself stays here): nothing to refuse.
  assert.equal(heldRefusal({ filename: "m.gguf", running: true, rpcPeers: [] }), null);
  assert.equal(heldRefusal({ filename: "m.gguf", running: false, rpcPeers: ["127.0.0.1:50052"] }), null);
  // A held start passes an explicit empty list: the server never falls back to a pending peer list, so no `--rpc`.
  const args = buildArgs(launchedHere({ modelPath: "/models/m.gguf", ctxSize: 4096, rpcPeers: ["127.0.0.1:50052"], tensorSplit: "1,1" }));
  assert.equal(args.includes("--rpc"), false);
  assert.equal(args.includes("--tensor-split"), false);
  assert.deepEqual(launchedHere({ modelPath: "/models/m.gguf" }).rpcPeers, []);
  // Main judges every held path by what runs now: a cached model, a loaded one, and each answer.
  const main = readFileSync(new URL("../src/main.js", import.meta.url), "utf8");
  const ensure = main.slice(main.indexOf("async function ensureModel("), main.indexOf("async function loadModel("));
  assert.match(ensure, /held && heldRefusal\(\{ \.\.\.runningHere\(\), filename: requestedFilename \}\)/);
  const load = main.slice(main.indexOf("async function loadModel(_event, currentModel, options = {})"), main.indexOf("currentLoadedModel = {\n    ...currentModel,\n    pooled"));
  assert.match(load, /options\?\.pool === false && heldRefusal\(\{ \.\.\.runningHere\(\), filename: requestedFilename \}\)/);
  assert.match(load, /llamaServer\.startModel\(options\?\.pool === false \? launchedHere\(launchSpec\) : launchSpec/);
  const here = main.slice(main.indexOf("function runningHere()"), main.indexOf("async function chat(_event, input)"));
  assert.match(here, /rpcPeers: llamaServer\.getRpcPeers\(\)/);
  assert.match(here, /running: llamaServer\.isRunning\(\)/);
  assert.match(here, /input\?\.held && heldRefusal\(runningHere\(\)\)/);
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
  assert.match(handler, /creationRoute\(\{ pipeline, params, team, origin, taskId \}\)/);
  assert.match(handler, /if \(!held && openRouter\.active\(\)\)/);
  assert.match(handler, /const networkMode = held \? "local"/);
  for (const line of handler.split("\n").filter((l) => /return \{ ok: true[^}]*(remote: true|private: true)/.test(l)))
    assert.match(line, /madeAt\(/, line);
  // The team id is never forwarded to a provider: only the pipeline and its parameters are.
  assert.doesNotMatch(handler, /params: \{[^}]*team/);
  const preload = readFileSync(new URL("../src/preload.js", import.meta.url), "utf8");
  assert.match(preload, /"inference-request", \{ pipeline, params, team:/);
});
