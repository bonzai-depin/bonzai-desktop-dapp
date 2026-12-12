import "./helpers/local-host.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { technicianPageHtml, technicianCopy, TECHNICIAN_APP_JS, TECHNICIAN_WORKER_JS, TECHNICIAN_CSP, TECHNICIAN_COOKIE_POLICY } from "../src/shared/technicianPage.js";

/**
 * The phone side of a field link, in a real browser, against a stand-in for the owner's device that
 * speaks the same contract (the device's own side is covered by the technician-page fixture).
 * What matters here is what a technician lives through in a plant room: no signal, a reload, the
 * signal back, an answer lost on the way, a refusal, a link that ended.
 */
const shots = process.env.BONZAI_SHOTS_DIR;
const token = "A".repeat(43), base = `/t/${token}/`, t = technicianCopy("fr");
const jobs = { technician: "A. Martin", provider: "Atelier Froid", generatedAt: 0, jobs: [
  { key: "w1", reference: "OI-0001", type: "corrective", priority: "P1", title: "Fuite groupe froid", description: "Localisation : local technique R+2\nAppareil : groupe froid\nDemande : fuite au sol", site: "SITE NORD", address: "1 rue des Essais", location: "", contact: "", equipment: "GF-1", plannedAt: null, dueOn: null, checklist: ["Pressions relevées"], reportsSent: 0 },
] };

// Like the real device: a link with no phone answers a request without the secret with the secret
// and nothing else (428); the request that brings it back is served. `cookies: false` is a device
// whose browser never keeps it.
const SECRET = "s".repeat(43);
function device(list = jobs, lang = "fr") {
  // missing: what the device answers a report to lack (a device from before review 72-A says nothing). oldShells:
  // how many openings of the page get the shell of the earlier version, whose words carry no version.
  const state = { mode: "ok", kept: [], posts: 0, handshakes: 0, cookies: true, served: 0, last: "", missing: null, oldShells: 0, openings: 0 };
  const server = http.createServer(async (req, res) => {
    const path = req.url.split("?")[0], name = path.startsWith(base) ? path.slice(base.length) : null;
    const send = (status, type, body) => { res.writeHead(status, { "Content-Security-Policy": TECHNICIAN_CSP, "Cache-Control": "no-store", "Content-Type": type }); res.end(body); };
    // The plant room: nothing reaches the device.
    if (state.mode === "down") return req.socket.destroy();
    if (name == null || state.mode === "ended") return send(404, "text/plain", "no");
    if (name === "") {
      const html = technicianPageHtml(lang), opening = req.headers["sec-fetch-dest"] === "document";
      if (opening) state.openings++;
      return send(200, "text/html; charset=utf-8", opening && state.oldShells-- > 0 ? html.replace(/,"v":\d+\}/, "}") : html);
    }
    if (name === "app.js") return send(200, "text/javascript", TECHNICIAN_APP_JS);
    if (name === "sw.js") return send(200, "text/javascript", TECHNICIAN_WORKER_JS);
    if ((name === "jobs" || name === "entry") && !String(req.headers.cookie || "").includes(`bzd=${SECRET}`)) {
      state.handshakes++;
      res.writeHead(428, { "Content-Security-Policy": TECHNICIAN_CSP, "Cache-Control": "no-store", "Content-Type": "application/json", "X-Link-Phone": "new", "Set-Cookie": `bzd=${state.cookies ? SECRET : "x".repeat(43)}; Path=${base}; Max-Age=3600; ${TECHNICIAN_COOKIE_POLICY}` });
      return res.end('{"status":"phone"}');
    }
    if (name === "jobs") { state.served++; return send(200, "application/json", JSON.stringify(list)); }
    if (name === "entry" && req.method === "POST") {
      let body = ""; for await (const chunk of req) body += chunk;
      const input = JSON.parse(body); state.posts++; state.last = input.entryKey;
      if (state.mode === "refuse") return send(422, "application/json", JSON.stringify({ status: "rejected", code: "not_assigned" }));
      const known = state.kept.some((e) => e.entryKey === input.entryKey);
      if (!known) state.kept.push(input);
      // The entry is kept, but its answer never reaches the phone.
      if (state.mode === "lost") return req.socket.destroy();
      return send(200, "application/json", JSON.stringify({ status: known ? "duplicate" : "received", ...(state.missing ? { missing: state.missing } : {}) }));
    }
    send(404, "text/plain", "no");
  });
  return new Promise((done) => server.listen(0, "127.0.0.1", () => done({ state, url: `http://localhost:${server.address().port}${base}`, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) })));
}

