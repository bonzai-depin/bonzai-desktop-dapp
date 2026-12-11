import './helpers/local-host.mjs';
import { guardLocalServers } from './helpers/local-servers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

// Work found in the owner's mail and calendar (TEAM_OUTCOMES standard 7): each proposal with its source, and
// nothing done until the owner hands it to the team or sets it aside.
const url = process.env.BONZAI_UI_URL;
const shots = process.env.BONZAI_SHOTS_DIR;
const AT = (d, h, m = 0) => Date.UTC(2026, 11, d, h, m); // Martinique is four hours behind UTC
const items = [
  { id: 'event:cal:install', kind: 'event', who: '', title: 'Installation chez M. Payet', at: AT(12, 13), source: { type: 'event', id: 'src-cal', title: 'Installation chez M. Payet', from: '', at: AT(12, 13), file: 'agenda.ics' } },
  { id: 'event:cal:visit', kind: 'visit', who: 'Hôtel du Parc', title: 'Visite d’entretien', at: AT(14, 13), source: { type: 'event', id: 'src-cal', title: 'Visite d’entretien', from: 'Mme Hoarau', at: AT(14, 13), file: 'agenda.ics' } },
  { id: 'mail:src-leak:breakdown', kind: 'breakdown', who: 'M. Hoarau', source: { type: 'mail', id: 'src-leak', title: 'Urgent', from: 'M. Hoarau', at: AT(10, 12) } },
  { id: 'mail:src-quote:quote', kind: 'quote', who: 'Hôtel du Parc', source: { type: 'mail', id: 'src-quote', title: 'Demande de devis climatisation', from: 'Accueil', at: AT(10, 11) } },
  { id: 'mail:src-inv:invoice', kind: 'invoice', who: 'Clim Pro', source: { type: 'mail', id: 'src-inv', title: 'Votre facture F-2026-118', from: 'Clim Pro', at: AT(9, 15) } },
];
const DATA = /assignment_ind|Installation chez M\. Payet|Visite d’entretien|Hôtel du Parc|M\. Hoarau|Mme Hoarau|Urgent|Demande de devis climatisation|Accueil|Votre facture F-2026-118|Clim Pro|agenda\.ics|travel_explore|arrow_outward|\bmail\b|\bevent\b/g;

async function mount(page, { theme = 'dark', locale = 'en', found = items } = {}) {
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort()));
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(`<html data-theme="${theme}"><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><style>body{margin:0;padding:var(--bz-space-6);background:var(--bz-canvas);color:var(--bz-fg);font-family:var(--bz-font-body)}</style></head><body><div id="app"></div></body></html>`);
  await page.evaluate(async ({ found, locale }) => {
    window.fixture = { found: structuredClone(found), calls: [], tasks: [], opened: [], fail: '' };
    window.electronAPI = { db: { team: { brief: async (companyId, method, input) => {
      if (method === 'workFound') return { items: structuredClone(window.fixture.found), read: { mails: 3, calendars: 1 } };
      if (method !== 'workFoundDecide') throw new Error(`unexpected ${method}`);
      window.fixture.calls.push([companyId, input]);
      if (window.fixture.fail) throw new Error(window.fixture.fail);
      window.fixture.found = window.fixture.found.filter((p) => p.id !== input.id);
      return { id: input.id, status: input.status };
    } } } };
    const source = await fetch('/src/components/company/CompanyWorkFound.vue').then((r) => r.text());
    const vue = source.match(/from ["']([^"']*\/vue\.js(?:\?[^"']*)?)["']/)[1];
    const { createApp, h } = await import(vue);
    const { default: WorkFound } = await import('/src/components/company/CompanyWorkFound.vue');
    const { i18n, createI18nPlugin } = await import('/src/i18n/index.js');
    i18n.setLocale(locale);
    const createTask = async (input) => { window.fixture.tasks.push(input); return { id: `task-${window.fixture.tasks.length}` }; };
    createApp({ render: () => h('div', { class: 'brief' }, [h(WorkFound, { companyId: 'upkeep', roles: ['CEO', 'MaintenancePlanner', 'CFO'], createTask, onOpenCited: (t) => window.fixture.opened.push(t) })]) })
      .use(createI18nPlugin()).mount('#app');
  }, { found, locale });
}

const launch = () => chromium.launch({ channel: 'chrome', headless: true }).then((browser) => guardLocalServers(browser));
const context = (browser, width = 1440) => browser.newContext({ viewport: { width, height: 1000 }, timezoneId: 'America/Martinique', locale: 'en-US' });
const clean = (s) => s.replace(DATA, '').replace(/\s+/g, ' ').trim();

