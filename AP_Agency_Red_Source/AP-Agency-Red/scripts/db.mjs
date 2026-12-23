// Shared SQLite setup for the local Node adapter and the test suites.
// The binding mimics the subset of the Cloudflare D1 interface used by worker/index.js:
// prepare(sql).bind(...args).first()/all()/run() plus env.DB.batch([...]).
import { DatabaseSync } from 'node:sqlite';
import { readdir, readFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

export function createBinding(db) {
  return {
    prepare(sql) {
      return {
        _sql: sql,
        _args: [],
        bind(...args) { this._args = args; return this; },
        async first() { return db.prepare(sql).get(...this._args) || null; },
        async all() { return { results: db.prepare(sql).all(...this._args) }; },
        async run() {
          const r = db.prepare(sql).run(...this._args);
          return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) }, results: [] };
        }
      };
    },
    // D1 runs a batch inside a single implicit transaction. Mirror that locally.
    async batch(statements) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const results = statements.map(s => {
          const r = db.prepare(s._sql).run(...s._args);
          return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) }, results: [] };
        });
        db.exec('COMMIT');
        return results;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    }
  };
}

// Applies drizzle/*.sql in filename order, each inside its own transaction, recording
// applied files in _local_migrations. `upTo` limits the highest filename applied (tests use it
// to build a legacy 0000-only database and then upgrade it).
export async function migrate(db, dir, { upTo = null } = {}) {
  db.exec('CREATE TABLE IF NOT EXISTS _local_migrations (filename TEXT PRIMARY KEY, applied TEXT NOT NULL);');
  const files = (await readdir(dir)).filter(x => x.endsWith('.sql') && (!upTo || x <= upTo)).sort();
  for (const name of files) {
    if (db.prepare('SELECT filename FROM _local_migrations WHERE filename=?').get(name)) continue;
    const sql = (await readFile(resolve(dir, name), 'utf8')).replaceAll('--> statement-breakpoint', '');
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(sql);
      db.prepare('INSERT INTO _local_migrations VALUES(?,?)').run(name, new Date().toISOString());
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
}

export async function openDatabase(path, migrationsDir, options = {}) {
  const memory = path === ':memory:';
  if (!memory) await mkdir(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys=ON;');
  if (!memory) db.exec('PRAGMA journal_mode=WAL;');
  await migrate(db, migrationsDir, options);
  return db;
}
