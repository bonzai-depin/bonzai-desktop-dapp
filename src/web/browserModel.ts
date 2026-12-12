// The language model that runs in this browser (llama.cpp compiled to WebAssembly, on WebGPU where the
// browser has it). Ported from the bonzai.sh chat; src/web/browserChat.js is what the bridge talks to.
// Loaded on demand: nothing here is fetched until the visitor chooses to chat on this device.
import { LoggerWithoutDebug, Model, ModelManager, ModelValidationStatus, Wllama } from '@wllama/wllama';
import wasmUrl from '@wllama/wllama/esm/wasm/wllama.wasm?url';

export type LlamaStatus = 'idle' | 'unsupported' | 'remote-only' | 'ready' | 'loading' | 'error';

export type BrowserBudget = {
  supported: boolean;
  deviceMemoryGb: number;
  estimatedMemoryGb: number;
  maxBufferGb: number;
  adapterName: string;
  tier: 'compact' | 'balanced' | 'large';
  mobile: boolean;
  unsupportedReason?: string;
};

export type LlamaRuntimeState = {
  status: LlamaStatus;
  message: string;
  webgpu: boolean;
  runtimeUrl: string;
  modelUrl: string;
  budget: BrowserBudget;
  cachedRuntime?: string | null;
};

export type WebLlmModel = {
  id: string;
  family: 'qwen35' | 'qwen36' | 'gemma3' | 'llama' | 'smollm' | 'desktop';
  name: string;
  detail: string;
  filename: string;
  url: string;
  mmprojUrl?: string;
  size: string;
  disk: string;
  vram: string;
  requiredMemoryGb: number;
  nGpuLayers: number;
  tier: 0 | 1 | 2;
  tierLabel: string;
  recommended?: boolean;
  multimodal?: boolean;
  desktopOnly?: boolean;
  chatTemplate?: string;
};

type GenerateOptions = {
  prompt: string;
  /** The whole conversation, system turn included; used instead of `prompt` when given. */
  messages?: { role: 'system' | 'user' | 'assistant'; content: string }[];
  signal?: AbortSignal;
  model?: WebLlmModel;
  image?: {
    data: ArrayBuffer;
  };
  maxTokens?: number;
  temperature?: number;
  stop?: string | string[];
  presencePenalty?: number;
  frequencyPenalty?: number;
  systemPrompt?: string;
  onToken?: (token: string) => void;
  onStatus?: ProgressCallback;
};

type ProgressCallback = (message: string, percent?: number) => void;

const CHAT_ENGINE_VERSION = Wllama.getLibllamaVersion();
const CHAT_ENGINE_KEY = `bonzai-chat-engine-${CHAT_ENGINE_VERSION}`;
const DEFAULT_CONTEXT = 4096;
const COMPACT_CONTEXT = 3072;
const SMALL_VISION_CONTEXT = 4096;
const DEFAULT_BATCH = 128;
const DEFAULT_GENERATION_TOKENS = 1536;
const SAFE_GENERATION_TOKENS = 768;

export const RECOMMENDED_WEB_MODEL_ID = 'qwen35-web-4b-q4';

