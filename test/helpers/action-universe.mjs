import fs from "node:fs";
import { SKILL_MANIFESTS } from "../../src/services/company/skillManifests.js";
import { OPERATIONAL_ACTIONS, runsOnDevice } from "../../src/services/company/operationalActions.js";
import { SUPPORTED_CONNECTOR_ACTIONS } from "../../src/services/company/connectorExecutors.js";

// Every action type a team can request, read from what executes it: the dispatcher's own cases, the skill manifests
// the registry routes, the operational record engines and the connector executors. The veto classes of the charter
// (spend.under.250, produce.image, hire...) are classes, not actions, and are left out.
const source = fs.readFileSync(new URL("../../src/services/company/dispatcher.js", import.meta.url), "utf8");
const body = source.slice(source.indexOf("export async function dispatchAction"), source.indexOf("// Counsel veto"));
const labels = (text) => [...text.matchAll(/case ["']([\w.]+)["']:/g)].map((m) => m[1]);

/** The dispatcher's own cases. */
export const DISPATCHER_CASES = labels(body);
/** The cases the dispatcher answers "unsupported": nothing is carried out. */
export const DISPATCHER_UNSUPPORTED = [...body.matchAll(/((?:\s*case ["'][\w.]+["']:)+)\s*\{?\s*return \{ ok: false, status: 'unsupported'/g)].flatMap((m) => labels(m[1]));

const manifestActions = Object.values(SKILL_MANIFESTS).flatMap((m) => (m.actions || []).map((a) => [a.type, { ...a, connectors: m.requiredConnectors || [] }]));
/** Each manifest action with the connectors its skill requires. */
export const MANIFEST_ACTIONS = Object.fromEntries(manifestActions);

/**
 * Whether something carries the type out: a dispatcher case that does not answer "unsupported", a record engine, a
 * connector executor, or a manifest action the registry runs on this device (operationalActions.js runsOnDevice). A
 * manifest action of a connector nobody wrote an executor for runs nothing.
 */
export const executes = (type) => (DISPATCHER_CASES.includes(type) && !DISPATCHER_UNSUPPORTED.includes(type)) || Object.hasOwn(OPERATIONAL_ACTIONS, type)
  || SUPPORTED_CONNECTOR_ACTIONS.has(type) || (Object.hasOwn(MANIFEST_ACTIONS, type) && runsOnDevice(type));

/** Every action type something carries out, sorted. */
export const REAL_ACTION_TYPES = [...new Set([...DISPATCHER_CASES, ...Object.keys(MANIFEST_ACTIONS), ...Object.keys(OPERATIONAL_ACTIONS), ...SUPPORTED_CONNECTOR_ACTIONS])].filter(executes).sort();

/** An action of a type carrying a value for each parameter its manifest or operational definition names. */
export function sampleAction(type) {
  const manifest = MANIFEST_ACTIONS[type];
  if (manifest) return { type, params: Object.fromEntries(Object.keys(manifest.params || {}).map((key) => [key, `${key}-value`])) };
  if (OPERATIONAL_ACTIONS[type]) return { type, recordId: "r-1", input: { note: "fixture" } };
  return { type };
}
