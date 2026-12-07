import test from 'node:test';
import assert from 'node:assert/strict';
import { awaitsReview, receivedProblems } from '../src/shared/receivedResults.js';
import { workflowReviewItems, workflowReviewTasks } from '../src/services/company/workflowReview.js';
import { workspaceNavigation } from '../src/services/company/workspaceNavigation.js';
import { operationText } from '../src/i18n/operations.js';

// What comes back from a provider is received, not delivered: code checks it before the owner sees it.
test('code checks a provider answer before it is offered to the owner', () => {
  assert.deepEqual(receivedProblems({ capability: 'text', text: 'A cited summary of the tender.' }), []);
  assert.deepEqual(receivedProblems({ capability: 'text', text: '   ' }), ['Nothing came back: the answer is empty.']);
  assert.deepEqual(receivedProblems({ capability: 'image', text: 'Here is your picture.' }), ['The work asked for a file and none came back.']);
  assert.deepEqual(receivedProblems({ capability: 'image', artifacts: [{ mimeType: 'image/png', size: 2048 }] }), []);
  assert.deepEqual(receivedProblems({ capability: 'image', artifacts: [{ mimeType: 'image/png', size: 0 }] }), ['A file that came back is empty.']);
  assert.deepEqual(receivedProblems({ capability: 'audio', artifacts: [{ mimeType: 'image/png', size: 2048 }] }), ['A file that came back is not the kind of work asked for.']);
  assert.deepEqual(receivedProblems({ capability: 'music', artifacts: [{ mimeType: 'audio/wav', size: 2048 }] }), []);
  for (const problem of receivedProblems({ capability: 'video', artifacts: [{ mimeType: 'text/plain', size: 0 }] }))
    for (const locale of ['fr', 'zh', 'ko', 'ja', 'es', 'ru']) assert.notEqual(operationText(problem, locale), problem, `${locale}: ${problem}`);
});

const step = (over = {}) => ({ id: 'step1', action: { type: 'smartAgent.runWorker' }, status: 'requires_input', output: { status: 'ready_for_review', contentIds: ['answer'] }, ...over });

test('only a received result that passed its checks waits for approval', () => {
  assert.equal(awaitsReview(step()), true);
  assert.equal(awaitsReview(step({ action: { type: 'runWorkflow', workflowId: 'podcast-studio' } })), true);
  assert.equal(awaitsReview(step({ output: { status: 'requires_input', contentIds: ['answer'], checks: ['Nothing came back: the answer is empty.'] } })), false);
  assert.equal(awaitsReview(step({ output: { status: 'ready_for_review', contentIds: [] } })), false, 'nothing to show, nothing to approve');
  assert.equal(awaitsReview(step({ status: 'completed' })), false);
  assert.equal(awaitsReview(step({ action: { type: 'publishContent' } })), false);
});

test('a records team sees a provider answer to review in its inbox and its badge', () => {
  const charter = { id: 'team', template: { id: 'maintenance' } };
  const state = {
    issues: [
      { id: 'hired', companyId: 'team', title: 'Summarise the tender', status: 'blocked', execution: { steps: [step()] } },
      { id: 'other', companyId: 'elsewhere', title: 'Another team', status: 'blocked', execution: { steps: [step()] } },
      { id: 'failed', companyId: 'team', title: 'Empty answer', status: 'blocked', execution: { steps: [step({ output: { status: 'requires_input', contentIds: ['empty'] } })] } },
    ],
    catalog: [{ id: 'answer', companyId: 'team', pipeline: 'text' }, { id: 'unrelated', companyId: 'team', pipeline: 'text' }],
    approvals: [],
  };
  assert.deepEqual(workflowReviewTasks(state, charter).map(issue => issue.id), ['hired']);
  const [item] = workflowReviewItems(state, charter);
  assert.equal(item.kind, 'result');
  assert.deepEqual(item.results.map(row => row.id), ['answer']);
  const inbox = workspaceNavigation([{ view: 'issues' }], state, charter).find(entry => entry.section === 'approvals');
  assert.equal(inbox.badge, 1, 'the answer waiting for review counts on the inbox tab');
});
