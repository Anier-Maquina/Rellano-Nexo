const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('residence invitations, access requests and automatic 90% succession in isolated PostgreSQL', {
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
      create table public.rellano_community_posts (author_id uuid not null);
    `);
    await db.exec(fs.readFileSync(path.join(__dirname, '..', 'comunidades_vecinales_supabase.sql'), 'utf8'));
    await db.exec(fs.readFileSync(path.join(__dirname, '..', 'comunidad_vecinal_gobernanza_migracion.sql'), 'utf8'));
    const users = [1, 2, 3, 4].map(n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`);
    for (const [index, id] of users.entries()) {
      await db.query('insert into auth.users values ($1)', [id]);
      await db.query('insert into public.rellano_profiles values ($1, $2)', [id, 'Vecino ' + index]);
    }
    const login = id => db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
    const assign = (action, code = '') => db.query(
      "select public.rellano_set_residence('Calle Uno 1', 'Madrid', '28001', 'España', $1, $2)", [action, code]);
    const makeRequest = code => db.query(
      "select public.rellano_request_residence('Calle Uno 1', 'Madrid', '28001', 'España', $1)", [code]);
    const current = async () => (await db.query('select public.rellano_my_residence() as value')).rows[0].value;

    await db.exec('set role authenticated');
    await login(users[0]);
    await assign('create');
    const originalCode = (await current()).invitation_code;
    assert.equal((await db.query("select public.rellano_find_building('  CALLE   UNO 1 ', 'madrid', '28001', 'españa') as found")).rows[0].found, true);
    await login(users[1]);
    await assert.rejects(assign('join', originalCode));
    await assert.rejects(assign('join', 'wrong'));
    await assert.rejects(makeRequest('wrong'));
    await makeRequest(originalCode);
    await login(users[0]);
    let pending = (await db.query('select public.rellano_admin_election_status() as value')).rows[0].value.requests[0];
    await db.query('select public.rellano_respond_residence_request($1, true)', [pending.id]);
    await login(users[1]);
    await db.exec('reset role');
    await db.query("update public.rellano_buildings set admin_last_activity_at = now() - interval '31 days'");
    await db.exec('set role authenticated');
    await db.query('select public.rellano_admin_election_status()');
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
    await db.exec('reset role');
    await db.query("update public.rellano_buildings set admin_last_activity_at = now() - interval '31 days'");
    await db.exec('set role authenticated');
    await db.query('select public.rellano_admin_election_status()');
    const secondElection = (await db.query('select public.rellano_start_admin_election($1) as id', [users[0]])).rows[0].id;
    await login(users[2]);
    await assert.rejects(assign('join', newCode));
    await assert.rejects(assign('join', originalCode));
    await makeRequest(newCode);
    await login(users[1]);
    pending = (await db.query('select public.rellano_admin_election_status() as value')).rows[0].value.requests[0];
    await db.query('select public.rellano_respond_residence_request($1, true)', [pending.id]);
    await login(users[2]);
    assert.equal((await db.query('select public.rellano_admin_election_status() as value')).rows[0].value.election.candidate_id, null);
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
    await makeRequest(newCode);
    await login(users[1]);
    pending = (await db.query('select public.rellano_admin_election_status() as value')).rows[0].value.requests[0];
    await db.query('select public.rellano_respond_residence_request($1, true)', [pending.id]);
    await db.query('select public.rellano_start_admin_election($1)', [users[0]]);
    await db.exec('reset role');
    await db.query('delete from auth.users where id = $1', [users[3]]);
    await db.exec('set role authenticated');
    assert.equal((await db.query('select public.rellano_admin_election_status() as value')).rows[0].value.election.candidate_id, null);
    await db.exec('reset role');
  } finally {
    await db.close();
  }
});

