/**
 * Where a task filed from an imported document comes from, and what it is about.
 *
 * A task's description is written for the agent that will do it. The person who owns the team
 * reads something else: which invoice or job, whose, and the line of which file said so. That is
 * kept here as data, so it can be shown in the owner's language, so a second import of the same
 * file recognises the subject instead of filing it again, and so the line's values stay with the
 * task when the file itself is deleted.
 */

export const ORIGIN_KINDS = Object.freeze(["invoice", "billing", "request", "followup"]);
export const FOLLOWUP_TYPES = Object.freeze(["work_order", "invoice", "grant", "sales"]);
const LIMITS = { cells: 60, label: 120, value: 1000, text: 4000 };
const clip = (v, max) => String(v ?? "").replace(/[ \t]+/g, " ").trim().slice(0, max);

/** The origin as stored: known fields only, bounded. Null when it says nothing. */
export function taskOrigin(input) {
  if (!input || typeof input !== "object" || !ORIGIN_KINDS.includes(input.kind)) return null;
  const cells = (Array.isArray(input.cells) ? input.cells : [])
    .map((c) => ({ label: clip(c?.label, LIMITS.label), value: clip(c?.value, LIMITS.value) }))
    .filter((c) => c.value)
    .slice(0, LIMITS.cells);
  const out = {
    kind: input.kind,
    invoice: clip(input.invoice, 80),
    reference: clip(input.reference, 140),
    client: clip(input.client, 200),
    recordType: FOLLOWUP_TYPES.includes(input.recordType) ? input.recordType : "",
    recordId: clip(input.recordId, 100),
    text: String(input.text ?? "").trim().slice(0, LIMITS.text),
    file: clip(input.file, 300),
    sheet: clip(input.sheet, 200),
    row: Number.isInteger(input.row) && input.row > 0 ? input.row : null,
    cells,
    sourceId: clip(input.sourceId, 100),
    actionId: clip(input.actionId, 100),
    fileDeleted: input.fileDeleted === true,
  };
  return out;
}

const key = (v) => String(v ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
/**
 * What two tasks must share to be the same piece of work: the invoice to reconcile, the job whose
 * billing is to prepare. Empty for a free request, which has no such identity.
 */
export function originSubject(origin) {
  if (origin?.kind === "invoice" && key(origin.invoice)) return `invoice:${key(origin.invoice)}`;
  if (origin?.kind === "billing" && key(origin.reference)) return `billing:${key(origin.reference)}`;
  return "";
}

/** Said once to the agent when the owner deletes the file a kept task came from. */
export const FILE_DELETED_NOTE = "The imported file this task came from has been deleted by the owner. Do not try to read it: the values written in this task are the evidence.";

/** The line's values, as the agent reads them in the task itself. */
export function evidenceLines(origin) {
  if (!origin?.cells?.length) return "";
  const where = [origin.file && `file “${origin.file}”`, origin.sheet && `sheet “${origin.sheet}”`, origin.row && `line ${origin.row}`].filter(Boolean).join(", ");
  return `Values copied from the imported line${where ? ` (${where})` : ""}:\n${origin.cells.map((c) => `${c.label}: ${c.value}`).join("\n")}`;
}

/**
 * What a task filed before origins were stored says to a person: its requested outcome, without
 * the sentences addressed to the agent. Null when the description is not one of those.
 */
export function legacyOutcome(description) {
  const text = String(description ?? "").replace(FILE_DELETED_NOTE, "").trim();
  if (/^Source intake:[^\s.]+\. Read intake\.readSource/.test(text)) {
    const m = text.match(/\n\nRequested outcome: ([\s\S]*?)(?:\nRequested deadline: .*)?$/);
    return m ? m[1].trim() : "";
  }
  if (/Read intake\.readSource\(\{id:"/.test(text)) return "";
  return null;
}
