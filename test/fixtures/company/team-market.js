import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as issues from "../../../src/main/db/repos/issues.js";
import * as standing from "../../../src/main/db/repos/teamStanding.js";
import * as audit from "../../../src/main/db/repos/audit.js";
import * as market from "../../../src/main/db/repos/teamMarket.js";
import { brief, understand } from "../../../src/main/db/repos/teamBrief.js";
import { CONFIG } from "../../../src/config/web3.config.js";
import { makeCharter } from "../../../src/services/company/charter.js";
import { TEAM_ACTIONS } from "../../../src/shared/teamRules.js";
import { shownFigures } from "../../../src/shared/renderingProposal.js";

/**
 * A market proposal to buy rendering is a prepared purchase, built by code from a measured need. It
 * shows only where the market is configured and for a production that renders shots, it is held to
 * its reason (the task open, the shots left over the owner's limit) every time the brief is read and
 * again at approval, it is one per production, and approving it pays nothing: it records the
 * decision and hands the same figures to the funding step. The owner approves the figures they were
 * shown (provider, signed offer, price, shots, time and limit) and nothing else; a shot rendered here
 * since withdraws it; funding is recorded once, with its job and transaction.
 */
const { db } = get();
const MUSIC = "music-video-forge-v1.0.0";
const team = (id, template) => companies.save({ ...makeCharter({ name: id, mission: "Publish one music video a month" }), id, name: id, status: "active", roles: { CEO: { companion: "a" } }, template: template ? { id: template } : undefined, workspace: template ? { executionWorkflowId: template } : { profile: "revenue", channels: [{ key: "pipeline", view: "sales" }] } });
const need = (task, over = {}) => ({
  productionKey: `media-production/forge/${task}/${MUSIC}`, issueId: task, workflowId: MUSIC, title: "Night Train",
  shotsLeft: 18, estimateSeconds: 18 * 300, perShotSeconds: 300, settings: "512x288:240f:8s",
  batch: { shots: [3, 4, 5], requestBytes: 160000 },
  provider: { peerId: "12D3KooWFixture", worker: "4663:0x5555555555555555555555555555555555555555:7", name: "Render Hall", offerHash: `0x${"ab".repeat(32)}`, secondsPerShot: 300 },
  price: { amount: "12.5", symbol: "HALL" },
  leaves: [3, 4, 5].flatMap((shot) => [{ what: "frame", shot, format: "JPEG", bytes: 38912 }, { what: "prompt", shot, chars: 212 }]),
  ...over,
});
const file = (id, n) => standing.fileNeed(id, { domain: "market", need: n });
// What the owner's screen shows for a proposal, and sends back with the approval.
const shown = (id, proposal) => shownFigures(proposal.payload.need, standing.needsWaiting(id).limit);
const approve = (id, proposal, over = {}) => standing.decide(id, { id: proposal.id, decision: "approve", confirmed: true, decidedBy: "Camille", shown: shown(id, proposal), ...over });

// ── Not configured (the default): no market domain, nothing can be filed, no market line ─────
team("forge", MUSIC);
const task = issues.create("forge", { title: "Night Train video", assigneeRole: "CEO" }).id;
assert.deepEqual(standing.domains("forge"), ["team"], "an unconfigured market adds nothing to a team");
assert.throws(() => file("forge", need(task)), /takes no such proposal/);
assert.equal(TEAM_ACTIONS.buy_rendering.effect, "financial", "a purchase can never go alone");

// Fixture addresses only: nothing is called on any network.
CONFIG.contributionEconomy.jobEscrowAddress = `0x${"4".repeat(40)}`;
CONFIG.companionTokenFactory.contractAddress = `0x${"5".repeat(40)}`;
assert.deepEqual(standing.domains("forge"), ["team", "market"]);
team("records");
assert.ok(!standing.domains("records").includes("market"), "a records team gets no market proposal of any kind");
assert.throws(() => file("records", need(task)), /takes no such proposal/);
team("podcast", "podcast-studio-v1.0.0");
assert.ok(!standing.domains("podcast").includes("market"), "a podcast renders no shots: nothing to buy");

