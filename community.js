const community = {
  profiles: new Map(),
  friendships: [],
  posts: [],
  docs: [],
  messageIds: new Set(),
  lastMessageId: 0,
  messagesLoaded: false,
  socialTab: 'suggestions',
  socialQuery: '',
  communityTab: 'board',
  postKind: 'circular',
  recipients: new Set(),
  docRecipients: new Set(),
  contactsReady: false,
  loadingSocial: null,
  loadingCommunity: null,
  loadingMessages: null,
  blockRelations: [],
  loadingBlocks: null,
  blockRevision: 0,
  timers: [],
  busy: false
};
const interestGroups = { groups: [], members: [], loading: null, busy: false };
const communityDocsBucket = 'rellano-community-docs';
const defaultNeighborAvatar = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#ccfbf1"/>'
  + '<circle cx="32" cy="24" r="11" fill="#0f766e"/><path d="M10 64c2-16 12-22 22-22s20 6 22 22z" fill="#0f766e"/></svg>');
const communityKindLabels = { circular: 'Circular', incident: 'Incidencia', certificate: 'Certificado' };
const communityDocLabels = { acta: 'Acta', presupuesto: 'Presupuesto' };
const communityDocTypes = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
};

function cmEl(tag, text, className, userContent = false) {
  const element = document.createElement(tag);
  if (text !== null && text !== undefined) element.textContent = text;
  if (className) element.className = className;
  if (userContent) element.setAttribute('translate', 'no');
  return element;
}

