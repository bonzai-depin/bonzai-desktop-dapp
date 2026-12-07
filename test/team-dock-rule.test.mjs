// The dock floats over the bottom of every team view. Its scroll stop sits on the scrolling shell, which
// belongs to Company.vue: a scoped rule there never matches, and whatever is focused or scrolled into view
// then hides behind the dock. This compiles the dashboard's styles as the build does and reads the result.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parse, compileStyle } from "@vue/compiler-sfc";

const file = "src/components/company/CompanyDashboard.vue";
const { descriptor } = parse(fs.readFileSync(file, "utf8"), { filename: file });
const block = descriptor.styles.find((s) => s.content.includes("--team-dock-room"));

test("the dock's scroll stop reaches the shell of every team view, and its room comes from tokens", () => {
  assert.ok(block?.scoped, "the dock rules live in the dashboard's scoped styles");
  const { code, errors } = compileStyle({ source: block.content, filename: file, id: "data-v-dock", scoped: true });
  assert.deepEqual(errors, []);
  const shell = code.match(/^\s*\.bz-tab-shell:has\(\.company-view-nav__team\)\s*\{[^}]*\}/m)?.[0];
  assert.ok(shell, "the shell rule compiles without the dashboard's scope");
  assert.match(shell, /scroll-padding-bottom:\s*var\(--team-dock-stop\)/);
  assert.match(code, /\.company-workspace\[data-v-dock\]:has\(\.company-view-nav__team\)|\.company-workspace:has\(\.company-view-nav__team\[data-v-dock\]\)/, "only a view with the dock reserves its room");
  assert.doesNotMatch(code, /linear-gradient/, "the dock's ground is plain, without a gradient");
  // Sizes come from tokens: the only lengths written are the hairline and the narrow-screen breakpoint.
  assert.deepEqual([...new Set(block.content.match(/\b\d+(?:\.\d+)?px\b/g))].sort(), ["1px", "720px"]);
});
