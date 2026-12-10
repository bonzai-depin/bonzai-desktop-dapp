/**
 * The company register: what the teams of this device know about the company's customers, sites, people,
 * suppliers, terms and who decides, built by code from the records the teams keep (maintenance, sales and
 * billing customers and sites, contracts and billing terms, purchasing suppliers and approvers; documents
 * read by intake reach it through the records they filed). A model never writes an entry.
 *
 * Every fact keeps each value with the record it came from and the date that record last changed. When two
 * current records disagree, the fact is disputed: both values are kept, one question goes in the brief of each
 * team that holds one, and no action uses either until the owner chooses. A newer record never replaces an
 * older one by being newer. The owner's choice holds while the values it chose among stand; a record that
 * changes again reopens the question.
 *
 * What leaves the device follows each team's privacy rule: a prompt that may reach a provider carries no value
 * from a records team whose providers switch is off (see src/shared/teamPrivacy.js).
 *
 * A register is kept per business (migration 0051). Teams whose billing terms bill as one business (the same
 * SIREN) read one register, and so do teams the owner joined from the register view; any other team has its own.
 * Two unrelated businesses on one device are never compared: the owner's company and a test team may each have a
 * customer called ACME at its own address, and neither is wrong. The owner's answers hold in their register only.
 */
import { randomUUID as uuid } from "node:crypto";
import { get } from "../connection.js";
import * as audit from "./audit.js";
import { mayUseProviders } from "../../../shared/teamPrivacy.js";
import { fold, norm } from "../../../shared/registerGuard.js";

export { fold, norm };

const db = () => get().db;
const parse = (value, fallback) => { try { return value ? JSON.parse(value) : fallback; } catch { return fallback; } };
const day = (ms) => (Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString().slice(0, 10) : "");
/** Facts that hold several values at once: a person may be the contact of two customers. Never disputed. */
const LISTS = new Set(["contact_for"]);
/** Facts whose values are words of the app, not data an action could carry: they are said, never searched for in an action. */
const CODES = new Set(["approves", "deputy_for", "renewal", "cadence", "channel", "contact_for"]);

/** The SIREN a registration number names: its first nine digits, when it is a SIREN or a SIRET. */
const sirenOf = (registration) => {
  const digits = String(registration ?? "").replace(/\D/g, "");
  return /^\d{9}(?:\d{5})?$/.test(digits) ? digits.slice(0, 9) : null;
};

/**
 * Which register each team reads. Teams that bill as one business (the issuer SIREN of their billing terms) share
 * one, and so do teams the owner joined; the joins are followed, so three teams joined two by two read one. A
 * register is named by the smallest SIREN among its teams, or else by its first team: the name the owner's answers
 * are kept under.
 */
function scopesOf(ids) {
  const parent = new Map(ids.map((id) => [id, id]));
  const find = (x) => { while (parent.get(x) !== x) x = parent.get(x); return x; };
  const union = (a, b) => { const x = find(a), y = find(b); if (x !== y) parent.set(x < y ? y : x, x < y ? x : y); };
  const sirens = new Map(), firstOf = new Map(), joins = new Map();
  for (const p of db().prepare("SELECT company_id, data FROM company_billing_profiles ORDER BY company_id, id").all()) {
    const siren = parent.has(p.company_id) ? sirenOf((parse(p.data, {}) || {}).issuer?.registration) : null;
    if (!siren) continue;
    if (!sirens.has(p.company_id)) sirens.set(p.company_id, new Set());
    sirens.get(p.company_id).add(siren);
    if (firstOf.has(siren)) union(firstOf.get(siren), p.company_id);
    else firstOf.set(siren, p.company_id);
  }
  for (const j of db().prepare("SELECT team_id, other_id, joined_by, joined_at FROM company_register_joins").all()) {
    if (!parent.has(j.team_id) || !parent.has(j.other_id)) continue;
    union(j.team_id, j.other_id);
    for (const id of [j.team_id, j.other_id]) {
      if (!joins.has(id)) joins.set(id, []);
      joins.get(id).push({ teamId: id === j.team_id ? j.other_id : j.team_id, by: j.joined_by || "", at: j.joined_at });
    }
  }
  const named = new Map();
  for (const id of ids) {
    const root = find(id), own = [...(sirens.get(id) || [])].sort();
    if (own.length && (!named.has(root) || own[0] < named.get(root).slice(6))) named.set(root, `siren:${own[0]}`);
  }
  return new Map(ids.map((id) => {
    const root = find(id);
    return [id, { scope: named.get(root) || `team:${root}`, sirens: [...(sirens.get(id) || [])].sort(), joins: joins.get(id) || [] }];
  }));
}

