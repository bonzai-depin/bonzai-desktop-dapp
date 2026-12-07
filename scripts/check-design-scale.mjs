// Counts hard-coded font sizes and spacing values in the renderer's styles, per product area.
// `node scripts/check-design-scale.mjs` prints the counts; `--write` records them as the baseline.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
export const BASELINE = join(root, "test/fixtures/design-baseline.json");
/** Product areas, most specific first. A file belongs to the first that matches. */
export const AREAS = [
  ["teams", /^src\/components\/company\//],
  ["3d", /^src\/components\/gen3d\//],
  ["foundation", /^src\/assets\//],
  ["app", /^src\//],
];
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : /\.(vue|css)$/.test(e.name) ? [join(dir, e.name)] : []));
const stripComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/<!--[\s\S]*?-->/g, "");
// A value is on the scale when every length in it comes from a token, or is none at all. A negative length is a length.
const literalLength = /(?<![\w.-])-?\d*\.?\d+(px|rem|em|pt)\b/g;
const free = (value) => value.replace(/var\([^()]*(\([^()]*\))?[^()]*\)/g, "").replace(/calc\(|\)/g, " ");
/** Areas whose font weights and line heights are held too: there, both come from the roles of the type scale. */
export const TYPE_RATCHET = ["teams"];
/** Corner radii written by hand in one stylesheet or component: a corner is off the scale of radii (--bz-r-*), whatever its size. */
export function corners(text) {
  let radius = 0;
  for (const m of stripComments(text).matchAll(/(?<![\w-])border(?:-(?:top|bottom|start|end)-(?:left|right|start|end))?-radius\s*:\s*([^;}"\n]+)/g))
    if ((free(m[1]).match(literalLength) || []).some((l) => !/^-?0(px|rem|em|pt)$/.test(l))) radius += 1;
  return radius;
}
/** Hard-coded font sizes, spacing values, font weights and line heights in one stylesheet or component. */
export function measure(text) {
  const source = stripComments(text);
  let fontSize = 0, spacing = 0, fontWeight = 0, lineHeight = 0;
  // The `font` shorthand writes a size, a weight and a line height in one value: each literal in it counts as its own.
  for (const m of source.matchAll(/(?<![\w-])font\s*:\s*([^;}"\n]+)/g)) {
    const value = m[1].trim(), bare = free(value);
    if (/^(inherit|unset|initial|revert)\b/.test(value)) continue;
    if ((bare.match(literalLength) || []).length || /(^|\s)(x+-)?(small|large|medium)(\s|\/|$)/.test(bare)) fontSize += 1;
    if (/(^|\s)([1-9]00|bold|bolder|lighter)(\s|$)/.test(bare)) fontWeight += 1;
    if (/\/\s*[\d.]/.test(bare)) lineHeight += 1;
  }
  // A weight or a line height written as a number or a keyword is a literal; one taken from a token, or inherited, is not.
  for (const m of source.matchAll(/(?<![\w-])(font-weight|line-height)\s*:\s*([^;}"\n]+)/g)) {
    const value = m[2].trim();
    if (/var\(|^(inherit|normal|unset|initial)\b/.test(value)) continue;
    if (m[1] === "font-weight") fontWeight += 1; else lineHeight += 1;
  }
  // A token's own definition is the scale, not a use of a literal.
  for (const m of source.matchAll(/(?<![\w-])(font-size|padding(?:-[a-z-]+)?|margin(?:-[a-z-]+)?|gap|row-gap|column-gap)\s*:\s*([^;}"\n]+)/g)) {
    const lengths = free(m[2]).match(literalLength) || [];
    if (m[1] === "font-size") { if (lengths.length || /^\s*(x+-)?(small|large|medium)/.test(m[2])) fontSize += 1; }
    // 1px and 2px are borders and optical nudges, not spacing, either way.
    else if (lengths.some((l) => !/^-?(0|1|2)px$/.test(l))) spacing += 1;
  }
  return { fontSize, spacing, fontWeight, lineHeight };
}
export function survey() {
  const areas = Object.fromEntries(AREAS.map(([name]) => [name, { fontSize: 0, spacing: 0, radius: 0, ...(TYPE_RATCHET.includes(name) ? { fontWeight: 0, lineHeight: 0 } : {}) }])), files = {};
  for (const file of walk(join(root, "src"))) {
    const path = relative(root, file).split("\\").join("/"), text = readFileSync(file, "utf8"), count = { ...measure(text), radius: corners(text) };
    const area = AREAS.find(([, re]) => re.test(path))[0];
    for (const kind of Object.keys(areas[area])) areas[area][kind] += count[kind];
    files[path] = count;
  }
  return { areas, files };
}
export const readBaseline = () => JSON.parse(readFileSync(BASELINE, "utf8"));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { areas } = survey();
  if (process.argv.includes("--write")) {
    let clean = [];
    try { clean = readBaseline().clean; } catch { /* first baseline */ }
    writeFileSync(BASELINE, `${JSON.stringify({ areas, clean }, null, 2)}\n`);
  }
  console.table(areas);
}
