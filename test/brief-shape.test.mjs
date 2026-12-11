import assert from 'node:assert/strict';
import test from 'node:test';
import { readableBrief, unreadLine, LINE_SHAPES } from '../src/shared/briefShape.js';
import { slotWords } from '../src/shared/proposalDay.js';

// Review 34, item 9. A brief the screen cannot word threw while rendering, and the maintenance view stayed on
// "Reading your records…" with nothing to tell the owner why. A brief with no sections fails where it is read, and
// the screen says the brief could not be read.
//
// Review 37, item 4. That check looked only at a line's code and references, so a proposed week without its days
// still threw and still read on for good, and a disputed fact without its values froze its line. One bad line also
// cost the owner every other line. Each code now has its own check, and a line that fails it is kept as a line that
// says it could not be read: the owner still sees, and decides, everything else.
const line = { code: 'work_orders_late', count: 2, params: { days: 3 }, refs: [{ type: 'work_order', id: 'wo-1', label: 'OI_000100004' }] };
const brief = (sections) => ({ generatedAt: 1, since: 0, seenAt: null, empty: false, sections: { arrived: [], done: [], decide: [], unplaced: [], watch: [], ...sections } });
const week = { key: '2026-W51', days: ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'] };
// The proposal the week repository returns (gmaoWeek.js propose).
const proposal = { week, technicians: ['Léa'], away: [], travel: { sites: 2, unlocated: 0 }, declined: false, accepted: null,
  placed: [{ orderId: 'wo-1', day: '2026-12-14', at: 1, technician: 'Léa', reasons: [] }], left: [], planned: [] };
const fact = { type: 'fact', id: 'customer/dupont#email', label: 'Dupont', kind: 'customer', fact: 'email', values: [{ value: 'a@dupont.test', sources: [] }, { value: 'b@dupont.test', sources: [] }] };
const unread = (at) => ({ code: 'unreadable', count: 1, params: {}, refs: [], unreadable: true, at });
const decide = (l) => readableBrief(brief({ decide: [l] })).sections.decide[0];

test('a brief the repositories build is read as it is', () => {
  const value = brief({
    watch: [line],
    decide: [{ code: 'week_proposed', count: 1, params: {}, refs: [], week: proposal }, { code: 'facts_disputed', count: 1, params: {}, refs: [fact] },
      { code: 'proposals_ready', count: 2, params: { type: 'work_order' }, refs: [], group: { key: 'g', sources: [{ name: 'export.csv' }], items: [{ actionId: 'a', title: 'OI 1' }] } }],
    done: [{ code: 'week_accepted', count: 3, params: {}, refs: [], week: { week, accepted: { count: 3, undoable: true } } }],
  });
  assert.deepEqual(readableBrief(value), value);
});

test('what a line leaves out reads as nothing, so the line still shows', () => {
  const read = decide({ code: 'actions_proposed' });
  assert.deepEqual([read.count, read.params, read.refs, read.unreadable], [0, {}, [], undefined]);
  // A code with no check of its own is read as it comes: whether a screen has words for it is that screen's to say.
  assert.equal(decide({ code: 'zz_unknown_kind', count: 2, refs: [{ type: 'zz', id: 'y', label: 'Inconnu' }] }).code, 'zz_unknown_kind');
});

test('a brief with no sections to show is a failed reading, never an endless one', () => {
  for (const value of [null, 'brief', {}, { sections: null }, { sections: [] }, brief({ watch: 'none' }), brief({ watch: null })])
    assert.throws(() => readableBrief(value), (e) => e.unreadable === true && e.message === 'Le point du jour n’a pas pu être lu.', JSON.stringify(value));
});

test('a line that cannot be worded says so in its place, and every other line is read', () => {
  const cannot = [
    // The record itself where its line should be: the shape that left the view loading (review 34).
    { type: 'drift', id: 'wo-9', workOrderId: 'wo-9', label: 'OI_000100009' },
    null,
    'line',
    { ...line, code: '' },
    { ...line, refs: [null] },
    { ...line, refs: 'wo-1' },
    { ...line, group: 'g' },
  ];
  for (const bad of cannot) {
    const read = readableBrief(brief({ watch: [line, bad, { ...line, code: 'drift' }] })).sections.watch;
    assert.deepEqual(read.map((l) => l.code), ['work_orders_late', 'unreadable', 'drift'], JSON.stringify(bad));
    assert.equal(read[1].at, 1, 'an unreadable line keeps its place, so two of them are told apart');
  }
  // It counts once, whatever its line counted: the heading never says nothing waits, and repeats no figure nobody can check.
  assert.deepEqual(decide(null), unread(0));
  assert.deepEqual(decide({ code: 'facts_disputed', count: 3, refs: [{ id: 'f', subject: 'Dupont', fact: 'email' }] }), unread(0));
  assert.deepEqual(decide({ code: 'week_proposed', count: 0, week: { days: null } }), unread(0));
  assert.deepEqual(unreadLine(4), unread(4));
});

test('each code is checked for what its screen reads', () => {
  const ok = (l) => assert.equal(decide(l).unreadable, undefined, JSON.stringify(l));
  const no = (l) => assert.equal(decide(l).unreadable, true, JSON.stringify(l));
  // A proposed week: the reviewer's line had a week with no days, and the heading read on for good.
  ok({ code: 'week_proposed', count: 1, week: proposal });
  ok({ code: 'week_proposed', count: 1, week: { ...proposal, away: undefined, travel: undefined } });
  no({ code: 'week_proposed', count: 1, week: { days: null }, refs: [] });
  no({ code: 'week_proposed', count: 1 });
  no({ code: 'week_proposed', count: 1, week: { ...proposal, week: '2026-W51' } });
  no({ code: 'week_proposed', count: 1, week: { ...proposal, week: { days: [] } } });
  no({ code: 'week_proposed', count: 1, week: { ...proposal, week: { days: ['lundi'] } } });
  no({ code: 'week_proposed', count: 1, week: { ...proposal, week: { days: ['2026-13-45'] } } });
  for (const field of ['placed', 'planned', 'left', 'technicians']) no({ code: 'week_proposed', count: 1, week: { ...proposal, [field]: null } });
  no({ code: 'week_proposed', count: 1, week: { ...proposal, placed: [{ day: '2026-12-14' }] } });
  no({ code: 'week_proposed', count: 1, week: { ...proposal, away: 'Léa' } });
  // An accepted week is named by its first day, and holds nothing else the screen reads.
  ok({ code: 'week_accepted', count: 3, week: { week } });
  no({ code: 'week_accepted', count: 3 });
  no({ code: 'week_accepted', count: 3, week: { week: { days: null } } });
  // A disputed fact is a question: without the values to choose from there is none to ask.
  ok({ code: 'facts_disputed', count: 1, refs: [fact] });
  ok({ code: 'facts_disputed', count: 1, refs: [{ id: 'f3', kind: 'zz', subject: 'Dupont', fact: 'zz', values: [{ value: 'a' }, { value: 'b' }] }] });
  no({ code: 'facts_disputed', count: 1, refs: [{ id: 'f1', subject: 'Dupont', fact: 'email' }] });
  no({ code: 'facts_disputed', count: 1, refs: [{ id: 'f2', subject: 'Dupont', fact: 'email', values: [null] }] });
  no({ code: 'facts_disputed', count: 1, refs: [{ id: 'f2', subject: 'Dupont', fact: 'email', values: [] }] });
  no({ code: 'facts_disputed', count: 1, refs: [{ id: 'f2', subject: 'Dupont', fact: 'email', values: [{ sources: [] }] }] });
  no({ code: 'facts_disputed', count: 1, refs: [{ id: 'f2', values: [{ value: 'a', sources: 'record' }] }] });
  no({ code: 'facts_disputed', count: 1, refs: [fact, { subject: 'Sans clé', values: fact.values }] });
  // A group decided as a whole lists its items on its card.
  ok({ code: 'proposals_ready', count: 2, group: { key: 'g', sources: [], items: [] } });
  no({ code: 'proposals_ready', count: 2 });
  no({ code: 'proposals_ready', count: 2, group: { key: 'g', sources: [{ name: 'a.csv' }] } });
  no({ code: 'proposals_held', count: 2, group: { key: 'g' } });
  // Every code checked here is one the maintenance view words: a check for a code nobody draws would guard nothing.
  assert.deepEqual(Object.keys(LINE_SHAPES).sort(), ['facts_disputed', 'proposals_ready', 'week_accepted', 'week_proposed']);
});

test('what is no instant is no date: its words are null, never a thrown error or 1 January 1970', () => {
  // The reviewer's records: a slot written "demain", a deadline left out, a zone no calendar holds.
  for (const none of [null, undefined, 'demain', '', NaN, Infinity, 8.7e15, -8.7e15, {}, [], true, new Date(0)]) {
    assert.equal(slotWords(none, 'fr', 'America/Martinique'), null, String(none));
    assert.equal(slotWords(none, 'fr', 'Mars/Olympus', { day: 'numeric', month: 'long' }), null, String(none));
  }
  const nine = Date.UTC(2026, 11, 14, 13, 0);
  assert.match(slotWords(nine, 'fr', 'America/Martinique', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }), /14 décembre.*09:00/);
  // A zone no calendar holds is read on the device's clock, as before: the instant is still said.
  assert.equal(typeof slotWords(nine, 'fr', 'Mars/Olympus'), 'string');
});