function cmButton(text, className, onClick) {
  const button = cmEl('button', text, className);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

function cmSetupMessage(error, fallback) {
  return error && (error.code === 'PGRST205' || error.code === '42P01' || error.code === 'PGRST202')
    ? 'La comunidad aún no está configurada en Supabase. Ejecuta comunidad_supabase.sql.'
    : fallback;
}

function cmDate(value) {
  return new Date(value).toLocaleString(document.documentElement.lang || 'es', { dateStyle: 'medium', timeStyle: 'short' });
}

function cmName(userId) {
  return community.profiles.get(userId)?.display_name || 'Vecino';
}

function moderationMenu(type, id, ownerId) {
  if (!id || !ownerId || ownerId === state.currentUser.id) return null;
  const menu = cmEl('details', null, 'relative ml-auto');
  const summary = cmEl('summary', '⋮', 'cursor-pointer px-3 py-1 text-xl text-slate-600');
  summary.setAttribute('aria-label', 'Opciones de moderación');
  const options = cmEl('div', null, 'absolute right-0 z-10 w-48 bg-white border border-slate-200 rounded-xl shadow-lg p-2');
  options.append(cmButton('Denunciar', 'block w-full text-left px-3 py-2 text-sm', () => {
    menu.open = false;
    reportContent(type, id);
  }));
  options.append(cmButton('Bloquear usuario', 'block w-full text-left px-3 py-2 text-sm text-coral-500', () => {
    menu.open = false;
    changeBlock(ownerId, true);
  }));
  menu.append(summary, options);
  return menu;
}

async function reportContent(type, id) {
  if (!requireDemoLogin()) return;
  const reason = prompt('Describe el motivo de la denuncia (máximo 1000 caracteres):');
  if (reason === null) return;
  if (!reason.trim() || reason.trim().length > 1000) {
    showToast('El motivo debe tener entre 1 y 1000 caracteres.');
    return;
  }
  try {
    const { error } = await authClient.rpc('rellano_report_content', { p_type: type, p_id: id, p_reason: reason.trim() });
    if (error) throw error;
    showToast('Denuncia enviada para revisión.');
  } catch (error) {
    console.error('Error al denunciar:', error);
    showToast('No se pudo enviar la denuncia. Inténtalo de nuevo.');
  }
}

function isBlocked(id) {
  return community.blockRelations.some(relation => relation.user_id === id);
}

function renderBlockedUsers() {
  const list = document.getElementById('blocked-users');
  if (!list) return;
  list.replaceChildren();
  const mine = community.blockRelations.filter(relation => relation.blocked_by_me);
  if (!mine.length) list.append(cmEl('p', 'No tienes usuarios bloqueados.', 'text-sm text-slate-500'));
  mine.forEach(relation => {
    const row = cmEl('div', null, 'flex items-center justify-between gap-3');
    row.append(cmEl('span', relation.display_name, 'text-sm', true),
      cmButton('Desbloquear', 'text-sm font-semibold text-brand-700', () => changeBlock(relation.user_id, false)));
    list.append(row);
  });
}

async function refreshBlockRelations() {
  if (!state.currentUser.isLoggedIn || !authClient) return;
  if (community.loadingBlocks) return community.loadingBlocks;
  const userId = state.currentUser.id;
  community.loadingBlocks = (async () => {
    const { data, error } = await authClient.rpc('rellano_block_relations');
    if (error) {
      const list = document.getElementById('blocked-users');
      if (list) list.textContent = 'No se pudieron cargar los usuarios bloqueados. Comprueba la conexión y la configuración de Supabase.';
      throw error;
    }
    if (!state.currentUser.isLoggedIn || state.currentUser.id !== userId) return;
    const changed = JSON.stringify(community.blockRelations) !== JSON.stringify(data);
    community.blockRelations = data;
    renderBlockedUsers();
    if (!changed) return;
    community.blockRevision++;
    state.chats = state.chats.filter(chat => !chat.remoteId);
    if (state.activeChatId && state.activeChatId.startsWith('u-')) state.activeChatId = null;
    community.messageIds.clear();
    community.lastMessageId = 0;
    community.messagesLoaded = false;
    community.profiles = new Map([...community.profiles].filter(([id]) => !isBlocked(id)));
    community.friendships = community.friendships.filter(f => !isBlocked(f.requester_id) && !isBlocked(f.addressee_id));
    community.posts = community.posts.filter(post => !isBlocked(post.author_id));
    community.docs = community.docs.filter(doc => !isBlocked(doc.author_id));
    interestGroups.groups = interestGroups.groups.filter(group => !isBlocked(group.owner_id));
    interestGroups.members = interestGroups.members.filter(member => !isBlocked(member.user_id));
    state.neighbors = state.neighbors.filter(neighbor => !isBlocked(neighbor.remoteId));
    if (typeof sharedStorage !== 'undefined') {
      sharedStorage.items = sharedStorage.items.filter(item => !isBlocked(item.owner_id));
      renderStorageList();
      renderStorageWall();
    }
    renderSocial();
    renderCommunityBoard();
    renderInterestGroups();
    if (state.activeTab === 'mensajes') renderChats();
  })();
  try { await community.loadingBlocks; } finally { community.loadingBlocks = null; }
}

async function changeBlock(id, block) {
  if (!requireDemoLogin() || !confirm(block ? '¿Bloquear a este usuario y ocultar vuestras interacciones?' : '¿Desbloquear a este usuario?')) return;
  try {
    if (community.loadingBlocks) await community.loadingBlocks;
    const { error } = await authClient.rpc(block ? 'rellano_block_user' : 'rellano_unblock_user', { p_user: id });
    if (error) throw error;
    const dialog = document.getElementById('chat-info-dialog');
    if (dialog && dialog.open) dialog.close();
    await refreshBlockRelations();
    await Promise.all([refreshSocial(), refreshCommunity(), refreshInterestGroups(), refreshMessages(), refreshSharedStorage(true)]);
    showToast(block ? 'Usuario bloqueado.' : 'Usuario desbloqueado.');
  } catch (error) {
    console.error('Error al cambiar el bloqueo:', error);
    showToast('No se pudo actualizar el bloqueo. Comprueba la conexión y vuelve a intentarlo.');
  }
}

// ===== Perfiles y amistades =====
async function syncProfile() {
  if (!authClient || !state.currentUser.isLoggedIn) return;
  try {
    const { error } = await authClient.rpc('rellano_upsert_profile', { p_name: state.currentUser.name, p_portal: state.currentUser.portal || '' });
    if (error) throw error;
  } catch (error) {
    console.error('No se pudo sincronizar el perfil:', error);
    document.getElementById('social-status').textContent = cmSetupMessage(error, 'No se pudo sincronizar tu perfil.');
  }
}

function friendshipWith(userId) {
  const me = state.currentUser.id;
  return community.friendships.find(f => (f.requester_id === me && f.addressee_id === userId) || (f.addressee_id === me && f.requester_id === userId));
}

function refreshSocial() {
  if (!state.currentUser.isLoggedIn || !authClient) return Promise.resolve();
  if (community.loadingSocial) return community.loadingSocial;
  community.loadingSocial = (async () => {
    try {
      const [profiles, friendships] = await Promise.all([
        authClient.from('rellano_profiles').select('id, display_name, portal').order('display_name').limit(1000),
        authClient.from('rellano_friendships').select('id, requester_id, addressee_id, status').limit(1000)
      ]);
      if (profiles.error) throw profiles.error;
      if (friendships.error) throw friendships.error;
      if (!state.currentUser.isLoggedIn) return;
      community.profiles = new Map(profiles.data.filter(profile => !isBlocked(profile.id)).map(profile => [profile.id, profile]));
      community.friendships = friendships.data.filter(f => !isBlocked(f.requester_id) && !isBlocked(f.addressee_id));
      state.neighbors = community.friendships
        .filter(f => f.status === 'accepted')
        .map(f => f.requester_id === state.currentUser.id ? f.addressee_id : f.requester_id)
        .filter(id => community.profiles.has(id))
        .map(id => ({ id, remoteId: id, name: cmName(id), portal: '', avatar: defaultNeighborAvatar }));
      community.contactsReady = true;
      document.getElementById('social-status').textContent = '';
    } catch (error) {
      community.contactsReady = false;
      console.error('Error al cargar vecinos:', error);
      document.getElementById('social-status').textContent = cmSetupMessage(error, 'No se pudieron cargar los vecinos.');
    } finally {
      community.loadingSocial = null;
      renderSocial();
      renderDocumentRecipients();
    }
  })();
  return community.loadingSocial;
}

function setSocialTab(tab) {
  community.socialTab = tab;
  renderSocial();
}

function toggleSocialSearch() {
  const form = document.getElementById('social-search-form');
  const opening = form.classList.contains('hidden');
  form.classList.toggle('hidden', !opening);
  document.getElementById('social-search-toggle').setAttribute('aria-expanded', String(opening));
  if (opening) {
    community.socialTab = 'friends';
    renderSocial();
    document.getElementById('social-search').focus();
  } else {
    document.getElementById('social-search').value = '';
    community.socialQuery = '';
    renderSocial();
  }
}

function setSocialQuery(value) {
  community.socialQuery = value;
  renderSocial();
}

function personCard(profile, actions) {
  const card = cmEl('div', null, 'p-4 rounded-2xl border border-slate-200/80 bg-slate-50/40 flex flex-col justify-between gap-3');
  const row = cmEl('div', null, 'flex items-center gap-3');
  const img = cmEl('img', null, 'w-12 h-12 rounded-full object-cover border border-slate-200');
  img.src = defaultNeighborAvatar;
  img.alt = '';
  const text = cmEl('div', null, 'min-w-0');
  text.append(cmEl('h4', profile.display_name, 'text-sm font-bold text-slate-900 truncate', true));
  if (profile.portal) text.append(cmEl('p', profile.portal, 'text-xs text-brand-700 font-medium truncate', true));
  row.append(img, text);
  const menu = moderationMenu('profile', profile.id, profile.id);
  if (menu) row.append(menu);
  const actionRow = cmEl('div', null, 'flex flex-wrap gap-2');
  actions.forEach(action => actionRow.append(action));
  card.append(row, actionRow);
  return card;
}

const cmPrimary = 'flex-1 py-2 px-3 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-xl';
const cmSecondary = 'flex-1 py-2 px-3 bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-semibold rounded-xl';

function renderSocial() {
  const list = document.getElementById('social-list');
  if (!list) return;
  const me = state.currentUser.id;
  const incoming = community.friendships.filter(f => f.status === 'pending' && f.addressee_id === me);
  const badge = document.getElementById('social-requests-badge');
  const navBadge = document.getElementById('pending-requests-badge');
  [badge, navBadge].forEach(element => {
    element.textContent = incoming.length;
    element.classList.toggle('hidden', !incoming.length);
  });
  const suggestions = community.socialTab === 'suggestions';
  [['suggestions', 'social-tab-suggestions'], ['friends', 'social-tab-friends']].forEach(([tab, id]) => {
    const button = document.getElementById(id);
    const selected = community.socialTab === tab;
    button.setAttribute('aria-selected', String(selected));
    button.classList.toggle('border-brand-600', selected);
    button.classList.toggle('text-brand-700', selected);
    button.classList.toggle('border-transparent', !selected);
    button.classList.toggle('text-slate-500', !selected);
  });
  list.replaceChildren();
  const empty = text => list.append(cmEl('p', text, 'text-sm text-slate-500 sm:col-span-2'));
  const profiles = [...community.profiles.values()].filter(profile => profile.id !== me);
  if (suggestions) {
    if (incoming.length) {
      const title = cmEl('h3', 'Solicitudes de amistad', 'sm:col-span-2 text-base font-bold text-slate-900');
      title.append(cmEl('span', String(incoming.length), 'ml-2 text-coral-500'));
      list.append(title);
    }
    incoming.forEach(f => {
      const profile = community.profiles.get(f.requester_id);
      if (!profile) return;
      list.append(requestCard(profile, f));
    });
    const people = profiles.filter(profile => {
      const f = friendshipWith(profile.id);
      return !f || (f.status === 'pending' && f.requester_id === me);
    });
    if (incoming.length && people.length) list.append(cmEl('h3', 'Vecinos que quizás conozcas', 'sm:col-span-2 mt-2 text-base font-bold text-slate-900'));
    if (!people.length && !incoming.length) empty('Todavía no hay más vecinos registrados.');
    people.forEach(profile => {
      const f = friendshipWith(profile.id);
      list.append(personCard(profile, f
        ? [cmButton('Solicitud enviada · Cancelar', cmSecondary, () => removeFriendship(f.id))]
        : [cmButton('Añadir amigo', cmPrimary, () => requestFriend(profile.id))]));
    });
    return;
  }
  const query = community.socialQuery.trim().toLocaleLowerCase();
  const friends = profiles.filter(profile => friendshipWith(profile.id)?.status === 'accepted'
    && (!query || profile.display_name.toLocaleLowerCase().includes(query)));
  friends.forEach(profile => {
    list.append(personCard(profile, [
      cmButton('Enviar mensaje', cmPrimary, () => openDirectChat(profile.id, profile.display_name)),
      cmButton('Eliminar', cmSecondary, () => removeFriendship(friendshipWith(profile.id).id))
    ]));
  });
  if (!friends.length) {
    empty(query ? 'Ningún amigo coincide con la búsqueda.' : 'Todavía no tienes amigos. Añade vecinos desde la otra pestaña.');
  }
}

function requestCard(profile, friendship) {
  const card = cmEl('div', null, 'p-3 rounded-2xl border border-slate-200/80 bg-white shadow-xs flex flex-col gap-3');
  const row = cmEl('div', null, 'flex items-center gap-3');
  const img = cmEl('img', null, 'w-16 h-16 rounded-xl object-cover border border-slate-200');
  img.src = defaultNeighborAvatar;
  img.alt = '';
  const text = cmEl('div', null, 'min-w-0');
  text.append(cmEl('h4', profile.display_name, 'text-sm font-bold text-slate-900 truncate', true));
  text.append(cmEl('p', 'Quiere ser tu amigo', 'text-xs text-slate-500'));
  row.append(img, text);
  const menu = moderationMenu('profile', profile.id, profile.id);
  if (menu) row.append(menu);
  const actions = cmEl('div', null, 'flex gap-2');
  actions.append(
    cmButton('Aceptar', cmPrimary, () => respondFriend(friendship.id, true)),
    cmButton('Denegar', cmSecondary, () => respondFriend(friendship.id, false))
  );
  card.append(row, actions);
  return card;
}

async function socialAction(call, message) {
  if (!requireDemoLogin()) return;
  try {
    const { error } = await call();
    if (error) throw error;
    if (message) showToast(message);
  } catch (error) {
    console.error('Error en la acción social:', error);
    showToast('No se pudo completar la acción. Inténtalo de nuevo.');
  }
  await refreshSocial();
}

function requestFriend(id) {
  return socialAction(() => authClient.rpc('rellano_request_friend', { p_user: id }), 'Solicitud de amistad enviada');
}

function respondFriend(id, accept) {
  return socialAction(() => authClient.rpc('rellano_respond_friend', { p_id: id, p_accept: accept }), accept ? 'Ya sois amigos' : 'Solicitud denegada');
}

function removeFriendship(id) {
  return socialAction(() => authClient.rpc('rellano_remove_friend', { p_id: id }), '');
}

// ===== Grupos de interés =====
function showInterestGroups(create) {
  if (!requireDemoLogin()) return;
  document.getElementById('social-neighbors-panel').classList.add('hidden');
  document.getElementById('social-search-toggle').classList.add('hidden');
  document.getElementById('interest-groups-panel').classList.remove('hidden');
  document.getElementById('interest-group-form').classList.toggle('hidden', !create);
  if (create) document.getElementById('interest-name').focus();
  refreshInterestGroups();
}

function showSocialNeighbors() {
  document.getElementById('interest-groups-panel').classList.add('hidden');
  document.getElementById('social-neighbors-panel').classList.remove('hidden');
  document.getElementById('social-search-toggle').classList.remove('hidden');
}

function refreshInterestGroups() {
  if (!state.currentUser.isLoggedIn || !authClient) return Promise.resolve();
  if (interestGroups.loading) return interestGroups.loading;
  const userId = state.currentUser.id;
  interestGroups.loading = (async () => {
    try {
      const [groups, members] = await Promise.all([
        authClient.from('rellano_interest_groups').select('*').order('created_at', { ascending: false }).limit(200),
        authClient.from('rellano_interest_members').select('*').limit(1000)
      ]);
      if (groups.error) throw groups.error;
      if (members.error) throw members.error;
      if (!state.currentUser.isLoggedIn || state.currentUser.id !== userId) return;
      interestGroups.groups = groups.data.filter(group => !isBlocked(group.owner_id));
      interestGroups.members = members.data.filter(member => !isBlocked(member.user_id));
      document.getElementById('interest-status').textContent = '';
      renderInterestGroups();
    } catch (error) {
      console.error('Error al cargar los grupos:', error);
      if (!state.currentUser.isLoggedIn || state.currentUser.id !== userId) return;
      document.getElementById('interest-status').textContent = 'No se pudieron cargar los grupos. Comprueba la conexión y la configuración de Supabase.';
    } finally {
      interestGroups.loading = null;
    }
  })();
  return interestGroups.loading;
}

function renderInterestGroups() {
  const list = document.getElementById('interest-groups');
  list.replaceChildren();
  if (!interestGroups.groups.length) list.append(cmEl('p', 'Todavía no hay grupos de interés.', 'text-sm text-slate-500'));
  interestGroups.groups.forEach(group => {
    const card = cmEl('article', null, 'p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2');
    const menu = moderationMenu('group', group.id, group.owner_id);
    if (menu) card.append(menu);
    card.append(cmEl('h3', group.name, 'font-bold text-slate-900 break-words', true));
    card.append(cmEl('p', group.description, 'text-sm text-slate-600 whitespace-pre-wrap break-words', true));
    const admin = group.owner_id === state.currentUser.id;
    const myMembership = interestGroups.members.find(member => member.group_id === group.id && member.user_id === state.currentUser.id);
    if (admin) {
      card.append(cmEl('p', 'Eres administrador de este grupo', 'text-xs font-semibold text-brand-700'));
      const pending = interestGroups.members.filter(member => member.group_id === group.id && member.status === 'pending');
      card.append(cmEl('h4', 'Solicitudes de entrada', 'text-sm font-bold text-slate-800'));
      if (!pending.length) card.append(cmEl('p', 'No hay solicitudes pendientes.', 'text-xs text-slate-500'));
      pending.forEach(member => {
        const row = cmEl('div', null, 'flex flex-wrap items-center gap-2 p-2 rounded-xl bg-white');
        row.append(cmEl('span', cmName(member.user_id), 'flex-1 min-w-0 text-sm font-semibold', true));
        row.append(
          cmButton('Aceptar', 'px-3 py-2 bg-brand-600 text-white text-xs font-semibold rounded-lg', () => respondInterestGroup(group.id, member.user_id, true)),
          cmButton('Rechazar', 'px-3 py-2 bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg', () => respondInterestGroup(group.id, member.user_id, false))
        );
        card.append(row);
      });
    } else if (myMembership?.status === 'accepted') {
      card.append(cmEl('p', 'Eres miembro', 'text-xs font-semibold text-brand-700'));
      card.append(cmButton('Salir del grupo', cmSecondary, () => leaveInterestGroup(group.id)));
    } else if (myMembership?.status === 'pending') {
      card.append(cmEl('p', 'Solicitud pendiente de aprobación', 'text-xs font-semibold text-slate-600'));
      card.append(cmButton('Cancelar solicitud', cmSecondary, () => leaveInterestGroup(group.id)));
    } else {
      card.append(cmButton('Solicitar entrada', cmPrimary, () => requestInterestGroup(group.id)));
    }
    list.append(card);
  });
}

async function interestGroupAction(name, args, success) {
  if (!requireDemoLogin() || interestGroups.busy) return false;
  interestGroups.busy = true;
  try {
    const { error } = await authClient.rpc(name, args);
    if (error) throw error;
    if (interestGroups.loading) await interestGroups.loading;
    await refreshInterestGroups();
    showToast(success);
    return true;
  } catch (error) {
    console.error('Error al gestionar el grupo:', error);
    document.getElementById('interest-status').textContent = 'No se pudo completar la acción. Inténtalo de nuevo.';
    return false;
  } finally {
    interestGroups.busy = false;
  }
}

async function createInterestGroup(event) {
  event.preventDefault();
  if (!requireDemoLogin() || interestGroups.busy) return;
  const name = document.getElementById('interest-name').value.trim();
  const description = document.getElementById('interest-description').value.trim();
  const error = document.getElementById('interest-form-error');
  error.textContent = '';
  if (!name || !description) {
    error.textContent = 'Completa el nombre y la descripción.';
    return;
  }
  const submit = document.getElementById('interest-submit');
  submit.disabled = true;
  const created = await interestGroupAction('rellano_create_interest_group', { p_name: name, p_description: description }, 'Grupo creado');
  submit.disabled = false;
  if (created) {
    document.getElementById('interest-group-form').reset();
    document.getElementById('interest-group-form').classList.add('hidden');
  } else {
    error.textContent = 'No se pudo crear el grupo. Inténtalo de nuevo.';
  }
}

function requestInterestGroup(id) {
  return interestGroupAction('rellano_request_interest_group', { p_group: id }, 'Solicitud enviada');
}

function leaveInterestGroup(id) {
  return interestGroupAction('rellano_leave_interest_group', { p_group: id }, 'Has salido del grupo o cancelado la solicitud');
}

function respondInterestGroup(group, user, accept) {
  return interestGroupAction('rellano_respond_interest_group', { p_group: group, p_user: user, p_accept: accept }, accept ? 'Solicitud aceptada' : 'Solicitud rechazada');
}

// ===== Mensajería real =====
function ensureDirectChat(userId) {
  const id = 'u-' + userId;
  let chat = state.chats.find(item => item.id === id);
  if (!chat) {
    chat = { id, remoteId: userId, name: cmName(userId), portal: 'Vecino', avatar: defaultNeighborAvatar, online: false, unread: 0, messages: [] };
    state.chats.unshift(chat);
  }
  chat.name = cmName(userId);
  return chat;
}

function openDirectChat(userId, name, prefill = '') {
  if (!requireDemoLogin() || !userId || userId === state.currentUser.id) return;
  if (isBlocked(userId)) { showToast('Esta interacción no está disponible.'); return; }
  if (!community.profiles.has(userId)) community.profiles.set(userId, { id: userId, display_name: name || 'Vecino', portal: '' });
  const chat = ensureDirectChat(userId);
  state.activeChatId = chat.id;
  switchTab('mensajes', true);
  lucide.createIcons();
  if (prefill) {
    const input = document.getElementById('chat-input');
    input.value = prefill;
    input.focus();
  }
}

function mergeMessages(rows, notify) {
  const me = state.currentUser.id;
  let added = false;
  rows.forEach(row => {
    if (isBlocked(row.sender_id) || isBlocked(row.recipient_id)) return;
    community.lastMessageId = Math.max(community.lastMessageId, row.id);
    if (community.messageIds.has(row.id)) return;
    community.messageIds.add(row.id);
    const mine = row.sender_id === me;
    const chat = ensureDirectChat(mine ? row.recipient_id : row.sender_id);
    chat.messages.push({ from: mine ? 'me' : 'them', sender: mine ? state.currentUser.name : chat.name, text: row.body, timestamp: Date.parse(row.created_at), remoteMessageId: row.id, ...(row.document_id ? { type: 'community-document', documentId: row.document_id } : {}) });
    if (!mine && !row.read_at) {
      chat.unread = (chat.unread || 0) + 1;
      chat.hasUnreadDb = true;
      if (notify) addNotification(`Mensaje nuevo de ${chat.name}`);
    }
    added = true;
  });
  return added;
}

async function markActiveChatRead() {
  const chat = state.chats.find(item => item.id === state.activeChatId);
  if (!chat || !chat.remoteId || !chat.hasUnreadDb || state.activeTab !== 'mensajes') return;
  chat.hasUnreadDb = false;
  chat.unread = 0;
  const { error } = await authClient.rpc('rellano_mark_messages_read', { p_sender: chat.remoteId });
  if (error) {
    chat.hasUnreadDb = true;
    console.error('No se pudieron marcar los mensajes como leídos:', error);
  }
}

function refreshMessages() {
  if (!state.currentUser.isLoggedIn || !authClient) return Promise.resolve();
  if (community.loadingMessages) return community.loadingMessages;
  community.loadingMessages = (async () => {
    try {
      await refreshBlockRelations();
      const revision = community.blockRevision;
      let query = authClient.from('rellano_messages').select('id, sender_id, recipient_id, body, created_at, read_at, document_id');
      query = community.messagesLoaded
        ? query.gt('id', community.lastMessageId).order('id', { ascending: true }).limit(200)
        : query.order('id', { ascending: false }).limit(500);
      const { data, error } = await query;
      if (error) throw error;
      if (!state.currentUser.isLoggedIn || revision !== community.blockRevision) return;
      const rows = community.messagesLoaded ? data : data.slice().reverse();
      const added = mergeMessages(rows, community.messagesLoaded);
      community.messagesLoaded = true;
      await markActiveChatRead();
      if (added && state.activeTab === 'mensajes') {
        renderChats();
        lucide.createIcons();
      }
    } catch (error) {
      console.error('Error al cargar mensajes:', error);
    } finally {
      community.loadingMessages = null;
    }
  })();
  return community.loadingMessages;
}

async function sendDirectMessage(chat, text) {
  if (!requireDemoLogin()) return;
  try {
    const { data, error } = await authClient.rpc('rellano_send_message', { p_recipient: chat.remoteId, p_body: text });
    if (error) throw error;
    mergeMessages([data], false);
    renderChats();
    lucide.createIcons();
  } catch (error) {
    console.error('Error al enviar el mensaje:', error);
    showToast('No se pudo enviar el mensaje. Inténtalo de nuevo.');
  }
}

// ===== Comunidad: tablón, documentos, incidencias y certificados =====
function setCommunityTab(tab) {
  community.communityTab = tab;
  [['board', 'cm-tab-board', 'cm-panel-board'], ['docs', 'cm-tab-docs', 'cm-panel-docs'], ['requests', 'cm-tab-requests', 'cm-panel-requests']]
    .forEach(([name, tabId, panelId]) => {
      const selected = name === tab;
      const button = document.getElementById(tabId);
      button.setAttribute('aria-selected', String(selected));
      button.className = 'shrink-0 px-4 py-3 font-semibold text-sm border-b-2 '
        + (selected ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500');
      document.getElementById(panelId).classList.toggle('hidden', !selected);
    });
  closeCommunityPostForm();
  if (tab === 'docs') renderDocumentRecipients();
}

function refreshCommunity() {
  if (!state.currentUser.isLoggedIn || !authClient) return Promise.resolve();
  if (community.loadingCommunity) return community.loadingCommunity;
  community.loadingCommunity = (async () => {
    const status = document.getElementById('cm-status');
    try {
      const [posts, docs] = await Promise.all([
        authClient.from('rellano_community_posts').select('*').order('created_at', { ascending: false }).limit(200),
        authClient.from('rellano_community_documents').select('*').eq('listed', true).order('created_at', { ascending: false }).limit(200)
      ]);
      if (posts.error) throw posts.error;
      if (docs.error) throw docs.error;
      if (!state.currentUser.isLoggedIn) return;
      community.posts = posts.data.filter(post => !isBlocked(post.author_id));
      community.docs = docs.data.filter(doc => !isBlocked(doc.author_id));
      status.textContent = '';
    } catch (error) {
      console.error('Error al cargar la comunidad:', error);
      status.textContent = cmSetupMessage(error, 'No se pudo cargar la comunidad.');
    } finally {
      community.loadingCommunity = null;
      renderCommunityBoard();
    }
  })();
  return community.loadingCommunity;
}

function visibilityLabel(post) {
  if (!post.recipient_ids) return 'Visible para todos los vecinos';
  if (post.author_id === state.currentUser.id) {
    return `Solo visible para ti y ${post.recipient_ids.length} destinatario(s): ${post.recipient_ids.map(cmName).join(', ')}`;
  }
  return 'Dirigido a ti. Solo lo ven el autor y los destinatarios.';
}

function postCard(post) {
  const card = cmEl('article', null, 'p-4 bg-slate-50 rounded-2xl space-y-1');
  const head = cmEl('div', null, 'flex flex-wrap items-center gap-2');
  head.append(cmEl('span', communityKindLabels[post.kind], 'text-xs font-semibold uppercase text-brand-700'));
  head.append(cmEl('span', cmDate(post.created_at), 'text-xs text-slate-400'));
  const menu = moderationMenu('post', post.id, post.author_id);
  if (menu) head.append(menu);
  card.append(head, cmEl('h3', post.title, 'font-bold text-slate-900 break-words', true));
  card.append(cmEl('p', post.body, 'text-sm text-slate-700 whitespace-pre-wrap break-words', true));
  const footer = cmEl('p', null, 'text-xs text-slate-500 break-words');
  footer.append(cmEl('span', post.author_name, null, true), document.createTextNode(' · '), cmEl('span', visibilityLabel(post), null, post.recipient_ids && post.author_id === state.currentUser.id));
  card.append(footer);
  if (post.kind !== 'circular' && post.author_id !== state.currentUser.id) {
    card.append(cmButton('Responder por mensaje', 'mt-1 text-xs font-semibold text-brand-700', () => openDirectChat(post.author_id, post.author_name, `Sobre «${post.title}»: `)));
  }
  return card;
}

function renderCommunityBoard() {
  const board = document.getElementById('cm-board-list');
  if (!board) return;
  const requests = document.getElementById('cm-requests-list');
  board.replaceChildren();
  requests.replaceChildren();
  const others = community.posts.filter(post => post.kind !== 'circular');
  const entries = [
    ...community.posts.map(post => ({ createdAt: post.created_at, element: () => postCard(post) })),
    ...community.docs.map(doc => ({ createdAt: doc.created_at, element: () => documentCard(doc) }))
  ].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  if (!entries.length) board.append(cmEl('p', 'Todavía no hay publicaciones.', 'text-sm text-slate-500'));
  if (!others.length) requests.append(cmEl('p', 'No hay incidencias ni solicitudes de certificado visibles para ti.', 'text-sm text-slate-500'));
  entries.forEach(entry => board.append(entry.element()));
  others.forEach(post => requests.append(postCard(post)));
  renderCommunityDocuments();
}

function renderCommunityDocuments() {
  const list = document.getElementById('cm-doc-list');
  if (!list) return;
  list.replaceChildren();
  const filter = document.getElementById('cm-doc-filter').value;
  const docs = community.docs.filter(doc => filter === 'all' || doc.category === filter);
  if (!docs.length) list.append(cmEl('p', 'Todavía no hay documentos.', 'text-sm text-slate-500'));
  docs.forEach(doc => list.append(documentCard(doc)));
}

function documentCard(doc) {
  const row = cmEl('article', null, 'flex flex-wrap items-center justify-between gap-3 p-3 bg-slate-50 rounded-xl');
  const info = cmEl('div', null, 'min-w-0');
  info.append(cmEl('p', communityDocLabels[doc.category], 'text-xs font-semibold uppercase text-brand-700'));
  info.append(cmEl('p', doc.title, 'font-semibold text-slate-900 break-words', true));
  const meta = cmEl('p', null, 'text-xs text-slate-500');
  meta.append(cmEl('span', doc.author_name, null, true), document.createTextNode(' · ' + cmDate(doc.created_at)));
  info.append(meta, cmEl('p', doc.recipient_ids ? 'Solo visible para el autor y los contactos seleccionados' : 'Visible para todos los vecinos', 'text-xs text-slate-500'));
  const actions = cmEl('div', null, 'flex gap-2');
  const menu = moderationMenu('document', doc.id, doc.author_id);
  if (menu) actions.append(menu);
  actions.append(cmButton('Abrir', 'shrink-0 px-3 py-2 rounded-lg bg-brand-600 text-white text-xs font-semibold', () => openCommunityDocument(doc)));
  if (doc.author_id === state.currentUser.id) {
    actions.append(cmButton('Eliminar', 'shrink-0 px-3 py-2 rounded-lg bg-slate-200 text-slate-700 text-xs font-semibold', () => removeCommunityDocument(doc)));
  }
  row.append(info, actions);
  return row;
}

function renderDocumentRecipients() {
  const list = document.getElementById('cm-doc-recipients');
  if (!list) return;
  list.replaceChildren();
  if (!community.contactsReady) {
    list.append(cmEl('p', 'No se pudieron cargar los contactos o todavía se están cargando.', 'p-2 text-sm text-slate-500'));
    return;
  }
  const contacts = state.neighbors.filter(neighbor => neighbor.remoteId);
  const availableIds = new Set(contacts.map(neighbor => neighbor.remoteId));
  const unavailable = [...community.docRecipients].filter(id => !availableIds.has(id));
  if (unavailable.length) {
    const warning = cmEl('p', 'Hay contactos seleccionados que ya no están disponibles. Quítalos antes de subir.', 'p-2 text-sm text-coral-500');
    const clear = cmButton('Quitar contactos no disponibles', 'p-2 text-sm font-semibold text-brand-700', () => {
      unavailable.forEach(id => community.docRecipients.delete(id));
      renderDocumentRecipients();
    });
    clear.disabled = community.busy;
    list.append(warning, clear);
  }
  if (!contacts.length) list.append(cmEl('p', 'Todavía no tienes contactos. Puedes añadir vecinos en Social.', 'p-2 text-sm text-slate-500'));
  contacts.forEach(neighbor => {
    const label = cmEl('label', null, 'flex items-center gap-3 p-2 rounded-xl hover:bg-slate-50 text-sm cursor-pointer');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'w-4 h-4 accent-teal-600';
    checkbox.checked = community.docRecipients.has(neighbor.remoteId);
    checkbox.disabled = community.busy;
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) community.docRecipients.add(neighbor.remoteId);
      else community.docRecipients.delete(neighbor.remoteId);
    });
    const avatar = cmEl('img', null, 'w-8 h-8 rounded-full object-cover');
    avatar.src = neighbor.avatar;
    avatar.alt = '';
    label.append(checkbox, avatar, cmEl('span', neighbor.name, 'min-w-0 truncate', true));
    list.append(label);
  });
}

