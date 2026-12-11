import "./helpers/local-host.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { chromium } from "playwright";
import { technicianPageHtml, technicianCopy, TECHNICIAN_APP_JS, TECHNICIAN_WORKER_JS, TECHNICIAN_CSP, TECHNICIAN_COOKIE_POLICY } from "../src/shared/technicianPage.js";

/**
 * The phone side of a field link, in a real browser, against a stand-in for the owner's device that
 * speaks the same contract (the device's own side is covered by the technician-page fixture).
 * What matters here is what a technician lives through in a plant room: no signal, a reload, the
 * signal back, an answer lost on the way, a refusal, a link that ended.
 */
const token = "A".repeat(43), base = `/t/${token}/`, t = technicianCopy("fr");
const jobs = { technician: "A. Martin", provider: "Atelier Froid", generatedAt: 0, jobs: [
  { key: "w1", reference: "OI-0001", type: "corrective", priority: "P1", title: "Fuite groupe froid", description: "Localisation : local technique R+2\nAppareil : groupe froid\nDemande : fuite au sol", site: "SITE NORD", address: "1 rue des Essais", location: "", contact: "", equipment: "GF-1", plannedAt: null, dueOn: null, checklist: ["Pressions relevées"], reportsSent: 0 },
] };

// Like the real device: a link with no phone answers a request without the secret with the secret
// and nothing else (428); the request that brings it back is served. `cookies: false` is a device
// whose browser never keeps it.
const SECRET = "s".repeat(43);
function device() {
  const state = { mode: "ok", kept: [], posts: 0, handshakes: 0, cookies: true, served: 0 };
  const server = http.createServer(async (req, res) => {
    const path = req.url.split("?")[0], name = path.startsWith(base) ? path.slice(base.length) : null;
    const send = (status, type, body) => { res.writeHead(status, { "Content-Security-Policy": TECHNICIAN_CSP, "Cache-Control": "no-store", "Content-Type": type }); res.end(body); };
    if (name == null || state.mode === "ended") return send(404, "text/plain", "no");
    if (name === "") return send(200, "text/html; charset=utf-8", technicianPageHtml("fr"));
    if (name === "app.js") return send(200, "text/javascript", TECHNICIAN_APP_JS);
    if (name === "sw.js") return send(200, "text/javascript", TECHNICIAN_WORKER_JS);
    if ((name === "jobs" || name === "entry") && !String(req.headers.cookie || "").includes(`bzd=${SECRET}`)) {
      state.handshakes++;
      res.writeHead(428, { "Content-Security-Policy": TECHNICIAN_CSP, "Cache-Control": "no-store", "Content-Type": "application/json", "X-Link-Phone": "new", "Set-Cookie": `bzd=${state.cookies ? SECRET : "x".repeat(43)}; Path=${base}; Max-Age=3600; ${TECHNICIAN_COOKIE_POLICY}` });
      return res.end('{"status":"phone"}');
    }
    if (name === "jobs") { state.served++; return send(200, "application/json", JSON.stringify(jobs)); }
    if (name === "entry" && req.method === "POST") {
      let body = ""; for await (const chunk of req) body += chunk;
      const input = JSON.parse(body); state.posts++;
      if (state.mode === "refuse") return send(422, "application/json", JSON.stringify({ status: "rejected", code: "not_assigned" }));
      const known = state.kept.some((e) => e.entryKey === input.entryKey);
      if (!known) state.kept.push(input);
      // The entry is kept, but its answer never reaches the phone.
      if (state.mode === "lost") return req.socket.destroy();
      return send(200, "application/json", JSON.stringify({ status: known ? "duplicate" : "received" }));
    }
    send(404, "text/plain", "no");
  });
  return new Promise((done) => server.listen(0, "127.0.0.1", () => done({ state, url: `http://localhost:${server.address().port}${base}`, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) })));
}

test("a report typed with no signal survives a reload and reaches the device once", { timeout: 120000 }, async () => {
  const dev = await device(), browser = await chromium.launch({ headless: true, channel: "chrome" });
  try {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, locale: "fr-FR" }), page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text())) errors.push(m.text()); });
    await page.goto(dev.url);
    await page.getByRole("button", { name: /Fuite groupe froid/ }).waitFor();
    assert.equal(await page.locator("#who").textContent(), "Atelier Froid · A. Martin");
    // Nothing overflows a phone's width.
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => new Promise((r) => (navigator.serviceWorker.controller ? r() : navigator.serviceWorker.addEventListener("controllerchange", r)))));

    const fill = async (work) => {
      await page.getByRole("button", { name: /Fuite groupe froid/ }).click();
      await page.getByLabel(t.arrival).fill("09:00");
      await page.getByLabel(t.departure).fill("11:30");
      await page.getByLabel(t.work).fill(work);
      await page.getByLabel("Pressions relevées").check();
    };
    // In the plant room: no signal.
    await context.setOffline(true);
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
    await page.getByText(t.kept).waitFor();
    assert.equal(await page.getByText(t.s_waiting).count(), 1);
    assert.equal(dev.state.kept.length, 0);
    // The page and the waiting entry are still there after the phone reloads it without signal.
    await page.reload();
    await page.getByText(t.s_waiting).waitFor();

    // Back upstairs: the entry goes by itself, once, and says so.
    await context.setOffline(false);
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

test("the link gives its work only to the phone that returns its secret, and a queued report survives that", { timeout: 60000 }, async () => {
  const dev = await device(), browser = await chromium.launch({ headless: true, channel: "chrome" });
  try {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, locale: "fr-FR" }), page = await context.newPage();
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
    await context.setOffline(true);
    await page.getByRole("button", { name: /Fuite groupe froid/ }).click();
    await page.getByLabel(t.arrival).fill("09:00");
    await page.getByLabel(t.departure).fill("10:00");
    await page.getByLabel(t.work).fill("Purge du circuit.");
    await page.getByRole("button", { name: t.send }).click();
    await page.getByText(t.kept).waitFor();
    await context.clearCookies();
    await context.setOffline(false);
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
