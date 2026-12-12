import { freshGenerationSeed } from './generationSeed.js';
import { localInference } from './localInferenceCoordinator.js';
import { beginPerformanceSample } from './performanceCapture.js';
import { completionMetrics } from './completionMetrics.js';
/**
 * llama-server subprocess manager.
 *
 * Single source of truth for local LLM inference in BonzAI.
 * Used by: main.js IPC handlers (model-load/chat/unload), the OpenAI-
 * compatible gateway (:3002) consumed by OpenClaw and Hermes, consumer-mode
 * private inference, and the multimodal (mmproj) path.
 *
 * Design:
 *   - One active model at a time. Switching models = kill + respawn.
 *   - Subprocess owns GPU memory. Exit cleanly frees it.
 *   - OpenAI-compatible HTTP API on 127.0.0.1:<dynamic>. Callers speak fetch().
 *   - Ready detection: poll GET /health until {"status":"ok"}.
 *   - Startup stderr is tee'd to console under a [llama-server] prefix.
 *
 * Replaces node-llama-cpp. The llama-server binary is built by
 * scripts/build-llama-rpc.js alongside rpc-server.
 */

import path from "path";
import fs from "fs";
import net from "net";
import child_process from "child_process";
import { Agent } from "undici";
import { collectCompletionMetrics } from './completionMetrics.js';

const LLAMA_SERVER_EXE = process.platform === "win32" ? "llama-server.exe" : "llama-server";

/**
 * Long-lived undici dispatcher with timeouts disabled. The local
 * llama-server holds a non-streaming POST open until the entire
 * response is generated, which can take many minutes for large
 * outputs (3D scene generation, long roleplay turns). Default
 * undici headers/body timeouts (5 min) would abort the request
 * mid-generation. Connections are loopback-only, so disabling
 * the timeout has no security implications.
 */
const llamaFetchDispatcher = new Agent({
  headersTimeout: 0,
  bodyTimeout: 0,
  keepAliveTimeout: 60_000,
});

const PLATFORM_KEY = {
  darwin: "macos",
  win32: "windows",
  linux: "linux",
}[process.platform] || process.platform;

const READINESS_TIMEOUT_MS = 120_000; // Large models on cold-start need >60s
const SHUTDOWN_SIGKILL_MS = 5_000;

// ─────────────────────────────────────────────────────────────────────────────
// State
// ─────────────────────────────────────────────────────────────────────────────

let activeProcess = null;
let activeReady = false;
let activePort = null;
let activeSpec = null; // { modelPath, mmprojPath, ctxSize, ngl, draftPath, rpcPeers, ... }
let lastExitInfo = null;
let exitListeners = new Set();

// Peer list picked by the user before any model is loaded. When startModel()
// fires without an explicit rpcPeers argument, we apply this instead.
let pendingRpcPeers = [];
let pendingTensorSplit = undefined;
let pendingSplitMode = undefined;

// Cache the resources path from the last startModel() so updateRpcPeers()
// can restart without re-plumbing it from the caller.
let _lastResourcesPath = null;

// Set by stopModel() so the exit handler can tell a graceful shutdown apart
// from a crash. Consumers of onExit() care about this — e.g. main.js only
// clears currentLoadedModel on UNEXPECTED exits so the privacy-pipeline
// restart cycle doesn't wipe user state.
let _stopping = false;

/**
 * Count of in-flight requests against the singleton llama-server. Each
 * `chat`/`chatStream`/`chatVision`/`proxyRequest` increments on entry and
 * decrements in `finally`. ZHC's `ensureModel` reads this to refuse a
 * model swap that would interrupt an active companion conversation —
 * the user's request to "the server must not quit during a companion
 * conversation."
 */
let _inFlight = 0;
export function inFlightCount() { return _inFlight; }

// ─────────────────────────────────────────────────────────────────────────────
// Binary resolution
// ─────────────────────────────────────────────────────────────────────────────