// No signal, made true on the wire (review 74-D3): the device's stand-in destroys every connection, and the page is
// told as a phone tells it (navigator.onLine, then the offline or online event). The browser's own offline
// emulation is not used: under load it once let a request leave a page just reloaded "offline", and the page sends
// whatever it believes about the network, which is right on a phone.
const phoneSignal = (context) => context.addInitScript(() => Object.defineProperty(Navigator.prototype, "onLine", { configurable: true, get: () => window.name !== "no-signal" }));
const signal = async (page, dev, on) => {
  dev.state.mode = on ? "ok" : "down";
  await page.evaluate((on) => { window.name = on ? "" : "no-signal"; window.dispatchEvent(new Event(on ? "online" : "offline")); }, on);
};

test("a report typed with no signal survives a reload and reaches the device once", { timeout: 120000 }, async () => {
  const dev = await device(), browser = await chromium.launch({ headless: true, channel: "chrome" });
  try {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, locale: "fr-FR" }), page = await context.newPage();
    await phoneSignal(context);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text())) errors.push(m.text()); });
    await page.goto(dev.url);
    await page.getByRole("button", { name: /Fuite groupe froid/ }).waitFor();
    assert.equal(await page.locator("#who").textContent(), "Atelier Froid · A. Martin");
    // Nothing overflows a phone's width.
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => new Promise((r) => (navigator.serviceWorker.controller ? r() : navigator.serviceWorker.addEventListener("controllerchange", r)))));

    // The visit was yesterday: whatever the hour this runs at, a visit that ends at 11:30 today may not have happened yet.
    const yesterday = await page.evaluate(() => { const d = new Date(Date.now() - 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; });
    const fill = async (work) => {
      await page.getByRole("button", { name: /Fuite groupe froid/ }).click();
      await page.getByLabel(t.day).fill(yesterday);
      await page.getByLabel(t.arrival).fill("09:00");
      await page.getByLabel(t.departure).fill("11:30");
      await page.getByLabel(t.work).fill(work);
      await page.getByLabel("Pressions relevées").check();
    };
    // In the plant room: no signal.
    await signal(page, dev, false);
    await fill("Brasure reprise sur la ligne liquide.");
    // The request was written in lines (place, machine, demand): the technician reads three lines,
    // not one paragraph where the machine runs into the place.
    assert.deepEqual((await page.locator("p.lines").innerText()).split("\n"), ["Localisation : local technique R+2", "Appareil : groupe froid", "Demande : fuite au sol"]);
    // A half-typed report is kept too: the page can be closed by the phone at any time.
    await page.reload();
    await page.getByRole("button", { name: /Fuite groupe froid/ }).waitFor();
    assert.equal(await page.getByText(t.cached).count() > 0, true);
    await page.getByRole("button", { name: /Fuite groupe froid/ }).click();
    assert.equal(await page.getByLabel(t.work).inputValue(), "Brasure reprise sur la ligne liquide.");
    assert.equal(await page.getByLabel("Pressions relevées").isChecked(), true);
    await page.getByRole("button", { name: t.send }).click();
    await page.getByRole("button", { name: t.sendAnyway }).click();
    await page.getByText(t.kept).waitFor();
    assert.equal(await page.getByText(t.s_waiting).count(), 1);
    assert.equal(dev.state.kept.length, 0);
    // The page and the waiting entry are still there after the phone reloads it without signal.
    await page.reload();
    await page.getByText(t.s_waiting).waitFor();

    // Back upstairs: the entry goes by itself, once, and says so.
    await signal(page, dev, true);
    await page.getByText(t.s_sent).waitFor();
    assert.equal(dev.state.kept.length, 1);
    assert.equal(dev.state.kept[0].job, "w1");
    assert.equal(dev.state.kept[0].report.workPerformed, "Brasure reprise sur la ligne liquide.");
    assert.deepEqual(dev.state.kept[0].report.checklist, [{ label: "Pressions relevées", done: true }]);
    assert.match(dev.state.kept[0].entryKey, /^[a-f0-9]{32}$/);

    // The device kept an entry but its answer was lost: the phone sends it again and the device counts it once.
    dev.state.mode = "lost";
    await fill("Second passage, contrôle de la brasure.");
    // With a photo, reduced on the phone, and the site representative's name and drawn signature.
    await page.getByLabel(t.photos).setInputFiles({ name: "piece.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64") });
    await page.locator(".thumbs img").waitFor();
    await page.getByLabel(t.signer).fill("C. Petit");
    await page.locator("canvas").scrollIntoViewIfNeeded();
    const box = await page.locator("canvas").boundingBox();
    await page.mouse.move(box.x + 20, box.y + 20); await page.mouse.down(); await page.mouse.move(box.x + 120, box.y + 80, { steps: 5 }); await page.mouse.up();
    await page.getByRole("button", { name: t.send }).click();
    await page.getByText(t.kept).waitFor();
    assert.equal(dev.state.kept.length, 2);
    dev.state.mode = "ok";
    await page.getByRole("button", { name: t.retry }).click();
    // (Waits go through locators: the page's own policy forbids evaluated code, a test's included.)
    await page.getByText(t.s_waiting).waitFor({ state: "detached" });
    await page.getByText(t.sentOk).waitFor();
    assert.equal(dev.state.kept.length, 2);
    assert.equal(new Set(dev.state.kept.map((e) => e.entryKey)).size, 2);
    assert.match(dev.state.kept[1].photos[0].data, /^data:image\/jpeg;base64,/);
    assert.match(dev.state.kept[1].signatureImage.data, /^data:image\/png;base64,/);
    assert.deepEqual(dev.state.kept[1].report.signature, { name: "C. Petit", signed: true });
    // A report without a drawn signature never claims one.
    assert.equal(dev.state.kept[0].report.signature.signed, false);
    assert.equal(dev.state.kept[0].signatureImage, undefined);

    // A refusal is final: it is shown with its reason and not sent again.
    dev.state.mode = "refuse";
    await fill("Troisième passage.");
    await page.getByRole("button", { name: t.send }).click();
    await page.getByRole("button", { name: t.sendAnyway }).click();
    await page.getByText(t.r_not_assigned).first().waitFor();
    const posts = dev.state.posts;
    dev.state.mode = "ok";
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.waitForTimeout(500);
    assert.equal(dev.state.posts, posts);
    assert.equal(dev.state.kept.length, 2);
    await page.getByRole("button", { name: t.discard }).click();
    await page.getByText(t.s_refused).waitFor({ state: "detached" });

    // An ended link says so; what was not sent stays on the phone.
    dev.state.mode = "lost";
    await fill("Quatrième passage.");
    await page.getByRole("button", { name: t.send }).click();
    await page.getByRole("button", { name: t.sendAnyway }).click();
    await page.getByText(t.kept).waitFor();
    dev.state.mode = "ended";
    await page.getByRole("button", { name: t.retry }).click();
    await page.getByText(t.ended).waitFor();
    assert.equal(await page.getByText(t.s_waiting).count(), 1);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await dev.close();
  }
});

