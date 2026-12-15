const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function setup() {
  const elements = new Map();
  class Element {
    constructor(tag = 'div') {
      this.tag = tag;
      this.children = [];
      this.textContent = '';
      this.value = '';
      this.dataset = {};
      this.classList = { toggle() {}, add() {}, remove() {} };
    }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    setAttribute() {}
    removeAttribute() {}
    addEventListener(event, callback) { this[event] = callback; }
    reset() {}
  }
  const document = {
    documentElement: { lang: 'es' },
    createElement: tag => new Element(tag),
    createTextNode: text => ({ textContent: text }),
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new Element());
      return elements.get(id);
    }
  };
  const calls = [];
  const context = vm.createContext({
    document, console, window: { isSecureContext: true },
    crypto: { randomUUID: () => 'unique-id' },
    state: { currentUser: { id: 'me', name: 'Yo', isLoggedIn: true }, neighbors: [], chats: [] },
    requireDemoLogin: () => true,
    showToast() {},
    authClient: {
      storage: { from: () => ({ upload: async () => ({ error: null }) }) },
      rpc: async (name, args) => { calls.push({ name, args }); return { error: null }; }
    }
  });
  for (const file of ['social/community-state.js', 'messaging/direct-messages.js', 'social/social.js', 'community/board.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', file), 'utf8'), context);
  }
  vm.runInContext('refreshCommunity = async () => {}; refreshMessages = async () => {};', context);
  const community = vm.runInContext('community', context);
  document.getElementById('cm-doc-file').files = [{ name: 'acta.pdf', size: 50 }];
  document.getElementById('cm-doc-category').value = 'acta';
  document.getElementById('cm-doc-title').value = 'Acta';
  community.contactsReady = true;
  return { context, community, document, calls };
}

test('uploads selected contacts privately and no contacts publicly', async () => {
  const { context, community, calls } = setup();
  context.state.neighbors = [{ remoteId: 'friend', name: 'Vecina', avatar: 'avatar' }];
  community.docRecipients.add('friend');
  await context.publishCommunityDocument({ preventDefault() {} });
  assert.deepEqual(Array.from(calls[0].args.p_recipient_ids), ['friend']);
  assert.equal(community.docRecipients.size, 0);
  await context.publishCommunityDocument({ preventDefault() {} });
  assert.deepEqual(Array.from(calls[1].args.p_recipient_ids), []);
});

test('does not accidentally publish publicly when selected contacts disappear', async () => {
  const { context, community, document, calls } = setup();
  community.docRecipients.add('friend');
  context.renderDocumentRecipients();
  await context.publishCommunityDocument({ preventDefault() {} });
  assert.equal(community.docRecipients.has('friend'), true);
  assert.match(document.getElementById('cm-doc-error').textContent, /ya no están disponibles/);
  assert.equal(calls.length, 0);
});

test('board combines visible posts and documents, with removal only for the author', () => {
  const { context, community, document } = setup();
  community.posts = [
    { kind: 'incident', title: 'Incidencia', body: 'Detalle', author_id: 'me', author_name: 'Yo', recipient_ids: ['friend'], created_at: '2026-01-02T00:00:00Z' },
    { kind: 'certificate', title: 'Certificado', body: 'Detalle', author_id: 'me', author_name: 'Yo', recipient_ids: ['friend'], created_at: '2026-01-03T00:00:00Z' }
  ];
  community.docs = [{ title: 'Acta', category: 'acta', author_id: 'me', author_name: 'Yo', created_at: '2026-01-01T00:00:00Z' }];
  document.getElementById('cm-doc-filter').value = 'all';
  context.renderCommunityBoard();
  const cards = document.getElementById('cm-board-list').children;
  assert.deepEqual(cards.map((card, index) => index === 2 ? card.children[0].children[1].textContent : card.children[1].textContent), ['Certificado', 'Incidencia', 'Acta']);
  assert.equal(cards[2].children[1].children.some(button => button.textContent === 'Eliminar'), true);
  const otherCard = context.documentCard({ ...community.docs[0], author_id: 'friend' });
  assert.equal(otherCard.children[1].children.some(button => button.textContent === 'Eliminar'), false);
});

