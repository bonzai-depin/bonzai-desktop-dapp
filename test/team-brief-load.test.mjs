import test from "node:test";
import { runFixture } from "./helpers/company-fixture.mjs";

test("a team with thousands of cases opens its brief and answers a question within budget, writing only what will wait", () =>
  runFixture("test/fixtures/company/team-brief-load.js", /Team brief load passed/));
