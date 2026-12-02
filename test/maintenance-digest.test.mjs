import test from "node:test";
import assert from "node:assert/strict";
import { createMorningDigest, planDigests, digestCounts, digestText, DIGEST_SETTING_KEY, DIGEST_STATE_KEY } from "../src/main/gmao/morningDigest.js";

const at = (h, d = 20) => new Date(2026, 10, d, h).getTime();
const briefOf = (decide, watch) => ({ sections: { decide, watch, arrived: [{ code: "documents_received", count: 40 }] } });

test("the digest counts decisions as the brief's headline does", () => {
  assert.deepEqual(digestCounts(briefOf([{ code: "actions_proposed", count: 3 }, { code: "week_proposed", count: 9 }, { code: "action_autonomy_offered", count: 10 }], [{ code: "preventive_overdue", count: 2 }])), { decide: 5, watch: 2 });
  assert.deepEqual(digestCounts(null), { decide: 0, watch: 0 });
});

test("a digest goes once a day, from seven, only where the owner turned it on and something waits", () => {
  const counts = (id) => ({ a: { decide: 2, watch: 1 }, quiet: { decide: 0, watch: 0 }, gone: null })[id];
  const settings = { a: { enabled: true, locale: "fr" }, quiet: { enabled: true }, gone: { enabled: true }, off: { enabled: false } };
  assert.deepEqual(planDigests({ settings, now: at(6), counts }).due, []);
  const morning = planDigests({ settings, now: at(8), counts });
  assert.deepEqual(morning.due, [{ companyId: "a", locale: "fr", decide: 2, watch: 1 }]);
  // A quiet team is done for the day; a team that could not be read is tried again later.
  assert.deepEqual(morning.sent, { a: "2026-11-20", quiet: "2026-11-20", gone: "" });
  assert.deepEqual(planDigests({ settings, sent: morning.sent, now: at(15), counts }).due, []);
  assert.deepEqual(planDigests({ settings, sent: morning.sent, now: at(8, 21), counts }).due.map((d) => d.companyId), ["a"]);
  assert.deepEqual(planDigests({ settings: {}, now: at(8), counts }).due, []);
});

test("the notification carries the team's name and two counts, nothing else, and is off by default", () => {
  assert.equal(digestText({ name: "Atelier Froid", decide: 2, watch: 1, locale: "fr" }), "Atelier Froid : 2 décision(s) vous attendent, 1 point(s) à surveiller");
  assert.equal(digestText({ name: "Atelier Froid", decide: 0, watch: 4, locale: "en-GB" }), "Atelier Froid : 4 point(s) to watch");
  assert.equal(digestText({ name: "T", decide: 1, watch: 0, locale: "xx" }), "T : 1 decision(s) waiting for you");
  const kept = new Map(), shown = [];
  class Notification { static isSupported() { return true; } constructor(o) { this.o = o; } on() {} show() { shown.push(this.o); } }
  let clock = at(8), focused = false;
  const brief = () => briefOf([{ code: "client_requests", count: 2, refs: [{ label: "ACME · Fuite groupe froid OI-2026-014" }] }], []);
  const digest = createMorningDigest({ store: { get: (k, d) => (kept.has(k) ? kept.get(k) : d), set: (k, v) => kept.set(k, v) }, Notification, brief, teamName: () => "Atelier Froid", focused: () => focused, now: () => clock });
  assert.deepEqual([digest.get("t").enabled, digest.evaluate(), shown.length], [false, [], 0]);
  assert.equal(digest.set("t", { enabled: true, locale: "fr" }).enabled, true);
  digest.evaluate();
  digest.evaluate();
  assert.deepEqual(shown, [{ title: "BonzAI", body: "Atelier Froid : 2 décision(s) vous attendent", silent: true }]);
  assert.ok(!JSON.stringify(shown).includes("ACME") && !JSON.stringify(shown).includes("OI-2026"));
  // The owner already in the app the next morning reads the brief itself: no notification, and none later that day.
  clock = at(8, 21); focused = true;
  digest.evaluate();
  focused = false;
  digest.evaluate();
  assert.equal(shown.length, 1);
  assert.equal(digest.set("t", { enabled: false }).enabled, false);
  assert.deepEqual(kept.get(DIGEST_SETTING_KEY), {});
  clock = at(8, 22);
  assert.deepEqual([digest.evaluate(), shown.length, typeof kept.get(DIGEST_STATE_KEY)], [[], 1, "object"]);
});
