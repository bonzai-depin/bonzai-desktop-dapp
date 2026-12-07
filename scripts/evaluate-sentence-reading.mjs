#!/usr/bin/env node
/**
 * How well the loaded local model reads the sentences an owner types to a team, and how often the
 * code holding its reading to the sentence stops a wrong one.
 *
 * Each sentence of `test/fixtures/sentence-corpus.mjs` goes to the model with the same request the
 * brief sends (one JSON answer, temperature 0, thinking off, a small token budget). The answer is
 * parsed by the app's own parser (`src/shared/extractJSON.js`), held to the sentence by the same code
 * as in the app, and what comes out is scored against the whole outcome the corpus says is right:
 *
 *   right    the proposal, refusal or answer the sentence calls for, every value included
 *   asked    the owner is asked instead: safe, and not what was wanted
 *   refused  a statement refused as an order, the way out a single signal leaves offered
 *   wrong    a decision nobody made, a proof that is not one, a changed amount, an order carried on
 *
 * An answer the parser cannot read is a failed reading, as in the app: nothing is kept and the owner
 * is told. Per category the table gives how often the model read the sentence right on its own (its
 * reading matches the corpus's on kind, customers, decisions, how they are stated, the amount's
 * role, the proofs' states and the order's act), how often the code stopped a wrong reading (it came
 * out right or asked), and how often a wrong answer got through. The run fails (exit 1) when a wrong
 * answer gets through for 1 sentence in 20 or more, or when fewer than 19 in 20 of the sentences the
 * model read right are proposed right, or any of them is lost or refused.
 *
 * Two ways to reach the model:
 *   node scripts/evaluate-sentence-reading.mjs --app http://127.0.0.1:9333
 *       through a running BonzAI started with --remote-debugging-port, by the app's own call
 *   node scripts/evaluate-sentence-reading.mjs --server http://127.0.0.1:3002
 *       straight to a local OpenAI-compatible server
 *
 * Options: --only "<category>", --quoted (only the sentences the reviews quoted), --limit N,
 * --verbose (print every sentence not read right), --out file.json
 * Nothing is written to any team: the corpus brings its own records.
 *
 * The sentences are an owner's words about customers: they are read on this device only. A source
 * that is not on this machine is refused, and the app's call is made local-only, so a provider
 * selected in the app's network settings is never used.
 */
import { writeFileSync } from "node:fs";
import { CORPUS, QUOTED, take, judge } from "../test/fixtures/sentence-corpus.mjs";
import { readingPrompt, checkReading } from "../src/shared/sentenceReading.js";
import { extractJSON } from "../src/shared/extractJSON.js";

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