/**
 * The teams of this device as their privacy rule reads them, each with the register it reads. Demonstration runs
 * are not the owner's company.
 */
function teams() {
  const out = new Map();
  for (const r of db().prepare("SELECT id, template_id, charter FROM companies").all()) {
    const charter = parse(r.charter, {}) || {};
    if (charter.demoRun) continue;
    out.set(r.id, { id: r.id, name: charter.name || "", team: { templateId: r.template_id, charter } });
  }
  for (const [id, scope] of scopesOf([...out.keys()])) Object.assign(out.get(id), scope);
  return out;
}
/** The register a team reads. */
function scopeOf(companyId, known) {
  const team = known.get(companyId);
  if (!team) throw new Error("Team not found.");
  return team.scope;
}

/** Every fact the records state, with its source. Deterministic: the same records give the same entries. */
function derive(known) {
  const out = [];
  const add = (kind, subject, subjectKey, fact, value, teamId, sourceKind, sourceId, at) => {
    const text = String(value ?? "").trim();
    if (!text || !String(subject || "").trim() || !known.has(teamId)) return;
    out.push({ kind, subject: String(subject).trim().slice(0, 200), subjectKey, fact, value: text.slice(0, 500), teamId, scope: known.get(teamId).scope, sourceKind, sourceId, at: Number(at) || 0 });
  };
  // Customers, as maintenance, sales and billing teams keep them.
  for (const c of db().prepare("SELECT id, company_id, name, contact_name, email, phone, address, updated_at FROM gmao_clients WHERE active=1").all()) {
    for (const [fact, value] of [["address", c.address], ["email", c.email], ["phone", c.phone], ["contact", c.contact_name]]) add("customer", c.name, fold(c.name), fact, value, c.company_id, "client", c.id, c.updated_at);
    if (c.contact_name) add("person", c.contact_name, fold(c.contact_name), "contact_for", c.name, c.company_id, "client", c.id, c.updated_at);
  }
  // Sites, named with their customer: two customers may each have a "Siège".
  for (const s of db().prepare("SELECT s.id, s.company_id, s.name, s.address, s.commune, s.updated_at, c.name AS client FROM gmao_sites s LEFT JOIN gmao_clients c ON c.id=s.client_id WHERE s.active=1").all()) {
    const subject = s.client ? `${s.name} (${s.client})` : s.name, key = `${fold(s.client || "")}/${fold(s.name)}`;
    for (const [fact, value] of [["address", s.address], ["commune", s.commune]]) add("site", subject, key, fact, value, s.company_id, "site", s.id, s.updated_at);
  }
  // Terms: the contract a maintenance team works under, each customer's service contract, and its billing terms.
  for (const k of db().prepare("SELECT * FROM gmao_contracts").all()) {
    for (const [fact, value] of [["holder", k.holder_name], ["market_number", k.market_number], ["starts", day(k.starts_at)], ["ends", day(k.ends_at)], ["renewal", k.renewal_type], ["contact", k.client_contact_name], ["email", k.client_email], ["phone", k.client_phone], ["emergency_phone", k.emergency_phone]])
      add("term", k.name, fold(k.name), fact, value, k.company_id, "contract", k.id, k.updated_at);
  }
  for (const k of db().prepare("SELECT k.id, k.company_id, k.name, k.reference, k.starts_at, k.ends_at, k.updated_at, c.name AS client FROM gmao_service_contracts k LEFT JOIN gmao_clients c ON c.id=k.client_id").all()) {
    const key = `${fold(k.client || "")}/${fold(k.name)}`, subject = k.client ? `${k.name} (${k.client})` : k.name;
    for (const [fact, value] of [["reference", k.reference], ["starts", day(k.starts_at)], ["ends", day(k.ends_at)]]) add("term", subject, key, fact, value, k.company_id, "service_contract", k.id, k.updated_at);
  }
  for (const p of db().prepare("SELECT p.id, p.company_id, p.name, p.data, p.updated_at, c.name AS client FROM company_billing_profiles p LEFT JOIN gmao_service_contracts k ON k.id=p.service_contract_id LEFT JOIN gmao_clients c ON c.id=k.client_id").all()) {
    const d = parse(p.data, {}) || {}, key = `billing:${fold(p.client || "")}/${fold(p.name)}`, subject = p.client ? `${p.name} (${p.client})` : p.name;
    for (const [fact, value] of [["cadence", d.cadence], ["channel", d.channel], ["market_number", d.marketReference], ["legal_commitment", d.legalCommitment], ["service_code", d.recipient?.serviceCode]])
      add("term", subject, key, fact, value, p.company_id, "billing_profile", p.id, p.updated_at);
  }
  // Suppliers and the people who answer for them, as purchasing teams keep them.
  for (const r of db().prepare("SELECT id, company_id, data, updated_at FROM purchasing_records WHERE kind='supplier'").all()) {
    const s = parse(r.data, {}) || {};
    if (!s.name) continue;
    for (const channel of ["email", "phone", "whatsapp"]) {
      const contact = (s.contacts || []).find((c) => c.channel === channel);
      if (contact) add("supplier", s.name, fold(s.name), channel, contact.address, r.company_id, "supplier", r.id, r.updated_at);
    }
    for (const c of (s.contacts || []).filter((c) => c.name)) {
      add("person", c.name, fold(c.name), "contact_for", s.name, r.company_id, "supplier", r.id, r.updated_at);
      add("person", c.name, fold(c.name), c.channel, c.address, r.company_id, "supplier", r.id, r.updated_at);
    }
  }
  // Who decides: each purchasing team's named approvers. A team's policy is its own: two teams may differ without disagreeing.
  for (const p of db().prepare("SELECT company_id, data, updated_at FROM purchasing_settings").all()) {
    const policy = parse(p.data, {}) || {};
    for (const a of policy.approvers || []) {
      if (!a?.name) continue;
      const key = `${p.company_id}:${fold(a.name)}`;
      add("decider", a.name, key, "approves", a.direction ? "purchases_direction" : "purchases", p.company_id, "purchasing_policy", p.company_id, p.updated_at);
      if (a.deputyFor) add("decider", a.name, key, "deputy_for", (policy.approvers.find((b) => b.id === a.deputyFor) || {}).name || a.deputyFor, p.company_id, "purchasing_policy", p.company_id, p.updated_at);
    }
  }
  return out;
}

