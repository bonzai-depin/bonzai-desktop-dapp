/**
 * The desktop's migrations, applied to the browser's database with the same record of what ran
 * (`_migrations`: file name and the checksum of the file as shipped).
 */
/** The vector table is a native extension's; everything else in a migration applies as written. */
export const browserSql = sql => sql.replace(/CREATE\s+VIRTUAL\s+TABLE[^;]*USING\s+vec0\s*\([^;]*\);/gi, '');

export function applyMigrations(db, files, sha256) {
  db.exec('CREATE TABLE IF NOT EXISTS _migrations (id TEXT PRIMARY KEY, hash TEXT NOT NULL, applied_at INTEGER NOT NULL);');
  const known = db.prepare('SELECT hash FROM _migrations WHERE id = ?'), record = db.prepare('INSERT INTO _migrations (id, hash, applied_at) VALUES (?, ?, ?)');
  const applied = [];
  for (const [name, sql] of Object.entries(files).sort(([a], [b]) => a.localeCompare(b))) {
    const hash = sha256(sql), existing = known.get(name);
    if (existing) { if (existing.hash !== hash) throw new Error(`Migration ${name} changed after it was applied.`); continue; }
    db.transaction(() => { db.exec(browserSql(sql)); record.run(name, hash, Date.now()); })();
    applied.push(name);
  }
  return applied;
}
