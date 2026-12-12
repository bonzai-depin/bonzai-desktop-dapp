/**
 * The desktop's database driver (better-sqlite3), for a browser: the same synchronous calls, answered
 * by SQLite compiled to WebAssembly (sql.js). The desktop's repositories, migrations and Drizzle
 * queries run on it unchanged. The whole database is one file's worth of bytes (`serialize()`), kept
 * in this browser.
 *
 * sql.js must be loaded before the first `new Database()`: `await loadSqlite({ locateFile })`.
 */
let SQL = null;
let startBytes = null, onWrite = null;

export async function loadSqlite({ init, locateFile, bytes = null, changed = null } = {}) {
  SQL ||= await init({ ...(locateFile ? { locateFile } : {}) });
  startBytes = bytes; onWrite = changed;
  return SQL;
}

const PREFIXES = [':', '@', '$'];
const plain = value => value !== null && typeof value === 'object' && !ArrayBuffer.isView(value) && !Array.isArray(value);
function bound(args) {
  const list = args.length === 1 && Array.isArray(args[0]) ? args[0] : args;
  const named = list.length && plain(list.at(-1)) ? list.at(-1) : null;
  const cell = value => (value === undefined ? null : typeof value === 'boolean' ? Number(value) : typeof value === 'bigint' ? Number(value) : value);
  if (!named) return list.map(cell);
  if (list.length > 1) throw new TypeError('Named and positional parameters are not mixed on the web.');
  const out = {};
  for (const [key, value] of Object.entries(named)) for (const prefix of PREFIXES) out[prefix + key] = cell(value);
  return out;
}
const out = value => (value instanceof Uint8Array && typeof Buffer !== 'undefined' ? Buffer.from(value) : value);
const WRITES = /^\s*(insert|update|delete|replace|create|drop|alter|commit|end|vacuum|with\b[\s\S]*\b(insert|update|delete)\b)/i;

class Statement {
  constructor(database, sql) { this.database = database; this.source = sql; this.mode = 'object'; this.reader = !WRITES.test(sql) || /\breturning\b/i.test(sql); this.live = null; this.generation = -1; this.handle(); }
  /** The compiled statement; compiled again after an export, which frees every statement. */
  handle() {
    if (!this.live || this.generation !== this.database.generation) { this.live = this.database.sql.prepare(this.source); this.generation = this.database.generation; }
    return this.live;
  }
  raw(on = true) { this.mode = on ? 'raw' : 'object'; return this; }
  pluck(on = true) { this.mode = on ? 'pluck' : 'object'; return this; }
  columns() { return this.handle().getColumnNames().map(name => ({ name })); }
  row(stmt) {
    if (this.mode === 'raw') return stmt.get().map(out);
    if (this.mode === 'pluck') return out(stmt.get()[0]);
    const names = stmt.getColumnNames(), values = stmt.get(), row = {};
    for (let i = 0; i < names.length; i++) row[names[i]] = out(values[i]);
    return row;
  }
  *iterate(...args) {
    const stmt = this.handle();
    stmt.bind(bound(args));
    try { while (stmt.step()) yield this.row(stmt); } finally { stmt.reset(); }
  }
  all(...args) { const rows = [...this.iterate(...args)]; if (!this.reader) this.database.wrote(); return rows; }
  get(...args) { for (const row of this.iterate(...args)) { if (!this.reader) this.database.wrote(); return row; } if (!this.reader) this.database.wrote(); return undefined; }
  values(...args) { return this.raw().all(...args); }
  run(...args) {
    const stmt = this.handle();
    stmt.bind(bound(args));
    try { while (stmt.step()) { /* a write with RETURNING is run to its end */ } } finally { stmt.reset(); }
    const changes = this.database.sql.getRowsModified();
    const lastInsertRowid = this.database.sql.exec('SELECT last_insert_rowid()')[0].values[0][0];
    this.database.wrote();
    return { changes, lastInsertRowid };
  }
}

export default class Database {
  constructor(name = ':memory:') {
    if (!SQL) throw new Error('SQLite is not loaded: await loadSqlite() before opening the database.');
    this.name = name; this.sql = new SQL.Database(startBytes || undefined); startBytes = null;
    this.generation = 0; this.depth = 0; this.open = true; this.pragmas = []; this.functions = [];
  }
  get inTransaction() { return this.depth > 0; }
  prepare(sql) { return new Statement(this, sql); }
  exec(sql) { this.sql.exec(sql); this.wrote(); return this; }
  pragma(text, { simple = false } = {}) {
    // The journal and memory-map settings are about a file on disk: there is none here.
    if (/^\s*(journal_mode|synchronous|mmap_size|wal_|busy_timeout)/i.test(text)) return simple ? undefined : [];
    if (/=/.test(text)) this.pragmas.push(text);
    const result = this.sql.exec(`PRAGMA ${text}`)[0];
    if (!result) return simple ? undefined : [];
    return simple ? result.values[0]?.[0] : result.values.map(values => Object.fromEntries(result.columns.map((column, i) => [column, values[i]])));
  }
  function(name, options, fn) { const call = typeof options === 'function' ? options : fn; this.functions.push([name, call]); this.sql.create_function(name, call); return this; }
  loadExtension() { throw new Error('SQLite extensions are not available in a browser.'); }
  /** As better-sqlite3: the returned function runs `fn` in a transaction; inside another, in a savepoint. */
  transaction(fn) {
    const run = begin => (...args) => {
      const nested = this.depth > 0, point = `web_${this.depth}`;
      this.sql.exec(nested ? `SAVEPOINT ${point}` : begin);
      this.depth++;
      try {
        const result = fn(...args);
        this.depth--;
        this.sql.exec(nested ? `RELEASE ${point}` : 'COMMIT');
        this.wrote();
        return result;
      } catch (error) {
        this.depth--;
        try { this.sql.exec(nested ? `ROLLBACK TO ${point}; RELEASE ${point}` : 'ROLLBACK'); } catch { /* SQLite already rolled back */ }
        throw error;
      }
    };
    const wrapped = run('BEGIN');
    wrapped.default = wrapped; wrapped.deferred = run('BEGIN DEFERRED'); wrapped.immediate = run('BEGIN IMMEDIATE'); wrapped.exclusive = run('BEGIN EXCLUSIVE');
    return wrapped;
  }
  /** Told after every write that is not inside a transaction: the owner saves the bytes when it chooses. */
  wrote() { if (this.depth === 0) onWrite?.(this); }
  /** The database as one SQLite file. Exporting frees every statement and function: they are restored. */
  serialize() {
    if (this.depth > 0) throw new Error('The database cannot be saved inside a transaction.');
    const bytes = this.sql.export();
    this.generation++;
    for (const pragma of this.pragmas) this.sql.exec(`PRAGMA ${pragma}`);
    for (const [name, call] of this.functions) this.sql.create_function(name, call);
    return bytes;
  }
  close() { if (this.open) { this.sql.close(); this.open = false; } return this; }
}
