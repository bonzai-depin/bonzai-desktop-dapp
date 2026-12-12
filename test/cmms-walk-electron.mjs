// Run: npx electron test/cmms-walk-electron.mjs
// The maintenance revamp in a real Electron process: its own temporary profile, database file,
// Vite server and listener port. It never touches a running BonzAI or its data, and reads no file
// outside the repository; every record is synthetic.
import { app, BrowserWindow } from 'electron';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = mkdtempSync(path.join(os.tmpdir(), 'bonzai-cmms-walk-'));
const repo = fileURLToPath(new URL('..', import.meta.url));
app.setPath('userData', path.join(root, 'profile'));
app.on('window-all-closed', () => {});
// Vite's cache must sit under the repository to resolve dependencies; it is removed at the end.
const cacheDir = path.join(repo, 'node_modules', `.vite-cmms-walk-${process.pid}`);
let vite, win, exitCode = 0, close = () => {};
const deadline = setTimeout(() => { console.error('FAIL: the walk timed out'); app.exit(1); }, 180000);
const pass = (text) => console.log(`PASS: ${text}`);
const page = (code) => win.webContents.executeJavaScript(`(async () => { ${code} })()`, true);
const waitFor = async (code, what) => {
  for (const until = Date.now() + 15000; Date.now() < until;) { if (await page(`return ${code}`)) return; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Timed out waiting for ${what}`);
};
const freePort = () => new Promise((done) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); }); });

app.whenReady().then(async () => {
  try {
    // ── 1. The upgrade, on a database file, through the app's own opener and runner ──────────
    const connection = await import('../src/main/db/connection.js');
    const { runMigrations } = await import('../src/main/db/migrate.js');
    const { db, dbPath } = connection.open();
    close = connection.close;
    assert.ok(dbPath.startsWith(root), 'the database is the temporary one');
    const dir = path.join(repo, 'src/main/db/migrations'), files = readdirSync(dir).filter((n) => n.endsWith('.sql')).sort();
    db.exec('CREATE TABLE IF NOT EXISTS _migrations (id TEXT PRIMARY KEY, hash TEXT NOT NULL, applied_at INTEGER NOT NULL)');
    for (const name of files.filter((n) => n < '0032')) {
      const sql = readFileSync(path.join(dir, name), 'utf8');
      db.exec(sql);
      db.prepare('INSERT INTO _migrations (id, hash, applied_at) VALUES (?, ?, 1)').run(name, createHash('sha256').update(sql).digest('hex'));
    }
    const companies = await import('../src/main/db/repos/companies.js'), gmao = await import('../src/main/db/repos/gmao.js'), ops = await import('../src/main/db/repos/gmaoOperations.js');
    const { makeCharter } = await import('../src/services/company/charter.js');
    const charter = (id, name) => ({ ...makeCharter({ name, mission: 'Maintain client sites' }), id, name, status: 'active', roles: { CEO: { companion: 'a' } } });
    companies.save(charter('old', 'Ancien atelier'));
    gmao.bootstrap('old');
    const oldClient = ops.saveClient('old', { name: 'ANCIEN CLIENT' }), oldSite = gmao.saveSite('old', { name: 'SITE ANCIEN', trigram: 'ANC', clientId: oldClient.id });
    const oldToken = 'U'.repeat(43), now = Date.now();
    // Written as that version wrote it: today's code files a work order with columns it did not have.
    const oldOrder = { id: 'old-order' };
    db.prepare("INSERT INTO gmao_work_orders (id, company_id, site_id, work_order_number, type, status, priority, title, source, reported_at, received_at, quote_status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(oldOrder.id, 'old', oldSite.id, 'OT-2026-00001', 'corrective', 'reported', 'P2', 'Intervention ancienne', 'manual', now, now, 'not_required', now, now);
    db.prepare('INSERT INTO gmao_client_links (id, company_id, client_id, token_hash, created_by, created_at, expires_at) VALUES (?,?,?,?,?,?,?)').run('old-link', 'old', oldClient.id, createHash('sha256').update(oldToken).digest('hex'), 'Owner', now, now + 30 * 86400000);
    const before = db.prepare('SELECT * FROM gmao_work_orders WHERE id=?').get(oldOrder.id);
    const ran = runMigrations();
    assert.deepEqual(ran.applied, files.filter((n) => n >= '0032'));
    assert.deepEqual(runMigrations().applied, []);
    const after = db.prepare('SELECT * FROM gmao_work_orders WHERE id=?').get(oldOrder.id);
    for (const k of Object.keys(before)) assert.deepEqual(after[k], before[k], `work order ${k}`);
    assert.equal(db.pragma('integrity_check', { simple: true }), 'ok');
    pass(`upgrade: a database file at 0031 took ${ran.applied.length} migrations in Electron's SQLite and kept its work order`);

    // ── 2. The app's own IPC handlers and preload, and the real views on a local Vite server ──
    const { registerDbIpc } = await import('../src/main/ipc/db.js');
    registerDbIpc({});
    const esbuild = await import('esbuild');
    const preload = path.join(root, 'preload.js');
    await esbuild.build({ entryPoints: [path.join(repo, 'src/preload.js')], bundle: true, platform: 'node', format: 'cjs', external: ['electron'], outfile: preload, logLevel: 'silent' });
    const { createServer } = await import('vite');
    vite = await createServer({
      root: repo, configFile: path.join(repo, 'vite.renderer.config.ts'), cacheDir, logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, strictPort: false },
      plugins: [{
        name: 'cmms-walk-fixture',
        resolveId(id) { if (id === 'virtual:cmms-walk') return '\0cmms-walk'; },
        load(id) {
          if (id !== '\0cmms-walk') return;
          return `import { createApp, h, ref } from 'vue';
            import '/src/assets/tokens.css';
            import Brief from '/src/components/company/CompanyMaintenanceBrief.vue';
            import Links from '/src/components/company/CompanyTechnicianLinks.vue';
            import FirstRun from '/src/components/company/CompanyMaintenanceFirstRun.vue';
            import Intake from '/src/components/company/CompanyIntake.vue';
            import { makeCharter } from '/src/services/company/charter.js';
            import { importIntakeFile } from '/src/services/company/intakeFiles.js';
            import { processIntake } from '/src/services/company/intakeRunner.js';
            const company = ref(''), opened = ref('');
            window.onerror = (m) => { (window.pageErrors ||= []).push(String(m)); };
            window.addEventListener('unhandledrejection', (e) => (window.pageErrors ||= []).push(String(e.reason?.message || e.reason)));
            window.walk = { makeCharter, importIntakeFile, processIntake, show(id) { company.value = id; }, read(sourceId) { opened.value = sourceId; } };
            createApp({ render: () => opened.value ? h(Intake, { companyId: 'walk', openSourceId: opened.value }) : company.value ? h('div', [h(FirstRun, { companyId: company.value }), h(Brief, { companyId: company.value, key: company.value }), h(Links, { companyId: company.value })]) : null }).mount('#fixture');
            window.walkReady = true;`;
        },
        configureServer(server) {
          server.middlewares.use('/cmms-walk', (_req, res) => { res.setHeader('Content-Type', 'text/html'); res.end('<meta name="viewport" content="width=device-width,initial-scale=1"><div id="fixture"></div><script type="module" src="/@id/virtual:cmms-walk"></script>'); });
        },
      }],
    });
    await vite.listen();
    const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
    win = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { preload } });
    const consoleErrors = [];
    win.webContents.on('console-message', (event) => { if (event.level === 'error') consoleErrors.push(event.message); });
    await win.loadURL(`${origin}/cmms-walk`);
    await waitFor('window.walkReady && !!window.electronAPI?.db?.gmao', 'the page and the bridge');
    pass('the real preload exposes the bridge and the real handlers are registered');

    // ── 3. A team, a client, a site, work: all written through the bridge ─────────────────────
    const port = await freePort();
    const made = await page(`
      const api = window.electronAPI.db, id = 'walk';
      await api.companies.save({ ...window.walk.makeCharter({ name: 'Atelier Froid', mission: 'Maintain client sites' }), id, name: 'Atelier Froid', status: 'active', roles: { CEO: { companion: 'a' }, MaintenancePlanner: { companion: 'p' } } });
      await api.gmao.bootstrap(id, {});
      const client = await api.gmao.saveClient(id, { name: 'ACME', email: 'contact@acme.example' });
      const site = await api.gmao.saveSite(id, { name: 'SITE NORD', trigram: 'NRD', clientId: client.id });
      const order = await api.gmao.createWorkOrder(id, { siteId: site.id, title: 'Fuite groupe froid', assigneeHuman: 'A. Martin' });
      await api.gmao.saveClientPortal({ port: ${port} });
      return { client, site, order };`);
    assert.ok(made.order.id && made.client.id);

    // ── 4. A register imported the way the app imports one, then one decision for a group ─────
    const { trackingWorkbook } = await import('./fixtures/company/maintenance-workbooks.mjs');
    const book = trackingWorkbook('xlsx');
    const imported = await page(`
      const api = window.electronAPI.db, id = 'walk';
      const bytes = Uint8Array.from(atob(${JSON.stringify(Buffer.from(book.bytes).toString('base64'))}), (c) => c.charCodeAt(0));
      const source = await window.walk.importIntakeFile(id, new File([bytes], ${JSON.stringify(book.name)}));
      const charter = await api.companies.get(id);
      const result = await window.walk.processIntake(charter, { check: async () => ({ ok: true }) }, async () => { throw new Error('A recognised register must not be sent to a model.'); });
      const snap = await api.gmao.snapshot(id, Date.now());
      return { source, result, orders: snap.workOrders.length, sites: snap.sites.length };`);
    // The app reads a recognised register as it imports it; the team's cycle then finds nothing left to read.
    assert.ok(imported.source.status === 'completed' && imported.orders > 1, JSON.stringify({ ...imported, source: imported.source.status }));
    // The person checking the import reads each record's source as the file shows it.
    await page(`window.walk.read(${JSON.stringify(imported.source.id)})`);
    await waitFor(`document.querySelectorAll('.intake-origin dt').length > 3`, 'the import detail');
    const detail = await page(`return { text: document.querySelector('#fixture').innerText, first: document.querySelector('.intake-origin').innerText, raw: document.querySelectorAll('.intake-action blockquote').length }`);
    assert.ok(!/"cells"|\{"row"/.test(detail.text) && detail.raw === 0, detail.text.slice(0, 600));
    assert.match(detail.first, /Sheet|Feuille/);
    await page(`window.walk.read('')`);
    pass(`register import: ${imported.orders} work orders on ${imported.sites} sites from a synthetic workbook, with no model`);
    const group = await page(`
      const api = window.electronAPI.db.companyIntake, id = 'walk';
      const names = ['ALPHA', 'BRAVO', 'CHARLIE'], actions = names.map((name) => ({ type: 'client', confidence: 0.6, data: { name, email: 'info@' + name.toLowerCase() + '.example', address: '1 rue Exemple' } }));
      const body = 'Liste de clients\\n' + actions.map((a) => JSON.stringify(a.data)).join('\\n');
      const s = await api.ingest(id, { name: 'Liste de clients', chunks: [body] }), job = await api.claim(id);
      await api.finish(id, { id: s.id, lease: job.lease, actions: actions.map((a) => ({ ...a, evidence: body })) });
      const groups = await api.reviewGroups(id), g = groups.find((x) => x.type === 'client');
      let refused = '';
      try { await api.decideGroup(id, { key: g.key, decision: 'apply', expected: g.count }); } catch (e) { refused = e.message; }
      const decided = await api.decideGroup(id, { key: g.key, decision: 'apply', confirmed: true, expected: g.count });
      return { count: g.count, refused, applied: decided.applied, clients: (await window.electronAPI.db.gmao.snapshot(id, Date.now())).clients?.length };`);
    assert.match(group.refused, /onfirm/);
    assert.deepEqual([group.count, group.applied], [3, 3]);
    pass('group decision: three proposed clients refused without confirmation, then filed by one confirmed decision');

    // ── 5. A standing instruction, told to act, prepares an acknowledgement the owner decides ─
    const standing = await page(`
      const api = window.electronAPI.db.gmao, id = 'walk';
      await api.automation(id, 'savePolicy', { rule: 'acknowledge_within', params: { hours: 4, act: true }, approvedBy: 'Owner', confirmed: true });
      await new Promise((r) => setTimeout(r, 20));
      const order = await api.createWorkOrder(id, { siteId: ${JSON.stringify(made.site.id)}, title: 'Bruit ventilation' });
      const brief = await api.brief(id, { locale: 'fr' });
      return { order: order.id, decide: brief.sections.decide.map((l) => [l.code, l.params?.kind || '', l.count ?? null]) };`);
    const prepared = db.prepare("SELECT * FROM gmao_actions WHERE company_id='walk' AND work_order_id=?").all(standing.order);
    assert.equal(prepared.length, 1, JSON.stringify(standing));
    assert.equal(prepared[0].kind, 'acknowledge');
    assert.equal(db.prepare("SELECT count(*) n FROM gmao_outbox WHERE company_id='walk'").get().n, 0, 'nothing was sent');
    assert.ok(standing.decide.some((l) => l[0] === 'actions_proposed'), JSON.stringify(standing.decide));
    pass('standing instruction: an acknowledgement was prepared for new work and waits in the brief; nothing was sent');

    // ── 6. The brief and the technician panel, rendered from the real database ────────────────
    await page(`window.walk.show('walk')`);
    await waitFor(`document.querySelector('#fixture').innerText.length > 40`, 'the brief');
    const text = await page(`return document.querySelector('#fixture').innerText`);
    assert.ok(text.length > 40 && !/undefined|\[object/.test(text), text.slice(0, 400));
    pass(`brief view rendered in Electron (${text.replace(/\s+/g, ' ').slice(0, 90)}…)`);

    // The register's finished rows (state "FACTURER") are ready to invoice, and are not proposed a visit.
    const finishedIds = db.prepare("SELECT id FROM gmao_work_orders WHERE company_id='walk' AND status='restored'").all().map((r) => r.id);
    const proposed = (await import('../src/main/db/repos/gmaoWeek.js')).propose('walk');
    assert.ok(finishedIds.length > 0, 'the synthetic register holds finished work');
    assert.ok(![...proposed.placed, ...proposed.left].some((x) => finishedIds.includes(x.orderId)), 'finished work is proposed no slot');
    pass(`proposed week: ${proposed.placed.length} visit(s) placed, none for the ${finishedIds.length} job(s) the register says are finished`);

    // The first-steps guide: read from the records, skippable, absent for a team already at work.
    await waitFor(`document.querySelectorAll('.first-steps li').length === 4`, 'the first-steps guide');
    const guide = await page(`return window.electronAPI.db.gmao.firstRun('walk')`);
    assert.deepEqual([guide.steps[0].status, guide.visible, guide.next], ['done', true, 'mailbox'], JSON.stringify(guide));
    // CMMS_WALK_SHOT=<folder> keeps pictures of the guide, wide and narrow, for a look by eye.
    if (process.env.CMMS_WALK_SHOT) for (const [name, width] of [['wide', 1280], ['narrow', 390]]) {
      win.setContentSize(width, 900);
      await new Promise((r) => setTimeout(r, 400));
      (await import('node:fs')).writeFileSync(path.join(process.env.CMMS_WALK_SHOT, `first-run-${name}.png`), (await win.webContents.capturePage()).toPNG());
    }
    await page(`document.querySelector('.first-steps li.is-next .bz-btn--ghost').click()`);
    await waitFor(`document.querySelector('.first-steps li.is-skipped')`, 'the skipped step');
    assert.equal((await page(`return window.electronAPI.db.gmao.firstRun('walk')`)).steps.find((x) => x.key === 'mailbox').status, 'skipped');
    assert.equal((await page(`return window.electronAPI.db.gmao.firstRun('old')`)).visible, false, 'a team that had work before the upgrade is not walked through first steps');
    pass('first steps: the guide reads the imported register as done, a step skipped with its real button stays skipped, and a team already at work never sees it');

    // ── 7. A client link, fetched over HTTP on the real listener ──────────────────────────────
    const client = await page(`return window.electronAPI.db.gmao.createClientLink('walk', ${JSON.stringify(made.client.id)}, { confirmed: true, approvedBy: 'Owner', days: 30 })`);
    assert.ok(client.token && client.portal.listening && client.portal.port === port, JSON.stringify(client.portal));
    const clientPage = await fetch(`http://127.0.0.1:${port}/c/${client.token}/`);
    const clientHtml = await clientPage.text();
    assert.equal(clientPage.status, 200);
    assert.ok(clientHtml.includes('Fuite groupe froid') && !clientPage.headers.get('content-security-policy').includes('script-src'));
    assert.equal((await fetch(`http://127.0.0.1:${port}/c/${'X'.repeat(43)}/`)).status, 404);
    pass('client link: the page is served over HTTP with the client\'s work and a script-free policy; an unknown link is refused');

    // ── 8. A technician link: jobs read, a report sent with a photo, reviewed, filed ──────────
    const tech = await page(`return window.electronAPI.db.gmao.createTechnicianLink('walk', { technician: 'A. Martin', approvedBy: 'Owner', confirmed: true, days: 7 })`);
    const base = `http://127.0.0.1:${port}/t/${tech.token}/`;
    assert.equal((await fetch(base)).status, 200);
    // The first phone to use the link takes it; this script keeps its cookie as that phone would.
    const first = await fetch(`${base}jobs`), phone = { cookie: first.headers.get('set-cookie').split(';')[0] };
    // Before the phone has sent its secret back it is given the secret and nothing else.
    assert.deepEqual([first.status, first.headers.get('x-link-phone'), await first.text()], [428, 'new', '{"status":"phone"}']);
    // The link is this phone's once it repeats the request with its secret, as the page does at once.
    const served = await fetch(`${base}jobs`, { headers: phone });
    assert.equal(served.status, 200);
    const jobs = await served.json();
    // The same address on a second device opens nothing, exactly as an unknown link.
    const stranger = await fetch(`${base}jobs`), nowhere = await fetch(`http://127.0.0.1:${port}/t/${'X'.repeat(43)}/jobs`);
    assert.deepEqual([stranger.status, await stranger.text()], [nowhere.status, await nowhere.text()]);
    assert.equal(stranger.status, 404);
    // One named click restores a technician who lost their phone: the next phone takes the link.
    const before2 = await page(`return window.electronAPI.db.gmao.technicianLinks('walk')`);
    assert.ok(before2.links[0].boundAt && before2.links[0].otherDeviceCount === 1, JSON.stringify(before2.links[0]));
    // Through the panel itself: its "Manage access" button, the owner's name, then "Release this link".
    await page(`
      const root = document.querySelector('.tech'); root.querySelector('.tech-head button').click();
      await new Promise((r) => setTimeout(r, 300));
      const name = root.querySelectorAll('.tech-form input[type=text]')[1]; name.value = 'Owner'; name.dispatchEvent(new Event('input'));
      await new Promise((r) => setTimeout(r, 300));
      const text = root.innerText; if (!text.includes('1 attempt from a device other than their phone')) throw new Error('the panel does not show the other device: ' + JSON.stringify({ text: text.slice(0, 900), buttons: [...root.querySelectorAll('button')].map((b) => b.textContent.trim()), errors: window.pageErrors }));
      [...root.querySelectorAll('.tech-links button')].find((b) => /Release this link/.test(b.textContent)).click();`);
    await waitFor(`/No phone yet/.test(document.querySelector('.tech').innerText)`, 'the released link in the panel');
    const second = await fetch(`${base}jobs`);
    assert.equal(second.status, 428);
    phone.cookie = second.headers.get('set-cookie').split(';')[0];
    assert.equal((await fetch(`${base}jobs`, { headers: phone })).status, 200, 'the new phone sends its secret back and has the link');
    assert.equal((await fetch(`${base}jobs`, { headers: { cookie: first.headers.get('set-cookie').split(';')[0] } })).status, 404, 'the lost phone no longer opens it');
    assert.deepEqual(jobs.jobs.map((j) => j.title), ['Fuite groupe froid']);
    const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 2)]).toString('base64');
    const entry = { entryKey: 'k'.repeat(24), job: jobs.jobs[0].key, kind: 'field_report', timezone: 'Europe/Paris', recordedAt: Date.now() - 60000, photos: [{ data: `data:image/jpeg;base64,${JPG}` }],
      // Today on the phone's clock, in the first minutes of the day: over when it arrives, whatever the hour this runs at.
      report: { day: new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date()), start: '00:00', end: '00:30', breakMinutes: 15, workPerformed: 'Recherche de fuite, brasure reprise.', checklist: [], equipment: [{ label: 'Groupe froid GF-1', outcome: 'degraded', finding: 'fault', measurements: [], nextAction: 'Remplacer le compresseur', estimate: { hours: '8', parts: [{ name: 'Compresseur scroll', quantity: '1', reference: 'ZR-61' }] } }], parts: [{ name: 'Filtre déshydrateur', quantity: '1', reference: 'FD-164' }], fluids: [], signature: { name: 'C. Petit', signed: false }, remarks: '' } };
    const send = () => fetch(`${base}entry`, { method: 'POST', headers: { 'content-type': 'application/json', ...phone }, body: JSON.stringify(entry) });
    const sent = await send();
    // The report carries no client acceptance: the phone is told so on arrival (1fb0a679), and the report waits for review.
    assert.deepEqual([sent.status, await sent.json()], [200, { status: 'received', missing: ['acceptance'] }]);
    assert.deepEqual(await (await send()).json(), { status: 'duplicate', missing: ['acceptance'] }, 'a second send is the same report, and says the same');
    const proposal = db.prepare("SELECT a.* FROM company_intake_actions a JOIN gmao_field_entries e ON e.source_id=a.source_id WHERE a.company_id='walk'").get();
    assert.equal(proposal.status, 'review');
    assert.equal(db.prepare("SELECT count(*) n FROM gmao_documents WHERE company_id='walk' AND work_order_id=?").get(made.order.id).n, 0, 'nothing is filed before the review');
    // The site did not sign it: checked at receipt, it lacks its acceptance. In the brief it is a named exception among the decisions.
    const toRead = (await page(`return window.electronAPI.db.gmao.brief('walk', { locale: 'fr' })`)).sections.decide.find((l) => l.code === 'field_reports_incomplete');
    assert.deepEqual([toRead?.count, toRead?.refs[0].technician, toRead?.refs[0].sourceId, toRead?.refs[0].missing], [1, 'A. Martin', proposal.source_id, ['acceptance']]);
    // The owner sees the photo beside the report before deciding.
    const seen = await page(`return window.electronAPI.db.gmao.fieldPhotos('walk', { id: ${JSON.stringify(proposal.source_id)} })`);
    assert.ok(seen.length >= 1 && seen[0].url.startsWith('data:image/'), 'the photo sent with the report is shown at review');
    const reviewed = await page(`return window.electronAPI.db.companyIntake.review('walk', { actionId: ${JSON.stringify(proposal.id)}, revision: ${Number(proposal.revision)}, confirmed: true })`);
    assert.equal(reviewed.actions[0].status, 'applied', reviewed.actions[0].error);
    assert.ok(db.prepare("SELECT count(*) n FROM gmao_documents WHERE company_id='walk' AND work_order_id=?").get(made.order.id).n > 0, 'the report and its photo are on the work order');
    // The finding now on file asks for a quote, with what the technician said it needs and no price.
    const quote = (await page(`return window.electronAPI.db.gmao.brief('walk', { locale: 'fr' })`)).sections.decide.find((l) => l.code === 'quotes_to_prepare');
    assert.deepEqual(quote.refs[0].findings[0].estimate, { hours: 8, parts: [{ name: 'Compresseur scroll', quantity: 1, reference: 'ZR-61' }] });
    assert.equal(db.prepare("SELECT count(*) n FROM gmao_quotes WHERE company_id='walk'").get().n, 0);
    // The client's report: saved draft, printed to a real PDF by the app's own printer, filed, not sent.
    const outboxBefore = db.prepare("SELECT count(*) n FROM gmao_outbox WHERE company_id='walk'").get().n;
    await page(`return window.electronAPI.db.gmao.saveReportDraft('walk', { workOrderId: ${JSON.stringify(made.order.id)}, locale: 'fr' })`);
    const produced = await page(`return window.electronAPI.db.gmao.produceReport('walk', { workOrderId: ${JSON.stringify(made.order.id)} })`);
    const drafted = await page(`return window.electronAPI.db.gmao.draftReport('walk', { workOrderId: ${JSON.stringify(made.order.id)}, locale: 'fr' })`);
    assert.ok(drafted.text.includes('Recherche de fuite, brasure reprise.') && drafted.text.includes('Groupe froid GF-1') && !drafted.text.includes('ZR-61'), 'the report quotes the filed visit and machine, not the technician\'s estimate');
    const pdf = db.prepare("SELECT * FROM gmao_documents WHERE company_id='walk' AND id=?").get(produced.id);
    assert.deepEqual([pdf.category, pdf.mime_type, produced.unchanged], ['intervention_report', 'application/pdf', false]);
    const blobStore = await import('../src/main/db/blobs.js');
    assert.equal(blobStore.read(pdf.blob_id, 'pdf').subarray(0, 5).toString(), '%PDF-');
    assert.equal((await page(`return window.electronAPI.db.gmao.produceReport('walk', { workOrderId: ${JSON.stringify(made.order.id)} })`)).unchanged, true);
    assert.equal(db.prepare("SELECT count(*) n FROM gmao_outbox WHERE company_id='walk'").get().n, outboxBefore);
    pass('client report: the saved draft printed to a real PDF and filed once among the documents; nothing sent');
    pass('technician link: taken by the first phone, closed to a second device, restored by a named release; jobs read over HTTP, a report with a photo received once, filed only after the review; its finding asks for a quote with the hours and parts the technician gave');

    // ── 8b. Regulated outputs: the brief says what is due, and a due maintenance is planned under a name ──
    const regulated = await page(`
      const api = window.electronAPI.db.gmao, id = 'walk', site = ${JSON.stringify(made.site.id)};
      const unit = await api.saveAsset(id, { siteId: site, assetCode: 'WLK-PAC', equipmentType: 'Pompe à chaleur', powerKw: 12 });
      const cold = await api.saveAsset(id, { siteId: site, assetCode: 'WLK-FRD', equipmentType: 'Groupe froid' });
      await api.saveFluidCharge(id, { assetId: cold.id, fluid: 'R-32', chargeKg: 3, co2eTonnes: 2 });
      const line = (b, code) => [...b.sections.decide, ...b.sections.watch].find((l) => l.code === code)?.refs.map((r) => [r.assetId, r.needs || null]) || [];
      const before = await api.brief(id, { locale: 'fr' });
      const refused = await api.planMaintenance(id, { assetId: unit.id, title: 'Entretien obligatoire · WLK-PAC' }).then(() => 'created', (e) => String(e.message));
      const planned = await api.planMaintenance(id, { assetId: unit.id, plannedBy: 'Owner', title: 'Entretien obligatoire · WLK-PAC', description: '' });
      const again = await api.planMaintenance(id, { assetId: unit.id, plannedBy: 'Owner', title: 'Encore', description: '' });
      const power = await api.saveAssetPower(id, { assetId: cold.id, powerKw: '9,5' });
      const after = await api.brief(id, { locale: 'fr' });
      return { unit: unit.id, cold: cold.id, due: line(before, 'maintenance_unrecorded'), complete: line(before, 'regulated_to_complete'), refused, planned, again, power,
        dueAfter: line(after, 'maintenance_unrecorded'), completeAfter: line(after, 'regulated_to_complete') };`);
    const has = (list, id) => list.some((r) => r[0] === id);
    // The 12 kW unit has no maintenance on record; the cold unit holds refrigerant and its power is not on record.
    assert.ok(has(regulated.due, regulated.unit) && !has(regulated.due, regulated.cold), JSON.stringify(regulated.due));
    assert.deepEqual(regulated.complete.filter((r) => r[0] === regulated.cold), [[regulated.cold, ['power']]]);
    assert.match(regulated.refused, /Name who plans this/);
    assert.deepEqual([regulated.planned.existing, regulated.again.existing, regulated.again.workOrderId, regulated.power], [false, true, regulated.planned.workOrderId, { saved: true, powerKw: 9.5 }]);
    const plannedRow = db.prepare("SELECT type, asset_id, scheduled_at, title FROM gmao_work_orders WHERE id=?").get(regulated.planned.workOrderId);
    assert.deepEqual([plannedRow.type, plannedRow.asset_id, plannedRow.scheduled_at, plannedRow.title], ['preventive', regulated.unit, null, 'Entretien obligatoire · WLK-PAC']);
    assert.equal(db.prepare("SELECT count(*) n FROM audit_entries WHERE company_id='walk' AND action='gmao.maintenancePlanned'").get().n, 1, 'planned once, under a name');
    // Planned, the unit leaves the line; at 9.5 kW the cold unit is now inside the rule with no maintenance on record.
    assert.ok(!has(regulated.dueAfter, regulated.unit) && has(regulated.dueAfter, regulated.cold) && !has(regulated.completeAfter, regulated.cold), JSON.stringify([regulated.dueAfter, regulated.completeAfter]));
    pass('regulated outputs: the brief names a maintenance with none on record and a power to complete; the maintenance is planned once, under a name, and nothing is scheduled');

    // ── 9. Revocation closes both doors at once, and the listener stops with the last link ────
    await page(`
      const api = window.electronAPI.db.gmao, t = await api.technicianLinks('walk');
      await api.revokeTechnicianLink('walk', t.links[0].id, { revokedBy: 'Owner', confirmed: true });`);
    const mid = (await fetch(`${base}jobs`, { headers: phone })).status, still = (await fetch(`http://127.0.0.1:${port}/c/${client.token}/`)).status;
    const closed = await page(`
      const api = window.electronAPI.db.gmao, c = await api.clientLinks('walk', ${JSON.stringify(made.client.id)});
      return api.revokeClientLink('walk', c.links[0].id, { revokedBy: 'Owner', confirmed: true });`);
    assert.deepEqual([mid, still], [404, 200], 'one link revoked leaves the other open');
    // The link made before the upgrade is still an open door: it serves its client, and keeps the listener up.
    assert.equal(closed.portal.listening, true, JSON.stringify(closed.portal));
    const oldPage = await fetch(`http://127.0.0.1:${port}/c/${oldToken}/`);
    assert.ok(oldPage.status === 200 && (await oldPage.text()).includes('Intervention ancienne'));
    const last = await page(`return window.electronAPI.db.gmao.revokeClientLink('old', 'old-link', { revokedBy: 'Owner', confirmed: true })`);
    assert.equal(last.portal.listening, false, JSON.stringify(last.portal));
    await assert.rejects(fetch(`http://127.0.0.1:${port}/c/${client.token}/`));
    pass('revocation: a revoked link answers 404 at once and leaves the others open; a link made before the upgrade still served its client; with the last link gone the listener is closed');

    // ── 10. The record of it all, and a quiet page ────────────────────────────────────────────
    const audit = db.prepare("SELECT action FROM audit_entries WHERE company_id='walk'").all().map((r) => r.action);
    for (const action of ['gmao.fieldEntry.received', 'gmao.technicianLink.bind', 'gmao.technicianLink.otherDevice', 'gmao.technicianLink.release']) assert.ok(audit.includes(action), `audit holds ${action}: ${[...new Set(audit)].join(', ')}`);
    const errors = [...(await page(`return window.pageErrors || []`)), ...consoleErrors];
    assert.deepEqual(errors, []);
    pass(`audit trail holds ${new Set(audit).size} kinds of entry; no page error`);
    console.log('CMMS walk passed');
  } catch (error) { console.error('FAIL:', error?.stack || error); exitCode = 1; }
  finally {
    clearTimeout(deadline);
    try { win?.destroy(); await vite?.close(); close(); } catch {}
    rmSync(root, { recursive: true, force: true });
    rmSync(cacheDir, { recursive: true, force: true });
    app.exit(exitCode);
  }
});
