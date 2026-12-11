import { chromium } from 'playwright';
import test from 'node:test';
import assert from 'node:assert/strict';
import { isLocalHost } from './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
// The app's own servers are stopped here, as with BonzAI closed: these calls of the view are refused, and any other
// fails the test (test/helpers/local-servers.mjs).
const STOPPED = { stopped: ['/downloads/list', '/socket.io/'] };
const url = process.env.BONZAI_UI_URL;

// BonzAI is local-first: the window draws from what the app carries, and launching it tells no third party. Bulma came
// from a CDN at startup; offline, the transaction history modal stood open in the page and the form controls lost
// their padding. Its behaviours are now the app's own (src/assets/bulma-compat.css).
const local = address => isLocalHost(address) || ['data:', 'blob:'].includes(address.protocol);

test('the app draws its window without asking another origin for anything', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const asked = [];
    // Refused, as they would be offline: the window must not need them.
    await page.route('**/*', route => {
      const address = new URL(route.request().url());
      if (local(address)) return route.continue();
      asked.push(address.origin + address.pathname);
      return route.abort();
    });
    await page.addInitScript(() => localStorage.setItem('bonzai.onboarding.v4.completed', 'true'));
    await page.goto(url);
    await page.locator('.bz-sidebar').waitFor();
    await page.waitForLoadState('networkidle');
    assert.deepEqual(asked, []);
  } finally { await browser.close(); }
});

test('the views keep their modal, columns and controls with no stylesheet from elsewhere', { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }), STOPPED);
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.route('**/*', route => local(new URL(route.request().url())) ? route.continue() : route.abort());
    await page.addInitScript(() => localStorage.setItem('bonzai.onboarding.v4.completed', 'true'));
    await page.goto(url);
    await page.locator('.bz-sidebar').waitFor();
    const seen = await page.evaluate(() => {
      const fixture = document.createElement('div');
      fixture.style.width = '1000px';
      fixture.innerHTML = `
        <div class="modal" id="closed"><div class="modal-background"></div><div class="modal-card"></div></div>
        <div class="modal is-active" id="open"><div class="modal-background"></div><div class="modal-card"></div></div>
        <div class="columns" id="row"><div class="column is-6"><i></i></div><div class="column is-6"><i></i></div></div>
        <style>#flush > .column { padding: 0; }</style>
        <div class="columns" id="flush"><div class="column"></div><div class="column"></div></div>
        <div class="field"><div class="control"><div class="select"><select><option>One</option></select></div></div></div>
        <textarea class="textarea"></textarea>
        <button class="button">Button</button><span class="tag">Tag</span><div class="notification">Notice</div>`;
      document.body.append(fixture);
      const box = el => el.getBoundingClientRect();
      const style = el => getComputedStyle(el);
      const row = fixture.querySelector('#row'), [first, second] = row.querySelectorAll('.column');
      const flush = fixture.querySelectorAll('#flush > .column');
      const select = fixture.querySelector('.select select');
      const seen = {
        closed: style(fixture.querySelector('#closed')).display,
        open: [style(fixture.querySelector('#open')).display, style(fixture.querySelector('#open')).position],
        // Side by side, the first and last columns at the row's edges, their content the same width, a gutter between.
        edges: [box(first).left - box(row).left, box(row).right - box(second).right],
        content: [first, second].map(column => box(column).width - parseFloat(style(column).paddingLeft)),
        gutter: box(second.querySelector('i')).left - box(first).right,
        // A view that zeroes a column's padding to drop the gutter still drops it.
        flushGutter: box(flush[1]).left - box(flush[0]).right,
        select: [parseFloat(style(select).paddingLeft) > 0, style(select).borderTopStyle],
        textarea: style(fixture.querySelector('.textarea')).fontFamily,
        button: [style(fixture.querySelector('.button')).display, style(fixture.querySelector('.button')).borderTopStyle],
        tag: style(fixture.querySelector('.tag')).display,
        notification: parseFloat(style(fixture.querySelector('.notification')).paddingTop) > 0,
      };
      fixture.remove();
      return seen;
    });
    assert.equal(seen.closed, 'none', 'a modal that is not active stays out of the page');
    assert.deepEqual(seen.open, ['flex', 'fixed']);
    assert.deepEqual(seen.edges, [0, 0]);
    assert.equal(seen.content[0], seen.content[1]);
    assert.ok(seen.gutter > 0, 'the columns have a gutter');
    assert.equal(seen.flushGutter, 0);
    assert.deepEqual(seen.select, [true, 'solid']);
    assert.match(seen.textarea, /Fira Sans/, 'a textarea takes the interface type, not monospace');
    assert.deepEqual(seen.button, ['inline-flex', 'solid']);
    assert.equal(seen.tag, 'inline-flex');
    assert.ok(seen.notification);
  } finally { await browser.close(); }
});
