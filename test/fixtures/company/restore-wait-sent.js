import assert from 'node:assert/strict';
import { get } from './connection.js';
import * as companies from '../../../src/main/db/repos/companies.js';
import * as issues from '../../../src/main/db/repos/issues.js';
import * as portability from '../../../src/main/db/repos/companyPortability.js';
import { makeCharter } from '../../../src/services/company/charter.js';
import { agentObservations } from '../../../src/services/company/agentLoop.js';

// Review 15. A task waiting on the owner's answer keeps, with its question, the list of what the model call that asked
// it was given: the owner's record of that call, values included. A restored copy keeps the question in the task's
// history, and that history is read by the task's next turns: the old list went with it, into the model's
// observations. The copy keeps the question, never the list.
const { db } = get();
const charter = { ...makeCharter({ name: 'Ventes', mission: 'Relancer les devis.' }), id: 'ventes', status: 'active', demoMode: false };
companies.save(charter);
const task = issues.create('ventes', { title: 'Relancer Dupont', description: 'fixture', assigneeRole: 'Sales' });
const sent = { call: 'step', at: 1, chars: 900, items: [{ n: 1, kind: 'register', label: 'Dupont · email', detail: 'contact@dupont.example', why: 'named' }] };
const execution = { version: 1, steps: [], agent: { version: 1, status: 'waiting', turns: 2, events: [], wait: { kind: 'owner', question: 'Quel devis relancer ?', since: 1, sent } } };
db.prepare("UPDATE issues SET status = 'blocked', execution = ? WHERE id = ?").run(JSON.stringify(execution), task.id);

const copy = portability.importBundle(JSON.parse(JSON.stringify(portability.exportBundle('ventes'))));
const row = db.prepare('SELECT execution FROM issues WHERE company_id = ? AND title = ?').get(copy.id, task.title);
const restored = JSON.parse(row.execution);
const event = restored.agent.events.at(-1);
assert.equal(event.type, 'restored');
assert.deepEqual(event.previousWait, { kind: 'owner', question: 'Quel devis relancer ?', since: 1 }, 'the question stays in the history, without its list');
assert.equal(JSON.stringify(restored).includes('contact@dupont.example'), false, 'no value of the old list is left in the copy');
assert.doesNotMatch(JSON.stringify(agentObservations(restored)), /"sent"/, 'the next turn is never given the old list');

// A copy restored before the list was dropped still holds it: its next turns are not given it either.
const older = { ...restored, agent: { ...restored.agent, events: [{ ...event, previousWait: { ...event.previousWait, sent } }] } };
const observed = JSON.stringify(agentObservations(older));
assert.match(observed, /Quel devis relancer/, 'the question is still read');
assert.equal(observed.includes('contact@dupont.example'), false, 'the old list is not');

// The original keeps its question and its list: the owner still opens what that call was given.
assert.deepEqual(JSON.parse(db.prepare('SELECT execution FROM issues WHERE id = ?').get(task.id).execution).agent.wait.sent, sent);

console.log('Restore wait sent passed');
