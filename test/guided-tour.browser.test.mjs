// The tour engine and the tooltip on a fixture page, in a real browser: what a person meets.
import "./helpers/local-host.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const FILES = {
  "/tokens.css": ["src/assets/tokens.css", "text/css"], "/themes.css": ["src/assets/themes.css", "text/css"], "/buttons.css": ["src/assets/buttons.css", "text/css"],
  "/guide.css": ["src/assets/guide.css", "text/css"], "/company-guide.css": ["src/components/company/company-guide.css", "text/css"],
  "/tour.js": ["src/services/guide/tour.js", "text/javascript"], "/tooltip.js": ["src/services/guide/tooltip.js", "text/javascript"],
  "/memory.js": ["src/services/guide/tourMemory.js", "text/javascript"],
};
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/tokens.css"><link rel="stylesheet" href="/themes.css"><link rel="stylesheet" href="/buttons.css"><link rel="stylesheet" href="/guide.css"><link rel="stylesheet" href="/company-guide.css">
<style>body{margin:0;padding:16px;background:var(--bz-canvas);color:var(--bz-fg);font:14px sans-serif}nav{display:flex;gap:8px}section{margin-top:24px;padding:16px;border:1px solid var(--bz-border)}#far{margin-top:1600px}</style></head><body>
<button id="launch">Visite guidée</button>
<nav><button id="tab-a" data-tour="demo-tab-a">Liste</button><button id="tab-b" data-tour="demo-tab-b">Détail</button><button id="save" data-tour="demo-save">Enregistrer</button></nav>
<section data-tour="demo-list">La liste des dossiers.</section>
<section id="detail" data-tour="demo-detail" hidden>Le détail d’un dossier.</section>
<section id="far" data-tour="demo-far">Tout en bas.</section>
<dialog id="modal"><p>Un dialogue.</p></dialog>
<script type="module">
import { startTour, presentSteps, modalOpen } from "/tour.js";
import { attachTip } from "/tooltip.js";
import { tourState, setTourState } from "/memory.js";
window.saved = 0; window.ended = [];
document.getElementById("save").addEventListener("click", () => { window.saved++; });
document.getElementById("tab-b").addEventListener("click", () => { document.getElementById("detail").hidden = false; });
attachTip(document.getElementById("tab-a"), { name: "Liste", text: "Tous les dossiers.", badge: "2 éléments attendent votre validation" });
const labels = { previous: "Précédent", next: "Suivant", done: "Terminer", close: "Fermer la visite", step: "Étape {n} sur {total}", stepOnly: "Étape {n}", click: "Cliquez sur l’élément en surbrillance, ou sur Suivant." };
const tour = { id: "demo", title: "Dossiers", intro: "Les dossiers de l’équipe.", steps: [
  { target: "demo-list", title: "La liste", text: "Chaque ligne est un dossier." },
  { target: "demo-absent", title: "Jamais montré", text: "Son élément n’existe pas." },
  { target: "demo-save", title: "Enregistrer", text: "Ce bouton enregistre." },
  { target: "demo-tab-b", title: "Le détail", text: "Ouvrez l’onglet Détail.", click: true },
  { target: "demo-detail", title: "Un dossier", text: "Ce que contient un dossier." },
  { target: "demo-far", title: "En bas", text: "Le bas de la page." },
] };
window.run = (t = tour) => startTour(t, { labels, onEnd: (r) => { window.ended.push(r); setTourState("team", t.id, "seen"); } });
window.empty = () => window.run({ id: "none", title: "Résultats", intro: "Ce que l’équipe a produit.", steps: [{ target: "nowhere", title: "x", text: "y" }] });
window.state = (id) => tourState("team", id);
window.present = () => presentSteps(tour).length;
window.modalOpen = () => modalOpen();
document.getElementById("launch").addEventListener("click", () => window.run());
</script></body></html>`;

async function site() {
  const server = http.createServer(async (req, res) => {
    const path = new URL(req.url, "http://x").pathname, file = FILES[path];
    if (path === "/") { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); return res.end(PAGE); }
    if (!file) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": file[1] }); res.end(await readFile(file[0]));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => new Promise((r) => server.close(r)) };
}
const box = (locator) => locator.boundingBox();
const apart = (a, b) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
const within = (a, w, h) => a.x >= 0 && a.y >= 0 && a.x + a.width <= w + 0.5 && a.y + a.height <= h + 0.5;
// What assistive technology reads as the control's description: the text of the nodes its aria-describedby names.
const described = (locator) => locator.evaluate((el) => (el.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.textContent || "").join(" ") || null);

for (const [name, width, height] of [["desktop", 1280, 800], ["narrow", 360, 640]])
  test(`a tour shows real elements one by one and never loses the person (${name})`, { timeout: 60000 }, async () => {
    const web = await site(), browser = await chromium.launch({ headless: true, channel: "chrome" });
    try {
      const page = await (await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" })).newPage(), errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(web.url);
      const card = page.getByRole("dialog"), ring = page.locator(".bz-tour__ring");
      const shows = async (target, title) => {
        await card.getByRole("heading", { name: title, exact: true }).waitFor();
        // Wait for the frame's position to settle, then: the card is whole in the window and beside its element.
        await page.waitForFunction((t) => { const r = document.querySelector(".bz-tour__ring").getBoundingClientRect(), e = document.querySelector(`[data-tour="${t}"]`).getBoundingClientRect(); return Math.abs(r.left - Math.max(0, e.left - 6)) < 2 && Math.abs(r.top - Math.max(0, e.top - 6)) < 2 && e.top >= 0 && e.bottom <= innerHeight; }, target);
        const c = await box(card), r = await box(ring);
        assert.ok(within(c, width, height), `${title}: the card is inside the window ${JSON.stringify(c)}`);
        assert.ok(apart(c, r), `${title}: the card does not cover what it shows ${JSON.stringify([c, r])}`);
      };

      await page.locator("#launch").click();
      await shows("demo-list", "La liste");
      assert.equal(await card.evaluate((el) => el === document.activeElement), true, "focus goes to the card");
      // A step ahead opens a tab: what it reveals cannot be counted yet, so no total is stated.
      // A total that grew from 4 to 5 during the run told the person something false.
      assert.equal(await card.locator(".bz-tour__count").innerText(), "Étape 1");
      assert.equal(await card.getByRole("button", { name: "Précédent" }).count(), 0);

      // Nothing behind the tour takes a click, not even the element being shown: a tour never writes.
      await page.mouse.click(5, height - 5);
      await page.getByRole("button", { name: "Suivant" }).click();
      await shows("demo-save", "Enregistrer");
      const save = await box(page.locator("#save"));
      await page.mouse.click(save.x + save.width / 2, save.y + save.height / 2);
      assert.equal(await page.evaluate(() => window.saved), 0, "a shown control that writes cannot be pressed from a tour");
      assert.equal(await card.locator(".bz-tour__count").innerText(), "Étape 2", "the step whose element is absent was skipped");

      // A step that asks for a click: the highlighted tab itself takes it, and the tour goes on.
      await page.getByRole("button", { name: "Suivant" }).click();
      await shows("demo-tab-b", "Le détail");
      assert.match(await card.locator(".bz-tour__hint").innerText(), /Cliquez/);
      const tab = await box(page.locator("#tab-b"));
      await page.mouse.click(tab.x + tab.width / 2, tab.y + tab.height / 2);
      await shows("demo-detail", "Un dossier");
      assert.equal(await card.locator(".bz-tour__count").innerText(), "Étape 4 sur 5", "what the click revealed joins the tour, and the total is now known");

      // Back, then "Next" passes the click step by itself, with the keyboard alone.
      await page.getByRole("button", { name: "Précédent" }).click();
      await shows("demo-tab-b", "Le détail");
      assert.equal(await card.locator(".bz-tour__count").innerText(), "Étape 3 sur 5", "a total once stated stays the same");
      await page.keyboard.press("Tab"); await page.keyboard.press("Tab"); await page.keyboard.press("Tab");
      assert.equal(await page.evaluate(() => document.querySelector(".bz-tour__card").contains(document.activeElement)), true, "focus stays in the card");
      await page.getByRole("button", { name: "Suivant" }).focus();
      await page.keyboard.press("Enter");
      await shows("demo-detail", "Un dossier");

      // An element far down the page is brought into view, and the frame follows a scroll and a resize.
      await page.getByRole("button", { name: "Suivant" }).click();
      await shows("demo-far", "En bas");
      await page.mouse.wheel(0, -120);
      await shows("demo-far", "En bas");
      await page.setViewportSize({ width: width - 40, height });
      await shows("demo-far", "En bas");
      await page.setViewportSize({ width, height });
      assert.equal(await card.getByRole("button", { name: "Terminer" }).count(), 1);
      await card.getByRole("button", { name: "Terminer" }).click();
      await card.waitFor({ state: "detached" });
      // The end says how far the person got: what decides whether the tour counts as seen.
      assert.deepEqual(await page.evaluate(() => window.ended), [{ completed: true, reached: 5 }]);
      assert.equal(await page.evaluate(() => document.activeElement.id), "launch", "focus returns to the launcher");
      // Seen is remembered on this device, per team and tour, and survives a reload.
      await page.reload();
      assert.deepEqual(await page.evaluate(() => [window.state("demo"), window.state("other")]), ["seen", ""]);

      // Escape closes at any step.
      await page.locator("#launch").click();
      await shows("demo-list", "La liste");
      // The tour is drawn in the top layer, above everything the page draws.
      assert.equal(await page.locator(".bz-tour").evaluate((el) => el.matches(":popover-open")), true);
      await page.keyboard.press("Escape");
      await card.waitFor({ state: "detached" });
      assert.deepEqual(await page.evaluate(() => window.ended), [{ completed: false, reached: 1 }]);

      // No element of the tour on the page: one centred card says what the view is for.
      await page.evaluate(() => { window.empty(); });
      await card.getByRole("heading", { name: "Résultats", exact: true }).waitFor();
      assert.equal(await card.locator(".bz-tour__text").innerText(), "Ce que l’équipe a produit.");
      assert.equal(await ring.isVisible(), false, "it points at nothing rather than at the wrong thing");
      const c = await box(card);
      assert.ok(within(c, width, height) && Math.abs(c.x + c.width / 2 - width / 2) < 2);
      await card.getByRole("button", { name: "Terminer" }).click();
      // A tour never runs across an open modal: it does not start under one, and ends when one opens.
      await page.evaluate(() => { window.ended = []; document.getElementById("modal").showModal(); window.run(); });
      assert.deepEqual(await page.evaluate(() => [window.ended, document.querySelectorAll(".bz-tour").length]), [[{ completed: false, reached: 0, refused: true }], 0]);
      await page.evaluate(() => { document.getElementById("modal").close(); window.ended = []; window.run(); });
      await shows("demo-list", "La liste");
      await page.evaluate(() => document.getElementById("modal").showModal());
      await page.locator(".bz-tour").waitFor({ state: "detached" });
      assert.deepEqual(await page.evaluate(() => window.ended), [{ completed: false, reached: 1 }]);
      await page.evaluate(() => document.getElementById("modal").close());
      assert.deepEqual(errors, []);
    } finally { await browser.close(); await web.close(); }
  });

test("a tooltip names a control, says what it is for and what its badge counts", { timeout: 60000 }, async () => {
  const web = await site(), browser = await chromium.launch({ headless: true, channel: "chrome" });
  try {
    for (const scheme of ["dark", "light"]) {
      const page = await (await browser.newContext({ viewport: { width: 900, height: 600 }, colorScheme: scheme })).newPage();
      await page.goto(web.url);
      await page.evaluate((s) => { document.documentElement.dataset.theme = s; document.documentElement.classList.add(s); }, scheme);
      const tab = page.locator("#tab-a"), tip = page.getByRole("tooltip");
      // On keyboard focus it is there at once; on hover, after a short delay.
      await page.keyboard.press("Tab"); await page.keyboard.press("Tab");
      await tip.waitFor({ timeout: 300 });
      assert.equal(await tip.innerText(), "Liste\nTous les dossiers.\n2 éléments attendent votre validation");
      assert.equal(await described(tab), "Tous les dossiers. 2 éléments attendent votre validation", "the badge and the sentence describe the control; its name is not read twice");
      assert.ok(apart(await box(tip), await box(tab)), "it never covers the control it describes");
      // Readable on its own ground in both themes.
      const contrast = await tip.evaluate((el) => {
        const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
        const a = lum(getComputedStyle(el.querySelector(".bz-tip__text")).color), b = lum(getComputedStyle(el).backgroundColor);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      });
      assert.ok(contrast >= 4.5, `${scheme}: muted tooltip text contrast ${contrast.toFixed(2)}`);
      await page.keyboard.press("Escape");
      await tip.waitFor({ state: "hidden" });
      assert.equal(await described(tab), "Tous les dossiers. 2 éléments attendent votre validation", "the description stays when the tooltip leaves");
      await page.mouse.move(400, 400);
      await tab.hover();
      assert.equal(await tip.isVisible(), false, "not before the hover delay");
      await tip.waitFor();
      await page.mouse.wheel(0, 50);
      await tip.waitFor({ state: "hidden" });
      await tab.hover(); await page.mouse.move(400, 400); await tab.hover();
      await tip.waitFor();
      await page.mouse.down(); await page.mouse.up();
      assert.equal(await tip.isVisible(), false, "a click dismisses it");
      await page.close();
    }
  } finally { await browser.close(); await web.close(); }
});

// Controls the app's tooltip meets outside the team screens: an icon, a disabled action, a dialog, an old title.
const CONTROLS = `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="/tokens.css"><link rel="stylesheet" href="/themes.css"><link rel="stylesheet" href="/buttons.css"><link rel="stylesheet" href="/guide.css">
<style>body{margin:0;padding:16px;background:var(--bz-canvas);color:var(--bz-fg);font:14px sans-serif} #edge{position:fixed;right:4px;top:200px} #tall{position:fixed;left:8px;top:8px;width:120px;height:calc(100vh - 16px)}
dialog{width:420px;height:260px;padding:24px;border:0;background:rgb(255,0,0)} dialog::backdrop{background:rgb(0,0,255)}</style></head><body>
<button id="icon" class="bz-btn"><span class="material-symbols-outlined" aria-hidden="true">delete</span></button>
<button id="named" class="bz-btn" title="Ancien titre">Exporter</button>
<button id="off" class="bz-btn" disabled>Publier</button>
<button id="edge" class="bz-btn">Plus</button>
<button id="tall" class="bz-btn">Colonne</button>
<div id="list" style="position:fixed;left:200px;top:300px;width:220px;height:90px;overflow:auto"><div style="height:300px"></div><button id="deep" class="bz-btn">Plus bas</button><div style="height:40px"></div></div>
<dialog id="modal"><h2 tabindex="-1" autofocus>Message</h2><button id="inside" class="bz-btn">Envoyer</button></dialog>
<script type="module">
import { attachTip } from "/tooltip.js";
attachTip(document.getElementById("icon"), "Supprimer ce brouillon");
attachTip(document.getElementById("named"), "Enregistre le fichier sur cet appareil.");
attachTip(document.getElementById("off"), "Choisissez une image pour publier.");
attachTip(document.getElementById("edge"), "Les autres actions de cette vue, dans un menu.");
attachTip(document.getElementById("tall"), "Toute la colonne.");
attachTip(document.getElementById("inside"), "Envoie le message après votre accord.");
attachTip(document.getElementById("deep"), "Le bas de la liste.");
</script></body></html>`;

test("the app's tooltip names an icon, explains a disabled action and shows over a modal dialog", { timeout: 60000 }, async () => {
  const web = await site(), browser = await chromium.launch({ headless: true, channel: "chrome" });
  try {
    const page = await (await browser.newContext({ viewport: { width: 720, height: 520 } })).newPage(), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/controls", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: CONTROLS }));
    await page.goto(`${web.url}controls`);
    const tip = page.locator("#bz-tip"), shown = () => tip.evaluate((el) => el.matches(":popover-open"));
    // A disabled action takes no focus: its reason is its description from the start, for whoever does not point at it.
    assert.equal(await described(page.locator("#off")), "Choisissez une image pour publier.");
    assert.equal(await page.getByRole("button", { name: "Publier", description: "Choisissez une image pour publier." }).count(), 1);
    // An icon has no name of its own: the tooltip gives it one, and does not read it a second time as a description.
    assert.equal(await page.getByRole("button", { name: "Supprimer ce brouillon" }).count(), 1);
    await page.keyboard.press("Tab");
    await tip.waitFor();
    assert.equal(await page.locator("#icon").getAttribute("aria-describedby"), null);
    // A control with a name keeps it and is described; its old title is gone, so only one tooltip ever shows.
    assert.equal(await page.locator("#named").getAttribute("title"), null);
    await page.keyboard.press("Tab");
    await page.waitForFunction(() => document.querySelector("#bz-tip").innerText.startsWith("Enregistre"));
    assert.deepEqual([await page.locator("#named").getAttribute("aria-label"), await described(page.locator("#named"))], [null, "Enregistre le fichier sur cet appareil."]);
    await page.keyboard.press("Escape");
    assert.equal(await shown(), false, "Escape hides it");
    // A disabled action cannot take focus, but the pointer still learns why it is off.
    await page.locator("#off").hover({ force: true });
    await page.waitForFunction(() => document.querySelector("#bz-tip").innerText === "Choisissez une image pour publier.");
    // The pointer can move onto the tooltip to read it (WCAG 1.4.13): it stays, and leaves once the pointer leaves it.
    const over = await box(tip);
    await page.mouse.move(over.x + over.width / 2, over.y + over.height / 2, { steps: 4 });
    await page.waitForTimeout(600);
    assert.equal(await shown(), true, "the tooltip left while the pointer rested on it");
    await page.mouse.move(5, 500, { steps: 4 });
    await page.waitForFunction(() => !document.querySelector("#bz-tip").matches(":popover-open"));
    // At the right edge of a 720 px window it stays whole and beside its control; a control as tall as the window gets it at its side.
    for (const id of ["edge", "tall"]) {
      await page.mouse.move(360, 500); await page.locator(`#${id}`).hover();
      await page.waitForFunction(() => document.querySelector("#bz-tip").matches(":popover-open"));
      const t = await box(tip), c = await box(page.locator(`#${id}`));
      assert.ok(within(t, 720, 520), `${id}: inside the window ${JSON.stringify(t)}`);
      assert.ok(apart(t, c), `${id}: it does not cover its control ${JSON.stringify([t, c])}`);
    }
    // Opening a modal dialog closes the tooltip shown outside it, and lets its control go.
    await page.locator("#named").focus(); await page.keyboard.press("Tab"); await page.keyboard.press("Shift+Tab");
    await page.waitForFunction(() => document.querySelector("#bz-tip").matches(":popover-open"));
    await page.mouse.move(5, 5);
    await page.evaluate(() => document.getElementById("modal").showModal());
    assert.deepEqual([await shown(), await described(page.locator("#named"))], [false, "Enregistre le fichier sur cet appareil."]);
    // Inside a dialog opened with showModal(), drawn in the top layer, the tooltip is drawn above it.
    await page.locator("#inside").focus();
    await page.keyboard.press("Tab"); await page.keyboard.press("Shift+Tab");
    await page.waitForFunction(() => document.querySelector("#bz-tip").matches(":popover-open") && document.querySelector("#bz-tip").innerText.startsWith("Envoie"));
    const t = await box(tip), shot = (await page.screenshot({ clip: { x: t.x + t.width / 2 - 1, y: t.y + t.height / 2 - 1, width: 2, height: 2 } })).toString("base64");
    const pixel = await page.evaluate(async (b64) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
      const canvas = new OffscreenCanvas(image.width, image.height), context = canvas.getContext("2d");
      context.drawImage(image, 0, 0); return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
    }, shot);
    assert.ok(!(pixel[0] > 200 && pixel[1] < 40 && pixel[2] < 40) && !(pixel[2] > 200 && pixel[0] < 40), `the tooltip is drawn over the dialog and its backdrop, not under them: ${pixel}`);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await web.close(); }
});

