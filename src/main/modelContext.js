export const LOW_MTP_CONTEXT = 32768;
// The local vision model's context. A 3D review sends up to 2,116 image tokens (the
// projector's cap), the brief with the review checklist, and asks for 900 tokens
// back: past 4,096 for a long brief, which failed the review outright.
export const VISION_REVIEW_CONTEXT = 16384;
export function isQwen38LowMtp(filename) {
  return /^qwen3\.8-27b-turbofcfusion-735-882-here-uncen-neo-coder-max-low-mtp-(iq4_xs|q6_k)\.gguf$/i.test(filename || '');
}

// Inkling 2 Mini runtime profile, keyed by filename so every load path
// (picker, ensureModel, auto-reload) applies it.
// - Sampling: the publisher recommends temperature 1.0 with no truncation.
// - Its template has no `enable_thinking`; thinking is set by `reasoning_effort`
//   and written to a separate channel, so llama-server must split it out.
export function isInkling2(filename) {
  return /^inkling-2-mini-/i.test(filename || '');
}
export const INKLING2_RUNTIME = Object.freeze({
  parameters: 26.2e9,
  activeParameters: 5.4e9,
  isMoE: true,
  sampling: Object.freeze({ temperature: 1, topP: 1, topK: 0, minP: 0 }),
  reasoningFormat: 'auto',
  reasoningEffort: true,
  // Its cache, read from llama-server: 8 of its 48 cache slots attend over the whole
  // context (8 KV heads of 128 values, K and V), 32 KB a token at 16 bits; the other 40
  // keep a 1,024-token window, 240 MB whatever the context. The estimate for an MoE of
  // its size assumed 100 KB a token and gave Q4 16K on a 32 GB Mac, where 32K fits.
  kvBytesPerToken16: 32768,
  fixedCacheBytes: 240 * 1024 ** 2,
});
// Metal has no flash-attention kernel for the relative-position bias Inkling 2 adds to
// every attention call (llama.cpp turns it down in ggml-metal-device.m), so with flash
// attention on, each of its 48 attention passes per token ran on the CPU: Q2 and Q4 wrote
// 6.5 tokens/s and read a prompt at 51 on an M1 Max. Without it the bias joins the mask
// and stays on the GPU: 20 tokens/s and 154. A quantized V cache needs flash attention,
// so the cache is 16-bit, about 0.6 GB more at 32K. CUDA, ROCm and Vulkan run the bias
// inside flash attention and keep both.
const INKLING2_METAL_RUNTIME = Object.freeze({
  ...INKLING2_RUNTIME,
  flashAttention: false,
  kvCacheTypeK: undefined,
  kvCacheTypeV: undefined,
});
/** Inkling 2's profile on this platform: on a Mac, without flash attention. */
export function inkling2Runtime(platform = process.platform) {
  return platform === 'darwin' ? INKLING2_METAL_RUNTIME : INKLING2_RUNTIME;
}

// Qwen4 35B-A3B runtime profile (unsloth/Qwen4-35B-A3B-GGUF), keyed by filename.
// - The Engram n-gram table (per_layer_token_embd, the second shard) stays on
//   the CPU side, memory-mapped and read on demand: about 11.5 GB never enters
//   memory, so the Q4_K_XL weights fit a 32 GB Mac.
// - MTP draft heads are built in: draft-mtp with two draft tokens, the
//   publisher's recommended depth (three and four were slower).
// - Sampling is the publisher's thinking-mode recommendation.
export function isQwen4(filename) {
  return /^qwen4-35b-a3b-/i.test(filename || '');
}
export const QWEN4_RUNTIME = Object.freeze({
  parameters: 35e9,
  activeParameters: 3e9,
  isMoE: true,
  sampling: Object.freeze({ temperature: 1, topP: 0.95, topK: 20, minP: 0 }),
  loadMode: 'mmap',
  lazyMode: 'on',
  overrideTensor: 'per_layer_token_embd=CPU',
  // A 5-bit cache, the owner's setting for this model: a third of a 16-bit cache.
  kvCacheTypeK: 'q5_1',
  kvCacheTypeV: 'q5_1',
  // Only the first part (the weights) counts toward memory; the second is the Engram.
  residentParts: 1,
  specType: 'draft-mtp',
  specDraftNMax: 2,
  mtp: true,
  draftModel: null,
  isMultimodal: false,
  mmproj: null,
});

