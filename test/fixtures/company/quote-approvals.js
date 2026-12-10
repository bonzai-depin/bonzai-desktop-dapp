import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as gmao from "../../../src/main/db/repos/gmao.js";
import * as ops from "../../../src/main/db/repos/gmaoOperations.js";
import * as links from "../../../src/main/db/repos/gmaoClientLinks.js";
import * as approvals from "../../../src/main/db/repos/gmaoQuoteApprovals.js";
import * as register from "../../../src/main/db/repos/companyRegister.js";
import * as audit from "../../../src/main/db/repos/audit.js";
import { brief } from "../../../src/main/db/repos/gmaoBrief.js";
import { createClientPortal } from "../../../src/main/gmao/clientPortalServer.js";
import { CLIENT_LOCALES } from "../../../src/shared/clientPortal.js";
import { makeCharter } from "../../../src/services/company/charter.js";

const { db } = get();
const id = "approve", now = Date.parse("2026-11-18T09:00:00Z");
companies.save({ ...makeCharter({ name: "Atelier Froid", mission: "Maintain client sites" }), id, name: "Atelier Froid", status: "active", roles: { CEO: { companion: "a" } } });
const acme = ops.saveClient(id, { name: "ACME", email: "contact@acme.example" }), beta = ops.saveClient(id, { name: "BETA" });
const north = gmao.saveSite(id, { name: "SITE NORD", trigram: "NRD", clientId: acme.id }), east = gmao.saveSite(id, { name: "SITE EST", trigram: "EST", clientId: beta.id });
const order = gmao.createWorkOrder(id, { siteId: north.id, title: "Remplacement compresseur" }), theirs = gmao.createWorkOrder(id, { siteId: east.id, title: "Autre client" });
const send = (o, cents) => { const q = gmao.createQuote(id, o.id, { partsCents: cents, laborCents: 40000, travelCents: 0, accessCents: 0 }); db.prepare("UPDATE gmao_quotes SET status='sent', sent_at=? WHERE id=?").run(now - 86400000, q.id); db.prepare("UPDATE gmao_work_orders SET quote_status='sent' WHERE id=?").run(o.id); return q; };
const draft = gmao.createQuote(id, gmao.createWorkOrder(id, { siteId: north.id, title: "Brouillon" }).id, { partsCents: 1000, laborCents: 0, travelCents: 0, accessCents: 0 });
const quote = send(order, 120000), foreign = send(theirs, 50000);
const row = (q) => db.prepare("SELECT status, total_cents, purchase_order, accepted_at FROM gmao_quotes WHERE id=?").get(q.id);
const total = row(quote).total_cents;

const portal = createClientPortal({ log: {} });
const call = async (url, { method = "GET", body = "", at = now } = {}) => {
  const res = { headers: null, status: 0, body: null, headersSent: false, writeHead(s, h) { this.status = s; this.headers = h; this.headersSent = true; }, end(b) { this.body = b; } };
  await portal.handle(Object.assign(Readable.from(body ? [Buffer.from(body)] : []), { method, url, headers: { "content-type": "application/x-www-form-urlencoded" } }), res, at);
  return res;
};
const form = (fields) => new URLSearchParams(fields).toString();
const link = links.createLink(id, acme.id, { confirmed: true, approvedBy: "Owner", days: 30 }, now), base = `/c/${link.token}/`;
const agree = (fields = {}) => call(`${base}approve`, { method: "POST", body: form({ quote: quote.quoteNumber, name: "C. Petit", agree: "1", ...fields }) });

// Off by default: a link shows no quote and takes no agreement until the owner allows that link, by name.
assert.equal(links.listLinks(id, acme.id)[0].canApprove, false);
let page = await call(base);
assert.equal(page.body.includes(quote.quoteNumber), false);
assert.equal(page.body.includes('action="approve"'), false);
assert.equal((await agree()).status, 404);
assert.equal(approvals.waiting(id).length, 0);
assert.throws(() => approvals.setLinkApprovals(id, link.link.id, { enabled: true, confirmed: true }), /Name who lets this client approve/);
assert.throws(() => approvals.setLinkApprovals(id, link.link.id, { enabled: true, approvedBy: "Owner" }), /Name who lets this client approve/);
approvals.setLinkApprovals(id, link.link.id, { enabled: true, confirmed: true, approvedBy: "Owner" });
assert.equal(links.listLinks(id, acme.id)[0].canApprove, true);

