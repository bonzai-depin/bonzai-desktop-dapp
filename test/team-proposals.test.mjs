import test from "node:test";
import { runFixture } from "./helpers/company-fixture.mjs";

test("a proposal is held to the records it was written from, a decision holds for the state it was taken on, and every count reaches past what a line shows", () =>
  runFixture("test/fixtures/company/team-proposals.js", /Team proposals passed/));