export const WEB_LLM_MODELS: WebLlmModel[] = [
  {
    id: 'qwen35-web-08b-q4-non-mtp',
    family: 'qwen35',
    name: 'Qwen 3.5 0.8B Vision Q4',
    detail: 'Fast BonzAI+ fallback with Qwen 3.5 text and image understanding.',
    filename: 'meetara-qwen3.5-0.8b-Q4_K_M.gguf',
    url: 'https://huggingface.co/meetara-lab/meetara-qwen3.5-0.8b-gguf/resolve/main/meetara-qwen3.5-0.8b-Q4_K_M.gguf',
    mmprojUrl: 'https://huggingface.co/meetara-lab/meetara-qwen3.5-0.8b-gguf/resolve/main/meetara-vl-qwen3.5-0.8b.gguf',
    size: '0.70 GB',
    disk: '0.70 GB',
    vram: '2 GB',
    requiredMemoryGb: 3,
    nGpuLayers: 999,
    tier: 0,
    tierLabel: 'Fast',
    multimodal: true,
  },
  {
    id: 'qwen35-web-2b-q4',
    family: 'qwen35',
    name: 'Qwen 3.5 2B Q4',
    detail: 'Stronger small Qwen model for modern WebGPU browsers.',
    filename: 'Qwen3.5-2B-Q4_K_M.gguf',
    url: 'https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/main/Qwen3.5-2B-Q4_K_M.gguf',
    size: '1.2 GB',
    disk: '1.2 GB',
    vram: '3 GB',
    requiredMemoryGb: 4,
    nGpuLayers: 999,
    tier: 0,
    tierLabel: 'Compact',
  },
  {
    id: 'qwen35-web-4b-q4',
    family: 'qwen35',
    name: 'Qwen 3.5 4B Vision Q4',
    detail: 'Higher-quality Qwen vision model for more accurate Live analysis.',
    filename: 'meetara-qwen3.5-4b-Q4_K_M.gguf',
    url: 'https://huggingface.co/meetara-lab/meetara-qwen3.5-4b-gguf/resolve/main/meetara-qwen3.5-4b-Q4_K_M.gguf',
    mmprojUrl: 'https://huggingface.co/meetara-lab/meetara-qwen3.5-4b-gguf/resolve/main/meetara-vl-qwen3.5-4b.gguf',
    size: '2.5 GB',
    disk: '3.1 GB',
    vram: '4 GB',
    requiredMemoryGb: 4,
    nGpuLayers: 999,
    tier: 0,
    tierLabel: 'Accurate',
    recommended: true,
    multimodal: true,
  },
  {
    id: 'gemma3-web-4b-q4',
    family: 'gemma3',
    name: 'Gemma 3 4B Q4',
    detail: 'Balanced fallback for compact browsers and integrated GPUs.',
    filename: 'gemma-3-4b-it-Q4_K_M.gguf',
    url: 'https://huggingface.co/unsloth/gemma-3-4b-it-GGUF/resolve/main/gemma-3-4b-it-Q4_K_M.gguf',
    size: '2.5 GB',
    disk: '2.5 GB',
    vram: '4 GB',
    requiredMemoryGb: 6,
    nGpuLayers: 999,
    tier: 0,
    tierLabel: 'Comfortable',
  },
  {
    id: 'llama32-web-3b-q4',
    family: 'llama',
    name: 'Llama 3.2 3B Instruct Q4',
    detail: 'Stable multilingual 3B fallback with mature llama.cpp GGUF support.',
    filename: 'Llama-3.2-3B-Instruct-Q4_K_M.gguf',
    url: 'https://huggingface.co/unsloth/Llama-3.2-3B-Instruct-GGUF/resolve/main/Llama-3.2-3B-Instruct-Q4_K_M.gguf',
    size: '2.0 GB',
    disk: '2.0 GB',
    vram: '4 GB',
    requiredMemoryGb: 4,
    nGpuLayers: 999,
    tier: 0,
    tierLabel: 'Stable',
  },
  {
    id: 'smollm3-web-3b-q4',
    family: 'smollm',
    name: 'SmolLM3 3B Q4',
    detail: 'Open 3B model with strong small-model behavior and llama.cpp GGUF support.',
    filename: 'SmolLM3-3B-Q4_K_M.gguf',
    url: 'https://huggingface.co/jc-builds/SmolLM3-3B-Instruct-GGUF/resolve/main/SmolLM3-3B-Q4_K_M.gguf',
    size: '1.8 GB',
    disk: '1.8 GB',
    vram: '4 GB',
    requiredMemoryGb: 4,
    nGpuLayers: 999,
    tier: 0,
    tierLabel: 'Open',
  },
  {
    id: 'bonzai-desktop',
    family: 'desktop',
    name: 'Full BonzAI model catalog',
    detail: 'Open the desktop app for larger GGUF and multimodal models.',
    filename: 'desktop-catalog',
    url: '',
    size: 'App',
    disk: 'App',
    vram: 'Local',
    requiredMemoryGb: 99,
    nGpuLayers: 0,
    tier: 2,
    tierLabel: 'Desktop',
    desktopOnly: true,
  },
];

let wllama: Wllama | null = null;
let loadedModelId: string | null = null;
let loadedModelUrl: string | null = null;
let loadedModelMmprojUrl: string | undefined;
let loadedModelTemplate: string | undefined;
let loadedModelMode: 'accelerated' | 'safe' | null = null;
let activeModelLoad: {
  key: string;
  promise: Promise<boolean>;
  callbacks: Set<ProgressCallback>;
} | null = null;
let activeGeneration: Promise<unknown> = Promise.resolve();
const modelManager = new ModelManager({
  allowOffline: true,
  parallelDownloads: 4,
  logger: LoggerWithoutDebug,
});

