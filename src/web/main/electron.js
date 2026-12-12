/**
 * `electron`, for the desktop's main-process code and its preload when they run in a browser tab.
 * One window (this tab), handlers kept in memory, and an event from "main" delivered to the same
 * page. The state is on globalThis so the preload, bundled apart, meets the same handlers.
 */
import { desktopOnly } from '../channels.js';

const state = (globalThis.__bonzaiWebMainState ||= { handlers: new Map(), listeners: new Map(), exposed: {} });
const copy = value => { if (value === undefined || value === null || typeof value !== 'object') return value; try { return structuredClone(value); } catch { return JSON.parse(JSON.stringify(value)); } };

function send(channel, ...args) { for (const listener of [...(state.listeners.get(channel) || [])]) listener({ sender: null }, ...args.map(copy)); }
const webContents = { id: 1, send, isDestroyed: () => false, getURL: () => globalThis.location?.href || '' };
const tab = { id: 1, webContents, isDestroyed: () => false, isFocused: () => true, isMinimized: () => false, isVisible: () => true, show() {}, focus() {} };

export const ipcMain = {
  handle(channel, handler) { state.handlers.set(channel, handler); },
  removeHandler(channel) { state.handlers.delete(channel); },
  on() {}, once() {}, removeListener() {}, emit() { return false; },
};
export const BrowserWindow = { getAllWindows: () => [tab], getFocusedWindow: () => tab, fromWebContents: () => tab };
export const app = {
  getPath: name => `/bonzai/${name}`, getAppPath: () => '/bonzai/app', getVersion: () => globalThis.__BONZAI_VERSION__ || '', getName: () => 'BonzAI',
  getLocale: () => globalThis.navigator?.language || 'en', isPackaged: true, isReady: () => true, whenReady: async () => {}, on() {}, once() {}, quit() {},
};
// A file picked or saved by the main process is a path on the visitor's computer, which a tab cannot give: the
// action is refused as the desktop's, rather than looking as if the visitor had cancelled.
export const dialog = {
  showOpenDialog: async () => { throw desktopOnly('files'); }, showSaveDialog: async () => { throw desktopOnly('files'); },
  showMessageBox: async () => ({ response: 0, checkboxChecked: false }), showErrorBox() {},
};
export const shell = { openExternal: async url => { globalThis.open(String(url), '_blank', 'noopener,noreferrer'); }, openPath: async () => 'Files are opened by BonzAI Desktop.', showItemInFolder() {} };
export const safeStorage = { isEncryptionAvailable: () => false, encryptString() { throw new Error('The keychain is the desktop\'s.'); }, decryptString() { throw new Error('The keychain is the desktop\'s.'); } };
export const Notification = class { static isSupported() { return false; } show() {} on() {} };
export const nativeImage = { createFromPath: () => ({ isEmpty: () => true }), createFromBuffer: () => ({ isEmpty: () => true }) };
export const net = { fetch: (...args) => globalThis.fetch(...args) };
export const webFrame = { executeJavaScript: async () => undefined, setZoomFactor() {}, getZoomFactor: () => 1 };

export const contextBridge = { exposeInMainWorld(name, value) { state.exposed[name] = value; } };
export const ipcRenderer = {
  /** A channel no handler answers is one only the desktop's main process serves. */
  async invoke(channel, ...args) {
    const handler = state.handlers.get(channel);
    if (!handler) (state.refused ||= new Set()).add(channel);
    if (!handler) throw Object.assign(new Error(`${channel} is served by BonzAI Desktop.`), { code: 'no_handler', channel });
    return copy(await handler({ sender: webContents, senderFrame: { url: globalThis.location?.href || '' } }, ...args.map(copy)));
  },
  on(channel, listener) { if (!state.listeners.has(channel)) state.listeners.set(channel, new Set()); state.listeners.get(channel).add(listener); return ipcRenderer; },
  once(channel, listener) { const once = (...args) => { ipcRenderer.removeListener(channel, once); listener(...args); }; return ipcRenderer.on(channel, once); },
  removeListener(channel, listener) { state.listeners.get(channel)?.delete(listener); return ipcRenderer; },
  removeAllListeners(channel) { state.listeners.delete(channel); return ipcRenderer; },
  send() {}, sendSync() { return undefined; },
};
export const hasHandler = channel => state.handlers.has(channel);
export const exposed = state.exposed;

const electron = { ipcMain, BrowserWindow, app, dialog, shell, safeStorage, Notification, nativeImage, net, webFrame, contextBridge, ipcRenderer };
export default electron;
