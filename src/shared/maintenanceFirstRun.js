/**
 * The first steps of a maintenance team, from an empty team to a brief worth reading: bring the
 * register, say once what its columns mean, connect a mailbox, open a first client link.
 *
 * A step is done when the records say so, never because a box was ticked. Every step can be
 * skipped and none holds back the rest of the application: the guide only points.
 */
export const FIRST_RUN_STEPS = Object.freeze(["register", "layout", "mailbox", "clientLink"]);

const count = (v) => Math.max(0, Math.trunc(Number(v) || 0));

export function firstRun(facts = {}, { skipped = [], dismissed = false } = {}) {
  const f = { orders: count(facts.orders), sites: count(facts.sites), unmapped: count(facts.unmapped), mailboxes: count(facts.mailboxes), clients: count(facts.clients), clientLinks: count(facts.clientLinks) };
  const registered = f.orders + f.sites > 0;
  const status = {
    register: registered ? "done" : "todo",
    // Columns nobody recognised wait for the owner; with nothing imported there is nothing to map yet.
    layout: f.unmapped ? "todo" : registered ? "done" : "waiting",
    mailbox: f.mailboxes ? "done" : "todo",
    clientLink: f.clientLinks ? "done" : f.clients ? "todo" : "waiting",
  };
  const left = new Set((Array.isArray(skipped) ? skipped : []).filter((k) => FIRST_RUN_STEPS.includes(k)));
  const steps = FIRST_RUN_STEPS.map((key) => ({ key, status: status[key] !== "done" && left.has(key) ? "skipped" : status[key] }));
  // Mapping columns only exists once a file needs it: while it waits, it holds nothing open.
  const complete = steps.every((s) => s.status === "done" || s.status === "skipped" || (s.key === "layout" && s.status === "waiting"));
  return { steps, facts: f, complete, dismissed: !!dismissed, visible: !dismissed && !complete, next: steps.find((s) => s.status === "todo")?.key || null, done: steps.filter((s) => s.status === "done").length };
}
