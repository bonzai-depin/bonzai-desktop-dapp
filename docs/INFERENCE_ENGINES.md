# BonzAI inference engines and `bonzai-*` kernels

**Status: decided, not started (2026-12-07).** Nothing below is implemented. Today every local language model runs on llama.cpp's `llama-server`, managed by `src/services/llamaServer.manager.js`. This page is the agreed design for when the work begins; update it as parts land and remove what turns out wrong.

## Goal

The fastest local inference for every model BonzAI ships, measured on the user's own hardware, without losing a feature BonzAI depends on.

BonzAI runs two modes behind the same local OpenAI-compatible port:

- **General mode:** llama.cpp. It serves every model, on every operating system and GPU backend, with every feature. It is never removed.
- **Fast mode:** `bonzai-engine`, built from `bonzai-*` kernels, one code path per model architecture and hardware family. It serves a request only when it has passed the gates below for that model on that machine and supports everything the request needs. Anything else goes to general mode, without the caller knowing.

[qwengine](https://github.com/satellitedown/qwengine) (Apache-2.0) is the reference for what fast mode should feel like: one architecture on one GPU family, weights resident in GPU memory, kernels specialised to the model's exact shapes, CUDA graphs for decoding, and speculation that keeps several drafted tokens per step. BonzAI generalises that to every architecture in its catalog and keeps what qwengine leaves out.

## Layers

| Layer | Where | Responsibility |
| --- | --- | --- |
| Kernels | One GitHub repository per kernel, `bonzai-depin/bonzai-<kernel>` | One operation, every hardware target, its own tests and benchmarks |
| Engine | `bonzai-depin/bonzai-engine` | Shared runtime, one model definition per architecture, the OpenAI-compatible server |
| Comparison | `bonzai-depin/bonzai-bench` | The public cross-engine benchmark that decides what "fastest" means |
| Desktop | This repository | Choosing the engine per request, the gates, downloads, fallback |

Kernels know nothing about models. The engine knows nothing about BonzAI. BonzAI knows only the engine's capability manifest and its port.

## Kernel repositories

| Repository | Operation | Architectures that need it | Starting points on the [kernels hub](https://huggingface.co/kernels) |
| --- | --- | --- | --- |
| `bonzai-attention` | Prefill and decode attention over a paged KV cache: GQA/MQA, sliding window, interleaved local/global layers, attention sinks, chunked attention, soft-capping, gated output | All except Mamba-only layers | `flash-attn2/3/4`, `paged-attention`, `metal-flash-sdpa`, `aiter-flash-attn` |
| `bonzai-mla` | Multi-head latent attention, with the absorbed form for decoding | DeepSeek-style models | `flash-mla` |
| `bonzai-gated-delta-net` | Gated DeltaNet: chunked prefill and recurrent decode of its state | Qwen3.5/3.6 line | `ggml-gated-delta-net`, `Atlas-Inference/gdn`, `fla` |
| `bonzai-mamba` | Mamba-2 selective scan: chunked prefill and single-step decode | Nemotron hybrids | `mamba-ssm` |
| `bonzai-conv1d` | Causal short convolution with carried state | Gated DeltaNet and Mamba layers | `causal-conv1d` |
| `bonzai-gemm` | Quantized dense matrix multiply and matrix-vector: NVFP4, MXFP4, FP8 per row and per block, INT8, grouped INT4, and the GGUF formats BonzAI already downloads (q2/q4/q8 tiers) | All | `nvfp4-dense-gemm`, `finegrained-fp8`, `ggml-quantization`, `mlx-quantization-metal-kernels` |
| `bonzai-moe` | Expert routing (softmax, sigmoid, grouped top-k), token permutation, grouped GEMM in the `bonzai-gemm` formats, shared-expert fusion | All MoE models | `megablocks`, `scattermoe`, `deep-gemm`, `nvfp4-moe`, `gpt-oss-metal-kernels` |
| `bonzai-fused` | RMSNorm and LayerNorm, rotary variants (NeoX, YaRN, partial, multimodal), SwiGLU/GeGLU, residual add, and their fusions | All | `rmsnorm`, `rotary`, `activation`, `liger-kernels` |
| `bonzai-kv` | Paged KV writes, KV quantization, prefix copy, snapshots of recurrent state for hybrid models | All | `paged-attention` |
| `bonzai-sampling` | Penalties, top-k/top-p/min-p, applying a grammar mask, speculative verification (greedy and stochastic acceptance) | All | None seen on the hub |

A kernel taken from the hub is ported into its `bonzai-*` repository under that kernel's own licence, with the origin recorded in `NOTICE`. The hub ships kernels as PyTorch ops with no documented C++ loader, so BonzAI does not load them from the hub at runtime. It compiles their source into its own repositories.

### Catalog coverage

The 49 entries in `LLM_BASE_MODELS` (`src/skills/flagship.js`) fall into these architectures. Rows marked *check* were assigned from knowledge of the models, not from their config files; confirm each against the model's `config.json` before writing its definition.

| Architecture | Catalog models | Count |
| --- | --- | --- |
| Hybrid Gated DeltaNet with gated attention, dense and MoE | Qwen3.5 0.8B–397B, Qwen3.5 9B DeepSeek V4 Flash, Qwen3.6 27B/35B, Qwen3.8 ×2, Qwen3 Coder Next | 14 |
| Dense GQA | Llama 3.1 8B, Ministral 3B/8B/14B, Mistral Small 3.2, Devstral Small 2, NemoMix 12B, Hermes 4 14B, Phi-4 Mini, Qwen3 1.7B draft, Qwen2.5-VL 7B/32B, Nanbeige 4.1 3B | 13 |
| MoE with sinks, sliding or chunked attention | GPT-OSS 20B/120B, Llama 4 Scout/Maverick, MiniMax M2.5/M2.7 | 6 |
| MLA with MoE | Kimi K2.5/K2.6, GLM 4.7 Flash (*check*), GLM 5.1/5.2 (*check*) | 5 |
| Gemma interleaved local/global | Gemma 3 1B/12B, Gemma 4 31B, Gemma 4 21B A4B | 4 |
| Mamba-2 hybrid | Nemotron 3 Nano 4B / 30B A3B | 2 |
| Diffusion language model | DiffusionGemma 26B A4B | 1, stays in general mode |
| Not identified | Inkling 2 Mini, Ornith 1.0 9B/35B, MiniMax M3 | 4, *check* |

## The kernel repository contract

Every `bonzai-*` kernel repository has the same shape, so tooling, CI and reviews are written once:

```text
bonzai-<kernel>/
  include/bonzai/<kernel>.h   stable C ABI: plain structs, explicit dtypes and strides, a stream argument, error codes
  src/cuda/                   one file per specialised shape where it pays, generated from shapes.toml
  src/metal/
  src/rocm/
  src/reference/              plain, slow, obviously correct implementation used by the tests
  shapes.toml                 the exact shapes of every catalog model that uses the kernel
  tests/                      each backend against the reference, tolerance set per dtype
  bench/                      isolated timings per shape, written as JSON
  torch-ext/ + build.toml     the same kernel as a PyTorch op, built with Hugging Face kernel-builder
  CMakeLists.txt              the primary build, on Linux, Windows and macOS
  LICENSE (Apache-2.0), NOTICE, CARD.md
```

- **One source, two consumers.** The engine links the C ABI as a static library. `torch-ext/` exposes the same code to PyTorch, so the Flask image, video and audio pipelines (`src/server/diffuser.py`) can use the kernels through `kernels.get_kernel`, and the kernel can be published to the Hugging Face hub.
- **CMake is the primary build.** kernel-builder needs Nix and documents no Windows support, so it builds only the PyTorch variant.
- **Specialisation is generated, not hand-copied.** `shapes.toml` comes from the catalog. A model added to `LLM_BASE_MODELS` adds its shapes, and CI fails until every kernel it needs has them.
- **Versioning.** Semantic version tags. The C ABI changes only on a major version. The engine pins exact versions in a lockfile; the hub variant uses the matching `v<major>` branch.
- **Hardware targets.**
  - NVIDIA: Ampere, Ada, Hopper and Blackwell, one codebase with per-architecture paths, so FP4 and FP8 use native instructions where the GPU has them.
  - Apple: M-series GPUs through Metal.
  - AMD: CDNA and RDNA through ROCm.
  - Windows AMD and Intel GPUs stay in general mode (Vulkan) until a kernel covers them.
- **CI.**
  - Reference tests and compilation run on hosted runners.
  - Correctness and benchmarks run on self-hosted GPU runners, one per hardware family.
  - A benchmark regression on any catalog shape fails the build.

## The engine

`bonzai-engine` holds everything written once:

- Weight loading from safetensors (original and pre-quantized checkpoints) and from GGUF, so existing downloads keep working. Model filenames stay lowercase.
- The tokenizer and chat templates.
- The scheduler, with continuous batching over a paged KV cache.
- CUDA graphs, or the equivalent captured command buffers on other backends.
- Sampling with JSON-schema and grammar constraints.
- Tool calls and reasoning output.
- Speculation: MTP heads where the model ships them, a trained drafter per family, and prompt lookup.
- The OpenAI-compatible server.

Each architecture is one model definition that wires kernels together.

It publishes a capability manifest per model and machine. The desktop routes a request to fast mode only when the manifest covers it:

| BonzAI needs | Fast mode | Until then |
| --- | --- | --- |
| Chat, streaming, reasoning, tool calls | Required before any fast path ships | — |
| JSON answers (`response_format`), used by team agents and the sentence reader | Required before any fast path ships | — |
| Several requests at once (`llamaServer.pool.js`) | Required before any fast path ships | — |
| Speculative decoding | Required before any fast path ships | — |
| Vision (`--mmproj`) | Per architecture | General mode |
| Embeddings for memory search (sqlite-vec) | Later | General mode keeps the embedding model loaded |
| Split across peers (`--rpc`, private distributed inference) | Later | General mode |
| Fine-tune export | Unchanged | Exports stay GGUF, which both modes load |

## Gates

A fast path is turned on for a model on a machine only when every gate passes there.

1. **Kernel correctness:** each backend matches the reference within its dtype tolerance, for every catalog shape.
2. **Model fidelity:**
   - On a fixed prompt set, top-token agreement and KL divergence are measured against the model's BF16 reference.
   - The fast path must be no worse than llama.cpp at the quantization BonzAI would otherwise load.
   - Thresholds are set from the first measurements and written here, never relaxed to let a path pass.
3. **BonzAI behaviour:** the team-agent JSON suites, tool calls and reasoning output pass unchanged.
4. **Speed:** faster end to end than llama.cpp on that machine:
   - first-token time, decode speed and prefill speed, at one request and at the pool's concurrency;
   - measured by an extended `scripts/benchmarks/compare-llm-engines.mjs` (see [Inference engine comparison](INFERENCE_ENGINE_BENCHMARK.md)), which today measures one request at a time and no peak memory.

"World's fastest" is a claim `bonzai-bench` must support. It runs the same weights and quantization quality on named hardware against llama.cpp, vLLM, SGLang, TensorRT-LLM, MLX and qwengine where each runs. It publishes the configurations and results as well as the winner.

## Order of work

1. **Desktop side, any machine:**
   - the engine slot in `llamaServer.manager.js`;
   - reading the capability manifest;
   - per-request fallback;
   - the extended benchmark and the fidelity harness.
2. **`bonzai-engine` runtime** with the four required features, starting from qwengine's CUDA runtime where its licence and design fit.
3. **Hybrid Gated DeltaNet family**, the largest in the catalog, on NVIDIA, then Metal. First check whether qwengine's Qwen4 shares the Qwen3.6 architecture; if it does, its kernels are the starting point.
4. **The other families by catalog weight:** dense GQA, MoE with special attention, MLA, Gemma, Mamba. ROCm follows Metal.
5. **Vision, embeddings and peer splitting** in fast mode.

## Before work starts

- **Hardware:**
  - NVIDIA kernels need a Linux machine with a recent NVIDIA GPU, and AMD kernels an AMD one.
  - Metal work can start on an Apple Silicon Mac.
  - GitHub-hosted runners have no GPUs, so self-hosted runners are needed for the gates.
- **Owner approval:**
  - Creating each `bonzai-depin/bonzai-*` repository, and publishing kernels to the Hugging Face hub, are public actions taken only with the owner's word.
  - Checkpoints whose safety behaviour was removed, such as qwengine's default "abliterated" model, are not shipped without a product decision.
- **Unverified:**
  - the rows marked *check*;
  - each hub kernel's backends and licence, since the hub listing shows neither;
  - qwengine's speed figures, which are its author's own.
