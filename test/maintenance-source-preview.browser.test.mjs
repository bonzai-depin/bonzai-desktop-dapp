// Review 69. When the viewer could not draw a document's source it said "Aperçu indisponible" and kept the reason to
// itself: nothing told whoever looked into it whether the stored file was missing or the PDF unreadable. The message
// stays, since the owner can still open the original, and the cause is written to the console, and only the cause:
// no file name, no content.
import './helpers/local-host.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { guardLocalServers } from './helpers/local-servers.mjs';
const url = process.env.BONZAI_UI_URL;

async function viewer(browser, source, read) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 } }), warned = [], errors = [];
  page.on('console', (m) => { if (m.type() === 'warning') warned.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(15000);
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent('<html data-theme="dark"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"></head><body><div id="app"></div></body></html>');
  await page.evaluate(async ({ source, read }) => {
    const text = await fetch('/src/components/company/MaintenanceSourceViewer.vue').then((r) => r.text());
    const { createApp, h } = await import(text.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1]);
    const { default: View } = await import('/src/components/company/MaintenanceSourceViewer.vue');
    const { i18n } = await import(text.match(/from ["']([^"']*\/i18n\/index\.js(?:\?[^"']*)?)["']/)[1]);
    i18n.setLocale('fr');
    window.electronAPI = { db: { blobs: { read: async () => { if (read.fails) throw new Error(read.fails); return new TextEncoder().encode(read.bytes); } } } };
    createApp({ render: () => h(View, { source, readonly: true }) }).mount('#app');
  }, { source, read });
  return { page, warned, errors };
}
const SAID = 'Aperçu indisponible. Ouvrez le fichier original.';

test('a preview that fails keeps its message for the owner and writes the cause, and only the cause, to the console', { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    // ── The stored file cannot be read.
    const gone = await viewer(browser, { blobId: 'blob-7f3a', ext: 'png', name: 'Rapport Ateliers Martin.png' }, { fails: 'Stored file unavailable' });
    await gone.page.getByText(SAID).waitFor();
    assert.deepEqual(gone.warned, ['[maintenance] source preview failed: Stored file unavailable']);
    // ── A file that says it is a PDF and is not one.
    const broken = await viewer(browser, { blobId: 'blob-91c2', ext: 'pdf', name: 'Contrat Martin.pdf' }, { bytes: 'Ceci n’est pas un PDF : Ateliers Martin' });
    await broken.page.getByText(SAID).waitFor();
    assert.equal(broken.warned.length, 1, broken.warned.join(' | '));
    assert.match(broken.warned[0], /^\[maintenance\] source preview failed: \S/);
    // Neither names the file nor quotes it.
    for (const line of [...gone.warned, ...broken.warned]) assert.doesNotMatch(line, /blob-|Martin|Rapport|Contrat/);
    assert.deepEqual([gone.errors, broken.errors], [[], []]);
  } finally { await browser.close(); }
});
