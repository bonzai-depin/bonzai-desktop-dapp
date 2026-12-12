// A technician's report is checked against its work order when the device receives it (shared/fieldReport.js,
// fieldReportCheck). The owner's brief then says two different things, and must not mix them: a complete report was
// filed with nobody reading it, and is only reported among what was done; a report that lacks something its contract
// asks for is an exception, named with what it lacks, and waits for the owner. A report nobody checked (kept before
// the check existed) waits to be read, as it always did.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { servedDepsVersion } from "./helpers/served-deps.mjs";
import { keepLocal } from "./helpers/local-host.mjs";
import { guardLocalServers } from "./helpers/local-servers.mjs";
import { waitForFonts } from "./helpers/fonts-loaded.mjs";
const url = process.env.BONZAI_UI_URL, shots = process.env.BONZAI_SHOTS_DIR;

const HTML = '<html data-theme="dark"><head><link rel="stylesheet" href="/src/assets/fonts/fonts.css"><link rel="stylesheet" href="/src/assets/tokens.css"><link rel="stylesheet" href="/src/assets/themes.css"><link rel="stylesheet" href="/src/assets/buttons.css"><style>body{margin:0;padding:var(--bz-space-6);background:var(--bz-canvas);color:var(--bz-text)}</style></head><body><div id="app"></div></body></html>';
const NOW = Date.UTC(2026, 11, 11, 12, 0);
const report = (id, extra) => ({ type: "field_report", id, sourceId: `source-${id}`, workOrderId: `wo-${id}`, site: "Siège · Fort-de-France", technician: "A. Martin", day: "2026-12-10", photos: 0, signed: true, missing: [], ...extra });
// The brief as main builds it (gmaoBrief.js): two reports lacking something, one never checked, one filed by code.
const SECTIONS = {
  decide: [
    { code: "field_reports_incomplete", count: 2, params: {}, refs: [
      report("a1", { label: "OI_000100012 · Visite annuelle du groupe froid", missing: ["photo"] }),
      report("a2", { label: "OI_000100015 · Fuite sur la ligne liquide", photos: 2, signed: false, missing: ["acceptance", "photo", "zz_unknown"] }),
    ] },
    { code: "field_reports_to_read", count: 1, params: {}, refs: [report("a3", { label: "OI_000100009 · Contrôle des pressions", photos: 1 })] },
  ],
  done: [
    { code: "field_reports_filed", count: 1, params: {}, refs: [{ ...report("a4", { label: "OI_000100021 · Remplacement du filtre déshydrateur", photos: 1 }), type: "report_filed" }] },
  ],
};
async function mount(page, deps, locale, sections = SECTIONS) {
  await page.evaluate(async ([deps, sections, now, locale]) => {
    window.__app?.unmount();
    const { createApp, h } = await import(`/node_modules/.vite/deps/vue.js?v=${deps}`);
    const { default: Brief } = await import("/src/components/company/CompanyMaintenanceBrief.vue");
    const { i18n, createI18nPlugin } = await import("/src/i18n/index.js");
    i18n.setLocale(locale);
    window.__thrown = []; window.__opened = [];
    const api = new Proxy({
      brief: async () => ({ generatedAt: now, since: now - 864e5, seenAt: null, empty: false, sections: { arrived: [], done: [], decide: [], unplaced: [], watch: [], ...sections } }),
      onChanged: () => () => {},
    }, { get: (target, key) => target[key] ?? (async () => ({})) });
    window.electronAPI = { db: { gmao: api, team: api, companyRegister: api } };
    window.__app = createApp({ render: () => h(Brief, { companyId: "maintenance", roles: ["CEO", "Technician"], createTask: async () => {},
      onOpenReport: (id) => window.__opened.push(["report", id]), onOpenOrder: (id) => window.__opened.push(["order", id]) }) });
    window.__app.config.errorHandler = (e) => window.__thrown.push(String(e?.message || e));
    window.__app.use(createI18nPlugin());
    window.__app.mount("#app");
  }, [deps, sections, NOW, locale]);
  await page.locator(".brief-line").first().waitFor();
}
const line = (page, section, at) => page.locator(`.brief-section--${section} .brief-line`).nth(at);
const said = async (l) => (await l.locator(".brief-line__head").innerText()).replace(/\s*expand_more\s*$/, "").replace(/\s+/g, " ").trim();
async function open(l) {
  if ((await l.locator(".brief-line__head").getAttribute("aria-expanded")) !== "true") await l.locator(".brief-line__head").click();
  await l.locator(".brief-line__body").waitFor();
  return l.locator(".brief-item");
}
const item = async (li) => ({
  label: (await li.locator(".brief-ref strong").innerText()).trim(),
  note: (await li.locator("[data-part=report-note]").innerText()).trim(),
  lacks: (await li.locator("[data-part=report-lacks]").count()) ? (await li.locator("[data-part=report-lacks]").innerText()).trim() : null,
  action: (await li.locator(".brief-action").count()) ? (await li.locator(".brief-action small").first().innerText()).trim() : null,
  buttons: (await li.locator(".brief-action button").allInnerTexts()).map((x) => x.trim()),
});
async function page_(browser, width = 1280) {
  const page = await browser.newPage({ viewport: { width, height: 1000 } }), errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(15000);
  await keepLocal(page);
  await page.goto(`${url}/src/assets/tokens.css`);
  await page.setContent(HTML);
  return { page, errors, deps: await servedDepsVersion(url) };
}

