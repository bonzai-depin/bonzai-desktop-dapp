import http from "node:http";
import * as links from "../db/repos/gmaoClientLinks.js";
import * as technicianLinks from "../db/repos/gmaoTechnicianLinks.js";
import { createTechnicianRoutes } from "./technicianPortal.js";
import { exportClientView } from "../db/repos/gmaoClientPortal.js";
import { publishedPage } from "../db/repos/gmaoClientReports.js";
import * as approvals from "../db/repos/gmaoQuoteApprovals.js";
import { clientPortalHtml, chooseClientLocale, answerClientQuestion, CLIENT_LOCALES } from "../../shared/clientPortal.js";

/**
 * Serves a client its own view through a revocable link. The listener binds to
 * this computer only: it is reachable from outside solely through the tunnel
 * or reverse proxy the owner sets up, and it runs only while a link is usable.
 */
const HEADERS = {
  "Cache-Control": "no-store",
  // The page posts only back to itself: a question about the client's own work, or a request where the owner allowed one.
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
};
const FILES = { "planning.csv": "planningCsv", "interventions.csv": "workOrdersCsv", "suivi.xlsx": "workbook", "planning.ics": "calendar" };
const MAX_MISSES = 30, WINDOW = 60000, MAX_BODY = 8192, MAX_ASKS = 20;
/**
 * How long a request may take. A page or a small form is quick or is not one of ours. A report
 * with photos is a few megabytes sent from a cellar or a roof: it gets a quarter of an hour as a
 * whole, as long as bytes keep arriving. Only a usable technician link ever reads such a body.
 */
export const PORTAL_TIMEOUTS = Object.freeze({ headers: 10000, request: 15000, upload: 15 * 60000, idle: 60000 });
const ENTRY_PATH = /^\/t\/[A-Za-z0-9_-]{43}\/entry(?:\?|$)/;

async function workbookBytes(file) {
  const XLSX = await import("xlsx"), book = XLSX.utils.book_new();
  for (const sheet of file.sheets) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(sheet.rows), sheet.name.slice(0, 31));
  return XLSX.write(book, { type: "buffer", bookType: "xlsx", compression: true });
}

