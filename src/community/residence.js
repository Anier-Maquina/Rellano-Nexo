const residenceState = { checked: null, exists: false, initialized: false, busy: false, current: null, requestStatus: null };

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
    'La administración sigue activa',
    'Votación no disponible',
    'Tu comunidad ha cambiado',
    'La solicitud de acceso ya está pendiente',
    'Solicitud de acceso no disponible',
    'No puedes aceptar esta solicitud',
    'El administrador debe aceptar tu solicitud antes de entrar'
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
    document.getElementById('residence-submit').textContent = data ? 'Solicitar acceso' : 'Crear comunidad';
    status.textContent = data
      ? 'Ya hay vecinos registrados. Introduce el código de invitación para enviar una solicitud al administrador.'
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
    const result = residenceState.exists
      ? await authClient.rpc('rellano_request_residence', {
        ...residenceParams(address),
        p_invitation: document.getElementById('residence-invitation').value.trim()
      })
      : await authClient.rpc('rellano_set_residence', {
        ...residenceParams(address),
        p_action: 'create',
        p_invitation: ''
      });
    if (result.error) throw result.error;
    document.getElementById('residence-invitation').value = '';
    invalidateResidenceCheck();
    residenceState.initialized = false;
    const refreshed = await refreshResidence();
    status.textContent = residenceState.exists
      ? (result.data === 'already_member'
        ? 'Ya perteneces a esta comunidad.'
        : 'Solicitud enviada. La comunidad recibirá una notificación; el acceso se activará cuando el administrador la acepte.')
      : refreshed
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
  const requestsPanel = document.getElementById('residence-requests');
  const panel = document.getElementById('residence-election');
  details.replaceChildren();
  requestsPanel.replaceChildren();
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
  const requests = electionData.requests || [];
  if (requests.length) {
    requestsPanel.append(residenceElement('h4', 'Solicitudes de acceso a la comunidad', 'font-bold text-slate-900'));
    requests.forEach(request => {
      const card = residenceElement('div', null, 'p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2');
      card.append(residenceElement('p', `${request.name} solicita unirse a la comunidad.`, 'text-sm font-semibold text-slate-800'));
      if (admin) {
        const actions = residenceElement('div', null, 'flex gap-2');
        actions.append(
          residenceButton('Aceptar', () => residenceRequestAction(request.id, true)),
          residenceButton('Rechazar', () => residenceRequestAction(request.id, false))
        );
        card.append(actions);
      } else {
        card.append(residenceElement('p', 'El administrador revisará esta solicitud.', 'text-xs text-slate-500'));
      }
      requestsPanel.append(card);
    });
  }
  panel.append(residenceElement('h4', 'Administración de la comunidad', 'font-bold text-slate-900'));
  const members = electionData.members;
  const election = electionData.election;
  if (election) {
    if (!election.candidate_id) {
      panel.append(residenceElement('p', 'El administrador lleva 30 días sin actividad en «Tu comunidad». Elige un candidato para iniciar la votación.', 'text-sm text-slate-600'));
      const candidates = members.filter(member => member.id !== current.admin_id);
      if (candidates.length) {
        const select = residenceElement('select', null, 'w-full px-3 py-2 border border-slate-200 rounded-xl text-sm');
        select.setAttribute('aria-label', 'Candidato a administrador');
        candidates.forEach(member => {
          const option = residenceElement('option', member.name);
          option.value = member.id;
          select.append(option);
        });
        panel.append(select, residenceButton('Iniciar votación', () =>
          residenceElectionAction('rellano_start_admin_election', { p_candidate: select.value })));
      }
    } else {
      const candidate = members.find(member => member.id === election.candidate_id);
      panel.append(residenceElement('p', `Candidato: ${candidate ? candidate.name : 'Vecino'} · ${election.votes} de ${members.length} votos. Se necesitan ${election.required_votes} votos favorables (90 % del total).`, 'text-sm text-slate-600'));
      if (!election.voted) panel.append(residenceButton('Votar a favor', () => residenceElectionAction('rellano_vote_admin', { p_election: election.id })));
      if (admin || election.proposer_id === state.currentUser.id) {
        panel.append(residenceButton('Cancelar votación', () => residenceElectionAction('rellano_cancel_admin_election', { p_election: election.id })));
      }
    }
  } else {
    panel.append(residenceElement('p', 'La votación se activa automáticamente tras 30 días sin actividad del administrador en «Tu comunidad».', 'text-sm text-slate-500'));
  }
}

async function refreshResidence() {
  if (!authClient || !state.currentUser.isLoggedIn) return false;
  const userId = state.currentUser.id;
  const status = document.getElementById('residence-status');
  try {
    const [current, election, request] = await Promise.all([
      authClient.rpc('rellano_my_residence'),
      authClient.rpc('rellano_admin_election_status'),
      authClient.rpc('rellano_my_residence_request')
    ]);
    if (current.error) throw current.error;
    if (election.error) throw election.error;
    if (request.error) throw request.error;
    if (!state.currentUser.isLoggedIn || state.currentUser.id !== userId) return false;
    residenceState.current = current.data;
    residenceState.requestStatus = request.data?.status || null;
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
      document.getElementById('residence-requests').replaceChildren();
      document.getElementById('residence-election').replaceChildren();
      status.textContent = residenceState.requestStatus === 'pending'
        ? 'Tu solicitud está pendiente de aprobación por el administrador de la comunidad.'
        : 'Comprueba tu dirección para crear una comunidad o solicitar acceso con invitación.';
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

async function residenceRequestAction(requestId, accept) {
  if (residenceState.busy) return;
  residenceState.busy = true;
  const status = document.getElementById('residence-status');
  try {
    const { error } = await authClient.rpc('rellano_respond_residence_request', {
      p_request: requestId,
      p_accept: accept
    });
    if (error) throw error;
    const refreshed = await refreshResidence();
    status.textContent = refreshed
      ? (accept ? 'Solicitud aceptada; el vecino ya tiene acceso.' : 'Solicitud rechazada.')
      : 'Solicitud actualizada, pero no se pudo refrescar la comunidad.';
  } catch (error) {
    console.error('No se pudo responder a la solicitud de acceso:', error);
    status.textContent = residenceError(error, 'No se pudo actualizar la solicitud. Vuelve a intentarlo.');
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
