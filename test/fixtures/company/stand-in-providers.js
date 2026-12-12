import http from "node:http";
import crypto from "node:crypto";
import { connectorFetch } from "../../../src/main/connectors/http.js";
import { assertMailReadRequest } from "../../../src/shared/mailIntake.js";

/**
 * Stand-ins for the four providers the maintenance road talks to: Gmail (mail in), SendGrid (mail out), Twilio
 * (SMS out) and Google Calendar. One server, on 127.0.0.1 only, that answers each provider's paths the way the
 * provider does for the calls the product makes, keeps every request it received, and can be told to refuse a
 * call or to lose an answer. Its credentials are made up when it starts and exist nowhere else.
 *
 * `request` is the last hop: it takes the request the product built for the real provider, holds it to the rule
 * the app's main process holds it to (https, the provider's own host for that kind of account, mail read-only),
 * signs it as main does (Basic for Twilio, Bearer otherwise, the idempotency key), and sends it to this machine
 * instead. The real host is never contacted. Every answer says `standIn: true`, which the product keeps with what
 * it records, so a rehearsal is never read as a delivery.
 */
export const PROVIDER_HOSTS = Object.freeze({
  gmail: ["gmail.googleapis.com"],
  sendgrid: ["api.sendgrid.com"],
  twilio: ["api.twilio.com"],
  google_calendar: ["www.googleapis.com"],
});
const b64url = (text) => Buffer.from(text, "utf8").toString("base64url");
const secret = () => crypto.randomBytes(16).toString("hex");

