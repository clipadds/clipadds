import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, renameSync } from 'node:fs';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { timingSafeEqual } from 'node:crypto';
import worker from '../worker/index.js';
import { openDatabase, createBinding } from './db.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
// Optional .env in the project root (Node 20.12+). A missing file is not an error.
try { process.loadEnvFile?.(resolve(root, '.env')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
const publicDir = resolve(root, 'public');
const migrationsDir = resolve(root, 'drizzle');
const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be a valid port number');
// Local database: data/clipadds.sqlite. If a database from the previous brand name exists and
// the new file does not, move it (with its SQLite sidecar files) so local records are kept.
const legacyDbPath = resolve(root, 'data', 'ap-agency.sqlite');
const defaultDbPath = resolve(root, 'data', 'clipadds.sqlite');
function defaultDatabasePath() {
  if (existsSync(defaultDbPath) || !existsSync(legacyDbPath)) return defaultDbPath;
  const suffixes = ['', '-wal', '-shm'];
  const moved = [];
  try {
    for (const suffix of suffixes) {
      if (!existsSync(legacyDbPath + suffix)) continue;
      renameSync(legacyDbPath + suffix, defaultDbPath + suffix);
      moved.push(suffix);
    }
  } catch {
    for (const suffix of moved.reverse()) {
      try { if (existsSync(defaultDbPath + suffix)) renameSync(defaultDbPath + suffix, legacyDbPath + suffix); } catch { /* best effort */ }
    }
    return legacyDbPath;
  }
  console.log('Moved existing local database to ' + defaultDbPath);
  return defaultDbPath;
}
const configuredDbPath = process.env.CLIPADDS_DB_PATH || process.env.AP_DB_PATH;

// DB_DRIVER=supabase (or postgres) runs the same API against Supabase Postgres.
// Everything else keeps the zero-setup local SQLite file.
const driver = (process.env.DB_DRIVER || 'sqlite').trim().toLowerCase();
const usesPostgres = ['supabase', 'postgres', 'postgresql', 'pg'].includes(driver);
let binding, pgPool = null, dbLabel;
if (usesPostgres) {
  const { openPg, createPgBinding, migratePg } = await import('./pg.mjs');
  const connectionString = process.env.SUPABASE_DB_URL || process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DB_DRIVER=supabase requires SUPABASE_DB_URL (or DATABASE_URL) in .env or the environment.');
  pgPool = await openPg(connectionString);
  await migratePg(pgPool, resolve(root, 'drizzle', 'pg'));
  binding = createPgBinding(pgPool);
  dbLabel = 'Supabase Postgres at ' + new URL(connectionString).hostname;
} else {
  const dbPath = configuredDbPath ? resolve(configuredDbPath) : defaultDatabasePath();
  const db = await openDatabase(dbPath, migrationsDir);
  binding = createBinding(db);
  dbLabel = 'SQLite at ' + dbPath;
}
// CLIPADDS_LOCAL_ADMIN_TOKEN is the current name; AP_LOCAL_ADMIN_TOKEN is still read for compatibility.
const token = process.env.CLIPADDS_LOCAL_ADMIN_TOKEN || process.env.AP_LOCAL_ADMIN_TOKEN || '';
const adminEmail = 'local-owner@example.invalid';
// CLIPADDS_DEV_EMAIL_LINKS lets the worker return verification/reset links directly instead of
// sending email. It is only enabled by this local adapter (bound to 127.0.0.1); never set it
// on a public deployment.
const env = { DB: binding, CLIPADDS_ADMIN_EMAIL: adminEmail, CLIPADDS_DEV_EMAIL_LINKS: '1' };
const ADMIN_TOKEN_HEADERS = ['x-clipadds-local-admin', 'x-ap-local-admin']; // second name kept for older local clients
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.json': 'application/json; charset=utf-8' };
const validToken = value => { const a = Buffer.from(value || ''), b = Buffer.from(token); return token.length >= 24 && a.length === b.length && timingSafeEqual(a, b); };

const server = http.createServer(async (req, res) => {
  try {
    const host = req.headers.host || '';
    if (!['127.0.0.1:' + port, 'localhost:' + port].includes(host)) { res.writeHead(403); res.end('Local development only.'); return; }
    const url = new URL(req.url, 'http://' + host);
    if (url.pathname.startsWith('/api/')) {
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value != null && !key.startsWith('oai-authenticated-') && !ADMIN_TOKEN_HEADERS.includes(key)) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
      }
      // The local admin token stands in for the owner gate used in the hosted deployment.
      if (url.pathname.startsWith('/api/admin') && ADMIN_TOKEN_HEADERS.some(name => validToken(req.headers[name]))) headers.set('oai-authenticated-user-email', adminEmail);
      const chunks = []; let size = 0;
      for await (const chunk of req) { size += chunk.length; if (size > 30000) { res.writeHead(413); res.end('Request too large'); return; } chunks.push(chunk); }
      const payload = ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks);
      const response = await worker.fetch(new Request(url, { method: req.method, headers, body: payload }), env);
      const resultHeaders = {};
      for (const [key, value] of response.headers) resultHeaders[key] = key === 'set-cookie' ? value.replace('; Secure', '') : value;
      res.writeHead(response.status, resultHeaders);
      res.end(Buffer.from(await response.arrayBuffer())); return;
    }
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405); res.end(); return; }
    const route = url.pathname === '/' ? '/index.html' : url.pathname === '/admin' ? '/admin.html' : decodeURIComponent(url.pathname);
    const file = resolve(publicDir, '.' + route);
    if (!file.startsWith(publicDir + sep)) { res.writeHead(404); res.end(); return; }
    let body;
    try { body = await readFile(file); } catch { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin' });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (err) { console.error(err.message); if (!res.headersSent) res.writeHead(500); res.end('Local server error'); }
});
server.listen(port, '127.0.0.1', () => {
  console.log('Clipadds local website: http://localhost:' + port);
  console.log('Database: ' + dbLabel);
  console.log(token.length >= 24 ? 'Local admin token configured. Open /admin.' : 'Local admin disabled. Set CLIPADDS_LOCAL_ADMIN_TOKEN to a random secret of at least 24 characters.');
});

async function shutdown() {
  try { if (pgPool) await pgPool.end(); } catch { /* ignore */ }
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
