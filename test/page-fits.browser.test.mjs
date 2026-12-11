// A page's width is read once its fonts are in, and a page that is too wide says what widens it (review 67).
//
// In a batch of the screen files that mount maintenance views, two overflow checks failed and passed alone: the
// inbox's "translations never widen the page" and the maintenance controls' "en/default/1440 overflow". The icon
// font is one file of 3.8 MB; with every file of the batch asking for it at once it arrives seconds late, and until
// then an icon is its ligature word, spilling out of its 24 px box and widening the page. The checks read the width
// at that instant. Here the font is held back on purpose: the bare read is wrong for as long as it is, and the
// shared read (helpers/page-fits.mjs) waits, then answers for the page as it is drawn.
import test from 'node:test';
import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { widening } from './helpers/page-fits.mjs';
const url = process.env.BONZAI_UI_URL;
// A bar whose last control is an icon at the window's right edge, as a view's toolbar ends.
const SHELL = '<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0}.bar{display:flex;justify-content:flex-end}</style></head><body><div class="bar"><span class="material-symbols-outlined">chevron_right</span></div></body></html>';
const bare = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

/** A page whose icon font is held back until `release()` is called. */
async function held(browser) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
  let release; const gate = new Promise((resolve) => { release = resolve; });
  await page.route('**/MaterialSymbolsOutlined.woff2*', async (route) => { await gate; await route.continue().catch(() => {}); });
  await page.goto(`${url}/src/assets/tokens.css`);
  // The page's own load waits for its fonts: the test goes on as soon as the page is parsed, as a view's test does
  // when it mounts a view on a page that is already loaded.
  await page.setContent(SHELL, { waitUntil: 'domcontentloaded' });
  // The icon is drawn and its font is on the way: the instant a batch's overflow check read the page at.
  await page.waitForFunction(() => [...document.fonts].some((font) => /Material Symbols/.test(font.family) && font.status === 'loading'));
  return { page, release };
}

test('a page is not judged too wide while its icon font is on the way', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const { page, release } = await held(browser);
    assert.equal(await bare(page), false, 'with the font held back the icon is its word, and the bare read calls the page too wide');
    const read = widening(page);
    setTimeout(release, 700);
    assert.deepEqual(await read, [], 'the shared read waits for the font, and the page fits');
    assert.equal(await bare(page), true, 'once the font is in, the bare read agrees');
  } finally { await browser.close(); }
});

test('a page that is too wide with its fonts in names what widens it', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent(SHELL);
    assert.deepEqual(await widening(page), []);
    // A box wider than the window.
    await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<section class="sheet"><div class="grid" style="width:1200px;height:10px"></div></section>'));
    assert.deepEqual(await widening(page), ['the page is 1200 px wide in a window of 1000 px', 'section.sheet > div.grid reaches 1200 px: ""']);
    assert.deepEqual(await widening(page, { slack: 200 }), [], 'a check that allows some slack is given it');
    // A line of text that spills out of a narrow box: the box ends inside the window, what it holds does not.
    await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<p class="ref" style="width:40px;white-space:nowrap;margin:0 0 0 940px">OT-2027-0042 · Remplacement du compresseur</p>'));
    const said = await widening(page);
    assert.ok(said.some((line) => /^p\.ref reaches 1[2-9]\d\d px: "OT-2027-0042 · Remplacement du compresseur"$/.test(line)), JSON.stringify(said));
  } finally { await browser.close(); }
});

test('a font that never arrives is named, and the page is not measured without it', { skip: !url, timeout: 60000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: 'chrome', headless: true }));
  try {
    const { page, release } = await held(browser);
    await assert.rejects(widening(page, { limit: 600 }), /fonts still loading after 0\.6 s: .*Material Symbols Outlined/);
    release();
  } finally { await browser.close(); }
});