// The attestation of a maintenance visit on a system of 4 to 70 kW states six things only the technician knows:
// they are asked on the phone for that visit and for no other. A departure later than now is said on the phone,
// where the person who knows can correct it. And a report refused because its work order moved is not retyped:
// once the office has given the work order back, the same entry goes again with one tap.
test("a maintenance visit asks the six items of its attestation, a departure later than now is said, and a refused report goes again once its work order is given back", { timeout: 120000 }, async () => {
  const list = { ...jobs, jobs: [...jobs.jobs, { ...jobs.jobs[0], key: "w2", reference: "OI-0002", type: "preventive", priority: "", title: "Entretien pompe à chaleur", description: "", equipment: "PAC-1", checklist: [], annex: true }] };
  const dev = await device(list), browser = await chromium.launch({ headless: true, channel: "chrome" });
  try {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, locale: "fr-FR" }), page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text())) errors.push(m.text()); });
    await page.goto(dev.url);
    await page.getByRole("button", { name: /Entretien pompe à chaleur/ }).waitFor();
    // The phone's own calendar days, as its date field writes them.
    const day = (offset) => page.evaluate((n) => { const d = new Date(Date.now() + n * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }, offset);
    // A repair asks none of it.
    await page.getByRole("button", { name: /Fuite groupe froid/ }).click();
    assert.equal(await page.locator("[data-part=annex]").count(), 0);
    await page.getByRole("button", { name: t.back }).click();
    const fill = async (when, work) => {
      await page.getByRole("button", { name: /Entretien pompe à chaleur/ }).click();
      await page.getByLabel(t.day).fill(when);
      await page.getByLabel(t.arrival).fill("09:00");
      await page.getByLabel(t.departure).fill("11:30");
      await page.getByLabel(t.work).fill(work);
    };
    await fill(await day(1), "Entretien complet.");
    assert.deepEqual(await page.locator("[data-part=annex] label > span").allInnerTexts(), [t.a_checks, t.a_instruments, t.a_measures, t.a_faults, t.a_actions, t.a_advice]);
    assert.equal(await page.locator("[data-part=annex] legend").innerText(), t.annex);
    await page.getByLabel(t.a_checks).fill("Filtres, échangeurs");
    await page.getByLabel(t.a_instruments).fill("Manomètre Testo 549, réf. 0560 0550");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    if (shots) { mkdirSync(shots, { recursive: true }); await page.locator("[data-part=annex]").scrollIntoViewIfNeeded(); await page.screenshot({ path: `${shots}/technician-annex-fr-375.png`, fullPage: true }); }

    // Dated tomorrow: nothing is kept or sent, and the phone says why.
    await page.getByRole("button", { name: t.send }).click();
    assert.equal(await page.getByRole("alert").innerText(), t.ahead);
    assert.deepEqual([dev.state.posts, await page.getByText(t.s_waiting).count()], [0, 0]);
    // The day corrected, what was typed is still there, and it goes with the six items as typed.
    await page.getByLabel(t.day).fill(await day(-1));
    assert.equal(await page.getByLabel(t.a_checks).inputValue(), "Filtres, échangeurs");
    await page.getByRole("button", { name: t.send }).click();
    await page.getByRole("button", { name: t.sendAnyway }).click();
    await page.locator("li.card").getByText(t.s_sent, { exact: true }).waitFor();
    assert.deepEqual([dev.state.kept.length, dev.state.kept[0].job, dev.state.kept[0].report.annex],
      [1, "w2", { checks: "Filtres, échangeurs", instruments: "Manomètre Testo 549, réf. 0560 0550", measures: "", faults: "", actions: "", advice: "" }]);

    // Its work order was moved to someone else while the phone was away: refused, and the technician is told the
    // office knows. Nothing goes again by itself.
    dev.state.mode = "refuse";
    await fill(await day(-1), "Second passage, sonde remplacée.");
    await page.getByRole("button", { name: t.send }).click();
    await page.getByRole("button", { name: t.sendAnyway }).click();
    await page.getByText(t.r_not_assigned).first().waitFor();
    assert.equal(await page.getByText(t.askOffice).count(), 1);
    const refused = dev.state.last, posts = dev.state.posts;
    dev.state.mode = "ok";
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.waitForTimeout(400);
    assert.equal(dev.state.posts, posts);
    if (shots) await page.screenshot({ path: `${shots}/technician-refused-fr-375.png`, fullPage: true });
    // Given back: one tap, the same entry, nothing retyped.
    await page.getByRole("button", { name: t.resend }).click();
    await page.getByText(t.s_refused).waitFor({ state: "detached" });
    assert.deepEqual([dev.state.kept.length, dev.state.kept[1].entryKey, dev.state.kept[1].report.workPerformed], [2, refused, "Second passage, sonde remplacée."]);
    assert.equal(await page.getByText(t.askOffice).count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await dev.close();
  }
});

