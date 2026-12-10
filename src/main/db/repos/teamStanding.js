import { randomUUID } from "node:crypto";
import { get } from "../connection.js";
import * as audit from "./audit.js";
import * as companyRegister from "./companyRegister.js";
import * as teamSales from "./teamSales.js";
import * as teamMarket from "./teamMarket.js";
import { TEAM_RULES, TEAM_ACTIONS, ACTION_STREAK, normalizeRule } from "../../../shared/teamRules.js";
import { delayBefore } from "../../../shared/ruleDelays.js";
import { unchangedStreak, earnable, offered, goesAlone } from "../../../shared/earnedRule.js";
import { checkGrounding } from "../../../shared/grounding.js";
import { denialReason } from "../../../shared/denialReason.js";
import { dayProblem, noonOf } from "../../../shared/proposalDay.js";
import { companyZone } from "./companyZone.js";

/**
 * Standing instructions and what they prepare, for every team that is not maintenance (which keeps
 * `gmaoAutomation.js` and `gmaoActions.js`). The owner writes a rule; the rule flags the records
 * that break it and, once told to act, prepares one action per record, each with one decision. A
 * kind the owner approved unchanged ten times in a row can be let go without asking, if it stays
 * inside the team and can be taken back (`earnedRule.js`). These writes belong to the owner: none
 * is an agent action.
 */
const HANDLERS = { sales: teamSales, market: teamMarket };
export const MAX_WAITING = 20;
const db = () => get().db;
const parse = (v, fallback) => { try { return JSON.parse(v) ?? fallback; } catch { return fallback; } };
const who = (value) => { const name = String(value || "").trim().slice(0, 120); if (!name) throw new Error("Name who approves this."); return name; };
export function team(companyId) {
  const row = db().prepare("SELECT charter FROM companies WHERE id=?").get(companyId);
  if (!row) throw new Error("Team not found.");
  return parse(row.charter, {});
}
/** The domains this team's instructions may speak of: its tasks, and each trade it keeps records for. */
export function domains(companyId, charter = team(companyId)) {
  return ["team", ...Object.keys(HANDLERS).filter((d) => HANDLERS[d].applies(companyId, charter))];
}
const ruleView = (r) => ({ id: r.id, rule: r.rule, domain: r.domain, params: parse(r.params, {}), sentence: r.sentence || null, approvedBy: r.approved_by, createdAt: r.created_at });

export function rules(companyId) {
  team(companyId);
  return db().prepare("SELECT * FROM company_team_rules WHERE company_id=? AND enabled=1 ORDER BY created_at").all(companyId).map(ruleView);
}
/** Saves an instruction the owner read back and named themself for. One rule of a kind per team. */
export function saveRule(companyId, input = {}) {
  const rule = normalizeRule(input);
  if (!domains(companyId).includes(rule.domain)) throw new Error("This team keeps no records that instruction speaks of.");
  if (input.confirmed !== true) throw new Error("Read the instruction back and confirm it.");
  const by = who(input.approvedBy), now = Date.now();
  const existing = db().prepare("SELECT id FROM company_team_rules WHERE company_id=? AND rule=? AND enabled=1").get(companyId, rule.rule);
  const id = existing?.id || randomUUID();
  if (existing) db().prepare("UPDATE company_team_rules SET params=?, sentence=?, approved_by=?, updated_at=? WHERE id=?").run(JSON.stringify(rule.params), String(input.sentence || "").slice(0, 500) || null, by, now, id);
  else db().prepare("INSERT INTO company_team_rules(id,company_id,domain,rule,params,sentence,enabled,approved_by,created_at,updated_at) VALUES(?,?,?,?,?,?,1,?,?,?)").run(id, companyId, rule.domain, rule.rule, JSON.stringify(rule.params), String(input.sentence || "").slice(0, 500) || null, by, now, now);
  audit.append(companyId, { kind: "team", action: "team.rule", status: existing ? "changed" : "saved", note: rule.rule, params: rule.params, approvedBy: by });
  return rules(companyId).find((r) => r.id === id);
}
export function removeRule(companyId, { id, confirmed } = {}) {
  const row = db().prepare("SELECT * FROM company_team_rules WHERE company_id=? AND id=?").get(companyId, id);
  if (!row || !row.enabled) throw new Error("Standing instruction not found.");
  if (confirmed !== true) throw new Error("Confirm removing this instruction.");
  db().prepare("UPDATE company_team_rules SET enabled=0, updated_at=? WHERE id=?").run(Date.now(), id);
  audit.append(companyId, { kind: "team", action: "team.rule", status: "removed", note: row.rule });
  return rules(companyId);
}