// ── A need over the limit is one waiting proposal; filed again, it is refreshed in place ──────────
assert.throws(() => file("forge", need(task, { price: { amount: "12,50 €", symbol: "EUR" } })), /price as the provider posted it/, "a price is the provider's, as posted, never converted");
assert.throws(() => file("forge", need(task, { leaves: [] })), /what would leave/);
assert.throws(() => file("forge", need(task, { provider: { ...need(task).provider, offerHash: undefined } })), /signed offer/, "a purchase names the offer the provider signed");
assert.throws(() => file("forge", need(task, { provider: { ...need(task).provider, secondsPerShot: 0 } })), /signed offer/);
assert.throws(() => file("forge", need(task, { batch: { shots: Array.from({ length: 13 }, (_, i) => i), requestBytes: 1 } })), /shots of the job/);
const first = file("forge", need(task));
assert.equal(first.status, "proposed");
assert.equal(first.payload.need.price.amount, "12.5");
const refreshed = file("forge", need(task, { shotsLeft: 17, estimateSeconds: 17 * 300 }));
assert.equal(refreshed.id, first.id, "one proposal per production");
assert.equal(standing.waiting("forge").length, 1);
const line = brief("forge").sections.decide.find((l) => l.code === "market_proposed");
assert.equal(line.count, 1);
assert.deepEqual(line.refs[0].need.leaves[0], { what: "frame", shot: 3, format: "JPEG", bytes: 38912 }, "what leaves is named with its size, never as bytes");
assert.equal(brief("forge").sections.decide.some((l) => l.code === "actions_proposed"), false, "a need is not said as prepared by an instruction");

// ── Its reason is checked again: under the owner's limit, it is withdrawn ─────────────────────────
standing.saveRule("forge", { rule: "render_limit", params: { minutes: 120 }, confirmed: true, approvedBy: "Camille" });
standing.propose("forge");
assert.equal(db.prepare("SELECT status FROM company_team_actions WHERE id=?").get(first.id).status, "withdrawn", "85 minutes is within a two-hour limit");
assert.equal(file("forge", need(task, { shotsLeft: 17, estimateSeconds: 17 * 300 })), null, "nothing is proposed under the owner's limit");
standing.saveRule("forge", { rule: "render_limit", params: { minutes: 60 }, confirmed: true, approvedBy: "Camille" });
const again = file("forge", need(task));
assert.notEqual(again.id, first.id, "over the limit again, it is proposed again");
// The screen rendered enough here: the need is gone.
assert.equal(file("forge", need(task, { shotsLeft: 2, estimateSeconds: 600, batch: { shots: [16, 17], requestBytes: 90000 }, leaves: [16, 17].flatMap((shot) => [{ what: "frame", shot, format: "JPEG", bytes: 30000 }, { what: "prompt", shot, chars: 100 }]) })), null);
assert.equal(standing.waiting("forge").length, 0);

// ── The owner approves the figures they saw, and nothing else ───────────────────────────────────
const proposal = file("forge", need(task));
assert.equal(standing.needsWaiting("forge").limit, 60);
assert.deepEqual(standing.needsWaiting("forge").proposals.map((a) => a.id), [proposal.id]);
const decideWith = (over) => standing.decide("forge", { id: proposal.id, decision: "approve", confirmed: true, decidedBy: "Camille", ...over });
assert.throws(() => decideWith({}), (e) => e.message === standing.UNSEEN, "an approval that shows no figures approves nothing");
const seen = shown("forge", proposal);
assert.throws(() => decideWith({ shown: { ...seen, price: "1 HALL" } }), (e) => e.message === standing.UNSEEN);
assert.throws(() => decideWith({ shown: { ...seen, limit: 120 } }), (e) => e.message === standing.UNSEEN, "the limit shown is the owner's limit now");
// Refreshed after the owner looked: the figures they saw are no longer the proposal's.
file("forge", need(task, { estimateSeconds: 18 * 310, perShotSeconds: 310 }));
assert.throws(() => decideWith({ shown: seen }), (e) => e.message === standing.UNSEEN, "a proposal refreshed since it was shown is approved from its new figures");
file("forge", need(task));
assert.throws(() => decideWith({ shown: seen, nextAt: Date.now() + 86400000 }), /no follow-up date/);
assert.equal(db.prepare("SELECT status FROM company_team_actions WHERE id=?").get(proposal.id).status, "proposed", "nothing refused was decided");

// ── Approving pays nothing: it records the decision and hands the same figures to funding ─────────
const approved = approve("forge", proposal);
assert.equal(approved.status, "done");
assert.deepEqual(approved.result, { funding: { provider: need(task).provider, price: { amount: "12.5", symbol: "HALL" }, shots: [3, 4, 5], productionKey: need(task).productionKey }, paid: false });
assert.equal(file("forge", need(task)), null, "a decided purchase holds while a need would buy the same shots");
assert.throws(() => standing.undo("forge", { id: proposal.id, confirmed: true, decidedBy: "Camille" }), /cannot be undone here/);

