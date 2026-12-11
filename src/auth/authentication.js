    // Autenticación / Modales
    let authMode = 'login';
    let authClient = null;
    let authCheckVersion = 0;

    function setAuthBusy(busy) {
      ['tab-login-btn', 'tab-signup-btn', 'auth-submit-btn', 'auth-google-btn'].forEach(id => {
        document.getElementById(id).disabled = busy;
      });
    }

    function showAuthStatus(message) {
      document.getElementById('auth-status').textContent = message;
      document.getElementById('auth-error-detail').textContent = '';
    }

    function showSignedOut() {
      const hadSession = state.currentUser.isLoggedIn;
      authCheckVersion++;
      state.currentUser.isLoggedIn = false;
      document.getElementById('app-shell').hidden = true;
      document.getElementById('app-shell').classList.add('hidden');
      document.getElementById('auth-modal').classList.remove('hidden');
      document.getElementById('auth-pass').value = '';
      setPasswordVisibility(false);
      if (hadSession) window.location.reload();
    }

    async function verifySession() {
      const version = ++authCheckVersion;
      try {
        const { data: sessionData, error: sessionError } = await authClient.auth.getSession();
        if (version !== authCheckVersion) return;
        if (sessionError) throw sessionError;
        if (!sessionData.session) {
          showSignedOut();
          showAuthStatus('');
          return;
        }
        const { data, error } = await authClient.auth.getUser();
        if (version !== authCheckVersion) return;
        if (error) throw error;
        if (!data.user) throw new Error('Supabase no devolvió un usuario verificado.');
        if (state.currentUser.isLoggedIn) {
          if (state.currentUser.id !== data.user.id) window.location.reload();
          return;
        }
        const metadata = data.user.user_metadata || {};
        const fullName = [metadata.full_name, metadata.name, metadata.nombre].find(value => typeof value === 'string' && value.trim())?.trim() || '';
        const parts = fullName.match(/^(.*?)\s*\((.*?)\)\s*$/);
        state.currentUser = {
          id: data.user.id,
          name: (parts ? parts[1] : fullName) || String(data.user.email || '').split('@')[0] || 'Vecino',
          portal: parts ? parts[2] : (metadata.portal && metadata.piso ? `Portal ${metadata.portal}, ${metadata.piso}` : ''),
          avatar: [metadata.avatar_url, metadata.picture].find(value => typeof value === 'string' && value.startsWith('https://')) || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=150&q=80',
          isLoggedIn: true,
          bio: ''
        };
        state.residenceDraft = metadata.rellano_address_draft || null;
        document.getElementById('auth-pass').value = '';
        setPasswordVisibility(false);
        document.getElementById('auth-modal').classList.add('hidden');
        document.getElementById('app-shell').hidden = false;
        document.getElementById('app-shell').classList.remove('hidden');
        renderAll();
        if (typeof initSharedStorage === 'function') initSharedStorage();
        if (typeof initCommunity === 'function') initCommunity();
        if (typeof refreshResidence === 'function') refreshResidence();
        if (typeof initPaidAds === 'function') initPaidAds();
        if (state.activeTab === 'ajustes') renderProfile();
      } catch (error) {
        if (version !== authCheckVersion) return;
        console.error('Error al comprobar la sesión:', error);
        showSignedOut();
        showAuthStatus('No se pudo verificar la sesión. Comprueba tu conexión e inicia sesión de nuevo.');
      }
    }

    async function initAuth() {
      if (!window.supabase) {
        showAuthStatus('No se pudo cargar el servicio de autenticación. Comprueba tu conexión y recarga la página.');
        return;
      }
      const callbackUrl = new URL(location.href);
      const hashParams = new URLSearchParams(callbackUrl.hash.slice(1));
      const confirmation = callbackUrl.searchParams.get('rellano_confirm') === 'signup' || hashParams.get('type') === 'signup';
      const callbackError = hashParams.get('error') || callbackUrl.searchParams.get('error');
      const code = callbackUrl.searchParams.get('code');
      const accessToken = hashParams.get('access_token');
      const refreshToken = hashParams.get('refresh_token');
      let processingConfirmation = confirmation;
      try {
        authClient = window.supabase.createClient(
          'https://mwppfinuptvtkrvdplqd.supabase.co',
          'sb_publishable_csLcDhBt0KbvUwEtcn3i6A_P-EkTByY',
          confirmation ? { auth: { detectSessionInUrl: false } } : undefined
        );
      } catch (error) {
        console.error('Error al iniciar el servicio de autenticación:', error);
        showAuthStatus('No se pudo cargar el servicio de autenticación. Comprueba tu conexión y recarga la página.');
        return;
      }
      authClient.auth.onAuthStateChange(event => {
        if (processingConfirmation) return;
        if (event === 'SIGNED_OUT') {
          showSignedOut();
          showAuthStatus('');
        } else if (event === 'SIGNED_IN') {
          setTimeout(() => { verifySession(); }, 0);
        }
      });
      if (confirmation) {
        ['rellano_confirm', 'code', 'error', 'error_code', 'error_description'].forEach(key => callbackUrl.searchParams.delete(key));
        if (hashParams.has('access_token') || hashParams.has('error') || hashParams.get('type') === 'signup') callbackUrl.hash = '';
        history.replaceState(null, '', callbackUrl.pathname + callbackUrl.search + callbackUrl.hash);
        try {
          if (callbackError || (!code && !(accessToken && refreshToken && hashParams.get('type') === 'signup'))) {
            throw new Error('Enlace de confirmación no válido o caducado');
          }
          const result = code
            ? await authClient.auth.exchangeCodeForSession(code)
            : await authClient.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
          if (result.error) throw result.error;
          if (!result.data.session) throw new Error('La confirmación no devolvió una sesión');
          const { data, error } = await authClient.auth.getUser();
          if (error) throw error;
          if (!data.user?.email_confirmed_at) throw new Error('El correo no está confirmado');
          processingConfirmation = false;
          await verifySession();
          showHomePanel();
          if (!state.currentUser.isLoggedIn) throw new Error('No se pudo abrir la sesión');
        } catch (error) {
          console.error('Error al confirmar la cuenta:', error);
          showSignedOut();
          setAuthMode('login');
          showAuthStatus('No se pudo completar la verificación. Comprueba el enlace e inicia sesión o vuelve a intentarlo.');
        } finally {
          processingConfirmation = false;
          setAuthBusy(false);
        }
        return;
      }
      await verifySession();
      if (callbackError && !state.currentUser.isLoggedIn) {
        showAuthStatus('No se pudo completar el acceso con Google. Vuelve a intentarlo.');
        const url = new URL(location.href);
        ['error', 'error_code', 'error_description'].forEach(key => url.searchParams.delete(key));
        if (new URLSearchParams(url.hash.slice(1)).has('error')) url.hash = '';
        history.replaceState(null, '', url.pathname + url.search + url.hash);
      }
      setAuthBusy(false);
    }

    async function signInWithGoogle() {
      if (!authClient) {
        showAuthStatus('No se pudo cargar el servicio de autenticación. Comprueba tu conexión y recarga la página.');
        return;
      }
      setAuthBusy(true);
      showAuthStatus('Conectando con Google…');
      try {
        const { error } = await authClient.auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo: /^https?:$/.test(location.protocol) ? location.origin + location.pathname.replace(/index\.html$/, '') : 'https://rellano-nexo.netlify.app/' }
        });
        if (error) throw error;
      } catch (error) {
        console.error('Error al acceder con Google:', error);
        showAuthStatus('No se pudo completar el acceso con Google. Vuelve a intentarlo.');
        setAuthBusy(false);
      }
    }

    function setPasswordVisibility(visible) {
      const input = document.getElementById('auth-pass');
      const button = document.getElementById('toggle-auth-password');
      input.type = visible ? 'text' : 'password';
      button.setAttribute('aria-pressed', String(visible));
      button.setAttribute('aria-label', visible ? 'Ocultar contraseña' : 'Mostrar contraseña');
      button.innerHTML = `<i data-lucide="${visible ? 'eye-off' : 'eye'}" class="w-5 h-5"></i>`;
      lucide.createIcons();
    }

    function toggleAuthPassword() {
      setPasswordVisibility(document.getElementById('auth-pass').type === 'password');
    }

    function openAuthModal(mode = 'login') {
      if (state.currentUser.isLoggedIn) return;
      setAuthMode(mode);
      document.getElementById('auth-modal').classList.remove('hidden');
    }

    function closeAuthModal() {
      if (!state.currentUser.isLoggedIn) return;
      document.getElementById('auth-modal').classList.add('hidden');
      setPasswordVisibility(false);
    }

    function setAuthMode(mode) {
      authMode = mode;
      const isSignup = mode === 'signup';
      setPasswordVisibility(false);
      document.getElementById('auth-pass').autocomplete = isSignup ? 'new-password' : 'current-password';
      document.getElementById('auth-pass2').required = isSignup;
      document.getElementById('auth-pass2').value = '';
      showAuthStatus('');
      document.getElementById('auth-modal-title').textContent = isSignup ? 'Crear Cuenta Vecinal' : 'Iniciar Sesión en El Rellano';
      document.getElementById('signup-confirm-field').classList.toggle('hidden', !isSignup);
      document.getElementById('auth-submit-btn').textContent = isSignup ? 'Crear cuenta' : 'Entrar al Rellano';
      document.getElementById('auth-google-btn').textContent = isSignup ? 'Crear cuenta con Google' : 'Continuar con Google';

      document.getElementById('tab-login-btn').className = !isSignup
        ? 'py-1.5 text-xs font-semibold rounded-lg bg-white text-slate-900 shadow-2xs transition-all'
        : 'py-1.5 text-xs font-semibold rounded-lg text-slate-500 hover:text-slate-800 transition-all';
      document.getElementById('tab-signup-btn').className = isSignup
        ? 'py-1.5 text-xs font-semibold rounded-lg bg-white text-slate-900 shadow-2xs transition-all'
        : 'py-1.5 text-xs font-semibold rounded-lg text-slate-500 hover:text-slate-800 transition-all';
    }

    // Tras entrar, el usuario aterriza en el panel principal.
    function showHomePanel() {
      if (state.currentUser.isLoggedIn && typeof switchTab === 'function') switchTab('inicio');
    }

    async function handleAuthSubmit(e) {
      e.preventDefault();
      if (!authClient) {
        showAuthStatus('No se pudo cargar el servicio de autenticación. Comprueba tu conexión y recarga la página.');
        return;
      }
      const email = document.getElementById('auth-email').value.trim();
      const password = document.getElementById('auth-pass').value;
      if (authMode === 'signup' && password.length < 8) {
        showAuthStatus('La contraseña debe tener al menos 8 caracteres.');
        return;
      }
      if (authMode === 'signup' && password !== document.getElementById('auth-pass2').value) {
        showAuthStatus('Las contraseñas no coinciden.');
        return;
      }
      setAuthBusy(true);
      showAuthStatus('Conectando…');
      try {
        // Rellano y Nexo comparten el mismo proyecto Supabase: una sola comprobación valida cuentas de ambos.
        const result = authMode === 'signup'
          ? await authClient.auth.signUp({
            email,
            password,
            options: {
              emailRedirectTo: new URL('?rellano_confirm=signup', location.origin + location.pathname).href,
              data: { tipo_cuenta: 'vecino', origen: 'rellano' }
            }
          })
          : await authClient.auth.signInWithPassword({ email, password });
        if (result.error) throw result.error;
        if (authMode === 'signup' && result.data.user?.identities?.length === 0) {
          showAuthStatus('Ya existe una cuenta con ese correo. Inicia sesión.');
          return;
        }
        if (!result.data.session) {
          showAuthStatus('Te hemos enviado un correo de verificación. Ábrelo para activar tu cuenta y entrar en El Rellano.');
          return;
        }
        await verifySession();
        showHomePanel();
      } catch (error) {
        console.error('Error de autenticación:', error);
        showAuthStatus('No se pudo completar el acceso. Comprueba tus datos y vuelve a intentarlo.');
        document.getElementById('auth-error-detail').textContent = error.message || '';
      } finally {
        setAuthBusy(false);
      }
    }

    async function logoutUser() {
      const button = document.getElementById('profile-logout');
      button.disabled = true;
      try {
        const { error } = await authClient.auth.signOut();
        if (error) throw error;
        showSignedOut();
      } catch (error) {
        console.error('Error al cerrar sesión:', error);
        showToast('No se pudo cerrar la sesión. Vuelve a intentarlo.');
      } finally {
        button.disabled = false;
      }
    }

