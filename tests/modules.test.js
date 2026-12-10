const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

test('all local application scripts exist and are precached with their exact URLs', async () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script\s+src="(src\/[^"]+)"/g)].map(match => match[1]);
  assert.ok(scripts.length > 0);

  const handlers = {};
  const cached = new Set();
  const context = vm.createContext({
    self: {
      addEventListener: (type, handler) => { handlers[type] = handler; },
      skipWaiting: () => {}
    },
    caches: {
      open: async () => ({
        add: async url => { cached.add(new URL(url, 'https://example.test/app/').href); }
      })
    }
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), context);
  let installation;
  handlers.install({ waitUntil: promise => { installation = promise; } });
  await installation;

  for (const script of scripts) {
    const url = new URL(script, 'https://example.test/app/');
    assert.ok(fs.statSync(path.join(root, url.pathname.slice('/app/'.length))).isFile(), `${script} must exist`);
    assert.ok(cached.has(url.href), `${script} must be precached`);
  }
});
