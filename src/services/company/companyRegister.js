/**
 * The renderer's way to the company register (src/main/db/repos/companyRegister.js): the facts every team of
 * this device reads, the block a team's prompt carries, the values no action may use, and the owner's answer
 * to a disputed fact. Reading changes nothing; only the owner's answer writes.
 */
import { carried, waitReason, UNREAD } from "../../shared/registerGuard.js";
import { FACT_WORDS } from "../../shared/contextSelection.js";

const api = () => globalThis.window?.electronAPI?.db?.team || null;
const call = (method) => (companyId, input) => {
  const team = api();
  if (!team) throw new Error("Restart BonzAI to read the company register.");
  return team.brief(companyId, method, input);
};
export const readRegister = call("register");
export const answerRegister = (companyId, input) => call("registerAnswer")(companyId, JSON.parse(JSON.stringify(input || {})));
/**
 * What saving a contract profile with this input would do to the registers, read by the main process as the save
 * resolves it: `{ from, to, joins, leaves, closes }`, or null when the SIRENs the team bills as stay the same. It
 * writes nothing: the billing form asks it before the owner's own save (review 37).
 */
export const registerChange = (companyId, input) => call("registerChange")(companyId, { input: JSON.parse(JSON.stringify(input || {})) });
/** The owner joins another team's register with this team's, or takes a team out again: each returns the register as read after it. */
export const joinRegister = (companyId, teamId) => call("registerJoin")(companyId, { teamId: String(teamId || "") });
export const separateRegister = (companyId, teamId) => call("registerSeparate")(companyId, { teamId: String(teamId || "") });

/** What the register's block says first, wherever it is sent. */
export const REGISTER_HEADER = "COMPANY REGISTER (built by code from your teams' records; each value cites its team, record and date). It is the only source for customers, sites, people, suppliers, terms and who decides: a recalled note never overrides it, and a newer record does not replace an older one by being newer. A DISPUTED fact must not be used in any action, draft or proposal: say that you wait for the owner's choice.";

/**
 * The register as a team's prompt carries it, under its rule: what the records say, each value with its team,
 * record and date; a disputed fact said as such. Empty without the database or without any fact.
 */
export async function registerContext(companyId, text = "") {
  if (!api()) return "";
  let read;
  try { read = await call("registerPrompt")(companyId, { text: String(text || "").slice(0, 4000) }); } catch { return ""; }
  if (!read?.lines?.length) return "";
  return `${REGISTER_HEADER}\n${read.lines.join("\n")}${withheldNote(read.withheld)}`;
}
const withheldNote = (n) => (n ? `\n(${n} fact(s) held by teams whose records stay on this device are not included.)` : "");

/**
 * The register as items a call chooses from (src/shared/contextSelection.js): each fact named by its subject,
 * a site or a contract also by its customer, a contact by the customer it speaks for, and who decides by the
 * words of a purchase. Null without the database. The block takes at most REGISTER_CHARS characters of a call,
 * counted inside the call's budget (review 14 R6).
 */
export async function registerBlock(companyId, text = "") {
  if (!api()) return null;
  let read;
  try { read = await call("registerPrompt")(companyId, { text: String(text || "").slice(0, 4000) }); } catch { return null; }
  if (!read?.items?.length) return null;
  return {
    kind: "register", header: REGISTER_HEADER, footer: withheldNote(read.withheld).trim() || undefined, cap: REGISTER_CHARS,
    items: read.items.map((f) => ({
      id: f.id, label: `${f.subject} · ${f.fact}`, text: f.text, fact: f.fact, status: f.status, subject: f.subject,
      // An answered fact holds the value the owner chose; the other value is its exception.
      detail: f.status === "answered" && f.chosen ? f.chosen : (f.values || []).join(" / "),
      at: f.at, open: { view: "register", query: f.subject }, exception: exceptionOf(f),
      subjects: f.fact === "contact_for" ? [f.subject, ...(f.values || [])] : [f.subject],
      triggers: DECIDES.has(f.fact) ? PURCHASE_WORDS : undefined,
      // Review 15: the fact's place among the entities the task may name. A contact belongs to whom it answers for;
      // an email, a phone or a contract number names the record that holds it.
      entity: f.kind, owners: f.fact === "contact_for" ? (f.values || []).map((name) => ({ name })) : undefined,
      refs: REFERENCES.has(f.fact) ? f.values || [] : undefined,
      // A disputed fact said without its values, for a call that names its entity but cannot send them (S7).
      brief: f.status === "disputed" ? disputedBrief(f.text) : undefined,
    })),
  };
}
const DECIDES = new Set(["approves", "deputy_for"]);
const REFERENCES = new Set(["email", "phone", "whatsapp", "emergency_phone", "market_number", "reference", "legal_commitment", "service_code"]);
const disputedBrief = (line) => {
  const at = String(line || "").indexOf(": DISPUTED");
  return at < 0 ? undefined : `${line.slice(0, at)}: DISPUTED, records disagree; use no value until the owner chooses.`;
};
/** The most of a call the register may take, its header and numbers included: as the main process caps its lines. */
export const REGISTER_CHARS = 6000;
/** What another record says against a fact: the records disagree, or one still holds a value the owner did not choose. */
const exceptionOf = (f) => (f.status === "disputed" ? { kind: "disputed", values: f.values || [] }
  : f.status === "answered" && f.others?.length ? { kind: "other_value", values: f.others } : undefined);
const PURCHASE_WORDS = FACT_WORDS.approves.split(" ");

/**
 * Why an action must wait for the owner: it carries a value of a disputed fact, or one the owner did not choose.
 * Null when it carries none.
 */
export async function registerWait(companyId, action) {
  if (!api()) return null;
  let guarded = [];
  // A register that cannot be read cannot say an action is clear: it waits, as an approval queue that cannot be read grants nothing.
  try { guarded = await call("registerGuarded")(companyId); } catch { return { reason: UNREAD, fact: null }; }
  const hit = carried(action, guarded || []);
  return hit ? { reason: waitReason(hit), fact: hit } : null;
}
