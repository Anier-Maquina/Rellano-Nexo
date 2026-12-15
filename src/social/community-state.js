/** @typedef {{id: string, display_name: string, portal: string|null}} NeighborProfile */
/** @typedef {{id: string, requester_id: string, addressee_id: string, status: 'pending'|'accepted'}} Friendship */

const community = {
  profiles: /** @type {Map<string, NeighborProfile>} */ (new Map()),
  friendships: /** @type {Friendship[]} */ ([]),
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
const interestGroups = { groups: [], members: [], expandedRequests: new Set(), loading: null, busy: false };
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

function profileAvatarUrl(path) {
  return path && authClient ? authClient.storage.from('rellano-avatars').getPublicUrl(path).data.publicUrl : null;
}

function cmAvatar(userId) {
  return profileAvatarUrl(community.profiles.get(userId)?.avatar_path) || defaultNeighborAvatar;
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

// ===== Arranque =====
async function initCommunity() {
  if (community.timers.length) return;
  await syncProfile();
  await loadMyProfile();
  try {
    await refreshBlockRelations();
  } catch (error) {
    console.error('No se pudieron cargar los bloqueos:', error);
    showToast('No se pudieron cargar los bloqueos. Comprueba la configuración de Supabase.');
  }
  await refreshSocial();
  if (typeof loadCommunityFeed === 'function') await loadCommunityFeed();
  refreshMessages();
  refreshCommunity();
  community.timers = [
    setInterval(() => { if (!document.hidden) refreshMessages(); }, 6000),
    setInterval(() => { if (!document.hidden) refreshSocial(); }, 30000),
    setInterval(() => { if (!document.hidden) refreshCommunity(); }, 30000),
    setInterval(() => {
      if (!document.hidden && state.activeTab === 'inicio' && !document.querySelector('#posts-feed input:focus')) loadCommunityFeed();
    }, 30000),
    setInterval(() => {
      if (!document.hidden && !document.getElementById('interest-groups-panel').classList.contains('hidden')) refreshInterestGroups();
    }, 30000)
  ];
}
