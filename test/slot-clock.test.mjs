import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runFixture } from './helpers/company-fixture.mjs';
import { clockAt, instantAt, noonOf, dateIn, dayWords, slotWords, zoneNote, zoneName, slotZone, skippedClock, clockWords, typedInstant, zoneSuffix, sharedZone, shortTime } from '../src/shared/proposalDay.js';
import { nextSkipped } from './helpers/zone-place.mjs';
import { ZONE_ID } from './helpers/zone-place.mjs';
import { workOrderIntakePayload } from '../src/services/company/gmaoPresentation.js';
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
  assert.equal(zoneNote(device, 'fr'), '');
  assert.equal(zoneNote('', 'fr'), '', 'a time sent with no zone is read on the device, as before');
  assert.equal(slotZone('Not/AZone'), slotZone(''));
  // Named, it is the place's time in the reader's language (zoneName), the same words beside a time and after a label.
  const far = 'America/St_Johns' === device ? FDF : 'America/St_Johns';
  assert.equal(zoneNote(far, 'fr'), zoneName(far, 'fr'));
  assert.equal(slotWords(nine, 'fr', other).endsWith(` (${zoneName(other, 'fr')})`), true, slotWords(nine, 'fr', other));
  assert.equal(slotWords(nine, 'en', other).endsWith(` (${zoneName(other, 'en')})`), true, slotWords(nine, 'en', other));
  assert.doesNotMatch(slotWords(nine, 'fr', other), ZONE_ID, 'never the identifier');
  assert.doesNotMatch(slotWords(nine, 'fr', device), /\(/);
  // A day alone carries no zone beside it: it is that zone's day.
  assert.doesNotMatch(slotWords(nine, 'fr', other, { day: 'numeric', month: 'long' }), /\(/);
  if (other === FDF) assert.match(slotWords(nine, 'fr', FDF), /09:00 \(heure (normale )?de l[’']Atlantique\)$/);
  // The card books the hour of the contract's clock, and says it.
  const card = maintenanceProposalCard({ kind: 'slot', label: 'OI_000100006', scheduledAt: nine, timeZone: other }, { locale: 'fr', now: nine - 86400000 });
  assert.equal(card.args.at(-1).value.endsWith(` (${zoneName(other, 'fr')})`), true, card.args.at(-1).value);
  assert.ok(card.effect.includes(card.args.at(-1).value));
});

// Review 37, item 12. On the night a zone's clocks go forward, an hour of its clock does not exist: 02:30 in Paris on
// the last Sunday of March. A visit typed at that time was booked at 03:30 with nothing said, and at 01:30, an hour
// before the time meant, for a contract west of Greenwich. It is kept as far past the change as it was typed past the
// start of the missing hour, in every zone, and what was typed and what is kept are both given, to be said.
test('a time its zone\'s clock skips is kept past the change, the same east and west of Greenwich, and is told', () => {
  const GAPS = [
    ['Europe/Paris', '2027-03-28T02:30', '2027-03-28T03:30', Date.UTC(2027, 2, 28, 1, 30)],
    ['America/New_York', '2027-03-14T02:30', '2027-03-14T03:30', Date.UTC(2027, 2, 14, 7, 30)],
    ['America/Los_Angeles', '2027-03-14T02:00', '2027-03-14T03:00', Date.UTC(2027, 2, 14, 10, 0)],
    ['Pacific/Auckland', '2027-09-26T02:45', '2027-09-26T03:45', Date.UTC(2027, 8, 25, 14, 45)],
    // A zone whose clocks go forward by half an hour.
    ['Australia/Lord_Howe', '2027-10-03T02:15', '2027-10-03T02:45', Date.UTC(2027, 9, 2, 15, 45)],
  ];
  for (const [zone, asked, kept, ms] of GAPS) {
    assert.equal(instantAt(asked, zone), ms, `${zone}: ${asked} is kept at ${kept}`);
    assert.equal(clockAt(ms, zone), kept, zone);
    assert.deepEqual(skippedClock(asked, zone), { asked, kept, ms }, zone);
    assert.deepEqual(skippedClock(`${asked}:00`, zone), { asked, kept, ms }, 'a field that gives seconds');
    // The hour kept exists, and so do the minute before the missing hour and the hour after it.
    assert.equal(skippedClock(kept, zone), null);
    assert.equal(instantAt(kept, zone), ms, 'the hour kept is that hour, typed');
    assert.equal(skippedClock(`${asked.slice(0, 11)}01:59`, zone), null);
  }
  // A clock that exists is not told as moved: any hour where no clock changes, the hour a zone shows twice in
  // autumn, and what is no time at all.
  for (const [zone, clock] of [['America/Martinique', '2027-03-28T02:30'], ['UTC', '2027-03-28T02:30'], ['Europe/Paris', '2027-03-27T02:30'], ['Europe/Paris', '2027-03-29T02:30'], ['Europe/Paris', '2027-10-31T02:30'], ['America/New_York', '2027-11-07T01:30']])
    assert.equal(skippedClock(clock, zone), null, `${zone} ${clock}`);
  for (const none of ['', '2027-03-28', '2027-02-30T02:30', null, undefined, 9]) assert.equal(skippedClock(none, 'Europe/Paris'), null, String(none));
  // Every quarter hour of a year, as typed: it is the clock kept, or it is told with the clock kept, which is later
  // the same day by the length of the change. Only the nights the clocks go forward have any.
  const two = (n) => String(n).padStart(2, '0');
  for (const [zone, count, minutes] of [['Europe/Paris', 4, 60], ['America/New_York', 4, 60], ['Pacific/Auckland', 4, 60], ['Australia/Lord_Howe', 2, 30], ['America/Martinique', 0, 0], ['UTC', 0, 0]]) {
    const told = [];
    for (let day = Date.UTC(2027, 0, 1); day < Date.UTC(2028, 0, 1); day += 86400000) for (let q = 0; q < 96; q++) {
      const clock = `${new Date(day).toISOString().slice(0, 10)}T${two(Math.floor(q / 4))}:${two((q % 4) * 15)}`, skipped = skippedClock(clock, zone);
      if (!skipped) { assert.equal(clockAt(instantAt(clock, zone), zone), clock, `${zone} ${clock}`); continue; }
      told.push(skipped);
      assert.equal(skipped.kept.slice(0, 10), clock.slice(0, 10), `${zone} ${clock}: the same day`);
      assert.equal(Date.parse(`${skipped.kept}Z`) - Date.parse(`${clock}Z`), minutes * 60000, `${zone} ${clock}: kept ${skipped.kept}`);
      assert.equal(clockAt(skipped.ms, zone), skipped.kept);
    }
    assert.equal(told.length, count, `${zone}: ${told.map((t) => t.asked).join(', ')}`);
  }
  // Said as written, in the reader's words, whatever zone the device is in: no zone moves a clock that is only read.
  assert.equal(clockWords('2027-03-28T02:30', 'fr'), '02:30');
  assert.equal(clockWords('2027-03-28T03:30', 'en-GB'), '03:30');
  assert.equal(clockWords('2027-03-28T02:30', 'fr', { weekday: 'long', day: 'numeric', month: 'long' }), 'dimanche 28 mars');
  assert.equal(clockWords('2027-03-28T02:30', 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' }), 'Sunday 28 March');
  for (const none of ['', '2027-03-28', '2027-02-30T02:30', '2027-03-28T24:00', '2027-03-28T09:60', null, 9]) assert.equal(clockWords(none, 'fr'), '', String(none));
});

// Review 48. Every other date and time the owner types for a record (when a request was received, a technician's
// arrival and departure, a delivery, an offer's validity, a tender's deadline and its deposit) was read on the
// device's clock: typed in Auckland for a site in Fort-de-France, 09:00 was kept seventeen hours from the hour meant.
// Each is read on its record's clock, as a visit's slot is, and comes back as typed however often it is saved.
test('a date and time typed for a record is kept on the record\'s clock, whatever the device', () => {
  const nine = Date.UTC(2027, 0, 14, 13, 0), device = Intl.DateTimeFormat().resolvedOptions().timeZone;
  assert.equal(typedInstant('2027-01-14T09:00', FDF), nine);
  assert.equal(typedInstant('2027-01-14T09:00:00', FDF), nine, 'a field that gives seconds');
  assert.equal(typedInstant('2027-01-15T02:00', 'Pacific/Auckland'), nine);
  // Saved and opened again three times, the time is the one typed, across each zone's clock changes.
  for (const zone of [FDF, 'America/St_Johns', 'Pacific/Auckland', 'Europe/Paris', 'UTC']) for (const typed of ['2027-01-14T09:00', '2027-03-28T11:00', '2027-10-31T02:30', '2027-12-31T23:45']) {
    let kept = typedInstant(typed, zone);
    for (let i = 0; i < 3; i++) kept = typedInstant(clockAt(kept, zone), zone);
    assert.equal(clockAt(kept, zone), typed, `${zone} ${typed}`);
  }
  // A time written with its own offset, as a record or another program gives it, is that instant in any zone.
  assert.equal(typedInstant('2027-01-14T13:00:00.000Z', 'Pacific/Auckland'), nine);
  assert.equal(typedInstant('2027-01-14T09:00:00-04:00', 'Europe/Paris'), nine);
  // A time the clock skips is the hour kept, the one the line under the field names.
  assert.equal(typedInstant('2027-03-28T02:30', 'Europe/Paris'), skippedClock('2027-03-28T02:30', 'Europe/Paris').ms);
  // Nothing typed, or what is no time, is none: never 1 January 1970, and never "not a number" sent to be saved.
  for (const none of ['', '  ', '2027-01-14', '2027-02-30T09:00', '2027-01-14T24:00', 'demain', null, undefined, 9]) assert.equal(typedInstant(none, FDF), null, String(none));
  // What a new work order sends as the time its request was received is read on the clock the view passes, and on
  // the device's, as before, only where none is known.
  assert.equal(workOrderIntakePayload({ title: 'Panne', siteId: 's', receivedAt: '2027-01-14T09:00' }, FDF).receivedAt, nine);
  assert.equal(workOrderIntakePayload({ receivedAt: '2027-01-14T09:00' }, 'Pacific/Auckland').receivedAt, nine - 17 * 3600000);
  assert.equal(workOrderIntakePayload({ receivedAt: '2027-01-14T09:00' }).receivedAt, instantAt('2027-01-14T09:00', device));
  assert.equal(workOrderIntakePayload({ receivedAt: '2027-01-14T13:00:00.000Z' }, FDF).receivedAt, nine);
  // A visit typed as preventive is sent as preventive, and anything else as a repair. Its planned day is a day where
  // the site is: noon there, so the 1st stays the 1st, in its month, whatever clock the device reads.
  const first = workOrderIntakePayload({ type: 'preventive', plannedOn: '2027-03-01' }, FDF);
  assert.deepEqual([first.type, first.preventiveDueAt], ['preventive', Date.UTC(2027, 2, 1, 16)]);
  assert.equal(dateIn(first.preventiveDueAt, FDF), '2027-03-01');
  assert.equal(workOrderIntakePayload({ type: 'preventive', plannedOn: '2027-03-01' }, 'Pacific/Auckland').preventiveDueAt, Date.UTC(2027, 1, 28, 23));
  assert.deepEqual(['corrective', undefined, 'curative', ''].map((type) => workOrderIntakePayload({ type }, FDF).type), ['corrective', 'corrective', 'corrective', 'corrective']);
  // No day, or what is no day, is none: never "not a number" sent to be saved.
  for (const none of ['', undefined, null, '2027-02-30', 'demain']) assert.equal(workOrderIntakePayload({ type: 'preventive', plannedOn: none }, FDF).preventiveDueAt, undefined, String(none));
  // The zone is written after a field's label only when the device reads another.
  const other = device === FDF ? 'Europe/Paris' : FDF;
  assert.deepEqual([zoneSuffix(device, 'fr'), zoneSuffix('', 'fr'), zoneSuffix(other, 'fr'), zoneSuffix(other, 'en')], ['', '', ` (${zoneName(other, 'fr')})`, ` (${zoneName(other, 'en')})`]);
});

// Review 64, D1. The zone beside a time was its identifier, "America/Martinique": a path to an owner, cut at its
// stroke in the planning's narrow day. A zone is named as an owner reads it, the time of a place in the app's
// language, by the names the system itself uses (Intl's generic long name). The identifier is kept for programs and
// the log, and is never what a screen says.
// Review 66. Under every hour of a month's narrow day the zone's name took four lines of each card. A view whose
// records are all on one zone names it once, in its header, and words each hour without it; records on different zones
// keep their own names. And an hour is written as the reader's language writes a short time.
test("a view's records on one zone share it, and an hour is written as the language writes a short time", () => {
  const device = Intl.DateTimeFormat().resolvedOptions().timeZone, other = device === FDF ? 'Europe/Paris' : FDF, third = 'Asia/Tokyo';
  assert.equal(sharedZone([other, other, other]), other, 'one zone: named once by the view');
  assert.equal(sharedZone([other, third]), null, 'two zones: each record names its own');
  assert.equal(sharedZone([]), null, 'no hour shown, no zone to name');
  // A record sent with no zone is read on the device's clock, as its hour is worded.
  assert.deepEqual([sharedZone([undefined, '']), sharedZone(['', other])], [device, null]);
  assert.equal(sharedZone(new Set([other])), other, 'any list of zones');
  // The hour a line says when its view has named the zone: the same words, without the name.
  const nine = Date.UTC(2027, 0, 14, 13, 0), options = { day: '2-digit', month: 'short', ...shortTime('fr') };
  const alone = slotWords(nine, 'fr', other, options, false);
  assert.doesNotMatch(alone, /\(/);
  assert.equal(slotWords(nine, 'fr', other, options), `${alone} (${zoneName(other, 'fr')})`);
  assert.equal(slotWords(NaN, 'fr', other, options, false), null, 'and what is no instant is still no words');
  // "2:00 AM" in English, "02:00" in French: never "02:00 AM", never "2:00" for a French reader.
  const said = (clock, locale) => clockWords(clock, locale).replace(/\s/g, ' ');
  assert.deepEqual([said('2027-01-12T02:00', 'en'), said('2027-01-12T14:30', 'en'), said('2027-01-12T00:05', 'en')], ['2:00 AM', '2:30 PM', '12:05 AM']);
  assert.deepEqual([said('2027-01-12T02:00', 'fr'), said('2027-01-12T14:30', 'fr'), said('2027-01-12T00:05', 'fr')], ['02:00', '14:30', '00:05']);
  assert.deepEqual([shortTime('en'), shortTime('fr')], [{ hour: 'numeric', minute: '2-digit' }, { hour: '2-digit', minute: '2-digit' }]);
  // Beside a day the hour keeps the language's form.
  assert.match(slotWords(Date.UTC(2027, 0, 12, 6, 0), 'en', FDF, { day: '2-digit', month: 'short', ...shortTime('en') }, false).replace(/\s/g, ' '), /^Jan 12,? (at )?2:00 AM$/);
  assert.match(slotWords(Date.UTC(2027, 0, 12, 6, 0), 'fr', FDF, { day: '2-digit', month: 'short', ...shortTime('fr') }, false).replace(/\s/g, ' '), /^12 janv\.?,? (à )?02:00$/);
  // A language Intl does not know is written as the default is, and never throws.
  assert.equal(typeof shortTime('xx-not-a-language').hour, 'string');
});

test("a zone is named as a place's time in the reader's language, never by its identifier", () => {
  // Engines word a name by their own data: "heure de l’Atlantique" or "heure normale de l’Atlantique".
  const WORDS = {
    fr: { [FDF]: /^heure (normale )?de l[’']Atlantique$/, 'Europe/Paris': /^heure (normale )?d[’']Europe centrale$/, 'Pacific/Auckland': /^heure (normale )?de la Nouvelle-Zélande$/, 'America/St_Johns': /^heure (normale )?de Terre-Neuve$/ },
    en: { [FDF]: /^Atlantic (Standard )?Time$/, 'Europe/Paris': /^Central European (Standard )?Time$/, 'Pacific/Auckland': /^New Zealand (Standard )?Time$/, 'America/St_Johns': /^Newfoundland (Standard )?Time$/ },
  };
  for (const [locale, zones] of Object.entries(WORDS)) for (const [zone, words] of Object.entries(zones)) assert.match(zoneName(zone, locale), words, `${zone} in ${locale}`);
  // In each of the app's languages: a name in words, with no stroke and no underscore, and not the identifier.
  for (const locale of ['en', 'zh', 'ko', 'ja', 'es', 'fr', 'ru']) for (const zone of [FDF, 'Europe/Paris', 'Pacific/Auckland', 'America/St_Johns', 'America/Cayenne', 'Indian/Reunion', 'Asia/Tokyo', 'America/Argentina/Buenos_Aires']) {
    const name = zoneName(zone, locale);
    assert.ok(name && name === name.trim() && !/[/_]/.test(name) && name !== zone, `${zone} in ${locale}: "${name}"`);
  }
  // The language is the reader's, not the device's.
  assert.notEqual(zoneName(FDF, 'fr'), zoneName(FDF, 'en'));
  assert.notEqual(zoneName(FDF, 'ja'), zoneName(FDF, 'en'));
  // UTC is UTC in every language, however it is spelled; what names no zone has no name.
  for (const locale of ['fr', 'en', 'ja']) assert.deepEqual([zoneName('UTC', locale), zoneName('Etc/UTC', locale)], ['UTC', 'UTC']);
  for (const none of ['', null, undefined, 'Not/AZone', 'Paris', 9]) assert.equal(zoneName(none, 'fr'), '', String(none));
  // An engine that knows no generic names (an older one) still says a place, in words: the one the identifier ends on.
  const Real = Intl.DateTimeFormat;
  Intl.DateTimeFormat = function (locale, options) { if (options?.timeZoneName === 'longGeneric') throw new RangeError('no generic names'); return new Real(locale, options); };
  try {
    assert.equal(zoneName('America/Indiana/Tell_City', 'fr'), 'Tell City');
    assert.equal(zoneName('Africa/Porto-Novo', 'en'), 'Porto-Novo');
  } finally { Intl.DateTimeFormat = Real; }
});

// The screen tests type the hour a clock skips, so they look for the next night it does. They stepped 24 hours at a
// time from now: in the last hour of the day in Paris, a day later is already past midnight on the day after the
// clocks go forward, so that day was never tried, and both tests failed every evening from 23:00 to midnight (and
// Auckland's from midnight to 01:00 there). The search goes by calendar days.
test('the night a clock skips an hour is found from any hour of the day', () => {
  const HOUR = 3600000;
  // Every quarter of an hour of the two days a week before the clocks go forward: the answer never depends on the
  // hour it is asked at.
  for (const [zone, from, asked, kept] of [
    ['Europe/Paris', Date.UTC(2027, 2, 20), '2027-03-28T02:30', '2027-03-28T03:30'],
    ['Pacific/Auckland', Date.UTC(2027, 8, 18), '2027-09-26T02:30', '2027-09-26T03:30'],
  ])
    for (let quarter = 0; quarter < 192; quarter++) {
      const now = from + quarter * HOUR / 4, gap = nextSkipped(zone, '02:30', now);
      assert.deepEqual([gap?.asked, gap?.kept], [asked, kept], `${zone}, asked at ${new Date(now).toISOString()}`);
    }
  // The evening the tests failed on: 23:30 in Paris on 11 December 2026, months before the night itself.
  assert.equal(nextSkipped('Europe/Paris', '02:30', Date.UTC(2026, 11, 11, 22, 30)).asked, '2027-03-28T02:30');
  // The day itself is not "the next night": asked after the jump, the answer is next year's.
  assert.equal(nextSkipped('Europe/Paris', '02:30', Date.UTC(2027, 2, 28, 12)).asked, '2028-03-26T02:30');
  // A zone whose clock never goes forward has no such night.
  assert.equal(nextSkipped('America/Martinique', '02:30', Date.UTC(2026, 11, 11)), null);
});

test('the same holds on a device in Auckland and in St. John\'s', { skip: !!process.env.BONZAI_ZONE_CHILD }, () => {
  // A run started from inside the test runner inherits its context and reports nothing, pass or fail: the child
  // gets none, and must say it ran the seven tests above.
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  for (const TZ of DEVICES) {
    const run = spawnSync(process.execPath, ['--test', fileURLToPath(import.meta.url)], { env: { ...env, TZ, BONZAI_ZONE_CHILD: '1' }, encoding: 'utf8' });
    assert.equal(run.status, 0, `${TZ}\n${run.stdout}\n${run.stderr}`);
    assert.match(run.stdout, /pass 7\b[\s\S]*fail 0\b/, `${TZ}\n${run.stdout}`);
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
