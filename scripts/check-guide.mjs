#!/usr/bin/env node
// What each Vue file still owes the guide: controls without the tooltip they need, native titles,
// controls and fields without a name, words shown with no catalog entry, catalog keys built at run time
// that scripts/guide/dynamic-keys.mjs does not declare, calls to the legacy bridge ($ui) and Bulma
// classes, whose look replaces the design tokens' and changes when Bulma cannot load. A swept view owes
// nothing; every other file may only owe less over time (test/guide.test.mjs). The legacy bridge
// may only shrink: no new phrase goes into it.
//
//   node scripts/check-guide.mjs           report what is owed, per view
//   node scripts/check-guide.mjs --write   lower test/fixtures/guide-baseline.json to today's counts
//
// --write never raises a count and never admits a new file that owes something: that takes a
// hand edit of the baseline, where a reviewer sees it.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ROOT, vueFiles, inspect, findings, bridgePhrases } from "./guide/inspect.mjs";
import { VIEWS, entryOf } from "./guide/views.mjs";
import { DYNAMIC_KEYS } from "./guide/dynamic-keys.mjs";

export const BASELINE = join(ROOT, "test/fixtures/guide-baseline.json");
export const KINDS = ["untipped", "titles", "unnamed", "uncatalogued", "dynamic", "legacy", "bulma"];

/** Today's counts per file, and the size of the legacy bridge. */
export async function survey() {
  const phrases = await bridgePhrases();
  const files = {};
  for (const path of vueFiles()) {
    const owed = findings(inspect(path, phrases), DYNAMIC_KEYS);
    files[path] = Object.fromEntries(KINDS.map((kind) => [kind, Array.isArray(owed[kind]) ? owed[kind].length : owed[kind]]));
  }
  return { files, bridge: phrases.size };
}

export function readBaseline() {
  return existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : { files: {}, bridge: Infinity };
}

/** Every count that went up, or that a new file brings in. */
export function rises(now, baseline) {
  const out = [];
  for (const [path, counts] of Object.entries(now.files)) for (const kind of KINDS) {
    const before = baseline.files[path]?.[kind] ?? 0;
    if (counts[kind] > before) out.push({ path, kind, before, now: counts[kind] });
  }
  if (now.bridge > baseline.bridge) out.push({ path: "src/i18n (legacy bridge)", kind: "phrases", before: baseline.bridge, now: now.bridge });
  return out;
}

async function main() {
  const now = await survey(), baseline = readBaseline();
  const up = rises(now, baseline);
  if (process.argv.includes("--write")) {
    if (up.length && existsSync(BASELINE)) {
      for (const r of up) console.error(`refused: ${r.path} ${r.kind} ${r.before} -> ${r.now}`);
      process.exit(1);
    }
    const files = Object.fromEntries(Object.entries(now.files).filter(([, c]) => KINDS.some((k) => c[k] > 0)));
    writeFileSync(BASELINE, `${JSON.stringify({ files, bridge: now.bridge }, null, 2)}\n`);
    console.log(`wrote ${BASELINE}`);
    return;
  }
  const byView = new Map();
  for (const [path, counts] of Object.entries(now.files)) {
    const view = entryOf(path)[0]?.id || "(no entry)";
    const row = byView.get(view) || Object.fromEntries(KINDS.map((kind) => [kind, 0]));
    for (const k of KINDS) row[k] += counts[k];
    byView.set(view, row);
  }
  console.log(["view", "state", ...KINDS].join("\t"));
  for (const view of VIEWS) { const row = byView.get(view.id); if (row) console.log([view.id, view.state, ...KINDS.map((k) => row[k])].join("\t")); }
  console.log(`legacy bridge: ${now.bridge} phrases`);
  for (const r of up) console.log(`up: ${r.path} ${r.kind} ${r.before} -> ${r.now}`);
  if (up.length) process.exit(1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
