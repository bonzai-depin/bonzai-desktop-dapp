/**
 * The renderer's way to the company register (src/main/db/repos/companyRegister.js): the facts every team of
 * this device reads, the block a team's prompt carries, the values no action may use, and the owner's answer
 * to a disputed fact. Reading changes nothing; only the owner's answer writes.
 */
import { carried, waitReason } from "../../shared/registerGuard.js";

const api = () => globalThis.window?.electronAPI?.db?.team || null;
const call = (method) => (companyId, input) => {
  const team = api();
  if (!team) throw new Error("Restart BonzAI to read the company register.");
  return team.brief(companyId, method, input);
};
export const readRegister = call("register");
export const answerRegister = (companyId, input) => call("registerAnswer")(companyId, JSON.parse(JSON.stringify(input || {})));

/**
 * The register as a team's prompt carries it, under its rule: what the records say, each value with its team,
 * record and date; a disputed fact said as such. Empty without the database or without any fact.
 */
export async function registerContext(companyId, text = "") {
  if (!api()) return "";
  let read;
  try { read = await call("registerPrompt")(companyId, { text: String(text || "").slice(0, 4000) }); } catch { return ""; }
  if (!read?.lines?.length) return "";
  const withheld = read.withheld ? `\n(${read.withheld} fact(s) held by teams whose records stay on this device are not included.)` : "";
  return `COMPANY REGISTER (built by code from your teams' records; each value cites its team, record and date). It is the only source for customers, sites, people, suppliers, terms and who decides: a recalled note never overrides it, and a newer record does not replace an older one by being newer. A DISPUTED fact must not be used in any action, draft or proposal: say that you wait for the owner's choice.\n${read.lines.join("\n")}${withheld}`;
}

/**
 * Why an action must wait for the owner: it carries a value of a disputed fact, or one the owner did not choose.
 * Null when it carries none.
 */
export async function registerWait(companyId, action) {
  if (!api()) return null;
  let guarded = [];
  // A register that cannot be read cannot say an action is clear: it waits, as an approval queue that cannot be read grants nothing.
  try { guarded = await call("registerGuarded")(companyId); } catch { return { reason: "Waiting: the company register could not be read. Try again when the local database is ready.", fact: null }; }
  const hit = carried(action, guarded || []);
  return hit ? { reason: waitReason(hit), fact: hit } : null;
}