const STALL_STATES = "('in_progress')";
/** What breaks each instruction now: `[{ rule, refs }]`, the records being the evidence. */
export function findings(companyId, { now = Date.now() } = {}) {
  const all = rules(companyId), out = [];
  for (const rule of all.filter((r) => r.domain === "team" && r.rule === "task_stalled")) {
    // Every stalled task is counted; the first ones are shown.
    const rows = db().prepare(`SELECT id, title FROM issues WHERE company_id=? AND status IN ${STALL_STATES} AND updated_at<? ORDER BY updated_at`).all(companyId, delayBefore(rule.params, now));
    if (rows.length) out.push({ rule, count: rows.length, keys: rows.map((i) => `task:${i.id}`), refs: rows.slice(0, 50).map((i) => ({ type: "task", id: i.id, label: String(i.title).slice(0, 160) })) });
  }
  for (const [name, handler] of Object.entries(HANDLERS)) {
    const mine = all.filter((r) => r.domain === name);
    if (mine.length) for (const f of handler.findings(companyId, mine, now)) out.push({ rule: f.rule, count: f.records.length, keys: f.records.map((r) => `case:${r.id}`), refs: f.records.slice(0, 50).map(handler.ref) });
  }
  return out;
}

// ── Prepared actions ─────────────────────────────────────────────────────────
// What the owner said when they refused a proposal: on the refused one itself, and carried by the next one prepared
// for that case (review 25), so the brief shows it and the model call that rewords the item reads it.
const refusal = (r) => (r.decision === "owner_dismissed" && parse(r.result, null)?.reason ? { reason: parse(r.result, null).reason, by: r.decided_by || null, at: r.decided_at || null } : null);
const view = (r) => {
  const p = parse(r.payload, {}), spec = TEAM_ACTIONS[r.kind];
  return {
    id: r.id, domain: r.domain, kind: r.kind, recordId: r.record_id, ruleId: r.rule_id, status: r.status, payload: p,
    label: p.label, subject: p.subject || null, nextAt: p.nextAt || null, rule: p.rule || null, setAside: p.setAside || null,
    declined: refusal(r) || p.declined || null,
    draft: r.draft, drafter: r.drafter, grounded: !!r.grounded, issues: parse(r.issues, []),
    decision: r.decision, decidedBy: r.decided_by, decidedAt: r.decided_at, result: parse(r.result, null),
    reversible: !!spec?.reversible, external: spec?.effect !== "internal", createdAt: r.created_at,
  };
};
const row = (companyId, id) => {
  const r = db().prepare("SELECT * FROM company_team_actions WHERE company_id=? AND id=?").get(companyId, id);
  if (!r) throw new Error("Proposed action not found.");
  return r;
};
const settle = (companyId, action, fields) => {
  const now = Date.now();
  db().prepare("UPDATE company_team_actions SET status=?, decision=?, decided_by=?, decided_at=?, result=?, updated_at=? WHERE company_id=? AND id=?")
    .run(fields.status, fields.decision, fields.by || null, now, JSON.stringify(fields.result ?? null), now, companyId, action.id);
  audit.append(companyId, { kind: "team", action: "team.action", status: fields.decision, note: action.kind, actionId: action.id, recordId: action.record_id, approvedBy: fields.by || null, grounded: !!action.grounded, result: fields.result ?? null });
};
const standing = (companyId, kind) => { const r = db().prepare("SELECT * FROM company_team_autonomy WHERE company_id=? AND kind=?").get(companyId, kind); return r ? { enabledAt: r.enabled_at, enabledBy: r.enabled_by } : null; };

