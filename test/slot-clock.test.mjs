import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runFixture } from './helpers/company-fixture.mjs';
import { clockAt, instantAt, noonOf, dateIn, dayWords, slotWords, zoneNote, slotZone } from '../src/shared/proposalDay.js';
import { maintenanceProposalCard } from '../src/services/company/approvalCard.js';

// Review 34, item 4. A visit is kept on its contract's clock and a follow-up on its team's calendar, wherever the
// owner's device is. These run in the machine's zone and again in Pacific/Auckland and America/St_Johns: the clock
// read and the instant kept never depend on the device, and only the zone's name beside a time does.
const DEVICES = ['Pacific/Auckland', 'America/St_Johns'];
const FDF = 'America/Martinique';

test('a slot reads on its zone\'s clock and a typed time is kept on it, whatever the device', () => {
  const nine = Date.UTC(2027, 0, 14, 13, 0);
  assert.equal(clockAt(nine, FDF), '2027-01-14T09:00');
  assert.equal(instantAt('2027-01-14T09:00', FDF), nine);
  // A half-hour zone, and a zone ahead of UTC by thirteen hours in its summer.
  assert.equal(clockAt(nine, 'America/St_Johns'), '2027-01-14T09:30');
  assert.equal(clockAt(nine, 'Pacific/Auckland'), '2027-01-15T02:00');
  assert.equal(instantAt('2027-01-15T02:00', 'Pacific/Auckland'), nine);
  // Every quarter hour of a year comes back as typed, across each zone's clock changes.
  for (const zone of [FDF, 'America/St_Johns', 'Pacific/Auckland', 'Europe/Paris', 'UTC'])
    for (let ms = Date.UTC(2027, 0, 1); ms < Date.UTC(2028, 0, 1); ms += 7 * 3600000 + 15 * 60000) assert.equal(instantAt(clockAt(ms, zone), zone), ms, `${zone} ${new Date(ms).toISOString()}`);
  // What a field gives with seconds is the same minute; what is no time is none.
  assert.equal(instantAt('2027-01-14T09:00:00', FDF), nine);
  for (const none of ['', '2027-01-14', '2027-02-30T09:00', '2027-01-14T24:00', '2027-01-14T09:60', null, 9]) assert.ok(Number.isNaN(instantAt(none, FDF)), String(none));
  assert.deepEqual([clockAt(NaN, FDF), clockAt(9e15, FDF)], ['', '']);
  // Noon of a day is that day's 12:00 on the same clock.
  assert.equal(noonOf('2027-01-14', FDF), instantAt('2027-01-14T12:00', FDF));
  assert.equal(dateIn(noonOf('2027-09-26', 'Pacific/Auckland'), 'Pacific/Auckland'), '2027-09-26');
});