async function removeCommunityDocument(doc) {
  if (!requireDemoLogin() || community.busy) return;
  if (!confirm('¿Eliminar este documento del tablón y de la lista? Seguirá disponible en los chats a los que se envió.')) return;
  community.busy = true;
  try {
    const { error } = await authClient.rpc('rellano_hide_community_document', { p_id: doc.id });
    if (error) throw error;
    showToast('Documento eliminado del tablón');
    await refreshCommunity();
  } catch (error) {
    console.error('Error al eliminar el documento:', error);
    showToast('No se pudo eliminar el documento.');
  } finally {
    community.busy = false;
  }
}

async function openCommunityDocument(doc) {
  const tab = window.open('about:blank', '_blank');
  if (!tab) {
    showToast('Permite las ventanas emergentes para abrir el documento.');
    return;
  }
  tab.opener = null;
  try {
    if (!doc.file_path) {
      const { data, error } = await authClient.from('rellano_community_documents').select('file_path').eq('id', doc.id).single();
      if (error) throw error;
      doc = data;
    }
    const { data, error } = await authClient.storage.from(communityDocsBucket).createSignedUrl(doc.file_path, 300);
    if (error) throw error;
    tab.location.replace(data.signedUrl);
  } catch (error) {
    tab.close();
    console.error('Error al abrir el documento:', error);
    showToast('No se pudo abrir el documento.');
  }
}

