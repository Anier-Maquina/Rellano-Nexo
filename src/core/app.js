    const appShareText = 'Únete a El Rellano. Una nueva red social para vecinos y amigos.';
    const appShareUrl = 'https://rellano-nexo.netlify.app';

    async function shareApp() {
      if (navigator.share) {
        try {
          await navigator.share({ text: appShareText, url: appShareUrl });
          return;
        } catch (error) {
          if (error.name === 'AbortError') return;
          console.error('No se pudo abrir el selector para compartir:', error);
        }
      }
      document.getElementById('share-app-message').value = `${appShareText}\n${appShareUrl}`;
      document.getElementById('share-app-status').textContent = '';
      document.getElementById('share-app-dialog').showModal();
    }

    async function copyAppShare() {
      const message = document.getElementById('share-app-message');
      const status = document.getElementById('share-app-status');
      if (!navigator.clipboard || !navigator.clipboard.writeText) {
        message.focus();
        message.select();
        status.textContent = 'Selecciona y copia el mensaje manualmente.';
        return;
      }
      try {
        await navigator.clipboard.writeText(message.value);
        status.textContent = 'Mensaje copiado.';
      } catch (error) {
        console.error('No se pudo copiar el mensaje:', error);
        message.focus();
        message.select();
        status.textContent = 'No se pudo copiar. Copia el mensaje seleccionado manualmente.';
      }
    }

    /** @typedef {{id: string, name: string, portal: string, avatar: string, isLoggedIn: boolean, bio: string}} CurrentUser */

    // Estado inicial de la aplicación
    const state = {
      currentUser: /** @type {CurrentUser} */ ({
        id: '',
        name: '',
        portal: '',
        avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=150&q=80',
        isLoggedIn: false,
        bio: ''
      }),
      activeTab: 'inicio',
      feedScope: 'community',
      searchQuery: '',
      composerImage: '',
      composerColor: '',
      notificationsEnabled: true,
      notifications: [],
      stories: [
        {
          id: 's1',
          name: 'Elena M.',
          avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=150&q=80',
          time: 'Hace 20 min',
          image: 'https://images.unsplash.com/photo-1519331379826-f10be5486c6f?auto=format&fit=crop&w=600&q=80',
          caption: '☀️ ¡Menuda mañana soleada tenemos hoy en los jardines del Rellano!',
          seen: false
        },
        {
          id: 's2',
          name: 'Pablo R.',
          avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=150&q=80',
          time: 'Hace 45 min',
          image: 'https://images.unsplash.com/photo-1511379938547-c1f69419868d?auto=format&fit=crop&w=600&q=80',
          caption: '🎸 Preparando las clases de guitarra de esta tarde. ¡Queda un hueco libre!',
          seen: false
        },
        {
          id: 's3',
          name: 'Sra. Carmen',
          avatar: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&w=150&q=80',
          time: 'Hace 1 h',
          image: 'https://images.unsplash.com/photo-1524995997946-a1c2e315a42f?auto=format&fit=crop&w=600&q=80',
          caption: '📚 Ya tenemos las mesas montadas en el parque para el mercadillo de libros.',
          seen: false
        },
        {
          id: 's4',
          name: 'Jorge T.',
          avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=150&q=80',
          time: 'Hace 2 h',
          image: 'https://images.unsplash.com/photo-1581578731548-c64695cc6952?auto=format&fit=crop&w=600&q=80',
          caption: '🔧 Revisando las luces del portal 2, ya funciona todo perfectamente.',
          seen: false
        },
        {
          id: 's5',
          name: 'Marta L.',
          avatar: 'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?auto=format&fit=crop&w=150&q=80',
          time: 'Hace 3 h',
          image: 'https://images.unsplash.com/photo-1488459716781-31db52582fe9?auto=format&fit=crop&w=600&q=80',
          caption: '🧺 Puestos listos para el mercadillo artesanal de este sábado.',
          seen: true
        }
      ],
      posts: [
        {
          id: 'p1',
          author: 'Sra. Carmen G.',
          role: 'Portal 1 · 1ºB',
          avatar: 'https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&w=150&q=80',
          time: '13 min',
          category: 'Evento',
          content: '¡Hoy en el parque: mercadillo de libros! Hemos traído novelas, cuentos infantiles y libros de cocina para intercambiar o llevarse a precios simbólicos. ¡Pasaos a saludar!',
          images: [
            'https://images.unsplash.com/photo-1524995997946-a1c2e315a42f?auto=format&fit=crop&w=500&q=80',
            'https://images.unsplash.com/photo-1512820790803-83ca734da794?auto=format&fit=crop&w=500&q=80',
            'https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?auto=format&fit=crop&w=500&q=80'
          ],
          likes: 24,
          likedByMe: false,
          likedNames: 'Sofía L., Diego V.',
          comments: [
            { author: 'Sofía L.', text: '¡Qué maravilla Carmen! Bajo en 10 minutos con los peques.' },
            { author: 'Diego V.', text: 'Yo llevo dos cajas de novelas policíacas que ya me he leído.' }
          ]
        },
        {
          id: 'p2',
          author: 'Diego P.',
          role: 'Portal 3 · 4ºA',
          avatar: 'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?auto=format&fit=crop&w=150&q=80',
          time: '48 min',
          category: 'Aviso',
          content: 'Recordad vecinos que mañana martes de 9:30 a 12:30 cortan el agua en los portales 2 y 3 por la revisión anual de contadores. Avisad a los mayores del bloque por si acaso.',
          images: [],
          likes: 18,
          likedByMe: true,
          likedNames: 'Tú, Laura S.',
          comments: [
            { author: 'Laura S.', text: '¡Mil gracias por avisar Diego! No había visto el cartel del ascensor.' }
          ]
        },
        {
          id: 'p3',
          author: 'Javier Ortega',
          role: 'Portal 2 · 2ºC',
          avatar: 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?auto=format&fit=crop&w=150&q=80',
          time: '2 h',
          category: 'Recomendación',
          content: 'Acabo de contratar un servicio de puesta a punto de terraza y jardinería desde la sección de Anuncios de VeciNexo y ha quedado impecable. ¡Muy recomendable tenerlo integrado para el barrio!',
          images: [
            'https://images.unsplash.com/photo-1558904541-efa843a96f01?auto=format&fit=crop&w=800&q=80'
          ],
          likes: 31,
          likedByMe: false,
          likedNames: 'Marta L., Carlos M.',
          comments: []
        }
      ],
      ads: [
        {
          id: 'ad1',
          title: 'Profesor de Guitarra',
          provider: 'Profesional de ejemplo',
          price: '20€/hr',
          category: 'clases',
          desc: 'Clases particulares de guitarra española y acústica para todos los niveles, a domicilio o en mi estudio del portal 2.',
          image: 'https://images.unsplash.com/photo-1510915361894-db8b60106cb1?auto=format&fit=crop&w=300&q=80'
        },
        {
          id: 'ad2',
          title: 'Canguro disponible',
          provider: 'Profesional de ejemplo',
          price: '12€/hr',
          category: 'cuidado',
          desc: 'Estudiante de Educación Infantil con referencias en la comunidad. Disponible tardes y fines de semana.',
          image: 'https://images.unsplash.com/photo-1503454537195-1dcabb73ffb9?auto=format&fit=crop&w=300&q=80'
        },
        {
          id: 'ad3',
          title: 'Jardinería',
          provider: 'Profesional de ejemplo',
          price: '25€/hr',
          category: 'hogar',
          desc: 'Ejemplo de servicio de mantenimiento de jardines y terrazas.',
          image: 'https://images.unsplash.com/photo-1488459716781-31db52582fe9?auto=format&fit=crop&w=300&q=80'
        },
        {
          id: 'ad4',
          title: 'Manitas y Bricolaje',
          provider: 'Profesional de ejemplo',
          price: '18€/hr',
          category: 'hogar',
          desc: 'Montaje de muebles, colgar cuadros, ajuste de persianas y pequeñas reparaciones del hogar.',
          image: 'https://images.unsplash.com/photo-1581578731548-c64695cc6952?auto=format&fit=crop&w=300&q=80'
        }
      ],
      neighbors: [],
      chats: [],
      activeChatId: null,
      chatFilter: '',
      chatTab: 'all',
      chatMsgFilter: '',
      chatSearchOpen: false
    };

    // ==================== RENDERIZADO PRINCIPAL ====================
    function escapeHtml(value) {
      return String(value).replace(/[&<>"']/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
      })[char]);
    }

    function renderAll() {
      renderAuthHeader();
      renderStories();
      renderPosts();
      if (typeof renderStorageWall === 'function') renderStorageWall();
      renderAds();
      if (typeof renderSocial === 'function') renderSocial();
      renderChats();
      renderCommunity();
      renderNotifications();
      lucide.createIcons();
    }

    // 1. Cabecera y estado de sesión
    function renderAuthHeader() {
      const desktopArea = document.getElementById('desktop-auth-area');
      const composerAvatar = document.getElementById('composer-avatar');

      if (state.currentUser.isLoggedIn) {
        composerAvatar.src = state.currentUser.avatar;
        desktopArea.innerHTML = `
          <div class="flex items-center gap-3">
            <button onclick="switchTab('ajustes')" class="flex items-center gap-2.5 bg-slate-100/80 hover:bg-slate-200/70 pl-2 pr-3.5 py-1.5 rounded-xl transition-colors">
              <img src="${state.currentUser.avatar}" alt="${escapeHtml(state.currentUser.name)}" class="w-7 h-7 rounded-full object-cover border border-brand-500" />
              <div class="text-left leading-tight">
                <p translate="no" class="text-xs font-bold text-slate-800">${escapeHtml(state.currentUser.name)}</p>
                <p class="text-[10px] text-slate-500">${escapeHtml(state.currentUser.portal)}</p>
              </div>
            </button>
          </div>
        `;
      } else {
        desktopArea.replaceChildren();
      }
    }

    // 5. Directorio de vecinos y amistades: ver src/social/social.js


    // ==================== INTERACCIONES Y EVENTOS ====================

    function requireDemoLogin() {
      if (state.currentUser.isLoggedIn) return true;
      openAuthModal('login');
      showToast('Inicia sesión para continuar en la demostración');
      return false;
    }

    function renderCommunity() {
      if (typeof refreshCommunity === 'function') refreshCommunity();
    }

    function renderNotifications() {
      const list = document.getElementById('notifications-list');
      list.replaceChildren();
      document.getElementById('notification-badge').classList.toggle('hidden', !state.notifications.some(item => !item.read));
      if (!state.notifications.length) {
        list.textContent = 'No hay notificaciones.';
        list.className = 'space-y-2 mt-4 text-sm text-slate-500';
        return;
      }
      list.className = 'space-y-2 mt-4';
      state.notifications.forEach(item => {
        const row = document.createElement('p');
        row.className = `p-3 rounded-xl text-sm ${item.read ? 'bg-slate-50 text-slate-600' : 'bg-brand-50 text-brand-800 font-semibold'}`;
        if (item.storageItem) {
          const label = document.createElement('span');
          label.textContent = item.storageItem.kind === 'sale' ? 'Nueva venta' : 'Nuevo préstamo';
          const detail = document.createElement('span');
          detail.setAttribute('translate', 'no');
          detail.textContent = `: ${item.storageItem.owner_name} — ${item.storageItem.title}`;
          row.append(label, detail);
        } else {
          row.textContent = item.text;
        }
        list.append(row);
      });
    }

    function addNotification(text) {
      if (!state.notificationsEnabled) return;
      state.notifications.unshift({ text, read: false });
      renderNotifications();
    }

    function markNotificationsRead() {
      state.notifications.forEach(item => { item.read = true; });
      renderNotifications();
    }

    function renderProfile() {
      const loggedIn = state.currentUser.isLoggedIn;
      document.getElementById('profile-name').value = state.currentUser.name;
      document.getElementById('profile-photo-preview').src = state.currentUser.avatar || '';
      document.getElementById('profile-notifications').checked = state.notificationsEnabled;
      document.querySelectorAll('#view-ajustes form[onsubmit="saveProfile(event)"] input, #view-ajustes form[onsubmit="saveProfile(event)"] textarea, #view-ajustes form[onsubmit="saveProfile(event)"] button').forEach(element => { element.disabled = !loggedIn; });
      document.getElementById('profile-login').classList.toggle('hidden', loggedIn);
      document.getElementById('profile-logout').classList.toggle('hidden', !loggedIn);
    }

    // Reduce la foto a un cuadrado JPEG de 256 px, la sube al almacenamiento y la guarda en el perfil.
    async function uploadProfilePhoto(input) {
      const file = input.files && input.files[0];
      const status = document.getElementById('profile-photo-status');
      input.value = '';
      if (!file || !requireDemoLogin()) return;
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) {
        status.textContent = 'La foto debe ser JPG, PNG o WebP de hasta 8 MB.';
        return;
      }
      status.textContent = 'Subiendo foto…';
      const url = URL.createObjectURL(file);
      let uploadedPath = null;
      try {
        const image = new Image();
        image.src = url;
        await image.decode();
        const size = 256;
        const side = Math.min(image.naturalWidth, image.naturalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        canvas.getContext('2d').drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, size, size);
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
        if (!blob) throw new Error('No se pudo procesar la imagen');
        const bucket = authClient.storage.from('rellano-avatars');
        uploadedPath = `${state.currentUser.id}/avatar-${Date.now()}.jpg`;
        const upload = await bucket.upload(uploadedPath, blob, { contentType: 'image/jpeg' });
        if (upload.error) throw upload.error;
        if (!(await saveProfileRemote(uploadedPath))) throw new Error('No se pudo guardar el perfil');
        const previousPath = state.currentUser.avatarPath;
        state.currentUser.avatarPath = uploadedPath;
        state.currentUser.avatar = profileAvatarUrl(uploadedPath);
        uploadedPath = null;
        if (previousPath && previousPath !== state.currentUser.avatarPath) bucket.remove([previousPath]);
        document.getElementById('profile-photo-preview').src = state.currentUser.avatar;
        status.textContent = 'Foto de perfil guardada.';
        renderAuthHeader();
        lucide.createIcons();
      } catch (error) {
        console.error('Error al subir la foto de perfil:', error);
        if (uploadedPath) authClient.storage.from('rellano-avatars').remove([uploadedPath]);
        status.textContent = 'No se pudo guardar la foto. Comprueba la conexión e inténtalo de nuevo.';
      } finally {
        URL.revokeObjectURL(url);
      }
    }

    async function saveProfile(event) {
      event.preventDefault();
      if (!requireDemoLogin()) return;
      const name = document.getElementById('profile-name').value.trim();
      if (!name) {
        showToast('Escribe un nombre para el perfil');
        return;
      }
      const previousName = state.currentUser.name;
      state.currentUser.name = name;
      state.notificationsEnabled = document.getElementById('profile-notifications').checked;
      if (!(await saveProfileRemote())) {
        state.currentUser.name = previousName;
        document.getElementById('profile-name').value = previousName;
        showToast('No se pudo guardar el perfil. Inténtalo de nuevo.');
        return;
      }
      renderAuthHeader();
      lucide.createIcons();
      showToast('Perfil guardado');
    }
    function switchTab(tabName, keepChat = false) {
      if (!state.currentUser.isLoggedIn) {
        openAuthModal('login');
        return;
      }
      state.activeTab = tabName;
      ['inicio', 'social', 'comunidad', 'mensajes', 'anuncios', 'notificaciones', 'ajustes'].forEach(t => {
        const el = document.getElementById(`view-${t}`);
        if (el) el.classList.toggle('hidden', t !== tabName);
      });

      // Actualizar estado activo en navegación escritorio
      document.querySelectorAll('.nav-item').forEach(btn => {
        const isCurrent = btn.dataset.tab === tabName;
        btn.className = isCurrent
          ? 'nav-item w-full flex items-center justify-between px-4 py-3 rounded-xl text-sm font-semibold transition-all bg-brand-50 text-brand-700'
          : 'nav-item w-full flex items-center justify-between px-4 py-3 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-50 transition-all';
      });

      // Actualizar estado activo en barra inferior móvil
      document.querySelectorAll('.mobile-nav-btn').forEach(btn => {
        const isCurrent = btn.dataset.mobileTab === tabName;
        btn.classList.toggle('text-brand-600', isCurrent);
        btn.classList.toggle('font-semibold', isCurrent);
        btn.classList.toggle('text-slate-500', !isCurrent);
        btn.classList.toggle('font-medium', !isCurrent);
        if (isCurrent) btn.setAttribute('aria-current', 'page');
        else btn.removeAttribute('aria-current');
      });

      if (tabName !== 'mensajes') cancelVoiceNote();
      if (tabName === 'mensajes') {
        if (!keepChat) state.activeChatId = null;
        renderChats();
        lucide.createIcons();
      }
      if (tabName === 'comunidad') renderCommunity();
      if (tabName === 'social' && typeof refreshSocial === 'function') refreshSocial();
      document.querySelector('#app-shell > header').classList.toggle('hidden', tabName === 'social');
      if (tabName === 'ajustes') {
        renderProfile();
        if (typeof refreshResidence === 'function') refreshResidence();
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    // Búsqueda en tiempo real
    function handleSearch(val) {
      state.searchQuery = val;
      const clearBtn = document.getElementById('clear-search-btn');
      if (clearBtn) clearBtn.classList.toggle('hidden', !val);
      renderPosts();
      if (typeof renderStorageWall === 'function') renderStorageWall();
      renderAds();
      lucide.createIcons();
    }

    function clearSearch() {
      state.searchQuery = '';
      document.getElementById('desktop-search').value = '';
      document.getElementById('clear-search-btn').classList.add('hidden');
      renderPosts();
      if (typeof renderStorageWall === 'function') renderStorageWall();
      renderAds();
      lucide.createIcons();
    }

    // Toast helper
    let toastTimeout = null;
    function showToast(msg) {
      const toast = document.getElementById('toast');
      document.getElementById('toast-message').textContent = msg;
      toast.classList.remove('hidden');
      toast.classList.add('flex');
      clearTimeout(toastTimeout);
      toastTimeout = setTimeout(() => {
        toast.classList.add('hidden');
        toast.classList.remove('flex');
      }, 3200);
    }

    // Inicialización al cargar
    window.addEventListener('DOMContentLoaded', () => {
      const track = document.getElementById('demo-ads-track');
      const duplicate = track.firstElementChild.cloneNode(true);
      duplicate.setAttribute('aria-hidden', 'true');
      track.append(duplicate);
      const viewport = adsViewport();
      viewport.addEventListener('pointerenter', e => { adsScroll.hover = e.pointerType === 'mouse'; });
      viewport.addEventListener('pointerleave', () => { adsScroll.hover = false; });
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) requestAnimationFrame(tickDemoAds);
      renderAll();
      initLanguage();
      initAuth();
    });
