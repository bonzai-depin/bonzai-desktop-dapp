import { get } from "../connection.js";
import * as intake from "./companyIntake.js";
import * as standing from "./teamStanding.js";
import * as trades from "./teamTrades.js";
import * as register from "./companyRegister.js";
import { TEAM_ACTIONS } from "../../../shared/teamRules.js";
import { takeSentence } from "../../../shared/teamSentence.js";
import { companyZone } from "./companyZone.js";

const DAY = 86400000;
const parse = (v, fallback) => { try { return JSON.parse(v) ?? fallback; } catch { return fallback; } };

/**
 * The owner's brief for every team that is not maintenance: what came in, what the team did, what
 * needs a decision, what could not be placed, and what is drifting. As in `gmaoBrief.js`, every
 * line is a count produced by a fixed query and carries the records behind it; no model writes or
 * computes anything here. Tasks, approvals, goals, documents and results exist for every team; a
 * team that keeps typed records adds the lines of its trade: sales cases through its handler, purchasing,
 * grants and public tenders through `teamTrades.js`.
 *
 * A line is `{ code, count, params, refs }`; the screen owns the wording in every language.
 */
export function brief(companyId, { now = Date.now(), since = null } = {}) {
  const { db } = get();
  const charter = standing.team(companyId);
  // "Since yesterday" misses a weekend: the window reaches back to the owner's last look, 30 days at most.
  const seenAt = db.prepare("SELECT seen_at FROM gmao_brief_views WHERE company_id=?").get(companyId)?.seen_at || null;
  since ??= Math.max(now - 30 * DAY, Math.min(now - DAY, seenAt || now));
  const sections = { arrived: [], done: [], decide: [], unplaced: [], watch: [] };
  // A line's count is counted by the database: the rows read are only the evidence shown, and are capped.
  const line = (code, rows, ref, params = {}) => {
    if (!rows.length) return [];
    const refs = rows.slice(0, 50).map(ref), type = refs[0]?.type || code;
    return [{ code, count: rows.total ?? rows.length, params, refs, keys: (rows.ids || rows.map((r) => r.id)).map((id) => `${type}:${id}`) }];
  };
  // Every row's id is read beside the rows shown: the count is all of them, and the header counts each subject once.
  const read = (columns, from, tail, ...args) => {
    const ids = db.prepare(`SELECT ${columns.split(",")[0].trim()} AS k FROM ${from}`).all(...args).map((x) => x.k);
    return Object.assign(db.prepare(`SELECT ${columns} FROM ${from} ${tail}`).all(...args), { total: ids.length, ids });
  };
  const taskRef = (i) => ({ type: "task", id: i.id, label: String(i.title).slice(0, 160), role: i.assignee_role || null, error: i.last_error ? String(i.last_error).slice(0, 300) : null });
  const tasks = (where, ...args) => read("id, title, status, assignee_role, last_error, due_at, updated_at", `issues WHERE company_id=? AND ${where}`, "ORDER BY updated_at DESC LIMIT 50", companyId, ...args);
  const sourceRef = (s) => ({ type: "source", id: s.id, label: s.name, error: s.error || null });

  // ── What came in ───────────────────────────────────────────────────────────
  const sources = (extra = "") => read("id, name, status", `company_intake_sources WHERE company_id=? AND created_at>=?${extra}`, "ORDER BY created_at DESC LIMIT 50", companyId, since);
  sections.arrived.push(...line("documents_received", sources(), sourceRef), ...line("documents_waiting_team", sources(" AND status='queued'"), sourceRef));

  // ── What the team did ──────────────────────────────────────────────────────
  sections.done.push(...line("tasks_done", tasks("status='done' AND updated_at>=?", since), taskRef));
  const results = read("id, pipeline, meta, created_at", "published_content WHERE company_id=? AND created_at>=?", "ORDER BY created_at DESC LIMIT 50", companyId, since);
  sections.done.push(...line("results_saved", results, (r) => ({ type: "result", id: r.id, label: String(parse(r.meta, {}).title || parse(r.meta, {}).name || r.pipeline || "").slice(0, 160) })));
  const filed = read("a.id, a.source_id, a.data", "company_intake_actions a WHERE a.company_id=? AND a.status='applied' AND COALESCE(a.decided_at, a.created_at)>=?", "ORDER BY COALESCE(a.decided_at, a.created_at) DESC LIMIT 50", companyId, since);
  sections.done.push(...line("records_filed", filed, (a) => ({ type: "proposal", id: a.id, sourceId: a.source_id, label: String(parse(a.data, {}).data?.title || parse(a.data, {}).data?.name || parse(a.data, {}).type || "").slice(0, 160) })));
  // A day is judged in the company's zone, by main and by its card alike (review 30).
  const timeZone = companyZone(companyId);
  const actionRef = (a) => ({ type: "action", id: a.id, kind: a.kind, recordId: a.recordId, label: a.label, subject: a.subject, nextAt: a.nextAt, timeZone, setAside: a.setAside, declined: a.declined, rule: a.rule, draft: a.draft, drafter: a.drafter, grounded: a.grounded, issues: a.issues, reversible: a.reversible, external: a.external, decision: a.decision, decidedBy: a.decidedBy, ...(a.payload?.need ? { need: a.payload.need, result: a.result } : {}) });
  // The rows shown are the latest 200; each kind's count is all of them.
  const carried = standing.carriedOut(companyId, { since }), carriedCount = standing.carriedOutCounts(companyId, { since });
  for (const kind of Object.keys(TEAM_ACTIONS)) {
    const rows = carried.filter((a) => a.kind === kind);
    sections.done.push(...line("actions_carried_out", Object.assign(rows, { total: carriedCount[kind] || rows.length }), actionRef, { kind }));
  }
  // What the owner refused, each with the reason they gave (review 25): the card says the team reads it, and it does.
  sections.done.push(...line("actions_declined", standing.declined(companyId, { since }), actionRef));

  // ── What needs the owner ───────────────────────────────────────────────────
  const approvals = read("id, cls, action, role, requested_at", "pending_approvals WHERE company_id=? AND status='pending'", "ORDER BY requested_at LIMIT 50", companyId);
  // The view says what the agent wants to do, in the owner's language, from the action's kind and the
  // record it names; the raw kind stays as the label only for a reader that has no words for it.
  const approvalRef = (a) => {
    const action = parse(a.action, {});
    const input = action.input && typeof action.input === "object" ? { operation: action.input.operation, decision: action.input.decision } : undefined;
    return { type: "approval", id: a.id, label: String(action.type || a.cls || "").slice(0, 160), role: a.role || null,
      action: { type: String(action.type || a.cls || ""), ...(typeof action.recordId === "string" ? { recordId: action.recordId } : {}), ...(input ? { input } : {}) } };
  };
  sections.decide.push(...line("approvals_waiting", approvals, approvalRef));
  // Two records of the company disagree on a fact this team holds: the owner chooses, and nothing uses either value meanwhile.
  sections.decide.push(...register.briefLine(companyId, { now }));
  sections.decide.push(...line("questions_waiting", tasks("status NOT IN ('done','cancelled') AND json_extract(execution,'$.agent.status')='waiting_owner'"), taskRef));
  const goals = read("id, title", "goals WHERE company_id=? AND status='active' AND json_extract(outcome,'$.status')='pending_review'", "ORDER BY updated_at DESC LIMIT 50", companyId);
  sections.decide.push(...line("goals_to_confirm", goals, (g) => ({ type: "goal", id: g.id, label: String(g.title).slice(0, 160) })));
  for (const g of intake.reviewGroups(companyId)) {
    const entry = { code: g.held ? "proposals_held" : "proposals_ready", count: g.count, params: { type: g.type, reason: g.reason, nature: g.nature, reader: g.reader },
      refs: g.samples.map((x) => ({ type: "proposal", id: x.actionId, sourceId: x.sourceId, label: x.title, evidence: x.evidence, error: x.error })) };
    (g.held ? sections.unplaced : sections.decide).push(entry);
  }
  const proposed = standing.waiting(companyId);
  // A market proposal comes from a measured need, not from an instruction: it is said as such.
  for (const kind of Object.keys(TEAM_ACTIONS)) sections.decide.push(...line(TEAM_ACTIONS[kind].domain === "market" ? "market_proposed" : "actions_proposed", proposed.filter((a) => a.kind === kind), actionRef, { kind }));
  for (const k of standing.autonomy(companyId).filter((x) => x.offered)) sections.decide.push({ code: "autonomy_offered", count: k.streak, params: { kind: k.kind }, refs: [], autonomy: { kind: k.kind } });

  // ── What could not be placed ───────────────────────────────────────────────
  const unread = read("id, name, error", "company_intake_sources WHERE company_id=? AND status='review' AND error IS NOT NULL", "ORDER BY created_at DESC LIMIT 50", companyId);
  sections.unplaced.push(...line("documents_unread", unread, sourceRef));

  // ── What is drifting, though nobody asked ──────────────────────────────────
  for (const f of standing.findings(companyId, { now })) sections.watch.push({ code: "rule_breach", count: f.count ?? f.refs.length, params: { rule: f.rule.rule, ...f.rule.params }, rule: { id: f.rule.id }, refs: f.refs.slice(0, 50), keys: f.keys });
  // A task whose agent waits for the owner's answer is already under "to decide": it is one thing in the way, said once.
  const asked = "COALESCE(json_extract(execution,'$.agent.status'),'')<>'waiting_owner'";
  sections.watch.push(...line("tasks_blocked", tasks(`status='blocked' AND ${asked}`), taskRef));
  sections.watch.push(...line("tasks_overdue", tasks(`status NOT IN ('done','cancelled','blocked') AND ${asked} AND due_at IS NOT NULL AND due_at<?`, now), taskRef));
  const late = read("id, title", "goals WHERE company_id=? AND status='active' AND deadline_at IS NOT NULL AND deadline_at<?", "ORDER BY deadline_at LIMIT 50", companyId, now);
  sections.watch.push(...line("goals_overdue", late, (g) => ({ type: "goal", id: g.id, label: String(g.title).slice(0, 160) })));
  // A tool the owner disconnected on purpose is not failing: only one that stopped working is.
  const broken = read("id, kind, error", "connectors WHERE company_id=? AND status<>'revoked' AND (status IN ('broken','expired') OR (error IS NOT NULL AND error<>''))", "LIMIT 50", companyId);
  sections.watch.push(...line("tools_failing", broken, (c) => ({ type: "tool", id: c.id, label: c.kind })));

  // ── The lines of the team's trade ──────────────────────────────────────────
  const domains = standing.domains(companyId, charter);
  for (const name of domains.filter((d) => standing.handlers[d])) {
    const extra = standing.handlers[name].lines(companyId, { now, since });
    for (const section of Object.keys(sections)) sections[section].push(...(extra[section] || []));
  }
  // ── Where the team stands against what it exists for ───────────────────────
  const trade = domains.find((d) => standing.handlers[d]?.outcome);
  // A team that keeps purchasing, grant or tender records is measured on them; any other on the goals its owner set.
  const kept = trade ? null : trades.standing(companyId, charter, { now, since });
  if (kept) for (const section of Object.keys(kept.lines)) sections[section].push(...kept.lines[section]);
  const outcome = trade ? standing.handlers[trade].outcome(companyId, { now }) : kept ? kept.outcome : teamOutcome(companyId, now, sections);
  return { generatedAt: now, since, seenAt, capped: !!seenAt && seenAt < since, domains, outcome, subjects: subjects(sections), sections, empty: Object.values(sections).every((x) => !x.length) };
}

