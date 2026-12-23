// Runs the full backend integration suite against PostgreSQL.
// Uses PGlite (Postgres compiled to WASM), so no Supabase project or network
// access is needed. This is what keeps the Postgres path honest: same tests,
// same worker code, different database.
process.env.TEST_DRIVER = 'pg';
await import('./test-backend.mjs');
process.exit(0);