/**
 * Brings the stored register in line with the records: new facts in, changed values updated, gone records out,
 * and each row in the register of its team's business. A row that moves to another register (two teams joined or
 * separated, a team billing as another business) takes the owner's answers on its fact along: an answer holds only
 * among the very values it chose among, so it is never wrong where those values meet again.
 */
export function refresh(now = Date.now(), known = teams()) {
  const entries = derive(known);
  return db().transaction(() => {
    const key = (k) => [k.kind, k.subjectKey ?? k.subject_key, k.fact, k.teamId ?? k.source_team_id, k.sourceKind ?? k.source_kind, k.sourceId ?? k.source_id].join("\u0001");
    const stored = new Map(db().prepare("SELECT * FROM company_register").all().map((r) => [key(r), r]));
    const insert = db().prepare("INSERT INTO company_register (id, kind, subject_key, subject, fact, value, source_team_id, source_kind, source_id, source_at, seen_at, scope) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)");
    const update = db().prepare("UPDATE company_register SET subject=?, value=?, source_at=?, seen_at=?, scope=? WHERE id=?");
    const carry = db().prepare("INSERT OR IGNORE INTO company_register_scoped_answers (scope, kind, subject_key, fact, value, among, answered_by, answered_at) SELECT ?, kind, subject_key, fact, value, among, answered_by, answered_at FROM company_register_scoped_answers WHERE scope=? AND kind=? AND subject_key=? AND fact=?");
    const kept = new Set();
    for (const e of entries) {
      const k = key(e);
      if (kept.has(k)) continue;
      kept.add(k);
      const row = stored.get(k);
      if (!row) insert.run(uuid(), e.kind, e.subjectKey, e.subject, e.fact, e.value, e.teamId, e.sourceKind, e.sourceId, e.at, now, e.scope);
      else if (row.value !== e.value || row.subject !== e.subject || row.source_at !== e.at || row.scope !== e.scope) {
        if (row.scope && row.scope !== e.scope) carry.run(e.scope, row.scope, e.kind, e.subjectKey, e.fact);
        update.run(e.subject, e.value, e.at, now, e.scope, row.id);
      }
    }
    const remove = db().prepare("DELETE FROM company_register WHERE id=?");
    for (const [k, row] of stored) if (!kept.has(k)) remove.run(row.id);
    return kept.size;
  })();
}

