/**
 * @typedef {{id: string, title: string, description: string, image_path: string,
 *   imageUrl: string, paid_until: string}} PaidAd
 */
const paidAds = { items: /** @type {PaidAd[]} */ ([]), loading: false, timer: null, draft: null, submitting: false, error: false };
const adBucket = 'rellano-ad-images';

function openAdPublish() {
  if (!requireDemoLogin()) return;
  document.getElementById('ad-publish-dialog').showModal();
}

function renderSponsoredSections() {
  document.querySelectorAll('.sponsor-items').forEach(carousel => {
    carousel.replaceChildren();
    DEMO_ADS.forEach((ad, index) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.dataset.ad = String(index);
      card.className = 'w-48 min-h-28 shrink-0 text-left rounded-xl bg-slate-50 border border-slate-200 p-3';
      const label = document.createElement('span');
      label.className = 'block text-[10px] font-semibold text-brand-700 uppercase';
      label.textContent = 'Publicidad demo';
      const title = document.createElement('span');
      title.className = 'block mt-1 text-sm font-bold text-slate-900';
      title.textContent = ad.title;
      const description = document.createElement('span');
      description.className = 'block mt-1 text-xs text-slate-500 line-clamp-2';
      description.textContent = ad.desc;
      card.append(label, title, description);
      carousel.append(card);
    });
    paidAds.items.filter(ad => Date.parse(ad.paid_until) > Date.now()).forEach(ad => {
      const card = document.createElement('button');
      card.type = 'button';
      card.dataset.paidAd = ad.id;
      card.className = 'w-48 min-h-28 shrink-0 text-left rounded-xl bg-brand-50 border border-brand-100 p-3 flex gap-2';
      const image = document.createElement('img');
      image.src = ad.imageUrl;
      image.alt = '';
      image.className = 'w-14 h-14 rounded-lg object-cover shrink-0';
      const text = document.createElement('span');
      text.className = 'min-w-0';
      const label = document.createElement('span');
      label.className = 'block text-[10px] font-semibold text-brand-700 uppercase';
      label.textContent = 'Publicidad';
      const title = document.createElement('span');
      title.className = 'block mt-1 text-sm font-bold text-slate-900 break-words';
      title.textContent = ad.title;
      title.setAttribute('translate', 'no');
      text.append(label, title);
      card.append(image, text);
      carousel.append(card);
    });
  });
}

function rebuildAdCarousel() {
  const track = document.getElementById('demo-ads-track');
  const group = track.firstElementChild;
  group.querySelectorAll('[data-paid-ad]').forEach(card => card.remove());
  paidAds.items.forEach(ad => {
    const card = document.createElement('button');
    card.type = 'button';
    card.dataset.paidAd = ad.id;
    card.className = 'w-56 h-14 shrink-0 text-left rounded-xl bg-brand-50 border border-brand-100 px-2 flex items-center gap-2';
    const image = document.createElement('img');
    image.src = ad.imageUrl;
    image.alt = '';
    image.className = 'w-10 h-10 rounded-lg object-cover shrink-0';
    const text = document.createElement('span');
    text.className = 'min-w-0';
    const label = document.createElement('span');
    label.className = 'block text-[10px] font-semibold text-brand-700 uppercase';
    label.textContent = 'Publicidad';
    const title = document.createElement('span');
    title.className = 'block text-xs font-bold text-slate-800 truncate';
    title.textContent = ad.title;
    title.setAttribute('translate', 'no');
    text.append(label, title);
    card.append(image, text);
    group.append(card);
  });
  while (track.children.length > 1) track.lastElementChild.remove();
  const duplicate = group.cloneNode(true);
  duplicate.setAttribute('aria-hidden', 'true');
  duplicate.querySelectorAll('button').forEach(button => { button.tabIndex = -1; });
  track.append(duplicate);
  adsScroll.pos = 0;
  adsViewport().scrollLeft = 0;
  renderSponsoredSections();
}

function openPaidAd(id) {
  const ad = paidAds.items.find(item => item.id === id && Date.parse(item.paid_until) > Date.now());
  if (!ad) {
    refreshPaidAds();
    return;
  }
  document.getElementById('ad-dialog-label').textContent = 'Publicidad';
  const title = document.getElementById('ad-dialog-title');
  const description = document.getElementById('ad-dialog-desc');
  title.setAttribute('translate', 'no');
  description.setAttribute('translate', 'no');
  title.textContent = ad.title;
  description.textContent = ad.description;
  const image = document.getElementById('ad-dialog-image');
  image.src = ad.imageUrl;
  image.classList.remove('hidden');
  document.getElementById('ad-dialog-links').replaceChildren();
  document.getElementById('ad-dialog').showModal();
}

