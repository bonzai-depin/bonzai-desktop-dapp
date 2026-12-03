const plain = (value) => JSON.parse(JSON.stringify(value));
const api = () => {
  const value = window.electronAPI?.db?.companyAccounting;
  if (!value) throw new Error("Restart BonzAI to use the accounting export.");
  return value;
};
export const state = (companyId) => api().state(companyId);
export const saveSettings = (companyId, input) => api().saveSettings(companyId, plain(input));
export const exportEntries = (companyId, input) => api().exportEntries(companyId, plain(input));

/** Saves the bytes as they are: the file is single-byte Latin text, not UTF-8. */
export function downloadEntries(file) {
  if (!file?.bytes) return;
  const url = URL.createObjectURL(new Blob([new Uint8Array(file.bytes)], { type: "text/plain" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = file.filename || "ecritures-ventes.txt";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
