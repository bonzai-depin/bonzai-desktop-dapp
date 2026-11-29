import test from 'node:test';
import assert from 'node:assert/strict';
import { collectCompletionMetrics, completionMetrics } from '../src/services/completionMetrics.js';
import { createGenerationTrace, traceLog, contextSaid } from '../src/components/gen3d/generationTrace.js';

test('MTP multi-token chunks do not inflate or suppress the reported token rate', () => {
  let now = 0; const collector = collectCompletionMetrics(() => now);
  now = 100; collector.observe({ choices: [{ delta: { content: 'several tokens' } }] }, 'several tokens');
  now = 300; collector.observe({ choices: [{ finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 12 }, timings: { prompt_ms: 80, predicted_ms: 200, draft_n: 10, draft_n_accepted: 8 } });
  const result = collector.result();
  assert.equal(result.tokenCount, 12); assert.equal(result.tokensPerSecond, 60);
  assert.equal(result.firstTokenMs, 100); assert.equal(result.prefillMs, 80);
  assert.equal(result.acceptanceRatio, .8); assert.equal(result.elapsedMs, 300);
});
test('unknown counters are not fabricated from wall time or chunk count', () => {
  const metrics = completionMetrics({ elapsedMs: 100, firstTokenMs: 30 });
  for (const key of ['tokenCount', 'prefillMs', 'genMs', 'tokensPerSecond', 'acceptanceRatio']) assert.equal(metrics[key], null);
});
test('trace includes failed calls and repairs without double-counting wall time', () => {
  let now = 0; const trace = createGenerationTrace({ id: 'trace', mode: 'object', clock: () => now });
  const stage = trace.start('construction');
  const first = trace.start('code', { kind: 'llm' });
  now = 100; first({ status: 'failed', tokenCount: 10, genMs: 50 });
  const repair = trace.start('patch', { kind: 'llm' });
  now = 200; repair({ tokenCount: 20, genMs: 50 }); stage();
  const result = trace.snapshot('completed');
  assert.equal(result.elapsedMs, 200); assert.equal(result.calls, 2); assert.equal(result.outputTokens, 30);
  assert.equal(result.tokensPerSecond, 300); assert.equal(result.spans[1].status, 'failed');
  stage({ elapsedMs: 1 }); assert.equal(trace.snapshot().spans[0].elapsedMs, 200);
});
test('incomplete telemetry prevents misleading aggregate performance claims', () => {
  const trace = createGenerationTrace({ id: 'test' });
  trace.start('legacy response', { kind: 'llm' })({ tokenCount: null, genMs: null });
  assert.equal(trace.snapshot().outputTokens, null); assert.equal(trace.snapshot().tokensPerSecond, null);
});

// A card in the 3D history said "Draft · not visually reviewed" and offered "Review details". What its reader wants to
// know is what the generation did and when: each stage, the time it began, how long it took.
test('a stored trace reads as a log: each stage in the order it began, with the time of day it began at', () => {
  let ms = 0; const began = Date.UTC(2026, 10, 29, 14, 0, 0);
  const trace = createGenerationTrace({ id: 'g', mode: 'level', model: 'm', clock: () => ms, now: () => began });
  const ready = trace.start('Model readiness'); ms = 4000; ready();
  const plan = trace.start('Planning Assembly', { kind: 'llm' }); ms = 64000; plan({ tokenCount: 900, genMs: 50000, finishReason: 'stop' });
  const code = trace.start('Writing Code', { kind: 'llm' }); ms = 364000; code({ tokenCount: 4000, genMs: 250000, finishReason: 'length' });
  const rest = trace.start('Writing Code', { kind: 'llm' }); ms = 424000; rest({ status: 'failed', error: 'the request was stopped' });
  const render = trace.start('Render'); ms = 430000; render();
  const stored = JSON.parse(JSON.stringify(trace.snapshot('saving')));
  assert.equal(stored.startedAt, began);
  const log = traceLog(stored);
  assert.deepEqual(log.map(line => line.stage), ['Model readiness', 'Planning Assembly', 'Writing Code', 'Writing Code', 'Render', 'saved']);
  assert.deepEqual(log.map(line => line.at - began), [0, 4000, 64000, 364000, 424000, 430000]);
  assert.deepEqual(log.map(line => line.elapsedMs), [4000, 60000, 300000, 60000, 6000, null]);
  assert.equal(log[1].tokens, 900); assert.equal(log[1].tokensPerSecond, 18);
  assert.equal(log[2].cut, true, 'an answer the context cut says so');
  assert.equal(log[3].status, 'failed'); assert.equal(log[3].error, 'the request was stopped');
  assert.equal(log.at(-1).closing, true);
  // A trace kept before traces recorded when they began is dated back from when its result was saved.
  const { startedAt, ...older } = stored;
  assert.equal(traceLog(older, { endedAt: began + 430000 })[2].at, began + 64000);
  assert.equal(traceLog(older)[2].at, null, 'with nothing to date it from, only how far in each stage began is known');
  assert.equal(traceLog(older)[2].offsetMs, 64000);
  assert.deepEqual(traceLog(null), []); assert.deepEqual(traceLog({ spans: [] }), []);
});
test('a context size is said the way it is chosen', () => {
  assert.equal(contextSaid(32768), '32K'); assert.equal(contextSaid(16384), '16K'); assert.equal(contextSaid(4096), '4K');
  assert.equal(contextSaid(12000), '11.7K'); assert.equal(contextSaid(0), ''); assert.equal(contextSaid(undefined), '');
});
