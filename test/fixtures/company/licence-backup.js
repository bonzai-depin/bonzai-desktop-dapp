// Business reason: there is no workspace licence any more (AGENTS.md). A team backup written while there was one may
// still carry its fields; restoring it neither fails nor brings any of them back, and the restored team works.
import assert from 'node:assert/strict';
import * as companies from '../../../src/main/db/repos/companies.js';
import * as issues from '../../../src/main/db/repos/issues.js';
import * as portability from '../../../src/main/db/repos/companyPortability.js';
import { makeCharter } from '../../../src/services/company/charter.js';

companies.save({ ...makeCharter({ name: 'Ledger', mission: 'Keep an honest record.' }), id: 'ledger', status: 'active', demoMode: false });
issues.create('ledger', { title: 'Send the quote', assigneeRole: 'CSO' });

const licence = { workspaceId: '00000000-0000-4000-8000-000000000000', receipt: { body: 'e30', signature: 'AA' } };
const status = { unlocked: false, licensed: true, bypassed: false, price: { currency: 'USDC', units: '1000000', decimals: 6, label: '1 USDC' } };
const bundle = JSON.parse(JSON.stringify(portability.exportBundle('ledger')));
Object.assign(bundle, { workspaceLicense: licence, license: status });
Object.assign(bundle.charter, { workspaceLicense: licence, license: status, ...status, receipt: licence.receipt });

const restored = portability.importBundle(bundle);
assert.ok(restored?.id && restored.id !== 'ledger', 'the old backup restores as a copy');
const charter = companies.getById(restored.id);
for (const key of ['workspaceLicense', 'license', 'licensed', 'unlocked', 'bypassed', 'receipt', 'price'])
  assert.equal(key in charter, false, `the restored team carries no ${key}`);
assert.deepEqual(issues.list(restored.id).map(issue => issue.title), ['Send the quote'], 'its work comes back');
companies.setStatus(restored.id, 'active');
assert.equal(companies.getById(restored.id).status, 'active', 'and it can be resumed');
console.log('PASS: a backup carrying licence fields restores without them');
