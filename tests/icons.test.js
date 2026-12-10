const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

test('manifest and page icons exist and are precached for offline use', async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const links = [...html.matchAll(/<link\s+rel="(?:icon|apple-touch-icon)"[^>]*href="([^"]+)"/g)]
    .map(match => match[1]);
  assert.equal(links.length, 2);

  const handlers = {};
  const cached = new Set();
  const context = vm.createContext({
    self: {
      addEventListener: (type, handler) => { handlers[type] = handler; },
      skipWaiting: () => {}
    },
    caches: {
      open: async () => ({ add: async url => { cached.add(new URL(url, 'https://example.test/app/').pathname); } })
    }
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), context);
  let installation;
  handlers.install({ waitUntil: promise => { installation = promise; } });
  await installation;

  for (const src of [...manifest.icons.map(icon => icon.src), ...links]) {
    assert.ok(fs.statSync(path.join(root, src)).isFile(), `${src} must exist`);
    assert.ok(cached.has(new URL(src, 'https://example.test/app/').pathname), `${src} must be precached`);
  }
});
