// PostgreSQL / Supabase adapter for the local Node server.
//
// worker/index.js is written against the Cloudflare D1 interface:
//   env.DB.prepare(sql).bind(...args).first() / .all() / .run()
//   env.DB.batch([prepared, ...])
// This module implements the same interface on top of PostgreSQL, so the API
// (and its transactional batches) runs unchanged against Supabase.
//
// Only the small SQLite dialect subset actually used by worker/index.js is
// translated. Anything else is passed through untouched, so an unsupported
// statement fails loudly instead of being silently rewritten.
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const WORD = /[A-Za-z0-9_$]/;

// SQLite -> PostgreSQL rewrites:
//   ?                    -> $1, $2, ...
//   rowid                -> seq   (every ordered table has BIGSERIAL seq)
//   instr(haystack, x)   -> strpos(haystack, x)
//   INSERT OR IGNORE     -> INSERT ... ON CONFLICT DO NOTHING
// Single-quoted strings, double-quoted identifiers and comments are copied
// verbatim, so a literal "?" or the word rowid inside text is never changed.
export function translateSql(sql) {
  let out = '';
  let i = 0;
  let n = 1;
  let quote = null;

  while (i < sql.length) {
    const ch = sql[i];

    if (quote) {
      out += ch;
      if (ch === quote) {
        if (sql[i + 1] === quote) { out += sql[i + 1]; i += 2; continue; } // '' or "" escape
        quote = null;
      }
      i += 1;
      continue;
    }

    if (ch === "'" || ch === '"') { quote = ch; out += ch; i += 1; continue; }

    if (ch === '-' && sql[i + 1] === '-') {
      const end = sql.indexOf('\n', i);
      const stop = end === -1 ? sql.length : end;
      out += sql.slice(i, stop); i = stop; continue;
    }

    if (ch === '/' && sql[i + 1] === '*') {
      const end = sql.indexOf('*/', i + 2);
      const stop = end === -1 ? sql.length : end + 2;
      out += sql.slice(i, stop); i = stop; continue;
    }

    if (ch === '?') { out += '$' + n; n += 1; i += 1; continue; }

    const atWordStart = i === 0 || !WORD.test(sql[i - 1]);
    if (atWordStart && (ch === 'r' || ch === 'R') && /^rowid\b/i.test(sql.slice(i, i + 5))) {
      out += 'seq'; i += 5; continue;
    }
    if (atWordStart && (ch === 'a' || ch === 'A') && /^as\b/i.test(sql.slice(i, i + 2))) {
      // Postgres folds unquoted identifiers to lower case, so "AS adminFlag"
      // would arrive as "adminflag". Quote only mixed-case aliases; all-caps
      // words such as CAST(x AS INTEGER) are type names and stay untouched.
      const m = /^as(\s+)([A-Za-z_][A-Za-z0-9_]*)/i.exec(sql.slice(i));
      if (m && /[A-Z]/.test(m[2]) && /[a-z]/.test(m[2])) {
        out += 'AS' + m[1] + '"' + m[2] + '"';
        i += m[0].length;
        continue;
      }
    }
    if (atWordStart && (ch === 'i' || ch === 'I')) {
      const m = /^instr\s*\(/i.exec(sql.slice(i));
      if (m) { out += 'strpos('; i += m[0].length; continue; }
    }

    out += ch; i += 1;
  }

  if (/^\s*INSERT\s+OR\s+IGNORE\s+INTO/i.test(out)) {
    out = out.replace(/^(\s*)INSERT\s+OR\s+IGNORE\s+INTO/i, '$1INSERT INTO').trimEnd();
    if (!out.endsWith(';')) out += ' ON CONFLICT DO NOTHING';
    else out = out.slice(0, -1) + ' ON CONFLICT DO NOTHING;';
  }
  return out;
}

// int8 arrives as a string from node-postgres and as a BigInt from PGlite.
// COUNT/SUM values here are USD counts, safely inside Number.MAX_SAFE_INTEGER.
function cleanRow(row) {
  if (!row) return row;
  const out = {};
  for (const [key, value] of Object.entries(row)) {
    if (key === 'seq') continue; // SQLite rowid is never exposed by SELECT *
    out[key] = typeof value === 'bigint' ? Number(value) : value;
  }
  return out;
}

const changesOf = result => {
  if (!result) return 0;
  if (typeof result.rowCount === 'number') return result.rowCount;
  if (typeof result.affectedRows === 'number') return result.affectedRows;
  return result.rows ? result.rows.length : 0;
};

function makePrepare(query) {
  return sql => {
    const text = translateSql(sql);
    return {
      _sql: text,
      _args: [],
      bind(...args) { this._args = args; return this; },
      async first() { const r = await query(text, this._args); return cleanRow(r.rows[0]) || null; },
      async all() { const r = await query(text, this._args); return { results: r.rows.map(cleanRow) }; },
      async run() { const r = await query(text, this._args); return { success: true, meta: { changes: changesOf(r), last_row_id: null }, results: [] }; }
    };
  };
}

const batchResult = r => ({ success: true, meta: { changes: changesOf(r), last_row_id: null }, results: [] });

// node-postgres binding. A batch borrows one pooled client so BEGIN/COMMIT
// covers every statement, matching D1's implicit transaction.
export function createPgBinding(pool) {
  return {
    prepare: makePrepare((text, values) => pool.query(text, values)),
    async batch(statements) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const results = [];
        for (const statement of statements) results.push(batchResult(await client.query(statement._sql, statement._args)));
        await client.query('COMMIT');
        return results;
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* connection may already be gone */ }
        throw error;
      } finally {
        client.release();
      }
    }
  };
}