export function createClientPortal({ onAccess = () => {}, log = console, timeouts = {}, freeBytes, searchManuals } = {}) {
  const T = { ...PORTAL_TIMEOUTS, ...timeouts };
  let server = null, port = null, timer = null, misses = [], asks = [];
  const send = (res, status, type, body, extra = {}) => {
    res.writeHead(status, { ...HEADERS, "Content-Type": type, "Content-Length": Buffer.byteLength(body), ...extra });
    res.end(body);
  };
  // One answer for every refusal: an unknown, expired or revoked link cannot be told apart.
  const refuse = (res, status = 404) => send(res, status, "text/plain; charset=utf-8", status === 429 ? "Trop de tentatives.\n" : "Lien inconnu ou expiré.\n");

  /**
   * A request that names no usable link. Only these are counted and slowed: a link is a 256-bit
   * secret, so the count stops no guess that could succeed, and behind a tunnel every visitor
   * shares one address. A usable link is therefore answered whatever strangers are sending.
   */
  const missed = (res, now) => {
    misses = misses.filter((t) => now - t < WINDOW);
    if (misses.length >= MAX_MISSES) return refuse(res, 429), 429;
    misses.push(now);
    return refuse(res), 404;
  };

  // A technician's page has its own links, paths and content policy; only the listener and the limit on unknown links are shared.
  const technician = createTechnicianRoutes({ send, refuse, missed, onAccess, log, ...(freeBytes ? { freeBytes } : {}), ...(searchManuals ? { searchManuals } : {}) });

  // Sent quotes are shown only through a link the owner allowed to approve them.
  const quotesFor = (link, now) => (link.canApprove ? approvals.openQuotes(link.companyId, link.clientId, now) : null);
  /** Answers one request. Returns the status, for tests. */
  async function handle(req, res, now = Date.now()) {
    try {
      if (String(req.url || "").startsWith("/t/")) return await technician(req, res, now);
      if (req.method === "POST") return await submit(req, res, now);
      if (!["GET", "HEAD"].includes(req.method)) return refuse(res, 404), 404;
      const match = /^\/c\/([A-Za-z0-9_-]{43})(?:\/([a-z0-9.-]*))?$/.exec(String(req.url || "").split("?")[0]),
        link = match ? links.resolve(match[1], now) : null,
        // A monthly report is served only once the owner published it for this client, exactly as approved.
        month = /^report-(\d{4}-\d{2})\.html$/.exec(match?.[2] || ""),
        report = link && month ? publishedPage(link.companyId, link.clientId, month[1]) : null;
      if (!link) return missed(res, now);
      if (match[2] && !FILES[match[2]] && !report) return refuse(res), 404;
      if (report) {
        if (req.method === "GET") { links.recordAccess(link, match[2], now); onAccess(link); }
        return send(res, 200, "text/html; charset=utf-8", req.method === "HEAD" ? "" : report), 200;
      }
      // Relative download links need the trailing slash.
      if (match[2] === undefined) return send(res, 308, "text/plain; charset=utf-8", "", { Location: `/c/${match[1]}/` }), 308;
      // The visitor's own choice on the page, then what their browser prefers.
      const query = new URLSearchParams(String(req.url || "").split("?")[1] || ""), asked = String(query.get("lang") || "").toLowerCase(), chosen = CLIENT_LOCALES.includes(asked) ? asked : "",
        locale = chooseClientLocale(chosen, req.headers?.["accept-language"]),
        out = exportClientView(link.companyId, link.clientId, { locale });
      if (!match[2]) {
        const body = clientPortalHtml(out.view, locale, { downloads: true, request: link.canRequest, sent: query.get("sent") === "1", languages: true, chosen, ask: true, quotes: quotesFor(link, now), approved: query.get("approved") === "1", notice: query.get("notice") || "" });
        if (req.method === "GET") { links.recordAccess(link, "page", now); onAccess(link); }
        // Only a link allowed to submit may post, and only back to itself.
        return send(res, 200, "text/html; charset=utf-8", req.method === "HEAD" ? "" : body), 200;
      }
      const file = out.files[FILES[match[2]]],
        body = file.sheets ? await workbookBytes(file) : Buffer.from(file.ics ?? file.csv, "utf8"),
        type = file.sheets ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : file.ics ? "text/calendar; charset=utf-8" : "text/csv; charset=utf-8";
      if (req.method === "GET") { links.recordAccess(link, match[2], now); onAccess(link); }
      return send(res, 200, type, req.method === "HEAD" ? "" : body, { "Content-Disposition": `attachment; filename="${match[2]}"` }), 200;
    } catch (error) {
      log.warn?.("[client-portal]", error?.message);
      if (!res.headersSent) refuse(res);
      return 404;
    }
  }
  /**
   * A request typed by a client on a link the owner allowed to submit. Untrusted input: a small
   * form body, nothing else; it is stored for the owner and changes nothing by itself. Every
   * refusal looks the same from outside.
   */
  async function submit(req, res, now) {
    const match = /^\/c\/([A-Za-z0-9_-]{43})\/(request|ask|approve)$/.exec(String(req.url || "").split("?")[0]),
      link = match ? links.resolve(match[1], now) : null;
    if (!link) return missed(res, now);
    if ((match[2] === "request" && !link.canRequest) || (match[2] === "approve" && !link.canApprove) || !/^application\/x-www-form-urlencoded\b/i.test(String(req.headers?.["content-type"] || ""))) return refuse(res), 404;
    let size = 0; const parts = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY) return refuse(res), 404;
      parts.push(Buffer.from(chunk));
    }
    const form = new URLSearchParams(Buffer.concat(parts).toString("utf8"));
    const lang = CLIENT_LOCALES.includes(form.get("lang")) ? `&lang=${form.get("lang")}` : "";
    // A usable link's form that was not kept comes back to its page with a plain reason.
    const back = (state) => (send(res, 303, "text/plain; charset=utf-8", "", { Location: `/c/${match[1]}/?notice=${state}${lang}` }), 303);
    if (match[2] === "ask") {
      asks = asks.filter((x) => now - x.at < WINDOW);
      if (asks.filter((x) => x.link === link.id).length >= MAX_ASKS) return refuse(res, 429), 429;
      asks.push({ link: link.id, at: now });
      // A question is answered from the client's own view by fixed patterns. It is not stored,
      // not logged and never read by a model; only the fact that one was asked is recorded.
      const asked = String(form.get("lang") || "").toLowerCase(), chosen = CLIENT_LOCALES.includes(asked) ? asked : "",
        locale = chooseClientLocale(chosen, req.headers?.["accept-language"]),
        out = exportClientView(link.companyId, link.clientId, { locale }),
        answer = answerClientQuestion(out.view, form.get("q"), locale);
      links.recordAccess(link, "question", now); onAccess(link);
      return send(res, 200, "text/html; charset=utf-8", clientPortalHtml(out.view, locale, { downloads: true, request: link.canRequest, languages: true, chosen, ask: true, answer, quotes: quotesFor(link, now) })), 200;
    }
    if (match[2] === "approve") {
      // An agreement to a quote: a statement kept for the owner. It accepts nothing by itself.
      const given = approvals.submitApproval(link, { quote: form.get("quote"), name: form.get("name"), agree: form.get("agree") === "1" }, now);
      if (!given) return refuse(res), 404;
      if (given.refused) return back(given.refused);
      onAccess(link);
      return send(res, 303, "text/plain; charset=utf-8", "", { Location: `/c/${match[1]}/?approved=1${lang}` }), 303;
    }
    const saved = links.submitRequest(link, { subject: form.get("subject"), details: form.get("details"), site: form.get("site") }, now);
    if (!saved) return refuse(res), 404;
    if (saved.refused) return back(saved.refused);
    onAccess(link);
    return send(res, 303, "text/plain; charset=utf-8", "", { Location: `/c/${match[1]}/?sent=1${lang}` }), 303;
  }
  const stop = () => new Promise((done) => {
    if (!server) return done();
    const old = server; server = null; port = null;
    old.close(() => done()); old.closeAllConnections?.();
  });
  /** Starts, moves or stops the listener to match the usable links. */
  async function sync() {
    const wanted = links.activeCount() + technicianLinks.activeCount() > 0 ? links.portalSettings().port : null;
    if (wanted === port) return status();
    await stop();
    if (wanted) {
      await new Promise((done) => {
        // The listener's own limit is the upload's; every other request is held to the short one below.
        const next = http.createServer({ requestTimeout: T.upload, headersTimeout: Math.min(T.headers, T.upload), connectionsCheckingInterval: Math.min(30000, T.request), maxHeaderSize: 8192 }, (req, res) => {
          if (req.method === "POST" && ENTRY_PATH.test(String(req.url || ""))) {
            // An upload that stops sending is dropped; the phone keeps the entry and sends it again.
            req.socket.setTimeout(T.idle, () => req.destroy());
          } else {
            req.socket.setTimeout(0);
            const cut = setTimeout(() => req.destroy(), T.request);
            res.once("close", () => clearTimeout(cut));
          }
          handle(req, res);
        });
        next.once("error", (error) => { log.warn?.("[client-portal] listen:", error?.message); lastError = error?.code || "ERROR"; done(); });
        // Loopback only: nothing on the network reaches this port directly.
        next.listen(wanted, "127.0.0.1", () => { server = next; port = wanted; lastError = null; done(); });
      });
    }
    if (!timer) { timer = setInterval(() => { sync().catch(() => {}); }, 300000); timer.unref?.(); }
    return status();
  }
  let lastError = null;
  const status = () => ({ listening: !!server, port, address: server ? `http://127.0.0.1:${port}` : null, error: lastError, ...links.portalSettings(), activeLinks: links.activeCount(), activeTechnicianLinks: technicianLinks.activeCount() });
  return { handle, sync, stop: async () => { clearInterval(timer); timer = null; await stop(); }, status };
}
