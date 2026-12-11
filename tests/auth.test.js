const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function setup(url, overrides = {}) {
  const elements = new Map();
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, {
        value: '', textContent: '', hidden: false,
        classList: { add() {}, remove() {}, toggle() {} },
        setAttribute() {}, focus() { this.focused = true; }
      });
      return elements.get(id);
    }
  };
  const calls = [];
  let listener;
  const auth = {
    onAuthStateChange(callback) { listener = callback; },
    async setSession(tokens) { calls.push(['setSession', tokens]); listener('SIGNED_IN'); return { data: { session: {} }, error: null }; },
    async exchangeCodeForSession(code) { calls.push(['exchangeCodeForSession', code]); return { data: { session: {} }, error: null }; },
    async getUser() { return { data: { user: { email_confirmed_at: '2026-01-01' } }, error: null }; },
    async signOut(options) { calls.push(['signOut', options]); listener('SIGNED_OUT'); return { error: null }; },
    async getSession() { calls.push(['getSession']); return { data: { session: null }, error: null }; },
    async signUp(options) { calls.push(['signUp', options]); return { data: { user: {}, session: null }, error: null }; },
    async signInWithOAuth(options) { calls.push(['signInWithOAuth', options]); return { error: null }; },
    ...overrides
  };
  const code = fs.readFileSync(path.join(__dirname, '..', 'src', 'auth', 'authentication.js'), 'utf8');
  const location = new URL(url);
  const context = vm.createContext({
    document, location, URL, URLSearchParams, console: { error() {} },
    history: { replaceState(_state, _title, value) { calls.push(['replaceState', value]); } },
    window: { supabase: { createClient(_url, _key, options) { calls.push(['createClient', options]); return { auth }; } }, location: { reload() {} } },
    state: { currentUser: { isLoggedIn: false } },
    switchTab(tab) { calls.push(['switchTab', tab]); },
    lucide: { createIcons() {} },
    setTimeout,
    renderAll() {}
  });
  vm.runInContext(code, context);
  return { context, document, calls };
}

test('confirmed email keeps the session and opens the main panel', async () => {
  const { context, document, calls } = setup('https://example.test/?rellano_confirm=signup#access_token=secret&refresh_token=refresh&type=signup', {
    async getSession() { return { data: { session: { user: {} } }, error: null }; },
    async getUser() { return { data: { user: { id: 'u1', email: 'vecina@example.test', email_confirmed_at: '2026-01-01', user_metadata: {} } }, error: null }; }
  });
  await context.initAuth();
  assert.equal(context.state.currentUser.isLoggedIn, true);
  assert.deepEqual(calls.find(call => call[0] === 'switchTab'), ['switchTab', 'inicio']);
  assert.equal(calls.some(call => call[0] === 'signOut'), false);
  assert.equal(calls.find(call => call[0] === 'createClient')[1].auth.detectSessionInUrl, false);
  assert.equal(calls.find(call => call[0] === 'replaceState')[1], '/');
  assert.notEqual(document.getElementById('auth-status').textContent, 'No se pudo completar la verificación. Comprueba el enlace e inicia sesión o vuelve a intentarlo.');
});

test('confirmation code is exchanged before showing success', async () => {
  const { context, document, calls } = setup('https://example.test/?rellano_confirm=signup&code=valid');
  await context.initAuth();
  assert.equal(calls.find(call => call[0] === 'exchangeCodeForSession')[1], 'valid');
});

test('expired or failed confirmation never reports success or opens an existing session', async () => {
  for (const [url, overrides] of [
    ['https://example.test/?rellano_confirm=signup#error=access_denied', {}],
    ['https://example.test/?rellano_confirm=signup&code=bad', {
      async exchangeCodeForSession() { return { data: { session: null }, error: new Error('invalid code') }; }
    }],
    ['https://example.test/?rellano_confirm=signup#access_token=a&refresh_token=b&type=signup', {
      async getUser() { return { data: { user: { email_confirmed_at: null } }, error: null }; }
    }]
  ]) {
    const { context, document, calls } = setup(url, overrides);
    await context.initAuth();
    assert.match(document.getElementById('auth-status').textContent, /No se pudo completar la verificación/);
    assert.equal(context.state.currentUser.isLoggedIn, false);
    assert.equal(calls.some(call => call[0] === 'getSession'), false);
  }
});

test('signup requests the confirmation redirect and normal startup retains session behavior', async () => {
  const { context, document, calls } = setup('https://example.test/app/index.html');
  await context.initAuth();
  assert.equal(calls.some(call => call[0] === 'getSession'), true);
  context.setAuthMode('signup');
  for (const [id, value] of Object.entries({ 'auth-email': 'a@example.test', 'auth-pass': 'password', 'auth-pass2': 'password' })) document.getElementById(id).value = value;
  await context.handleAuthSubmit({ preventDefault() {} });
  const signUp = calls.find(call => call[0] === 'signUp')[1];
  assert.equal(signUp.options.emailRedirectTo, 'https://example.test/app/index.html?rellano_confirm=signup');
  assert.deepEqual(Object.keys(signUp.options.data).sort(), ['origen', 'tipo_cuenta']);
  assert.match(document.getElementById('auth-status').textContent, /correo de verificación/);
  assert.equal(document.getElementById('auth-google-btn').textContent, 'Crear cuenta con Google');
});

test('signup rejects mismatched passwords before calling Supabase', async () => {
  const { context, document, calls } = setup('https://example.test/');
  await context.initAuth();
  context.setAuthMode('signup');
  for (const [id, value] of Object.entries({ 'auth-pass': 'password', 'auth-pass2': 'other-pass' })) document.getElementById(id).value = value;
  await context.handleAuthSubmit({ preventDefault() {} });
  assert.equal(calls.some(call => call[0] === 'signUp'), false);
  assert.match(document.getElementById('auth-status').textContent, /no coinciden/);
});
test('Google login returns to the app URL it started from', async () => {
  const { context, calls } = setup('https://nexo.example.test/index.html');
  await context.initAuth();
  await context.signInWithGoogle();
  const options = calls.find(call => call[0] === 'signInWithOAuth')[1];
  assert.equal(options.provider, 'google');
  assert.equal(options.options.redirectTo, 'https://nexo.example.test/index.html');
});
