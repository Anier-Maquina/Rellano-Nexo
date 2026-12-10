    // 4. Anuncios Locales (Columna derecha escritorio + Carrusel móvil + Vista completa)
    const DEMO_ADS = [
      { title: 'Sabores de tu barrio', desc: 'Una panadería de ejemplo con pan artesano, bollería y encargos para toda la comunidad.', links: [['Visitar web', 'https://example.com/panaderia'], ['Llamar', 'tel:+34900000001']] },
      { title: 'Muévete cada día', desc: 'Un gimnasio de ejemplo con clases dirigidas y una semana de prueba para vecinos.', links: [['Ver clases', 'https://example.com/gimnasio'], ['Escribir', 'mailto:gimnasio@example.com']] },
      { title: 'Ideas para tu hogar', desc: 'Una tienda de ejemplo con decoración, pequeño mobiliario y ofertas de temporada.', links: [['Ver tienda', 'https://example.com/tienda']] },
      { title: 'Un respiro verde', desc: 'Un vivero de ejemplo con plantas de interior, macetas y asesoramiento para tu terraza.', links: [['Visitar web', 'https://example.com/vivero'], ['Llamar', 'tel:+34900000004']] }
    ];
    function openAdFromEvent(event) {
      const paidCard = event.target.closest('[data-paid-ad]');
      if (paidCard) {
        openPaidAd(paidCard.dataset.paidAd);
        return;
      }
      const card = event.target.closest('[data-ad]');
      if (!card) return;
      const ad = DEMO_ADS[Number(card.dataset.ad)];
      document.getElementById('ad-dialog-label').textContent = 'Publicidad demo';
      document.getElementById('ad-dialog-title').removeAttribute('translate');
      document.getElementById('ad-dialog-desc').removeAttribute('translate');
      document.getElementById('ad-dialog-image').classList.add('hidden');
      document.getElementById('ad-dialog-title').textContent = ad.title;
      document.getElementById('ad-dialog-desc').textContent = ad.desc;
      const links = document.getElementById('ad-dialog-links');
      links.replaceChildren(...ad.links.map(([label, href]) => {
        const a = document.createElement('a');
        a.href = href;
        a.textContent = label;
        if (href.startsWith('http')) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
        a.className = 'px-4 py-2.5 text-sm font-semibold text-white bg-brand-600 hover:bg-brand-700 rounded-xl';
        return a;
      }));
      document.getElementById('ad-dialog').showModal();
    }

    function renderAds() {
      const desktopList = document.getElementById('desktop-ads-list');
      const mobileCarousel = document.getElementById('mobile-ads-carousel');
      const fullGrid = document.getElementById('full-ads-grid');
      const query = state.searchQuery.toLowerCase().trim();

      const filteredAds = state.ads.filter(ad =>
        !query ||
        ad.title.toLowerCase().includes(query) ||
        ad.provider.toLowerCase().includes(query) ||
        ad.desc.toLowerCase().includes(query)
      );

      // Escritorio Lateral
      desktopList.innerHTML = filteredAds.slice(0, 3).map(ad => `
        <div class="group flex items-center gap-3 p-2.5 rounded-xl border border-slate-100 hover:border-brand-200 bg-slate-50/50 hover:bg-brand-50/40 transition-all">
          <img src="${ad.image}" alt="${escapeHtml(ad.title)}" class="w-14 h-14 rounded-xl object-cover shrink-0" />
          <div class="min-w-0 flex-1">
            <div class="flex items-start justify-between gap-1">
              <h4 class="text-xs font-bold text-slate-900 truncate group-hover:text-brand-700">${escapeHtml(ad.title)}</h4>
              <i data-lucide="star" class="w-3.5 h-3.5 text-amber-400 fill-amber-400 shrink-0"></i>
            </div>
            <p class="text-[11px] text-slate-500 truncate">${escapeHtml(ad.provider)}</p>
            <div class="flex items-center justify-between mt-1">
              <span class="text-xs font-extrabold text-brand-700">${escapeHtml(ad.price)}</span>
              <button type="button" onclick="contactAd('${ad.id}')" aria-label="Contactar: ${escapeHtml(ad.title)}" class="text-[10px] font-semibold text-brand-600 hover:underline">Pedir →</button>
            </div>
          </div>
        </div>
      `).join('');

      // Móvil Carrusel Horizontal
      mobileCarousel.innerHTML = filteredAds.map(ad => `
        <div class="w-36 shrink-0 rounded-xl border border-slate-200/80 bg-slate-50/60 overflow-hidden flex flex-col justify-between">
          <div>
            <div class="relative h-20">
              <img src="${ad.image}" alt="${escapeHtml(ad.title)}" class="w-full h-full object-cover" />
              <span class="absolute top-1.5 right-1.5 bg-white/90 backdrop-blur-xs text-[10px] font-bold text-brand-700 px-1.5 py-0.5 rounded-md shadow-2xs">
                ${escapeHtml(ad.price)}
              </span>
            </div>
            <div class="p-2.5">
              <h4 class="text-xs font-bold text-slate-900 line-clamp-1">${escapeHtml(ad.title)}</h4>
              <p class="text-[11px] text-slate-500 mt-0.5 truncate">${escapeHtml(ad.provider)}</p>
            </div>
          </div>
          <div class="px-2.5 pb-2">
            <button type="button" onclick="contactAd('${ad.id}')" aria-label="Contactar: ${escapeHtml(ad.title)}" class="block w-full text-center text-[10px] font-semibold bg-brand-600 text-white py-1 rounded-lg">Contactar</button>
          </div>
        </div>
      `).join('');

      // Vista Completa de Anuncios
      fullGrid.innerHTML = renderServiceCards(filteredAds);
      document.getElementById('nexo-services-list').innerHTML = renderServiceCards(state.ads);
    }

    /**
     * @param {{id: string, title: string, provider: string, price: string, desc: string, image: string}[]} ads
     */
    function renderServiceCards(ads) {
      return ads.map(ad => `
        <div class="rounded-2xl border border-slate-200/80 p-4 flex flex-col justify-between hover:shadow-sm transition-shadow bg-slate-50/30">
          <div>
            <div class="flex items-center gap-3">
              <img src="${ad.image}" alt="${escapeHtml(ad.title)}" class="w-16 h-16 rounded-xl object-cover shrink-0" />
              <div>
                <span class="inline-block text-[11px] font-bold text-brand-700 bg-brand-50 px-2.5 py-0.5 rounded-full mb-1">${escapeHtml(ad.price)}</span>
                <h3 class="text-sm font-bold text-slate-900">${escapeHtml(ad.title)}</h3>
                <p class="text-xs text-slate-500">Ofrecido por <strong class="text-slate-700">${escapeHtml(ad.provider)}</strong></p>
              </div>
            </div>
            <p class="mt-3 text-xs text-slate-600 leading-relaxed">${escapeHtml(ad.desc)}</p>
          </div>
          <button onclick="contactAd('${ad.id}')" class="mt-4 w-full py-2 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-xl transition-colors flex items-center justify-center gap-1.5">
            <i data-lucide="message-circle" class="w-3.5 h-3.5"></i> Solicitar servicio / Contactar
          </button>
        </div>
      `).join('');
    }

    function toggleNexoFilters() {
      const filters = document.getElementById('nexo-filters');
      const opening = filters.classList.contains('hidden');
      filters.classList.toggle('hidden', !opening);
      filters.classList.toggle('grid', opening);
      document.getElementById('nexo-filter-toggle').setAttribute('aria-expanded', String(opening));
    }

    // Anuncios y Servicios
    function contactAd(adId) {
      const ad = state.ads.find(item => item.id === adId);
      if (!ad) {
        showToast('No se encuentra el anuncio');
        return;
      }
      document.getElementById('nexo-contact-dialog').showModal();
    }