/**
 * The register as facts: each with its values, every value with its sources (team, record, date), and its
 * status: "single" (one source), "agreed" (several sources, one value), "listed" (several values a fact may
 * hold at once), "disputed", or "answered" (the owner chose among the values). `scope` reads one register; without
 * it, every register of the device, each fact still compared only within its own.
 */
export function facts({ now = Date.now(), known = teams(), scope = null } = {}) {
  refresh(now, known);
  const rows = scope
    ? db().prepare("SELECT * FROM company_register WHERE scope=? ORDER BY kind, subject_key, fact, source_at DESC").all(scope)
    : db().prepare("SELECT * FROM company_register ORDER BY scope, kind, subject_key, fact, source_at DESC").all();
  const scoped = new Map(db().prepare("SELECT * FROM company_register_scoped_answers").all().map((a) => [[a.scope, a.kind, a.subject_key, a.fact].join("|"), a]));
  // Answers given before registers were kept per business hold where the very values they chose among meet again.
  const legacy = new Map(db().prepare("SELECT * FROM company_register_answers").all().map((a) => [[a.kind, a.subject_key, a.fact].join("|"), a]));
  const groups = new Map();
  for (const r of rows) {
    if (!known.has(r.source_team_id)) continue;
    const key = [r.kind, r.subject_key, r.fact].join("|"), id = `${r.scope}|${key}`;
    if (!groups.has(id)) groups.set(id, { key, scope: r.scope, kind: r.kind, subject: r.subject, subjectKey: r.subject_key, fact: r.fact, values: [] });
    const g = groups.get(id), n = norm(r.fact, r.value);
    // One subject, one name: the records' own spelling, written in capitals only when every record writes it so.
    const shouting = (t) => t === t.toUpperCase() && t !== t.toLowerCase();
    if (shouting(g.subject) && !shouting(r.subject)) g.subject = r.subject;
    let v = g.values.find((x) => x.norm === n);
    if (!v) g.values.push((v = { value: r.value, norm: n, sources: [] }));
    v.sources.push({ teamId: r.source_team_id, team: known.get(r.source_team_id)?.name || "", kind: r.source_kind, id: r.source_id, at: r.source_at });
  }
  const out = [];
  for (const g of groups.values()) {
    const sources = g.values.flatMap((v) => v.sources);
    g.at = Math.max(...sources.map((s) => s.at));
    g.teams = [...new Set(sources.map((s) => s.teamId))];
    const among = g.values.map((v) => v.norm).sort().join("\n");
    const answer = [scoped.get(`${g.scope}|${g.key}`), legacy.get(g.key)].find((a) => a && a.among === among);
    if (g.values.length === 1) { g.status = sources.length > 1 ? "agreed" : "single"; g.value = g.values[0].value; }
    else if (LISTS.has(g.fact)) { g.status = "listed"; g.value = g.values.map((v) => v.value).join(", "); }
    else if (answer && g.values.some((v) => v.norm === norm(g.fact, answer.value))) {
      g.status = "answered";
      g.value = g.values.find((v) => v.norm === norm(g.fact, answer.value)).value;
      g.answer = { value: g.value, by: answer.answered_by || "", at: answer.answered_at };
    } else { g.status = "disputed"; g.value = null; }
    g.among = among;
    for (const v of g.values) delete v.norm;
    out.push(g);
  }
  return out;
}

