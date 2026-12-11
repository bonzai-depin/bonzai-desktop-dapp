import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { agentScreenMessages } from '../src/i18n/screen-agents.js';

// The app's own servers are stopped here, as with BonzAI closed: these calls of the view are refused, and any other
// fails the test (test/helpers/local-servers.mjs).
const STOPPED = { stopped: ['/downloads/list', '/pipelines/plan', '/socket.io/'] };
const url = process.env.BONZAI_UI_URL;

test('Smart Agents opens the generator beside its preview, saves the agent on its own, keeps token state and offers it to teams', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      // Observe the real canvas renderer without replacing its drawing behavior.
      for (const method of ['clearRect', 'fill', 'fillText']) {
        const original = CanvasRenderingContext2D.prototype[method];
        CanvasRenderingContext2D.prototype[method] = function (...args) {
          if (this.canvas.closest('.agent-preview-spending')) {
            const audit = this.canvas.__spendingChartAudit ||= { labels: [], dataFills: 0 };
            if (method === 'clearRect') { audit.labels = []; audit.dataFills = 0; }
            if (method === 'fillText') { audit.labels.push(args[0]); audit.labelColor = this.fillStyle; }
            if (method === 'fill') audit.dataFills++;
          }
          return original.apply(this, args);
        };
      }
      localStorage.setItem('bonzai.onboarding.v4.completed', 'true');
      if (!localStorage.getItem('roleplayCompanions')) localStorage.setItem('roleplayCompanions', JSON.stringify([{
        id: 'default-hidden', name: 'Default Agent Should Stay Hidden', age: 28,
        gender: 'female', isDefault: true, isCustom: false, assignedWorkflowIds: [],
      }, {
        id: 'custom-issued', name: 'Maya Studio', firstName: 'Maya', familyName: 'Studio',
        age: 28, gender: 'female', isCustom: true, description: 'An issued agent',
        tokenId: 0, tokenAddress: '0x0000000000000000000000000000000000000001',
        agentWallet: '0x0000000000000000000000000000000000000002', tokenSymbol: 'ISSUED',
        network: 'robinhood', assignedWorkflowIds: [],
      }, {
        id: 'custom-pending', name: 'Pending Agent', firstName: 'Pending', familyName: 'Agent',
        age: 28, gender: 'female', isCustom: true, description: 'A token issuance awaiting confirmation',
        tokenLaunchStatus: 'pending', tokenLaunchTx: '0x' + '1'.repeat(64), network: 'robinhood', assignedWorkflowIds: [],
      }]));
    });
    // Available local models, without downloading or invoking native inference.
    await page.route('http://localhost:*/pipelines/plan', route => route.fulfill({
      status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type' }, body: JSON.stringify({ ok: true }),
    }));
    await page.goto(url);
    await page.evaluate(async () => {
      // Use the renderer's exact module URL so Vite HMR cannot split the mock and component instances.
      const roleplaySource = await (await fetch('/src/components/skills/RoleplayChat.vue')).text();
      const flagshipUrl = roleplaySource.match(/from ["']([^"']*flagship\.js[^"']*)["']/)[1];
      const { roleplayCompanion } = await import(flagshipUrl);
      window.electronAPI = {
        ...(window.electronAPI || {}),
        checkModel: async () => true,
        inferenceRequest: async (pipeline, payload) => {
          window.__agentPortraitRequest = { pipeline, payload };
          return { ok: true, result: { image_base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=' } };
        },
      };
      roleplayCompanion.execution.generateCompanionProgressive = async input => {
        if (window.__failNextAgentGeneration) {
          window.__failNextAgentGeneration = false;
          input.onProgress({ phase: 'identity', message: 'Creating your agent...', companion: { id: 'incomplete-profile', name: 'Incomplete identity' } });
          throw new Error('Local generation unavailable');
        }
        window.__agentGenerationInput = { description: input.description, gender: input.gender, style: input.style };
        const companion = {
          id: 'custom-maya', name: 'Maya Studio', firstName: 'Maya', familyName: 'Studio',
          age: 28, gender: input.gender, isCustom: true, description: 'Product photographer',
          appearance: 'An adult product photographer with dark hair.',
          personality: 'Creative, patient', shortBio: 'Prepares weekly product campaigns.',
          spendingHabits: { education: 8, entertainment: 5, fashion: 6, finance: 4, food: 7, healthcare: 5, housing: 6, beauty: 3, reading: 9, social: 7, travel: 6, sports: 4 },
          assignedWorkflowIds: [],
        };
        window.__sendAgentProgress = input.onProgress;
        input.onProgress({ phase: 'identity', message: 'Creating your agent...', companion: { name: companion.name } });
        await new Promise(resolve => { window.__finishAgentGeneration = resolve; });
        return companion;
      };
    });
    await page.getByRole('button', { name: 'Smart Agents', exact: true }).click();
    const management = page.locator('.is-agent-management');
    await management.waitFor();
    const creator = management.locator('.custom-companion-form');
    const editor = management.locator('.companion-creation-editor');
    const preview = management.locator('.custom-companion-preview');
    await creator.waitFor();
    await preview.waitFor();
    // Token launch and its pool are the third part of the launch step, beside the creator.
    const launch = creator.getByRole('region', { name: 'Use your agent', exact: true });
    assert.equal(await launch.isVisible(), true);
    assert.equal(await launch.getByRole('heading', { name: 'Launch token + pool', exact: true }).isVisible(), true);
    const spendingChart = preview.locator('.agent-preview-spending canvas');
    await spendingChart.waitFor();
    await page.waitForFunction(() => document.querySelector('.agent-preview-spending canvas')?.__spendingChartAudit?.labels.length >= 12);
    const placeholderChart = await spendingChart.evaluate(canvas => canvas.__spendingChartAudit);
    assert.deepEqual(placeholderChart.labels, ['Education', 'Entertainment', 'Fashion', 'Finance', 'Food', 'Healthcare', 'Housing', 'Beauty', 'Reading', 'Social', 'Travel', 'Sports'], 'The placeholder reuses the existing companion chart categories');
    assert.equal(placeholderChart.dataFills, 0, 'An ungenerated agent has no invented spending plot');
    assert.equal(await preview.locator('.agent-preview-spending').getAttribute('data-profile'), 'placeholder');
    assert.equal(await management.locator('.smart-agent-studio, .studio-skills, .companion-grid .companion-card').count(), 0);
    assert.equal(await management.getByRole('button', { name: /^(Create smart agent|Import|Export)( |$)/i }).count(), 0);
    assert.equal(await management.getByText('Default Agent Should Stay Hidden', { exact: true }).count(), 0);
    // The two choices are named by the labels shown above them.
    assert.equal(await creator.getByRole('combobox', { name: 'Gender', exact: true }).count(), 1);
    assert.equal(await creator.getByRole('combobox', { name: 'Personality', exact: true }).count(), 1);
    const { initialEditor, initialPreview } = await page.evaluate(() => ({
      initialEditor: document.querySelector('.companion-creation-editor').getBoundingClientRect().toJSON(),
      initialPreview: document.querySelector('.custom-companion-preview').getBoundingClientRect().toJSON(),
    }));
    assert.ok(initialPreview.x >= initialEditor.x + initialEditor.width - 1, 'The placeholder card sits beside the form on desktop');
    assert.ok(Math.abs(initialPreview.y - initialEditor.y) < 16, 'Form and placeholder start together');
    const generate = creator.getByRole('button', { name: /(?:^|\s)Generate$/ });
    assert.equal(await generate.isDisabled(), true, 'An empty prompt cannot start generation');

    const savedAgents = creator.getByRole('combobox', { name: 'Saved smart agents', exact: true });
    assert.ok(!(await savedAgents.locator('option').allTextContents()).some(name => name.includes('Default Agent')));
    await savedAgents.selectOption('custom-issued');
    assert.equal(await creator.getByRole('button', { name: 'View token', exact: true }).count(), 0, 'Imported token IDs without collection and chain proof are not verified identities');
    assert.equal(await creator.getByRole('button', { name: 'Review token issuance', exact: true }).count(), 0);
    await savedAgents.selectOption('custom-pending');
    assert.equal(await launch.getByRole('button', { name: 'Check issuance', exact: true }).count(), 1, 'A token issuance awaiting confirmation can be checked');
    assert.equal(await creator.getByRole('button', { name: 'Review token issuance', exact: true }).count(), 0);
    await savedAgents.selectOption('');

    // A generation that fails says so in the reader's words, keeps the brief, and keeps nothing of what it began.
    const prompt = creator.getByRole('textbox', { name: 'Describe your smart agent', exact: true });
    await prompt.fill('An art director who creates product campaigns.');
    await page.evaluate(() => { window.__failNextAgentGeneration = true; });
    await generate.click();
    const failure = creator.getByRole('alert');
    await failure.waitFor();
    assert.equal((await failure.locator('.bz-notice__body').textContent()).trim(), 'Your agent could not be completed. Try again.');
    assert.deepEqual(await failure.locator('.bz-notice__body').evaluate(element => element.__bzTip), { name: 'Details', text: 'Local generation unavailable' }, 'What failed is in the tip');
    assert.equal(await prompt.inputValue(), 'An art director who creates product campaigns.', 'Generation failure keeps the brief for retry');
    assert.equal(await preview.isVisible(), true, 'The preview placeholder remains visible after a generation failure');
    assert.equal(await preview.getByText('Incomplete identity', { exact: true }).count(), 0, 'A failed generation discards the incomplete identity');
    assert.ok(!(await page.evaluate(() => JSON.parse(localStorage.getItem('roleplayCompanions')))).some(c => c.id === 'incomplete-profile'), 'A partial identity is never saved');

    await generate.click();
    await preview.getByText('Maya Studio', { exact: true }).waitFor();
    assert.match(await preview.innerText(), /Creating its identity/);
    assert.equal(await spendingChart.evaluate(canvas => canvas.__spendingChartAudit.dataFills), 0, 'A partial identity does not invent a spending profile');
    assert.equal(await preview.getAttribute('aria-busy'), 'true');
    assert.equal(await creator.locator('.agent-generate').isDisabled(), true);
    // Nothing is offered that could abandon the agent while it is written and saved.
    assert.equal(await creator.getByRole('button', { name: 'Reset', exact: true }).count(), 0);
    await page.evaluate(() => window.__finishAgentGeneration());
    await preview.locator('.agent-preview-state', { hasText: 'Saved on this device' }).waitFor();
    await preview.locator('.companion-preview-img').waitFor();
    await page.waitForFunction(() => document.querySelector('.agent-preview-spending canvas')?.__spendingChartAudit?.dataFills > 0);
    assert.equal(await preview.locator('.agent-preview-spending').getAttribute('data-profile'), 'generated');
    assert.deepEqual(await page.evaluate(() => window.__agentGenerationInput), {
      description: 'An art director who creates product campaigns.', gender: 'female', style: 'openness',
    });
    const portraitRequest = await page.evaluate(() => window.__agentPortraitRequest);
    assert.equal(portraitRequest.pipeline, 'image_quality', 'Keep the actual companion portrait mechanism');
    assert.equal(portraitRequest.payload.width, 768);
    assert.equal(portraitRequest.payload.height, 768);

    // Saved on its own, beside the issued agent of the same name, which it never overwrites.
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('roleplayCompanions')).some(c => c.id === 'custom-maya'));
    const issuedAfterSave = await page.evaluate(() => JSON.parse(localStorage.getItem('roleplayCompanions')).find(c => c.id === 'custom-issued'));
    assert.equal(issuedAfterSave.name, 'Maya Studio');
    assert.equal(issuedAfterSave.tokenId, 0, 'A new same-named agent must not overwrite an issued identity');
    assert.equal(issuedAfterSave.tokenSymbol, 'ISSUED');
    assert.equal(await creator.isVisible(), true, 'Saving keeps the creation experience open');
    assert.equal(await preview.getByText('Maya Studio', { exact: true }).isVisible(), true);
    assert.equal(await creator.getByRole('button', { name: 'Review token issuance', exact: true }).count(), 0);

    let previousChartLabelColor;
    for (const theme of ['default', 'light']) {
      await page.evaluate(async theme => {
        const { themeService } = await import('/src/services/theme.service.js');
        themeService.set(theme);
      }, theme);
      await page.waitForFunction(() => {
        const canvas = document.querySelector('.agent-preview-spending canvas');
        const probe = document.createElement('canvas').getContext('2d');
        probe.fillStyle = getComputedStyle(canvas).getPropertyValue('--bz-fg-mid').trim();
        return canvas.__spendingChartAudit.labelColor === probe.fillStyle;
      });
      const chartLabelColor = await spendingChart.evaluate(canvas => canvas.__spendingChartAudit.labelColor);
      if (previousChartLabelColor) assert.notEqual(chartLabelColor, previousChartLabelColor, 'Chart labels redraw for the selected light/dark theme');
      previousChartLabelColor = chartLabelColor;
      for (const width of [1280, 800, 600]) {
        await page.setViewportSize({ width, height: 900 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${theme}/${width}: creator overflows the window`);
        await page.waitForFunction(() => document.querySelector('#bonzai').classList.contains('sidebar-compact') === (innerWidth <= 1024));
        const { editorBounds, previewBounds } = await page.evaluate(() => ({
          editorBounds: document.querySelector('.companion-creation-editor').getBoundingClientRect().toJSON(),
          previewBounds: document.querySelector('.custom-companion-preview').getBoundingClientRect().toJSON(),
        }));
        const beside = previewBounds.x >= editorBounds.x + editorBounds.width - 1;
        const stacked = previewBounds.y >= editorBounds.y + editorBounds.height - 1;
        assert.ok(beside || stacked, `${theme}/${width}: the form and card never overlap`);
        if (width === 1280) assert.ok(beside, `${theme}: desktop card sits beside the form`);
        // Under 900px of workspace the three panels stand one under the other, at the window's width.
        if (width === 600) assert.ok(stacked, `${theme}: a narrow window stacks the panels`);
        if (process.env.BONZAI_UI_SCREENSHOTS) await page.screenshot({ path: `${process.env.BONZAI_UI_SCREENSHOTS}/agent-creation-${theme}-${width}.png`, fullPage: true });
      }
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.reload();
    await page.getByRole('button', { name: 'Smart Agents', exact: true }).click();
    await savedAgents.waitFor();
    await savedAgents.selectOption('custom-maya');
    assert.equal(await preview.getByText('Maya Studio', { exact: true }).isVisible(), true, 'The saved agent survives reloading the canonical roster');
    // Teams take the same saved agents, from My Agents, which lists them as soon as Smart Agents opens.
    await page.evaluate(() => { window.__hired = []; window.addEventListener('bonzai:hire-smart-agent', event => window.__hired.push(event.detail.agentId)); });
    await page.locator('[data-tour="agent-modes"]').getByRole('button', { name: 'My Agents' }).first().click();
    const rows = page.locator('.owned-agents__list article').filter({ hasText: 'Maya Studio' });
    await rows.first().waitFor();
    assert.equal(await rows.count(), 2, 'The new agent is listed beside the issued one of the same name');
    // The new agent was saved last, so it is listed last; adding it hands it to the team view.
    await rows.last().getByRole('button', { name: 'Add to team' }).click();
    await page.waitForFunction(() => window.__hired.length > 0);
    assert.deepEqual(await page.evaluate(() => window.__hired), ['custom-maya'], 'The new agent can be added to a team');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('an unread saved roster blocks the save until retry recovers it without losing existing agents', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => localStorage.setItem('bonzai.onboarding.v4.completed', 'true'));
    await page.route('http://localhost:*/pipelines/plan', route => route.fulfill({
      status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type' }, body: JSON.stringify({ ok: true }),
    }));
    await page.goto(url);
    const original = {
      id: 'existing-unread-agent', name: 'Existing issued agent', age: 28, gender: 'female', isCustom: true,
      tokenId: 0, tokenSymbol: 'KEEP', tokenAddress: '0x0000000000000000000000000000000000000001',
      assignedWorkflowIds: ['roleplay-companion-v1.0.0'],
    };
    await page.evaluate(async existing => {
      localStorage.setItem('roleplayCompanions', JSON.stringify([existing]));
      window.__rosterReadable = false;
      window.__companionWrites = 0;
      window.electronAPI = {
        ...(window.electronAPI || {}),
        checkModel: async () => true,
        store: {
          get: async (key, fallback) => {
            if (key === 'roleplayCompanions' && !window.__rosterReadable) throw new Error('Saved agents are temporarily unavailable');
            const raw = localStorage.getItem(key);
            return raw == null ? fallback : JSON.parse(raw);
          },
          set: async (key, value) => {
            if (key === 'roleplayCompanions') window.__companionWrites++;
            localStorage.setItem(key, JSON.stringify(value));
          },
        },
        inferenceRequest: async () => ({ ok: true, result: { image_base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=' } }),
      };
      // Use the renderer's exact module URL so Vite HMR cannot split the mock and component instances.
      const roleplaySource = await (await fetch('/src/components/skills/RoleplayChat.vue')).text();
      const flagshipUrl = roleplaySource.match(/from ["']([^"']*flagship\.js[^"']*)["']/)[1];
      const { roleplayCompanion } = await import(flagshipUrl);
      roleplayCompanion.execution.generateCompanionProgressive = async ({ onProgress }) => {
        const companion = {
          id: 'new-agent-after-read-error', name: 'New generated agent', age: 28, gender: 'female', isCustom: true,
          description: 'Creates useful product campaigns.', personality: 'Creative, thoughtful',
          appearance: 'An adult creative director.', assignedWorkflowIds: [],
        };
        onProgress({ phase: 'identity', message: 'Creating your agent...', companion });
        return companion;
      };
    }, original);
    await page.getByRole('button', { name: 'Smart Agents', exact: true }).click();
    const management = page.locator('.is-agent-management');
    const loadError = management.getByRole('alert').filter({ hasText: 'Unable to load your saved agents' });
    await loadError.waitFor();
    // It is the catalog's sentence; what the store said is its tip, and Retry says what it does.
    const en = agentScreenMessages.en.agentScreen, fr = agentScreenMessages.fr.agentScreen;
    assert.equal((await loadError.locator('.bz-notice__body').textContent()).trim(), en.rosterLoadFailed);
    assert.deepEqual(await loadError.locator('.bz-notice__body').evaluate(element => element.__bzTip), { name: en.errorDetail, text: 'Saved agents are temporarily unavailable' });
    assert.equal(await loadError.getByRole('button').evaluate(element => element.__bzTip), en.rosterRetryTip);
    // It stands a section's distance above the panels.
    const gap = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.cssText = 'position:absolute;margin-left:var(--bz-space-6)';
      document.body.append(probe);
      const section = parseFloat(getComputedStyle(probe).marginLeft);
      probe.remove();
      const alert = document.querySelector('.is-agent-management .roleplay-roster-alert').getBoundingClientRect();
      const below = [...document.querySelectorAll('.is-agent-management .agent-creation-requirements > *, .is-agent-management .custom-companion-form')]
        .map(element => element.getBoundingClientRect()).filter(box => box.height > 0 && box.top >= alert.bottom);
      return { section, gap: Math.min(...below.map(box => box.top)) - alert.bottom };
    });
    assert.equal(Math.round(gap.gap), gap.section, 'the alert is a section above the panels');
    // In French, it is French.
    const setLocale = locale => page.evaluate(locale => {
      const provides = document.querySelector('[data-v-app]').__vue_app__._context.provides;
      Object.getOwnPropertySymbols(provides).map(key => provides[key]).find(value => typeof value?.setLocale === 'function').setLocale(locale);
    }, locale);
    await setLocale('fr');
    await management.getByRole('alert').filter({ hasText: fr.rosterLoadFailed }).getByRole('button', { name: fr.rosterRetry, exact: true }).waitFor();
    assert.equal(await management.getByRole('alert').filter({ hasText: fr.rosterLoadFailed }).getByRole('button').evaluate(element => element.__bzTip), fr.rosterRetryTip);
    await setLocale('en');
    await loadError.waitFor();
    // Smart Agents' own reload failed as well, and the creator already says so in place: one error, not two.
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.agent-status-toast').count(), 0, 'no toast repeats the alert');
    // My Agents lists that roster and nothing there says it could not be read: opening it tells the failed reload,
    // as an alert, drawn above the activity bar.
    const myAgents = page.getByRole('button', { name: /My Agents$/ }).first(), createAgent = page.getByRole('button', { name: /Create Agent$/ }).first();
    await myAgents.click();
    const toast = page.locator('.agent-status-toast');
    await toast.waitFor();
    assert.equal(await toast.getAttribute('role'), 'alert');
    assert.ok((await toast.textContent()).includes(en.rosterFailed), 'in the catalog\'s words');
    const onTop = await toast.evaluate(element => {
      const bar = document.querySelector('.app-activity').getBoundingClientRect(), box = element.getBoundingClientRect();
      const x = box.left + box.width / 2, y = Math.max(box.top, bar.top) + 2;
      return { overlaps: box.top < bar.bottom, hit: element.contains(document.elementFromPoint(x, y)) };
    });
    assert.ok(onTop.overlaps, 'the toast sits over the bar');
    assert.ok(onTop.hit, 'and is drawn above it');
    await toast.waitFor({ state: 'detached', timeout: 5000 });
    // Told once: opening My Agents again does not repeat it.
    await createAgent.click();
    await loadError.waitFor();
    await myAgents.click();
    await page.waitForTimeout(500);
    assert.equal(await toast.count(), 0, 'the failed reload is told once');
    await createAgent.click();
    await loadError.waitFor();
    assert.equal(await management.locator('.companion-grid .companion-card').count(), 0, 'A read failure cannot seed a replacement roster');
    assert.equal(await management.getByRole('combobox', { name: 'Saved smart agents' }).count(), 0);
    const creator = management.locator('.custom-companion-form');
    const preview = management.locator('.custom-companion-preview');
    await creator.getByRole('textbox', { name: 'Describe your smart agent', exact: true }).fill('A creative director for product campaigns.');
    await creator.getByRole('button', { name: /(?:^|\s)Generate$/ }).click();
    // The agent is made, but it is not written over a roster that could not be read: it waits, and says so.
    const unsaved = creator.getByRole('alert').filter({ hasText: 'Your agent is ready but could not be saved' });
    await unsaved.waitFor();
    const retry = creator.getByRole('button', { name: 'Retry completion', exact: true });
    assert.equal(await retry.isVisible(), true);
    assert.equal(await preview.getByText('New generated agent', { exact: true }).isVisible(), true, 'The generated agent is kept');
    assert.equal(await preview.locator('.agent-preview-state').textContent(), en.previewUnsaved, 'it says it is not saved, not that nothing was made');
    // One alert, the creator's: the roster's, which said the same thing, steps aside, and its reason is this one's tip.
    assert.equal(await loadError.count(), 0, 'the roster alert gives way to the creator\'s');
    assert.equal(await management.getByRole('alert').count(), 1, 'one alert says it');
    assert.deepEqual(await unsaved.locator('.bz-notice__body').evaluate(element => element.__bzTip), { name: en.errorDetail, text: 'Saved agents are temporarily unavailable' }, 'why: what the roster said');
    assert.equal(await page.evaluate(() => window.__companionWrites), 0, 'An unread roster is never replaced with the new agent');
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('roleplayCompanions'))), [original]);
    // Retry completion reads the roster again before it saves: still unreadable, it says so again, and writes nothing.
    await retry.click();
    await unsaved.waitFor();
    assert.equal(await management.getByRole('alert').count(), 1);
    assert.equal(await page.evaluate(() => window.__companionWrites), 0, 'still nothing written over an unread roster');
    assert.equal(await preview.getByText('New generated agent', { exact: true }).isVisible(), true, 'Reading the roster again keeps the generated preview');

    await page.evaluate(() => { window.__rosterReadable = true; });
    await retry.click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('roleplayCompanions')).some(c => c.id === 'new-agent-after-read-error'));
    await preview.locator('.agent-preview-state', { hasText: 'Saved on this device' }).waitFor();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('roleplayCompanions')));
    assert.equal(saved.length, 2);
    assert.deepEqual(saved.find(c => c.id === original.id), original, 'Recovery and save retain the existing issued agent unchanged');
    assert.equal(await unsaved.count(), 0, 'Once saved, nothing is left to retry');

    // A reload that fails later, on the creator, says nothing there; My Agents tells it when it opens.
    // Each reload is waited for by what it leaves: a failure is logged, a success replaces the catalog's list.
    let failedReloads = 0;
    page.on('console', message => { if (message.text().includes('Could not reload the agents')) failedReloads++; });
    const reload = async readable => {
      const failedBefore = failedReloads;
      await page.evaluate(async readable => {
        const source = await (await fetch('/src/components/SmartAgent.vue')).text();
        const { smartAgentCatalog } = await import(source.match(/from ["']([^"']*smartAgentCatalog\.js[^"']*)["']/)[1]);
        Object.assign(window, { catalog: smartAgentCatalog, listBefore: smartAgentCatalog.agents, __rosterReadable: readable });
        window.dispatchEvent(new CustomEvent('bonzai:agents-changed'));
      }, readable);
      if (readable) await page.waitForFunction(() => window.catalog.agents !== window.listBefore);
      else await (async () => { while (failedReloads === failedBefore) await page.waitForTimeout(50); })();
      await page.evaluate(() => new Promise(resolve => setTimeout(resolve)));
    };
    await reload(false);
    assert.equal(await toast.count(), 0, 'nothing on the creator tab');
    await myAgents.click();
    await toast.waitFor();
    await toast.waitFor({ state: 'detached', timeout: 5000 });
    // Until a reload succeeds: one that does leaves My Agents nothing to tell.
    await createAgent.click();
    await reload(false);
    await reload(true);
    await myAgents.click();
    await page.waitForTimeout(500);
    assert.equal(await toast.count(), 0, 'a reload that succeeds clears the failure');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('an agent being written when Smart Agents is left is finished, painted and saved, and is there on return', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => localStorage.setItem('bonzai.onboarding.v4.completed', 'true'));
    await page.route('http://localhost:*/pipelines/plan', route => route.fulfill({
      status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type' }, body: JSON.stringify({ ok: true }),
    }));
    await page.goto(url);
    await page.evaluate(async () => {
      window.__deferProfile = true;
      window.__portraitRequests = 0;
      window.electronAPI = {
        ...(window.electronAPI || {}),
        checkModel: async () => true,
        store: {
          get: async (key, fallback) => {
            const raw = localStorage.getItem(key);
            return raw == null ? fallback : JSON.parse(raw);
          },
          set: async (key, value) => {
            if (key === 'roleplayCompanions' && window.__delayRosterSave) {
              await new Promise(resolve => { window.__finishRosterSave = resolve; });
            }
            localStorage.setItem(key, JSON.stringify(value));
          },
        },
        inferenceRequest: async () => {
          window.__portraitRequests++;
          return { ok: true, result: { image_base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=' } };
        },
      };
      // Use the renderer's exact module URL so Vite HMR cannot split the mock and component instances.
      const roleplaySource = await (await fetch('/src/components/skills/RoleplayChat.vue')).text();
      const flagshipUrl = roleplaySource.match(/from ["']([^"']*flagship\.js[^"']*)["']/)[1];
      const { roleplayCompanion } = await import(flagshipUrl);
      roleplayCompanion.execution.generateCompanionProgressive = async ({ onProgress }) => {
        const companion = {
          id: 'generation-race-agent', name: 'Generated race agent', age: 28, gender: 'female', isCustom: true,
          description: 'Creates useful product campaigns.', personality: 'Creative, thoughtful',
          appearance: 'An adult creative director.', assignedWorkflowIds: [],
        };
        onProgress({ phase: 'identity', message: 'Creating your agent...', companion });
        if (window.__deferProfile) await new Promise(resolve => { window.__finishProfile = resolve; });
        window.__profileReturned = true;
        return companion;
      };
    });
    await page.getByRole('button', { name: 'Smart Agents', exact: true }).click();
    const management = page.locator('.is-agent-management');
    const creator = management.locator('.custom-companion-form');
    const preview = management.locator('.custom-companion-preview');
    const prompt = creator.getByRole('textbox', { name: 'Describe your smart agent', exact: true });
    await prompt.fill('A creative director for product campaigns.');
    await creator.getByRole('button', { name: /(?:^|\s)Generate$/ }).click();
    await preview.getByText('Generated race agent', { exact: true }).waitFor();
    assert.equal(await preview.getAttribute('aria-busy'), 'true');
    // Creation outlives the view that started it (stores/agentCreation.js): leaving does not abandon the agent.
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('bonzai:set-mode', { detail: 'chat' })));
    await management.waitFor({ state: 'detached' });
    await page.evaluate(() => window.__finishProfile());
    await page.waitForFunction(() => window.__profileReturned);
    await page.waitForFunction(() => window.__portraitRequests === 1);
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('roleplayCompanions') || '[]').some(c => c.id === 'generation-race-agent'));
    await page.getByRole('button', { name: 'Smart Agents', exact: true }).click();
    await preview.locator('.agent-preview-state', { hasText: 'Saved on this device' }).waitFor();
    assert.equal(await preview.getByText('Generated race agent', { exact: true }).isVisible(), true, 'Returning shows the agent that was finished meanwhile');
    assert.equal(await page.evaluate(() => window.__portraitRequests), 1, 'It is painted once');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('roleplayCompanions')).filter(c => c.id === 'generation-race-agent').length), 1, 'It is saved once');

    // Reset clears the draft, and the saved agent stays there to be chosen.
    await creator.getByRole('button', { name: 'Reset', exact: true }).click();
    assert.equal(await prompt.inputValue(), '');
    assert.equal(await preview.getByText('Generated race agent', { exact: true }).count(), 0);
    await creator.getByRole('combobox', { name: 'Saved smart agents', exact: true }).selectOption('generation-race-agent');
    assert.equal(await preview.getByText('Generated race agent', { exact: true }).isVisible(), true, 'The completed save remains available when explicitly selected');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('one connection dialog offers wallet and sign-in modes with keyboard dismissal, from any view, rewards included', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await page.goto(url);
    await page.locator('.welcome-window').waitFor();
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('bonzai:open-connect')));
    const dialog = page.locator('.connection-modal');
    await dialog.waitFor();
    assert.equal(await dialog.locator('.connection-option').count(), 2);
    assert.ok(await dialog.getByRole('button', { name: /Connect wallet/i }).isVisible());
    assert.ok(await dialog.getByRole('button', { name: /Sign in/i }).isVisible());
    await page.keyboard.press('Shift+Tab');
    assert.equal(await dialog.evaluate(element => element.contains(document.activeElement)), true);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    assert.equal(await page.locator('#app').evaluate(element => element.inert), false);

    // Rewards is a view of the app now (Protocol, Rewards), not a dialog: connecting from it opens the same one
    // dialog over it, and closing that dialog returns to rewards, usable.
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('bonzai:open-rewards')));
    const rewards = page.locator('.rewards-view');
    await rewards.waitFor();
    await rewards.getByRole('button', { name: /Connect to get started/ }).click();
    await dialog.waitFor();
    await page.keyboard.press('Tab');
    assert.equal(await dialog.evaluate(element => element.contains(document.activeElement)), true);
    assert.equal(await page.locator('#app').evaluate(element => element.inert), true, 'The page behind the dialog takes no input');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    assert.equal(await rewards.isVisible(), true);
    assert.equal(await page.locator('#app').evaluate(element => element.inert), false);
  } finally { await browser.close(); }
});

// The Smart Agents page with a generator that waits, as a local model does: what it is given is kept for the test, and
// the model's request ends when the test answers it or when it is cancelled under the id it was sent with.
async function heldCreator(page) {
  await page.addInitScript(() => localStorage.setItem('bonzai.onboarding.v4.completed', 'true'));
  await page.route('http://localhost:*/pipelines/plan', route => route.fulfill({
    status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type' }, body: JSON.stringify({ ok: true }),
  }));
  await page.goto(url);
  await page.evaluate(async () => {
    const roleplaySource = await (await fetch('/src/components/skills/RoleplayChat.vue')).text();
    const { roleplayCompanion } = await import(roleplaySource.match(/from ["']([^"']*flagship\.js[^"']*)["']/)[1]);
    window.cancelled = [];
    window.electronAPI = {
      ...(window.electronAPI || {}), checkModel: async () => true,
      // As the main process does: a request sent under this id stops, waiting or generating.
      cancelChat: async id => { window.cancelled.push(id); if (id === window.sentUnder) window.abortModel?.(new Error('This operation was aborted')); return true; },
      inferenceRequest: async () => ({ ok: true, result: { image: '/src/assets/companions/mai.webp' } }),
    };
    window.runs = 0;
    roleplayCompanion.execution.generateCompanionProgressive = async ({ onProgress, cancelId }) => {
      window.runs++;
      window.sentUnder = cancelId;
      onProgress({ phase: 'identity', message: 'Creating your agent...', companion: { name: 'Held agent' } });
      try {
        // The model's request: answered by the test, or cancelled.
        await new Promise((resolve, reject) => { window.answerModel = resolve; window.abortModel = reject; });
      } catch (error) {
        onProgress({ phase: 'error', message: error.message });
        throw error;
      }
      // What a model writes after the request: the progress that follows it.
      onProgress({ phase: 'description', message: 'Writing description...' });
      return { ...(window.next || { id: `held-agent-${window.runs}`, name: 'Held agent', age: 30, gender: 'female', isCustom: true }) };
    };
  });
  await page.getByRole('button', { name: 'Smart Agents', exact: true }).click();
  return page.locator('.is-agent-management .custom-companion-form');
}
const stateOf = page => page.evaluate(() => {
  let instance = document.querySelector('.is-agent-management').__vueParentComponent;
  while (instance && !instance.setupState.generateCustomCompanion) instance = instance.parent;
  const { agentCreation, companions } = instance.setupState;
  return { status: agentCreation.status, id: agentCreation.id, preview: agentCreation.preview, saved: companions.map(c => c.id) };
});
const focused = page => page.evaluate(() => {
  const element = document.activeElement;
  return element === document.body ? 'body' : element.matches('#agent-creation-prompt') ? 'prompt'
    : element.matches('.custom-companion-preview h3') ? 'heading' : (element.textContent || '').trim();
});

// The owner can stop an agent while it is written: the model's request is cancelled, nothing it began is kept, the
// record says it stopped, and the prompt is there to change. It holds for a view opened after the one that began it.
test('the owner can stop an agent while it is written, from the view that began it or one opened since', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(10000);
    const errors = [], logged = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error' && /generate companion/i.test(message.text())) logged.push(message.text()); });
    const creator = await heldCreator(page);
    const prompt = creator.getByRole('textbox', { name: 'Describe your smart agent', exact: true });
    await prompt.fill('An agent that waits.');
    await creator.getByRole('button', { name: /(?:^|\s)Generate$/ }).click();
    await creator.getByText('Held agent', { exact: true }).first().waitFor();
    const stop = creator.getByRole('button', { name: 'Stop', exact: true });
    assert.equal(await stop.evaluate(element => element.__bzTip), 'Stops writing this agent. Nothing it began is kept.');
    assert.equal(await focused(page), 'Stop', 'after Generate, focus is on what stops it');

    await stop.click();
    const first = await stateOf(page);
    assert.equal(first.status, 'cancelled', 'the record says it stopped');
    assert.deepEqual(await page.evaluate(() => window.cancelled), [first.id], 'the model request sent under the record is cancelled');
    assert.equal(await page.evaluate(() => window.sentUnder), first.id);
    assert.equal(await creator.getByText('Held agent', { exact: true }).count(), 0, 'nothing it began is kept');
    assert.equal(await creator.locator('.agent-preview-state').textContent(), 'Nothing generated yet');
    assert.equal(await creator.getByRole('alert').count(), 0, 'stopping is not a failure');
    assert.equal(await focused(page), 'prompt', 'focus returns to the prompt');
    assert.equal(await prompt.inputValue(), 'An agent that waits.', 'the description is kept to change');
    assert.equal(await creator.getByRole('button', { name: 'Stop', exact: true }).count(), 0);

    // Begun, left and opened again: Stop in the new view stops the same job, and its late answer keeps nothing.
    await page.evaluate(() => { window.next = { id: 'late-agent', name: 'Late agent', age: 30, gender: 'female', isCustom: true }; window.cancelled = []; });
    await creator.getByRole('button', { name: /(?:^|\s)Generate$/ }).click();
    await creator.getByText('Held agent', { exact: true }).first().waitFor();
    const second = await stateOf(page);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('bonzai:set-mode', { detail: 'chat' })));
    await page.locator('.is-agent-management').waitFor({ state: 'detached' });
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('bonzai:set-mode', { detail: 'agent' })));
    await creator.getByText('Held agent', { exact: true }).first().waitFor();
    // The model's answer comes as it is stopped, as an answer already on its way would.
    await page.evaluate(() => { window.abortModel = null; });
    await creator.getByRole('button', { name: 'Stop', exact: true }).click();
    await page.evaluate(() => window.answerModel());
    await page.waitForFunction(() => !document.querySelector('.is-agent-management .generation-status'));
    await page.waitForTimeout(300);
    const after = await stateOf(page);
    assert.equal(after.id, second.id);
    assert.equal(after.status, 'cancelled', 'a late answer does not revive it');
    assert.equal(after.preview, null);
    assert.ok(!after.saved.includes('late-agent'), 'nor is it saved');
    assert.equal(await page.evaluate(() => (JSON.parse(localStorage.getItem('roleplayCompanions')) || []).some(agent => agent.id === 'late-agent')), false);
    assert.deepEqual(await page.evaluate(() => window.cancelled), [second.id]);
    assert.equal(await creator.getByText('Late agent', { exact: true }).count(), 0);
    assert.deepEqual(logged, [], 'nothing is logged as a failure');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// A slot purchase an earlier run left awaiting confirmation is asked about as soon as Smart Agents opens, and as soon as
// the roster opens in Roleplay: what the network says is journaled before anyone goes looking for it.
test('a slot purchase left pending is checked when Smart Agents or the Roleplay roster opens', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(10000);
    const KEY = 'bonzai.protocol.transactions.v1', hash = n => '0x' + n.toString(16).padStart(64, '0');
    await page.addInitScript(() => localStorage.setItem('bonzai.onboarding.v4.completed', 'true'));
    await page.goto(url);
    await page.evaluate(async ({ KEY, first }) => {
      // The services as the app imports them, so the stub is the one its check reaches.
      const view = await (await fetch('/src/components/SmartAgent.vue')).text();
      const mint = await (await fetch(view.match(/from ["']([^"']*agentSlotMint\.js[^"']*)["']/)[1])).text();
      const { web3Service } = await import(mint.match(/from ["']([^"']*web3\.service\.js[^"']*)["']/)[1]);
      const { CONFIG, ECONOMY_NETWORK_KEY } = await import(mint.match(/from ["']([^"']*web3\.config\.js[^"']*)["']/)[1]);
      const chainId = String(CONFIG.networks[ECONOMY_NETWORK_KEY].chainId);
      window.slotRow = (id, agentId) => ({ originalHash: id, hash: id, from: '0x' + '1'.repeat(40), to: '0x' + '2'.repeat(40), status: 'pending', nonce: 5, createdAt: Date.now(), purpose: 'agentSlot', agentId, chainId });
      localStorage.setItem(KEY, JSON.stringify([window.slotRow(first, 'rose')]));
      window.asked = [];
      web3Service.getProvider = async () => ({
        send: async () => '0x' + Number(chainId).toString(16),
        getTransactionReceipt: async id => { window.asked.push(id); return { hash: id, status: 1 }; },
        getTransactionCount: async () => 5,
      });
    }, { KEY, first: hash(1) });
    const settled = id => page.waitForFunction(({ KEY, id }) => JSON.parse(localStorage.getItem(KEY)).find(row => row.originalHash === id)?.status === 'confirmed', { KEY, id });
    await page.getByRole('button', { name: 'Smart Agents', exact: true }).click();
    await settled(hash(1));
    await page.evaluate(({ KEY, id }) => localStorage.setItem(KEY, JSON.stringify([window.slotRow(id, 'iris'), ...JSON.parse(localStorage.getItem(KEY))])), { KEY, id: hash(2) });
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('bonzai:set-mode', { detail: 'roleplay' })));
    await settled(hash(2));
    assert.ok(!(await page.evaluate(() => window.asked)).slice(1).includes('0x' + '1'.padStart(64, '0')), 'a settled purchase is not asked about again');
  } finally { await browser.close(); }
});

// A local agent is the owner's for free: saving one, or importing one, mints nothing and asks nothing of a wallet or
// a chain. Watched where such a call would have to pass: the bridge's wallet and agent-wallet calls, any JSON-RPC
// request on the network, and the services that read or write contracts.
test('saving or importing an agent makes no wallet or contract call', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(10000);
    const rpc = [];
    page.on('request', request => {
      if (request.method() === 'POST' && /"jsonrpc"/.test(request.postData() || '')) rpc.push(request.url());
    });
    const creator = await heldCreator(page);
    await page.evaluate(async () => {
      window.watched = [];
      const note = name => (...args) => { window.watched.push(name); return Promise.resolve(null); };
      // The bridge, as preload names it.
      Object.assign(window.electronAPI, {
        confirmTransaction: note('confirmTransaction'),
        privy: { getSessionSignerId: note('privy.getSessionSignerId'), companionRpc: note('privy.companionRpc') },
        wallet: { open: note('wallet.open'), signRequest: note('wallet.signRequest'), getAddress: note('wallet.getAddress'), close: note('wallet.close') },
        walletCredentials: new Proxy({}, { get: (_target, key) => note(`walletCredentials.${String(key)}`) }),
      });
      // The services, as the creator and its launch step import them: every call to them is noted.
      const served = async (from, pattern) => import((await (await fetch(from)).text()).match(pattern)[1]);
      const { companionTokenService } = await served('/src/composables/useAgentCreator.js', /from ["']([^"']*companionToken\.service\.js[^"']*)["']/);
      const { web3Service } = await served('/src/components/AgentLaunchStep.vue', /from ["']([^"']*web3\.service\.js[^"']*)["']/);
      for (const [name, service] of [['companionToken', companionTokenService], ['web3', web3Service]]) {
        const methods = new Set([...Object.keys(service), ...Object.getOwnPropertyNames(Object.getPrototypeOf(service))]);
        for (const key of methods) {
          if (key === 'constructor' || typeof service[key] !== 'function') continue;
          const original = service[key];
          service[key] = function (...args) { window.watched.push(`${name}.${key}`); return original.apply(this, args); };
        }
      }
    });
    rpc.length = 0;

    // Saved: made in Smart Agents and kept on this device.
    const prompt = creator.getByRole('textbox', { name: 'Describe your smart agent', exact: true });
    await page.evaluate(() => { window.next = { id: 'unminted-agent', name: 'Unminted Agent', age: 32, gender: 'female', isCustom: true }; });
    await prompt.fill('A local agent that is never minted.');
    await creator.getByRole('button', { name: /(?:^|\s)Generate$/ }).click();
    await page.waitForFunction(() => typeof window.answerModel === 'function');
    await page.evaluate(() => window.answerModel());
    await creator.locator('.agent-preview-state', { hasText: 'Saved on this device' }).waitFor();

    // Imported: a file of agents opened in Roleplay.
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('bonzai:set-mode', { detail: 'roleplay' })));
    page.on('dialog', dialog => dialog.accept());
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Import companions', exact: true }).click();
    await (await chooser).setFiles({ name: 'agents.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({
      type: 'bonzai-companions', companions: [{ id: 'imported-agent', name: 'Imported Agent', age: 35, gender: 'female', isCustom: true }],
    })) });
    await page.waitForFunction(() => (JSON.parse(localStorage.getItem('roleplayCompanions')) || []).some(agent => agent.id === 'imported-agent'));

    const kept = await page.evaluate(() => (JSON.parse(localStorage.getItem('roleplayCompanions')) || []).map(agent => agent.id));
    assert.ok(kept.includes('unminted-agent') && kept.includes('imported-agent'), `both are kept on this device: ${kept}`);
    assert.deepEqual(await page.evaluate(() => window.watched), [], 'no wallet, agent wallet or contract service was called');
    assert.deepEqual(rpc, [], 'no JSON-RPC request left the page');
  } finally { await browser.close(); }
});

// Focus follows the work (review 31): it never drops to the page's body. Finished, it is on the agent's name, which is
// announced; reset, on the prompt; failed or dismissed, on what can recover (Retry completion, or the prompt).
test('focus follows the agent being made: its name when done, the prompt or Retry when not', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(10000);
    const creator = await heldCreator(page);
    const prompt = creator.getByRole('textbox', { name: 'Describe your smart agent', exact: true });
    const generate = async () => {
      await prompt.fill('A creative director for product campaigns.');
      await creator.getByRole('button', { name: /(?:^|\s)Generate$/ }).click();
      await page.waitForFunction(() => typeof window.answerModel === 'function');
      await page.evaluate(() => { const answer = window.answerModel; window.answerModel = null; answer(); });
    };

    await page.evaluate(() => { window.next = { id: 'focus-agent', name: 'Focus Agent', age: 31, gender: 'female', isCustom: true }; });
    await generate();
    await creator.locator('.agent-preview-state', { hasText: 'Saved on this device' }).waitFor();
    assert.equal(await focused(page), 'heading', 'done: the agent\'s name');
    assert.equal((await page.evaluate(() => document.activeElement.textContent)).trim(), 'Focus Agent');

    await creator.getByRole('button', { name: 'Reset', exact: true }).click();
    assert.equal(await focused(page), 'prompt', 'reset: the prompt');

    // An agent that breaks the rules is not kept: the prompt can recover, before and after the error is dismissed.
    await page.evaluate(() => { window.next = { id: 'robot-agent', name: 'Unit Seven', age: 30, gender: 'female', avatar: 'robot', type: 'robot', isCustom: true }; });
    await generate();
    const alert = creator.getByRole('alert');
    await alert.waitFor();
    assert.equal(await focused(page), 'prompt', 'failed: the prompt');
    await alert.getByRole('button').click();
    await alert.waitFor({ state: 'detached' });
    assert.equal(await focused(page), 'prompt', 'dismissed: the prompt');

    // Generated but not saved: Retry completion, before and after the error is dismissed; once saved, the name.
    await page.evaluate(() => {
      window.next = { id: 'retry-agent', name: 'Retry Agent', age: 33, gender: 'female', isCustom: true };
      window.electronAPI.db = { companions: { replaceRoster: async () => { throw new Error('disk full'); } } };
    });
    await generate();
    const retry = creator.getByRole('button', { name: 'Retry completion', exact: true });
    await retry.waitFor();
    assert.equal(await focused(page), 'Retry completion', 'not saved: Retry completion');
    await creator.getByRole('alert').getByRole('button').click();
    assert.equal(await focused(page), 'Retry completion', 'dismissed: Retry completion');
    await retry.click();
    await creator.getByRole('alert').waitFor();
    assert.equal(await focused(page), 'Retry completion', 'still not saved: Retry completion');
    await page.evaluate(() => { delete window.electronAPI.db; });
    await retry.click();
    await creator.locator('.agent-preview-state', { hasText: 'Saved on this device' }).waitFor();
    assert.equal(await focused(page), 'heading', 'saved: the agent\'s name');
  } finally { await browser.close(); }
});