const GiB = 1024 ** 3;
// Qwen3.8-27B: 64 layers, one full-attention layer per four blocks,
// 4 KV heads × 256 dimensions. The recurrent state belongs in the scratch reserve.
// Source: Qwen/Qwen3.8-27B config.json and the publisher's architecture table.
export function qwen38ContextPlan(model, system, { platform = process.platform, arch = process.arch } = {}) {
  if (!/^qwen3\.8-27b-/i.test(model.filename || '')) return null;
  const unified = platform === 'darwin' && arch === 'arm64';
  const total = Number(system.ram) || 0;
  const available = Number(system.ramAvailable) || total;
  const vram = (Number(system.vram) || 0) * 1024 ** 2;
  const budget = unified ? total * .7 : vram ? Math.min(vram * .8, available * .8) : available * .8;
  const weights = Number(model.filesizeBytes) || 27e9 * .65;
  const cacheType = model.kvCacheTypeK === 'q8_0' && model.kvCacheTypeV === 'q8_0' ? 'q8_0' : 'f16';
  const bytesPerElement = cacheType === 'q8_0' ? 34 / 32 : 2;
  const kvBytesPerToken = 2 * 16 * 4 * 256 * bytesPerElement;
  const cacheBudget = Math.max(0, budget - weights - 2 * GiB) * .85;
  const capacity = Math.floor(cacheBudget / kvBytesPerToken);
  const requested = Math.min(Number(model.context) || 65536, isQwen38LowMtp(model.filename) ? LOW_MTP_CONTEXT : 262144);
  const context = [131072, 65536, 32768, 16384, 8192, 4096, 2048, 1024, 512].find(size => size <= capacity && size <= requested) || 512;
  return { context, capacity, kvBytesPerToken, cacheType, weights, unified };
}

// Qwen4 35B-A3B keeps a per-token cache in only 11 of its 41 layers: the full-attention
// layer of every four (attention.recurrent_layers, full_attention_interval = 4) and the
// MTP layer, each with 2 KV heads of 256 values plus a sparse-attention indexer of 4
// keys of 128. The 30 recurrent layers keep a fixed state per sequence, inside the
// compute reserve. Source: the GGUF's own qwen4exp.* metadata. The 4x KV compression
// those layers declare is not counted, so the estimate errs on the side of memory.
const QWEN4_CACHE_LAYERS = 11;
const QWEN4_KV_VALUES = 2 * 2 * 256;
// llama.cpp keeps 32 cache values in this many bytes, by type.
const CACHE_BLOCK_BYTES = { f16: 64, q8_0: 34, q5_1: 24, q5_0: 22, q4_1: 20, q4_0: 18 };
// Its weights: the expert tensors of its 41 layers weigh 21.94 GB together (0.49 to
// 0.59 GB a layer), and everything else in the first part 2.76 GB. Read from the GGUF.
const QWEN4_LAYERS = 41;
const QWEN4_EXPERT_BYTES = 21.94e9;
const QWEN4_SHARED_BYTES = 2.76e9;
// Metal lets the GPU of a 32 GB M1 Max hold 25.5 GB. All of Qwen4's weights there
// (24.7 GB) left no room for its cache and buffers: the first request failed with
// kIOGPUCommandBufferCallbackErrorOutOfMemory. Half of memory (15 layers on the CPU)
// fitted but read a prompt at 117 tokens/s and wrote 22. At 0.65 of memory, 5 layers
// stay on the CPU, the GPU holds 21.5 GB with 4 GB to spare, and Qwen4 reads at 320
// and writes 50. Media models are released before the LLM runs, so they need no share.
const QWEN4_GPU_WEIGHT_SHARE = 0.65;