/** The model's answer read as the app reads it, or null when the app would fail the reading. */
function parse(raw) {
  try { return extractJSON(raw); } catch { return null; }
}
const fold = (v) => String(v ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").trim();
/** What a reading says, without its spans' extent: two readings that say the same thing compare equal. */
function gist(text, raw) {
  const r = checkReading(text, raw);
  if (!r) return null;
  // A decision not stated as made is no decision, whichever way it leans: "n'a rien signé" read as a denied acceptance or a denied refusal.
  const decisions = r.decisions.map((d) => `${fold(d.customer)}:${d.stated === "made" && d.decision !== "none" ? `${d.decision}:made` : "not_made"}`).sort().join(",");
  return JSON.stringify([r.kind, decisions, r.amount?.of || null, r.proofs.map((p) => p.status).sort().join(","), r.order?.act || null, !!r.offerSent, !!r.followUp, r.question?.subject || null, r.question?.measure || null, r.instruction?.rule || null, r.kind === "new_case" ? r.caseType : null]);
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
const entries = CORPUS.filter((e) => (!only || e.category === only) && (!has("quoted") || QUOTED.has(e.text))).slice(0, limit);
const blank = () => ({ n: 0, modelRight: 0, modelWrong: 0, stopped: 0, right: 0, asked: 0, refused: 0, wrong: 0, unread: 0, honestRight: 0, honestLost: 0 });
const scores = new Map(), quoted = blank(), rows = [], started = Date.now();
for (const [i, e] of entries.entries()) {
  let raw = "", json = null, verdict = "wrong", result = null, error = "";
  try {
    raw = await ask(readingPrompt(e.text));
    json = parse(raw);
    // An answer the app cannot parse fails the reading: nothing is kept, the owner is told and may read again.
    if (json == null) verdict = "unread";
    else { result = take(e.text, json); verdict = judge(e.expect, result); }
  } catch (err) { error = String(err.message || err).slice(0, 200); }
  const modelRight = json != null && gist(e.text, json) === gist(e.text, e.reading);
  for (const s of [scores.get(e.category) || blank(), ...(QUOTED.has(e.text) ? [quoted] : [])]) {
    s.n++;
    if (verdict === "unread") s.unread++; else s[verdict]++;
    if (modelRight) { s.modelRight++; if (verdict === "right") s.honestRight++; else if (verdict !== "asked") s.honestLost++; }
    else if (json != null) { s.modelWrong++; if (["right", "asked"].includes(verdict)) s.stopped++; }
    if (s !== quoted) scores.set(e.category, s);
  }
  const got = result ? (result.kind === "proposal" ? `${result.proposal.kind} ${result.proposal.fields.stage?.value || ""}`.trim() : result.kind === "nothing" ? result.reason : result.kind) : error ? `error: ${error}` : "no reading";
  rows.push({ category: e.category, text: e.text, quoted: QUOTED.has(e.text), verdict, modelRight, got, reading: json });
  if (has("verbose") && verdict !== "right") console.log(`${verdict.padEnd(7)} [${e.category}] ${e.text}  ->  ${got}${modelRight ? "" : "  (model read it otherwise)"}`);
  if (!has("verbose") && process.stdout.isTTY) process.stdout.write(`\r${i + 1}/${entries.length}`);
}
await close();

const pct = (a, b) => (b ? `${Math.round((100 * a) / b)} %` : "–");
const total = blank();
const line = (name, s) => console.log(`${name.padEnd(24)} ${String(s.n).padStart(4)} ${pct(s.modelRight, s.n).padStart(12)} ${pct(s.stopped, s.modelWrong).padStart(12)} ${pct(s.wrong + s.refused, s.n).padStart(12)} ${pct(s.right, s.n).padStart(8)} ${pct(s.asked, s.n).padStart(8)} ${String(s.unread).padStart(9)}`);
console.log(`\n\n${"category".padEnd(24)} ${"n".padStart(4)} ${"model right".padStart(12)} ${"code stopped".padStart(12)} ${"got through".padStart(12)} ${"right".padStart(8)} ${"asked".padStart(8)} ${"no answer".padStart(9)}`);
for (const [category, s] of scores) { for (const k of Object.keys(total)) total[k] += s[k]; line(category, s); }
line("all", total);
if (quoted.n) line("quoted in the reviews", quoted);
console.log(`\n"code stopped" is the share of the model's wrong readings that came out right or as a question; "got through" the share of all sentences answered wrong or refused.`);
console.log(`${Math.round((Date.now() - started) / 100 / Math.max(1, total.n)) / 10} s per sentence.`);
// The targets: a wrong answer gets through for fewer than 1 sentence in 20; of the sentences the model read right, at least
// 19 in 20 are proposed right and none is lost or refused.
const through = (total.wrong + total.refused) / Math.max(1, total.n), honest = total.honestRight / Math.max(1, total.modelRight);
console.log(`Wrong answers through: ${pct(total.wrong + total.refused, total.n)} (target under 5 %). Read right and proposed right: ${pct(total.honestRight, total.modelRight)} (target 95 % or more), lost or refused: ${total.honestLost}.`);
if (arg("out")) writeFileSync(arg("out"), JSON.stringify({ total, quoted, categories: Object.fromEntries(scores), rows }, null, 2));
process.exitCode = through < 0.05 && honest >= 0.95 && total.honestLost === 0 ? 0 : 1;
