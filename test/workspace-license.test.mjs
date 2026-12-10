import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {signLicense,verifyLicense,PRODUCT} from '../src/main/workspace/license.js';
const require=createRequire(import.meta.url);
const {privateKey,publicKey}=generateKeyPairSync('ed25519');

// The retired checkout authority (scripts/workspace/checkout.mjs) still signs receipts; a forged or foreign one is
// never accepted as its own.
test('a checkout receipt verifies only for its own workspace, untampered and not a test',()=>{
 const payload={product:PRODUCT,workspaceId:'00000000-0000-4000-8000-000000000001',purchaseId:'paid-1',issuedAt:Date.now(),perpetual:true};const receipt=signLicense(payload,privateKey);
 assert.ok(verifyLicense(receipt,publicKey,payload.workspaceId));
 assert.equal(verifyLicense(receipt,publicKey,'other'),null);assert.equal(verifyLicense({...receipt,body:receipt.body+'a'},publicKey,payload.workspaceId),null);
 assert.equal(verifyLicense(signLicense({...payload,test:true},privateKey),publicKey,payload.workspaceId),null);
 assert.equal(verifyLicense(signLicense({...payload,product:'protocol-unlock'},privateKey),publicKey,payload.workspaceId),null);
});

// AGENTS.md: no workspace license is required. Nothing in the app opens a checkout, verifies a receipt, reports,
// backs up or restores a licence, or holds a channel, a connector request, a team or a reminder on one.
test('nothing in the app checks, reports or keeps a workspace licence', () => {
  const read = file => fs.readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
  const bridge = read('preload.js').match(/workspace: Object\.fromEntries\((\[[^\]]*\])/)[1];
  assert.deepEqual(JSON.parse(bridge.replaceAll("'", '"')), ['demoOpen']);
  assert.doesNotMatch(read('main/workspace/ipc.js'), /workspace:(?!demoOpen)|licen[cs]e\(|status\(/);
  const main = read('main.js');
  const start = main.indexOf('async function performConnectorRequest');
  assert.ok(start > 0);
  assert.doesNotMatch(main.slice(start, main.indexOf('\n}\n', start)), /workspaceLicense/);
  for (const file of ['main.js', 'main/ipc/db.js', 'company-runtime.js', 'preload.js'])
    assert.doesNotMatch(read(file), /workspaceLicense|needsWorkspaceLicense|workspace\/license|workspace\??\.status\(|\.unlocked\b/, file);
});

// A team backup written while a licence existed may still carry its fields: it restores, without them.
test('a team backup that still carries licence fields restores without them', { timeout: 120000 }, async () => {
  const folder = fs.mkdtempSync(path.join(process.cwd(), '.company-tests-licence-'));
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'bonzai-licence-backup-'));
  try {
    const outfile = path.join(folder, 'licence-backup.mjs');
    await build({
      entryPoints: ['test/fixtures/company/licence-backup.js'], outfile, bundle: true, format: 'esm', platform: 'node', packages: 'external', logLevel: 'silent',
      plugins: [{ name: 'isolated-licence-backup', setup(builder) {
        builder.onResolve({ filter: /connection\.js$/ }, args => args.importer.includes('/src/main/') ? { path: path.resolve('test/fixtures/company/connection.js') } : null);
        builder.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }));
        builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: `export const app={getPath:()=>${JSON.stringify(data)}}`, loader: 'js' }));
      } }],
    });
    const result = spawnSync(require('electron'), [outfile], { encoding: 'utf8', timeout: 60000, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
    assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
    fs.rmSync(data, { recursive: true, force: true });
  }
});
