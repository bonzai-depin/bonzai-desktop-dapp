/**
 * The connector for agents on this device (TEAM_OUTCOMES standard 8): what it serves and what it served.
 *
 * Off until the owner switches it on. An agent on this device that presents the owner's token may read the
 * company's context through three read-only tools: the teams, the company register and the open tasks. An
 * agent on this device usually sends what it reads to its own model provider, so the connector follows each
 * team's privacy rule as a provider would: a team that keeps records about people or companies is served only
 * when its providers switch is on (src/shared/teamPrivacy.js). A disputed fact is served as disputed, never
 * with a value. Every call is listed with what it served from which team and which teams it withheld. Nothing
 * here writes a team's records, and nothing reaches outside this device: the listener is in agentConnectorServer.js.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { get } from "../connection.js";
import * as companyRegister from "./companyRegister.js";
import { mayUseProviders, keepsRecords } from "../../../shared/teamPrivacy.js";

export const DEFAULT_PORT = 47731;
export const TOOLS = ["list_teams", "search_register", "list_open_tasks"];
const db = () => get().db;
const parse = (value, fallback) => { try { return value ? JSON.parse(value) : fallback; } catch { return fallback; } };
const hash = (token) => createHash("sha256").update(String(token)).digest("hex");
const day = (ms) => (Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString().slice(0, 10) : "");
const KEEP = 2000;

/** The owner's switch, the port, and whether a token was issued. The token itself is never kept. */
export function settings() {
  const row = db().prepare("SELECT enabled, port, token_hash, updated_at FROM agent_connector WHERE id = 1").get();
  return { enabled: row?.enabled === 1, port: row?.port || DEFAULT_PORT, hasToken: !!row?.token_hash, updatedAt: row?.updated_at || null };
}

function save({ enabled, tokenHash, now }) {
  db().prepare("INSERT INTO agent_connector(id, enabled, port, token_hash, updated_at) VALUES(1, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET enabled = excluded.enabled, token_hash = excluded.token_hash, updated_at = excluded.updated_at")
    .run(enabled ? 1 : 0, settings().port, tokenHash, now);
}

/**
 * The owner switches the connector on or off. Switching it on issues a new token, returned once for the owner
 * to give the agent; switching it off forgets the token, so an agent that had it can no longer read anything.
 */
export function setEnabled(enabled, { now = Date.now() } = {}) {
  if (enabled !== true) { save({ enabled: false, tokenHash: null, now }); return { ...settings(), token: null }; }
  const token = `bz_${randomBytes(32).toString("base64url")}`;
  save({ enabled: true, tokenHash: hash(token), now });
  return { ...settings(), token };
}

/** A new token replaces the old one at once. */
export function rotate({ now = Date.now() } = {}) {
  if (!settings().enabled) throw new Error("Switch the connector on first.");
  return setEnabled(true, { now });
}

