import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { keepLocal } from './helpers/local-host.mjs';

// Review 49. "Envoyer le rapport de OT-2026-00007 avec la facture du contrat M-2025-003": the intervention is Hôtel du
// Parc's, the contract Dupont's, and the task names no customer. The records of both went to the model, and the owner
// read nothing of it under the draft. The line under what was sent names both references and both customers; the list
// keeps it with whether the owner has been asked. A task that names one customer keeps its own sentence.
const url = process.env.BONZAI_UI_URL;
const shots = process.env.BONZAI_SHOTS_DIR;
const NOW = Date.UTC(2026, 11, 11, 9);

test('references of two customers in a task that names none are said under the answer, with both names, and kept in the list', { skip: !url, timeout: 200000 }, async () => {
  const { selectContext, sentList } = await import('../src/shared/contextSelection.js');
  const { turnWords, createAgentExecution } = await import('../src/services/company/agentLoop.js');
  const { company, blocks } = await import('./fixtures/team-task-corpus.mjs');
  const { servedDepsVersion } = await import('./helpers/served-deps.mjs');
  const sources = company({ crowded: true });
  const listOf = async (task, execution = createAgentExecution({})) => {
    const said = turnWords(task, execution);
    return sentList(selectContext({ ...said, blocks: await blocks(sources, { text: `${said.text}\n${said.found}` }) }), { call: 'step', at: NOW, instructions: 600 });
  };
  const title = 'Envoyer le rapport de ot 2026 00007 avec la facture du contrat M-2025-003';
  const question = 'OT-2026-00007 est une intervention de Hôtel du Parc et M-2025-003 un contrat de Dupont. Pour quel client est cet envoi ?';
  const lists = {
    unasked: await listOf({ title }),
    asked: await listOf({ title }, { ...createAgentExecution({}), agent: { version: 1, status: 'running', turns: 1, events: [{ type: 'owner_answer', question, text: 'Oui, les deux', at: 1 }] } }),
    three: await listOf({ title: 'Envoyer les rapports de OT-2026-00007 et OT-2026-00002 avec la facture du contrat M-2025-003' }),
    named: await listOf({ title: 'Envoyer à Dupont le rapport de OT-2026-00007' }),
    one: await listOf({ title: 'Envoyer les rapports de OT-2026-00002 et OT-2026-00008' }),
  };
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    if (shots) mkdirSync(shots, { recursive: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }), errors = [];
    page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
    await keepLocal(page);
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent(`<html data-theme="dark"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:var(--bz-space-5);background:var(--bz-canvas);color:var(--bz-fg);font-family:var(--bz-font-body)}section{max-width:760px;margin-bottom:var(--bz-space-6)}</style></head><body>${Object.keys(lists).map((id) => `<section id="${id}"></section>`).join('')}</body></html>`);
    await page.evaluate(async ([deps, lists]) => {
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${deps}`);
      const { default: Sent } = await import('/src/components/company/CompanyContextSent.vue');
      const { i18n, createI18nPlugin } = await import('/src/i18n/index.js'); i18n.setLocale('fr');
      window.fixture = { i18n };
      for (const [id, sent] of Object.entries(lists)) createApp({ render: () => h(Sent, { sent }) }).use(createI18nPlugin()).mount(`#${id}`);
    }, [await servedDepsVersion(url), lists]);
    await page.locator('#one .context-sent__said').waitFor();
    // The page is read and measured once its fonts are in: until then an icon is its name written out.
    await page.evaluate(() => document.fonts.ready);
    // The sentence beside its icon.
    const line = (id) => page.locator(`#${id} [data-foreign] > span:last-child`);
    const sentence = 'OT-2026-00007 appartient à Hôtel du Parc et M-2025-003 à Dupont, et cette tâche ne nomme aucun client.';
    assert.deepEqual(await line('unasked').allInnerTexts(), [`${sentence} Vérifiez pour quel client est cette tâche.`]);
    assert.equal(await page.locator('#unasked [data-foreign]').getAttribute('role'), 'status', 'read out when the answer arrives');
    assert.equal(await page.locator('#unasked [data-foreign] > .material-symbols-outlined').getAttribute('aria-hidden'), 'true', 'its icon is not read');
    assert.deepEqual(await line('asked').allInnerTexts(), [`${sentence} Vous avez répondu à la question de l’agent à ce sujet.`]);
    // Three customers: each is said with the first, in the order of their names.
    assert.deepEqual(await line('three').allInnerTexts(), [
      'OT-2026-00002 appartient à Garage May et M-2025-003 à Dupont, et cette tâche ne nomme aucun client. Vérifiez pour quel client est cette tâche.',
      `${sentence} Vérifiez pour quel client est cette tâche.`]);
    // A task that names a customer keeps its own sentence; references of one customer say nothing.
    assert.deepEqual(await line('named').allInnerTexts(), ['OT-2026-00007 appartient à Hôtel du Parc, pas à Dupont. Vérifiez pour quel client est cette tâche.']);
    assert.equal(await line('one').count(), 0, 'two references of one customer are theirs: nothing is said');
    // Said as a caution, legible on its ground in both themes.
    for (const theme of ['dark', 'light']) {
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      const ratio = await line('unasked').evaluate((el) => {
        const rgb = (v) => { const c = document.createElement('canvas').getContext('2d'); c.fillStyle = v; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3); };
        const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
        const a = lum(rgb(getComputedStyle(el).color)), b = lum(rgb(getComputedStyle(document.body).backgroundColor));
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      });
      assert.ok(ratio >= 4.5, `${theme}: the line reads on its ground (${ratio.toFixed(2)})`);
    }
    // In every language the line holds both references and both names, in the owner's words.
    const english = {};
    for (const locale of ['en', 'fr', 'es', 'ja', 'ko', 'ru', 'zh']) {
      await page.evaluate((l) => window.fixture.i18n.setLocale(l), locale);
      await page.waitForTimeout(60);
      for (const id of ['unasked', 'asked']) {
        const text = (await line(id).innerText()).trim();
        for (const word of ['OT-2026-00007', 'Hôtel du Parc', 'M-2025-003', 'Dupont']) assert.ok(text.includes(word), `${locale} ${id}: says ${word} (${text})`);
        assert.doesNotMatch(text, /companyScreen|\{|\}|undefined/, `${locale} ${id}: ${text}`);
        if (locale === 'en') english[id] = text; else assert.notEqual(text, english[id], `${locale} ${id}: not left in English`);
      }
      assert.notEqual((await line('unasked').innerText()).trim(), (await line('asked').innerText()).trim(), `${locale}: asked and not asked read differently`);
      assert.notEqual((await line('unasked').innerText()).trim(), (await line('named').innerText()).trim(), `${locale}: not the sentence of a task that names a customer`);
    }
    assert.equal(english.unasked, 'OT-2026-00007 belongs to Hôtel du Parc and M-2025-003 to Dupont, and this task names no customer. Check which customer it is for.');
    await page.evaluate(() => window.fixture.i18n.setLocale('fr'));
    // The list keeps it in a group of its own, named for what it is, with whether the owner has been asked.
    for (const [id, chip] of [['unasked', 'À confirmer avec vous'], ['asked', 'Vous avez répondu']]) {
      await page.locator(`#${id}`).getByRole('button', { name: 'Voir ce qui a été envoyé', exact: true }).click();
      const group = page.locator('dialog[open] [data-part="foreign"]');
      await group.waitFor();
      assert.equal((await group.locator('h3').innerText()).toLowerCase(), 'enregistrements de deux clients');
      assert.deepEqual(await group.locator('li strong').allInnerTexts(), ['OT-2026-00007 appartient à Hôtel du Parc, M-2025-003 à Dupont']);
      assert.deepEqual(await group.locator('.context-sent__why').allInnerTexts(), [chip]);
      if (id === 'unasked') for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
        await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        await group.scrollIntoViewIfNeeded();
        const box = await group.boundingBox(), dialog = await page.locator('dialog[open]').boundingBox();
        assert.ok(box.x >= dialog.x && box.x + box.width <= dialog.x + dialog.width + 1, `${theme} ${width}: the group stays inside the dialog`);
        if (shots) await page.screenshot({ path: `${shots}/context-sent-two-customers-list-${theme}-${width}.png` });
      }
      await page.keyboard.press('Escape');
      await page.locator('dialog[open]').waitFor({ state: 'detached' });
    }
    // The list of a task that names a customer keeps its own group name.
    await page.locator('#named').getByRole('button', { name: 'Voir ce qui a été envoyé', exact: true }).click();
    assert.equal((await page.locator('dialog[open] [data-part="foreign"] h3').innerText()).toLowerCase(), 'enregistrement d’un autre client');
    await page.keyboard.press('Escape');
    await page.locator('dialog[open]').waitFor({ state: 'detached' });
    for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      await page.setViewportSize({ width, height: 620 });
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: fits`);
      if (shots) await page.screenshot({ path: `${shots}/context-sent-two-customers-${theme}-${width}.png` });
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
