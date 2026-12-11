import assert from 'node:assert/strict';
import test from 'node:test';
import { readableBrief } from '../src/shared/briefShape.js';

// Review 34, item 9. A brief holding a line the screen cannot word threw while rendering, and the maintenance view
// stayed on "Reading your records…" with nothing to tell the owner why. Such a reading now fails where it is read,
// and the screen says the brief could not be read.
const line = { code: 'work_orders_late', count: 2, params: { days: 3 }, refs: [{ type: 'work_order', id: 'wo-1', label: 'OI_000100004' }] };
const brief = (sections) => ({ generatedAt: 1, since: 0, seenAt: null, empty: false, sections: { arrived: [], done: [], decide: [], unplaced: [], watch: [], ...sections } });

test('a brief the repositories build is read as it is', () => {
  const value = brief({ watch: [line] });
  assert.deepEqual(readableBrief(value), value);
});

test('what a line leaves out reads as nothing, so the line still shows', () => {
  const read = readableBrief(brief({ decide: [{ code: 'week_proposed', week: { week: '2026-W50' } }] })).sections.decide[0];
  assert.deepEqual([read.count, read.params, read.refs, read.week], [0, {}, [], { week: '2026-W50' }]);
});

test('a brief the screen cannot word is a failed reading, never an endless one', () => {
  const unreadable = [
    null,
    'brief',
    {},
    { sections: [] },
    brief({ watch: 'none' }),
    // The record itself where its line should be: the shape that left the view loading.
    brief({ watch: [{ type: 'drift', id: 'wo-9', workOrderId: 'wo-9', label: 'OI_000100009' }] }),
    brief({ watch: [null] }),
    brief({ watch: [{ ...line, code: '' }] }),
    brief({ watch: [{ ...line, refs: [null] }] }),
    brief({ watch: [{ ...line, refs: 'wo-1' }] }),
  ];
  for (const value of unreadable)
    assert.throws(() => readableBrief(value), (e) => e.unreadable === true && e.message === 'Le point du jour n’a pas pu être lu.', JSON.stringify(value));
});