function resolveBinary({ resourcesPath = null, cwd = process.cwd() } = {}) {
  const arch = process.arch;
  const candidates = [
    path.join(cwd, "bin", `${PLATFORM_KEY}-${arch}`, LLAMA_SERVER_EXE),
    resourcesPath ? path.join(resourcesPath, "app", "bin", `${PLATFORM_KEY}-${arch}`, LLAMA_SERVER_EXE) : null,
    resourcesPath ? path.join(resourcesPath, "server", "llama-runtime", `${PLATFORM_KEY}-${arch}`, LLAMA_SERVER_EXE) : null,
  ].filter(Boolean);

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error(
    `llama-server binary not found. Searched:\n  ${candidates.join("\n  ")}\n` +
    `Run 'npm run build:rpc' to compile it, or make sure forge packaged it into Resources/server/llama-runtime/.`
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Port allocation
// ─────────────────────────────────────────────────────────────────────────────

async function pickFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// CLI flag assembly
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Build llama-server CLI args from a normalized model spec.
 *
 * @param {object} spec
 * @param {string} spec.modelPath           absolute path to main .gguf
 * @param {string} [spec.mmprojPath]        absolute path to mmproj for VLMs
 * @param {number} [spec.port]              fixed port; omit for dynamic
 * @param {number} [spec.ctxSize=8192]      main model context size
 * @param {number} [spec.ngl=99]            GPU layers (99 = all)
 * @param {boolean} [spec.flashAttention=true]
 * @param {number} [spec.parallelSlots=1]   -np, concurrent requests
 * @param {string} [spec.kvCacheTypeK="q8_0"]  -ctk; saves memory on long contexts
 * @param {string} [spec.kvCacheTypeV="q8_0"]  -ctv
 * @param {string} [spec.draftPath]         -md, speculative draft model
 * @param {string} [spec.specType]          --spec-type; currently draft-mtp
 * @param {number} [spec.specDraftNMax=2]   --spec-draft-n-max for MTP
 * @param {number} [spec.draftNgl=99]       -ngld
 * @param {number} [spec.draftCtxSize]      -cd
 * @param {number} [spec.draftMaxTokens=12] --draft-max
 * @param {number} [spec.draftMinTokens=3]  --draft-min
 * @param {number} [spec.draftPMin=0.5]     --draft-p-min
 * @param {number} [spec.mainGpu]           --main-gpu
 * @param {string} [spec.chatTemplate]      --chat-template name
 * @param {string[]} [spec.rpcPeers]        Consumer-mode `-rpc` backends as
 *                                          "host:port" strings. Empty/omitted
 *                                          = local-only (private mode). Each
 *                                          entry is a local TCP forwarder the
 *                                          caller has already wired to a
 *                                          remote shard provider over libp2p.
 * @param {string} [spec.tensorSplit]       Privacy-pipeline `--tensor-split`.
 *                                          Comma-separated layer percentages,
 *                                          e.g. "25,25,25,25". First value =
 *                                          local share, remainder = per-peer.
 * @param {string} [spec.splitMode]         `--split-mode` (default: "layer").
 * @param {boolean} [spec.noWarmup]         `--no-warmup` (faster startup for
 *                                          short-lived privacy sessions).
 * @param {string} [spec.reasoningFormat="none"]
 *                                          `--reasoning-format`. Default "none"
 *                                          keeps `<think>…</think>` inside
 *                                          `delta.content` so single-channel
 *                                          consumers (our chatStream) get the
 *                                          full output. Use "auto"/"deepseek"
 *                                          if a caller wants the split into
 *                                          `delta.reasoning_content`.
 * @param {boolean} [spec.enableThinking=false]
 *                                          Forwarded to the chat template via
 *                                          `--chat-template-kwargs '{"enable_thinking":...}'`.
 *                                          Default false: Qwen3 / Qwen3.5
 *                                          hybrid models otherwise burn the
 *                                          n_predict budget on hidden chain-
 *                                          of-thought (the small 0.8B variant
 *                                          loops degenerately). Templates
 *                                          that don't reference the variable
 *                                          ignore it harmlessly.
 */
/**
 * Chat-template variables that switch thinking on or off. Most templates read
 * `enable_thinking`. Models flagged `reasoningEffort` (Inkling 2) read
 * `reasoning_effort` instead; it is only sent to those, because other
 * templates (e.g. GPT-OSS) give the same variable a different value set.
 */
export function thinkingKwargs(enableThinking, spec = activeSpec) {
  const kwargs = { enable_thinking: enableThinking };
  if (spec?.reasoningEffort) kwargs.reasoning_effort = enableThinking ? "high" : "none";
  return kwargs;
}

/**
 * Inkling 2 cannot be stopped from reasoning. At effort 0 it still drafts a
 * whole 3D build in its hidden channel and runs out of output before the
 * answer. A zero budget is worse: on demanding prompts it reopens an empty
 * reasoning block until the output limit, emitting nothing. A short budget
 * lets it orient itself, then llama-server closes the block and the answer
 * follows.
 */
export const THINKING_OFF_BUDGET = 128;

/** Whether a request thinks: its own choice, else the model's launch default. */
export function thinkingEnabled(enableThinking, spec = activeSpec) {
  return typeof enableThinking === "boolean" ? enableThinking : spec?.enableThinking === true;
}

/**
 * Request fields that apply a thinking choice to one completion. The budget is
 * sent per request because a launch-level `--reasoning-budget` cannot be
 * raised again when the user turns thinking on.
 */
export function thinkingRequest(enableThinking, spec = activeSpec) {
  const explicit = typeof enableThinking === "boolean";
  if (!spec?.reasoningEffort) return explicit ? { chat_template_kwargs: thinkingKwargs(enableThinking, spec) } : {};
  const thinking = thinkingEnabled(enableThinking, spec);
  return {
    chat_template_kwargs: thinkingKwargs(thinking, spec),
    ...(thinking ? {} : { thinking_budget_tokens: THINKING_OFF_BUDGET }),
  };
}

/**
 * When llama-server splits reasoning into `reasoning_content`, restore the
 * `<think>…</think>` framing the app's single text channel expects. With the
 * default `--reasoning-format none` reasoning is already inline and passes through.
 * `discard` drops split reasoning: with thinking off, the short budgeted
 * preamble of a `reasoningEffort` model is not part of the answer.
 */
export function createReasoningJoiner(spec = activeSpec, { discard = false } = {}) {
  const wrap = !!spec?.reasoningFormat && spec.reasoningFormat !== "none";
  let open = false;
  return {
    push(reasoning = "", content = "") {
      if (!wrap) return (reasoning ?? "") + (content ?? "");
      if (discard) return content ?? "";
      let out = "";
      if (reasoning) { out += (open ? "" : "<think>") + reasoning; open = true; }
      if (content) { out += (open ? "</think>" : "") + content; open = false; }
      return out;
    },
    close() { if (!open) return ""; open = false; return "</think>"; },
  };
}

// Only models whose thinking cannot be switched off produce a preamble to drop.
const discardsReasoning = (enableThinking, spec = activeSpec) => !!spec?.reasoningEffort && !thinkingEnabled(enableThinking, spec);

export function buildArgs(spec) {
  const isMtpSpecDecode = spec.specType !== 'none' && (spec.specType === "draft-mtp" || spec.mtp === true);
  const requestedParallelSlots = spec.parallelSlots && spec.parallelSlots >= 1 ? spec.parallelSlots : 1;
  const parallelSlots = isMtpSpecDecode ? 1 : requestedParallelSlots;
  if (isMtpSpecDecode && requestedParallelSlots !== 1) {
    console.warn("[llama-server] MTP speculative decoding requires -np 1; forcing parallelSlots=1");
  }

  const args = [
    "-m", spec.modelPath,
    "--host", "127.0.0.1",
    "--port", String(spec.port),
    "-ngl", String(spec.ngl ?? 99),
    "-c", String(spec.ctxSize ?? 8192),
  ];
  // Note: not passing --log-colors. Recent llama-server versions made it
  // a value-taking flag (on|off|auto). Default "auto" already disables
  // colors when stdio is piped, which is what we want for a subprocess.

  // Off is said outright: left out, llama-server decides for itself ("auto").
  args.push("-fa", spec.flashAttention === false ? "off" : "on");
  // Qwen4-class models keep a large per-layer table (the Engram) memory-mapped
  // on the CPU side and read it on demand, so it never has to fit in memory.
  if (spec.loadMode) args.push("--load-mode", spec.loadMode);
  if (spec.lazyMode) args.push("--lazy-mode", spec.lazyMode);
  if (spec.overrideTensor) args.push("-ot", spec.overrideTensor);
  // The experts of this many layers, from the first, are computed on the CPU, so the
  // GPU holds what fits beside the other models (Qwen4 on a 32 GB Mac).
  if (Number(spec.nCpuMoe) > 0) args.push("--n-cpu-moe", String(spec.nCpuMoe));
  if (spec.kvCacheTypeK) args.push("-ctk", spec.kvCacheTypeK);
  if (spec.kvCacheTypeV) args.push("-ctv", spec.kvCacheTypeV);
  // CRITICAL — always pass -np explicitly. llama-server's auto-pick chose
  // n_parallel=4 by default, which slices the context window into 4
  // equal slots: a -c 65536 deployment ends up with only ~16K usable
  // per request, and large codegen prompts (~10K prefill) leave only
  // ~5-6K for output. The result is a truncated response that *looks*
  // like the model gave up, but is actually a hard slot cap. Forcing
  // n_parallel=1 (or whatever the caller specifies) gives the entire
  // context window to a single in-flight request — what we want for
  // single-user generative work.
  args.push("-np", String(parallelSlots));
  if (typeof spec.mainGpu === "number") args.push("--main-gpu", String(spec.mainGpu));
  if (spec.chatTemplate) args.push("--chat-template", spec.chatTemplate);

  // Keep thinking-model output in `delta.content` (with raw <think>…</think>
  // tags) instead of letting llama-server split it into a separate
  // `reasoning_content` channel. Without this, Qwen3-class hybrid models
  // burn the n_predict budget on hidden reasoning that never reaches the
  // single-channel UI. See chatStream below — it also defensively reads
  // reasoning_content as a fallback in case a caller overrides this.
  args.push("--reasoning-format", spec.reasoningFormat ?? "none");

  // Disable hybrid thinking by default. Qwen3 / Qwen3.5 templates honor
  // `enable_thinking`; smaller models (e.g. Qwen3.5 0.8B) loop
  // degenerately when forced to think, and even larger ones waste tokens
  // for typical chat use. Templates without the variable ignore the kwarg.
  // child_process.spawn doesn't shell-parse, so the JSON is passed literally.
  const enableThinking = spec.enableThinking === true;
  args.push("--chat-template-kwargs", JSON.stringify(thinkingKwargs(enableThinking, spec)));

  // Model-recommended sampling becomes the server default; a request that
  // sets its own temperature still overrides it.
  const sampling = spec.sampling || {};
  if (typeof sampling.temperature === "number") args.push("--temp", String(sampling.temperature));
  if (typeof sampling.topP === "number") args.push("--top-p", String(sampling.topP));
  if (typeof sampling.topK === "number") args.push("--top-k", String(sampling.topK));
  if (typeof sampling.minP === "number") args.push("--min-p", String(sampling.minP));

  if (spec.mmprojPath && !isMtpSpecDecode) {
    args.push("--mmproj", spec.mmprojPath);
  } else if (spec.mmprojPath && isMtpSpecDecode) {
    console.warn("[llama-server] MTP speculative decoding is not compatible with --mmproj yet; disabling mmproj");
  }

  if (isMtpSpecDecode) {
    args.push(
      "--spec-type", "draft-mtp",
      "--spec-draft-n-max", String(spec.specDraftNMax ?? 2),
    );
  } else if (spec.specType === 'none') {
    args.push('--spec-type', 'none');
  } else if (spec.draftPath) {
    args.push(
      "-md", spec.draftPath,
      "-ngld", String(spec.draftNgl ?? 99),
      "--draft-max", String(spec.draftMaxTokens ?? 12),
      "--draft-min", String(spec.draftMinTokens ?? 3),
      "--draft-p-min", String(spec.draftPMin ?? 0.5),
    );
    if (spec.draftCtxSize) args.push("-cd", String(spec.draftCtxSize));
  }

  // Consumer mode: offload tensor compute to remote rpc-server peers.
  // Empty or missing list = local-only (private mode). The values must be
  // LOCAL TCP endpoints; the caller is responsible for forwarding them to
  // their libp2p peers. Mainline llama-server uses long-form --rpc; the
  // short form was never accepted.
  if (Array.isArray(spec.rpcPeers) && spec.rpcPeers.length > 0) {
    args.push("--rpc", spec.rpcPeers.join(","));
    // Tensor-split + split-mode only matter when --rpc is active.
    if (spec.tensorSplit) args.push("--tensor-split", spec.tensorSplit);
    if (spec.splitMode) args.push("--split-mode", spec.splitMode);
  }

  if (spec.noWarmup) args.push("--no-warmup");

  return args;
}

// ─────────────────────────────────────────────────────────────────────────────
// Startup / readiness
// ─────────────────────────────────────────────────────────────────────────────

async function waitForReady(port, pid, signal) {
  const deadline = Date.now() + READINESS_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (signal?.aborted) throw new Error("Startup aborted");
    if (!activeProcess || activeProcess.pid !== pid) {
      throw new Error("llama-server exited during startup");
    }
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`, {
        signal: AbortSignal.timeout(1000),
      });
      if (res.ok) {
        const body = await res.json().catch(() => ({}));
        if (body?.status === "ok" || body?.status === "loading model" /* still acceptable, keep polling */) {
          if (body.status === "ok") return true;
        }
      }
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`llama-server did not become ready within ${READINESS_TIMEOUT_MS}ms`);
}

/**
 * Start a model. If another is running, it is stopped first.
 * @returns {Promise<{port: number, pid: number}>}
 */
async function startModelCoordinatedBody(spec, { resourcesPath = null } = {}) {
  if (!spec?.modelPath) throw new Error("startModel: modelPath required");
  if (!fs.existsSync(spec.modelPath)) throw new Error(`Model file not found: ${spec.modelPath}`);
  if (spec.mmprojPath && !fs.existsSync(spec.mmprojPath)) {
    console.warn(`[llama-server] mmproj not found, disabling multimodal: ${spec.mmprojPath}`);
    spec = { ...spec, mmprojPath: null };
  }

  if (spec.specType === 'none') spec = { ...spec, mtp: false, draftPath: null };
  const isMtpSpecDecode = spec.specType === "draft-mtp" || spec.mtp === true;
  if (isMtpSpecDecode) {
    if (spec.mmprojPath) {
      console.warn("[llama-server] MTP speculative decoding is not compatible with --mmproj yet; disabling multimodal");
      spec = { ...spec, mmprojPath: null };
    }
    if (spec.draftPath) {
      console.warn("[llama-server] MTP speculative decoding uses the GGUF draft heads; ignoring external draft model");
      spec = { ...spec, draftPath: null };
    }
    if (spec.parallelSlots && spec.parallelSlots !== 1) {
      spec = { ...spec, parallelSlots: 1 };
    }
  }

  if (spec.draftPath && !fs.existsSync(spec.draftPath)) {
    console.warn(`[llama-server] draft model not found, disabling speculative decoding: ${spec.draftPath}`);
    spec = { ...spec, draftPath: null };
  }

  if (activeProcess) await stopModel();

  // Apply the user-picked peer list + tensor split if the caller didn't pass
  // explicit values. `rpcPeers: []` from the caller is respected as
  // "local-only, clear any pending list" — only `undefined` falls back to
  // pendingRpcPeers.
  const rpcPeers = _normalizePeers(spec.rpcPeers ?? pendingRpcPeers);
  const tensorSplit = spec.tensorSplit ?? pendingTensorSplit;
  const splitMode = spec.splitMode ?? pendingSplitMode;
  _lastResourcesPath = resourcesPath;

  const binary = resolveBinary({ resourcesPath });
  const port = spec.port || (await pickFreePort());
  const fullSpec = { ...spec, rpcPeers, tensorSplit, splitMode, port };
  const args = buildArgs(fullSpec);

  // Clear macOS quarantine on packaged builds
  if (process.platform === "darwin") {
    try { child_process.execSync(`xattr -rd com.apple.quarantine "${binary}"`, { stdio: "ignore" }); } catch {}
  }

  console.log(`[llama-server] Spawn ${binary} on :${port}`);
  console.log(`[llama-server] args: ${args.join(" ")}`);

  const proc = child_process.spawn(binary, args, {
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env },
  });

  activeReady = false;
  activeProcess = proc;
  activePort = port;
  activeSpec = fullSpec;
  lastExitInfo = null;

  proc.stdout.on("data", (d) => {
    const line = d.toString().trimEnd();
    if (line) console.log(`[llama-server] ${line}`);
  });
  proc.stderr.on("data", (d) => {
    const line = d.toString().trimEnd();
    if (line) console.log(`[llama-server:err] ${line}`);
  });

  const pid = proc.pid;
  proc.on("exit", (code, signal) => {
    const intentional = _stopping;
    console.log(`[llama-server] exited (code=${code}, signal=${signal}, intentional=${intentional})`);
    if (activeProcess && activeProcess.pid === pid) {
      lastExitInfo = { code, signal, at: Date.now(), intentional };
      activeProcess = null;
      activePort = null;
      activeSpec = null;
    }
    for (const listener of exitListeners) {
      try { listener({ code, signal, pid, intentional }); } catch {}
    }
  });

  try {
    await waitForReady(port, pid);
  } catch (err) {
    try { proc.kill("SIGTERM"); } catch {}
    throw err;
  }

  if (activeProcess === proc) activeReady = true;
  console.log(`[llama-server] Ready on :${port} (pid=${pid})`);
  return { port, pid };
}

/**
 * Normalize a peer list: trim, drop empties, de-dupe, preserve order.
 */
function _normalizePeers(peers) {
  if (!Array.isArray(peers)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of peers) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

/**
 * Swap the active RPC peer list (and, optionally, tensor-split / split-mode).
 *
 * Call this when the user picks or unpicks providers in the P2P modal. It is
 * safe to call before any model is loaded; in that case the new config
 * becomes the default for the next startModel().
 *
 * When a model IS running, the subprocess is restarted with the same model
 * spec plus the new peer list. Pass an empty array to revert to local-only
 * (private mode).
 *
 * @param {string[]} peers  Local TCP endpoints ("127.0.0.1:<fwd>") that the
 *                          caller has wired to remote libp2p shard providers.
 * @param {object}  [overrides]
 * @param {string}  [overrides.tensorSplit]   `--tensor-split` value
 * @param {string}  [overrides.splitMode]     `--split-mode`
 * @returns {Promise<{restarted: boolean, peers: string[]}>}
 */
export async function updateRpcPeers(peers, overrides = {}) {
  const next = _normalizePeers(peers);

  if (!activeProcess) {
    pendingRpcPeers = next;
    if (overrides.tensorSplit !== undefined) pendingTensorSplit = overrides.tensorSplit;
    if (overrides.splitMode !== undefined) pendingSplitMode = overrides.splitMode;
    return { restarted: false, peers: next };
  }

  const current = activeSpec?.rpcPeers ?? [];
  const unchangedPeers =
    current.length === next.length &&
    current.every((p, i) => p === next[i]);
  const unchangedSplit =
    (overrides.tensorSplit === undefined || overrides.tensorSplit === activeSpec?.tensorSplit) &&
    (overrides.splitMode === undefined || overrides.splitMode === activeSpec?.splitMode);
  if (unchangedPeers && unchangedSplit) {
    return { restarted: false, peers: next };
  }

  // Restart with identical spec + new peers/splits. Preserves model + mmproj
  // + draft + ctxSize + everything else.
  const spec = {
    ...activeSpec,
    rpcPeers: next,
    tensorSplit: overrides.tensorSplit ?? activeSpec?.tensorSplit,
    splitMode: overrides.splitMode ?? activeSpec?.splitMode,
    port: undefined,
  };
  console.log(`[llama-server] Restarting with ${next.length} RPC peer(s), split=${spec.tensorSplit ?? "auto"}`);
  await stopModel();
  await startModel(spec, { resourcesPath: _lastResourcesPath });
  return { restarted: true, peers: next };
}

/** Current peer list (may apply to the next start if nothing is running). */
export function getRpcPeers() {
  if (activeProcess) return activeSpec?.rpcPeers ?? [];
  return pendingRpcPeers;
}

/**
 * Gracefully stop the running model, if any. Marks the exit as intentional
 * so consumers of onExit() can distinguish a deliberate shutdown from a
 * crash.
 */
async function stopModelBody({ force = false } = {}) {
  if (!activeProcess) return false;
  const proc = activeProcess;
  const pid = proc.pid;

  _stopping = true;
  activeProcess = null;
  activePort = null;
  activeSpec = null;

  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (!settled) {
        settled = true;
        _stopping = false;
        resolve(true);
      }
    };
    proc.once("exit", done);
    try { proc.kill(force ? "SIGKILL" : "SIGTERM"); } catch {}
    setTimeout(() => {
      if (!settled) {
        try { proc.kill("SIGKILL"); } catch {}
        console.warn(`[llama-server] SIGTERM timed out, sent SIGKILL to pid=${pid}`);
      }
    }, SHUTDOWN_SIGKILL_MS);
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// HTTP client helpers (OpenAI-compatible)
// ─────────────────────────────────────────────────────────────────────────────

function requireRunning() {
  if (!activeProcess || !activePort) throw new Error("No llama-server running. Call startModel() first.");
  return activePort;
}

/**
 * Non-streaming chat completion. Returns the full response string.
 *
 * @param {boolean} [opts.enableThinking]  Per-request override for the
 *   chat template's `enable_thinking` variable. Sent as
 *   `chat_template_kwargs` so a single running model can toggle hybrid
 *   reasoning on/off without a server restart. Templates without the
 *   variable ignore it.
 */
async function chatUnmeasured({ messages, temperature, maxTokens, stop, tools, toolChoice, seed, enableThinking, responseFormat }, signal) {
  const port = requireRunning();
  const body = {
    messages,
    stream: false,
  };
  if (typeof temperature === "number") body.temperature = temperature;
  if (typeof maxTokens === "number") body.max_tokens = maxTokens;
  if (stop) body.stop = stop;
  if (tools) body.tools = tools;
  if (toolChoice) body.tool_choice = toolChoice;
  // A caller that parses the answer asks the server to hold it to JSON.
  if (responseFormat) body.response_format = responseFormat;
  body.seed = freshGenerationSeed();
  Object.assign(body, thinkingRequest(enableThinking));

  _inFlight++;
  try {
    const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      dispatcher: llamaFetchDispatcher,
      signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`llama-server /v1/chat/completions ${res.status}: ${text}`);
    }
    const json = await res.json();
    const message = json?.choices?.[0]?.message;
    if (message?.reasoning_content) {
      const joiner = createReasoningJoiner(activeSpec, { discard: discardsReasoning(enableThinking) });
      message.content = joiner.push(message.reasoning_content, message.content || "") + joiner.close();
    }
    return json;
  } finally {
    _inFlight = Math.max(0, _inFlight - 1);
  }
}

/**
 * Streaming chat completion. Invokes onChunk(text) per delta. Returns the
 * full concatenated text. The chunk shape from llama-server mirrors OpenAI's
 * Server-Sent Events — we strip `data: ` framing for the caller.
 */
async function chatStreamUnmeasured({ messages, temperature, maxTokens, stop, seed, enableThinking, returnMetadata = false }, onChunk, { signal } = {}) {
  const port = requireRunning();
  const body = {
    messages,
    stream: true,
  };
  if (returnMetadata) body.stream_options = { include_usage: true };
  if (typeof temperature === "number") body.temperature = temperature;
  if (typeof maxTokens === "number") body.max_tokens = maxTokens;
  if (stop) body.stop = stop;
  body.seed = freshGenerationSeed();
  Object.assign(body, thinkingRequest(enableThinking));

  _inFlight++;
  let buffer = "";
  let full = "";
  const metrics = collectCompletionMetrics();
  const reasoning = createReasoningJoiner(activeSpec, { discard: discardsReasoning(enableThinking) });
  // A stream cut inside reasoning still closes its block.
  const result = () => {
    const tail = reasoning.close();
    if (tail) { full += tail; onChunk?.(tail, null); }
    return returnMetadata ? { text: full, ...metrics.result() } : full;
  };
  try {
    const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
      dispatcher: llamaFetchDispatcher,
    });
    if (!res.ok || !res.body) {
      const text = await res.text().catch(() => "");
      throw new Error(`llama-server stream ${res.status}: ${text}`);
    }

    const decoder = new TextDecoder();
    const reader = res.body.getReader();

    while (true) {
      if (signal?.aborted) {
        console.log("[llama-server] chatStream aborted by signal");
        try { reader.cancel(); } catch {}
        break;
      }
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newlineIdx;
      while ((newlineIdx = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, newlineIdx).trim();
        buffer = buffer.slice(newlineIdx + 1);
        if (!line || !line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (payload === "[DONE]") return result();
        try {
          const parsed = JSON.parse(payload);
          const deltaObj = parsed.choices?.[0]?.delta ?? {};
          // Merge reasoning_content into the visible stream. With
          // `--reasoning-format none` everything already arrives in
          // `content`; this is a safety net for callers that override the
          // flag or for future llama-server defaults.
          const delta = reasoning.push(deltaObj.reasoning_content, deltaObj.content);
          metrics.observe(parsed, delta);
          if (delta) {
            full += delta;
            onChunk?.(delta, parsed);
          }
        } catch {
          // Ignore non-JSON keepalive lines
        }
      }
    }
    // Signal-aborted streams still carry the partial text accumulated so far.
    return result();
  } catch (err) {
    if (err.name === "AbortError" || signal?.aborted) {
      console.log("[llama-server] chatStream aborted, returning partial text");
      return result();
    }
    throw err;
  } finally {
    _inFlight = Math.max(0, _inFlight - 1);
  }
}

/**
 * Vision / multimodal chat. Takes an image (base64 or raw URL) and message.
 * Routed through /v1/chat/completions with an image_url content part, which
 * llama-server natively understands when started with --mmproj.
 */
async function chatVisionUnmeasured({ message, imageBase64, imageMime = "image/png", temperature, maxTokens }) {
  const port = requireRunning();
  if (!activeSpec?.mmprojPath) {
    throw new Error("Active model was not loaded with mmproj; vision is unavailable.");
  }
  const dataUrl = imageBase64.startsWith("data:")
    ? imageBase64
    : `data:${imageMime};base64,${imageBase64}`;

  const body = {
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: message ?? "Describe this image." },
          { type: "image_url", image_url: { url: dataUrl } },
        ],
      },
    ],
    stream: false,
  };
  if (typeof temperature === "number") body.temperature = temperature;
  if (typeof maxTokens === "number") body.max_tokens = maxTokens;
  Object.assign(body, thinkingRequest());

  _inFlight++;
  try {
    const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      dispatcher: llamaFetchDispatcher,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`llama-server vision ${res.status}: ${text}`);
    }
    const json = await res.json();
    return json.choices?.[0]?.message?.content ?? "";
  } finally {
    _inFlight = Math.max(0, _inFlight - 1);
  }
}

/**
 * Raw proxy for /v1/* — used by the OpenClaw/Hermes gateway so it can forward
 * whole requests (including tool_calls, json_mode, logprobs, etc.) without
 * re-implementing the OpenAI shape.
 *
 * @returns {Response} fetch Response, body may be a stream
 */
async function proxyRequestBody(subpath, { method = "GET", headers = {}, body = null, signal } = {}) {
  const port = requireRunning();
  const targetUrl = `http://127.0.0.1:${port}${subpath}`;
  const init = { method, headers, signal, dispatcher: llamaFetchDispatcher };
  if (body != null) init.body = typeof body === "string" ? body : JSON.stringify(body);
  const measured = method === 'POST' && ['/v1/chat/completions', '/v1/completions', '/v1/embeddings'].includes(subpath);
  let parameters = {};
  try { parameters = typeof body === 'string' ? JSON.parse(body) : body || {}; } catch { /* malformed request still reaches runtime */ }
  const finish = measured ? beginPerformanceSample('llm/proxy', parameters, activeSpec?.modelPath) : () => {};
  try {
    const response = await fetch(targetUrl, init);
    if (!measured) return response;
    if (!response.ok || !response.body) { finish(response.ok ? 'completed' : 'failed'); return response; }
    // End-to-end proxy timing ends when the caller consumes the body, not at headers.
    const reader = response.body.getReader();
    const stream = new ReadableStream({
      async pull(controller) {
        try {
          const { done, value } = await reader.read();
          if (done) { finish(signal?.aborted ? 'cancelled' : 'completed'); controller.close(); }
          else controller.enqueue(value);
        } catch (error) { finish(signal?.aborted ? 'cancelled' : 'failed'); controller.error(error); }
      },
      async cancel(reason) { finish('cancelled'); await reader.cancel(reason); },
    });
    return new Response(stream, { status: response.status, statusText: response.statusText, headers: response.headers });
  } catch (error) { finish(signal?.aborted ? 'cancelled' : 'failed'); throw error; }
}

// ─────────────────────────────────────────────────────────────────────────────
// Introspection
// ─────────────────────────────────────────────────────────────────────────────

export function getRuntimeState() {
  return { running: !!activeProcess, pid: activeProcess?.pid || null, port: activePort,
    phase: !activeProcess ? "stopped" : activeReady ? "ready" : "loading",
    inFlight: activeProcess ? _inFlight : 0 };
}

export function isRunning() {
  return !!activeProcess;
}

export function getActiveSpec() {
  if (!activeSpec) return null;
  return { ...activeSpec };
}

export function getActivePort() {
  return activePort;
}

export function getLastExitInfo() {
  return lastExitInfo;
}

/** Subscribe to child-process exits. Returns an unsubscribe function. */
export function onExit(listener) {
  exitListeners.add(listener);
  return () => exitListeners.delete(listener);
}

/**
 * Best-effort metrics from /slots + /props. Returns null if unavailable.
 */
export async function getMetrics() {
  const port = activePort;
  if (!port) return null;
  try {
    const [slotsRes, propsRes] = await Promise.all([
      fetch(`http://127.0.0.1:${port}/slots`, { signal: AbortSignal.timeout(1000) }),
      fetch(`http://127.0.0.1:${port}/props`, { signal: AbortSignal.timeout(1000) }),
    ]);
    const slots = slotsRes.ok ? await slotsRes.json() : null;
    const props = propsRes.ok ? await propsRes.json() : null;
    return { slots, props };
  } catch {
    return null;
  }
}

/** Tokenize the rendered chat template so code generation can reserve output reliably. */
async function countPromptTokensBody(messages) {
  const port = requireRunning();
  const post = async (endpoint, body) => {
    const response = await fetch(`http://127.0.0.1:${port}${endpoint}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), dispatcher: llamaFetchDispatcher, signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`Context preflight failed (${response.status}). Restart the local model server.`);
    return response.json();
  };
  const rendered = await post('/apply-template', { messages, add_generation_prompt: true, chat_template_kwargs: { enable_thinking: false } });
  if (typeof rendered.prompt !== 'string') throw new Error('The model server did not return a chat template.');
  const result = await post('/tokenize', { content: rendered.prompt, add_special: false, parse_special: true });
  if (!Array.isArray(result.tokens)) throw new Error('The model server did not return a token count.');
  return result.tokens.length;
}

// Instrument at the runtime boundary so UI and worker callers share measurements.
async function chatCoordinatedBody(options, signal) {
  const finish = beginPerformanceSample('llm/chat', { ...activeSpec, ...options, _distributed: !!activeSpec?.rpcPeers?.length }, activeSpec?.modelPath);
  try {
    const result = await chatUnmeasured(options, signal);
    finish(result.choices?.length ? 'completed' : 'failed', completionMetrics({ usage: result.usage, timings: result.timings }));
    return result;
  } catch (error) { finish(signal?.aborted ? 'cancelled' : 'failed'); throw error; }
}
async function chatStreamCoordinatedBody(options, onChunk, transport = {}) {
  const finish = beginPerformanceSample('llm/stream', { ...activeSpec, ...options, _distributed: !!activeSpec?.rpcPeers?.length }, activeSpec?.modelPath);
  try {
    const result = await chatStreamUnmeasured({ ...options, returnMetadata: true }, onChunk, transport);
    finish(transport.signal?.aborted ? 'cancelled' : result.finishReason ? 'completed' : 'interrupted', result);
    return options.returnMetadata ? result : result.text;
  } catch (error) { finish(transport.signal?.aborted ? 'cancelled' : 'failed'); throw error; }
}
async function chatVisionCoordinatedBody(options) {
  const finish = beginPerformanceSample('llm/vision', { ...activeSpec, ...options, _distributed: !!activeSpec?.rpcPeers?.length }, activeSpec?.modelPath);
  try { const result = await chatVisionUnmeasured(options); finish(result ? 'completed' : 'failed'); return result; }
  catch (error) { finish('failed'); throw error; }
}

// Retain the exact launch settings across temporary memory handoffs.
let suspendedLaunch = null;
let launchOptions = {};
export async function suspendForInference() {
  if (!isRunning()) return;
  suspendedLaunch = { ...getActiveSpec() };
  await stopModelBody();
}
async function restoreSuspendedModel() {
  if (!isRunning() && suspendedLaunch) await startModelCoordinatedBody(suspendedLaunch, launchOptions);
}
export function startModel(spec, options = {}) {
  return localInference.run('llm', async () => {
    const result = await startModelCoordinatedBody(spec, options);
    launchOptions = options;
    suspendedLaunch = { ...getActiveSpec() };
    return result;
  });
}
// A caller may pass `signal`: cancelling it drops the request from the queue or stops the generation.
export function chat({ signal, ...options }) {
  return localInference.run('llm', async () => { await restoreSuspendedModel(); return chatCoordinatedBody(options, signal); }, { signal });
}
export function chatStream(options, onChunk, transport = {}) {
  return localInference.run('llm', async () => { await restoreSuspendedModel(); return chatStreamCoordinatedBody(options, onChunk, transport); }, { signal: transport.signal });
}
export function chatVision(options) {
  return localInference.run('llm', async () => { await restoreSuspendedModel(); return chatVisionCoordinatedBody(options); });
}

export function stopModel(options = {}) {
  // Shutdown must still be able to interrupt work when the application exits.
  if (options.force) { suspendedLaunch = null; return stopModelBody(options); }
  return localInference.run('llm', async () => {
    suspendedLaunch = null;
    return stopModelBody(options);
  });
}
export function countPromptTokens(messages) {
  return localInference.run('llm', async () => {
    await restoreSuspendedModel();
    return countPromptTokensBody(messages);
  });
}
export async function proxyRequest(subpath, options = {}) {
  let deliver, fail;
  const responseReady = new Promise((resolve, reject) => { deliver = resolve; fail = reject; });
  const work = localInference.run('llm', async () => {
    await restoreSuspendedModel();
    const response = await proxyRequestBody(subpath, options);
    if (!response.body) { deliver(response); return; }
    const reader = response.body.getReader();
    let finish;
    const consumed = new Promise(resolve => { finish = resolve; });
    const abort = () => { void reader.cancel().then(finish, finish); };
    options.signal?.addEventListener('abort', abort, { once: true });
    if (options.signal?.aborted) abort();
    const stream = new ReadableStream({
      async pull(controller) {
        try {
          const { done, value } = await reader.read();
          if (done) { controller.close(); finish(); }
          else controller.enqueue(value);
        } catch (error) { controller.error(error); finish(); }
      },
      async cancel(reason) { try { await reader.cancel(reason); } finally { finish(); } },
    });
    deliver(new Response(stream, { status: response.status, statusText: response.statusText, headers: response.headers }));
    try { await consumed; } finally { options.signal?.removeEventListener('abort', abort); }
  }, { signal: options.signal });
  work.catch(fail);
  return responseReady;
}