// ── Funding is recorded once, with the job and transaction the owner's wallet made ─────────────────
assert.deepEqual(standing.needsWaiting("forge").toFund.map((a) => a.id), [proposal.id]);
assert.throws(() => standing.recordFunding("forge", { id: proposal.id, jobId: "7" }), /funded job and its transaction/);
const funded = standing.recordFunding("forge", { id: proposal.id, jobId: "7", txHash: `0x${"cd".repeat(32)}` });
assert.equal(funded.result.funded.jobId, "7");
assert.equal(funded.result.paid, false, "the record keeps that this app paid nothing itself");
assert.deepEqual(standing.needsWaiting("forge").toFund, [], "a funded purchase is not offered for funding again");
assert.throws(() => standing.recordFunding("forge", { id: proposal.id, jobId: "8", txHash: `0x${"ef".repeat(32)}` }), /already funded/);
assert.throws(() => standing.recordFunding("forge", { id: first.id, jobId: "9", txHash: `0x${"ef".repeat(32)}` }), /Only an approved purchase/);
// The only job a role of this team may run on the market is one the owner funded here, and no other team's.
assert.deepEqual(standing.fundedJobs("forge"), ["7"]);
assert.deepEqual(standing.fundedJobs("other-team"), []);
// Once those shots are rendered, the shots still left over the limit may be proposed.
const next = file("forge", need(task, { shotsLeft: 15, estimateSeconds: 15 * 300, batch: { shots: [6, 7, 8], requestBytes: 160000 }, leaves: [6, 7, 8].flatMap((shot) => [{ what: "frame", shot, format: "JPEG", bytes: 38912 }, { what: "prompt", shot, chars: 212 }]) }));
assert.equal(next.status, "proposed", "a completed batch does not close the production for good");
assert.notEqual(next.id, proposal.id);

// ── Held to the production as rendered here, from its journal ─────────────────────────────────
const journal = new Map();
market.readProductions((key) => journal.get(key) ?? null);
journal.set(need(task).productionKey, { status: "running", stages: { "video-6": { status: "completed" } } });
standing.propose("forge");
assert.equal(db.prepare("SELECT status FROM company_team_actions WHERE id=?").get(next.id).status, "withdrawn", "a shot it would buy was rendered here since");
journal.set(need(task).productionKey, { status: "completed", stages: {} });
assert.equal(file("forge", need(task, { batch: { shots: [9, 10], requestBytes: 90000 }, leaves: [9, 10].flatMap((shot) => [{ what: "frame", shot, format: "JPEG", bytes: 30000 }, { what: "prompt", shot, chars: 100 }]) })), null, "a production that completed buys nothing");
journal.delete(need(task).productionKey);
assert.equal(file("forge", need(task, { batch: { shots: [9, 10], requestBytes: 90000 }, leaves: [9, 10].flatMap((shot) => [{ what: "frame", shot, format: "JPEG", bytes: 30000 }, { what: "prompt", shot, chars: 100 }]) })), null, "a production with no journal here buys nothing");
market.readProductions(null);

// ── Checked again at approval: the task closed meanwhile, nothing is approved ──────────────────────
const second = issues.create("forge", { title: "Second video", assigneeRole: "CEO" }).id;
const late = file("forge", need(second, { productionKey: `media-production/forge/${second}/${MUSIC}` }));
issues.update("forge", second, { status: "cancelled" });
assert.throws(() => approve("forge", late), (e) => e.message === standing.CHANGED);
assert.equal(db.prepare("SELECT status FROM company_team_actions WHERE id=?").get(late.id).status, "withdrawn");

// ── Set aside, it holds for that production ───────────────────────────────────────────────────
const third = issues.create("forge", { title: "Third video", assigneeRole: "CEO" }).id;
const third_ = need(third, { productionKey: `media-production/forge/${third}/${MUSIC}` });
// The owner's reason goes with the decision and into the audit log, where the team reads why it was set aside.
const setAside = file("forge", third_).id;
standing.decide("forge", { id: setAside, decision: "dismiss", confirmed: true, decidedBy: "Camille", reason: "  Trop cher pour ce clip, on rend ici.  " });
assert.deepEqual(JSON.parse(db.prepare("SELECT result FROM company_team_actions WHERE id=?").get(setAside).result), { reason: "Trop cher pour ce clip, on rend ici." });
assert.equal(audit.recent("forge").map((e) => ({ ...e, ...(e.extra || {}) })).find((e) => e.actionId === setAside && e.status === "owner_dismissed")?.result?.reason, "Trop cher pour ce clip, on rend ici.");
assert.equal(file("forge", third_), null);
assert.equal(standing.withdrawNeed("forge", { domain: "market", key: "market:buy_rendering:none" }), 0);

// The market reads no sentence: the brief of a production team still reads one as before.
assert.ok(understand("forge", { text: "Toute tâche en cours sans changement depuis 3 jours est signalée" }));
console.log("Team market passed");