test("a tooltip opened from the keyboard follows its control when focus scrolls it into view", { timeout: 60000 }, async () => {
  const web = await site(), browser = await chromium.launch({ headless: true, channel: "chrome" });
  try {
    const page = await (await browser.newContext({ viewport: { width: 720, height: 520 } })).newPage(), errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/controls", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: CONTROLS }));
    await page.goto(`${web.url}controls`);
    const tip = page.locator("#bz-tip"), shown = () => tip.evaluate((el) => el.matches(":popover-open"));
    // Tab reaches a button at the bottom of a list: the list scrolls to it, and its tooltip stays, beside it.
    await page.locator("#tall").focus();
    await page.keyboard.press("Tab");
    await page.waitForFunction(() => document.activeElement?.id === "deep" && document.querySelector("#bz-tip").innerText === "Le bas de la liste.");
    await page.waitForTimeout(300);
    assert.ok(await page.locator("#list").evaluate((el) => el.scrollTop > 0), "focus scrolled the list");
    assert.equal(await shown(), true, "the scroll that focus caused does not take the tooltip away");
    const t = await box(tip), c = await box(page.locator("#deep"));
    assert.ok(within(t, 720, 520) && apart(t, c), JSON.stringify([t, c]));
    // Scrolled out of sight, its control takes the tooltip with it.
    await page.locator("#list").evaluate((el) => { el.scrollTop = 0; });
    await page.waitForFunction(() => !document.querySelector("#bz-tip").matches(":popover-open"));
    // A scroll elsewhere, such as a chat following its answer, leaves a tooltip whose control did not move.
    await page.locator("#edge").hover();
    await page.waitForFunction(() => document.querySelector("#bz-tip").matches(":popover-open"));
    await page.locator("#list").evaluate((el) => { el.scrollTop = 60; });
    await page.waitForTimeout(300);
    assert.equal(await shown(), true, "a scroll that did not move the control took its tooltip away");
    // One opened by the pointer leaves when a scroll moves its control.
    await page.locator("#deep").scrollIntoViewIfNeeded();
    await page.mouse.move(5, 5); await page.waitForFunction(() => !document.querySelector("#bz-tip").matches(":popover-open"));
    await page.locator("#deep").hover();
    await page.waitForFunction(() => document.querySelector("#bz-tip").matches(":popover-open") && document.querySelector("#bz-tip").innerText === "Le bas de la liste.");
    await page.locator("#list").evaluate((el) => { el.scrollTop -= 20; });
    await page.waitForFunction(() => !document.querySelector("#bz-tip").matches(":popover-open"));
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await web.close(); }
});

