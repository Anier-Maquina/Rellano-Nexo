const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

test('sponsors appear after every three matching posts, including the last', () => {
  const code = fs.readFileSync(path.join(__dirname, '..', 'src', 'social', 'feed.js'), 'utf8');
  const feed = { innerHTML: '' };
  const post = {
    id: 'p', author: 'Vecino', content: 'Hola', category: 'Aviso', avatar: '', role: '',
    time: '', likes: 0, likedNames: '', comments: []
  };
  const context = vm.createContext({
    document: { getElementById: () => feed },
    state: { searchQuery: '', posts: [] },
    escapeHtml: value => String(value),
    renderSponsoredSections() {}
  });

  vm.runInContext(code, context);
  for (const count of [1, 2, 3, 4, 6, 9]) {
    context.state.posts = Array.from({ length: count }, () => post);
    context.renderPosts();
    const items = [...feed.innerHTML.matchAll(/<article class=|<section class="sponsored-section/g)].map(match =>
      match[0].startsWith('<article') ? 'post' : 'sponsor');
    const expected = [];
    for (let i = 1; i <= count; i++) {
      expected.push('post');
      if (i % 3 === 0) expected.push('sponsor');
    }
    assert.deepEqual(items, expected);
  }
});

test('comments start collapsed, open on request, and posts render newest first', () => {
  const code = fs.readFileSync(path.join(__dirname, '..', 'src', 'social', 'feed.js'), 'utf8');
  const feed = { innerHTML: '', querySelectorAll: () => [] };
  const context = vm.createContext({
    document: { getElementById: () => feed },
    state: { searchQuery: '', posts: [
      { id: 'old', author: 'A', content: 'Antigua', category: 'Aviso', createdAt: '2026-01-01T10:00:00Z', images: [], comments: [] },
      { id: 'new', author: 'B', content: 'Reciente', category: 'Aviso', createdAt: '2026-01-02T10:00:00Z', images: [], comments: [{ author: 'Vecina', text: 'Comentario' }] }
    ] },
    escapeHtml: value => String(value),
    renderSponsoredSections() {},
    lucide: { createIcons() {} }
  });
  vm.runInContext(code, context);

  context.renderPosts();
  assert.ok(feed.innerHTML.indexOf('Reciente') < feed.innerHTML.indexOf('Antigua'));
  assert.match(feed.innerHTML, /id="comments-box-new" class="hidden"/);
  context.toggleComments('new');
  assert.match(feed.innerHTML, /id="comments-box-new" class="mt-3 pt-3 border-t border-slate-100 space-y-2\.5"/);
  assert.match(feed.innerHTML, /Comentario/);
});

test('community feed loads newest posts and persisted likes/comments', async () => {
  const code = fs.readFileSync(path.join(__dirname, '..', 'src', 'social', 'feed.js'), 'utf8');
  const elements = new Map();
  const document = {
    documentElement: { lang: 'es' },
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, { innerHTML: '', textContent: '', querySelectorAll: () => [] });
      return elements.get(id);
    }
  };
  const queries = [];
  const posts = [
    { id: 'post-new', author_id: 'me', body: 'Nueva', created_at: '2026-02-02T10:00:00Z', category: 'Evento', image_path: 'me/00000000-0000-0000-0000-000000000001.jpg', text_on_image: true },
    { id: 'post-old', author_id: 'neighbor', body: 'Anterior', created_at: '2026-02-01T10:00:00Z', category: 'Aviso', image_path: null, text_on_image: false }
  ];
  const likes = [{ post_id: 'post-new', user_id: 'me' }, { post_id: 'post-new', user_id: 'neighbor' }];
  const comments = [{ id: 'comment', post_id: 'post-new', author_id: 'neighbor', body: 'De acuerdo', created_at: '2026-02-02T11:00:00Z' }];
  const profiles = [
    { id: 'me', display_name: 'Yo', portal: 'Portal 1', avatar_path: null },
    { id: 'neighbor', display_name: 'Vecina', portal: 'Portal 2', avatar_path: null }
  ];
  const authClient = {
    rpc: async () => ({ data: 'community-id', error: null }),
    from(table) {
      queries.push(table);
      let orders = 0;
      const query = {
        select(fields) { queries.push([table, fields]); return this; },
        eq(field, value) { assert.deepEqual([field, value], ['visibility', 'community']); return this; },
        in() {
          if (table === 'rellano_feed_post_likes') return Promise.resolve({ data: likes, error: null });
          if (table === 'rellano_feed_comments') return this;
          return Promise.resolve({ data: profiles, error: null });
        },
        order(field, options) {
          orders++;
          if (table === 'rellano_feed_posts') {
            assert.deepEqual([field, options.ascending], [orders === 1 ? 'created_at' : 'id', false]);
            return this;
          }
          if (orders === 2) return Promise.resolve({ data: comments, error: null });
          return this;
        },
        async limit() { return { data: posts, error: null }; }
      };
      return query;
    },
    storage: {
      from(bucket) {
        assert.equal(bucket, 'rellano-feed-media');
        return {
          async createSignedUrls(paths, expiresIn) {
            assert.deepEqual(paths, ['me/00000000-0000-0000-0000-000000000001.jpg']);
            assert.equal(expiresIn, 3600);
            return { data: paths.map(path => ({ path, signedUrl: `https://signed.example/${path}`, error: null })), error: null };
          }
        };
      }
    }
  };
  const context = vm.createContext({
    document, authClient,
    state: { currentUser: { id: 'me', name: 'Yo', avatar: 'avatar', isLoggedIn: true }, searchQuery: '', posts: [] },
    escapeHtml: value => String(value),
    renderSponsoredSections() {},
    cmAvatar: () => 'default-avatar'
  });
  vm.runInContext(code, context);

  assert.equal(await context.loadCommunityFeed(), true);
  assert.deepEqual(Array.from(context.state.posts, post => post.id), ['post-new', 'post-old']);
  assert.deepEqual(Array.from(context.state.posts[0].images), ['https://signed.example/me/00000000-0000-0000-0000-000000000001.jpg']);
  assert.ok(queries.some(([table, fields]) => table === 'rellano_feed_posts' && fields.includes('image_path') && !fields.includes('image_data')));
  assert.equal(context.state.posts[0].likes, 2);
  assert.equal(context.state.posts[0].likedByMe, true);
  assert.equal(context.state.posts[0].comments[0].author, 'Vecina');
  assert.match(document.getElementById('community-feed-status').textContent, /2 publicaciones recientes/);
  assert.ok(queries.includes('rellano_feed_post_likes'));
  assert.ok(queries.includes('rellano_feed_comments'));
});

