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
 */
import { randomUUID as uuid } from "node:crypto";
import { get } from "../connection.js";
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

/** The teams of this device as their privacy rule reads them; demonstration runs are not the owner's company. */
function teams() {
  const out = new Map();
  for (const r of db().prepare("SELECT id, template_id, charter FROM companies").all()) {
    const charter = parse(r.charter, {}) || {};
    if (charter.demoRun) continue;
    out.set(r.id, { id: r.id, name: charter.name || "", team: { templateId: r.template_id, charter } });
  }
  return out;
}

/** Every fact the records state, with its source. Deterministic: the same records give the same entries. */
function derive(known) {
  const out = [];
  const add = (kind, subject, subjectKey, fact, value, teamId, sourceKind, sourceId, at) => {
    const text = String(value ?? "").trim();
    if (!text || !String(subject || "").trim() || !known.has(teamId)) return;
    out.push({ kind, subject: String(subject).trim().slice(0, 200), subjectKey, fact, value: text.slice(0, 500), teamId, sourceKind, sourceId, at: Number(at) || 0 });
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

/** Brings the stored register in line with the records: new facts in, changed values updated, gone records out. */
export function refresh(now = Date.now()) {
  const entries = derive(teams());
  return db().transaction(() => {
    const key = (k) => [k.kind, k.subjectKey ?? k.subject_key, k.fact, k.teamId ?? k.source_team_id, k.sourceKind ?? k.source_kind, k.sourceId ?? k.source_id].join("\u0001");
    const stored = new Map(db().prepare("SELECT * FROM company_register").all().map((r) => [key(r), r]));
    const insert = db().prepare("INSERT INTO company_register (id, kind, subject_key, subject, fact, value, source_team_id, source_kind, source_id, source_at, seen_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)");
    const update = db().prepare("UPDATE company_register SET subject=?, value=?, source_at=?, seen_at=? WHERE id=?");
    const kept = new Set();
    for (const e of entries) {
      const k = key(e);
      if (kept.has(k)) continue;
      kept.add(k);
      const row = stored.get(k);
      if (!row) insert.run(uuid(), e.kind, e.subjectKey, e.subject, e.fact, e.value, e.teamId, e.sourceKind, e.sourceId, e.at, now);
      else if (row.value !== e.value || row.subject !== e.subject || row.source_at !== e.at) update.run(e.subject, e.value, e.at, now, row.id);
    }
    const remove = db().prepare("DELETE FROM company_register WHERE id=?");
    for (const [k, row] of stored) if (!kept.has(k)) remove.run(row.id);
    return kept.size;
  })();
}

/**
 * The register as facts: each with its values, every value with its sources (team, record, date), and its
 * status: "single" (one source), "agreed" (several sources, one value), "listed" (several values a fact may
 * hold at once), "disputed", or "answered" (the owner chose among the values).
 */
export function facts({ now = Date.now(), known = teams() } = {}) {
  refresh(now);
  const rows = db().prepare("SELECT * FROM company_register ORDER BY kind, subject_key, fact, source_at DESC").all();
  const answers = new Map(db().prepare("SELECT * FROM company_register_answers").all().map((a) => [[a.kind, a.subject_key, a.fact].join("|"), a]));
  const groups = new Map();
  for (const r of rows) {
    if (!known.has(r.source_team_id)) continue;
    const id = [r.kind, r.subject_key, r.fact].join("|");
    if (!groups.has(id)) groups.set(id, { key: id, kind: r.kind, subject: r.subject, subjectKey: r.subject_key, fact: r.fact, values: [] });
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
    const answer = answers.get(g.key), among = g.values.map((v) => v.norm).sort().join("\n");
    if (g.values.length === 1) { g.status = sources.length > 1 ? "agreed" : "single"; g.value = g.values[0].value; }
    else if (LISTS.has(g.fact)) { g.status = "listed"; g.value = g.values.map((v) => v.value).join(", "); }
    else if (answer && answer.among === among && g.values.some((v) => v.norm === norm(g.fact, answer.value))) {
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
/** The register as a team's screen shows it: every fact of the company, the disputed first, then by kind and subject. */
export function read(companyId, { now = Date.now() } = {}) {
  const known = teams();
  if (!known.has(companyId)) throw new Error("Team not found.");
  const all = facts({ now, known }).sort((a, b) => ORDER[a.status] - ORDER[b.status] || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.subject.localeCompare(b.subject) || a.fact.localeCompare(b.fact));
  for (const f of all) delete f.among;
  return { facts: all, disputed: all.filter((f) => f.status === "disputed").length, teams: known.size };
}

/** The disputed facts this team holds a value of: the questions its brief asks the owner. */
export function disputedFor(companyId, { now = Date.now() } = {}) {
  return facts({ now }).filter((f) => f.status === "disputed" && f.teams.includes(companyId)).map(({ among, ...f }) => f);
}

/**
 * The owner's answer to a disputed fact: one of the values the records hold. The records keep their own values;
 * the register uses the chosen one, and no action carries another until a record changes and the question comes back.
 */
export function answer(companyId, { key, value, answeredBy = "", now = Date.now() } = {}) {
  const f = facts({ now }).find((x) => x.key === key);
  if (!f || f.status !== "disputed") throw new Error("This fact is no longer disputed.");
  // The owner answers for the whole company, from any of its teams.
  if (!teams().has(companyId)) throw new Error("Team not found.");
  const chosen = f.values.find((v) => norm(f.fact, v.value) === norm(f.fact, value));
  if (!chosen) throw new Error("Choose one of the values the records hold.");
  const by = String(answeredBy || "").trim().slice(0, 120);
  if (!by) throw new Error("Write your name first.");
  db().prepare("INSERT INTO company_register_answers (kind, subject_key, fact, value, among, answered_by, answered_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(kind, subject_key, fact) DO UPDATE SET value=excluded.value, among=excluded.among, answered_by=excluded.answered_by, answered_at=excluded.answered_at")
    .run(f.kind, f.subjectKey, f.fact, chosen.value, f.among, by, now);
  const { among, ...out } = facts({ now }).find((x) => x.key === key);
  return out;
}

/**
 * The values no action may carry: every value of a disputed fact, and every value the owner did not choose.
 * Each comes with the fact it belongs to, so the team can say why it waits.
 */
export function guarded({ now = Date.now() } = {}) {
  const out = [];
  for (const f of facts({ now })) {
    if (CODES.has(f.fact) || !["disputed", "answered"].includes(f.status)) continue;
    for (const v of f.values) {
      if (f.status === "answered" && norm(f.fact, v.value) === norm(f.fact, f.value)) continue;
      out.push({ key: f.key, kind: f.kind, subject: f.subject, fact: f.fact, value: v.value, status: f.status, values: f.values.map((x) => x.value), chosen: f.value });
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
  // A request of a team whose words may leave the device carries only what each source team lets leave.
  const leaves = mayUseProviders(reader.team);
  const visible = (s) => !leaves || mayUseProviders(known.get(s.teamId)?.team);
  const asked = fold(text);
  const named = (f) => (asked && f.subjectKey.replace(/^[^:]*:/, "").split("/").some((k) => k.length > 2 && asked.includes(k)) ? 1 : 0);
  const rank = (f) => [named(f), f.status === "disputed" ? 1 : 0, f.at];
  const cite = (s) => `${known.get(s.teamId)?.name || "a team"}, ${SOURCE[s.kind] || s.kind}, ${day(s.at)}`;
  const lines = [], items = [];
  let withheld = 0;
  for (const f of facts({ now, known }).sort((a, b) => { const x = rank(a), y = rank(b); return y[0] - x[0] || y[1] - x[1] || y[2] - x[2]; })) {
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