test("the brief reports a complete field report as filed, and raises an incomplete one with what it lacks", { skip: !url, timeout: 120000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const { page, errors, deps } = await page_(browser);
    await mount(page, deps, "fr");
    // ── What waits for the owner: the two exceptions first, then the report nobody checked. Three decisions.
    const lacking = line(page, "decide", 0), unread = line(page, "decide", 1), filed = line(page, "done", 0);
    assert.equal(await said(lacking), "2 comptes rendus de terrain incomplets au regard de leur contrat");
    assert.equal(await said(unread), "1 compte rendu de terrain à lire");
    assert.equal(await said(filed), "1 compte rendu de terrain complet, classé sans votre lecture");
    assert.equal(await page.locator(".brief-section--decide .brief-line").count(), 2);
    assert.equal(await page.getByText("Cette ligne n’a pas pu être lue.").count(), 0);

    // ── An exception says what it lacks, in the owner's words, and is not filed until the owner reads it.
    let items = await open(lacking);
    assert.equal(await items.count(), 2);
    assert.deepEqual(await item(items.nth(0)), {
      label: "OI_000100012 · Visite annuelle du groupe froid", note: "Envoyé par A. Martin pour le 10 décembre · Siège · Fort-de-France · signé sur place",
      lacks: "Il manque : la photo demandée par son plan de maintenance",
      action: "Il n’est pas classé : lisez-le, puis classez-le tel quel ou demandez au technicien ce qui manque.", buttons: ["Lire ce compte rendu"] });
    // Several gaps are said in the order main gives them; a gap this screen has no words for is left out, never shown as a code.
    assert.deepEqual(await item(items.nth(1)), {
      label: "OI_000100015 · Fuite sur la ligne liquide", note: "Envoyé par A. Martin pour le 10 décembre · Siège · Fort-de-France · 2 photos",
      lacks: "Il manque : la signature du site, la photo demandée par son plan de maintenance",
      action: "Il n’est pas classé : lisez-le, puis classez-le tel quel ou demandez au technicien ce qui manque.", buttons: ["Lire ce compte rendu"] });
    assert.ok(!(await page.locator("#app").innerText()).includes("zz_unknown"));
    assert.equal(await items.nth(0).locator("[data-part=report-lacks]").getAttribute("data-tone"), "warning");
    await items.nth(0).getByRole("button", { name: "Lire ce compte rendu" }).click();

    // ── A report nobody checked reads as it always did: nothing is said to be missing.
    items = await open(unread);
    assert.deepEqual(await item(items.nth(0)), {
      label: "OI_000100009 · Contrôle des pressions", note: "Envoyé par A. Martin pour le 10 décembre · Siège · Fort-de-France · 1 photo · signé sur place", lacks: null,
      action: "Rien n’est classé avant votre lecture : la visite, les pièces et les photos rejoignent le dossier quand vous le confirmez.", buttons: ["Lire ce compte rendu"] });

    // ── A complete report asks nothing: it is among what was done, with no decision under it, and opens its work order.
    items = await open(filed);
    assert.deepEqual(await item(items.nth(0)), {
      label: "OI_000100021 · Remplacement du filtre déshydrateur", note: "Envoyé par A. Martin pour le 10 décembre · Siège · Fort-de-France · 1 photo · signé sur place", lacks: null, action: null, buttons: [] });
    await items.nth(0).locator(".brief-ref").click();
    assert.deepEqual(await page.evaluate(() => window.__opened), [["report", "source-a1"], ["order", "wo-a4"]]);
    assert.deepEqual([errors, await page.evaluate(() => window.__thrown)], [[], []]);
  } finally { await browser.close(); }
});

