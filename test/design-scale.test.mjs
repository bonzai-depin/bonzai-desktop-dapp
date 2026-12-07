import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { measure, corners, survey, readBaseline, rises } from "../scripts/check-design-scale.mjs";

const tokens = readFileSync(new URL("../src/assets/tokens.css", import.meta.url), "utf8");
const design = readFileSync(new URL("../DESIGN.md", import.meta.url), "utf8");

test("a size or a gap written by hand is counted, one taken from the scale is not", () => {
  // The count is what the ratchet holds, so it must see every way a literal is written.
  const sized = (text) => { const { fontSize, spacing } = measure(text); return { fontSize, spacing }; };
  assert.deepEqual(sized(".a { font-size: 13px; padding: 6px 10px; gap: var(--bz-space-2); }"), { fontSize: 1, spacing: 1 });
  assert.deepEqual(sized(".a { font-size: var(--bz-type-label); margin: 0 auto; padding: var(--bz-space-3) var(--bz-space-4); }"), { fontSize: 0, spacing: 0 });
  assert.deepEqual(sized('<span style="font-size: 0.85rem; margin-top: 12px">x</span>'), { fontSize: 1, spacing: 1 });
  assert.deepEqual(sized(".a { padding: calc(var(--bz-space-2) + 3px); }"), { fontSize: 0, spacing: 1 });
  // A weight or a line height is a literal when it is a number or a keyword of its own, not when it is a role or inherited.
  assert.deepEqual(measure(".a { font-weight: 450; line-height: 1.5; } .b { font-weight: bold; }"), { fontSize: 0, spacing: 0, fontWeight: 2, lineHeight: 1 });
  assert.deepEqual(measure(".a { font-weight: var(--bz-weight-strong); line-height: var(--bz-leading-body); } .b { font-weight: inherit; line-height: normal; }"), { fontSize: 0, spacing: 0, fontWeight: 0, lineHeight: 0 });
  // A hairline is a border or an optical nudge, not spacing; a token's own definition is the scale itself.
  assert.deepEqual(sized(".a { margin-top: 1px; padding: 0 2px; } :root { --bz-type-12: 12px; --bz-space-1: 4px; }"), { fontSize: 0, spacing: 0 });
  assert.deepEqual(sized("/* font-size: 11px */ .a { color: red; }"), { fontSize: 0, spacing: 0 });
  // The `font` shorthand hides a size, a weight and a line height in one value; each is counted as its own.
  assert.deepEqual(measure(".a { font: italic 900 26px/1.25 var(--bz-font-metric); }"), { fontSize: 1, spacing: 0, fontWeight: 1, lineHeight: 1 });
  assert.deepEqual(measure(".a { font: inherit; } .b { font: var(--bz-weight-strong) var(--bz-type-body)/var(--bz-leading-body) var(--bz-font-ui); }"), { fontSize: 0, spacing: 0, fontWeight: 0, lineHeight: 0 });
  // A negative length is a length: a margin of -12px pulls as far as one of 12px pushes. A hairline overlap is not spacing.
  assert.deepEqual(sized(".a { margin: -12px 0; } .b { margin-bottom: -1px; }"), { fontSize: 0, spacing: 1 });
  // A corner written by hand is off the radii of the scale, whatever its size; a token, a circle or none is not.
  assert.equal(corners(".a { border-radius: 16px; } .b { border-top-left-radius: 8px; } .c { border-radius: var(--bz-r-lg); } .d { border-radius: 50%; } .e { border-radius: 0; }"), 2);
});

