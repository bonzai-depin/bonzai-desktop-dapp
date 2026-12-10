/**
 * The renderer's way to the shared brief of a team: its counted lines, what the owner typed read
 * into a rule, an answer, a proposal or a task, standing instructions, prepared actions and the
 * earned rule. Every call is the owner's; none is an agent action.
 */
const api = () => {
  const value = globalThis.window?.electronAPI?.db?.team;
  if (!value) throw new Error("Restart BonzAI to enable the brief.");
  return value;
};
const call = (method) => (companyId, input) => api().brief(companyId, method, input);
export const brief = call("brief");
export const briefSeen = call("seen");
export const understand = call("understand");
export const fileProposal = call("file");
export const rules = call("rules");
export const saveRule = call("saveRule");
export const removeRule = call("removeRule");
export const decide = call("decide");
export const setDraft = call("setDraft");
export const undo = call("undo");
export const autonomy = call("autonomy");
export const setAutonomy = call("setAutonomy");
export const corrections = call("corrections");
export const forget = call("forget");
/** Files a need this screen measured as a proposal (a market purchase), or withdraws it when it is gone. */
export const fileNeed = call("fileNeed");
export const withdrawNeed = call("withdrawNeed");
/** The waiting purchases of a team with the owner's limit. */
export const marketProposals = call("market");
/** The owner's wallet funded an approved purchase: the job is kept with the decision. */
export const recordFunding = call("funded");
/** Subscribes to anything that can change the brief; returns the function that stops it. */
export function onBriefChanged(companyId, cb) {
  const db = globalThis.window?.electronAPI?.db;
  const offs = [db?.team, db?.companyIntake, db?.companySales, db?.issues, db?.approvals, db?.goals].map((x) => x?.onChanged?.((e) => (!e?.companyId || e.companyId === companyId) && cb()));
  return () => offs.forEach((off) => typeof off === "function" && off());
}