const SAID = {
  en: ["2 field reports lack something their contract asks for", "1 complete field report filed without your reading", "Missing: the photo its maintenance plan asks for", "Missing: the site’s signature, the photo its maintenance plan asks for", "It is not filed: read it, then file it as it is or ask the technician for what is missing."],
  es: ["2 informes de campo incompletos respecto a su contrato", "1 informe de campo completo, archivado sin su lectura", "Falta: la foto que pide su plan de mantenimiento", "Falta: la firma del sitio, la foto que pide su plan de mantenimiento", "No se ha archivado: léalo y archívelo tal cual, o pida al técnico lo que falta."],
  zh: ["2 份现场报告缺少合同要求的内容", "1 份完整的现场报告已归档，无需您阅读", "缺少：维护计划要求的照片", "缺少：现场代表的签字, 维护计划要求的照片", "尚未归档：请阅读后按原样归档，或请技术员补齐缺少的内容。"],
  ko: ["계약이 요구하는 내용이 빠진 현장 보고서 2건", "완전한 현장 보고서 1건을 읽지 않으셔도 되도록 분류했습니다", "누락: 유지보수 계획이 요구하는 사진", "누락: 현장 담당자의 서명, 유지보수 계획이 요구하는 사진", "분류되지 않았습니다. 읽은 뒤 그대로 분류하거나 기술자에게 빠진 내용을 요청하세요."],
  ja: ["契約で求められる内容が不足している現場報告 2 件", "完全な現場報告 1 件を、お読みいただかずに整理しました", "不足：保守計画で求められる写真", "不足：現場担当者の署名, 保守計画で求められる写真", "まだ整理されていません。お読みのうえ、そのまま整理するか、不足分を技術者に依頼してください。"],
  ru: ["Отчётов с объекта, неполных по договору: 2", "Полных отчётов с объекта, подшитых без вашего чтения: 1", "Не хватает: фото, которого требует план обслуживания", "Не хватает: подпись представителя объекта, фото, которого требует план обслуживания", "Он не подшит: прочтите его и подшейте как есть либо запросите у техника недостающее."],
};
test("the two lines and what a report lacks are said in every language of the app", { skip: !url, timeout: 180000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const { page, errors, deps } = await page_(browser);
    for (const [locale, [incomplete, done, photo, both, note]] of Object.entries(SAID)) {
      await mount(page, deps, locale);
      const lacking = line(page, "decide", 0), filed = line(page, "done", 0);
      assert.equal(await said(lacking), incomplete, locale);
      assert.equal(await said(filed), done, locale);
      const items = await open(lacking), first = await item(items.nth(0)), second = await item(items.nth(1));
      assert.deepEqual([first.lacks, second.lacks, first.action], [photo, both, note], locale);
      assert.doesNotMatch(await page.locator("#app").innerText(), /\{count\}|\{list\}|companyScreen\./, locale);
    }
    assert.deepEqual([errors, await page.evaluate(() => window.__thrown)], [[], []]);
  } finally { await browser.close(); }
});