test("the link gives its work only to the phone that returns its secret, and a queued report survives that", { timeout: 60000 }, async () => {
  const dev = await device(), browser = await chromium.launch({ headless: true, channel: "chrome" });
  try {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, locale: "fr-FR" }), page = await context.newPage();
    await phoneSignal(context);
    // A phone on a weak connection must not keep a request open for nothing: the answer that only
    // hands over the secret is finished before the page asks again.
    const open = new Set();
    page.on("request", (r) => open.add(r));
    page.on("requestfinished", (r) => open.delete(r));
    page.on("requestfailed", (r) => open.delete(r));
    await page.goto(dev.url);
    // First opening: handed its secret, the page repeats the request once and is served.
    await page.getByRole("button", { name: /Fuite groupe froid/ }).waitFor();
    assert.deepEqual([dev.state.handshakes, dev.state.served], [1, 1]);
    await page.waitForLoadState("networkidle", { timeout: 5000 });
    assert.deepEqual([...open].map((r) => `${r.method()} ${new URL(r.url()).pathname}`), [], "no request stays open after the handshake");

    // A report typed with no signal. Meanwhile the phone loses its cookie (site data cleared, or
    // the office released the link). Back online, the first send is answered "send your secret
    // first": the report is not lost, not refused, and goes out once on the repeat.
    await signal(page, dev, false);
    await page.getByRole("button", { name: /Fuite groupe froid/ }).click();
    await page.getByLabel(t.day).fill(await page.evaluate(() => { const d = new Date(Date.now() - 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }));
    await page.getByLabel(t.arrival).fill("09:00");
    await page.getByLabel(t.departure).fill("10:00");
    await page.getByLabel(t.work).fill("Purge du circuit.");
    await page.getByRole("button", { name: t.send }).click();
    await page.getByRole("button", { name: t.sendAnyway }).click();
    await page.getByText(t.kept).waitFor();
    await context.clearCookies();
    await signal(page, dev, true);
    // The page sends by itself when the signal returns.
    await page.getByText(t.sentOk).waitFor();
    assert.equal(dev.state.kept.length, 1);
    assert.equal(dev.state.kept[0].report.workPerformed, "Purge du circuit.");
    // When the signal returns the page reloads its list and sends its queue. Sent together, each
    // would be handed a different secret and the second to come back would be refused as another
    // device: they go one after the other, so one handshake serves both.
    assert.equal(dev.state.handshakes, 2, "one more handshake, shared by the reload and the send");
  } finally {
    await browser.close();
    await dev.close();
  }
});

