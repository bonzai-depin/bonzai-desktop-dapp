import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
const url = process.env.BONZAI_UI_URL;
test('outcome review requires evidence, keeps exact task identity and surfaces persistence errors', { skip: !url, timeout: 45000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => new URL(route.request().url()).origin === new URL(url).origin ? route.continue() : route.abort());
    await page.goto(new URL('/src/assets/tokens.css', url).href);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"></head><body style="margin:0;background:var(--bz-canvas)"><div id="fixture"></div></body></html>');
    await page.evaluate(async (servedDeps) => {
      const { createApp, h, ref } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: Review } = await import('/src/components/company/CompanyTaskReview.vue');
      const { createI18nPlugin, i18n } = await import('/src/i18n/index.js');
      window.reviewFixture = { failed: true, calls: [], saved: false };
      window.electronAPI = { db: { issues: { reconcileExecution: async (...args) => { window.reviewFixture.calls.push(args); if (window.reviewFixture.failed) throw new Error('Fixture storage unavailable'); } } } };
      const issue = { id: 'fixture-task', title: 'Prepare the approved maintenance invoice', lastError: 'Execution was interrupted. Verify the saved receipt.', assigneeRole: 'BillingController', execution: { version: 1, steps: [{ id: 'invoice', status: 'unknown', action: { type: 'gmao.saveInvoice', workOrderId: 'fixture-work-order' }, output: { id: 'fixture-invoice', status: 'draft', totalCents: 21000 } }] } };
      createApp({ setup() { const open = ref(true); return () => open.value ? h(Review, { companyId: 'fixture-company', issue, onClose: () => open.value = false, onSaved: () => window.reviewFixture.saved = true }) : h('p', 'Review saved'); } }).use(createI18nPlugin(i18n)).mount('#fixture');
    }, await servedDepsVersion(url));
    await page.getByRole('dialog').waitFor();
    assert.equal(await page.getByRole('combobox').first().inputValue(), 'invoice');
    assert.equal(await page.getByRole('button', { name: 'Save review' }).isDisabled(), true);
    await page.getByText('Saved inputs and result', { exact: true }).click();
    assert.match(await page.locator('pre').innerText(), /fixture-invoice/);
    for (const theme of ['default', 'light']) for (const width of [1280, 360]) {
      await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await page.getByRole('dialog').evaluate(element => element.scrollWidth <= element.clientWidth), `${theme}/${width} fits`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (width === 1280) await page.screenshot({ path: `/tmp/bonzai-company-review-${theme}.png` });
    }
    await page.getByRole('textbox').fill('Verified invoice draft INV-FIX in the local maintenance register.');
    await page.getByRole('button', { name: 'Save review' }).click();
    await page.getByRole('alert').filter({ hasText: 'Fixture storage unavailable' }).waitFor();
    assert.equal(await page.evaluate(() => window.reviewFixture.saved), false);
    await page.evaluate(() => window.reviewFixture.failed = false);
    await page.getByRole('button', { name: 'Save review' }).click();
    await page.getByText('Review saved', { exact: true }).waitFor();
    const calls = await page.evaluate(() => window.reviewFixture.calls);
    assert.deepEqual(calls[1], ['fixture-company', 'fixture-task', 'invoice', { decision: 'completed', evidence: 'Verified invoice draft INV-FIX in the local maintenance register.' }]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// What a provider sends back is received, not delivered: the owner sees it here and approves exactly that,
// and an answer that failed its checks says what is wrong and can only be sent back.
test('a received answer is shown before approval, and a failed one can only be sent back', { skip: !url, timeout: 45000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  const shots = process.env.BONZAI_SHOTS;
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => new URL(route.request().url()).origin === new URL(url).origin ? route.continue() : route.abort());
    await page.goto(new URL('/src/assets/tokens.css', url).href);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"></head><body style="margin:0;background:var(--bz-canvas)"><div id="fixture"></div></body></html>');
    await page.evaluate(async (servedDeps) => {
      const { createApp, h, ref } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: Review } = await import('/src/components/company/CompanyTaskReview.vue');
      const { createI18nPlugin, i18n } = await import('/src/i18n/index.js');
      window.fixtureI18n = i18n;
      window.reviewFixture = { calls: [], saved: 0 };
      const records = { answer: { id: 'answer', pipeline: 'text', prompt: 'Summarise the tender', payload: 'The tender closes in three weeks and asks for two references.', meta: { issueId: 'hired-task', received: true } },
        empty: { id: 'empty', pipeline: 'text', prompt: 'Draw the site plan', payload: '', meta: { issueId: 'hired-task', received: true } } };
      window.electronAPI = { db: {
        distribution: { getRecord: async (_company, id) => records[id] },
        issues: { reviewWorkflowResult: async (...args) => { window.reviewFixture.calls.push(['approve', ...args]); }, reconcileExecution: async (...args) => { window.reviewFixture.calls.push(['reconcile', ...args]); } },
      } };
      const worker = { type: 'smartAgent.runWorker', worker: { key: 'fixture-worker', peerId: 'fixture-peer' }, capability: 'text' };
      const issue = { id: 'hired-task', title: 'Summarise the tender with a hired specialist', lastError: 'Received: review the result before it counts as delivered.', execution: { version: 1, steps: [
        { id: 'answer-step', status: 'requires_input', action: worker, output: { status: 'ready_for_review', contentIds: ['answer'], received: true } },
        { id: 'empty-step', status: 'requires_input', action: { ...worker, capability: 'image' }, output: { status: 'requires_input', contentIds: ['empty'], received: true, checks: ['Nothing came back: the answer is empty.'] } },
      ] } };
      createApp({ setup() { const open = ref(true); window.reopen = () => { open.value = false; setTimeout(() => open.value = true); }; return () => open.value ? h(Review, { companyId: 'fixture-company', issue, onClose: () => open.value = false, onSaved: () => window.reviewFixture.saved++ }) : h('p', 'Review closed'); } }).use(createI18nPlugin(i18n)).mount('#fixture');
    }, await servedDepsVersion(url));
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('heading', { name: 'Review received result' }).waitFor();
    await dialog.getByText('The tender closes in three weeks').waitFor();
    assert.equal(await dialog.getByRole('button', { name: 'Send back' }).isDisabled(), true, 'sending back says why');
    for (const theme of ['default', 'light']) for (const width of [1280, 360]) {
      await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth), `${theme}/${width} fits`);
      if (shots) await page.screenshot({ path: `${shots}/received-review-${theme}-${width}.png` });
    }
    await dialog.getByRole('button', { name: 'Approve result' }).click();
    await page.getByText('Review closed', { exact: true }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.reviewFixture.calls), [['approve', 'fixture-company', 'hired-task', 'answer-step', { contentIds: ['answer'] }]]);
    // The answer that failed its checks: what is wrong is said, and it cannot be approved.
    await page.evaluate(() => window.reopen());
    await dialog.getByRole('combobox').selectOption('empty-step');
    await dialog.getByText('Nothing came back: the answer is empty.', { exact: true }).waitFor();
    assert.equal(await dialog.getByRole('button', { name: 'Approve result' }).count(), 0);
    if (shots) await page.screenshot({ path: `${shots}/received-review-failed.png` });
    await dialog.getByRole('textbox').fill('The specialist sent nothing back; ask again.');
    await dialog.getByRole('button', { name: 'Send back' }).click();
    await page.getByText('Review closed', { exact: true }).waitFor();
    assert.deepEqual((await page.evaluate(() => window.reviewFixture.calls))[1], ['reconcile', 'fixture-company', 'hired-task', 'empty-step', { decision: 'not_performed', evidence: 'The specialist sent nothing back; ask again.' }]);
    // In the owner's language.
    await page.evaluate(() => { window.fixtureI18n.setLocale('fr'); window.reopen(); });
    await dialog.getByRole('heading', { name: 'Vérifier le résultat reçu' }).waitFor();
    await dialog.getByText('Reçu : vérifiez le résultat avant qu’il compte comme livré.').waitFor();
    await dialog.getByRole('button', { name: 'Valider le résultat' }).waitFor();
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// A result a funded job paid for cannot be asked for again: the job is settled at its escrow. The owner is not
// offered "Send back", which would promise a retry that cannot happen; the job's dispute is the way to contest it.
test('a paid result is contested at its escrow job, never sent back', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  const shots = process.env.BONZAI_SHOTS;
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => new URL(route.request().url()).origin === new URL(url).origin ? route.continue() : route.abort());
    await page.goto(new URL('/src/assets/tokens.css', url).href);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"></head><body style="margin:0;background:var(--bz-canvas)"><div id="fixture"></div></body></html>');
    await page.evaluate(async (servedDeps) => {
      const { createApp, h, ref } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: Review } = await import('/src/components/company/CompanyTaskReview.vue');
      const { createI18nPlugin, i18n } = await import('/src/i18n/index.js');
      window.fixtureI18n = i18n;
      window.reviewFixture = { calls: [], jobs: [] };
      const records = { clip: { id: 'clip', pipeline: 'text', prompt: 'Render shots 3 to 5', payload: 'Shots 3 to 5 rendered at the approved settings.', meta: { issueId: 'paid-task', received: true } } };
      window.electronAPI = { db: {
        distribution: { getRecord: async (_company, id) => records[id] },
        issues: { reviewWorkflowResult: async (...args) => { window.reviewFixture.calls.push(['approve', ...args]); }, reconcileExecution: async (...args) => { window.reviewFixture.calls.push(['reconcile', ...args]); } },
      } };
      const worker = { type: 'smartAgent.runWorker', worker: { key: 'fixture-worker', peerId: 'fixture-peer' }, capability: 'video', job: { jobId: '7' } };
      const issue = { id: 'paid-task', title: 'Render the funded shots', lastError: 'Received: review the result before it counts as delivered.', execution: { version: 1, steps: [
        { id: 'paid-step', status: 'requires_input', action: worker, output: { status: 'requires_input', contentIds: ['clip'], received: true, checks: ['A file that came back is not the kind of work asked for.'] } },
      ] } };
      createApp({ setup() { const open = ref(true); window.reopen = () => { open.value = false; setTimeout(() => open.value = true); }; return () => open.value ? h(Review, { companyId: 'fixture-company', issue, onClose: () => open.value = false, onOpenJobs: (job) => window.reviewFixture.jobs.push(job) }) : h('p', 'Review closed'); } }).use(createI18nPlugin()).mount('#fixture');
    }, await servedDepsVersion(url));
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('heading', { name: 'Review received result' }).waitFor();
    await dialog.getByText('raise a dispute on job 7 in Jobs & Payments', { exact: false }).waitFor();
    assert.equal(await dialog.getByRole('button', { name: 'Send back' }).count(), 0, 'no retry is promised');
    assert.equal(await dialog.getByRole('textbox').count(), 0);
    assert.equal(await dialog.getByRole('button', { name: 'Approve result' }).count(), 0, 'a result that failed its checks is not approved either');
    for (const theme of ['default', 'light']) for (const width of [1280, 360]) {
      await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth), `${theme}/${width} fits`);
      if (shots) await page.screenshot({ path: `${shots}/paid-review-${theme}-${width}.png` });
    }
    await page.evaluate(() => document.documentElement.dataset.theme = 'default');
    await dialog.getByRole('button', { name: 'Open Jobs & Payments' }).click();
    await page.getByText('Review closed', { exact: true }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.reviewFixture.jobs), ['7'], 'the team\'s Jobs & Payments opens on that job');
    assert.deepEqual(await page.evaluate(() => window.reviewFixture.calls), [], 'nothing is recorded or sent back');
    for (const [locale, words] of [['fr', 'Ouvrir Missions et paiements'], ['es', 'Abrir Trabajos y pagos'], ['ja', '「ジョブと支払い」を開く'], ['ko', '작업 및 결제 열기'], ['ru', 'Открыть «Задания и платежи»'], ['zh', '打开任务与付款']]) {
      await page.evaluate((l) => { window.fixtureI18n.setLocale(l); window.reopen(); }, locale);
      await dialog.getByRole('button', { name: words }).waitFor();
      assert.doesNotMatch(await dialog.innerText(), /raise a dispute|Jobs & Payments/, `${locale}: in the owner's language`);
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