// Markup rendered as HTML (a code block in an answer) cannot carry v-tip: its container hands it the tooltip.
const RENDERED = `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="/tokens.css"><link rel="stylesheet" href="/themes.css"><link rel="stylesheet" href="/buttons.css"><link rel="stylesheet" href="/guide.css">
<style>body{margin:0;padding:48px;background:var(--bz-canvas);color:var(--bz-fg);font:14px sans-serif}</style></head><body>
<button id="before" class="bz-btn">Avant</button>
<div id="answer"><figure class="bz-code"><button type="button" class="bz-code__copy" aria-label="Copier le code"><span aria-hidden="true">copy</span></button><pre><code>x = 1</code></pre></figure></div>
<script type="module">
import { tipRendered } from "/tooltip.js";
const answer = document.getElementById("answer");
for (const type of ["pointerover", "focusin"]) answer.addEventListener(type, (event) => tipRendered(event, ".bz-code__copy"));
</script></body></html>`;

test("a copy button rendered as HTML gets the app's tooltip, from the pointer and from the keyboard", { timeout: 60000 }, async () => {
  const web = await site(), browser = await chromium.launch({ headless: true, channel: "chrome" });
  try {
    for (const way of ["pointer", "keyboard"]) {
      const page = await (await browser.newContext({ viewport: { width: 720, height: 520 } })).newPage(), errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.route("**/rendered", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: RENDERED }));
      await page.goto(`${web.url}rendered`);
      const copy = page.locator(".bz-code__copy");
      // The first time it is reached already shows it: no native title, no second hover needed.
      if (way === "pointer") await copy.hover();
      else { await page.locator("#before").focus(); await page.keyboard.press("Tab"); }
      await page.waitForFunction(() => document.querySelector("#bz-tip")?.matches(":popover-open") && document.querySelector("#bz-tip").innerText === "Copier le code");
      assert.equal(await copy.getAttribute("title"), null, way);
      assert.deepEqual(errors, [], way);
      await page.close();
    }
  } finally { await browser.close(); await web.close(); }
});
