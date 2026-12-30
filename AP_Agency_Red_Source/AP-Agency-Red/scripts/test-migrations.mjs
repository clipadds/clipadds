// Migration + persistence tests: legacy 0000 database upgraded in place through 0002 without data loss.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { webcrypto } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBinding, migrate, openDatabase } from './db.mjs';
import { makeClient, check, summarize, tokenFromLink, ownerHeaders, migrationsDir, PASSWORD } from './test-harness.mjs';

const enc = new TextEncoder();
async function legacyHash(password, saltHex) {
  const salt = new Uint8Array(saltHex.match(/../g).map(x => parseInt(x, 16)));
  const key = await webcrypto.subtle.importKey('raw', enc.encode(password), { name: 'PBKDF2' }, false, ['deriveBits']);
  const bits = await webcrypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, key, 256);
  return Array.from(new Uint8Array(bits), b => b.toString(16).padStart(2, '0')).join('');
}

console.log('Migrations');
await check('a populated 0000 database upgrades through 0002 without losing or altering existing records', async () => {
  const legacy = new DatabaseSync(':memory:');
  legacy.exec('PRAGMA foreign_keys=ON;');
  await migrate(legacy, migrationsDir, { upTo: '0000_ap_core.sql' });
  assert.equal(legacy.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='ledger_entries'").get().n, 0);
  const salt = '00112233445566778899aabbccddeeff';
  const hash = await legacyHash(PASSWORD, salt);
  const addUser = legacy.prepare('INSERT INTO users(id,email,name,password_hash,salt,role,creator_handle,created) VALUES(?,?,?,?,?,?,?,?)');
  addUser.run('u_agency', 'legacy-agency@example.test', 'Legacy Agency', hash, salt, 'agency', '', '2026-01-02');
  addUser.run('u_creator', 'legacy-creator@example.test', 'Legacy Creator', hash, salt, 'creator', '@legacy', '2026-01-03');
  legacy.prepare("INSERT INTO campaigns(id,owner,brand,title,category,rate,budget,platforms,targets,description,requirements,status,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run('c_legacy', 'u_agency', 'LegacyBrand', 'Legacy clipping campaign', 'Clipping', 100, 2000, '["YouTube"]', '["IN"]', 'Old brief', 'Old rules', 'Active', '2026-01-04');
  legacy.prepare('INSERT INTO joins(user_id,campaign_id) VALUES(?,?)').run('u_creator', 'c_legacy');
  const addSub = legacy.prepare('INSERT INTO submissions(id,campaign,creator_id,platform,url,views,status,reward,created,approved_at) VALUES(?,?,?,?,?,?,?,?,?,?)');
  addSub.run('s_approved', 'c_legacy', 'u_creator', 'YouTube', 'https://youtu.be/legacy1', 5000, 'Approved', 500, '2026-01-05', '2026-01-06');
  addSub.run('s_pending', 'c_legacy', 'u_creator', 'YouTube', 'https://youtu.be/legacy2', 1000, 'Pending', 0, '2026-01-07', null);
  legacy.prepare("INSERT INTO payouts(id,user_id,amount,status,created) VALUES('LEGACY_payout','u_creator',300,'Requested','2026-01-08')").run();
  legacy.prepare("INSERT INTO inquiries VALUES('i_legacy','Old Buyer','old@example.test','OldCo','Clipping',5000,'Legacy inquiry','2026-01-09')").run();
  legacy.prepare("INSERT INTO limits VALUES('k',1,9999999999)").run();

  await migrate(legacy, migrationsDir);

  // Existing rows are intact.
  assert.equal(legacy.prepare('SELECT COUNT(*) AS n FROM users').get().n, 2);
  assert.equal(legacy.prepare('SELECT COUNT(*) AS n FROM campaigns').get().n, 1);
  assert.equal(legacy.prepare('SELECT COUNT(*) AS n FROM submissions').get().n, 2);
  assert.equal(legacy.prepare("SELECT COUNT(*) AS n FROM payouts WHERE id='LEGACY_payout' AND amount=300 AND status='Requested'").get().n, 1);
  assert.equal(legacy.prepare("SELECT COUNT(*) AS n FROM inquiries WHERE id='i_legacy'").get().n, 1);
  // Existing accounts are grandfathered as verified and active.
  assert.deepEqual({ ...legacy.prepare("SELECT email_verified, status FROM users WHERE id='u_creator'").get() }, { email_verified: 1, status: 'Active' });
  // New campaign columns have safe defaults on old rows.
  assert.deepEqual({ ...legacy.prepare("SELECT objective, funding, moderation, starts, ends FROM campaigns WHERE id='c_legacy'").get() }, { objective: '', funding: 'unfunded', moderation: 'Normal', starts: null, ends: null });
  assert.equal(legacy.prepare("SELECT source_video FROM campaigns WHERE id='c_legacy'").get().source_video, '');
  // Ledger backfill: one reward for the approved submission, one hold for the requested payout.
  const rewards = legacy.prepare("SELECT * FROM ledger_entries WHERE type='reward'").all();
  const holds = legacy.prepare("SELECT * FROM ledger_entries WHERE type='payout_requested'").all();
  assert.equal(rewards.length, 1); assert.equal(rewards[0].ref_id, 's_approved'); assert.equal(rewards[0].amount, 500); assert.equal(rewards[0].user_id, 'u_creator');
  assert.equal(holds.length, 1); assert.equal(holds[0].ref_id, 'LEGACY_payout'); assert.equal(holds[0].amount, 300);
  // Running migrations again is a no-op.
  await migrate(legacy, migrationsDir);
  assert.equal(legacy.prepare('SELECT COUNT(*) AS n FROM ledger_entries').get().n, 2);
  assert.equal(legacy.prepare('SELECT COUNT(*) AS n FROM _local_migrations').get().n, 8);

  // The upgraded database works with the current API: legacy users sign in with their old password
  // and see their migrated wallet balances.
  const env = { DB: createBinding(legacy), CLIPADDS_ADMIN_EMAIL: 'owner@example.com' };
  const c = makeClient(env);
  const login = await c.post('login', { email: 'legacy-creator@example.test', password: PASSWORD });
  assert.match(String(legacy.prepare("SELECT last_login FROM users WHERE id='u_creator'").get().last_login), /^\d{4}-\d{2}-\d{2}T/);
  let s = (await c.req('state', undefined, login.cookie)).data;
  assert.equal(s.profile.emailVerified, true);
  assert.equal(s.profile.creatorHandle, '@legacy');
  assert.deepEqual([s.wallet.earned, s.wallet.held, s.wallet.paid, s.wallet.available], [500, 300, 0, 200]);
  assert.equal(s.payouts[0].id, 'LEGACY_payout');
  assert.equal(s.submissions.find(x => x.id === 's_approved').reward, 500);
  // Payout bounds use the migrated ledger.
  await c.post('payout', { amount: 201 }, login.cookie, 409);
  await c.post('payout', { amount: 200 }, login.cookie);
  s = (await c.req('state', undefined, login.cookie)).data;
  assert.deepEqual([s.wallet.held, s.wallet.available], [500, 0]);
  // The legacy payout request can be reconciled by the owner.
  await c.post('admin/action', { action: 'payout.approve', id: 'LEGACY_payout' }, '', 200, ownerHeaders());
  await c.post('admin/action', { action: 'payout.mark_paid', id: 'LEGACY_payout', ref: 'LEGACY-MANUAL-001' }, '', 200, ownerHeaders());
  s = (await c.req('state', undefined, login.cookie)).data;
  assert.deepEqual([s.wallet.earned, s.wallet.held, s.wallet.paid, s.wallet.available], [500, 200, 300, 0]);
  // The pending legacy submission can still be approved through the new transactional path.
  const agency = await c.post('login', { email: 'legacy-agency@example.test', password: PASSWORD });
  await c.post('review', { id: 's_pending', status: 'Approved', views: 3000 }, agency.cookie);
  s = (await c.req('state', undefined, login.cookie)).data;
  assert.equal(s.wallet.earned, 800);
  assert.equal(s.wallet.available, 300);
});

await check('the Clipadds brand migration updates old system notifications without touching user copy', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON;');
  await migrate(db, migrationsDir, { upTo: '0001_ap_workflows.sql' });
  db.prepare("INSERT INTO users(id,email,name,password_hash,salt,role,created,updated) VALUES('u_brand','brand@example.test','Brand User','h','s','agency','2026-01-01','2026-01-01')").run();
  const add = db.prepare('INSERT INTO notifications(id,user_id,title,body,link,read,created) VALUES(?,?,?,?,?,0,?)');
  add.run('n_system', 'u_brand', 'Campaign suspended by AP Agency', 'Blocked until restored. Reason: test', '#app/manage', '2026-01-02');
  add.run('n_restore', 'u_brand', 'Campaign restored by AP Agency', 'Reason: test', '#app/manage', '2026-01-03');
  add.run('n_custom', 'u_brand', 'AP Agency fan note', 'A user-written note about AP Agency', '#app/manage', '2026-01-04');
  await migrate(db, migrationsDir);
  assert.deepEqual({ ...db.prepare("SELECT title, body FROM notifications WHERE id='n_system'").get() }, { title: 'Campaign suspended by Clipadds', body: 'Blocked until restored. Reason: test' });
  assert.equal(db.prepare("SELECT title FROM notifications WHERE id='n_restore'").get().title, 'Campaign restored by Clipadds');
  assert.deepEqual({ ...db.prepare("SELECT title, body FROM notifications WHERE id='n_custom'").get() }, { title: 'AP Agency fan note', body: 'A user-written note about AP Agency' });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM _local_migrations WHERE filename='0002_clipadds_brand.sql'").get().n, 1);
});

await check('the ledger rejects duplicate reward entries for the same submission at the database level', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON;');
  await migrate(db, migrationsDir);
  db.prepare("INSERT INTO users(id,email,name,password_hash,salt,role,created,updated) VALUES('u1','a@b.co','A','h','s','creator','2026-01-01','x')").run();
  const ins = db.prepare("INSERT INTO ledger_entries(id,user_id,type,amount,currency,ref_id,note,created) VALUES(?,?,?,?,?,?,?,?)");
  ins.run('le1', 'u1', 'reward', 100, 'INR', 's1', '', '2026-01-01');
  assert.throws(() => ins.run('le2', 'u1', 'reward', 100, 'INR', 's1', '', '2026-01-01'), /UNIQUE/);
  assert.throws(() => ins.run('le3', 'u1', 'reward', 0, 'INR', 's2', '', '2026-01-01'), /CHECK/);
  assert.throws(() => ins.run('le4', 'u1', 'bonus', 10, 'INR', 's3', '', '2026-01-01'), /CHECK/);
  assert.throws(() => ins.run('le5', 'ghost', 'reward', 10, 'INR', 's4', '', '2026-01-01'), /FOREIGN KEY/);
});

