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

// Every key an engine reads from an action it runs: the connectors' params, the work order engine's params and the
// work order move it calls, the team handler's input and the team repositories it calls. Keys the engine sets itself
// before reading them (the request key, the acting role, a dossier's purpose) are not the agent's to write.
const source = (path) => fs.readFileSync(new URL(`../../src/${path}`, import.meta.url), "utf8");
const between = (text, start, end) => {
  const at = text.indexOf(start);
  if (at < 0) throw new Error(`${start} is not where the test reads it`);
  const stop = text.indexOf(end, at + start.length);
  return text.slice(at, stop < 0 ? undefined : stop);
};
const reads = (text, name) => [...text.matchAll(new RegExp(`\\b${name}\\.([A-Za-z_][A-Za-z0-9_]*)`, "g"))].map((m) => m[1]);
const dossiers = source("main/db/repos/teamDossiers.js"), talk = source("main/db/repos/teamCommunication.js");
export const ENGINE_SET_KEYS = ["actorRole", "purpose", "requestKey"];
/** Every argument key an engine reads from an action it runs. */
export const ENGINE_KEYS = [...new Set([
  ...reads(source("services/company/connectorExecutors.js"), "params"),
  ...reads(between(source("services/company/gmao.js"), "export async function executeLocalAction", "\nexport "), "params"),
  ...reads(between(source("main/db/repos/gmao.js"), "export function transitionWorkOrder(", "\nexport "), "input"),
  ...reads(between(source("main/ipc/db.js"), "ipcMain.handle('db:teams:execute'", "ipcMain.handle("), "input"),
  ...["request", "reply", "updateProcurement"].flatMap((f) => reads(between(talk, `export function ${f}(`, "\nexport "), "input")),
  ...["requestDossier", "acceptDossier"].flatMap((f) => reads(between(dossiers, `export function ${f}(`, "\nexport "), "input")),
  ...reads(between(dossiers, "export function reportOutcome(", "\nexport "), "outcome"),
])].filter((key) => !ENGINE_SET_KEYS.includes(key)).sort();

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
