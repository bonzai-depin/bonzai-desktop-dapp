import { PDFDocument } from "pdf-lib";
import { CERFA_15497 } from "../../shared/cerfa15497.js";

/**
 * Fills the blank Cerfa 15497*04 the owner provides with what the records hold. The file must be
 * that form: every field the application knows must be in it, or nothing is written. The result
 * stays an editable form, for the people who complete it and sign it.
 * @param blank bytes of the blank form
 * @param fields `{ fieldName: text | true }`
 * @returns bytes of the filled form
 */
export async function fillCerfa15497(blank, fields) {
  if (!blank?.byteLength || blank.byteLength > 5 * 1024 * 1024) throw new Error("Import the blank Cerfa 15497*04 form (a PDF under 5 MB).");
  let pdf;
  try { pdf = await PDFDocument.load(blank, { updateMetadata: false }); } catch { throw new Error("This file is not a readable PDF form."); }
  const form = pdf.getForm(), present = new Set(form.getFields().map((f) => f.getName()));
  // A newer or older version of the form has other fields: it is refused, never filled by guesswork.
  if (CERFA_15497.fields.some((name) => !present.has(name))) throw new Error("This file is not the Cerfa 15497*04 form. Import the blank form from service-public.gouv.fr.");
  for (const [name, value] of Object.entries(fields || {})) {
    if (!CERFA_15497.fields.includes(name)) continue;
    if (value === true) form.getCheckBox(name).check();
    else if (typeof value === "string" && value) form.getTextField(name).setText(value);
  }
  return pdf.save();
}
