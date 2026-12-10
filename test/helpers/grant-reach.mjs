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
/** The functions a function calls: bare names in its file or imported, and members of namespace imports. */
export function callsOf(key) {
  const [file] = key.split("#");
  const body = DEFS.get(key) || "", scope = SCOPES.get(file) || { ns: {} }, out = new Set();
  for (const m of body.matchAll(/(?<![\w.$])(\w+)\s*\(/g)) { const hit = !KEYWORDS.has(m[1]) && resolve(file, m[1]); if (hit && hit !== key) out.add(hit); }
  for (const m of body.matchAll(/(?<![\w.$])(\w+)\.(\w+)\s*\(/g)) { const ns = scope.ns[m[1]]; const hit = ns && resolve(ns, m[2]); if (hit) out.add(hit); }
  return out;
}
/** Every function reachable from these. */
export function closure(keys) {
  const seen = new Set(), stack = [...keys];
  while (stack.length) { const key = stack.pop(); if (seen.has(key)) continue; seen.add(key); for (const next of callsOf(key)) stack.push(next); }
  return seen;
}
/** The functions that queue a client message: a row in gmao_customer_notifications, which a contract's standing approval sends. */
export const QUEUES_CLIENT_MESSAGE = [...DEFS].filter(([, body]) => /INSERT INTO gmao_customer_notifications/.test(body)).map(([key]) => key);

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
export function engineOf(type, operationalActions) {
  const body = gmaoCase(type);
  if (body) {
    const entries = [];
    for (const m of body.matchAll(/(?<![\w.])(\w+)\s*\(/g)) { const method = facadeMethod(m[1]); if (method) entries.push(...handlerOf(`db:gmao:${method}`)); }
    return { engine: "src/services/company/gmao.js executeLocalAction", entries: [...new Set(entries)] };
  }
  const spec = operationalActions[type];
  if (spec) return { engine: "src/services/company/operationalActions.js", entries: handlerOf(`db:${spec.namespace}:${spec.method}`) };
  const team = teamExecute.match(new RegExp(`type===['"]${type.replace(".", "\\.")}['"]\\?(\\w+)\\.(\\w+)\\(`));
  if (team) return { engine: "db:teams:execute", entries: [member(team[1], team[2])].filter(Boolean) };
  const finance = FINANCE.match(new RegExp(`type === ['"]${type.replace(".", "\\.")}['"]\\)\\s*\\{([\\s\\S]*?)\\n  \\}`));
  if (finance) return { engine: "src/services/company/finance/evidence.js", entries: [...finance[1].matchAll(/store\.(\w+)\(/g)].map((m) => `renderer store#${m[1]}`) };
  return { engine: null, entries: [] };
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
