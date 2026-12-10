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