test("a literal hidden in a token's fallback, in capitals or as an unusual weight is counted too", () => {
  // A fallback is what the value becomes where the token is missing: it is a literal, nested ones included.
  assert.deepEqual(measure(".a { padding: var(--bz-space-4, 16px); font-size: var(--bz-type-label, 13px); }"), { fontSize: 1, spacing: 1, fontWeight: 0, lineHeight: 0 });
  assert.deepEqual(measure(".a { margin: var(--a, var(--b, 12px)); font-weight: var(--bz-weight-strong, 600); line-height: var(--bz-leading-body, 1.4); }"), { fontSize: 0, spacing: 1, fontWeight: 1, lineHeight: 1 });
  assert.equal(corners(".a { border-radius: var(--bz-r-md, 12px); } .b { border-radius: var(--bz-r-md); }"), 1);
  // A colour fallback is no length.
  assert.deepEqual(measure(".a { padding: var(--bz-space-2); color: var(--bz-success, var(--bz-emerald-500)); }"), { fontSize: 0, spacing: 0, fontWeight: 0, lineHeight: 0 });
  // A unit is one whatever its case; a hairline stays a hairline.
  assert.deepEqual(measure(".a { padding: 12PX; font-size: 1REM; } .b { margin-top: 1PX; }"), { fontSize: 1, spacing: 1, fontWeight: 0, lineHeight: 0 });
  // Any weight from 1 to 1000 is a weight, in the shorthand too; the number after "/" is the line height.
  assert.deepEqual(measure(".a { font: 650 13px var(--bz-font-ui); } .b { font: 1000 12px / 1 serif; } .c { font: var(--bz-type-body) / 1.4 var(--bz-font-ui); }"), { fontSize: 2, spacing: 0, fontWeight: 2, lineHeight: 2 });
});

test("the baseline is written only where the counts went down", () => {
  const base = { areas: { teams: { spacing: 10, radius: 3 } } };
  assert.deepEqual(rises({ teams: { spacing: 9, radius: 3 } }, base), []);
  assert.deepEqual(rises({ teams: { spacing: 11, radius: 3 } }, base), ["teams spacing: 10 → 11"]);
});

test("hard-coded sizes and spacing only ever go down, area by area", () => {
  const { areas, files } = survey(), base = readBaseline();
  // Weights and line heights are held where the area has moved to the type roles (the team screens).
  for (const [area, now] of Object.entries(areas)) for (const kind of Object.keys(now)) {
    const was = base.areas[area]?.[kind];
    assert.ok(now[kind] <= was, `${area}: ${now[kind]} hard-coded ${kind} values, ${was} allowed. Use the tokens in DESIGN.md ("Type scale", "Spacing", "Radii").`);
    // A gain is kept: the allowance drops with the count, so the next change cannot spend it.
    assert.equal(now[kind], was, `${area}: ${kind} went down from ${was} to ${now[kind]}. Record it with: node scripts/check-design-scale.mjs --write`);
  }
  for (const path of base.clean) assert.deepEqual(files[path], { fontSize: 0, spacing: 0, fontWeight: 0, lineHeight: 0, radius: 0 }, `${path} was brought onto the scale and must stay on it`);
});

test("the scale has a readable floor and the design guide lists every token of it", () => {
  const steps = [...tokens.matchAll(/--bz-type-(\d+):\s*(\d+)px/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.deepEqual(steps.map(([name]) => name), [12, 13, 14, 16, 18, 20, 24, 28]);
  for (const [name, px] of steps) assert.equal(name, px, "a step is named after its size");
  // Text under 12px is not legible for everyone on a desktop screen: no step may sit below it.
  assert.ok(Math.min(...steps.map(([, px]) => px)) >= 12);
  const roles = [...tokens.matchAll(/--bz-type-([a-z-]+):\s*var\(--bz-type-(\d+)\)/g)];
  assert.ok(roles.length >= 9);
  for (const [, role, step] of roles) assert.ok(steps.some(([name]) => name === Number(step)), `${role} uses a step of the scale`);
  const named = [...tokens.matchAll(/(--bz-(?:type|leading|weight)-[a-z0-9-]+|--bz-measure)\s*:/g)].map((m) => m[1]);
  for (const name of new Set(named)) assert.ok(design.includes(`\`${name}\``), `${name} is documented in DESIGN.md`);
  // Only two cuts of the text face are bundled: a weight ladder would promise what cannot be drawn.
  assert.deepEqual([...tokens.matchAll(/--bz-weight-[a-z]+:\s*(\d+)/g)].map((m) => Number(m[1])), [100, 400, 600]);
});