// What the receiving device refused is on a phone and nowhere else, and a report whose times cannot be was typed
// wrong: the owner is told each, with the reason, in words they can act on.
const REFUSED = {
  arrived: [{ code: "field_entries_refused", count: 5, params: {}, refs: [
    { type: "field_refusal", id: "r1", workOrderId: "wo-r1", label: "OI_000100030 · Fuite local technique", technician: "A. Martin", reason: "reassigned", assignee: "B. Durand", at: NOW },
    { type: "field_refusal", id: "r2", workOrderId: "wo-r2", label: "OI_000100031 · Entretien de la pompe à chaleur", technician: "A. Martin", reason: "closed", assignee: "A. Martin", at: NOW },
    { type: "field_refusal", id: "r3", workOrderId: null, label: "A. Martin", technician: "A. Martin", reason: "unknown_order", assignee: "", at: NOW },
    { type: "field_refusal", id: "r4", workOrderId: "wo-r4", label: "OI_000100033 · Bruit de ventilation", technician: "C. Leroy", reason: "zz_new", assignee: "", at: NOW },
    { type: "field_refusal", id: "r5", workOrderId: "wo-r5", label: "OI_000100034 · Contrôle des pressions", technician: "C. Leroy", reason: "reassigned", assignee: "", at: NOW },
  ] }],
  decide: [{ code: "field_reports_times", count: 2, params: {}, refs: [
    report("t1", { label: "OI_000100040 · Dépannage de la pompe à chaleur", day: "2026-12-12", end: "11:30", openedOn: "2026-12-01", missing: ["visit_ahead"] }),
    report("t2", { label: "OI_000100041 · Entretien de la centrale", day: "2026-11-28", end: "23:30", openedOn: "2026-12-01", missing: ["visit_early"] }),
  ] }],
};
const refusal = async (li) => ({
  label: (await li.locator(".brief-ref strong").innerText()).trim(), why: (await li.locator("[data-part=refusal-note]").innerText()).trim(),
  next: (await li.locator("[data-part=refusal-action] small").innerText()).trim(), buttons: (await li.locator("[data-part=refusal-action] button").allInnerTexts()).map((x) => x.trim()),
});
const TOLD = {
  fr: { refused: "5 envois de terrain refusés", times: "2 comptes rendus de terrain dont les heures sont à vérifier", open: "Ouvrir le dossier", read: "Lire ce compte rendu",
    kept: (n) => `Le compte rendu est resté sur le téléphone de ${n} : il n’est pas au dossier.`, again: "Attribuez-lui de nouveau l’intervention : il le renvoie d’un geste depuis sa page.",
    why: ["Refusé : cette intervention est attribuée à B. Durand, pas à A. Martin.", "Refusé : A. Martin a envoyé un compte rendu pour une intervention terminée ou annulée.", "Refusé : l’envoi de A. Martin nomme une intervention que cette équipe ne tient pas.",
      "Refusé : le compte rendu de C. Leroy n’a pas pu être lu (jour, heures ou travaux absents ou dans le désordre).", "Refusé : cette intervention n’est plus attribuée à C. Leroy."],
    hours: ["Heures à vérifier : la visite se termine le 12 décembre 2026 à 11:30, après la réception de son compte rendu.", "Heures à vérifier : la visite est datée du 28 novembre 2026, avant l’ouverture de son intervention le 1 décembre 2026."],
    note: "Il n’est pas classé : lisez-le, puis classez-le tel quel ou demandez au technicien les bonnes heures." },
  en: { refused: "5 entries from the field were refused", times: "2 field reports whose hours are to check", open: "Open work order", read: "Read this report",
    kept: (n) => `The report is still on ${n}'s phone and is not in the dossier.`, again: "Assign the work order back to them: they send it again from their page with one tap.",
    why: ["Refused: this work order is assigned to B. Durand, not to A. Martin.", "Refused: A. Martin sent a report for a work order that is completed or cancelled.", "Refused: A. Martin's entry names a work order this team does not hold.",
      "Refused: C. Leroy's report could not be read (its day, its hours or the work done are missing or out of order).", "Refused: this work order is no longer assigned to C. Leroy."],
    hours: ["Hours to check: the visit ends on December 12, 2026 at 11:30 AM, after its report was received.", "Hours to check: the visit is dated November 28, 2026, before its work order was opened on December 1, 2026."],
    note: "It is not filed: read it, then file it as it is or ask the technician for the right hours." },
};
for (const [locale, t] of Object.entries(TOLD)) test(`the brief says which entries were refused and why, and which reports have hours that cannot be (${locale})`, { skip: !url, timeout: 180000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const { page, errors, deps } = await page_(browser, 1440);
    await mount(page, deps, locale, REFUSED);
    const refused = line(page, "arrived", 0), timed = line(page, "decide", 0);
    assert.deepEqual([await said(refused), await said(timed)], [t.refused, t.times]);
    let items = await open(refused);
    // Each says why in the owner's words, where the report is now, and what gets it in: a work order that moved is
    // given back and sent again; the others have no such way, and none is offered.
    assert.deepEqual([await refusal(items.nth(0)), await refusal(items.nth(1)), await refusal(items.nth(2)), await refusal(items.nth(3)), await refusal(items.nth(4))], [
      { label: "OI_000100030 · Fuite local technique", why: t.why[0], next: `${t.kept("A. Martin")} ${t.again}`, buttons: [t.open] },
      { label: "OI_000100031 · Entretien de la pompe à chaleur", why: t.why[1], next: t.kept("A. Martin"), buttons: [t.open] },
      // No work order of this team: there is none to open, and nothing of another team's is named.
      { label: "A. Martin", why: t.why[2], next: t.kept("A. Martin"), buttons: [] },
      // A reason this screen has no words for is said as a report that could not be read, never as a code.
      { label: "OI_000100033 · Bruit de ventilation", why: t.why[3], next: t.kept("C. Leroy"), buttons: [t.open] },
      // Moved, and to nobody yet.
      { label: "OI_000100034 · Contrôle des pressions", why: t.why[4], next: `${t.kept("C. Leroy")} ${t.again}`, buttons: [t.open] },
    ]);
    assert.equal(await items.nth(0).locator("[data-part=refusal-note]").getAttribute("data-tone"), "warning");
    await items.nth(0).getByRole("button", { name: t.open }).click();
    await items.nth(2).locator(".brief-ref").click();
    items = await open(timed);
    assert.deepEqual([(await items.nth(0).locator("[data-part=report-times]").innerText()).trim(), (await items.nth(1).locator("[data-part=report-times]").innerText()).trim(),
      await items.nth(0).locator("[data-part=report-lacks]").count(), (await items.nth(0).locator(".brief-action small").first().innerText()).trim(), (await items.nth(0).locator(".brief-action button").allInnerTexts()).map((x) => x.trim())],
      [t.hours[0], t.hours[1], 0, t.note, [t.read]]);
    await items.nth(1).getByRole("button", { name: t.read }).click();
    assert.deepEqual(await page.evaluate(() => window.__opened), [["order", "wo-r1"], ["report", "source-t2"]]);
    assert.doesNotMatch(await page.locator("#app").innerText(), /\{\w+\}|companyScreen\.|zz_new|unknown_order|visit_/);
    for (const theme of ["dark", "light"]) for (const width of [1440, 720, 420]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.evaluate((x) => document.documentElement.setAttribute("data-theme", x), theme);
      for (const [section, name] of [["arrived", "refused"], ["decide", "hours"]]) {
        await open(line(page, section, 0));
        await waitForFonts(page);
        await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
        const wide = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth, ...[...document.querySelectorAll(".brief-item, .brief-ref small, .brief-action")].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.className)]);
        assert.deepEqual([wide[0] <= wide[1], wide.slice(2)], [true, []], `${locale} ${theme} ${width} ${name}: ${wide.join(" ")}`);
        if (shots && width !== 420) {
          mkdirSync(shots, { recursive: true });
          await page.waitForTimeout(400); // a theme's colours fade in
          await page.screenshot({ path: `${shots}/field-reports-${name}-${locale}-${theme}-${width}.png`, fullPage: true });
        }
      }
    }
    assert.deepEqual([errors, await page.evaluate(() => window.__thrown)], [[], []]);
  } finally { await browser.close(); }
});

