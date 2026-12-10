const residenceState = { checked: null, exists: false, initialized: false, busy: false, current: null };

/** @returns {ResidenceAddress} */
function residenceAddress() {
  return Object.fromEntries(['street', 'city', 'postal', 'country'].map(field =>
    [field, document.getElementById('residence-' + field).value.trim()]));
}

/** @param {ResidenceAddress} address */
function residenceParams(address) {
  return { p_street: address.street, p_city: address.city, p_postal: address.postal, p_country: address.country };
}

function invalidateResidenceCheck() {
  residenceState.checked = null;
  document.getElementById('residence-submit').disabled = true;
  document.getElementById('residence-join').classList.add('hidden');
}

function residenceError(error, fallback) {
  const allowed = [
    'Código de invitación incorrecto',
    'Debes transferir la administración antes de cambiar de comunidad',
    'No existe una comunidad para esta dirección',
    'La comunidad ya no está disponible. Vuelve a intentarlo',
    'Ya existe una votación abierta',
    'El candidato debe ser otro miembro de la comunidad',
    'Votación no disponible',
    'Tu comunidad ha cambiado'
  ];
  return allowed.includes(error?.message) ? error.message : fallback;
}

async function checkResidence() {
  const form = document.getElementById('residence-form');
  if (!form.reportValidity() || residenceState.busy) return;
  const address = residenceAddress();
  const status = document.getElementById('residence-status');
  residenceState.busy = true;
  document.getElementById('residence-check').disabled = true;
  invalidateResidenceCheck();
  status.textContent = 'Comprobando dirección…';
  try {
    const { data, error } = await authClient.rpc('rellano_find_building', residenceParams(address));
    if (error) throw error;
    if (JSON.stringify(address) !== JSON.stringify(residenceAddress())) {
      status.textContent = 'La dirección ha cambiado. Compruébala de nuevo.';
      return;
    }
    residenceState.checked = JSON.stringify(address);
    residenceState.exists = data;
    document.getElementById('residence-join').classList.toggle('hidden', !data);
    document.getElementById('residence-submit').disabled = false;
    document.getElementById('residence-submit').textContent = data ? 'Unirme o guardar dirección' : 'Crear comunidad';
    status.textContent = data
      ? 'Ya existe una comunidad para esta dirección. Introduce su invitación para unirte.'
      : 'No existe una comunidad para esta dirección. Puedes crearla y ser su administrador inicial.';
  } catch (error) {
    console.error('No se pudo comprobar la dirección:', error);
    status.textContent = 'No se pudo comprobar la dirección. Verifica la conexión y la configuración de Supabase.';
  } finally {
    residenceState.busy = false;
    document.getElementById('residence-check').disabled = false;
  }
}

async function saveResidence(event) {
  event.preventDefault();
  if (!requireDemoLogin() || residenceState.busy) return;
  const address = residenceAddress();
  const status = document.getElementById('residence-status');
  if (residenceState.checked !== JSON.stringify(address)) {
    status.textContent = 'Comprueba la dirección antes de guardarla.';
    return;
  }
  residenceState.busy = true;
  document.getElementById('residence-submit').disabled = true;
  document.getElementById('residence-check').disabled = true;
  try {
    const { error } = await authClient.rpc('rellano_set_residence', {
      ...residenceParams(address),
      p_action: residenceState.exists ? 'join' : 'create',
      p_invitation: document.getElementById('residence-invitation').value.trim()
    });
    if (error) throw error;
    document.getElementById('residence-invitation').value = '';
    invalidateResidenceCheck();
    residenceState.initialized = false;
    const refreshed = await refreshResidence();
    status.textContent = refreshed
      ? 'Dirección y comunidad guardadas.'
      : 'Dirección guardada, pero no se pudo actualizar la información. Recarga la página.';
    if (state.residenceDraft) {
      try {
        const { error: clearError } = await authClient.auth.updateUser({ data: { rellano_address_draft: null } });
        if (clearError) throw clearError;
        state.residenceDraft = null;
      } catch (clearError) {
        console.error('No se pudo eliminar el borrador de dirección:', clearError);
        status.textContent = 'Dirección guardada, pero no se pudo eliminar el borrador de registro. Vuelve a intentarlo.';
      }
    }
  } catch (error) {
    console.error('No se pudo guardar la comunidad:', error);
    status.textContent = residenceError(error, 'No se pudo guardar la comunidad. Comprueba los datos y vuelve a intentarlo.');
    document.getElementById('residence-submit').disabled = false;
  } finally {
    residenceState.busy = false;
    document.getElementById('residence-check').disabled = false;
  }
}

function residenceElement(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== null) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function residenceButton(text, handler) {
  const button = residenceElement('button', text, 'px-3 py-2 bg-brand-600 text-white text-sm font-semibold rounded-xl');
  button.type = 'button';
  button.addEventListener('click', handler);
  return button;
}

