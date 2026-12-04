import * as technicians from "../db/repos/gmaoTechnicianLinks.js";
import * as blobs from "../db/blobs.js";
import * as manuals from "../db/repos/gmaoManuals.js";
import { technicianPageHtml, TECHNICIAN_APP_JS, TECHNICIAN_WORKER_JS, TECHNICIAN_CSP, TECHNICIAN_COOKIE_POLICY } from "../../shared/technicianPage.js";
import { chooseClientLocale, CLIENT_LOCALES } from "../../shared/clientPortal.js";

/**
 * The technician's page, on the same loopback listener as the client's page and apart from it in
 * everything else: its own links, its own paths (`/t/…`), its own content policy. This page runs
 * its own script, because it has to keep entries on the phone where there is no signal; the
 * client's page stays script-free. The script may only talk back to this page.
 *
 * A link belongs to the first phone that uses it. The phone's secret travels in a cookie the script
 * cannot read, scoped to this link's own path; only its hash is kept here. Showing the page hands
 * out nothing (a messaging app previewing the address must not take the link). On a link with no
 * phone, an exchange that presents no secret is answered with a secret and nothing else: no job,
 * no search, no entry read. The page repeats the request with the secret; that request makes the
 * link this phone's and is served. So data and entries only ever pass between this device and the
 * one phone that holds the link, an answer lost on a weak signal binds nothing and locks nobody
 * out, and a device that never returns the secret gets nothing however often it asks. Once a link
 * has its phone, any other device is answered exactly as an unknown link.
 */
/** "Send back the secret you were just given": no content, and the page knows to ask again. */
export const HANDSHAKE_STATUS = 428;
const DEVICE_COOKIE = "bzd";
const presentedDevice = (req) => new RegExp(`(?:^|;\\s*)${DEVICE_COOKIE}=([A-Za-z0-9_-]{43})(?:;|$)`).exec(String(req.headers?.cookie || ""))?.[1] || "";
// Six photos already reduced on the phone, as text: anything larger is not one of this page's entries.
export const MAX_ENTRY_BODY = 12 * 1024 * 1024;
export const MAX_POSTS_PER_MINUTE = 30;
const TYPES = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", json: "application/json; charset=utf-8" };

/**
 * `searchManuals(companyId, input)` is the owner's own search of imported documents; the default
 * compares words, and the app passes the one that also compares meaning.
 */
