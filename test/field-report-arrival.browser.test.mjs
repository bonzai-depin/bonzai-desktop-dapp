import "./helpers/local-host.mjs";
import test from "node:test";
import { runFixture } from "./helpers/company-fixture.mjs";

// The whole way of a technician's report, with nothing standing in: the phone's page in a real browser, and the
// device's own listener, repositories and database behind the link (test/fixtures/company/field-report-arrival.js).
// It is here, with the tests that need a browser, so that the unit suites still run on a machine without one.
test("a report typed with no signal reaches the device once when the signal returns: complete it is filed with nobody reading it, incomplete it is raised to the owner, and one for a work order closed meanwhile is kept for the owner", { timeout: 180000 }, () =>
  runFixture("test/fixtures/company/field-report-arrival.js", /Field report arrival passed/));
