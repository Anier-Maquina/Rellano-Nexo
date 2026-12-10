/**
 * @typedef {{id: string, author_id: string, author_name: string,
 *   kind: 'circular'|'incident'|'certificate', title: string, body: string,
 *   recipient_ids: string[]|null, created_at: string}} CommunityPost
 */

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

/** @param {CommunityPost} post */
function visibilityLabel(post) {
  if (!post.recipient_ids) return 'Visible para todos los vecinos';
  if (post.author_id === state.currentUser.id) {
    return `Solo visible para ti y ${post.recipient_ids.length} destinatario(s): ${post.recipient_ids.map(cmName).join(', ')}`;
  }
  return 'Dirigido a ti. Solo lo ven el autor y los destinatarios.';
}

/** @param {CommunityPost} post */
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