const ORDER = { disputed: 0, answered: 1, agreed: 2, listed: 3, single: 4 };
const KINDS = ["customer", "site", "person", "supplier", "term", "decider"];
/**
 * The register as a team's screen shows it: every fact of its business, the disputed first, then by kind and
 * subject; the teams that read it, each with why (the same SIREN, or the owner's join), and the other teams of the
 * device the owner may join it with.
 */
export function read(companyId, { now = Date.now() } = {}) {
  const known = teams(), scope = scopeOf(companyId, known);
  const all = facts({ now, known, scope }).sort((a, b) => ORDER[a.status] - ORDER[b.status] || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.subject.localeCompare(b.subject) || a.fact.localeCompare(b.fact));
  for (const f of all) delete f.among;
  const members = [...known.values()].filter((t) => t.scope === scope);
  const shared = (t) => t.sirens.find((s) => members.some((m) => m.id !== t.id && m.sirens.includes(s))) || null;
  const byName = (a, b) => Number(b.id === companyId) - Number(a.id === companyId) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  return {
    facts: all, disputed: all.filter((f) => f.status === "disputed").length, teams: members.length,
    members: members.sort(byName).map((t) => {
      const join = t.joins.filter((j) => known.get(j.teamId)?.scope === scope).sort((a, b) => b.at - a.at)[0];
      return { id: t.id, name: t.name, current: t.id === companyId, siren: shared(t), joined: join ? { by: join.by, at: join.at } : null };
    }),
    others: [...known.values()].filter((t) => t.scope !== scope).sort(byName).map((t) => ({ id: t.id, name: t.name })),
  };
}

/**
 * The owner joins another team's register with this team's: both teams read one register from now on, and a fact
 * their records state differently becomes a question. Undone by `separate`.
 */
export function join(companyId, { teamId, joinedBy = "", now = Date.now() } = {}) {
  const known = teams();
  if (!known.has(companyId) || !known.has(teamId) || teamId === companyId) throw new Error("Team not found.");
  const [a, b] = [companyId, teamId].sort();
  db().prepare("INSERT INTO company_register_joins (team_id, other_id, joined_by, joined_at) VALUES (?,?,?,?) ON CONFLICT(team_id, other_id) DO NOTHING")
    .run(a, b, String(joinedBy || "").trim().slice(0, 120) || null, now);
  audit.append(companyId, { kind: "action", role: "owner", action: "register.joined", status: "recorded", recordId: teamId });
  return read(companyId, { now });
}

/**
 * The owner takes a team out of the register it was joined to: it reads its own again, with the answers it had.
 * A team that bills as the same business as another stays with it: they are one business.
 */
export function separate(companyId, { teamId, now = Date.now() } = {}) {
  const known = teams(), scope = scopeOf(companyId, known);
  if (known.get(teamId)?.scope !== scope) throw new Error("Team not found.");
  const removed = db().prepare("DELETE FROM company_register_joins WHERE team_id=? OR other_id=?").run(teamId, teamId).changes;
  if (!removed) throw new Error("This team bills as the same business: it keeps this register.");
  audit.append(companyId, { kind: "action", role: "owner", action: "register.separated", status: "recorded", recordId: teamId });
  return read(companyId, { now });
}