test('only group administrators see pending requests and can accept or remove them', () => {
  const { context, document } = setup();
  const groups = vm.runInContext('interestGroups', context);
  const community = vm.runInContext('community', context);
  community.profiles.set('neighbor', { display_name: 'Vecina' });
  groups.groups = [{ id: 'group', owner_id: 'me', name: 'Lectura', description: 'Libros' }];
  groups.members = [{ group_id: 'group', user_id: 'neighbor', status: 'pending' }];
  groups.mineOnly = true;
  context.renderInterestGroups();
  const adminCard = document.getElementById('interest-groups').children[0];
  const requestsButton = adminCard.children.find(child => child.textContent.startsWith('Solicitudes de entrada'));
  assert.ok(requestsButton);
  requestsButton.click();
  const updatedAdminCard = document.getElementById('interest-groups').children[0];
  const requestList = updatedAdminCard.children.find(child => child.className === 'space-y-2');
  assert.ok(requestList);
  const request = requestList.children[0];
  assert.equal(request.children[0].tag, 'img');
  assert.equal(request.children[1].textContent, 'Vecina');
  assert.deepEqual(request.children.slice(2).map(button => button.textContent), ['Aceptar', 'Eliminar']);
  groups.mineOnly = false;
  context.state.currentUser.id = 'neighbor';
  context.renderInterestGroups();
  const memberCard = document.getElementById('interest-groups').children[0];
  assert.ok(memberCard.children.some(child => child.textContent === 'Solicitud pendiente de aprobación'));
  assert.ok(!memberCard.children.some(child => child.textContent === 'Solicitudes de entrada'));
});

test('accepted friends always have a direct chat contact', async () => {
  const { context, community } = setup();
  context.renderSocial = () => {};
  context.renderDocumentRecipients = () => {};
  context.authClient.from = table => ({
    select() { return this; },
    order() { return this; },
    async limit() {
      return table === 'rellano_profiles'
        ? { data: [{ id: 'friend', display_name: 'Vecina', portal: 'A', avatar_path: null }], error: null }
        : { data: [{ requester_id: 'me', addressee_id: 'friend', status: 'accepted' }], error: null };
    }
  });
  await context.refreshSocial();
  assert.equal(context.state.chats.length, 1);
  assert.equal(context.state.chats[0].id, 'u-friend');
  assert.equal(context.state.chats[0].name, 'Vecina');
  assert.deepEqual(Array.from(community.friendships, friendship => friendship.status), ['accepted']);
});

test('new chat groups can select either neighbors or existing chat contacts', async () => {
  const { context, document } = setup();
  document.addEventListener = () => {};
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'messaging', 'chat-ui.js'), 'utf8'), context);
  context.state.neighbors = [{ remoteId: 'neighbor-id', name: 'Vecina', avatar: 'neighbor-avatar' }];
  context.state.chats = [
    { id: 'u-contact', remoteId: 'contact-id', name: 'Contacto', avatar: 'contact-avatar' },
    { id: 'group-existing', isGroup: true, name: 'Grupo existente' }
  ];

  context.setNewGroupSource('neighbors');
  const neighborCheckbox = document.getElementById('new-group-members').children[0].children[0];
  assert.equal(neighborCheckbox.value, 'neighbor-id');
  context.setNewGroupSource('contacts');
  const contactCheckbox = document.getElementById('new-group-members').children[0].children[0];
  assert.equal(contactCheckbox.value, 'contact-id');

  document.getElementById('new-group-name').value = 'Grupo nuevo';
  document.querySelectorAll = () => [contactCheckbox];
  document.getElementById('new-group-dialog').close = () => {};
  document.getElementById('chat-input').focus = () => {};
  context.renderChats = () => {};
  context.lucide = { createIcons() {} };
  await context.createChatGroup({ preventDefault() {} });
  const created = context.state.chats.find(chat => chat.name === 'Grupo nuevo');
  assert.deepEqual(Array.from(created.participants), ['Contacto', 'Yo']);
});

