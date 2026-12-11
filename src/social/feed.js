    // 2. Historias de Vecinos
    function renderStories() {
      const container = document.getElementById('stories-container');
      let html = `
        <button onclick="openCreateStoryModal()" class="flex flex-col items-center gap-1.5 shrink-0 group cursor-pointer">
          <div class="w-16 h-16 rounded-full border-2 border-dashed border-brand-500 bg-brand-50/70 group-hover:bg-brand-100/70 flex items-center justify-center transition-colors relative">
            <div class="w-8 h-8 rounded-full bg-brand-600 text-white flex items-center justify-center shadow-xs group-hover:scale-110 transition-transform">
              <i data-lucide="plus" class="w-5 h-5"></i>
            </div>
          </div>
          <span class="text-xs font-semibold text-brand-700">Tu Historia</span>
        </button>
      `;

      state.stories.forEach(story => {
        html += `
          <button onclick="openStoryViewer('${story.id}')" class="flex flex-col items-center gap-1.5 shrink-0 group cursor-pointer">
            <div class="w-16 h-16 rounded-full ${story.seen ? 'story-ring-seen' : 'story-ring'} transition-transform group-hover:scale-105">
              <img src="${story.avatar}" alt="${escapeHtml(story.name)}" class="w-full h-full rounded-full object-cover border-2 border-white" />
            </div>
            <span class="text-xs font-medium text-slate-700 max-w-[68px] truncate">${escapeHtml(story.name)}</span>
          </button>
        `;
      });

      container.innerHTML = html;
    }

    // 3. Muro de Publicaciones
    function renderPosts() {
      const feed = document.getElementById('posts-feed');
      const query = state.searchQuery.toLowerCase().trim();

      const filteredPosts = state.posts.filter(p => 
        !query || 
        p.content.toLowerCase().includes(query) || 
        p.author.toLowerCase().includes(query) ||
        p.category.toLowerCase().includes(query)
      );

      if (filteredPosts.length === 0) {
        feed.innerHTML = `
          <div class="bg-white rounded-2xl p-8 text-center border border-slate-200/70">
            <p class="text-sm font-semibold text-slate-700">No se encontraron publicaciones para "${state.searchQuery}"</p>
            <button onclick="clearSearch()" class="mt-2 text-xs font-semibold text-brand-600 hover:underline">Limpiar búsqueda</button>
          </div>
        `;
        return;
      }

      const categoryColors = {
        'Evento': 'bg-emerald-50 text-emerald-700 border-emerald-200/60',
        'Aviso': 'bg-amber-50 text-amber-700 border-amber-200/60',
        'Recomendación': 'bg-sky-50 text-sky-700 border-sky-200/60',
        'Petición': 'bg-rose-50 text-rose-700 border-rose-200/60'
      };

      feed.innerHTML = filteredPosts.map((post, index) => {
        let imagesHtml = '';
        if (!post.textOnImage && post.images && post.images.length > 0) {
          if (post.images.length === 1) {
            imagesHtml = `
              <div class="mt-3 rounded-xl overflow-hidden border border-slate-100">
                <img src="${post.images[0]}" alt="Foto publicación" class="w-full h-60 object-cover" />
              </div>
            `;
          } else {
            imagesHtml = `
              <div class="mt-3 grid grid-cols-3 gap-2 rounded-xl overflow-hidden">
                ${post.images.map(img => `
                  <img src="${img}" alt="Galería vecinal" class="w-full h-28 sm:h-36 object-cover rounded-lg hover:opacity-95 transition-opacity" />
                `).join('')}
              </div>
            `;
          }
        }

        const badgeClass = categoryColors[post.category] || 'bg-slate-100 text-slate-700';
        const safeContent = escapeHtml(post.content);
        const postContent = post.textOnImage || post.backgroundColor
          ? `<div class="mt-3 relative min-h-[15rem] rounded-xl overflow-hidden flex items-center justify-center p-6" style="background-color:${post.backgroundColor || '#334155'}">
               ${post.textOnImage ? `<img src="${post.images[0]}" alt="Foto de la publicación" class="absolute inset-0 w-full h-full object-cover" /><div class="absolute inset-0 bg-black/50"></div>` : ''}
               <p translate="no" class="relative text-white text-center text-lg font-semibold leading-relaxed whitespace-pre-wrap break-words max-w-full">${safeContent}</p>
             </div>`
          : `<p translate="no" class="mt-3 text-sm text-slate-700 leading-relaxed whitespace-pre-line break-words">${safeContent}</p>`;

        return `
          <article class="bg-white rounded-2xl p-4 sm:p-5 shadow-xs border border-slate-200/70 animate-fade-in">
            <!-- Cabecera del Post -->
            <div class="flex items-start justify-between gap-2">
              <div class="flex items-center gap-3">
                <img src="${post.avatar}" alt="${escapeHtml(post.author)}" class="w-10 h-10 rounded-full object-cover border border-slate-200" />
                <div>
                  <div class="flex items-center gap-2 flex-wrap">
                    <h3 translate="no" class="text-sm font-bold text-slate-900">${escapeHtml(post.author)}</h3>
                    <span class="text-[11px] font-semibold px-2 py-0.5 rounded-full border ${badgeClass}">${post.category}</span>
                  </div>
                  <div class="flex items-center gap-1.5 text-xs text-slate-400 mt-0.5">
                    <span>${post.time}</span>
                    <span>·</span>
                    <span>${escapeHtml(post.role)}</span>
                    <span>·</span>
                    <i data-lucide="globe" class="w-3 h-3"></i>
                  </div>
                </div>
              </div>
              <button onclick="showToast('Opciones de publicación: Guardar o Reportar')" class="text-slate-400 hover:text-slate-600 p-1 rounded-lg">
                <i data-lucide="more-horizontal" class="w-5 h-5"></i>
              </button>
            </div>

            <!-- Texto del Post -->
            ${postContent}

            <!-- Galería de Imágenes -->
            ${imagesHtml}

            <!-- Contador de Reacciones y Comentarios -->
            <div class="mt-3.5 pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <div class="flex items-center gap-1.5">
                <span class="inline-flex -space-x-1">
                  <span class="w-5 h-5 rounded-full bg-brand-600 text-white flex items-center justify-center ring-2 ring-white">
                    <i data-lucide="thumbs-up" class="w-2.5 h-2.5"></i>
                  </span>
                  <span class="w-5 h-5 rounded-full bg-coral-500 text-white flex items-center justify-center ring-2 ring-white">
                    <i data-lucide="heart" class="w-2.5 h-2.5"></i>
                  </span>
                </span>
                <span class="font-medium text-slate-600">${post.likes}</span>
                <span class="hidden sm:inline text-slate-400">· ${post.likedNames}</span>
              </div>
              <button onclick="toggleComments('${post.id}')" class="hover:underline text-slate-500">
                ${post.comments.length} ${post.comments.length === 1 ? 'comentario' : 'comentarios'}
              </button>
            </div>

            <!-- Botones de Acción -->
            <div class="mt-2 pt-2 border-t border-slate-100 grid grid-cols-3 gap-1">
              <button onclick="toggleLike('${post.id}')" class="flex items-center justify-center gap-2 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors ${post.likedByMe ? 'text-brand-600 bg-brand-50/70' : 'text-slate-600 hover:bg-slate-50'}">
                <i data-lucide="thumbs-up" class="w-4 h-4 ${post.likedByMe ? 'fill-brand-600' : ''}"></i>
                <span>Me gusta</span>
              </button>
              <button onclick="focusCommentInput('${post.id}')" class="flex items-center justify-center gap-2 py-2 rounded-xl text-xs sm:text-sm font-semibold text-slate-600 hover:bg-slate-50 transition-colors">
                <i data-lucide="message-circle" class="w-4 h-4"></i>
                <span>Comentar</span>
              </button>
              <button onclick="sharePost('${post.id}')" class="flex items-center justify-center gap-2 py-2 rounded-xl text-xs sm:text-sm font-semibold text-slate-600 hover:bg-slate-50 transition-colors">
                <i data-lucide="share-2" class="w-4 h-4"></i>
                <span>Compartir</span>
              </button>
            </div>

            <!-- Sección de Comentarios -->
            <div id="comments-box-${post.id}" class="mt-3 pt-3 border-t border-slate-100 space-y-2.5">
              ${post.comments.map(c => `
                <div class="bg-slate-50 rounded-xl px-3 py-2 text-xs">
                  <span translate="no" class="font-bold text-slate-800">${escapeHtml(c.author)}: </span>
                  <span translate="no" class="text-slate-600">${escapeHtml(c.text)}</span>
                </div>
              `).join('')}
              <form onsubmit="addComment(event, '${post.id}')" class="flex items-center gap-2 pt-1">
                <input 
                  type="text" 
                  id="comment-input-${post.id}"
                  placeholder="Escribe un comentario..." 
                  class="flex-1 bg-slate-100 focus:bg-white border border-transparent focus:border-brand-500 rounded-xl px-3 py-2 text-xs outline-none transition-all"
                />
                <button type="submit" class="text-xs font-semibold text-brand-600 hover:text-brand-700 px-3 py-2 rounded-xl hover:bg-brand-50 transition-colors">
                  Enviar
                </button>
              </form>
            </div>
          </article>
          ${(index + 1) % 3 === 0 ? `<section class="sponsored-section bg-white rounded-2xl p-4 shadow-xs border border-slate-200/70" aria-label="Patrocinios">
            <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h2 class="text-base font-bold text-slate-900">Patrocinios</h2>
              <button type="button" data-ad-publish onclick="openAdPublish()" class="text-xs font-semibold text-brand-700 hover:underline">Publica tu negocio aquí</button>
            </div>
            <div class="sponsor-carousel relative">
              <button type="button" onclick="scrollSponsors(this, -1)" aria-label="Patrocinios anteriores" class="absolute left-0 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-white shadow-md border border-slate-200">‹</button>
              <div class="sponsor-items flex gap-3 overflow-x-auto no-scrollbar scroll-smooth pb-1" onclick="openAdFromEvent(event)"></div>
              <button type="button" onclick="scrollSponsors(this, 1)" aria-label="Patrocinios siguientes" class="absolute right-0 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-white shadow-md border border-slate-200">›</button>
            </div>
          </section>` : ''}
        `;
      }).join('');
      if (typeof renderSponsoredSections === 'function') {
        renderSponsoredSections();
      } else {
        feed.querySelectorAll('[data-ad-publish]').forEach(button => { button.disabled = true; });
        feed.querySelectorAll('.sponsor-items').forEach(carousel => { carousel.textContent = 'No se pudo cargar la publicidad. Recarga la página.'; });
      }
    }

    /** @param {'community'|'public'} scope */
    function setFeedScope(scope) {
      if (!['community', 'public'].includes(scope)) return;
      state.feedScope = scope;
      ['community', 'public'].forEach(name => {
        const selected = name === scope;
        const button = document.getElementById('scope-' + name);
        button.setAttribute('aria-pressed', String(selected));
        button.className = 'flex-1 min-w-0 py-2 text-xs sm:text-sm font-semibold border-b-2 '
          + (selected ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500');
        const content = document.getElementById('feed-' + name + '-content');
        content.hidden = !selected;
        content.classList.toggle('hidden', !selected);
      });
      switchTab('inicio');
      if (scope === 'public' && typeof authClient !== 'undefined' && authClient) loadPublicFeed();
    }

    async function loadPublicFeed() {
      const status = document.getElementById('public-feed-status');
      const list = document.getElementById('public-feed-list');
      status.textContent = 'Cargando publicaciones públicas…';
      list.replaceChildren();
      try {
        const { data, error } = await authClient.from('rellano_feed_posts')
          .select('id, author_id, body, created_at')
          .eq('visibility', 'public')
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(50);
        if (error) throw error;
        const authorIds = [...new Set(data.map(post => post.author_id))];
        let profilesById = new Map();
        if (authorIds.length) {
          const profiles = await authClient.from('rellano_profiles').select('id, display_name').in('id', authorIds);
          if (profiles.error) throw profiles.error;
          profilesById = new Map(profiles.data.map(profile => [profile.id, profile.display_name]));
        }
        data.forEach(post => {
          const card = document.createElement('article');
          card.className = 'bg-white rounded-2xl p-4 border border-slate-200/70';
          const author = document.createElement('p');
          author.className = 'text-sm font-bold text-slate-900';
          author.textContent = profilesById.get(post.author_id) || 'Vecino';
          const date = document.createElement('p');
          date.className = 'mt-1 text-xs text-slate-500';
          date.textContent = new Date(post.created_at).toLocaleString(document.documentElement.lang || 'es');
          const body = document.createElement('p');
          body.className = 'mt-3 text-sm text-slate-700 whitespace-pre-wrap break-words';
          body.textContent = post.body;
          card.append(author, date, body);
          if (post.author_id !== state.currentUser.id) {
            const relationship = typeof friendshipWith === 'function' ? friendshipWith(post.author_id) : null;
            const connect = document.createElement('button');
            connect.type = 'button';
            connect.className = 'mt-3 text-sm font-semibold text-brand-700';
            connect.textContent = relationship?.status === 'accepted'
              ? 'Ya sois amigos'
              : relationship?.status === 'pending' && relationship.requester_id === state.currentUser.id
                ? 'Solicitud enviada'
                : relationship?.status === 'pending' ? 'Aceptar solicitud de amistad' : 'Añadir amigo';
            connect.disabled = relationship?.status === 'accepted'
              || (relationship?.status === 'pending' && relationship.requester_id === state.currentUser.id);
            if (!connect.disabled) {
              connect.addEventListener('click', async () => {
                if (typeof requestFriend !== 'function') {
                  status.textContent = 'No se pudo cargar la gestión de amistades. Recarga la página.';
                  return;
                }
                await requestFriend(post.author_id);
                await loadPublicFeed();
              });
            }
            card.append(connect);
          }
          list.append(card);
        });
        status.textContent = data.length ? `${data.length} publicaciones públicas recientes.` : 'Todavía no hay publicaciones públicas.';
      } catch (error) {
        console.error('No se pudo cargar el feed público:', error);
        status.textContent = 'No se pudieron cargar las publicaciones públicas. Comprueba la conexión y la configuración de Supabase.';
      }
    }

    // Publicar nuevo post
    function toggleComposer() {
      const panel = document.getElementById('composer-panel');
      const opening = panel.classList.contains('hidden');
      panel.classList.toggle('hidden', !opening);
      document.getElementById('composer-toggle').setAttribute('aria-expanded', String(opening));
      if (opening) document.getElementById('post-input').focus();
    }

    function updateComposerBackground() {
      const input = document.getElementById('post-input');
      const hasBackground = Boolean(state.composerImage || state.composerColor);
      input.style.backgroundColor = state.composerColor || '';
      input.style.backgroundImage = state.composerImage
        ? `linear-gradient(rgba(0,0,0,.5), rgba(0,0,0,.5)), url("${state.composerImage}")`
        : '';
      input.style.backgroundSize = hasBackground ? 'cover' : '';
      input.style.backgroundPosition = hasBackground ? 'center' : '';
      input.classList.toggle('text-white', hasBackground);
      input.classList.toggle('placeholder-white', hasBackground);
      input.classList.toggle('text-center', hasBackground);
      input.classList.toggle('min-h-[15rem]', hasBackground);
      input.classList.toggle('text-slate-800', !hasBackground);
      input.classList.toggle('placeholder-slate-400', !hasBackground);
      document.querySelectorAll('#composer-colors button').forEach(button => {
        const selected = !state.composerImage && button.dataset.color === state.composerColor;
        button.setAttribute('aria-pressed', String(selected));
        button.classList.toggle('ring-2', selected);
        button.classList.toggle('ring-brand-600', selected);
        button.classList.toggle('ring-offset-2', selected);
      });
      document.getElementById('remove-composer-image').classList.toggle('hidden', !state.composerImage);
    }

    function selectComposerImage(input) {
      const file = input.files[0];
      if (!file) return;
      if (!file.type.startsWith('image/')) {
        input.value = '';
        showToast('Selecciona un archivo de imagen válido');
        return;
      }
      if (state.composerImage) URL.revokeObjectURL(state.composerImage);
      state.composerImage = URL.createObjectURL(file);
      state.composerColor = '';
      updateComposerBackground();
    }

    function removeComposerImage() {
      if (state.composerImage) URL.revokeObjectURL(state.composerImage);
      state.composerImage = '';
      document.getElementById('composer-file').value = '';
      updateComposerBackground();
    }

    function selectComposerColor(color) {
      removeComposerImage();
      state.composerColor = color;
      updateComposerBackground();
    }

    function publishPost() {
      if (!state.currentUser.isLoggedIn) {
        openAuthModal('login');
        showToast('Inicia sesión para publicar en el muro');
        return;
      }
      const input = document.getElementById('post-input');
      const category = document.getElementById('post-category').value;
      const text = input.value.trim();

      if (!text && !state.composerImage) {
        showToast('Escribe un mensaje antes de publicar');
        return;
      }

      const newPost = {
        id: 'p' + Date.now(),
        author: state.currentUser.name,
        role: state.currentUser.portal,
        avatar: state.currentUser.avatar,
        time: 'Ahora mismo',
        category: category,
        content: text,
        images: state.composerImage ? [state.composerImage] : [],
        textOnImage: Boolean(state.composerImage),
        backgroundColor: state.composerColor,
        likes: 1,
        likedByMe: true,
        likedNames: 'Tú',
        comments: []
      };

      state.posts.unshift(newPost);
      input.value = '';
      state.composerImage = '';
      removeComposerImage();
      state.composerColor = '';
      updateComposerBackground();
      toggleComposer();
      renderPosts();
      lucide.createIcons();
      showToast('¡Publicado en el muro de tu comunidad!');
    }

    // Likes y Comentarios
    function toggleLike(postId) {
      const post = state.posts.find(p => p.id === postId);
      if (!post) return;
      post.likedByMe = !post.likedByMe;
      post.likes += post.likedByMe ? 1 : -1;
      renderPosts();
      lucide.createIcons();
    }

    function focusCommentInput(postId) {
      const input = document.getElementById(`comment-input-${postId}`);
      if (input) input.focus();
    }

    function addComment(e, postId) {
      e.preventDefault();
      const input = document.getElementById(`comment-input-${postId}`);
      const text = input.value.trim();
      if (!text) return;

      const post = state.posts.find(p => p.id === postId);
      if (post) {
        post.comments.push({
          author: state.currentUser.isLoggedIn ? state.currentUser.name : 'Vecino Invitado',
          text
        });
        renderPosts();
        lucide.createIcons();
      }
    }

    function sharePost(postId) {
      const post = state.posts.find(item => item.id === postId);
      if (post) showToast(`Compartir publicación de ${post.author} (demostración)`);
    }

    // Historias
    let storyTimer = null;
    let storyDraftImage = '';
    let storyDraftColor = '#0f766e';

    function updateStoryPreview() {
      const preview = document.getElementById('story-preview');
      preview.style.backgroundColor = storyDraftColor || '#334155';
      preview.style.backgroundImage = storyDraftImage
        ? `linear-gradient(rgba(0,0,0,.4), rgba(0,0,0,.4)), url("${storyDraftImage}")`
        : '';
      preview.style.backgroundSize = 'cover';
      preview.style.backgroundPosition = 'center';
      const caption = document.getElementById('story-preview-caption');
      const text = document.getElementById('new-story-caption').value;
      if (text) caption.setAttribute('translate', 'no');
      else caption.removeAttribute('translate');
      caption.textContent = text || 'Vista previa de tu historia';
      document.querySelectorAll('#story-colors button').forEach(button => {
        const selected = !storyDraftImage && button.dataset.color === storyDraftColor;
        button.setAttribute('aria-pressed', String(selected));
        button.classList.toggle('ring-2', selected);
        button.classList.toggle('ring-brand-600', selected);
        button.classList.toggle('ring-offset-2', selected);
      });
    }

    function selectStoryImage(input) {
      const file = input.files[0];
      if (!file) return;
      if (!file.type.startsWith('image/')) {
        input.value = '';
        showToast('Selecciona un archivo de imagen válido');
        return;
      }
      if (storyDraftImage) URL.revokeObjectURL(storyDraftImage);
      storyDraftImage = URL.createObjectURL(file);
      storyDraftColor = '';
      updateStoryPreview();
    }

    function selectStoryColor(color) {
      if (storyDraftImage) URL.revokeObjectURL(storyDraftImage);
      storyDraftImage = '';
      storyDraftColor = color;
      document.getElementById('story-file').value = '';
      updateStoryPreview();
    }

    function openStoryViewer(storyId) {
      const story = state.stories.find(s => s.id === storyId);
      if (!story) return;
      story.seen = true;
      renderStories();
      lucide.createIcons();

      document.getElementById('story-viewer-avatar').src = story.avatar;
      document.getElementById('story-viewer-name').textContent = story.name;
      document.getElementById('story-viewer-time').textContent = story.time;
      const image = document.getElementById('story-viewer-img');
      image.classList.toggle('hidden', !story.image);
      if (story.image) image.src = story.image;
      else image.removeAttribute('src');
      document.getElementById('story-viewer-background').style.backgroundColor = story.backgroundColor || '#0f766e';
      document.getElementById('story-viewer-caption').textContent = story.caption;

      const modal = document.getElementById('story-viewer-modal');
      const bar = document.getElementById('story-progress-bar');
      modal.classList.remove('hidden');
      bar.style.width = '0%';

      clearInterval(storyTimer);
      let progress = 0;
      storyTimer = setInterval(() => {
        progress += 2.5;
        bar.style.width = `${progress}%`;
        if (progress >= 100) {
          closeStoryViewer();
        }
      }, 100);
    }

    function closeStoryViewer() {
      clearInterval(storyTimer);
      document.getElementById('story-viewer-modal').classList.add('hidden');
    }

    function openCreateStoryModal() {
      document.getElementById('create-story-modal').classList.remove('hidden');
    }

    function closeCreateStoryModal() {
      document.getElementById('create-story-modal').classList.add('hidden');
    }

    function handleCreateStory(e) {
      e.preventDefault();
      const caption = document.getElementById('new-story-caption').value.trim();
      if (!caption) {
        showToast('Escribe un texto para tu historia');
        return;
      }

      state.stories.unshift({
        id: 's' + Date.now(),
        name: state.currentUser.name,
        avatar: state.currentUser.avatar,
        time: 'Ahora mismo',
        image: storyDraftImage,
        backgroundColor: storyDraftColor,
        caption,
        seen: false
      });

      document.getElementById('new-story-caption').value = '';
      storyDraftImage = '';
      storyDraftColor = '#0f766e';
      document.getElementById('story-file').value = '';
      updateStoryPreview();
      closeCreateStoryModal();
      renderStories();
      lucide.createIcons();
      showToast('Historia creada en esta demostración');
    }

