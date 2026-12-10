/**
 * @typedef {{id: string, kind: 'sale'|'loan', owner_id: string, owner_name: string,
 *   title: string, description: string|null, image_path: string|null,
 *   sale_status: 'available'|'reserved'|'sold'|null, category: string|null,
 *   price_cents: number|null, available: boolean}} StorageItem
 */

const sharedStorage = {
  tab: 'sale',
  items: [],
  images: new Map(),
  notified: new Set(),
  error: '',
  loading: null,
  timer: null,
  submitting: false,
  filters: { query: '', category: 'all', status: 'all', maxPrice: '', sort: 'recent' }
};
const storageBucket = 'rellano-storage-images';
const storageCategories = {
  hogar: 'Hogar', muebles: 'Muebles', electronica: 'Electrónica', ropa: 'Ropa y accesorios',
  deporte: 'Deporte y ocio', ninos: 'Infantil', libros: 'Libros y música', otros: 'Otros'
};
const saleStatuses = { available: 'Disponible', reserved: 'Reservado', sold: 'Vendido' };
const saleStatusStyles = {
  available: 'bg-emerald-100 text-emerald-800',
  reserved: 'bg-amber-100 text-amber-800',
  sold: 'bg-slate-200 text-slate-700'
};

function setStorageFilter(name, value) {
  sharedStorage.filters[name] = value;
  renderStorageList();
}

function resetStorageFilters() {
  sharedStorage.filters = { query: '', category: 'all', status: 'all', maxPrice: '', sort: 'recent' };
  ['query', 'category', 'status', 'maxPrice', 'sort'].forEach(name => {
    document.getElementById('storage-filter-' + name).value = sharedStorage.filters[name];
  });
  renderStorageList();
}

function contactStorageOwner(item) {
  if (typeof openDirectChat !== 'function') return;
  const label = item.kind === 'sale' ? 'comprar' : 'pedir prestado';
  document.getElementById('storage-dialog').close();
  openDirectChat(item.owner_id, item.owner_name, `Hola, me interesa ${label} «${item.title}». ¿Sigue disponible?`);
}

function openStorage() {
  if (!requireDemoLogin()) return;
  document.getElementById('storage-dialog').showModal();
  refreshSharedStorage();
}

function setStorageTab(tab) {
  if (sharedStorage.submitting || !['sale', 'loan'].includes(tab)) return;
  sharedStorage.tab = tab;
  closeStorageForm();
  ['sale', 'loan'].forEach(kind => {
    const button = document.getElementById('storage-tab-' + kind);
    const selected = kind === tab;
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
    button.className = selected
      ? 'px-4 py-3 font-semibold text-sm border-b-2 border-brand-600 text-brand-700'
      : 'px-4 py-3 font-semibold text-sm border-b-2 border-transparent text-slate-500';
  });
  document.getElementById('storage-list').setAttribute('aria-labelledby', 'storage-tab-' + tab);
  document.getElementById('storage-demo-loans').classList.toggle('hidden', tab !== 'loan');
  document.getElementById('storage-slogan').classList.toggle('hidden', tab !== 'sale');
  document.querySelectorAll('.storage-sale-filter').forEach(element => element.classList.toggle('hidden', tab !== 'sale'));
  renderStorageList();
}

function openStorageForm() {
  if (!state.currentUser.isLoggedIn || sharedStorage.submitting) return;
  const sale = sharedStorage.tab === 'sale';
  document.getElementById('storage-form-title').textContent = sale ? 'Publicar venta' : 'Publicar préstamo';
  document.getElementById('storage-price-field').classList.toggle('hidden', !sale);
  document.getElementById('storage-category-field').classList.toggle('hidden', !sale);
  document.getElementById('storage-item-price').required = sale;
  document.getElementById('storage-item-description').required = sale;
  document.getElementById('storage-item-image').required = sale;
  document.getElementById('storage-form').classList.remove('hidden');
  document.getElementById('storage-item-title').focus();
}

function closeStorageForm() {
  if (sharedStorage.submitting) return;
  const form = document.getElementById('storage-form');
  form.reset();
  form.classList.add('hidden');
  document.getElementById('storage-form-error').textContent = '';
}

function storageElement(tag, text, className, userContent = false) {
  const element = document.createElement(tag);
  if (text !== null) element.textContent = text;
  if (className) element.className = className;
  if (userContent) element.setAttribute('translate', 'no');
  return element;
}

function storageImage(item) {
  const image = sharedStorage.images.get(item.image_path);
  if (!image) return null;
  const img = document.createElement('img');
  img.src = image.url;
  img.alt = item.title;
  img.setAttribute('translate', 'no');
  img.className = 'w-full h-48 object-cover rounded-t-2xl';
  return img;
}

