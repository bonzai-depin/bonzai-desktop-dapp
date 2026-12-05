import test from "node:test";
import { runFixture } from "./helpers/company-fixture.mjs";

test("every team opens on a brief counted from its records, takes instructions in a sentence, and earns trust per kind", () =>
  runFixture("test/fixtures/company/team-brief.js", /Team brief passed/));

test("a sales request is walked by sentences from first input to work handed to the team that carries it out, and the brief leads with that outcome", () =>
  runFixture("test/fixtures/company/team-outcome.js", /Team outcome passed/));
