import * as blobs from "../db/repos/blobs.js";
import * as intake from "../db/repos/companyIntake.js";
import { workbookChunks } from "../../shared/workbookChunks.js";

const WORKBOOKS = ["xlsx", "xlsm", "xls", "csv", "tsv"];

/**
 * Reads a saved workbook as soon as it is imported. Recognised tabs are mapped by fixed rules, so
 * nothing here needs a model, a running team or a network. A file this cannot read is left queued
 * for the team exactly as before.
 */
export async function readWorkbookNow(companyId, source) {
  if (!source || source.duplicate || !source.blobId || !WORKBOOKS.includes(String(source.ext || "").toLowerCase())) return source;
  try {
    const current = intake.readSource(companyId, { id: source.id });
    if (current.cursor !== 0 || current.actions.length) return source;
    const chunks = workbookChunks(await import("xlsx"), blobs.readBytes(source.blobId, source.ext));
    return intake.saveWorkbook(companyId, { id: source.id, chunks });
  } catch {
    return source;
  }
}
