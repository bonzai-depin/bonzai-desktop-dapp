// A task is in its history from the moment it starts. A 3D generation that had run for minutes was lost when the
// window refreshed in the middle of it: nothing had been written anywhere until a generation ended. The journal is
// written at once and at every stage, so whatever takes the page away, the task is found again with what it reached.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTaskJournal, requestTask, TASKS_KEY, KEPT_PER_KIND } from '../src/stores/taskJournal.js';

// What a browser keeps for a page across a refresh, and the locks it lets go of when the page does.
const browser = () => {
  const kept = new Map(), held = new Set();
  const storage = { getItem: key => (kept.has(key) ? kept.get(key) : null), setItem: (key, value) => { kept.set(key, String(value)); }, removeItem: key => { kept.delete(key); } };
  let clock = 1000;
  // A page: its own journal over the shared storage. `leave()` is what a refresh or a crash does to it.
  const page = name => {
    const mine = new Set();
    const locks = { request: (lock, work) => { held.add(lock); mine.add(lock); return Promise.resolve(work()).finally(() => { held.delete(lock); mine.delete(lock); }); }, query: async () => ({ held: [...held].map(lock => ({ name: lock })) }) };
    return { journal: createTaskJournal({ storage, locks, lifetime: name, now: () => ++clock }), leave: () => { for (const lock of mine) held.delete(lock); mine.clear(); } };
  };
  return { kept, storage, page, wait: ms => { clock += ms; } };
};
const SCOUT = { title: 'Scout Mech', prompt: 'Model an original reusable game asset. ASSET: Scout Mech.', mode: 'object' };

test('a task is written to its history the moment it starts', () => {
  const { kept, page } = browser(), { journal } = page('first');
  const task = journal.begin('object', SCOUT);
  assert.equal(task.status, 'running');
  // Before any work is done, and without waiting for anything: a refresh a moment later finds it.
  const written = JSON.parse(kept.get(TASKS_KEY));
  assert.equal(written.length, 1);
  assert.deepEqual([written[0].id, written[0].kind, written[0].status, written[0].prompt], [task.id, 'object', 'running', SCOUT.prompt]);
  assert.deepEqual(journal.of('object').map(row => row.id), [task.id]);
  assert.deepEqual(journal.of('image'), []);
  assert.equal(journal.owns(task.id), true);
});

test('a task cut short by a refresh is found again, interrupted, with everything it had reached', async () => {
  const { page } = browser(), first = page('first');
  const task = first.journal.begin('object', SCOUT);
  first.journal.note(task.id, { stage: 'Designing Blueprint' });
  first.journal.note(task.id, { stage: 'Building Scene', checkpoint: { plan: { version: 1, parts: [{ id: 'feet' }] }, blueprint: '{"version":1}' } });
  first.journal.keepPartial(task.id, 'setObjectInfo({title:"Scout Mech"});\nconst feet = new THREE.Group();');
  first.leave();

  const second = page('second');
  const found = await second.journal.load();
  assert.equal(found.length, 1);
  assert.equal(found[0].status, 'interrupted');
  assert.equal(found[0].reason, 'refresh');
  assert.equal(found[0].prompt, SCOUT.prompt);
  assert.equal(found[0].stage, 'Building Scene');
  assert.deepEqual(found[0].checkpoint.plan.parts, [{ id: 'feet' }]);
  assert.equal(second.journal.partial(task.id), 'setObjectInfo({title:"Scout Mech"});\nconst feet = new THREE.Group();');
  // When it last did anything is the last time the model added to its answer, not the start of that stage.
  assert.ok(found[0].lastSeenAt > found[0].updatedAt, 'the answer being written is its last sign of life');
  assert.ok(found[0].interruptedAt > found[0].lastSeenAt);
  assert.equal(second.journal.owns(task.id), false);
  // The next page takes it up where it stopped; it is running again, and counted as taken up once.
  const resumed = second.journal.claim(task.id, { stage: 'Building Scene' });
  assert.deepEqual([resumed.status, resumed.lifetime, resumed.resumes], ['running', 'second', 1]);
  assert.equal(second.journal.owns(task.id), true);
  assert.equal(resumed.checkpoint.blueprint, '{"version":1}');
});

test('a task another live page is still working on is left to it', async () => {
  const { page } = browser(), first = page('first'), second = page('second');
  const task = first.journal.begin('object', SCOUT);
  const seen = await second.journal.load();
  assert.equal(seen[0].status, 'running', 'the first page still holds it');
  assert.equal(second.journal.claim(task.id), null, 'and it cannot be taken from it');
  // Once that page is gone, the task is seen for what it is.
  first.leave();
  assert.equal((await second.journal.load())[0].status, 'interrupted');
});

