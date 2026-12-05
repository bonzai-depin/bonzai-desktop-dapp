import { get } from "../connection.js";
import * as intake from "./companyIntake.js";
import * as standing from "./teamStanding.js";
import { TEAM_ACTIONS } from "../../../shared/teamRules.js";
import { parseRule, looksStanding } from "../../../shared/teamRules.js";
import { readOrder } from "../../../shared/teamOrders.js";
import { looksLikeQuestion, readQuestion, answerQuestion } from "../../../shared/teamQuestions.js";

const DAY = 86400000;
const parse = (v, fallback) => { try { return JSON.parse(v) ?? fallback; } catch { return fallback; } };

/**
 * The owner's brief for every team that is not maintenance: what came in, what the team did, what
 * needs a decision, what could not be placed, and what is drifting. As in `gmaoBrief.js`, every
 * line is a count produced by a fixed query and carries the records behind it; no model writes or
 * computes anything here. Tasks, approvals, goals, documents and results exist for every team; a
 * team that keeps typed records (sales cases today) adds the lines of its trade.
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
  const line = (code, rows, ref, params = {}) => (rows.length ? [{ code, count: rows.length, params, refs: rows.slice(0, 50).map(ref) }] : []);
  const taskRef = (i) => ({ type: "task", id: i.id, label: String(i.title).slice(0, 160), role: i.assignee_role || null, error: i.last_error ? String(i.last_error).slice(0, 300) : null });
  const tasks = (where, ...args) => db.prepare(`SELECT id, title, status, assignee_role, last_error, due_at, updated_at FROM issues WHERE company_id=? AND ${where} ORDER BY updated_at DESC LIMIT 500`).all(companyId, ...args);
  const sourceRef = (s) => ({ type: "source", id: s.id, label: s.name, error: s.error || null });

  // ── What came in ───────────────────────────────────────────────────────────
  const sources = db.prepare("SELECT id, name, status FROM company_intake_sources WHERE company_id=? AND created_at>=? ORDER BY created_at DESC LIMIT 200").all(companyId, since);
  sections.arrived.push(...line("documents_received", sources, sourceRef), ...line("documents_waiting_team", sources.filter((s) => s.status === "queued"), sourceRef));

  // ── What the team did ──────────────────────────────────────────────────────
  sections.done.push(...line("tasks_done", tasks("status='done' AND updated_at>=?", since), taskRef));
  const results = db.prepare("SELECT id, pipeline, meta, created_at FROM published_content WHERE company_id=? AND created_at>=? ORDER BY created_at DESC LIMIT 200").all(companyId, since);
  sections.done.push(...line("results_saved", results, (r) => ({ type: "result", id: r.id, label: String(parse(r.meta, {}).title || parse(r.meta, {}).name || r.pipeline || "").slice(0, 160) })));
  const filed = db.prepare("SELECT a.id, a.source_id, a.data FROM company_intake_actions a WHERE a.company_id=? AND a.status='applied' AND COALESCE(a.decided_at, a.created_at)>=? LIMIT 200").all(companyId, since);
  sections.done.push(...line("records_filed", filed, (a) => ({ type: "proposal", id: a.id, sourceId: a.source_id, label: String(parse(a.data, {}).data?.title || parse(a.data, {}).data?.name || parse(a.data, {}).type || "").slice(0, 160) })));
  const actionRef = (a) => ({ type: "action", id: a.id, kind: a.kind, recordId: a.recordId, label: a.label, subject: a.subject, nextAt: a.nextAt, rule: a.rule, draft: a.draft, drafter: a.drafter, grounded: a.grounded, issues: a.issues, reversible: a.reversible, external: a.external, decision: a.decision, decidedBy: a.decidedBy });
  const carried = standing.carriedOut(companyId, { since });
  for (const kind of Object.keys(TEAM_ACTIONS)) sections.done.push(...line("actions_carried_out", carried.filter((a) => a.kind === kind), actionRef, { kind }));

  // ── What needs the owner ───────────────────────────────────────────────────
  const approvals = db.prepare("SELECT id, cls, action, role, requested_at FROM pending_approvals WHERE company_id=? AND status='pending' ORDER BY requested_at LIMIT 200").all(companyId);
  sections.decide.push(...line("approvals_waiting", approvals, (a) => ({ type: "approval", id: a.id, label: String(parse(a.action, {}).type || a.cls || "").slice(0, 160), role: a.role || null })));
  sections.decide.push(...line("questions_waiting", tasks("status NOT IN ('done','cancelled') AND json_extract(execution,'$.agent.status')='waiting_owner'"), taskRef));
  const goals = db.prepare("SELECT id, title FROM goals WHERE company_id=? AND status='active' AND json_extract(outcome,'$.status')='pending_review' LIMIT 100").all(companyId);
  sections.decide.push(...line("goals_to_confirm", goals, (g) => ({ type: "goal", id: g.id, label: String(g.title).slice(0, 160) })));
  for (const g of intake.reviewGroups(companyId)) {
    const entry = { code: g.held ? "proposals_held" : "proposals_ready", count: g.count, params: { type: g.type, reason: g.reason },
      refs: g.samples.map((x) => ({ type: "proposal", id: x.actionId, sourceId: x.sourceId, label: x.title, evidence: x.evidence, error: x.error })) };
    (g.held ? sections.unplaced : sections.decide).push(entry);
  }
  const proposed = standing.waiting(companyId);
  for (const kind of Object.keys(TEAM_ACTIONS)) sections.decide.push(...line("actions_proposed", proposed.filter((a) => a.kind === kind), actionRef, { kind }));
  for (const k of standing.autonomy(companyId).filter((x) => x.offered)) sections.decide.push({ code: "autonomy_offered", count: k.streak, params: { kind: k.kind }, refs: [], autonomy: { kind: k.kind } });

  // ── What could not be placed ───────────────────────────────────────────────
  const unread = db.prepare("SELECT id, name, error FROM company_intake_sources WHERE company_id=? AND status='review' AND error IS NOT NULL LIMIT 100").all(companyId);
  sections.unplaced.push(...line("documents_unread", unread, sourceRef));

  // ── What is drifting, though nobody asked ──────────────────────────────────
  for (const f of standing.findings(companyId, { now })) sections.watch.push({ code: "rule_breach", count: f.refs.length, params: { rule: f.rule.rule, ...f.rule.params }, rule: { id: f.rule.id }, refs: f.refs.slice(0, 50) });
  sections.watch.push(...line("tasks_blocked", tasks("status='blocked'"), taskRef));
  sections.watch.push(...line("tasks_overdue", tasks("status NOT IN ('done','cancelled') AND due_at IS NOT NULL AND due_at<?", now), taskRef));
  const late = db.prepare("SELECT id, title FROM goals WHERE company_id=? AND status='active' AND deadline_at IS NOT NULL AND deadline_at<? LIMIT 100").all(companyId, now);
  sections.watch.push(...line("goals_overdue", late, (g) => ({ type: "goal", id: g.id, label: String(g.title).slice(0, 160) })));
  const broken = db.prepare("SELECT id, kind, error FROM connectors WHERE company_id=? AND (status='revoked' OR (error IS NOT NULL AND error<>'')) LIMIT 50").all(companyId);
  sections.watch.push(...line("tools_failing", broken, (c) => ({ type: "tool", id: c.id, label: c.kind })));

  // ── The lines of the team's trade ──────────────────────────────────────────
  const domains = standing.domains(companyId, charter);
  for (const name of domains.filter((d) => standing.handlers[d])) {
    const extra = standing.handlers[name].lines(companyId, { now, since });
    for (const section of Object.keys(sections)) sections[section].push(...(extra[section] || []));
  }
  // ── Where the team stands against what it exists for ───────────────────────
  const trade = domains.find((d) => standing.handlers[d]?.outcome);
  const outcome = trade ? standing.handlers[trade].outcome(companyId, { now }) : teamOutcome(companyId, now, sections);
  return { generatedAt: now, since, seenAt, domains, outcome, sections, empty: Object.values(sections).every((x) => !x.length) };
}

/**
 * A team without typed records of its trade is measured on the goals its owner set: how many it
 * holds, how many were confirmed met in the last 30 days, how many are late, and what holds the
 * work up. A team with no goal at all says so: nothing in its records tells whether it delivers.
 */
