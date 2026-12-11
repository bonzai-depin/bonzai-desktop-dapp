import { i18n } from "../../i18n/index.js";
import { shortTime, slotWords } from "../../shared/proposalDay.js";

/**
 * A contract deadline's reading (shared/dutyHours.js) in the owner's words, the same on the intervention and in the
 * brief: the instant due on the team's clock, a state, and who was on duty. "Nobody on duty" is a state of its own:
 * a deadline done in time at an hour nobody is entered for is never worded "met".
 *
 * @param d `{ kind, dueAt, doneAt, outcome, known, team, onCall, nobody }`
 * @returns `{ due, state, detail, tone }` — `tone` is "success", "danger", "warning" or "info"
 */
export function deadlineWords(d, zone) {
  const t = (key, params) => i18n.t(`companyScreen.${key}`, params);
  const when = (ms) => slotWords(ms, i18n.state.locale, zone, { day: "numeric", month: "short", ...shortTime(i18n.state.locale) }) ?? "";
  const due = d.kind === "restoration" ? t("dutyRestoreDue", { when: when(d.dueAt) }) : t("dutyStartDue", { when: when(d.dueAt) });
  const outcome = { met: t("dutyMet"), missed: t("dutyMissed"), running: t("dutyRunning") }[d.outcome];
  const done = d.doneAt ? t("dutyDoneAt", { when: when(d.doneAt) }) : "";
  if (!d.known) return { due, state: outcome, detail: [done, t("dutyUnread")].filter(Boolean).join(" · "), tone: { met: "success", missed: "danger", running: "info" }[d.outcome] };
  if (d.nobody) {
    const detail = { met: t("dutyNobodyMet", { when: when(d.doneAt) }), missed: t("dutyNobodyMissed"), running: t("dutyNobodyRunning") }[d.outcome];
    return { due, state: d.outcome === "missed" ? outcome : t("dutyNobody"), detail, tone: d.outcome === "missed" ? "danger" : "warning" };
  }
  const who = [d.team ? t("dutyByTeam") : "", d.onCall?.length ? t("dutyByOnCall", { names: d.onCall.join(", ") }) : ""].filter(Boolean).join(" · ");
  return { due, state: outcome, detail: [who, done].filter(Boolean).join(" · "), tone: { met: "success", missed: "danger", running: "info" }[d.outcome] };
}
