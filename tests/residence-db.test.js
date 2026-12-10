const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('residence invitations and unanimous succession in isolated PostgreSQL', {
  skip: !process.env.PGLITE_MODULE && 'Set PGLITE_MODULE to the installed @electric-sql/pglite module'
}, async () => {
  const { PGlite } = require(process.env.PGLITE_MODULE);
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      create table public.rellano_profiles (id uuid primary key, display_name text);
    `);
    await db.exec(fs.readFileSync(path.join(__dirname, '..', 'comunidades_vecinales_supabase.sql'), 'utf8'));
    const users = [1, 2, 3, 4].map(n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`);
    for (const [index, id] of users.entries()) {
      await db.query('insert into auth.users values ($1)', [id]);
      await db.query('insert into public.rellano_profiles values ($1, $2)', [id, 'Vecino ' + index]);
    }
    const login = id => db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
    const assign = (action, code = '') => db.query(
      "select public.rellano_set_residence('Calle Uno 1', 'Madrid', '28001', 'España', $1, $2)", [action, code]);
    const current = async () => (await db.query('select public.rellano_my_residence() as value')).rows[0].value;

    await db.exec('set role authenticated');
    await login(users[0]);
    await assign('create');
    const originalCode = (await current()).invitation_code;
    assert.equal((await db.query("select public.rellano_find_building('  CALLE   UNO 1 ', 'madrid', '28001', 'españa') as found")).rows[0].found, true);
    await login(users[1]);
    await assert.rejects(assign('join', 'wrong'));
    await assign('join', originalCode);
    const firstElection = (await db.query('select public.rellano_start_admin_election($1) as id', [users[1]])).rows[0].id;
    await db.query('select public.rellano_vote_admin($1)', [firstElection]);
    await assign('join');
    assert.ok((await db.query('select public.rellano_admin_election_status() as value')).rows[0].value.election);
    assert.equal((await current()).admin_id, users[0]);
    await login(users[0]);
    await assert.rejects(db.query('select public.rellano_leave_residence()'));
    await db.query('select public.rellano_vote_admin($1)', [firstElection]);
    assert.equal((await current()).admin_id, users[1]);
    assert.equal((await current()).invitation_code, null);

    await login(users[1]);
    const newCode = (await current()).invitation_code;
    assert.notEqual(newCode, originalCode);
    const secondElection = (await db.query('select public.rellano_start_admin_election($1) as id', [users[0]])).rows[0].id;
    await login(users[2]);
    await assert.rejects(assign('join', originalCode));
    await assign('join', newCode);
    assert.equal((await db.query('select public.rellano_admin_election_status() as value')).rows[0].value.election, null);
    await assert.rejects(db.query('select public.rellano_vote_admin($1)', [secondElection]));

    assert.equal((await current()).admin_id, users[1]);
    await assert.rejects(db.query('select * from public.rellano_residences'));
    await assert.rejects(db.query('select * from public.rellano_buildings'));
    await db.exec('reset role; set role anon');
    await assert.rejects(db.query("select public.rellano_find_building('a', 'b', 'c', 'ES')"));
    await db.exec('reset role; set role authenticated');
    await db.query('select public.rellano_leave_residence()');
    assert.equal(await current(), null);
    await db.query("select public.rellano_set_residence('Calle Dos 2', 'Madrid', '28001', 'España', 'create', '')");
    const otherBuilding = (await current()).building_id;
    await assert.rejects(assign('join', 'wrong'));
    assert.equal((await current()).building_id, otherBuilding);
    await db.query('select public.rellano_leave_residence()');
    assert.equal((await db.query("select public.rellano_find_building('Calle Dos 2', 'Madrid', '28001', 'España') as found")).rows[0].found, false);
    await login(users[3]);
    await assign('join', newCode);
    await login(users[1]);
    await db.query('select public.rellano_start_admin_election($1)', [users[0]]);
    await db.exec('reset role');
    await db.query('delete from auth.users where id = $1', [users[3]]);
    await db.exec('set role authenticated');
    assert.equal((await db.query('select public.rellano_admin_election_status() as value')).rows[0].value.election, null);
    await db.exec('reset role');
  } finally {
    await db.close();
  }
});
