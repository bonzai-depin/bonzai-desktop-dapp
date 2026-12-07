import test from "node:test";
import assert from "node:assert/strict";
import { nextTick } from "vue";

// One reader for every view that reads an owner's sentence. Its three states each have their own
// way forward, and none of them lets a reading that did not happen stand in for one that did:
// a failure is tried again (the patterns do not take over and nothing is kept), no model is a model
// to load or download, and a reading in progress can be cancelled.
globalThis.window = {};
const { useSentenceReader, DEFAULT_READER_KEY } = await import("../src/services/company/sentenceReader.js");

// Like the main process, a cancelled request ends at once: it rejects, so nothing waits on it.
function api({ answers = [], files = {} } = {}) {
  const calls = [], cancelled = [], ensured = [], stops = new Map();
  window.electronAPI = {
    chat: (prompt, opts) => {
      calls.push({ prompt, opts });
      const next = answers.shift();
      const answer = typeof next === "function" ? next(opts) : next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
      return Promise.race([answer, new Promise((_, stop) => stops.set(opts.cancelId, () => stop(new Error("Reading cancelled"))))]);
    },
    cancelChat: async (id) => { cancelled.push(id); stops.get(id)?.(); return true; },
    checkModel: async (filename) => !!files[filename],
    ensureModel: async (key, options) => { ensured.push([key, options]); return { ok: true }; },
  };
  return { calls, cancelled, ensured };
}
const READING = JSON.stringify({ kind: "case_change", customer: "Dupont", decision: "accepted" });
const never = () => new Promise(() => {});
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

test("a reading names its team and what it carries, and the same words are not asked twice", async () => {
  const { calls } = api({ answers: [READING] });
  const reader = useSentenceReader(() => "team-1");
  const got = await reader.read("Dupont a accepté le devis");
  assert.equal(got.status, "read");
  assert.equal(got.json.customer, "Dupont");
  assert.equal(calls[0].opts.team, "team-1");
  assert.equal(calls[0].opts.sends, "sentence");
  assert.ok(calls[0].opts.cancelId);
  assert.equal((await reader.read("Dupont a accepté le devis")).status, "read");
  assert.equal(calls.length, 1);
  assert.equal(reader.keptFor("Dupont a accepté le devis").customer, "Dupont");
});

test("a failed reading is said as a failure, kept nowhere, and asked again on retry", async () => {
  for (const failure of ['{"kind": "case_ch', new Error("Error invoking remote method 'model-chat': Error: llama-server /v1/chat/completions 503: queue full"), new Error("chat timeout after 300s"), new Error("OpenRouter could not be reached. Check your connection and retry.")]) {
    const { calls } = api({ answers: [failure, READING] });
    const reader = useSentenceReader(() => "team-1");
    const got = await reader.read("Dupont a accepté le devis");
    assert.equal(got.status, "failed", String(failure));
    assert.equal(got.json, undefined);
    assert.equal(reader.state.value, "failed");
    assert.equal(reader.keptFor("Dupont a accepté le devis"), null);
    assert.equal((await reader.read("Dupont a accepté le devis")).status, "read");
    assert.equal(calls.length, 2);
    assert.equal(reader.state.value, "idle");
  }
});

test("no model loaded is said apart: the patterns read alone, and the file is a download or a load", async () => {
  const { ensured } = api({ answers: [new Error("Error invoking remote method 'model-chat': Error: Model not loaded")], files: { "inkling-2-mini-ud-q2_k_xl.gguf": true } });
  const reader = useSentenceReader(() => "team-1");
  const got = await reader.read("Dupont a accepté le devis");
  assert.deepEqual(got, { status: "none", json: null, where: null });
  assert.equal(reader.state.value, "none");
  await wait(0);
  assert.deepEqual(reader.models.present.value.map((m) => m.key), [DEFAULT_READER_KEY]);
  assert.deepEqual(reader.models.missing.value, []);
  assert.equal(await reader.load(), true);
  // Loading the reader names its team: a model that would need a linked device is refused for it.
  assert.deepEqual(ensured, [[DEFAULT_READER_KEY, { localOnly: true, team: "team-1", origin: "company" }]]);

  api({ answers: [new Error("Model not loaded")], files: {} });
  const missing = useSentenceReader(() => "team-1", { models: () => ["llm_inkling_2_mini_q2"] });
  await missing.read("x");
  await wait(0);
  assert.deepEqual(missing.models.missing.value.map((m) => m.filename), ["inkling-2-mini-ud-q2_k_xl.gguf"]);
});

test("a reading in progress says when it takes long and can be cancelled where it runs", async () => {
  const { calls, cancelled } = api({ answers: [never] });
  const reader = useSentenceReader(() => "team-1", { slowSeconds: 0.03 });
  const pending = reader.read("Dupont a accepté le devis");
  await nextTick();
  assert.equal(reader.state.value, "reading");
  await wait(60);
  assert.equal(reader.state.value, "slow");
  reader.cancel();
  assert.equal((await pending).status, "cancelled");
  assert.equal(reader.state.value, "idle");
  assert.deepEqual(cancelled, [calls[0].opts.cancelId]);
});

test("a newer sentence replaces the request for an older one, whose late answer is dropped", async () => {
  let release;
  const { calls, cancelled } = api({ answers: [() => new Promise((done) => { release = done; }), READING] });
  const reader = useSentenceReader(() => "team-1");
  const first = reader.read("Martin a refusé le devis");
  await wait(0);
  const second = await reader.read("Dupont a accepté le devis");
  release(JSON.stringify({ kind: "case_change", customer: "Martin", decision: "lost" }));
  assert.equal((await first).status, "stale");
  assert.equal(second.json.customer, "Dupont");
  assert.deepEqual(cancelled, [calls[0].opts.cancelId]);
  assert.equal(reader.keptFor("Martin a refusé le devis"), null);
});

test("a reading made off this device says where it was made", async () => {
  api({ answers: [{ text: READING, where: { provider: "OpenRouter", pipeline: "chat", sent: "sentence" } }] });
  const reader = useSentenceReader(() => "team-1");
  const got = await reader.read("Dupont a accepté le devis");
  assert.equal(got.where.provider, "OpenRouter");
  assert.equal(reader.where.value.sent, "sentence");
  reader.forget();
  assert.equal(reader.where.value, null);
});
