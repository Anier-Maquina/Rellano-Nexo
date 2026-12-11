const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function setup({ removeResult = { data: [{ name: 'a/file.pdf' }], error: null }, expired = [] } = {}) {
  const log = [];
  const saved = [];
  const state = { currentUser: { id: 'me', isLoggedIn: true }, chats: [] };
  const context = vm.createContext({
    Blob, URL, console, state,
    lucide: { createIcons() {} },
    renderChats() {},
    mergeMessages() {},
    showToast: text => log.push('toast:' + text),
    requireDemoLogin: () => true,
    authClient: {
      storage: {
        from: () => ({
          download: async name => { log.push('download:' + name); return { data: new Blob(['x']), error: null }; },
          remove: async names => { log.push('remove:' + names[0]); return removeResult; }
        })
      },
      rpc: async (name, args) => {
        if (name === 'rellano_expire_attachments') { log.push('rpc:' + name); return { data: expired.splice(0), error: null }; }
        log.push('rpc:' + name + ':' + args.p_message);
        return { data: '2026-01-01T00:00:00Z', error: null };
      },
      from: () => ({
        select() { return this; },
        in() { return this; },
        or: async () => ({ data: [{ id: 7, attachment_opened_at: '2026-02-02T00:00:00Z' }], error: null })
      })
    }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'messaging', 'attachments.js'), 'utf8'), context);
  context.saveBlobToDevice = (blob, name) => saved.push(name);
  return { context, state, log, saved };
}

const incoming = extra => ({ type: 'ephemeral', from: 'them', remoteMessageId: 7, kind: 'document', fileName: 'plano.pdf', path: 'a/file.pdf', openedAt: null, ...extra });

test('opening an attachment downloads it, deletes the stored file and then closes it in the database', async () => {
  const { context, state, log, saved } = setup();
  const message = incoming();
  state.chats = [{ messages: [message] }];
  await context.openEphemeralAttachment(7);
  assert.deepEqual(log, ['download:a/file.pdf', 'remove:a/file.pdf', 'rpc:rellano_finish_attachment:7']);
  assert.deepEqual(saved, ['plano.pdf']);
  assert.equal(message.path, null);
  assert.ok(message.openedAt);
});

test('the attachment stays available when the stored file could not be removed', async () => {
  const { context, state, log } = setup({ removeResult: { data: [], error: null } });
  const message = incoming();
  state.chats = [{ messages: [message] }];
  await context.openEphemeralAttachment(7);
  assert.ok(!log.some(entry => entry.startsWith('rpc:')));
  assert.equal(message.openedAt, null);
  assert.equal(message.path, 'a/file.pdf');
});

test('contacts and locations are saved on the device without touching storage', async () => {
  const { context, state, log, saved } = setup();
  const contact = incoming({ remoteMessageId: 8, kind: 'contact', path: null, data: { name: 'Ana, Pérez' } });
  state.chats = [{ messages: [contact] }];
  await context.openEphemeralAttachment(8);
  assert.deepEqual(saved, ['contacto.vcf']);
  assert.deepEqual(log, ['rpc:rellano_finish_attachment:8']);
  assert.equal(contact.data, null);
});

test('the sender cannot open their own attachment and learns when the recipient opened it', async () => {
  const { context, state, log } = setup();
  const own = incoming({ from: 'me' });
  state.chats = [{ messages: [own] }];
  await context.openEphemeralAttachment(7);
  assert.deepEqual(log, []);
  assert.equal(await context.refreshAttachmentStates(), true);
  assert.ok(own.openedAt);
  assert.equal(own.path, null);
  assert.equal(vm.runInContext('ephemeralNotice', context), 'Por seguridad, esto se descargó en su móvil y no existe registro en la web.');
});

test('voice notes are played from storage without being downloaded or deleted', async () => {
  const { context, state, log, saved } = setup();
  const voice = incoming({ remoteMessageId: 11, kind: 'voice', path: 'a/nota.webm', fileName: null, data: { duration: 4 } });
  state.chats = [{ messages: [voice] }];
  await context.openEphemeralAttachment(11);
  assert.deepEqual(log, []);
  await context.loadVoiceNote(11);
  assert.deepEqual(log, ['download:a/nota.webm']);
  assert.ok(voice.audioUrl);
  assert.deepEqual(saved, []);
  assert.equal(voice.openedAt, null);
});

test('attachments expired after 7 days are deleted from storage and cannot be opened', async () => {
  const { context, state, log } = setup({ expired: ['a/old.mp4'] });
  state.chats = [{ messages: [incoming({ kind: 'video', path: 'a/old.mp4', fileName: 'old.mp4' })] }];
  await context.refreshAttachmentStates();
  assert.deepEqual(log.slice(0, 3), ['rpc:rellano_expire_attachments', 'remove:a/old.mp4', 'rpc:rellano_expire_attachments']);
  const expired = incoming({ remoteMessageId: 9, kind: 'photo', expiredAt: '2026-03-01T00:00:00Z' });
  state.chats = [{ messages: [expired] }];
  log.length = 0;
  await context.openEphemeralAttachment(9);
  assert.deepEqual(log, []);
});
