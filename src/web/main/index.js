/**
 * The desktop's main process, as far as a browser can run it: the database (SQLite in WebAssembly,
 * kept in this browser), its migrations, and the desktop's own handlers for team and workflow
 * records. The desktop's preload runs on top, so the bridge members reach the same code as on the
 * desktop. Loaded on first use: none of this is fetched before a database member is called.
 * A team leaves for the desktop as its own export file ("Export team"), which the desktop imports.
 */
import initSqlJs from 'sql.js/dist/sql-wasm.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import electron, { exposed, hasHandler } from './electron.js';
import { loadSqlite } from './sqlite.js';
import { applyMigrations } from './migrations.js';
import { createHash } from './crypto.js';
import { desktopOnly } from '../channels.js';
import preloadSource from 'virtual:bonzai-preload';

const files = Object.fromEntries(Object.entries(import.meta.glob('../../main/db/migrations/*.sql', { query: '?raw', import: 'default', eager: true })).map(([path, sql]) => [path.split('/').pop(), sql]));
const sha256 = text => createHash('sha256').update(text).digest('hex');

// The database file, as bytes, in this browser's IndexedDB.
const FILE = 'bonzai.db';
const idb = () => new Promise((resolve, reject) => { const open = indexedDB.open('bonzai-web-db', 1); open.onupgradeneeded = () => open.result.createObjectStore('file'); open.onsuccess = () => resolve(open.result); open.onerror = () => reject(open.error); });
const stored = async () => { const db = await idb(); return new Promise((resolve, reject) => { const get = db.transaction('file').objectStore('file').get(FILE); get.onsuccess = () => resolve(get.result || null); get.onerror = () => reject(get.error); }); };
const store = async bytes => { const db = await idb(); return new Promise((resolve, reject) => { const tx = db.transaction('file', 'readwrite'); tx.objectStore('file').put(bytes, FILE); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); }); };

let saving = null, dirty = false;
function save(db) {
  dirty = true;
  saving ||= setTimeout(async () => {
    saving = null;
    if (db.inTransaction) return save(db);
    dirty = false;
    try { await store(db.serialize()); } catch (error) { console.warn('[web] the database could not be saved in this browser', error); }
  }, 400);
}

export async function startMain() {
  globalThis.__bonzaiWebElectron = electron;
  let bytes = null;
  try { bytes = await stored(); } catch (error) { console.warn('[web] no saved database could be read; starting empty', error); }
  await loadSqlite({ init: initSqlJs, locateFile: () => wasmUrl, bytes, changed: save });
  const connection = await import('../../main/db/connection.js');
  const { db } = connection.open();
  applyMigrations(db, files, sha256);
  const { registerDbIpc } = await import('../../main/ipc/db.js');
  // Node's timers can be told not to keep the process alive; a tab has no such thing. Only while the
  // handlers register (their one reminder timer), a timer answers `unref()`.
  const interval = globalThis.setInterval;
  globalThis.setInterval = (...args) => Object.assign(new Number(interval(...args)), { unref() { return this; }, ref() { return this; } });
  try { register(); } finally { globalThis.setInterval = interval; }
  function register() { registerDbIpc({
    connectorRequest: async () => { throw desktopOnly('connectors'); },
    readConnectorCredential: () => null,
    readProduction: () => null,
  }); }
  // The page is closing: what the last half-second wrote is saved now.
  addEventListener('pagehide', () => { if (dirty && !db.inTransaction) store(db.serialize()).catch(() => {}); });
  // The desktop's preload, on this tab's handlers.
  await import(/* @vite-ignore */ URL.createObjectURL(new Blob([preloadSource], { type: 'text/javascript' })));
  const bridge = exposed.__bonzaiBridge;
  if (!bridge) throw new Error('The preload did not expose its bridge.');
  const at = path => path.split('.').reduce((node, key) => node?.[key], bridge);
  return {
    /** Calls a bridge member as the desktop's preload would. A channel no handler serves keeps its desktop-only reason. */
    async call(path, args, reason) {
      try { return await at(path)(...args); }
      catch (error) { if (error?.code === 'no_handler') throw desktopOnly(reason, path); throw error; }
    },
    /** Subscribes through the preload; returns its unsubscribe function. */
    listen: (path, callback) => at(path)(callback),
    hasHandler,
  };
}