test("a browser that refuses the cookie is told so, gets no work and is not asked forever", { timeout: 60000 }, async () => {
  const dev = await device(), browser = await chromium.launch({ headless: true, channel: "chrome" });
  dev.state.cookies = false;
  try {
    const page = await (await browser.newContext({ viewport: { width: 375, height: 812 }, locale: "fr-FR" })).newPage();
    await page.goto(dev.url);
    await page.getByText(t.noCookie).waitFor();
    assert.equal(await page.getByRole("button", { name: /Fuite groupe froid/ }).count(), 0, "no job reaches a device that does not hold the link");
    assert.equal(dev.state.served, 0);
    const asked = dev.state.handshakes;
    assert.equal(asked, 2, "asked once, repeated once");
    await page.waitForTimeout(1500);
    assert.equal(dev.state.handshakes, asked, "and then it stops");
    await page.waitForLoadState("networkidle", { timeout: 5000 });
    // Nothing overflows a phone's width with the sentence shown.
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  } finally {
    await browser.close();
    await dev.close();
  }
});

// The hour of a planned visit is said as the page's language writes a short time. Asked as two digits in every
// language, a visit at nine read "09:00 AM" on an English page: an hour no clock shows.
for (const [lang, said] of [["fr", /^OI-0001 · Planifiée mar\.? 12 janv\.?,? (à )?09:00$/], ["en", /^OI-0001 · Planned Tue, Jan 12, 9:00 AM$/]])
  test(`a planned visit says its hour as the page's language writes it (${lang})`, { timeout: 60000 }, async () => {
    const dev = await device({ ...jobs, jobs: [{ ...jobs.jobs[0], plannedAt: Date.UTC(2027, 0, 12, 13, 0) }] }, lang), browser = await chromium.launch({ headless: true, channel: "chrome" });
    try {
      // The phone is where the visit is: Fort-de-France, where 13:00 UTC is nine in the morning.
      const page = await (await browser.newContext({ viewport: { width: 375, height: 812 }, locale: "fr-FR", timezoneId: "America/Martinique" })).newPage();
      await page.goto(dev.url);
      const job = page.getByRole("button", { name: /Fuite groupe froid/ });
      await job.waitFor();
      assert.match((await job.locator(".mid").first().innerText()).replace(/\s+/g, " ").trim(), said);
    } finally { await browser.close(); await dev.close(); }
  });