/**
 * How many of Qwen4's layers keep their experts on the CPU (llama-server's
 * --n-cpu-moe counts from the first layer), so the weights left on the GPU fit its
 * share of memory. Memory is unified on a Mac: the experts stay memory-mapped, and
 * only where they are computed changes. 5 of 41 layers on a 32 GB Mac.
 */
export function qwen4CpuMoeLayers(system) {
  const total = Number(system.ram) || 0;
  const perLayer = QWEN4_EXPERT_BYTES / QWEN4_LAYERS;
  const expertsOnGpu = Math.max(0, total * QWEN4_GPU_WEIGHT_SHARE - QWEN4_SHARED_BYTES);
  return Math.max(0, Math.min(QWEN4_LAYERS, QWEN4_LAYERS - Math.floor(expertsOnGpu / perLayer)));
}
const QWEN4_INDEXER_BYTES = 4 * 128 * 2;
// The cache is the only memory a longer context adds, and it is given at most this
// share of the device's memory, so image, audio and video models keep their room.
const QWEN4_CACHE_SHARE = 1 / 16;

/**
 * Qwen4's context. Its weights are memory-mapped and loaded lazily (QWEN4_RUNTIME):
 * they stay in the system's file cache, paged in as the experts are used, and are not
 * held as a fixed share of memory. A plan that sets the whole weight file against a
 * share of memory finds no room on a 32 GB Mac and falls to 512 tokens, less than one
 * 3D scene's prompt. Here the context is what the cache costs inside a small share
 * of memory: 64K tokens on a 32 GB Mac with the q8_0 cache 3D loads it with.
 */
export function qwen4ContextPlan(model, system) {
  if (!isQwen4(model.filename)) return null;
  const total = Number(system.ram) || 0;
  // K and V each at their own type; one that is not known is counted at 16 bits.
  const half = type => (CACHE_BLOCK_BYTES[String(type || '').toLowerCase()] ?? 64) / 32;
  const cacheType = `${model.kvCacheTypeK || 'f16'}/${model.kvCacheTypeV || 'f16'}`;
  const bytesPerValue = (half(model.kvCacheTypeK) + half(model.kvCacheTypeV)) / 2;
  const kvBytesPerToken = Math.ceil(QWEN4_CACHE_LAYERS * (QWEN4_KV_VALUES * bytesPerValue + QWEN4_INDEXER_BYTES));
  const cacheBudget = total * QWEN4_CACHE_SHARE;
  const capacity = Math.floor(cacheBudget / kvBytesPerToken);
  const requested = Number(model.context) || 1048576;
  const context = [131072, 65536, 32768, 16384, 8192, 4096, 2048, 1024, 512].find(size => size <= capacity && size <= requested) || 512;
  return { context, capacity, kvBytesPerToken, cacheType, cacheBudget };
}

/**
 * What a key-value cache of the type a model is loaded with weighs next to the
 * 16-bit one the estimates below are calibrated on. llama.cpp keeps 32 values
 * in 34 bytes as q8_0 and in 18 as q4_0, against 64 as f16. A type that is not
 * known is counted at full weight.
 */
export function kvCacheShare(model = {}) {
  const share = type => ({ q8_0: 34 / 64, q4_0: 18 / 64, f32: 2 })[String(type || '').toLowerCase()] ?? 1;
  return (share(model.kvCacheTypeK) + share(model.kvCacheTypeV)) / 2;
}

const STANDARD_CONTEXTS = [131072, 65536, 32768, 16384, 8192, 4096, 2048, 1024, 512];

/**
 * The largest context a model can be loaded with inside the memory this device
 * can give it: what is left of the budget once the weights and the compute
 * reserve are taken, divided by what the cache costs for one token.
 *
 * The cost per token follows the cache type the model is loaded with. It used
 * to be counted at 16 bits whatever was asked, so a model loaded with a q8_0
 * cache (as 3D loads its model) was given half the context its memory held:
 * 16K where 32K fits, and a scene's prompt alone takes 12K.
 */