// PGlite binding, used by the offline Postgres test suite. PGlite is a single
// connection, so the transaction is simply run on it.
export function createPgliteBinding(pglite) {
  return {
    __pglite: true,
    prepare: makePrepare((text, values) => pglite.query(text, values)),
    async batch(statements) {
      await pglite.query('BEGIN');
      try {
        const results = [];
        for (const statement of statements) results.push(batchResult(await pglite.query(statement._sql, statement._args)));
        await pglite.query('COMMIT');
        return results;
      } catch (error) {
        try { await pglite.query('ROLLBACK'); } catch { /* ignore */ }
        throw error;
      }
    }
  };
}

// Supabase/Vercel URLs often include ?sslmode=require. Recent pg-connection-string
// treats that as verify-full and overrides our explicit ssl options, which fails
// against Supabase's certificate chain. Remove URL-level SSL parameters so the
// Pool's own ssl setting below is authoritative.
export function sanitizePgUrl(connectionString) {
  const url = new URL(connectionString);
  for (const key of ['sslmode', 'ssl', 'uselibpqcompat', 'sslrootcert', 'sslcert', 'sslkey', 'sslpassword', 'sslnegotiation']) {
    url.searchParams.delete(key);
  }
  return url.toString();
}

// Opens a pooled Supabase connection. The connection string should be the
// Session pooler URI (port 5432) from Project Settings -> Connect.
export async function openPg(connectionString, { max = 5, connectionTimeoutMillis = 10000, idleTimeoutMillis = 10000 } = {}) {
  let pg;
  try {
    pg = (await import('pg')).default;
  } catch {
    throw new Error('The "pg" package is required for Supabase. Run: npm install');
  }
  const { Pool, types } = pg;
  types.setTypeParser(20, value => (value === null ? null : Number(value))); // int8
  const host = new URL(connectionString).hostname;
  const local = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  const pool = new Pool({
    connectionString: sanitizePgUrl(connectionString),
    max,
    ssl: local ? undefined : { rejectUnauthorized: false },
    connectionTimeoutMillis,
    idleTimeoutMillis
  });
  pool.on('error', error => console.error('Postgres pool error:', error.message));
  await pool.query('SELECT 1');
  return pool;
}

// Applies drizzle/pg/*.sql in filename order, each in its own transaction,
// recording applied files in _migrations.
export async function migratePg(db, dir, { log = true } = {}) {
  const files = (await readdir(dir)).filter(name => name.endsWith('.sql')).sort();
  const sqlOf = async name => (await readFile(resolve(dir, name), 'utf8')).replaceAll('--> statement-breakpoint', '');

  // Pooled node-postgres (Supabase): hold one transaction-level advisory lock on a
  // single connection so concurrent cold starts cannot race the initial schema.
  if (typeof db.connect === 'function') {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT pg_advisory_xact_lock(hashtext('clipadds_migrations'))");
      await client.query('CREATE TABLE IF NOT EXISTS _migrations (filename TEXT PRIMARY KEY, applied TIMESTAMPTZ NOT NULL DEFAULT now())');
      for (const name of files) {
        const seen = await client.query('SELECT 1 FROM _migrations WHERE filename = $1', [name]);
        if (seen.rows.length) continue;
        await client.query(await sqlOf(name));
        await client.query('INSERT INTO _migrations(filename) VALUES ($1)', [name]);
        if (log) console.log('Applied Postgres migration ' + name);
      }
      await client.query('COMMIT');
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { /* ignore */ }
      throw error;
    } finally {
      client.release();
    }
    return;
  }

  // PGlite (single connection, used by the offline Postgres test suite).
  await db.query('CREATE TABLE IF NOT EXISTS _migrations (filename TEXT PRIMARY KEY, applied TIMESTAMPTZ NOT NULL DEFAULT now())');
  for (const name of files) {
    const seen = await db.query('SELECT 1 FROM _migrations WHERE filename = $1', [name]);
    if (seen.rows.length) continue;
    const sql = await sqlOf(name);
    await db.query('BEGIN');
    try {
      // PGlite uses the extended protocol for query() and needs exec() for a
      // multi-statement migration file; node-postgres handles it with query().
      if (typeof db.exec === 'function') await db.exec(sql);
      else await db.query(sql);
      await db.query('INSERT INTO _migrations(filename) VALUES ($1)', [name]);
      await db.query('COMMIT');
      if (log) console.log('Applied Postgres migration ' + name);
    } catch (error) {
      try { await db.query('ROLLBACK'); } catch { /* ignore */ }
      throw error;
    }
  }
}