test('a time is named with its zone only when the device reads another', () => {
  const nine = Date.UTC(2027, 0, 14, 13, 0), device = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const other = device === FDF ? 'Europe/Paris' : FDF;
  assert.equal(zoneNote(device), '');
  assert.equal(zoneNote(''), '', 'a time sent with no zone is read on the device, as before');
  assert.equal(slotZone('Not/AZone'), slotZone(''));
  assert.equal(zoneNote('America/St_Johns' === device ? FDF : 'America/St_Johns'), 'America/St_Johns' === device ? FDF : 'America/St Johns');
  assert.match(slotWords(nine, 'fr', other), new RegExp(`\\(${other}\\)$`));
  assert.doesNotMatch(slotWords(nine, 'fr', device), /\(/);
  // A day alone carries no zone beside it: it is that zone's day.
  assert.doesNotMatch(slotWords(nine, 'fr', other, { day: 'numeric', month: 'long' }), /\(/);
  if (other === FDF) assert.match(slotWords(nine, 'fr', FDF), /09:00 \(America\/Martinique\)$/);
  // The card books the hour of the contract's clock, and says it.
  const card = maintenanceProposalCard({ kind: 'slot', label: 'OI_000100006', scheduledAt: nine, timeZone: other }, { locale: 'fr', now: nine - 86400000 });
  assert.match(card.args.at(-1).value, new RegExp(`\\(${other}\\)$`));
  assert.ok(card.effect.includes(card.args.at(-1).value));
});

test('the same holds on a device in Auckland and in St. John\'s', { skip: !!process.env.BONZAI_ZONE_CHILD }, () => {
  // A run started from inside the test runner inherits its context and reports nothing, pass or fail: the child
  // gets none, and must say it ran the two tests above.
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  for (const TZ of DEVICES) {
    const run = spawnSync(process.execPath, ['--test', fileURLToPath(import.meta.url)], { env: { ...env, TZ, BONZAI_ZONE_CHILD: '1' }, encoding: 'utf8' });
    assert.equal(run.status, 0, `${TZ}\n${run.stdout}\n${run.stderr}`);
    assert.match(run.stdout, /pass 2\b[\s\S]*fail 0\b/, `${TZ}\n${run.stdout}`);
  }
});

test('a follow-up day stays the day picked however often it is saved, in Auckland as in St. John\'s', { skip: !!process.env.BONZAI_ZONE_CHILD }, async () => {
  await runFixture('test/fixtures/company/sales-followup-day.js', /Sales follow-up day passed/);
  for (const TZ of DEVICES) {
    const before = process.env.TZ;
    process.env.TZ = TZ;
    try { await runFixture('test/fixtures/company/sales-followup-day.js', /Sales follow-up day passed/); } finally { if (before === undefined) delete process.env.TZ; else process.env.TZ = before; }
  }
});

// Review 37, item 5. The list of customer cases worded a follow-up day on the device's clock, while the form it opens
// shows and saves the day on the team's: for an owner far from the team the list was a day off the form. The day is
// kept at noon in the team's zone, and the list now says that day, in that zone, on any device.
test('a kept day is said as the day its date field shows, whatever the device', { skip: !!process.env.BONZAI_ZONE_CHILD }, () => {
  const TEAMS = ['Pacific/Kiritimati', 'Pacific/Auckland', 'Asia/Tokyo', 'Europe/Paris', 'UTC', 'America/Martinique', 'America/Los_Angeles', 'Pacific/Pago_Pago'];
  const DATES = ['2026-12-14', '2026-12-31', '2027-01-01', '2027-03-28'];
  // Here first: the words are the date the field shows, day and month and year, in the reader's order.
  for (const zone of TEAMS) for (const date of DATES) {
    const kept = noonOf(date, zone), [year, month, day] = date.split('-');
    assert.equal(dateIn(kept, zone), date, `${zone} ${date}`);
    assert.equal(dayWords(kept, 'fr', zone), `${day}/${month}/${year}`, `${zone} ${date}`);
    assert.equal(dayWords(kept, 'en-US', zone), `${Number(month)}/${Number(day)}/${year}`, `${zone} ${date}`);
    assert.equal(dayWords(kept, 'ja', zone), `${year}/${Number(month)}/${Number(day)}`, `${zone} ${date}`);
  }
  // No day is no words, and a zone no calendar holds reads as the form does (UTC): list and form never part.
  for (const none of [null, undefined, NaN, 'demain', 8.7e15]) assert.equal(dayWords(none, 'fr', 'Europe/Paris'), '');
  const kept = noonOf('2026-12-14', 'Pacific/Auckland');
  assert.equal(dayWords(kept, 'fr', 'Mars/Olympus'), '13/12/2026');
  assert.equal(dateIn(kept, 'Mars/Olympus'), '2026-12-13');
  assert.equal(dayWords(kept, 'fr', 'Pacific/Auckland', { weekday: 'long', day: 'numeric', month: 'long' }), 'lundi 14 décembre');
  // Then on devices at both ends of the clock and in between: the same words everywhere, where the device's own
  // clock would have said another day for some of the thirty-two.
  const code = `import { noonOf, dayWords } from ${JSON.stringify(new URL('../src/shared/proposalDay.js', import.meta.url).href)};
    const out = { said: [], device: [] };
    for (const zone of ${JSON.stringify(TEAMS)}) for (const date of ${JSON.stringify(DATES)}) {
      const kept = noonOf(date, zone);
      out.said.push(dayWords(kept, 'fr', zone));
      out.device.push(new Date(kept).toLocaleDateString('fr'));
    }
    console.log(JSON.stringify(out));`;
  const expected = TEAMS.flatMap(() => DATES.map((date) => date.split('-').reverse().join('/')));
  let off = 0;
  for (const TZ of ['Pacific/Kiritimati', 'Pacific/Auckland', 'Europe/Paris', 'America/Los_Angeles', 'Pacific/Pago_Pago']) {
    const { NODE_TEST_CONTEXT: _context, ...env } = process.env;
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...env, TZ }, encoding: 'utf8' });
    assert.equal(run.status, 0, `${TZ}\n${run.stderr}`);
    const { said, device } = JSON.parse(run.stdout.trim());
    assert.deepEqual(said, expected, TZ);
    off += device.filter((words, i) => words !== expected[i]).length;
  }
  assert.ok(off > 0, 'the device clock is a day off for some of these: the reason the list reads the team zone');
});

