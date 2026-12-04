import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from '../../../src/main/db/schema/index.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as sqliteVec from 'sqlite-vec';

// A database as an installed app left it before the CMMS revamp: every migration up to 0031
// applied and recorded exactly as the app's own runner records them, and nothing after.
export const BEFORE = '0032';
const db = new Database(':memory:');
db.pragma('foreign_keys = ON');
sqliteVec.load(db);
db.exec('CREATE TABLE IF NOT EXISTS _migrations (id TEXT PRIMARY KEY, hash TEXT NOT NULL, applied_at INTEGER NOT NULL)');
const dir = path.resolve('src/main/db/migrations');
for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.sql') && n < BEFORE).sort()) {
  const sql = fs.readFileSync(path.join(dir, name), 'utf8');
  db.exec(sql);
  db.prepare('INSERT INTO _migrations (id, hash, applied_at) VALUES (?, ?, ?)').run(name, crypto.createHash('sha256').update(sql).digest('hex'), 1);
}
const orm = drizzle(db, { schema });
export function get() { return { db, orm }; }
