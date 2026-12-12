// The browser's database driver against what the desktop asks of better-sqlite3: the real migrations,
// statements, transactions, and the bytes that leave for the desktop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import Database, { loadSqlite } from '../src/web/main/sqlite.js';
import { applyMigrations } from '../src/web/main/migrations.js';
import { createHash } from 'node:crypto';

const require = createRequire(import.meta.url);
const init = require('sql.js');
const migrations = new URL('../src/main/db/migrations/', import.meta.url);

test('every desktop migration applies, and the schema is the desktop\'s', async () => {
  await loadSqlite({ init });
  const db = new Database();
  db.pragma('journal_mode = WAL'); db.pragma('foreign_keys = ON');
  const files = readdirSync(migrations).filter(file => file.endsWith('.sql')).sort();
  const sources = Object.fromEntries(files.map(file => [file, readFileSync(new URL(file, migrations), 'utf8')]));
  const sha256 = text => createHash('sha256').update(text).digest('hex');
  assert.equal(applyMigrations(db, sources, sha256).length, files.length);
  assert.deepEqual(applyMigrations(db, sources, sha256), [], 'a second start applies nothing');
  // The desktop finds its own record of every migration, with the checksum of the file as shipped.
  assert.equal(db.prepare('SELECT hash FROM _migrations WHERE id = ?').pluck().get(files[0]), sha256(sources[files[0]]));
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").pluck().all();
  for (const name of ['companies', 'issues', 'goals', 'generations', 'embedding_meta']) assert.ok(tables.includes(name), `${name} exists`);
  assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
});

test('statements answer as better-sqlite3 does: positional and named values, rows, changes, raw rows', async () => {
  await loadSqlite({ init });
  const db = new Database();
  db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT, done INTEGER, data BLOB)');
  const insert = db.prepare('INSERT INTO t (name, done, data) VALUES (?, ?, ?)');
  assert.deepEqual(insert.run('a', true, new Uint8Array([1, 2])), { changes: 1, lastInsertRowid: 1 });
  assert.deepEqual(db.prepare('INSERT INTO t (name, done) VALUES (@name, :done)').run({ name: 'b', done: 0 }), { changes: 1, lastInsertRowid: 2 });
  assert.deepEqual(db.prepare('SELECT id, name, done FROM t WHERE id = ?').get(1), { id: 1, name: 'a', done: 1 });
  assert.equal(db.prepare('SELECT id FROM t WHERE id = ?').get(9), undefined);
  assert.deepEqual(db.prepare('SELECT name FROM t ORDER BY id').pluck().all(), ['a', 'b']);
  assert.deepEqual(db.prepare('SELECT id, name FROM t ORDER BY id').raw().all(), [[1, 'a'], [2, 'b']]);
  assert.deepEqual([...db.prepare('SELECT data FROM t WHERE id = 1').get().data], [1, 2]);
  assert.deepEqual(db.prepare('UPDATE t SET done = 1 WHERE done = 0 RETURNING id').all(), [{ id: 2 }]);
  assert.equal(db.prepare('DELETE FROM t WHERE id > ?').run(0).changes, 2);
});

test('a transaction commits whole or not at all, a nested one rolls back alone, and saving keeps statements working', async () => {
  const saved = [];
  await loadSqlite({ init, changed: db => saved.push(db.inTransaction) });
  const db = new Database();
  db.exec('CREATE TABLE t (n INTEGER)');
  const insert = db.prepare('INSERT INTO t VALUES (?)'), count = db.prepare('SELECT count(*) FROM t').pluck();
  assert.throws(() => db.transaction(() => { insert.run(1); throw new Error('stop'); })(), /stop/);
  assert.equal(count.get(), 0);
  db.transaction(() => { insert.run(1); try { db.transaction(() => { insert.run(2); throw new Error('inner'); })(); } catch { /* the outer goes on */ } insert.run(3); })();
  assert.deepEqual(db.prepare('SELECT n FROM t ORDER BY n').pluck().all(), [1, 3]);
  assert.ok(saved.length > 0 && saved.every(inside => inside === false), 'the owner is never told to save inside a transaction');
  db.pragma('foreign_keys = ON');
  db.function('twice', value => value * 2);
  const bytes = db.serialize();
  assert.equal(new TextDecoder().decode(bytes.slice(0, 15)), 'SQLite format 3');
  insert.run(4);
  assert.equal(count.get(), 3, 'statements made before the save still run');
  assert.equal(db.prepare('SELECT twice(4)').pluck().get(), 8);
  assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
  // The bytes open as the same database.
  await loadSqlite({ init, bytes });
  assert.deepEqual(new Database().prepare('SELECT n FROM t ORDER BY n').pluck().all(), [1, 3]);
});
