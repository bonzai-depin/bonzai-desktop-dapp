// What each file or repository a download plan lists is, by its exact lowercase name (a file by its base name).
// A Download Required row is named by this part, never by the name itself: file and repository names are model
// identifiers, and a generation form never shows a model's name. test/download-parts.test.mjs holds this table to
// every name src/server/diffuser.py plans, so a new file cannot reach the card unnamed.
//
// A part is a string, or { part, category } when the row's kind is not the card's (Music asks on the audio card).
// `model` rows are named by their kind ("Image model"); every other part has one name ("Text encoder").
export const DOWNLOAD_PARTS = {
  // Image
  'qwen/qwen-image-2.1': 'components',
  'qwen/qwen-image-2.1-turbo': 'components',
  'qwen-image-2.1-q4_k_m.gguf': 'model',
  'qwen-image-2.1-turbo-q4_k_m.gguf': 'model',
  'qwen-image-2.1-lora.safetensors': 'adapter',
  'stabilityai/stable-diffusion-xl-base-1.0': 'model',
  'stabilityai/stable-diffusion-xl-refiner-1.0': 'refiner',
  'sdxl-lora.safetensors': 'adapter',
  // Mirrored adapters a "model:<name>" download fetches on its own (src/server/r2_models.py).
  'flux-2-klein-9b-lora.safetensors': 'adapter',
  'flux-2-klein-9b-lora-extra.safetensors': 'adapter',
  'klein-unchained-v2.safetensors': 'adapter',
  'tongyi-mai/z-image-turbo': 'components',
  'z-image-turbo-q4_k_m.gguf': 'model',
  // A local checkpoint that /image/quality reads in place of the GGUF transformer.
  'z_image_turbo-lora.safetensors': 'model',
  // Speech and music
  'hexgrad/kokoro-82m': 'model',
  'resembleai/chatterbox': 'model',
  'en_core_web_sm-3.8.0-py3-none-any.whl': 'tagger',
  'ace-step/acestep-v15-xl-turbo-diffusers': { part: 'model', category: 'music' },
  // Video
  'lightricks/ltx-2': 'components',
  'ltx-2-19b-distilled-q3_k_s.gguf': 'model',
  'ltx-2-image2vid-adapter.safetensors': 'adapter',
  'wan-ai/wan2.2-i2v-a14b-diffusers': 'components',
  'wan2.2_high_q5.gguf': 'model',
  'wan2.2_low_q5.gguf': 'model',
  'minimaxai/minimax-h3': 'components',
  'minimax_h3_fl2va_pruned-ud-q2_k_xl.gguf': 'model',
  'h3_hybrid.safetensors': 'model',
  'qwen3vl_32b_minimax_h3-q2_k_m.gguf': 'textEncoder',
  'minimax_h3_video_vae_fp16.safetensors': 'decoder',
  'minimax_h3_audio_vae_fp32.safetensors': 'decoder',
  'h3_lora.safetensors': 'adapter',
  // Mirrored adapters a "model:<name>" download fetches on its own (src/server/r2_models.py).
  'h3_turbo.safetensors': 'adapter',
  'h3_extra.safetensors': 'adapter',
  'h3_more.safetensors': 'adapter',
  'mysticxxx_mmh3-v4.safetensors': 'adapter',
  'minimax_h3_fl2v_turbo_8step_v1.0_bf16.safetensors': 'adapter',
  'minimax_h3_hyperflow_8step_v1.0_comfyui_pruned_bf16_resized_avg_rank_20_bf16.safetensors': 'adapter',
  'seedvr2_ema_3b_fp16.safetensors': 'upscaler',
  'ema_vae_fp16.safetensors': 'upscaler',
  'realesrgan_x4plus.pth': 'upscaler',
  'realesr-animevideov3.pth': 'upscaler',
  // Vision, hands and forecasts
  'meetara-qwen3.5-0.8b-q4_k_m.gguf': { part: 'model', category: 'vision' },
  'meetara-vl-qwen3.5-0.8b.gguf': 'projector',
  'hand_landmarker.task': 'handTracker',
  'google/timesfm-2.0-500m-pytorch': { part: 'model', category: 'forecast' },
  // Base models of a text fine-tune
  'qwen/qwen3.5-0.8b': { part: 'model', category: 'language' },
  'qwen/qwen3.6-27b': { part: 'model', category: 'language' },
};

// Names that follow a rule rather than a row of the table: every adapter file is named for what it is.
const RULES = [
  [/^wan-lora-.*$/, 'adapter'],
  [/^seedvr2-[^/]*\.zip$/, 'upscaler'],
];

/** The part a plan's file or repository is, or null when neither the table nor a rule names it. */
export function knownDownloadPart(name) {
  const key = String(name ?? '').trim().toLowerCase();
  if (!key) return null;
  const base = key.includes('/') && !DOWNLOAD_PARTS[key] ? key.split('/').pop() : key;
  const hit = DOWNLOAD_PARTS[key] ?? DOWNLOAD_PARTS[base] ?? RULES.find(([rule]) => rule.test(base))?.[1];
  if (!hit) return null;
  return typeof hit === 'string' ? { part: hit } : { ...hit };
}

/** The part to show for a row: a language model file outside the table is still a model of the card's kind. */
export function downloadPart(name) {
  return knownDownloadPart(name) ?? { part: 'model' };
}