// The client sees the quotes it was sent, and only those: no draft, no other client's.
page = await call(base);
assert.ok(page.body.includes(quote.quoteNumber));
assert.equal(page.body.includes(draft.quoteNumber), false);
assert.equal(page.body.includes(foreign.quoteNumber), false);
assert.match(page.body, /<form class="approve" method="post" action="approve"/);
assert.equal(page.headers["Content-Security-Policy"].includes("script-src"), false);
for (const locale of CLIENT_LOCALES) assert.match((await call(`${base}?lang=${locale}`)).body, /action="approve"/, locale);

// An agreement needs a name, the ticked box and a quote of this client that is waiting.
// A form that cannot be kept comes back to the client's own page with a plain reason: this is a
// client holding a valid link, not an attack, and another client's quote is told apart from nothing.
for (const bad of [{ name: " " }, { agree: "" }, { quote: foreign.quoteNumber }, { quote: draft.quoteNumber }]) {
  const out = await agree(bad);
  assert.deepEqual([out.status, out.headers.Location], [303, `${base}?notice=invalid`]);
}
assert.match((await call(`${base}?notice=invalid&lang=fr`)).body, /formulaire était incomplet/);
assert.equal((await call(`${base}?notice=<script>`)).body.includes("<script>"), false);
assert.equal(approvals.waiting(id).length, 0);

// Given: recorded with who and when. The quote is untouched; it is not accepted and no order number exists.
const given = await agree();
assert.equal(given.status, 303);
assert.match(given.headers.Location, /\?approved=1$/);
const [waiting] = approvals.waiting(id);
assert.deepEqual([waiting.signer, waiting.givenAt, waiting.totalCents, waiting.changed, waiting.untrusted], ["C. Petit", now, total, false, true]);
assert.deepEqual(row(quote), { status: "sent", total_cents: total, purchase_order: null, accepted_at: null });
assert.equal(db.prepare("SELECT quote_status, purchase_order FROM gmao_work_orders WHERE id=?").get(order.id).quote_status, "sent");
assert.ok(audit.all(id).some((a) => a.action === "gmao.quoteApproval.received"));
assert.equal(brief(id, { now }).sections.decide.find((l) => l.code === "quote_approvals").refs[0].signer, "C. Petit");
// The page now says who agreed and when, and offers no second form for that quote.
page = await call(`${base}?approved=1`);
assert.match(page.body, /Accord donné par C\. Petit/);
assert.equal(page.body.includes('action="approve"'), false);
// A second tap on "agree" is told it was already received: one agreement is kept, under the first name.
const twice = await agree({ name: "Quelqu’un d’autre" });
assert.deepEqual([twice.status, twice.headers.Location], [303, `${base}?notice=already`]);
assert.deepEqual(approvals.waiting(id).map((a) => a.signer), ["C. Petit"]);
for (const locale of CLIENT_LOCALES) assert.match((await call(`${base}?notice=already&lang=${locale}`)).body, /class="sent" role="status"/, locale);
// None of that counted against anyone: unknown links are still answered as unknown, not as too many.
for (let i = 0; i < 40; i++) await agree({ name: "Encore" });
assert.equal((await call(`/c/${"A".repeat(43)}/`)).status, 404);

