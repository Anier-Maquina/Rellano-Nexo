    const expandedCommentPostIds = new Set();
    const busyPostInteractions = new Set();
    let communityFeedLoading = null;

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

      const chronologicalPosts = state.posts.slice().sort((a, b) => {
        const timeA = Date.parse(a.createdAt || a.created_at || '');
        const timeB = Date.parse(b.createdAt || b.created_at || '');
        if (Number.isFinite(timeA) && Number.isFinite(timeB)) return timeB - timeA;
        if (Number.isFinite(timeA)) return -1;
        if (Number.isFinite(timeB)) return 1;
        return state.posts.indexOf(a) - state.posts.indexOf(b);
      });
      const filteredPosts = chronologicalPosts.filter(p =>
        !query || 
        p.content.toLowerCase().includes(query) || 
        p.author.toLowerCase().includes(query) ||
        p.category.toLowerCase().includes(query)
      );

      if (filteredPosts.length === 0) {
        feed.innerHTML = `
          <div class="bg-white rounded-2xl p-8 text-center border border-slate-200/70">
            <p class="text-sm font-semibold text-slate-700">${query ? `No se encontraron publicaciones para "${escapeHtml(state.searchQuery)}"` : 'Todavía no hay publicaciones en tu comunidad.'}</p>
            ${query ? '<button onclick="clearSearch()" class="mt-2 text-xs font-semibold text-brand-600 hover:underline">Limpiar búsqueda</button>' : ''}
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
        const safePostId = escapeHtml(post.id);
        let imagesHtml = '';
        if (!post.textOnImage && post.images && post.images.length > 0) {
          if (post.images.length === 1) {
            imagesHtml = `
              <div class="mt-3 rounded-xl overflow-hidden border border-slate-100">
                <img src="${escapeHtml(post.images[0])}" alt="Foto publicación" class="w-full h-60 object-cover" />
              </div>
            `;
          } else {
            imagesHtml = `
              <div class="mt-3 grid grid-cols-3 gap-2 rounded-xl overflow-hidden">
                ${post.images.map(img => `
                  <img src="${escapeHtml(img)}" alt="Galería vecinal" class="w-full h-28 sm:h-36 object-cover rounded-lg hover:opacity-95 transition-opacity" />
                `).join('')}
              </div>
            `;
          }
        }

        const badgeClass = categoryColors[post.category] || 'bg-slate-100 text-slate-700';
        const safeContent = escapeHtml(post.content);
        const postContent = post.textOnImage || post.backgroundColor
          ? `<div class="mt-3 relative min-h-[15rem] rounded-xl overflow-hidden flex items-center justify-center p-6" style="background-color:${escapeHtml(post.backgroundColor || '#334155')}">
               ${post.textOnImage ? `<img src="${escapeHtml(post.images[0])}" alt="Foto de la publicación" class="absolute inset-0 w-full h-full object-cover" /><div class="absolute inset-0 bg-black/50"></div>` : ''}
               <p translate="no" class="relative text-white text-center text-lg font-semibold leading-relaxed whitespace-pre-wrap break-words max-w-full">${safeContent}</p>
             </div>`
          : `<p translate="no" class="mt-3 text-sm text-slate-700 leading-relaxed whitespace-pre-line break-words">${safeContent}</p>`;

        return `
          <article class="bg-white rounded-2xl p-4 sm:p-5 shadow-xs border border-slate-200/70 animate-fade-in">
            <!-- Cabecera del Post -->
            <div class="flex items-start justify-between gap-2">
              <div class="flex items-center gap-3">
                <img src="${escapeHtml(post.avatar)}" alt="${escapeHtml(post.author)}" class="w-10 h-10 rounded-full object-cover border border-slate-200" />
                <div>
                  <div class="flex items-center gap-2 flex-wrap">
                    <h3 translate="no" class="text-sm font-bold text-slate-900">${escapeHtml(post.author)}</h3>
                    <span class="text-[11px] font-semibold px-2 py-0.5 rounded-full border ${badgeClass}">${escapeHtml(post.category)}</span>
                  </div>
                  <div class="flex items-center gap-1.5 text-xs text-slate-400 mt-0.5">
                    <span>${escapeHtml(post.time)}</span>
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
                <span class="hidden sm:inline text-slate-400">· ${escapeHtml(post.likedNames)}</span>
              </div>
              <button onclick="toggleComments('${safePostId}')" aria-controls="comments-box-${safePostId}" aria-expanded="${expandedCommentPostIds.has(post.id)}" class="hover:underline text-slate-500">
                ${post.comments.length} ${post.comments.length === 1 ? 'comentario' : 'comentarios'}
              </button>
            </div>

            <!-- Botones de Acción -->
            <div class="mt-2 pt-2 border-t border-slate-100 grid grid-cols-3 gap-1">
              <button onclick="toggleLike('${safePostId}')" class="flex items-center justify-center gap-2 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors ${post.likedByMe ? 'text-brand-600 bg-brand-50/70' : 'text-slate-600 hover:bg-slate-50'}">
                <i data-lucide="thumbs-up" class="w-4 h-4 ${post.likedByMe ? 'fill-brand-600' : ''}"></i>
                <span>Me gusta</span>
              </button>
              <button onclick="focusCommentInput('${safePostId}')" aria-controls="comments-box-${safePostId}" aria-expanded="${expandedCommentPostIds.has(post.id)}" class="flex items-center justify-center gap-2 py-2 rounded-xl text-xs sm:text-sm font-semibold text-slate-600 hover:bg-slate-50 transition-colors">
                <i data-lucide="message-circle" class="w-4 h-4"></i>
                <span>Comentar</span>
              </button>
              <button onclick="sharePost('${safePostId}')" class="flex items-center justify-center gap-2 py-2 rounded-xl text-xs sm:text-sm font-semibold text-slate-600 hover:bg-slate-50 transition-colors">
                <i data-lucide="share-2" class="w-4 h-4"></i>
                <span>Compartir</span>
              </button>
            </div>

            <!-- Sección de Comentarios -->
            <div id="comments-box-${safePostId}" class="${expandedCommentPostIds.has(post.id) ? 'mt-3 pt-3 border-t border-slate-100 space-y-2.5' : 'hidden'}">
              ${post.comments.map(c => `
                <div class="bg-slate-50 rounded-xl px-3 py-2 text-xs">
                  <span translate="no" class="font-bold text-slate-800">${escapeHtml(c.author)}: </span>
                  <span translate="no" class="text-slate-600">${escapeHtml(c.text)}</span>
                </div>
              `).join('')}
              <form onsubmit="addComment(event, '${safePostId}')" class="flex items-center gap-2 pt-1">
                <input 
                  type="text" 
                  id="comment-input-${safePostId}"
                  maxlength="500"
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

    async function loadCommunityFeed() {
      if (!state.currentUser.isLoggedIn || !authClient) return false;
      if (communityFeedLoading) return communityFeedLoading;
      const userId = state.currentUser.id;
      const status = document.getElementById('community-feed-status');
      communityFeedLoading = (async () => {
        status.textContent = 'Cargando publicaciones…';
        try {
          const { data: communityId, error: communityError } = await authClient.rpc('rellano_feed_current_community');
          if (communityError) throw communityError;
          if (!state.currentUser.isLoggedIn || state.currentUser.id !== userId) return false;
          if (!communityId) {
            state.posts = [];
            renderPosts();
            status.textContent = 'Completa y verifica tu domicilio para ver las publicaciones de tu comunidad.';
            return false;
          }
          const { data, error } = await authClient.from('rellano_feed_posts')
            .select('id, author_id, body, created_at, category, image_path, background_color, text_on_image')
            .eq('visibility', 'community')
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
            .limit(50);
          if (error) throw error;
          const authorIds = [...new Set(data.map(post => post.author_id))];
          let profilesById = new Map();
          if (authorIds.length) {
            const profiles = await authClient.from('rellano_profiles')
              .select('id, display_name, portal, avatar_path')
              .in('id', authorIds);
            if (profiles.error) throw profiles.error;
            profilesById = new Map(profiles.data.map(profile => [profile.id, profile]));
          }
          const imagePaths = data.map(post => post.image_path).filter(Boolean);
          const imageUrlsByPath = new Map();
          if (imagePaths.length) {
            const images = await authClient.storage.from('rellano-feed-media').createSignedUrls(imagePaths, 3600);
            if (images.error) throw images.error;
            images.data.forEach(image => {
              if (image.error || !image.signedUrl) throw image.error || new Error('No se pudo abrir una imagen.');
              imageUrlsByPath.set(image.path, image.signedUrl);
            });
            if (imagePaths.some(path => !imageUrlsByPath.has(path))) throw new Error('No se pudieron firmar todas las imágenes.');
          }
          if (!state.currentUser.isLoggedIn || state.currentUser.id !== userId) return false;
          state.posts = data.map(post => {
            const profile = profilesById.get(post.author_id);
            const avatar = profile?.avatar_path
              ? authClient.storage.from('rellano-avatars').getPublicUrl(profile.avatar_path).data.publicUrl
              : post.author_id === userId ? state.currentUser.avatar
                : typeof cmAvatar === 'function' ? cmAvatar(post.author_id) : '';
            return {
              id: post.id,
              author: profile?.display_name || (post.author_id === userId ? state.currentUser.name : 'Vecino'),
              role: profile?.portal || '',
              avatar,
              time: new Date(post.created_at).toLocaleString(document.documentElement.lang || 'es'),
              createdAt: post.created_at,
              category: post.category || 'Aviso',
              content: post.body,
              images: post.image_path ? [imageUrlsByPath.get(post.image_path)] : [],
              textOnImage: post.text_on_image,
              backgroundColor: post.background_color || '',
              likes: 0,
              likedByMe: false,
              likedNames: '',
              comments: []
            };
          });
          await loadFeedPostInteractions();
          if (!state.currentUser.isLoggedIn || state.currentUser.id !== userId) return false;
          renderPosts();
          status.textContent = data.length ? `${data.length} publicaciones recientes de tu comunidad.` : 'Todavía no hay publicaciones en tu comunidad.';
          return true;
        } catch (error) {
          console.error('No se pudieron cargar las publicaciones:', error);
          if (state.currentUser.isLoggedIn && state.currentUser.id === userId) {
            state.posts = [];
            renderPosts();
            status.textContent = 'No se pudieron cargar las publicaciones. Comprueba la conexión y la configuración de Supabase.';
          }
          return false;
        } finally {
          communityFeedLoading = null;
        }
      })();
      return communityFeedLoading;
    }

    async function loadFeedPostInteractions() {
      if (!state.posts.length) return;
      const postIds = state.posts.map(post => post.id);
      const [likesResult, commentsResult] = await Promise.all([
        authClient.from('rellano_feed_post_likes').select('post_id, user_id').in('post_id', postIds),
        authClient.from('rellano_feed_comments')
          .select('id, post_id, author_id, body, created_at')
          .in('post_id', postIds)
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
      ]);
      if (likesResult.error) throw likesResult.error;
      if (commentsResult.error) throw commentsResult.error;
      const profileIds = [...new Set([
        ...likesResult.data.map(like => like.user_id),
        ...commentsResult.data.map(comment => comment.author_id)
      ])];
      let profilesById = new Map();
      if (profileIds.length) {
        const { data, error } = await authClient.from('rellano_profiles')
          .select('id, display_name')
          .in('id', profileIds);
        if (error) throw error;
        profilesById = new Map(data.map(profile => [profile.id, profile]));
      }
      state.posts.forEach(post => {
        const likes = likesResult.data.filter(like => like.post_id === post.id);
        post.likes = likes.length;
        post.likedByMe = likes.some(like => like.user_id === state.currentUser.id);
        post.likedNames = likes
          .map(like => like.user_id === state.currentUser.id ? 'Tú' : profilesById.get(like.user_id)?.display_name)
          .filter(Boolean)
          .join(', ');
        post.comments = commentsResult.data
          .filter(comment => comment.post_id === post.id)
          .map(comment => ({
            author: profilesById.get(comment.author_id)?.display_name
              || (comment.author_id === state.currentUser.id ? state.currentUser.name : 'Vecino'),
            text: comment.body,
            createdAt: comment.created_at
          }));
      });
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

    async function encodeComposerImage() {
      if (!state.composerImage) return null;
      const image = new Image();
      image.src = state.composerImage;
      await image.decode();
      const maxSide = 960;
      const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('No se pudo procesar la imagen.');
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const imageBlob = await new Promise((resolve, reject) => {
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('No se pudo procesar la imagen.')), 'image/jpeg', 0.75);
      });
      if (imageBlob.size > 1048576) throw new Error('La imagen ocupa demasiado. Elige otra foto.');
      return imageBlob;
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

    async function publishPost() {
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
      if (text.length > 3000) {
        showToast('La publicación no puede superar los 3000 caracteres.');
        return;
      }
      if (!authClient) {
        showToast('No se pudo conectar con Supabase. Inténtalo de nuevo.');
        return;
      }
      const submit = document.getElementById('publish-post-btn');
      if (submit.disabled) return;
      submit.disabled = true;
      let uploadedImagePath = null;
      try {
        const imageBlob = await encodeComposerImage();
        const { data: communityId, error: communityError } = await authClient.rpc('rellano_feed_current_community');
        if (communityError) throw communityError;
        if (!communityId) {
          throw new Error('Completa y verifica tu domicilio antes de publicar en tu comunidad.');
        }
        if (imageBlob) {
          uploadedImagePath = `${state.currentUser.id}/${crypto.randomUUID()}.jpg`;
          const { error: uploadError } = await authClient.storage.from('rellano-feed-media')
            .upload(uploadedImagePath, imageBlob, { contentType: 'image/jpeg' });
          if (uploadError) throw uploadError;
        }
        const { error } = await authClient.from('rellano_feed_posts').insert({
          community_id: communityId,
          visibility: 'community',
          body: text,
          category,
          image_path: uploadedImagePath,
          background_color: state.composerColor || null,
          text_on_image: Boolean(uploadedImagePath)
        });
        if (error) throw error;
        uploadedImagePath = null;
        input.value = '';
        removeComposerImage();
        state.composerColor = '';
        updateComposerBackground();
        if (!document.getElementById('composer-panel').classList.contains('hidden')) toggleComposer();
        if (communityFeedLoading) await communityFeedLoading;
        await loadCommunityFeed();
        lucide.createIcons();
        showToast('¡Publicado en el muro de tu comunidad!');
      } catch (error) {
        console.error('No se pudo publicar en el muro:', error);
        if (uploadedImagePath) {
          try {
            const { error: cleanupError } = await authClient.storage.from('rellano-feed-media').remove([uploadedImagePath]);
            if (cleanupError) console.error('No se pudo limpiar la imagen que no se publicó:', cleanupError);
          } catch (cleanupError) {
            console.error('No se pudo limpiar la imagen que no se publicó:', cleanupError);
          }
        }
        const status = document.getElementById('community-feed-status');
        const message = typeof error.message === 'string' ? error.message : '';
        status.textContent = /^(Completa y verifica|No se pudo procesar la imagen|La imagen ocupa demasiado)/.test(message)
          ? message
          : 'No se pudo publicar. Comprueba la conexión y la configuración de Supabase.';
        showToast('No se pudo publicar en el muro.');
      } finally {
        submit.disabled = false;
      }
    }

    // Likes y Comentarios
    async function toggleLike(postId) {
      const post = state.posts.find(p => p.id === postId);
      if (!post || busyPostInteractions.has(`like:${postId}`)) return;
      if (!state.currentUser.isLoggedIn) {
        openAuthModal('login');
        return;
      }
      if (!authClient) {
        showToast('No se pudo conectar con Supabase. Inténtalo de nuevo.');
        return;
      }
      busyPostInteractions.add(`like:${postId}`);
      try {
        const result = post.likedByMe
          ? await authClient.from('rellano_feed_post_likes').delete()
            .eq('post_id', postId).eq('user_id', state.currentUser.id)
          : await authClient.from('rellano_feed_post_likes').insert({ post_id: postId });
        if (result.error) throw result.error;
        await loadFeedPostInteractions();
        renderPosts();
        lucide.createIcons();
      } catch (error) {
        console.error('No se pudo actualizar el «Me gusta»:', error);
        showToast('No se pudo guardar tu «Me gusta». Inténtalo de nuevo.');
      } finally {
        busyPostInteractions.delete(`like:${postId}`);
      }
    }

    function toggleComments(postId) {
      if (expandedCommentPostIds.has(postId)) expandedCommentPostIds.delete(postId);
      else expandedCommentPostIds.add(postId);
      renderPosts();
      lucide.createIcons();
    }

    function focusCommentInput(postId) {
      if (!expandedCommentPostIds.has(postId)) {
        expandedCommentPostIds.add(postId);
        renderPosts();
        lucide.createIcons();
      }
      const input = document.getElementById(`comment-input-${postId}`);
      if (input) input.focus();
    }

    async function addComment(e, postId) {
      e.preventDefault();
      const input = document.getElementById(`comment-input-${postId}`);
      const text = input.value.trim();
      if (!text) return;
      const post = state.posts.find(p => p.id === postId);
      if (!post || busyPostInteractions.has(`comment:${postId}`)) return;
      if (!state.currentUser.isLoggedIn) {
        openAuthModal('login');
        return;
      }
      if (text.length > 500) {
        showToast('El comentario no puede superar los 500 caracteres.');
        return;
      }
      if (!authClient) {
        showToast('No se pudo conectar con Supabase. Inténtalo de nuevo.');
        return;
      }
      busyPostInteractions.add(`comment:${postId}`);
      try {
        const { error } = await authClient.from('rellano_feed_comments').insert({ post_id: postId, body: text });
        if (error) throw error;
        expandedCommentPostIds.add(postId);
        await loadFeedPostInteractions();
        renderPosts();
        lucide.createIcons();
      } catch (error) {
        console.error('No se pudo guardar el comentario:', error);
        showToast('No se pudo guardar el comentario. Inténtalo de nuevo.');
      } finally {
        busyPostInteractions.delete(`comment:${postId}`);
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