/** True only for the token the owner was last given, while the connector is on. */
export function verify(token) {
  const row = db().prepare("SELECT enabled, token_hash FROM agent_connector WHERE id = 1").get();
  if (row?.enabled !== 1 || !row.token_hash || typeof token !== "string" || !token) return false;
  const a = Buffer.from(hash(token), "hex"), b = Buffer.from(row.token_hash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Each team, and whether its context may be served under its privacy rule. A rehearsal team is not a team. */
export function teams() {
  return db().prepare("SELECT id, template_id, charter FROM companies ORDER BY created_at, id").all()
    .map((r) => ({ id: r.id, templateId: r.template_id, charter: parse(r.charter, {}) || {} }))
    .filter((t) => !t.charter.demoRun)
    .map((t) => ({ id: t.id, name: t.charter.name || "", records: keepsRecords(t), served: mayUseProviders(t) }));
}

const fold = (s) => companyRegister.fold(String(s || ""));

function listTeams(known) {
  const lines = known.map((t) => (t.served
    ? `${t.name}: served.`
    : `${t.name}: keeps its records about people and companies on this device. Nothing is served from it until the owner turns on its providers switch.`));
  return {
    text: lines.length ? lines.join("\n") : "No team on this device.",
    served: known.filter((t) => t.served).map((t) => ({ teamId: t.id, team: t.name, items: 1 })),
    withheld: known.filter((t) => !t.served).map((t) => ({ teamId: t.id, team: t.name })),
  };
}

function searchRegister(known, { query = "" } = {}, now) {
  const q = fold(query).trim();
  if (q.length < 2) throw new Error("Give at least two letters to search the register.");
  const byId = new Map(known.map((t) => [t.id, t]));
  const count = new Map(), withheld = new Map(), lines = [];
  for (const f of companyRegister.facts({ now })) {
    const matches = (v) => fold(`${f.subject} ${f.fact} ${v.value}`).includes(q);
    if (!f.values.some(matches) && !fold(f.subject).includes(q)) continue;
    for (const v of f.values) for (const s of v.sources) if (byId.get(s.teamId) && !byId.get(s.teamId).served) withheld.set(s.teamId, byId.get(s.teamId).name);
    // Only what a served team's records say; a fact no served team holds is not served at all.
    const shown = f.values.map((v) => ({ ...v, sources: v.sources.filter((s) => byId.get(s.teamId)?.served) })).filter((v) => v.sources.length);
    if (!shown.length || lines.length >= 40) continue;
    const cite = (sources) => sources.map((s) => `${s.team}, ${companyRegister.SOURCE[s.kind] || s.kind}, ${day(s.at)}`).join("; ");
    let line;
    // A disputed fact is said as such, with no value: no action uses either until the owner chooses.
    if (f.status === "disputed") line = `${f.kind} ${f.subject} · ${f.fact}: DISPUTED, the records disagree and the owner has not chosen; use no value (${cite(shown.flatMap((v) => v.sources))})`;
    else if (f.status === "answered") {
      const chosen = shown.find((v) => v.value === f.value);
      if (!chosen) continue;
      line = `${f.kind} ${f.subject} · ${f.fact}: "${chosen.value}" (chosen by the owner; ${cite(chosen.sources)})`;
    } else line = `${f.kind} ${f.subject} · ${f.fact}: ${shown.map((v) => `"${v.value}" (${cite(v.sources)})`).join(", ")}`;
    lines.push(line);
    for (const id of new Set(shown.flatMap((v) => v.sources.map((s) => s.teamId)))) count.set(id, (count.get(id) || 0) + 1);
  }
  return {
    text: lines.length ? lines.join("\n") : `Nothing in the register of the served teams matches "${query}".`,
    served: [...count].map(([teamId, items]) => ({ teamId, team: byId.get(teamId)?.name || "", items })),
    withheld: [...withheld].map(([teamId, team]) => ({ teamId, team })),
  };
}

function openTasks(known, { team = "" } = {}) {
  const wanted = fold(team).trim();
  const chosen = known.filter((t) => !wanted || fold(t.name) === wanted);
  if (wanted && !chosen.length) throw new Error(`No team is called "${team}".`);
  const served = chosen.filter((t) => t.served), lines = [], count = new Map();
  for (const t of served) {
    const rows = db().prepare("SELECT title, status, assignee_role, created_at FROM issues WHERE company_id = ? AND status NOT IN ('done', 'cancelled') ORDER BY created_at DESC LIMIT 50").all(t.id);
    for (const r of rows) lines.push(`${t.name} · ${r.title} · ${r.assignee_role || "unassigned"} · ${r.status} · created ${day(r.created_at)}`);
    if (rows.length) count.set(t.id, rows.length);
  }
  return {
    text: lines.length ? lines.join("\n") : "No open task in the served teams.",
    served: [...count].map(([teamId, items]) => ({ teamId, team: known.find((t) => t.id === teamId)?.name || "", items })),
    withheld: chosen.filter((t) => !t.served).map((t) => ({ teamId: t.id, team: t.name })),
  };
}

/** One call of an agent: what it is given, recorded with what it served and what it withheld. */
export function call(tool, input = {}, { client = "", now = Date.now() } = {}) {
  if (!settings().enabled) throw new Error("The connector is off.");
  if (!TOOLS.includes(tool)) throw new Error(`Unknown tool: ${tool}.`);
  const known = teams();
  const result = tool === "list_teams" ? listTeams(known) : tool === "search_register" ? searchRegister(known, input, now) : openTasks(known, input);
  const query = String(tool === "search_register" ? input.query || "" : tool === "list_open_tasks" ? input.team || "" : "").slice(0, 200);
  db().prepare("INSERT INTO agent_connector_served(at, client, tool, query, served, withheld) VALUES(?, ?, ?, ?, ?, ?)")
    .run(now, String(client || "agent").slice(0, 120), tool, query, JSON.stringify(result.served), JSON.stringify(result.withheld));
  db().prepare("DELETE FROM agent_connector_served WHERE id <= (SELECT max(id) FROM agent_connector_served) - ?").run(KEEP);
  return result;
}

/** What the connector served, newest first: every call, or the calls that served or withheld one team. */
export function served({ teamId = "", limit = 100 } = {}) {
  const rows = db().prepare("SELECT id, at, client, tool, query, served, withheld FROM agent_connector_served ORDER BY id DESC LIMIT ?").all(Math.max(1, Math.min(Number(limit) || 100, KEEP)) * (teamId ? 20 : 1));
  const out = rows.map((r) => ({ id: r.id, at: r.at, client: r.client, tool: r.tool, query: r.query, served: parse(r.served, []), withheld: parse(r.withheld, []) }))
    .filter((r) => !teamId || r.served.some((s) => s.teamId === teamId) || r.withheld.some((s) => s.teamId === teamId));
  return out.slice(0, Math.max(1, Math.min(Number(limit) || 100, KEEP)));
}