// The owner's acceptance is what accepts the quote: by name, confirmed, and still not a purchase order.
assert.throws(() => approvals.decide(id, { id: waiting.id, decision: "accept", decidedBy: "Owner" }, gmao.updateQuote), /Name who decides/);
assert.throws(() => approvals.decide("other", { id: waiting.id, decision: "accept", confirmed: true, decidedBy: "Owner" }, gmao.updateQuote));
// An agreement holds for the total the client saw.
db.prepare("UPDATE gmao_quotes SET total_cents=total_cents+100 WHERE id=?").run(quote.id);
assert.equal(approvals.waiting(id)[0].changed, true);
assert.throws(() => approvals.decide(id, { id: waiting.id, decision: "accept", confirmed: true, decidedBy: "Owner" }, gmao.updateQuote), /changed since the client agreed/);
db.prepare("UPDATE gmao_quotes SET total_cents=? WHERE id=?").run(total, quote.id);
// The quote names the contract reference the client orders under, and the sales team of the business keeps another one
// for that contract: it is accepted on neither until the owner chose (review 14 R3).
const salesTeam = "approve-sales";
companies.save({ ...makeCharter({ name: "Ventes Froid", mission: "Sell" }), id: salesTeam, name: "Ventes Froid", status: "active" });
register.join(id, { teamId: salesTeam, joinedBy: "Owner" });
ops.saveServiceContract(id, { clientId: acme.id, name: "Contrat ACME", reference: "BC-2026-0412" });
ops.saveServiceContract(salesTeam, { clientId: ops.saveClient(salesTeam, { name: "ACME" }).id, name: "Contrat ACME", reference: "BC-2026-0421" });
db.prepare("UPDATE gmao_quotes SET purchase_order=? WHERE id=?").run("BC-2026-0412", quote.id);
assert.throws(() => approvals.decide(id, { id: waiting.id, decision: "accept", confirmed: true, decidedBy: "Owner" }, gmao.updateQuote, now + 1000), /Waiting for the owner: the reference of Contrat ACME \(ACME\) is disputed/);
assert.deepEqual([row(quote).status, approvals.waiting(id).length], ["sent", 1], "the quote is not accepted and the agreement still waits");
db.prepare("UPDATE gmao_quotes SET purchase_order=NULL WHERE id=?").run(quote.id);
register.separate(id, { teamId: salesTeam });
const done = approvals.decide(id, { id: waiting.id, decision: "accept", confirmed: true, decidedBy: "Owner" }, gmao.updateQuote, now + 1000);
assert.equal(done.accepted, true);
assert.equal(row(quote).status, "accepted");
assert.equal(row(quote).purchase_order, null);
const event = db.prepare("SELECT evidence FROM gmao_work_order_events WHERE work_order_id=? AND event_type='quote_updated' ORDER BY happened_at DESC LIMIT 1").get(order.id);
assert.match(JSON.parse(event.evidence).evidenceReference, /Accord donné sur la page client par C\. Petit le 2026-11-18, accepté par Owner/);
assert.throws(() => approvals.decide(id, { id: waiting.id, decision: "decline", confirmed: true, decidedBy: "Owner" }, gmao.updateQuote), /already decided/);
assert.equal(approvals.waiting(id).length, 0);
// An accepted quote no longer waits on the client's page.
assert.equal((await call(base)).body.includes(quote.quoteNumber), false);

// Declining keeps the quote as it was; the client may agree again, and switching the link off ends it.
const second = send(gmao.createWorkOrder(id, { siteId: north.id, title: "Second devis" }), 30000);
assert.equal((await agree({ quote: second.quoteNumber })).status, 303);
// Review 25: what a client agreed to is not retained without the owner's reason, which is kept with the decision.
const agreement = approvals.waiting(id)[0].id;
for (const reason of [undefined, "   "]) assert.throws(() => approvals.decide(id, { id: agreement, decision: "decline", reason, confirmed: true, decidedBy: "Owner" }, gmao.updateQuote), /Give the reason/);
assert.equal(approvals.waiting(id).length, 1, "a refusal without a reason leaves the agreement waiting");
approvals.decide(id, { id: agreement, decision: "decline", reason: "  Le client a demandé une autre date.  ", confirmed: true, decidedBy: "Owner" }, gmao.updateQuote);
assert.deepEqual(db.prepare("SELECT status, reason FROM gmao_client_quote_approvals WHERE id=?").get(agreement), { status: "declined", reason: "Le client a demandé une autre date." });
assert.equal(row(second).status, "sent");
approvals.setLinkApprovals(id, link.link.id, { enabled: false });
assert.equal((await agree({ quote: second.quoteNumber })).status, 404);
assert.equal((await call(base)).body.includes(second.quoteNumber), false);
console.log("Quote approvals passed");