function navigatorWithGpu() {
  return navigator as Navigator & {
    gpu?: {
      requestAdapter: () => Promise<{
        requestAdapterInfo?: () => Promise<{ description?: string; vendor?: string; architecture?: string; device?: string }>;
        limits?: { maxBufferSize?: number; maxStorageBufferBindingSize?: number };
      } | null>;
    };
    deviceMemory?: number;
  };
}

function hasWebGpu() {
  return typeof navigator !== 'undefined' && !!navigatorWithGpu().gpu;
}

function hasWllamaWebGpu() {
  return hasWebGpu() && typeof WebAssembly !== 'undefined' && !!(WebAssembly as unknown as { Suspending?: unknown }).Suspending;
}

function browserProfile() {
  const nav = typeof navigator === 'undefined' ? undefined : navigator;
  const userAgent = nav?.userAgent || '';
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent);
  const ios = /iPhone|iPad|iPod/i.test(userAgent) || (nav?.platform === 'MacIntel' && (nav?.maxTouchPoints || 0) > 1);
  const safari = /^((?!chrome|android|crios|fxios|edgios).)*safari/i.test(userAgent);
  const embedded = /FBAN|FBAV|Instagram|Line\/|MicroMessenger|Twitter/i.test(userAgent);
  return { mobile, ios, safari, embedded };
}

function runtimeReady() {
  return typeof window !== 'undefined' && !!wllama;
}

function modelFitsBudget(model: WebLlmModel, budget: BrowserBudget) {
  return !model.desktopOnly && budget.supported && model.requiredMemoryGb <= budget.estimatedMemoryGb;
}

function modelKey(model: WebLlmModel) {
  return [model.id, model.url, model.mmprojUrl || '', model.chatTemplate || ''].join('|');
}

function isLoadedModel(engine: Wllama, model: WebLlmModel) {
  return loadedModelId === model.id
    && loadedModelUrl === model.url
    && loadedModelMmprojUrl === model.mmprojUrl
    && loadedModelTemplate === model.chatTemplate
    && engine.isModelLoaded();
}

function emitModelLoadProgress(callbacks: Set<ProgressCallback>, message: string, percent?: number) {
  callbacks.forEach((callback) => callback(message, percent));
}

function runGenerationSerial<T>(task: () => Promise<T>): Promise<T> {
  const run = activeGeneration.catch(() => undefined).then(task);
  activeGeneration = run.catch(() => undefined);
  return run;
}

