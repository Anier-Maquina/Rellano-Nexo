// ===== Adjuntos efímeros: fotos, vídeos, documentos, ubicación, contacto y notas de voz =====
// Los archivos pasan por un bucket privado. El destinatario los descarga y se borran del servidor; las notas de voz
// se escuchan desde el servidor. Fotos y vídeos sin abrir, y las notas de voz, caducan a los 7 días.
const messageAttachmentBucket = 'rellano-message-attachments';
const messageAttachmentLimit = 25 * 1024 * 1024;
const messageAttachmentTypes = {
  'image/jpeg': ['photo', 'jpg'], 'image/png': ['photo', 'png'], 'image/webp': ['photo', 'webp'], 'image/gif': ['photo', 'gif'],
  'video/mp4': ['video', 'mp4'], 'video/quicktime': ['video', 'mov'], 'video/webm': ['video', 'webm'],
  'audio/webm': ['voice', 'webm'], 'audio/ogg': ['voice', 'ogg'], 'audio/mp4': ['voice', 'm4a'], 'audio/mpeg': ['voice', 'mp3'],
  'application/pdf': ['document', 'pdf'], 'text/plain': ['document', 'txt'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['document', 'docx'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['document', 'xlsx'],
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['document', 'pptx']
};
const ephemeralNotice = 'Por seguridad, esto se descargó en su móvil y no existe registro en la web.';
const attachmentExpiryCheckMs = 10 * 60 * 1000;
const openingAttachments = new Set();
let lastAttachmentExpiryCheck = 0;

function saveBlobToDevice(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name || 'adjunto';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function postAttachmentMessage(chat, args) {
  const { data, error } = await authClient.rpc('rellano_send_attachment_message', { p_recipient: chat.remoteId, ...args });
  if (error) throw error;
  mergeMessages([data], false);
  renderChats();
  lucide.createIcons();
  return data;
}

// Sube el archivo al bucket privado y crea el mensaje; si el mensaje falla, retira el archivo subido.
async function uploadAttachment(chat, blob, mime, kind, label, name, data) {
  const type = messageAttachmentTypes[mime];
  if (!type || type[0] !== kind) throw new Error('Tipo de archivo no admitido');
  if (blob.size < 1 || blob.size > messageAttachmentLimit) throw new Error('Tamaño no admitido');
  const path = state.currentUser.id + '/' + crypto.randomUUID() + '.' + type[1];
  const bucket = authClient.storage.from(messageAttachmentBucket);
  const upload = await bucket.upload(path, blob, { contentType: mime });
  if (upload.error) throw upload.error;
  try {
    return await postAttachmentMessage(chat, { p_kind: kind, p_label: label, p_path: path, p_name: name, p_mime: mime, p_size: blob.size, p_data: data || null });
  } catch (error) {
    await bucket.remove([path]);
    throw error;
  }
}

async function sendDirectFile(chat, file) {
  const type = messageAttachmentTypes[file.type];
  if (!type || type[0] === 'voice') { showToast('Este tipo de archivo no se puede enviar'); return; }
  if (file.size > messageAttachmentLimit) { showToast('El archivo supera los 25 MB'); return; }
  const labels = { photo: '📷 Foto', video: '🎬 Vídeo', document: '📄 Documento' };
  try {
    await uploadAttachment(chat, file, file.type, type[0], labels[type[0]], file.name);
  } catch (error) {
    console.error('Error al enviar el adjunto:', error);
    showToast('No se pudo enviar el archivo. Inténtalo de nuevo.');
  }
}

async function sendDirectVoice(chat, blob, mime, duration) {
  const base = String(mime || '').split(';')[0];
  if (!messageAttachmentTypes[base] || messageAttachmentTypes[base][0] !== 'voice') { showToast('Tu navegador graba un formato de audio no admitido'); return; }
  try {
    const row = await uploadAttachment(chat, blob, base, 'voice', '🎤 Nota de voz', null, { duration: Math.round(duration * 10) / 10 });
    const message = findRemoteMessage(row.id);
    if (message) message.audioUrl = URL.createObjectURL(blob);
    renderChats();
    lucide.createIcons();
  } catch (error) {
    console.error('Error al enviar la nota de voz:', error);
    showToast('No se pudo enviar la nota de voz. Inténtalo de nuevo.');
  }
}

async function sendDirectLocation(chat) {
  if (!navigator.geolocation) { showToast('Tu dispositivo no permite compartir la ubicación'); return; }
  try {
    const position = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 15000 }));
    await postAttachmentMessage(chat, { p_kind: 'location', p_label: '📍 Ubicación', p_path: null, p_name: null, p_mime: null, p_size: null, p_data: { lat: position.coords.latitude, lng: position.coords.longitude } });
  } catch (error) {
    console.error('Error al compartir la ubicación:', error);
    showToast('No se pudo compartir la ubicación. Revisa el permiso del dispositivo.');
  }
}

async function sendDirectContact(chat, neighbor) {
  try {
    await postAttachmentMessage(chat, { p_kind: 'contact', p_label: '👤 Contacto: ' + neighbor.name, p_path: null, p_name: null, p_mime: null, p_size: null, p_data: { name: neighbor.name } });
  } catch (error) {
    console.error('Error al compartir el contacto:', error);
    showToast('No se pudo compartir el contacto.');
  }
}