test('app sharing uses the native selector and leaves cancellation closed', async () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', 'app.js'), 'utf8');
  const code = app.slice(app.indexOf('    const appShareText'), app.indexOf('    // Estado inicial de la aplicación'));
  const elements = {
    'share-app-message': { value: '', focus() { this.focused = true; }, select() { this.selected = true; } },
    'share-app-status': { textContent: '' },
    'share-app-dialog': { opened: false, showModal() { this.opened = true; } }
  };
  let shared;
  const navigator = { async share(data) { shared = data; } };
  const context = vm.createContext({ navigator, document: { getElementById: id => elements[id] }, console: { error() {} } });
  vm.runInContext(code, context);

  await context.shareApp();
  assert.equal(shared.text, 'Únete a El Rellano. Una nueva red social para vecinos y amigos.');
  assert.equal(shared.url, 'https://rellano-nexo.netlify.app');
  assert.equal(elements['share-app-dialog'].opened, false);

  navigator.share = async () => { const error = new Error(); error.name = 'AbortError'; throw error; };
  await context.shareApp();
  assert.equal(elements['share-app-dialog'].opened, false);

  delete navigator.share;
  await context.shareApp();
  assert.equal(elements['share-app-dialog'].opened, true);
  assert.equal(elements['share-app-message'].value, `${shared.text}\n${shared.url}`);
  navigator.clipboard = { async writeText(text) { assert.equal(text, elements['share-app-message'].value); } };
  await context.copyAppShare();
  assert.equal(elements['share-app-status'].textContent, 'Mensaje copiado.');

  navigator.clipboard.writeText = async () => { throw new Error('denied'); };
  await context.copyAppShare();
  assert.equal(elements['share-app-message'].selected, true);
  assert.match(elements['share-app-status'].textContent, /No se pudo copiar/);

  elements['share-app-dialog'].opened = false;
  navigator.share = async () => { throw new Error('unsupported'); };
  await context.shareApp();
  assert.equal(elements['share-app-dialog'].opened, true);
});

