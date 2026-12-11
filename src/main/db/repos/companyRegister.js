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
import { fold, norm, normBefore, within, PHONE_FACTS, carried, waitReason } from "../../../shared/registerGuard.js";

export { fold, norm };

const db = () => get().db;
const parse = (value, fallback) => { try { return value ? JSON.parse(value) : fallback; } catch { return fallback; } };
const day = (ms) => (Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString().slice(0, 10) : "");
/** Facts that hold several values at once: a person may be the contact of two customers. Never disputed. */
const LISTS = new Set(["contact_for"]);
/** Facts whose values are words of the app, not data an action could carry: they are said, never searched for in an action. */
const CODES = new Set(["approves", "deputy_for", "renewal", "cadence", "channel", "contact_for"]);

/** A customer's name as a person gave it: the one kept beside an agent's save (migration 0056), else the record's. */
const CLIENT_NAME = "CASE WHEN c.written_by='agent' AND json_valid(c.person_values) THEN COALESCE(json_extract(c.person_values, '$.name'), c.name) ELSE c.name END";
/** The values a person last entered on a customer an agent saved since, as its columns name them; none when the agent made it or the person had deactivated it. */
const personValues = (json) => {
  const p = parse(json, null);
  return p && typeof p === "object" && p.name && p.active !== false ? { name: p.name, contact_name: p.contactName, email: p.email, phone: p.phone, address: p.address } : null;
};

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
function scopesOf(ids, change = null) {
  const parent = new Map(ids.map((id) => [id, id]));
  const find = (x) => { while (parent.get(x) !== x) x = parent.get(x); return x; };
  const union = (a, b) => { const x = find(a), y = find(b); if (x !== y) parent.set(x < y ? y : x, x < y ? x : y); };
  const sirens = new Map(), firstOf = new Map(), joins = new Map();
  // `change` reads the registers as they would be once one profile bills as another SIREN (registrationChange).
  const profiles = db().prepare("SELECT id, company_id, data FROM company_billing_profiles ORDER BY company_id, id").all();
  if (change && !profiles.some((p) => p.company_id === change.companyId && p.id === change.profileId)) profiles.push({ id: change.profileId, company_id: change.companyId, siren: change.siren });
  for (const p of profiles) {
    const changed = change && p.company_id === change.companyId && p.id === change.profileId;
    const siren = !parent.has(p.company_id) ? null : changed ? change.siren : sirenOf((parse(p.data, {}) || {}).issuer?.registration);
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
 * The teams of this device, read without parsing their charters: what the privacy rule needs (the template and the
 * providers switch), the name a source is cited with, and whether the team is a demonstration run, which is not the
 * owner's company. A charter that is not valid JSON reads as empty.
 */
function teamRows() {
  const at = (path) => `CASE WHEN json_valid(charter) THEN json_extract(charter, '${path}') END`;
  return db().prepare(`SELECT id, template_id, ${at("$.name")} AS name, ${at("$.demoRun")} AS demo, ${at("$.template.id")} AS template, ${at("$.privacy.providers")} AS providers FROM companies ORDER BY id`).all();
}

// The country a team's records are written in, read from the time zone its maintenance contract keeps; a team with
// none reads as France, whose numbering plan also tells the overseas departments apart (shared/registerGuard.js).
const ZONES = {
  "Europe/Paris": "FR", "America/Martinique": "MQ", "America/Guadeloupe": "GP", "America/Cayenne": "GF", "Indian/Reunion": "RE", "Indian/Mayotte": "YT",
  "Europe/Brussels": "BE", "Europe/Zurich": "CH", "Europe/Luxembourg": "LU", "Europe/Monaco": "MC", "Europe/Madrid": "ES", "Europe/Lisbon": "PT",
  "Europe/Rome": "IT", "Europe/Berlin": "DE", "Europe/Amsterdam": "NL", "Europe/London": "GB", "Europe/Dublin": "IE",
  "America/New_York": "US", "America/Chicago": "US", "America/Denver": "US", "America/Los_Angeles": "US", "America/Toronto": "CA", "America/Montreal": "CA",
};
function countriesOf(ids) {
  const out = new Map(ids.map((id) => [id, "FR"]));
  for (const r of db().prepare("SELECT company_id, timezone FROM gmao_contracts").all()) if (out.has(r.company_id) && ZONES[r.timezone]) out.set(r.company_id, ZONES[r.timezone]);
  return out;
}

/** The register a team reads. */
function scopeOf(companyId, known) {
  const team = known.get(companyId);
  if (!team) throw new Error("Team not found.");
  return team.scope;
}

/**
 * Every fact the records state, with its source. Deterministic: the same records give the same entries. `only`
 * reads the records of those teams alone: a change in one team's records rebuilds that team's entries.
 */
function derive(known, only = null) {
  const out = [];
  // Every source query ends on its team column: all teams, or those listed.
  const all = (sql, column = "company_id") => (only ? db().prepare(`${sql} ${/ WHERE /.test(sql) ? "AND" : "WHERE"} ${column} IN (SELECT value FROM json_each(?))`).all(JSON.stringify(only)) : db().prepare(sql).all());
  const add = (kind, subject, subjectKey, fact, value, teamId, sourceKind, sourceId, at) => {
    const text = String(value ?? "").trim();
    if (!text || !String(subject || "").trim() || !known.has(teamId)) return;
    out.push({ kind, subject: String(subject).trim().slice(0, 200), subjectKey, fact, value: text.slice(0, 500), teamId, scope: known.get(teamId).scope, sourceKind, sourceId, at: Number(at) || 0 });
  };
  // Customers, as maintenance, sales and billing teams keep them. A customer a team's agent saved is cited as written by
  // an agent, and the values a person entered before stay beside it under the name the person gave, whether the agent
  // renamed or deactivated it (review 32): an agent's write agrees or disagrees with a person's, but cannot replace it.
  for (const c of all("SELECT id, company_id, name, contact_name, email, phone, address, active, written_by, person_values, updated_at FROM gmao_clients WHERE (active=1 OR written_by='agent')")) {
    const written = c.written_by === "agent" ? [["client_agent", c.active ? c : null], ["client", personValues(c.person_values)]] : [["client", c]];
    for (const [source, v] of written) {
      if (!v) continue;
      for (const [fact, value] of [["address", v.address], ["email", v.email], ["phone", v.phone], ["contact", v.contact_name]]) add("customer", v.name, fold(v.name), fact, value, c.company_id, source, c.id, c.updated_at);
      if (v.contact_name) add("person", v.contact_name, fold(v.contact_name), "contact_for", v.name, c.company_id, source, c.id, c.updated_at);
    }
  }
  // Sites, named with their customer: two customers may each have a "Siège". The customer's name is the one a person
  // gave it: a site does not move to another subject because an agent renamed its customer.
  for (const s of all(`SELECT s.id, s.company_id, s.name, s.address, s.commune, s.updated_at, ${CLIENT_NAME} AS client FROM gmao_sites s LEFT JOIN gmao_clients c ON c.id=s.client_id WHERE s.active=1`, "s.company_id")) {
    const subject = s.client ? `${s.name} (${s.client})` : s.name, key = `${fold(s.client || "")}/${fold(s.name)}`;
    for (const [fact, value] of [["address", s.address], ["commune", s.commune]]) add("site", subject, key, fact, value, s.company_id, "site", s.id, s.updated_at);
  }
  // Terms: the contract a maintenance team works under, each customer's service contract, and its billing terms.
  for (const k of all("SELECT * FROM gmao_contracts")) {
    for (const [fact, value] of [["holder", k.holder_name], ["market_number", k.market_number], ["starts", day(k.starts_at)], ["ends", day(k.ends_at)], ["renewal", k.renewal_type], ["contact", k.client_contact_name], ["email", k.client_email], ["phone", k.client_phone], ["emergency_phone", k.emergency_phone]])
      add("term", k.name, fold(k.name), fact, value, k.company_id, "contract", k.id, k.updated_at);
  }
  for (const k of all(`SELECT k.id, k.company_id, k.name, k.reference, k.starts_at, k.ends_at, k.updated_at, ${CLIENT_NAME} AS client FROM gmao_service_contracts k LEFT JOIN gmao_clients c ON c.id=k.client_id`, "k.company_id")) {
    const key = `${fold(k.client || "")}/${fold(k.name)}`, subject = k.client ? `${k.name} (${k.client})` : k.name;
    for (const [fact, value] of [["reference", k.reference], ["starts", day(k.starts_at)], ["ends", day(k.ends_at)]]) add("term", subject, key, fact, value, k.company_id, "service_contract", k.id, k.updated_at);
  }
  for (const p of all(`SELECT p.id, p.company_id, p.name, p.data, p.updated_at, ${CLIENT_NAME} AS client FROM company_billing_profiles p LEFT JOIN gmao_service_contracts k ON k.id=p.service_contract_id LEFT JOIN gmao_clients c ON c.id=k.client_id`, "p.company_id")) {
    const d = parse(p.data, {}) || {}, key = `billing:${fold(p.client || "")}/${fold(p.name)}`, subject = p.client ? `${p.name} (${p.client})` : p.name;
    for (const [fact, value] of [["cadence", d.cadence], ["channel", d.channel], ["market_number", d.marketReference], ["legal_commitment", d.legalCommitment], ["service_code", d.recipient?.serviceCode]])
      add("term", subject, key, fact, value, p.company_id, "billing_profile", p.id, p.updated_at);
  }
  // Suppliers and the people who answer for them, as purchasing teams keep them. Contacts a team's agent wrote are
  // cited as written by an agent, and the ones a person entered before stay beside them under the name the person gave
  // (reviews 14, 32): an agent's value agrees or disagrees with a person's, but cannot replace it or rename it.
  for (const r of all("SELECT id, company_id, data, updated_at FROM purchasing_records WHERE kind='supplier'")) {
    const s = parse(r.data, {}) || {};
    if (!s.name) continue;
    const written = s.writtenBy === "agent" ? [["supplier_agent", s.contacts, s.name], ["supplier", s.personContacts, s.personName || s.name]] : [["supplier", s.contacts, s.name]];
    for (const [source, contacts, name] of written) {
      for (const channel of ["email", "phone", "whatsapp"]) {
        const contact = (contacts || []).find((c) => c.channel === channel);
        if (contact) add("supplier", name, fold(name), channel, contact.address, r.company_id, source, r.id, r.updated_at);
      }
      for (const c of (contacts || []).filter((c) => c.name)) {
        add("person", c.name, fold(c.name), "contact_for", name, r.company_id, source, r.id, r.updated_at);
        add("person", c.name, fold(c.name), c.channel, c.address, r.company_id, source, r.id, r.updated_at);
      }
    }
  }
  // Who decides: each purchasing team's named approvers. A team's policy is its own: two teams may differ without disagreeing.
  for (const p of all("SELECT company_id, data, updated_at FROM purchasing_settings")) {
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


/** What a value says, for comparing, in the country of the team whose record holds it. */
const said = (known) => (r) => norm(r.fact, r.value, known.get(r.source_team_id)?.country);
const among = (rows, known) => [...new Set(rows.map(said(known)))].sort().join("\n");
// The values an answer chose among as answers recorded them before phones were compared in E.164 (the digits alone),
// emails with their accents and addresses with their street words written out. An owner's answer given then still
// holds among the very same values.
const before = (rows, known) => [...new Set(rows.map((r) => (PHONE_FACTS.has(r.fact) ? fold(r.value).replace(/[^\d+]/g, "") : normBefore(r.fact, r.value, known.get(r.source_team_id)?.country))))].sort().join("\n");

const SEP = "\u0001";
const homeOf = (h) => [h.scope, h.kind, h.subject_key, h.fact].join(SEP);
/** Two values are one when they say the same, or when they are addresses one of which holds the other whole. */
const sameValue = (fact, a, b) => a === b || (fact === "address" && within(a, b));
const distinct = (rows, known) => {
  const values = [], says = said(known);
  for (const r of rows) { const n = says(r); if (!values.some((v) => sameValue(r.fact, v, n))) values.push(n); }
  return values.length;
};

/**
 * The rows of the records a disagreement was found between, wherever their names have taken them since, each with the
 * name the question was asked under (`home_key`, `home_subject`). A record that states the fact once is followed; one
 * that states it under several names (a supplier's contacts, each a person) cannot be told apart by its identity and
 * stays where its names put it.
 */
function followed(scope = null) {
  const rows = db().prepare(`SELECT d.subject_key AS home_key, d.subject AS home_subject, r.* FROM company_register_disputes d
    JOIN company_register r ON r.source_team_id=d.team_id AND r.source_kind=d.source_kind AND r.source_id=d.source_id AND r.kind=d.kind AND r.fact=d.fact AND r.scope=d.scope
    ${scope === null ? "" : "WHERE d.scope=?"}`).all(...(scope === null ? [] : [scope]));
  const record = (r) => [r.home_key, r.scope, r.kind, r.fact, r.source_team_id, r.source_kind, r.source_id].join(SEP);
  const count = new Map();
  for (const r of rows) count.set(record(r), (count.get(record(r)) || 0) + 1);
  return rows.filter((r) => r.subject_key !== r.home_key && count.get(record(r)) === 1);
}
/** `followed` by the question each row belongs to. */
const byHome = (rows) => {
  const out = new Map();
  for (const r of rows) {
    const id = homeOf({ ...r, subject_key: r.home_key });
    if (!out.has(id)) out.set(id, []);
    out.get(id).push(r);
  }
  return out;
};

/**
 * A disagreement belongs to the records that disagree, not to the name they share (review 32). Every fact whose
 * records disagree keeps those records (migration 0056) under the name it is asked under; a record renamed or saved
 * again is still read there, so the question stays until the records it was asked between agree, or are gone.
 */
function keepDisputes(known, now) {
  const scopes = [...new Set([...known.values()].map((t) => t.scope))];
  db().prepare("DELETE FROM company_register_disputes WHERE scope NOT IN (SELECT value FROM json_each(?))").run(JSON.stringify(scopes));
  const atKey = db().prepare("SELECT * FROM company_register WHERE scope=? AND kind=? AND subject_key=? AND fact=?");
  const follow = byHome(followed());
  const rowsOf = (h) => [...atKey.all(h.scope, h.kind, h.subject_key, h.fact), ...(follow.get(homeOf(h)) || [])].filter((r) => known.has(r.source_team_id));
  const homes = new Map(db().prepare("SELECT scope, kind, subject_key, fact, MIN(subject) AS subject FROM company_register_disputes GROUP BY scope, kind, subject_key, fact").all().map((h) => [homeOf(h), h]));
  // A fact whose records disagree now: its question keeps them, and any record that joined it since. Facts whose stored
  // values all say the same are not compared again.
  const open = db().prepare("INSERT OR IGNORE INTO company_register_disputes (scope, kind, subject_key, subject, fact, team_id, source_kind, source_id, opened_at) VALUES (?,?,?,?,?,?,?,?,?)");
  const candidates = db().prepare("SELECT scope, kind, subject_key, fact FROM company_register GROUP BY scope, kind, subject_key, fact HAVING COUNT(DISTINCT value) > 1").all();
  for (const h of [...candidates, ...homes.values()]) {
    if (LISTS.has(h.fact)) continue;
    const rows = rowsOf(h);
    if (distinct(rows, known) < 2) continue;
    const subject = homes.get(homeOf(h))?.subject || rows.find((r) => r.subject_key === h.subject_key)?.subject || rows[0].subject;
    for (const r of rows) open.run(h.scope, h.kind, h.subject_key, subject, h.fact, r.source_team_id, r.source_kind, r.source_id, now);
  }
  // A question whose records agree again, or whose records are gone, is over.
  const close = db().prepare("DELETE FROM company_register_disputes WHERE scope=? AND kind=? AND subject_key=? AND fact=?");
  for (const h of homes.values()) if (distinct(rowsOf(h), known) < 2) close.run(h.scope, h.kind, h.subject_key, h.fact);
}

/**
 * Brings the stored register in line with the records: new facts in, changed values updated, gone records out,
 * and each row in the register of its team's business. `only` rebuilds those teams' entries (their records
 * changed); every team's rows still follow its register.
 *
 * - A row that moves to another register (two teams joined or separated, a team billing as another business) takes
 *   the owner's answers on its fact along: an answer holds only among the very values it chose among.
 * - An answer is bound to the very values it chose among (review 14 R5). A record whose value changes, comes or goes
 *   retires the answer on its fact when the fact's values are no longer those: a record that changes back later
 *   asks again. An answer one of whose values no record holds any more is retired too: a team deleted takes along
 *   the answers its records were part of. Joining or separating registers changes no record and retires nothing.
 * - The answers of a register no team reads any more go with it.
 */
function sync(known, only, now, moved = []) {
  const entries = derive(known, only);
  db().transaction(() => {
    const key = (k) => [k.kind, k.subjectKey ?? k.subject_key, k.fact, k.teamId ?? k.source_team_id, k.sourceKind ?? k.source_kind, k.sourceId ?? k.source_id].join("\u0001");
    const rows = only ? db().prepare("SELECT * FROM company_register WHERE source_team_id IN (SELECT value FROM json_each(?))").all(JSON.stringify(only)) : db().prepare("SELECT * FROM company_register").all();
    const stored = new Map(rows.map((r) => [key(r), r]));
    const insert = db().prepare("INSERT INTO company_register (id, kind, subject_key, subject, fact, value, source_team_id, source_kind, source_id, source_at, seen_at, scope) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)");
    const update = db().prepare("UPDATE company_register SET subject=?, value=?, source_at=?, seen_at=?, scope=? WHERE id=?");
    const carryAnswer = db().prepare("INSERT OR IGNORE INTO company_register_scoped_answers (scope, kind, subject_key, fact, value, among, answered_by, answered_at) SELECT ?, kind, subject_key, fact, value, among, answered_by, answered_at FROM company_register_scoped_answers WHERE scope=? AND kind=? AND subject_key=? AND fact=?");
    // A question goes along with the records it was asked between, as answers do (review 32).
    const carryDispute = db().prepare("INSERT OR IGNORE INTO company_register_disputes (scope, kind, subject_key, subject, fact, team_id, source_kind, source_id, opened_at) SELECT ?, kind, subject_key, subject, fact, team_id, source_kind, source_id, opened_at FROM company_register_disputes WHERE scope=? AND kind=? AND subject_key=? AND fact=?");
    const carry = { run: (...args) => { carryAnswer.run(...args); carryDispute.run(...args); } };
    const touched = new Map();
    const touch = (scope, kind, subjectKey, fact) => touched.set([scope, kind, subjectKey, fact].join("\u0001"), { scope, kind, subject_key: subjectKey, fact });
    const kept = new Set();
    for (const e of entries) {
      const k = key(e);
      if (kept.has(k)) continue;
      kept.add(k);
      const row = stored.get(k);
      if (!row) { insert.run(uuid(), e.kind, e.subjectKey, e.subject, e.fact, e.value, e.teamId, e.sourceKind, e.sourceId, e.at, now, e.scope); touch(e.scope, e.kind, e.subjectKey, e.fact); continue; }
      if (row.value === e.value && row.subject === e.subject && row.source_at === e.at && row.scope === e.scope) continue;
      if (row.scope && row.scope !== e.scope) carry.run(e.scope, row.scope, e.kind, e.subjectKey, e.fact);
      if (row.value !== e.value) touch(e.scope, e.kind, e.subjectKey, e.fact);
      update.run(e.subject, e.value, e.at, now, e.scope, row.id);
    }
    const remove = db().prepare("DELETE FROM company_register WHERE id=?");
    for (const [k, row] of stored) if (!kept.has(k)) { remove.run(row.id); touch(row.scope, row.kind, row.subject_key, row.fact); }
    // The rows of the teams whose records did not change still follow their team's register, when it changed.
    if (only) {
      const away = db().prepare("SELECT id, scope, kind, subject_key, fact FROM company_register WHERE source_team_id=? AND scope<>?");
      const move = db().prepare("UPDATE company_register SET scope=? WHERE id=?");
      for (const team of moved.map((id) => known.get(id)).filter(Boolean)) for (const row of away.all(team.id, team.scope)) {
        if (row.scope) carry.run(team.scope, row.scope, row.kind, row.subject_key, row.fact);
        move.run(team.scope, row.id);
      }
    }
    keepDisputes(known, now);
    // An answer is bound to the values it settled: when they change, it is retired, and a new question is asked if
    // the records still disagree.
    const values = db().prepare("SELECT scope, fact, value, source_team_id FROM company_register WHERE kind=? AND subject_key=? AND fact=?");
    // The records of a question are read where their names have taken them (review 32).
    const follows = new Map();
    for (const r of followed()) {
      const k = [r.kind, r.home_key, r.fact].join(SEP);
      if (!follows.has(k)) follows.set(k, []);
      follows.get(k).push(r);
    }
    const rowsOf = (a) => [...values.all(a.kind, a.subject_key, a.fact), ...(follows.get([a.kind, a.subject_key, a.fact].join(SEP)) || [])].filter((r) => known.has(r.source_team_id));
    const settles = (a, rows) => rows.length > 0 && (among(rows, known) === a.among || before(rows, known) === a.among);
    const retire = db().prepare("DELETE FROM company_register_scoped_answers WHERE scope=? AND kind=? AND subject_key=? AND fact=?");
    const retireLegacy = db().prepare("DELETE FROM company_register_answers WHERE kind=? AND subject_key=? AND fact=?");
    // The owner's answers are few and the records many: each answer is looked up in what changed, not the reverse.
    const touchedFacts = new Set([...touched.values()].map((t) => [t.kind, t.subject_key, t.fact].join("\u0001")));
    for (const a of db().prepare("SELECT scope, kind, subject_key, fact, among FROM company_register_scoped_answers").all()) {
      const k = [a.scope, a.kind, a.subject_key, a.fact].join("\u0001");
      if (touched.has(k) && !settles(a, rowsOf(a).filter((r) => r.scope === a.scope))) retire.run(a.scope, a.kind, a.subject_key, a.fact);
    }
    for (const a of db().prepare("SELECT kind, subject_key, fact, among FROM company_register_answers").all()) {
      if (!touchedFacts.has([a.kind, a.subject_key, a.fact].join("\u0001"))) continue;
      const rows = rowsOf(a);
      for (const t of touched.values()) {
        if (t.kind !== a.kind || t.subject_key !== a.subject_key || t.fact !== a.fact) continue;
        if (!settles(a, rows.filter((r) => r.scope === t.scope))) { retireLegacy.run(a.kind, a.subject_key, a.fact); break; }
      }
    }
    // A value no record holds any more, wherever it was: the answer that chose among it settles nothing now.
    const held = (a) => {
      const rows = rowsOf(a), have = new Set([...rows.map(said(known)), ...rows.map((r) => before([r], known))]);
      return a.among.split("\n").every((v) => have.has(v));
    };
    for (const a of db().prepare("SELECT scope, kind, subject_key, fact, among FROM company_register_scoped_answers").all()) if (!held(a)) retire.run(a.scope, a.kind, a.subject_key, a.fact);
    for (const a of db().prepare("SELECT kind, subject_key, fact, among FROM company_register_answers").all()) if (!held(a)) retireLegacy.run(a.kind, a.subject_key, a.fact);
    // The answers of a register no team reads any more: a team deleted, or a register joined into another.
    db().prepare("DELETE FROM company_register_scoped_answers WHERE scope NOT IN (SELECT value FROM json_each(?))").run(JSON.stringify([...new Set([...known.values()].map((t) => t.scope))]));
    if (only) db().prepare("DELETE FROM company_register_dirty WHERE company_id IN (SELECT value FROM json_each(?))").run(JSON.stringify(only));
    else db().prepare("DELETE FROM company_register_dirty").run();
  })();
}

/**
 * The register as this process last read it. A read of an unchanged register writes nothing and derives nothing:
 * it reads which teams' records changed (migration 0052's triggers note them) and the teams themselves. A change
 * rebuilds those teams' entries; a team added, removed or turned into a demonstration run rebuilds every entry, as
 * does the first read after the app starts.
 */
let cache = null;
function current(now = Date.now()) {
  const rows = teamRows();
  const dirty = db().prepare("SELECT company_id FROM company_register_dirty ORDER BY company_id").all().map((r) => r.company_id);
  const key = JSON.stringify(rows);
  if (cache && cache.key === key && !dirty.length) return cache;
  const ids = rows.filter((r) => !r.demo).map((r) => r.id), idsKey = ids.join("\n");
  const same = cache && cache.idsKey === idsKey;
  const scopes = same && !dirty.length ? cache.scopes : scopesOf(ids);
  const countries = same && !dirty.length ? cache.countries : countriesOf(ids);
  const known = new Map();
  for (const r of rows) {
    if (r.demo) continue;
    const team = { templateId: r.template_id, charter: { name: r.name || "", template: r.template ? { id: r.template } : undefined, privacy: { providers: r.providers === 1 || r.providers === true } } };
    known.set(r.id, { id: r.id, name: r.name || "", team, country: countries.get(r.id), ...scopes.get(r.id) });
  }
  if (!same) sync(known, null, now);
  else if (dirty.length) sync(known, dirty, now, ids.filter((id) => cache.known.get(id)?.scope !== known.get(id).scope));
  cache = { key, idsKey, scopes, countries, known, groups: null };
  return cache;
}
/** The teams of this device as their privacy rule reads them, each with the register it reads and its country. */
function teams(now) {
  return current(now).known;
}
/** Forgets what was read: the next read compares again. Called after this module writes an answer or a join. */
const forget = () => { if (cache) { cache.groups = null; cache.all = false; } };

/**
 * Rebuilds every entry from the records, whatever changed. A read rebuilds what changed by itself; this is for a
 * caller that wants the register checked against every record now.
 */
export function refresh(now = Date.now()) {
  cache = null;
  return current(now) && db().prepare("SELECT COUNT(*) AS n FROM company_register").get().n;
}

/**
 * The facts of one register (or of every register, `scope` null), grouped once per change and kept until the next
 * one. A register is grouped when it is read: a change in one business does not regroup the others.
 */
function grouped(state, scope = null) {
  state.groups ??= new Map();
  if (scope !== null && state.groups.has(scope)) return new Map([[scope, state.groups.get(scope)]]);
  if (scope === null && state.all) return state.groups;
  const known = state.known, norms = said(known);
  const rows = scope === null
    ? db().prepare("SELECT * FROM company_register ORDER BY scope, kind, subject_key, fact, source_at DESC").all()
    : db().prepare("SELECT * FROM company_register WHERE scope=? ORDER BY kind, subject_key, fact, source_at DESC").all(scope);
  const scoped = new Map(db().prepare("SELECT * FROM company_register_scoped_answers").all().map((a) => [[a.scope, a.kind, a.subject_key, a.fact].join("|"), a]));
  // Answers given before registers were kept per business hold where the very values they chose among meet again.
  const legacy = new Map(db().prepare("SELECT * FROM company_register_answers").all().map((a) => [[a.kind, a.subject_key, a.fact].join("|"), a]));
  const groups = new Map();
  // A row is placed under the name its record states, and a record a question was asked about is placed there too,
  // under the question's name, wherever its own name has taken it since (review 32).
  const place = (r, subjectKey = r.subject_key, subject = null) => {
    if (!known.has(r.source_team_id)) return;
    const key = [r.kind, subjectKey, r.fact].join("|"), id = `${r.scope}|${key}`;
    if (!groups.has(id)) groups.set(id, { key, scope: r.scope, kind: r.kind, subject: subject ?? r.subject, subjectKey, fact: r.fact, values: [], rows: [], country: known.get(r.source_team_id).country });
    const g = groups.get(id), n = norms(r);
    g.rows.push(r);
    // One subject, one name: the records' own spelling, written in capitals only when every record writes it so.
    const shouting = (t) => t === t.toUpperCase() && t !== t.toLowerCase();
    if (subject === null && shouting(g.subject) && !shouting(r.subject)) g.subject = r.subject;
    // Two addresses agree when one holds the other whole (review 14): the fuller writing is the one shown.
    let v = g.values.find((x) => sameValue(r.fact, x.norm, n));
    if (!v) g.values.push((v = { value: r.value, norm: n, sources: [] }));
    else if (n.length > v.norm.length) Object.assign(v, { value: r.value, norm: n });
    v.sources.push({ teamId: r.source_team_id, team: known.get(r.source_team_id)?.name || "", kind: r.source_kind, id: r.source_id, at: r.source_at });
  };
  for (const r of rows) place(r);
  for (const r of followed(scope)) place(r, r.home_key, r.home_subject);
  const byScope = new Map();
  for (const g of groups.values()) {
    const sources = g.values.flatMap((v) => v.sources);
    g.at = Math.max(...sources.map((s) => s.at));
    g.teams = [...new Set(sources.map((s) => s.teamId))];
    g.among = g.values.map((v) => v.norm).sort().join("\n");
    const was = before(g.rows, known);
    const answer = [scoped.get(`${g.scope}|${g.key}`), legacy.get(g.key)].find((a) => a && (a.among === g.among || a.among === was));
    const chosen = answer && g.values.find((v) => v.value === answer.value || v.norm === norm(g.fact, answer.value, g.country));
    if (g.values.length === 1) { g.status = sources.length > 1 ? "agreed" : "single"; g.value = g.values[0].value; }
    else if (LISTS.has(g.fact)) { g.status = "listed"; g.value = g.values.map((v) => v.value).join(", "); }
    else if (chosen) { g.status = "answered"; g.value = chosen.value; g.answer = { value: g.value, by: answer.answered_by || "", at: answer.answered_at }; }
    else { g.status = "disputed"; g.value = null; }
    for (const v of g.values) delete v.norm;
    delete g.country;
    delete g.rows;
    if (!byScope.has(g.scope)) byScope.set(g.scope, []);
    byScope.get(g.scope).push(g);
  }
  if (scope !== null) {
    state.groups.set(scope, byScope.get(scope) || []);
    return new Map([[scope, state.groups.get(scope)]]);
  }
  state.groups = byScope;
  state.all = true;
  return byScope;
}
// A fact as a caller may change it: its own copy, so the register kept for the next read stays as it was.
const copy = (g) => ({ ...g, teams: [...g.teams], answer: g.answer && { ...g.answer }, values: g.values.map((v) => ({ ...v, sources: v.sources.map((s) => ({ ...s })) })) });

/**
 * The register as facts: each with its values, every value with its sources (team, record, date), and its
 * status: "single" (one source), "agreed" (several sources, one value), "listed" (several values a fact may
 * hold at once), "disputed", or "answered" (the owner chose among the values). `scope` reads one register; without
 * it, every register of the device, each fact still compared only within its own.
 */
export function facts({ now = Date.now(), scope = null } = {}) {
  const groups = grouped(current(now), scope || null);
  return (scope ? groups.get(scope) || [] : [...groups.values()].flat()).map(copy);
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
  const all = facts({ now, scope }).sort((a, b) => ORDER[a.status] - ORDER[b.status] || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.subject.localeCompare(b.subject) || a.fact.localeCompare(b.fact));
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
/**
 * Review 34. What saving a contract profile with this issuer registration does to the registers. Teams that bill as one
 * SIREN read one register: a team whose profile bills as another SIREN leaves the register it shares, and the questions
 * asked between its records and the other teams' close unanswered; a profile with another business's SIREN joins its
 * register, and the team reads that business's customers, suppliers and contacts. Null when the SIRENs the team bills
 * as stay the same. `{ from, to, joins: [team names], leaves: [team names], closes: n }`.
 */
export function registrationChange(companyId, { profileId = null, registration = null, now = Date.now() } = {}) {
  const known = teams(now), team = known.get(companyId);
  if (!team) return null;
  const old = profileId ? db().prepare("SELECT data FROM company_billing_profiles WHERE company_id = ? AND id = ?").get(companyId, profileId) : null;
  const from = old ? sirenOf((parse(old.data, {}) || {}).issuer?.registration) : null, to = sirenOf(registration);
  const ids = [...known.keys()], after = scopesOf(ids, { companyId, profileId: profileId || "\u0000new", siren: to });
  if (from === to || after.get(companyId).sirens.join() === team.sirens.join()) return null;
  const was = ids.filter((id) => known.get(id).scope === team.scope), will = ids.filter((id) => after.get(id).scope === after.get(companyId).scope);
  const name = (id) => known.get(id).name || id;
  // A question closes when, in each register its records will be read in, they no longer disagree.
  let closes = 0;
  if (was.some((id) => !will.includes(id))) for (const f of facts({ now, scope: team.scope }).filter((x) => x.status === "disputed")) {
    const held = new Map();
    f.values.forEach((v, i) => v.sources.forEach((src) => { const sc = after.get(src.teamId)?.scope; if (sc) held.set(sc, (held.get(sc) || new Set()).add(i)); }));
    if ([...held.values()].every((values) => values.size <= 1)) closes++;
  }
  return { from, to, joins: will.filter((id) => !was.includes(id)).map(name), leaves: was.filter((id) => !will.includes(id)).map(name), closes };
}

export function factsFor(companyId, { now = Date.now() } = {}) {
  const known = teams();
  return facts({ now, scope: scopeOf(companyId, known) });
}

/** The disputed facts this team holds a value of, in its own register: the questions its brief asks the owner. */
export function disputedFor(companyId, { now = Date.now() } = {}) {
  const known = teams();
  return facts({ now, scope: scopeOf(companyId, known) }).filter((f) => f.status === "disputed" && f.teams.includes(companyId)).map(({ among, ...f }) => f);
}

/**
 * The owner's answer to a disputed fact: one of the values the records hold. The records keep their own values;
 * the register uses the chosen one, and no action carries another until a record changes and the question comes back.
 */
export function answer(companyId, { key, value, answeredBy = "", now = Date.now() } = {}) {
  // The owner answers for the business this team works for, from any of its teams; another business is not asked.
  const known = teams(), scope = scopeOf(companyId, known);
  const f = facts({ now, scope }).find((x) => x.key === key);
  if (!f || f.status !== "disputed") throw new Error("This fact is no longer disputed.");
  const country = known.get(companyId).country;
  const chosen = f.values.find((v) => v.value === value) || f.values.find((v) => norm(f.fact, v.value, country) === norm(f.fact, value, country));
  if (!chosen) throw new Error("Choose one of the values the records hold.");
  const by = String(answeredBy || "").trim().slice(0, 120);
  if (!by) throw new Error("Write your name first.");
  db().prepare("INSERT INTO company_register_scoped_answers (scope, kind, subject_key, fact, value, among, answered_by, answered_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(scope, kind, subject_key, fact) DO UPDATE SET value=excluded.value, among=excluded.among, answered_by=excluded.answered_by, answered_at=excluded.answered_at")
    .run(scope, f.kind, f.subjectKey, f.fact, chosen.value, f.among, by, now);
  forget();
  const { among, ...out } = facts({ now, scope }).find((x) => x.key === key);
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
  for (const f of facts({ now, scope })) {
    if (CODES.has(f.fact) || !["disputed", "answered"].includes(f.status)) continue;
    const hidden = leaves && f.values.some((v) => v.sources.some((s) => !mayUseProviders(known.get(s.teamId)?.team)));
    for (const v of f.values) {
      if (f.status === "answered" && v.value === f.value) continue;
      out.push({ key: f.key, kind: f.kind, subject: f.subject, fact: f.fact, value: v.value, status: f.status, values: f.values.map((x) => x.value), chosen: f.value, hidden });
    }
  }
  return out;
}

/**
 * Why the main process must not file, publish or send what this team prepared (review 14 R3): it carries a value no
 * action may use, as the gate before every renderer action finds. The reason names no value. Null when nothing is
 * held. A demonstration run reads no register.
 */
export function hold(companyId, action) {
  let guard;
  try { guard = guarded({ companyId }); } catch (e) { if (e?.message === "Team not found.") return null; throw e; }
  const hit = carried(action, guard);
  return hit ? waitReason(hit) : null;
}
/** Refuses, with the reason, what `hold` holds: the owner's approval does not carry a disputed value either. */
export function check(companyId, action) {
  const reason = hold(companyId, action);
  if (reason) throw new Error(reason);
}

const KIND = { customer: "Customer", site: "Site", person: "Person", supplier: "Supplier", term: "Terms", decider: "Decides" };
/** What each kind of source record is called where a value is cited. */
export const SOURCE = { client: "customer record", client_agent: "customer record written by an agent", site: "site record", contract: "contract", service_contract: "service contract", billing_profile: "billing terms", supplier: "supplier record", supplier_agent: "supplier record written by an agent", purchasing_policy: "purchasing policy" };

/**
 * The register as a team's prompt carries it: one line per fact, each value with its team, record and date. A
 * disputed fact is said as such and not to be used. When this team's request may reach a provider, the values
 * of records teams whose providers switch is off are left out, and a fact left with none is not said.
 * The facts whose subject the task names come first (and who decides, whom a purchase may name by role), then
 * the disputed, then the most recent; `limit` lines and at most REGISTER_CHARS characters. A line cites at most
 * three records for each value and says how many more hold it; it is cut at LINE_CHARS (review 14 R6).
 */
export function promptLines(companyId, { text = "", limit = 60, now = Date.now() } = {}) {
  const known = teams(), reader = known.get(companyId);
  if (!reader) throw new Error("Team not found.");
  // A team reads the register of the business it works for, never another's.
  // A request of a team whose words may leave the device carries only what each source team lets leave.
  const leaves = mayUseProviders(reader.team);
  const visible = (s) => !leaves || mayUseProviders(known.get(s.teamId)?.team);
  const asked = fold(text);
  const spoken = (k) => k.length > 2 && asked.includes(k);
  // A contact is named by the customer it speaks for too.
  const named = (f) => (asked && (f.subjectKey.replace(/^[^:]*:/, "").split("/").some(spoken) || (f.fact === "contact_for" && f.values.some((v) => spoken(fold(v.value))))) ? 1 : 0);
  const rank = (f) => [named(f) || (f.kind === "decider" ? 1 : 0), f.status === "disputed" ? 1 : 0, f.at];
  const cite = (s) => `${known.get(s.teamId)?.name || "a team"}, ${SOURCE[s.kind] || s.kind}, ${day(s.at)}`;
  const cited = (sources) => sources.slice(0, CITED).map(cite).join("; ") + (sources.length > CITED ? `; and ${sources.length - CITED} more record(s)` : "");
  const cut = (line) => (line.length > LINE_CHARS ? `${line.slice(0, LINE_CHARS - 1).trimEnd()}…` : line);
  const lines = [], items = [];
  let size = 0;
  let withheld = 0;
  for (const f of facts({ now, scope: reader.scope }).sort((a, b) => { const x = rank(a), y = rank(b); return y[0] - x[0] || y[1] - x[1] || y[2] - x[2]; })) {
    const values = f.values.map((v) => ({ value: v.value, sources: v.sources.filter(visible) })).filter((v) => v.sources.length);
    if (values.length < f.values.length) withheld++;
    if (!values.length || items.length >= ITEMS) continue;
    const head = `- ${KIND[f.kind]} ${f.subject} · ${f.fact}`;
    const said = (v) => `"${v.value}" (${cited(v.sources)})`;
    let line;
    if (f.status === "disputed") line = `${head}: DISPUTED, records disagree; use no value until the owner chooses: ${values.map(said).join(" / ")}`;
    else if (f.status === "answered") {
      const kept = values.some((v) => v.value === f.value);
      line = `${head}: ${kept ? `"${f.value}", chosen by the owner on ${day(f.answer.at)}; any other value is wrong` : "chosen by the owner from a record this request may not carry; use none of these"}: ${values.map(said).join(" / ")}`;
    } else line = `${head}: ${values.map(said).join(", ")}`;
    line = cut(line);
    if (lines.length < limit && size + line.length + 1 <= REGISTER_CHARS) { lines.push(line); size += line.length + 1; }
    // The same line as an item, for a call that chooses its context by what the task names (contextSelection.js).
    items.push({ id: f.key, text: line, kind: f.kind, subject: f.subject, fact: f.fact, status: f.status, values: values.map((v) => v.value), at: f.at, chosen: f.status === "answered" ? f.value : undefined,
      // What another record still says against the owner's choice: the exception a source that cites it states.
      others: f.status === "answered" ? values.filter((v) => v.value !== f.value).map((v) => v.value) : undefined });
  }
  return { lines, items, withheld, leaves };
}
// At most this many facts are offered to a call's selection, those the task names first; the selection sends far
// fewer. A line is at most LINE_CHARS long and cites CITED records a value; the lines together at most
// REGISTER_CHARS, the cap the register's block also keeps in a call (services/company/companyRegister.js).
const ITEMS = 500;
const LINE_CHARS = 600;
const CITED = 3;
export const REGISTER_CHARS = 6000;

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
