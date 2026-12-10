export const DEFAULT_LLM_ID = 'inkling_2_mini';
export const DEFAULT_LLM_TIER = 'q2';
export const DEFAULT_LLM_FILENAME = 'inkling-2-mini-ud-q2_k_xl.gguf';
// 3D uses the same model at the best quant the device fits (see pick3dLlmTier),
// best first. The fallback tier is the chat default, so one download serves both.
export const DEFAULT_3D_LLM_ID = 'inkling_2_mini';
export const DEFAULT_3D_LLM_TIERS = Object.freeze(['q8', 'q4', 'q2']);
export const DEFAULT_3D_LLM_TIER = 'q2';
export const DEFAULT_3D_LLM_FILENAME = 'inkling-2-mini-ud-q2_k_xl.gguf';
// The models 3D generation offers. One option drives both the planner and the
// code writer. The owner's choice is kept; without one, the best Inkling quant
// this device fits is used (pick3dModelChoice). Inkling Q8 is offered only on a
// device it fits (`whenFits`).
export const THREE_D_MODEL_OPTIONS = Object.freeze([
  Object.freeze({ id: 'inkling_q2', baseKey: 'inkling_2_mini', tier: 'q2', label: 'Inkling Q2' }),
  Object.freeze({ id: 'inkling_q4', baseKey: 'inkling_2_mini', tier: 'q4', label: 'Inkling Q4' }),
  Object.freeze({ id: 'inkling_q8', baseKey: 'inkling_2_mini', tier: 'q8', label: 'Inkling Q8', whenFits: true }),
  Object.freeze({ id: 'qwen4', baseKey: 'qwen4_35b_a3b', tier: 'q4', label: 'Qwen4' }),
]);
export const THREE_D_MODEL_KEY = 'bonzai.3dModel';

/** The option with this id, or null. */
export function threeDModelOption(id) {
  return THREE_D_MODEL_OPTIONS.find(option => option.id === id) || null;
}

/** The 3D model the owner chose here before, or '' when none (or an unknown one) is saved. */
export function saved3dModelChoice(storage) {
  try {
    const saved = storage?.getItem(THREE_D_MODEL_KEY);
    return threeDModelOption(saved) ? saved : '';
  } catch { return ''; /* Storage can be unavailable in restricted browser contexts. */ }
}

export function save3dModelChoice(storage, id) {
  if (!threeDModelOption(id)) return;
  try { storage?.setItem(THREE_D_MODEL_KEY, id); } catch { /* The choice still holds for this session. */ }
}
const QWEN38_LOW_FILENAME = 'qwen3.8-27b-turbofcfusion-735-882-here-uncen-neo-coder-max-low-mtp-iq4_xs.gguf';
export const MODEL_PREFERENCE_KEY = 'bonzai.preferredLlm';
// Saved with every choice since Inkling 2 Mini became the default. Onboarding
// used to save its recommendation as a preference, so an unmarked one cannot be
// told from a deliberate pick: the default applies until the next choice.
export const MODEL_PREFERENCE_DEFAULT_KEY = 'bonzai.preferredLlm.default';

/** The remembered choice, or '' when none was made under the current default. */
export function savedModelPreference(storage) {
  try {
    const saved = storage?.getItem(MODEL_PREFERENCE_KEY);
    if (typeof saved !== 'string' || !saved.trim()) return '';
    return storage.getItem(MODEL_PREFERENCE_DEFAULT_KEY) === DEFAULT_LLM_FILENAME ? saved.trim() : '';
  } catch { return ''; /* Storage can be unavailable in restricted browser contexts. */ }
}

export function saveModelPreference(storage, filename) {
  try {
    storage?.setItem(MODEL_PREFERENCE_KEY, filename);
    storage?.setItem(MODEL_PREFERENCE_DEFAULT_KEY, DEFAULT_LLM_FILENAME);
  } catch { /* Session preference still works. */ }
}

export function preferredModelFilename(storage) {
  const saved = savedModelPreference(storage);
  return saved ? migrateModelPreference(saved) : DEFAULT_LLM_FILENAME;
}

// Upgrade the replaced Qwen3.8 release; preserve unrelated explicit choices.
export function migrateModelPreference(filename) {
  // DeepSeek V4 Flash's light tier named a Q2_K its repository never published; it is the Q3_K_M now.
  if (/^qwen3\.5-9b-deepseek-v4-flash-q2_k\.gguf$/i.test(filename || '')) return 'qwen3.5-9b-deepseek-v4-flash-q3_k_m.gguf';
  if (/^qwen3\.8-27b-turbofcfusion-735-882-here-uncen-neo-coder-max-mtp-q4_k_m\.gguf$/i.test(filename || '')) return QWEN38_LOW_FILENAME;
  const legacy = /^qwen3\.8-27b-ud-q([248])_k_xl\.gguf$/i.exec(filename || '');
  if (!legacy) return filename;
  const quant = { 2: 'iq2_m', 4: 'q4_k_m', 8: 'q8_0' }[legacy[1]];
  if (legacy[1] === '4') return QWEN38_LOW_FILENAME;
  return `qwen3.8-27b-turbofcfusion-735-882-here-uncen-neo-coder-max-mtp-${quant}.gguf`;
}

/** Preference selects a model; it never starts a download or loads a runtime. */
export function selectPreferredModel(models, filename = DEFAULT_LLM_FILENAME) {
  const entries = Array.isArray(models) ? models : Object.values(models || {});
  const match = target => entries.find(model => model.filename?.toLowerCase() === target?.toLowerCase());
  return match(migrateModelPreference(filename)) || match(DEFAULT_LLM_FILENAME) || null;
}

/** Opening chat loads the selected model only when it is already on disk and nothing else is in use. */
export function canAutoLoadSelection({ model, loaded, loading, remote, available, mmprojReady = true } = {}) {
  if (!model?.filename || loaded || loading || remote || !available) return false;
  return !model.isMultimodal || !!mmprojReady;
}
