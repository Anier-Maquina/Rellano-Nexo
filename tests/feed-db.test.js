const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('dual feed enforces membership, accepted connections and blocking', {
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
      create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
      grant usage on schema auth to authenticated;
      create schema storage;
      create table storage.buckets (
        id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]
      );
      create table storage.objects (bucket_id text, name text);
      alter table storage.objects enable row level security;
      grant select, insert, delete on storage.objects to authenticated;
      create function storage.foldername(text) returns text[] language sql immutable
        as $$ select string_to_array($1, '/') $$;
    `);
    for (const filename of ['trastero_supabase.sql', 'comunidad_supabase.sql', 'comunidad_documentos_migracion.sql',
      'grupos_interes_supabase.sql', 'comunidades_vecinales_supabase.sql', 'feed_dual_supabase.sql',
      'feed_interacciones_migracion.sql']) {
      await db.exec(fs.readFileSync(path.join(__dirname, '..', filename), 'utf8'));
    }

    const users = [1, 2, 3, 4, 5, 6, 7].map(n => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`);
    for (const [index, id] of users.entries()) {
      await db.query('insert into auth.users values ($1)', [id]);
      await db.query('insert into public.rellano_profiles (id, display_name) values ($1, $2)', [id, 'Vecino ' + index]);
    }
    for (const [from, to, status] of [[0, 1, 'accepted'], [2, 1, 'accepted'], [2, 3, 'accepted'], [0, 4, 'pending'], [1, 6, 'accepted']]) {
      await db.query('insert into public.rellano_friendships (requester_id, addressee_id, status) values ($1,$2,$3)', [users[from], users[to], status]);
    }
    await db.query(`insert into public.rellano_community_posts
      (author_id, author_name, kind, title, body, recipient_ids)
      values ($1, 'Vecino', 'circular', 'Antigua', 'Circular anterior', null),
             ($1, 'Vecino', 'incident', 'Dirigida', 'Incidencia anterior', array[$2::uuid])`,
    [users[3], users[2]]);
    const login = id => db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
    const address = (street, action, code = '') => db.query(
      "select public.rellano_set_residence($1, 'Madrid', '28001', 'España', $2, $3)", [street, action, code]);
    const residence = async () => (await db.query('select public.rellano_my_residence() as value')).rows[0].value;
    const publish = (visibility, body, community = null) => db.query(
      'insert into public.rellano_feed_posts (visibility, body, community_id) values ($1,$2,$3) returning id, author_id',
      [visibility, body, community]);
    const bodies = async mode => (await db.query(
      'select body from public.rellano_feed_posts where visibility = $1 order by body', [mode])).rows.map(row => row.body);

    await db.exec('set role authenticated');
    await login(users[0]);
    assert.deepEqual((await db.query('select title from public.rellano_community_posts order by title')).rows.map(row => row.title), ['Antigua']);
    await address('Calle Uno 1', 'create');
    const buildingA = await residence();
    await publish('public', 'publico-a');
    const imagePath = `${users[0]}/00000000-0000-0000-0000-000000000001.jpg`;
    await assert.rejects(db.query(
      `insert into public.rellano_feed_posts (visibility, body, community_id, image_path)
       values ('community', 'Foto sin subir', $1, $2)`,
      [buildingA.building_id, imagePath]));
    await assert.rejects(db.query(
      `insert into public.rellano_feed_posts (visibility, body, community_id, text_on_image)
       values ('community', 'Texto sin foto', $1, true)`,
      [buildingA.building_id]));
    await db.query('insert into storage.objects (bucket_id, name) values ($1, $2)', ['rellano-feed-media', imagePath]);
    const imagePost = (await db.query(
      `insert into public.rellano_feed_posts (visibility, body, community_id, image_path)
       values ('community', 'foto vecinal', $1, $2) returning id`,
      [buildingA.building_id, imagePath])).rows[0];
    assert.ok(imagePost.id);
    assert.equal((await db.query(
      'delete from storage.objects where bucket_id = $1 and name = $2 returning name',
      ['rellano-feed-media', imagePath])).rows.length, 0);
    const communityPost = (await publish('community', 'privado-a', buildingA.building_id)).rows[0];
    await db.query('insert into public.rellano_feed_post_likes (post_id) values ($1)', [communityPost.id]);
    await db.query('insert into public.rellano_feed_comments (post_id, body) values ($1, $2)', [communityPost.id, 'Comentario persistente']);
    await login(users[1]);
    await address('Calle Uno 1', 'join', buildingA.invitation_code);
    assert.equal((await db.query(
      'select name from storage.objects where bucket_id = $1 and name = $2',
      ['rellano-feed-media', imagePath])).rows[0].name, imagePath);
    await publish('public', 'publico-b');
    await publish('community', 'privado-b', buildingA.building_id);
    assert.equal((await db.query(
      'select user_id from public.rellano_feed_post_likes where post_id = $1', [communityPost.id])).rows[0].user_id, users[0]);
    assert.equal((await db.query(
      'select body from public.rellano_feed_comments where post_id = $1 order by created_at, id', [communityPost.id])).rows[0].body,
    'Comentario persistente');
    assert.equal((await db.query(
      'delete from public.rellano_feed_post_likes where post_id = $1 and user_id = $2 returning post_id',
      [communityPost.id, users[0]])).rows.length, 0);
    await login(users[2]);
    await address('Calle Dos 2', 'create');
    const buildingB = await residence();
    await publish('public', 'publico-c');
    await publish('community', 'privado-c', buildingB.building_id);
    assert.equal((await db.query(
      'select post_id from public.rellano_feed_post_likes where post_id = $1', [communityPost.id])).rows.length, 0);
    for (const index of [3, 4, 5]) {
      await login(users[index]);
      await publish('public', `publico-${String.fromCharCode(97 + index)}`);
    }
    await assert.rejects(publish('community', 'sin-comunidad', buildingA.building_id));
    await assert.rejects(db.query(
      'insert into public.rellano_feed_posts (author_id, visibility, body) values ($1, $2, $3)',
      [users[0], 'public', 'autor falso']));
    await login(users[6]);
    await address('Calle Tres 3', 'create');
    await publish('community', 'privado-g', (await residence()).building_id);

    await login(users[0]);
    assert.equal((await db.query(
      'select user_id from public.rellano_feed_post_likes where post_id = $1', [communityPost.id])).rows[0].user_id, users[0]);
    assert.equal((await db.query(
      'select body from public.rellano_feed_comments where post_id = $1', [communityPost.id])).rows[0].body,
    'Comentario persistente');
    assert.deepEqual(await bodies('public'), [
      'publico-a', 'publico-b', 'publico-c', 'publico-d', 'publico-e', 'publico-f'
    ]);
    assert.deepEqual(await bodies('community'), ['foto vecinal', 'privado-a', 'privado-b']);
    const authors = (await db.query('select public.rellano_feed_public_authors() as id')).rows.map(row => row.id);
    assert.equal(authors.includes(users[6]), false);
    assert.equal((await db.query('select * from public.rellano_friendships')).rows.length, 2);
    await assert.rejects(publish('community', 'otra-comunidad', buildingB.building_id));
    await assert.rejects(publish('public', 'otra-comunidad-publica', buildingB.building_id));
    await assert.rejects(db.query('select public.rellano_feed_pair_blocked($1, $2)', [users[1], users[2]]));
    await assert.rejects(db.query('update public.rellano_feed_posts set visibility = $1 where body = $2', ['public', 'privado-a']));
    assert.equal((await db.query("update public.rellano_feed_posts set body = 'ajeno' where body = 'publico-b' returning id")).rows.length, 0);
    await publish('public', 'temporal');
    assert.equal((await db.query("update public.rellano_feed_posts set body = 'editado' where body = 'temporal' returning id")).rows.length, 1);
    assert.equal((await db.query("delete from public.rellano_feed_posts where body = 'editado' returning id")).rows.length, 1);
    await db.exec('set enable_seqscan = off');
    const plan = (await db.query("explain select id from public.rellano_feed_posts where visibility = 'community' order by created_at desc, id desc limit 10")).rows;
    assert.match(plan.map(row => row['QUERY PLAN']).join('\n'), /rellano_feed_community_created/);
    await db.exec('reset enable_seqscan');
    await db.exec('reset role');
    await db.query("update public.rellano_friendships set status = 'pending' where requester_id = $1 and addressee_id = $2", [users[0], users[1]]);
    await db.exec('set role authenticated');
    assert.deepEqual(await bodies('public'), [
      'publico-a', 'publico-b', 'publico-c', 'publico-d', 'publico-e', 'publico-f'
    ]);
    await db.exec('reset role');
    await db.query("update public.rellano_friendships set status = 'accepted' where requester_id = $1 and addressee_id = $2", [users[0], users[1]]);
    await db.exec('set role authenticated');

    // Moderación puede instalarse después del feed.
    await db.exec('reset role');
    await db.exec(fs.readFileSync(path.join(__dirname, '..', 'moderacion_supabase.sql'), 'utf8'));
    await db.query('insert into public.rellano_user_blocks values ($1, $2)', [users[0], users[1]]);
    await db.exec('set role authenticated');
    assert.deepEqual(await bodies('public'), [
      'publico-a', 'publico-c', 'publico-d', 'publico-e', 'publico-f'
    ]);
    assert.deepEqual(await bodies('community'), ['foto vecinal', 'privado-a']);
    await db.exec('reset role');
    await db.query('delete from public.rellano_user_blocks');
    await db.query('insert into public.rellano_user_blocks values ($1, $2)', [users[1], users[2]]);
    await db.exec('set role authenticated');
    assert.deepEqual(await bodies('public'), [
      'publico-a', 'publico-b', 'publico-c', 'publico-d', 'publico-e', 'publico-f'
    ]);

    await login(users[1]);
    await address('Calle Dos 2', 'join', buildingB.invitation_code);
    assert.deepEqual(await bodies('community'), []);
    await db.exec('reset role');
    await db.query('delete from public.rellano_user_blocks');
    await db.exec('set role authenticated');
    assert.deepEqual(await bodies('community'), ['privado-c']);
    await db.exec('reset role; set role anon');
    await assert.rejects(db.query('select * from public.rellano_feed_posts'));
  } finally {
    await db.close();
  }
});