test("a link tapped in a webmail opens on the phone that holds it", { timeout: 60000 }, async () => {
  // The device answers a phone that presents its secret and nobody else. The technician comes back
  // to the link from their mail: another site. The secret must travel with that navigation.
  const seen = [];
  const deviceServer = http.createServer((req, res) => {
    if (req.url === "/t/link/jobs") { res.writeHead(200, { "Set-Cookie": `bzd=${"s".repeat(43)}; Path=/t/link/; Max-Age=3600; ${TECHNICIAN_COOKIE_POLICY}`, "Content-Type": "application/json" }); return res.end("{}"); }
    if (req.url === "/t/link/control") { res.writeHead(200, { "Set-Cookie": `strict=1; Path=/t/link/; Max-Age=3600; HttpOnly; SameSite=Strict`, "Content-Type": "application/json" }); return res.end("{}"); }
    if (req.url === "/t/link/") { seen.push(String(req.headers.cookie || "")); res.writeHead(200, { "Content-Type": "text/html" }); return res.end("<!doctype html><title>page</title><p id=ok>ok</p>"); }
    res.writeHead(404); res.end();
  });
  const mail = http.createServer((req, res) => { res.writeHead(200, { "Content-Type": "text/html" }); res.end(`<!doctype html><a id=tap href="${target}">Vos interventions</a>`); });
  await new Promise((r) => deviceServer.listen(0, "127.0.0.1", r));
  await new Promise((r) => mail.listen(0, "127.0.0.1", r));
  // "localhost" and "127.0.0.1" are two different sites to a browser.
  const target = `http://localhost:${deviceServer.address().port}/t/link/`;
  const browser = await chromium.launch({ headless: true, channel: "chrome" });
  try {
    const page = await (await browser.newContext()).newPage();
    await page.goto(target);
    await page.evaluate(() => Promise.all([fetch("jobs"), fetch("control")]));
    await page.goto(`http://127.0.0.1:${mail.address().port}/`);
    await page.click("#tap");
    await page.waitForSelector("#ok");
    const tapped = seen.at(-1);
    assert.ok(tapped.includes("bzd="), `the phone's secret travels with the tap from another site (got "${tapped}")`);
    assert.ok(!tapped.includes("strict="), "a Strict cookie is left behind on that same tap, which is why the secret is not one");
  } finally {
    await browser.close();
    deviceServer.closeAllConnections?.(); mail.closeAllConnections?.();
    await Promise.all([new Promise((r) => deviceServer.close(r)), new Promise((r) => mail.close(r))]);
  }
});

