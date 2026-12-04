import test from "node:test";
import assert from "node:assert/strict";
import { withDraftWait, DRAFT_WAIT_SECONDS } from "../src/shared/draftWait.js";

test("a screen stops saying a text is being written when the model is busy elsewhere", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  // While a team runs, the brief's draft waits behind the team's own generation, for ten minutes
  // in one walk. The reader is told the truth after a bound, and still gets the text if it comes.
  let late = 0, finish;
  const waiting = withDraftWait(() => new Promise((done) => { finish = done; }), () => late++);
  t.mock.timers.tick(DRAFT_WAIT_SECONDS * 1000 - 1);
  assert.equal(late, 0, "a draft that is on its way is left alone");
  t.mock.timers.tick(1);
  assert.equal(late, 1);
  t.mock.timers.tick(600000);
  assert.equal(late, 1, "said once");
  finish("texte");
  assert.equal(await waiting, "texte", "the draft is not cancelled: it is used when it arrives");

  // A draft that comes in time is never called late, and a failure passes through.
  late = 0;
  assert.equal(await withDraftWait(async () => "vite", () => late++), "vite");
  await assert.rejects(withDraftWait(async () => { throw new Error("no model"); }, () => late++), /no model/);
  t.mock.timers.tick(DRAFT_WAIT_SECONDS * 1000 * 2);
  assert.equal(late, 0);
  assert.ok(DRAFT_WAIT_SECONDS <= 30, "the bound is short enough to be read as an answer");
});
