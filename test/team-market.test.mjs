import test from "node:test";
import { runFixture } from "./helpers/company-fixture.mjs";

test("a market proposal is built by code from a measured need, held to its reason, one per production, and approving it pays nothing", () =>
  runFixture("test/fixtures/company/team-market.js", /Team market passed/));