function teamOutcome(companyId, now, sections) {
  const { db } = get();
  const rows = db.prepare("SELECT status, deadline_at, completed_at, json_extract(outcome,'$.status') AS met FROM goals WHERE company_id=?").all(companyId);
  const active = rows.filter((g) => g.status === "active");
  const count = (code) => [...sections.decide, ...sections.watch].filter((l) => l.code === code).reduce((n, l) => n + l.count, 0);
  return {
    domain: "team", days: 30,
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
export function understand(companyId, { text, as = null, now = Date.now() } = {}) {
  const words = String(text ?? "").replace(/\s+/g, " ").trim().slice(0, 4000);
  if (!words) throw new Error("Write a question, an instruction or what happened.");
  const domains = standing.domains(companyId), trade = domains.find((d) => standing.handlers[d]);
  // An order to pay, send, publish or delete is refused here, before any reading could file it or hand it to an agent.
  const order = as ? null : readOrder(words);
  if (order) return { kind: "nothing", text: words, reason: `cannot_${order.order}`, params: { quote: order.quote } };
  const rule = parseRule(words, domains);
  // A rule is kept only from a sentence that speaks in general; a question is never one, and neither is one case's own delay.
  if ((!as && rule && looksStanding(words) && !looksLikeQuestion(words)) || (as === "rule" && rule)) return { kind: "rule", text: words, rule };
  const data = () => ({ tasks: get().db.prepare("SELECT id, title, status, updated_at AS updatedAt FROM issues WHERE company_id=? ORDER BY updated_at DESC LIMIT 2000").all(companyId), ...(trade ? standing.handlers[trade].questionData(companyId) : { cases: [], customers: [] }) });
  if (as === "question" || (!as && looksLikeQuestion(words))) {
    const d = data(), q = readQuestion(words, { customers: d.customers, now, hasCases: !!trade });
    return q ? { kind: "answer", text: words, ...answerQuestion(q, d) } : { kind: "answer", text: words, understood: null };
  }
  if (trade && (as === "record" || (!as && standing.handlers[trade].reads(companyId, words, standing.corrections(companyId, trade))))) {
    const proposal = standing.handlers[trade].read(companyId, words, standing.corrections(companyId, trade), now, { fresh: as === "record" });
    if (proposal.kind === "none") return { kind: "nothing", text: words, reason: proposal.reason, params: { customer: proposal.customer || "", stage: proposal.stage || "" } };
    return { kind: "proposal", text: words, proposal };
  }
  return { kind: "task", text: words };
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
    const ref = handler.file(companyId, input.fields || {}, String(input.text || "").slice(0, 4000));
    const learned = handler.learn(input.proposed || {}, input.fields || {});
    standing.remember(companyId, input.domain, learned);
    for (const [key, f] of Object.entries(input.proposed || {})) if (f?.source?.kind === "correction" && f.source.quote) standing.used(companyId, input.domain, key, f.source.quote);
    return { ref, learned };
  })();
}
