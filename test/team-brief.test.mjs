import test from "node:test";
import { runFixture } from "./helpers/company-fixture.mjs";

test("every team opens on a brief counted from its records, takes instructions in a sentence, and earns trust per kind", () =>
  runFixture("test/fixtures/company/team-brief.js", /Team brief passed/));
