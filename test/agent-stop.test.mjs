import test from 'node:test';
import assert from 'node:assert/strict';

// Stopping an agent while it is written stops the model's work, not only the view: the request each model call sends
// carries the creation record's id, and stopping the record cancels the request under that id. A save under way is a
// moment and writes a whole agent, so it is not stopped.
const calls = [], cancelled = [];
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.window = globalThis;
globalThis.electronAPI = {
  chat: async (prompt, options) => { calls.push(options); return '{"name":"Ada Stone","age":34,"gender":"female","voiceStyle":"warm"}'; },
  cancelChat: async (id) => { cancelled.push(id); return true; },
  unloadModel: async () => {},
};
const { roleplayCompanion } = await import('../src/skills/flagship.js');
const { agentCreation, beginAgentCreation, updateAgentCreation, stopAgentCreation } = await import('../src/stores/agentCreation.js');

test('every model call of the agent generator is sent under the id it is given', async () => {
  calls.length = 0;
  const agent = await roleplayCompanion.execution.generateCompanionProgressive({ description: 'A product photographer', cancelId: 'agent-creation:job-1', onProgress() {} }, { updateStatus() {} });
  assert.equal(agent.name, 'Ada Stone');
  assert.ok(calls.length >= 6, `the generator asked the model ${calls.length} times`);
  assert.deepEqual([...new Set(calls.map((options) => options.cancelId))], ['agent-creation:job-1']);
});

test('stopping the record says so at once and cancels the request sent under its id', () => {
  cancelled.length = 0;
  assert.equal(beginAgentCreation('A product photographer'), true);
  const { id } = agentCreation;
  updateAgentCreation({ preview: { name: 'Ada' } });
  assert.equal(stopAgentCreation(), true);
  assert.equal(agentCreation.status, 'cancelled');
  assert.equal(agentCreation.preview, null, 'nothing it began is kept');
  assert.deepEqual(cancelled, [id]);
  assert.equal(stopAgentCreation(), false, 'a stopped record is not stopped twice');
  assert.equal(beginAgentCreation('Another agent'), true, 'and a new one can begin');
});

test('a save under way is not stopped', () => {
  cancelled.length = 0;
  updateAgentCreation({ status: 'running', pendingSave: true });
  assert.equal(stopAgentCreation(), false);
  assert.equal(agentCreation.status, 'running');
  assert.deepEqual(cancelled, []);
});