/** The subject a request key stands for: older keys carried a revision or a date after the case, which is not part of it. */
export const subjectOf = (key) => String(key).split("#")[0].split(":").slice(0, 3).join(":");
const DAY = 86400000;
/**
 * Reads the acting instructions against the records and keeps the proposals in step: new ones are
 * prepared, those whose reason is gone or whose records changed are withdrawn and prepared again,
 * waiting dates that have passed are moved, and a kind the owner let go is carried out at once.
 * Deterministic; safe to run as often as the brief is opened. Cases are read once per pass, and a
 * text is built only for a proposal that will be inserted.
 */
export function propose(companyId, { now = Date.now(), locale = "fr" } = {}) {
  const all = rules(companyId), mine = domains(companyId);
  let prepared = 0, applied = 0, withdrawn = 0, refreshed = 0;
  for (const name of mine.filter((d) => HANDLERS[d])) {
    const handler = HANDLERS[name], acting = all.filter((r) => r.domain === name), ctx = handler.context(companyId);
    for (const waiting_ of db().prepare("SELECT * FROM company_team_actions WHERE company_id=? AND domain=? AND status='proposed'").all(companyId, name).map(view)) {
      if (!handler.stands(ctx, waiting_, acting, now)) { settle(companyId, { id: waiting_.id, kind: waiting_.kind, record_id: waiting_.recordId, grounded: waiting_.grounded }, { status: "withdrawn", decision: "withdrawn" }); withdrawn++; continue; }
      // A proposed day that is no longer ahead is moved to the day the instruction gives now, in place.
      const day = handler.refreshed(ctx, waiting_, acting, now);
      if (day != null) { db().prepare("UPDATE company_team_actions SET payload=?, updated_at=? WHERE id=?").run(JSON.stringify({ ...waiting_.payload, nextAt: day }), now, waiting_.id); refreshed++; }
    }
    // The latest proposal of each subject, read once. A subject has one key, then `key#n` each time it is asked again.
    // Latest is the last written: the day a proposal carries is the day it was prepared for, which a clock change can put behind.
    const latest = new Map();
    for (const r of db().prepare("SELECT id, kind, request_key, status, payload, decision, decided_by, decided_at, result FROM company_team_actions WHERE company_id=? AND domain=? ORDER BY rowid").all(companyId, name)) {
      const base = subjectOf(r.request_key), entry = latest.get(base) || { n: 0 };
      latest.set(base, { ...r, n: entry.n + 1 });
    }
    // At most this many proposals of a kind wait at once: turning an instruction on over a long backlog prepares the
    // first ones, and the next as the owner decides. Only what will wait counts: a case already decided for its
    // state, and an action that goes alone, take no place. The rest stay counted under the instruction.
    const open = {};
    for (const r of latest.values()) if (r.status === "proposed") open[r.kind] = (open[r.kind] || 0) + 1;
    for (const c of handler.candidates(ctx, acting, now, locale)) {
      const old = latest.get(c.key), before = old ? parse(old.payload, {}) : null;
      if (old?.status === "proposed") continue;
      let setAside = null;
      if (old && old.status !== "withdrawn" && before.state != null && handler.sameState(c.kind, ctx.byId.get(c.recordId), before.state)) {
        // Done for this state: nothing more to do. Dismissed or taken back: it holds for this state until the
        // instruction's own period has passed again since, and then it is asked once more, saying when it was set aside.
        if (old.status === "done" || now < handler.periodAfter(c.rule, old.decided_at || now)) continue;
        setAside = old.decided_at || null;
      }
      const alone = !!standing(companyId, c.kind) && TEAM_ACTIONS[c.kind]?.effect === "internal";
      if (!alone && (open[c.kind] || 0) >= MAX_WAITING) continue;
      const built = c.build();
      // The owner's reason for refusing the last proposal for this case goes with the next one, through withdrawals.
      const declined = old ? refusal(old) || (old.status === "withdrawn" ? before?.declined || null : null) : null;
      const payload = { ...built.payload, state: c.state, ...(setAside ? { setAside } : {}), ...(declined ? { declined } : {}) };
      const key = old ? `${c.key}#${old.n}` : c.key;
      const check = built.text != null ? checkGrounding(`${payload.subject}\n${built.text}`, built.facts) : { grounded: true, issues: [] };
      const id = randomUUID();
      db().prepare("INSERT INTO company_team_actions(id,company_id,domain,kind,request_key,record_id,rule_id,payload,draft,drafter,grounded,issues,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'proposed',?,?)")
        .run(id, companyId, name, c.kind, key, c.recordId, c.ruleId, JSON.stringify(payload), built.text ?? null, built.text != null ? "template" : null, check.grounded ? 1 : 0, JSON.stringify(check.issues), now, now);
      prepared++;
      latest.set(c.key, { id, kind: c.kind, request_key: key, status: "proposed", payload: JSON.stringify(payload), decided_at: null, n: (old?.n || 0) + 1 });
      const action = row(companyId, id);
      // An action that carries a value the company register holds back waits for the owner, whatever it earned.
      if (goesAlone({ spec: TEAM_ACTIONS[c.kind], standing: standing(companyId, c.kind), action: { grounded: !!action.grounded, createdAt: action.created_at } })
        && !companyRegister.hold(companyId, { payload, draft: built.text ?? null })) {
        const result = handler.perform(companyId, view(action), standing(companyId, c.kind).enabledBy);
        settle(companyId, action, { status: "done", decision: "auto", result });
        applied++;
      } else open[c.kind] = (open[c.kind] || 0) + 1;
    }
  }
  return { prepared, applied, withdrawn, refreshed };
}
/**
 * A need the owner's screen measured, kept as one waiting proposal per subject (a market proposal:
 * the timings, the discovery and the offer live in the renderer). Filed again, a waiting proposal is
 * refreshed in place with the figures as they are now; one the owner decided holds for its subject.
 * Whether it stands is checked here at once, on every reading of the brief, and again at approval.
 */