/**
 * How many distinct things each section holds: a task late and stalled is one task in the way, said
 * on two lines. Each line keeps its own count; the header counts subjects. A line that carries every
 * key is counted exactly; one that shows only a sample adds what it does not show. Keys are not sent.
 */
function subjects(sections) {
  const out = {};
  for (const [name, lines] of Object.entries(sections)) {
    const seen = new Set();
    let extra = 0;
    for (const l of lines) {
      // An offer to let a kind go alone is one decision, whatever the streak behind it.
      if (l.code === "autonomy_offered") { seen.add(`autonomy:${l.params?.kind}`); continue; }
      const keys = l.keys || l.refs.map((r) => `${r.type}:${r.id}`);
      keys.forEach((k) => seen.add(k));
      if (!l.keys && l.count > l.refs.length) extra += l.count - l.refs.length;
      delete l.keys;
    }
    out[name] = seen.size + extra;
  }
  return out;
}

/**
 * A team without typed records of its trade is measured on the goals its owner set: how many it
 * holds, how many were confirmed met in the last 30 days, how many are late, and what holds the
 * work up. A team with no goal at all says so: nothing in its records tells whether it delivers.
 */
function teamOutcome(companyId, now, sections) {
  const { db } = get();
  // A goal the owner cancelled is no longer a goal: a team left with only those has none.
  const rows = db.prepare("SELECT status, deadline_at, completed_at, json_extract(outcome,'$.status') AS met FROM goals WHERE company_id=? AND status<>'cancelled'").all(companyId);
  const active = rows.filter((g) => g.status === "active");
  const count = (code) => [...sections.decide, ...sections.watch].filter((l) => l.code === code).reduce((n, l) => n + l.count, 0);
  return {
    domain: "team", days: 30,
    // Nothing asked yet, no goal, no task, and nothing in the brief either: only then does it say the team has received
    // nothing and what to give it first. A team that already received documents or waits on an approval has received something.
    first: !rows.length && !db.prepare("SELECT 1 FROM issues WHERE company_id=? LIMIT 1").get(companyId) && Object.values(sections).every((x) => !x.length),
    goals: { active: active.length, met: rows.filter((g) => g.status === "completed" && (g.completed_at || 0) >= now - 30 * DAY).length, late: active.filter((g) => g.deadline_at && g.deadline_at < now).length, none: !rows.length },
    blockers: ["questions_waiting", "approvals_waiting", "tasks_blocked", "tasks_overdue", "tools_failing"].map((code) => ({ code, count: count(code) })).filter((b) => b.count),
  };
}

