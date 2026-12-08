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
    mostKillsBonusEnabled: false,
    mostKillsBonusPoints: 3,
    placementPoints: {
      1: 15, 2: 12, 3: 10, 4: 8, 5: 7, 6: 6, 7: 5, 8: 4, 9: 3, 10: 2,
      11: 0, 12: 0, 13: 0, 14: 0, 15: 0, 16: 0, 17: 0, 18: 0,
      19: 0, 20: 0, 21: 0, 22: 0, 23: 0, 24: 0
    }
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
    playerProfile: loadLocalProfile(),
    playerCloudStats: null,
    myRegistrations: [],
    adminUser: null,
    adminRegistrations: [],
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
  const GOX_ICON_PATHS = {
    flame: '<path d="M12 22c4.2 0 7-2.7 7-6.5 0-2.8-1.5-4.8-4.4-7.5.1 2.1-.6 3.2-1.7 4-1.1-3.9-2.8-6.5-5.7-9-.1 3.6-.8 5.7-2.1 7.8C3.8 14.8 5.4 22 12 22Z"/><path d="M12 22c-2.1-1.2-2.8-3.2-1.8-5.1.7-1.2 1.6-1.9 2-3.1 2.2 2.1 3.3 4.9-.2 8.2Z"/>',
    trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0V4Z"/><path d="M8 6H4v2a4 4 0 0 0 4 4"/><path d="M16 6h4v2a4 4 0 0 1-4 4"/><path d="M12 13v5"/><path d="M8 21h8"/><path d="M9 18h6"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
    map: '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Z"/><path d="M9 3v15M15 6v15"/>',
    crown: '<path d="m2 8 5 4 5-7 5 7 5-4-2 12H4L2 8Z"/><path d="M5 21h14"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    paperclip: '<path d="m8 12.5 7.1-7.1a3.2 3.2 0 0 1 4.5 4.5l-9.2 9.2a5 5 0 0 1-7.1-7.1l9.2-9.2"/>',
    alert: '<path d="M10.3 3.9 2.6 17.2A2 2 0 0 0 4.3 20h15.4a2 2 0 0 0 1.7-2.8L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>',
    circleCheck: '<circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/>',
    circleDot: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/>',
    circleX: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6m0-6-6 6"/>',
    hourglass: '<path d="M5 3h14M5 21h14M7 3c0 5 5 5 5 9s-5 4-5 9M17 3c0 5-5 5-5 9s5 4 5 9"/>',
    smartphone: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/>',
    unlock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 7.7-1.5"/>',
    lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    pin: '<path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
    skull: '<path d="M12 3a8 8 0 0 0-5 14.2V21h10v-3.8A8 8 0 0 0 12 3Z"/><circle cx="9" cy="11" r="1.4"/><circle cx="15" cy="11" r="1.4"/><path d="M10 16h4m-2-2v2"/>',
    medal: '<circle cx="12" cy="15" r="7"/><path d="m8 3 2 6m6-6-2 6"/><path d="m12 10 1.5 2.5 3 .4-2.2 2.1.5 3-2.8-1.5-2.8 1.5.5-3-2.2-2.1 3-.4L12 10Z"/>',
    externalLink: '<path d="M14 4h6v6"/><path d="m20 4-9 9"/><path d="M18 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h6"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9m-4 4 3 3m-6-1 3 3"/>',
    chart: '<path d="M3 3v18h18"/><path d="m7 14 4-4 3 3 6-7"/>',
    pencil: '<path d="m3 17.3 11.5-11.5a2.1 2.1 0 0 1 3 3L6 20.3 3 21l.7-3.7Z"/><path d="m13 7 4 4"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2m-11 0 1 15h12l1-15M10 11v6m4-6v6"/>',
    star: '<path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.4l6.1-.9L12 3Z"/>'
  };

  function goxIcon(name, size = 16) {
    const path = GOX_ICON_PATHS[name] || GOX_ICON_PATHS.star;
    return `<svg class="gox-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${path}</svg>`;
  }

  const uidNickMemoryCache = new Map();
  const UID_NICK_CACHE_KEY = 'goxcup_uid_nick_cache_v1';
  const UID_NICK_CACHE_TTL = 24 * 60 * 60 * 1000;

  function normalizeFreeFireNick(value) {
    const homoglyphs = { 'а':'a', 'е':'e', 'о':'o', 'р':'p', 'с':'c', 'х':'x', 'у':'y', 'і':'i', 'ј':'j', 'к':'k', 'м':'m', 'т':'t', 'в':'b', 'н':'h' };
    return String(value || '')
      .normalize('NFKC')
      .normalize('NFD')
      .replace(/[\\u0300-\\u036f]/g, '')
      .toLowerCase()
      .replace(/[аеорсхуіјкмтвн]/g, ch => homoglyphs[ch] || ch)
      .replace(/[^a-z0-9]/g, '');
  }

  function nickSimilarity(a, b) {
    const left = normalizeFreeFireNick(a);
    const right = normalizeFreeFireNick(b);
    if (!left || !right) return 0;
    if (left === right || left.includes(right) || right.includes(left)) return 1;
    const maxLen = Math.max(left.length, right.length);
    if (maxLen < 3) return 0;
    let previous = Array.from({ length: right.length + 1 }, (_, i) => i);
    for (let i = 1; i <= left.length; i++) {
      const current = [i];
      for (let j = 1; j <= right.length; j++) {
        current[j] = Math.min(
          current[j - 1] + 1,
          previous[j] + 1,
          previous[j - 1] + (left[i - 1] === right[j - 1] ? 0 : 1)
        );
      }
      previous = current;
    }
    return 1 - previous[right.length] / maxLen;
  }

  function bestNickSimilarity(nick, ocrLine) {
    const candidate = normalizeFreeFireNick(nick);
    const line = normalizeFreeFireNick(ocrLine);
    if (candidate.length < 3 || line.length < 3) return 0;
    if (line.includes(candidate)) return 1;
    const tokens = String(ocrLine || '').split(/[^\\p{L}\\p{N}]+/u).filter(Boolean);
    let best = tokens.reduce((max, token) => Math.max(max, nickSimilarity(candidate, token)), 0);
    const minLen = Math.max(3, candidate.length - 1);
    const maxLen = Math.min(line.length, candidate.length + 1);
    for (let size = minLen; size <= maxLen; size++) {
      for (let i = 0; i + size <= line.length; i++) {
        best = Math.max(best, nickSimilarity(candidate, line.slice(i, i + size)));
        if (best >= 0.99) return 1;
      }
    }
    return best;
  }

  async function lookupFreeFireNick(uid) {
    const cleanUid = String(uid || '').trim();
    if (!/^[0-9]{5,15}$/.test(cleanUid)) return null;
    const now = Date.now();
    if (uidNickMemoryCache.has(cleanUid)) return uidNickMemoryCache.get(cleanUid);

    try {
      const stored = JSON.parse(localStorage.getItem(UID_NICK_CACHE_KEY) || '{}');
      const cached = stored[cleanUid];
      if (cached && cached.nick && now - Number(cached.timestamp || 0) < UID_NICK_CACHE_TTL) {
        uidNickMemoryCache.set(cleanUid, cached.nick);
        return cached.nick;
      }
    } catch (e) { }

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 3200);
    try {
      const endpoint = `https://hedam-backend.onrender.com/api/consultar-uid?uid=${encodeURIComponent(cleanUid)}`;
      const response = await fetch(endpoint, {
        method: 'GET',
        headers: { 'Accept': 'application/json' },
        signal: controller.signal,
        cache: 'no-store',
        credentials: 'omit'
      });
      if (!response.ok) return null;
      const data = await response.json();
      const nick = String(
        data?.nick || data?.nickname || data?.nombre ||
        data?.player?.nick || data?.player?.nickname ||
        data?.data?.nick || data?.data?.nickname ||
        data?.result?.nick || data?.result?.nickname || ''
      ).trim();
      if (!nick) return null;
      uidNickMemoryCache.set(cleanUid, nick);
      try {
        const cacheData = JSON.parse(localStorage.getItem(UID_NICK_CACHE_KEY) || '{}');
        cacheData[cleanUid] = { nick, timestamp: now };
        const entries = Object.entries(cacheData)
          .sort((a, b) => Number(b[1]?.timestamp || 0) - Number(a[1]?.timestamp || 0))
          .slice(0, 200);
        localStorage.setItem(UID_NICK_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
      } catch (e) { }
      return nick;
    } catch (e) {
      return null;
    } finally {
      window.clearTimeout(timeoutId);
    }
  }

  function attachUidNickLookup(uidInput, nickInput) {
    if (!uidInput || !nickInput || uidInput.dataset.uidLookupBound === '1') return;
    uidInput.dataset.uidLookupBound = '1';
    const hint = document.createElement('small');
    hint.className = 'uid-lookup-hint';
    hint.setAttribute('aria-live', 'polite');
    nickInput.insertAdjacentElement('afterend', hint);

    const suggest = async () => {
      const uid = String(uidInput.value || '').trim();
      if (!/^[0-9]{5,15}$/.test(uid)) {
        hint.textContent = '';
        return;
      }
      if (uid === uidInput.dataset.uidLookupLast) return;
      uidInput.dataset.uidLookupLast = uid;
      hint.textContent = 'Consultando nick asociado al UID en segundo plano…';
      const nick = await lookupFreeFireNick(uid);
      if (uidInput.value.trim() !== uid) return;
      if (nick) {
        hint.textContent = `Nick encontrado: ${nick}. Verifica que sea tu cuenta.`;
        if (!nickInput.value.trim() || nickInput.dataset.uidAutofill === '1') {
          nickInput.value = nick;
          nickInput.dataset.uidAutofill = '1';
        }
      } else {
        hint.textContent = 'No se pudo consultar el UID ahora. Puedes continuar y escribir el nick manualmente.';
      }
    };
    uidInput.addEventListener('blur', suggest);
    uidInput.addEventListener('change', suggest);
  }

  attachUidNickLookup(document.getElementById('prof-uid'), document.getElementById('prof-nick'));

  function escHtml(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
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
    if (status === 'en_curso') return `${goxIcon('flame', 14)} EN CURSO AHORA`;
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
        return `<span class="badge badge-live">● EN CURSO</span>`;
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
        showToast('Usa el menú de tu navegador (⋮ o Compartir) -> "Instalar aplicación" o "Agregar a inicio".');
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
        await firestoreDb.collection('fcm_tokens').doc(token).set({
          plataforma: navigator.platform || 'Web',
          app: 'GOXCUP',
          uidJugador: state.playerProfile?.uid || '',
          fechaRegistro: new Date().toISOString(),
          ultimoUso: new Date().toISOString()
        }, { merge: true });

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

    if (isAdminHash()) {
      clientView?.classList.add('view-hidden');
      mobNav?.classList.add('view-hidden');
      if (state.adminUser) {
        loginView?.classList.add('view-hidden');
        dashView?.classList.remove('view-hidden');
        renderAdminAll();
      } else {
        dashView?.classList.add('view-hidden');
        loginView?.classList.remove('view-hidden');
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

  // ================= 7. FIREBASE AUTHENTICATION PARA ADMIN & SECRETOS =================
  if (firebaseAuth) {
    firebaseAuth.onAuthStateChanged(async user => {
      state.adminUser = user || null;
      const emailPill = document.getElementById('admin-user-email');
      if (emailPill) emailPill.textContent = user ? user.email : '';

      if (user) {
        startAdminListeners();
        await loadAdminSecrets();
      } else {
        stopAdminListeners();
        state.adminSecrets = { provider: 'gemini', apiKey: '', endpointUrl: '' };
      }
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

    // 4) Si el jugador ya tenía su UID vinculado localmente, escuchar sus inscripciones y stats
    if (state.playerProfile?.uid) {
      subscribePlayerRealtime(state.playerProfile.uid);
    }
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

  ['filter-region', 'filter-mode', 'filter-platform', 'filter-cost'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', e => {
      if (id === 'filter-region') state.filters.region = e.target.value;
      if (id === 'filter-mode') state.filters.mode = e.target.value;
      if (id === 'filter-platform') state.filters.platform = e.target.value;
      if (id === 'filter-cost') state.filters.cost = e.target.value;
      renderTournamentsGrid();
    });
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
        const hay = `${t.title || ''} ${t.region || ''} ${t.mode || ''} ${t.platform || 'Móvil'} ${t.prizePoolText || ''}`.toLowerCase();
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
                ${t.isPinned ? `<span class="badge badge-gold">★ DESTACADO</span>` : ''}
                <span class="badge badge-dark-pill">${escHtml(t.mode || 'Escuadra')}</span>
                <span class="badge badge-dark-pill">${escHtml(t.platform || 'Móvil')}</span>
                <span class="badge badge-dark-pill">${escHtml(t.region || 'Sudamérica')}</span>
                <span class="badge badge-dark-pill">${Math.max(1, Number(t.matchesCount || 3))} partidas</span>
              </div>
              ${getStatusBadgeHtml(t.status)}
            </div>
            <span class="t-fee-tag ${isFree ? 'is-free' : ''}">${escHtml(formatMoney(fee, t.currency))}</span>
          </div>

          <div class="t-body">
            <h3 class="t-title">${escHtml(t.title)}</h3>

            <div class="t-prize-highlight">
              <span class="t-prize-label">${goxIcon('trophy')} PREMIO TOTAL</span>
              <span class="t-prize-val">${escHtml(t.prizePoolText || 'Premio Oficial')}</span>
            </div>

            <div class="t-meta-row">
              <span>${goxIcon('calendar')} ${escHtml(formatDateTime(t.startAt))}</span>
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
        <span class="badge">${escHtml(t.platform || 'Móvil')}</span>
        <span class="badge">${Math.max(1, Number(t.matchesCount || 3))} partidas</span>
        <span class="badge">${escHtml(t.region)}</span>
        <span class="badge badge-gold">${goxIcon('trophy')} ${escHtml(t.prizePoolText)}</span>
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
              <div><span class="kpi-label">Inicio Oficial</span><div><strong>${escHtml(formatDateTime(t.startAt))}</strong></div></div>
              <div><span class="kpi-label">Inscripción</span><div><strong>${escHtml(formatMoney(t.entryFee, t.currency))}</strong></div></div>
              <div><span class="kpi-label">Cupos Confirmados</span><div><strong class="font-mono">${confirmed} / ${maxSlots}</strong></div></div>
              <div><span class="kpi-label">Partidas del torneo</span><div><strong class="font-mono">${Math.max(1, Number(t.matchesCount || 3))}</strong></div></div>
              <div><span class="kpi-label">Plataforma</span><div><strong>${escHtml(t.platform || 'Móvil')}</strong></div></div>
            </div>
          </div>

          <div class="subcard-box">
            <div class="label-row-between">
              <h4 class="font-display">Sistema Oficial de Puntuación</h4>
              <span class="badge badge-neon">Kills: +${escHtml(sc.killPoints ?? 1)} pt c/u</span>
              ${sc.mostKillsBonusEnabled ? `<span class="badge badge-gold">Bonus más kills: +${escHtml(sc.mostKillsBonusPoints ?? 3)} pts</span>` : '<span class="badge">Bonus de más kills desactivado</span>'}
            </div>
            <div class="placement-points-grid">${placementChips}</div>
          </div>
        </div>
      `;
    } else if (tab === 'rules') {
      const lines = String(t.rules || DEFAULT_FF_RULES)
        .split(/\r?\n/)
        .map(l => l.replace(/^[\-\*•\d.)\s]+/, '').trim())
        .filter(Boolean);

      body.innerHTML = `
        <ul class="rules-list">
          ${lines.map((line, i) => `
            <li>
              <span class="rule-bullet font-mono">${String(i + 1).padStart(2, '0')} ✓</span>
              <span>${escHtml(line)}</span>
            </li>
          `).join('')}
        </ul>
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
      const mvpRow = getMvpRow(lb);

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
                    ${goxIcon('map')} ${escHtml(rd.name || 'Ronda')} — ${rRows.length} equipos registrados
                  </summary>
                  <div class="table-responsive" style="margin-top:10px;">
                    <table class="esports-table">
                      <thead>
                        <tr><th>Pos. Partida</th><th>Equipo / Jugador</th><th>Kills</th><th>Pts Pos.</th><th>Total Ronda</th></tr>
                      </thead>
                      <tbody>
                        ${rRows.map(rr => `
                          <tr>
                            <td class="font-mono">#${escHtml(rr.position || '-')} ${Number(rr.position) === 1 ? goxIcon('crown', 13) : ''}</td>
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
            <span class="t-prize-label">${goxIcon('target')} ${t.status === 'finalizado' ? 'MVP DEL TORNEO' : 'MVP DE KILLS EN VIVO'}</span>
            <span class="t-prize-val">${mvpRow.teamTag ? `[${escHtml(mvpRow.teamTag)}] ` : ''}${escHtml(mvpRow.teamName)} — ${mvpRow.kills} KILLS · ${mvpRow.totalPoints} PTS</span>
            <small class="mvp-criteria">Criterio: mayor cantidad de kills acumuladas; en empate, mayor puntaje total. ${t.status === 'finalizado' ? 'MVP definitivo del torneo.' : 'Cálculo provisional en tiempo real.'}</small>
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
                <th>Bonus</th>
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
                      ${rank === 1 && row.totalPoints > 0 ? `<span class="badge badge-gold">${goxIcon('crown', 13)} TOP 1</span>` : ''}
                      ${isMvp ? `<span class="badge badge-neon">${goxIcon('target', 13)} MVP</span>` : ''}
                    </td>
                    <td class="font-mono">${escHtml(row.booyahs || 0)}</td>
                    <td class="font-mono">${escHtml(row.kills || 0)}</td>
                    <td class="font-mono">${escHtml(row.placementPoints || 0)}</td>
                    <td class="font-mono">${escHtml(row.bonusPoints || 0)}</td>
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

    confirmedRegs.forEach(reg => {
      map.set(reg.id, {
        regId: reg.id,
        teamName: reg.teamName || reg.captainName || 'Equipo',
        teamTag: reg.teamTag || '',
        captainUid: reg.captainUid || '',
        playerUids: Array.isArray(reg.playerUids) ? reg.playerUids : [],
        nicks: Array.isArray(reg.rosterSnapshot) && reg.rosterSnapshot.length ? reg.rosterSnapshot.map(p => p.nick) : (Array.isArray(reg.players) ? reg.players.map(p => p.nick) : []),
        booyahs: 0,
        kills: 0,
        placementPoints: 0,
        killPoints: 0,
        totalPoints: 0,
        roundsPlayed: 0,
        bonusPoints: 0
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
            roundsPlayed: 0,
            bonusPoints: 0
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
    if (sc.mostKillsBonusEnabled) {
      const maxKills = arr.reduce((max, row) => Math.max(max, Number(row.kills || 0)), 0);
      const bonus = Math.max(0, Number(sc.mostKillsBonusPoints ?? 3));
      if (maxKills > 0 && bonus > 0) {
        arr.forEach(row => {
          if (Number(row.kills || 0) === maxKills) {
            row.bonusPoints = bonus;
            row.totalPoints += bonus;
          }
        });
      }
    }
    arr.sort((a, b) => {}
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
      if (b.booyahs !== a.booyahs) return b.booyahs - a.booyahs;
      if (b.kills !== a.kills) return b.kills - a.kills;
      if (b.placementPoints !== a.placementPoints) return b.placementPoints - a.placementPoints;
      return String(a.teamName).localeCompare(String(b.teamName));
    });
    return arr;
  }

  function getMvpRow(leaderboard = []) {
    return (Array.isArray(leaderboard) ? leaderboard : [])
      .filter(row => Number(row.kills || 0) > 0)
      .sort((a, b) => {
        if (Number(b.kills || 0) !== Number(a.kills || 0)) return Number(b.kills || 0) - Number(a.kills || 0);
        if (Number(b.totalPoints || 0) !== Number(a.totalPoints || 0)) return Number(b.totalPoints || 0) - Number(a.totalPoints || 0);
        return String(a.teamName || '').localeCompare(String(b.teamName || ''));
      })[0] || null;
  }

  function getEffectiveLeaderboard(tournament, confirmedParticipants = []) {
    if (Array.isArray(tournament?.rounds) && tournament.rounds.length > 0) {
      return computeTournamentLeaderboard(tournament.rounds, tournament.scoringConfig, confirmedParticipants);
    }
    if (Array.isArray(tournament?.leaderboard) && tournament.leaderboard.length > 0) {
      return tournament.leaderboard;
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

  function openRegistrationModal(tournamentId) {
    const t = state.tournaments.find(x => x.id === tournamentId);
    if (!t) return;

    state.regModalTournamentId = tournamentId;
    state.currentOcrResult = null;
    state.currentReceiptFile = null;
    state.isRunningOcr = false;

    document.getElementById('reg-tournament-id').value = t.id;
    document.getElementById('regm-badge').textContent = `${t.mode.toUpperCase()} • ${t.region.toUpperCase()}`;
    document.getElementById('regm-title').textContent = t.title;
    document.getElementById('reg-form-error')?.classList.add('view-hidden');

    // Campos dinámicos según modalidad.
    const isSolo = t.mode === 'Solo';
    const isSquadMode = t.mode === 'Escuadra' || t.mode === 'Duelo de Escuadras';
    const teamNameWrap = document.getElementById('reg-team-name-wrap');
    const teamNameInput = document.getElementById('reg-team-name');
    const teamTagInput = document.getElementById('reg-team-tag');
    const teamTagLabel = document.getElementById('reg-team-tag-label');
    const capRoleBadge = document.getElementById('reg-captain-role-badge');

    if (isSolo) {
      teamNameWrap?.classList.add('view-hidden');
      if (teamNameInput) { teamNameInput.required = false; teamNameInput.value = ''; }
      if (teamTagInput) { teamTagInput.required = false; teamTagInput.value = ''; }
      if (teamTagLabel) teamTagLabel.textContent = 'Tag de Clan (Opcional)';
      if (capRoleBadge) capRoleBadge.textContent = 'DATOS DEL JUGADOR (SOLO)';
    } else {
      teamNameWrap?.classList.remove('view-hidden');
      if (teamNameInput) { teamNameInput.required = true; teamNameInput.value = ''; }
      if (teamTagInput) { teamTagInput.required = true; teamTagInput.value = ''; }
      if (teamTagLabel) teamTagLabel.textContent = 'Tag del Equipo (2-5 letras) *';
      if (capRoleBadge) capRoleBadge.textContent = 'CAPITÁN (JUGADOR 1)';
    }

    // Autocompletar Capitán si el usuario ya vinculó su perfil
    const autofillNotice = document.getElementById('reg-autofill-notice');
    if (state.playerProfile?.uid) {
      document.getElementById('reg-cap-uid').value = state.playerProfile.uid || '';
      document.getElementById('reg-cap-nick').value = state.playerProfile.nick || '';
      document.getElementById('reg-cap-whatsapp').value = state.playerProfile.whatsapp || '';
      document.getElementById('reg-cap-country').value = state.playerProfile.country || state.playerProfile.region || 'Perú';
      autofillNotice?.classList.remove('view-hidden');
    } else {
      document.getElementById('reg-cap-uid').value = '';
      document.getElementById('reg-cap-nick').value = '';
      document.getElementById('reg-cap-whatsapp').value = '';
      document.getElementById('reg-cap-country').value = 'Perú';
      autofillNotice?.classList.add('view-hidden');
    }

    // Renderizar campos extra de jugadores según Dúo o Escuadra
    const extraContainer = document.getElementById('reg-extra-players-container');
    if (extraContainer) {
      if (t.mode === 'Dúo') {
        extraContainer.innerHTML = buildExtraPlayerCardHtml(2, 'JUGADOR 2 (TITULAR)', true);
      } else if (isSquadMode) {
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

    attachUidNickLookup(document.getElementById('reg-cap-uid'), document.getElementById('reg-cap-nick'));
    extraContainer?.querySelectorAll('[data-extra-player]').forEach(card => {
      attachUidNickLookup(card.querySelector('.extra-p-uid'), card.querySelector('.extra-p-nick'));
    });
    if (document.getElementById('reg-cap-uid')?.value) {
      document.getElementById('reg-cap-uid').dispatchEvent(new Event('change'));
    }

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
    if (lbl) lbl.innerHTML = `${goxIcon('paperclip')} ${escHtml(file.name)}`;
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
          <strong>${goxIcon('alert', 15)} Revisión Manual Requerida</strong>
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
          <strong style="color:#4ade80;">${goxIcon('circleCheck', 13)} SEMÁFORO VERDE — COMPROBANTE VERIFICADO</strong>
          <span class="badge badge-neon font-mono">OP: ${escHtml(res.nroOperacion)}</span>
        </div>
        <p>${escHtml(res.mensajeUsuario)}</p>
        <div class="font-mono" style="font-size:0.78rem;color:var(--text-secondary);">
          Monto: ${escHtml(montoTxt)} • Destino: ${escHtml(res.destino || '-')} • Fecha: ${escHtml(res.fechaHoraTexto || 'Hoy')}
        </div>
      `;
      submitBtn.disabled = false;
      submitBtn.innerHTML = `<span>✓ Confirmar Cupo Automáticamente</span>`;
    } else if (res.semaforo === 'AMARILLO') {
      const detalles = Array.isArray(res.erroresDetallados) && res.erroresDetallados.length
        ? res.erroresDetallados.map(d => `<li>• ${escHtml(d)}</li>`).join('')
        : `<li>• ${escHtml(res.mensajeUsuario)}</li>`;

      resBox.className = 'ocr-traffic-card semaforo-amarillo';
      resBox.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <strong style="color:var(--gold);">${goxIcon('circleDot', 13)} SEMÁFORO AMARILLO — PASA A REVISIÓN DEL ADMIN</strong>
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
          <strong style="color:var(--error-red);">${goxIcon('circleX', 13)} SEMÁFORO ROJO — COMPROBANTE BLOQUEADO</strong>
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

    const t = state.tournaments.find(x => x.id === state.regModalTournamentId);
    if (!t) return showRegError('Torneo no encontrado.');

    const capUid = String(document.getElementById('reg-cap-uid')?.value || '').trim();
    const capNick = String(document.getElementById('reg-cap-nick')?.value || '').trim();
    const capWhatsapp = String(document.getElementById('reg-cap-whatsapp')?.value || '').trim();
    const country = String(document.getElementById('reg-cap-country')?.value || 'Perú').trim();

    if (!/^[0-9]{5,15}$/.test(capUid)) {
      return showRegError('El UID del Capitán debe contener entre 5 y 15 dígitos numéricos.');
    }
    if (!capNick) return showRegError('Ingresa el Nick del Capitán.');

    const isSolo = t.mode === 'Solo';
    const rawTeamName = String(document.getElementById('reg-team-name')?.value || '').trim();
    const rawTeamTag = String(document.getElementById('reg-team-tag')?.value || '').trim().toUpperCase();
    const teamName = isSolo ? capNick : rawTeamName;
    const teamTag = rawTeamTag;

    if (!isSolo && !teamTag) return showRegError('Ingresa el Tag de tu Equipo (2-5 letras).');

    const players = [{ uid: capUid, nick: capNick, role: 'capitan' }];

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
      players.push({
        uid: pUid,
        nick: pNick,
        role: Number(num) === 5 ? 'suplente' : 'titular'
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
      let assignedTeamName = teamName;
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
        const registrationOrder = Math.max(Number(tData.registrationSequence || 0), currConfirmed + currPending) + 1;
        assignedTeamName = isSolo ? capNick : (rawTeamName || `${tData.mode === 'Dúo' ? 'DÚO' : 'ESCUADRA'} #${registrationOrder}`);

        if (targetStatus === 'confirmado' && currConfirmed >= maxSlots) {
          throw new Error('¡Lo sentimos! Se acaba de ocupar el último cupo confirmado del torneo.');
        }

        if (usedOpRef) {
          const usedSnap = await tx.get(usedOpRef);
          if (usedSnap.exists) {
            throw new Error(`El N° de operación ${nroOperacion} ya fue utilizado en otra inscripción.`);
          }
        }

        const regPayload = {
          tournamentId: t.id,
          tournamentTitle: tData.title || t.title,
          mode: tData.mode || t.mode,
          region: tData.region || t.region,
          teamName: assignedTeamName,
          teamTag,
          registrationOrder,
          rosterLocked: true,
          rosterLockedAt: nowIso,
          rosterSnapshot: players.map(p => ({ uid: p.uid, nick: p.nick, role: p.role })),
          captainName: capNick,
          captainUid: capUid,
          captainWhatsapp: capWhatsapp,
          country,
          players,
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
            registrationSequence: registrationOrder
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
            registrationSequence: registrationOrder
          });
        }
      });

      // Guardar y vincular perfil local del Capitán automáticamente para facilitar acceso a Mis Torneos
      saveAndSyncPlayerProfile({
        uid: capUid,
        nick: capNick,
        whatsapp: capWhatsapp,
        region: t.region || 'Sudamérica',
        country
      }, true);

      closeModal('registration-modal');
      showRegistrationPassModal({
        regId: newRegRef.id,
        tournament: t,
        teamName: assignedTeamName,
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
            ${isConfirmed ? '✓ CUPO OFICIAL CONFIRMADO' : '${goxIcon('hourglass', 14)} COMPROBANTE EN REVISIÓN'}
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
              <span>${goxIcon('smartphone')} Unirse al Grupo Oficial de WhatsApp</span>
            </a>
          ` : ''}
          <button type="button" class="btn-primary w-full" id="pass-goto-my-tournaments">
            Ir a Mis Torneos y Bóveda de Sala →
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

  // ================= 12. PERFIL DEL JUGADOR, MIS TORNEOS Y BÓVEDA DE SALA =================
  function populateProfileFormFromState() {
    if (!state.playerProfile) return;
    const p = state.playerProfile;
    const fUid = document.getElementById('prof-uid');
    const fNick = document.getElementById('prof-nick');
    const fWa = document.getElementById('prof-whatsapp');
    const fReg = document.getElementById('prof-region');
    const fCountry = document.getElementById('prof-country');
    if (fUid) fUid.value = p.uid || '';
    if (fNick) fNick.value = p.nick || '';
    if (fWa) fWa.value = p.whatsapp || '';
    if (fReg && p.region) fReg.value = p.region;
    if (fCountry && p.country) fCountry.value = p.country;
  }

  async function saveAndSyncPlayerProfile(profileObj, silent = false) {
    const cleanUid = String(profileObj.uid || '').trim();
    if (!cleanUid) return;

    const prevUid = state.playerProfile?.uid;
    state.playerProfile = {
      uid: cleanUid,
      nick: String(profileObj.nick || '').trim(),
      whatsapp: String(profileObj.whatsapp || '').trim(),
      region: String(profileObj.region || 'Sudamérica').trim(),
      country: String(profileObj.country || 'Perú').trim()
    };

    localStorage.setItem(STORAGE_KEYS.PLAYER_PROFILE, JSON.stringify(state.playerProfile));
    populateProfileFormFromState();

    if (prevUid !== cleanUid || !state.unsubMyRegs) {
      subscribePlayerRealtime(cleanUid);
    }

    if (firestoreDb) {
      try {
        const ref = firestoreDb.collection('players').doc(cleanUid);
        const snap = await ref.get();
        const existingStats = snap.exists && snap.data()?.stats
          ? snap.data().stats
          : { tournamentsPlayed: 0, tournamentsWon: 0, totalKills: 0, totalBooyahs: 0, totalPoints: 0 };

        await ref.set({
          uid: cleanUid,
          nick: state.playerProfile.nick,
          whatsapp: state.playerProfile.whatsapp,
          region: state.playerProfile.region,
          country: state.playerProfile.country,
          stats: existingStats,
          updatedAt: new Date().toISOString()
        }, { merge: true });
      } catch (e) {
        console.warn('[GOXCUP] No se pudo sincronizar players/{uid}:', e.message);
      }
    }

    if (!silent) showToast(`Perfil vinculado al UID ${cleanUid}`);
    renderMyTournamentsTab();
  }

  document.getElementById('player-profile-form')?.addEventListener('submit', e => {
    e.preventDefault();
    const uid = String(document.getElementById('prof-uid')?.value || '').trim();
    const nick = String(document.getElementById('prof-nick')?.value || '').trim();
    const whatsapp = String(document.getElementById('prof-whatsapp')?.value || '').trim();
    const region = String(document.getElementById('prof-region')?.value || 'Sudamérica').trim();
    const country = String(document.getElementById('prof-country')?.value || 'Perú').trim();

    if (!/^[0-9]{5,15}$/.test(uid)) {
      return showToast('Ingresa un UID numérico válido de Free Fire (5 a 15 dígitos).', true);
    }
    saveAndSyncPlayerProfile({ uid, nick, whatsapp, region, country }, false);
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
    populateProfileFormFromState();
    updateVaultLiveDot();

    const banner = document.getElementById('profile-linked-banner');
    const activeBox = document.getElementById('my-active-registrations');
    const historyBox = document.getElementById('my-history-registrations');
    if (!activeBox || !historyBox) return;

    const myUid = state.playerProfile?.uid;
    if (!myUid) {
      banner?.classList.add('view-hidden');
      activeBox.innerHTML = `<div class="empty-state"><h4>Vincula tu UID de Free Fire arriba</h4><p>Así verás todas las inscripciones donde participas (incluso si te inscribió tu Capitán en Dúo o Escuadra) y accederás al ID y Contraseña de Sala.</p></div>`;
      historyBox.innerHTML = `<div class="empty-state"><p>Sin historial disponible hasta vincular tu UID.</p></div>`;
      return;
    }

    if (banner) {
      banner.innerHTML = `
        <span>✓ Perfil activo: <strong>${escHtml(state.playerProfile.nick)}</strong> (<code class="font-mono">UID: ${escHtml(myUid)}</code>)</span>
        <button type="button" class="btn-ghost-sm" id="unlink-profile-btn">Cambiar de cuenta</button>
      `;
      banner.classList.remove('view-hidden');
      banner.querySelector('#unlink-profile-btn')?.addEventListener('click', () => {
        localStorage.removeItem(STORAGE_KEYS.PLAYER_PROFILE);
        state.playerProfile = null;
        state.myRegistrations = [];
        state.playerCloudStats = null;
        if (state.unsubMyRegs) { state.unsubMyRegs(); state.unsubMyRegs = null; }
        if (state.unsubMyPlayerDoc) { state.unsubMyPlayerDoc(); state.unsubMyPlayerDoc = null; }
        renderMyTournamentsTab();
      });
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
        let statusPill = `<span class="badge badge-neon">✓ CUPO CONFIRMADO</span>`;
        if (reg.status === 'pendiente_revision') statusPill = `<span class="badge badge-gold">${goxIcon('hourglass', 14)} PAGO EN REVISIÓN</span>`;
        if (reg.status === 'rechazado') statusPill = `<span class="badge badge-red">✕ RECHAZADO</span>`;

        let vaultHtml = '';
        if (reg.status === 'confirmado') {
          if (vault.visible && vault.roomId) {
            vaultHtml = `
              <div class="room-vault-unlocked">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                  <strong class="font-display text-neon">${goxIcon('unlock')} BÓVEDA DE SALA HABILITADA</strong>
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
                ${vault.note ? `<div style="font-size:0.8rem;color:var(--text-secondary);">${goxIcon('pin')} ${escHtml(vault.note)}</div>` : ''}
              </div>
            `;
          } else {
            vaultHtml = `
              <div class="room-vault-locked">
                ${goxIcon('lock')} <strong>Bóveda de Sala Protegida:</strong> El ID y Contraseña aparecerán aquí automáticamente apenas el Admin habilite la sala.
              </div>
            `;
          }
        } else if (reg.status === 'pendiente_revision') {
          vaultHtml = `
            <div class="room-vault-locked" style="border-color:var(--gold);">
              ${goxIcon('hourglass', 14)} <strong>Comprobante en revisión:</strong> Tu pago está siendo verificado por el Administrador. La Bóveda de Sala se desbloqueará al aprobarse tu cupo.
            </div>
          `;
        } else {
          vaultHtml = `
            <div class="alert-box alert-red">
              Tu comprobante fue rechazado. Si aún quedan cupos disponibles, verifica tu pago y vuelve a inscribirte.
            </div>
          `;
        }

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
            </div>
            ${vaultHtml}
            ${t ? `<button type="button" class="btn-outline w-full" data-open-detail-my="${escHtml(t.id)}">Ver Tabla en Vivo y Reglas</button>` : ''}
          </div>
        `;
      }).join('');

      activeBox.querySelectorAll('[data-copy-val]').forEach(btn => {
        btn.addEventListener('click', () => copyToClipboard(btn.getAttribute('data-copy-val'), btn.getAttribute('data-copy-lbl')));
      });
      activeBox.querySelectorAll('[data-open-detail-my]').forEach(btn => {
        btn.addEventListener('click', () => openTournamentDetailModal(btn.getAttribute('data-open-detail-my'), 'leaderboard'));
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
                ${rank ? `PUESTO FINAL #${rank} ${rank === 1 ? goxIcon('crown', 14) : ''}` : 'FINALIZADO'}
              </span>
              ${prizeWon && rank <= prizes.length ? `<span class="badge badge-gold">${goxIcon('trophy', 14)} Premio: ${escHtml(prizeWon)}</span>` : ''}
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
    const medals = [`${goxIcon('medal', 15)} TOP 1 LIGA`, `${goxIcon('medal', 15)} TOP 2 LIGA`, `${goxIcon('medal', 15)} TOP 3 LIGA`];
    podiumEl.innerHTML = top3.map((r, i) => `
      <div class="podium-card podium-${i + 1}">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span class="badge ${i === 0 ? 'badge-gold' : ''}">${medals[i]}</span>
          <span class="font-mono" style="font-size:0.76rem;color:var(--text-muted);">${escHtml(r.sub)}</span>
        </div>
        <strong class="font-display" style="font-size:1.22rem;">${escHtml(r.name)}</strong>
        <div style="display:flex;justify-content:space-between;font-size:0.82rem;color:var(--text-secondary);">
          <span>${goxIcon('trophy', 13)} ${r.won} Ganados • ${goxIcon('skull', 13)} ${r.kills} Kills</span>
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
        pendingList.innerHTML = `<p style="color:var(--text-secondary);font-size:0.84rem;">✓ No hay pagos pendientes de revisión en este momento.</p>`;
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
                    ${v.roomId ? `ID: ${escHtml(v.roomId)} • ${v.visible ? '${goxIcon('circleCheck', 13)} Visible' : '${goxIcon('lock')} Oculta'}` : 'Sala aún sin configurar'}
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
    const bonusEnabled = document.getElementById('tf-most-kills-bonus-enabled');
    const bonusPoints = document.getElementById('tf-most-kills-bonus-points');
    const grid = document.getElementById('tf-placement-grid');
    if (killInput) killInput.value = Number(scoring?.killPoints ?? 1);
    if (bonusEnabled) bonusEnabled.checked = Boolean(scoring?.mostKillsBonusEnabled);
    if (bonusPoints) {
      bonusPoints.value = Number(scoring?.mostKillsBonusPoints ?? 3);
      bonusPoints.disabled = !bonusEnabled?.checked;
    }
    if (!grid) return;

    const pp = scoring?.placementPoints || OFFICIAL_FF_SCORING.placementPoints;
    const cells = [];
    for (let pos = 1; pos <= 24; pos++) {}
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
        <button type="button" class="btn-danger-outline btn-xs" data-del-prize="${idx}">✕</button>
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

    state.adminPrizesDraft = [
      { place: '1er Lugar', prize: 'S/ 150.00' },
      { place: '2do Lugar', prize: 'S/ 80.00' },
      { place: '3er Lugar', prize: 'S/ 40.00' }
    ];
    renderTournamentFormPrizes();
    renderTournamentFormScoringInputs(OFFICIAL_FF_SCORING);
  }

  document.getElementById('tf-most-kills-bonus-enabled')?.addEventListener('change', e => {
    const pointsInput = document.getElementById('tf-most-kills-bonus-points');
    if (pointsInput) pointsInput.disabled = !e.target.checked;
  });

  resetTournamentForm();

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
      matchesCount: Math.max(1, Math.min(24, Number(document.getElementById('tf-matches-count').value || 3))),
      maxSlots: Math.max(2, Number(document.getElementById('tf-max-slots').value || 12)),
      entryFee: Math.max(0, Number(document.getElementById('tf-entry-fee').value || 0)),
      currency: document.getElementById('tf-currency').value || 'S/',
      prizePoolText: document.getElementById('tf-prize-pool').value.trim(),
      prizesBreakdown: state.adminPrizesDraft.filter(p => p.place || p.prize),
      startAt: startIso,
      status: document.getElementById('tf-status').value,
      rules: document.getElementById('tf-rules').value.trim() || DEFAULT_FF_RULES,
      scoringConfig: {
        killPoints: Math.max(0, Number(document.getElementById('tf-kill-points').value || 1)),
        mostKillsBonusEnabled: Boolean(document.getElementById('tf-most-kills-bonus-enabled').checked),
        mostKillsBonusPoints: Math.max(0, Math.min(100, Number(document.getElementById('tf-most-kills-bonus-points').value || 0))),
        placementPoints
      },
      isPinned: document.getElementById('tf-pinned').checked
    };

    try {
      if (existingId) {
        await firestoreDb.collection('tournaments').doc(existingId).set(payload, { merge: true });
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
        showToast('¡Nuevo torneo publicado en GOXCUP!');
      }
      resetTournamentForm();
    } catch (err) {
      showToast(`Error guardando torneo: ${err.message}`, true);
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
    document.getElementById('tf-matches-count').value = Math.max(1, Number(t.matchesCount || 3));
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
            <button type="button" class="btn-primary btn-xs" data-vault-t="${escHtml(t.id)}">${goxIcon('key')} Sala ID / Pass</button>
            <button type="button" class="btn-outline btn-xs" data-scores-t="${escHtml(t.id)}">${goxIcon('chart')} Cargar Puntajes</button>
            <button type="button" class="btn-outline btn-xs" data-edit-t="${escHtml(t.id)}">${goxIcon('pencil')} Editar</button>
            ${t.status !== 'finalizado'
              ? `<button type="button" class="btn-gold btn-xs" data-finalize-t="${escHtml(t.id)}">${goxIcon('trophy', 14)} Finalizar Torneo</button>`
              : ''}
            <button type="button" class="btn-danger-outline btn-xs" data-delete-t="${escHtml(t.id)}">${goxIcon('trash')}</button>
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
      const mvp = getMvpRow(finalLb);
      const mvpData = mvp ? {
        regId: mvp.regId,
        teamName: mvp.teamName,
        teamTag: mvp.teamTag || '',
        kills: Number(mvp.kills || 0),
        totalPoints: Number(mvp.totalPoints || 0),
        criteria: 'Mayor cantidad de kills; desempate por puntaje total.'
      } : null;

      await firestoreDb.collection('tournaments').doc(t.id).update({
        status: 'finalizado',
        leaderboard: finalLb,
        champion: champion ? { teamName: champion.teamName, teamTag: champion.teamTag, totalPoints: champion.totalPoints } : null,
        mvp: mvpData,
        mvpCriteria: 'Mayor cantidad de kills; desempate por puntaje total.',
        roomVault: { ...(t.roomVault || {}), visible: false },
        finalizedAt: new Date().toISOString()
      });

      // Actualizar players/{uid} de manera idempotente (evitando doble conteo con statsApplied)
      if (!t.statsApplied) {
        for (let idx = 0; idx < finalLb.length; idx++) {
          const row = finalLb[idx];
          const reg = confirmedRegs.find(r => r.id === row.regId);
          const roster = Array.isArray(reg?.rosterSnapshot) && reg.rosterSnapshot.length
            ? reg.rosterSnapshot
            : (Array.isArray(reg?.players) && reg.players.length
              ? reg.players
              : (row.captainUid ? [{ uid: row.captainUid, nick: row.teamName }] : []));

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

      showToast(`Torneo finalizado. Campeón: ${champion?.teamName || 'Registrado'}. MVP: ${mvp?.teamName || 'Sin kills registradas'}. Ranking Liga actualizado.`);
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
      if (sem === 'VERDE') semBadge = `<span class="badge badge-neon">${goxIcon('circleCheck', 13)} OCR VERDE</span>`;
      if (sem === 'AMARILLO') semBadge = `<span class="badge badge-gold">${goxIcon('circleDot', 13)} OCR AMARILLO</span>`;
      if (sem === 'ROJO') semBadge = `<span class="badge badge-red">${goxIcon('circleX', 13)} OCR ROJO</span>`;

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
                WhatsApp Capitán: <a href="https://wa.me/${escHtml(waDigits)}" target="_blank" rel="noopener" class="text-neon font-mono">${escHtml(r.captainWhatsapp)} ${goxIcon('externalLink', 12)}</a>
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
              ? `<button type="button" class="btn-primary btn-xs" data-approve-reg="${escHtml(r.id)}">✓ Aprobar Cupo</button>`
              : ''}
            ${r.status !== 'rechazado'
              ? `<button type="button" class="btn-danger-outline btn-xs" data-reject-reg="${escHtml(r.id)}">✕ Rechazar</button>`
              : ''}
            <button type="button" class="btn-outline btn-xs" data-delete-reg="${escHtml(r.id)}">${goxIcon('trash')} Eliminar</button>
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
      showToast('✓ Cupo aprobado y confirmado oficialmente.');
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

  // Agregar Equipo Manualmente (Admin)
  document.getElementById('admin-add-manual-team-btn')?.addEventListener('click', () => {
    populateAdminTournamentDropdowns();
    openModal('admin-manual-reg-modal');
  });

  document.getElementById('admin-manual-reg-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    if (!firestoreDb || !state.adminUser) return;
    const tId = document.getElementById('mreg-tournament').value;
    const t = state.tournaments.find(x => x.id === tId);
    if (!t) return;

    const teamName = document.getElementById('mreg-team-name').value.trim();
    const teamTag = document.getElementById('mreg-team-tag').value.trim().toUpperCase();
    const capUid = document.getElementById('mreg-cap-uid').value.trim();
    const capNick = document.getElementById('mreg-cap-nick').value.trim();
    const extraNicksRaw = document.getElementById('mreg-extra-nicks').value.trim();
    const whatsapp = document.getElementById('mreg-whatsapp').value.trim();

    const players = [{ uid: capUid, nick: capNick, role: 'capitan' }];
    if (extraNicksRaw) {
      extraNicksRaw.split(',').map(s => s.trim()).filter(Boolean).forEach((n, idx) => {
        players.push({ uid: `${capUid}_P${idx + 2}`, nick: n, role: 'titular' });
      });
    }

    const nowIso = new Date().toISOString();
    try {
      const regRef = firestoreDb.collection('registrations').doc();
      const tRef = firestoreDb.collection('tournaments').doc(t.id);

      await firestoreDb.runTransaction(async tx => {
        const tSnap = await tx.get(tRef);
        const tData = tSnap.data() || {};
        const nextConf = Math.max(0, Number(tData.confirmedCount || 0)) + 1;
        const registrationOrder = Math.max(Number(tData.registrationSequence || 0), Number(tData.confirmedCount || 0) + Number(tData.pendingCount || 0)) + 1;
        tx.set(regRef, {
          tournamentId: t.id,
          tournamentTitle: t.title,
          mode: t.mode,
          region: t.region,
          teamName,
          teamTag,
          registrationOrder,
          rosterLocked: true,
          rosterLockedAt: nowIso,
          rosterSnapshot: players.map(p => ({ uid: p.uid, nick: p.nick, role: p.role })),
          captainName: capNick,
          captainUid: capUid,
          captainWhatsapp: whatsapp,
          country: 'Perú',
          players,
          playerUids: players.map(p => p.uid),
          paymentMethodUsed: 'Registro Manual Admin',
          entryFeePaid: Number(t.entryFee || 0),
          currency: t.currency || 'S/',
          status: 'confirmado',
          receiptPreviewUrl: '',
          ocrData: null,
          nroOperacion: '',
          createdAt: nowIso,
          verifiedAt: nowIso,
          verifiedBy: 'admin'
        });
        tx.update(tRef, { confirmedCount: nextConf, registrationSequence: registrationOrder });
      });

      closeModal('admin-manual-reg-modal');
      e.target.reset();
      showToast('Equipo agregado manualmente al torneo.');
    } catch (err) {
      showToast(err.message, true);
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
    const matchLimit = Math.max(1, Number(t.matchesCount || 3));
    const matchLimitBadge = document.getElementById('score-match-limit');
    if (matchLimitBadge) matchLimitBadge.textContent = `${rounds.length} / ${matchLimit} partidas publicadas`;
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
        nicks: Array.isArray(reg.rosterSnapshot) && reg.rosterSnapshot.length ? reg.rosterSnapshot.map(p => p.nick) : (Array.isArray(reg.players) ? reg.players.map(p => p.nick) : [reg.captainName]),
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
    const placePts = p > 0 ? Number(sc.placementPoints?.[p] ?? OFFICIAL_FF_SCORING.placementPoints[p] ?? 0) : 0;
    const killPts = k * Number(sc.killPoints ?? 1);
    return { placePts, killPts, total: placePts + killPts };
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
          <td class="cell-booyah font-mono">${Number(row.position) === 1 ? `${goxIcon('crown', 13)} SÍ` : '-'}</td>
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
      tr.querySelector('.cell-booyah').innerHTML = Number(row.position) === 1 ? `${goxIcon('crown', 13)} SÍ` : '-';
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
        nicks: r.nicks,
        aliases: r.nicks,
        normalizedAliases: r.nicks.map(normalizeFreeFireNick)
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
      `1. Empareja los nicks aunque usen fuentes unicode estilizadas, alfabetos matemáticos, letras parecidas de otros alfabetos, diacríticos, espacios o símbolos decorativos; normaliza Unicode y prioriza los alias exactos del roster.`,
      `2. No confundas dos jugadores con nicks similares. Si la coincidencia es ambigua, omítela en lugar de inventar un resultado.`,
      `3. En Dúo, Escuadra o Duelo de Escuadras, agrupa a todos los integrantes del mismo regId; la posición es la del equipo y las kills son la suma de los integrantes visibles.`,
      `4. Compara todas las capturas y evita contar dos veces una misma fila que aparezca repetida.`,
      `5. Devuelve ÚNICAMENTE un objeto JSON válido con este formato exacto: {"results":[{"regId":"...","position":1,"kills":10}]}.`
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

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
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

    const lines = combinedText.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const teamAcc = new Map();
    const seenLines = new Set();

    lines.forEach(line => {
      const lineKey = normalizeFreeFireNick(line);
      if (lineKey.length < 3) return;
      const nums = (line.match(/\b\d{1,2}\b/g) || []).map(n => parseInt(n, 10));
      const signature = `${lineKey}|${nums.join(':')}`;
      if (seenLines.has(signature)) return;
      seenLines.add(signature);

      const candidates = rosterPayload.map(team => {
        const aliases = [...(team.nicks || []), team.teamName, team.teamTag]
          .filter(Boolean)
          .map(nick => ({ nick, score: bestNickSimilarity(nick, line) }))
          .filter(item => item.score >= (normalizeFreeFireNick(item.nick).length >= 7 ? 0.76 : 0.82))
          .sort((a, b) => b.score - a.score);
        return { team, score: aliases[0]?.score || 0 };
      }).sort((a, b) => b.score - a.score);

      const best = candidates[0];
      const second = candidates[1];
      if (!best || best.score < 0.76 || (second && best.score - second.score < 0.08)) return;

      const current = teamAcc.get(best.team.regId) || { regId: best.team.regId, position: 0, kills: 0 };
      if (nums.length >= 2) {
        if (!current.position && nums[0] >= 1 && nums[0] <= 48) current.position = nums[0];
        current.kills += nums[nums.length - 1];
      } else if (nums.length === 1) {
        current.kills += nums[0];
      }
      teamAcc.set(best.team.regId, current);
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
    const matchLimit = Math.max(1, Number(t.matchesCount || 3));
    if (existIdx === -1 && prevRounds.length >= matchLimit) {
      showToast(`Este torneo está configurado para ${matchLimit} partidas. Edita el torneo para ampliar el límite antes de crear otra ronda.`, true);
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

  function drawCanvasMedal(ctx, x, y, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(7, 0); ctx.lineTo(17, 0); ctx.lineTo(14, 12); ctx.lineTo(12, 15); ctx.lineTo(10, 12); ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(17, 0); ctx.lineTo(27, 0); ctx.lineTo(24, 12); ctx.lineTo(22, 15); ctx.lineTo(20, 12); ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(17, 22, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(6,9,8,0.48)';
    ctx.stroke();
    ctx.strokeStyle = '#07100b';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const angle = -Math.PI / 2 + i * Math.PI * 2 / 5;
      const outerX = 17 + Math.cos(angle) * 7;
      const outerY = 22 + Math.sin(angle) * 7;
      const innerX = 17 + Math.cos(angle + Math.PI / 5) * 3;
      const innerY = 22 + Math.sin(angle + Math.PI / 5) * 3;
      if (i === 0) ctx.moveTo(outerX, outerY); else ctx.lineTo(outerX, outerY);
      ctx.lineTo(innerX, innerY);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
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
    ctx.fillText(`${tournament.mode || 'Escuadra'}  •  ${tournament.platform || 'Móvil'}  •  ${tournament.region || 'Sudamérica'}  •  ${roundsCount}/${Math.max(1, Number(tournament.matchesCount || 3))} partidas`, 196, 168);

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

      drawCanvasMedal(ctx, cx + 19, cy + 18, st.accent);
      ctx.fillStyle = st.accent;
      ctx.font = '800 20px "Oxanium", sans-serif';
      ctx.fillText(st.label, cx + 58, cy + 38);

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
