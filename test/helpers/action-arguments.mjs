// Every argument a team can write on an action that runs, read from where the product declares them: the manifests'
// params, the operational input hints the agent is given, and the fields the dispatcher reads. Also every value an
// enumerated argument is declared to take. The approval card must show each in the owner's words.
import fs from "node:fs";
import { MANIFEST_ACTIONS, REAL_ACTION_TYPES } from "./action-universe.mjs";
import { operationalInputHints } from "../../src/services/company/operationalToolInputs.js";

const real = new Set(REAL_ACTION_TYPES);

// The depth-1 keys of the first {...} in a hint: what the agent writes at the top of the action's input.
export function topKeys(hint) {
  const s = String(hint), start = s.indexOf("{");
  if (start < 0) return [];
  const keys = [];
  let depth = 0, token = "", reading = true;
  for (let i = start + 1; i < s.length; i++) {
    const c = s[i];
    if (c === "{" || c === "[" || c === "(") depth++;
    else if (c === "}" || c === "]" || c === ")") { if (depth === 0) break; depth--; }
    if (depth === 0 && c === ",") { if (reading && token) keys.push(token); reading = true; token = ""; continue; }
    if (depth === 0 && reading) {
      if (/[A-Za-z0-9_]/.test(c)) token += c;
      else if (token) { keys.push(token); reading = false; token = ""; }
    }
  }
  if (reading && token) keys.push(token);
  // Words of the hint's prose that sit where a key would ("epoch ms", "existing id") are not keys.
  return keys.filter((k) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k) && !/^(epoch|ms|existing|from|only|owner|true|false)$/.test(k));
}

const keys = new Set();
for (const [type, action] of Object.entries(MANIFEST_ACTIONS)) if (real.has(type)) for (const k of Object.keys(action.params || {})) keys.add(k);
for (const [type, hint] of Object.entries(operationalInputHints)) if (real.has(type)) for (const k of topKeys(hint)) keys.add(k);
const dispatcher = fs.readFileSync(new URL("../../src/services/company/dispatcher.js", import.meta.url), "utf8");
const body = dispatcher.slice(dispatcher.indexOf("export async function dispatchAction"), dispatcher.indexOf("// Counsel veto"));
for (const m of body.matchAll(/\baction\.([A-Za-z_][A-Za-z0-9_]*)/g)) if (m[1] !== "type") keys.add(m[1]);

/** Every argument key a team can write on an action BonzAI runs. */
export const ARGUMENT_KEYS = [...keys].sort();

const values = new Map();
const addValues = (key, list) => { if (!values.has(key)) values.set(key, new Set()); for (const v of list) values.get(key).add(v); };
for (const [type, hint] of Object.entries(operationalInputHints)) {
  if (!real.has(type)) continue;
  for (const m of String(hint).matchAll(/([A-Za-z_]+)\??:\s*\[?([A-Za-z_]+(?:\|[A-Za-z_]+)+)/g)) addValues(m[1], m[2].split("|"));
}
for (const [type, action] of Object.entries(MANIFEST_ACTIONS)) {
  if (!real.has(type)) continue;
  for (const [k, v] of Object.entries(action.params || {})) {
    const m = String(v).replace(/^optional\s+/, "").match(/^[A-Za-z_]+(?:\|[A-Za-z_]+)+$/);
    if (m) addValues(k, m[0].split("|"));
  }
}

/** Each enumerated argument key, with every value it is declared to take. */
export const DECLARED_VALUES = Object.fromEntries([...values].map(([k, set]) => [k, [...set].sort()]));