await check('records persist in a SQLite file across restarts', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'clipadds-test-'));
  const file = join(dir, 'agency.sqlite');
  try {
    let db = await openDatabase(file, migrationsDir);
    let env = { DB: createBinding(db), CLIPADDS_ADMIN_EMAIL: 'owner@example.com', CLIPADDS_DEV_EMAIL_LINKS: '1' };
    let c = makeClient(env);
    const reg = await c.post('register', { email: 'persist-agency@example.test', name: 'Persist', role: 'agency', password: PASSWORD });
    await c.post('verify/confirm', { token: tokenFromLink(reg.data.devVerifyLink) });
    await c.post('campaign', { brand: 'PersistBrand', title: 'Survives restart', category: 'UGC', rate: 80, budget: 800, platforms: ['YouTube'], targets: [], description: 'Brief', requirements: 'Rules' }, reg.cookie);
    db.close();

    db = await openDatabase(file, migrationsDir); // re-open + re-run migrations (must be a no-op)
    env = { DB: createBinding(db), CLIPADDS_ADMIN_EMAIL: 'owner@example.com', CLIPADDS_DEV_EMAIL_LINKS: '1' };
    c = makeClient(env);
    const anon = await c.req('state');
    assert.equal(anon.data.campaigns.length, 1);
    assert.equal(anon.data.campaigns[0].title, 'Survives restart');
    const login = await c.post('login', { email: 'persist-agency@example.test', password: PASSWORD });
    const s = (await c.req('state', undefined, login.cookie)).data;
    assert.equal(s.authenticated, true);
    assert.equal(s.profile.emailVerified, true);
    db.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

summarize('Migration tests');