export function fileNeed(companyId, input = {}) {
  const handler = HANDLERS[input.domain];
  if (!handler?.need || !domains(companyId).includes(input.domain)) throw new Error("This team takes no such proposal.");
  const c = handler.need(companyId, input), now = Date.now(), acting = rules(companyId).filter((r) => r.domain === input.domain);
  const all = db().prepare("SELECT * FROM company_team_actions WHERE company_id=? AND domain=? ORDER BY rowid").all(companyId, input.domain).filter((r) => subjectOf(r.request_key) === c.key);
  const last = all.at(-1);
  if (last && ["done", "dismissed"].includes(last.status) && (!handler.holds || handler.holds(view(last), c))) return null;
  const draft = { kind: c.kind, recordId: c.recordId, payload: c.payload };
  if (!handler.stands(handler.context(companyId), draft, acting, now)) {
    if (last?.status === "proposed") settle(companyId, last, { status: "withdrawn", decision: "withdrawn", result: { reason: "gone" } });
    return null;
  }
  if (last?.status === "proposed") {
    db().prepare("UPDATE company_team_actions SET payload=?, updated_at=? WHERE id=?").run(JSON.stringify(c.payload), now, last.id);
    return view(row(companyId, last.id));
  }
  const id = randomUUID();
  db().prepare("INSERT INTO company_team_actions(id,company_id,domain,kind,request_key,record_id,rule_id,payload,draft,drafter,grounded,issues,status,created_at,updated_at) VALUES(?,?,?,?,?,?,NULL,?,NULL,NULL,1,'[]','proposed',?,?)")
    .run(id, companyId, input.domain, c.kind, all.length ? `${c.key}#${all.length}` : c.key, c.recordId, JSON.stringify(c.payload), now, now);
  audit.append(companyId, { kind: "team", action: "team.action", status: "proposed", note: c.kind, actionId: id, recordId: c.recordId });
  return view(row(companyId, id));
}
/** The screen says a filed need is gone (the production finished, or rendered its shots here): its proposal is withdrawn. */
export function withdrawNeed(companyId, { domain, key } = {}) {
  const handler = HANDLERS[domain];
  if (!handler?.need || typeof key !== "string") throw new Error("This team takes no such proposal.");
  const waiting_ = db().prepare("SELECT * FROM company_team_actions WHERE company_id=? AND domain=? AND status='proposed'").all(companyId, domain).filter((r) => subjectOf(r.request_key) === key);
  for (const r of waiting_) settle(companyId, r, { status: "withdrawn", decision: "withdrawn", result: { reason: "gone" } });
  return waiting_.length;
}
/**
 * The purchases of a measured need for the screens that show them, with the owner's limit: those that
 * wait for the owner's decision, and those approved and not yet funded. Reading prepares nothing.
 */
