// Shared Vercel serverless entry point: /api/* -> Worker API backed by Supabase Postgres.
// Environment variables from the Vercel Supabase integration are read at runtime.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createNodeHandler } from './vercel.js';
import { createPgBinding, migratePg, openPg } from '../scripts/pg.mjs';

const migrationCandidates = [
  fileURLToPath(new URL('../drizzle/pg', import.meta.url)),
  resolve(process.cwd(), 'drizzle', 'pg'),
  resolve(process.cwd(), 'AP_Agency_Red_Source', 'AP-Agency-Red', 'drizzle', 'pg')
];
const migrationsDir = migrationCandidates.find(dir => existsSync(dir));

const URL_VARIABLES = [
  'POSTGRES_URL',
  'POSTGRES_PRISMA_URL',
  'POSTGRES_URL_NON_POOLING',
  'SUPABASE_DB_URL',
  'SUPABASE_POSTGRES_URL',
  'DATABASE_URL'
];

function databaseConfig() {
  for (const name of URL_VARIABLES) {
    const value = process.env[name];
    if (typeof value === 'string' && /^postgres(?:ql)?:\/\//i.test(value.trim())) {
      return { url: value.trim(), source: name };
    }
  }
  const host = process.env.POSTGRES_HOST;
  const user = process.env.POSTGRES_USER;
  const password = process.env.POSTGRES_PASSWORD;
  const database = process.env.POSTGRES_DATABASE;
  if (host && user && password && database) {
    const url = new URL('postgresql://localhost');
    url.hostname = host;
    url.username = user;
    url.password = password;
    url.pathname = '/' + database;
    return { url: url.toString(), source: 'POSTGRES_HOST/POSTGRES_USER/POSTGRES_PASSWORD/POSTGRES_DATABASE' };
  }
  const error = new Error('Database is not configured. Connect Supabase to this Vercel project so POSTGRES_URL is available, then redeploy.');
  error.status = 503;
  throw error;
}

async function database() {
  const { url, source } = databaseConfig();
  const store = globalThis;
  if (!store.__clipaddsPg || store.__clipaddsPg.url !== url) {
    const promise = (async () => {
      if (!migrationsDir) throw new Error('Postgres migrations folder was not deployed.');
      let pool;
      try {
        pool = await openPg(url, {
          max: Math.max(1, Number(process.env.CLIPADDS_PG_POOL_MAX) || 3),
          connectionTimeoutMillis: 10000,
          idleTimeoutMillis: 10000
        });
      } catch (error) {
        error.message = '[connect via ' + source + '] ' + error.message;
        throw error;
      }
      try {
        await migratePg(pool, migrationsDir, { log: true });
      } catch (error) {
        error.message = '[migrate from ' + migrationsDir + '] ' + error.message;
        throw error;
      }
      return { pool, binding: createPgBinding(pool), source };
    })();
    store.__clipaddsPg = { url, promise };
    promise.catch(() => { if (store.__clipaddsPg && store.__clipaddsPg.promise === promise) store.__clipaddsPg = null; });
  }
  return store.__clipaddsPg.promise;
}

async function getEnv() {
  const { binding } = await database();
  const adminEmail = process.env.CLIPADDS_ADMIN_EMAIL || process.env.AP_ADMIN_EMAIL || 'owner@clipadds.local';
  const hasEmailProvider = Boolean((process.env.RESEND_API_KEY || '').trim() || (process.env.BREVO_API_KEY || '').trim());
  return {
    DB: binding,
    SUPABASE_URL: process.env.SUPABASE_URL || '',
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY || '',
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    CLIPADDS_VIDEO_BUCKET: process.env.CLIPADDS_VIDEO_BUCKET || '',
    CLIPADDS_VIDEO_MAX_BYTES: process.env.CLIPADDS_VIDEO_MAX_BYTES || '',
    CLIPADDS_TERMS_URL: process.env.CLIPADDS_TERMS_URL || '',
    CLIPADDS_PRIVACY_URL: process.env.CLIPADDS_PRIVACY_URL || '',
    CLIPADDS_ADMIN_EMAIL: adminEmail,
    // With an email provider configured, verification links are delivered by email by default.
    CLIPADDS_SHOW_VERIFY_LINK: process.env.CLIPADDS_SHOW_VERIFY_LINK ?? (hasEmailProvider ? '0' : '1'),
    CLIPADDS_DEV_EMAIL_LINKS: process.env.CLIPADDS_DEV_EMAIL_LINKS === '1' ? '1' : '0',
    CLIPADDS_LOGIN_OTP: process.env.CLIPADDS_LOGIN_OTP === '1' ? '1' : '0',
    RESEND_API_KEY: process.env.RESEND_API_KEY || '',
    BREVO_API_KEY: process.env.BREVO_API_KEY || '',
    CLIPADDS_EMAIL_FROM: process.env.CLIPADDS_EMAIL_FROM || process.env.EMAIL_FROM || ''
  };
}

const adminToken = process.env.CLIPADDS_ADMIN_TOKEN || process.env.CLIPADDS_LOCAL_ADMIN_TOKEN || process.env.AP_LOCAL_ADMIN_TOKEN || '';
const adminEmail = process.env.CLIPADDS_ADMIN_EMAIL || process.env.AP_ADMIN_EMAIL || 'owner@clipadds.local';

export default createNodeHandler({ getEnv, adminToken, adminEmail });