function openCommunityChatDocument(id) {
  return openCommunityDocument({ id });
}

function openCommunityPostForm(kind) {
  if (!requireDemoLogin()) return;
  community.postKind = kind;
  community.recipients = new Set();
  const form = document.getElementById('cm-post-form');
  form.reset();
  document.getElementById('cm-post-heading').textContent = { circular: 'Publicar circular', incident: 'Reportar incidencia', certificate: 'Pedir certificado' }[kind];
  document.getElementById('cm-all-wrap').classList.toggle('hidden', kind !== 'circular');
  document.getElementById('cm-post-error').textContent = '';
  form.classList.remove('hidden');
  if (!community.profiles.size) refreshSocial().then(renderRecipientPicker);
  updateRecipientPicker();
  document.getElementById('cm-post-title').focus();
}

function closeCommunityPostForm() {
  if (community.busy) return;
  document.getElementById('cm-post-form').classList.add('hidden');
}

function updateRecipientPicker() {
  const showPicker = community.postKind !== 'circular' || !document.getElementById('cm-all').checked;
  document.getElementById('cm-recipient-picker').classList.toggle('hidden', !showPicker);
  if (showPicker) renderRecipientPicker();
}

function renderRecipientPicker() {
  const list = document.getElementById('cm-recipient-list');
  const query = document.getElementById('cm-recipient-search').value.trim().toLocaleLowerCase();
  list.replaceChildren();
  const people = [...community.profiles.values()].filter(profile => profile.id !== state.currentUser.id);
  const visible = people.filter(profile => !query || profile.display_name.toLocaleLowerCase().includes(query));
  if (!visible.length) list.append(cmEl('p', 'No hay vecinos para elegir.', 'p-3 text-sm text-slate-500'));
  visible.forEach(profile => {
    const label = cmEl('label', null, 'flex items-center gap-2 p-2 rounded-lg hover:bg-slate-50 text-sm');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'w-4 h-4 accent-teal-600';
    checkbox.checked = community.recipients.has(profile.id);
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) community.recipients.add(profile.id);
      else community.recipients.delete(profile.id);
      updateRecipientCount();
    });
    label.append(checkbox, cmEl('span', profile.display_name, 'min-w-0 truncate', true));
    list.append(label);
  });
  updateRecipientCount();
}