export function needsWaiting(companyId, domain = "market") {
  const handler = HANDLERS[domain];
  if (!handler?.need || !domains(companyId).includes(domain)) return { proposals: [], toFund: [], limit: null };
  const toFund = db().prepare("SELECT * FROM company_team_actions WHERE company_id=? AND domain=? AND status='done' AND json_extract(result,'$.funding') IS NOT NULL AND json_extract(result,'$.funded') IS NULL ORDER BY decided_at DESC LIMIT 20").all(companyId, domain).map(view);
  return { proposals: waiting(companyId).filter((a) => a.domain === domain), toFund, limit: handler.limit ? handler.limit(rules(companyId).filter((r) => r.domain === domain)) : null };
}
/**
 * The owner's wallet funded an approved purchase: the job it funded is kept with the decision, once,
 * so the purchase is not offered for funding again. Paying is never done here.
 */
export function recordFunding(companyId, input = {}) {
  const r = row(companyId, input.id), result = parse(r.result, null);
  if (r.status !== "done" || !HANDLERS[r.domain]?.need || !result?.funding) throw new Error("Only an approved purchase is funded.");
  if (result.funded) throw new Error("This purchase is already funded.");
  const jobId = String(input.jobId ?? ""), txHash = String(input.txHash ?? "");
  if (!/^[0-9]{1,78}$|^0x[0-9a-fA-F]{1,64}$/.test(jobId) || !/^0x[0-9a-fA-F]{64}$/.test(txHash)) throw new Error("This purchase needs the funded job and its transaction.");
  const funded = { jobId, txHash, at: Date.now() };
  db().prepare("UPDATE company_team_actions SET result=?, updated_at=? WHERE id=?").run(JSON.stringify({ ...result, funded }), funded.at, r.id);
  audit.append(companyId, { kind: "team", action: "team.action", status: "funded", note: r.kind, actionId: r.id, recordId: r.record_id, result: { funded } });
  return view(row(companyId, r.id));
}
/** The funded jobs of this team's approved purchases: the only jobs one of its roles may run on the market. */
export const fundedJobs = (companyId) => db().prepare("SELECT result FROM company_team_actions WHERE company_id=? AND domain='market' AND status='done'").all(companyId)
  .map((r) => parse(r.result, null)?.funded?.jobId).filter(Boolean).map(String);
export const waiting = (companyId) => db().prepare("SELECT * FROM company_team_actions WHERE company_id=? AND status='proposed' ORDER BY created_at").all(companyId).map(view);
/** What went without asking since a day: the rows shown, at most 200, and how many there are in all. */
export const carriedOut = (companyId, { since = 0 } = {}) => db().prepare("SELECT * FROM company_team_actions WHERE company_id=? AND status='done' AND json_extract(payload,'$.imported') IS NULL AND decided_at>=? ORDER BY decided_at DESC LIMIT 200").all(companyId, since).map(view);
/** What the owner refused since a moment, each with the reason they gave: the brief's history shows it. */
export const declined = (companyId, { since = 0 } = {}) => db().prepare("SELECT * FROM company_team_actions WHERE company_id=? AND decision='owner_dismissed' AND json_extract(payload,'$.imported') IS NULL AND decided_at>=? ORDER BY decided_at DESC LIMIT 200").all(companyId, since).map(view);
export const carriedOutCounts = (companyId, { since = 0 } = {}) => Object.fromEntries(db().prepare("SELECT kind, count(*) n FROM company_team_actions WHERE company_id=? AND status='done' AND json_extract(payload,'$.imported') IS NULL AND decided_at>=? GROUP BY kind").all(companyId, since).map((r) => [r.kind, r.n]));