test('direct chats cannot be cleared or removed', () => {
  const { context } = setup();
  context.document.addEventListener = () => {};
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'messaging', 'chat-ui.js'), 'utf8'), context);
  const chat = { id: 'u-friend', remoteId: 'friend', messages: [{ text: 'Hola' }] };
  context.state.chats = [chat];
  context.state.activeChatId = chat.id;
  context.closeChatMenus = () => {};
  context.renderChats = () => {};
  context.showChatList = () => {};
  context.confirm = () => true;
  context.clearActiveChat();
  context.deleteActiveChat();
  assert.deepEqual(chat.messages.map(message => message.text), ['Hola']);
  assert.deepEqual(context.state.chats, [chat]);
});

test('message history loads every page in chronological order', async () => {
  const { context, community } = setup();
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'messaging', 'direct-messages.js'), 'utf8'), context);
  const orderedRows = Array.from({ length: 501 }, (_, index) => {
    const id = 501 - index;
    return { id, sender_id: 'friend', recipient_id: 'me', body: `Mensaje ${id}`, created_at: new Date(id * 1000).toISOString(), read_at: null };
  });
  const cursors = [];
  context.authClient.rpc = async name => name === 'rellano_block_relations'
    ? { data: [], error: null }
    : { error: null };
  context.authClient.from = () => ({
    select() { return this; },
    order() { return this; },
    lt(field, value) {
      assert.equal(field, 'id');
      cursors.push(value);
      return this;
    },
    async limit(size) {
      const start = cursors.length ? 500 : 0;
      return { data: orderedRows.slice(start, start + size), error: null };
    }
  });
  context.refreshAttachmentStates = async () => false;
  await context.refreshMessages();
  const messages = context.state.chats[0].messages;
  assert.deepEqual(cursors, [2]);
  assert.equal(messages.length, 501);
  assert.equal(messages[0].text, 'Mensaje 1');
  assert.equal(messages[messages.length - 1].text, 'Mensaje 501');
  assert.equal(community.messagesLoaded, true);
});

test('group panel: non-members can view or join, only approved members can post, admin sets privacy', () => {
  const { context, document, calls } = setup();
  const groups = vm.runInContext('interestGroups', context);
  const detail = vm.runInContext('groupDetail', context);
  groups.groups = [{ id: 'group', owner_id: 'owner', name: 'Lectura', description: 'Libros', is_private: true }];
  groups.members = [];
  detail.id = 'group';
  context.renderInterestGroups();
  const labels = () => document.getElementById('group-detail-actions').children.map(button => button.textContent);
  assert.deepEqual(labels(), ['Ver grupo', 'Unirse al grupo']);
  assert.equal(document.getElementById('group-composer-submit').disabled, true);
  detail.viewing = true;
  context.renderGroupDetail();
  assert.match(document.getElementById('group-detail-body').children[0].textContent, /privado/);

  groups.members = [{ group_id: 'group', user_id: 'me', status: 'pending' }];
  context.renderGroupDetail();
  assert.equal(document.getElementById('group-detail-actions').children[1].disabled, true);
  assert.equal(document.getElementById('group-composer-submit').disabled, true);

  groups.members = [{ group_id: 'group', user_id: 'me', status: 'accepted' }];
  context.renderGroupDetail();
  assert.equal(document.getElementById('group-composer-submit').disabled, false);
  assert.deepEqual(labels(), []);

  groups.groups[0].owner_id = 'me';
  context.renderGroupDetail();
  assert.deepEqual(labels(), ['Hacer público']);
});

test('group creation and responses call the corresponding authenticated actions', async () => {
  const { context, document, calls } = setup();
  const groups = vm.runInContext('interestGroups', context);
  context.authClient.from = () => ({
    select() { return this; }, order() { return this; }, async limit() { return { data: [], error: null }; }
  });

  document.getElementById('interest-name').value = 'Lectura';
  document.getElementById('interest-description').value = 'Compartir libros';
  groups.photo = 'data:image/jpeg;base64,AAAA';
  await context.createInterestGroup({ preventDefault() {} });
  assert.equal(calls[0].args.p_photo, 'data:image/jpeg;base64,AAAA');
  assert.equal(groups.photo, null);
  calls.length = 0;
  await context.createInterestGroup({ preventDefault() {} });
  await context.respondInterestGroup('group', 'neighbor', false);
  assert.equal(calls[0].name, 'rellano_create_interest_group');
  assert.equal(calls[0].args.p_description, 'Compartir libros');
  assert.equal(calls[1].name, 'rellano_respond_interest_group');
  assert.equal(calls[1].args.p_accept, false);
});

