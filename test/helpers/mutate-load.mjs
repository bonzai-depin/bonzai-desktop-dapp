// The load hook of mutate-register.mjs. BONZAI_MUTATION is { file, replacements: [[from, to], …] }: `file` is the
// repository path of one source, each `from` must be in it as written. A pattern that is gone throws, so a mutation
// that no longer applies is never counted as one the tests let through or caught.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const { file, replacements } = JSON.parse(process.env.BONZAI_MUTATION || '{"file":"","replacements":[]}');
export async function load(url, context, nextLoad) {
  if (!file || !url.startsWith("file:") || !url.split("?")[0].endsWith(`/${file}`)) return nextLoad(url, context);
  let source = readFileSync(fileURLToPath(url.split("?")[0]), "utf8");
  for (const [from, to] of replacements) {
    if (!source.includes(from)) throw new Error(`MUTATION_PATTERN_MISSING in ${file}: ${from.slice(0, 100)}`);
    source = source.replace(from, () => to);
  }
  return { format: "module", source, shortCircuit: true };
}