/** The owner has looked: the next brief starts from here. */
export function markSeen(companyId, now = Date.now()) {
  standing.team(companyId);
  get().db.prepare("INSERT INTO gmao_brief_views(company_id,seen_at,previous_seen_at) VALUES(?,?,NULL) ON CONFLICT(company_id) DO UPDATE SET previous_seen_at=gmao_brief_views.seen_at, seen_at=excluded.seen_at").run(companyId, now);
  return { seenAt: now };
}

/**
 * Reads what the owner typed on the brief, by fixed rules, into one of: a standing instruction to
 * read back, a question answered from the records, a proposed record of the team's trade with the
 * source of each value, or (when nothing else reads) a task to hand to the team. Nothing is written.
 */
export function understand(companyId, { text, as = null, now = Date.now(), reading = null, decided = null } = {}) {
  // The trade is the handler that keeps typed records read from sentences; the market reads none.
  const domains = standing.domains(companyId), trade = domains.find((d) => standing.handlers[d]?.read);
  return takeSentence(text, {
    reading, as, decided, now, domains,
    trade: trade ? { read: (words, options) => standing.handlers[trade].read(companyId, words, standing.corrections(companyId, trade), now, options) } : null,
    // Every task is counted: a question answers on all of them, not on the latest ones.
    data: () => ({ tasks: get().db.prepare("SELECT id, title, status, updated_at AS updatedAt FROM issues WHERE company_id=? ORDER BY updated_at DESC").all(companyId), ...(trade ? standing.handlers[trade].questionData(companyId) : { cases: [], customers: [] }) }),
  });
}

/**
 * Files a proposal the owner confirmed, with the values as they stand after correction. What the
 * owner changed is remembered, so the same words read right the next time.
 */
export function file(companyId, input = {}) {
  if (input.confirmed !== true) throw new Error("Confirm the proposal.");
  const handler = standing.handlers[input.domain];
  if (!handler || !standing.domains(companyId).includes(input.domain)) throw new Error("This team does not keep such records.");
  return get().db.transaction(() => {
    // The tax basis is kept as the sentence said it; an amount the owner typed or chose is under the form's own label.
    const read = input.proposed?.amountCents, basis = read?.source?.kind === "sentence" && read.value === input.fields?.amountCents ? read.source.basis || "unsaid" : undefined;
    const ref = handler.file(companyId, { ...(input.fields || {}), ...(basis ? { amountBasis: basis } : {}) }, String(input.text || "").slice(0, 4000));
    const learned = handler.learn(input.proposed || {}, input.fields || {});
    standing.remember(companyId, input.domain, learned);
    for (const [key, f] of Object.entries(input.proposed || {})) if (f?.source?.kind === "correction" && f.source.quote) standing.used(companyId, input.domain, key, f.source.quote);
    return { ref, learned };
  })();
}
