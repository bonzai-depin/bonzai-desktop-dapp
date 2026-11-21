import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { guardBridge, bridgeGuardScript } from "../src/shared/bridgeGuard.js";
import { opensInStudio, findWorkflowTeam } from "../src/services/company/workflowTeams.js";

// Stand-in for the context bridge: it refuses a Proxy at any depth, as Electron does.
const refusesProxies = (value) => structuredClone(value);
const reactive = (value) => new Proxy(value, {});

test("a view can pass its own state to the main process without a clone failure", () => {
  const calls = [];
  const api = guardBridge({ db: { companyIntake: { review: (...args) => { calls.push(args.map(refusesProxies)); return "saved"; } } } });
  const draft = reactive({ title: "Visite", equipment: reactive([reactive({ code: "CL-070-001" })]) });
  assert.throws(() => refusesProxies({ data: draft }), /could not be cloned/, "the unguarded bridge fails on this input");
  assert.equal(api.db.companyIntake.review("team", { actionId: "a", data: draft }), "saved");
  assert.deepEqual(calls[0], ["team", { actionId: "a", data: { title: "Visite", equipment: [{ code: "CL-070-001" }] } }]);
});

test("the guard copies only plain data: files, bytes, dates and callbacks arrive unchanged", () => {
  const seen = [];
  const api = guardBridge({ send: (...args) => { seen.push(...args); }, version: "4", nested: { list: [1, 2] } });
  const bytes = new Uint8Array([1, 2]), when = new Date(0), callback = () => {};
  api.send(bytes, when, callback, null, "text", 3);
  assert.equal(seen[0], bytes);
  assert.equal(seen[1], when);
  assert.equal(seen[2], callback);
  assert.deepEqual(seen.slice(3), [null, "text", 3]);
  assert.equal(api.version, "4");
  assert.deepEqual(api.nested.list, [1, 2]);
  const loop = { name: "a" }; loop.self = loop;
  api.send(loop);
  assert.equal(seen[6].self, seen[6], "a self-reference does not hang the copy");
});

test("every window receives the guarded bridge under its public name", () => {
  const preload = fs.readFileSync("src/preload.js", "utf8");
  assert.doesNotMatch(preload, /exposeInMainWorld\(\s*["']electronAPI["']/, "the unguarded bridge is never published as electronAPI");
  assert.match(preload, /webFrame\.executeJavaScript\(bridgeGuardScript\("__bonzaiBridge", "electronAPI"\)\)/);
  const window = { __bonzaiBridge: Object.freeze({ db: Object.freeze({ save: (value) => refusesProxies(value) }) }) };
  // The page's own objects are the ones a view passes, so the call is made inside the page context.
  const context = vm.createContext({ window, console });
  vm.runInContext(bridgeGuardScript("__bonzaiBridge", "electronAPI"), context);
  const saved = vm.runInContext("window.electronAPI.db.save(new Proxy({ a: new Proxy([1], {}) }, {}))", context);
  assert.equal(JSON.stringify(saved), '{"a":[1]}');
  assert.throws(() => vm.runInContext("'use strict'; window.electronAPI = {}", context), /read only|Cannot assign/, "a page cannot replace the bridge");
});

test("a new operational team opens on its own workspace, not on a workflow studio it does not have", () => {
  const maintenance = { id: "m", workspace: { profile: "hvac" } };
  const podcast = { id: "p", workspace: { executionWorkflowId: "podcast-studio" } };
  assert.equal(opensInStudio(maintenance, null), false, "no workflow and no brief is not a match");
  assert.equal(opensInStudio(maintenance, { skillId: undefined }), false);
  assert.equal(opensInStudio(podcast, null), false);
  assert.equal(opensInStudio(podcast, { skillId: "podcast-studio" }), true);
  assert.equal(findWorkflowTeam([maintenance, podcast], {}), undefined, "a handoff without a workflow selects no team");
  assert.equal(findWorkflowTeam([maintenance, podcast], { skillId: "podcast-studio" }), podcast);
});

test("a team is never created as a sample; one already stored as a sample says so and offers the way out", () => {
  const wizard = fs.readFileSync("src/components/company/CompanyIntakeWizard.vue", "utf8");
  assert.doesNotMatch(wizard, /demoMode|sample work/i, "the wizard offers no sample team");
  const service = fs.readFileSync("src/services/company.service.js", "utf8");
  assert.doesNotMatch(service, /demoMode: cleanOverrides|demoData/, "creation cannot ask for sample data");
  assert.doesNotMatch(fs.readFileSync("src/preload.js", "utf8"), /'demo',/, "no demonstration can be started");
  const dashboard = fs.readFileSync("src/components/company/CompanyDashboard.vue", "utf8");
  assert.match(dashboard, /v-if="charter\.demoMode"[^>]*company-sample-notice/, "a sample team says so and offers the way out");
});
