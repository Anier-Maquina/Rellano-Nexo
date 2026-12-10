const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

test('settings link to the four public legal documents', () => {
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  for (const [file, title] of [
    ['privacidad.html', 'Política de Privacidad'],
    ['seguridad-datos.html', 'Seguridad de los Datos'],
    ['clasificacion-contenido.html', 'Clasificación de Contenido'],
    ['informacion-anuncios.html', 'Información de Anuncios']
  ]) {
    assert.ok(index.includes(`href="legal/${file}"`));
    const page = fs.readFileSync(path.join(root, 'legal', file), 'utf8');
    assert.ok(page.includes(`<h1>${title}</h1>`));
    assert.ok(page.includes('Borrador'));
  }
});

test('legal navigation cannot replace the offline app shell', async () => {
  const handlers = {};
  const store = new Map();
  let online = true;
  const context = vm.createContext({
    URL,
    self: {
      location: { href: 'https://example.test/sw.js', origin: 'https://example.test' },
      addEventListener: (type, handler) => { handlers[type] = handler; }
    },
    caches: {
      open: async () => ({
        put: async (key, response) => { store.set(typeof key === 'string' ? key : key.url, response); }
      }),
      match: async key => store.get(typeof key === 'string' ? key : key.url)
    },
    fetch: async request => {
      if (!online) throw new Error('offline');
      return { ok: true, url: request.url, clone() { return this; } };
    }
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), context);
  async function navigate(url) {
    let response;
    handlers.fetch({
      request: { method: 'GET', mode: 'navigate', url },
      respondWith: promise => { response = promise; }
    });
    const result = await response;
    await Promise.resolve();
    return result;
  }
  await navigate('https://example.test/');
  await navigate('https://example.test/legal/privacidad.html');
  assert.equal(store.get('./index.html').url, 'https://example.test/');
  online = false;
  assert.equal((await navigate('https://example.test/legal/privacidad.html')).url, 'https://example.test/legal/privacidad.html');
  assert.equal((await navigate('https://example.test/')).url, 'https://example.test/');
});