/** Replaces the text of a draft: the owner's own words, or a rewording, checked again against the record. */
export function setDraft(companyId, input = {}) {
  const r = row(companyId, input.id);
  if (r.status !== "proposed" || r.draft == null) throw new Error("This proposal carries no text to change.");
  const text = String(input.text || "").trim().slice(0, 4000);
  if (!text) throw new Error("Write the message.");
  const check = checkGrounding(`${parse(r.payload, {}).subject || ""}\n${text}`, HANDLERS[r.domain].facts(companyId, view(r)));
  db().prepare("UPDATE company_team_actions SET draft=?, drafter=?, grounded=?, issues=?, updated_at=? WHERE id=?").run(text, input.drafter === "model" ? "model" : "owner", check.grounded ? 1 : 0, JSON.stringify(check.issues), Date.now(), r.id);
  return view(row(companyId, r.id));
}
/** Raised when a proposal was written from records that changed since: it is withdrawn and a new one prepared. */
export const CHANGED = "This proposal was written from records that have changed since: a new one is prepared from the case as it is.";
/** Raised when an approval does not carry the figures the proposal holds now: the owner approves what they saw, nothing else. */
export const UNSEEN = "Approve this purchase from its figures as they are now: the provider, the price, the shots and the time.";
/**
 * The owner's decision on one proposal: approve it as it stands, approve it changed, or dismiss it,
 * always under a name. Before anything is carried out, the proposal is held again to the case, the
 * instruction and today: if one of them changed, it is withdrawn and prepared again, nothing stale
 * is filed, and the owner is told why. Such a withdrawal never counts toward the earned rule.
 */