/** The facts of the register this team reads: its business's, never another's. */
export function factsFor(companyId, { now = Date.now() } = {}) {
  const known = teams();
  return facts({ now, known, scope: scopeOf(companyId, known) });
}

/** The disputed facts this team holds a value of, in its own register: the questions its brief asks the owner. */
export function disputedFor(companyId, { now = Date.now() } = {}) {
  const known = teams();
  return facts({ now, known, scope: scopeOf(companyId, known) }).filter((f) => f.status === "disputed" && f.teams.includes(companyId)).map(({ among, ...f }) => f);
}

/**
 * The owner's answer to a disputed fact: one of the values the records hold. The records keep their own values;
 * the register uses the chosen one, and no action carries another until a record changes and the question comes back.
 */
export function answer(companyId, { key, value, answeredBy = "", now = Date.now() } = {}) {
  // The owner answers for the business this team works for, from any of its teams; another business is not asked.
  const known = teams(), scope = scopeOf(companyId, known);
  const f = facts({ now, known, scope }).find((x) => x.key === key);
  if (!f || f.status !== "disputed") throw new Error("This fact is no longer disputed.");
  const chosen = f.values.find((v) => norm(f.fact, v.value) === norm(f.fact, value));
  if (!chosen) throw new Error("Choose one of the values the records hold.");
  const by = String(answeredBy || "").trim().slice(0, 120);
  if (!by) throw new Error("Write your name first.");
  db().prepare("INSERT INTO company_register_scoped_answers (scope, kind, subject_key, fact, value, among, answered_by, answered_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(scope, kind, subject_key, fact) DO UPDATE SET value=excluded.value, among=excluded.among, answered_by=excluded.answered_by, answered_at=excluded.answered_at")
    .run(scope, f.kind, f.subjectKey, f.fact, chosen.value, f.among, by, now);
  const { among, ...out } = facts({ now, known, scope }).find((x) => x.key === key);
  return out;
}

/**
 * The values no action of this team may carry: every value of a disputed fact of its register, and every value the
 * owner did not choose there. Each comes with the fact it belongs to, so the team can say why it waits. Another
 * business's register holds nothing of this team's.
 */
export function guarded({ companyId, now = Date.now() } = {}) {
  const known = teams(), scope = scopeOf(companyId, known);
  // A team whose requests may leave the device is not told even whose fact it is when a records team keeps it here.
  const leaves = mayUseProviders(known.get(companyId).team);
  const out = [];
  for (const f of facts({ now, known, scope })) {
    if (CODES.has(f.fact) || !["disputed", "answered"].includes(f.status)) continue;
    const hidden = leaves && f.values.some((v) => v.sources.some((s) => !mayUseProviders(known.get(s.teamId)?.team)));
    for (const v of f.values) {
      if (f.status === "answered" && norm(f.fact, v.value) === norm(f.fact, f.value)) continue;
      out.push({ key: f.key, kind: f.kind, subject: f.subject, fact: f.fact, value: v.value, status: f.status, values: f.values.map((x) => x.value), chosen: f.value, hidden });
    }
  }
  return out;
}

const KIND = { customer: "Customer", site: "Site", person: "Person", supplier: "Supplier", term: "Terms", decider: "Decides" };
/** What each kind of source record is called where a value is cited. */
export const SOURCE = { client: "customer record", site: "site record", contract: "contract", service_contract: "service contract", billing_profile: "billing terms", supplier: "supplier record", purchasing_policy: "purchasing policy" };

/**
 * The register as a team's prompt carries it: one line per fact, each value with its team, record and date. A
 * disputed fact is said as such and not to be used. When this team's request may reach a provider, the values
 * of records teams whose providers switch is off are left out, and a fact left with none is not said.
 * The facts whose subject the task names come first, then the disputed, then the most recent; `limit` lines.
 */