// Review 72-A. What a report lacks is said on site, where it can still be completed, and the note is true of the
// form as it stands: a technician who draws the signature must not be left reading that it is missing.
test("what a report lacks is said before it goes and follows the form; the device's finding is shown, and a report to check opens again as it was sent", { timeout: 120000 }, async () => {
  const en = technicianCopy("en"), list = { ...jobs, jobs: [{ ...jobs.jobs[0], asks: ["photo"] }] };
  const dev = await device(list, "en"), browser = await chromium.launch({ headless: true, channel: "chrome" });
  try {
    const page = await (await browser.newContext({ viewport: { width: 375, height: 812 }, locale: "en-GB" })).newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(dev.url);
    await page.getByRole("button", { name: /Fuite groupe froid/ }).click();
    const yesterday = await page.evaluate(() => { const d = new Date(Date.now() - 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; });
    await page.getByLabel(en.day).fill(yesterday);
    await page.getByLabel(en.arrival).fill("09:00");
    await page.getByLabel(en.departure).fill("11:30");
    await page.getByLabel(en.work).fill("Leak found and brazed on the liquid line.");
    const note = page.locator("form .note"), said = (...keys) => `${en.lacks.replace("{list}", keys.map((k) => en[`g_${k}`]).join(", "))}.`;
    // Nothing is said before the technician asks to send.
    assert.equal(await note.isVisible(), false);
    await page.getByRole("button", { name: en.send, exact: true }).click();
    assert.deepEqual([await note.locator("p").first().innerText(), await note.getAttribute("role"), dev.state.posts], [said("photo", "acceptance"), "alert", 0]);
    assert.equal(said("photo", "acceptance"), "Missing: the photo its maintenance plan asks for, the site’s signature.");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: `${shots}/technician-missing-en-375.png`, fullPage: true }); }
    // The signature named and drawn: the note now names the photo alone, and what was typed is still under the fingers.
    await page.getByLabel(en.signer).fill("C. Petit");
    assert.equal(await note.locator("p").first().innerText(), said("photo", "acceptance"), "a name alone is not a signature");
    await page.locator("canvas").scrollIntoViewIfNeeded();
    const box = await page.locator("canvas").boundingBox();
    await page.mouse.move(box.x + 20, box.y + 20); await page.mouse.down(); await page.mouse.move(box.x + 120, box.y + 80, { steps: 5 }); await page.mouse.up();
    assert.deepEqual([await note.locator("p").first().innerText(), await page.getByLabel(en.signer).inputValue()], [said("photo"), "C. Petit"]);
    // The photo taken: nothing is missing, the note goes and the button sends as usual.
    await page.getByLabel(en.photos).setInputFiles({ name: "piece.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64") });
    await page.locator(".thumbs img").waitFor();
    assert.deepEqual([await note.isVisible(), await page.getByRole("button", { name: en.sendAnyway }).count(), await page.getByRole("button", { name: en.send, exact: true }).count()], [false, 0, 1]);
    // The photo removed again: asked to send, the phone says it once more.
    await page.getByRole("button", { name: en.remove }).last().click();
    await page.getByRole("button", { name: en.send, exact: true }).click();
    assert.deepEqual([await note.locator("p").first().innerText(), dev.state.posts], [said("photo"), 0]);
    // Sent as it is. The device finds more than the phone can know: the visit is dated before its work order was opened.
    dev.state.missing = ["photo", "visit_early"];
    await page.getByRole("button", { name: en.sendAnyway }).click();
    const line = page.locator("li.card").first();
    await line.getByText(`${en.got} · ${en.lacksIn.replace("{list}", en.g_photo)} · ${en.timesCheck}`, { exact: true }).waitFor();
    assert.equal(`${en.got} · ${en.lacksIn.replace("{list}", en.g_photo)} · ${en.timesCheck}`, "Received · missing: the photo its maintenance plan asks for · day or hours to check");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    if (shots) await page.screenshot({ path: `${shots}/technician-received-en-375.png`, fullPage: true });
    // Opened again as it was sent: the text, the hours and the signature it had. The day corrected and the photo
    // taken, it goes as a new send for the same work order, and the phone keeps one line for it.
    await line.getByRole("button", { name: en.completeIt }).click();
    assert.deepEqual([await page.getByLabel(en.work).inputValue(), await page.getByLabel(en.day).inputValue(), await page.getByLabel(en.signer).inputValue()], ["Leak found and brazed on the liquid line.", yesterday, "C. Petit"]);
    await page.getByLabel(en.photos).setInputFiles({ name: "piece.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64") });
    await page.locator(".thumbs img").waitFor();
    dev.state.missing = [];
    await page.getByRole("button", { name: en.send, exact: true }).click();
    await page.locator("li.card").getByText(en.gotComplete, { exact: true }).waitFor();
    assert.deepEqual([await page.locator("li.card").count(), dev.state.kept.length, dev.state.kept.map((e) => e.job), dev.state.kept[1].report.signature, dev.state.kept[1].photos.length, !!dev.state.kept[1].signatureImage],
      [1, 2, ["w1", "w1"], { name: "C. Petit", signed: true }, 1, true]);
    assert.notEqual(dev.state.kept[0].entryKey, dev.state.kept[1].entryKey);

    // With no signal, a report sent as it is can be completed before it ever left the phone: the office gets it
    // once, completed, and never the one it replaces.
    dev.state.mode = "down";
    await page.getByRole("button", { name: /Fuite groupe froid/ }).click();
    await page.getByLabel(en.day).fill(yesterday);
    await page.getByLabel(en.arrival).fill("14:00");
    await page.getByLabel(en.departure).fill("15:00");
    await page.getByLabel(en.work).fill("Second visit, joint replaced.");
    await page.getByLabel(en.photos).setInputFiles({ name: "piece.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64") });
    await page.locator(".thumbs img").waitFor();
    await page.getByRole("button", { name: en.send, exact: true }).click();
    assert.equal(await note.locator("p").first().innerText(), said("acceptance"));
    await page.getByRole("button", { name: en.sendAnyway }).click();
    const waits = page.locator("li.card").filter({ hasText: en.s_waiting });
    await waits.getByText(`${en.s_waiting} · ${en.lacksIn.replace("{list}", en.g_acceptance)}`, { exact: true }).waitFor();
    await waits.getByRole("button", { name: en.completeIt }).click();
    assert.deepEqual([await page.getByLabel(en.work).inputValue(), await page.locator(".thumbs img").count()], ["Second visit, joint replaced.", 1]);
    await page.getByLabel(en.signer).fill("C. Petit");
    await page.locator("canvas").scrollIntoViewIfNeeded();
    const pad = await page.locator("canvas").boundingBox();
    await page.mouse.move(pad.x + 20, pad.y + 20); await page.mouse.down(); await page.mouse.move(pad.x + 120, pad.y + 80, { steps: 5 }); await page.mouse.up();
    await page.getByRole("button", { name: en.send, exact: true }).click();
    // One entry waits, and it lacks nothing.
    await waits.getByText(en.s_waiting, { exact: true }).waitFor();
    assert.deepEqual([await waits.count(), dev.state.kept.length], [1, 2]);
    dev.state.mode = "ok";
    await waits.getByRole("button", { name: en.retry }).click();
    await waits.waitFor({ state: "detached" });
    await page.waitForTimeout(500);
    assert.deepEqual([dev.state.kept.length, dev.state.kept[2].report.workPerformed, dev.state.kept[2].report.signature.signed, !!dev.state.kept[2].signatureImage, dev.state.kept[2].photos.length], [3, "Second visit, joint replaced.", true, true, 1]);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await dev.close();
  }
});