/** @param {StorageItem} item @param {boolean} [wall] */
function storageCard(item, wall = false) {
  const article = storageElement('article', null, 'bg-white rounded-2xl border border-slate-200 overflow-hidden');
  const image = storageImage(item);
  if (image) article.append(image);
  const body = storageElement('div', null, 'p-4 space-y-2');
  const status = item.sale_status || 'available';
  const kind = storageElement('div', null, 'flex flex-wrap items-center gap-2');
  kind.append(storageElement('span', item.kind === 'sale' ? 'Venta' : 'Préstamo', 'text-xs font-semibold text-brand-700 uppercase'));
  if (typeof moderationMenu === 'function') {
    const menu = moderationMenu('storage_item', item.id, item.owner_id);
    if (menu) kind.append(menu);
  }
  if (item.kind === 'sale') {
    kind.append(storageElement('span', saleStatuses[status], `text-xs font-semibold px-2 py-0.5 rounded-full ${saleStatusStyles[status]}`));
    kind.append(storageElement('span', storageCategories[item.category] || storageCategories.otros, 'text-xs text-slate-500'));
  }
  body.append(kind, storageElement('h3', item.title, 'font-bold text-slate-900 break-words', true));
  if (item.description) body.append(storageElement('p', item.description, 'text-sm text-slate-600 whitespace-pre-wrap break-words', true));
  if (item.kind === 'sale') {
    body.append(storageElement('p', new Intl.NumberFormat(document.documentElement.lang, { style: 'currency', currency: 'EUR' }).format(item.price_cents / 100), 'font-bold text-slate-900', true));
  } else {
    body.append(storageElement('p', item.available ? 'Disponible' : 'Prestado', 'text-sm font-semibold text-brand-700'));
  }
  body.append(storageElement('p', item.owner_name, 'text-xs text-slate-500 break-words', true));
  if (wall) {
    const link = storageElement('button', 'Ver en el trastero', 'text-sm font-semibold text-brand-700');
    link.type = 'button';
    link.addEventListener('click', () => {
      setStorageTab(item.kind);
      openStorage();
    });
    body.append(link);
  } else if (item.kind === 'loan' && item.owner_id === state.currentUser.id) {
    const button = storageElement('button', item.available ? 'Marcar prestado' : 'Marcar devuelto', 'px-3 py-2 rounded-lg bg-brand-600 text-white text-sm font-semibold');
    button.type = 'button';
    button.setAttribute('aria-pressed', String(!item.available));
    button.addEventListener('click', () => updateSharedLoan(item, button));
    body.append(button);
  } else if (item.kind === 'sale' && item.owner_id === state.currentUser.id) {
    const group = storageElement('div', null, 'flex flex-wrap gap-2');
    Object.entries(saleStatuses).forEach(([value, label]) => {
      const button = storageElement('button', label, `px-3 py-1.5 rounded-lg text-xs font-semibold ${value === status ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-700'}`);
      button.type = 'button';
      button.setAttribute('aria-pressed', String(value === status));
      button.addEventListener('click', () => updateSaleStatus(item, value, group));
      group.append(button);
    });
    body.append(group);
  } else if (item.owner_id !== state.currentUser.id && !(item.kind === 'sale' && status === 'sold')) {
    const contact = storageElement('button', item.kind === 'sale' ? 'Contactar con el vendedor' : 'Contactar con el propietario', 'w-full px-3 py-2 rounded-xl bg-brand-600 text-white text-sm font-semibold');
    contact.type = 'button';
    contact.addEventListener('click', () => contactStorageOwner(item));
    body.append(contact);
  }
  article.append(body);
  return article;
}

function renderStorageList() {
  const list = document.getElementById('storage-list');
  list.replaceChildren();
  const filters = sharedStorage.filters;
  const query = filters.query.trim().toLocaleLowerCase();
  const maxPrice = filters.maxPrice === '' ? Infinity : Number(filters.maxPrice) * 100;
  const all = sharedStorage.items.filter(item => item.kind === sharedStorage.tab);
  const items = all.filter(item => {
    if (query && ![item.title, item.description, item.owner_name].some(value => value.toLocaleLowerCase().includes(query))) return false;
    if (item.kind !== 'sale') return true;
    return (filters.category === 'all' || (item.category || 'otros') === filters.category)
      && (filters.status === 'all' || (item.sale_status || 'available') === filters.status)
      && (!Number.isFinite(maxPrice) || item.price_cents <= maxPrice);
  });
  if (sharedStorage.tab === 'sale' && filters.sort !== 'recent') {
    items.sort((a, b) => filters.sort === 'price-asc' ? a.price_cents - b.price_cents : b.price_cents - a.price_cents);
  }
  if (!items.length && !sharedStorage.error) {
    const empty = all.length ? 'Ningún artículo coincide con los filtros.'
      : sharedStorage.tab === 'sale' ? 'Todavía no hay ventas.' : 'Todavía no hay préstamos.';
    list.append(storageElement('p', empty, 'text-sm text-slate-500'));
  }
  items.forEach(item => list.append(storageCard(item)));
}

