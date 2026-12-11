// Review 34, item 9. A brief the maintenance view could not word threw while it was drawn: the view stayed on
// "Lecture de vos dossiers…" with no reason given, and so did one whose reading failed. The owner is now told the
// brief could not be read, and reading it again shows it.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { servedDepsVersion } from "./helpers/served-deps.mjs";
import { keepLocal } from "./helpers/local-host.mjs";
import { guardLocalServers } from './helpers/local-servers.mjs';
const url = process.env.BONZAI_UI_URL, shots = process.env.BONZAI_SHOTS_DIR;

test("a maintenance brief that cannot be read says so, and is read again", { skip: !url, timeout: 90000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await keepLocal(page);
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent('<html><head><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas);color:var(--bz-text)}</style></head><body><div id="app"></div></body></html>');
    await page.evaluate(async (servedDeps) => {
      const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${servedDeps}`);
      const { default: Brief } = await import("/src/components/company/CompanyMaintenanceBrief.vue");
      const { i18n, createI18nPlugin } = await import("/src/i18n/index.js");
      i18n.setLocale("fr");
      const now = Date.now(), sections = { arrived: [], done: [], decide: [], unplaced: [], watch: [] };
      // What the next reading gives: a brief with no sections to show, a refused reading, then a brief.
      window.__next = "malformed";
      const api = new Proxy({
        brief: async () => {
          if (window.__next === "refused") throw new Error("Team not found.");
          return { generatedAt: now, since: now - 86400000, seenAt: null, empty: window.__next === "empty", sections: window.__next === "malformed" ? null : sections };
        },
        onChanged: () => () => {},
      }, { get: (target, key) => target[key] ?? (async () => ({})) });
      window.electronAPI = { db: { gmao: api } };
      window.__app = createApp({ render: () => h(Brief, { companyId: "maintenance", roles: ["CEO", "Technician"], createTask: async () => {} }) });
      window.__app.use(createI18nPlugin());
      window.__app.mount("#app");
    }, await servedDepsVersion(url));
    const heading = page.locator(".brief-head h3"), again = page.getByRole("button", { name: "Actualiser", exact: true });
    // The malformed brief: said once, in the heading, with the way to read again left usable.
    await heading.filter({ hasText: "Le point du jour n’a pas pu être lu." }).waitFor();
    assert.equal(await page.getByText("Lecture de vos dossiers…").count(), 0, "the view does not read on for good");
    assert.equal(await page.getByText("Le point du jour n’a pas pu être lu.").count(), 1);
    assert.equal(await again.isEnabled(), true);
    if (shots) {
      mkdirSync(shots, { recursive: true });
      for (const theme of ["dark", "light"]) for (const width of [1440, 720]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
        await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
        await page.screenshot({ path: `${shots}/maintenance-brief-unread-${theme}-${width}.png` });
      }
    }
    // A reading the application refuses: the heading says the brief was not read, the line under it says why.
    await page.evaluate(() => { window.__next = "refused"; });
    await again.click();
    await page.locator(".brief-error").waitFor();
    assert.equal(await heading.textContent(), "Le point du jour n’a pas pu être lu.");
    assert.notEqual((await page.locator(".brief-error").textContent()).trim(), "");
    // Read again, the brief shows and the failure is gone.
    await page.evaluate(() => { window.__next = "empty"; });
    await again.click();
    await heading.filter({ hasText: "Rien à signaler." }).waitFor();
    assert.equal(await page.locator(".brief-error").count(), 0);
    assert.deepEqual(errors, [], "nothing is thrown while the view is drawn");
  } finally { await browser.close(); }
});

// Review 37, item 4. One line the view could not word cost the owner the whole brief: a proposed week without its days
// left "Lecture de vos dossiers…" on screen for good, and a disputed fact without its values, or a slot written
// "demain", threw while its line was drawn, so the heading counted a decision nobody could open. Each line is now read
// and drawn on its own: the one that cannot be shown says so, every other line shows, and a date a record does not
// hold is said unknown.
const HTML = '<html><head><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><style>body{margin:0;padding:24px;background:var(--bz-canvas);color:var(--bz-text)}</style></head><body><div id="app"></div></body></html>';
const UNREAD = "Cette ligne n’a pas pu être lue.", WRITTEN = "Une ligne du point du jour n’a pas pu être lue.";
const NOW = Date.UTC(2026, 11, 11, 12, 0);
// A line the view words and opens: the witness that the rest of the brief still shows.
const witness = { code: "ready_to_invoice", count: 1, params: {}, refs: [{ type: "work_order", id: "wo-1", label: "OI_000100001 · Chaudière" }] };
const big = Array.from({ length: 3000 }, (_, i) => ({ type: "work_order", id: `wo-${i}`, label: `OI ${i}` }));
// The shapes the reviewer fed the brief (review37/probe/brief.mjs), each with what the owner now reads.
const SHAPES = {
  lineNull: { section: "watch", line: null, unread: true },
  refNull: { section: "watch", line: { code: "drift", count: 1, refs: [null] }, unread: true },
  // "drift" is the kind of a record, not a line this view has words for: such a line says so, and never shows its code.
  refMissingType: { section: "watch", line: { code: "drift", count: 1, refs: [{ id: "x", label: "Sans type" }] }, unread: true },
  // The same record on the line that carries drifts: a record with no type still shows by its label.
  refMissingTypeOnItsLine: { section: "watch", line: { code: "deadline_drift", count: 1, refs: [{ id: "x", label: "Sans type" }] }, items: 1, says: ["Sans type"] },
  unknownCode: { section: "decide", line: { code: "zz_unknown_kind", count: 2, refs: [{ type: "zz_unknown", id: "y", label: "Inconnu" }] }, unread: true },
  factsNoValues: { section: "decide", line: { code: "facts_disputed", count: 1, refs: [{ id: "f1", subject: "Dupont", fact: "email" }] }, unread: true },
  factsValuesNull: { section: "decide", line: { code: "facts_disputed", count: 1, refs: [{ id: "f2", subject: "Dupont", fact: "email", values: [null] }] }, unread: true },
  factUnknownKind: { section: "decide", line: { code: "facts_disputed", count: 1, refs: [{ id: "f3", kind: "zz", subject: "Dupont", fact: "zz", values: [{ value: "a" }, { value: "b" }] }] }, choices: 2, says: ["Dupont"] },
  weekMalformed: { section: "decide", line: { code: "week_proposed", count: 1, week: { days: null }, refs: [] }, unread: true },
  actionBadZone: { section: "decide", line: { code: "actions_proposed", count: 1, params: { kind: "slot" }, refs: [{ type: "action", id: "a1", kind: "slot", workOrderId: "wo", label: "Créneau", scheduledAt: "demain", deadline: null, timeZone: "Mars/Olympus" }] }, items: 1,
    says: ["Proposé : date inconnue", "Échéance : date inconnue"] },
  actionNoDeadline: { section: "decide", line: { code: "actions_proposed", count: 1, params: { kind: "visit" }, refs: [{ type: "action", id: "a2", kind: "visit", workOrderId: "wo", label: "Visite", scheduledAt: NOW + 864e5, timeZone: "America/Martinique" }] }, items: 1,
    says: ["Proposé : samedi 12 décembre", "Échéance : date inconnue"] },
  announceNoSlot: { section: "decide", line: { code: "actions_proposed", count: 1, params: { kind: "announce" }, refs: [{ type: "action", id: "a3", kind: "announce", workOrderId: "wo", label: "Annonce", draft: "Bonjour", timeZone: "America/Martinique" }] }, items: 1,
    says: ["Visite prévue le date inconnue. À annoncer avant le date inconnue.", "À relire : ce texte n’a pas été vérifié contre le dossier."] },
  driftNoDeadline: { section: "watch", line: { code: "drift", count: 1, refs: [{ type: "drift", id: "d", workOrderId: "d", label: "Dérive", deadline: null, planned: null, slot: null }] }, unread: true },
  driftNoDeadlineOnItsLine: { section: "watch", line: { code: "deadline_drift", count: 1, refs: [{ type: "drift", id: "d", workOrderId: "d", label: "Dérive", deadline: null, planned: null, slot: null }] }, items: 1,
    says: ["Délai contractuel : date inconnue · aucune visite prévue"] },
  hugeList: { section: "watch", line: { code: "orders_open", count: 3000, refs: big }, unread: true },
  hugeListOnALine: { section: "watch", line: { code: "planned_today", count: 3000, refs: big }, items: 3000, says: ["OI 2999"] },
};
// `sections` is what a reading gives: a value, or a function run in the page at each reading (sent as its source).
async function mount(page, deps, sections, { locale = "fr" } = {}) {
  await page.evaluate(async ([deps, source, now, locale]) => {
    window.__app?.unmount();
    const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${deps}`);
    const { default: Brief } = await import("/src/components/company/CompanyMaintenanceBrief.vue");
    const { i18n, createI18nPlugin } = await import("/src/i18n/index.js");
    i18n.setLocale(locale);
    window.__sections = (0, eval)(`(${source})`);
    window.__thrown = [];
    const api = new Proxy({
      brief: async () => ({ generatedAt: now, since: now - 864e5, seenAt: null, empty: false, sections: { arrived: [], done: [], decide: [], unplaced: [], watch: [], ...window.__sections() } }),
      onChanged: () => () => {},
    }, { get: (target, key) => target[key] ?? (async () => ({})) });
    window.electronAPI = { db: { gmao: api, team: api, companyRegister: api } };
    window.__app = createApp({ render: () => h(Brief, { companyId: "maintenance", roles: ["CEO", "Technician"], createTask: async () => {} }) });
    // What a drawing throws and no guard answers reaches here: the test fails on it.
    window.__app.config.errorHandler = (e) => window.__thrown.push(String(e?.message || e));
    window.__app.config.warnHandler = (m) => { if (/Unhandled error/.test(m)) window.__thrown.push(m); };
    window.__app.use(createI18nPlugin());
    window.__app.mount("#app");
  }, [deps, typeof sections === "function" ? String(sections) : `() => (${JSON.stringify(sections)})`, NOW, locale]);
}
async function pictures(page, name) {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  for (const theme of ["dark", "light"]) for (const width of [1440, 720]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await page.evaluate(() => Promise.all([document.fonts.ready, ...document.getAnimations().map((a) => a.finished)]));
    await page.screenshot({ path: `${shots}/${name}-${theme}-${width}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

test("each shape the reviewer fed the brief: the line that cannot be read says so, and the rest shows", { skip: !url, timeout: 240000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(15000);
    await keepLocal(page);
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent(HTML);
    const deps = await servedDepsVersion(url);
    for (const [name, shape] of Object.entries(SHAPES)) {
      // The shape stands beside a line that reads: in its own section when it can, so each is found by its place.
      const other = shape.section === "watch" ? "decide" : "watch";
      await mount(page, deps, { [shape.section]: [shape.line], [other]: [witness] });
      const heading = page.locator(".brief-head h3");
      await page.locator(".brief-line").first().waitFor();
      assert.doesNotMatch(await heading.textContent(), /Lecture de vos dossiers|n’a pas pu être lu/, `${name}: the brief is read`);
      const mine = page.locator(`.brief-section--${shape.section} .brief-line`), theirs = page.locator(`.brief-section--${other} .brief-line`);
      assert.equal(await mine.count(), 1, name);
      if (shape.unread) {
        assert.equal((await mine.locator(".brief-line__unread").textContent()).trim().replace(/^error/, ""), UNREAD, `${name}: the line says it could not be read`);
        assert.equal(await mine.locator("button").count(), 0, `${name}: a line nobody can read offers nothing to open`);
        if (shape.line?.code) assert.ok(!(await page.locator("#app").innerText()).includes(shape.line.code), `${name}: its code is never shown in place of words`);
        assert.equal(await page.getByText(UNREAD).count(), 1, name);
        // The written brief says it once, with no count in front, and a decision nobody can read is still one that waits.
        const written = (await page.locator(".brief-written p").first().textContent()).trim();
        assert.ok(written.includes(WRITTEN) && !/\d\s+Une ligne/.test(written), `${name}: ${written}`);
        if (shape.section === "decide") assert.ok(written.startsWith("Votre décision est attendue."), `${name}: ${written}`);
      } else {
        assert.equal(await page.getByText(UNREAD).count(), 0, `${name}: the line shows`);
        await mine.locator(".brief-line__head").click();
        await mine.locator(".brief-line__body").waitFor();
        const body = (await mine.locator(".brief-line__body").innerText()).replace(/\s+/g, " ");
        for (const said of shape.says || []) assert.ok(body.includes(said), `${name}: "${said}" in "${body.slice(0, 400)}"`);
        if (shape.items != null) assert.equal(await mine.locator(".brief-item").count(), shape.items, name);
        if (shape.choices != null) assert.equal(await mine.locator(".register-choice").count(), shape.choices, name);
        // Nothing a record does not hold is made up: no 1 January 1970, no figure left as its placeholder, no thrown error on screen.
        assert.doesNotMatch(body, /janv\S* 1970|déc\S* 1969|\{[a-z]+\}|Invalid|undefined|NaN/i, `${name}: ${body.slice(0, 400)}`);
        assert.equal(await page.getByText(UNREAD).count(), 0, `${name}: opened, the line still shows`);
      }
      // The witness line opens as on any day.
      await theirs.locator(".brief-line__head").click();
      assert.equal(await theirs.locator(".brief-item").count(), 1, `${name}: the other line still opens`);
      assert.deepEqual(await page.evaluate(() => window.__thrown), [], `${name}: nothing is thrown past the line`);
      assert.deepEqual(errors, [], name);
      if (["weekMalformed", "actionBadZone", "driftNoDeadlineOnItsLine"].includes(name)) {
        // One line is open at a time: the shape's own is opened again for its picture.
        if (!shape.unread) { await mine.locator(".brief-line__head").click(); await mine.locator(".brief-line__body").waitFor(); }
        await pictures(page, `maintenance-brief-line-${name}`);
      }
    }
    // Two thousand lines of codes this view has no words for: every one keeps its place and says so, none shows a code.
    await mount(page, deps, () => ({ watch: Array.from({ length: 2000 }, (_, i) => ({ code: "c" + i, count: 1, refs: [] })) }));
    await page.locator(".brief-line").first().waitFor();
    assert.equal(await page.locator(".brief-line .brief-line__unread").count(), 2000);
    assert.match(await page.locator(".brief-head h3").textContent(), /2000 points à surveiller/);
    assert.doesNotMatch(await page.locator("#app").innerText(), /c\d+|·\s*drift/);
    assert.deepEqual(await page.evaluate(() => window.__thrown), []);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

test("a line whose drawing throws says so in its place, is drawn afresh at the next reading, and is said in every language", { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(15000);
    await keepLocal(page);
    await page.goto(`${url}/src/assets/tokens.css`);
    await page.setContent(HTML);
    const deps = await servedDepsVersion(url);
    // A record nobody predicted: reading its label throws, as any shape no check foresaw would. It passes the reading,
    // and fails only when its line is opened and drawn.
    const sections = () => {
      const broken = { type: "work_order", id: "wo-7" };
      if (!window.__mended) Object.defineProperty(broken, "label", { enumerable: true, get() { throw new Error("label unreadable"); } });
      else broken.label = "OI_000100007 · Groupe froid";
      return {
        decide: [{ code: "purchases_to_decide", count: 1, params: {}, refs: [broken] }],
        watch: [{ code: "ready_to_invoice", count: 1, params: {}, refs: [{ type: "work_order", id: "wo-1", label: "OI_000100001 · Chaudière" }] }, { code: "week_proposed", count: 1, week: { days: null }, refs: [] }],
      };
    };
    await mount(page, deps, sections);
    const decide = page.locator(".brief-section--decide .brief-line"), watch = page.locator(".brief-section--watch .brief-line");
    await decide.locator(".brief-line__head").waitFor();
    assert.match(await page.locator(".brief-head h3").textContent(), /1 décision vous attend/);
    assert.equal(await page.getByText(UNREAD).count(), 1, "the week that cannot be read is said, and only it");
    // Opened, the line cannot be drawn: it says so, and the brief stays.
    await decide.locator(".brief-line__head").click();
    await decide.locator(".brief-line__unread").waitFor();
    assert.equal((await decide.locator(".brief-line__unread").textContent()).trim().replace(/^error/, ""), UNREAD);
    assert.match(await page.locator(".brief-head h3").textContent(), /1 décision vous attend/, "the heading still counts the decision");
    assert.equal(await watch.count(), 2);
    await watch.first().locator(".brief-line__head").click();
    assert.equal(await watch.first().locator(".brief-item").count(), 1, "the other lines still open");
    assert.deepEqual(await page.evaluate(() => window.__thrown), [], "the guard answers what the drawing threw");
    await pictures(page, "maintenance-brief-line-unread");
    // The next reading draws the line afresh: once its record reads, it shows.
    await page.evaluate(() => { window.__mended = true; });
    await page.getByRole("button", { name: "Actualiser", exact: true }).click();
    await decide.locator(".brief-line__head").waitFor();
    await decide.locator(".brief-line__head").click();
    await decide.getByText("OI_000100007 · Groupe froid").waitFor();
    assert.equal(await page.getByText(UNREAD).count(), 1, "only the week is still unread");
    // Said in the owner's language, and an unknown date too.
    const SAID = { en: ["This line could not be read.", "date unknown"], es: ["No se pudo leer esta línea.", "fecha desconocida"], zh: ["无法读取此行。", "日期未知"], ko: ["이 줄을 읽지 못했습니다.", "날짜 알 수 없음"], ja: ["この行を読み込めませんでした。", "日付不明"], ru: ["Не удалось прочитать эту строку.", "дата неизвестна"], fr: [UNREAD, "date inconnue"] };
    for (const [locale, [unread, unknown]] of Object.entries(SAID)) {
      await mount(page, deps, { decide: [SHAPES.weekMalformed.line], watch: [SHAPES.driftNoDeadlineOnItsLine.line] }, { locale });
      await page.locator(".brief-line__unread").waitFor();
      assert.equal((await page.locator(".brief-line__unread").textContent()).trim().replace(/^error/, ""), unread, locale);
      await page.locator(".brief-section--watch .brief-line__head").click();
      const body = await page.locator(".brief-section--watch .brief-line__body").innerText();
      assert.ok(body.includes(unknown), `${locale}: "${unknown}" in "${body.slice(0, 200)}"`);
      assert.doesNotMatch(body, /\{[a-z]+\}|1970/, locale);
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