test('a view that closes hands its task on with what it reached, and another view takes it up', () => {
  const { page } = browser(), { journal } = page('first');
  const task = journal.begin('object', SCOUT);
  // The view was closed while the model wrote. The code it finished is kept for the view that opens next.
  const parked = journal.interrupt(task.id, 'closed', { stage: 'Ready to build', checkpoint: { code: 'root.add(new THREE.Group());' } });
  assert.deepEqual([parked.status, parked.reason, parked.stage], ['interrupted', 'closed', 'Ready to build']);
  assert.equal(journal.owns(task.id), false);
  const taken = journal.claim(task.id);
  assert.equal(taken.status, 'running');
  assert.equal(taken.checkpoint.code, 'root.add(new THREE.Group());');
  // While it runs here, it is not taken a second time.
  assert.equal(journal.claim(task.id), null);
});

test('a task that ends leaves the journal, and one that fails stays with its reason', async () => {
  const { kept, page } = browser(), { journal } = page('first');
  const done = journal.begin('object', SCOUT), lost = journal.begin('image', { title: 'A lighthouse', prompt: 'A lighthouse at dusk' });
  journal.keepPartial(done.id, 'half a scene');
  journal.end(done.id);
  assert.deepEqual(journal.tasks.value.map(task => task.id), [lost.id]);
  assert.equal(journal.partial(done.id), '', 'what the model had written is let go with it');
  const failed = journal.fail(lost.id, new Error('The image model is not installed'));
  assert.deepEqual([failed.status, failed.error], ['failed', 'The image model is not installed']);
  assert.equal(JSON.parse(kept.get(TASKS_KEY))[0].status, 'failed');
  // A failed task is not mistaken for one cut short when the page comes back, and can be put away.
  const again = page('second');
  assert.equal((await again.journal.load())[0].status, 'failed');
  assert.equal(again.journal.dismiss(lost.id), true);
  assert.deepEqual(again.journal.tasks.value, []);
  assert.deepEqual(JSON.parse(kept.get(TASKS_KEY)), []);
});

test('a running task is not dismissed, and what moves many times a second is not written each time', () => {
  const { kept, page } = browser(), { journal } = page('first');
  const task = journal.begin('object', SCOUT);
  assert.equal(journal.dismiss(task.id), false);
  const before = kept.get(TASKS_KEY);
  journal.note(task.id, { tokens: 1234 }, { save: false });
  assert.equal(journal.find(task.id).tokens, 1234);
  assert.equal(kept.get(TASKS_KEY), before);
  journal.note(task.id, { stage: 'Rendering' });
  assert.equal(JSON.parse(kept.get(TASKS_KEY))[0].tokens, 1234, 'the next stage writes it with the rest');
  assert.equal(journal.note('no-such-task', { stage: 'x' }), null);
});

test('a store that cannot be written loses nothing while the page lives', () => {
  const full = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); }, removeItem: () => {} };
  const warn = console.warn; console.warn = () => {};
  try {
    const journal = createTaskJournal({ storage: full, locks: null, lifetime: 'first' });
    const task = journal.begin('object', SCOUT);
    assert.equal(journal.of('object')[0].id, task.id);
    assert.equal(journal.keepPartial(task.id, 'text'), false);
    assert.equal(journal.note(task.id, { stage: 'Rendering' }).stage, 'Rendering');
    assert.doesNotThrow(() => createTaskJournal({ storage: undefined, locks: undefined, lifetime: 'none' }).begin('object', SCOUT));
  } finally { console.warn = warn; }
});

test('a journal that was damaged reads as empty, and without locks a task of an earlier page is taken as left', async () => {
  const { storage, kept } = browser();
  kept.set(TASKS_KEY, '{not json');
  assert.deepEqual(await createTaskJournal({ storage, locks: null, lifetime: 'first' }).load(), []);
  kept.set(TASKS_KEY, JSON.stringify([{ id: 'a', kind: 'object', status: 'running', lifetime: 'earlier', startedAt: 1, updatedAt: 2 }, 'junk', { kind: 'object' }]));
  const rows = await createTaskJournal({ storage, locks: null, lifetime: 'now' }).load();
  assert.deepEqual(rows.map(row => [row.id, row.status]), [['a', 'interrupted']]);
});

test('old unfinished tasks give way to new ones, but never one that is running', () => {
  const { page } = browser(), { journal } = page('first');
  const running = journal.begin('object', { title: 'still running' });
  for (let i = 0; i < KEPT_PER_KIND + 4; i++) journal.fail(journal.begin('object', { title: `failed ${i}` }).id, 'no');
  const kept = journal.of('object');
  assert.equal(kept.length, KEPT_PER_KIND);
  assert.ok(kept.some(task => task.id === running.id));
  assert.ok(kept.some(task => task.title === `failed ${KEPT_PER_KIND + 3}`), 'the newest are the ones kept');
  assert.ok(!kept.some(task => task.title === 'failed 0'));
  // Another kind of work is counted on its own.
  journal.begin('image', { title: 'an image' });
  assert.equal(journal.of('image').length, 1);
});