test("the field-report lines keep to the page at every width, in both themes", { skip: !url, timeout: 180000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const { page, errors, deps } = await page_(browser, 1440);
    for (const locale of ["fr", "en"]) {
      await mount(page, deps, locale);
      for (const theme of ["dark", "light"]) for (const width of [1440, 720, 420]) {
        await page.setViewportSize({ width, height: 1000 });
        await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
        for (const [section, at, name] of [["decide", 0, "incomplete"], ["done", 0, "filed"]]) {
          await open(line(page, section, at));
          await waitForFonts(page);
          await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
          const wide = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth, ...[...document.querySelectorAll(".brief-item, .brief-ref small, .brief-action")].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.className)]);
          assert.deepEqual([wide[0] <= wide[1], wide.slice(2)], [true, []], `${locale} ${theme} ${width} ${name}: ${wide.join(" ")}`);
          if (shots && width !== 420) {
            mkdirSync(shots, { recursive: true });
            await page.waitForTimeout(400); // a theme's colours fade in
            await page.screenshot({ path: `${shots}/field-reports-${name}-${locale}-${theme}-${width}.png`, fullPage: true });
          }
        }
      }
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});

// Review 73-A. A report must not be lost because the office moved before the network did: one that arrives after
// its work order was closed, or given to someone else, is kept for the owner when its technician held the order
// during the visit. The owner must then read it knowing what the office did meanwhile, and that nothing was filed
// and nothing changed on the order: said on its own line, in every language of the app.
const LATE = {
  decide: [{ code: "field_reports_late", count: 3, params: {}, refs: [
    report("l1", { label: "OI_000100050 · Fuite groupe froid", late: { reason: "closed", to: "" } }),
    report("l2", { label: "OI_000100051 · Vanne bloquée", signed: false, missing: ["acceptance"], late: { reason: "reassigned", to: "B. Durand" } }),
    report("l3", { label: "OI_000100052 · Ventilateur en défaut", photos: 1, late: { reason: "reassigned", to: "" } }),
  ] }, { code: "field_reports_to_read", count: 1, params: {}, refs: [report("l4", { label: "OI_000100009 · Contrôle des pressions" })] }],
};
const LATE_SAID = {
  fr: ["3 comptes rendus de terrain arrivés après un changement sur leur intervention", "Arrivé après la clôture", "Arrivé après la réattribution à B. Durand", "Arrivé après le retrait de l’intervention à son technicien",
    "Rien n’est classé et rien n’a changé sur l’intervention : lisez-le, puis classez-le au dossier ou écartez-le.", "Lire ce compte rendu"],
  en: ["3 field reports arrived after their work order moved", "Arrived after the work order was closed", "Arrived after the work order was given to B. Durand", "Arrived after the work order was taken from its technician",
    "Nothing is filed and nothing changed on the work order: read it, then file it in the dossier or set it aside.", "Read this report"],
  es: ["3 informes de campo llegaron después de un cambio en su intervención", "Llegó después del cierre de la intervención", "Llegó después de la reasignación a B. Durand", "Llegó después de retirar la intervención a su técnico",
    "No se ha archivado nada ni ha cambiado nada en la intervención: léalo y archívelo en el expediente o descártelo.", null],
  zh: ["3 份现场报告在工单变更后才送达", "在工单关闭后送达", "在工单改派给 B. Durand 后送达", "在工单取消指派后送达", "尚未归档，工单也未作任何更改：请阅读后归入档案或搁置。", null],
  ja: ["作業指示の変更後に届いた現場報告 3 件", "作業指示の完了後に到着", "作業指示が B. Durand さんに再割り当てされた後に到着", "作業指示の割り当て解除後に到着", "まだ整理されておらず、作業指示にも変更はありません。お読みのうえ、記録に整理するか、除外してください。", null],
  ko: ["작업 지시가 변경된 뒤 도착한 현장 보고서 3건", "작업 지시가 종료된 뒤 도착", "작업 지시가 B. Durand 님에게 재배정된 뒤 도착", "작업 지시의 배정이 해제된 뒤 도착", "분류된 것도, 작업 지시에 바뀐 것도 없습니다. 읽은 뒤 문서철에 분류하거나 제외하세요.", null],
  ru: ["Отчётов с объекта, пришедших после изменения заявки: 3", "Пришёл после закрытия заявки", "Пришёл после передачи заявки другому технику: B. Durand", "Пришёл после снятия заявки с техника",
    "Ничего не подшито, и в заявке ничего не изменилось: прочтите его и подшейте в досье либо отложите.", null],
};
test("a report that arrived after its work order was closed or given to someone else waits on its own line, with what the office did meanwhile, in every language", { skip: !url, timeout: 240000 }, async () => {
  const browser = await guardLocalServers(await chromium.launch({ channel: "chrome", headless: true }));
  try {
    const { page, errors, deps } = await page_(browser, 1440);
    const why = async (li) => (await li.locator("[data-part=report-late]").count()) ? (await li.locator("[data-part=report-late]").innerText()).trim() : null;
    for (const [locale, [head, closed, moved, taken, note, read]] of Object.entries(LATE_SAID)) {
      await mount(page, deps, locale, LATE);
      const late = line(page, "decide", 0);
      assert.equal(await said(late), head, locale);
      const items = await open(late);
      assert.deepEqual([await why(items.nth(0)), await why(items.nth(1)), await why(items.nth(2))], [closed, moved, taken], locale);
      // What it lacks is still said beside the reason; and the next step is the same for the three: read it.
      assert.deepEqual([(await item(items.nth(0))).lacks, (await item(items.nth(1))).lacks === null, (await item(items.nth(0))).action, (await item(items.nth(1))).action, (await item(items.nth(2))).action], [null, false, note, note, note], locale);
      assert.equal(await items.nth(0).locator("[data-part=report-late]").getAttribute("data-tone"), "warning");
      if (read) assert.deepEqual((await item(items.nth(1))).buttons, [read], locale);
      // An ordinary report on the line below carries no such reason.
      assert.equal(await why((await open(line(page, "decide", 1))).nth(0)), null, locale);
      assert.doesNotMatch(await page.locator("#app").innerText(), /\{\w+\}|companyScreen\.|reassigned|field_reports_late/, locale);
      if (locale !== "fr" && locale !== "en") continue;
      await (await open(late)).nth(1).locator(".brief-action button").click();
      assert.deepEqual(await page.evaluate(() => window.__opened), [["report", "source-l2"]], locale);
      for (const theme of ["dark", "light"]) for (const width of [1440, 720, 420]) {
        await page.setViewportSize({ width, height: 1000 });
        await page.evaluate((x) => document.documentElement.setAttribute("data-theme", x), theme);
        await open(late);
        await waitForFonts(page);
        await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
        const wide = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth, ...[...document.querySelectorAll(".brief-item, .brief-ref small, .brief-action")].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.className)]);
        assert.deepEqual([wide[0] <= wide[1], wide.slice(2)], [true, []], `${locale} ${theme} ${width}: ${wide.join(" ")}`);
        if (shots && width !== 420) {
          mkdirSync(shots, { recursive: true });
          await page.waitForTimeout(400); // a theme's colours fade in
          await page.screenshot({ path: `${shots}/field-reports-late-${locale}-${theme}-${width}.png`, fullPage: true });
        }
      }
      await page.setViewportSize({ width: 1440, height: 1000 });
    }
    assert.deepEqual([errors, await page.evaluate(() => window.__thrown)], [[], []]);
  } finally { await browser.close(); }
});