export function decide(companyId, input = {}) {
  const r = row(companyId, input.id);
  if (r.status !== "proposed") throw new Error("This proposal was already decided.");
  if (input.confirmed !== true) throw new Error("Confirm the decision.");
  const by = who(input.decidedBy);
  // A dismissal keeps the owner's reason with the decision and in the audit log: the team reads why. None without one.
  if (input.decision === "dismiss") {
    const reason = denialReason(input.reason);
    settle(companyId, r, { status: "dismissed", decision: "owner_dismissed", by, result: { reason } });
    return view(row(companyId, r.id));
  }
  if (input.decision !== "approve") throw new Error("Approve or dismiss the proposal.");
  const handler = HANDLERS[r.domain], now = Date.now();
  const acting = rules(companyId).filter((x) => x.domain === r.domain), ctx = handler.context(companyId), current = view(r);
  if (!handler.stands(ctx, current, acting, now) || handler.refreshed(ctx, current, acting, now) != null) {
    settle(companyId, r, { status: "withdrawn", decision: "withdrawn", result: { reason: "changed" } });
    propose(companyId, { now, locale: current.payload.locale || "fr" });
    throw new Error(CHANGED);
  }
  // A purchase is approved on the figures the owner saw, and has no follow-up date to set.
  if (handler.confirms && !handler.confirms(current, input.shown, acting)) throw new Error(UNSEEN);
  if (handler.need && input.nextAt != null) throw new Error("A purchase has no follow-up date.");
  // The brief sends the calendar date the owner chose, "YYYY-MM-DD" (review 32): it is kept as noon of that date in the
  // company's zone, whatever the device's. An instant, as earlier briefs sent, is read as before.
  const zone = companyZone(companyId);
  const nextAt = typeof input.nextAt === "string" ? noonOf(input.nextAt, zone) : input.nextAt;
  // What is approved is held to the company register as the owner leaves it, their own words included.
  companyRegister.check(companyId, { payload: parse(r.payload, {}), draft: r.draft != null && input.draft != null ? String(input.draft) : r.draft });
  return db().transaction(() => {
    let action = r, edited = r.drafter === "owner", typed = false;
    if (r.draft != null && input.draft != null && String(input.draft).trim() !== r.draft) {
      setDraft(companyId, { id: r.id, text: input.draft, drafter: "owner" });
      action = row(companyId, r.id); edited = typed = true;
    }
    // The rule the approval card applies too (shared/proposalDay.js), to the day that would be set, whether or not the
    // owner changed it (review 28): a day proposed last month may be past by now. A purchase sets no day.
    if (r.draft == null && !handler.need) {
      const problem = dayProblem(input.nextAt ?? parse(r.payload, {}).nextAt, now, zone);
      if (problem) throw new Error(problem === "far" ? "Choose a day within a year." : "Choose today or a later day.");
    }
    if (r.draft == null && nextAt != null && nextAt !== parse(r.payload, {}).nextAt) {
      db().prepare("UPDATE company_team_actions SET payload=? WHERE id=?").run(JSON.stringify({ ...parse(r.payload, {}), nextAt }), r.id);
      action = row(companyId, r.id); edited = true;
    }
    // The text is held again to the case as it is now: what it states must still be on record.
    if (action.draft != null) {
      const check = checkGrounding(`${parse(action.payload, {}).subject || ""}\n${action.draft}`, handler.facts(companyId, view(action)));
      if (!!check.grounded !== !!action.grounded) { db().prepare("UPDATE company_team_actions SET grounded=?, issues=? WHERE id=?").run(check.grounded ? 1 : 0, JSON.stringify(check.issues), r.id); action = row(companyId, r.id); }
    }
    // A text that states what the records do not carry is filed only after a person said they read
    // it, or typed it themselves just now.
    if (!action.grounded && input.read !== true && !typed) throw new Error("Read this message before approving it: it states something the records do not carry.");
    const result = handler.perform(companyId, view(action), by);
    settle(companyId, action, { status: "done", decision: edited ? "owner_edited" : !action.grounded ? "owner_read" : "owner_unchanged", by, result });
    return view(row(companyId, r.id));
  })();
}
/**
 * Takes back what an internal action changed, as long as nobody changed it since. Undoing also
 * stops that kind from going without asking, whoever approved the action: the trust it rested on was wrong.
 */
export function undo(companyId, input = {}) {
  const r = row(companyId, input.id);
  if (input.confirmed !== true) throw new Error("Confirm the undo.");
  if (r.status !== "done" || !TEAM_ACTIONS[r.kind]?.reversible) throw new Error("This action cannot be undone here: correct it where it lives.");
  return db().transaction(() => {
    HANDLERS[r.domain].undo(companyId, view(r));
    // Taking an action back says this kind was wrong once, whoever approved it: it waits for the owner again.
    if (standing(companyId, r.kind)) {
      db().prepare("DELETE FROM company_team_autonomy WHERE company_id=? AND kind=?").run(companyId, r.kind);
      audit.append(companyId, { kind: "team", action: "team.autonomy", status: "disabled", note: r.kind, reason: "undo" });
    }
    settle(companyId, r, { status: "undone", decision: "undone", by: input.decidedBy, result: parse(r.result, null) });
    return view(row(companyId, r.id));
  })();
}

