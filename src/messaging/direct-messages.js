/**
 * @typedef {{id: number, sender_id: string, recipient_id: string, body: string,
 *   created_at: string, read_at: string|null, document_id: string|null}} RemoteMessage
 */

// ===== Mensajería real =====
function ensureDirectChat(userId) {
  const id = 'u-' + userId;
  let chat = state.chats.find(item => item.id === id);
  if (!chat) {
    chat = { id, remoteId: userId, name: cmName(userId), portal: 'Vecino', avatar: cmAvatar(userId), online: false, unread: 0, messages: [] };
    state.chats.unshift(chat);
  }
  chat.name = cmName(userId);
  chat.avatar = cmAvatar(userId);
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

/** @param {RemoteMessage[]} rows @param {boolean} notify */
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
    chat.messages.push({ from: mine ? 'me' : 'them', sender: mine ? state.currentUser.name : chat.name, text: row.body, timestamp: Date.parse(row.created_at), remoteMessageId: row.id, ...(row.document_id ? { type: 'community-document', documentId: row.document_id } : {}), ...(row.attachment_kind ? { type: 'ephemeral', kind: row.attachment_kind, fileName: row.attachment_name, mime: row.attachment_mime, size: row.attachment_size, path: row.attachment_path, data: row.attachment_data, openedAt: row.attachment_opened_at, expiredAt: row.attachment_expired_at } : {}) });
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
      const fields = 'id, sender_id, recipient_id, body, created_at, read_at, document_id, attachment_kind, attachment_path, attachment_name, attachment_mime, attachment_size, attachment_data, attachment_opened_at, attachment_expired_at';
      let rows;
      if (community.messagesLoaded) {
        const { data, error } = await authClient.from('rellano_messages').select(fields)
          .gt('id', community.lastMessageId).order('id', { ascending: true }).limit(200);
        if (error) throw error;
        if (!state.currentUser.isLoggedIn || revision !== community.blockRevision) return;
        rows = data;
      } else {
        const pageSize = 500;
        let beforeId = null;
        rows = [];
        while (true) {
          let query = authClient.from('rellano_messages').select(fields);
          if (beforeId !== null) query = query.lt('id', beforeId);
          const { data, error } = await query.order('id', { ascending: false }).limit(pageSize);
          if (error) throw error;
          if (!state.currentUser.isLoggedIn || revision !== community.blockRevision) return;
          rows.push(...data);
          if (data.length < pageSize) break;
          beforeId = data[data.length - 1].id;
        }
        rows.reverse();
      }
      const added = mergeMessages(rows, community.messagesLoaded);
      community.messagesLoaded = true;
      const changed = await refreshAttachmentStates();
      await markActiveChatRead();
      if ((added || changed) && state.activeTab === 'mensajes') {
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

