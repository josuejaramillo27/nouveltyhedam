// app.js — GOXCUP Plataforma Oficial de Torneos Free Fire (PWA + Firebase v10 Compat)
document.addEventListener('DOMContentLoaded', () => {
  'use strict';

  // ================= 1. LIMPIEZA DE CLAVES LEGACY Y CONSTANTES =================
  (function purgeLegacyStorage() {
    try {
      const toRemove = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.toLowerCase().startsWith('hedam_')) toRemove.push(k);
      }
      toRemove.forEach(k => localStorage.removeItem(k));

      const sRemove = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i);
        if (k && k.toLowerCase().startsWith('hedam_')) sRemove.push(k);
      }
      sRemove.forEach(k => sessionStorage.removeItem(k));
    } catch (e) { }
  })();

  const STORAGE_KEYS = {
    THEME: 'goxcup_theme',
    PLAYER_PROFILE: 'goxcup_player_profile'
  };

  // Configuración oficial de Firebase (conservada del proyecto nouveltyhedam)
  const firebaseConfig = {
    apiKey: "AIzaSyBmM0YUumjsEo0ApyJ78ah1OQPxcMzFcNY",
    authDomain: "nouveltyhedam.firebaseapp.com",
    projectId: "nouveltyhedam",
    storageBucket: "nouveltyhedam.firebasestorage.app",
    messagingSenderId: "518596302149",
    appId: "1:518596302149:web:10b3e91c765dfc65841a2c"
  };

  const FIREBASE_VAPID_KEY = "BMxvRpCIBzqdlRu_b_MrYv8N17sN4panZD4QD0xaVCSJaQbii9OTb1bPlP2IDHrvgJZoT9joHt8U1sdBPzK13a0";
  const RENDER_PUSH_ENDPOINT = "https://hedam-backend.onrender.com/enviar-notificacion";

  const OFFICIAL_FF_SCORING = {
    killPoints: 1,
    placementPoints: {
      1: 15, 2: 12, 3: 10, 4: 8, 5: 7, 6: 6,
      7: 5, 8: 4, 9: 3, 10: 2,
      11: 0, 12: 0, 13: 0, 14: 0, 15: 0, 16: 0,
      17: 0, 18: 0, 19: 0, 20: 0, 21: 0, 22: 0,
      23: 0, 24: 0
    },
    mostKillsBonusEnabled: false,
    mostKillsBonusPoints: 3
  };

  const DEFAULT_FF_RULES = [
    "Prohibido el uso de hacks, scripts, macros, regedit o cualquier software externo (descalificación inmediata).",
    "Solo se permite ingreso con el UID y Nick exactos registrados en GOXCUP.",
    "Estar en la sala al menos 10 minutos antes del inicio en la casilla asignada.",
    "Prohibido hacer alianza (teaming) con otros equipos o jugadores.",
    "En caso de desconexión individual una vez iniciada la partida, la sala continúa oficialmente.",
    "El capitán debe tomar captura de pantalla final por respaldo ante cualquier reclamo."
  ].join('\n');

  // ================= 2. INICIALIZACIÓN DE FIREBASE =================
  let firestoreDb = null;
  let firebaseAuth = null;
  let firebaseMessaging = null;

  try {
    if (typeof firebase !== 'undefined') {
      if (!firebase.apps || !firebase.apps.length) {
        firebase.initializeApp(firebaseConfig);
      }
      firestoreDb = firebase.firestore();
      if (firebase.auth) {
        firebaseAuth = firebase.auth();
      }
      if (firebase.messaging && typeof firebase.messaging.isSupported === 'function' && firebase.messaging.isSupported()) {
        firebaseMessaging = firebase.messaging();
      }
      console.log('[GOXCUP] Firebase inicializado correctamente.');
    }
  } catch (err) {
    console.error('[GOXCUP] Error inicializando Firebase:', err);
  }

  // Registro del Service Worker PWA
  if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js')
      .then(reg => console.log('[GOXCUP PWA] Service Worker activo:', reg.scope))
      .catch(err => console.warn('[GOXCUP PWA] Registro de SW omitido:', err.message));
  }

  // ================= 3. ESTADO GLOBAL DE LA APLICACIÓN =================
  function loadLocalProfile() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.PLAYER_PROFILE);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.uid ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  const state = {
    theme: localStorage.getItem(STORAGE_KEYS.THEME) || 'dark',
    activePublicTab: 'tournaments',
    activeAdminTab: 'overview',
    rankingViewMode: 'players', // 'players' | 'teams'
    filters: {
      status: 'todos',
      region: 'todas',
      mode: 'todos',
      platform: 'todos',
      cost: 'todos',
      search: ''
    },
    config: {
      whatsappGroupUrl: '',
      whatsappGroupLabel: 'ÚNETE AL GRUPO OFICIAL DE WHATSAPP',
      promoBanner: { active: false, imageUrl: '', linkUrl: '', btnText: '' },
      paymentMethods: [],
      defaultCurrency: 'S/'
    },
    adminSecrets: {
      provider: 'gemini',
      apiKey: '',
      endpointUrl: ''
    },
    tournaments: [],
    playersRanking: [],
    playerAuthUser: null,
    userDoc: null,
    playerProfile: null,
    playerCloudStats: null,
    myRegistrations: [],
    adminUser: null,
    adminRegistrations: [],
    pendingPostLoginAction: null,
    // Modal Detalle Torneo
    detailTournamentId: null,
    detailActiveSubtab: 'summary',
    detailParticipants: [],
    unsubDetailParticipants: null,
    // Modal Inscripción + OCR
    regModalTournamentId: null,
    currentOcrResult: null,
    currentReceiptFile: null,
    isRunningOcr: false,
    // Listeners dinámicos
    unsubUserDoc: null,
    unsubMyRegs: null,
    unsubMyPlayerDoc: null,
    unsubAdminRegs: null,
    // Secret Admin Tap
    logoClicks: 0,
    logoTimer: null,
    // Admin Form / Scores
    adminPrizesDraft: [
      { place: '1er Lugar', prize: 'S/ 150.00' },
      { place: '2do Lugar', prize: 'S/ 80.00' },
      { place: '3er Lugar', prize: 'S/ 40.00' }
    ],
    adminPaymentMethodsDraft: [],
    scoreDraftRows: []
  };

  // ================= 4. UTILIDADES UI, ESCAPE Y FORMATEO =================
  function escHtml(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function iconSvg(name, size = 15) {
    const shapes = {
      trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z"/><path d="M7 6H4v2a4 4 0 0 0 4 4M17 6h3v2a4 4 0 0 1-4 4"/>',
      calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
      map: '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Z"/><path d="M9 3v15M15 6v15"/>',
      crown: '<path d="m3 8 5 4 4-7 4 7 5-4-2 11H5L3 8Z"/><path d="M5 21h14"/>',
      target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
      paperclip: '<path d="m8 12 7-7a4 4 0 0 1 6 6l-9 9a6 6 0 0 1-9-9l9-9"/>',
      warning: '<path d="m10.3 3.9-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3.1l-8-14a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>',
      check: '<path d="m5 12 4 4L19 6"/>',
      checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/>',
      alertCircle: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/>',
      ban: '<circle cx="12" cy="12" r="9"/><path d="m6 6 12 12"/>',
      clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
      message: '<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.9L3 21l1.9-5.5a9 9 0 0 1-.9-4A8.5 8.5 0 0 1 12.5 3h.5a8.5 8.5 0 0 1 8 8v.5Z"/>',
      lockOpen: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 7.5-2"/>',
      lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
      pin: '<path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
      medal: '<circle cx="12" cy="14" r="6"/><path d="m8 8-2-5h5l1 4m4 1 2-5h-5l-1 4M12 11v6m-3-3h6"/>',
      eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
      key: '<circle cx="8" cy="15" r="5"/><path d="m12 12 9-9m-4 4 3 3m-6-1 3 3"/>',
      chart: '<path d="M3 3v18h18"/><path d="m7 14 4-4 3 3 6-7"/>',
      pencil: '<path d="m15 5 4 4M4 20l4-.8L19 8a2.8 2.8 0 0 0-4-4L4 15l-.8 5Z"/>',
      trash: '<path d="M3 6h18M8 6V4h8v2m3 0-1 15H6L5 6m4 4v7m6-7v7"/>',
      skull: '<path d="M12 3a8 8 0 0 0-5 14v3h10v-3a8 8 0 0 0-5-14Z"/><circle cx="9" cy="11" r="1"/><circle cx="15" cy="11" r="1"/><path d="M10 16h4m-2-2v2"/>',
      star: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8l-6.2 3.2L7 14.2 2 9.3l6.9-1L12 2Z"/>',
      download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>',
      externalLink: '<path d="M14 3h7v7M21 3l-9 9"/><path d="M10 7H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/>',
      users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
      logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/>',
      arrowRight: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
      x: '<path d="m18 6-12 12M6 6l12 12"/>'
    };
    const body = shapes[name] || shapes.target;
    return `<svg class="ui-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }

  let toastTimer = null;
  function showToast(msg, isError = false) {
    const el = document.getElementById('goxcup-toast');
    const txt = document.getElementById('goxcup-toast-msg');
    if (!el || !txt) return;
    txt.textContent = msg;
    el.classList.toggle('is-error', Boolean(isError));
    el.classList.remove('view-hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('view-hidden'), 4200);
  }

  async function copyToClipboard(text, label = 'Copiado') {
    const val = String(text || '').trim();
    if (!val) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(val);
      } else {
        const ta = document.createElement('textarea');
        ta.value = val;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      showToast(`${label}: ${val}`);
    } catch (e) {
      showToast('No se pudo copiar automáticamente', true);
    }
  }

  function formatMoney(amount, currency = 'S/') {
    const num = Number(amount || 0);
    if (num <= 0) return 'GRATIS';
    const cur = currency === 'USD' ? 'USD' : 'S/';
    return `${cur} ${num.toFixed(2)}`;
  }

  function formatDateTime(isoStr) {
    if (!isoStr) return 'Por definir';
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return isoStr;
    return d.toLocaleString('es-PE', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  function toDatetimeLocalValue(isoStr) {
    const d = isoStr ? new Date(isoStr) : new Date(Date.now() + 24 * 3600 * 1000);
    if (isNaN(d.getTime())) return '';
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function getCountdownString(isoStr, status) {
    if (status === 'en_curso') return 'EN CURSO AHORA';
    if (status === 'finalizado') return 'FINALIZADO';
    if (!isoStr) return 'Próximamente';
    const diff = new Date(isoStr).getTime() - Date.now();
    if (isNaN(diff)) return 'Próximamente';
    if (diff <= 0) return status === 'lleno' ? 'CUPOS LLENOS' : 'INICIANDO...';

    const totalMin = Math.floor(diff / 60000);
    const days = Math.floor(totalMin / 1440);
    const hours = Math.floor((totalMin % 1440) / 60);
    const mins = totalMin % 60;
    if (days > 0) return `Faltan ${days}d ${hours}h ${mins}m`;
    if (hours > 0) return `Faltan ${hours}h ${mins}m`;
    return `Inicia en ${Math.max(1, mins)}m`;
  }

  function getStatusBadgeHtml(status) {
    switch (status) {
      case 'en_curso':
        return `<span class="badge badge-live"><svg class="ui-icon" width="9" height="9" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="12" r="7"/></svg> EN CURSO</span>`;
      case 'lleno':
        return `<span class="badge badge-gold">CUPOS LLENOS</span>`;
      case 'finalizado':
        return `<span class="badge badge-dark-pill">FINALIZADO</span>`;
      default:
        return `<span class="badge badge-neon">INSCRIPCIONES ABIERTAS</span>`;
    }
  }

  function openModal(modalId) {
    const el = document.getElementById(modalId);
    if (!el) return;
    el.classList.remove('view-hidden');
    document.body.classList.add('modal-open');
  }

  function closeModal(modalId) {
    const el = document.getElementById(modalId);
    if (!el) return;
    el.classList.add('view-hidden');
    if (modalId === 'tournament-detail-modal' && state.unsubDetailParticipants) {
      state.unsubDetailParticipants();
      state.unsubDetailParticipants = null;
    }
    const anyOpen = Array.from(document.querySelectorAll('.modal-backdrop'))
      .some(m => !m.classList.contains('view-hidden'));
    if (!anyOpen) document.body.classList.remove('modal-open');
  }

  function openImageLightbox(src, title = 'Comprobante', caption = '') {
    if (!src) return;
    const img = document.getElementById('lightbox-img');
    const ttl = document.getElementById('lightbox-title');
    const cap = document.getElementById('lightbox-caption');
    if (img) img.src = src;
    if (ttl) ttl.textContent = title;
    if (cap) cap.textContent = caption;
    openModal('receipt-lightbox-modal');
  }

  // Bind global modal close buttons & backdrop click
  document.querySelectorAll('[data-close-modal]').forEach(btn => {
    btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close-modal')));
  });
  document.querySelectorAll('.modal-backdrop').forEach(backdrop => {
    backdrop.addEventListener('click', e => {
      if (e.target === backdrop) closeModal(backdrop.id);
    });
  });

  // ================= 5. TEMA OSCURO / CLARO & PWA / CACHÉ / FCM =================
  function applyTheme(theme) {
    const clean = theme === 'light' ? 'light' : 'dark';
    state.theme = clean;
    document.documentElement.setAttribute('data-theme', clean);
    localStorage.setItem(STORAGE_KEYS.THEME, clean);

    const metaTheme = document.getElementById('meta-theme-color');
    if (metaTheme) metaTheme.setAttribute('content', clean === 'dark' ? '#060908' : '#f4f7f5');

    const thumb = document.getElementById('theme-thumb');
    if (thumb) {
      thumb.innerHTML = clean === 'dark'
        ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`
        : `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>`;
    }
  }

  applyTheme(state.theme);
  const themeBtn = document.getElementById('theme-toggle');
  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      applyTheme(state.theme === 'dark' ? 'light' : 'dark');
    });
  }

  // Limpiar caché PWA
  async function hardRefreshPwa() {
    showToast('Limpiando caché de GOXCUP y actualizando...');
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map(r => r.unregister()));
      }
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map(k => caches.delete(k)));
      }
    } catch (e) { }
    setTimeout(() => window.location.reload(), 450);
  }

  const refreshBtn = document.getElementById('header-refresh-btn');
  if (refreshBtn) refreshBtn.addEventListener('click', hardRefreshPwa);

  // Instalación PWA
  let deferredInstallPrompt = null;
  function updateInstallBtnState() {
    const btn = document.getElementById('pwa-install-header-btn');
    if (!btn) return;
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    btn.classList.toggle('view-hidden', isStandalone);
  }
  updateInstallBtnState();

  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredInstallPrompt = e;
    updateInstallBtnState();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    updateInstallBtnState();
    closeModal('pwa-install-modal');
    showToast('¡App GOXCUP instalada correctamente!');
  });

  async function triggerPwaInstall() {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice && choice.outcome === 'accepted') {
        showToast('Instalando GOXCUP...');
      }
      deferredInstallPrompt = null;
      closeModal('pwa-install-modal');
    } else {
      openModal('pwa-install-modal');
    }
  }

  const installHeaderBtn = document.getElementById('pwa-install-header-btn');
  if (installHeaderBtn) installHeaderBtn.addEventListener('click', triggerPwaInstall);

  const installModalBtn = document.getElementById('pwa-trigger-install-btn');
  if (installModalBtn) {
    installModalBtn.addEventListener('click', async () => {
      if (deferredInstallPrompt) {
        await triggerPwaInstall();
      } else {
        showToast('Usa el menú de tu navegador (tres puntos o Compartir) -> "Instalar aplicación" o "Agregar a inicio".');
      }
    });
  }

  // Notificaciones Push FCM
  async function subscribeUserToFcm(silent = false) {
    if (!('Notification' in window)) {
      if (!silent) showToast('Tu navegador no soporta notificaciones Web Push.', true);
      return false;
    }
    if (!firebaseMessaging || !firestoreDb) {
      if (!silent) showToast('Notificaciones disponibles al abrir desde HTTPS / PWA.', true);
      return false;
    }

    try {
      let perm = Notification.permission;
      if (perm !== 'granted') {
        perm = await Notification.requestPermission();
      }
      if (perm !== 'granted') {
        if (!silent) showToast('Permiso de notificaciones bloqueado en tu navegador.', true);
        return false;
      }

      const swReg = await navigator.serviceWorker.ready;
      const token = await firebaseMessaging.getToken({
        vapidKey: FIREBASE_VAPID_KEY,
        serviceWorkerRegistration: swReg
      });

      if (token) {
        const authUid = String(state.playerAuthUser?.uid || '').trim();
        const ffUid = String(state.playerProfile?.uid || state.userDoc?.ffUid || '').trim();
        const playerNick = String(state.playerProfile?.nick || state.userDoc?.nick || '').trim();
        const nowIso = new Date().toISOString();
        const tokenPayload = {
          plataforma: navigator.platform || 'Web',
          app: 'GOXCUP',
          ultimoUso: nowIso
        };
        if (authUid) tokenPayload.authUid = authUid;
        if (ffUid) {
          tokenPayload.ffUid = ffUid;
          tokenPayload.uidJugador = ffUid;
        }
        if (playerNick) tokenPayload.nick = playerNick;
        if (!silent) tokenPayload.fechaRegistro = nowIso;

        await firestoreDb.collection('fcm_tokens').doc(token).set(tokenPayload, { merge: true });

        if (!silent) showToast('¡Notificaciones Push de GOXCUP activadas!');
        closeModal('notif-modal');
        return true;
      }
    } catch (err) {
      console.warn('[GOXCUP FCM] Error obteniendo token:', err);
      if (!silent) showToast('No se pudo registrar el token Push en este navegador.', true);
    }
    return false;
  }

  if ('Notification' in window && Notification.permission === 'granted' && window.location.protocol.startsWith('http')) {
    setTimeout(() => subscribeUserToFcm(true), 2200);
  }

  const notifHeaderBtn = document.getElementById('notification-header-btn');
  if (notifHeaderBtn) {
    notifHeaderBtn.addEventListener('click', () => {
      if ('Notification' in window && Notification.permission === 'granted') {
        subscribeUserToFcm(false);
      } else {
        openModal('notif-modal');
      }
    });
  }

  const notifActivateBtn = document.getElementById('notif-activate-btn');
  if (notifActivateBtn) {
    notifActivateBtn.addEventListener('click', () => subscribeUserToFcm(false));
  }

  async function sendRenderPushNotification(titulo, cuerpo) {
    const cleanTitle = String(titulo || '').trim();
    const cleanBody = String(cuerpo || '').trim();
    if (!cleanTitle || !cleanBody) throw new Error('Título y mensaje requeridos.');

    const resp = await fetch(RENDER_PUSH_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        titulo: cleanTitle,
        cuerpo: cleanBody.substring(0, 150)
      })
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok && !data.success) {
      throw new Error(data.error || `Error HTTP ${resp.status} en servidor Push`);
    }
    return data;
  }

  // Consulta opcional en segundo plano; jamás se espera desde el submit del registro.
  const UID_LOOKUP_ENDPOINT = 'https://hedam-backend.onrender.com/api/consultar-uid';
  const UID_LOOKUP_TTL_MS = 6 * 60 * 60 * 1000;
  const uidLookupCache = new Map();

  function applyUidNickSuggestion(nick, nickInput, hintEl) {
    if (!nick || !nickInput) return;
    const current = String(nickInput.value || '').trim();
    const previous = nickInput.dataset.uidSuggested || '';
    if (!current || (nickInput.dataset.uidAuto === '1' && current === previous)) {
      nickInput.value = nick;
      nickInput.dataset.uidSuggested = nick;
      nickInput.dataset.uidAuto = '1';
      nickInput.dispatchEvent(new Event('input', { bubbles: true }));
      if (hintEl) hintEl.textContent = `Nick sugerido por UID: ${nick}`;
    } else if (hintEl) {
      hintEl.textContent = `Nick detectado: ${nick}. Se conserva el nick que escribiste.`;
    }
  }

  async function suggestNickForUid(uidRaw, nickInput, hintEl) {
    const uid = String(uidRaw || '').trim();
    if (!/^[0-9]{5,15}$/.test(uid) || !nickInput) return;
    const cached = uidLookupCache.get(uid);
    if (cached && cached.expiresAt > Date.now()) {
      applyUidNickSuggestion(cached.nick, nickInput, hintEl);
      return;
    }

    let timeoutId = null;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    if (controller) timeoutId = setTimeout(() => controller.abort(), 4200);
    try {
      const response = await fetch(`${UID_LOOKUP_ENDPOINT}?uid=${encodeURIComponent(uid)}`, {
        method: 'GET',
        mode: 'cors',
        credentials: 'omit',
        signal: controller?.signal
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      const nick = String(
        data?.nick || data?.nickname || data?.player?.nick || data?.player?.nickname ||
        data?.data?.nick || data?.data?.nickname || data?.result?.nick || ''
      ).trim();
      if (!nick) throw new Error('El endpoint no devolvió un nick.');
      const entry = { nick, expiresAt: Date.now() + UID_LOOKUP_TTL_MS };
      uidLookupCache.set(uid, entry);
      try { sessionStorage.setItem(`goxcup_uid_nick_${uid}`, JSON.stringify(entry)); } catch (_) {}
      applyUidNickSuggestion(nick, nickInput, hintEl);
    } catch (error) {
      if (hintEl && !nickInput.value.trim()) hintEl.textContent = 'No se pudo consultar el UID; escribe tu nick manualmente.';
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
  }

  function bindUidNickLookup(uidInput, nickInput, hintEl) {
    if (!uidInput || !nickInput || uidInput.dataset.uidLookupBound === '1') return;
    uidInput.dataset.uidLookupBound = '1';
    uidInput.addEventListener('blur', () => {
      const uid = String(uidInput.value || '').trim();
      try {
        const raw = sessionStorage.getItem(`goxcup_uid_nick_${uid}`);
        const cached = raw ? JSON.parse(raw) : null;
        if (cached?.nick && cached.expiresAt > Date.now()) {
          uidLookupCache.set(uid, cached);
          applyUidNickSuggestion(cached.nick, nickInput, hintEl);
          return;
        }
      } catch (_) {}
      void suggestNickForUid(uid, nickInput, hintEl);
    });
    nickInput.addEventListener('input', () => {
      if (nickInput.dataset.uidAuto === '1' && nickInput.value !== nickInput.dataset.uidSuggested) {
        nickInput.dataset.uidAuto = '0';
      }
    });
  }

  bindUidNickLookup(
    document.getElementById('prof-uid'),
    document.getElementById('prof-nick'),
    document.getElementById('prof-nick-suggestion')
  );
  bindUidNickLookup(
    document.getElementById('gom-ff-uid'),
    document.getElementById('gom-ff-nick'),
    document.getElementById('gom-ff-nick-suggestion')
  );
  bindUidNickLookup(
    document.getElementById('mreg-cap-uid'),
    document.getElementById('mreg-cap-nick'),
    document.getElementById('mreg-cap-nick-suggestion')
  );

  const savedTeamMembersBox = document.getElementById('st-members-container');
  savedTeamMembersBox?.addEventListener('focusout', event => {
    const uidInput = event.target;
    if (!uidInput?.classList?.contains('st-p-uid')) return;
    const card = uidInput.closest('[data-st-slot]');
    void suggestNickForUid(
      uidInput.value,
      card?.querySelector('.st-p-nick'),
      card?.querySelector('.st-p-hint')
    );
  });
  savedTeamMembersBox?.addEventListener('input', event => {
    const nickInput = event.target;
    if (nickInput?.classList?.contains('st-p-nick') &&
        nickInput.dataset.uidAuto === '1' &&
        nickInput.value !== nickInput.dataset.uidSuggested) {
      nickInput.dataset.uidAuto = '0';
    }
  });

  const manualExtraBox = document.getElementById('mreg-extra-players-container');
  manualExtraBox?.addEventListener('focusout', event => {
    const uidInput = event.target;
    if (!uidInput?.classList?.contains('extra-p-uid')) return;
    const card = uidInput.closest('[data-extra-player]');
    void suggestNickForUid(
      uidInput.value,
      card?.querySelector('.extra-p-nick'),
      card?.querySelector('.extra-p-nick-suggestion')
    );
  });
  manualExtraBox?.addEventListener('input', event => {
    const nickInput = event.target;
    if (nickInput?.classList?.contains('extra-p-nick') &&
        nickInput.dataset.uidAuto === '1' &&
        nickInput.value !== nickInput.dataset.uidSuggested) {
      nickInput.dataset.uidAuto = '0';
    }
  });

  const extraRosterBox = document.getElementById('reg-extra-players-container');
  extraRosterBox?.addEventListener('focusout', event => {
    const uidInput = event.target;
    if (!uidInput?.classList?.contains('extra-p-uid')) return;
    const card = uidInput.closest('[data-extra-player]');
    void suggestNickForUid(
      uidInput.value,
      card?.querySelector('.extra-p-nick'),
      card?.querySelector('.extra-p-nick-suggestion')
    );
  });
  extraRosterBox?.addEventListener('input', event => {
    const nickInput = event.target;
    if (nickInput?.classList?.contains('extra-p-nick') &&
        nickInput.dataset.uidAuto === '1' &&
        nickInput.value !== nickInput.dataset.uidSuggested) {
      nickInput.dataset.uidAuto = '0';
    }
  });

  // ================= 6. ENRUTAMIENTO, NAVEGACIÓN Y ACCESOS SECRETOS ADMIN =================
  function switchPublicTab(tabName) {
    state.activePublicTab = tabName;
    if (window.location.hash === '#admin' || window.location.hash === '#/admin') {
      history.replaceState(null, '', window.location.pathname + window.location.search);
      syncRouteView();
    }

    document.querySelectorAll('.public-tab-pane').forEach(pane => {
      pane.classList.toggle('view-hidden', pane.id !== `public-tab-${tabName}`);
    });
    document.querySelectorAll('[data-public-tab]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-public-tab') === tabName);
    });

    if (tabName === 'my-tournaments') renderMyTournamentsTab();
    if (tabName === 'ranking') renderGlobalRanking();
  }

  document.querySelectorAll('[data-public-tab]').forEach(btn => {
    btn.addEventListener('click', () => switchPublicTab(btn.getAttribute('data-public-tab')));
  });

  function switchAdminTab(tabName) {
    state.activeAdminTab = tabName;
    document.querySelectorAll('.admin-tab-pane').forEach(pane => {
      pane.classList.toggle('view-hidden', pane.id !== `admin-pane-${tabName}`);
    });
    document.querySelectorAll('[data-admin-tab]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-admin-tab') === tabName);
    });
    if (tabName === 'scores') renderAdminScoresPane();
  }

  document.querySelectorAll('[data-admin-tab]').forEach(btn => {
    btn.addEventListener('click', () => switchAdminTab(btn.getAttribute('data-admin-tab')));
  });

  document.querySelectorAll('[data-goto-admin-tab]').forEach(btn => {
    btn.addEventListener('click', () => switchAdminTab(btn.getAttribute('data-goto-admin-tab')));
  });

  const akpiPendingCard = document.getElementById('akpi-pending-card');
  if (akpiPendingCard) {
    akpiPendingCard.addEventListener('click', () => {
      const sel = document.getElementById('areg-status-filter');
      if (sel) sel.value = 'pendiente_revision';
      renderAdminRegistrations();
      switchAdminTab('registrations');
    });
  }

  function isAdminHash() {
    const h = (window.location.hash || '').toLowerCase();
    return h === '#admin' || h === '#/admin';
  }

  function syncRouteView() {
    const clientView = document.getElementById('client-view');
    const loginView = document.getElementById('admin-login-view');
    const dashView = document.getElementById('admin-dashboard-view');
    const mobNav = document.querySelector('.mobile-bottom-nav');
    const playerNote = document.getElementById('admin-player-session-note');

    if (isAdminHash()) {
      clientView?.classList.add('view-hidden');
      mobNav?.classList.add('view-hidden');
      if (state.adminUser) {
        playerNote?.classList.add('view-hidden');
        loginView?.classList.add('view-hidden');
        dashView?.classList.remove('view-hidden');
        renderAdminAll();
      } else {
        dashView?.classList.add('view-hidden');
        loginView?.classList.remove('view-hidden');
        if (playerNote) {
          if (state.playerAuthUser) {
            playerNote.innerHTML = `${iconSvg('lock', 14)} Sesión actual de jugador Google (<strong>${escHtml(state.playerAuthUser.email || state.playerAuthUser.displayName || 'Jugador')}</strong>). Esta sesión NO otorga acceso a <code>#admin</code>; autentícate con una cuenta oficial de administrador.`;
            playerNote.classList.remove('view-hidden');
          } else {
            playerNote.classList.add('view-hidden');
          }
        }
      }
    } else {
      loginView?.classList.add('view-hidden');
      dashView?.classList.add('view-hidden');
      clientView?.classList.remove('view-hidden');
      mobNav?.classList.remove('view-hidden');
    }
  }

  window.addEventListener('hashchange', syncRouteView);

  // Acceso secreto #1: 5 clics rápidos en el logo
  const logoEl = document.getElementById('logo-clickable');
  if (logoEl) {
    logoEl.addEventListener('click', () => {
      state.logoClicks += 1;
      clearTimeout(state.logoTimer);
      state.logoTimer = setTimeout(() => { state.logoClicks = 0; }, 2200);
      if (state.logoClicks >= 5) {
        state.logoClicks = 0;
        window.location.hash = '#admin';
      }
    });
  }

  // Acceso secreto #2: Ctrl + Shift + A
  document.addEventListener('keydown', e => {
    if (e.ctrlKey && e.shiftKey && (e.key === 'A' || e.key === 'a')) {
      e.preventDefault();
      window.location.hash = '#admin';
    }
  });

  document.getElementById('admin-back-public-btn')?.addEventListener('click', () => {
    window.location.hash = '';
    syncRouteView();
  });

  document.getElementById('admin-go-public-btn')?.addEventListener('click', () => {
    window.location.hash = '';
    syncRouteView();
  });

  // ================= 7. FIREBASE AUTHENTICATION: JUGADORES GOOGLE vs ADMIN SEPARADOS =================
  const PENDING_AUTH_STORAGE_KEY = 'goxcup_pending_auth_action';

  function setPendingPostLoginAction(actionObj) {
    state.pendingPostLoginAction = actionObj || null;
    try {
      if (actionObj) sessionStorage.setItem(PENDING_AUTH_STORAGE_KEY, JSON.stringify(actionObj));
      else sessionStorage.removeItem(PENDING_AUTH_STORAGE_KEY);
    } catch (_) { }
  }

  function consumePendingPostLoginAction() {
    let act = state.pendingPostLoginAction;
    if (!act) {
      try {
        const raw = sessionStorage.getItem(PENDING_AUTH_STORAGE_KEY);
        if (raw) act = JSON.parse(raw);
      } catch (_) { }
    }
    setPendingPostLoginAction(null);
    return act;
  }

  function syncFcmTokenIfGranted() {
    if ('Notification' in window && Notification.permission === 'granted' && window.location.protocol.startsWith('http')) {
      setTimeout(() => { void subscribeUserToFcm(true); }, 350);
    }
  }

  function renderHeaderAuthUi() {
    const loginBtn = document.getElementById('google-login-header-btn');
    const playerPill = document.getElementById('header-player-pill');
    const avatarImg = document.getElementById('header-player-avatar');
    const nickSpan = document.getElementById('header-player-nick');
    if (!loginBtn || !playerPill) return;

    if (!state.playerAuthUser) {
      loginBtn.classList.remove('view-hidden');
      playerPill.classList.add('view-hidden');
      return;
    }

    loginBtn.classList.add('view-hidden');
    playerPill.classList.remove('view-hidden');

    const avatarUrl = state.userDoc?.photoURL || state.playerAuthUser.photoURL || 'assets/goxcup-icon-512.png';
    if (avatarImg) {
      avatarImg.src = avatarUrl;
      avatarImg.onerror = () => { avatarImg.src = 'assets/goxcup-icon-512.png'; };
    }
    const displayNick = state.playerProfile?.nick || state.userDoc?.nick ||
      (state.playerAuthUser.displayName ? state.playerAuthUser.displayName.split(' ')[0] : 'Vincular UID');
    if (nickSpan) nickSpan.textContent = displayNick;
  }

  function stopPlayerRealtimeListeners() {
    if (state.unsubUserDoc) { state.unsubUserDoc(); state.unsubUserDoc = null; }
    if (state.unsubMyRegs) { state.unsubMyRegs(); state.unsubMyRegs = null; }
    if (state.unsubMyPlayerDoc) { state.unsubMyPlayerDoc(); state.unsubMyPlayerDoc = null; }
  }

  function openGoogleOnboardingModal(step = 'login') {
    const badge = document.getElementById('gom-badge');
    const title = document.getElementById('gom-title');
    const loginStep = document.getElementById('gom-login-step');
    const profForm = document.getElementById('gom-profile-form');
    const errBox = document.getElementById('gom-error-box');
    const userChip = document.getElementById('gom-user-chip');
    errBox?.classList.add('view-hidden');

    if (step === 'profile' && state.playerAuthUser) {
      if (badge) badge.textContent = 'PASO ÚNICO • VINCULAR FREE FIRE';
      if (title) title.textContent = 'Completa tu Perfil Competitivo';
      loginStep?.classList.add('view-hidden');
      profForm?.classList.remove('view-hidden');

      const u = state.playerAuthUser;
      const photo = u.photoURL || 'assets/goxcup-icon-512.png';
      if (userChip) {
        userChip.innerHTML = `
          <div class="google-account-user">
            <img src="${escHtml(photo)}" alt="Google" class="google-account-avatar" referrerpolicy="no-referrer" onerror="this.src='assets/goxcup-icon-512.png'" />
            <div class="google-account-meta">
              <strong>${escHtml(u.displayName || 'Jugador GOXCUP')}</strong>
              <span>${escHtml(u.email || '')}</span>
            </div>
          </div>
          <span class="badge badge-neon">Google</span>
        `;
      }

      const legacy = loadLocalProfile();
      const uidIn = document.getElementById('gom-ff-uid');
      const nickIn = document.getElementById('gom-ff-nick');
      const waIn = document.getElementById('gom-whatsapp');
      const regIn = document.getElementById('gom-region');
      const countryIn = document.getElementById('gom-country');
      if (uidIn && !uidIn.value) uidIn.value = state.userDoc?.ffUid || legacy?.uid || '';
      if (nickIn && !nickIn.value) nickIn.value = state.userDoc?.nick || legacy?.nick || '';
      if (waIn && !waIn.value) waIn.value = state.userDoc?.whatsapp || legacy?.whatsapp || '';
      if (regIn && (state.userDoc?.region || legacy?.region)) regIn.value = state.userDoc?.region || legacy?.region || 'Sudamérica';
      if (countryIn && !countryIn.value) countryIn.value = state.userDoc?.country || legacy?.country || 'Perú';
    } else {
      if (badge) badge.textContent = 'ACCESO COMPETITIVO GOXCUP';
      if (title) title.textContent = 'Inicia Sesión con Google';
      profForm?.classList.add('view-hidden');
      loginStep?.classList.remove('view-hidden');
    }

    openModal('google-onboarding-modal');
  }

  async function signInPlayerWithGoogle(pendingAction = null) {
    if (!firebaseAuth) {
      showToast('Firebase Authentication no está disponible.', true);
      return;
    }
    if (pendingAction) setPendingPostLoginAction(pendingAction);

    const provider = new firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    try {
      await firebaseAuth.signInWithPopup(provider);
      showToast('Sesión iniciada con Google.');
    } catch (err) {
      const code = String(err?.code || '');
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
        await firebaseAuth.signInWithRedirect(provider);
        return;
      }
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      console.warn('[GOXCUP Google Auth] Error:', err);
      showToast(`No se pudo iniciar sesión con Google: ${err.message || code}`, true);
    }
  }

  async function signOutPlayerGoogle() {
    if (!firebaseAuth) return;
    stopPlayerRealtimeListeners();
    state.playerAuthUser = null;
    state.userDoc = null;
    state.playerProfile = null;
    state.myRegistrations = [];
    state.playerCloudStats = null;
    localStorage.removeItem(STORAGE_KEYS.PLAYER_PROFILE);
    await firebaseAuth.signOut();
    renderHeaderAuthUi();
    renderMyTournamentsTab();
    updateVaultLiveDot();
    showToast('Sesión de jugador cerrada.');
  }

  document.getElementById('google-login-header-btn')?.addEventListener('click', () => {
    void signInPlayerWithGoogle(null);
  });

  document.getElementById('header-player-pill')?.addEventListener('click', () => {
    if (!state.playerAuthUser) {
      void signInPlayerWithGoogle({ type: 'my-tournaments' });
      return;
    }
    if (!state.playerProfile?.uid) {
      openGoogleOnboardingModal('profile');
      return;
    }
    switchPublicTab('my-tournaments');
  });

  document.getElementById('my-tournaments-google-btn')?.addEventListener('click', () => {
    void signInPlayerWithGoogle({ type: 'my-tournaments' });
  });

  document.getElementById('gom-google-trigger-btn')?.addEventListener('click', () => {
    void signInPlayerWithGoogle(state.pendingPostLoginAction);
  });

  function subscribeGoogleUserDoc(user) {
    if (!firestoreDb || !user) return;
    if (state.unsubUserDoc) { state.unsubUserDoc(); state.unsubUserDoc = null; }

    const userRef = firestoreDb.collection('users').doc(user.uid);
    let initialCheckDone = false;

    state.unsubUserDoc = userRef.onSnapshot(snap => {
      const prevFfUid = state.playerProfile?.uid || '';
      if (snap.exists) {
        const d = snap.data() || {};
        state.userDoc = d;
        const cleanFfUid = String(d.ffUid || '').trim();
        if (cleanFfUid) {
          state.playerProfile = {
            uid: cleanFfUid,
            nick: String(d.nick || user.displayName || '').trim(),
            whatsapp: String(d.whatsapp || '').trim(),
            region: String(d.region || 'Sudamérica').trim(),
            country: String(d.country || 'Perú').trim()
          };
          localStorage.setItem(STORAGE_KEYS.PLAYER_PROFILE, JSON.stringify(state.playerProfile));
          if (prevFfUid !== cleanFfUid || !state.unsubMyRegs) {
            subscribePlayerRealtime(cleanFfUid);
          }
        } else {
          state.playerProfile = null;
        }
      } else {
        state.userDoc = {
          email: user.email || '',
          displayName: user.displayName || '',
          photoURL: user.photoURL || '',
          ffUid: '',
          savedRoster: null
        };
        state.playerProfile = null;
      }

      renderHeaderAuthUi();
      renderMyTournamentsTab();
      syncFcmTokenIfGranted();

      if (!state.playerProfile?.uid) {
        if (!initialCheckDone && !isAdminHash()) {
          openGoogleOnboardingModal('profile');
        }
      } else {
        closeModal('google-onboarding-modal');
        const pending = consumePendingPostLoginAction();
        if (pending?.type === 'register' && pending.tournamentId) {
          setTimeout(() => openRegistrationModal(pending.tournamentId), 120);
        } else if (pending?.type === 'my-tournaments') {
          switchPublicTab('my-tournaments');
        }
      }
      initialCheckDone = true;
    }, err => {
      console.warn('[Firestore] users/{authUid}:', err.message);
    });
  }

  async function evaluateIsAuthorizedAdmin(user) {
    if (!user) return false;
    try {
      const tokenRes = await user.getIdTokenResult();
      const provider = tokenRes?.signInProvider || '';
      const hasAdminClaim = tokenRes?.claims?.admin === true;

      // Una sesión iniciada con Google OAuth NUNCA concede acceso a #admin (salvo custom claim admin explícito)
      if (provider === 'google.com' && !hasAdminClaim) {
        return false;
      }

      if (provider === 'password' || hasAdminClaim) {
        const allowedList = Array.isArray(state.config?.adminEmails)
          ? state.config.adminEmails.map(e => String(e || '').trim().toLowerCase()).filter(Boolean)
          : [];
        if (allowedList.length > 0 && !allowedList.includes(String(user.email || '').trim().toLowerCase())) {
          return false;
        }
        return true;
      }
    } catch (e) {
      console.warn('[GOXCUP Auth] No se pudo verificar claims:', e.message);
    }
    return false;
  }

  if (firebaseAuth) {
    firebaseAuth.onAuthStateChanged(async user => {
      if (!user) {
        stopAdminListeners();
        stopPlayerRealtimeListeners();
        state.adminUser = null;
        state.playerAuthUser = null;
        state.userDoc = null;
        state.playerProfile = null;
        state.myRegistrations = [];
        state.playerCloudStats = null;
        state.adminSecrets = { provider: 'gemini', apiKey: '', endpointUrl: '' };
        const emailPill = document.getElementById('admin-user-email');
        if (emailPill) emailPill.textContent = '';
        renderHeaderAuthUi();
        renderMyTournamentsTab();
        syncRouteView();
        return;
      }

      const isAdmin = await evaluateIsAuthorizedAdmin(user);
      if (isAdmin) {
        // Sesión oficial de Administrador (#admin) por credenciales autorizadas
        stopPlayerRealtimeListeners();
        state.playerAuthUser = null;
        state.userDoc = null;
        state.adminUser = user;
        const emailPill = document.getElementById('admin-user-email');
        if (emailPill) emailPill.textContent = user.email || '';
        startAdminListeners();
        await loadAdminSecrets();
      } else {
        // Sesión de Jugador con Google: cero privilegios sobre #admin
        stopAdminListeners();
        state.adminUser = null;
        state.adminSecrets = { provider: 'gemini', apiKey: '', endpointUrl: '' };
        const emailPill = document.getElementById('admin-user-email');
        if (emailPill) emailPill.textContent = '';

        state.playerAuthUser = user;
        subscribeGoogleUserDoc(user);
      }

      renderHeaderAuthUi();
      syncRouteView();
    });
  }

  const adminLoginForm = document.getElementById('admin-login-form');
  if (adminLoginForm) {
    adminLoginForm.addEventListener('submit', async e => {
      e.preventDefault();
      const errBox = document.getElementById('admin-login-error');
      const submitBtn = document.getElementById('admin-login-submit');
      const email = document.getElementById('admin-email')?.value.trim() || '';
      const pass = document.getElementById('admin-password')?.value || '';

      errBox?.classList.add('view-hidden');
      if (!firebaseAuth) {
        if (errBox) {
          errBox.textContent = 'Firebase Authentication no está disponible.';
          errBox.classList.remove('view-hidden');
        }
        return;
      }

      try {
        if (submitBtn) submitBtn.disabled = true;
        await firebaseAuth.signInWithEmailAndPassword(email, pass);
        showToast('Sesión de Administrador iniciada en GOXCUP.');
      } catch (err) {
        let msg = 'Credenciales inválidas o usuario sin acceso en Firebase Auth.';
        if (err.code === 'auth/too-many-requests') msg = 'Demasiados intentos fallidos. Espera unos minutos.';
        if (err.code === 'auth/user-not-found' || err.code === 'auth/invalid-credential' || err.code === 'auth/wrong-password') {
          msg = 'Correo o contraseña incorrectos en Firebase Authentication.';
        }
        if (errBox) {
          errBox.textContent = msg;
          errBox.classList.remove('view-hidden');
        }
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  document.getElementById('admin-reset-pass-btn')?.addEventListener('click', async () => {
    const email = document.getElementById('admin-email')?.value.trim() || '';
    if (!email) {
      showToast('Escribe primero tu correo de administrador arriba.', true);
      return;
    }
    try {
      await firebaseAuth.sendPasswordResetEmail(email);
      showToast(`Correo de recuperación enviado a ${email}`);
    } catch (e) {
      showToast('No se pudo enviar el correo de recuperación.', true);
    }
  });

  document.getElementById('admin-logout-btn')?.addEventListener('click', async () => {
    if (firebaseAuth) await firebaseAuth.signOut();
    window.location.hash = '';
    showToast('Sesión cerrada.');
  });

  async function loadAdminSecrets() {
    if (!firestoreDb || !state.adminUser) return;
    try {
      const snap = await firestoreDb.collection('settings').doc('admin_secrets').get();
      if (snap.exists) {
        const d = snap.data() || {};
        state.adminSecrets = {
          provider: d.provider || 'gemini',
          apiKey: d.apiKey || '',
          endpointUrl: d.endpointUrl || ''
        };
      }
      populateAdminSecretsForm();
      updateAiModeIndicator();
    } catch (e) {
      console.warn('[GOXCUP Admin] No se pudo leer settings/admin_secrets:', e.message);
    }
  }

  function populateAdminSecretsForm() {
    const prov = document.getElementById('sec-provider');
    const key = document.getElementById('sec-api-key');
    const url = document.getElementById('sec-endpoint-url');
    if (prov) prov.value = state.adminSecrets.provider || 'gemini';
    if (key) key.value = state.adminSecrets.apiKey || '';
    if (url) url.value = state.adminSecrets.endpointUrl || '';
  }

  function updateAiModeIndicator() {
    const ind = document.getElementById('ai-vision-mode-indicator');
    if (!ind) return;
    const hasGemini = state.adminSecrets.provider === 'gemini' && Boolean(state.adminSecrets.apiKey);
    const hasCustom = state.adminSecrets.provider === 'custom' && Boolean(state.adminSecrets.endpointUrl);
    if (hasGemini) {
      ind.textContent = 'IA Activa: Gemini 2.5 Flash';
      ind.className = 'badge badge-neon';
    } else if (hasCustom) {
      ind.textContent = 'IA Activa: Endpoint Propio';
      ind.className = 'badge badge-neon';
    } else {
      ind.textContent = 'Fallback Local: Tesseract.js';
      ind.className = 'badge';
    }
  }

  // ================= 8. LISTENERS EN TIEMPO REAL DE FIRESTORE =================
  function initPublicListeners() {
    if (!firestoreDb) return;

    // 1) Configuración Global: settings/goxcup_config
    firestoreDb.collection('settings').doc('goxcup_config').onSnapshot(snap => {
      if (snap.exists) {
        const d = snap.data() || {};
        state.config = {
          whatsappGroupUrl: String(d.whatsappGroupUrl || '').trim(),
          whatsappGroupLabel: String(d.whatsappGroupLabel || 'ÚNETE AL GRUPO OFICIAL DE WHATSAPP').trim(),
          promoBanner: {
            active: Boolean(d.promoBanner?.active),
            imageUrl: String(d.promoBanner?.imageUrl || '').trim(),
            linkUrl: String(d.promoBanner?.linkUrl || '').trim(),
            btnText: String(d.promoBanner?.btnText || '').trim()
          },
          paymentMethods: Array.isArray(d.paymentMethods) ? d.paymentMethods : [],
          defaultCurrency: d.defaultCurrency || 'S/'
        };
      }
      renderPublicConfigElements();
      populateAdminGlobalSettingsForm();
    }, err => console.warn('[Firestore] settings/goxcup_config:', err.message));

    // 2) Torneos en Tiempo Real: tournaments
    firestoreDb.collection('tournaments').onSnapshot(snap => {
      const list = [];
      snap.forEach(doc => list.push({ id: doc.id, ...doc.data() }));
      list.sort((a, b) => {
        if (Boolean(a.isPinned) !== Boolean(b.isPinned)) return a.isPinned ? -1 : 1;
        const orderStatus = { en_curso: 0, abierto: 1, lleno: 2, finalizado: 3 };
        const sa = orderStatus[a.status] ?? 1;
        const sb = orderStatus[b.status] ?? 1;
        if (sa !== sb) return sa - sb;
        return new Date(b.startAt || b.createdAt || 0).getTime() - new Date(a.startAt || a.createdAt || 0).getTime();
      });

      state.tournaments = list;
      renderTournamentsGrid();
      renderMyTournamentsTab();
      renderGlobalRanking();

      if (state.detailTournamentId) {
        renderTournamentDetailModalContent();
      }
      if (state.adminUser) {
        renderAdminOverview();
        renderAdminTournamentsList();
        populateAdminTournamentDropdowns();
        if (state.activeAdminTab === 'scores') renderAdminScoresPane();
      }
    }, err => console.warn('[Firestore] tournaments:', err.message));

    // 3) Jugadores para Ranking General: players
    firestoreDb.collection('players').onSnapshot(snap => {
      const players = [];
      snap.forEach(doc => players.push({ id: doc.id, ...doc.data() }));
      state.playersRanking = players;
      renderGlobalRanking();
      if (state.adminUser) renderAdminOverview();
    }, err => console.warn('[Firestore] players:', err.message));
  }

  function subscribePlayerRealtime(uid) {
    const cleanUid = String(uid || '').trim();
    if (!firestoreDb || !cleanUid) return;

    if (state.unsubMyRegs) state.unsubMyRegs();
    if (state.unsubMyPlayerDoc) state.unsubMyPlayerDoc();

    state.unsubMyPlayerDoc = firestoreDb.collection('players').doc(cleanUid).onSnapshot(snap => {
      state.playerCloudStats = snap.exists ? (snap.data()?.stats || null) : null;
      renderMyTournamentsTab();
    }, () => { });

    state.unsubMyRegs = firestoreDb.collection('registrations')
      .where('playerUids', 'array-contains', cleanUid)
      .onSnapshot(snap => {
        const regs = [];
        snap.forEach(doc => regs.push({ id: doc.id, ...doc.data() }));
        regs.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
        state.myRegistrations = regs;
        updateVaultLiveDot();
        renderMyTournamentsTab();
      }, err => console.warn('[Firestore] myRegistrations:', err.message));
  }

  function startAdminListeners() {
    if (!firestoreDb || state.unsubAdminRegs) return;
    state.unsubAdminRegs = firestoreDb.collection('registrations').onSnapshot(snap => {
      const list = [];
      snap.forEach(doc => list.push({ id: doc.id, ...doc.data() }));
      list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
      state.adminRegistrations = list;
      renderAdminOverview();
      renderAdminRegistrations();
      if (state.activeAdminTab === 'scores') renderAdminScoresPane();
    }, err => console.warn('[Firestore Admin] registrations:', err.message));
  }

  function stopAdminListeners() {
    if (state.unsubAdminRegs) {
      state.unsubAdminRegs();
      state.unsubAdminRegs = null;
    }
    state.adminRegistrations = [];
  }

  // Contador regresivo en tiempo real cada 30 segundos sin re-renderizar tarjetas completas
  setInterval(() => {
    document.querySelectorAll('[data-countdown-iso]').forEach(el => {
      const iso = el.getAttribute('data-countdown-iso');
      const st = el.getAttribute('data-countdown-status');
      el.textContent = getCountdownString(iso, st);
    });
  }, 20000);

  // ================= 9. VISTAS PÚBLICAS: CONFIG, TORNEOS Y DETALLE =================
  function renderPublicConfigElements() {
    // WhatsApp Oficial
    const waWrap = document.getElementById('whatsapp-cta-wrapper');
    const waBtn = document.getElementById('whatsapp-official-btn');
    const waLbl = document.getElementById('whatsapp-official-label');
    if (waWrap && waBtn && waLbl) {
      if (state.config.whatsappGroupUrl) {
        waBtn.href = state.config.whatsappGroupUrl;
        waLbl.textContent = state.config.whatsappGroupLabel || 'ÚNETE AL GRUPO OFICIAL DE WHATSAPP';
        waWrap.classList.remove('view-hidden');
      } else {
        waWrap.classList.add('view-hidden');
      }
    }

    // Promo Banner
    const promoEl = document.getElementById('promo-banner-container');
    if (promoEl) {
      const pb = state.config.promoBanner;
      if (pb && pb.active && pb.imageUrl) {
        const inner = `
          <img src="${escHtml(pb.imageUrl)}" alt="GOXCUP Promo" class="promo-banner-img" />
          ${pb.btnText ? `<span class="promo-banner-cta">${escHtml(pb.btnText)} →</span>` : ''}
        `;
        promoEl.innerHTML = pb.linkUrl
          ? `<a href="${escHtml(pb.linkUrl)}" target="_blank" rel="noopener noreferrer" class="promo-banner-link">${inner}</a>`
          : `<div class="promo-banner-link">${inner}</div>`;
        promoEl.classList.remove('view-hidden');
      } else {
        promoEl.classList.add('view-hidden');
        promoEl.innerHTML = '';
      }
    }
  }

  // Filtros rápidos de Torneos
  document.querySelectorAll('[data-filter-status]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.filters.status = btn.getAttribute('data-filter-status');
      document.querySelectorAll('[data-filter-status]').forEach(b => b.classList.toggle('active', b === btn));
      renderTournamentsGrid();
    });
  });

  ['filter-region', 'filter-mode', 'filter-cost'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', e => {
      if (id === 'filter-region') state.filters.region = e.target.value;
      if (id === 'filter-mode') state.filters.mode = e.target.value;
      if (id === 'filter-cost') state.filters.cost = e.target.value;
      renderTournamentsGrid();
    });
  });

  document.getElementById('filter-platform')?.addEventListener('change', e => {
    state.filters.platform = e.target.value;
    renderTournamentsGrid();
  });

  document.getElementById('filter-search-input')?.addEventListener('input', e => {
    state.filters.search = e.target.value.trim().toLowerCase();
    renderTournamentsGrid();
  });

  function renderTournamentsGrid() {
    const grid = document.getElementById('tournaments-grid');
    if (!grid) return;

    const filtered = state.tournaments.filter(t => {
      if (state.filters.status === 'abiertos' && t.status !== 'abierto' && t.status !== 'lleno') return false;
      if (state.filters.status === 'en_curso' && t.status !== 'en_curso') return false;
      if (state.filters.status === 'finalizados' && t.status !== 'finalizado') return false;

      if (state.filters.region !== 'todas' && t.region !== state.filters.region) return false;
      if (state.filters.mode !== 'todos' && t.mode !== state.filters.mode) return false;
      if (state.filters.platform !== 'todos' && (t.platform || 'Móvil') !== state.filters.platform) return false;

      const fee = Number(t.entryFee || 0);
      if (state.filters.cost === 'gratis' && fee > 0) return false;
      if (state.filters.cost === 'pago' && fee <= 0) return false;

      if (state.filters.search) {
        const hay = `${t.title || ''} ${t.region || ''} ${t.mode || ''} ${t.prizePoolText || ''}`.toLowerCase();
        if (!hay.includes(state.filters.search)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      grid.innerHTML = `
        <div class="empty-state">
          <h4>No hay torneos que coincidan con este filtro</h4>
          <p>Prueba cambiando los filtros de modalidad/región o activa las notificaciones Push para recibir alertas de nuevos torneos.</p>
        </div>
      `;
      return;
    }

    grid.innerHTML = filtered.map(t => {
      const confirmed = Math.max(0, Number(t.confirmedCount || 0));
      const maxSlots = Math.max(1, Number(t.maxSlots || 12));
      const pending = Math.max(0, Number(t.pendingCount || 0));
      const pct = Math.min(100, Math.round((confirmed / maxSlots) * 100));
      const fee = Number(t.entryFee || 0);
      const isFree = fee <= 0;
      const canRegister = t.status === 'abierto' && confirmed < maxSlots;

      const bannerHtml = t.bannerUrl
        ? `<img src="${escHtml(t.bannerUrl)}" alt="${escHtml(t.title)}" class="t-banner-img" loading="lazy" />`
        : `<div class="t-banner-fallback">
             <img src="goxcup_logoo.jpeg" alt="GOXCUP" onerror="if(!this.dataset.alt){this.dataset.alt='1';this.src='assets/goxcup_logoo.jpeg';}" />
             <div>
               <strong class="font-display" style="font-size:1.05rem;color:#4ade80;">GOXCUP ARENA</strong>
               <div style="font-size:0.75rem;color:#9bb0a5;">${escHtml(t.mode || 'Escuadra')} • ${escHtml(t.region || 'Sudamérica')}</div>
             </div>
           </div>`;

      let regBtnLabel = 'Inscribirse';
      if (t.status === 'lleno' || confirmed >= maxSlots) regBtnLabel = 'Cupos Llenos';
      if (t.status === 'en_curso') regBtnLabel = 'En Curso';
      if (t.status === 'finalizado') regBtnLabel = 'Ver Resultados';

      return `
        <article class="t-card ${t.isPinned ? 'is-pinned' : ''}">
          <div class="t-banner">
            ${bannerHtml}
            <div class="t-badges-top">
              <div class="t-badges-cluster">
                ${t.isPinned ? `<span class="badge badge-gold">${iconSvg('star',13)} DESTACADO</span>` : ''}
                <span class="badge badge-dark-pill">${escHtml(t.mode || 'Escuadra')}</span>
                <span class="badge badge-dark-pill">${escHtml(t.region || 'Sudamérica')}</span>
                <span class="badge badge-dark-pill">${escHtml(t.platform || 'Móvil')}</span>
              </div>
              ${getStatusBadgeHtml(t.status)}
            </div>
            <span class="t-fee-tag ${isFree ? 'is-free' : ''}">${escHtml(formatMoney(fee, t.currency))}</span>
          </div>

          <div class="t-body">
            <h3 class="t-title">${escHtml(t.title)}</h3>

            <div class="t-prize-highlight">
              <span class="t-prize-label">${iconSvg('trophy',14)} PREMIO TOTAL</span>
              <span class="t-prize-val">${escHtml(t.prizePoolText || 'Premio Oficial')}</span>
            </div>

            <div class="t-meta-row">
              <span>${iconSvg('calendar',14)} ${escHtml(formatDateTime(t.startAt))}</span>
              <span>${iconSvg('chart',14)} ${Number(t.matchesCount || 3)} partidas</span>
              <span class="t-countdown" data-countdown-iso="${escHtml(t.startAt || '')}" data-countdown-status="${escHtml(t.status || 'abierto')}">
                ${escHtml(getCountdownString(t.startAt, t.status))}
              </span>
            </div>

            <div class="slots-box">
              <div class="slots-head">
                <span>Cupos Confirmados</span>
                <span class="font-mono">${confirmed} / ${maxSlots} cupos${pending > 0 ? ` (+${pending} rev.)` : ''}</span>
              </div>
              <div class="slots-track">
                <div class="slots-fill" style="width: ${pct}%;"></div>
              </div>
            </div>

            <div class="t-actions">
              <button type="button" class="btn-outline" data-open-detail="${escHtml(t.id)}" data-detail-tab="${t.status === 'en_curso' || t.status === 'finalizado' ? 'leaderboard' : 'summary'}">
                Ver Detalles / Tabla
              </button>
              ${t.status === 'finalizado' || t.status === 'en_curso'
                ? `<button type="button" class="btn-primary" data-open-detail="${escHtml(t.id)}" data-detail-tab="leaderboard">${regBtnLabel}</button>`
                : `<button type="button" class="btn-primary" data-open-register="${escHtml(t.id)}" ${canRegister ? '' : 'disabled'}>${regBtnLabel}</button>`
              }
            </div>
          </div>
        </article>
      `;
    }).join('');

    grid.querySelectorAll('[data-open-detail]').forEach(btn => {
      btn.addEventListener('click', () => {
        openTournamentDetailModal(btn.getAttribute('data-open-detail'), btn.getAttribute('data-detail-tab') || 'summary');
      });
    });

    grid.querySelectorAll('[data-open-register]').forEach(btn => {
      btn.addEventListener('click', () => {
        openRegistrationModal(btn.getAttribute('data-open-register'));
      });
    });
  }

  // ================= 10. MODAL DETALLE DEL TORNEO (SUB-PESTAÑAS + TABLA EN VIVO) =================
  function openTournamentDetailModal(tournamentId, initialSubtab = 'summary') {
    const t = state.tournaments.find(x => x.id === tournamentId);
    if (!t) return;
    state.detailTournamentId = tournamentId;
    state.detailActiveSubtab = initialSubtab;
    state.detailParticipants = [];

    if (state.unsubDetailParticipants) state.unsubDetailParticipants();
    if (firestoreDb) {
      state.unsubDetailParticipants = firestoreDb.collection('registrations')
        .where('tournamentId', '==', tournamentId)
        .onSnapshot(snap => {
          const list = [];
          snap.forEach(doc => list.push({ id: doc.id, ...doc.data() }));
          list.sort((a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime());
          state.detailParticipants = list.filter(r => r.status === 'confirmado');
          if (!document.getElementById('tournament-detail-modal')?.classList.contains('view-hidden')) {
            renderTournamentDetailModalContent();
          }
        }, () => { });
    }

    document.querySelectorAll('[data-tdm-tab]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-tdm-tab') === state.detailActiveSubtab);
    });

    renderTournamentDetailModalContent();
    openModal('tournament-detail-modal');
  }

  document.querySelectorAll('[data-tdm-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.detailActiveSubtab = btn.getAttribute('data-tdm-tab');
      document.querySelectorAll('[data-tdm-tab]').forEach(b => b.classList.toggle('active', b === btn));
      renderTournamentDetailModalContent();
    });
  });

  function renderTournamentDetailModalContent() {
    const t = state.tournaments.find(x => x.id === state.detailTournamentId);
    if (!t) return;

    const headMeta = document.getElementById('tdm-header-meta');
    const body = document.getElementById('tdm-body');
    const footer = document.getElementById('tdm-footer');
    if (!headMeta || !body || !footer) return;

    const confirmed = Math.max(0, Number(t.confirmedCount || 0));
    const maxSlots = Math.max(1, Number(t.maxSlots || 12));
    const canRegister = t.status === 'abierto' && confirmed < maxSlots;

    headMeta.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:5px;">
        ${getStatusBadgeHtml(t.status)}
        <span class="badge">${escHtml(t.mode)}</span>
        <span class="badge">${escHtml(t.region)}</span>
        <span class="badge badge-gold">${iconSvg('trophy',14)} ${escHtml(t.prizePoolText)}</span>
        <span class="badge">${escHtml(t.platform || 'Móvil')}</span>
        <span class="badge">${Number(t.matchesCount || 3)} partidas</span>
      </div>
      <h3 class="modal-title">${escHtml(t.title)}</h3>
    `;

    footer.innerHTML = `
      <button type="button" class="btn-outline" data-close-modal="tournament-detail-modal">Cerrar</button>
      ${canRegister ? `<button type="button" class="btn-primary" id="tdm-register-cta">Inscribirse Ahora (${escHtml(formatMoney(t.entryFee, t.currency))})</button>` : ''}
    `;
    footer.querySelector('[data-close-modal]')?.addEventListener('click', () => closeModal('tournament-detail-modal'));
    footer.querySelector('#tdm-register-cta')?.addEventListener('click', () => {
      closeModal('tournament-detail-modal');
      openRegistrationModal(t.id);
    });

    const tab = state.detailActiveSubtab;

    if (tab === 'summary') {
      const prizes = Array.isArray(t.prizesBreakdown) && t.prizesBreakdown.length
        ? t.prizesBreakdown
        : [{ place: '1er Lugar', prize: t.prizePoolText || 'Premio Oficial' }];

      const sc = t.scoringConfig || OFFICIAL_FF_SCORING;
      const pp = sc.placementPoints || OFFICIAL_FF_SCORING.placementPoints;
      const placementChips = Object.keys(pp)
        .sort((a, b) => Number(a) - Number(b))
        .map(pos => `<div class="placement-cell"><span>#${escHtml(pos)}</span><strong class="font-mono text-neon">${escHtml(pp[pos])} pts</strong></div>`)
        .join('');

      body.innerHTML = `
        <div class="stack-form">
          <div class="podium-grid">
            ${prizes.map((p, idx) => `
              <div class="podium-card podium-${idx + 1}">
                <span class="badge ${idx === 0 ? 'badge-gold' : ''}">${escHtml(p.place)}</span>
                <strong class="font-display" style="font-size:1.25rem;color:${idx === 0 ? 'var(--gold)' : 'var(--text-main)'};">${escHtml(p.prize)}</strong>
              </div>
            `).join('')}
          </div>

          <div class="subcard-box">
            <div class="form-grid-3">
              <div><span class="kpi-label">Partidas del torneo</span><div><strong>${Number(t.matchesCount || 3)}</strong></div></div>
              <div><span class="kpi-label">Rondas publicadas</span><div><strong>${Array.isArray(t.rounds) ? t.rounds.length : 0}</strong></div></div>
              <div><span class="kpi-label">Plataforma</span><div><strong>${escHtml(t.platform || 'Móvil')}</strong></div></div>
            </div>
            <div class="form-grid-3" style="margin-top:12px;">
              <div><span class="kpi-label">Inicio Oficial</span><div><strong>${escHtml(formatDateTime(t.startAt))}</strong></div></div>
              <div><span class="kpi-label">Inscripción</span><div><strong>${escHtml(formatMoney(t.entryFee, t.currency))}</strong></div></div>
              <div><span class="kpi-label">Cupos Confirmados</span><div><strong class="font-mono">${confirmed} / ${maxSlots}</strong></div></div>
            </div>
          </div>

          <div class="subcard-box">
            <div class="label-row-between">
              <h4 class="font-display">Sistema Oficial de Puntuación</h4>
              <span class="badge badge-neon">Kills: +${escHtml(sc.killPoints ?? 1)} pt c/u</span>
            </div>
            <div class="placement-points-grid">${placementChips}</div>
          </div>
        </div>
      `;
    } else if (tab === 'rules') {
      const rulesText = String(t.rules || DEFAULT_FF_RULES).trim();
      body.innerHTML = `
        <div class="rules-single-block">${escHtml(rulesText)}</div>
      `;
    } else if (tab === 'participants') {
      if (state.detailParticipants.length === 0) {
        body.innerHTML = `<div class="empty-state"><h4>Aún no hay equipos confirmados</h4><p>¡Sé el primero en asegurar tu cupo oficial en este torneo!</p></div>`;
        return;
      }
      body.innerHTML = `
        <div class="table-responsive">
          <table class="esports-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Tag / Equipo</th>
                <th>Integrantes Confirmados (Nicks)</th>
                <th>País / Región</th>
              </tr>
            </thead>
            <tbody>
              ${state.detailParticipants.map((r, idx) => {
                const nicks = Array.isArray(r.players)
                  ? r.players.map(p => `${escHtml(p.nick)}${p.role === 'suplente' ? ' (Sup)' : ''}`).join(', ')
                  : escHtml(r.captainName || '');
                return `
                  <tr>
                    <td class="font-mono">${idx + 1}</td>
                    <td>
                      ${r.teamTag ? `<span class="badge badge-neon font-mono">[${escHtml(r.teamTag)}]</span> ` : ''}
                      <strong>${escHtml(r.teamName || r.captainName)}</strong>
                    </td>
                    <td>${nicks}</td>
                    <td>${escHtml(r.country || r.region || '-')}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;
    } else if (tab === 'leaderboard') {
      const lb = getEffectiveLeaderboard(t, state.detailParticipants);
      const rounds = Array.isArray(t.rounds) ? t.rounds : [];
      const mvpRow = lb.find(row => row.isMvp) ||
        [...lb].filter(row => Number(row.kills || 0) > 0)
          .sort((a, b) => Number(b.kills || 0) - Number(a.kills || 0) || Number(b.totalPoints || 0) - Number(a.totalPoints || 0))[0] || null;

      if (lb.length === 0) {
        body.innerHTML = `<div class="empty-state"><h4>Tabla en Vivo lista para iniciar</h4><p>Los puntajes aparecerán aquí en tiempo real apenas se publique la primera ronda.</p></div>`;
        return;
      }

      const roundsHtml = rounds.length > 0 ? `
        <div class="subsection-block">
          <h4 class="font-display" style="margin-bottom:10px;">Desglose por Mapa / Ronda (${rounds.length})</h4>
          <div class="stack-form">
            ${rounds.map(rd => {
              const rRows = Array.isArray(rd.results) ? [...rd.results].sort((a, b) => (b.totalPoints || 0) - (a.totalPoints || 0)) : [];
              return `
                <details class="subcard-box">
                  <summary style="cursor:pointer;font-weight:800;font-family:'Oxanium',sans-serif;">
                    ${iconSvg('map',14)} ${escHtml(rd.name || 'Ronda')} — ${rRows.length} equipos registrados
                  </summary>
                  <div class="table-responsive" style="margin-top:10px;">
                    <table class="esports-table">
                      <thead>
                        <tr><th>Pos. Partida</th><th>Equipo / Jugador</th><th>Kills</th><th>Pts Pos.</th><th>Total Ronda</th></tr>
                      </thead>
                      <tbody>
                        ${rRows.map(rr => `
                          <tr>
                            <td class="font-mono">#${escHtml(rr.position || '-')} ${Number(rr.position) === 1 ? iconSvg('crown',13) : ''}</td>
                            <td><strong>${escHtml(rr.teamName)}</strong></td>
                            <td class="font-mono">${escHtml(rr.kills || 0)}</td>
                            <td class="font-mono">${escHtml(rr.placementPoints || 0)}</td>
                            <td class="font-mono text-neon"><strong>${escHtml(rr.totalPoints || 0)}</strong></td>
                          </tr>
                        `).join('')}
                      </tbody>
                    </table>
                  </div>
                </details>
              `;
            }).join('')}
          </div>
        </div>
      ` : '';

      body.innerHTML = `
        ${mvpRow ? `
          <div class="t-prize-highlight" style="margin-bottom:14px;">
            <span class="t-prize-label">${iconSvg('target',14)} MVP ${t.status === 'finalizado' ? 'DEL TORNEO' : 'EN VIVO'}</span>
            <span class="t-prize-val">${mvpRow.teamTag ? `[${escHtml(mvpRow.teamTag)}] ` : ''}${escHtml(mvpRow.teamName)} — ${mvpRow.kills} KILLS</span>
            <small class="form-hint">Criterio: mayor cantidad de kills; en empate, mayor puntaje total.</small>
          </div>
        ` : ''}

        <div class="table-responsive">
          <table class="esports-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Equipo / Jugador</th>
                <th>Booyahs</th>
                <th>Kills</th>
                <th>Pts Pos.</th>
                <th>Total Pts</th>
              </tr>
            </thead>
            <tbody>
              ${lb.map((row, idx) => {
                const rank = idx + 1;
                const rowClass = rank <= 3 ? `rank-row-${rank}` : '';
                const pillClass = rank <= 3 ? `top-${rank}` : '';
                const isMvp = Boolean(mvpRow && row.regId === mvpRow.regId);
                return `
                  <tr class="${rowClass}">
                    <td><span class="rank-pill ${pillClass}">${rank}</span></td>
                    <td>
                      ${row.teamTag ? `<span class="badge font-mono">[${escHtml(row.teamTag)}]</span> ` : ''}
                      <strong>${escHtml(row.teamName)}</strong>
                      ${rank === 1 && row.totalPoints > 0 ? `<span class="badge badge-gold">${iconSvg('crown',13)} TOP 1</span>` : ''}
                      ${isMvp ? `<span class="badge badge-neon">${iconSvg('target',13)} MVP KILLS</span>` : ''}
                    </td>
                    <td class="font-mono">${escHtml(row.booyahs || 0)}</td>
                    <td class="font-mono">${escHtml(row.kills || 0)}</td>
                    <td class="font-mono">${escHtml(row.placementPoints || 0)}</td>
                    <td class="font-mono" style="font-size:1rem;font-weight:800;color:var(--accent-bright);">${escHtml(row.totalPoints || 0)}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
        ${roundsHtml}
      `;
    }
  }

  function computeTournamentLeaderboard(rounds = [], scoringConfig = OFFICIAL_FF_SCORING, confirmedRegs = []) {
    const map = new Map();
    const sc = scoringConfig || OFFICIAL_FF_SCORING;
    const killMult = Number(sc.killPoints ?? 1);
    const placeTable = sc.placementPoints || OFFICIAL_FF_SCORING.placementPoints;
    const bonusEnabled = Boolean(sc.mostKillsBonusEnabled);
    const bonusPoints = Math.max(0, Number(sc.mostKillsBonusPoints ?? 3));

    confirmedRegs.forEach(reg => {
      map.set(reg.id, {
        regId: reg.id,
        teamName: reg.teamName || reg.captainName || 'Equipo',
        teamTag: reg.teamTag || '',
        captainUid: reg.captainUid || '',
        playerUids: Array.isArray(reg.playerUids) ? reg.playerUids : [],
        nicks: Array.isArray(reg.players) ? reg.players.map(p => p.nick) : [],
        booyahs: 0,
        kills: 0,
        placementPoints: 0,
        killPoints: 0,
        totalPoints: 0,
        bonusPoints: 0,
        isMvp: false,
        roundsPlayed: 0
      });
    });

    (Array.isArray(rounds) ? rounds : []).forEach(rd => {
      (Array.isArray(rd.results) ? rd.results : []).forEach(res => {
        const key = res.regId || res.teamName;
        if (!key) return;
        if (!map.has(key)) {
          map.set(key, {
            regId: res.regId || key,
            teamName: res.teamName || 'Equipo',
            teamTag: res.teamTag || '',
            captainUid: res.captainUid || '',
            playerUids: Array.isArray(res.playerUids) ? res.playerUids : [],
            nicks: Array.isArray(res.nicks) ? res.nicks : [],
            booyahs: 0,
            kills: 0,
            placementPoints: 0,
            killPoints: 0,
            totalPoints: 0,
            bonusPoints: 0,
            isMvp: false,
            roundsPlayed: 0
          });
        }
        const entry = map.get(key);
        const pos = Number(res.position || 0);
        const kills = Math.max(0, Number(res.kills || 0));
        const pPts = pos > 0 ? Number(placeTable[pos] ?? 0) : 0;
        const kPts = kills * killMult;

        if (pos > 0 || kills > 0) entry.roundsPlayed += 1;
        if (pos === 1) entry.booyahs += 1;
        entry.kills += kills;
        entry.placementPoints += pPts;
        entry.killPoints += kPts;
        entry.totalPoints += (pPts + kPts);
      });
    });

    const arr = Array.from(map.values());
    const mvp = [...arr].filter(row => Number(row.kills || 0) > 0)
      .sort((a, b) => b.kills - a.kills || b.totalPoints - a.totalPoints || b.booyahs - a.booyahs || String(a.teamName).localeCompare(String(b.teamName)))[0] || null;
    if (mvp) {
      mvp.isMvp = true;
      if (bonusEnabled && bonusPoints > 0) {
        mvp.bonusPoints = bonusPoints;
        mvp.totalPoints += bonusPoints;
      }
    }
    arr.sort((a, b) => {
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
      if (b.booyahs !== a.booyahs) return b.booyahs - a.booyahs;
      if (b.kills !== a.kills) return b.kills - a.kills;
      if (b.placementPoints !== a.placementPoints) return b.placementPoints - a.placementPoints;
      return String(a.teamName).localeCompare(String(b.teamName));
    });
    return arr;
  }

  function getEffectiveLeaderboard(tournament, confirmedParticipants = []) {
    if (Array.isArray(tournament?.leaderboard) && tournament.leaderboard.length > 0) {
      return tournament.leaderboard;
    }
    if (Array.isArray(tournament?.rounds) && tournament.rounds.length > 0) {
      return computeTournamentLeaderboard(tournament.rounds, tournament.scoringConfig, confirmedParticipants);
    }
    if (confirmedParticipants.length > 0) {
      return computeTournamentLeaderboard([], tournament?.scoringConfig, confirmedParticipants);
    }
    return [];
  }

  // ================= 11. INSCRIPCIÓN INTELIGENTE + MOTOR OCR + TRANSACCIÓN ATÓMICA =================
  function getActivePaymentMethods() {
    const raw = Array.isArray(state.config.paymentMethods) ? state.config.paymentMethods : [];
    return raw
      .map((m, idx) => ({ ...m, originalIdx: idx }))
      .filter(m => m.active !== false && (m.bank || m.number || m.holder));
  }

  function hasSavedRosterData(roster) {
    if (!roster || typeof roster !== 'object') return false;
    const hasMeta = Boolean(String(roster.teamName || '').trim() || String(roster.teamTag || '').trim());
    const hasMembers = Array.isArray(roster.members) && roster.members.some(m => m && m.uid && m.nick);
    return hasMeta || hasMembers;
  }

  function applySavedTeamToRegistrationModal(t) {
    const sr = state.userDoc?.savedRoster;
    if (!hasSavedRosterData(sr)) {
      showToast('Aún no tienes un equipo guardado en "Mis Torneos".', true);
      return;
    }

    const teamNameInput = document.getElementById('reg-team-name');
    const teamTagInput = document.getElementById('reg-team-tag');
    if (teamNameInput && sr.teamName) teamNameInput.value = sr.teamName;
    if (teamTagInput && sr.teamTag) teamTagInput.value = String(sr.teamTag).toUpperCase();

    const members = Array.isArray(sr.members) ? sr.members : [];
    let filledCount = 0;
    const cards = Array.from(document.querySelectorAll('#reg-extra-players-container [data-extra-player]'));
    cards.forEach((card, idx) => {
      const slotNum = Number(card.getAttribute('data-extra-player'));
      const match = members.find(m => Number(m.slot) === slotNum) || members[idx];
      if (match && match.uid && match.nick) {
        const uIn = card.querySelector('.extra-p-uid');
        const nIn = card.querySelector('.extra-p-nick');
        const hintEl = card.querySelector('.extra-p-nick-suggestion');
        if (uIn) uIn.value = String(match.uid).trim();
        if (nIn) {
          nIn.value = String(match.nick).trim();
          nIn.dataset.uidAuto = '0';
        }
        if (hintEl) hintEl.textContent = '';
        filledCount += 1;
      }
    });

    const modeLabel = t?.mode === 'Dúo' ? 'Dúo' : 'Escuadra';
    showToast(`Mi Equipo cargado (${filledCount} compañero${filledCount === 1 ? '' : 's'} para ${modeLabel}).`);
  }

  function renderRegModalSavedTeamQuickbar(t) {
    const quickBar = document.getElementById('reg-saved-team-bar');
    if (!quickBar) return;

    const isSolo = t.mode === 'Solo';
    if (isSolo) {
      quickBar.classList.add('view-hidden');
      quickBar.innerHTML = '';
      return;
    }

    quickBar.classList.remove('view-hidden');
    const sr = state.userDoc?.savedRoster;
    if (hasSavedRosterData(sr)) {
      const membersCount = Array.isArray(sr.members) ? sr.members.filter(m => m?.uid && m?.nick).length : 0;
      const labelTeam = `${sr.teamTag ? `[${escHtml(sr.teamTag)}] ` : ''}${escHtml(sr.teamName || 'Equipo Habitual')}`;
      quickBar.innerHTML = `
        <div class="saved-team-quickbar-info">
          <span class="badge badge-neon">${iconSvg('users', 13)} MI EQUIPO GUARDADO</span>
          <span><strong>${labelTeam}</strong> (${membersCount} compañero${membersCount === 1 ? '' : 's'} registrado${membersCount === 1 ? '' : 's'})</span>
        </div>
        <button type="button" class="btn-primary btn-xs" id="reg-load-saved-team-btn">
          ${iconSvg('check', 14)}
          <span>Cargar Mi Equipo Guardado</span>
        </button>
      `;
      quickBar.querySelector('#reg-load-saved-team-btn')?.addEventListener('click', () => {
        applySavedTeamToRegistrationModal(t);
      });
    } else {
      quickBar.innerHTML = `
        <div class="saved-team-quickbar-info">
          <span class="badge">${iconSvg('users', 13)} PLANTILLA 1-CLIC</span>
          <span style="color:var(--text-secondary);font-size:0.8rem;">Deja marcada la casilla inferior para guardar este equipo y cargarlo en 1 clic en próximos torneos.</span>
        </div>
      `;
    }
  }

  function openRegistrationModal(tournamentId) {
    const t = state.tournaments.find(x => x.id === tournamentId);
    if (!t) return;

    // 1) Exigir inicio de sesión con Google antes de abrir inscripción
    if (!state.playerAuthUser) {
      setPendingPostLoginAction({ type: 'register', tournamentId });
      openGoogleOnboardingModal('login');
      return;
    }

    // 2) Exigir perfil Free Fire vinculado (UID único) antes de inscribirse
    if (!state.playerProfile?.uid) {
      setPendingPostLoginAction({ type: 'register', tournamentId });
      openGoogleOnboardingModal('profile');
      return;
    }

    state.regModalTournamentId = tournamentId;
    state.currentOcrResult = null;
    state.currentReceiptFile = null;
    state.isRunningOcr = false;

    document.getElementById('reg-tournament-id').value = t.id;
    document.getElementById('regm-badge').textContent = `${t.mode.toUpperCase()} • ${t.region.toUpperCase()}`;
    document.getElementById('regm-title').textContent = t.title;
    document.getElementById('reg-form-error')?.classList.add('view-hidden');

    // Campos dinámicos según modalidad (Solo / Dúo / Escuadra)
    const isSolo = t.mode === 'Solo';
    const isDuo = t.mode === 'Dúo';
    const isSquad = t.mode === 'Escuadra' || t.mode === 'Duelo de Escuadras';
    const teamNameWrap = document.getElementById('reg-team-name-wrap');
    const teamNameInput = document.getElementById('reg-team-name');
    const teamTagInput = document.getElementById('reg-team-tag');
    const teamTagLabel = document.getElementById('reg-team-tag-label');
    const capRoleBadge = document.getElementById('reg-captain-role-badge');
    const saveRosterWrap = document.getElementById('reg-save-roster-wrap');
    const saveRosterChk = document.getElementById('reg-save-roster-chk');

    if (isSolo) {
      teamNameWrap?.classList.add('view-hidden');
      saveRosterWrap?.classList.add('view-hidden');
      if (teamNameInput) { teamNameInput.required = false; teamNameInput.value = ''; }
      if (teamTagInput) { teamTagInput.required = false; teamTagInput.value = ''; }
      if (teamTagLabel) teamTagLabel.textContent = 'Tag de Clan (Opcional)';
      if (capRoleBadge) capRoleBadge.textContent = 'DATOS DEL JUGADOR (SOLO)';
    } else {
      teamNameWrap?.classList.remove('view-hidden');
      saveRosterWrap?.classList.remove('view-hidden');
      if (saveRosterChk) saveRosterChk.checked = true;
      if (teamNameInput) { teamNameInput.required = false; teamNameInput.value = ''; }
      if (teamTagInput) { teamTagInput.required = true; teamTagInput.value = ''; }
      if (teamTagLabel) teamTagLabel.textContent = 'Tag del Equipo (2-5 letras) *';
      if (capRoleBadge) capRoleBadge.textContent = 'CAPITÁN (JUGADOR 1)';
    }

    // Autocompletar Capitán desde perfil de Google vinculado y bloquear edición del UID
    const autofillNotice = document.getElementById('reg-autofill-notice');
    const capUidInput = document.getElementById('reg-cap-uid');
    if (capUidInput) {
      capUidInput.value = state.playerProfile.uid || '';
      capUidInput.readOnly = true;
      capUidInput.setAttribute('readonly', 'readonly');
      capUidInput.classList.add('input-locked');
    }
    document.getElementById('reg-cap-nick').value = state.playerProfile.nick || '';
    document.getElementById('reg-cap-whatsapp').value = state.playerProfile.whatsapp || '';
    document.getElementById('reg-cap-country').value = state.playerProfile.country || state.playerProfile.region || 'Perú';
    autofillNotice?.classList.remove('view-hidden');

    // Renderizar campos extra de jugadores según Dúo o Escuadra
    const extraContainer = document.getElementById('reg-extra-players-container');
    if (extraContainer) {
      if (isDuo) {
        extraContainer.innerHTML = buildExtraPlayerCardHtml(2, 'JUGADOR 2 (TITULAR)', true);
      } else if (isSquad) {
        extraContainer.innerHTML = [
          buildExtraPlayerCardHtml(2, 'JUGADOR 2 (TITULAR)', true),
          buildExtraPlayerCardHtml(3, 'JUGADOR 3 (TITULAR)', true),
          buildExtraPlayerCardHtml(4, 'JUGADOR 4 (TITULAR)', true),
          buildExtraPlayerCardHtml(5, 'JUGADOR 5 (SUPLENTE OPCIONAL)', false)
        ].join('');
      } else {
        extraContainer.innerHTML = '';
      }
    }

    renderRegModalSavedTeamQuickbar(t);

    // Configurar paso de Pago + OCR si entryFee > 0
    const fee = Number(t.entryFee || 0);
    const paySection = document.getElementById('reg-payment-section');
    const submitBtn = document.getElementById('reg-submit-btn');
    const receiptInput = document.getElementById('reg-receipt-file');
    const receiptName = document.getElementById('reg-receipt-filename');
    if (receiptInput) receiptInput.value = '';
    if (receiptName) receiptName.textContent = 'Toca aquí para seleccionar captura de pago (Yape, Plin, Banco...)';
    document.getElementById('reg-ocr-progress-box')?.classList.add('view-hidden');
    document.getElementById('reg-ocr-result-box')?.classList.add('view-hidden');

    if (fee > 0) {
      paySection?.classList.remove('view-hidden');
      document.getElementById('reg-fee-display').textContent = formatMoney(fee, t.currency);
      populatePaymentMethodsSelector();
      const waBox = document.getElementById('reg-wa-receipt-box');
      const waLink = document.getElementById('reg-wa-receipt-link');
      if (waBox && waLink) {
        if (state.config.whatsappGroupUrl) {
          waLink.href = state.config.whatsappGroupUrl;
          waBox.classList.remove('view-hidden');
        } else {
          waBox.classList.add('view-hidden');
        }
      }
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = `<span>Sube tu comprobante para validar cupo</span>`;
      }
    } else {
      paySection?.classList.add('view-hidden');
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = `<span>Confirmar Cupo Gratis Ahora</span>`;
      }
    }

    openModal('registration-modal');
  }

  function buildExtraPlayerCardHtml(num, title, required) {
    return `
      <div class="roster-card" data-extra-player="${num}" data-required="${required ? '1' : '0'}">
        <div class="roster-card-head">
          <span class="badge ${required ? '' : 'badge-gold'}">${escHtml(title)}</span>
        </div>
        <div class="form-grid-2">
          <div class="form-field">
            <label>UID Free Fire ${required ? '*' : '(Opcional)'}</label>
            <input type="text" class="input-field font-mono extra-p-uid" placeholder="UID Jugador ${num}" inputmode="numeric" ${required ? 'required' : ''} />
          </div>
          <div class="form-field">
            <label>Nick en Free Fire ${required ? '*' : '(Opcional)'}</label>
            <input type="text" class="input-field extra-p-nick" placeholder="Nick Jugador ${num}" ${required ? 'required' : ''} />
            <small class="uid-lookup-hint extra-p-nick-suggestion" aria-live="polite"></small>
          </div>
        </div>
      </div>
    `;
  }

  function populatePaymentMethodsSelector() {
    const sel = document.getElementById('reg-pm-select');
    const card = document.getElementById('reg-pm-details-card');
    if (!sel || !card) return;

    const activePms = getActivePaymentMethods();
    if (activePms.length === 0) {
      sel.innerHTML = `<option value="">Sin métodos configurados aún</option>`;
      card.innerHTML = `<p style="color:var(--text-secondary);font-size:0.84rem;">El organizador aún no ha configurado cuentas de cobro en el panel.</p>`;
      return;
    }

    sel.innerHTML = activePms.map(pm =>
      `<option value="${pm.originalIdx}">${escHtml(pm.bank)} — ${escHtml(pm.holder || pm.number)}</option>`
    ).join('');

    renderSelectedPaymentMethodCard();
  }

  function renderSelectedPaymentMethodCard() {
    const sel = document.getElementById('reg-pm-select');
    const card = document.getElementById('reg-pm-details-card');
    if (!sel || !card) return;

    const origIdx = Number(sel.value);
    const pm = (state.config.paymentMethods || [])[origIdx];
    if (!pm) {
      card.innerHTML = '';
      return;
    }

    card.innerHTML = `
      <div class="pm-detail-row">
        <div>
          <span class="kpi-label">${escHtml(pm.bank)} • Número / Cuenta</span>
          <div class="font-mono" style="font-size:1.08rem;font-weight:700;color:var(--accent-bright);">${escHtml(pm.number || '-')}</div>
        </div>
        ${pm.number ? `<button type="button" class="copy-chip-btn" id="reg-copy-pm-number">Copiar Número</button>` : ''}
      </div>
      <div class="pm-detail-row">
        <div>
          <span class="kpi-label">Titular Oficial</span>
          <div><strong>${escHtml(pm.holder || '-')}</strong></div>
        </div>
        ${pm.qrUrl ? `<img src="${escHtml(pm.qrUrl)}" alt="QR ${escHtml(pm.bank)}" class="pm-qr-thumb" id="reg-pm-qr-img" title="Toca para ampliar QR" />` : ''}
      </div>
    `;

    card.querySelector('#reg-copy-pm-number')?.addEventListener('click', () => {
      copyToClipboard(pm.number, `Cuenta ${pm.bank} copiada`);
    });
    card.querySelector('#reg-pm-qr-img')?.addEventListener('click', () => {
      openImageLightbox(pm.qrUrl, `Código QR — ${pm.bank}`, `${pm.holder} • ${pm.number}`);
    });
  }

  document.getElementById('reg-pm-select')?.addEventListener('change', () => {
    renderSelectedPaymentMethodCard();
    if (state.currentReceiptFile) {
      runReceiptOcrAnalysis(state.currentReceiptFile);
    }
  });

  document.getElementById('reg-receipt-file')?.addEventListener('change', e => {
    const file = e.target.files?.[0];
    if (!file) return;
    state.currentReceiptFile = file;
    const lbl = document.getElementById('reg-receipt-filename');
    if (lbl) lbl.textContent = `${iconSvg('paperclip',14)} ${file.name}`;
    runReceiptOcrAnalysis(file);
  });

  async function runReceiptOcrAnalysis(file) {
    const t = state.tournaments.find(x => x.id === state.regModalTournamentId);
    if (!t || !file) return;

    const progBox = document.getElementById('reg-ocr-progress-box');
    const progBar = document.getElementById('reg-ocr-progress-bar');
    const progPct = document.getElementById('reg-ocr-progress-pct');
    const progLbl = document.getElementById('reg-ocr-progress-label');
    const resBox = document.getElementById('reg-ocr-result-box');
    const submitBtn = document.getElementById('reg-submit-btn');

    state.isRunningOcr = true;
    state.currentOcrResult = null;
    resBox?.classList.add('view-hidden');
    progBox?.classList.remove('view-hidden');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = `<span>Verificando comprobante...</span>`;
    }

    const updateProgress = pct => {
      const p = Math.max(0, Math.min(100, Math.round(pct)));
      if (progBar) progBar.style.width = `${p}%`;
      if (progPct) progPct.textContent = `${p}%`;
      if (progLbl) {
        progLbl.textContent = p < 88
          ? 'Escaneando comprobante con motor OCR...'
          : (p < 99 ? 'Validando candado anti-fraude en Firestore...' : '¡Análisis completado!');
      }
    };
    updateProgress(2);

    try {
      const pmSelVal = document.getElementById('reg-pm-select')?.value;
      const metodoIdx = pmSelVal !== '' && pmSelVal !== undefined ? Number(pmSelVal) : null;

      const res = await window.GoxOcr.analizarComprobantePago(
        file,
        {
          montoEsperado: Number(t.entryFee || 0),
          moneda: t.currency || 'S/',
          metodoSeleccionadoIdx: metodoIdx
        },
        {
          paymentMethods: state.config.paymentMethods || [],
          currency: t.currency || 'S/'
        },
        {
          db: firestoreDb,
          metodoSeleccionadoIdx: metodoIdx,
          onProgress: updateProgress
        }
      );

      state.currentOcrResult = res;
      renderOcrTrafficLightResult(res, t);
    } catch (err) {
      console.error('[GOXCUP OCR] Error analizando comprobante:', err);
      if (resBox) {
        resBox.className = 'ocr-traffic-card semaforo-amarillo';
        resBox.innerHTML = `
          <strong>${iconSvg('warning',15)} Revisión Manual Requerida</strong>
          <p>No se pudo completar la lectura automática en este dispositivo (${escHtml(err.message)}). Puedes enviar tu captura para que el Admin la revise manualmente.</p>
        `;
        resBox.classList.remove('view-hidden');
      }
      state.currentOcrResult = {
        semaforo: 'AMARILLO',
        nroOperacion: '',
        previewDataUrl: '',
        ocrData: {
          ocrEstado: 'revision_manual',
          semaforo: 'AMARILLO',
          motivoAlerta: 'Fallo lector OCR local en navegador; enviado a revisión manual.',
          erroresDetallados: ['Revisión manual requerida.'],
          analizadoEn: Date.now()
        }
      };
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = `<span>Enviar Comprobante a Revisión</span>`;
      }
    } finally {
      state.isRunningOcr = false;
    }
  }

  function renderOcrTrafficLightResult(res, t) {
    const resBox = document.getElementById('reg-ocr-result-box');
    const submitBtn = document.getElementById('reg-submit-btn');
    if (!resBox || !submitBtn) return;

    const cur = t.currency === 'USD' ? 'USD' : 'S/';
    const montoTxt = res.montoLeido !== null && Number.isFinite(res.montoLeido)
      ? `${cur} ${Number(res.montoLeido).toFixed(2)}`
      : 'No detectado';

    if (res.semaforo === 'VERDE') {
      resBox.className = 'ocr-traffic-card semaforo-verde';
      resBox.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <strong style="color:#4ade80;">${iconSvg('checkCircle',15)} SEMÁFORO VERDE — COMPROBANTE VERIFICADO</strong>
          <span class="badge badge-neon font-mono">OP: ${escHtml(res.nroOperacion)}</span>
        </div>
        <p>${escHtml(res.mensajeUsuario)}</p>
        <div class="font-mono" style="font-size:0.78rem;color:var(--text-secondary);">
          Monto: ${escHtml(montoTxt)} • Destino: ${escHtml(res.destino || '-')} • Fecha: ${escHtml(res.fechaHoraTexto || 'Hoy')}
        </div>
      `;
      submitBtn.disabled = false;
      submitBtn.innerHTML = `<span>${iconSvg('check',14)} Confirmar Cupo Automáticamente</span>`;
    } else if (res.semaforo === 'AMARILLO') {
      const detalles = Array.isArray(res.erroresDetallados) && res.erroresDetallados.length
        ? res.erroresDetallados.map(d => `<li>• ${escHtml(d)}</li>`).join('')
        : `<li>• ${escHtml(res.mensajeUsuario)}</li>`;

      resBox.className = 'ocr-traffic-card semaforo-amarillo';
      resBox.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <strong style="color:var(--gold);">${iconSvg('alertCircle',15)} SEMÁFORO AMARILLO — PASA A REVISIÓN DEL ADMIN</strong>
          ${res.nroOperacion ? `<span class="badge badge-gold font-mono">OP: ${escHtml(res.nroOperacion)}</span>` : ''}
        </div>
        <p>Tu inscripción se enviará en estado <strong>Pendiente de Revisión</strong>. El Administrador verificará tu captura en breve:</p>
        <ul style="list-style:none;font-size:0.8rem;display:flex;flex-direction:column;gap:3px;">${detalles}</ul>
        <div class="font-mono" style="font-size:0.76rem;color:var(--text-secondary);">
          Monto leído: ${escHtml(montoTxt)} • Puedes enviar así o subir una captura más nítida arriba.
        </div>
      `;
      submitBtn.disabled = false;
      submitBtn.innerHTML = `<span>Enviar Comprobante a Revisión</span>`;
    } else {
      // ROJO: BLOQUEO ESTRICTO
      resBox.className = 'ocr-traffic-card semaforo-rojo';
      resBox.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <strong style="color:var(--error-red);">${iconSvg('ban',15)} SEMÁFORO ROJO — COMPROBANTE BLOQUEADO</strong>
          <span class="badge badge-red">${escHtml(res.codigoBloqueo || 'BLOQUEADO')}</span>
        </div>
        <p style="font-weight:700;color:var(--error-red);">${escHtml(res.mensajeUsuario)}</p>
        <button type="button" class="btn-outline btn-xs" id="ocr-retry-upload-btn" style="align-self:flex-start;">
          Subir otro comprobante válido
        </button>
      `;
      resBox.querySelector('#ocr-retry-upload-btn')?.addEventListener('click', () => {
        document.getElementById('reg-receipt-file')?.click();
      });
      submitBtn.disabled = true;
      submitBtn.innerHTML = `<span>Comprobante Bloqueado</span>`;
    }

    resBox.classList.remove('view-hidden');
  }

  // Envío del Formulario de Inscripción con Validación de UIDs + Transacción Atómica
  document.getElementById('registration-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const errBox = document.getElementById('reg-form-error');
    const submitBtn = document.getElementById('reg-submit-btn');
    errBox?.classList.add('view-hidden');

    const showRegError = msg => {
      if (errBox) {
        errBox.textContent = msg;
        errBox.classList.remove('view-hidden');
      }
      showToast(msg, true);
    };

    if (!firestoreDb) return showRegError('Sin conexión con Cloud Firestore.');
    if (state.isRunningOcr) return showRegError('Espera a que termine el análisis OCR del comprobante.');

    if (!state.playerAuthUser) {
      closeModal('registration-modal');
      setPendingPostLoginAction({ type: 'register', tournamentId: state.regModalTournamentId });
      openGoogleOnboardingModal('login');
      return;
    }
    if (!state.playerProfile?.uid) {
      closeModal('registration-modal');
      setPendingPostLoginAction({ type: 'register', tournamentId: state.regModalTournamentId });
      openGoogleOnboardingModal('profile');
      return;
    }

    const t = state.tournaments.find(x => x.id === state.regModalTournamentId);
    if (!t) return showRegError('Torneo no encontrado.');

    // Candado anti-suplantación: el UID del Capitán proviene siempre del perfil Google vinculado
    const capUid = String(state.playerProfile.uid || '').trim();
    const capUidDom = document.getElementById('reg-cap-uid');
    if (capUidDom) capUidDom.value = capUid;
    const capNick = String(document.getElementById('reg-cap-nick')?.value || '').trim();
    const capWhatsapp = String(document.getElementById('reg-cap-whatsapp')?.value || '').trim();
    const country = String(document.getElementById('reg-cap-country')?.value || 'Perú').trim();

    if (!/^[0-9]{5,15}$/.test(capUid)) {
      return showRegError('El UID del Capitán debe contener entre 5 y 15 dígitos numéricos.');
    }
    if (!capNick) return showRegError('Ingresa el Nick del Capitán.');

    const isSolo = t.mode === 'Solo';
    const isDuo = t.mode === 'Dúo';
    const rawTeamName = String(document.getElementById('reg-team-name')?.value || '').trim();
    const rawTeamTag = String(document.getElementById('reg-team-tag')?.value || '').trim().toUpperCase();
    const teamName = isSolo ? capNick : rawTeamName;
    const teamTag = rawTeamTag;
    let finalTeamName = teamName;

    if (!isSolo && !teamTag) return showRegError('Ingresa el Tag de tu Equipo (2-5 letras).');

    const players = [{ uid: capUid, nick: capNick, role: 'capitan' }];
    const extraMembersForTemplate = [];

    const extraCards = Array.from(document.querySelectorAll('#reg-extra-players-container [data-extra-player]'));
    for (const card of extraCards) {
      const num = card.getAttribute('data-extra-player');
      const req = card.getAttribute('data-required') === '1';
      const pUid = String(card.querySelector('.extra-p-uid')?.value || '').trim();
      const pNick = String(card.querySelector('.extra-p-nick')?.value || '').trim();

      if (!req && !pUid && !pNick) continue;
      if (!pUid || !pNick) {
        return showRegError(`Completa tanto el UID como el Nick del Jugador ${num}.`);
      }
      if (!/^[0-9]{5,15}$/.test(pUid)) {
        return showRegError(`El UID del Jugador ${num} debe contener entre 5 y 15 dígitos numéricos.`);
      }
      const roleName = Number(num) === 5 ? 'suplente' : 'titular';
      players.push({
        uid: pUid,
        nick: pNick,
        role: roleName
      });
      extraMembersForTemplate.push({
        slot: Number(num),
        uid: pUid,
        nick: pNick,
        role: roleName
      });
    }

    const playerUids = players.map(p => p.uid);
    if (new Set(playerUids).size !== playerUids.length) {
      return showRegError('No puedes repetir el mismo UID de Free Fire dentro del mismo equipo.');
    }

    const fee = Number(t.entryFee || 0);
    let targetStatus = 'confirmado';
    let verifiedBy = 'gratis';
    let nroOperacion = '';
    let receiptPreviewUrl = '';
    let ocrData = null;
    let paymentMethodUsed = 'Gratis';

    if (fee > 0) {
      if (!state.currentOcrResult) {
        return showRegError('Debes subir la captura de tu comprobante de pago.');
      }
      if (state.currentOcrResult.semaforo === 'ROJO') {
        return showRegError(state.currentOcrResult.mensajeUsuario || 'Comprobante bloqueado por el sistema anti-fraude.');
      }

      const pmSelIdx = Number(document.getElementById('reg-pm-select')?.value);
      const pmObj = (state.config.paymentMethods || [])[pmSelIdx];
      paymentMethodUsed = pmObj ? `${pmObj.bank} (${pmObj.number || pmObj.holder})` : 'Pago Móvil';
      nroOperacion = String(state.currentOcrResult.nroOperacion || '').trim().toUpperCase();
      receiptPreviewUrl = state.currentOcrResult.previewDataUrl || '';
      ocrData = state.currentOcrResult.ocrData || null;

      if (state.currentOcrResult.semaforo === 'VERDE') {
        targetStatus = 'confirmado';
        verifiedBy = 'ocr_auto';
      } else {
        targetStatus = 'pendiente_revision';
        verifiedBy = '';
      }
    }

    try {
      if (submitBtn) submitBtn.disabled = true;

      // Verificar que ningún UID del equipo esté ya inscrito (confirmado o pendiente_revision) en este torneo
      const existingSnap = await firestoreDb.collection('registrations')
        .where('tournamentId', '==', t.id)
        .get();

      for (const doc of existingSnap.docs) {
        const r = doc.data() || {};
        if (r.status === 'rechazado') continue;
        const rUids = Array.isArray(r.playerUids) ? r.playerUids : [];
        const conflictUid = playerUids.find(u => rUids.includes(u));
        if (conflictUid) {
          const conflictPlayer = players.find(p => p.uid === conflictUid);
          throw new Error(`El jugador ${conflictPlayer?.nick || ''} (UID: ${conflictUid}) ya se encuentra inscrito en este torneo.`);
        }
      }

      const nowIso = new Date().toISOString();
      const newRegRef = firestoreDb.collection('registrations').doc();
      const tRef = firestoreDb.collection('tournaments').doc(t.id);
      const opDocId = nroOperacion ? window.GoxOcr.sanitizeOperationDocId(nroOperacion) : '';
      const usedOpRef = opDocId ? firestoreDb.collection('used_operations').doc(opDocId) : null;

      await firestoreDb.runTransaction(async tx => {
        const tSnap = await tx.get(tRef);
        if (!tSnap.exists) throw new Error('El torneo ya no existe.');
        const tData = tSnap.data() || {};

        if (tData.status === 'finalizado' || tData.status === 'en_curso') {
          throw new Error('Las inscripciones para este torneo ya están cerradas.');
        }

        const currConfirmed = Math.max(0, Number(tData.confirmedCount || 0));
        const currPending = Math.max(0, Number(tData.pendingCount || 0));
        const maxSlots = Math.max(1, Number(tData.maxSlots || 12));

        if (targetStatus === 'confirmado' && currConfirmed >= maxSlots) {
          throw new Error('¡Lo sentimos! Se acaba de ocupar el último cupo confirmado del torneo.');
        }

        if (usedOpRef) {
          const usedSnap = await tx.get(usedOpRef);
          if (usedSnap.exists) {
            throw new Error(`El N° de operación ${nroOperacion} ya fue utilizado en otra inscripción.`);
          }
        }

        const registrationOrdinal = Math.max(Number(tData.registrationSequence || 0), existingSnap.size) + 1;
        finalTeamName = isSolo
          ? capNick
          : (rawTeamName || (isDuo ? `DÚO #${registrationOrdinal}` : `ESCUADRA #${registrationOrdinal}`));
        const frozenRoster = players.map(player => ({
          uid: String(player.uid),
          nick: String(player.nick),
          role: player.role
        }));

        const regPayload = {
          tournamentId: t.id,
          tournamentTitle: tData.title || t.title,
          mode: tData.mode || t.mode,
          region: tData.region || t.region,
          teamName: finalTeamName,
          teamNameAutoAssigned: !isSolo && !rawTeamName,
          teamTag,
          captainName: capNick,
          captainUid: capUid,
          captainAuthUid: state.playerAuthUser.uid,
          captainEmail: state.playerAuthUser.email || '',
          captainWhatsapp: capWhatsapp,
          country,
          players: frozenRoster,
          rosterSnapshot: frozenRoster,
          rosterLocked: true,
          rosterLockedAt: nowIso,
          playerUids,
          paymentMethodUsed,
          entryFeePaid: fee,
          currency: tData.currency || t.currency || 'S/',
          status: targetStatus,
          receiptPreviewUrl,
          ocrData,
          nroOperacion,
          createdAt: nowIso,
          verifiedAt: targetStatus === 'confirmado' ? nowIso : null,
          verifiedBy: targetStatus === 'confirmado' ? verifiedBy : null
        };

        tx.set(newRegRef, regPayload);

        if (targetStatus === 'confirmado') {
          const nextConfirmed = currConfirmed + 1;
          const nextStatus = nextConfirmed >= maxSlots ? 'lleno' : (tData.status || 'abierto');
          tx.update(tRef, {
            confirmedCount: nextConfirmed,
            status: nextStatus,
            registrationSequence: registrationOrdinal
          });
          if (usedOpRef) {
            tx.set(usedOpRef, {
              registrationId: newRegRef.id,
              tournamentId: t.id,
              captainUid: capUid,
              amount: fee,
              createdAt: nowIso
            });
          }
        } else {
          tx.update(tRef, {
            pendingCount: currPending + 1,
            registrationSequence: registrationOrdinal
          });
        }
      });

      // Sincronizar datos de contacto del Capitán en users/{authUid} + players/{ffUid}
      try {
        await linkAndSaveGooglePlayerProfile({
          ffUid: capUid,
          nick: capNick,
          whatsapp: capWhatsapp,
          region: state.playerProfile?.region || t.region || 'Sudamérica',
          country
        }, true);
      } catch (syncErr) {
        console.warn('[GOXCUP] Aviso sincronizando perfil tras inscripción:', syncErr.message);
      }

      // Guardar opcionalmente el equipo en la plantilla "Mi Equipo Habitual"
      if (!isSolo && document.getElementById('reg-save-roster-chk')?.checked) {
        try {
          const prevSr = state.userDoc?.savedRoster || {};
          const prevMembers = Array.isArray(prevSr.members) ? prevSr.members : [];
          const slotMap = new Map();
          prevMembers.forEach(m => {
            if (m && m.slot && m.uid && m.nick && m.uid !== capUid) {
              slotMap.set(Number(m.slot), {
                slot: Number(m.slot),
                uid: String(m.uid).trim(),
                nick: String(m.nick).trim(),
                role: Number(m.slot) === 5 ? 'suplente' : 'titular'
              });
            }
          });
          const incomingUids = new Set(extraMembersForTemplate.map(m => m.uid));
          for (const [slotKey, existingMember] of slotMap.entries()) {
            if (incomingUids.has(existingMember.uid)) slotMap.delete(slotKey);
          }
          extraMembersForTemplate.forEach(m => {
            slotMap.set(Number(m.slot), m);
          });
          const mergedMembers = Array.from(slotMap.values()).sort((a, b) => a.slot - b.slot);
          await saveHabitualTeamTemplate({
            teamName: rawTeamName || prevSr.teamName || '',
            teamTag: teamTag || prevSr.teamTag || '',
            members: mergedMembers
          }, true);
        } catch (stErr) {
          console.warn('[GOXCUP] Aviso guardando plantilla Mi Equipo:', stErr.message);
        }
      }

      closeModal('registration-modal');
      showRegistrationPassModal({
        regId: newRegRef.id,
        tournament: t,
        teamName: finalTeamName,
        teamTag,
        captainUid: capUid,
        captainNick: capNick,
        status: targetStatus,
        verifiedBy,
        nroOperacion
      });
    } catch (err) {
      showRegError(err.message || 'No se pudo completar la inscripción.');
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  function showRegistrationPassModal(info) {
    const box = document.getElementById('pass-modal-content');
    if (!box) return;

    const isConfirmed = info.status === 'confirmado';
    const waUrl = state.config.whatsappGroupUrl;

    box.innerHTML = `
      <div class="tournament-pass-card" style="${isConfirmed ? '' : 'border-color:var(--gold);'}">
        <div>
          <span class="badge ${isConfirmed ? 'badge-neon' : 'badge-gold'}">
            ${isConfirmed ? `${iconSvg('checkCircle',14)} CUPO OFICIAL CONFIRMADO` : `${iconSvg('clock',14)} COMPROBANTE EN REVISIÓN`}
          </span>
        </div>
        <h3 class="font-display" style="font-size:1.3rem;">
          ${isConfirmed ? '¡INSCRIPCIÓN CONFIRMADA AUTOMÁTICAMENTE!' : '¡INSCRIPCIÓN RECIBIDA EN REVISIÓN!'}
        </h3>
        <p style="font-size:0.86rem;color:var(--text-secondary);">
          ${isConfirmed
            ? 'Tu pase oficial para el torneo está activo. El ID y Contraseña de Sala aparecerán en tu pestaña "Mis Torneos".'
            : 'El Administrador verificará tu captura de pago en breve y habilitará tu acceso a la Bóveda de Sala.'}
        </p>

        <div class="pass-grid-meta">
          <div><span class="kpi-label">Torneo</span><div><strong>${escHtml(info.tournament.title)}</strong></div></div>
          <div><span class="kpi-label">Equipo / Jugador</span><div><strong>${info.teamTag ? `[${escHtml(info.teamTag)}] ` : ''}${escHtml(info.teamName)}</strong></div></div>
          <div><span class="kpi-label">UID Capitán</span><div class="font-mono">${escHtml(info.captainUid)}</div></div>
          <div><span class="kpi-label">Verificación</span><div class="font-mono">${escHtml(info.nroOperacion || (info.verifiedBy === 'gratis' ? 'TORNEO GRATIS' : 'COLA ADMIN'))}</div></div>
        </div>

        <div class="stack-btns">
          ${waUrl ? `
            <a href="${escHtml(waUrl)}" target="_blank" rel="noopener noreferrer" class="btn-whatsapp-neon w-full">
              <span>${iconSvg('message',14)} Unirse al Grupo Oficial de WhatsApp</span>
            </a>
          ` : ''}
          <button type="button" class="btn-primary w-full" id="pass-goto-my-tournaments">
            <span>Ir a Mis Torneos y Bóveda de Sala</span>
            ${iconSvg('arrowRight', 14)}
          </button>
          <button type="button" class="btn-outline w-full" data-close-modal="pass-success-modal">
            Cerrar
          </button>
        </div>
      </div>
    `;

    box.querySelector('#pass-goto-my-tournaments')?.addEventListener('click', () => {
      closeModal('pass-success-modal');
      switchPublicTab('my-tournaments');
    });
    box.querySelector('[data-close-modal]')?.addEventListener('click', () => closeModal('pass-success-modal'));

    openModal('pass-success-modal');
  }

  // ================= 12. PERFIL VINCULADO GOOGLE + PLANTILLA MI EQUIPO + MIS TORNEOS Y BÓVEDA =================
  function hasActiveTournamentRegistration(ffUid) {
    const clean = String(ffUid || '').trim();
    if (!clean) return false;
    return state.myRegistrations.some(r => {
      if (r.status === 'rechazado') return false;
      const t = state.tournaments.find(x => x.id === r.tournamentId);
      return Boolean(t && t.status !== 'finalizado');
    });
  }

  function populateProfileFormFromState() {
    const p = state.playerProfile;
    const fUid = document.getElementById('prof-uid');
    const fNick = document.getElementById('prof-nick');
    const fWa = document.getElementById('prof-whatsapp');
    const fReg = document.getElementById('prof-region');
    const fCountry = document.getElementById('prof-country');

    if (!p) {
      if (fUid && document.activeElement !== fUid) {
        fUid.value = '';
        fUid.readOnly = false;
        fUid.classList.remove('input-locked');
      }
      return;
    }

    const activeLock = hasActiveTournamentRegistration(p.uid);
    if (fUid) {
      if (document.activeElement !== fUid) fUid.value = p.uid || '';
      fUid.readOnly = activeLock;
      fUid.classList.toggle('input-locked', activeLock);
      fUid.title = activeLock
        ? 'UID fijado mientras participas en un torneo activo para garantizar seguridad del roster.'
        : 'UID de Free Fire vinculado a tu cuenta de Google';
    }
    if (fNick && document.activeElement !== fNick) fNick.value = p.nick || '';
    if (fWa && document.activeElement !== fWa) fWa.value = p.whatsapp || '';
    if (fReg && p.region && document.activeElement !== fReg) fReg.value = p.region;
    if (fCountry && p.country && document.activeElement !== fCountry) fCountry.value = p.country;
  }

  async function linkAndSaveGooglePlayerProfile({ ffUid, nick, whatsapp, region, country }, silent = false) {
    if (!firestoreDb) throw new Error('Sin conexión con Cloud Firestore.');
    if (!state.playerAuthUser) throw new Error('Inicia sesión con Google primero para vincular tu perfil.');

    const authUser = state.playerAuthUser;
    const authUid = authUser.uid;
    const cleanUid = String(ffUid || '').trim();
    const cleanNick = String(nick || '').trim();
    const cleanWa = String(whatsapp || '').trim();
    const cleanRegion = String(region || 'Sudamérica').trim();
    const cleanCountry = String(country || 'Perú').trim();

    if (!/^[0-9]{5,15}$/.test(cleanUid)) {
      throw new Error('Ingresa un UID numérico válido de Free Fire (5 a 15 dígitos).');
    }
    if (cleanNick.length < 2) {
      throw new Error('Ingresa tu Nick oficial en Free Fire.');
    }
    if (cleanWa.length < 6) {
      throw new Error('Ingresa un número de WhatsApp válido de contacto.');
    }
    if (!cleanCountry) {
      throw new Error('Indica tu país o región.');
    }

    const prevUid = String(state.playerProfile?.uid || state.userDoc?.ffUid || '').trim();
    if (prevUid && prevUid !== cleanUid && hasActiveTournamentRegistration(prevUid)) {
      throw new Error('No puedes cambiar tu UID de Free Fire mientras participas en un torneo activo. Espera a que finalice el torneo.');
    }

    // Pre-validación en colección users (si las reglas de lectura lo permiten)
    try {
      const dupUsersSnap = await firestoreDb.collection('users')
        .where('ffUid', '==', cleanUid)
        .limit(3)
        .get();
      const otherOwner = dupUsersSnap.docs.find(d => d.id !== authUid);
      if (otherOwner) {
        throw new Error('Este UID de Free Fire ya está vinculado a otra cuenta de Google en GOXCUP.');
      }
    } catch (qErr) {
      if (String(qErr?.message || '').includes('otra cuenta de Google')) {
        throw qErr;
      }
    }

    const nowIso = new Date().toISOString();
    const userRef = firestoreDb.collection('users').doc(authUid);
    const playerRef = firestoreDb.collection('players').doc(cleanUid);
    const prevPlayerRef = (prevUid && prevUid !== cleanUid)
      ? firestoreDb.collection('players').doc(prevUid)
      : null;

    let finalSavedRoster = state.userDoc?.savedRoster || null;

    await firestoreDb.runTransaction(async tx => {
      const playerSnap = await tx.get(playerRef);
      const userSnap = await tx.get(userRef);
      const prevPlayerSnap = prevPlayerRef ? await tx.get(prevPlayerRef) : null;

      if (playerSnap.exists) {
        const pData = playerSnap.data() || {};
        const existingOwner = String(pData.ownerAuthUid || '').trim();
        if (existingOwner && existingOwner !== authUid) {
          throw new Error('Este UID de Free Fire ya está vinculado a otra cuenta de Google en GOXCUP.');
        }
      }

      const existingStats = (playerSnap.exists && playerSnap.data()?.stats)
        ? playerSnap.data().stats
        : { tournamentsPlayed: 0, tournamentsWon: 0, totalKills: 0, totalBooyahs: 0, totalPoints: 0 };

      const uData = userSnap.exists ? (userSnap.data() || {}) : {};
      finalSavedRoster = uData.savedRoster !== undefined ? uData.savedRoster : finalSavedRoster;

      if (prevPlayerRef && prevPlayerSnap?.exists) {
        const prevOwner = String(prevPlayerSnap.data()?.ownerAuthUid || '').trim();
        if (prevOwner === authUid) {
          tx.set(prevPlayerRef, {
            ownerAuthUid: null,
            updatedAt: nowIso
          }, { merge: true });
        }
      }

      tx.set(userRef, {
        authUid,
        email: authUser.email || uData.email || '',
        displayName: authUser.displayName || uData.displayName || cleanNick,
        photoURL: authUser.photoURL || uData.photoURL || '',
        ffUid: cleanUid,
        nick: cleanNick,
        whatsapp: cleanWa,
        region: cleanRegion,
        country: cleanCountry,
        savedRoster: finalSavedRoster || null,
        createdAt: uData.createdAt || nowIso,
        updatedAt: nowIso
      }, { merge: true });

      tx.set(playerRef, {
        uid: cleanUid,
        ownerAuthUid: authUid,
        nick: cleanNick,
        whatsapp: cleanWa,
        region: cleanRegion,
        country: cleanCountry,
        stats: existingStats,
        updatedAt: nowIso
      }, { merge: true });
    });

    state.userDoc = {
      ...(state.userDoc || {}),
      authUid,
      email: authUser.email || '',
      displayName: authUser.displayName || cleanNick,
      photoURL: authUser.photoURL || '',
      ffUid: cleanUid,
      nick: cleanNick,
      whatsapp: cleanWa,
      region: cleanRegion,
      country: cleanCountry,
      savedRoster: finalSavedRoster || null,
      updatedAt: nowIso
    };

    state.playerProfile = {
      uid: cleanUid,
      nick: cleanNick,
      whatsapp: cleanWa,
      region: cleanRegion,
      country: cleanCountry
    };
    localStorage.setItem(STORAGE_KEYS.PLAYER_PROFILE, JSON.stringify(state.playerProfile));

    if (prevUid !== cleanUid || !state.unsubMyRegs) {
      subscribePlayerRealtime(cleanUid);
    }

    renderHeaderAuthUi();
    renderMyTournamentsTab();
    syncFcmTokenIfGranted();

    if (!silent) showToast(`Perfil vinculado correctamente al UID ${cleanUid}.`);
  }

  // Formulario Paso Único de Onboarding tras iniciar sesión con Google por primera vez
  document.getElementById('gom-profile-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const errBox = document.getElementById('gom-error-box');
    const submitBtn = document.getElementById('gom-submit-btn');
    errBox?.classList.add('view-hidden');

    const ffUid = String(document.getElementById('gom-ff-uid')?.value || '').trim();
    const nick = String(document.getElementById('gom-ff-nick')?.value || '').trim();
    const whatsapp = String(document.getElementById('gom-whatsapp')?.value || '').trim();
    const region = String(document.getElementById('gom-region')?.value || 'Sudamérica').trim();
    const country = String(document.getElementById('gom-country')?.value || 'Perú').trim();

    try {
      if (submitBtn) submitBtn.disabled = true;
      await linkAndSaveGooglePlayerProfile({ ffUid, nick, whatsapp, region, country }, false);
      closeModal('google-onboarding-modal');

      const pending = consumePendingPostLoginAction();
      if (pending?.type === 'register' && pending.tournamentId) {
        setTimeout(() => openRegistrationModal(pending.tournamentId), 120);
      } else if (pending?.type === 'my-tournaments') {
        switchPublicTab('my-tournaments');
      }
    } catch (err) {
      const msg = err.message || 'No se pudo vincular tu UID de Free Fire.';
      if (errBox) {
        errBox.textContent = msg;
        errBox.classList.remove('view-hidden');
      }
      showToast(msg, true);
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  // Formulario de edición de perfil en "Mis Torneos"
  document.getElementById('player-profile-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    if (!state.playerAuthUser) {
      void signInPlayerWithGoogle({ type: 'my-tournaments' });
      return;
    }
    const saveBtn = document.getElementById('prof-save-btn');
    const ffUid = String(document.getElementById('prof-uid')?.value || '').trim();
    const nick = String(document.getElementById('prof-nick')?.value || '').trim();
    const whatsapp = String(document.getElementById('prof-whatsapp')?.value || '').trim();
    const region = String(document.getElementById('prof-region')?.value || 'Sudamérica').trim();
    const country = String(document.getElementById('prof-country')?.value || 'Perú').trim();

    try {
      if (saveBtn) saveBtn.disabled = true;
      await linkAndSaveGooglePlayerProfile({ ffUid, nick, whatsapp, region, country }, false);
    } catch (err) {
      showToast(err.message || 'No se pudo actualizar tu perfil.', true);
      populateProfileFormFromState();
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  });

  // Plantilla "Mi Equipo Habitual" (1 Clic para Dúo / Escuadra)
  function populateSavedTeamForm(force = false) {
    const form = document.getElementById('saved-team-form');
    if (!form) return;
    if (!force && form.contains(document.activeElement)) return;

    const sr = state.userDoc?.savedRoster || {};
    const nameIn = document.getElementById('st-team-name');
    const tagIn = document.getElementById('st-team-tag');
    if (nameIn) nameIn.value = sr.teamName || '';
    if (tagIn) tagIn.value = sr.teamTag || '';

    const members = Array.isArray(sr.members) ? sr.members : [];
    form.querySelectorAll('[data-st-slot]').forEach(card => {
      const slotNum = Number(card.getAttribute('data-st-slot'));
      const found = members.find(m => Number(m.slot) === slotNum);
      const uIn = card.querySelector('.st-p-uid');
      const nIn = card.querySelector('.st-p-nick');
      const hint = card.querySelector('.st-p-hint');
      if (uIn) uIn.value = found?.uid || '';
      if (nIn) nIn.value = found?.nick || '';
      if (hint) hint.textContent = '';
    });
  }

  function renderSavedTeamSummaryBar() {
    const bar = document.getElementById('saved-team-summary-bar');
    const toggleLbl = document.getElementById('toggle-saved-team-label');
    const form = document.getElementById('saved-team-form');
    if (!bar) return;

    const sr = state.userDoc?.savedRoster;
    const isFormOpen = form && !form.classList.contains('view-hidden');

    if (!hasSavedRosterData(sr)) {
      if (toggleLbl) toggleLbl.textContent = isFormOpen ? 'Ocultar Editor' : 'Configurar Mi Equipo';
      bar.innerHTML = `
        <span style="color:var(--text-secondary);font-size:0.83rem;">
          Aún no tienes una plantilla de equipo guardada. Configúrala aquí o deja marcada la casilla al inscribirte en Dúo o Escuadra.
        </span>
      `;
      return;
    }

    if (toggleLbl) toggleLbl.textContent = isFormOpen ? 'Ocultar Editor' : 'Editar Mi Equipo';
    const members = Array.isArray(sr.members) ? sr.members.filter(m => m?.uid && m?.nick) : [];
    const teamTitle = `${sr.teamTag ? `[${escHtml(sr.teamTag)}] ` : ''}${escHtml(sr.teamName || 'Nombre automático por torneo')}`;
    const membersBadges = members.length > 0
      ? members.map(m => `
          <span class="badge ${Number(m.slot) === 5 ? 'badge-gold' : ''}" style="font-size:0.74rem;">
            ${Number(m.slot) === 5 ? 'SUP' : `J${Number(m.slot)}`}: ${escHtml(m.nick)} (<code class="font-mono">${escHtml(m.uid)}</code>)
          </span>
        `).join('')
      : `<span style="color:var(--text-secondary);font-size:0.8rem;">Sin compañeros fijos aún</span>`;

    bar.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:6px;width:100%;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <span>${iconSvg('checkCircle', 14)} Equipo guardado: <strong>${teamTitle}</strong></span>
          <span class="badge badge-neon">Listo en 1 clic</span>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;">${membersBadges}</div>
      </div>
    `;
  }

  async function saveHabitualTeamTemplate(draft, silent = false) {
    if (!firestoreDb || !state.playerAuthUser) {
      throw new Error('Inicia sesión con Google para guardar tu plantilla de equipo.');
    }

    const cleanName = String(draft?.teamName || '').trim();
    const cleanTag = String(draft?.teamTag || '').trim().toUpperCase();
    const rawMembers = Array.isArray(draft?.members) ? draft.members : [];
    const capUid = String(state.playerProfile?.uid || state.userDoc?.ffUid || '').trim();

    const cleanMembers = [];
    const seenUids = new Set();

    for (const m of rawMembers) {
      const slot = Number(m.slot || 2);
      const u = String(m.uid || '').trim();
      const n = String(m.nick || '').trim();
      if (!u && !n) continue;
      if (!u || !n) {
        throw new Error(`Completa tanto el UID como el Nick del Compañero ${slot}.`);
      }
      if (!/^[0-9]{5,15}$/.test(u)) {
        throw new Error(`El UID del Compañero ${slot} debe tener entre 5 y 15 dígitos numéricos.`);
      }
      if (capUid && u === capUid) {
        throw new Error(`No incluyas tu propio UID de Capitán (${capUid}) en las casillas de compañeros.`);
      }
      if (seenUids.has(u)) {
        throw new Error(`El UID ${u} está repetido en tu plantilla de equipo.`);
      }
      seenUids.add(u);
      cleanMembers.push({
        slot,
        uid: u,
        nick: n,
        role: slot === 5 ? 'suplente' : 'titular'
      });
    }

    cleanMembers.sort((a, b) => a.slot - b.slot);
    const nowIso = new Date().toISOString();
    const savedRoster = (!cleanName && !cleanTag && cleanMembers.length === 0)
      ? null
      : {
          teamName: cleanName,
          teamTag: cleanTag,
          members: cleanMembers,
          updatedAt: nowIso
        };

    await firestoreDb.collection('users').doc(state.playerAuthUser.uid).set({
      authUid: state.playerAuthUser.uid,
      email: state.playerAuthUser.email || '',
      savedRoster,
      updatedAt: nowIso
    }, { merge: true });

    state.userDoc = {
      ...(state.userDoc || {}),
      savedRoster,
      updatedAt: nowIso
    };

    renderSavedTeamSummaryBar();
    populateSavedTeamForm(true);

    if (!silent) {
      showToast(savedRoster ? '¡Plantilla "Mi Equipo" guardada para tus próximas inscripciones!' : 'Plantilla de equipo vaciada.');
    }
  }

  document.getElementById('toggle-saved-team-editor-btn')?.addEventListener('click', () => {
    const form = document.getElementById('saved-team-form');
    if (!form) return;
    const willOpen = form.classList.contains('view-hidden');
    if (willOpen) populateSavedTeamForm(true);
    form.classList.toggle('view-hidden', !willOpen);
    renderSavedTeamSummaryBar();
  });

  document.getElementById('st-clear-btn')?.addEventListener('click', async () => {
    try {
      await saveHabitualTeamTemplate({ teamName: '', teamTag: '', members: [] }, false);
      document.getElementById('saved-team-form')?.classList.add('view-hidden');
      renderSavedTeamSummaryBar();
    } catch (err) {
      showToast(err.message || 'No se pudo vaciar la plantilla.', true);
    }
  });

  document.getElementById('saved-team-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const saveBtn = document.getElementById('st-save-btn');
    const teamName = String(document.getElementById('st-team-name')?.value || '').trim();
    const teamTag = String(document.getElementById('st-team-tag')?.value || '').trim().toUpperCase();

    const members = [];
    document.querySelectorAll('#st-members-container [data-st-slot]').forEach(card => {
      const slot = Number(card.getAttribute('data-st-slot'));
      const uid = String(card.querySelector('.st-p-uid')?.value || '').trim();
      const nick = String(card.querySelector('.st-p-nick')?.value || '').trim();
      if (uid || nick) {
        members.push({ slot, uid, nick });
      }
    });

    try {
      if (saveBtn) saveBtn.disabled = true;
      await saveHabitualTeamTemplate({ teamName, teamTag, members }, false);
      document.getElementById('saved-team-form')?.classList.add('view-hidden');
      renderSavedTeamSummaryBar();
    } catch (err) {
      showToast(err.message || 'Revisa los datos de tu plantilla de equipo.', true);
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  });

  function updateVaultLiveDot() {
    const hasOpenVault = state.myRegistrations.some(r => {
      if (r.status !== 'confirmado') return false;
      const t = state.tournaments.find(x => x.id === r.tournamentId);
      return t && t.status !== 'finalizado' && t.roomVault?.visible && t.roomVault?.roomId;
    });
    document.getElementById('nav-vault-dot')?.classList.toggle('view-hidden', !hasOpenVault);
    document.getElementById('mob-vault-dot')?.classList.toggle('view-hidden', !hasOpenVault);
  }

  function renderMyTournamentsTab() {
    const authGate = document.getElementById('my-tournaments-auth-gate');
    const authedContent = document.getElementById('my-tournaments-authed-content');
    const googleBar = document.getElementById('profile-google-account-bar');

    updateVaultLiveDot();

    // Si el jugador no ha iniciado sesión con Google, mostrar gate de autenticación
    if (!state.playerAuthUser) {
      authGate?.classList.remove('view-hidden');
      authedContent?.classList.add('view-hidden');
      return;
    }

    authGate?.classList.add('view-hidden');
    authedContent?.classList.remove('view-hidden');

    const u = state.playerAuthUser;
    const myUid = state.playerProfile?.uid || '';
    const photo = state.userDoc?.photoURL || u.photoURL || 'assets/goxcup-icon-512.png';

    if (googleBar) {
      googleBar.innerHTML = `
        <div class="google-account-user">
          <img src="${escHtml(photo)}" alt="Google" class="google-account-avatar" referrerpolicy="no-referrer" onerror="this.src='assets/goxcup-icon-512.png'" />
          <div class="google-account-meta">
            <strong>${escHtml(u.displayName || state.playerProfile?.nick || 'Jugador GOXCUP')}</strong>
            <span>${escHtml(u.email || '')}</span>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span class="badge ${myUid ? 'badge-neon' : 'badge-gold'}">
            ${myUid ? `${iconSvg('lock', 12)} UID ${escHtml(myUid)}` : 'Falta vincular UID'}
          </span>
          <button type="button" class="btn-outline btn-xs" id="profile-google-logout-btn">
            ${iconSvg('logout', 13)}
            <span>Cerrar sesión</span>
          </button>
        </div>
      `;
      googleBar.querySelector('#profile-google-logout-btn')?.addEventListener('click', () => {
        void signOutPlayerGoogle();
      });
    }

    populateProfileFormFromState();
    renderSavedTeamSummaryBar();
    populateSavedTeamForm(false);

    const banner = document.getElementById('profile-linked-banner');
    const activeBox = document.getElementById('my-active-registrations');
    const historyBox = document.getElementById('my-history-registrations');
    if (!activeBox || !historyBox) return;

    if (!myUid) {
      banner?.classList.add('view-hidden');
      document.getElementById('pstat-played').textContent = '0';
      document.getElementById('pstat-won').textContent = '0';
      document.getElementById('pstat-kills').textContent = '0';
      document.getElementById('pstat-booyahs').textContent = '0';
      document.getElementById('pstat-points').textContent = '0';
      activeBox.innerHTML = `<div class="empty-state"><h4>Completa tu UID de Free Fire arriba</h4><p>Tu UID quedará protegido en tu cuenta de Google y desbloqueará tus inscripciones, estadísticas y la Bóveda de Sala.</p></div>`;
      historyBox.innerHTML = `<div class="empty-state"><p>Sin historial disponible hasta vincular tu UID.</p></div>`;
      return;
    }

    const activeUidLock = hasActiveTournamentRegistration(myUid);
    if (banner) {
      banner.innerHTML = `
        <span>
          ${iconSvg('checkCircle', 14)} Perfil oficial vinculado: <strong>${escHtml(state.playerProfile.nick)}</strong> (<code class="font-mono">UID: ${escHtml(myUid)}</code>)
          ${activeUidLock ? ` • <span style="color:var(--gold);">UID protegido durante torneo activo</span>` : ''}
        </span>
      `;
      banner.classList.remove('view-hidden');
    }

    // Calcular estadísticas combinando stats en Firestore o cálculo directo desde torneos finalizados
    let calcStats = { played: 0, won: 0, kills: 0, booyahs: 0, points: 0 };
    state.myRegistrations.forEach(reg => {
      if (reg.status !== 'confirmado') return;
      const t = state.tournaments.find(x => x.id === reg.tournamentId);
      if (!t || t.status !== 'finalizado') return;
      calcStats.played += 1;
      const lb = Array.isArray(t.leaderboard) ? t.leaderboard : [];
      const idx = lb.findIndex(row => row.regId === reg.id || (Array.isArray(row.playerUids) && row.playerUids.includes(myUid)));
      if (idx !== -1) {
        if (idx === 0 && (lb[0].totalPoints > 0 || (t.rounds || []).length > 0)) calcStats.won += 1;
        calcStats.kills += Number(lb[idx].kills || 0);
        calcStats.booyahs += Number(lb[idx].booyahs || 0);
        calcStats.points += Number(lb[idx].totalPoints || 0);
      }
    });

    const cs = state.playerCloudStats;
    const dispPlayed = Math.max(Number(cs?.tournamentsPlayed || 0), calcStats.played);
    const dispWon = Math.max(Number(cs?.tournamentsWon || 0), calcStats.won);
    const dispKills = Math.max(Number(cs?.totalKills || 0), calcStats.kills);
    const dispBooyahs = Math.max(Number(cs?.totalBooyahs || 0), calcStats.booyahs);
    const dispPoints = Math.max(Number(cs?.totalPoints || 0), calcStats.points);

    document.getElementById('pstat-played').textContent = dispPlayed;
    document.getElementById('pstat-won').textContent = dispWon;
    document.getElementById('pstat-kills').textContent = dispKills;
    document.getElementById('pstat-booyahs').textContent = dispBooyahs;
    document.getElementById('pstat-points').textContent = dispPoints;

    // Separar activos vs finalizados
    const activeRegs = [];
    const historyRegs = [];

    state.myRegistrations.forEach(reg => {
      const t = state.tournaments.find(x => x.id === reg.tournamentId);
      if (t && t.status === 'finalizado') {
        historyRegs.push({ reg, t });
      } else {
        activeRegs.push({ reg, t });
      }
    });

    // Renderizar Torneos Activos + Bóveda de Sala
    if (activeRegs.length === 0) {
      activeBox.innerHTML = `<div class="empty-state"><h4>No tienes torneos activos en este momento</h4><p>Ve a la pestaña Torneos para inscribirte junto a tu escuadra.</p></div>`;
    } else {
      activeBox.innerHTML = activeRegs.map(({ reg, t }) => {
        const title = t?.title || reg.tournamentTitle || 'Torneo GOXCUP';
        const vault = t?.roomVault || {};
        let statusPill = `<span class="badge badge-neon">${iconSvg('checkCircle',13)} CUPO CONFIRMADO</span>`;
        if (reg.status === 'pendiente_revision') statusPill = `<span class="badge badge-gold">${iconSvg('clock',13)} PAGO EN REVISIÓN</span>`;
        if (reg.status === 'rechazado') statusPill = `<span class="badge badge-red">${iconSvg('x',13)} RECHAZADO</span>`;

        let vaultHtml = '';
        if (reg.status === 'confirmado') {
          if (vault.visible && vault.roomId) {
            vaultHtml = `
              <div class="room-vault-unlocked">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                  <strong class="font-display text-neon">${iconSvg('lockOpen',14)} BÓVEDA DE SALA HABILITADA</strong>
                  <span class="badge badge-neon">${escHtml(vault.mapName || 'Sala Oficial')}</span>
                </div>
                <div class="vault-credentials-grid">
                  <div class="vault-cred-item">
                    <div class="vault-cred-meta">
                      <span>ID de Sala</span>
                      <strong>${escHtml(vault.roomId)}</strong>
                    </div>
                    <button type="button" class="copy-chip-btn" data-copy-val="${escHtml(vault.roomId)}" data-copy-lbl="ID de Sala copiado">Copiar</button>
                  </div>
                  <div class="vault-cred-item">
                    <div class="vault-cred-meta">
                      <span>Contraseña</span>
                      <strong>${escHtml(vault.roomPassword || 'Sin clave')}</strong>
                    </div>
                    <button type="button" class="copy-chip-btn" data-copy-val="${escHtml(vault.roomPassword || '')}" data-copy-lbl="Contraseña copiada">Copiar</button>
                  </div>
                </div>
                ${vault.note ? `<div style="font-size:0.8rem;color:var(--text-secondary);">${iconSvg('pin',13)} ${escHtml(vault.note)}</div>` : ''}
              </div>
            `;
          } else {
            vaultHtml = `
              <div class="room-vault-locked">
                ${iconSvg('lock',14)} <strong>Bóveda de Sala Protegida:</strong> El ID y Contraseña aparecerán aquí automáticamente apenas el Admin habilite la sala.
              </div>
            `;
          }
        } else if (reg.status === 'pendiente_revision') {
          vaultHtml = `
            <div class="room-vault-locked" style="border-color:var(--gold);">
              ${iconSvg('clock',14)} <strong>Comprobante en revisión:</strong> Tu pago está siendo verificado por el Administrador. La Bóveda de Sala se desbloqueará al aprobarse tu cupo.
            </div>
          `;
        } else {
          vaultHtml = `
            <div class="alert-box alert-red">
              Tu comprobante fue rechazado. Si aún quedan cupos disponibles, verifica tu pago y vuelve a inscribirte.
            </div>
          `;
        }

        const rosterList = Array.isArray(reg.rosterSnapshot) && reg.rosterSnapshot.length
          ? reg.rosterSnapshot
          : (Array.isArray(reg.players) ? reg.players : []);
        const rosterChipsHtml = rosterList.length > 0 ? `
          <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px;">
            ${rosterList.map(p => `
              <span class="badge ${p.role === 'suplente' ? 'badge-gold' : ''}" style="font-size:0.73rem;">
                ${p.role === 'capitan' ? 'CAP' : (p.role === 'suplente' ? 'SUP' : 'TIT')}: ${escHtml(p.nick)} (<code class="font-mono">${escHtml(p.uid)}</code>)
              </span>
            `).join('')}
          </div>
        ` : '';
        const canSaveAsTemplate = reg.mode !== 'Solo' && reg.captainUid === myUid && rosterList.length > 1;

        return `
          <div class="my-reg-card">
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;align-items:center;">
              ${statusPill}
              <span class="font-mono" style="font-size:0.78rem;color:var(--text-secondary);">${escHtml(formatDateTime(t?.startAt))}</span>
            </div>
            <div>
              <h4 class="font-display" style="font-size:1.1rem;">${escHtml(title)}</h4>
              <div style="font-size:0.84rem;color:var(--text-secondary);">
                Equipo: <strong>${reg.teamTag ? `[${escHtml(reg.teamTag)}] ` : ''}${escHtml(reg.teamName)}</strong> • Modalidad: ${escHtml(reg.mode)}
              </div>
              ${rosterChipsHtml}
            </div>
            ${vaultHtml}
            <div style="display:flex;flex-wrap:wrap;gap:8px;">
              ${t ? `<button type="button" class="btn-outline" style="flex:1 1 200px;" data-open-detail-my="${escHtml(t.id)}">Ver Tabla en Vivo y Reglas</button>` : ''}
              ${canSaveAsTemplate ? `<button type="button" class="btn-outline btn-xs" data-save-reg-roster="${escHtml(reg.id)}">${iconSvg('users', 13)} <span>Guardar en Mi Equipo</span></button>` : ''}
            </div>
          </div>
        `;
      }).join('');

      activeBox.querySelectorAll('[data-copy-val]').forEach(btn => {
        btn.addEventListener('click', () => copyToClipboard(btn.getAttribute('data-copy-val'), btn.getAttribute('data-copy-lbl')));
      });
      activeBox.querySelectorAll('[data-open-detail-my]').forEach(btn => {
        btn.addEventListener('click', () => openTournamentDetailModal(btn.getAttribute('data-open-detail-my'), 'leaderboard'));
      });
      activeBox.querySelectorAll('[data-save-reg-roster]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const rId = btn.getAttribute('data-save-reg-roster');
          const foundReg = state.myRegistrations.find(x => x.id === rId);
          if (!foundReg) return;
          const rPlayers = (Array.isArray(foundReg.players) ? foundReg.players : []).filter(p => p.uid !== myUid);
          let nextTitularSlot = 2;
          const draftMembers = rPlayers.map(p => {
            const slot = p.role === 'suplente' ? 5 : nextTitularSlot++;
            return { slot, uid: p.uid, nick: p.nick, role: p.role };
          });
          try {
            await saveHabitualTeamTemplate({
              teamName: foundReg.teamNameAutoAssigned ? '' : (foundReg.teamName || ''),
              teamTag: foundReg.teamTag || '',
              members: draftMembers
            }, false);
          } catch (err) {
            showToast(err.message || 'No se pudo guardar el equipo.', true);
          }
        });
      });
    }

    // Renderizar Historial de Torneos Finalizados
    if (historyRegs.length === 0) {
      historyBox.innerHTML = `<div class="empty-state"><p>Aún no tienes torneos finalizados en tu historial.</p></div>`;
    } else {
      historyBox.innerHTML = historyRegs.map(({ reg, t }) => {
        const lb = Array.isArray(t?.leaderboard) ? t.leaderboard : [];
        const idx = lb.findIndex(r => r.regId === reg.id || (Array.isArray(r.playerUids) && r.playerUids.includes(myUid)));
        const rank = idx !== -1 ? idx + 1 : null;
        const row = idx !== -1 ? lb[idx] : null;
        const prizes = Array.isArray(t?.prizesBreakdown) ? t.prizesBreakdown : [];
        const prizeWon = rank && prizes[rank - 1] ? prizes[rank - 1].prize : null;

        return `
          <div class="my-reg-card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <span class="badge ${rank === 1 ? 'badge-gold' : ''}">
                ${rank ? `PUESTO FINAL #${rank}` : 'FINALIZADO'}
              </span>
              ${prizeWon && rank <= prizes.length ? `<span class="badge badge-gold">${iconSvg('trophy',13)} Premio: ${escHtml(prizeWon)}</span>` : ''}
            </div>
            <h4 class="font-display">${escHtml(t?.title || reg.tournamentTitle)}</h4>
            <div style="font-size:0.84rem;color:var(--text-secondary);">
              Equipo: <strong>${reg.teamTag ? `[${escHtml(reg.teamTag)}] ` : ''}${escHtml(reg.teamName)}</strong>
              ${row ? ` • Kills: <strong class="font-mono">${row.kills}</strong> • Booyahs: <strong class="font-mono">${row.booyahs}</strong> • Total: <strong class="font-mono text-neon">${row.totalPoints} pts</strong>` : ''}
            </div>
            ${t ? `<button type="button" class="btn-outline btn-xs" data-open-hist-lb="${escHtml(t.id)}" style="align-self:flex-start;">Ver Tabla Final</button>` : ''}
          </div>
        `;
      }).join('');

      historyBox.querySelectorAll('[data-open-hist-lb]').forEach(btn => {
        btn.addEventListener('click', () => openTournamentDetailModal(btn.getAttribute('data-open-hist-lb'), 'leaderboard'));
      });
    }
  }

  // ================= 13. RANKING GENERAL (LIGA GOXCUP) =================
  document.querySelectorAll('[data-ranking-view]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.rankingViewMode = btn.getAttribute('data-ranking-view');
      document.querySelectorAll('[data-ranking-view]').forEach(b => b.classList.toggle('active', b === btn));
      renderGlobalRanking();
    });
  });

  function renderGlobalRanking() {
    const podiumEl = document.getElementById('global-ranking-podium');
    const tbody = document.getElementById('global-ranking-tbody');
    const colEntity = document.getElementById('ranking-col-entity');
    if (!podiumEl || !tbody) return;

    let rows = [];

    if (state.rankingViewMode === 'players') {
      if (colEntity) colEntity.textContent = 'Jugador / UID';
      rows = state.playersRanking
        .map(p => ({
          name: p.nick || `Jugador ${p.uid}`,
          sub: `UID: ${p.uid || p.id}`,
          played: Number(p.stats?.tournamentsPlayed || 0),
          won: Number(p.stats?.tournamentsWon || 0),
          booyahs: Number(p.stats?.totalBooyahs || 0),
          kills: Number(p.stats?.totalKills || 0),
          points: Number(p.stats?.totalPoints || 0)
        }))
        .filter(r => r.points > 0 || r.played > 0 || r.kills > 0)
        .sort((a, b) => b.points - a.points || b.won - a.won || b.booyahs - a.booyahs || b.kills - a.kills);
    } else {
      if (colEntity) colEntity.textContent = 'Equipo / Clan';
      const teamMap = new Map();
      const finishedOrLive = state.tournaments.filter(t => t.status === 'finalizado' || t.status === 'en_curso');
      finishedOrLive.forEach(t => {
        const lb = Array.isArray(t.leaderboard) ? t.leaderboard : [];
        lb.forEach((entry, idx) => {
          const key = (entry.teamTag || entry.teamName || '').trim().toUpperCase();
          if (!key) return;
          if (!teamMap.has(key)) {
            teamMap.set(key, {
              name: entry.teamName || key,
              sub: entry.teamTag ? `TAG [${entry.teamTag}]` : (t.mode || 'Equipo'),
              played: 0,
              won: 0,
              booyahs: 0,
              kills: 0,
              points: 0
            });
          }
          const item = teamMap.get(key);
          item.played += 1;
          if (t.status === 'finalizado' && idx === 0 && entry.totalPoints > 0) item.won += 1;
          item.booyahs += Number(entry.booyahs || 0);
          item.kills += Number(entry.kills || 0);
          item.points += Number(entry.totalPoints || 0);
        });
      });
      rows = Array.from(teamMap.values())
        .filter(r => r.points > 0 || r.kills > 0)
        .sort((a, b) => b.points - a.points || b.won - a.won || b.booyahs - a.booyahs || b.kills - a.kills);
    }

    if (rows.length === 0) {
      podiumEl.innerHTML = '';
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:28px;color:var(--text-secondary);">La clasificación general de la Liga GOXCUP se actualizará automáticamente conforme finalicen los torneos oficiales.</td></tr>`;
      return;
    }

    const top3 = rows.slice(0, 3);
    const medals = [`${iconSvg('medal',14)} TOP 1 LIGA`, `${iconSvg('medal',14)} TOP 2 LIGA`, `${iconSvg('medal',14)} TOP 3 LIGA`];
    podiumEl.innerHTML = top3.map((r, i) => `
      <div class="podium-card podium-${i + 1}">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span class="badge ${i === 0 ? 'badge-gold' : ''}">${medals[i]}</span>
          <span class="font-mono" style="font-size:0.76rem;color:var(--text-muted);">${escHtml(r.sub)}</span>
        </div>
        <strong class="font-display" style="font-size:1.22rem;">${escHtml(r.name)}</strong>
        <div style="display:flex;justify-content:space-between;font-size:0.82rem;color:var(--text-secondary);">
          <span>${iconSvg('trophy',13)} ${r.won} Ganados • ${iconSvg('skull',13)} ${r.kills} Kills</span>
          <strong class="font-mono text-neon">${r.points} PTS</strong>
        </div>
      </div>
    `).join('');

    tbody.innerHTML = rows.map((r, idx) => {
      const rank = idx + 1;
      return `
        <tr class="${rank <= 3 ? `rank-row-${rank}` : ''}">
          <td><span class="rank-pill ${rank <= 3 ? `top-${rank}` : ''}">${rank}</span></td>
          <td>
            <strong>${escHtml(r.name)}</strong>
            <div class="font-mono" style="font-size:0.74rem;color:var(--text-muted);">${escHtml(r.sub)}</div>
          </td>
          <td class="font-mono">${r.played}</td>
          <td class="font-mono">${r.won}</td>
          <td class="font-mono">${r.booyahs}</td>
          <td class="font-mono">${r.kills}</td>
          <td class="font-mono text-neon"><strong>${r.points}</strong></td>
        </tr>
      `;
    }).join('');
  }

  // ================= 14. PANEL DE ADMINISTRACIÓN: RESUMEN Y TORNEOS =================
  function renderAdminAll() {
    renderAdminOverview();
    renderAdminTournamentsList();
    populateAdminTournamentDropdowns();
    renderAdminRegistrations();
    populateAdminGlobalSettingsForm();
    populateAdminSecretsForm();
    updateAiModeIndicator();
  }

  function renderAdminOverview() {
    if (!state.adminUser) return;

    const activeTournaments = state.tournaments.filter(t => t.status !== 'finalizado');
    const confirmedRegs = state.adminRegistrations.filter(r => r.status === 'confirmado');
    const pendingRegs = state.adminRegistrations.filter(r => r.status === 'pendiente_revision');

    let revPen = 0;
    let revUsd = 0;
    confirmedRegs.forEach(r => {
      const amt = Number(r.entryFeePaid || 0);
      if (amt > 0) {
        if (r.currency === 'USD') revUsd += amt;
        else revPen += amt;
      }
    });

    const uniqueUids = new Set();
    state.playersRanking.forEach(p => uniqueUids.add(p.uid || p.id));
    state.adminRegistrations.forEach(r => (r.playerUids || []).forEach(u => uniqueUids.add(u)));

    document.getElementById('akpi-active-tournaments').textContent = activeTournaments.length;
    document.getElementById('akpi-confirmed-regs').textContent = confirmedRegs.length;
    document.getElementById('akpi-pending-regs').textContent = pendingRegs.length;
    document.getElementById('akpi-revenue').textContent = revUsd > 0
      ? `S/ ${revPen.toFixed(2)} + $${revUsd.toFixed(2)}`
      : `S/ ${revPen.toFixed(2)}`;
    document.getElementById('akpi-players-count').textContent = uniqueUids.size;

    const badge = document.getElementById('admin-pending-badge');
    if (badge) {
      badge.textContent = pendingRegs.length;
      badge.classList.toggle('view-hidden', pendingRegs.length === 0);
    }

    // Cola rápida pendientes
    const pendingList = document.getElementById('admin-overview-pending-list');
    if (pendingList) {
      if (pendingRegs.length === 0) {
        pendingList.innerHTML = `<p style="color:var(--text-secondary);font-size:0.84rem;">${iconSvg('checkCircle',14)} No hay pagos pendientes de revisión en este momento.</p>`;
      } else {
        pendingList.innerHTML = pendingRegs.slice(0, 5).map(r => `
          <div class="admin-t-item" style="padding:10px 12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <div>
                <strong>${r.teamTag ? `[${escHtml(r.teamTag)}] ` : ''}${escHtml(r.teamName)}</strong>
                <div style="font-size:0.76rem;color:var(--text-secondary);">${escHtml(r.tournamentTitle)} • OP: <code class="font-mono">${escHtml(r.nroOperacion || 'S/N')}</code></div>
              </div>
              <div style="display:flex;gap:6px;">
                <button type="button" class="btn-primary btn-xs" data-quick-approve="${escHtml(r.id)}">Aprobar</button>
              </div>
            </div>
          </div>
        `).join('');
        pendingList.querySelectorAll('[data-quick-approve]').forEach(btn => {
          btn.addEventListener('click', () => approveRegistration(btn.getAttribute('data-quick-approve')));
        });
      }
    }

    // Estado bóvedas de sala
    const vaultList = document.getElementById('admin-overview-vault-list');
    if (vaultList) {
      if (activeTournaments.length === 0) {
        vaultList.innerHTML = `<p style="color:var(--text-secondary);font-size:0.84rem;">No hay torneos activos.</p>`;
      } else {
        vaultList.innerHTML = activeTournaments.slice(0, 5).map(t => {
          const v = t.roomVault || {};
          return `
            <div class="admin-t-item" style="padding:10px 12px;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                <div>
                  <strong>${escHtml(t.title)}</strong>
                  <div class="font-mono" style="font-size:0.76rem;color:var(--text-secondary);">
                    ${v.roomId ? `ID: ${escHtml(v.roomId)} • ${v.visible ? `${iconSvg('eye',13)} Visible` : `${iconSvg('lock',13)} Oculta`}` : 'Sala aún sin configurar'}
                  </div>
                </div>
                <button type="button" class="btn-outline btn-xs" data-open-vault="${escHtml(t.id)}">Configurar Sala</button>
              </div>
            </div>
          `;
        }).join('');
        vaultList.querySelectorAll('[data-open-vault]').forEach(btn => {
          btn.addEventListener('click', () => openAdminVaultModal(btn.getAttribute('data-open-vault')));
        });
      }
    }
  }

  // Formulario Admin Crear/Editar Torneo
  function renderTournamentFormScoringInputs(scoring = OFFICIAL_FF_SCORING) {
    const killInput = document.getElementById('tf-kill-points');
    const grid = document.getElementById('tf-placement-grid');
    if (killInput) killInput.value = Number(scoring?.killPoints ?? 1);
    if (!grid) return;

    const pp = scoring?.placementPoints || OFFICIAL_FF_SCORING.placementPoints;
    const bonusToggle = document.getElementById('tf-most-kills-bonus-enabled');
    const bonusInput = document.getElementById('tf-most-kills-bonus-points');
    if (bonusToggle) bonusToggle.checked = Boolean(scoring?.mostKillsBonusEnabled);
    if (bonusInput) bonusInput.value = Number(scoring?.mostKillsBonusPoints ?? 3);
    const cells = [];
    for (let pos = 1; pos <= 24; pos++) {
      cells.push(`
        <label class="placement-cell">
          <span>#${pos}</span>
          <input type="number" data-place-pos="${pos}" value="${Number(pp[pos] ?? 0)}" min="0" max="100" />
        </label>
      `);
    }
    grid.innerHTML = cells.join('');
  }

  function renderTournamentFormPrizes() {
    const list = document.getElementById('tf-prizes-list');
    if (!list) return;
    list.innerHTML = state.adminPrizesDraft.map((p, idx) => `
      <div class="prize-row-item">
        <input type="text" class="input-field prize-place-in" data-idx="${idx}" value="${escHtml(p.place)}" placeholder="Ej: 1er Lugar" />
        <input type="text" class="input-field prize-val-in" data-idx="${idx}" value="${escHtml(p.prize)}" placeholder="Ej: S/ 150.00" />
        <button type="button" class="btn-danger-outline btn-xs" data-del-prize="${idx}">${iconSvg('x',12)}</button>
      </div>
    `).join('');

    list.querySelectorAll('.prize-place-in').forEach(inp => {
      inp.addEventListener('input', e => {
        state.adminPrizesDraft[Number(inp.dataset.idx)].place = e.target.value;
      });
    });
    list.querySelectorAll('.prize-val-in').forEach(inp => {
      inp.addEventListener('input', e => {
        state.adminPrizesDraft[Number(inp.dataset.idx)].prize = e.target.value;
      });
    });
    list.querySelectorAll('[data-del-prize]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.adminPrizesDraft.splice(Number(btn.getAttribute('data-del-prize')), 1);
        renderTournamentFormPrizes();
      });
    });
  }

  function resetTournamentForm() {
    document.getElementById('tf-id').value = '';
    document.getElementById('tournament-form-title').textContent = 'Crear Nuevo Torneo';
    document.getElementById('tf-submit-btn').innerHTML = `<span>Guardar y Publicar Torneo</span>`;
    document.getElementById('tf-title').value = '';
    document.getElementById('tf-mode').value = 'Escuadra';
    document.getElementById('tf-platform').value = 'Móvil';
    document.getElementById('tf-matches-count').value = '3';
    document.getElementById('tf-region').value = 'Sudamérica';
    document.getElementById('tf-max-slots').value = '12';
    document.getElementById('tf-entry-fee').value = '0';
    document.getElementById('tf-currency').value = state.config.defaultCurrency || 'S/';
    document.getElementById('tf-start-at').value = toDatetimeLocalValue();
    document.getElementById('tf-status').value = 'abierto';
    document.getElementById('tf-banner-url').value = '';
    document.getElementById('tf-prize-pool').value = '';
    document.getElementById('tf-rules').value = DEFAULT_FF_RULES;
    document.getElementById('tf-pinned').checked = false;
    const notifyPushEl = document.getElementById('tf-notify-push');
    if (notifyPushEl) notifyPushEl.checked = true;
    document.getElementById('tf-notify-push-wrap')?.classList.remove('view-hidden');

    state.adminPrizesDraft = [
      { place: '1er Lugar', prize: 'S/ 150.00' },
      { place: '2do Lugar', prize: 'S/ 80.00' },
      { place: '3er Lugar', prize: 'S/ 40.00' }
    ];
    renderTournamentFormPrizes();
    renderTournamentFormScoringInputs(OFFICIAL_FF_SCORING);
    }

    function normalizeOneDecimalPoints(rawVal, fallback = 1) {
    const num = Number(String(rawVal ?? '').replace(',', '.').trim());
    if (!Number.isFinite(num) || num < 0) return fallback;
    const clamped = Math.min(20, num);
    return Math.floor(clamped * 10 + 1e-9) / 10;
  }

  resetTournamentForm();

  const killPointsInput = document.getElementById('tf-kill-points');
  killPointsInput?.addEventListener('blur', e => {
    const cleanVal = normalizeOneDecimalPoints(e.target.value, 1);
    e.target.value = String(cleanVal);
  });
  
  document.getElementById('tf-mode')?.addEventListener('change', e => {
    const idVal = document.getElementById('tf-id')?.value;
    if (idVal) return;
    const slotsIn = document.getElementById('tf-max-slots');
    if (!slotsIn) return;
    if (e.target.value === 'Solo') slotsIn.value = '48';
    else if (e.target.value === 'Dúo') slotsIn.value = '24';
    else slotsIn.value = '12';
  });

  document.getElementById('tf-add-prize-btn')?.addEventListener('click', () => {
    state.adminPrizesDraft.push({ place: `${state.adminPrizesDraft.length + 1}to Lugar`, prize: '' });
    renderTournamentFormPrizes();
  });

  document.getElementById('tf-preset-ff-btn')?.addEventListener('click', () => {
    renderTournamentFormScoringInputs(OFFICIAL_FF_SCORING);
    showToast('Tabla de puntos Oficial Free Fire cargada.');
  });

  document.getElementById('tf-preset-rules-btn')?.addEventListener('click', () => {
    document.getElementById('tf-rules').value = DEFAULT_FF_RULES;
    showToast('Reglas competitivas base cargadas.');
  });

  document.getElementById('tournament-form-reset-btn')?.addEventListener('click', resetTournamentForm);

  document.getElementById('admin-tournament-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    if (!firestoreDb || !state.adminUser) return;

    const existingId = document.getElementById('tf-id').value.trim();
    const placementPoints = {};
    document.querySelectorAll('#tf-placement-grid [data-place-pos]').forEach(inp => {
      placementPoints[inp.getAttribute('data-place-pos')] = Number(inp.value || 0);
    });

    const startVal = document.getElementById('tf-start-at').value;
    const startIso = startVal ? new Date(startVal).toISOString() : new Date().toISOString();

    const payload = {
      title: document.getElementById('tf-title').value.trim(),
      bannerUrl: document.getElementById('tf-banner-url').value.trim(),
      region: document.getElementById('tf-region').value,
      mode: document.getElementById('tf-mode').value,
      platform: document.getElementById('tf-platform').value || 'Móvil',
      matchesCount: Math.min(30, Math.max(1, Number(document.getElementById('tf-matches-count').value || 3))),
      maxSlots: Math.max(2, Number(document.getElementById('tf-max-slots').value || 12)),
      entryFee: Math.max(0, Number(document.getElementById('tf-entry-fee').value || 0)),
      currency: document.getElementById('tf-currency').value || 'S/',
      prizePoolText: document.getElementById('tf-prize-pool').value.trim(),
      prizesBreakdown: state.adminPrizesDraft.filter(p => p.place || p.prize),
      startAt: startIso,
      status: document.getElementById('tf-status').value,
      rules: document.getElementById('tf-rules').value.trim() || DEFAULT_FF_RULES,
      scoringConfig: {
        killPoints: normalizeOneDecimalPoints(document.getElementById('tf-kill-points').value, 1),
        placementPoints,
        mostKillsBonusEnabled: Boolean(document.getElementById('tf-most-kills-bonus-enabled')?.checked),
        mostKillsBonusPoints: Math.max(0, Number(document.getElementById('tf-most-kills-bonus-points')?.value || 0))
      },
      isPinned: document.getElementById('tf-pinned').checked
    };

    // Si se cambian reglas de puntuación con rondas ya publicadas,
    // recalcula la clasificación para que la tabla y el MVP reflejen la nueva configuración.
    const existingTournament = existingId ? state.tournaments.find(t => t.id === existingId) : null;
    if (existingTournament && Array.isArray(existingTournament.rounds) && existingTournament.rounds.length) {
      const confirmedRegs = state.adminRegistrations.filter(r => r.tournamentId === existingId && r.status === 'confirmado');
      payload.leaderboard = computeTournamentLeaderboard(existingTournament.rounds, payload.scoringConfig, confirmedRegs);
    }

    const shouldNotifyPush = !existingId && Boolean(document.getElementById('tf-notify-push')?.checked);
    const submitBtn = document.getElementById('tf-submit-btn');

    try {
      if (submitBtn) submitBtn.disabled = true;
      if (existingId) {
        await firestoreDb.collection('tournaments').doc(existingId).set(payload, { merge: true });
        resetTournamentForm();
        showToast('Torneo actualizado correctamente.');
      } else {
        await firestoreDb.collection('tournaments').add({
          ...payload,
          confirmedCount: 0,
          pendingCount: 0,
          roomVault: { visible: false, roomId: '', roomPassword: '', mapName: 'Mapa 1 - Bermuda', note: '' },
          rounds: [],
          leaderboard: [],
          statsApplied: false,
          createdAt: new Date().toISOString()
        });
        resetTournamentForm();

        if (shouldNotifyPush) {
          const feeSummary = payload.entryFee > 0
            ? `Inscripción ${formatMoney(payload.entryFee, payload.currency)}`
            : 'Inscripción GRATIS';
          const pushTitle = `¡NUEVO TORNEO EN GOXCUP! — ${payload.title}`;
          const pushBody = `${payload.mode} (${payload.platform}) • ${payload.region} | Premio: ${payload.prizePoolText} | ${feeSummary}`;
          try {
            const pushRes = await sendRenderPushNotification(pushTitle, pushBody);
            showToast(`¡Nuevo torneo publicado y Push enviado (${pushRes.enviados ?? 'OK'} dispositivos)!`);
          } catch (pushErr) {
            showToast(`Torneo publicado, pero falló el envío Push: ${pushErr.message}`, true);
          }
        } else {
          showToast('¡Nuevo torneo publicado en GOXCUP!');
        }
      }
    } catch (err) {
      showToast(`Error guardando torneo: ${err.message}`, true);
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  function loadTournamentIntoForm(tournamentId) {
    const t = state.tournaments.find(x => x.id === tournamentId);
    if (!t) return;
    document.getElementById('tf-id').value = t.id;
    document.getElementById('tournament-form-title').textContent = `Editando: ${t.title}`;
    document.getElementById('tf-submit-btn').innerHTML = `<span>Guardar Cambios del Torneo</span>`;

    document.getElementById('tf-title').value = t.title || '';
    document.getElementById('tf-mode').value = t.mode || 'Escuadra';
    document.getElementById('tf-platform').value = t.platform || 'Móvil';
    document.getElementById('tf-matches-count').value = Number(t.matchesCount || 3);
    document.getElementById('tf-region').value = t.region || 'Sudamérica';
    document.getElementById('tf-max-slots').value = Number(t.maxSlots || 12);
    document.getElementById('tf-entry-fee').value = Number(t.entryFee || 0);
    document.getElementById('tf-currency').value = t.currency || 'S/';
    document.getElementById('tf-start-at').value = toDatetimeLocalValue(t.startAt);
    document.getElementById('tf-status').value = t.status || 'abierto';
    document.getElementById('tf-banner-url').value = t.bannerUrl || '';
    document.getElementById('tf-prize-pool').value = t.prizePoolText || '';
    document.getElementById('tf-rules').value = t.rules || DEFAULT_FF_RULES;
    document.getElementById('tf-pinned').checked = Boolean(t.isPinned);
    document.getElementById('tf-notify-push-wrap')?.classList.add('view-hidden');

    state.adminPrizesDraft = Array.isArray(t.prizesBreakdown) && t.prizesBreakdown.length
      ? t.prizesBreakdown.map(p => ({ place: p.place || '', prize: p.prize || '' }))
      : [{ place: '1er Lugar', prize: t.prizePoolText || '' }];

    renderTournamentFormPrizes();
    renderTournamentFormScoringInputs(t.scoringConfig || OFFICIAL_FF_SCORING);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderAdminTournamentsList() {
    const box = document.getElementById('admin-tournaments-list');
    const countEl = document.getElementById('admin-tournaments-count');
    if (!box) return;
    if (countEl) countEl.textContent = `${state.tournaments.length} torneos`;

    if (state.tournaments.length === 0) {
      box.innerHTML = `<p style="color:var(--text-secondary);font-size:0.86rem;">Crea tu primer torneo en el formulario de la izquierda.</p>`;
      return;
    }

    box.innerHTML = state.tournaments.map(t => {
      const v = t.roomVault || {};
      return `
        <div class="admin-t-item">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
            <div>
              <div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:4px;">
                ${getStatusBadgeHtml(t.status)}
                <span class="badge">${escHtml(t.mode)}</span>
                <span class="badge">${escHtml(formatMoney(t.entryFee, t.currency))}</span>
              </div>
              <strong class="font-display" style="font-size:1.02rem;">${escHtml(t.title)}</strong>
              <div class="font-mono" style="font-size:0.76rem;color:var(--text-secondary);">
                Cupos: ${Number(t.confirmedCount || 0)}/${Number(t.maxSlots || 12)} (Pend: ${Number(t.pendingCount || 0)}) • Rondas: ${(t.rounds || []).length}
              </div>
              <div class="font-mono" style="font-size:0.75rem;color:var(--accent-bright);margin-top:2px;">
                ${v.roomId ? `Sala ID: ${escHtml(v.roomId)} | Pass: ${escHtml(v.roomPassword || '-')} (${v.visible ? 'VISIBLE' : 'OCULTA'})` : 'Bóveda de Sala: Sin ID publicado'}
              </div>
            </div>
            <select class="select-clean" style="width:auto;padding:5px 8px;font-size:0.78rem;" data-quick-status="${escHtml(t.id)}">
              <option value="abierto" ${t.status === 'abierto' ? 'selected' : ''}>Abierto</option>
              <option value="lleno" ${t.status === 'lleno' ? 'selected' : ''}>Lleno</option>
              <option value="en_curso" ${t.status === 'en_curso' ? 'selected' : ''}>En Curso</option>
              <option value="finalizado" ${t.status === 'finalizado' ? 'selected' : ''}>Finalizado</option>
            </select>
          </div>

          <div class="admin-t-actions">
            <button type="button" class="btn-primary btn-xs" data-vault-t="${escHtml(t.id)}">${iconSvg('key',13)} Sala ID / Pass</button>
            <button type="button" class="btn-outline btn-xs" data-scores-t="${escHtml(t.id)}">${iconSvg('chart',13)} Cargar Puntajes</button>
            <button type="button" class="btn-outline btn-xs" data-edit-t="${escHtml(t.id)}">${iconSvg('pencil',13)} Editar</button>
            ${t.status !== 'finalizado'
              ? `<button type="button" class="btn-gold btn-xs" data-finalize-t="${escHtml(t.id)}">${iconSvg('trophy',13)} Finalizar Torneo</button>`
              : ''}
            <button type="button" class="btn-danger-outline btn-xs" data-delete-t="${escHtml(t.id)}">${iconSvg('trash',13)}</button>
          </div>
        </div>
      `;
    }).join('');

    box.querySelectorAll('[data-quick-status]').forEach(sel => {
      sel.addEventListener('change', async e => {
        const id = sel.getAttribute('data-quick-status');
        await firestoreDb.collection('tournaments').doc(id).update({ status: e.target.value });
        showToast('Estado del torneo actualizado.');
      });
    });

    box.querySelectorAll('[data-vault-t]').forEach(btn => {
      btn.addEventListener('click', () => openAdminVaultModal(btn.getAttribute('data-vault-t')));
    });

    box.querySelectorAll('[data-scores-t]').forEach(btn => {
      btn.addEventListener('click', () => {
        const tId = btn.getAttribute('data-scores-t');
        switchAdminTab('scores');
        const sel = document.getElementById('score-tournament-select');
        if (sel) {
          sel.value = tId;
          renderAdminScoresPane();
        }
      });
    });

    box.querySelectorAll('[data-edit-t]').forEach(btn => {
      btn.addEventListener('click', () => loadTournamentIntoForm(btn.getAttribute('data-edit-t')));
    });

    box.querySelectorAll('[data-finalize-t]').forEach(btn => {
      btn.addEventListener('click', () => finalizeTournamentAndApplyStats(btn.getAttribute('data-finalize-t')));
    });

    box.querySelectorAll('[data-delete-t]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-delete-t');
        const t = state.tournaments.find(x => x.id === id);
        if (!confirm(`¿Seguro que deseas eliminar el torneo "${t?.title || ''}"?`)) return;
        await firestoreDb.collection('tournaments').doc(id).delete();
        showToast('Torneo eliminado.');
      });
    });
  }

  // Control Rápido Bóveda de Sala + Envío Push Sala Lista
  function openAdminVaultModal(tournamentId) {
    const t = state.tournaments.find(x => x.id === tournamentId);
    if (!t) return;
    const v = t.roomVault || {};
    document.getElementById('vault-tournament-id').value = t.id;
    document.getElementById('vault-modal-title').textContent = `Sala: ${t.title}`;
    document.getElementById('vault-room-id').value = v.roomId || '';
    document.getElementById('vault-room-pass').value = v.roomPassword || '';
    document.getElementById('vault-map-name').value = v.mapName || 'Mapa 1 - Bermuda';
    document.getElementById('vault-note').value = v.note || '';
    document.getElementById('vault-visible').checked = Boolean(v.visible);
    openModal('admin-vault-modal');
  }

  async function saveVaultData(sendPush = false) {
    const tId = document.getElementById('vault-tournament-id').value;
    const t = state.tournaments.find(x => x.id === tId);
    if (!t || !firestoreDb) return;

    const roomVault = {
      roomId: document.getElementById('vault-room-id').value.trim(),
      roomPassword: document.getElementById('vault-room-pass').value.trim(),
      mapName: document.getElementById('vault-map-name').value.trim() || 'Mapa 1 - Bermuda',
      note: document.getElementById('vault-note').value.trim(),
      visible: sendPush ? true : document.getElementById('vault-visible').checked
    };

    await firestoreDb.collection('tournaments').doc(tId).update({ roomVault });
    closeModal('admin-vault-modal');

    if (sendPush) {
      try {
        const res = await sendRenderPushNotification(
          `¡SALA LISTA EN GOXCUP! — ${t.title}`,
          `El ID y Contraseña de ${roomVault.mapName} ya están disponibles en tu Bóveda de Sala ("Mis Torneos"). ¡Ingresa ahora!`
        );
        showToast(`Bóveda publicada y Push enviado (${res.enviados || 'OK'} dispositivos).`);
      } catch (err) {
        showToast(`Bóveda guardada, pero falló el envío Push: ${err.message}`, true);
      }
    } else {
      showToast('Bóveda de Sala actualizada en tiempo real.');
    }
  }

  document.getElementById('admin-vault-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    await saveVaultData(false);
  });

  document.getElementById('vault-send-push-btn')?.addEventListener('click', async () => {
    await saveVaultData(true);
  });

  // Finalizar Torneo + Actualizar Estadísticas Globales en players/{uid}
  async function finalizeTournamentAndApplyStats(tournamentId) {
    const t = state.tournaments.find(x => x.id === tournamentId);
    if (!t || !firestoreDb) return;
    if (!confirm(`¿Finalizar oficialmente "${t.title}" y sumar puntos, victorias, kills y Booyahs al perfil/ranking de todos los jugadores participantes?`)) {
      return;
    }

    try {
      const confirmedRegs = state.adminRegistrations.filter(r => r.tournamentId === t.id && r.status === 'confirmado');
      const finalLb = computeTournamentLeaderboard(t.rounds || [], t.scoringConfig, confirmedRegs);
      const champion = finalLb[0] || null;
      const mvp = finalLb.find(row => row.isMvp) || null;

      await firestoreDb.collection('tournaments').doc(t.id).update({
        status: 'finalizado',
        leaderboard: finalLb,
        champion: champion ? { teamName: champion.teamName, teamTag: champion.teamTag, totalPoints: champion.totalPoints } : null,
        mvp: mvp ? { regId: mvp.regId, teamName: mvp.teamName, teamTag: mvp.teamTag, kills: mvp.kills, totalPoints: mvp.totalPoints } : null,
        mvpCriterion: 'Mayor cantidad de kills; desempate por puntaje total.',
        roomVault: { ...(t.roomVault || {}), visible: false },
        finalizedAt: new Date().toISOString()
      });

      // Actualizar players/{uid} de manera idempotente (evitando doble conteo con statsApplied)
      if (!t.statsApplied) {
        for (let idx = 0; idx < finalLb.length; idx++) {
          const row = finalLb[idx];
          const reg = confirmedRegs.find(r => r.id === row.regId);
          const roster = Array.isArray(reg?.players) && reg.players.length
            ? reg.players
            : (row.captainUid ? [{ uid: row.captainUid, nick: row.teamName }] : []);

          const isWinner = idx === 0 && (row.totalPoints > 0 || (t.rounds || []).length > 0);

          for (const pl of roster) {
            const uid = String(pl.uid || '').trim();
            if (!uid) continue;
            const pRef = firestoreDb.collection('players').doc(uid);
            await firestoreDb.runTransaction(async tx => {
              const pSnap = await tx.get(pRef);
              const pData = pSnap.exists ? (pSnap.data() || {}) : {};
              const st = pData.stats || {};
              tx.set(pRef, {
                uid,
                nick: pl.nick || pData.nick || uid,
                region: reg?.region || pData.region || t.region || 'Sudamérica',
                country: reg?.country || pData.country || 'Perú',
                stats: {
                  tournamentsPlayed: Number(st.tournamentsPlayed || 0) + 1,
                  tournamentsWon: Number(st.tournamentsWon || 0) + (isWinner ? 1 : 0),
                  totalKills: Number(st.totalKills || 0) + Number(row.kills || 0),
                  totalBooyahs: Number(st.totalBooyahs || 0) + Number(row.booyahs || 0),
                  totalPoints: Number(st.totalPoints || 0) + Number(row.totalPoints || 0)
                },
                updatedAt: new Date().toISOString()
              }, { merge: true });
            });
          }
        }
        await firestoreDb.collection('tournaments').doc(t.id).update({ statsApplied: true });
      }

      showToast(`Torneo finalizado. Campeón: ${champion?.teamName || 'Registrado'}. MVP: ${mvp?.teamName || 'Sin kills registradas'}.`);
    } catch (err) {
      showToast(`Error al finalizar torneo: ${err.message}`, true);
    }
  }

  // ================= 15. ADMIN TAB 3: INSCRIPCIONES Y COLA OCR =================
  function populateAdminTournamentDropdowns() {
    const regFilter = document.getElementById('areg-tournament-filter');
    const scoreSel = document.getElementById('score-tournament-select');
    const manualSel = document.getElementById('mreg-tournament');

    if (regFilter) {
      const prev = regFilter.value || 'todos';
      regFilter.innerHTML = `<option value="todos">Todos los Torneos</option>` +
        state.tournaments.map(t => `<option value="${escHtml(t.id)}">${escHtml(t.title)}</option>`).join('');
      if ([...regFilter.options].some(o => o.value === prev)) regFilter.value = prev;
    }

    if (scoreSel) {
      const prev = scoreSel.value;
      scoreSel.innerHTML = state.tournaments.length === 0
        ? `<option value="">Sin torneos creados</option>`
        : state.tournaments.map(t => `<option value="${escHtml(t.id)}">${escHtml(t.title)} (${escHtml(t.mode)})</option>`).join('');
      if (prev && [...scoreSel.options].some(o => o.value === prev)) scoreSel.value = prev;
    }

    if (manualSel) {
      manualSel.innerHTML = state.tournaments.map(t =>
        `<option value="${escHtml(t.id)}">${escHtml(t.title)} (${escHtml(t.mode)})</option>`
      ).join('');
    }
  }

  ['areg-tournament-filter', 'areg-status-filter'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', renderAdminRegistrations);
  });
  document.getElementById('areg-search')?.addEventListener('input', renderAdminRegistrations);

  function renderAdminRegistrations() {
    const box = document.getElementById('admin-registrations-list');
    if (!box || !state.adminUser) return;

    const tFilter = document.getElementById('areg-tournament-filter')?.value || 'todos';
    const stFilter = document.getElementById('areg-status-filter')?.value || 'todos';
    const q = (document.getElementById('areg-search')?.value || '').trim().toLowerCase();

    const list = state.adminRegistrations.filter(r => {
      if (tFilter !== 'todos' && r.tournamentId !== tFilter) return false;
      if (stFilter !== 'todos' && r.status !== stFilter) return false;
      if (q) {
        const hay = `${r.teamName || ''} ${r.teamTag || ''} ${r.captainName || ''} ${r.captainUid || ''} ${r.nroOperacion || ''} ${(r.playerUids || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (list.length === 0) {
      box.innerHTML = `<div class="empty-state"><h4>Sin inscripciones en este filtro</h4></div>`;
      return;
    }

    box.innerHTML = list.map(r => {
      const ocr = r.ocrData || {};
      const sem = ocr.semaforo || (r.verifiedBy === 'gratis' ? 'GRATIS' : 'MANUAL');
      let semBadge = `<span class="badge">${escHtml(sem)}</span>`;
      if (sem === 'VERDE') semBadge = `<span class="badge badge-neon">${iconSvg('checkCircle',13)} OCR VERDE</span>`;
      if (sem === 'AMARILLO') semBadge = `<span class="badge badge-gold">${iconSvg('alertCircle',13)} OCR AMARILLO</span>`;
      if (sem === 'ROJO') semBadge = `<span class="badge badge-red">${iconSvg('ban',13)} OCR ROJO</span>`;

      let statusBadge = `<span class="badge badge-neon">CONFIRMADO</span>`;
      if (r.status === 'pendiente_revision') statusBadge = `<span class="badge badge-gold">PENDIENTE REVISIÓN</span>`;
      if (r.status === 'rechazado') statusBadge = `<span class="badge badge-red">RECHAZADO</span>`;

      const waDigits = String(r.captainWhatsapp || '').replace(/\D/g, '');
      const rosterStr = Array.isArray(r.players)
        ? r.players.map(p => `${escHtml(p.nick)} (${escHtml(p.uid)})`).join(' • ')
        : `${escHtml(r.captainName)} (${escHtml(r.captainUid)})`;

      return `
        <div class="areg-card">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px;">
            <div style="display:flex;flex-wrap:wrap;gap:5px;">
              ${statusBadge}
              ${semBadge}
              <span class="badge">${escHtml(r.mode)}</span>
            </div>
            <span class="font-mono" style="font-size:0.74rem;color:var(--text-muted);">${escHtml(formatDateTime(r.createdAt))}</span>
          </div>

          <div>
            <strong class="font-display" style="font-size:1.05rem;">
              ${r.teamTag ? `[${escHtml(r.teamTag)}] ` : ''}${escHtml(r.teamName || r.captainName)}
            </strong>
            <div style="font-size:0.8rem;color:var(--text-secondary);">Torneo: <strong>${escHtml(r.tournamentTitle)}</strong></div>
            <div style="font-size:0.78rem;color:var(--text-secondary);margin-top:3px;">Roster: ${rosterStr}</div>
            ${r.captainWhatsapp ? `
              <div style="font-size:0.78rem;margin-top:3px;">
                WhatsApp Capitán: <a href="https://wa.me/${escHtml(waDigits)}" target="_blank" rel="noopener" class="text-neon font-mono">${escHtml(r.captainWhatsapp)} ${iconSvg('externalLink',12)}</a>
              </div>
            ` : ''}
          </div>

          ${(r.receiptPreviewUrl || r.entryFeePaid > 0) ? `
            <div class="areg-receipt-row">
              ${r.receiptPreviewUrl
                ? `<img src="${escHtml(r.receiptPreviewUrl)}" alt="Voucher" class="areg-thumb" data-zoom-receipt="${escHtml(r.id)}" title="Ampliar comprobante" />`
                : ''}
              <div style="font-size:0.78rem;display:flex;flex-direction:column;gap:3px;">
                <div>Método: <strong>${escHtml(r.paymentMethodUsed || '-')}</strong></div>
                <div class="font-mono">
                  Pagado/Esperado: ${escHtml(formatMoney(r.entryFeePaid, r.currency))}
                  ${ocr.montoLeido !== undefined && ocr.montoLeido !== null ? ` • Leído OCR: <strong>${escHtml(r.currency || 'S/')} ${Number(ocr.montoLeido).toFixed(2)}</strong>` : ''}
                </div>
                <div class="font-mono">N° Operación: <strong>${escHtml(r.nroOperacion || ocr.nroOperacion || 'No detectado')}</strong></div>
                ${ocr.motivoAlerta ? `<div style="color:var(--gold);">Alerta OCR: ${escHtml(ocr.motivoAlerta)}</div>` : ''}
              </div>
            </div>
          ` : ''}

          <div class="admin-t-actions">
            ${r.status !== 'confirmado'
              ? `<button type="button" class="btn-primary btn-xs" data-approve-reg="${escHtml(r.id)}">${iconSvg('check',13)} Aprobar Cupo</button>`
              : ''}
            ${r.status !== 'rechazado'
              ? `<button type="button" class="btn-danger-outline btn-xs" data-reject-reg="${escHtml(r.id)}">${iconSvg('x',13)} Rechazar</button>`
              : ''}
            <button type="button" class="btn-outline btn-xs" data-delete-reg="${escHtml(r.id)}">${iconSvg('trash',13)} Eliminar</button>
          </div>
        </div>
      `;
    }).join('');

    box.querySelectorAll('[data-zoom-receipt]').forEach(img => {
      img.addEventListener('click', () => {
        const reg = state.adminRegistrations.find(x => x.id === img.getAttribute('data-zoom-receipt'));
        if (reg) {
          openImageLightbox(
            reg.receiptPreviewUrl,
            `Comprobante — ${reg.teamName}`,
            `OP: ${reg.nroOperacion || 'S/N'} • Monto leído: ${reg.ocrData?.montoLeido ?? '-'}`
          );
        }
      });
    });

    box.querySelectorAll('[data-approve-reg]').forEach(btn => {
      btn.addEventListener('click', () => approveRegistration(btn.getAttribute('data-approve-reg')));
    });
    box.querySelectorAll('[data-reject-reg]').forEach(btn => {
      btn.addEventListener('click', () => rejectRegistration(btn.getAttribute('data-reject-reg')));
    });
    box.querySelectorAll('[data-delete-reg]').forEach(btn => {
      btn.addEventListener('click', () => deleteRegistration(btn.getAttribute('data-delete-reg')));
    });
  }

  async function approveRegistration(regId) {
    if (!firestoreDb || !state.adminUser) return;
    try {
      const regRef = firestoreDb.collection('registrations').doc(regId);
      await firestoreDb.runTransaction(async tx => {
        const regSnap = await tx.get(regRef);
        if (!regSnap.exists) throw new Error('Inscripción no encontrada.');
        const r = regSnap.data() || {};
        if (r.status === 'confirmado') return;

        const tRef = firestoreDb.collection('tournaments').doc(r.tournamentId);
        const tSnap = await tx.get(tRef);
        const nroOp = String(r.nroOperacion || '').trim().toUpperCase();
        const opDocId = nroOp ? window.GoxOcr.sanitizeOperationDocId(nroOp) : '';
        const usedRef = opDocId ? firestoreDb.collection('used_operations').doc(opDocId) : null;

        if (usedRef) {
          const usedSnap = await tx.get(usedRef);
          if (usedSnap.exists && usedSnap.data()?.registrationId !== regId) {
            throw new Error(`Alerta anti-fraude: la operación ${nroOp} ya pertenece a otra inscripción confirmada.`);
          }
        }

        if (tSnap.exists) {
          const tData = tSnap.data() || {};
          const nextConf = Math.max(0, Number(tData.confirmedCount || 0)) + 1;
          const nextPend = r.status === 'pendiente_revision'
            ? Math.max(0, Number(tData.pendingCount || 0) - 1)
            : Math.max(0, Number(tData.pendingCount || 0));
          const maxSlots = Math.max(1, Number(tData.maxSlots || 12));
          tx.update(tRef, {
            confirmedCount: nextConf,
            pendingCount: nextPend,
            status: (tData.status === 'abierto' && nextConf >= maxSlots) ? 'lleno' : tData.status
          });
        }

        const nowIso = new Date().toISOString();
        tx.update(regRef, {
          status: 'confirmado',
          verifiedAt: nowIso,
          verifiedBy: 'admin'
        });

        if (usedRef) {
          tx.set(usedRef, {
            registrationId: regId,
            tournamentId: r.tournamentId,
            captainUid: r.captainUid || '',
            amount: Number(r.entryFeePaid || 0),
            createdAt: nowIso
          });
        }
      });
      showToast('Cupo aprobado y confirmado oficialmente.');
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function rejectRegistration(regId) {
    if (!firestoreDb || !state.adminUser) return;
    try {
      const regRef = firestoreDb.collection('registrations').doc(regId);
      await firestoreDb.runTransaction(async tx => {
        const regSnap = await tx.get(regRef);
        if (!regSnap.exists) return;
        const r = regSnap.data() || {};
        if (r.status === 'rechazado') return;

        const tRef = firestoreDb.collection('tournaments').doc(r.tournamentId);
        const tSnap = await tx.get(tRef);
        if (tSnap.exists) {
          const tData = tSnap.data() || {};
          let nextConf = Math.max(0, Number(tData.confirmedCount || 0));
          let nextPend = Math.max(0, Number(tData.pendingCount || 0));
          if (r.status === 'confirmado') nextConf = Math.max(0, nextConf - 1);
          if (r.status === 'pendiente_revision') nextPend = Math.max(0, nextPend - 1);
          const maxSlots = Math.max(1, Number(tData.maxSlots || 12));
          tx.update(tRef, {
            confirmedCount: nextConf,
            pendingCount: nextPend,
            status: (tData.status === 'lleno' && nextConf < maxSlots) ? 'abierto' : tData.status
          });
        }

        const nroOp = String(r.nroOperacion || '').trim().toUpperCase();
        if (nroOp) {
          const opDocId = window.GoxOcr.sanitizeOperationDocId(nroOp);
          tx.delete(firestoreDb.collection('used_operations').doc(opDocId));
        }

        tx.update(regRef, { status: 'rechazado' });
      });
      showToast('Inscripción marcada como rechazada.');
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function deleteRegistration(regId) {
    if (!firestoreDb || !state.adminUser) return;
    if (!confirm('¿Eliminar definitivamente esta inscripción y liberar su cupo?')) return;
    try {
      const regRef = firestoreDb.collection('registrations').doc(regId);
      await firestoreDb.runTransaction(async tx => {
        const snap = await tx.get(regRef);
        if (!snap.exists) return;
        const r = snap.data() || {};

        const tRef = firestoreDb.collection('tournaments').doc(r.tournamentId);
        const tSnap = await tx.get(tRef);
        if (tSnap.exists) {
          const tData = tSnap.data() || {};
          let nextConf = Math.max(0, Number(tData.confirmedCount || 0));
          let nextPend = Math.max(0, Number(tData.pendingCount || 0));
          if (r.status === 'confirmado') nextConf = Math.max(0, nextConf - 1);
          if (r.status === 'pendiente_revision') nextPend = Math.max(0, nextPend - 1);
          tx.update(tRef, { confirmedCount: nextConf, pendingCount: nextPend });
        }

        if (r.nroOperacion) {
          const opDocId = window.GoxOcr.sanitizeOperationDocId(r.nroOperacion);
          tx.delete(firestoreDb.collection('used_operations').doc(opDocId));
        }
        tx.delete(regRef);
      });
      showToast('Equipo / inscripción eliminada.');
    } catch (err) {
      showToast(err.message, true);
    }
  }

  // Agregar Equipo / Jugador Manualmente (Admin) — Misma estructura que inscripción pública según modalidad
  function syncManualModalByTournament() {
    const tId = document.getElementById('mreg-tournament')?.value;
    const t = state.tournaments.find(x => x.id === tId) || state.tournaments[0];
    const mode = t?.mode || 'Escuadra';
    const isSolo = mode === 'Solo';
    const isDuo = mode === 'Dúo';
    const isSquad = mode === 'Escuadra' || mode === 'Duelo de Escuadras';

    const teamNameWrap = document.getElementById('mreg-team-name-wrap');
    const teamNameInput = document.getElementById('mreg-team-name');
    const teamTagWrap = document.getElementById('mreg-team-tag-wrap');
    const teamTagInput = document.getElementById('mreg-team-tag');
    const teamTagLabel = document.getElementById('mreg-team-tag-label');
    const capRoleBadge = document.getElementById('mreg-captain-role-badge');
    const extraContainer = document.getElementById('mreg-extra-players-container');

    if (isSolo) {
      teamNameWrap?.classList.add('view-hidden');
      teamTagWrap?.classList.add('view-hidden');
      if (teamNameInput) { teamNameInput.required = false; teamNameInput.value = ''; }
      if (teamTagInput) { teamTagInput.required = false; teamTagInput.value = ''; }
      if (capRoleBadge) capRoleBadge.textContent = 'DATOS DEL JUGADOR (SOLO)';
    } else {
      teamNameWrap?.classList.remove('view-hidden');
      teamTagWrap?.classList.remove('view-hidden');
      if (teamNameInput) teamNameInput.required = false;
      if (teamTagInput) teamTagInput.required = true;
      if (teamTagLabel) teamTagLabel.textContent = 'Tag del Equipo (2-5 letras) *';
      if (capRoleBadge) capRoleBadge.textContent = 'CAPITÁN (JUGADOR 1)';
    }

    if (extraContainer) {
      if (isDuo) {
        extraContainer.innerHTML = buildExtraPlayerCardHtml(2, 'JUGADOR 2 (TITULAR)', true);
      } else if (isSquad) {
        extraContainer.innerHTML = [
          buildExtraPlayerCardHtml(2, 'JUGADOR 2 (TITULAR)', true),
          buildExtraPlayerCardHtml(3, 'JUGADOR 3 (TITULAR)', true),
          buildExtraPlayerCardHtml(4, 'JUGADOR 4 (TITULAR)', true),
          buildExtraPlayerCardHtml(5, 'JUGADOR 5 (SUPLENTE OPCIONAL)', false)
        ].join('');
      } else {
        extraContainer.innerHTML = '';
      }
    }
  }

  document.getElementById('mreg-tournament')?.addEventListener('change', syncManualModalByTournament);

  document.getElementById('admin-add-manual-team-btn')?.addEventListener('click', () => {
    populateAdminTournamentDropdowns();
    document.getElementById('mreg-form-error')?.classList.add('view-hidden');
    document.getElementById('mreg-team-name').value = '';
    document.getElementById('mreg-team-tag').value = '';
    document.getElementById('mreg-cap-uid').value = '';
    document.getElementById('mreg-cap-nick').value = '';
    document.getElementById('mreg-whatsapp').value = '';
    document.getElementById('mreg-country').value = 'Perú';
    syncManualModalByTournament();
    openModal('admin-manual-reg-modal');
  });

  document.getElementById('admin-manual-reg-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const errBox = document.getElementById('mreg-form-error');
    const submitBtn = document.getElementById('mreg-submit-btn');
    errBox?.classList.add('view-hidden');

    const showManualError = msg => {
      if (errBox) {
        errBox.textContent = msg;
        errBox.classList.remove('view-hidden');
      }
      showToast(msg, true);
    };

    if (!firestoreDb || !state.adminUser) return showManualError('Sin conexión con Cloud Firestore.');

    const tId = document.getElementById('mreg-tournament')?.value;
    const t = state.tournaments.find(x => x.id === tId);
    if (!t) return showManualError('Selecciona un torneo válido.');

    const capUid = String(document.getElementById('mreg-cap-uid')?.value || '').trim();
    const capNick = String(document.getElementById('mreg-cap-nick')?.value || '').trim();
    const whatsapp = String(document.getElementById('mreg-whatsapp')?.value || '').trim();
    const country = String(document.getElementById('mreg-country')?.value || t.region || 'Perú').trim();

    if (!/^[0-9]{5,15}$/.test(capUid)) {
      return showManualError('El UID del Jugador / Capitán debe tener entre 5 y 15 dígitos numéricos.');
    }
    if (!capNick) return showManualError('Ingresa el Nick en Free Fire.');

    const isSolo = t.mode === 'Solo';
    const isDuo = t.mode === 'Dúo';
    const rawTeamName = String(document.getElementById('mreg-team-name')?.value || '').trim();
    const teamTag = isSolo ? '' : String(document.getElementById('mreg-team-tag')?.value || '').trim().toUpperCase();

    if (!isSolo && !teamTag) {
      return showManualError('Ingresa el Tag del equipo (2-5 letras).');
    }

    const players = [{ uid: capUid, nick: capNick, role: isSolo ? 'titular' : 'capitan' }];

    const extraCards = Array.from(document.querySelectorAll('#mreg-extra-players-container [data-extra-player]'));
    for (const card of extraCards) {
      const num = card.getAttribute('data-extra-player');
      const req = card.getAttribute('data-required') === '1';
      const pUid = String(card.querySelector('.extra-p-uid')?.value || '').trim();
      const pNick = String(card.querySelector('.extra-p-nick')?.value || '').trim();

      if (!req && !pUid && !pNick) continue;
      if (!pUid || !pNick) {
        return showManualError(`Completa tanto el UID como el Nick del Jugador ${num}.`);
      }
      if (!/^[0-9]{5,15}$/.test(pUid)) {
        return showManualError(`El UID del Jugador ${num} debe tener entre 5 y 15 dígitos numéricos.`);
      }
      players.push({
        uid: pUid,
        nick: pNick,
        role: Number(num) === 5 ? 'suplente' : 'titular'
      });
    }

    const playerUids = players.map(p => p.uid);
    if (new Set(playerUids).size !== playerUids.length) {
      return showManualError('No puedes repetir el mismo UID dentro del mismo registro.');
    }

    try {
      if (submitBtn) submitBtn.disabled = true;

      const existingSnap = await firestoreDb.collection('registrations')
        .where('tournamentId', '==', t.id)
        .get();

      for (const doc of existingSnap.docs) {
        const r = doc.data() || {};
        if (r.status === 'rechazado') continue;
        const rUids = Array.isArray(r.playerUids) ? r.playerUids : [];
        const conflictUid = playerUids.find(u => rUids.includes(u));
        if (conflictUid) {
          const conflictPlayer = players.find(p => p.uid === conflictUid);
          throw new Error(`El jugador ${conflictPlayer?.nick || ''} (UID: ${conflictUid}) ya está inscrito en este torneo.`);
        }
      }

      const nowIso = new Date().toISOString();
      const regRef = firestoreDb.collection('registrations').doc();
      const tRef = firestoreDb.collection('tournaments').doc(t.id);
      let finalTeamName = capNick;

      await firestoreDb.runTransaction(async tx => {
        const tSnap = await tx.get(tRef);
        if (!tSnap.exists) throw new Error('El torneo ya no existe.');
        const tData = tSnap.data() || {};

        const currConf = Math.max(0, Number(tData.confirmedCount || 0));
        const maxSlots = Math.max(1, Number(tData.maxSlots || 12));
        if (currConf >= maxSlots) {
          throw new Error('Este torneo ya alcanzó su límite de cupos confirmados.');
        }

        const registrationOrdinal = Math.max(Number(tData.registrationSequence || 0), existingSnap.size) + 1;
        finalTeamName = isSolo
          ? capNick
          : (rawTeamName || (isDuo ? `DÚO #${registrationOrdinal}` : `ESCUADRA #${registrationOrdinal}`));

        const frozenRoster = players.map(player => ({
          uid: String(player.uid),
          nick: String(player.nick),
          role: player.role
        }));

        tx.set(regRef, {
          tournamentId: t.id,
          tournamentTitle: tData.title || t.title,
          mode: tData.mode || t.mode,
          region: tData.region || t.region,
          teamName: finalTeamName,
          teamNameAutoAssigned: !isSolo && !rawTeamName,
          teamTag,
          captainName: capNick,
          captainUid: capUid,
          captainWhatsapp: whatsapp,
          country,
          players: frozenRoster,
          rosterSnapshot: frozenRoster,
          rosterLocked: true,
          rosterLockedAt: nowIso,
          playerUids,
          paymentMethodUsed: 'Registro Manual Admin',
          entryFeePaid: Number(tData.entryFee || t.entryFee || 0),
          currency: tData.currency || t.currency || 'S/',
          status: 'confirmado',
          receiptPreviewUrl: '',
          ocrData: null,
          nroOperacion: '',
          createdAt: nowIso,
          verifiedAt: nowIso,
          verifiedBy: 'admin'
        });

        const nextConf = currConf + 1;
        const nextStatus = (tData.status === 'abierto' && nextConf >= maxSlots) ? 'lleno' : (tData.status || 'abierto');
        tx.update(tRef, {
          confirmedCount: nextConf,
          status: nextStatus,
          registrationSequence: registrationOrdinal
        });
      });

      closeModal('admin-manual-reg-modal');
      e.target.reset();
      showToast(`Cupo manual confirmado: ${finalTeamName}.`);
    } catch (err) {
      showManualError(err.message || 'No se pudo registrar manualmente.');
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
  // ================= 16. ADMIN TAB 4: PUNTAJES EN VIVO + IA GEMINI / TESSERACT + FLYER 1080x1350 =================
  document.getElementById('score-tournament-select')?.addEventListener('change', () => {
    renderAdminScoresPane(true);
  });

  document.getElementById('score-round-select')?.addEventListener('change', () => {
    loadSelectedRoundIntoTable();
  });

  function renderAdminScoresPane(resetRoundSelect = false) {
    updateAiModeIndicator();
    const tSel = document.getElementById('score-tournament-select');
    const rSel = document.getElementById('score-round-select');
    if (!tSel || !rSel) return;

    const tId = tSel.value || state.tournaments[0]?.id || '';
    if (tId && tSel.value !== tId) tSel.value = tId;

    const t = state.tournaments.find(x => x.id === tId);
    if (!t) {
      document.getElementById('score-editable-tbody').innerHTML =
        `<tr><td colspan="8" style="text-align:center;padding:24px;">Crea primero un torneo para gestionar sus rondas y puntajes.</td></tr>`;
      return;
    }

    const rounds = Array.isArray(t.rounds) ? t.rounds : [];
    const prevVal = resetRoundSelect ? '__new__' : rSel.value;

    rSel.innerHTML = `<option value="__new__">+ Crear Nueva Ronda (${rounds.length + 1})</option>` +
      rounds.map(rd => `<option value="${escHtml(rd.id)}">${escHtml(rd.name)}</option>`).join('');

    if (prevVal && [...rSel.options].some(o => o.value === prevVal)) {
      rSel.value = prevVal;
    } else {
      rSel.value = '__new__';
    }

    loadSelectedRoundIntoTable();
  }

  function loadSelectedRoundIntoTable() {
    const tId = document.getElementById('score-tournament-select')?.value;
    const rId = document.getElementById('score-round-select')?.value;
    const nameInput = document.getElementById('score-round-name');
    const delBtn = document.getElementById('delete-round-btn');
    const t = state.tournaments.find(x => x.id === tId);
    if (!t) return;

    const confirmedRegs = state.adminRegistrations.filter(r => r.tournamentId === t.id && r.status === 'confirmado');
    const rounds = Array.isArray(t.rounds) ? t.rounds : [];
    const existingRound = rId !== '__new__' ? rounds.find(x => x.id === rId) : null;

    if (existingRound) {
      if (nameInput) nameInput.value = existingRound.name || 'Ronda';
      delBtn?.classList.remove('view-hidden');
    } else {
      const mapsCycle = ['Bermuda', 'Purgatorio', 'Kalahari', 'Alpes', 'Nexterra'];
      const nextNum = rounds.length + 1;
      if (nameInput) nameInput.value = `Mapa ${nextNum} - ${mapsCycle[(nextNum - 1) % mapsCycle.length]}`;
      delBtn?.classList.add('view-hidden');
    }

    state.scoreDraftRows = confirmedRegs.map(reg => {
      const saved = existingRound?.results?.find(x => x.regId === reg.id);
      return {
        regId: reg.id,
        teamName: reg.teamName || reg.captainName,
        teamTag: reg.teamTag || '',
        captainUid: reg.captainUid || '',
        playerUids: Array.isArray(reg.playerUids) ? reg.playerUids : [],
        nicks: Array.isArray(reg.players) ? reg.players.map(p => p.nick) : [reg.captainName],
        position: saved ? Number(saved.position || 0) : 0,
        kills: saved ? Number(saved.kills || 0) : 0
      };
    });

    renderEditableScoreRows(t);
  }

  function calcRowPoints(pos, kills, scoringConfig) {
    const sc = scoringConfig || OFFICIAL_FF_SCORING;
    const p = Number(pos || 0);
    const k = Math.max(0, Number(kills || 0));
    const placePts = p > 0 ? Number(sc.placementPoints?.[p] ?? 0) : 0;
    const killMult = normalizeOneDecimalPoints(sc.killPoints ?? 1, 1);
    const killPts = Math.round(k * killMult * 10) / 10;
    const total = Math.round((placePts + killPts) * 10) / 10;
    return { placePts, killPts, total };
  }

  function renderEditableScoreRows(t) {
    const tbody = document.getElementById('score-editable-tbody');
    if (!tbody) return;

    if (state.scoreDraftRows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:24px;color:var(--text-secondary);">No hay equipos confirmados en este torneo aún. Aprueba inscripciones o agrega equipos manualmente en la pestaña 3.</td></tr>`;
      return;
    }

    tbody.innerHTML = state.scoreDraftRows.map((row, idx) => {
      const pts = calcRowPoints(row.position, row.kills, t.scoringConfig);
      return `
        <tr data-score-row="${idx}">
          <td>
            ${row.teamTag ? `<span class="badge font-mono">[${escHtml(row.teamTag)}]</span> ` : ''}
            <strong>${escHtml(row.teamName)}</strong>
          </td>
          <td style="font-size:0.78rem;color:var(--text-secondary);">${escHtml(row.nicks.join(', '))}</td>
          <td><input type="number" class="score-pos-in" data-idx="${idx}" min="0" max="100" value="${row.position || ''}" placeholder="-" /></td>
          <td><input type="number" class="score-kills-in" data-idx="${idx}" min="0" max="99" value="${row.kills}" /></td>
          <td class="cell-booyah font-mono">${Number(row.position) === 1 ? `${iconSvg('crown',13)} SÍ` : '-'}</td>
          <td class="cell-ppts font-mono">${pts.placePts}</td>
          <td class="cell-kpts font-mono">${pts.killPts}</td>
          <td class="cell-tpts font-mono text-neon"><strong>${pts.total}</strong></td>
        </tr>
      `;
    }).join('');

    const refreshRowDom = idx => {
      const row = state.scoreDraftRows[idx];
      const tr = tbody.querySelector(`tr[data-score-row="${idx}"]`);
      if (!row || !tr) return;
      const pts = calcRowPoints(row.position, row.kills, t.scoringConfig);
      tr.querySelector('.cell-booyah').innerHTML = Number(row.position) === 1 ? `${iconSvg('crown',13)} SÍ` : '-';
      tr.querySelector('.cell-ppts').textContent = pts.placePts;
      tr.querySelector('.cell-kpts').textContent = pts.killPts;
      tr.querySelector('.cell-tpts').innerHTML = `<strong>${pts.total}</strong>`;
    };

    tbody.querySelectorAll('.score-pos-in').forEach(inp => {
      inp.addEventListener('input', e => {
        const idx = Number(inp.dataset.idx);
        state.scoreDraftRows[idx].position = Math.max(0, parseInt(e.target.value || '0', 10) || 0);
        refreshRowDom(idx);
      });
    });

    tbody.querySelectorAll('.score-kills-in').forEach(inp => {
      inp.addEventListener('input', e => {
        const idx = Number(inp.dataset.idx);
        state.scoreDraftRows[idx].kills = Math.max(0, parseInt(e.target.value || '0', 10) || 0);
        refreshRowDom(idx);
      });
    });
  }

  // Subida de 1 o varias capturas de la tabla final de partida (Gemini 2.5 Flash / Custom / Fallback Tesseract.js)
  async function fileToCompressedJpegBase64(file, maxW = 1360) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        const w = img.naturalWidth || 1200;
        const h = img.naturalHeight || 800;
        const scale = w > maxW ? maxW / w : 1;
        const c = document.createElement('canvas');
        c.width = Math.round(w * scale);
        c.height = Math.round(h * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        const dataUrl = c.toDataURL('image/jpeg', 0.82);
        URL.revokeObjectURL(url);
        resolve({
          dataUrl,
          base64: dataUrl.split(',')[1],
          mimeType: 'image/jpeg'
        });
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('No se pudo leer la imagen subida.'));
      };
      img.src = url;
    });
  }

  document.getElementById('match-screenshots-input')?.addEventListener('change', async e => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const tId = document.getElementById('score-tournament-select')?.value;
    const t = state.tournaments.find(x => x.id === tId);
    if (!t) return showToast('Selecciona primero un torneo.', true);
    if (state.scoreDraftRows.length === 0) {
      return showToast('Este torneo aún no tiene equipos confirmados para cruzar Nicks.', true);
    }

    const progWrap = document.getElementById('match-ocr-progress-wrap');
    const progBar = document.getElementById('match-ocr-bar');
    const progPct = document.getElementById('match-ocr-pct');
    const progTxt = document.getElementById('match-ocr-status-text');
    const thumbsBox = document.getElementById('match-thumbs-preview');

    const setProg = (pct, msg) => {
      progWrap?.classList.remove('view-hidden');
      if (progBar) progBar.style.width = `${pct}%`;
      if (progPct) progPct.textContent = `${Math.round(pct)}%`;
      if (progTxt && msg) progTxt.textContent = msg;
    };

    try {
      setProg(10, `Preparando ${files.length} captura(s) de partida...`);
      const images = await Promise.all(files.map(f => fileToCompressedJpegBase64(f)));

      if (thumbsBox) {
        thumbsBox.innerHTML = images.map(im => `<img src="${im.dataUrl}" alt="Captura partida" />`).join('');
        thumbsBox.classList.remove('view-hidden');
      }

      const rosterPayload = state.scoreDraftRows.map(r => ({
        regId: r.regId,
        teamName: r.teamName,
        teamTag: r.teamTag,
        nicks: r.nicks
      }));

      let detectedResults = null;
      const hasGemini = state.adminSecrets.provider === 'gemini' && Boolean(state.adminSecrets.apiKey);
      const hasCustom = state.adminSecrets.provider === 'custom' && Boolean(state.adminSecrets.endpointUrl);

      if (hasGemini) {
        setProg(38, 'Analizando tabla final con Gemini 2.5 Flash Vision IA...');
        try {
          detectedResults = await analyzeMatchWithGemini(images, rosterPayload, t.mode, state.adminSecrets.apiKey);
        } catch (aiErr) {
          console.warn('[GOXCUP IA] Fallback a Tesseract por error Gemini:', aiErr);
          showToast('API IA no respondió; ejecutando lector local Tesseract.js...', true);
        }
      } else if (hasCustom) {
        setProg(38, 'Enviando capturas a Endpoint de Visión IA personalizado...');
        try {
          detectedResults = await analyzeMatchWithCustomEndpoint(images, rosterPayload, t, state.adminSecrets);
        } catch (customErr) {
          console.warn('[GOXCUP IA] Fallback a Tesseract por error Endpoint:', customErr);
        }
      }

      if (!detectedResults) {
        setProg(45, 'Ejecutando lectura local con Tesseract.js sobre las capturas...');
        detectedResults = await analyzeMatchWithTesseractFallback(images, rosterPayload, pct => {
          setProg(45 + pct * 0.5, 'Cruzando Nicks inscritos con texto OCR de la partida...');
        });
      }

      let matchedCount = 0;
      (Array.isArray(detectedResults) ? detectedResults : []).forEach(det => {
        const target = state.scoreDraftRows.find(r => r.regId === det.regId);
        if (target) {
          if (Number(det.position) > 0) target.position = Number(det.position);
          if (Number.isFinite(Number(det.kills)) && Number(det.kills) >= 0) target.kills = Number(det.kills);
          matchedCount += 1;
        }
      });

      renderEditableScoreRows(t);
      setProg(100, `¡Lectura finalizada! ${matchedCount} equipo(s)/jugador(es) completados en la tabla.`);
      showToast(`Se identificaron datos de ${matchedCount} equipo(s). Verifica y pulsa "Guardar y Publicar Ronda".`);
    } catch (err) {
      showToast(`Error analizando capturas: ${err.message}`, true);
    } finally {
      e.target.value = '';
    }
  });

  async function analyzeMatchWithGemini(images, rosterPayload, mode, apiKey) {
    const promptText = [
      `Eres un juez experto en torneos Esports de Free Fire (modalidad: ${mode}).`,
      `Analiza la(s) captura(s) de la tabla de resultados final de la partida de Free Fire.`,
      `Cruza los nombres/nicks visibles en las imágenes con esta lista JSON oficial de equipos/jugadores inscritos:`,
      JSON.stringify(rosterPayload),
      `Reglas de extracción:`,
      `1. Empareja cada jugador o equipo visible aunque tenga símbolos decorativos (•, ×, |, clanes) con el regId correspondiente de la lista.`,
      `2. En Dúo o Escuadra, si aparecen varios integrantes del mismo equipo, la posición del equipo es su puesto de escuadra (#1, #2, etc.) y sus kills son la suma de las eliminaciones (kills) de los integrantes de ese equipo visibles.`,
      `3. Devuelve ÚNICAMENTE un objeto JSON válido con este formato exacto: {"results":[{"regId":"...","position":1,"kills":10}]}.`
    ].join('\n');

    const parts = [{ text: promptText }];
    images.forEach(im => {
      parts.push({
        inline_data: {
          mime_type: im.mimeType,
          data: im.base64
        }
      });
    });

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json'
        }
      })
    });

    if (!resp.ok) {
      const errTxt = await resp.text();
      throw new Error(`Gemini HTTP ${resp.status}: ${errTxt.slice(0, 120)}`);
    }

    const data = await resp.json();
    const rawJson = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const cleaned = rawJson.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
    const parsed = JSON.parse(cleaned);
    return Array.isArray(parsed) ? parsed : (parsed.results || []);
  }

  async function analyzeMatchWithCustomEndpoint(images, rosterPayload, tournament, secrets) {
    const headers = { 'Content-Type': 'application/json' };
    if (secrets.apiKey) headers['Authorization'] = `Bearer ${secrets.apiKey}`;
    const resp = await fetch(secrets.endpointUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        tournamentId: tournament.id,
        mode: tournament.mode,
        teams: rosterPayload,
        images: images.map(i => i.dataUrl)
      })
    });
    if (!resp.ok) throw new Error(`Endpoint HTTP ${resp.status}`);
    const data = await resp.json();
    return Array.isArray(data) ? data : (data.results || []);
  }

  async function analyzeMatchWithTesseractFallback(images, rosterPayload, onProgress) {
    const Tesseract = await window.GoxOcr.asegurarTesseract();
    const worker = await Tesseract.createWorker('spa', 1);
    let combinedText = '';

    try {
      for (let i = 0; i < images.length; i++) {
        const res = await worker.recognize(images[i].dataUrl);
        combinedText += '\n' + (res?.data?.text || '');
        if (onProgress) onProgress(((i + 1) / images.length) * 100);
      }
    } finally {
      await worker.terminate();
    }

    const cleanKey = s => String(s || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[ıİ]/g, 'i')
      .replace(/[^a-zA-Z0-9]/g, '')
      .toLowerCase();

    const levenshteinDistance = (a, b) => {
      const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
      for (let i = 1; i <= a.length; i++) {
        let diagonal = prev[0];
        prev[0] = i;
        for (let j = 1; j <= b.length; j++) {
          const old = prev[j];
          prev[j] = Math.min(
            prev[j] + 1,
            prev[j - 1] + 1,
            diagonal + (a[i - 1] === b[j - 1] ? 0 : 1)
          );
          diagonal = old;
        }
      }
      return prev[b.length];
    };

    const nickMatchScore = (lineClean, candidate) => {
      if (lineClean.includes(candidate)) return 1;
      if (candidate.length < 5 || lineClean.length < 5) return 0;
      const allowedErrors = candidate.length >= 9 ? 2 : 1;
      const minWindow = Math.max(4, candidate.length - 1);
      const maxWindow = Math.min(lineClean.length, candidate.length + 1);
      let best = 0;
      for (let size = minWindow; size <= maxWindow; size++) {
        for (let start = 0; start <= lineClean.length - size; start++) {
          const sample = lineClean.slice(start, start + size);
          const distance = levenshteinDistance(candidate, sample);
          if (distance <= allowedErrors) best = Math.max(best, 1 - distance / Math.max(candidate.length, sample.length));
        }
      }
      return best;
    };

    const lines = combinedText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const teamAcc = new Map();

    lines.forEach(line => {
      const lineClean = cleanKey(line);
      if (lineClean.length < 3) return;
      let bestTeam = null;
      let bestScore = 0;

      for (const team of rosterPayload) {
        const nickCandidates = (team.nicks || []).map(cleanKey).filter(k => k.length >= 3);
        const nameCandidates = [team.teamName, team.teamTag].map(cleanKey).filter(k => k.length >= 4);
        const score = [...nickCandidates, ...nameCandidates]
          .reduce((best, candidate) => Math.max(best, nickMatchScore(lineClean, candidate)), 0);
        if (score > bestScore) {
          bestScore = score;
          bestTeam = team;
        }
      }

      if (!bestTeam || bestScore < 0.78) return;
      const nums = (line.match(/\b\d{1,2}\b/g) || []).map(n => parseInt(n, 10));
      const cur = teamAcc.get(bestTeam.regId) || { regId: bestTeam.regId, position: 0, kills: 0 };
      if (nums.length >= 2) {
        if (!cur.position && nums[0] >= 1 && nums[0] <= 48) cur.position = nums[0];
        cur.kills += nums[nums.length - 1];
      } else if (nums.length === 1) {
        cur.kills += nums[0];
      }
      teamAcc.set(bestTeam.regId, cur);
    });

    return Array.from(teamAcc.values());
  }

  // Guardar y Publicar Ronda en Vivo
  document.getElementById('save-publish-round-btn')?.addEventListener('click', async () => {
    const tId = document.getElementById('score-tournament-select')?.value;
    const rSelVal = document.getElementById('score-round-select')?.value;
    const roundName = document.getElementById('score-round-name')?.value.trim() || 'Ronda Oficial';
    const t = state.tournaments.find(x => x.id === tId);
    if (!t || !firestoreDb) return;

    const roundId = rSelVal && rSelVal !== '__new__' ? rSelVal : `round_${Date.now()}`;
    const results = state.scoreDraftRows.map(row => {
      const pts = calcRowPoints(row.position, row.kills, t.scoringConfig);
      return {
        regId: row.regId,
        teamName: row.teamName,
        teamTag: row.teamTag,
        captainUid: row.captainUid,
        playerUids: row.playerUids,
        nicks: row.nicks,
        position: Number(row.position || 0),
        kills: Number(row.kills || 0),
        placementPoints: pts.placePts,
        killPoints: pts.killPts,
        totalPoints: pts.total
      };
    });

    const prevRounds = Array.isArray(t.rounds) ? [...t.rounds] : [];
    const existIdx = prevRounds.findIndex(r => r.id === roundId);
    const matchesLimit = Math.max(1, Number(t.matchesCount || 3));
    if (existIdx < 0 && prevRounds.length >= matchesLimit) {
      showToast(`Este torneo ya alcanzó el límite de ${matchesLimit} partidas configuradas.`, true);
      return;
    }
    const roundObj = {
      id: roundId,
      name: roundName,
      results,
      updatedAt: new Date().toISOString()
    };

    if (existIdx !== -1) prevRounds[existIdx] = roundObj;
    else prevRounds.push(roundObj);

    const confirmedRegs = state.adminRegistrations.filter(r => r.tournamentId === t.id && r.status === 'confirmado');
    const updatedLeaderboard = computeTournamentLeaderboard(prevRounds, t.scoringConfig, confirmedRegs);

    try {
      await firestoreDb.collection('tournaments').doc(t.id).update({
        rounds: prevRounds,
        leaderboard: updatedLeaderboard,
        status: t.status === 'abierto' || t.status === 'lleno' ? 'en_curso' : t.status
      });
      showToast(`¡${roundName} guardada! Tabla en Vivo actualizada al instante.`);
      renderAdminScoresPane(false);
      const rSel = document.getElementById('score-round-select');
      if (rSel) rSel.value = roundId;
      loadSelectedRoundIntoTable();
    } catch (err) {
      showToast(`Error publicando ronda: ${err.message}`, true);
    }
  });

  document.getElementById('delete-round-btn')?.addEventListener('click', async () => {
    const tId = document.getElementById('score-tournament-select')?.value;
    const rId = document.getElementById('score-round-select')?.value;
    const t = state.tournaments.find(x => x.id === tId);
    if (!t || !rId || rId === '__new__' || !firestoreDb) return;
    if (!confirm('¿Eliminar esta ronda y recalcular la Tabla en Vivo?')) return;

    const nextRounds = (t.rounds || []).filter(r => r.id !== rId);
    const confirmedRegs = state.adminRegistrations.filter(r => r.tournamentId === t.id && r.status === 'confirmado');
    const nextLb = computeTournamentLeaderboard(nextRounds, t.scoringConfig, confirmedRegs);

    await firestoreDb.collection('tournaments').doc(t.id).update({
      rounds: nextRounds,
      leaderboard: nextLb
    });
    showToast('Ronda eliminada y tabla recalculada.');
    renderAdminScoresPane(true);
  });

  // ================= 17. GENERADOR DE FLYER DE RESULTADOS (CANVAS PNG 1080x1350) =================
  function loadLogoImageForCanvas() {
    return new Promise(resolve => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => {
        const alt = new Image();
        alt.crossOrigin = 'anonymous';
        alt.onload = () => resolve(alt);
        alt.onerror = () => resolve(null);
        alt.src = 'assets/goxcup_logoo.jpeg';
      };
      img.src = 'goxcup_logoo.jpeg';
    });
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawCanvasTrophy(ctx, x, y, color, scale = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.strokeStyle = color;
    ctx.fillStyle = 'rgba(250, 204, 21, 0.12)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-13, -14); ctx.lineTo(13, -14); ctx.lineTo(11, 1);
    ctx.quadraticCurveTo(0, 15, -11, 1); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-13, -10); ctx.lineTo(-21, -10); ctx.lineTo(-21, -3);
    ctx.quadraticCurveTo(-20, 7, -9, 7);
    ctx.moveTo(13, -10); ctx.lineTo(21, -10); ctx.lineTo(21, -3);
    ctx.quadraticCurveTo(20, 7, 9, 7);
    ctx.moveTo(0, 15); ctx.lineTo(0, 23); ctx.moveTo(-9, 24); ctx.lineTo(9, 24);
    ctx.stroke();
    ctx.restore();
  }

  function drawCanvasMedal(ctx, x, y, color, scale = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.strokeStyle = color;
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-12, -23); ctx.lineTo(-4, -8); ctx.lineTo(0, -12);
    ctx.lineTo(4, -8); ctx.lineTo(12, -23);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 3, 13, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -3); ctx.lineTo(0, 9);
    ctx.moveTo(-6, 3); ctx.lineTo(6, 3);
    ctx.stroke();
    ctx.restore();
  }

  async function renderResultsFlyerCanvas(tournament) {
    const canvas = document.getElementById('results-flyer-canvas');
    if (!canvas || !tournament) return;
    if (document.fonts && document.fonts.ready) {
      try { await document.fonts.ready; } catch (e) { }
    }

    const ctx = canvas.getContext('2d');
    const W = 1080;
    const H = 1350;
    canvas.width = W;
    canvas.height = H;

    // 1. Fondo #060908 + Brillo Radial Verde Neón y Dorado
    ctx.fillStyle = '#060908';
    ctx.fillRect(0, 0, W, H);

    const gTop = ctx.createRadialGradient(W / 2, 110, 30, W / 2, 160, 560);
    gTop.addColorStop(0, 'rgba(34, 197, 94, 0.28)');
    gTop.addColorStop(1, 'rgba(6, 9, 8, 0)');
    ctx.fillStyle = gTop;
    ctx.fillRect(0, 0, W, 720);

    // Retícula cyber sutil
    ctx.strokeStyle = 'rgba(34, 197, 94, 0.05)';
    ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 45) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }
    for (let y = 0; y < H; y += 45) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }

    // Marco exterior neón
    drawRoundedRect(ctx, 28, 28, W - 56, H - 56, 26);
    ctx.strokeStyle = '#1c2922';
    ctx.lineWidth = 3;
    ctx.stroke();

    // 2. Cabecera + Logo Oficial goxcup_logoo.jpeg
    const logoImg = await loadLogoImageForCanvas();
    if (logoImg) {
      ctx.save();
      drawRoundedRect(ctx, 64, 58, 108, 108, 20);
      ctx.clip();
      ctx.drawImage(logoImg, 64, 58, 108, 108);
      ctx.restore();
      drawRoundedRect(ctx, 64, 58, 108, 108, 20);
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    ctx.fillStyle = '#4ade80';
    ctx.font = '800 22px "Oxanium", sans-serif';
    ctx.fillText('GOXCUP • RESULTADOS OFICIALES', 196, 88);

    ctx.fillStyle = '#f1f7f4';
    ctx.font = '800 44px "Oxanium", sans-serif';
    const cleanTitle = String(tournament.title || 'TORNEO GOXCUP').toUpperCase().slice(0, 34);
    ctx.fillText(cleanTitle, 196, 136);

    const roundsCount = Array.isArray(tournament.rounds) ? tournament.rounds.length : 0;
    ctx.fillStyle = '#9bb0a5';
    ctx.font = '700 21px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`${tournament.mode || 'Escuadra'}  •  ${tournament.region || 'Sudamérica'}  •  ${roundsCount} Ronda(s) Jugadas`, 196, 168);

    // Obtener Top 12
    const confirmedRegs = state.adminRegistrations.filter(r => r.tournamentId === tournament.id && r.status === 'confirmado');
    const lb = getEffectiveLeaderboard(tournament, confirmedRegs);
    const top12 = lb.slice(0, 12);

    // 3. Tarjetas Podio Top 3
    const podiumColors = [
      { bg: 'rgba(250, 204, 21, 0.15)', border: '#facc15', accent: '#facc15', label: '1° CAMPEÓN' },
      { bg: 'rgba(203, 213, 225, 0.11)', border: '#cbd5e1', accent: '#cbd5e1', label: '2° LUGAR' },
      { bg: 'rgba(251, 146, 60, 0.12)', border: '#fb923c', accent: '#fb923c', label: '3° LUGAR' }
    ];

    const cardW = 308;
    const cardH = 165;
    const startX = 64;
    const gap = 14;

    for (let i = 0; i < 3; i++) {
      const cx = startX + i * (cardW + gap);
      const cy = 204;
      const st = podiumColors[i];
      const row = top12[i];

      drawRoundedRect(ctx, cx, cy, cardW, cardH, 18);
      ctx.fillStyle = st.bg;
      ctx.fill();
      ctx.strokeStyle = st.border;
      ctx.lineWidth = i === 0 ? 3 : 2;
      ctx.stroke();

      ctx.fillStyle = st.accent;
      ctx.font = '800 20px "Oxanium", sans-serif';
      ctx.fillText(st.label, cx + 20, cy + 38);
      if (i === 0) drawCanvasTrophy(ctx, cx + cardW - 40, cy + 48, st.accent, 0.82);
      else drawCanvasMedal(ctx, cx + cardW - 40, cy + 54, st.accent, 0.9);

      const tName = row
        ? `${row.teamTag ? `[${row.teamTag}] ` : ''}${row.teamName}`.slice(0, 19)
        : '---';
      ctx.fillStyle = '#f1f7f4';
      ctx.font = '800 26px "Oxanium", sans-serif';
      ctx.fillText(tName, cx + 20, cy + 80);

      ctx.fillStyle = '#9bb0a5';
      ctx.font = '700 19px "JetBrains Mono", monospace';
      ctx.fillText(row ? `BOOYAH: ${row.booyahs} | KILLS: ${row.kills}` : '0 KILLS', cx + 20, cy + 116);

      ctx.fillStyle = i === 0 ? '#facc15' : '#4ade80';
      ctx.font = '800 26px "Oxanium", sans-serif';
      ctx.fillText(row ? `${row.totalPoints} PTS` : '0 PTS', cx + 20, cy + 148);
    }

    // 4. Tabla Oficial TOP 12
    const tableY = 402;
    drawRoundedRect(ctx, 64, tableY, W - 128, 54, 12);
    ctx.fillStyle = '#131c17';
    ctx.fill();
    ctx.strokeStyle = '#273b30';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#4ade80';
    ctx.font = '800 20px "Oxanium", sans-serif';
    ctx.fillText('#', 92, tableY + 34);
    ctx.fillText('EQUIPO / JUGADOR', 165, tableY + 34);
    ctx.fillText('BOOYAHS', 625, tableY + 34);
    ctx.fillText('KILLS', 775, tableY + 34);
    ctx.fillText('TOTAL PTS', 885, tableY + 34);

    const rowH = 62;
    for (let i = 0; i < 12; i++) {
      const ry = tableY + 64 + i * (rowH + 6);
      const r = top12[i];

      drawRoundedRect(ctx, 64, ry, W - 128, rowH, 11);
      ctx.fillStyle = i === 0 ? 'rgba(250, 204, 21, 0.12)' : (i % 2 === 0 ? '#0e1411' : '#111915');
      ctx.fill();
      ctx.strokeStyle = i === 0 ? 'rgba(250, 204, 21, 0.45)' : '#1c2922';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.fillStyle = i === 0 ? '#facc15' : (i < 3 ? '#4ade80' : '#9bb0a5');
      ctx.font = '800 23px "Oxanium", sans-serif';
      ctx.fillText(String(i + 1).padStart(2, '0'), 86, ry + 39);

      const displayTeam = r
        ? `${r.teamTag ? `[${r.teamTag}] ` : ''}${r.teamName}`.slice(0, 28)
        : '---';
      ctx.fillStyle = '#f1f7f4';
      ctx.font = '700 23px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(displayTeam, 165, ry + 39);

      ctx.fillStyle = '#e2ede7';
      ctx.font = '700 23px "JetBrains Mono", monospace';
      ctx.fillText(r ? String(r.booyahs || 0) : '-', 662, ry + 39);
      ctx.fillText(r ? String(r.kills || 0) : '-', 792, ry + 39);

      ctx.fillStyle = i === 0 ? '#facc15' : '#4ade80';
      ctx.font = '800 26px "Oxanium", sans-serif';
      ctx.fillText(r ? String(r.totalPoints || 0) : '-', 915, ry + 40);
    }

    // 5. Pie de Flyer
    ctx.fillStyle = '#687f73';
    ctx.font = '700 20px "Oxanium", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('GOXCUP  •  PLATAFORMA OFICIAL DE TORNEOS COMPETITIVOS FREE FIRE', W / 2, H - 46);
    ctx.textAlign = 'left';
  }

  document.getElementById('generate-flyer-btn')?.addEventListener('click', async () => {
    const tId = document.getElementById('score-tournament-select')?.value;
    const t = state.tournaments.find(x => x.id === tId);
    if (!t) return showToast('Selecciona primero un torneo.', true);

    await renderResultsFlyerCanvas(t);
    openModal('flyer-preview-modal');
  });

  document.getElementById('download-flyer-btn')?.addEventListener('click', () => {
    const canvas = document.getElementById('results-flyer-canvas');
    const tId = document.getElementById('score-tournament-select')?.value;
    const t = state.tournaments.find(x => x.id === tId);
    if (!canvas) return;

    const slug = String(t?.title || 'torneo').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32);
    const link = document.createElement('a');
    link.download = `GOXCUP-Resultados-${slug}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    showToast('Imagen PNG (1080x1350) descargada.');
  });

  document.getElementById('share-flyer-btn')?.addEventListener('click', () => {
    const canvas = document.getElementById('results-flyer-canvas');
    if (!canvas) return;
    canvas.toBlob(async blob => {
      if (!blob) return;
      const file = new File([blob], 'GOXCUP-Resultados.png', { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            title: 'Resultados Oficiales GOXCUP',
            text: 'Tabla Oficial de Resultados — GOXCUP Free Fire',
            files: [file]
          });
        } catch (e) { }
      } else {
        document.getElementById('download-flyer-btn')?.click();
      }
    }, 'image/png');
  });

  // ================= 18. ADMIN TAB 5: CONFIGURACIÓN GLOBAL, SECRETOS IA Y PUSH =================
  function populateAdminGlobalSettingsForm() {
    if (!state.adminUser) return;
    const cur = document.getElementById('cfg-default-currency');
    const waLbl = document.getElementById('cfg-wa-label');
    const waUrl = document.getElementById('cfg-wa-url');
    const pAct = document.getElementById('cfg-promo-active');
    const pImg = document.getElementById('cfg-promo-img');
    const pLink = document.getElementById('cfg-promo-link');
    const pBtn = document.getElementById('cfg-promo-btn');

    if (cur) cur.value = state.config.defaultCurrency || 'S/';
    if (waLbl) waLbl.value = state.config.whatsappGroupLabel || 'ÚNETE AL GRUPO OFICIAL DE WHATSAPP';
    if (waUrl) waUrl.value = state.config.whatsappGroupUrl || '';
    if (pAct) pAct.checked = Boolean(state.config.promoBanner?.active);
    if (pImg) pImg.value = state.config.promoBanner?.imageUrl || '';
    if (pLink) pLink.value = state.config.promoBanner?.linkUrl || '';
    if (pBtn) pBtn.value = state.config.promoBanner?.btnText || '';

    state.adminPaymentMethodsDraft = (state.config.paymentMethods || []).map(m => ({
      bank: m.bank || 'Yape',
      number: m.number || '',
      holder: m.holder || '',
      qrUrl: m.qrUrl || '',
      active: m.active !== false
    }));
    renderAdminPaymentMethodsDraft();
  }

  function renderAdminPaymentMethodsDraft() {
    const box = document.getElementById('cfg-payment-methods-list');
    if (!box) return;

    if (state.adminPaymentMethodsDraft.length === 0) {
      box.innerHTML = `<p style="font-size:0.82rem;color:var(--text-secondary);">No hay métodos de pago aún. Pulsa "+ Añadir Método de Pago" para agregar Yape, Plin, BCP, Binance, etc.</p>`;
      return;
    }

    box.innerHTML = state.adminPaymentMethodsDraft.map((m, idx) => `
      <div class="pm-admin-item">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <label class="checkbox-inline">
            <input type="checkbox" class="pm-in-active" data-idx="${idx}" ${m.active ? 'checked' : ''} />
            <strong>Método #${idx + 1} Activo</strong>
          </label>
          <button type="button" class="btn-danger-outline btn-xs" data-del-pm="${idx}">Eliminar</button>
        </div>
        <div class="form-grid-2">
          <div class="form-field">
            <label>Billetera / Banco *</label>
            <input type="text" class="input-field pm-in-bank" data-idx="${idx}" value="${escHtml(m.bank)}" placeholder="Yape / Plin / BCP / Binance" />
          </div>
          <div class="form-field">
            <label>Número Celular / Cuenta *</label>
            <input type="text" class="input-field font-mono pm-in-num" data-idx="${idx}" value="${escHtml(m.number)}" placeholder="987654321" />
          </div>
          <div class="form-field">
            <label>Nombre Completo del Titular (Candado OCR) *</label>
            <input type="text" class="input-field pm-in-holder" data-idx="${idx}" value="${escHtml(m.holder)}" placeholder="Nombre Apellido" />
          </div>
          <div class="form-field">
            <label>URL de Imagen QR (Opcional)</label>
            <input type="url" class="input-field pm-in-qr" data-idx="${idx}" value="${escHtml(m.qrUrl)}" placeholder="https://.../qr.png" />
          </div>
        </div>
      </div>
    `).join('');

    box.querySelectorAll('.pm-in-active').forEach(el => {
      el.addEventListener('change', e => { state.adminPaymentMethodsDraft[Number(el.dataset.idx)].active = e.target.checked; });
    });
    box.querySelectorAll('.pm-in-bank').forEach(el => {
      el.addEventListener('input', e => { state.adminPaymentMethodsDraft[Number(el.dataset.idx)].bank = e.target.value; });
    });
    box.querySelectorAll('.pm-in-num').forEach(el => {
      el.addEventListener('input', e => { state.adminPaymentMethodsDraft[Number(el.dataset.idx)].number = e.target.value; });
    });
    box.querySelectorAll('.pm-in-holder').forEach(el => {
      el.addEventListener('input', e => { state.adminPaymentMethodsDraft[Number(el.dataset.idx)].holder = e.target.value; });
    });
    box.querySelectorAll('.pm-in-qr').forEach(el => {
      el.addEventListener('input', e => { state.adminPaymentMethodsDraft[Number(el.dataset.idx)].qrUrl = e.target.value; });
    });
    box.querySelectorAll('[data-del-pm]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.adminPaymentMethodsDraft.splice(Number(btn.getAttribute('data-del-pm')), 1);
        renderAdminPaymentMethodsDraft();
      });
    });
  }

  document.getElementById('cfg-add-pm-btn')?.addEventListener('click', () => {
    state.adminPaymentMethodsDraft.push({ bank: 'Yape', number: '', holder: '', qrUrl: '', active: true });
    renderAdminPaymentMethodsDraft();
  });

  document.getElementById('admin-global-settings-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    if (!firestoreDb || !state.adminUser) return;

    const cleanMethods = state.adminPaymentMethodsDraft
      .map(m => ({
        bank: String(m.bank || '').trim(),
        number: String(m.number || '').trim(),
        holder: String(m.holder || '').trim(),
        qrUrl: String(m.qrUrl || '').trim(),
        active: Boolean(m.active)
      }))
      .filter(m => m.bank || m.number || m.holder);

    const payload = {
      defaultCurrency: document.getElementById('cfg-default-currency').value || 'S/',
      whatsappGroupLabel: document.getElementById('cfg-wa-label').value.trim() || 'ÚNETE AL GRUPO OFICIAL DE WHATSAPP',
      whatsappGroupUrl: document.getElementById('cfg-wa-url').value.trim(),
      promoBanner: {
        active: document.getElementById('cfg-promo-active').checked,
        imageUrl: document.getElementById('cfg-promo-img').value.trim(),
        linkUrl: document.getElementById('cfg-promo-link').value.trim(),
        btnText: document.getElementById('cfg-promo-btn').value.trim()
      },
      paymentMethods: cleanMethods,
      // Jamás guardamos la API Key en goxcup_config (reside exclusivamente en settings/admin_secrets)
      visionApiConfig: {
        provider: state.adminSecrets.provider || 'gemini',
        hasConfiguredKey: Boolean(state.adminSecrets.apiKey || state.adminSecrets.endpointUrl)
      },
      updatedAt: new Date().toISOString()
    };

    try {
      await firestoreDb.collection('settings').doc('goxcup_config').set(payload);
      showToast('Configuración global y métodos de pago guardados.');
    } catch (err) {
      showToast(`Error guardando configuración: ${err.message}`, true);
    }
  });

  // Guardar API Key de Visión IA exclusivamente en settings/admin_secrets
  document.getElementById('admin-secrets-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    if (!firestoreDb || !state.adminUser) return;

    const provider = document.getElementById('sec-provider').value || 'gemini';
    const apiKey = document.getElementById('sec-api-key').value.trim();
    const endpointUrl = document.getElementById('sec-endpoint-url').value.trim();

    try {
      await firestoreDb.collection('settings').doc('admin_secrets').set({
        provider,
        apiKey,
        endpointUrl,
        updatedBy: state.adminUser.email || '',
        updatedAt: new Date().toISOString()
      });
      state.adminSecrets = { provider, apiKey, endpointUrl };
      updateAiModeIndicator();
      showToast('Credenciales privadas de Visión IA guardadas en settings/admin_secrets.');
    } catch (err) {
      showToast(`Error guardando admin_secrets: ${err.message}`, true);
    }
  });

  // Envío de Notificación Push Global personalizada (Render Backend)
  document.getElementById('admin-push-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = document.getElementById('push-submit-btn');
    const title = document.getElementById('push-title')?.value.trim();
    const body = document.getElementById('push-body')?.value.trim();
    if (!title || !body) return;

    try {
      if (btn) btn.disabled = true;
      const data = await sendRenderPushNotification(title, body);
      showToast(`¡Notificación Push enviada (${data.enviados ?? 'OK'} dispositivos)!`);
      e.target.reset();
    } catch (err) {
      showToast(`Error enviando Push: ${err.message}`, true);
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  // ================= 19. ARRANQUE INICIAL =================
  initPublicListeners();
  renderTournamentsGrid();
  renderMyTournamentsTab();
  renderGlobalRanking();
  syncRouteView();

  window.goxcupApp = {
    hardRefresh: hardRefreshPwa,
    switchPublicTab,
    openTournamentDetailModal,
    openRegistrationModal
  };
});
