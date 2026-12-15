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

// Carga el nombre y la foto guardados; el perfil guardado manda sobre los datos del registro.
async function loadMyProfile() {
  if (!authClient || !state.currentUser.isLoggedIn) return;
  try {
    const { data, error } = await authClient.rpc('rellano_get_my_profile');
    if (error) throw error;
    const profile = Array.isArray(data) ? data[0] : data;
    if (!profile || !state.currentUser.isLoggedIn) return;
    if (profile.display_name) state.currentUser.name = profile.display_name;
    const avatar = profileAvatarUrl(profile.avatar_path);
    if (avatar) state.currentUser.avatar = avatar;
    state.currentUser.avatarPath = profile.avatar_path || null;
    if (typeof profile.notifications_enabled === 'boolean') state.notificationsEnabled = profile.notifications_enabled;
    renderAuthHeader();
    if (state.activeTab === 'ajustes') renderProfile();
    lucide.createIcons();
  } catch (error) {
    console.error('No se pudo cargar el perfil:', error);
  }
}

// Guarda el nombre y, si se indica, la foto ya subida. Devuelve true si se guardó.
async function saveProfileRemote(avatarPath = null) {
  if (!authClient || !state.currentUser.isLoggedIn) return false;
  try {
    const { error } = await authClient.rpc('rellano_save_profile', { p_name: state.currentUser.name, p_avatar_path: avatarPath, p_notifications: state.notificationsEnabled });
    if (error) throw error;
    if (avatarPath) state.currentUser.avatarPath = avatarPath;
    return true;
  } catch (error) {
    console.error('No se pudo guardar el perfil:', error);
    return false;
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
        authClient.from('rellano_profiles').select('id, display_name, portal, avatar_path').order('display_name').limit(1000),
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
        .map(id => ({ id, remoteId: id, name: cmName(id), portal: '', avatar: cmAvatar(id) }));
      state.neighbors.forEach(neighbor => ensureDirectChat(neighbor.remoteId));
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
  img.src = cmAvatar(profile.id);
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
  img.src = cmAvatar(profile.id);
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
function showInterestGroups(create, mine) {
  if (!requireDemoLogin()) return;
  interestGroups.mineOnly = !!mine;
  document.getElementById('interest-groups-heading').textContent = mine ? 'Tus Grupos' : 'Grupos públicos';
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
  const me = state.currentUser.id;
  const isMember = group => group.owner_id === me || interestGroups.members.some(member => member.group_id === group.id && member.user_id === me && member.status === 'accepted');
  const groups = interestGroups.mineOnly
    ? interestGroups.groups.filter(isMember)
    : interestGroups.groups.filter(group => !isMember(group));
  if (!groups.length) list.append(cmEl('p', interestGroups.mineOnly ? 'Todavía no perteneces a ningún grupo.' : 'No hay más grupos públicos para explorar por ahora.', 'text-sm text-slate-500'));
  groups.forEach(group => {
    const card = cmEl('article', null, 'p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2');
    const menu = moderationMenu('group', group.id, group.owner_id);
    if (menu) card.append(menu);
    const header = cmEl('div', null, 'flex items-center gap-3');
    const avatar = cmEl('div', null, 'w-12 h-12 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center shrink-0 overflow-hidden border border-slate-200');
    if (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(group.photo || '')) {
      const photo = document.createElement('img');
      photo.src = group.photo;
      photo.alt = `Foto de ${group.name}`;
      photo.className = 'w-full h-full object-cover';
      avatar.append(photo);
    } else {
      avatar.textContent = (group.name || '?').trim().charAt(0).toUpperCase();
    }
    const title = cmEl('h3', group.name, 'font-bold text-slate-900 break-words min-w-0 flex-1', true);
    const viewButton = cmButton('Ver grupo', 'shrink-0 px-4 py-2 rounded-xl bg-white border border-brand-600 text-brand-700 text-sm font-semibold hover:bg-brand-50', () => openInterestGroup(group.id));
    if (interestGroups.mineOnly) header.append(avatar, title, viewButton);
    else header.append(avatar, title);
    card.append(header);
    card.append(cmEl('p', group.description, 'text-sm text-slate-600 whitespace-pre-wrap break-words', true));
    if (!interestGroups.mineOnly) card.append(viewButton);
    const admin = group.owner_id === state.currentUser.id;
    const myMembership = interestGroups.members.find(member => member.group_id === group.id && member.user_id === state.currentUser.id);
    if (admin) {
      card.append(cmEl('p', 'Eres administrador de este grupo', 'text-xs font-semibold text-brand-700'));
      const pending = interestGroups.members.filter(member => member.group_id === group.id && member.status === 'pending');
      if (interestGroups.mineOnly) {
        const expanded = interestGroups.expandedRequests.has(group.id);
        const toggle = cmButton(`Solicitudes de entrada${pending.length ? ` (${pending.length})` : ''}`, 'w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-100', () => {
          if (interestGroups.expandedRequests.has(group.id)) interestGroups.expandedRequests.delete(group.id);
          else interestGroups.expandedRequests.add(group.id);
          renderInterestGroups();
        });
        toggle.setAttribute('aria-expanded', String(expanded));
        card.append(toggle);
        if (expanded) {
          const requests = cmEl('div', null, 'space-y-2');
          if (!pending.length) requests.append(cmEl('p', 'No hay solicitudes pendientes.', 'text-xs text-slate-500'));
          pending.forEach(member => {
            const row = cmEl('div', null, 'flex flex-wrap items-center gap-2 p-2 rounded-xl bg-white');
            const photo = cmEl('img', null, 'w-10 h-10 rounded-full object-cover border border-slate-200 shrink-0');
            photo.src = cmAvatar(member.user_id);
            photo.alt = '';
            row.append(photo, cmEl('span', cmName(member.user_id), 'flex-1 min-w-0 text-sm font-semibold', true));
            row.append(
              cmButton('Aceptar', 'px-3 py-2 bg-brand-600 text-white text-xs font-semibold rounded-lg', () => respondInterestGroup(group.id, member.user_id, true)),
              cmButton('Eliminar', 'px-3 py-2 bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg', () => respondInterestGroup(group.id, member.user_id, false))
            );
            requests.append(row);
          });
          card.append(requests);
        }
      }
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
  renderGroupDetail();
}

// ===== Panel de grupo a pantalla completa =====
const groupDetail = { id: null, tab: 'debates', viewing: false, posts: [], busy: false };

function openInterestGroup(id) {
  groupDetail.id = id;
  groupDetail.tab = 'debates';
  groupDetail.viewing = false;
  groupDetail.posts = [];
  document.getElementById('group-detail').hidden = false;
  renderGroupDetail();
  document.getElementById('group-detail').focus();
  document.getElementById('group-detail').querySelector('.overflow-y-auto').scrollTop = 0;
  loadGroupPosts();
}

function closeInterestGroup() {
  groupDetail.id = null;
  document.getElementById('group-detail').hidden = true;
}

function setGroupTab(tab) {
  groupDetail.tab = tab;
  renderGroupDetail();
}

function viewInterestGroup() {
  groupDetail.viewing = true;
  renderGroupDetail();
  loadGroupPosts();
}

async function loadGroupPosts() {
  const id = groupDetail.id;
  if (!id || !authClient) return;
  try {
    const { data, error } = await authClient.from('rellano_interest_posts').select('*').eq('group_id', id).order('created_at', { ascending: false }).limit(50);
    if (error) throw error;
    if (groupDetail.id !== id) return;
    groupDetail.posts = data;
    renderGroupDetail();
  } catch (error) {
    console.error('Error al cargar los debates del grupo:', error);
  }
}

async function publishGroupPost(event) {
  event.preventDefault();
  const id = groupDetail.id;
  const input = document.getElementById('group-composer-input');
  const text = input.value.trim();
  if (!id || !text || groupDetail.busy || !requireDemoLogin()) return;
  groupDetail.busy = true;
  try {
    const { error } = await authClient.rpc('rellano_create_interest_post', { p_group: id, p_body: text });
    if (error) throw error;
    input.value = '';
    await loadGroupPosts();
    showToast('Publicado en el grupo');
  } catch (error) {
    console.error('Error al publicar en el grupo:', error);
    document.getElementById('group-composer-hint').textContent = 'No se pudo publicar. Inténtalo de nuevo.';
  } finally {
    groupDetail.busy = false;
  }
}

function renderGroupDetail() {
  const panel = document.getElementById('group-detail');
  if (!groupDetail.id || panel.hidden) return;
  const group = interestGroups.groups.find(item => item.id === groupDetail.id);
  if (!group) { closeInterestGroup(); return; }
  const me = state.currentUser.id;
  const admin = group.owner_id === me;
  const accepted = interestGroups.members.filter(member => member.group_id === group.id && member.status === 'accepted');
  const membership = interestGroups.members.find(member => member.group_id === group.id && member.user_id === me);
  const isMember = admin || membership?.status === 'accepted';
  const pending = membership?.status === 'pending';
  const privacy = group.is_private ? 'Privado' : 'Público';
  const canView = isMember || (groupDetail.viewing && !group.is_private);
  document.getElementById('group-detail-title').textContent = group.name;
  document.getElementById('group-detail-description').textContent = group.description;
  document.getElementById('group-detail-meta').textContent = admin ? 'Administras este grupo · ' + privacy : (isMember ? 'Eres miembro · ' + privacy : 'Grupo ' + privacy.toLowerCase());
  const actions = document.getElementById('group-detail-actions');
  actions.replaceChildren();
  const actionClass = 'px-3 py-1.5 rounded-full text-xs font-semibold border border-brand-600 text-brand-700 hover:bg-brand-50 disabled:opacity-60';
  if (admin) {
    actions.append(cmButton(group.is_private ? 'Hacer público' : 'Hacer privado', actionClass, () => interestGroupAction('rellano_set_interest_group_privacy', { p_group: group.id, p_private: !group.is_private }, group.is_private ? 'El grupo ahora es público' : 'El grupo ahora es privado')));
  } else if (!isMember) {
    actions.append(cmButton('Ver grupo', actionClass, viewInterestGroup));
    const join = cmButton(pending ? 'Solicitud enviada' : 'Unirse al grupo', 'px-3 py-1.5 rounded-full text-xs font-semibold bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-60', () => requestInterestGroup(group.id));
    join.disabled = pending;
    actions.append(join);
  }
  const composerInput = document.getElementById('group-composer-input');
  const composerSubmit = document.getElementById('group-composer-submit');
  composerInput.disabled = !isMember;
  composerSubmit.disabled = !isMember;
  document.getElementById('group-composer-avatar').src = state.currentUser.avatar || '';
  document.getElementById('group-composer-hint').textContent = isMember ? '' : (pending ? 'Podrás publicar cuando el administrador apruebe tu solicitud.' : 'Únete al grupo y espera la aprobación del administrador para publicar.');
  const avatar = document.getElementById('group-detail-avatar');
  avatar.replaceChildren();
  if (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(group.photo || '')) {
    const photo = document.createElement('img');
    photo.src = group.photo;
    photo.alt = '';
    photo.className = 'w-full h-full object-cover';
    avatar.append(photo);
  } else {
    avatar.textContent = (group.name || '?').trim().charAt(0).toUpperCase();
  }
  [['debates', 'group-tab-debates'], ['files', 'group-tab-files'], ['members', 'group-tab-members']].forEach(([tab, id]) => {
    const button = document.getElementById(id);
    const active = groupDetail.tab === tab;
    button.setAttribute('aria-selected', String(active));
    button.className = 'flex-1 px-3 py-3 text-sm font-semibold border-b-2 ' + (active ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500');
  });
  const body = document.getElementById('group-detail-body');
  body.replaceChildren();
  if (!canView) {
    body.append(cmEl('p', group.is_private && groupDetail.viewing ? 'Este grupo es privado. Solicita unirte para ver su contenido.' : 'Pulsa «Ver grupo» para explorar su contenido o «Unirse al grupo» para solicitar la entrada.', 'py-8 text-center text-sm text-slate-500'));
    return;
  }
  if (groupDetail.tab === 'members') {
    body.append(cmEl('h3', 'Miembros (' + accepted.length + ')', 'text-sm font-bold text-slate-800'));
    accepted.forEach(member => {
      body.append(cmEl('p', cmName(member.user_id) + (member.user_id === group.owner_id ? ' · Administrador' : ''), 'p-3 rounded-xl bg-slate-50 text-sm font-semibold', true));
    });
    if (admin) {
      const pending = interestGroups.members.filter(member => member.group_id === group.id && member.status === 'pending');
      body.append(cmEl('h3', 'Solicitudes de entrada', 'pt-2 text-sm font-bold text-slate-800'));
      if (!pending.length) body.append(cmEl('p', 'No hay solicitudes pendientes.', 'text-xs text-slate-500'));
      pending.forEach(member => {
        const row = cmEl('div', null, 'flex flex-wrap items-center gap-2 p-2 rounded-xl bg-slate-50');
        const photo = cmEl('img', null, 'w-10 h-10 rounded-full object-cover border border-slate-200 shrink-0');
        photo.src = cmAvatar(member.user_id);
        photo.alt = '';
        row.append(photo, cmEl('span', cmName(member.user_id), 'flex-1 min-w-0 text-sm font-semibold', true));
        row.append(
          cmButton('Aceptar', 'px-3 py-2 bg-brand-600 text-white text-xs font-semibold rounded-lg', () => respondInterestGroup(group.id, member.user_id, true)),
          cmButton('Eliminar', 'px-3 py-2 bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg', () => respondInterestGroup(group.id, member.user_id, false))
        );
        body.append(row);
      });
    }
  } else if (groupDetail.tab === 'files') {
    body.append(cmEl('p', 'Todavía no hay archivos en este grupo.', 'py-8 text-center text-sm text-slate-500'));
  } else {
    if (!groupDetail.posts.length) body.append(cmEl('p', 'Todavía no hay debates en este grupo.', 'py-8 text-center text-sm text-slate-500'));
    groupDetail.posts.forEach(post => {
      const card = cmEl('article', null, 'p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1');
      card.append(cmEl('p', post.author_id === me ? 'Tú' : cmName(post.author_id), 'text-xs font-bold text-slate-800', true));
      card.append(cmEl('p', post.body, 'text-sm text-slate-700 whitespace-pre-wrap break-words', true));
      card.append(cmEl('p', new Date(post.created_at).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' }), 'text-[11px] text-slate-500'));
      body.append(card);
    });
  }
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

const interestPhotoTypes = ['image/jpeg', 'image/png', 'image/webp'];

function resetInterestPhoto() {
  interestGroups.photo = null;
  const preview = document.getElementById('interest-photo-preview');
  const icon = document.getElementById('interest-photo-icon');
  if (preview) { preview.removeAttribute('src'); preview.classList.add('hidden'); }
  if (icon) icon.classList.remove('hidden');
}

// Reduce la imagen a una miniatura JPEG cuadrada de 128 px para guardarla en la propia fila del grupo.
async function pickInterestPhoto(input) {
  const file = input.files && input.files[0];
  const error = document.getElementById('interest-form-error');
  if (!file) return;
  if (!interestPhotoTypes.includes(file.type) || file.size > 8 * 1024 * 1024) {
    input.value = '';
    error.textContent = 'La foto debe ser JPG, PNG o WebP de hasta 8 MB.';
    return;
  }
  error.textContent = '';
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const size = 128;
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    canvas.getContext('2d').drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, size, size);
    interestGroups.photo = canvas.toDataURL('image/jpeg', 0.8);
    const preview = document.getElementById('interest-photo-preview');
    preview.src = interestGroups.photo;
    preview.classList.remove('hidden');
    document.getElementById('interest-photo-icon').classList.add('hidden');
  } catch (photoError) {
    console.error('Error al procesar la foto del grupo:', photoError);
    input.value = '';
    resetInterestPhoto();
    error.textContent = 'No se pudo usar esa imagen. Prueba con otra.';
  } finally {
    URL.revokeObjectURL(url);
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
  const created = await interestGroupAction('rellano_create_interest_group', { p_name: name, p_description: description, p_photo: interestGroups.photo || null }, 'Grupo creado');
  submit.disabled = false;
  if (created) {
    document.getElementById('interest-group-form').reset();
    resetInterestPhoto();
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
  return interestGroupAction('rellano_respond_interest_group', { p_group: group, p_user: user, p_accept: accept }, accept ? 'Solicitud aceptada' : 'Solicitud eliminada');
}

