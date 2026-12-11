import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { servedDepsVersion } from './helpers/served-deps.mjs';
import { waitForFonts } from './helpers/fonts-loaded.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';

const url = process.env.BONZAI_UI_URL;

// The model library is where the owner chooses what runs chat and agents on this device. Every control says what it
// does, one button is filled (the highlighted row's Load, the one Enter starts), a failure is said in the owner's
// words with what the system said in its tip, and the whole library reads in their language and number format.
test('the model library explains each control, says failures in its own words and reads in French', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
    page.on('pageerror', e => errors.push(e.message)); page.setDefaultTimeout(10000);
    const asked = [];
    page.on('dialog', dialog => { asked.push(dialog.message()); dialog.accept(); });
    await page.route('**/*', r => new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort());
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"></head><body class="dark-mode"><div id="app"></div></body></html>');
    const picked = await page.evaluate(async (servedDeps) => {
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { listAllLLMs } = await import('/src/skills/flagship.js');
      const { modelPicker } = await import('/src/services/modelPicker.service.js');
      const { i18n } = await import('/src/i18n/index.js');
      const { vTip } = await import('/src/services/guide/tooltip.js');
      const { default: Picker } = await import('/src/components/LlmModelPickerModal.vue');
      i18n.setLocale('en');
      window.libraryCatalog = i18n;
      // The three smallest models: two downloaded, one to download. A model imported from a file that is gone.
      const [ready, other, missing] = [...listAllLLMs()].sort((a, b) => a.filesizeBytes - b.filesizeBytes);
      const imported = { name: 'Fixture Import', modelname: 'Fixture Import', filename: 'fixture-import.gguf', size: '1.2 GB', filesizeBytes: 1.2e9, parameters: 1e9 };
      const downloaded = new Set([ready.filename, other.filename]);
      window.libraryCalls = [];
      // Fixture hardware only: a 32 GB Apple machine, so some models fit and the largest do not.
      window.electronAPI = {
        systemInformation: async () => ({ memBudget: 32e9, vram: 0, platform: 'darwin', gpu: 'Apple M2 Pro' }),
        checkModel: async (filename) => downloaded.has(filename),
        listCustomModels: async () => [imported],
        onDownloadProgress: () => () => {},
        loadModel: async () => { throw new Error("Error invoking remote method 'load-model': Error: llama-server exited with code 1"); },
        downloadModel: async (_url, filename) => { window.libraryCalls.push(['download', filename]); return { error: 'HTTP 404 from the mirror' }; },
        cancelModelDownload: async () => {},
        deleteModel: async () => { throw new Error('EBUSY: resource busy or locked'); },
        importLocalModel: async () => ({ error: 'Not a GGUF file' }),
      };
      createApp({ render: () => h(Picker) }).directive('tip', vTip).mount('#app');
      modelPicker.show();
      return { ready: ready.filename, readyName: ready.name, missing: missing.filename, imported: imported.filename };
    }, await servedDepsVersion(url));

    const dialog = page.getByRole('dialog');
    const row = (filename) => dialog.locator(`.bz-row[data-filename="${filename}"]`);
    const described = (locator) => locator.evaluate((element) => (element.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.textContent || '').join(' ').trim());
    const filled = () => dialog.locator('.bz-btn--primary').evaluateAll((buttons) => buttons.map((button) => button.closest('.bz-row')?.dataset.filename));
    await row(picked.ready).getByRole('button', { name: 'Load' }).waitFor();
    // The page loads the app's icon font, so an icon is its glyph, as in the app, and never its ligature word ("close",
    // "delete") overflowing its button in a picture or a layout check.
    await waitForFonts(page);
    const icons = await dialog.locator('button .material-symbols-outlined').evaluateAll((spans) => spans.map((span) => [span.textContent.trim(), span.getBoundingClientRect().width, span.closest('button').getBoundingClientRect().width]));
    assert.ok(icons.length > 0);
    for (const [ligature, width, button] of icons) assert.ok(width <= button && width < 40, `${ligature}: drawn as a glyph, ${width}px in a ${button}px button`);

    // Every control and field says what it does.
    const bare = await dialog.locator('button, input, [role="button"]').evaluateAll((controls) => controls
      .filter((control) => !(control.getAttribute('aria-describedby') || '').split(/\s+/).some((id) => document.getElementById(id)?.textContent.trim()))
      .map((control) => control.getAttribute('aria-label') || control.textContent.trim()));
    assert.deepEqual(bare, []);
    assert.match(await described(dialog.getByRole('button', { name: 'Comfortable', exact: true })), /fit in graphics memory with room to spare/);
    assert.equal(await described(dialog.getByRole('button', { name: 'Import a GGUF model' })), 'Adds a GGUF language model from a file on this device.');
    assert.match(await described(row(picked.ready)), /Downloaded, ready to load\. /);

    // One filled button at most: the highlighted row's Load.
    assert.ok((await filled()).length <= 1);
    await row(picked.ready).focus();
    assert.deepEqual(await filled(), [picked.ready]);
    assert.equal(await described(row(picked.ready).getByRole('button', { name: 'Load' })), 'Loads this model for chat and agents.');

    // A load that fails says so; what the engine said is in the tip, without Electron's wrapper.
    await row(picked.ready).getByRole('button', { name: 'Load' }).click();
    const failure = row(picked.ready).getByRole('alert');
    assert.equal(await failure.innerText(), 'This model could not be loaded.');
    assert.match(await described(failure), /llama-server exited with code 1/);
    assert.doesNotMatch(await described(failure), /invoking remote method/);

    // Removing asks first, in words; a removal that fails says so.
    await row(picked.ready).getByRole('button', { name: `Delete ${picked.readyName}` }).click();
    assert.deepEqual(asked, [`Remove the downloaded copy of ${picked.readyName}?`]);
    assert.equal(await failure.innerText(), 'The model’s file could not be removed.');
    assert.match(await described(failure), /EBUSY/);

    // A download that fails offers a retry and says why in its tip.
    await row(picked.missing).getByRole('button', { name: 'Download' }).click();
    await row(picked.missing).getByRole('button', { name: 'Retry' }).waitFor();
    assert.equal(await row(picked.missing).getByRole('alert').innerText(), 'The download did not finish.');
    assert.match(await described(row(picked.missing).getByRole('alert')), /HTTP 404 from the mirror/);
    assert.equal(await described(row(picked.missing).getByRole('button', { name: 'Retry' })), 'Tries the download again.');
    assert.match(await row(picked.missing).getAttribute('aria-label'), /\. The last download failed\.$/);

    // A model imported from a file has nothing to download from: it says to import it again.
    await dialog.getByRole('textbox', { name: 'Filter models' }).fill('Fixture Import');
    await row(picked.imported).getByRole('button', { name: 'Download' }).click();
    assert.equal(await row(picked.imported).getByRole('alert').innerText(), 'This model was imported from a file. Import it again if the file is gone.');
    assert.deepEqual(await page.evaluate(() => window.libraryCalls), [['download', picked.missing]], 'nothing is downloaded for an imported model');
    await dialog.getByRole('textbox', { name: 'Filter models' }).fill('');

    // An import that fails is a notice in the library, not a system alert.
    await dialog.getByRole('button', { name: 'Import a GGUF model' }).click();
    const notice = dialog.locator('.bz-picker__notice');
    assert.equal(await notice.innerText(), 'The model could not be imported.');
    assert.match(await described(notice), /Not a GGUF file/);
    assert.equal(asked.length, 1, 'no system alert');

    // A model too large for this device says by how much, in sizes.
    await dialog.getByRole('button', { name: 'Won’t fit', exact: true }).click();
    const unfit = dialog.locator('.bz-row--unfit').first();
    assert.match(await described(unfit), /this device has [\d.,]+ (GB|MB)/);

    // In French: every word, the sizes with a decimal comma, the key names as a French keyboard writes them.
    await page.evaluate(() => window.libraryCatalog.setLocale('fr'));
    await dialog.getByRole('heading', { name: 'Choisissez votre moteur.' }).waitFor();
    const text = await dialog.innerText();
    for (const english of ['Download', 'Retry', 'Memory', 'Disk', 'Comfortable', 'Tight', 'Won’t fit', 'Filter', 'to close', 'could not', 'Import a']) {
      assert.ok(!text.includes(english), `no English left: ${english}`);
    }
    assert.match(text, /Ce modèle n’a pas pu être chargé|Le fichier du modèle n’a pas pu être supprimé/);
    assert.match(text, /Le téléchargement n’a pas abouti\./);
    assert.match(text, /\d,\d\s?Go/, 'sizes read with a decimal comma');
    assert.match(text, /Échap/);
    assert.equal(await dialog.getByRole('textbox', { name: 'Filtrer les modèles' }).getAttribute('placeholder'), 'Filtrer par nom ou fichier…');
    assert.equal(await described(dialog.getByRole('button', { name: 'Importer un modèle GGUF' })), 'Ajoute un modèle de langage GGUF depuis un fichier de cet appareil.');
    assert.match(await row(picked.missing).getAttribute('aria-label'), /\. Le dernier téléchargement a échoué\.$/);
    await page.evaluate(() => window.libraryCatalog.setLocale('en'));
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
