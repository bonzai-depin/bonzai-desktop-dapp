import { computeMemoryRequirements } from './modelFit.service.js';
import { DEFAULT_LLM_ID, DEFAULT_LLM_TIER, DEFAULT_3D_LLM_ID, DEFAULT_3D_LLM_TIER, DEFAULT_3D_LLM_TIERS, threeDModelOption } from '../config/modelDefaults.js';

/** Memory this device can give one model. `vram` is reported in MiB. */
function deviceBudget(hardware) {
  const unified = hardware.platform === 'darwin' && /apple|m[1-9]/i.test(hardware.gpu || hardware.cpu || '');
  const vramBytes = (Number(hardware.vram) || 0) * 1024 ** 2;
  return Math.min(hardware.memBudget, unified ? hardware.memBudget : vramBytes > 0 ? vramBytes * 0.9 : hardware.memBudget * 0.8);
}

/** Full weights plus an 8K context, with working headroom. */
function requiredMemory(model) {
  const memory = computeMemoryRequirements(model, { contextSize: 8192 });
  const weights = Math.max(Number(model.filesizeBytes) || 0, memory.modelWeightsBytes);
  return (weights + memory.kvCacheGB * 1e9) * 1.1 + 0.5e9;
}

/** Best quant of the 3D default model that fits this device. With unknown
 * hardware, or when nothing fits, it stays on the smallest quant: the same
 * file as the chat default. Selecting a tier never starts a download. */
export function pick3dLlmTier(models, hardware) {
  if (!hardware?.memBudget) return DEFAULT_3D_LLM_TIER;
  const budget = deviceBudget(hardware);
  for (const tier of DEFAULT_3D_LLM_TIERS) {
    const model = models.find(m => m.baseKey === DEFAULT_3D_LLM_ID && m.tier === tier);
    if (model && requiredMemory(model) <= budget) return tier;
  }
  return DEFAULT_3D_LLM_TIER;
}

/** Whether a 3D option is offered on this device: always, unless it is marked
 * `whenFits` (Inkling Q8), which is offered only where it fits. */
export function offers3dModel(option, models, hardware) {
  if (!option?.whenFits) return !!option;
  if (!hardware?.memBudget) return false;
  const model = models.find(m => m.baseKey === option.baseKey && m.tier === option.tier);
  return !!model && requiredMemory(model) <= deviceBudget(hardware);
}

/** The 3D model option to start on: the owner's saved choice when it is one
 * of the options offered here, otherwise the best Inkling quant this device
 * fits (Q8, Q4, then Q2). Qwen4 is used only when chosen. Choosing never
 * starts a download. */
export function pick3dModelChoice(models, hardware, saved = '') {
  const option = threeDModelOption(saved);
  if (option && offers3dModel(option, models, hardware)) return saved;
  return `inkling_${pick3dLlmTier(models, hardware)}`;
}

/** Quality-oriented first-run shortlist. Not a benchmark ranking: the chat
 * default when it fits, otherwise sizes within the Qwen3.5 family at Q4, with
 * full weights and context included. memBudget already reserves memory for the OS.
 *
 * `pooledBudget` is this device's budget plus what linked devices can lend.
 * When that unlocks a larger model the result is marked `pooled` and carries
 * the best model for this device alone as `local`, so the user can still
 * start without the other devices. */
export function recommendFirstRunModel(models, hardware, { pooledBudget = 0 } = {}) {
  if (!hardware?.memBudget) return null;
  const budget = deviceBudget(hardware);
  // The chat default leads when this device can hold it; smaller devices fall
  // back to the largest Qwen3.5 that fits.
  const isDefault = m => m.baseKey === DEFAULT_LLM_ID && m.tier === DEFAULT_LLM_TIER;
  const candidates = models.filter(m => isDefault(m) || (/^qwen3_5_(?:0_8|2|4|9|27)b$/.test(m.baseKey || '') && /q4_/i.test(m.filename || '')))
    .map(model => ({ model, required: requiredMemory(model), budget, context: 8192 }))
    .filter(item => Number.isFinite(item.required))
    .sort((a, b) => isDefault(b.model) - isDefault(a.model) || b.model.parameters - a.model.parameters);
  const local = candidates.find(item => item.required <= budget) || null;
  // Linked devices add memory on top of what this device can use by itself.
  const poolTotal = budget + Math.max(0, Number(pooledBudget) - hardware.memBudget);
  // The pool is for a larger model than this device holds alone, so it ranks by size.
  const pooled = poolTotal > budget ? [...candidates].sort((a, b) => b.model.parameters - a.model.parameters).find(item => item.required <= poolTotal) : null;
  if (pooled && (!local || pooled.model.parameters > local.model.parameters)) {
    return { ...pooled, budget: poolTotal, pooled: true, local };
  }
  return local ? { ...local, pooled: false } : null;
}
