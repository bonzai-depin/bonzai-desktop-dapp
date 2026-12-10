/**
 * Everything a model call carried besides the context code chose (review 15, S10), each part named by where it comes
 * from and sized, so the owner's list says every part of the request and counts all of it: the task's own words, the
 * team's settings the owner wrote, the results of the earlier task it follows, this task's earlier steps, the owner's
 * answers and other teams' replies, and the app's own wording. The app's wording is counted, never kept: it is the
 * app's, not the owner's. Pure: the dispatcher passes the prompt as it was sent.
 */

const cut = (value, n) => (value == null || value === "" ? undefined : String(value).slice(0, n));
const said = (value) => String(value ?? "").trim();

/**
 * @param {object} call
 * @param {string} call.prompt the whole text the call sent
 * @param {number} call.contextChars the characters of the context code chose (sentList's items)
 * @param {{id?: string, title?: string, description?: string}} [call.task] the task the call works on
 * @param {object} [call.charter] the team: its mission, the owner's instructions, its people
 * @param {string} [call.agentInstructions] the working instructions of the owner's own agent filling the role
 * @param {{id?: string, title?: string}} [call.prerequisite] the earlier task whose results the call carries
 * @param {Array} [call.prerequisiteResults] those results, as the prompt carries them
 * @param {{receipts?: Array, events?: Array}} [call.observations] what an agent turn recorded (agentObservations)
 * @returns {Array<{kind: string, chars: number, label?: string, open?: object, items?: Array}>}
 */
export function callParts({ prompt = "", contextChars = 0, task = null, charter = {}, agentInstructions = "", prerequisite = null, prerequisiteResults = [], observations = null } = {}) {
  const text = String(prompt || "");
  const parts = [];
  // A part is counted only when the call carried it, by its own length, once.
  const carried = (value) => { const v = said(value); return v && text.includes(v) ? v.length : 0; };

  const taskChars = carried(task?.title) + (said(task?.description) !== said(task?.title) ? carried(task?.description) : 0);
  if (taskChars) parts.push({ kind: "task", label: cut(said(task.title), 160) || "", chars: taskChars, ...(task.id ? { open: { task: task.id } } : {}) });

  // The team's settings the owner wrote, each where it is changed: Team settings.
  const settings = [
    ["mission", carried(charter?.mission)],
    ["instructions", carried(charter?.experience?.instructions)],
    ["agent", carried(agentInstructions)],
    ["roster", (charter?.roles ? Object.values(charter.roles) : []).flatMap((role) => role?.humanResources || []).reduce((sum, human) => sum + carried(human?.name), 0)],
  ].filter(([, chars]) => chars > 0);
  if (settings.length) parts.push({ kind: "settings", label: cut(said(charter?.name), 160) || "", chars: settings.reduce((sum, [, chars]) => sum + chars, 0),
    open: { view: "charter" }, items: settings.map(([what, chars]) => ({ what, chars })) });

  const results = Array.isArray(prerequisiteResults) && prerequisiteResults.length ? JSON.stringify(prerequisiteResults) : "";
  if (results && text.includes(results)) parts.push({ kind: "earlier", label: cut(said(prerequisite?.title), 160) || "", chars: results.length,
    ...(prerequisite?.id ? { open: { task: prerequisite.id } } : {}) });

  if (observations) {
    const receipts = Array.isArray(observations.receipts) ? observations.receipts : [];
    if (receipts.length) parts.push({ kind: "steps", chars: JSON.stringify(receipts).length, ...(task?.id ? { open: { task: task.id } } : {}),
      items: receipts.slice(-20).map((r) => ({ action: cut(r.action, 80) || "", status: cut(r.status, 40) || "" })) });
    // What the owner and the other teams said; the app's own notices (a correction, a restore) are the app's wording.
    const replies = (Array.isArray(observations.events) ? observations.events : []).filter((e) => ["owner_answer", "team_reply", "owner_rejection"].includes(e?.type));
    if (replies.length) parts.push({ kind: "replies", chars: JSON.stringify(replies).length, ...(task?.id ? { open: { task: task.id } } : {}),
      items: replies.map((e) => e.type === "owner_answer" ? { who: "owner", question: cut(e.question, 240), text: cut(e.text, 240) }
        : e.type === "team_reply" ? { who: "team", team: cut(e.teamName, 120), text: cut(e.text, 240) }
        : { who: "rejection", text: cut([e.reason, e.guidance].filter(Boolean).join(" "), 240) }) });
  }

  // The rest is the app's: how it asks the model to work, its tools, its protocol. Counted, so the figures add up.
  const named = parts.reduce((sum, part) => sum + part.chars, 0) + Math.max(0, Number(contextChars) || 0);
  parts.push({ kind: "app", chars: Math.max(0, text.length - named) });
  return parts;
}