// Contacto y ubicación viajan como datos; al abrirlos se guardan como .vcf y .kml.
function attachmentDeviceFile(message) {
  if (message.kind === 'contact') {
    const name = String(message.data.name).replace(/[\r\n,;]/g, ' ');
    return { name: 'contacto.vcf', blob: new Blob(['BEGIN:VCARD\r\nVERSION:3.0\r\nFN:' + name + '\r\nEND:VCARD\r\n'], { type: 'text/vcard' }) };
  }
  const { lat, lng } = message.data;
  return { name: 'ubicacion.kml', blob: new Blob(['<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Placemark><name>Ubicación</name><Point><coordinates>' + Number(lng) + ',' + Number(lat) + '</coordinates></Point></Placemark></kml>'], { type: 'application/vnd.google-earth.kml+xml' }) };
}

function findRemoteMessage(id) {
  for (const chat of state.chats) {
    const message = chat.messages.find(item => item.remoteMessageId === id);
    if (message) return message;
  }
  return null;
}

function markAttachmentOpened(message, openedAt) {
  message.openedAt = openedAt;
  message.path = null;
  message.data = null;
  message.fileName = null;
  message.text = 'Adjunto descargado';
}

function markAttachmentExpired(message, expiredAt) {
  message.expiredAt = expiredAt;
  message.path = null;
  message.fileName = null;
  message.audioUrl = null;
  message.text = message.kind === 'photo' ? 'Foto caducada' : message.kind === 'video' ? 'Vídeo caducado' : 'Nota de voz caducada';
}

// Descarga al dispositivo, borra el archivo del almacenamiento y solo entonces cierra el adjunto en la base de datos.
async function openEphemeralAttachment(id) {
  const message = findRemoteMessage(id);
  if (!message || message.type !== 'ephemeral' || message.kind === 'voice' || message.from === 'me' || message.openedAt || message.expiredAt || openingAttachments.has(id) || !requireDemoLogin()) return;
  openingAttachments.add(id);
  try {
    if (message.path) {
      const bucket = authClient.storage.from(messageAttachmentBucket);
      const download = await bucket.download(message.path);
      if (download.error) throw download.error;
      saveBlobToDevice(download.data, message.fileName);
      const removed = await bucket.remove([message.path]);
      if (removed.error || !removed.data || !removed.data.length) throw removed.error || new Error('El archivo no se pudo eliminar');
    } else {
      const file = attachmentDeviceFile(message);
      saveBlobToDevice(file.blob, file.name);
    }
    const { data, error } = await authClient.rpc('rellano_finish_attachment', { p_message: id });
    if (error) throw error;
    markAttachmentOpened(message, data || new Date().toISOString());
    renderChats();
    lucide.createIcons();
  } catch (error) {
    console.error('Error al abrir el adjunto:', error);
    showToast('No se pudo descargar el adjunto. Inténtalo de nuevo.');
  } finally {
    openingAttachments.delete(id);
  }
}

// La nota de voz no se descarga ni se borra al escucharla: se carga desde el servidor hasta que caduca.
async function loadVoiceNote(id) {
  const message = findRemoteMessage(id);
  if (!message || message.kind !== 'voice' || !message.path || message.audioUrl || message.expiredAt || openingAttachments.has(id)) return;
  openingAttachments.add(id);
  try {
    const download = await authClient.storage.from(messageAttachmentBucket).download(message.path);
    if (download.error) throw download.error;
    message.audioUrl = URL.createObjectURL(download.data);
    renderChats();
    lucide.createIcons();
  } catch (error) {
    console.error('Error al cargar la nota de voz:', error);
    showToast('No se pudo cargar la nota de voz. Inténtalo de nuevo.');
  } finally {
    openingAttachments.delete(id);
  }
}

// El servidor marca los adjuntos de 7 días como caducados y el cliente borra los archivos de Storage.
async function expireStaleAttachments() {
  if (Date.now() - lastAttachmentExpiryCheck < attachmentExpiryCheckMs) return false;
  lastAttachmentExpiryCheck = Date.now();
  try {
    const { data, error } = await authClient.rpc('rellano_expire_attachments');
    if (error) throw error;
    const paths = (data || []).filter(Boolean);
    if (paths.length) {
      const removed = await authClient.storage.from(messageAttachmentBucket).remove(paths);
      if (removed.error) throw removed.error;
      await authClient.rpc('rellano_expire_attachments');
    }
    return true;
  } catch (error) {
    console.error('Error al caducar adjuntos:', error);
    return false;
  }
}

// Recoge los adjuntos ya abiertos o caducados (para avisar también al remitente y a otros dispositivos).
async function refreshAttachmentStates() {
  const expiryRan = await expireStaleAttachments();
  const pending = [];
  state.chats.forEach(chat => chat.messages.forEach(message => {
    if (message.type === 'ephemeral' && !message.openedAt && !message.expiredAt && message.remoteMessageId) pending.push(message);
  }));
  if (!pending.length) return false;
  try {
    const { data, error } = await authClient.from('rellano_messages').select('id, attachment_opened_at, attachment_expired_at').in('id', pending.slice(-200).map(message => message.remoteMessageId)).or('attachment_opened_at.not.is.null,attachment_expired_at.not.is.null');
    if (error) throw error;
    data.forEach(row => {
      const message = pending.find(item => item.remoteMessageId === row.id);
      if (!message) return;
      if (row.attachment_opened_at) markAttachmentOpened(message, row.attachment_opened_at);
      else markAttachmentExpired(message, row.attachment_expired_at);
    });
    return data.length > 0 || expiryRan;
  } catch (error) {
    console.error('Error al actualizar los adjuntos:', error);
    return false;
  }
}
