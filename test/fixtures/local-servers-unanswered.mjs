// Run by test/local-servers.browser.test.mjs, which expects it to fail: its page calls the media server, nothing in
// the test answers the call, and the page swallows the error it gets.
import test from 'node:test';
import { chromium } from 'playwright';
import { guardLocalServers } from '../helpers/local-servers.mjs';

test('a page that calls the media server unanswered and swallows the error', { timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ headless: true, channel: 'chrome' }));
  try {
    const page = await browser.newPage();
    await page.route('http://127.0.0.1:3002/', (route) => route.fulfill({ contentType: 'text/html', body: '<p>page</p>' }));
    await page.goto('http://127.0.0.1:3002/');
    await page.evaluate(() => fetch('http://localhost:65000/pipelines/plan', { method: 'POST', body: '{}' }).catch(() => {}));
  } finally {
    await browser.close();
  }
});
