// Where each task-grantable action's engine goes in the main process, read from the source: the engine's own code
// (gmao.js executeLocalAction, operationalActions.js, the team execute handler, the local finance reader), the IPC
// handler its call lands on (src/main/ipc/db.js), then every function those call, across src/main. A test uses it to
// find every grantable action that can queue a client message, whatever its type is called.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const rel = (file) => path.relative(ROOT, file);
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");
const KEYWORDS = new Set(["if", "for", "while", "switch", "catch", "function", "return", "typeof", "await", "new", "else", "do", "try", "with", "super"]);

// The text between the bracket at `open` and its match, skipping strings, template text, comments and regular
// expressions, whose brackets and quotes are not code.
function block(src, open) {
  const stack = [];
  const closes = { "{": "}", "(": ")", "[": "]" };
  let last = "";
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === "/" && src[i + 1] === "/") { i = src.indexOf("\n", i); if (i < 0) break; continue; }
    if (c === "/" && src[i + 1] === "*") { i = src.indexOf("*/", i + 2) + 1; if (i <= 0) break; continue; }
    if (c === '"' || c === "'") { for (i++; i < src.length && src[i] !== c; i++) if (src[i] === "\\") i++; last = "x"; continue; }
    if (c === "/" && (last === "" || /[(,=:[!&|?{};+\-*%<>~^]/.test(last) || /\b(?:return|typeof|case)$/.test(src.slice(Math.max(0, i - 7), i).trim()))) {
      // A regular expression: to its closing slash, outside character classes.
      let inClass = false;
      for (i++; i < src.length && (inClass || src[i] !== "/"); i++) { if (src[i] === "\\") i++; else if (src[i] === "[") inClass = true; else if (src[i] === "]") inClass = false; else if (src[i] === "\n") break; }
      last = "x"; continue;
    }
    if (c === "`" || (c === "}" && stack[stack.length - 1] === "${")) {
      // Template text, up to its end or to the next ${, whose code is read as code.
      if (c === "}") stack.pop();
      for (i++; i < src.length && src[i] !== "`"; i++) {
        if (src[i] === "\\") i++;
        else if (src[i] === "$" && src[i + 1] === "{") { stack.push("${"); i++; break; }
      }
      last = "x"; continue;
    }
    if (closes[c]) stack.push(c);
    else if (c === ")" || c === "]" || c === "}") { stack.pop(); if (!stack.length) return src.slice(open, i + 1); }
    if (!/\s/.test(c)) last = c;
  }
  return src.slice(open);
}
// A function's body from the end of its parameters: its block, or its expression up to the end of the statement.
function bodyAfter(src, i) {
  while (/\s/.test(src[i])) i++;
  if (src[i] === "{") return block(src, i);
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) { if (depth === 0) return src.slice(i, j); depth--; }
    else if ((c === ";" || c === "\n") && depth === 0) return src.slice(i, j);
  }
  return src.slice(i);
}
function afterParams(src, open) { return open + block(src, open).length; }

const files = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (full.endsWith(".js")) files.push(full);
  }
})(path.join(ROOT, "src/main"));

