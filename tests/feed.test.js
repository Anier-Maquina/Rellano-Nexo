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
