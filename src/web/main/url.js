// node:url in a browser: the standard classes, and file paths as plain strings.
export const URL = globalThis.URL, URLSearchParams = globalThis.URLSearchParams;
export const fileURLToPath = url => decodeURIComponent(new globalThis.URL(String(url), 'file:///').pathname);
export const pathToFileURL = path => new globalThis.URL(`file://${path}`);
export default { URL, URLSearchParams, fileURLToPath, pathToFileURL };