export function createTechnicianRoutes({ send, refuse, missed, onAccess = () => {}, log = console, freeBytes = blobs.freeBytes, searchManuals = (companyId, input) => manuals.searchByMeaning(companyId, input) }) {
  let posts = [];
  const CSP = { "Content-Security-Policy": TECHNICIAN_CSP };

  /** Answers one request under `/t/`. Returns the status, for tests. */
  return async function handle(req, res, now = Date.now()) {
    const [path, search = ""] = String(req.url || "").split("?"),
      match = /^\/t\/([A-Za-z0-9_-]{43})(?:\/([a-z.]*))?$/.exec(path),
      link = match ? technicians.resolve(match[1], now) : null;
    // Unknown, expired and revoked links answer alike, and only they are counted and slowed.
    if (!link) return missed(res, now);
    const presented = presentedDevice(req);
    const other = () => { technicians.noteOtherDevice(link, now); onAccess(link); return missed(res, now); };
    if (link.bound) { if (!technicians.sameDevice(link, presented)) return other(); }
    // A link with no phone becomes the phone's when it sends back the secret it was given: an
    // answer lost on the way binds nothing, and the same phone simply asks again.
    else if (presented) { if (!technicians.bindDevice(link, presented, now)) return other(); link.bound = true; onAccess(link); }
    let H = CSP;
    const json = (res, status, body) => send(res, status, TYPES.json, JSON.stringify(body), H);
    // Lax, not Strict: the technician taps the link in a mail or a message, and that first
    // navigation from another site must carry the cookie or their own phone would look like a stranger.
    // Requests that change anything are never sent cross-site with it.
    const cookie = (secret) => {
      const https = String(req.headers?.["x-forwarded-proto"] || "").split(",")[0].trim() === "https";
      return `${DEVICE_COOKIE}=${secret}; Path=/t/${match[1]}/; Max-Age=${366 * 86400}; ${TECHNICIAN_COOKIE_POLICY}${https ? "; Secure" : ""}`;
    };
    // An exchange with the phone that has the link gives it its own secret again, which renews it.
    // On a link with no phone, the exchange hands out a secret and stops there: whoever asked is
    // told to come back with it, and nothing of the link's work is read or written before they do.
    const take = () => {
      if (link.bound) { H = { ...CSP, "Set-Cookie": cookie(presented) }; return true; }
      H = { ...CSP, "Set-Cookie": cookie(technicians.newDeviceSecret()), "X-Link-Phone": "new" };
      return false;
    };
    const handshake = (head = false) => (send(res, HANDSHAKE_STATUS, TYPES.json, head ? "" : JSON.stringify({ status: "phone" }), H), HANDSHAKE_STATUS);
    if (req.method === "POST" && match[2] === "manuals") {
      // A question about the machine of one of this technician's jobs, answered with passages of
      // the documents the owner imported for that model, each with its page. Nothing is generated.
      if (!/^application\/json\b/i.test(String(req.headers?.["content-type"] || ""))) return refuse(res), 404;
      posts = posts.filter((p) => now - p.at < 60000);
      if (posts.filter((p) => p.link === link.id).length >= MAX_POSTS_PER_MINUTE) return json(res, 429, { status: "later" }), 429;
      posts.push({ link: link.id, at: now });
      // Before a byte of the body is read.
      if (!take()) return handshake();
      let size = 0; const parts = [];
      for await (const chunk of req) { size += chunk.length; if (size > 4096) return json(res, 413, { status: "rejected", code: "too_large" }), 413; parts.push(Buffer.from(chunk)); }
      let input;
      try { input = JSON.parse(Buffer.concat(parts).toString("utf8")); } catch { input = null; }
      const job = input && typeof input === "object" ? technicians.jobAsset(link, String(input.job || "")) : null, question = String(input?.q || "").trim().slice(0, 300);
      if (!job) return json(res, 422, { status: "rejected", code: "not_assigned" }), 422;
      if (!job.assetId) return json(res, 200, { results: [], reason: "no_document" }), 200;
      if (question.length < 2) return json(res, 422, { status: "rejected", code: "invalid" }), 422;
      try {
        const out = await searchManuals(link.companyId, { question, assetId: job.assetId, limit: 5 });
        // The phone gets the lines and where they are; the file itself stays on the owner's device.
        return json(res, 200, { results: out.results.map((r) => ({ title: r.title, page: r.page, pageCount: r.pageCount, excerpt: r.excerpt })), reason: out.reason || "" }), 200;
      } catch (error) { log.warn?.("[technician-portal]", error?.message); return json(res, 500, { status: "later" }), 500; }
    }
    if (req.method === "POST") {
      if (match[2] !== "entry" || !/^application\/json\b/i.test(String(req.headers?.["content-type"] || ""))) return refuse(res), 404;
      posts = posts.filter((p) => now - p.at < 60000);
      if (posts.filter((p) => p.link === link.id).length >= MAX_POSTS_PER_MINUTE) return json(res, 429, { status: "later" }), 429;
      posts.push({ link: link.id, at: now });
      // Before a byte of the body is read.
      if (!take()) return handshake();
      // Checked before a byte of the body is read: on a nearly full disk nothing more is taken, and the owner is told.
      if (freeBytes() < technicians.MIN_FREE_BYTES) { technicians.noteRefusal(link, "space", now); onAccess(link); return json(res, 507, { status: "later" }), 507; }
      if (Number(req.headers?.["content-length"]) > MAX_ENTRY_BODY) return json(res, 413, { status: "rejected", code: "too_large" }), 413;
      let size = 0; const parts = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > MAX_ENTRY_BODY) return json(res, 413, { status: "rejected", code: "too_large" }), 413;
        parts.push(Buffer.from(chunk));
      }
      let input;
      try { input = JSON.parse(Buffer.concat(parts).toString("utf8")); } catch { input = null; }
      if (!input || typeof input !== "object" || Array.isArray(input)) return json(res, 422, { status: "rejected", code: "invalid" }), 422;
      try {
        const out = technicians.submit(link, input, now);
        if (out.status === "received") onAccess(link);
        return json(res, 200, out), 200;
      } catch (error) {
        // A coded refusal is final for that entry; anything else is this device's fault and the phone keeps the entry.
        if (!error?.code) { log.warn?.("[technician-portal]", error?.message); return json(res, 500, { status: "later" }), 500; }
        if (error.code === "held") onAccess(link);
        const status = ["too_many", "held"].includes(error.code) ? 429 : 422;
        return json(res, status, status === 429 ? { status: "later" } : { status: "rejected", code: error.code }), status;
      }
    }
    if (!["GET", "HEAD"].includes(req.method)) return refuse(res), 404;
    const head = req.method === "HEAD";
    if (match[2] === undefined) return send(res, 308, "text/plain; charset=utf-8", "", { ...H, Location: `/t/${match[1]}/` }), 308;
    if (match[2] === "") {
      const asked = String(new URLSearchParams(search).get("lang") || "").toLowerCase(), chosen = CLIENT_LOCALES.includes(asked) ? asked : "",
        locale = chooseClientLocale(chosen, req.headers?.["accept-language"]);
      if (!head) { technicians.recordAccess(link, now); onAccess(link); }
      return send(res, 200, TYPES.html, head ? "" : technicianPageHtml(locale, { chosen }), H), 200;
    }
    if (match[2] === "app.js") return send(res, 200, TYPES.js, head ? "" : TECHNICIAN_APP_JS, H), 200;
    // The worker may only control this link's own pages.
    if (match[2] === "sw.js") return send(res, 200, TYPES.js, head ? "" : TECHNICIAN_WORKER_JS, { ...H, "Service-Worker-Allowed": `/t/${match[1]}/` }), 200;
    if (match[2] === "jobs" && !take()) return handshake(head);
    if (match[2] === "jobs") return send(res, 200, TYPES.json, head ? "" : JSON.stringify(technicians.jobs(link, now)), H), 200;
    return refuse(res), 404;
  };
}
