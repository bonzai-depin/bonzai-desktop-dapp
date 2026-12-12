/**
 * Chat on this device: what the web bridge asks of the in-browser model. The engine and its model
 * list are loaded on first use (src/web/browserModel.ts); a model is downloaded once from Hugging
 * Face into this browser's storage, then prompts and answers never leave the page.
 */
export function createBrowserChat({ load = () => import('./browserModel.ts') } = {}) {
  let service;
  const engine = async () => (service ||= (await load()).llamaWebGpuService);
  const named = async id => { const found = (await engine()).models().find(model => model.id === id && !model.desktopOnly); if (!found) throw new Error('This model is not available in the browser.'); return found; };
  return {
    /** Whether this browser can run a model, why not if it cannot, and the models with what each needs. */
    async describe() {
      const llm = await engine(), budget = await llm.budget();
      const models = await Promise.all(llm.models().filter(model => !model.desktopOnly).map(async model => ({
        id: model.id, name: model.name, size: model.size, memory: model.vram, vision: model.multimodal === true,
        fits: budget.supported && model.requiredMemoryGb <= budget.estimatedMemoryGb, cached: await llm.inspectModel(model).catch(() => false) })));
      const suggested = budget.supported ? (await llm.selectModel()).id : null;
      return { supported: budget.supported, reason: budget.unsupportedReason || '', models, suggested };
    },
    /** Downloads the model if this browser does not hold it, and loads it. */
    async prepare(id, onProgress) {
      const llm = await engine(), model = await named(id);
      const runtime = await llm.ensureRuntime(onProgress);
      if (runtime.status !== 'ready') throw new Error(runtime.message);
      if (!await llm.ensureModel(model, onProgress)) throw new Error(`${model.name} needs more memory than this browser offers. Choose a smaller model.`);
      return true;
    },
    async generate({ id, messages, maxTokens, temperature, onToken, onProgress, signal }) {
      return (await engine()).generate({ prompt: '', messages, model: await named(id), maxTokens, temperature, onToken, onStatus: onProgress, signal });
    },
    /** Removes every downloaded model from this browser. */
    async forget() { await (await engine()).resetModels(); return true; },
  };
}