function renderStorageWall() {
  const wall = document.getElementById('storage-wall');
  wall.replaceChildren();
  if (sharedStorage.error) {
    wall.append(storageElement('p', sharedStorage.error, 'p-4 bg-amber-50 rounded-xl text-sm text-amber-800'));
  }
  const query = state.searchQuery.trim().toLocaleLowerCase();
  sharedStorage.items
    .filter(item => !query || [item.title, item.description, item.owner_name].some(value => value.toLocaleLowerCase().includes(query)))
    .forEach(item => wall.append(storageCard(item, true)));
}

function notifyStorageItems(items) {
  if (!state.notificationsEnabled) return;
  let changed = false;
  items.slice().reverse().forEach(item => {
    if (sharedStorage.notified.has(item.id)) return;
    sharedStorage.notified.add(item.id);
    state.notifications.unshift({
      storageItem: { kind: item.kind, owner_name: item.owner_name, title: item.title },
      read: false
    });
    changed = true;
  });
  if (changed) renderNotifications();
}

async function loadStorageItems() {
  const items = [];
  const pageSize = 200;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await authClient.from('rellano_storage_items').select('*')
      .order('created_at', { ascending: false }).order('id', { ascending: false })
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    items.push(...data);
    if (data.length < pageSize) break;
  }
  const paths = [...new Set(items.map(item => item.image_path).filter(Boolean))]
    .filter(path => !sharedStorage.images.has(path) || sharedStorage.images.get(path).expires <= Date.now());
  for (let offset = 0; offset < paths.length; offset += 100) {
    const { data, error } = await authClient.storage.from(storageBucket).createSignedUrls(paths.slice(offset, offset + 100), 3600);
    if (error) throw error;
    for (const image of data) {
      if (image.error || !image.signedUrl) throw new Error('No se pudo acceder a una imagen del trastero.');
      sharedStorage.images.set(image.path, { url: image.signedUrl, expires: Date.now() + 55 * 60 * 1000 });
    }
  }
  return items;
}

function refreshSharedStorage(force = false) {
  if (!state.currentUser.isLoggedIn || !authClient) return Promise.resolve();
  if (sharedStorage.loading) return sharedStorage.loading;
  sharedStorage.loading = (async () => {
    try {
      const previousImages = JSON.stringify([...sharedStorage.images].map(([path, value]) => [path, value.url]));
      const items = await loadStorageItems();
      if (!state.currentUser.isLoggedIn) return;
      const changed = force || sharedStorage.error || JSON.stringify(sharedStorage.items) !== JSON.stringify(items)
        || previousImages !== JSON.stringify([...sharedStorage.images].map(([path, value]) => [path, value.url]));
      sharedStorage.items = typeof isBlocked === 'function' ? items.filter(item => !isBlocked(item.owner_id)) : items;
      sharedStorage.error = '';
      document.getElementById('storage-status').textContent = '';
      document.getElementById('storage-retry').classList.add('hidden');
      if (changed) {
        renderStorageList();
        renderStorageWall();
      }
      notifyStorageItems(sharedStorage.items);
    } catch (error) {
      console.error('Error al cargar el trastero:', error);
      sharedStorage.error = error.code === 'PGRST205' || error.code === '42P01'
        ? 'El trastero aún no está configurado en Supabase.'
        : 'No se pudieron cargar las publicaciones del trastero.';
      document.getElementById('storage-status').textContent = sharedStorage.error;
      document.getElementById('storage-retry').classList.remove('hidden');
      renderStorageList();
      renderStorageWall();
    } finally {
      sharedStorage.loading = null;
    }
  })();
  return sharedStorage.loading;
}

function initSharedStorage() {
  if (sharedStorage.timer) return;
  refreshSharedStorage();
  sharedStorage.timer = setInterval(() => {
    if (!document.hidden) refreshSharedStorage();
  }, 15000);
}

function setStorageSubmitting(submitting) {
  sharedStorage.submitting = submitting;
  ['storage-publish', 'storage-submit', 'storage-cancel', 'storage-tab-sale', 'storage-tab-loan',
    'storage-item-title', 'storage-item-description', 'storage-item-price', 'storage-item-image', 'storage-item-category']
    .forEach(id => { document.getElementById(id).disabled = submitting; });
}