test('existing-address requests notify residents and require administrator approval', {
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
      create table public.rellano_community_posts (author_id uuid not null);
    `);
    for (const filename of ['comunidades_vecinales_supabase.sql', 'comunidad_vecinal_gobernanza_migracion.sql']) {
      await db.exec(fs.readFileSync(path.join(__dirname, '..', filename), 'utf8'));
    }
    const users = [1, 2, 3].map(n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`);
    for (const [index, id] of users.entries()) {
      await db.query('insert into auth.users values ($1)', [id]);
      await db.query('insert into public.rellano_profiles values ($1, $2)', [id, 'Vecino ' + index]);
    }
    const login = id => db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
    const current = async () => (await db.query('select public.rellano_my_residence() as value')).rows[0].value;
    const makeRequest = code => db.query(
      "select public.rellano_request_residence('Calle Uno 1', 'Madrid', '28001', 'España', $1)", [code]);
    await db.exec('set role authenticated');
    await login(users[0]);
    await db.query("select public.rellano_set_residence('Calle Uno 1', 'Madrid', '28001', 'España', 'create', '')");
    const invitation = (await current()).invitation_code;
    await login(users[1]);
    const requestResult = await db.query(
      "select public.rellano_request_residence('Calle Uno 1', 'Madrid', '28001', 'España', $1) as status", [invitation]);
    assert.equal(requestResult.rows[0].status, 'pending');
    assert.equal(await current(), null);
    assert.equal((await db.query('select public.rellano_my_residence_request() as value')).rows[0].value.status, 'pending');
    await assert.rejects(db.query(
      "select public.rellano_request_residence('Calle Uno 1', 'Madrid', '28001', 'España', $1)", [invitation]));
    await login(users[0]);
    const status = (await db.query('select public.rellano_admin_election_status() as value')).rows[0].value;
    assert.equal(status.requests.length, 1);
    const requestId = status.requests[0].id;
    await db.query('select public.rellano_respond_residence_request($1, true)', [requestId]);
    await login(users[1]);
    assert.equal((await current()).admin_id, users[0]);
    assert.equal((await current()).invitation_code, null);
    await db.exec('reset role');
    await db.query("update public.rellano_buildings set admin_last_activity_at = now() - interval '31 days'");
    await db.query('insert into public.rellano_community_posts values ($1)', [users[0]]);
    await db.exec('set role authenticated');
    await login(users[0]);
    assert.equal((await db.query('select public.rellano_admin_election_status() as value')).rows[0].value.election, null);
    await login(users[2]);
    await assert.rejects(db.query('select public.rellano_respond_residence_request($1, true)', [requestId]));
    await db.exec('reset role');
  } finally {
    await db.close();
  }
});

test('90% means at least nine affirmative votes out of ten residents', {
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
    for (const filename of ['comunidades_vecinales_supabase.sql', 'comunidad_vecinal_gobernanza_migracion.sql']) {
      await db.exec(fs.readFileSync(path.join(__dirname, '..', filename), 'utf8'));
    }
    const users = Array.from({ length: 10 }, (_, n) => `00000000-0000-0000-0000-${String(n + 1).padStart(12, '0')}`);
    for (const id of users) {
      await db.query('insert into auth.users values ($1)', [id]);
      await db.query('insert into public.rellano_profiles values ($1::uuid, $1::text)', [id]);
    }
    const login = id => db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
    const current = async () => (await db.query('select public.rellano_my_residence() as value')).rows[0].value;
    const makeRequest = code => db.query(
      "select public.rellano_request_residence('Calle Uno 1', 'Madrid', '28001', 'España', $1)", [code]);
    await db.exec('set role authenticated');
    await login(users[0]);
    await db.query("select public.rellano_set_residence('Calle Uno 1', 'Madrid', '28001', 'España', 'create', '')");
    const code = (await current()).invitation_code;
    for (const id of users.slice(1)) {
      await login(id);
      await makeRequest(code);
      await login(users[0]);
      const requestId = (await db.query('select public.rellano_admin_election_status() as value')).rows[0].value.requests[0].id;
      await db.query('select public.rellano_respond_residence_request($1, true)', [requestId]);
    }
    await db.exec('reset role');
    await db.query("update public.rellano_buildings set admin_last_activity_at = now() - interval '31 days'");
    await db.exec('set role authenticated');
    const { election } = (await db.query('select public.rellano_admin_election_status() as value')).rows[0].value;
    assert.equal(election.candidate_id, null);
    assert.equal(election.required_votes, 9);
    const electionId = (await db.query('select public.rellano_start_admin_election($1) as id', [users[1]])).rows[0].id;
    for (const id of users.slice(0, 8)) {
      await login(id);
      await db.query('select public.rellano_vote_admin($1)', [electionId]);
    }
    await login(users[0]);
    assert.equal((await current()).admin_id, users[0]);
    await login(users[8]);
    await db.query('select public.rellano_vote_admin($1)', [electionId]);
    assert.equal((await current()).admin_id, users[1]);
    await login(users[1]);
    assert.notEqual((await current()).invitation_code, null);
    await login(users[0]);
    assert.equal((await current()).invitation_code, null);
    await db.exec('reset role');
  } finally {
    await db.close();
  }
});
