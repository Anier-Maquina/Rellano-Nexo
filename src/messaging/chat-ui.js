    // 6. Mensajes / Chat Vecinal
    let newGroupSource = 'neighbors';

    function chatLastMessage(chat) {
      return chat.messages.reduce((latest, message) => {
        if (!latest) return message;
        const latestTimestamp = Number.isFinite(latest.timestamp) ? latest.timestamp : -Infinity;
        const messageTimestamp = Number.isFinite(message.timestamp) ? message.timestamp : -Infinity;
        return messageTimestamp >= latestTimestamp ? message : latest;
      }, null);
    }

    function formatChatListTime(timestamp) {
      if (!Number.isFinite(timestamp)) return '';
      const date = new Date(timestamp);
      const now = new Date();
      if (date.toDateString() === now.toDateString()) {
        return date.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
      }
      const yesterday = new Date(now);
      yesterday.setDate(now.getDate() - 1);
      if (date.toDateString() === yesterday.toDateString()) return 'Ayer';
      return date.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: '2-digit' });
    }

    function filterChats(value) {
      state.chatFilter = value;
      renderChatList();
      lucide.createIcons();
    }

    function showChatList() {
      cancelVoiceNote();
      state.activeChatId = null;
      renderChats();
      lucide.createIcons();
    }

    function renderChatList() {
      const chatList = document.getElementById('chat-list');
      const query = (state.chatFilter || '').trim().toLowerCase();
      const totalUnread = state.chats.filter(chat => chat.unread > 0).length;
      document.getElementById('chat-filters').innerHTML = [
        ['all', 'Todos'],
        ['unread', totalUnread ? `No leídos ${totalUnread}` : 'No leídos'],
        ['groups', 'Grupos']
      ].map(([key, label]) => `<button type="button" onclick="setChatTab('${key}')" aria-pressed="${state.chatTab === key}" class="shrink-0 px-3.5 py-1.5 rounded-full text-sm font-medium border ${state.chatTab === key ? 'bg-brand-100 text-brand-700 border-brand-100' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}">${escapeHtml(label)}</button>`).join('');
      const rows = state.chats
        .map(chat => {
          const latestMessage = chatLastMessage(chat);
          const previewText = !latestMessage ? '' : latestMessage.type === 'voice' || latestMessage.kind === 'voice' ? '🎤 Nota de voz'
            : latestMessage.type === 'ephemeral' ? '🔒 Adjunto seguro'
            : latestMessage.type === 'image' ? '📷 Foto'
            : latestMessage.type === 'file' ? `📄 ${latestMessage.name}`
            : latestMessage.text;
          const preview = !latestMessage
            ? 'Sin mensajes todavía'
            : latestMessage.type === 'system'
              ? latestMessage.text
              : `${chat.isGroup || latestMessage.from === 'me' ? (latestMessage.from === 'me' ? 'Tú' : latestMessage.sender || chat.name) + ': ' : ''}${previewText}`;
          return { chat, preview, timestamp: latestMessage && Number.isFinite(latestMessage.timestamp) ? latestMessage.timestamp : 0, fallbackTime: latestMessage?.time || '' };
        })
        .filter(row => state.chatTab === 'unread' ? row.chat.unread > 0 : state.chatTab === 'groups' ? row.chat.isGroup : true)
        .filter(row => !query || `${row.chat.name} ${row.preview}`.toLowerCase().includes(query))
        .sort((a, b) => b.timestamp - a.timestamp);

      if (!rows.length) {
        chatList.innerHTML = '<p class="p-8 text-center text-sm text-slate-500">No se encontraron grupos ni contactos.</p>';
        return;
      }
      chatList.innerHTML = rows.map(({ chat: c, preview, timestamp, fallbackTime }) => `
        <button type="button" onclick="selectChat('${c.id}')" class="w-full flex items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50">
          ${c.isGroup
            ? '<div class="w-12 h-12 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center shrink-0"><i data-lucide="users" class="w-6 h-6"></i></div>'
            : `<div class="relative shrink-0">
                <img src="${escapeHtml(c.avatar)}" alt="" class="w-12 h-12 rounded-full object-cover" />
                ${c.online ? '<span class="w-3 h-3 rounded-full bg-emerald-500 ring-2 ring-white absolute bottom-0 right-0"></span>' : ''}
              </div>`}
          <div class="min-w-0 flex-1">
            <div class="flex items-baseline justify-between gap-2">
              <p translate="no" class="text-[15px] ${c.unread > 0 ? 'font-extrabold' : 'font-bold'} text-slate-900 truncate">${escapeHtml(c.name)}</p>
              <span class="text-[11px] shrink-0 ${c.unread > 0 ? 'text-brand-600 font-semibold' : 'text-slate-400'}">${escapeHtml(timestamp ? formatChatListTime(timestamp) : fallbackTime)}</span>
            </div>
            <div class="flex items-center justify-between gap-2">
              <p translate="no" class="text-[13px] truncate ${c.unread > 0 ? 'text-slate-800 font-medium' : 'text-slate-500'}">${escapeHtml(preview)}</p>
              <span class="flex items-center gap-1.5 shrink-0">
                ${c.muted ? '<i data-lucide="bell-off" class="w-3.5 h-3.5 text-slate-400"></i>' : ''}
                ${c.unread > 0 ? `<span class="min-w-5 h-5 px-1.5 rounded-full bg-brand-600 text-white text-[11px] font-bold flex items-center justify-center" aria-label="${c.unread} sin leer">${c.unread}</span>` : ''}
              </span>
            </div>
          </div>
        </button>
      `).join('');
    }

    function setChatTab(tab) {
      state.chatTab = tab;
      renderChatList();
      lucide.createIcons();
    }

    function markAllChatsRead() {
      state.chats.forEach(chat => { chat.unread = 0; });
      closeChatMenus();
      renderChatList();
      lucide.createIcons();
      showToast('Todos los chats marcados como leídos');
    }

    function closeChatMenus() {
      document.querySelectorAll('.chat-menu').forEach(menu => menu.classList.add('hidden'));
    }

    function toggleChatMenu(id, event) {
      event?.stopPropagation();
      const menu = document.getElementById(id);
      const wasHidden = menu.classList.contains('hidden');
      closeChatMenus();
      menu.classList.toggle('hidden', !wasHidden);
    }

    document.addEventListener('click', event => {
      if (!event.target.closest('.chat-menu')) closeChatMenus();
    });

    function renderChats() {
      const chatHeader = document.getElementById('chat-header');
      const chatMessages = document.getElementById('chat-messages');
      const activeChat = state.chats.find(c => c.id === state.activeChatId);
      if (activeChat) activeChat.unread = 0;

      renderChatList();
      document.getElementById('chat-list-panel').classList.toggle('hidden', !!activeChat);
      const conversation = document.getElementById('chat-conversation-panel');
      conversation.classList.toggle('hidden', !activeChat);
      conversation.classList.toggle('flex', !!activeChat);
      if (!activeChat) return;

      chatHeader.innerHTML = `
        <div class="flex items-center gap-1 min-w-0 flex-1">
          <button type="button" onclick="showChatList()" aria-label="Volver a chats" class="w-9 h-10 shrink-0 flex items-center justify-center rounded-full hover:bg-white/10">
            <i data-lucide="arrow-left" class="w-5 h-5"></i>
          </button>
          <button type="button" onclick="openChatInfo()" aria-label="Información de ${escapeHtml(activeChat.name)}" class="flex items-center gap-1 min-w-0 text-left">
            ${activeChat.isGroup
              ? '<div class="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center shrink-0"><i data-lucide="users" class="w-5 h-5"></i></div>'
              : `<img src="${escapeHtml(activeChat.avatar)}" alt="" class="w-10 h-10 rounded-full object-cover shrink-0" />`}
            <div class="min-w-0 ml-1.5">
              <h4 translate="no" class="text-sm font-bold truncate">${escapeHtml(activeChat.name)}</h4>
              <p class="text-[11px] text-white/80 truncate">${activeChat.isGroup
                ? escapeHtml(activeChat.participants.join(', '))
                : (activeChat.online ? 'en línea' : escapeHtml(activeChat.portal))}</p>
            </div>
          </button>
        </div>
        <div class="relative flex items-center shrink-0">
          <button type="button" onclick="startCall(true)" aria-label="Videollamada" class="w-9 h-10 flex items-center justify-center rounded-full hover:bg-white/10"><i data-lucide="video" class="w-5 h-5"></i></button>
          <button type="button" onclick="startCall(false)" aria-label="Llamada" class="w-9 h-10 flex items-center justify-center rounded-full hover:bg-white/10"><i data-lucide="phone" class="w-5 h-5"></i></button>
          <button type="button" onclick="toggleChatMenu('chat-menu', event)" aria-label="Más opciones" aria-haspopup="menu" class="w-9 h-10 flex items-center justify-center rounded-full hover:bg-white/10"><i data-lucide="more-vertical" class="w-5 h-5"></i></button>
          <div id="chat-menu" role="menu" class="chat-menu hidden absolute right-0 top-full mt-1 z-20 w-56 bg-white rounded-xl shadow-xl border border-slate-200 py-1 text-sm text-slate-800">
            <button type="button" role="menuitem" onclick="openChatInfo()" class="w-full text-left px-4 py-2.5 hover:bg-slate-50">${activeChat.isGroup ? 'Info. del grupo' : 'Ver contacto'}</button>
            <button type="button" role="menuitem" onclick="toggleChatSearch(true)" class="w-full text-left px-4 py-2.5 hover:bg-slate-50">Buscar</button>
            <button type="button" role="menuitem" onclick="toggleChatMute()" class="w-full text-left px-4 py-2.5 hover:bg-slate-50">${activeChat.muted ? 'Activar notificaciones' : 'Silenciar notificaciones'}</button>
            ${activeChat.remoteId ? '' : `
              <button type="button" role="menuitem" onclick="clearActiveChat()" class="w-full text-left px-4 py-2.5 hover:bg-slate-50">Vaciar chat</button>
              <button type="button" role="menuitem" onclick="deleteActiveChat()" class="w-full text-left px-4 py-2.5 text-rose-600 hover:bg-slate-50">${activeChat.isGroup ? 'Salir del grupo' : 'Eliminar chat'}</button>
            `}
          </div>
        </div>
      `;

      const messageQuery = state.chatMsgFilter.trim().toLowerCase();
      const orderedMessages = activeChat.messages
        .map((message, index) => ({ ...message, originalIndex: index }))
        .filter(message => !messageQuery || `${message.text || ''} ${message.name || ''}`.toLowerCase().includes(messageQuery))
        .sort((a, b) => {
          if (Number.isFinite(a.timestamp) && Number.isFinite(b.timestamp)) {
            return a.timestamp - b.timestamp || a.originalIndex - b.originalIndex;
          }
          return a.originalIndex - b.originalIndex;
        });
      if (messageQuery && !orderedMessages.length) {
        chatMessages.innerHTML = '<p class="p-8 text-center text-sm text-slate-500">No hay mensajes que coincidan.</p>';
        updateComposerButtons();
        return;
      }
      const participantColors = [
        { name: 'text-violet-700', bubble: 'bg-violet-50 border-violet-100' },
        { name: 'text-amber-700', bubble: 'bg-amber-50 border-amber-100' },
        { name: 'text-sky-700', bubble: 'bg-sky-50 border-sky-100' },
        { name: 'text-rose-700', bubble: 'bg-rose-50 border-rose-100' },
        { name: 'text-emerald-700', bubble: 'bg-emerald-50 border-emerald-100' }
      ];
      let previousDay = '';
      chatMessages.innerHTML = orderedMessages.map(m => {
        if (m.type === 'system') {
          return `<div class="flex justify-center py-1"><span class="px-3 py-1 rounded-full bg-white/90 text-[11px] text-slate-500 shadow-sm text-center">${escapeHtml(m.text)}</span></div>`;
        }
        const isMine = m.from === 'me';
        const senderName = isMine ? state.currentUser.name : (m.sender || activeChat.name);
        const participantIndex = activeChat.participants?.indexOf(senderName) ?? -1;
        const colorIndex = participantIndex >= 0
          ? participantIndex % participantColors.length
          : Array.from(senderName).reduce((total, char) => total + char.charCodeAt(0), 0) % participantColors.length;
        const participantColor = participantColors[colorIndex];
        const sentDate = Number.isFinite(m.timestamp) ? new Date(m.timestamp) : null;
        const dayKey = sentDate ? sentDate.toDateString() : '';
        let dayDivider = '';
        if (sentDate && dayKey !== previousDay) {
          const label = dayKey === new Date().toDateString()
            ? 'Hoy'
            : sentDate.toLocaleDateString('es-ES', { day: 'numeric', month: 'long' });
          dayDivider = `<div class="flex justify-center py-1"><span class="px-3 py-1 rounded-full bg-white/90 text-[10px] font-medium text-slate-500 shadow-sm">${escapeHtml(label)}</span></div>`;
          previousDay = dayKey;
        }
        const time = sentDate
          ? sentDate.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
          : (m.time || '');
        const bubbleColor = isMine
          ? 'bg-brand-600 border-brand-600 text-white'
          : `${activeChat.isGroup ? participantColor.bubble : 'bg-white border-slate-200'} text-slate-800`;
        const timeColor = isMine ? 'text-white' : 'text-slate-400';
        const body = m.type === 'ephemeral'
          ? ephemeralBody(m, isMine, senderName)
          : m.type === 'community-document'
          ? `<button type="button" data-community-document="${escapeHtml(m.documentId)}" class="mt-1 flex items-center gap-2 rounded-xl bg-black/10 px-3 py-2 text-left"><i data-lucide="file-text" class="w-5 h-5 shrink-0"></i><span translate="no" class="text-sm font-medium break-words">${escapeHtml(m.text)}</span></button>`
          : m.type === 'voice'
          ? `<div class="mt-1 flex items-center gap-2"><i data-lucide="mic" class="w-4 h-4 shrink-0"></i><audio controls preload="metadata" src="${escapeHtml(m.audioUrl)}" aria-label="Nota de voz de ${escapeHtml(senderName)}" class="h-9 w-full min-w-0"></audio></div><p class="mt-0.5 text-[11px] opacity-80">Nota de voz · ${escapeHtml(formatVoiceDuration(m.duration))}</p>`
          : m.type === 'image'
            ? `<img src="${escapeHtml(m.url)}" alt="${escapeHtml(m.name || 'Imagen')}" class="mt-1 rounded-xl max-h-64 w-full object-cover" />`
            : m.type === 'file'
              ? `<div class="mt-1 flex items-center gap-2 rounded-xl bg-black/10 px-3 py-2"><i data-lucide="file-text" class="w-5 h-5 shrink-0"></i><div class="min-w-0"><p class="text-sm font-medium truncate">${escapeHtml(m.name)}</p><p class="text-[11px] opacity-80">${escapeHtml(m.size || '')}</p></div></div>`
              : `<p translate="no" class="mt-0.5 whitespace-pre-wrap break-words text-sm leading-relaxed">${escapeHtml(m.text)}</p>`;
        const notice = m.type === 'ephemeral' && m.openedAt
          ? `<p role="status" class="w-full rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-800 shadow-sm">${escapeHtml(ephemeralNotice)}</p>`
          : '';
        const openWrap = notice ? `<div class="flex max-w-[88%] sm:max-w-[75%] min-w-[35%] flex-col gap-1">${notice}` : '';
        const closeWrap = notice ? '</div>' : '';
        const articleWidth = notice ? 'w-full' : 'max-w-[88%] sm:max-w-[75%] min-w-[35%]';
        return `
          ${dayDivider}
          <div class="flex ${isMine ? 'justify-end' : 'justify-start'}">
            ${openWrap}
            <article class="${articleWidth} ${m.type === 'voice' || m.kind === 'voice' ? 'w-[88%] sm:w-80' : ''} rounded-2xl border px-3.5 py-2 shadow-sm ${bubbleColor} ${isMine ? 'rounded-br-md' : 'rounded-bl-md'}">
              <p translate="no" class="text-[11px] font-bold ${isMine ? 'text-white' : activeChat.isGroup ? participantColor.name : 'text-brand-700'}">${escapeHtml(senderName)}</p>
              ${body}
              <time ${sentDate ? `datetime="${sentDate.toISOString()}"` : ''} class="mt-1 block text-right text-[10px] ${timeColor}">${escapeHtml(time)}${isMine ? ' ✓✓' : ''}</time>
            </article>
            ${closeWrap}
          </div>
        `;
      }).join('');
      chatMessages.querySelectorAll('[data-ephemeral]').forEach(button => {
        button.addEventListener('click', () => openEphemeralAttachment(Number(button.dataset.ephemeral)));
      });
      chatMessages.querySelectorAll('[data-voice-load]').forEach(button => {
        button.addEventListener('click', () => loadVoiceNote(Number(button.dataset.voiceLoad)));
      });
      chatMessages.querySelectorAll('[data-community-document]').forEach(button => {
        button.addEventListener('click', () => openCommunityChatDocument(button.dataset.communityDocument));
      });
      const chatInput = document.getElementById('chat-input');
      chatInput.placeholder = activeChat.isGroup ? 'Escribe un mensaje al grupo...' : 'Escribe un mensaje...';
      chatInput.setAttribute('aria-label', activeChat.isGroup ? 'Escribe un mensaje al grupo vecinal' : 'Escribe un mensaje');
      chatMessages.scrollTop = chatMessages.scrollHeight;
      updateComposerButtons();
    }

    function ephemeralBody(m, isMine, senderName) {
      const labels = { photo: ['image', 'Foto'], video: ['video', 'Vídeo'], document: ['file-text', 'Documento'], location: ['map-pin', 'Ubicación'], contact: ['user', 'Contacto'], voice: ['mic', 'Nota de voz'] };
      const [icon, label] = labels[m.kind] || ['paperclip', 'Adjunto'];
      const box = text => `<div class="mt-1 flex items-center gap-2 rounded-xl bg-black/10 px-3 py-2"><i data-lucide="${icon}" class="w-5 h-5 shrink-0"></i><span class="min-w-0 text-sm italic">${text}</span></div>`;
      if (m.expiredAt) return box(`${label} caducad${m.kind === 'video' ? 'o' : 'a'}: se eliminó del servidor a los 7 días`);
      if (m.kind === 'voice') {
        const duration = m.data && Number.isFinite(Number(m.data.duration)) ? ` · ${escapeHtml(formatVoiceDuration(Number(m.data.duration)))}` : '';
        const hint = `<p class="mt-0.5 text-[11px] opacity-80">Nota de voz${duration} · se elimina a los 7 días</p>`;
        if (m.audioUrl) return `<div class="mt-1 flex items-center gap-2"><i data-lucide="mic" class="w-4 h-4 shrink-0"></i><audio controls preload="metadata" src="${escapeHtml(m.audioUrl)}" aria-label="Nota de voz de ${escapeHtml(senderName)}" class="h-9 w-full min-w-0"></audio></div>${hint}`;
        return `<button type="button" data-voice-load="${escapeHtml(m.remoteMessageId)}" class="mt-1 flex w-full items-center gap-2 rounded-xl bg-black/10 px-3 py-2 text-left"><i data-lucide="play" class="w-5 h-5 shrink-0"></i><span class="min-w-0 text-sm font-medium">Cargar nota de voz</span></button>${hint}`;
      }
      if (m.openedAt) return box(`${label} descargado y eliminado del servidor`);
      const name = m.fileName ? `<span translate="no" class="block text-[11px] opacity-80 break-words">${escapeHtml(m.fileName)}</span>` : '';
      if (isMine) return box(`${label} enviado · pendiente de abrir${name}`);
      return `<button type="button" data-ephemeral="${escapeHtml(m.remoteMessageId)}" class="mt-1 flex w-full items-center gap-2 rounded-xl bg-black/10 px-3 py-2 text-left"><i data-lucide="${icon}" class="w-5 h-5 shrink-0"></i><span class="min-w-0 text-sm font-medium">Abrir ${label.toLowerCase()} y descargarlo${name}</span></button>`;
    }

    function updateComposerButtons() {
      const recording = !!voiceNote.recorder;
      const hasText = document.getElementById('chat-input').value.trim().length > 0;
      document.getElementById('chat-send-btn').classList.toggle('hidden', recording || !hasText);
      document.getElementById('voice-btn').classList.toggle('hidden', !recording && hasText);
      document.getElementById('chat-camera-btn').classList.toggle('hidden', hasText);
    }

    const CHAT_EMOJIS = ['😀','😂','😊','😍','😘','😎','🤔','😢','😡','👍','👎','🙏','👏','🎉','❤️','🔥','💪','🙌','👋','🤝','🏠','🔑','🚗','🐶','🌞','☕','🍕','🎸'];

    function toggleEmojiPanel(event) {
      const panel = document.getElementById('emoji-panel');
      if (!panel.children.length) {
        panel.innerHTML = CHAT_EMOJIS.map(e => `<button type="button" class="w-9 h-9 text-xl rounded-lg hover:bg-slate-100" onclick="addChatEmoji('${e}', event)">${e}</button>`).join('');
      }
      toggleChatMenu('emoji-panel', event);
    }

    function addChatEmoji(emoji, event) {
      event.stopPropagation();
      const input = document.getElementById('chat-input');
      input.value += emoji;
      input.focus();
      updateComposerButtons();
    }

    function activeChatObj() {
      return state.chats.find(c => c.id === state.activeChatId);
    }

    function sendOwnMessage(chat, extra) {
      if (chat.remoteId) {
        if (extra.text && !extra.type) sendDirectMessage(chat, extra.text);
        else showToast('Los mensajes reales solo admiten texto por ahora');
        return;
      }
      chat.messages.push({ from: 'me', sender: state.currentUser.name, timestamp: Date.now(), ...extra });
      renderChats();
      lucide.createIcons();
      simulateNeighborReply(chat, state.currentUser.id);
    }

    let contactShareChat = null;

    function pickChatFile(kind) {
      closeChatMenus();
      if (!requireDemoLogin()) return;
      const input = document.getElementById('chat-file-input');
      const remote = !!activeChatObj()?.remoteId;
      input.accept = kind === 'gallery' ? 'image/*,video/*' : remote ? '.pdf,.docx,.xlsx,.pptx,.txt' : '*/*';
      input.dataset.kind = kind;
      input.click();
    }

    function handleChatFile(input, kind) {
      const file = input.files[0];
      const chat = activeChatObj();
      input.value = '';
      if (!file || !chat || !requireDemoLogin()) return;
      if (chat.remoteId) {
        sendDirectFile(chat, file);
        return;
      }
      if (file.type.startsWith('image/')) {
        sendOwnMessage(chat, { type: 'image', url: URL.createObjectURL(file), name: file.name });
      } else {
        const size = file.size > 1048576 ? (file.size / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(file.size / 1024)) + ' KB';
        sendOwnMessage(chat, { type: 'file', name: file.name, size });
      }
    }

    function shareChatLocation() {
      closeChatMenus();
      const chat = activeChatObj();
      if (!chat || !requireDemoLogin()) return;
      if (chat.remoteId) sendDirectLocation(chat);
      else sendOwnMessage(chat, { text: '📍 Ubicación compartida: Portal de la comunidad' });
    }

    function shareChatContact() {
      closeChatMenus();
      const chat = activeChatObj();
      if (!chat || !requireDemoLogin()) return;
      if (!state.neighbors.length) {
        showToast('Aún no tienes amigos para compartir');
        return;
      }
      if (chat.remoteId) {
        contactShareChat = chat;
        openContactDialog(true);
        return;
      }
      sendOwnMessage(chat, { text: `👤 Contacto: ${state.neighbors[0].name}` });
    }

    function toggleChatSearch(open) {
      closeChatMenus();
      state.chatSearchOpen = open;
      const bar = document.getElementById('chat-msg-search-bar');
      bar.classList.toggle('hidden', !open);
      bar.classList.toggle('flex', open);
      const input = document.getElementById('chat-msg-search');
      if (open) input.focus();
      else { input.value = ''; state.chatMsgFilter = ''; renderChats(); lucide.createIcons(); }
    }

    function filterChatMessages(value) {
      state.chatMsgFilter = value;
      renderChats();
      lucide.createIcons();
    }

    function toggleChatMute() {
      const chat = activeChatObj();
      closeChatMenus();
      chat.muted = !chat.muted;
      renderChats();
      lucide.createIcons();
      showToast(chat.muted ? 'Chat silenciado' : 'Notificaciones activadas');
    }

    function clearActiveChat() {
      const chat = activeChatObj();
      closeChatMenus();
      if (chat.remoteId) {
        showToast('Los chats directos y su historial se conservan permanentemente.');
        return;
      }
      if (!confirm('¿Vaciar este chat?')) return;
      chat.messages = [];
      renderChats();
      lucide.createIcons();
    }

    function deleteActiveChat() {
      const chat = activeChatObj();
      closeChatMenus();
      if (chat.remoteId) {
        showToast('Los chats directos y su historial se conservan permanentemente.');
        return;
      }
      if (!confirm(chat.isGroup ? `¿Salir del grupo “${chat.name}”?` : '¿Eliminar este chat?')) return;
      state.chats = state.chats.filter(c => c !== chat);
      showChatList();
    }

    function openChatInfo() {
      const chat = activeChatObj();
      closeChatMenus();
      document.getElementById('chat-info-body').innerHTML = chat.isGroup
        ? `<p class="font-bold text-slate-900">${escapeHtml(chat.name)}</p><p class="text-xs text-slate-500 mb-3">Grupo · ${chat.participants.length} participantes</p><ul class="space-y-1 text-sm text-slate-700">${chat.participants.map(p => `<li>${escapeHtml(p)}</li>`).join('')}</ul>`
        : `<div class="flex items-center gap-3"><img src="${escapeHtml(chat.avatar)}" alt="" class="w-14 h-14 rounded-full object-cover" /><div><p class="font-bold text-slate-900">${escapeHtml(chat.name)}</p><p class="text-xs text-slate-500">${escapeHtml(chat.portal || '')}</p></div></div>`;
      if (chat.remoteId && typeof moderationMenu === 'function') {
        const menu = moderationMenu('profile', chat.remoteId, chat.remoteId);
        if (menu) document.getElementById('chat-info-body').append(menu);
      }
      document.getElementById('chat-info-dialog').showModal();
    }

    const call = { timer: null, seconds: 0, connected: false, video: false, chat: null, muted: false };

    function startCall(video) {
      if (!requireDemoLogin()) return;
      const chat = activeChatObj();
      closeChatMenus();
      Object.assign(call, { seconds: 0, connected: false, video, chat, muted: false });
      document.getElementById('call-avatar').src = chat.avatar || '';
      document.getElementById('call-avatar').classList.toggle('hidden', !chat.avatar);
      document.getElementById('call-name').textContent = chat.name;
      document.getElementById('call-status').textContent = video ? 'Videollamada…' : 'Llamando…';
      document.getElementById('call-mute-btn').setAttribute('aria-pressed', 'false');
      document.getElementById('call-dialog').showModal();
      clearInterval(call.timer);
      call.timer = setTimeout(() => {
        call.connected = true;
        call.timer = setInterval(() => {
          call.seconds++;
          document.getElementById('call-status').textContent = formatVoiceDuration(call.seconds);
        }, 1000);
        document.getElementById('call-status').textContent = '0:00';
      }, 2000);
    }

    function toggleCallMute() {
      call.muted = !call.muted;
      document.getElementById('call-mute-btn').setAttribute('aria-pressed', String(call.muted));
      showToast(call.muted ? 'Micrófono silenciado' : 'Micrófono activado');
    }

    function endCall() {
      const dialog = document.getElementById('call-dialog');
      if (dialog.open) dialog.close();
    }

    document.getElementById('call-dialog').addEventListener('close', () => {
      clearTimeout(call.timer);
      clearInterval(call.timer);
      const chat = call.chat;
      if (!chat) return;
      call.chat = null;
      const kind = call.video ? 'Videollamada' : 'Llamada de voz';
      chat.messages.push({
        type: 'system',
        text: call.connected ? `📞 ${kind} · ${formatVoiceDuration(call.seconds)}` : `📞 ${kind} cancelada`,
        timestamp: Date.now()
      });
      if (state.activeChatId === chat.id) { renderChats(); lucide.createIcons(); }
    });

    // Chats
    function selectChat(chatId) {
      cancelVoiceNote();
      closeChatMenus();
      if (state.chatSearchOpen) toggleChatSearch(false);
      state.activeChatId = chatId;
      renderChats();
      lucide.createIcons();
      window.scrollTo({ top: 0 });
    }

    function formatVoiceDuration(seconds) {
      const total = Math.max(0, Math.round(seconds || 0));
      return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
    }

    function openNewGroupDialog() {
      if (!requireDemoLogin()) return;
      document.getElementById('new-group-name').value = '';
      document.getElementById('new-group-error').classList.add('hidden');
      setNewGroupSource('neighbors');
      document.getElementById('new-group-dialog').showModal();
      document.getElementById('new-group-name').focus();
    }

    function setNewGroupSource(source) {
      if (!['neighbors', 'contacts'].includes(source)) return;
      newGroupSource = source;
      const neighborButton = document.getElementById('new-group-source-neighbors');
      const contactButton = document.getElementById('new-group-source-contacts');
      [[neighborButton, 'neighbors'], [contactButton, 'contacts']].forEach(([button, type]) => {
        const selected = type === source;
        button.setAttribute('aria-pressed', String(selected));
        button.className = `flex-1 px-3 py-2 rounded-xl text-sm font-semibold ${selected ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-700'}`;
      });
      renderNewGroupMembers();
    }

    function renderNewGroupMembers() {
      const members = document.getElementById('new-group-members');
      members.replaceChildren();
      const contacts = new Map();
      if (newGroupSource === 'neighbors') {
        state.neighbors.forEach(neighbor => {
          contacts.set(neighbor.remoteId, { id: neighbor.remoteId, name: neighbor.name, avatar: neighbor.avatar });
        });
      } else {
        state.chats.filter(chat => !chat.isGroup).forEach(chat => {
          const id = chat.remoteId || chat.id;
          contacts.set(id, { id, name: chat.name, avatar: chat.avatar });
        });
      }
      if (!contacts.size) {
        const empty = document.createElement('p');
        empty.className = 'px-2 py-3 text-sm text-slate-500';
        empty.textContent = newGroupSource === 'neighbors' ? 'No tienes vecinos disponibles.' : 'No tienes chats directos disponibles.';
        members.append(empty);
        return;
      }
      contacts.forEach(contact => {
        const label = document.createElement('label');
        label.className = 'flex items-center gap-3 p-2 rounded-xl hover:bg-slate-50 text-sm text-slate-800 cursor-pointer';
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.value = contact.id;
        checkbox.dataset.name = contact.name;
        checkbox.className = 'w-4 h-4 accent-teal-600';
        const avatar = document.createElement('img');
        avatar.src = contact.avatar || '';
        avatar.alt = '';
        avatar.className = 'w-8 h-8 rounded-full object-cover';
        const text = document.createElement('span');
        text.className = 'min-w-0 truncate';
        text.textContent = contact.name;
        label.append(checkbox, avatar, text);
        members.append(label);
      });
    }

    function createChatGroup(event) {
      event.preventDefault();
      const name = document.getElementById('new-group-name').value.trim();
      const selected = Array.from(document.querySelectorAll('#new-group-members input:checked'))
        .map(input => ({ id: input.value, name: input.dataset.name }));
      const error = document.getElementById('new-group-error');
      if (!name || !selected.length) {
        error.textContent = !name ? 'Escribe un nombre para el grupo.' : 'Elige al menos una persona para el grupo.';
        error.classList.remove('hidden');
        return;
      }
      if (state.chats.some(chat => chat.name.toLowerCase() === name.toLowerCase())) {
        error.textContent = 'Ya existe un chat con ese nombre.';
        error.classList.remove('hidden');
        return;
      }
      cancelVoiceNote();
      const chat = {
        id: 'group-' + Date.now(),
        name,
        portal: 'Grupo vecinal',
        isGroup: true,
        participants: [...selected.map(contact => contact.name), state.currentUser.name],
        messages: [
          { type: 'system', text: `${state.currentUser.name} creó el grupo “${name}”`, timestamp: Date.now() }
        ]
      };
      state.chats.unshift(chat);
      state.activeChatId = chat.id;
      document.getElementById('new-group-dialog').close();
      renderChats();
      lucide.createIcons();
      document.getElementById('chat-input').focus();
      showToast(`Grupo “${name}” creado`);
    }

    function openContactDialog(sharing = false) {
      if (!requireDemoLogin()) return;
      if (sharing !== true) contactShareChat = null;
      const search = document.getElementById('contact-search');
      search.value = '';
      renderContactList('');
      document.getElementById('contact-dialog').showModal();
      search.focus();
    }

    function renderContactList(query) {
      const q = query.trim().toLowerCase();
      const list = document.getElementById('contact-list');
      const matches = state.neighbors.filter(n => n.name.toLowerCase().includes(q));
      list.replaceChildren(...(matches.length ? matches.map(n => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'w-full flex items-center gap-3 p-2 rounded-xl hover:bg-slate-50 text-left';
        const img = document.createElement('img');
        img.src = n.avatar;
        img.alt = '';
        img.className = 'w-10 h-10 rounded-full object-cover';
        const text = document.createElement('span');
        text.className = 'min-w-0 text-sm text-slate-800';
        text.textContent = n.name;
        btn.append(img, text);
        btn.onclick = () => {
          document.getElementById('contact-dialog').close();
          if (contactShareChat) {
            const target = contactShareChat;
            contactShareChat = null;
            sendDirectContact(target, n);
            return;
          }
          openDirectChat(n.remoteId, n.name);
        };
        return btn;
      }) : [Object.assign(document.createElement('p'), { className: 'p-4 text-center text-sm text-slate-500', textContent: 'No se encontraron contactos.' })]));
    }

    function openChatWith(name, avatar, portal, prefillMessage = '') {
      let chat = state.chats.find(c => c.name === name);
      if (!chat) {
        chat = {
          id: 'c' + Date.now(),
          name,
          portal,
          avatar,
          online: true,
          messages: [
            { from: 'them', sender: name, text: `¡Hola! Soy ${name}. ¿En qué puedo ayudarte?`, timestamp: Date.now() }
          ]
        };
        state.chats.unshift(chat);
      }
      state.activeChatId = chat.id;
      switchTab('mensajes', true);
      lucide.createIcons();
      if (prefillMessage) {
        document.getElementById('chat-input').value = prefillMessage;
        document.getElementById('chat-input').focus();
      }
    }

    function simulateNeighborReply(chat, senderId) {
      setTimeout(() => {
        chat.messages.push({
          from: 'them',
          sender: chat.isGroup
            ? chat.participants.find(participant => participant !== state.currentUser.name) || 'Carmen G.'
            : chat.name,
          text: '¡Recibido vecino! Te contesto en un momento con todos los detalles.',
          timestamp: Date.now()
        });
        if (state.activeTab !== 'mensajes' || state.activeChatId !== chat.id) chat.unread = (chat.unread || 0) + 1;
        if (!chat.muted && state.currentUser.isLoggedIn && state.currentUser.id === senderId) {
          addNotification(`Respuesta simulada de ${chat.name}.`);
        }
        if (state.activeTab === 'mensajes') {
          renderChats();
          lucide.createIcons();
        }
      }, 900);
    }

    function sendChatMessage(e) {
      e.preventDefault();
      if (!requireDemoLogin()) return;
      const input = document.getElementById('chat-input');
      const text = input.value.trim();
      if (!text) return;

      const chat = state.chats.find(c => c.id === state.activeChatId);
      if (chat && chat.remoteId) {
        sendDirectMessage(chat, text);
        input.value = '';
        return;
      }
      if (chat) {
        chat.messages.push({ from: 'me', sender: state.currentUser.name, text, timestamp: Date.now() });
        input.value = '';
        renderChats();
        lucide.createIcons();
        simulateNeighborReply(chat, state.currentUser.id);
      }
    }

    // Notas de voz
    const voiceNote = { recorder: null, stream: null, chunks: [], startedAt: 0, timer: null, discard: false, chat: null };

    function setRecordingUI(isRecording) {
      document.getElementById('chat-input-wrap').classList.toggle('hidden', isRecording);
      const recorder = document.getElementById('voice-recorder');
      recorder.classList.toggle('hidden', !isRecording);
      recorder.classList.toggle('flex', isRecording);
      const button = document.getElementById('voice-btn');
      button.setAttribute('aria-pressed', String(isRecording));
      button.setAttribute('aria-label', isRecording ? 'Enviar nota de voz' : 'Grabar nota de voz');
      button.className = 'w-11 h-11 shrink-0 flex items-center justify-center rounded-full transition-colors ' +
        (isRecording ? 'bg-brand-600 hover:bg-brand-700 text-white' : 'bg-brand-100 hover:bg-brand-50 text-brand-700');
      button.innerHTML = `<i data-lucide="${isRecording ? 'send' : 'mic'}" class="w-5 h-5"></i>`;
      document.getElementById('voice-timer').textContent = '0:00';
      updateComposerButtons();
      lucide.createIcons();
    }

    function releaseVoiceResources() {
      clearInterval(voiceNote.timer);
      voiceNote.stream?.getTracks().forEach(track => track.stop());
      voiceNote.recorder = null;
      voiceNote.stream = null;
      voiceNote.chat = null;
    }

    async function toggleVoiceRecording() {
      if (voiceNote.recorder) {
        voiceNote.discard = false;
        voiceNote.recorder.stop();
        return;
      }
      if (!requireDemoLogin()) return;
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        showToast('Tu navegador no permite grabar notas de voz');
        return;
      }
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (error) {
        showToast('Permite el acceso al micrófono para grabar una nota de voz');
        return;
      }
      const recorder = new MediaRecorder(stream);
      Object.assign(voiceNote, { recorder, stream, chunks: [], startedAt: Date.now(), discard: false, chat: state.chats.find(c => c.id === state.activeChatId) });
      recorder.addEventListener('dataavailable', event => { if (event.data.size) voiceNote.chunks.push(event.data); });
      recorder.addEventListener('stop', () => {
        const { chat, chunks, discard, startedAt } = voiceNote;
        const duration = (Date.now() - startedAt) / 1000;
        const mimeType = recorder.mimeType || 'audio/webm';
        releaseVoiceResources();
        setRecordingUI(false);
        if (discard || !chat) return;
        if (duration < 1 || !chunks.length) {
          showToast('La nota de voz es demasiado corta');
          return;
        }
        const blob = new Blob(chunks, { type: mimeType });
        if (chat.remoteId) {
          sendDirectVoice(chat, blob, mimeType, duration);
          return;
        }
        chat.messages.push({
          from: 'me',
          sender: state.currentUser.name,
          type: 'voice',
          audioUrl: URL.createObjectURL(blob),
          duration,
          timestamp: Date.now()
        });
        if (state.activeChatId === chat.id) {
          renderChats();
          lucide.createIcons();
        }
        simulateNeighborReply(chat, state.currentUser.id);
      });
      recorder.start();
      voiceNote.timer = setInterval(() => {
        document.getElementById('voice-timer').textContent = formatVoiceDuration((Date.now() - voiceNote.startedAt) / 1000);
      }, 250);
      setRecordingUI(true);
    }

    function cancelVoiceNote() {
      if (!voiceNote.recorder) return;
      voiceNote.discard = true;
      if (voiceNote.recorder.state !== 'inactive') voiceNote.recorder.stop();
    }