export function promptLines(companyId, { text = "", limit = 60, now = Date.now() } = {}) {
  const known = teams(), reader = known.get(companyId);
  if (!reader) throw new Error("Team not found.");
  // A team reads the register of the business it works for, never another's.
  // A request of a team whose words may leave the device carries only what each source team lets leave.
  const leaves = mayUseProviders(reader.team);
  const visible = (s) => !leaves || mayUseProviders(known.get(s.teamId)?.team);
  const asked = fold(text);
  const named = (f) => (asked && f.subjectKey.replace(/^[^:]*:/, "").split("/").some((k) => k.length > 2 && asked.includes(k)) ? 1 : 0);
  const rank = (f) => [named(f), f.status === "disputed" ? 1 : 0, f.at];
  const cite = (s) => `${known.get(s.teamId)?.name || "a team"}, ${SOURCE[s.kind] || s.kind}, ${day(s.at)}`;
  const lines = [], items = [];
  let withheld = 0;
  for (const f of facts({ now, known, scope: reader.scope }).sort((a, b) => { const x = rank(a), y = rank(b); return y[0] - x[0] || y[1] - x[1] || y[2] - x[2]; })) {
    const values = f.values.map((v) => ({ value: v.value, sources: v.sources.filter(visible) })).filter((v) => v.sources.length);
    if (values.length < f.values.length) withheld++;
    if (!values.length || items.length >= ITEMS) continue;
    const head = `- ${KIND[f.kind]} ${f.subject} · ${f.fact}`;
    const said = (v) => `"${v.value}" (${v.sources.map(cite).join("; ")})`;
    let line;
    if (f.status === "disputed") line = `${head}: DISPUTED, records disagree; use no value until the owner chooses: ${values.map(said).join(" / ")}`;
    else if (f.status === "answered") {
      const kept = values.some((v) => norm(f.fact, v.value) === norm(f.fact, f.value));
      line = `${head}: ${kept ? `"${f.value}", chosen by the owner on ${day(f.answer.at)}; any other value is wrong` : "chosen by the owner from a record this request may not carry; use none of these"}: ${values.map(said).join(" / ")}`;
    } else line = `${head}: ${values.map(said).join(", ")}`;
    if (lines.length < limit) lines.push(line);
    // The same line as an item, for a call that chooses its context by what the task names (contextSelection.js).
    items.push({ id: f.key, text: line, kind: f.kind, subject: f.subject, fact: f.fact, status: f.status, values: values.map((v) => v.value), at: f.at, chosen: f.status === "answered" ? f.value : undefined,
      // What another record still says against the owner's choice: the exception a source that cites it states.
      others: f.status === "answered" ? values.filter((v) => norm(f.fact, v.value) !== norm(f.fact, f.value)).map((v) => v.value) : undefined });
  }
  return { lines, items, withheld, leaves };
}
// At most this many facts are offered to a call's selection; the selection sends far fewer.
const ITEMS = 3000;

/**
 * The brief's question: one line under "to decide" holding every disputed fact this team holds a value of,
 * each with its values and where they come from. `client` narrows it to one customer's facts and sites.
 */
export function briefLine(companyId, { client = null, now = Date.now() } = {}) {
  const only = client ? fold(client) : null;
  const rows = disputedFor(companyId, { now }).filter((f) => !only || f.subjectKey === only || f.subjectKey.startsWith(`${only}/`));
  if (!rows.length) return [];
  return [{ code: "facts_disputed", count: rows.length, params: {}, refs: rows.slice(0, 50).map((f) => ({
    type: "fact", id: f.key, label: f.subject, kind: f.kind, fact: f.fact,
    values: f.values.map((v) => ({ value: v.value, sources: v.sources.map((s) => ({ teamId: s.teamId, team: s.team, kind: s.kind, id: s.id, at: s.at })) })),
  })) }];
}