async function refreshPaidAds() {
  if (!state.currentUser.isLoggedIn || !authClient || paidAds.loading) return;
  const userId = state.currentUser.id;
  paidAds.loading = true;
  try {
    const { data, error } = await authClient.from('rellano_ads')
      .select('id,title,description,image_path,paid_until')
      .order('created_at', { ascending: false });
    if (error) throw error;
    const items = await Promise.all(data.map(async item => {
      const { data: image, error: imageError } = await authClient.storage.from(adBucket).createSignedUrl(item.image_path, 120);
      if (imageError) throw imageError;
      return { ...item, imageUrl: image.signedUrl };
    }));
    if (!state.currentUser.isLoggedIn || state.currentUser.id !== userId) return;
    paidAds.items = items;
    paidAds.error = false;
    document.getElementById('ad-load-status').textContent = '';
    rebuildAdCarousel();
  } catch (error) {
    console.error('Error al cargar la publicidad:', error);
    if (!state.currentUser.isLoggedIn || state.currentUser.id !== userId) return;
    paidAds.items = [];
    rebuildAdCarousel();
    document.getElementById('ad-load-status').textContent = 'No se pudieron cargar los anuncios de pago.';
    if (!paidAds.error) showToast('No se pudieron cargar los anuncios de pago.');
    paidAds.error = true;
  } finally {
    paidAds.loading = false;
  }
}

function initPaidAds() {
  paidAds.items = [];
  rebuildAdCarousel();
  refreshPaidAds();
  if (!paidAds.timer) paidAds.timer = setInterval(() => {
    if (!document.hidden) refreshPaidAds();
  }, 30000);
  const params = new URLSearchParams(location.search);
  if (params.get('ad_checkout') === 'returned') {
    showToast('Pago enviado. El anuncio aparecerá cuando Stripe confirme el pago.');
  } else if (params.get('ad_checkout') === 'cancelled') {
    showToast('Pago cancelado. El anuncio no se ha activado.');
  }
  if (params.has('ad_checkout')) {
    params.delete('ad_checkout');
    const query = params.toString();
    history.replaceState(null, '', location.pathname + (query ? '?' + query : '') + location.hash);
  }
}

async function submitAd(event) {
  event.preventDefault();
  if (!requireDemoLogin() || paidAds.submitting) return;
  const titleInput = document.getElementById('ad-title');
  const descriptionInput = document.getElementById('ad-description');
  const imageInput = document.getElementById('ad-image');
  const status = document.getElementById('ad-form-status');
  const file = imageInput.files[0];
  const title = titleInput.value.trim();
  const description = descriptionInput.value.trim();
  if (!title || !description || !file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
    || !file.size || file.size > 5242880) {
    status.textContent = 'Completa el anuncio y selecciona una imagen JPEG, PNG o WebP de hasta 5 MB.';
    return;
  }
  if (!window.isSecureContext || !crypto.randomUUID) {
    status.textContent = 'Se necesita una conexión segura para subir imágenes.';
    return;
  }
  if (!paidAds.draft) {
    const id = crypto.randomUUID();
    const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[file.type];
    paidAds.draft = { id, title, description, file, owner: state.currentUser.id, imagePath: `${state.currentUser.id}/${id}.${extension}`, uploaded: false };
  }
  const draft = paidAds.draft;
  if (draft.owner !== state.currentUser.id || draft.title !== title || draft.description !== description || draft.file !== file) {
    status.textContent = 'El borrador ya está en curso. Recarga la página para crear otro anuncio.';
    return;
  }
  paidAds.submitting = true;
  document.getElementById('ad-submit').disabled = true;
  status.textContent = 'Preparando el pago seguro…';
  try {
    if (!draft.uploaded) {
      const { error } = await authClient.storage.from(adBucket).upload(draft.imagePath, file, { contentType: file.type });
      if (error) throw error;
      draft.uploaded = true;
    }
    const { data, error } = await authClient.functions.invoke('ad-checkout', {
      body: { id: draft.id, title: draft.title, description: draft.description, imagePath: draft.imagePath }
    });
    if (error) throw error;
    const checkoutUrl = new URL(data.url);
    if (checkoutUrl.protocol !== 'https:' || checkoutUrl.hostname !== 'checkout.stripe.com') throw new Error('URL de Stripe no válida.');
    location.assign(checkoutUrl.href);
  } catch (error) {
    console.error('Error al preparar el anuncio:', error);
    status.textContent = 'No se pudo preparar el pago. Reintenta sin modificar el anuncio; si el problema continúa, contacta con soporte.';
  } finally {
    paidAds.submitting = false;
    document.getElementById('ad-submit').disabled = false;
  }
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && state.currentUser.isLoggedIn) refreshPaidAds();
});