function updateRecipientCount() {
  document.getElementById('cm-recipient-count').textContent = `${community.recipients.size} seleccionado(s) de ${Math.max(community.profiles.size - 1, 0)}`;
}

function setAllRecipients(selected) {
  community.recipients = new Set(selected ? [...community.profiles.keys()].filter(id => id !== state.currentUser.id) : []);
  renderRecipientPicker();
}

async function publishCommunityPost(event) {
  event.preventDefault();
  if (!requireDemoLogin() || community.busy) return;
  const kind = community.postKind;
  const toAll = kind === 'circular' && document.getElementById('cm-all').checked;
  const recipients = toAll ? null : [...community.recipients];
  const error = document.getElementById('cm-post-error');
  error.textContent = '';
  if (!toAll && !recipients.length) {
    error.textContent = 'Elige al menos un destinatario.';
    return;
  }
  community.busy = true;
  document.getElementById('cm-post-submit').disabled = true;
  try {
    const { error: rpcError } = await authClient.rpc('rellano_publish_community_post', {
      p_kind: kind,
      p_title: document.getElementById('cm-post-title').value.trim(),
      p_body: document.getElementById('cm-post-body').value.trim(),
      p_recipient_ids: recipients
    });
    if (rpcError) throw rpcError;
    community.busy = false;
    closeCommunityPostForm();
    showToast('Publicado correctamente');
    await refreshCommunity();
  } catch (failure) {
    console.error('Error al publicar:', failure);
    error.textContent = 'No se pudo publicar. Revisa los datos e inténtalo de nuevo.';
  } finally {
    community.busy = false;
    document.getElementById('cm-post-submit').disabled = false;
  }
}