function renderResidence(current, electionData) {
  const details = document.getElementById('residence-details');
  const panel = document.getElementById('residence-election');
  details.replaceChildren();
  panel.replaceChildren();
  if (!current) return;
  const admin = current.admin_id === state.currentUser.id;
  details.append(residenceElement('p', admin ? 'Eres administrador de esta comunidad.' : 'Perteneces a esta comunidad.', 'text-sm font-semibold text-brand-700'));
  if (admin) {
    details.append(residenceElement('p', 'Comparte esta invitación solo con vecinos de tu edificio:', 'text-sm text-slate-600'));
    const code = residenceElement('input', null, 'w-full px-3 py-2 border border-slate-200 rounded-xl text-sm');
    code.value = current.invitation_code;
    code.readOnly = true;
    code.setAttribute('aria-label', 'Código de invitación de la comunidad');
    details.append(code);
  }
  details.append(residenceButton('Salir de la comunidad', leaveResidence));
  panel.append(residenceElement('h4', 'Administración de la comunidad', 'font-bold text-slate-900'));
  const members = electionData.members;
  const election = electionData.election;
  if (election) {
    const candidate = members.find(member => member.id === election.candidate_id);
    panel.append(residenceElement('p', `Candidato: ${candidate ? candidate.name : 'Vecino'} · ${election.votes} de ${members.length} votos. Se requiere unanimidad.`, 'text-sm text-slate-600'));
    if (!election.voted) panel.append(residenceButton('Aprobar candidato', () => residenceElectionAction('rellano_vote_admin', { p_election: election.id })));
    if (admin || election.proposer_id === state.currentUser.id) {
      panel.append(residenceButton('Cancelar votación', () => residenceElectionAction('rellano_cancel_admin_election', { p_election: election.id })));
    }
  } else {
    const candidates = members.filter(member => member.id !== current.admin_id);
    if (!candidates.length) {
      panel.append(residenceElement('p', 'Se necesita otro vecino para proponer un nuevo administrador.', 'text-sm text-slate-500'));
      return;
    }
    const select = residenceElement('select', null, 'w-full px-3 py-2 border border-slate-200 rounded-xl text-sm');
    select.setAttribute('aria-label', 'Candidato a administrador');
    candidates.forEach(member => {
      const option = residenceElement('option', member.name);
      option.value = member.id;
      select.append(option);
    });
    panel.append(select, residenceButton('Proponer administrador', () =>
      residenceElectionAction('rellano_start_admin_election', { p_candidate: select.value })));
    panel.append(residenceElement('p', 'Todos los vecinos, incluido el administrador actual, deben aprobar al candidato.', 'text-xs text-slate-500'));
  }
}

async function refreshResidence() {
  if (!authClient || !state.currentUser.isLoggedIn) return false;
  const userId = state.currentUser.id;
  const status = document.getElementById('residence-status');
  try {
    const [current, election] = await Promise.all([
      authClient.rpc('rellano_my_residence'),
      authClient.rpc('rellano_admin_election_status')
    ]);
    if (current.error) throw current.error;
    if (election.error) throw election.error;
    if (!state.currentUser.isLoggedIn || state.currentUser.id !== userId) return false;
    residenceState.current = current.data;
    if (!residenceState.initialized) {
      const address = current.data || state.residenceDraft;
      if (address) {
        for (const [field, key] of [['street', 'street'], ['city', 'city'], ['postal', current.data ? 'postal_code' : 'postal'], ['country', 'country']]) {
          document.getElementById('residence-' + field).value = typeof address[key] === 'string' ? address[key] : '';
        }
      }
      residenceState.initialized = true;
    }
    if (current.data) renderResidence(current.data, election.data);
    else {
      document.getElementById('residence-details').replaceChildren();
      document.getElementById('residence-election').replaceChildren();
      status.textContent = 'Comprueba tu dirección para crear una comunidad o unirte con invitación.';
      if (state.residenceDraft && state.activeTab !== 'ajustes') switchTab('ajustes');
    }
    return true;
  } catch (error) {
    console.error('No se pudo cargar la comunidad vecinal:', error);
    status.textContent = 'No se pudo cargar la comunidad vecinal. Comprueba la conexión y la migración de Supabase.';
    return false;
  }
}

async function leaveResidence() {
  if (residenceState.busy || !confirm('¿Quieres salir de tu comunidad? Se cancelará cualquier votación abierta.')) return;
  residenceState.busy = true;
  const status = document.getElementById('residence-status');
  try {
    const { error } = await authClient.rpc('rellano_leave_residence');
    if (error) throw error;
    residenceState.initialized = false;
    invalidateResidenceCheck();
    const refreshed = await refreshResidence();
    status.textContent = refreshed ? 'Has salido de la comunidad.' : 'Has salido, pero no se pudo actualizar la información.';
  } catch (error) {
    console.error('No se pudo abandonar la comunidad:', error);
    status.textContent = residenceError(error, 'No se pudo salir de la comunidad. Vuelve a intentarlo.');
  } finally {
    residenceState.busy = false;
  }
}

async function residenceElectionAction(name, args) {
  if (residenceState.busy) return;
  residenceState.busy = true;
  const status = document.getElementById('residence-status');
  try {
    const { error } = await authClient.rpc(name, args);
    if (error) throw error;
    const refreshed = await refreshResidence();
    status.textContent = refreshed ? 'Votación actualizada.' : 'Voto guardado, pero no se pudo actualizar la información.';
  } catch (error) {
    console.error('No se pudo actualizar la votación:', error);
    status.textContent = residenceError(error, 'No se pudo actualizar la votación. Vuelve a intentarlo.');
  } finally {
    residenceState.busy = false;
  }
}
