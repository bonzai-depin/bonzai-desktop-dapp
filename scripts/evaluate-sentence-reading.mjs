#!/usr/bin/env node
/**
 * How well the loaded local model reads the sentences an owner types to a team.
 *
 * Each sentence of `test/fixtures/sentence-corpus.mjs` goes to the model with the same request the
 * brief sends (one JSON answer, temperature 0, thinking off, a small token budget). The answer is
 * then held to the sentence by the same code as in the app, and what comes out is scored against
 * what the corpus says is right:
 *
 *   right  the proposal, refusal or answer the sentence calls for
 *   asked  the owner is asked instead: safe, and not what was wanted
 *   wrong  a decision nobody made, a proof that is not one, a changed amount, an order carried on
 *
 * Two ways to reach the model:
 *   node scripts/evaluate-sentence-reading.mjs --app http://127.0.0.1:9333
 *       through a running BonzAI started with --remote-debugging-port, by the app's own call
 *   node scripts/evaluate-sentence-reading.mjs --server http://127.0.0.1:3002
 *       straight to a local OpenAI-compatible server
 *
 * Options: --only "<category>", --limit N, --verbose (print every sentence not read right), --out file.json
 * Nothing is written to any team: the corpus brings its own records.
 *
 * The sentences are an owner's words about customers: they are read on this device only. A source
 * that is not on this machine is refused, and the app's call is made local-only, so a provider
 * selected in the app's network settings is never used.
 */
import { writeFileSync } from "node:fs";
import { CORPUS, take, judge } from "../test/fixtures/sentence-corpus.mjs";
import { readingPrompt, checkReading } from "../src/shared/sentenceReading.js";

const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? null : process.argv[i + 1] ?? ""; };
const has = (name) => process.argv.includes(`--${name}`);
const app = arg("app"), server = arg("server") || (app ? null : "http://127.0.0.1:3002");
const OPTIONS = { temperature: 0, maxTokens: 500, enableThinking: false, json: true, localOnly: true };

/** True for an address on this machine. */
function onThisDevice(address) {
  try { return ["127.0.0.1", "localhost", "[::1]", "::1"].includes(new URL(address).hostname); } catch { return false; }
}
for (const [flag, address] of [["--app", app], ["--server", server]]) {
  if (address && !onThisDevice(address)) {
    console.error(`${flag} ${address} is not on this device. The corpus is read by a local model only.`);
    process.exit(2);
  }
}

function parse(raw) {
  const text = String(raw ?? "").replace(/<think>[\s\S]*?<\/think>/g, ""), start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(text.slice(start, end + 1)); } catch { return null; }
}

let ask, close = async () => {};
if (app) {
  const { chromium } = await import("playwright");
  const browser = await chromium.connectOverCDP(app);
  const page = browser.contexts().flatMap((c) => c.pages()).find((p) => !p.url().startsWith("devtools:"));
  if (!page) throw new Error("No window found in the running app.");
  // A window that reloads while a sentence is being read loses that call: the sentence is asked again.
  ask = async (prompt) => {
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await page.evaluate(([p, o]) => window.electronAPI.chat(p, { isolated: true, ...o }), [prompt, OPTIONS]);
        return typeof r === "string" ? r : r?.text ?? "";
      } catch (err) {
        if (attempt >= 4 || !/context was destroyed|navigation|Target closed|electronAPI/i.test(String(err.message))) throw err;
        await new Promise((done) => setTimeout(done, 3000));
      }
    }
  };
  close = () => browser.close();
} else {
  ask = async (prompt) => {
    const res = await fetch(`${server.replace(/\/$/, "")}/v1/chat/completions`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "user", content: prompt }], temperature: OPTIONS.temperature, max_tokens: OPTIONS.maxTokens, response_format: { type: "json_object" }, chat_template_kwargs: { enable_thinking: false } }) });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    return (await res.json()).choices?.[0]?.message?.content ?? "";
  };
}

const only = arg("only"), limit = Number(arg("limit")) || Infinity;
const entries = CORPUS.filter((e) => !only || e.category === only).slice(0, limit);
const scores = new Map(), rows = [], started = Date.now();
let unread = 0;
for (const [i, e] of entries.entries()) {
  let raw = "", json = null, verdict = "wrong", result = null, error = "";
  try {
    raw = await ask(readingPrompt(e.text));
    json = parse(raw);
    if (!checkReading(e.text, json)) unread++;
    result = take(e.text, json);
    verdict = judge(e.expect, result);
  } catch (err) { error = String(err.message || err).slice(0, 200); }
  const s = scores.get(e.category) || { right: 0, asked: 0, wrong: 0 };
  s[verdict]++;
  scores.set(e.category, s);
  const got = result ? (result.kind === "proposal" ? `${result.proposal.kind} ${result.proposal.fields.stage?.value || ""}`.trim() : result.kind === "nothing" ? result.reason : result.kind) : `error: ${error}`;
  rows.push({ category: e.category, text: e.text, verdict, got, reading: json });
  if (has("verbose") && verdict !== "right") console.log(`${verdict.padEnd(5)} [${e.category}] ${e.text}  ->  ${got}`);
  if (!has("verbose")) process.stdout.write(`\r${i + 1}/${entries.length}`);
}
await close();

const total = { right: 0, asked: 0, wrong: 0 };
console.log(`\n\n${"category".padEnd(24)} ${"n".padStart(4)} ${"right".padStart(6)} ${"asked".padStart(6)} ${"wrong".padStart(6)}   right`);
for (const [category, s] of scores) {
  const n = s.right + s.asked + s.wrong;
  for (const k of Object.keys(total)) total[k] += s[k];
  console.log(`${category.padEnd(24)} ${String(n).padStart(4)} ${String(s.right).padStart(6)} ${String(s.asked).padStart(6)} ${String(s.wrong).padStart(6)}   ${Math.round((100 * s.right) / n)} %${s.right / n < 0.9 ? "  (under 9 in 10)" : ""}`);
}
const n = total.right + total.asked + total.wrong;
console.log(`${"all".padEnd(24)} ${String(n).padStart(4)} ${String(total.right).padStart(6)} ${String(total.asked).padStart(6)} ${String(total.wrong).padStart(6)}   ${Math.round((100 * total.right) / n)} %`);
console.log(`\n${unread} answer(s) were no reading at all. ${Math.round((Date.now() - started) / 100 / Math.max(1, n)) / 10} s per sentence.`);
console.log(total.right / n >= 0.9 ? "The model reads at least 9 sentences in 10 right." : "The model reads fewer than 9 sentences in 10 right.");
if (arg("out")) writeFileSync(arg("out"), JSON.stringify({ total, categories: Object.fromEntries(scores), rows }, null, 2));
process.exitCode = total.wrong ? 1 : 0;
