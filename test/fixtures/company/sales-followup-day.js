import assert from 'node:assert/strict';
import { get } from './connection.js';
import * as companies from '../../../src/main/db/repos/companies.js';
import * as sales from '../../../src/main/db/repos/companySales.js';
import { makeCharter } from '../../../src/services/company/charter.js';
import { dateIn, noonOf } from '../../../src/shared/proposalDay.js';

// Review 34, item 4. A follow-up day is a calendar day. The form read it as the UTC date of an instant it had taken at
// the device's noon: in Auckland's summer (UTC+13) that noon is the evening before in UTC, so each save moved the
// follow-up back a day. The form now sends the date itself, main keeps it as noon in the team's zone, and the form
// shows the day of that zone: saved as shown, any number of times, it stays the day the owner picked.
get();
for (const zone of ['Pacific/Auckland', 'America/St_Johns', 'America/Martinique', 'Pacific/Kiritimati']) {
  const id = `sales-${zone.split('/')[1].toLowerCase()}`;
  companies.save({ ...makeCharter({ name: id, mission: 'Sell.' }), id, status: 'active', demoMode: false, experience: { timezone: zone } });
  assert.equal(sales.snapshot(id).timeZone, zone, 'the form is told the zone its days are kept in');
  // A summer day and a winter day of that zone, and the day its clocks change.
  for (const picked of ['2027-01-15', '2027-07-15', '2027-04-04', '2027-09-26']) {
    let record = sales.saveRecord(id, { type: 'opportunity', stage: 'enquiry', title: `Contrat ${picked}`, customer: 'ACME', scope: 'Entretien annuel', nextAt: picked });
    assert.equal(record.nextAt, noonOf(picked, zone), `${zone}: kept as noon of the day picked`);
    for (let saves = 0; saves < 5; saves++) {
      // What the form shows, and sends back unchanged on the next save.
      const shown = dateIn(record.nextAt, sales.snapshot(id).timeZone);
      assert.equal(shown, picked, `${zone} ${picked}: save ${saves} shows the day picked`);
      record = sales.saveRecord(id, { ...record, nextAt: shown });
    }
    assert.equal(record.nextAt, noonOf(picked, zone));
  }
  // An instant, as an agent's action or an older record carries one, is kept as it is; a date that is none is refused.
  const instant = Date.UTC(2027, 2, 1, 9);
  assert.equal(sales.saveRecord(id, { type: 'opportunity', stage: 'enquiry', title: 'Relance', customer: 'ACME', scope: 'Devis', nextAt: instant }).nextAt, instant);
  assert.throws(() => sales.saveRecord(id, { type: 'opportunity', stage: 'enquiry', title: 'Relance', customer: 'ACME', scope: 'Devis', nextAt: '2027-02-30' }), /Invalid follow-up date/);
  assert.equal(sales.saveRecord(id, { type: 'opportunity', stage: 'enquiry', title: 'Sans suite', customer: 'ACME', scope: 'Devis', nextAt: null }).nextAt, null);
}
console.log('Sales follow-up day passed');