test('residence must be checked before requesting access and invalid invitations remain errors', async () => {
  const { context, document, calls } = setup();
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'community', 'residence.js'), 'utf8'), context);
  document.getElementById('residence-form').reportValidity = () => true;
  for (const [field, value] of Object.entries({ street: 'Calle Uno 1', city: 'Madrid', postal: '28001', country: 'España' })) {
    document.getElementById('residence-' + field).value = value;
  }
  context.authClient.rpc = async (name, args) => {
    calls.push({ name, args });
    if (name === 'rellano_find_building' || name === 'rellano_register_residence_interest') return { data: true, error: null };
    if (name === 'rellano_request_residence') return { error: { message: 'Código de invitación incorrecto' } };
    throw new Error('RPC inesperada');
  };
  await context.saveResidence({ preventDefault() {} });
  assert.equal(calls.length, 0);
  await context.checkResidence();
  document.getElementById('residence-invitation').value = 'bad';
  await context.saveResidence({ preventDefault() {} });
  const request = calls.find(call => call.name === 'rellano_request_residence');
  assert.equal(request.args.p_invitation, 'bad');
  assert.equal(calls.some(call => call.name === 'rellano_register_residence_interest'), true);
  assert.equal(document.getElementById('residence-status').textContent, 'Código de invitación incorrecto');
});

test('a changed address invalidates the previously checked community', async () => {
  const { context, document, calls } = setup();
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'community', 'residence.js'), 'utf8'), context);
  document.getElementById('residence-form').reportValidity = () => true;
  document.getElementById('residence-street').value = 'Calle Uno 1';
  context.authClient.rpc = async name => { calls.push(name); return { data: false, error: null }; };
  await context.checkResidence();
  document.getElementById('residence-street').value = 'Calle Dos 2';
  await context.saveResidence({ preventDefault() {} });
  assert.deepEqual(calls, ['rellano_find_building', 'rellano_register_residence_interest']);
  assert.match(document.getElementById('residence-status').textContent, /Comprueba la dirección/);
});

test('reports require a reason and only report real other users', async () => {
  const { context, calls } = setup();
  context.prompt = () => '   ';
  await context.reportContent('profile', 'friend');
  assert.equal(calls.length, 0);
  context.prompt = () => '  Acoso  ';
  await context.reportContent('profile', 'friend');
  assert.equal(calls[0].name, 'rellano_report_content');
  assert.equal(calls[0].args.p_reason, 'Acoso');
  assert.equal(context.moderationMenu('profile', 'me', 'me'), null);
});

test('block synchronization hides remote history and permits reload after unblocking', async () => {
  const { context, community } = setup();
  context.state.chats = [{ id: 'u-friend', remoteId: 'friend', messages: [{ text: 'antes' }] }];
  community.messageIds.add(1);
  community.lastMessageId = 1;
  community.messagesLoaded = true;
  let relations = [{ user_id: 'friend', blocked_by_me: true, display_name: 'Vecina' }];
  context.authClient.rpc = async () => ({ data: relations, error: null });
  vm.runInContext('renderSocial = () => {}; renderCommunityBoard = () => {}; renderInterestGroups = () => {};', context);
  await context.refreshBlockRelations();
  assert.equal(context.state.chats.length, 0);
  assert.equal(community.messageIds.size, 0);
  assert.equal(community.messagesLoaded, false);
  context.mergeMessages([{ id: 2, sender_id: 'friend', recipient_id: 'me' }], false);
  assert.equal(context.state.chats.length, 0);
  relations = [];
  await context.refreshBlockRelations();
  context.mergeMessages([{ id: 1, sender_id: 'friend', recipient_id: 'me', body: 'antes', created_at: '2026-01-01' }], false);
  assert.equal(context.state.chats[0].messages[0].text, 'antes');
});
