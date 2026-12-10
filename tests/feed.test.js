const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

test('sponsors appear after every three matching posts, including the last', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const code = html.slice(html.indexOf('    function renderPosts()'), html.indexOf('    // 4. Anuncios Locales'));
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
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const code = html.slice(html.indexOf('    const appShareText'), html.indexOf('    // Estado inicial de la aplicación'));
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
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const code = html.slice(html.indexOf('    function setFeedScope('), html.indexOf('    // Búsqueda en tiempo real'));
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
