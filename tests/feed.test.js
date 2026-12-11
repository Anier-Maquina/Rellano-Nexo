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