async function publishCommunityDocument(event) {
  event.preventDefault();
  if (!requireDemoLogin() || community.busy) return;
  const error = document.getElementById('cm-doc-error');
  const file = document.getElementById('cm-doc-file').files[0];
  error.textContent = '';
  if (!community.contactsReady) {
    error.textContent = 'Espera a que se carguen los contactos antes de subir el documento.';
    refreshSocial();
    return;
  }
  const recipients = [...community.docRecipients];
  if (recipients.some(id => !state.neighbors.some(neighbor => neighbor.remoteId === id))) {
    error.textContent = 'Quita los contactos que ya no están disponibles antes de subir.';
    return;
  }
  if (recipients.length > 200) {
    error.textContent = 'Puedes seleccionar hasta 200 contactos.';
    return;
  }
  const category = document.getElementById('cm-doc-category').value;
  const title = document.getElementById('cm-doc-title').value.trim();
  const extension = file ? file.name.split('.').pop().toLowerCase() : '';
  if (!file || !communityDocTypes[extension] || file.size === 0 || file.size > 10485760) {
    error.textContent = 'Selecciona un PDF, DOCX, XLSX, JPEG o PNG de hasta 10 MB.';
    return;
  }
  if (!window.isSecureContext || !crypto.randomUUID) {
    error.textContent = 'Se necesita una conexión segura para subir documentos.';
    return;
  }
  community.busy = true;
  const submit = document.getElementById('cm-doc-submit');
  submit.disabled = true;
  renderDocumentRecipients();
  const path = `${state.currentUser.id}/${crypto.randomUUID()}.${extension}`;
  let uploaded = false;
  try {
    const upload = await authClient.storage.from(communityDocsBucket).upload(path, file, { contentType: communityDocTypes[extension] });
    if (upload.error) throw upload.error;
    uploaded = true;
    const { error: rpcError } = await authClient.rpc('rellano_publish_community_document', {
      p_category: category,
      p_title: title,
      p_file_path: path,
      p_recipient_ids: recipients
    });
    if (rpcError) throw rpcError;
    uploaded = false;
    document.getElementById('cm-doc-form').reset();
    community.docRecipients.clear();
    showToast('Documento subido');
    await refreshCommunity();
    if (recipients.length) await refreshMessages();
  } catch (failure) {
    console.error('Error al subir el documento:', failure);
    if (uploaded) {
      try {
        const { error: cleanupError } = await authClient.storage.from(communityDocsBucket).remove([path]);
        if (cleanupError) throw cleanupError;
      } catch (cleanupError) {
        console.error('No se pudo eliminar el archivo sin publicar:', cleanupError);
      }
    }
    error.textContent = 'No se pudo subir el documento. Inténtalo de nuevo.';
  } finally {
    community.busy = false;
    submit.disabled = false;
    renderDocumentRecipients();
  }
}

// ===== Arranque =====
async function initCommunity() {
  if (community.timers.length) return;
  await syncProfile();
  try {
    await refreshBlockRelations();
  } catch (error) {
    console.error('No se pudieron cargar los bloqueos:', error);
    showToast('No se pudieron cargar los bloqueos. Comprueba la configuración de Supabase.');
  }
  await refreshSocial();
  refreshMessages();
  refreshCommunity();
  community.timers = [
    setInterval(() => { if (!document.hidden) refreshMessages(); }, 6000),
    setInterval(() => { if (!document.hidden) refreshSocial(); }, 30000),
    setInterval(() => { if (!document.hidden) refreshCommunity(); }, 30000),
    setInterval(() => {
      if (!document.hidden && !document.getElementById('interest-groups-panel').classList.contains('hidden')) refreshInterestGroups();
    }, 30000)
  ];
}
