import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as issues from "../../../src/main/db/repos/issues.js";
import * as standing from "../../../src/main/db/repos/teamStanding.js";
import { brief, understand } from "../../../src/main/db/repos/teamBrief.js";
import { CONFIG } from "../../../src/config/web3.config.js";
import { makeCharter } from "../../../src/services/company/charter.js";
import { TEAM_ACTIONS } from "../../../src/shared/teamRules.js";

/**
 * A market proposal to buy rendering is a prepared purchase, built by code from a measured need. It
 * shows only where the market is configured and for a production that renders shots, it is held to
 * its reason (the task open, the shots left over the owner's limit) every time the brief is read and
 * again at approval, it is one per production, and approving it pays nothing: it records the
 * decision and hands the same figures to the funding step.
 */
const { db } = get();
const MUSIC = "music-video-forge-v1.0.0";
const team = (id, template) => companies.save({ ...makeCharter({ name: id, mission: "Publish one music video a month" }), id, name: id, status: "active", roles: { CEO: { companion: "a" } }, template: template ? { id: template } : undefined, workspace: template ? { executionWorkflowId: template } : { profile: "revenue", channels: [{ key: "pipeline", view: "sales" }] } });
const need = (task, over = {}) => ({
  productionKey: `media-production/forge/${task}/${MUSIC}`, issueId: task, workflowId: MUSIC, title: "Night Train",
  shotsLeft: 18, estimateSeconds: 18 * 300, perShotSeconds: 300, settings: "512x288:240f:8s",
  batch: { shots: [3, 4, 5], requestBytes: 160000 },
  provider: { peerId: "12D3KooWFixture", worker: "4663:0x5555555555555555555555555555555555555555:7", name: "Render Hall" },
  price: { amount: "12.5", symbol: "HALL" },
  leaves: [3, 4, 5].flatMap((shot) => [{ what: "frame", shot, format: "JPEG", bytes: 38912 }, { what: "prompt", shot, chars: 212 }]),
  ...over,
});
const file = (id, n) => standing.fileNeed(id, { domain: "market", need: n });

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

// ── Approving pays nothing: it records the decision and hands the same figures to funding ─────────
const proposal = file("forge", need(task));
const approved = standing.decide("forge", { id: proposal.id, decision: "approve", confirmed: true, decidedBy: "Camille" });
assert.equal(approved.status, "done");
assert.deepEqual(approved.result, { funding: { provider: need(task).provider, price: { amount: "12.5", symbol: "HALL" }, shots: [3, 4, 5], productionKey: need(task).productionKey }, paid: false });
assert.equal(file("forge", need(task)), null, "one funding per production: a decided proposal holds");
assert.throws(() => standing.undo("forge", { id: proposal.id, confirmed: true, decidedBy: "Camille" }), /cannot be undone here/);

// ── Checked again at approval: the task closed meanwhile, nothing is approved ──────────────────────
const second = issues.create("forge", { title: "Second video", assigneeRole: "CEO" }).id;
const late = file("forge", need(second, { productionKey: `media-production/forge/${second}/${MUSIC}` }));
issues.update("forge", second, { status: "cancelled" });
assert.throws(() => standing.decide("forge", { id: late.id, decision: "approve", confirmed: true, decidedBy: "Camille" }), (e) => e.message === standing.CHANGED);
assert.equal(db.prepare("SELECT status FROM company_team_actions WHERE id=?").get(late.id).status, "withdrawn");

// ── Set aside, it holds for that production ───────────────────────────────────────────────────
const third = issues.create("forge", { title: "Third video", assigneeRole: "CEO" }).id;
const third_ = need(third, { productionKey: `media-production/forge/${third}/${MUSIC}` });
standing.decide("forge", { id: file("forge", third_).id, decision: "dismiss", confirmed: true, decidedBy: "Camille" });
assert.equal(file("forge", third_), null);
assert.equal(standing.withdrawNeed("forge", { domain: "market", key: "market:buy_rendering:none" }), 0);

// The market reads no sentence: the brief of a production team still reads one as before.
assert.ok(understand("forge", { text: "Toute tâche en cours sans changement depuis 3 jours est signalée" }));
console.log("Team market passed");