test('feed scope switches between community and the empty group feed', () => {
  const code = fs.readFileSync(path.join(__dirname, '..', 'src', 'social', 'feed.js'), 'utf8');
  const elements = new Map();
  const document = { getElementById(id) {
    if (!elements.has(id)) elements.set(id, {
      hidden: false, attributes: {}, classList: { toggle(_name, hidden) { this.hidden = hidden; } },
      setAttribute(name, value) { this.attributes[name] = value; }
    });
    return elements.get(id);
  } };
  const tabs = [];
  const context = vm.createContext({ document, state: { feedScope: 'community' }, switchTab: tab => tabs.push(tab) });
  vm.runInContext(code, context);

  context.setFeedScope('public');
  assert.equal(context.state.feedScope, 'public');
  assert.equal(document.getElementById('feed-community-content').hidden, true);
  assert.equal(document.getElementById('feed-public-content').hidden, false);
  assert.equal(document.getElementById('scope-public').attributes['aria-pressed'], 'true');
  context.setFeedScope('community');
  assert.equal(document.getElementById('feed-community-content').hidden, false);
  assert.equal(document.getElementById('feed-public-content').hidden, true);
  assert.equal(document.getElementById('scope-community').attributes['aria-pressed'], 'true');
  context.setFeedScope('invalid');
  assert.deepEqual(tabs, ['inicio', 'inicio']);
});

test('public feed loads global public posts and offers connections to their authors', async () => {
  const code = fs.readFileSync(path.join(__dirname, '..', 'src', 'social', 'feed.js'), 'utf8');
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.textContent = ''; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    addEventListener(name, callback) { this[name] = callback; }
  }
  const elements = new Map();
  const document = {
    documentElement: { lang: 'es' },
    createElement: tag => new Element(tag),
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new Element('div'));
      return elements.get(id);
    }
  };
  const calls = [];
  const posts = [{ id: 'post', author_id: 'external', body: 'Aviso de otra comunidad', created_at: '2026-01-01T10:00:00Z' }];
  const authClient = {
    from(table) {
      const query = {
        select(value) { calls.push([table, 'select', value]); return this; },
        eq(field, value) { calls.push([table, 'eq', field, value]); return this; },
        order() { return this; },
        limit: async () => ({ data: posts, error: null }),
        in: async (field, values) => {
          calls.push([table, 'in', field, values]);
          return { data: [{ id: 'external', display_name: 'Vecina externa' }], error: null };
        }
      };
      return query;
    }
  };
  const context = vm.createContext({
    document, authClient,
    state: { currentUser: { id: 'me' } },
    console,
    friendshipWith: () => null,
    requestFriend: async () => {}
  });
  vm.runInContext(code, context);

  await context.loadPublicFeed();

  assert.ok(calls.some(call => call[0] === 'rellano_feed_posts' && call[1] === 'eq'
    && call[2] === 'visibility' && call[3] === 'public'));
  const status = document.getElementById('public-feed-status');
  assert.match(status.textContent, /1 publicaciones públicas/);
  const card = document.getElementById('public-feed-list').children[0];
  assert.equal(card.children[0].textContent, 'Vecina externa');
  assert.equal(card.children[2].textContent, 'Aviso de otra comunidad');
  assert.equal(card.children[3].textContent, 'Añadir amigo');
});