test('each piece of work found shows what it is, who it is from and where it was found, and the team does none of it', { skip: !url, timeout: 90000 }, async () => {
  const browser = await launch();
  try {
    const page = await (await context(browser)).newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
    await mount(page);
    const rows = page.locator('.found__item');
    await rows.first().waitFor();
    const text = async (kind) => (await page.locator(`[data-found="${kind}"]`).innerText()).replace(/assignment_ind|arrow_outward|\bmail\b|\bevent\b/g, '').replace(/\s+/g, ' ').trim();
    assert.match(await page.locator('.found h4').innerText(), /Work found in your mail and calendar\s*5/);
    // Appointments in the owner's local time, then mail: what it is, who, where it was found and when.
    assert.equal(await text('event'), 'Appointment Installation chez M. Payet Sat, Dec 12, 9:00 AM · Calendar: agenda.ics Open the source Hand to the team Set aside');
    assert.equal(await text('visit'), 'Visit planned Hôtel du Parc · Visite d’entretien Mon, Dec 14, 9:00 AM · Calendar: agenda.ics Open the source Hand to the team Set aside');
    assert.equal(await text('breakdown'), 'Breakdown reported M. Hoarau Mail from M. Hoarau · Thu, Dec 10, 8:00 AM Urgent Open the source Hand to the team Set aside');
    assert.equal(await text('quote'), 'Quote requested Hôtel du Parc Mail from Accueil · Thu, Dec 10, 7:00 AM Demande de devis climatisation Open the source Hand to the team Set aside');
    // Nothing was done by reading.
    assert.deepEqual(await page.evaluate(() => [window.fixture.calls, window.fixture.tasks]), [[], []]);

    if (shots) {
      mkdirSync(shots, { recursive: true });
      for (const theme of ['dark', 'light']) for (const width of [1440, 720]) {
        await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
        await page.setViewportSize({ width, height: 1000 });
        await page.mouse.move(0, 0);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${theme} ${width}: no horizontal scroll`);
        await page.locator('.found').screenshot({ path: `${shots}/work-found-${theme}-${width}.png` });
      }
      await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
      await page.setViewportSize({ width: 1440, height: 1000 });
    }

    // The source opens where it lives: the team's intake.
    await page.locator('[data-found="quote"]').getByRole('button', { name: 'Open the source' }).click();
    assert.deepEqual(await page.evaluate(() => window.fixture.opened), [{ intake: 'src-quote' }]);
    // Handed over on the owner's click: one task, in the owner's language, to the role that does it, saying where it was found.
    await page.locator('[data-found="breakdown"]').getByRole('button', { name: 'Hand to the team' }).click();
    await page.getByRole('status').getByText(/^Handed to /).waitFor();
    assert.deepEqual(await page.evaluate(() => window.fixture.tasks), [{
      title: 'Handle the breakdown reported by M. Hoarau',
      description: 'Found in the mail from M. Hoarau received Thu, Dec 10, 8:00 AM: “Urgent”. The message is in the team’s intake.',
      assigneeRole: 'MaintenancePlanner', priority: 'high', createdBy: 'user', labels: ['work-found'],
    }]);
    assert.equal(await rows.count(), 4, 'handed work is not proposed again');
    // Set aside: no task.
    await page.locator('[data-found="invoice"]').getByRole('button', { name: 'Set aside' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.found__item').length === 3);
    assert.deepEqual(await page.evaluate(() => window.fixture.calls), [
      ['upkeep', { id: 'mail:src-leak:breakdown', status: 'handed', taskId: 'task-1' }],
      ['upkeep', { id: 'mail:src-inv:invoice', status: 'dismissed' }],
    ]);
    assert.equal(await page.evaluate(() => window.fixture.tasks.length), 1);
    // A refusal is said, and the proposal stays.
    await page.evaluate(() => { window.fixture.fail = 'This work is no longer in the team’s mail or calendar.'; });
    await page.locator('[data-found="quote"]').getByRole('button', { name: 'Set aside' }).click();
    await page.getByRole('alert').waitFor();
    assert.equal(await rows.count(), 3);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test('with nothing found, the brief shows nothing', { skip: !url, timeout: 60000 }, async () => {
  const browser = await launch();
  try {
    const page = await (await context(browser)).newPage();
    await mount(page, { found: [] });
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.found').count(), 0);
  } finally { await browser.close(); }
});

test('the work found reads in every language, and the task it becomes is in the owner\'s language', { skip: !url, timeout: 120000 }, async () => {
  const browser = await launch();
  try {
    for (const locale of ['fr', 'es', 'ja', 'ko', 'ru', 'zh']) {
      const page = await (await context(browser)).newPage(), errors = [];
      page.on('pageerror', (e) => errors.push(e.message)); page.setDefaultTimeout(10000);
      await mount(page, { locale });
      await page.locator('.found__item').first().waitFor();
      const text = clean(await page.locator('.found').innerText());
      assert.doesNotMatch(text, /\b(?:Work found|Quote requested|Breakdown reported|Invoice received|Visit planned|Appointment|Mail from|Calendar|Open the source|Hand to the team|Set aside|Dec|Mon|Thu|Sat|AM|PM)\b/, `${locale}: ${text}`);
      await page.locator('[data-found="breakdown"] .found__hand').click();
      await page.getByRole('status').waitFor();
      const [task] = await page.evaluate(() => window.fixture.tasks);
      assert.doesNotMatch(task.title.replace('M. Hoarau', ''), /\b(?:Handle|breakdown|reported)\b/, `${locale}: ${task.title}`);
      assert.doesNotMatch(task.description.replace(DATA, ''), /\b(?:Found in|received|intake|Dec|Thu)\b/, `${locale}: ${task.description}`);
      assert.deepEqual(errors, []);
      await page.close();
    }
  } finally { await browser.close(); }
});