export async function startStandIns() {
  const tokens = { gmail: secret(), sendgrid: secret(), twilio: secret(), google_calendar: secret() };
  const twilioAccount = `AC${secret()}`;
  const state = { requests: [], inbox: [], mails: [], sms: [], events: new Map(), plans: {} };
  let base = "";
  const gmailShape = (m) => ({
    id: m.id, threadId: m.id, labelIds: ["INBOX"], internalDate: String(m.internalDate),
    payload: {
      mimeType: "multipart/alternative",
      headers: [{ name: "Subject", value: m.subject }, { name: "From", value: m.from }, { name: "To", value: m.to }],
      parts: [{ mimeType: "text/plain", filename: "", body: { size: Buffer.byteLength(m.text), data: b64url(m.text) } }],
    },
  });
  const answer = {
    gmail(req, path, url) {
      if (req.method !== "GET") return [405, { error: { message: "This stand-in mailbox is read-only." } }];
      if (path === "/gmail/v1/users/me/messages") {
        const q = url.searchParams.get("q") || "";
        const after = Number(/after:(\d+)/.exec(q)?.[1] || 0) * 1000, before = Number(/before:(\d+)/.exec(q)?.[1] || 0) * 1000 || Infinity;
        const found = state.inbox.filter((m) => m.internalDate >= after && m.internalDate <= before);
        return [200, { messages: found.map((m) => ({ id: m.id, threadId: m.id })), resultSizeEstimate: found.length }];
      }
      const one = /^\/gmail\/v1\/users\/me\/messages\/([^/]+)$/.exec(path), m = one && state.inbox.find((x) => x.id === decodeURIComponent(one[1]));
      return m ? [200, gmailShape(m)] : [404, { error: { message: "Not Found" } }];
    },
    sendgrid(req, path, _url, body) {
      if (req.method !== "POST" || path !== "/v3/mail/send") return [404, { errors: [{ message: "Not Found" }] }];
      let p;
      try { p = JSON.parse(body); } catch { return [400, { errors: [{ message: "Bad JSON" }] }]; }
      const to = p.personalizations?.[0]?.to?.[0]?.email, from = p.from?.email, text = p.content?.[0]?.value;
      if (!to || !from || !p.subject || !text) return [400, { errors: [{ message: "A message needs a recipient, a sender, a subject and a text." }] }];
      state.mails.push({ to, from, subject: p.subject, text, outboxId: p.custom_args?.bonzai_outbox_id || null, attachments: (p.attachments || []).length });
      return [202, undefined, { "x-message-id": `standin-mail-${state.mails.length}` }];
    },
    twilio(req, path, _url, body) {
      const m = /^\/2010-04-01\/Accounts\/([^/]+)\/Messages\.json$/.exec(path);
      if (req.method !== "POST" || !m || m[1] !== twilioAccount) return [404, { message: "Not Found" }];
      const form = new URLSearchParams(body), To = form.get("To"), From = form.get("From"), Body = form.get("Body");
      if (!To || !From || !Body) return [400, { message: "A message needs To, From and Body." }];
      state.sms.push({ to: To, from: From, text: Body });
      return [201, { sid: `SM${secret()}`, status: "queued", to: To, from: From }];
    },
    google_calendar(req, path, url, body) {
      const m = /^\/calendar\/v3\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/.exec(path);
      if (!m) return [404, { error: { code: 404, message: "Not Found" } }];
      const calendar = decodeURIComponent(m[1]), quiet = url.searchParams.get("sendUpdates") === "none";
      let p = {};
      if (body) { try { p = JSON.parse(body); } catch { return [400, { error: { code: 400, message: "Bad JSON" } }]; } }
      const key = (id) => `${calendar}/${id}`, shown = (e) => ({ kind: "calendar#event", id: e.id, status: e.status, summary: e.summary, location: e.location, description: e.description, start: e.start, end: e.end });
      if (req.method === "POST" && !m[2]) {
        if (!p.id || !p.start?.dateTime || !p.end?.dateTime) return [400, { error: { code: 400, message: "An event needs an identifier and its times." } }];
        // An identifier stays taken once used, cancelled or not, as on the real calendar.
        if (state.events.has(key(p.id))) return [409, { error: { code: 409, message: "The requested identifier already exists." } }];
        const e = { ...p, status: "confirmed", calendar, quiet, attendees: p.attendees || [] };
        state.events.set(key(p.id), e);
        return [200, shown(e)];
      }
      const e = m[2] && state.events.get(key(m[2]));
      if (req.method === "PATCH" && m[2]) {
        if (!e || e.status === "cancelled") return [404, { error: { code: 404, message: "Not Found" } }];
        Object.assign(e, p, { id: e.id, status: "confirmed", quiet: e.quiet && quiet });
        return [200, shown(e)];
      }
      if (req.method === "DELETE" && m[2]) {
        if (!e) return [404, { error: { code: 404, message: "Not Found" } }];
        if (e.status === "cancelled") return [410, { error: { code: 410, message: "Resource has been deleted" } }];
        e.status = "cancelled";
        return [204, undefined];
      }
      return [405, { error: { code: 405, message: "Method not allowed" } }];
    },
  };
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const url = new URL(req.url, base), [, host, ...rest] = url.pathname.split("/"), path = `/${rest.join("/")}`, body = Buffer.concat(chunks).toString("utf8");
      const kind = Object.keys(PROVIDER_HOSTS).find((k) => PROVIDER_HOSTS[k].includes(host));
      const seen = { at: Date.now(), kind: kind || null, method: req.method, host, path, query: url.search, auth: String(req.headers.authorization || "").split(" ")[0] || "none", idempotencyKey: req.headers["idempotency-key"] || null, body };
      const send = (status, data, headers = {}) => {
        seen.status = status;
        // The answer as it went back: what the product was given to work with.
        seen.answer = { ...(data === undefined ? {} : { data }), ...(Object.keys(headers).length ? { headers } : {}) };
        state.requests.push(seen);
        res.writeHead(status, { "Content-Type": "application/json", ...headers });
        res.end(data === undefined ? "" : JSON.stringify(data));
      };
      if (!kind) return send(404, { message: "No such provider here." });
      const expected = kind === "twilio" ? `Basic ${Buffer.from(`${twilioAccount}:${tokens.twilio}`).toString("base64")}` : `Bearer ${tokens[kind]}`;
      if (req.headers.authorization !== expected) return send(401, { message: "Unauthorized" });
      // What the test asked of the next call to this provider: refuse it, or take it and lose the answer.
      const plan = state.plans[kind]?.shift();
      if (plan && !plan.lost) return send(plan.status, { error: { code: plan.status, message: "Stand-in refusal" }, message: "Stand-in refusal" });
      const [status, data, headers] = answer[kind](req, path, url, body);
      if (plan?.lost) return send(plan.status, { error: { code: plan.status, message: "Stand-in lost answer" }, message: "Stand-in lost answer" });
      return send(status, data, headers);
    });
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  base = `http://127.0.0.1:${server.address().port}`;

  /** The last hop, as main's `performConnectorRequest` makes it, pointed at this machine. */
  async function request({ connectorKind: kind, accountIdentifier, url, method = "GET", headers = {}, body, idempotencyKey } = {}) {
    const target = new URL(url);
    if (target.protocol !== "https:" || !(PROVIDER_HOSTS[kind] || []).includes(target.hostname)) throw new Error(`Connector host is not allowed for ${kind}: ${target.hostname}`);
    if (kind === "gmail") assertMailReadRequest(kind, target.href, method, body);
    const safe = Object.fromEntries(Object.entries(headers).filter(([name]) => !["authorization", "host", "idempotency-key"].includes(name.toLowerCase())));
    const auth = kind === "twilio" ? { Authorization: `Basic ${Buffer.from(`${accountIdentifier}:${tokens.twilio}`).toString("base64")}` } : { Authorization: `Bearer ${tokens[kind]}` };
    const response = await connectorFetch(`${base}/${target.hostname}${target.pathname}${target.search}`, {
      method,
      headers: { Accept: "application/json", ...safe, ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}), ...auth },
      body: body == null ? undefined : body,
    });
    const text = await response.text();
    let data;
    try { data = text ? JSON.parse(text) : {}; } catch { data = { text }; }
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}: ${data?.errors?.[0]?.detail || data?.error?.message || data?.message || `Connector request failed (${response.status})`}`);
      error.status = response.status;
      throw error;
    }
    return { ok: true, status: response.status, data, standIn: true, headers: { "x-message-id": response.headers.get("x-message-id"), "x-request-id": response.headers.get("x-request-id") || response.headers.get("request-id") } };
  }
  return {
    base, state, request, twilioAccount,
    /** A message arrives in the stand-in mailbox. */
    deliver(mail) { const m = { id: `standin-msg-${state.inbox.length + 1}`, internalDate: Date.now(), ...mail }; state.inbox.push(m); return m; },
    /** The next call to `kind` is refused with `status`; with `lost`, it is carried out and its answer is not. */
    plan(kind, status, { lost = false } = {}) { (state.plans[kind] ||= []).push({ status, lost }); },
    of: (kind) => state.requests.filter((r) => r.kind === kind),
    stop: () => new Promise((resolve) => server.close(resolve)),
  };
}