// ── The earned rule ──────────────────────────────────────────────────────────
// A decision imported with a restored copy was taken in the original: it counts for nothing here.
const streak = (companyId, kind) => unchangedStreak(db().prepare("SELECT decision FROM company_team_actions WHERE company_id=? AND kind=? AND json_extract(payload,'$.imported') IS NULL AND decision IN ('owner_unchanged','owner_edited','owner_read','owner_dismissed','undone') ORDER BY decided_at DESC, rowid DESC LIMIT 200").all(companyId, kind));
/** How each kind of action stands for this team: its streak, whether it is offered, whether it goes alone. */
export function autonomy(companyId) {
  const mine = domains(companyId);
  return Object.entries(TEAM_ACTIONS).filter(([, spec]) => mine.includes(spec.domain)).map(([kind, spec]) => {
    const on = standing(companyId, kind), run = streak(companyId, kind);
    const n = Object.fromEntries(db().prepare("SELECT decision, count(*) n FROM company_team_actions WHERE company_id=? AND kind=? AND json_extract(payload,'$.imported') IS NULL AND decision IS NOT NULL GROUP BY decision").all(companyId, kind).map((x) => [x.decision, x.n]));
    return { kind, earnable: earnable(spec), effect: spec.effect, streak: run, needed: ACTION_STREAK, enabled: !!on, enabledAt: on?.enabledAt || null, enabledBy: on?.enabledBy || null, offered: offered({ streak: run, needed: ACTION_STREAK, enabled: !!on, spec }),
      record: { unchanged: n.owner_unchanged || 0, corrected: (n.owner_edited || 0) + (n.owner_read || 0), rejected: (n.owner_dismissed || 0) + (n.undone || 0), alone: n.auto || 0 } };
  });
}
export function setAutonomy(companyId, input = {}) {
  team(companyId);
  const spec = TEAM_ACTIONS[input.kind];
  if (!earnable(spec)) throw new Error("This kind of action always waits for your decision.");
  if (!input.enabled) {
    db().prepare("DELETE FROM company_team_autonomy WHERE company_id=? AND kind=?").run(companyId, input.kind);
    audit.append(companyId, { kind: "team", action: "team.autonomy", status: "disabled", note: input.kind });
    return autonomy(companyId);
  }
  if (input.confirmed !== true) throw new Error("Name who lets this kind of action go without asking and confirm it.");
  const by = who(input.approvedBy);
  if (streak(companyId, input.kind) < ACTION_STREAK) throw new Error("An action can go without asking after 10 approvals in a row without a change.");
  db().prepare("INSERT INTO company_team_autonomy(company_id,kind,enabled_at,enabled_by) VALUES(?,?,?,?) ON CONFLICT(company_id,kind) DO UPDATE SET enabled_at=excluded.enabled_at, enabled_by=excluded.enabled_by").run(companyId, input.kind, Date.now(), by);
  audit.append(companyId, { kind: "team", action: "team.autonomy", status: "enabled", note: input.kind, approvedBy: by });
  return autonomy(companyId);
}

// ── What the owner corrected ─────────────────────────────────────────────────
export const corrections = (companyId, domain = null) =>
  db().prepare("SELECT domain, field, heard, meant, uses, updated_at FROM company_team_corrections WHERE company_id=? AND (? IS NULL OR domain=?) ORDER BY updated_at DESC LIMIT 500").all(companyId, domain, domain)
    .map((r) => ({ domain: r.domain, field: r.field, heard: r.heard, meant: r.meant, uses: r.uses, updatedAt: r.updated_at }));
export function remember(companyId, domain, entries = []) {
  const now = Date.now();
  for (const e of entries)
    db().prepare("INSERT INTO company_team_corrections(company_id,domain,field,heard,meant,uses,created_at,updated_at) VALUES(?,?,?,?,?,0,?,?) ON CONFLICT(company_id,domain,field,heard) DO UPDATE SET meant=excluded.meant, updated_at=excluded.updated_at")
      .run(companyId, domain, e.field, String(e.heard).slice(0, 200), String(e.meant).slice(0, 200), now, now);
  return entries.length;
}
export function forget(companyId, { domain, field, heard, confirmed } = {}) {
  if (confirmed !== true) throw new Error("Confirm forgetting this correction.");
  db().prepare("DELETE FROM company_team_corrections WHERE company_id=? AND domain=? AND field=? AND heard=?").run(companyId, domain, field, heard);
  return corrections(companyId);
}
export const used = (companyId, domain, field, heard) => db().prepare("UPDATE company_team_corrections SET uses=uses+1 WHERE company_id=? AND domain=? AND field=? AND heard=?").run(companyId, domain, field, heard);
export const handlers = HANDLERS;