async function publishStorageItem(event) {
  event.preventDefault();
  if (!requireDemoLogin() || sharedStorage.submitting) return;
  const kind = sharedStorage.tab;
  const title = document.getElementById('storage-item-title').value.trim();
  const description = document.getElementById('storage-item-description').value.trim();
  const file = document.getElementById('storage-item-image').files[0];
  const price = Number(document.getElementById('storage-item-price').value);
  const priceCents = Math.round(price * 100);
  const errorElement = document.getElementById('storage-form-error');
  errorElement.textContent = '';
  if (!title || (kind === 'sale' && (!description || !file || !Number.isFinite(price) || priceCents < 1 || priceCents > 100000000))) {
    errorElement.textContent = 'Completa los campos obligatorios con un precio válido.';
    return;
  }
  if (file && (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5242880 || file.size === 0)) {
    errorElement.textContent = 'Selecciona una imagen JPEG, PNG o WebP de hasta 5 MB.';
    return;
  }
  if (file && (!window.isSecureContext || !crypto.randomUUID)) {
    errorElement.textContent = 'Se necesita una conexión segura para subir imágenes.';
    return;
  }
  setStorageSubmitting(true);
  let imagePath = null;
  let uploaded = false;
  try {
    if (file) {
      const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[file.type];
      imagePath = `${state.currentUser.id}/${crypto.randomUUID()}.${extension}`;
      const { error } = await authClient.storage.from(storageBucket).upload(imagePath, file, { contentType: file.type });
      if (error) throw error;
      uploaded = true;
    }
    const { error } = await authClient.rpc('rellano_publish_storage_item', {
      p_kind: kind, p_title: title, p_description: description,
      p_price_cents: kind === 'sale' ? priceCents : null, p_image_path: imagePath,
      p_category: kind === 'sale' ? document.getElementById('storage-item-category').value : 'otros'
    });
    if (error) throw error;
    uploaded = false;
    if (sharedStorage.loading) await sharedStorage.loading;
    await refreshSharedStorage(true);
    setStorageSubmitting(false);
    closeStorageForm();
    showToast('Publicación guardada en el trastero.');
  } catch (error) {
    console.error('Error al publicar en el trastero:', error);
    if (uploaded) {
      try {
        const cleanup = await authClient.storage.from(storageBucket).remove([imagePath]);
        if (cleanup.error) console.error('No se pudo eliminar la imagen no confirmada:', cleanup.error);
      } catch (cleanupError) {
        console.error('No se pudo eliminar la imagen no confirmada:', cleanupError);
      }
    }
    errorElement.textContent = 'No se pudo confirmar la publicación. Revisa el trastero antes de volver a intentarlo.';
  } finally {
    setStorageSubmitting(false);
  }
}

async function updateSharedLoan(item, button) {
  button.disabled = true;
  try {
    const { error } = await authClient.rpc('rellano_set_loan_availability', { p_id: item.id, p_available: !item.available });
    if (error) throw error;
    if (sharedStorage.loading) await sharedStorage.loading;
    await refreshSharedStorage(true);
  } catch (error) {
    console.error('Error al actualizar el préstamo:', error);
    document.getElementById('storage-status').textContent = 'No se pudo actualizar el préstamo.';
  } finally {
    button.disabled = false;
  }
}

async function updateSaleStatus(item, status, group) {
  if ((item.sale_status || 'available') === status) return;
  group.querySelectorAll('button').forEach(button => { button.disabled = true; });
  try {
    const { error } = await authClient.rpc('rellano_set_sale_status', { p_id: item.id, p_status: status });
    if (error) throw error;
    if (sharedStorage.loading) await sharedStorage.loading;
    await refreshSharedStorage(true);
  } catch (error) {
    console.error('Error al actualizar la venta:', error);
    document.getElementById('storage-status').textContent = 'No se pudo actualizar la disponibilidad.';
    group.querySelectorAll('button').forEach(button => { button.disabled = false; });
  }
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && state.currentUser.isLoggedIn) refreshSharedStorage();
});
document.querySelector('[aria-label="Secciones del trastero"]').addEventListener('keydown', event => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.preventDefault();
  const next = sharedStorage.tab === 'sale' ? 'loan' : 'sale';
  setStorageTab(next);
  document.getElementById('storage-tab-' + sharedStorage.tab).focus();
});
setStorageTab('sale');

    function toggleDemoLoan(button) {
      const loaned = button.getAttribute('aria-pressed') !== 'true';
      button.setAttribute('aria-pressed', String(loaned));
      button.textContent = loaned ? 'Marcar devuelto' : 'Marcar prestado';
    }