export function generalContextPlan(model, system, { platform = process.platform } = {}) {
  // For MoE models, activeParameters drives KV-cache sizing (only active params
  // contribute to attention). Total parameters drives weight-memory estimation
  // (all expert weights are loaded).
  const isMoE = !!(model.isMoE || model.activeParameters);
  const activeParams = model.activeParameters || model.parameters || 0;
  const totalParams = model.parameters || 0;
  const vramMB = system.vram || 0, vramGB = vramMB / 1024;
  const modelMaxCtx = model.context || 4096;
  const unified = platform === 'darwin' && vramMB === 0; // typical for Apple Silicon

  // On unified memory the "free" figure counts cached pages as in use, so the
  // budget is taken from total RAM with headroom. On discrete-VRAM systems free
  // memory is used, so host RAM the desktop needs is not filled.
  const ramTotalGB = (system.ram || 0) / GiB;
  const ramFreeGB = (system.ramAvailable || system.ram || 0) / GiB;
  const ramGB = unified ? ramTotalGB : ramFreeGB;
  const memBudgetGB = unified ? ramGB * 0.7 : vramGB > 0 ? Math.min(ramGB * 0.8, vramGB * 0.8) : ramGB * 0.8;

  // Weights: the file's own size when known, else bytes per parameter
  // (dense Q4_K_M about 0.55, MoE about 0.38).
  const modelWeightGB = model.filesizeBytes && model.filesizeBytes > 0
    ? model.filesizeBytes / 1e9
    : ((totalParams || activeParams) * (isMoE ? 0.38 : 0.55)) / 1e9;
  // Compute graphs and intermediate tensors; MoE routing needs a little more.
  const computeReserveGB = unified ? (isMoE ? 2.5 : 2.0) : 1.5;
  // A model that names its own cache (a windowed part of fixed size and a part that
  // grows with the context) is sized from it.
  const fixedCacheGB = (Number(model.fixedCacheBytes) || 0) * kvCacheShare(model) / 1e9;
  const availableForKvGB = Math.max(0, memBudgetGB - modelWeightGB - computeReserveGB - fixedCacheGB);

  // Bytes of cache per token at 16 bits, by active parameter count (calibrated:
  // 1.5B dense ~50KB, 3.8B ~96KB, 8B ~130KB, 14B ~200KB, 32B ~400KB). MoE
  // attention layers are shared, so their cache is about half a dense model's.
  const f16BytesPerToken = Number(model.kvBytesPerToken16) > 0 ? Number(model.kvBytesPerToken16) : (activeParams <= 2e9 ? 80_000 : activeParams <= 5e9 ? 120_000 : activeParams <= 10e9 ? 200_000 : activeParams <= 20e9 ? 320_000 : 500_000) * (isMoE ? 0.5 : 1);
  const cacheShare = kvCacheShare(model);
  const kvBytesPerToken = Math.round(f16BytesPerToken * cacheShare);

  // A 15% margin: a context can be created and inference still fail when the
  // runtime's own allocations exceed what is actually free.
  const capacity = availableForKvGB > 0 ? Math.floor((availableForKvGB * 0.85 * 1e9) / kvBytesPerToken) : 0;
  const baseCtx = STANDARD_CONTEXTS.find(size => capacity >= size) ?? 512;
  return { context: Math.min(modelMaxCtx, baseCtx), baseCtx, capacity, kvBytesPerToken, cacheShare, isMoE, activeParams, totalParams,
    ramGB, memBudgetGB, vramGB, modelWeightGB, availableForKvGB, modelMaxCtx, unified };
}

export function completionBudget(context, promptTokens, requested, reserve = 256) {
  const available = Math.floor(context - promptTokens - reserve);
  if (available < 512) throw new Error(`This prompt needs ${promptTokens.toLocaleString()} tokens but the loaded model has ${context.toLocaleString()} context tokens. Shorten the prompt or load a smaller model with more context.`);
  return { context, promptTokens, maxTokens: Math.min(Math.max(1, requested), available), available };
}
