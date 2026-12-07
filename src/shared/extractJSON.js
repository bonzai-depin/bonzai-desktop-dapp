/**
 * Extract a JSON object from an LLM response, as the app reads it. Shared by the company dispatcher
 * and by the scripts that measure a model, so both read the same answer the same way.
 *
 * Strategy:
 *  1. Walk the string with a brace counter (string-aware), find the
 *     FIRST balanced `{...}` span. This is the right answer when the
 *     model wraps its JSON in markdown code fences with explanatory
 *     prose either before/after.
 *  2. Fall back to the legacy greedy regex (`\{[\s\S]*\}`) only if the
 *     counter doesn't find a balanced object — preserves behavior on
 *     responses where the brace counter would mistakenly stop early.
 *  3. If both fail, throw with a snippet of the raw response so the
 *     parse_error LLM card surfaces the actual model output.
 *
 * Smaller models (Phi-4 Mini, Qwen 2.5 3B) regularly emit
 *   ```json
 *   { ... }
 *   ```
 *   Some explanatory text after.
 * which the old greedy regex would happily over-capture.
 */
export function extractJSON(raw) {
  if (!raw || typeof raw !== "string") {
    throw new Error("LLM returned empty response");
  }

  // (1) Balanced-brace scan
  const balanced = firstBalancedJSON(raw);
  if (balanced) {
    try { return JSON.parse(balanced); }
    catch { /* fall through to greedy */ }
  }

  // (2) Greedy fallback — last resort
  const match = raw.match(/\{[\s\S]*\}/);
  if (match) {
    try { return JSON.parse(match[0]); }
    catch (err) {
      throw new Error(`JSON parse failed: ${err.message}; raw: ${match[0].slice(0, 200)}`);
    }
  }

  throw new Error(`LLM did not return JSON; raw: ${raw.slice(0, 200)}`);
}

/**
 * Walk the string and return the first balanced top-level `{...}` span.
 * Properly handles nested braces and string literals (so a `}` inside a
 * JSON string doesn't end the scan early). Returns null if no balanced
 * object is found.
 */
function firstBalancedJSON(s) {
  let start = -1;
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (escape) { escape = false; continue; }
    if (inString) {
      if (ch === "\\") { escape = true; continue; }
      if (ch === '"') { inString = false; }
      continue;
    }
    if (ch === '"') { inString = true; continue; }
    if (ch === "{") {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0 && start !== -1) {
        return s.slice(start, i + 1);
      }
      if (depth < 0) { depth = 0; start = -1; }
    }
  }
  return null;
}
