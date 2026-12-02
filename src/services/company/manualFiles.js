import { MANUAL_LIMITS } from "../../shared/manualSearch.js";

/**
 * Reads a technical document page by page, on this device. A PDF gives the text layer of each
 * page; a page with none (a scan) is returned empty and reported as not searchable. A text file
 * is one page, or several when it carries form feeds.
 * @returns `{ pageCount, pages: [{ page, text }] }`
 */
export async function readManualFile(file, { onPage } = {}) {
  if (file.size > 60 * 1024 * 1024) throw new Error("Import documents up to 60 MB. Split larger ones.");
  if (/\.(txt|md)$/i.test(file.name) || file.type.startsWith("text/")) {
    const parts = (await file.text()).split("\f");
    return { pageCount: parts.length, pages: parts.map((text, i) => ({ page: i + 1, text })) };
  }
  if (!(file.type === "application/pdf" || /\.pdf$/i.test(file.name))) throw new Error("Import a PDF or a text file.");
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const worker = await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  try {
    if (pdf.numPages > MANUAL_LIMITS.pages) throw new Error("A document holds 1 to 800 pages. Split a longer one.");
    const pages = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n), content = await page.getTextContent();
      pages.push({ page: n, text: content.items.map((item) => item.str + (item.hasEOL ? "\n" : " ")).join("") });
      page.cleanup();
      if (onPage) onPage(n, pdf.numPages);
    }
    return { pageCount: pdf.numPages, pages };
  } finally { await pdf.destroy(); }
}

/** Saves the file locally and returns what `saveManual` needs to find it again. */
export async function storeManualFile(companyId, file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let raw = "";
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const ext = file.name.split(".").pop().toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) || "bin";
  const blob = await window.electronAPI.db.blobs.write(btoa(raw), ext, { kind: "gmao_manual", companyId, originalName: file.name });
  return { blobId: blob.id, ext, originalName: file.name };
}
