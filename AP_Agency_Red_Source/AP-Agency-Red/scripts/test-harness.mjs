// Shared helpers for the backend and migration test suites.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import worker from '../worker/index.js';
import { createBinding, migrate } from './db.mjs';

export const migrationsDir = fileURLToPath(new URL('../drizzle/', import.meta.url));
export const pgMigrationsDir = fileURLToPath(new URL('../drizzle/pg/', import.meta.url));
export const PASSWORD = 'a-long-test-password';

export async function makeEnv({ adminEmail = 'owner@example.com', devLinks = true, db = null, upTo = null, driver = process.env.TEST_DRIVER || 'sqlite' } = {}) {
  if (driver === 'pg' && !db) {
    const [{ PGlite }, { createPgliteBinding, migratePg }] = await Promise.all([import('@electric-sql/pglite'), import('./pg.mjs')]);
    const pglite = new PGlite();
    await migratePg(pglite, pgMigrationsDir, { log: false });
    const env = { DB: createPgliteBinding(pglite), CLIPADDS_ADMIN_EMAIL: adminEmail };
    if (devLinks) env.CLIPADDS_DEV_EMAIL_LINKS = '1';
    return { env, db: env.DB, pglite };
  }
  const database = db || new DatabaseSync(':memory:');
  database.exec('PRAGMA foreign_keys=ON;');
  if (!db) await migrate(database, migrationsDir, upTo ? { upTo } : {});
  const env = { DB: createBinding(database), CLIPADDS_ADMIN_EMAIL: adminEmail };
  if (devLinks) env.CLIPADDS_DEV_EMAIL_LINKS = '1';
  return { env, db: database };
}

// One-row query for tests that inspect the database directly. Works with both
// the SQLite handle and a Postgres binding (TEST_DRIVER=pg).
export async function q(db, sql, ...args) {
  if (db && db.__pglite) return db.prepare(sql).bind(...args).first();
  return db.prepare(sql).get(...args);
}

export async function qall(db, sql, ...args) {
  if (db && db.__pglite) return (await db.prepare(sql).bind(...args).all()).results;
  return db.prepare(sql).all(...args);
}

export function makeClient(env, origin = 'https://ap.example') {
  let ipCounter = 0;
  async function req(path, body, cookie = '', extra = {}) {
    const headers = { origin, 'content-type': 'application/json', cookie, ...extra };
    if (!('CF-Connecting-IP' in headers)) headers['CF-Connecting-IP'] = 'test-ip-' + (++ipCounter);
    const response = await worker.fetch(new Request(origin + '/api/' + path, {
      method: body === undefined ? 'GET' : 'POST', headers, ...(body === undefined ? {} : { body: JSON.stringify(body) })
    }), env);
    let data = null;
    try { data = await response.json(); } catch { /* non-JSON */ }
    const setCookie = response.headers.get('set-cookie');
    return { status: response.status, data, cookie: setCookie ? setCookie.split(';')[0] : '', setCookie };
  }
  async function post(path, body, cookie = '', expected = 200, extra = {}) {
    const r = await req(path, body, cookie, extra);
    assert.equal(r.status, expected, 'POST /api/' + path + ' expected ' + expected + ' but got ' + r.status + ': ' + JSON.stringify(r.data));
    return r;
  }
  return { req, post };
}

export const ownerHeaders = (adminEmail = 'owner@example.com') => ({ 'oai-authenticated-user-email': adminEmail });
export const tokenFromLink = link => { const m = /\/(?:verify|reset)\/([a-f0-9]{64})$/.exec(link || ''); assert.ok(m, 'expected a dev link, got: ' + link); return m[1]; };

let failures = 0;
let passed = 0;
export async function check(name, fn) {
  try { await fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { failures++; console.error('FAIL  ' + name + '\n      ' + (e && e.stack ? e.stack.split('\n').slice(0, 12).join('\n      ') : e)); }
}
export function summarize(title) {
  console.log(title + ': ' + passed + ' passed, ' + failures + ' failed');
  if (failures) process.exit(1);
}

// Convenience: register + verify an account and return its session cookie.
export async function account(client, { email, name = 'Test User', role = 'agency', password = PASSWORD, verify = true }) {
  const reg = await client.post('register', { email, name, role, password });
  let cookie = reg.cookie;
  if (verify) {
    const token = tokenFromLink(reg.data.devVerifyLink);
    await client.post('verify/confirm', { token }, cookie);
  }
  return { cookie, reg };
}