function isNativeAbort(error: unknown) {
  return error instanceof Error && /Received abort signal from llama\.cpp|Operation aborted|Aborted\(|RuntimeError:\s*unreachable|unreachable/i.test(error.message);
}

function friendlyEngineError(error: unknown) {
  if (isNativeAbort(error)) {
    return 'The chat engine ran out of browser memory while answering. I reloaded it in safe mode, please retry your message.';
  }
  return error instanceof Error && error.message
    ? error.message
    : 'Chat engine failed to answer.';
}

function acceleratedLayers(model: WebLlmModel, budget: BrowserBudget) {
  if (model.family === 'qwen36') return 0;
  if (budget.maxBufferGb > 0 && budget.maxBufferGb < 1.5) return 0;
  if (budget.tier === 'compact') return 8;
  if (budget.tier === 'balanced') return 18;
  return model.nGpuLayers;
}

const DEFAULT_SYSTEM_PROMPT = 'You are BonzAI, a concise, helpful local AI assistant. Answer directly. Do not use <think> tags, reasoning, analysis, or any form of thinking out loud. Return only the final answer.';

function completionPrompt(prompt: string, image?: ArrayBuffer, systemPrompt?: string) {
  return [
    {
      role: 'system' as const,
      content: systemPrompt || DEFAULT_SYSTEM_PROMPT,
    },
    {
      role: 'user' as const,
      content: image
        ? [
            { type: 'text' as const, text: prompt },
            { type: 'image' as const, data: image },
          ]
        : prompt,
    },
  ];
}

function trimFinalCandidate(value: string) {
  return value
    .replace(/^```(?:\w+)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .replace(/^["“”']+|["“”']+$/g, '')
    .trim();
}

function isVisibleReasoningStart(value: string) {
  return /^\s*(?:[#>*_\-\s]*)?(?:thinking\s*process(?:\s*\[[^\]]+\])?|reasoning|analysis|plan|drafting\s+the\s+response|final\s+polish)\b[:\]]?/i.test(value)
    || /^\s*(?:\d+\.\s*)?(?:\*\*)?(?:analy[sz]e\s+the\s+request|deconstruct\s+the\s+input|determine\s+capabilities|drafting\s+the\s+response|final\s+polish)\b/i.test(value);
}

function stripConversationalPrefix(value: string): string {
  return value
    .replace(/^(?:great\s*!?\s*|awesome\s*!?\s*|sure\s*!?\s*|okay\s*!?\s*|okay,\s*let\s+me\s+|i\s+understand\s+this\s+is\s+frustrating\s*\.?\s*|let\s+me\s+help\s+you(?:\s+understand\s+this\s+clearly)?\s*\.?\s*|imagine\s+you'?re\s*|here'?s\s+|closing:?\s*|question!?\s*)/i, '')
    .trim();
}

function isReasoningLine(value: string) {
  const line = value.trim().replace(/^[-*•\d.\s]+/, '').replace(/^\*\*|\*\*$/g, '').trim();
  if (!line) return true;
  // System prompt leaks
  if (/you are bonzai/i.test(line)) return true;
  if (/(?:composing a timestamped|inspect only the pixels|do not infer from|contact sheet has|visible OCR text|narrating to someone|fast live timeline cue|specific format|specific type of response|provided context)/i.test(line)) return true;
  // Prompt instruction fragments the model parrots back
  if (/(?:likely subtype|use this vocabulary|focus on:|write one complete|never write a list|never use pipe|never dump raw|compose a natural|describe what is actually|describe the most important|viewer is asking|user is asking|asking for a specific|based on their emotional state|write a fast live commentary)/i.test(line)) return true;
  // Pure conversational filler (no scene content after prefix)
  const stripped = stripConversationalPrefix(line);
  if (!stripped && /^(great|awesome|sure|okay|imagine|closing|question)/i.test(line)) return true;
  return /^(thinking\s*process|reasoning|analysis|plan|final\s+polish|analy[sz]e\s+the\s+request|deconstruct\s+the\s+input|determine\s+capabilities|drafting\s+the\s+response|let'?s\b|looks?\s+good\b|actually\b|wait\b|one\s+more\s+thing\b|okay,\s*proceeding|proceeding\b|i\s+(?:will|need|should|can'?t|cannot)\b|since\s+i\b|the\s+prompt\b|the\s+instruction\b|this\s+means\b|return\s+the\s+final\b|make\s+(?:sure|it)\b|goal\b|issue\b|solution\b|draft\s*\d*\b|must\s+not\b|is\s+crucial\b|important\b|note\b|remember\b|key\s+point\b)/i.test(line);
}

function cleanReasoningBlock(value: string) {
  const lines = value
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => !isReasoningLine(line))
    .map((line) => stripConversationalPrefix(line) || line);
  return trimFinalCandidate(lines.join(' ').replace(/\s+/g, ' '));
}

function isUsefulFinalCandidate(value: string) {
  if (value.length < 2) return false;
  if (!/[a-z0-9]/i.test(value)) return false;
  if (isVisibleReasoningStart(value) || isReasoningLine(value)) return false;
  if (/\b(?:the prompt says|the instruction says|thinking process|hidden reasoning|markdown artifacts?|final replacement text only|must not output|is crucial|do not show|do not include|do not use|viewer is asking|user is asking|specific format|specific type of response|fast live timeline cue|provided context|based on their emotional state)\b/i.test(value)) return false;
  // System prompt leaks and conversational filler
  if (/you are bonzai/i.test(value)) return false;
  if (/\b(?:great\s*!|i understand this is frustrating|let me help|composing a timestamped|inspect only the pixels|contact sheet has|narrating to someone|direct specific response)\b/i.test(value)) return false;
  return true;
}

function extractFinalCandidateFromReasoning(value: string) {
  const quotedCandidates = Array.from(value.matchAll(/["“]([^"”]{2,2400})["”]/g))
    .map((match) => trimFinalCandidate(match[1] || ''))
    .filter(isUsefulFinalCandidate);
  if (quotedCandidates.length) return quotedCandidates.at(-1) || '';

  const completionMarker = /\.cw\b/i;
  const markerIndex = value.search(completionMarker);
  if (markerIndex >= 0) {
    const tail = trimFinalCandidate(value.slice(markerIndex).replace(/^\.cw\b/i, ''));
    if (isUsefulFinalCandidate(tail)) return tail;
  }

  const blocks = value
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map(cleanReasoningBlock)
    .filter(isUsefulFinalCandidate);
  return blocks.at(-1) || '';
}

/**
 * An answer that opens with a visible reasoning header ("Thinking Process:") is a small model thinking out loud:
 * its final answer is taken from the end. Any other answer is the model's own words and is never edited.
 */
function stripVisibleReasoning(value: string) {
  const text = value.replace(/\r\n/g, '\n').trimStart();
  return isVisibleReasoningStart(text) ? extractFinalCandidateFromReasoning(text) : text;
}

function stripReasoningTags(value: string) {
  // Closed reasoning blocks, then one still open while it streams, then stray tags.
  let result = value.replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '');
  result = result.replace(/<think\b[^>]*>[\s\S]*/gi, '');
  result = result.replace(/<\/?(think|thought|reasoning|analysis|reflection)>/gi, '').trimStart();
  return stripVisibleReasoning(result).trimStart();
}

function extractChunkText(chunk: unknown) {
  if (typeof chunk === 'string') return chunk;
  if (!chunk || typeof chunk !== 'object') return '';
  const record = chunk as Record<string, unknown>;
  const choices = Array.isArray(record.choices) ? record.choices : [];
  const choice = choices[0] as Record<string, unknown> | undefined;
  const delta = typeof choice?.delta === 'object' && choice.delta
    ? choice.delta as Record<string, unknown>
    : undefined;
  const message = choice?.message as Record<string, unknown> | undefined;
  return [
    delta?.content,
    typeof choice?.delta === 'string' ? choice.delta : undefined,
    message?.content,
    choice?.content,
    choice?.text,
    record.content,
    record.response,
    record.text,
  ].find((value): value is string => typeof value === 'string' && value.length > 0) || '';
}

function emitCleanDelta(nextRaw: string, emitted: { text: string }, onToken?: (token: string) => void) {
  const nextClean = stripReasoningTags(nextRaw);
  if (!nextClean.startsWith(emitted.text)) {
    emitted.text = nextClean;
    return;
  }
  const delta = nextClean.slice(emitted.text.length);
  if (delta) onToken?.(delta);
  emitted.text = nextClean;
}

async function makeWllama() {
  if (wllama) return wllama;
  wllama = new Wllama(
    { default: wasmUrl },
    {
      allowOffline: true,
      parallelDownloads: 4,
      suppressNativeLog: true,
      logger: LoggerWithoutDebug,
      modelManager,
    }
  );
  window.localStorage.setItem(CHAT_ENGINE_KEY, 'ready');
  return wllama;
}

async function resetWllama() {
  if (wllama) {
    await wllama.exit().catch(() => undefined);
  }
  wllama = null;
  loadedModelId = null;
  loadedModelUrl = null;
  loadedModelMmprojUrl = undefined;
  loadedModelTemplate = undefined;
  loadedModelMode = null;
}

async function cachedModelOrDownload(model: WebLlmModel, loadParams: Parameters<ModelManager['downloadModel']>[1]) {
  const source = model.mmprojUrl
    ? { url: model.url, mmprojUrl: model.mmprojUrl }
    : { url: model.url };
  const cached = await exactCachedModel(model);
  if (cached) return { model: cached, cacheHit: true };
  return { model: await modelManager.downloadModel(source, loadParams), cacheHit: false };
}

async function exactCachedModel(model: WebLlmModel) {
  try {
    const cachedFiles = await modelManager.cacheManager.list();
    const cached = new Model(modelManager, model.url, model.mmprojUrl, cachedFiles);
    return cached.validate() === ModelValidationStatus.VALID ? cached : null;
  } catch {
    return null;
  }
}

async function loadModel(engine: Wllama, model: WebLlmModel, budget: BrowserBudget, mode: 'accelerated' | 'safe', onProgress?: ProgressCallback) {
  let loadingCachedModel = false;
  const compact = budget.estimatedMemoryGb <= 4;
  const loadParams = {
    n_ctx: mode === 'safe' ? SMALL_VISION_CONTEXT : compact ? COMPACT_CONTEXT : DEFAULT_CONTEXT,
    n_batch: mode === 'safe' || compact ? 64 : DEFAULT_BATCH,
    n_threads: Math.max(1, Math.min(mode === 'safe' ? 3 : 6, navigator.hardwareConcurrency || 4)),
    n_gpu_layers: mode === 'safe' ? 0 : acceleratedLayers(model, budget),
    flash_attn: mode !== 'safe',
    chat_template: model.chatTemplate,
    jinja: true,
    reasoning: false,
    default_template_kwargs_keys: ['enable_thinking'],
    default_template_kwargs_vals: [false],
    progressCallback: ({ loaded, total }: { loaded: number; total: number }) => {
      const percent = total > 0 ? Math.min(99, Math.round((loaded / total) * 100)) : undefined;
      onProgress?.(loadingCachedModel ? 'Loading Model...' : 'Downloading Model...', percent);
    },
    useCache: true,
  };
  const cached = await cachedModelOrDownload(model, loadParams);
  loadingCachedModel = true;
  await engine.loadModel(cached.model, loadParams);
}

export const llamaWebGpuService = {
    models() {
      return WEB_LLM_MODELS;
    },

    recommendedModel() {
      return WEB_LLM_MODELS.find((model) => model.id === RECOMMENDED_WEB_MODEL_ID) || WEB_LLM_MODELS[0];
    },

    async selectModel(preferredId?: string) {
      const budget = await this.budget();
      const preferred = preferredId
        ? WEB_LLM_MODELS.find((model) => model.id === preferredId)
        : undefined;
      if (preferred && modelFitsBudget(preferred, budget)) return preferred;

      const recommended = this.recommendedModel();
      if (modelFitsBudget(recommended, budget)) return recommended;

      return WEB_LLM_MODELS.find((model) => modelFitsBudget(model, budget))
        || recommended;
    },

    async budget(): Promise<BrowserBudget> {
    const profile = browserProfile();
    const unsupportedReason = profile.ios || profile.safari
      ? 'Local browser inference is not available on iOS browsers yet. Chrome and Brave on iOS use the same WebKit engine as Safari, which is missing the WebAssembly integration this chat engine needs. You can still use BonzAI Web for wallet, dataset, and desktop workflows.'
      : profile.embedded
        ? 'Open this page in a full browser before preparing the chat engine.'
        : undefined;

    if (unsupportedReason) {
      return {
        supported: false,
        deviceMemoryGb: 0,
        estimatedMemoryGb: 0,
        maxBufferGb: 0,
        adapterName: profile.ios || profile.safari ? 'Mobile Safari' : 'Embedded browser',
        tier: 'compact',
        mobile: profile.mobile,
        unsupportedReason,
      };
    }

    if (!hasWllamaWebGpu()) {
      return {
        supported: false,
        deviceMemoryGb: 0,
        estimatedMemoryGb: 0,
        maxBufferGb: 0,
        adapterName: 'Unavailable',
        tier: 'compact',
        mobile: profile.mobile,
        unsupportedReason: hasWebGpu()
          ? 'This browser exposes acceleration, but is missing the WebAssembly integration required by the chat engine.'
          : 'This browser does not expose the accelerator API needed by the chat engine.',
      };
    }

    const nav = navigatorWithGpu();
    const adapter = await nav.gpu?.requestAdapter();
    const info = await adapter?.requestAdapterInfo?.().catch(() => null);
    const deviceMemoryGb = nav.deviceMemory || 8;
    const maxBufferGb = Number(adapter?.limits?.maxBufferSize || 0) / (1024 ** 3);
    const estimatedMemoryGb = profile.mobile
      ? Math.max(2, Math.min(4, Math.floor(deviceMemoryGb * 0.5) || 3))
      : Math.max(4, Math.min(24, Math.floor(deviceMemoryGb * 0.75) || 6));
    const adapterName = [info?.vendor, info?.architecture, info?.device || info?.description].filter(Boolean).join(' ') || 'Browser accelerator';
    const tier = estimatedMemoryGb >= 16 ? 'large' : estimatedMemoryGb >= 8 ? 'balanced' : 'compact';

    return {
      supported: true,
      deviceMemoryGb,
      estimatedMemoryGb,
      maxBufferGb,
      adapterName,
      tier,
      mobile: profile.mobile,
    };
  },

  async modelFits(model: WebLlmModel) {
    return modelFitsBudget(model, await this.budget());
  },

  async inspectModel(model: WebLlmModel) {
    if (model.desktopOnly || !model.url) return false;
    return !!(await exactCachedModel(model)) || loadedModelId === model.id;
  },

    isModelLoaded(model: WebLlmModel) {
      return !!wllama && isLoadedModel(wllama, model);
    },

    async ensureModel(model: WebLlmModel, onProgress?: ProgressCallback): Promise<boolean> {
      if (model.desktopOnly || !model.url) return false;
      const key = modelKey(model);

      if (activeModelLoad) {
        if (activeModelLoad.key === key) {
          if (onProgress) activeModelLoad.callbacks.add(onProgress);
          try {
            return await activeModelLoad.promise;
          } finally {
            if (onProgress) activeModelLoad.callbacks.delete(onProgress);
          }
        }
        await activeModelLoad.promise.catch(() => undefined);
        return this.ensureModel(model, onProgress);
      }

      const callbacks = new Set<ProgressCallback>();
      if (onProgress) callbacks.add(onProgress);
      const progress = (message: string, percent?: number) => {
        emitModelLoadProgress(callbacks, message, percent);
      };

      const promise = (async () => {
        const budget = await this.budget();
        if (!modelFitsBudget(model, budget)) {
          progress(`${model.name} needs more browser memory than this device reports. Trying a smaller model may work.`);
          return false;
        }

        const engine = await makeWllama();
        if (isLoadedModel(engine, model)) {
          progress('Model ready.', 100);
          return true;
        }

        progress('Preparing Model...', 3);
        if (engine.isModelLoaded()) await engine.exit();

        try {
          await loadModel(engine, model, budget, 'accelerated', progress);
          loadedModelId = model.id;
          loadedModelUrl = model.url;
          loadedModelMmprojUrl = model.mmprojUrl;
          loadedModelTemplate = model.chatTemplate;
          loadedModelMode = 'accelerated';
          progress('Model ready.', 100);
          return true;
        } catch (error) {
          if (!isNativeAbort(error)) {
            loadedModelId = null;
            loadedModelUrl = null;
            loadedModelMmprojUrl = undefined;
            loadedModelTemplate = undefined;
            loadedModelMode = null;
            throw error;
          }
          progress('Browser memory was tight. Retrying in safe mode...', 4);
          await resetWllama();
          const safeEngine = await makeWllama();
          await loadModel(safeEngine, model, budget, 'safe', progress);
          loadedModelId = model.id;
          loadedModelUrl = model.url;
          loadedModelMmprojUrl = model.mmprojUrl;
          loadedModelTemplate = model.chatTemplate;
          loadedModelMode = 'safe';
          progress('Model ready.', 100);
          return true;
        }
      })().finally(() => {
        if (activeModelLoad?.promise === promise) activeModelLoad = null;
      });

      activeModelLoad = { key, promise, callbacks };
      return promise;
    },

  state(): LlamaRuntimeState {
    const webgpu = hasWllamaWebGpu();
    return {
      status: webgpu ? 'idle' : 'unsupported',
      message: webgpu ? 'Chat engine can be prepared in this browser.' : 'The chat engine is not available in this browser.',
      webgpu,
      runtimeUrl: wasmUrl,
      modelUrl: this.recommendedModel().url,
      cachedRuntime: runtimeReady() ? wasmUrl : null,
      budget: {
        supported: webgpu,
        deviceMemoryGb: 0,
        estimatedMemoryGb: webgpu ? 6 : 0,
        maxBufferGb: 0,
        adapterName: webgpu ? 'Browser accelerator' : 'Unavailable',
        tier: 'compact',
        mobile: false,
        unsupportedReason: webgpu ? undefined : 'This browser does not expose the accelerator API needed by the chat engine.',
      },
    };
  },

  async ensureRuntime(onProgress?: ProgressCallback): Promise<LlamaRuntimeState> {
    const budget = await this.budget();
    if (!budget.supported) {
      return {
        status: budget.mobile ? 'remote-only' : 'unsupported',
        message: budget.unsupportedReason || 'The chat engine is not available in this browser. Use a current Chromium browser with acceleration enabled.',
        webgpu: false,
        runtimeUrl: wasmUrl,
        modelUrl: this.recommendedModel().url,
        cachedRuntime: null,
        budget,
      };
    }

    try {
      onProgress?.('Preparing chat engine...', 18);
      await makeWllama();
      onProgress?.('Chat engine ready.', 100);
      return {
        status: 'ready',
        message: 'Chat engine ready.',
        webgpu: true,
        runtimeUrl: wasmUrl,
        modelUrl: this.recommendedModel().url,
        cachedRuntime: wasmUrl,
        budget,
      };
    } catch (error) {
      return {
        status: budget.mobile ? 'remote-only' : 'error',
        message: error instanceof Error ? error.message : 'Chat engine failed to start.',
        webgpu: true,
        runtimeUrl: wasmUrl,
        modelUrl: this.recommendedModel().url,
        cachedRuntime: null,
        budget,
      };
    }
  },

  async inspect(): Promise<LlamaRuntimeState> {
    const budget = await this.budget();
    if (!budget.supported) {
      return {
        status: 'unsupported',
        message: budget.unsupportedReason || 'The chat engine is not available. Use a current Chromium browser with acceleration enabled.',
        webgpu: false,
        runtimeUrl: wasmUrl,
        modelUrl: this.recommendedModel().url,
        cachedRuntime: null,
        budget,
      };
    }

    return {
      status: runtimeReady() || window.localStorage.getItem(CHAT_ENGINE_KEY) ? 'ready' : 'idle',
      message: runtimeReady() ? 'Chat engine ready.' : 'First-time setup will prepare the chat engine and model weights.',
      webgpu: true,
      runtimeUrl: wasmUrl,
      modelUrl: this.recommendedModel().url,
      cachedRuntime: runtimeReady() ? wasmUrl : null,
      budget,
    };
  },

    async generate({ prompt, messages, signal, model, image, maxTokens, temperature, stop, presencePenalty, frequencyPenalty, systemPrompt, onToken, onStatus }: GenerateOptions) {
      return runGenerationSerial(async () => {
        const selectedModel = model || this.recommendedModel();
        const runtime = await this.ensureRuntime(onStatus);
        if (runtime.status !== 'ready') {
          throw new Error(runtime.message || 'Chat engine is not ready. Run first-time setup before sending a message.');
        }

        let ready = false;
        try {
          ready = await this.ensureModel(selectedModel, onStatus);
        } catch (error) {
          throw new Error(friendlyEngineError(error));
        }
        if (!ready) {
          throw new Error(`${selectedModel.name} cannot be loaded in this browser. Try a smaller model.`);
        }

        const runChatCompletion = async () => {
          const engine = await makeWllama();
          if (image && !engine.supportInputModality('image')) {
            throw new Error('The model loaded without vision support. Reload BonzAI+ so the vision projector can be paired with the model.');
          }
          let rawText = '';
          const emitted = { text: '' };
          const stream = await engine.createChatCompletion({
            messages: messages?.length ? messages : completionPrompt(prompt, image?.data, systemPrompt),
            abortSignal: signal,
            model: selectedModel.name,
            max_tokens: maxTokens || (loadedModelMode === 'safe' ? SAFE_GENERATION_TOKENS : DEFAULT_GENERATION_TOKENS),
            temperature: temperature ?? 0.65,
            stop,
            presence_penalty: presencePenalty,
            frequency_penalty: frequencyPenalty,
            stream: true,
            onData: () => undefined,
          });

          for await (const chunk of stream) {
            const delta = extractChunkText(chunk);
            if (delta) {
              rawText += delta;
              emitCleanDelta(rawText, emitted, onToken);
            }
          }

          return stripReasoningTags(rawText);
        };

        try {
          return await runChatCompletion();
        } catch (error) {
          // Clear stale state so ensureModel inside the retry doesn't skip reload
          loadedModelId = null;
          loadedModelUrl = null;
          loadedModelMmprojUrl = undefined;
          loadedModelTemplate = undefined;
          loadedModelMode = null;
          await resetWllama();
          const safeEngine = await makeWllama();
          const budget = await this.budget();
          try {
            await loadModel(safeEngine, selectedModel, budget, 'safe', onStatus);
            loadedModelId = selectedModel.id;
            loadedModelUrl = selectedModel.url;
            loadedModelMmprojUrl = selectedModel.mmprojUrl;
            loadedModelTemplate = selectedModel.chatTemplate;
            loadedModelMode = 'safe';
          } catch {
            throw new Error(friendlyEngineError(error));
          }
          try {
            return await runChatCompletion();
          } catch (retryError) {
            throw new Error(friendlyEngineError(retryError));
          }
        }
      });
    },

  async setupComplete(model: WebLlmModel) {
    const budget = await this.budget();
    return budget.supported && await this.inspectModel(model);
  },

  async resetEngine() {
    await resetWllama();
  },

  async resetModels() {
    await resetWllama();
    activeModelLoad = null;
    await modelManager.clear();
    window.localStorage.removeItem(CHAT_ENGINE_KEY);
  },
};
