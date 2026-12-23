// Applies drizzle/pg/*.sql to the Supabase database configured in .env.
// Usage: npm run db:migrate
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { openPg, migratePg } from './pg.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
try { process.loadEnvFile?.(resolve(root, '.env')); } catch (error) { if (error.code !== 'ENOENT') throw error; }

const connectionString = process.env.SUPABASE_DB_URL || process.env.DATABASE_URL;
if (!connectionString) {
  console.error('Set SUPABASE_DB_URL (or DATABASE_URL) in .env or the environment first.');
  process.exit(1);
}

const pool = await openPg(connectionString);
try {
  await migratePg(pool, resolve(root, 'drizzle', 'pg'));
  console.log('Supabase schema is up to date.');
} finally {
  await pool.end();
}