test('the request a refreshed page left the model answering is stopped once, and only when there was one', async () => {
  const { page } = browser(), first = page('first');
  const task = first.journal.begin('object', SCOUT);
  first.journal.keepPartial(task.id, 'const feet = new THREE.Group();\n');
  first.leave();

  // The page that comes after it stops what the model was still writing for the one before.
  const second = page('second'); let stopped = 0;
  const found = await second.journal.recover(async () => { stopped++; });
  assert.equal(found[0].status, 'interrupted');
  assert.equal(stopped, 1);
  // A view that opens later in the life of that page asks again: by then the model may be answering someone, and
  // nothing is stopped a second time.
  await second.journal.recover(async () => { stopped++; });
  assert.equal(stopped, 1);

  // A page that starts with nothing left running (the task is interrupted, and waiting to be taken up) stops nothing.
  second.leave();
  const third = page('third');
  assert.equal((await third.journal.recover(async () => { stopped++; }))[0].status, 'interrupted');
  assert.equal(stopped, 1);
});

test('how long ago a task was last at work is kept apart from when it was found', async () => {
  const { page, wait } = browser(), first = page('first');
  const task = first.journal.begin('object', SCOUT);
  first.journal.keepPartial(task.id, 'const feet = new THREE.Group();\n');
  const lastWritten = first.journal.find(task.id).updatedAt + 1;
  first.leave();
  // Found two days later: it was interrupted "now" as far as this page can tell, but it last did anything long before.
  wait(2 * 24 * 3600 * 1000);
  const [found] = await page('later').journal.load();
  assert.equal(found.lastSeenAt, lastWritten);
  assert.ok(found.interruptedAt - found.lastSeenAt > 24 * 3600 * 1000, 'a view decides from lastSeenAt whether to go on by itself');
});

test('a task begun before the journal was read adds to what the last page left', async () => {
  const { kept, page } = browser(), first = page('first');
  const left = first.journal.begin('object', SCOUT);
  first.leave();
  // A view that starts work at once, before it has asked what was left unfinished, must not write over it.
  const second = page('second');
  const begun = second.journal.begin('image', { title: 'A portrait' });
  assert.deepEqual(JSON.parse(kept.get(TASKS_KEY)).map(row => row.id), [left.id, begun.id]);
  const rows = await second.journal.load();
  assert.deepEqual(rows.map(row => [row.id, row.status]), [[left.id, 'interrupted'], [begun.id, 'running']]);
});

test('an image, a sound or a video is in its history from the moment it is asked for, whatever becomes of the request', async () => {
  const { page } = browser(), first = page('first'), { journal } = first;
  const rows = () => journal.of('image').map(row => [row.title, row.status, row.error || row.stage]);

  // Delivered: its result is in the history proper, and nothing is left here.
  const delivered = requestTask('image', '  A lighthouse\n at dusk ', journal);
  assert.deepEqual(rows(), [['A lighthouse at dusk', 'running', 'Generating']]);
  delivered.delivered();
  assert.equal(delivered.settle(), 'delivered');
  assert.deepEqual(rows(), []);

  // Failed: it stays, with the reason.
  const failed = requestTask('image', 'A harbour in fog', journal);
  assert.equal(failed.settle('Not enough free memory for this request.'), 'failed');
  assert.deepEqual(rows(), [['A harbour in fog', 'failed', 'Not enough free memory for this request.']]);

  // Neither a result nor an error: the model has to be downloaded first. The prompt waits to be tried again.
  const held = requestTask('image', 'A fox in snow', journal);
  assert.equal(held.settle(), 'held');
  assert.deepEqual(rows().at(-1), ['A fox in snow', 'interrupted', 'Waiting for its model']);
  assert.equal(journal.find(held.id).restart, true, 'it is asked for again from its prompt, not resumed');

  // Asked for again, it takes the place of the entry that did not end rather than standing beside it.
  const again = requestTask('image', 'A harbour in fog', journal);
  assert.deepEqual(rows().map(row => row.slice(0, 2)), [['A fox in snow', 'interrupted'], ['A harbour in fog', 'running']]);

  // The window is refreshed while it runs: the next page finds what was asked.
  first.leave();
  const found = (await page('second').journal.load()).find(row => row.id === again.id);
  assert.deepEqual([found.status, found.prompt, found.restart], ['interrupted', 'A harbour in fog', true]);

  // Nothing asked, nothing recorded.
  requestTask('image', '   ', journal).settle('ignored');
  assert.equal(journal.of('image').length, 2);
});
