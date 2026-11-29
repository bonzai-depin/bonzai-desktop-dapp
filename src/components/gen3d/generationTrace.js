// Per-generation, local telemetry. No prompts, code, images or credentials.
// Child spans may overlap; wall time is measured independently, never summed.
export function createGenerationTrace({ id = globalThis.crypto.randomUUID(), mode, model, clock = () => performance.now(), now = () => Date.now() } = {}) {
  // `startedAt` is the time of day it began: what puts a time beside each stage in the log.
  const start = clock(), startedAt = now(), spans = [];
  return {
    start(stage, metadata = {}) {
      const began = clock();
      const span = { id: `${id}:${spans.length + 1}`, stage, startMs: began - start, ...metadata, status: 'running' };
      spans.push(span);
      let finished = false;
      return (details = {}) => {
        if (finished) return;
        finished = true;
        Object.assign(span, { elapsedMs: clock() - began, status: 'completed' }, details);
      };
    },
    snapshot(status = 'running') {
      const calls = spans.filter(s => s.kind === 'llm');
      const known = calls.length > 0 && calls.every(s => Number.isFinite(s.tokenCount));
      const decodeKnown = known && calls.every(s => Number.isFinite(s.genMs));
      const outputTokens = known ? calls.reduce((n, s) => n + s.tokenCount, 0) : null;
      const decodeMs = decodeKnown ? calls.reduce((n, s) => n + s.genMs, 0) : null;
      return { version: 1, id, mode, model, status, startedAt, elapsedMs: clock() - start,
        calls: calls.length, outputTokens, decodeMs,
        tokensPerSecond: decodeMs > 0 ? outputTokens * 1000 / decodeMs : null,
        spans: spans.map(s => ({ ...s })) };
    },
  };
}

/**
 * A generation as a log: one line for each stage it went through, in the order
 * the stages began, each with the time it began at (`at`, in epoch ms). `trace`
 * is a stored snapshot. `endedAt` is when its result was saved: it dates the
 * stages of a trace kept before traces recorded when they began, and adds the
 * closing line. Stages may overlap (a stage and the model call made inside it).
 */
export function traceLog(trace, { endedAt = null } = {}) {
  const spans = (Array.isArray(trace?.spans) ? trace.spans : []).filter(span => span && typeof span.stage === 'string' && Number.isFinite(span.startMs));
  if (!spans.length) return [];
  const began = Number.isFinite(trace.startedAt) ? trace.startedAt : Number.isFinite(endedAt) && Number.isFinite(trace.elapsedMs) ? endedAt - trace.elapsedMs : null;
  const lines = spans.slice().sort((a, b) => a.startMs - b.startMs).map(span => ({
    at: began === null ? null : Math.round(began + span.startMs), offsetMs: Math.round(span.startMs), stage: span.stage,
    elapsedMs: Number.isFinite(span.elapsedMs) ? Math.round(span.elapsedMs) : null, status: span.status === 'failed' ? 'failed' : span.status === 'running' ? 'running' : 'completed',
    tokens: Number.isFinite(span.tokenCount) ? span.tokenCount : null,
    tokensPerSecond: Number.isFinite(span.tokenCount) && span.genMs > 0 ? span.tokenCount * 1000 / span.genMs : null,
    // The model stopped because its context was full, not because it had finished.
    cut: span.finishReason === 'length',
    error: span.error ? String(span.error).slice(0, 240) : null,
  }));
  if (Number.isFinite(trace.elapsedMs)) lines.push({ at: began === null ? null : Math.round(began + trace.elapsedMs), offsetMs: Math.round(trace.elapsedMs), stage: 'saved', closing: true,
    elapsedMs: null, status: 'completed', tokens: null, tokensPerSecond: null, cut: false, error: null });
  return lines;
}

/** A context size as it is said: 32768 is "32K", 4096 "4K", 12000 "11.7K". */
export function contextSaid(tokens) {
  const size = Number(tokens);
  if (!(size > 0)) return '';
  const thousands = size / 1024;
  return `${Number.isInteger(thousands) ? thousands : thousands.toFixed(1)}K`;
}