// A phone keeps the page to open it with no signal, so after an update it can hold the earlier shell while it gets
// the new script: the words that script needs are not on the screen. It asks for the shell again, once.
test("a phone that holds the shell of an earlier version asks for it again once, and is never left reloading", { timeout: 60000 }, async () => {
  for (const [old, openings] of [[1, 2], [99, 2]]) {
    const dev = await device(), browser = await chromium.launch({ headless: true, channel: "chrome" });
    dev.state.oldShells = old;
    try {
      const page = await (await browser.newContext({ viewport: { width: 375, height: 812 }, locale: "fr-FR" })).newPage();
      await page.goto(dev.url);
      await page.getByRole("button", { name: /Fuite groupe froid/ }).waitFor();
      await page.waitForTimeout(1000);
      // Asked again once. If the shell is still the earlier one, the page works with what it has and does not ask forever.
      assert.equal(dev.state.openings, openings, `${old} earlier shell(s)`);
      assert.equal(await page.getByRole("button", { name: /Fuite groupe froid/ }).count(), 1);
    } finally {
      await browser.close();
      await dev.close();
    }
  }
});

// Review 72-B. A technician reads the page in their own language. A day written "2026-12-13" and a count written
// "déjà envoyé(s)" are how a machine writes; the page writes a day and a count as its language does.
for (const [lang, due, counts] of [
  ["fr", "À faire avant le 13 déc. 2026", ["1 déjà envoyé", "2 déjà envoyés", "5 déjà envoyés"]],
  ["en", "Due by Dec 13, 2026", ["1 already sent", "2 already sent", "5 already sent"]],
  ["es", null, ["1 ya enviado", "2 ya enviados", "5 ya enviados"]],
  // One, a few and many are three forms in Russian; the page has the two it needs and falls back for the rest.
  ["ru", null, ["1 уже отправлен", "2 уже отправлено", "5 уже отправлено"]],
  ["ja", null, ["1件送信済み", "2件送信済み", "5件送信済み"]],
])
  test(`a day and a count are written as the page's language writes them (${lang})`, { timeout: 60000 }, async () => {
    const words = technicianCopy(lang);
    const list = { ...jobs, jobs: [1, 2, 5].map((n, i) => ({ ...jobs.jobs[0], key: `d${i}`, reference: `OI-000${i + 1}`, title: `Visite ${i + 1}`, type: "preventive", priority: "", plannedAt: null, dueOn: "2026-12-13", reportsSent: n })) };
    const dev = await device(list, lang), browser = await chromium.launch({ headless: true, channel: "chrome" });
    try {
      const page = await (await browser.newContext({ viewport: { width: 375, height: 812 }, locale: "fr-FR" })).newPage();
      await page.goto(dev.url);
      await page.getByRole("button", { name: /Visite 1/ }).waitFor();
      const lines = (await page.locator("button.card span.mid").allInnerTexts()).map((l) => l.split(" · "));
      assert.deepEqual(lines.map((l) => [l[0], l.at(-1)]), counts.map((c, i) => [`OI-000${i + 1}`, c]));
      if (due) assert.deepEqual(lines.map((l) => l[1]), [due, due, due]);
      assert.ok(lines.every((l) => l[1].startsWith(`${words.due} `) && /2026/.test(l[1])), lines[0][1]);
      // Nowhere a day as the records write it, nor a plural left to the reader.
      assert.doesNotMatch(await page.locator("main").innerText(), /\d{4}-\d{2}-\d{2}|\(s\)/);
      if (lang !== "fr") return;
      // "Vos envois" names an entry by its work order and the day of the visit, written the same way.
      await page.getByRole("button", { name: /Visite 1/ }).click();
      await page.getByLabel(words.day).fill("2026-11-18");
      await page.getByLabel(words.arrival).fill("09:00");
      await page.getByLabel(words.departure).fill("10:00");
      await page.getByLabel(words.work).fill("Nettoyage des échangeurs.");
      await page.getByRole("button", { name: words.send }).click();
      await page.getByRole("button", { name: words.sendAnyway }).click();
      await page.locator("li.card strong").waitFor();
      assert.equal(await page.locator("li.card strong").innerText(), "OI-0001 · 18 nov. 2026");
      assert.doesNotMatch(await page.locator("main").innerText(), /\d{4}-\d{2}-\d{2}|\(s\)/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
      if (shots) { mkdirSync(shots, { recursive: true }); await page.screenshot({ path: `${shots}/technician-days-counts-fr-375.png`, fullPage: true }); }
    } finally {
      await browser.close();
      await dev.close();
    }
  });
