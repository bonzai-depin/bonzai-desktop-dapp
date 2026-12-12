/**
 * The web's settings store: the synchronous get/set the desktop services expect, held in memory and
 * written through to the browser's database. Keys are flat: `a.b` is one key, not a path into `a`.
 *
 * The OpenRouter key is the exception. It stays in this tab's memory and is written to the
 * browser only when the user chose to stay signed in (`openrouter.remember`).
 */
export const SECRET_KEY = 'openrouter-secret';
export const REMEMBER_KEY = 'openrouter.remember';

export async function createWebStore(adapter = memoryAdapter()) {
  const values = new Map(await adapter.load());
  const kept = key => key !== SECRET_KEY || values.get(REMEMBER_KEY) === true;
  const copy = value => (value === undefined ? value : structuredClone(value));
  const failed = error => console.warn('[store] could not be saved in this browser', error);
  return {
    get: (key, fallback) => (values.has(key) ? copy(values.get(key)) : fallback),
    has: key => values.has(key),
    set(key, value) {
      values.set(key, copy(value));
      if (kept(key)) Promise.resolve(adapter.put(key, value)).catch(failed);
      // Turning "stay signed in" off removes the key the browser was holding.
      if (key === REMEMBER_KEY && value !== true) Promise.resolve(adapter.remove(SECRET_KEY)).catch(failed);
    },
    delete(key) {
      values.delete(key);
      Promise.resolve(adapter.remove(key)).catch(failed);
    },
  };
}

export function memoryAdapter(entries = []) {
  const saved = new Map(entries);
  return { saved, load: async () => [...saved], put: async (key, value) => { saved.set(key, structuredClone(value)); }, remove: async key => { saved.delete(key); } };
}

/** One object store of key → value in IndexedDB. */
export function indexedDbAdapter(name = 'bonzai-web', indexedDB = globalThis.indexedDB) {
  const opened = new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('kv');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const run = async (mode, work) => {
    const db = await opened;
    return new Promise((resolve, reject) => {
      const tx = db.transaction('kv', mode);
      const result = work(tx.objectStore('kv'));
      tx.oncomplete = () => resolve(result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  };
  return {
    async load() {
      const entries = [];
      await run('readonly', kv => { kv.openCursor().onsuccess = event => { const cursor = event.target.result; if (cursor) { entries.push([cursor.key, cursor.value]); cursor.continue(); } }; });
      return entries;
    },
    put: (key, value) => run('readwrite', kv => { kv.put(value, key); }),
    remove: key => run('readwrite', kv => { kv.delete(key); }),
  };
}