/** "file#name" → body, for every function, arrow, wrapped arrow (tx(...)), object method and property in src/main. */
export const DEFS = new Map();
const SCOPES = new Map();
const define = (file, name, body) => { const key = `${rel(file)}#${name}`; DEFS.set(key, (DEFS.get(key) || "") + "\n" + body); };
for (const file of files) {
  const src = fs.readFileSync(file, "utf8");
  const scope = { ns: {}, named: {}, all: [] };
  const target = (spec) => path.resolve(path.dirname(file), spec.endsWith(".js") ? spec : `${spec}.js`);
  for (const m of src.matchAll(/import\s+\*\s+as\s+(\w+)\s+from\s+["']([^"']+)["']/g)) scope.ns[m[1]] = rel(target(m[2]));
  for (const m of src.matchAll(/(?:import|export)\s+\{([^}]+)\}\s+from\s+["']([^"']+)["']/g)) {
    for (const part of m[1].split(",")) {
      const [name, alias] = part.trim().split(/\s+as\s+/).map((s) => s?.trim());
      if (name) scope.named[alias || name] = [rel(target(m[2])), name];
    }
  }
  for (const m of src.matchAll(/export\s+\*\s+from\s+["']([^"']+)["']/g)) scope.all.push(rel(target(m[1])));
  SCOPES.set(rel(file), scope);
  for (const m of src.matchAll(/function\s*\*?\s*(\w+)\s*\(/g)) define(file, m[1], bodyAfter(src, afterParams(src, m.index + m[0].length - 1)));
  for (const m of src.matchAll(/(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s*)?(\([^()]*(?:\([^()]*\)[^()]*)*\)|\w+)\s*=>/g)) define(file, m[1], bodyAfter(src, m.index + m[0].length));
  for (const m of src.matchAll(/(?:const|let|var)\s+(\w+)\s*=\s*\w+\(\s*(?:async\s*)?(?:\(|function)/g)) define(file, m[1], block(src, src.indexOf("(", m.index + m[0].indexOf("=") )));
  for (const m of src.matchAll(/(?:^|[\s,{])(?:async\s+)?(\w+)\s*\(/gm)) {
    if (KEYWORDS.has(m[1])) continue;
    const open = m.index + m[0].length - 1, end = afterParams(src, open);
    if (/^\s*\{/.test(src.slice(end, end + 20)) && !/function\s*$|\.\s*$/.test(src.slice(Math.max(0, m.index - 12), m.index + 1))) define(file, m[1], block(src, src.indexOf("{", end)));
  }
  for (const m of src.matchAll(/(\w+)\s*:\s*(?:async\s*)?(?:function\s*\w*\s*)?(\([^()]*(?:\([^()]*\)[^()]*)*\)|\w+)\s*(=>)?\s*(?=[{(\w])/g)) {
    if (!m[3] && !/function/.test(m[0])) continue;
    define(file, m[1], bodyAfter(src, m.index + m[0].length));
  }
}

function resolve(file, name) {
  if (DEFS.has(`${file}#${name}`)) return `${file}#${name}`;
  const scope = SCOPES.get(file);
  if (scope?.named[name]) return resolve(...scope.named[name]);
  for (const other of scope?.all || []) { const hit = resolve(other, name); if (hit) return hit; }
  return null;
}
/**
 * The functions a function calls: bare names in its file or imported, members of namespace imports, and in the IPC
 * file the members of the services its factories build (`delivery.sendStatusMails(...)` in the gmaoMutation wrapper).
 */
export function callsOf(key) {
  const [file] = key.split("#");
  const body = DEFS.get(key) || "", scope = SCOPES.get(file) || { ns: {} }, out = new Set();
  for (const m of body.matchAll(/(?<![\w.$])(\w+)\s*\(/g)) { const hit = !KEYWORDS.has(m[1]) && resolve(file, m[1]); if (hit && hit !== key) out.add(hit); }
  for (const m of body.matchAll(/(?<![\w.$])(\w+)\.(\w+)\s*\(/g)) {
    const ns = scope.ns[m[1]];
    const hit = ns ? resolve(ns, m[2]) : file === DB ? member(m[1], m[2]) : null;
    if (hit) out.add(hit);
  }
  return out;
}
/** Every function reachable from these; a function in `stop` is reached but not followed further. */
export function closure(keys, stop = new Set()) {
  const seen = new Set(), stack = [...keys];
  while (stack.length) {
    const key = stack.pop();
    if (seen.has(key)) continue;
    seen.add(key);
    if (!stop.has(key)) for (const next of callsOf(key)) stack.push(next);
  }
  return seen;
}
/** The functions that queue a client message: a row in gmao_customer_notifications, which a contract's standing approval sends. */
export const QUEUES_CLIENT_MESSAGE = [...DEFS].filter(([, body]) => /INSERT INTO gmao_customer_notifications/.test(body)).map(([key]) => key);

// ── What reaches a client or the public ──
// A service built by a factory handed `request` (createDeliveryService({ request })) calls the network through it.
const NETWORK_FILES = new Set([...SCOPES.keys()].filter((file) => /function\s+create\w+\(\s*\{[^}]*\brequest\b/.test(read(file))));
/**
 * The kinds of output that reach a client, a technician or the public, each told by what a function's body does. A
 * function is a sink when its own body does one of these. published_content is not one, whatever its name: it is the
 * team's own catalog of deliverables (Results), and leaves only through a delivery the owner approves on its own.
 */
export const CLIENT_SINKS = {
  "queues a client message": (key, body) => /INSERT INTO gmao_customer_notifications/.test(body),
  "writes a message in the outbox": (key, body) => /INSERT INTO gmao_outbox|UPDATE gmao_outbox SET/.test(body),
  "opens or changes a client or technician link, or the portal": (key, body) => /(?:INSERT INTO|UPDATE)\s+gmao_(?:client_links|technician_links|client_portal)\b/.test(body),
  "asks a client to approve a quote through a link": (key, body) => /(?:INSERT INTO|UPDATE)\s+gmao_client_quote_approvals\b/.test(body),
  "publishes a report on a client's page": (key, body) => key.startsWith("src/main/db/repos/gmaoClientReports.js#") && /UPDATE gmao_actions SET status='done'/.test(body),
  "calls the network": (key, body) => /(?:(?<![\w.$])|\b(?:net|globalThis)\.)fetch\s*\(|\bnet\.request\s*\(|\bhttps?\.(?:request|get)\s*\(|\.loadURL\s*\(/.test(body)
    || (NETWORK_FILES.has(key.split("#")[0]) && /(?<![\w.$])request\s*\(/.test(body)),
};
/** Each function that is a sink, with what it does. */
export const SINKS = new Map([...DEFS].flatMap(([key, body]) => Object.entries(CLIENT_SINKS).filter(([, is]) => is(key, body)).map(([what]) => [key, what])));
/**
 * Where the reading stops, accepted, each with the owner's decision that covers it:
 * - The flush after every work order change (gmaoMutation → delivery.sendStatusMails) sends only notifications
 *   already marked ready under a contract's standing approval: the owner approved that policy, for those events, to
 *   that client. What a grantable action queues there is checked by main before it runs (shared/clientMessages.js).
 * - A client reading a work order's new state through an active portal link is not a sink at all: the link is the
 *   owner's standing publication. Opening, changing or approving through a link is one, above.
 */
export const ACCEPTED = new Set(["src/main/gmao/delivery.js#sendStatusMails"]);
/**
 * The owner's own calendar (review 73, D1). After a change to the team's work, main writes the planned visits in the
 * calendar account the owner named (gmao/calendar.js holdVisits, started by the wrapper of every work order handler).
 * It calls the network after work an agent can be granted, so the reading knows it as an output of its own kind. It
 * is not a client-facing one, and the reading stops there, only while four conditions hold. Each is proved by
 * test/grant-reach.test.mjs, on the real pass (test/fixtures/company/calendar-reach.js) and in the source:
 *  1. nothing is asked of a calendar without the owner's standing instruction on record, for an account still connected;
 *  2. a request goes only to the calendar connector that instruction names, of this team;
 *  3. an event invites nobody and notifies nobody (no attendee, sendUpdates=none): no third party is reached;
 *  4. no action an agent can be granted gives, changes or takes back the instruction.
 */
export const OWNER_CALENDAR = "src/main/gmao/calendar.js#holdVisits";
export const OWNER_OUTPUTS = new Map([[OWNER_CALENDAR, "writes a planned visit in the owner's calendar"]]);
const STOPS = new Set([...ACCEPTED, ...OWNER_OUTPUTS.keys()]);

// ── The IPC handlers of src/main/ipc/db.js, and what each calls ──
const DB = "src/main/ipc/db.js";
const db = read(DB);
const dbScope = SCOPES.get(DB);
// A name in db.js: a namespace import, a service a factory builds (createDeliveryService → delivery.js), or a
// local object spreading repos (const grants = {...companyGrants, readDocument() {...}}).
function filesOf(alias) {
  if (dbScope.ns[alias]) return [dbScope.ns[alias]];
  const factory = db.match(new RegExp(`const\\s+${alias}\\s*=\\s*(\\w+)\\(`));
  if (factory && dbScope.named[factory[1]]) {
    // The service the factory builds, then the repos it is handed ({repo: companyTenders}), whose methods it serves.
    const args = block(db, db.indexOf("(", factory.index + factory[0].length - 1));
    return [dbScope.named[factory[1]][0], ...[...args.matchAll(/:\s*(\w+)\s*[,}]/g)].flatMap((m) => (dbScope.ns[m[1]] ? [dbScope.ns[m[1]]] : []))];
  }
  const object = db.match(new RegExp(`const\\s+${alias}\\s*=\\s*\\{`));
  if (object) {
    const text = block(db, db.indexOf("{", object.index));
    return [DB, ...[...text.matchAll(/\.\.\.(\w+)/g)].flatMap((m) => filesOf(m[1]))];
  }
  return [];
}
const member = (alias, name) => filesOf(alias).map((file) => resolve(file, name)).find(Boolean) || null;
const operational = (() => {
  const m = db.match(/const operationalRepos\s*=\s*\{/);
  const text = block(db, db.indexOf("{", m.index)).slice(1, -1);
  const map = {};
  for (const part of text.split(/,(?![^{]*\})/)) {
    const [key, value] = part.split(":").map((s) => s?.trim());
    if (!key) continue;
    map[key] = !value ? [key] : value.startsWith("{") ? [...value.matchAll(/\.\.\.(\w+)/g)].map((x) => x[1]) : [value];
  }
  return map;
})();
/** The main functions the IPC channel's handler calls. */
export function handlerOf(channel) {
  const literal = db.match(new RegExp(`ipcMain\\.handle\\(\\s*["'\`]${channel.replace(/[.$]/g, "\\$&")}["'\`]\\s*,`));
  if (literal) {
    const text = block(db, db.indexOf("(", literal.index));
    const out = [];
    // A wrapper or helper of the IPC file the handler calls by name (gmaoMutation), then the repos it hands it.
    for (const m of text.matchAll(/(?<![\w.$])(\w+)\s*\(/g)) { const hit = !KEYWORDS.has(m[1]) && DEFS.has(`${DB}#${m[1]}`) && `${DB}#${m[1]}`; if (hit) out.push(hit); }
    for (const m of text.matchAll(/(?<![\w.])(\w+)\.(\w+)\s*\(?/g)) { const hit = member(m[1], m[2]); if (hit) out.push(hit); }
    return [...new Set(out)];
  }
  for (const m of db.matchAll(/for\s*\(\s*const\s+(\w+)\s+of\s+\[([^\]]*)\]\s*\)\s*\{?\s*ipcMain\.handle\(\s*['"]([^'"]+)['"]\s*\+\s*\1/g)) {
    const names = [...m[2].matchAll(/['"](\w+)['"]/g)].map((x) => x[1]);
    const name = channel.slice(m[3].length);
    if (!channel.startsWith(m[3]) || !names.includes(name)) continue;
    const text = block(db, db.indexOf("(", m.index + m[0].indexOf("ipcMain.handle")));
    const alias = text.match(new RegExp(`(\\w+)\\[${m[1]}\\]`));
    return alias ? [member(alias[1], name)].filter(Boolean) : [];
  }
  const [, namespace, method] = channel.split(":");
  if (operational[namespace]) return [operational[namespace].map((alias) => member(alias, method)).find(Boolean)].filter(Boolean);
  return [];
}

// ── The engines ──
const gmaoEngine = read("src/services/company/gmao.js");
const localSwitch = gmaoEngine.slice(gmaoEngine.indexOf("export async function executeLocalAction"));
function gmaoCase(type) {
  const start = localSwitch.search(new RegExp(`case\\s+["']${type.replace(".", "\\.")}["']`));
  if (start < 0) return null;
  const rest = localSwitch.slice(start + 5);
  const end = rest.search(/\n\s*(?:case\s+["']|default\s*:)/);
  return rest.slice(0, end < 0 ? undefined : end);
}
const facadeMethod = (name) => gmaoEngine.match(new RegExp(`export (?:const|function|async function) ${name}\\b[^\\n]*?(?:requireApi|api)\\(\\)\\??\\.(\\w+)\\(`))?.[1] || null;
const teamExecute = (() => { const i = db.indexOf("'db:teams:execute'"); return block(db, db.lastIndexOf("(", i)); })();
const FINANCE = read("src/services/company/finance/evidence.js");

/**
 * The engine of a grantable action and the main functions it calls: `{ engine, entries }`. `entries` are
 * "file#name" keys; an engine that stays in the renderer and only reads lists its own reads.
 */
// What an engine case may call without reaching main: the language's own constructors.
const LANGUAGE = new Set(["Error", "Date", "Number", "String", "Boolean", "Array", "Object", "Promise", "Set", "Map", "JSON"]);
// A function of the renderer's gmao.js: its body, so a local helper an engine case calls is read too.
const localBody = (name) => {
  const m = gmaoEngine.match(new RegExp(`(?:^|\\n)(?:export\\s+)?(?:async\\s+)?function\\s+${name}\\s*\\(`));
  return m ? bodyAfter(gmaoEngine, afterParams(gmaoEngine, m.index + m[0].length - 1)) : null;
};
// The main functions an engine case reaches, following local helpers, and every call it makes that is none of a
// facade method, a local helper or the language's own: what this reading cannot resolve.
export function caseReach(body, seen = new Set()) {
  const entries = [], unresolved = [];
  for (const m of body.matchAll(/(?<![\w.$])(\w+)\s*\(/g)) {
    const name = m[1];
    if (KEYWORDS.has(name) || LANGUAGE.has(name) || seen.has(name)) continue;
    const method = facadeMethod(name);
    if (method) { entries.push(...handlerOf(`db:gmao:${method}`)); continue; }
    const local = localBody(name);
    if (local) { seen.add(name); const inner = caseReach(local, seen); entries.push(...inner.entries); unresolved.push(...inner.unresolved); continue; }
    unresolved.push(name);
  }
  return { entries, unresolved };
}

export function engineOf(type, operationalActions) {
  const body = gmaoCase(type);
  if (body) {
    const { entries, unresolved } = caseReach(body);
    return { engine: "src/services/company/gmao.js executeLocalAction", entries: [...new Set(entries)], unresolved: [...new Set(unresolved)] };
  }
  const spec = operationalActions[type];
  if (spec) {
    const entries = handlerOf(`db:${spec.namespace}:${spec.method}`);
    return { engine: "src/services/company/operationalActions.js", entries, unresolved: entries.length ? [] : [`db:${spec.namespace}:${spec.method}`] };
  }
  const team = teamExecute.match(new RegExp(`type===['"]${type.replace(".", "\\.")}['"]\\?(\\w+)\\.(\\w+)\\(`));
  if (team) {
    const hit = member(team[1], team[2]);
    return { engine: "db:teams:execute", entries: [hit].filter(Boolean), unresolved: hit ? [] : [`${team[1]}.${team[2]}`] };
  }
  const finance = FINANCE.match(new RegExp(`type === ['"]${type.replace(".", "\\.")}['"]\\)\\s*\\{([\\s\\S]*?)\\n  \\}`));
  if (finance) return { engine: "src/services/company/finance/evidence.js", entries: [...finance[1].matchAll(/store\.(\w+)\(/g)].map((m) => `renderer store#${m[1]}`), unresolved: [] };
  return { engine: null, entries: [], unresolved: [] };
}

/** The names of every function that can queue a client message, through any number of calls. */
// Only functions a repo or a gmao service exports by that name, and never the name of a built-in method.
const BUILT_IN = new Set(["add", "apply", "call", "bind", "push", "set", "get", "has", "delete", "map", "filter", "find", "some", "every", "run", "all", "prepare", "then", "catch", "finally", "send", "write", "read", "open", "close", "start", "stop", "emit", "on", "once", "resolve", "reject", "update", "save", "load", "list"]);
const exported = (key) => {
  const [file, name] = key.split("#");
  return /^src\/main\/(?:db\/repos|gmao)\//.test(file) && new RegExp(`export\\s+(?:async\\s+)?(?:function\\s*\\*?\\s*|const\\s+)${name}\\b|^\\s+(?:async\\s+)?${name}\\s*\\(|^\\s+${name}\\s*[,}]`, "m").test(read(file));
};
export const QUEUEING_NAMES = (() => {
  const sinks = new Set(QUEUES_CLIENT_MESSAGE), names = new Set();
  for (const key of DEFS.keys()) {
    const name = key.split("#")[1];
    if (!BUILT_IN.has(name) && exported(key) && [...closure([key])].some((k) => sinks.has(k))) names.add(name);
  }
  return names;
})();

/**
 * Whether these entries can queue a client message: a call path to one, or a call through an object this reading
 * cannot follow (a repo handed to a factory, `repo.transitionWorkOrder(...)`) to a function of that name.
 */
export function queuesClientMessage(entries) {
  const reach = closure(entries.filter((key) => DEFS.has(key)));
  const sinks = new Set(QUEUES_CLIENT_MESSAGE);
  const via = [...reach].filter((key) => sinks.has(key));
  for (const key of reach) {
    const scope = SCOPES.get(key.split("#")[0]) || { ns: {} };
    for (const m of (DEFS.get(key) || "").matchAll(/(?<![\w.$])(\w+)\.(\w+)\s*\(/g)) {
      if (!scope.ns[m[1]] && QUEUEING_NAMES.has(m[2])) via.push(`${key} → ${m[1]}.${m[2]}`);
    }
  }
  return via;
}

/**
 * Every client-facing output these entries can reach, as "what · through", following calls across files and the
 * wrappers around them, and stopping, accepted, where ACCEPTED says. A call through an object this reading cannot
 * follow counts by the name of a repo function that reaches a sink.
 */
export function clientOutputs(entries) {
  const reach = closure(entries.filter((key) => DEFS.has(key)), STOPS);
  const out = [];
  // An output to the owner's own account is listed by ownerOutputs, under its conditions; it is not a client's.
  for (const key of reach) if (SINKS.has(key) && !OWNER_OUTPUTS.has(key)) out.push(`${SINKS.get(key)} · ${key}`);
  for (const key of reach) {
    const scope = SCOPES.get(key.split("#")[0]) || { ns: {} };
    for (const m of (DEFS.get(key) || "").matchAll(/(?<![\w.$])(\w+)\.(\w+)\s*\(/g)) {
      if (!scope.ns[m[1]] && !(key.startsWith(`${DB}#`) && member(m[1], m[2])) && SINK_NAMES.has(m[2])) out.push(`${SINK_NAMES.get(m[2])} · ${key} → ${m[1]}.${m[2]}`);
    }
  }
  return [...new Set(out)].sort();
}
/** Every output to the owner's own accounts these entries can reach (OWNER_OUTPUTS), as "what · through". */
export function ownerOutputs(entries) {
  const reach = closure(entries.filter((key) => DEFS.has(key)), STOPS);
  return [...reach].filter((key) => OWNER_OUTPUTS.has(key)).map((key) => `${OWNER_OUTPUTS.get(key)} · ${key}`).sort();
}
/** The names of repo functions that reach a sink, through any number of calls, with what it does. */
export const SINK_NAMES = (() => {
  const names = new Map();
  for (const key of DEFS.keys()) {
    const name = key.split("#")[1];
    if (BUILT_IN.has(name) || !exported(key)) continue;
    const hit = [...closure([key], ACCEPTED)].find((k) => SINKS.has(k));
    if (hit && !names.has(name)) names.set(name, SINKS.get(hit));
  }
  return names;
})();
