const CONFIG = window.UNDERTONE_CONFIG || {
  apiUrl: '',
  siteUrl: window.location.origin,
  maxFileSizeMb: 500,
  requestTimeoutMs: 30000,
};

const ALLOWED_AUDIO_EXTENSIONS = ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'mp4', 'mkv', 'mov', 'webm'];
const ALLOWED_AUDIO_MIME_PREFIXES = ['audio/', 'video/'];
const VIDEO_EXTENSIONS = ['mp4', 'mkv', 'mov', 'webm'];

const STORAGE_KEYS = {
  settings: 'undertone_sorani_settings_v2',
  user: 'undertone_sorani_user_v2',
};

const state = {
  currentView: 'home',
  currentProjectId: null,
  projectTitle: '', audioName: '', audioUrl: null, audioDuration: 0, isVideo: false,
  currentTime: 0, isPlaying: false, playbackRate: 1, replayStopAt: null,
  segments: [], projects: [],
  settings: {
    whisperModel: 'base',
    translationModel: 'nllb-200-distilled-600m-int8',
    soraniFontSize: 15,
    defaultExport: 'srt',
    bilingualSrt: false,
    videoEnglishSubtitles: false,
    autoPauseOnEdit: false,
  },
  trial: {
    active: false,
    plan: 'local',
    planLabel: 'Local Open',
    daysRemaining: 14,
    filesLimit: 5,
    filesUsed: 0,
  },
  // Every plan starts locked. Lock states are published by the admin API via
  // /api/public/config and enforced again by the plan selection endpoints.
  plans: {
    local: { id: 'local', label: 'Local Open', locked: true, message: '' },
    trial: { id: 'trial', label: 'Pro Studio / 14-Day Trial', locked: true, message: '' },
    pro: { id: 'pro', label: 'Pro Studio', locked: true, message: '' },
    team: { id: 'team', label: 'Team / Media House', locked: true, message: '' },
  },
  planChangePending: false,
  billingCycle: 'monthly',
  authMode: 'login',
  currentUser: null,
  confirmCallback: null,
  isScrubbing: false,
  maintenanceMode: false,
  runtimeMaxFileSizeMb: null,
  runtimeAllowedExtensions: null,
};

/* ================= STORAGE HELPERS ================= */
function safeLoad(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}

function safeSave(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    // Ignore storage quota or sandbox errors cleanly
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/* ================= RUNTIME, VALIDATION & NETWORK HELPERS ================= */
function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  if (value >= 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${value} B`;
}

function sanitizeFileName(name) {
  const cleaned = String(name || 'recording')
    .replace(/[\\/]/g, '_')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[^\p{L}\p{N}._\- ()]+/gu, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return cleaned || 'recording';
}

function validateAudioFile(file) {
  if (!file) return { ok: false, message: 'No file selected.' };
  const safeName = sanitizeFileName(file.name);
  const ext = (safeName.split('.').pop() || '').toLowerCase();
  const allowedExtensions = Array.isArray(state.runtimeAllowedExtensions) && state.runtimeAllowedExtensions.length
    ? state.runtimeAllowedExtensions
    : ALLOWED_AUDIO_EXTENSIONS;
  const maxFileSizeMb = Number(state.runtimeMaxFileSizeMb) || CONFIG.maxFileSizeMb;

  if (!allowedExtensions.includes(ext)) {
    return {
      ok: false,
      message: `Unsupported format (.${ext || 'unknown'}). Allowed formats: ${allowedExtensions.map((e) => e.toUpperCase()).join(', ')}.`,
    };
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, message: 'This file is empty or unreadable. Please choose another recording.' };
  }

  const maxBytes = maxFileSizeMb * 1024 * 1024;
  if (file.size > maxBytes) {
    return {
      ok: false,
      message: `File is too large (${formatBytes(file.size)}). Maximum allowed size is ${maxFileSizeMb} MB.`,
    };
  }

  const mime = String(file.type || '').toLowerCase();
  if (mime && mime !== 'application/octet-stream' && !ALLOWED_AUDIO_MIME_PREFIXES.some((p) => mime.startsWith(p))) {
    return { ok: false, message: `Unsupported file type (${mime}). Please choose an audio or video file.` };
  }

  return { ok: true, name: safeName, ext: ext };
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs || CONFIG.requestTimeoutMs);
  try {
    return await fetch(url, { ...(options || {}), signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

async function readErrorDetail(res) {
  try {
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const body = await res.json();
      const detail = body && (body.error || body.message);
      if (detail) return `${detail} (HTTP ${res.status})`;
    } else {
      const text = (await res.text()).slice(0, 180).trim();
      if (text) return `${text} (HTTP ${res.status})`;
    }
  } catch (e) {
    // Fall through to generic status message
  }
  return `API request failed (HTTP ${res.status}).`;
}

function formatShortTime(sec) {
  const safe = Math.max(0, Number(sec) || 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatTimestamp(sec, msSep) {
  const sep = msSep || '.';
  const safe = Math.max(0, Number(sec) || 0);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  const adjMs = ms === 1000 ? 999 : ms;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${sep}${String(adjMs).padStart(3, '0')}`;
}

function parseTimestamp(str) {
  const clean = String(str || '').trim().replace(',', '.');
  const parts = clean.split(':');
  if (parts.length === 3) {
    const h = parseFloat(parts[0]) || 0;
    const m = parseFloat(parts[1]) || 0;
    const s = parseFloat(parts[2]) || 0;
    return h * 3600 + m * 60 + s;
  }
  if (parts.length === 2) {
    const m = parseFloat(parts[0]) || 0;
    const s = parseFloat(parts[1]) || 0;
    return m * 60 + s;
  }
  const num = parseFloat(clean);
  return Number.isFinite(num) ? num : null;
}

/* ================= NAVIGATION ================= */
const STUDIO_VIEWS = ['home', 'upload', 'workspace', 'projects', 'settings'];

function viewFromHash() {
  let storedView = '';
  try { storedView = sessionStorage.getItem('ut_active_view') || ''; } catch (e) { /* storage may be unavailable */ }
  const view = window.location.hash.replace('#', '') || storedView;
  return STUDIO_VIEWS.includes(view) ? view : 'home';
}

function navigateTo(view, { instant = false, fromHistory = false, preserveScroll = false } = {}) {
  if (!STUDIO_VIEWS.includes(view)) return;
  const target = document.getElementById(`view-${view}`);
  if (!target) return;
  if (view === 'settings' && !state.currentUser) {
    openAuthModal('login');
    showToast('Sign in to manage your account settings.', 'info');
    return;
  }
  if (!fromHistory && view !== state.currentView) {
    // Keep an entry for Back/Forward; replaceState below normalizes its hash.
    history.pushState(null, '', '#' + view);
  }
  history.replaceState(null, '', '#' + view);
  try { sessionStorage.setItem('ut_active_view', view); } catch (e) { /* URL remains the source of truth */ }
  state.currentView = view;
  document.title = view === 'settings'
    ? 'Account & Settings | KurdSub'
    : 'KurdSub | English Audio to Kurdish Sorani Translator';
  document.querySelectorAll('.ut-view').forEach((el) => {
    el.classList.toggle('is-active', el.id === `view-${view}`);
  });
  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.nav === view);
  });
  if (view === 'projects') refreshProjects().catch(reportStudioError);
  if (view === 'workspace' && !state.currentProjectId && state.currentUser) {
    refreshProjects().then(() => {
      if (state.currentView === 'workspace' && !state.currentProjectId && state.projects[0]) {
        openProject(state.projects[0].id, { preserveScroll });
      }
    }).catch(reportStudioError);
  }
  if (view === 'settings') {
    renderSettings();
    loadTranslationGlossary().catch(reportStudioError);
  }
  if (view === 'workspace') {
    renderScrubberBars();
    renderSegments();
    updatePlayerUI();
  }
  if (!preserveScroll) window.scrollTo({ top: 0, behavior: instant ? 'instant' : 'smooth' });
}

function syncViewFromHash() {
  const view = viewFromHash();
  if (view !== state.currentView) navigateTo(view, { fromHistory: true, preserveScroll: true });
}

function goToHomeSection(sectionId) {
  if (state.currentView !== 'home') {
    navigateTo('home');
    setTimeout(() => {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
  } else {
    document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function toggleMobileMenu(force) {
  const drawer = document.getElementById('mobile-menu');
  const btn = document.getElementById('mobile-menu-btn');
  if (!drawer) return;
  const open = typeof force === 'boolean' ? force : drawer.classList.contains('ut-hidden');
  drawer.classList.toggle('ut-hidden', !open);
  if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
}

/* ================= HERO & CTA WAVEFORMS ================= */
function buildHeroWaveform() {
  const container = document.getElementById('hero-waveform');
  if (!container) return;
  let html = '';
  for (let i = 0; i < 64; i++) {
    const h = 18 + Math.round(Math.abs(Math.sin(i * 0.28)) * 68 + ((i * 13) % 14));
    const delay = ((i % 12) * -0.25).toFixed(2);
    const dur = (2.8 + (i % 5) * 0.35).toFixed(2);
    html += `<span class="ut-wave-bar" style="height:${h}%;animation-delay:${delay}s;animation-duration:${dur}s;"></span>`;
  }
  container.innerHTML = html;
}

function initCtaWaveCanvas() {
  const canvas = document.getElementById('cta-wave-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  let width = 0;
  let height = 0;
  let dpr = 1;
  const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(320, Math.floor(rect.width || window.innerWidth));
    height = Math.max(260, Math.floor(rect.height || 400));
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  resize();
  window.addEventListener('resize', resize);

  let phase = 0;
  function drawFrame() {
    ctx.clearRect(0, 0, width, height);

    const colSpacing = 11;
    const rowSpacing = 11;
    const barW = 2;
    const barH = 7;
    const cols = Math.ceil(width / colSpacing);
    const rows = Math.ceil(height / rowSpacing);

    for (let c = 0; c < cols; c++) {
      const nx = c / Math.max(1, cols - 1);
      // Smooth multi-harmonic moving wave envelope
      const wave1 = Math.sin(nx * 10.5 - phase * 1.15) * 0.5 + 0.5;
      const wave2 = Math.sin(nx * 23.0 + phase * 0.72) * 0.5 + 0.5;
      const wave3 = Math.cos(nx * 5.2 - phase * 0.45) * 0.5 + 0.5;
      const envelope = (wave1 * 0.48 + wave2 * 0.34 + wave3 * 0.18);

      // Active rows hang down from the top like the reference animated audio matrix
      const activeRows = Math.floor(2 + envelope * (rows * 0.62));
      const x = c * colSpacing + 4;

      for (let r = 0; r < activeRows; r++) {
        const ny = r / Math.max(1, rows);
        const depthFade = 1 - (r / Math.max(1, activeRows));
        const sparkle = (Math.sin(c * 1.9 + r * 0.8 + phase * 2.1) * 0.5 + 0.5);
        const alpha = Math.max(0.08, Math.min(0.95, (0.28 + depthFade * 0.56 + sparkle * 0.18) * (1 - ny * 0.45)));

        // Bright crisp white near top fading to soft sky blue
        const blueBoost = Math.round(215 + depthFade * 40);
        ctx.fillStyle = `rgba(${blueBoost}, ${Math.round(235 + depthFade * 20)}, 255, ${alpha.toFixed(3)})`;
        ctx.fillRect(x, r * rowSpacing + 3, barW, barH);
      }
    }

    if (!reduceMotion) {
      phase += 0.022;
      requestAnimationFrame(drawFrame);
    }
  }

  drawFrame();
}

let resizeDropWave = () => {};
function initDropWaveCanvas() {
  const overlay = document.getElementById('drop-processing-overlay');
  const canvas = document.getElementById('drop-wave-canvas');
  if (!overlay || !canvas) return;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return;

  // Cyclic palette: blue -> cyan -> blue -> violet -> brief magenta -> violet -> emerald -> cyan -> blue.
  const COLOR_STOPS = [
    [56, 189, 248],
    [34, 211, 238],
    [56, 189, 248],
    [167, 139, 250],
    [232, 121, 249],
    [167, 139, 250],
    [52, 211, 153],
    [34, 211, 238],
    [56, 189, 248],
  ];
  const SPRITE_CYCLE = 36;
  const SPRITE_PX = 48;

  function sampleColor(t) {
    const scaled = Math.max(0, Math.min(0.9999, t)) * (COLOR_STOPS.length - 1);
    const i = Math.floor(scaled);
    const f = scaled - i;
    const a = COLOR_STOPS[i];
    const b = COLOR_STOPS[Math.min(COLOR_STOPS.length - 1, i + 1)];
    return [
      Math.round(a[0] + (b[0] - a[0]) * f),
      Math.round(a[1] + (b[1] - a[1]) * f),
      Math.round(a[2] + (b[2] - a[2]) * f),
    ];
  }

  function createDotSprite(rgb) {
    const sprite = document.createElement('canvas');
    sprite.width = sprite.height = SPRITE_PX;
    const sctx = sprite.getContext('2d');
    const half = SPRITE_PX / 2;
    const grad = sctx.createRadialGradient(half, half, 0, half, half, half);
    const [r, g, b] = rgb;
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
    grad.addColorStop(0.24, `rgba(${r}, ${g}, ${b}, 0.95)`);
    grad.addColorStop(0.38, `rgba(${r}, ${g}, ${b}, 0.62)`);
    grad.addColorStop(0.6, `rgba(${r}, ${g}, ${b}, 0.2)`);
    grad.addColorStop(0.82, `rgba(${r}, ${g}, ${b}, 0.045)`);
    grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, SPRITE_PX, SPRITE_PX);
    return sprite;
  }

  const sprites = Array.from({ length: SPRITE_CYCLE }, (_, i) => (
    createDotSprite(sampleColor(i / (SPRITE_CYCLE - 1)))
  ));

  let cssW = 0;
  let cssH = 0;
  let dpr = 1;
  let bgGradient = null;
  let bloomGradient = null;
  let phase = 0.7;
  let rafId = 0;
  let resizeRaf = 0;
  let lastTs = 0;
  let inView = !('IntersectionObserver' in window);
  const motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let reduceMotion = Boolean(motionQuery && motionQuery.matches);

  function drawFrame() {
    if (!cssW || !cssH || !bgGradient) return;
    const w = cssW;
    const h = cssH;
    const t = phase;
    const cx = w * 0.5;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = bgGradient;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = bloomGradient;
    ctx.fillRect(0, 0, w, h);

    const cols = Math.max(24, Math.min(68, Math.round(w / 16)));
    const rows = Math.max(14, Math.min(24, Math.round(h / 15) + 4));
    const horizon = h * 0.2;
    const planeH = h * 0.86;
    const focal = 1.15;
    const farZ = 3.6;
    const nearZ = 0.55;
    const farScale = focal / (focal + farZ);
    const nearScale = focal / (focal + nearZ);
    const energy = 1.12;

    ctx.globalCompositeOperation = 'lighter';
    for (let r = 0; r < rows; r++) {
      const depth = r / (rows - 1);
      const z = (1 - depth) * (farZ - nearZ) + nearZ;
      const scale = focal / (focal + z);
      const n = Math.max(0, Math.min(1, (scale - farScale) / (nearScale - farScale)));
      const yBase = horizon + planeH * n;
      const halfSpan = w * (0.19 + 0.34 * n);
      const amp = h * (0.055 + 0.155 * n);

      for (let c = 0; c < cols; c++) {
        const nx = (c / (cols - 1)) * 2 - 1;
        const wave = (
          Math.sin(nx * 4.6 + t * 1.15 + z * 0.9) * 0.55 +
          Math.sin(nx * 7.4 - t * 0.8 + z * 1.65) * 0.28 +
          Math.cos(nx * 2.4 + z * 2.3 - t * 0.55) * 0.17
        );
        const x = cx + nx * halfSpan;
        const y = yBase + wave * amp;
        const crest = Math.max(0, Math.min(1, wave * 0.5 + 0.5));
        const shimmer = 0.5 + 0.5 * Math.sin(nx * 9.0 + z * 5.2 + t * 1.9);
        const edgeFade = 1 - 0.35 * Math.pow(Math.abs(nx), 2.5);
        const alpha = Math.max(0.14, Math.min(0.95,
          (0.24 + crest * 0.52 + shimmer * 0.16) * (0.44 + 0.56 * n) * edgeFade * energy
        ));
        const radius = (0.65 + 1.55 * n) * (0.85 + 0.3 * crest);
        const size = radius * 6.5;
        const tintPhase = nx * 0.95 + z * 0.38 + wave * 0.22 + t * 0.045 + shimmer * 0.08;
        const idx = Math.floor(((tintPhase % 1) + 1) % 1 * SPRITE_CYCLE) % SPRITE_CYCLE;
        ctx.globalAlpha = alpha;
        ctx.drawImage(sprites[idx], x - size / 2, y - size / 2, size, size);
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function canAnimate() {
    return !reduceMotion && inView && !document.hidden && cssW > 0 && cssH > 0;
  }

  function frame(ts) {
    rafId = 0;
    if (!canAnimate()) return;
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
    lastTs = ts;
    phase += dt * 1.4;
    drawFrame();
    if (canAnimate()) rafId = requestAnimationFrame(frame);
  }

  function syncAnimation() {
    if (canAnimate()) {
      if (!rafId) {
        lastTs = 0;
        rafId = requestAnimationFrame(frame);
      }
    } else if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (inView && cssW > 0 && cssH > 0) drawFrame();
  }

  function resize() {
    const rect = overlay.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    const nextW = Math.round(rect.width);
    const nextH = Math.round(rect.height);
    const nextDpr = Math.min(window.devicePixelRatio || 1, 2.5);
    if (nextW === cssW && nextH === cssH && nextDpr === dpr) {
      syncAnimation();
      return;
    }
    cssW = nextW;
    cssH = nextH;
    dpr = nextDpr;
    canvas.width = Math.max(1, Math.round(cssW * dpr));
    canvas.height = Math.max(1, Math.round(cssH * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = cssW * 0.5;
    const cy = cssH * 0.44;
    const radius = Math.max(cssW, cssH) * 0.74;
    bgGradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    bgGradient.addColorStop(0, '#0c1a3a');
    bgGradient.addColorStop(0.58, '#091430');
    bgGradient.addColorStop(1, '#060d1f');

    bloomGradient = ctx.createRadialGradient(cssW * 0.5, cssH * 0.54, 0, cssW * 0.5, cssH * 0.54, cssW * 0.62);
    bloomGradient.addColorStop(0, 'rgba(56, 189, 248, 0.1)');
    bloomGradient.addColorStop(0.45, 'rgba(56, 189, 248, 0.04)');
    bloomGradient.addColorStop(1, 'rgba(6, 13, 31, 0)');

    syncAnimation();
  }

  function queueResize() {
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      resize();
    });
  }
  resizeDropWave = queueResize;

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      const nextInView = Boolean(entry && entry.isIntersecting);
      if (nextInView && !inView) queueResize();
      inView = nextInView;
      syncAnimation();
    }, { threshold: 0.01 });
    observer.observe(canvas);
  }

  if (typeof ResizeObserver === 'function') {
    const resizeObserver = new ResizeObserver(queueResize);
    resizeObserver.observe(overlay);
  }
  window.addEventListener('resize', queueResize);
  document.addEventListener('visibilitychange', syncAnimation);
  if (motionQuery) {
    const onMotionChange = (event) => {
      reduceMotion = event.matches;
      syncAnimation();
    };
    if (motionQuery.addEventListener) motionQuery.addEventListener('change', onMotionChange);
    else if (motionQuery.addListener) motionQuery.addListener(onMotionChange);
  }

  resize();
}

const PLAN_IDS = ['local', 'trial', 'pro', 'team'];
const PLAN_LABELS = {
  local: 'Local Open',
  trial: 'Pro Studio / 14-Day Trial',
  pro: 'Pro Studio',
  team: 'Team / Media House',
};

function normalizePlanState(planId, incoming) {
  const src = incoming && typeof incoming === 'object' ? incoming : {};
  return {
    id: planId,
    label: typeof src.label === 'string' && src.label ? src.label : (PLAN_LABELS[planId] || planId),
    locked: typeof src.locked === 'boolean' ? src.locked : true,
    message: typeof src.message === 'string' ? src.message : '',
  };
}

function getPlanState(planId) {
  return normalizePlanState(planId, state.plans && state.plans[planId]);
}

function setPlanState(planId, locked, message) {
  const current = getPlanState(planId);
  state.plans[planId] = normalizePlanState(planId, {
    ...current,
    locked: Boolean(locked),
    message: typeof message === 'string' ? message : current.message,
  });
}

function syncPlanLocksFromConfig(plans) {
  if (!plans || typeof plans !== 'object') return;
  for (const id of PLAN_IDS) {
    if (plans[id]) state.plans[id] = normalizePlanState(id, plans[id]);
  }
  renderTrialUI();
}

function setBillingCycle(cycle) {
  state.billingCycle = cycle === 'yearly' ? 'yearly' : 'monthly';
  const isYearly = state.billingCycle === 'yearly';
  const mBtn = document.getElementById('billing-monthly-btn');
  const yBtn = document.getElementById('billing-yearly-btn');
  const pro = document.getElementById('price-pro-amount');
  const team = document.getElementById('price-team-amount');
  if (mBtn) mBtn.classList.toggle('is-active', !isYearly);
  if (yBtn) yBtn.classList.toggle('is-active', isYearly);
  if (pro) pro.textContent = isYearly ? '$9' : '$12';
  if (team) team.textContent = isYearly ? '$31' : '$39';
}

function renderPlanLockVisuals() {
  document.querySelectorAll('[data-plan-card]').forEach((card) => {
    const planId = card.getAttribute('data-plan-card');
    const plan = getPlanState(planId);
    card.classList.toggle('is-plan-locked', plan.locked);
    card.setAttribute('data-plan-locked', plan.locked ? 'true' : 'false');
  });
  document.querySelectorAll('[data-plan-badge]').forEach((badge) => {
    const planId = badge.getAttribute('data-plan-badge');
    const plan = getPlanState(planId);
    badge.classList.toggle('ut-hidden', !plan.locked);
    badge.setAttribute('aria-hidden', plan.locked ? 'false' : 'true');
  });
}

function planCtaLabel(planId, locked) {
  if (locked) return 'Currently unavailable';
  if (planId === 'local') return 'Use Free Local Mode';
  if (planId === 'team') return 'Choose Team Plan';
  if (planId === 'trial') {
    return state.trial.active ? 'Trial Active — Upload Audio' : 'Start 14-Day Free Trial';
  }
  return 'Select Plan';
}

async function startFreeTrial(plan) {
  const planId = PLAN_IDS.includes(plan) ? plan : 'trial';
  const planState = getPlanState(planId);
  if (planState.locked) {
    showToast('Plan changes are temporarily paused.', 'error');
    return;
  }
  if (state.planChangePending) return;
  state.planChangePending = true;

  try {
    const endpoint = planId === 'trial' ? '/api/trial/start' : '/api/plans/select';
    const res = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ plan: planId }),
    }, 8000);

    let payload = null;
    try {
      payload = await res.json();
    } catch (e) {
      payload = null;
    }

    if (!res.ok) {
      if (res.status === 403 && payload && payload.code === 'PLAN_LOCKED') {
        // Trust the server's lock state and refresh the UI immediately.
        setPlanState(planId, true, typeof payload.statusMessage === 'string' ? payload.statusMessage : getPlanState(planId).message);
        renderTrialUI();
        showToast('Plan changes are temporarily paused.', 'error');
        return;
      }
      if (res.status === 401) openAuthModal('login');
      showToast((payload && payload.error) || 'Could not change plan. Please try again.', 'error');
      return;
    }

    if (payload.signInRequired) return openAuthModal('login');
    if (payload.user) applyAuthenticatedUser(payload.user);
    showToast(`${PLAN_LABELS[planId]} selected.`, 'success');
    navigateTo('upload');
  } catch (e) {
    // Fail closed: never activate a plan when the server cannot verify it.
    showToast('Could not verify plan availability with the server. Please try again.', 'error');
  } finally {
    state.planChangePending = false;
  }
}

function renderTrialUI() {
  const t = state.trial;
  const pct = Math.min(100, Math.round((t.filesUsed / t.filesLimit) * 100));
  const trialPlan = getPlanState('trial');

  renderPlanLockVisuals();

  document.querySelectorAll('[data-plan-cta]').forEach((btn) => {
    const planId = btn.getAttribute('data-plan-cta');
    const plan = getPlanState(planId);
    btn.classList.toggle('is-locked', plan.locked);
    btn.textContent = planCtaLabel(planId, plan.locked);
    btn.removeAttribute('title');
    if (plan.locked) {
      btn.disabled = true;
      btn.setAttribute('aria-disabled', 'true');
      btn.onclick = null;
      btn.removeAttribute('onclick');
      btn.style.opacity = '';
      return;
    }
    btn.disabled = false;
    btn.removeAttribute('aria-disabled');
    btn.style.opacity = '';
    if (planId === 'trial' && t.active) {
      btn.onclick = () => navigateTo('upload');
    } else {
      btn.onclick = () => startFreeTrial(planId);
    }
  });

  const banner = document.getElementById('pricing-trial-banner');
  const bannerTxt = document.getElementById('pricing-trial-banner-text');
  if (banner && bannerTxt) {
    banner.classList.toggle('ut-hidden', !(t.active && !trialPlan.locked));
    bannerTxt.textContent = `14-Day Free Trial active — ${t.daysRemaining} days left (${Math.max(0, t.filesLimit - t.filesUsed)} trial uploads remaining).`;
  }

  const upDot = document.getElementById('upload-trial-dot');
  const upTxt = document.getElementById('upload-trial-text');
  if (upDot && upTxt) {
    if (trialPlan.locked) {
      upDot.style.background = 'var(--text-muted)';
      upTxt.textContent = 'Pro Studio / 14-Day Trial • Plan changes are temporarily paused.';
    } else {
      upDot.style.background = t.active ? 'var(--emerald)' : 'var(--accent)';
      upTxt.textContent = t.active
        ? `Free Trial Active • ${t.daysRemaining} days left • ${t.filesUsed}/${t.filesLimit} recordings used`
        : `${t.planLabel} • Start your 14-day Free Trial anytime for Pro presets.`;
    }
  }

  const badge = document.getElementById('settings-plan-badge');
  const desc = document.getElementById('settings-plan-desc');
  const usage = document.getElementById('settings-trial-usage');
  const bar = document.getElementById('settings-trial-bar');
  const days = document.getElementById('settings-trial-days');
  const actBtn = document.getElementById('settings-trial-action-btn');

  if (badge) {
    badge.textContent = `Current plan: ${t.planLabel}`;
    badge.className = t.active && !trialPlan.locked ? 'ut-badge-pill is-green' : 'ut-badge-pill';
  }
  if (desc) {
    if (trialPlan.locked) {
      desc.textContent = 'Plan changes are temporarily paused.';
    } else {
      desc.textContent = t.active
        ? 'Pro Studio trial presets are unlocked for this session, including bilingual SRT exports and Pro Studio presets.'
        : 'Start your 14-day Free Trial to unlock Pro Studio presets with zero credit card.';
    }
  }
  if (usage) usage.textContent = `${t.filesUsed} / ${t.filesLimit} recordings used`;
  if (bar) bar.style.width = `${pct}%`;
  if (days) {
    days.textContent = trialPlan.locked
      ? 'Plan changes are temporarily paused'
      : (t.active ? `${t.daysRemaining} days remaining in Free Trial` : '14-day Free Trial available');
  }
  if (actBtn) {
    actBtn.classList.toggle('is-locked', trialPlan.locked);
    if (trialPlan.locked) {
      actBtn.textContent = 'Currently unavailable';
      actBtn.disabled = true;
      actBtn.setAttribute('aria-disabled', 'true');
      actBtn.removeAttribute('title');
      actBtn.onclick = null;
      actBtn.removeAttribute('onclick');
      actBtn.style.opacity = '';
    } else if (t.active) {
      actBtn.textContent = 'Trial Active';
      actBtn.disabled = true;
      actBtn.setAttribute('aria-disabled', 'true');
      actBtn.removeAttribute('title');
      actBtn.style.opacity = '0.8';
      actBtn.onclick = null;
      actBtn.removeAttribute('onclick');
    } else {
      actBtn.textContent = 'Start Free Trial';
      actBtn.disabled = false;
      actBtn.removeAttribute('aria-disabled');
      actBtn.removeAttribute('title');
      actBtn.style.opacity = '1';
      actBtn.onclick = () => startFreeTrial('trial');
    }
  }
}

/* ================= UPLOAD & PROCESSING PIPELINE ================= */
function setDropZoneProcessing(active, meta = {}) {
  const dz = document.getElementById('drop-zone');
  const overlay = document.getElementById('drop-processing-overlay');
  const pctEl = document.getElementById('drop-progress-pct');
  const stageEl = document.getElementById('drop-progress-stage');
  if (!overlay) return;

  if (active) {
    overlay.classList.remove('is-leaving', 'ut-hidden');
    overlay.setAttribute('aria-hidden', 'false');
    dz?.classList.add('is-processing');
    dz?.setAttribute('aria-busy', 'true');
    document.getElementById('drop-idle-content')?.setAttribute('aria-hidden', 'true');
    resizeDropWave();
  } else if (active === false) {
    overlay.classList.add('ut-hidden');
    overlay.classList.remove('is-leaving');
    overlay.setAttribute('aria-hidden', 'true');
    dz?.classList.remove('is-processing');
    dz?.removeAttribute('aria-busy');
    document.getElementById('drop-idle-content')?.removeAttribute('aria-hidden');
  }

  if (pctEl && meta.pct !== undefined) {
    const pct = Math.max(0, Math.min(100, Math.round(Number(meta.pct) || 0)));
    pctEl.textContent = `${pct}%`;
  }
  if (stageEl && typeof meta.stage === 'string') stageEl.textContent = meta.stage;
}

function setupDropZone() {
  const dz = document.getElementById('drop-zone');
  const input = document.getElementById('audio-file-input');
  if (!dz || !input) return;

  dz.addEventListener('click', () => {
    if (dz.classList.contains('is-processing')) return;
    if (state.maintenanceMode) {
      showToast('Uploads are paused during maintenance. Please check back shortly.', 'error');
      return;
    }
    input.click();
  });
  dz.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (dz.classList.contains('is-processing')) return;
      if (state.maintenanceMode) {
        showToast('Uploads are paused during maintenance. Please check back shortly.', 'error');
        return;
      }
      input.click();
    }
  });

  ['dragenter', 'dragover'].forEach((evt) => {
    dz.addEventListener(evt, (e) => {
      e.preventDefault();
      dz.classList.add('is-drag');
    });
  });
  ['dragleave', 'drop'].forEach((evt) => {
    dz.addEventListener(evt, (e) => {
      e.preventDefault();
      dz.classList.remove('is-drag');
    });
  });

  dz.addEventListener('drop', (e) => {
    if (dz.classList.contains('is-processing')) return;
    const files = e.dataTransfer && e.dataTransfer.files;
    if (files && files[0]) handleSelectedFile(files[0]);
  });

  input.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) handleSelectedFile(file);
    input.value = '';
  });
}

function handleSelectedFile(file) {
  if (document.getElementById('drop-zone')?.classList.contains('is-processing')) return;
  if (state.maintenanceMode) {
    showToast('Uploads are paused during maintenance. Please check back shortly.', 'error');
    return;
  }
  const check = validateAudioFile(file);
  if (!check.ok) {
    showToast(check.message, 'error');
    return;
  }

  if (!state.currentUser) return openAuthModal('login');
  submitRecording(file, check.name).catch(reportStudioError);
}

function reportStudioError(error) {
  showToast(error.message, 'error');
}

async function studioRequest(path, options) {
  const response = await fetch(path, options);
  if (!response.ok) throw new Error(await readErrorDetail(response));
  return response.json();
}

let monitoring = 0;
async function submitRecording(file, filename, resumeId) {
  const ticket = ++monitoring;
  const form = new FormData();
  if (file) form.append('file', file, filename);
  const pendingKey = `undertone.job.${state.currentUser.id}`;
  setDropZoneProcessing(true, { pct: 0, stage: 'Processing...' });
  try {
    let { job } = resumeId ? await studioRequest(`/api/jobs/${encodeURIComponent(resumeId)}`) :
      await studioRequest('/api/jobs', { method: 'POST', body: form });
    if (ticket !== monitoring) return;
    sessionStorage.setItem(pendingKey, job.id);
    if (!resumeId) {
      state.trial.filesUsed++;
      renderTrialUI();
    }
    while (ticket === monitoring) {
      const pct = Number.isFinite(Number(job.progress)) ? Number(job.progress) : 0;
      setDropZoneProcessing(true, { pct, stage: 'Processing...' });
      if (job.status === 'completed') {
        await refreshProjects();
        if (ticket === monitoring) {
          sessionStorage.removeItem(pendingKey);
          setDropZoneProcessing(true, { pct: 100, stage: 'Complete' });
          const overlay = document.getElementById('drop-processing-overlay');
          overlay?.classList.add('is-leaving');
          await new Promise(resolve => setTimeout(resolve, 420));
          if (ticket === monitoring) {
            openProject(job.projectId, { fromUpload: true });
            setDropZoneProcessing(false);
          }
        }
        return;
      }
      if (['failed', 'cancelled'].includes(job.status)) {
        sessionStorage.removeItem(pendingKey);
        setDropZoneProcessing(false);
        throw new Error(job.error?.message || job.status);
      }
      await new Promise(resolve => setTimeout(resolve, 1500));
      if (ticket !== monitoring) return;
      ({ job } = await studioRequest(`/api/jobs/${encodeURIComponent(job.id)}`));
    }
  } catch (error) {
    if (ticket === monitoring) {
      setDropZoneProcessing(false);
    }
    throw error;
  }
}

/* ================= AUDIO / VIDEO PLAYER & SCRUBBER ================= */
function isVideoProject(project) {
  if (!project || typeof project !== 'object') return false;
  if (typeof project.isVideo === 'boolean') return project.isVideo;
  const source = String(project.extension || project.audioName || '');
  const ext = source.split('.').pop().toLowerCase();
  return VIDEO_EXTENSIONS.includes(ext);
}

function activeMediaEl() {
  return document.getElementById(state.isVideo ? 'real-video-el' : 'real-audio-el');
}

let subtitleEditor;
let subtitleStyle = null;
let subtitleRefinementEnabled = false;
let refineAllRun = null;
let refineRunToken = 0;
let refinementUndo = null;

function currentSubtitleStyle() {
  return subtitleStyle || (subtitleEditor && {
    ...subtitleEditor.defaults,
    language: state.settings.videoEnglishSubtitles ? 'both' : 'sorani',
  }) || null;
}

function initSubtitleEditor() {
  window.createSubtitleEditor?.((next) => {
    subtitleStyle = next;
    document.getElementById('video-english-toggle').checked = next.language === 'both';
    updatePlayerUI();
  }).then(editor => {
    subtitleEditor = editor;
    document.getElementById('video-stage').classList.add('is-styled');
    document.getElementById('subtitle-style-panel').addEventListener('toggle', updatePlayerUI);
    applyMediaModeUI();
    updatePlayerUI();
  }).catch(reportStudioError);
}

function applyMediaModeUI() {
  const stage = document.getElementById('video-stage');
  if (stage) stage.classList.toggle('ut-hidden', !state.isVideo);
  document.getElementById('subtitle-style-panel').classList.toggle('ut-hidden', !state.isVideo || !subtitleEditor);
  subtitleEditor?.setStyle(currentSubtitleStyle());
  const liveBlock = document.getElementById('live-sub-block');
  if (liveBlock) liveBlock.classList.toggle('ut-hidden', state.isVideo);
  const mp4Btn = document.getElementById('export-mp4-btn');
  if (mp4Btn) mp4Btn.classList.toggle('ut-hidden', !state.isVideo);
  const enWrap = document.getElementById('video-english-toggle-wrap');
  if (enWrap) enWrap.classList.toggle('ut-hidden', !state.isVideo);
  const enToggle = document.getElementById('video-english-toggle');
  if (enToggle) enToggle.checked = subtitleStyle ? subtitleStyle.language === 'both' : Boolean(state.settings.videoEnglishSubtitles);
  const settingEn = document.getElementById('setting-video-english');
  if (settingEn) settingEn.checked = Boolean(state.settings.videoEnglishSubtitles);
  if (!state.isVideo) {
    const vCkb = document.getElementById('video-sub-ckb');
    const vEn = document.getElementById('video-sub-en');
    if (vCkb) vCkb.textContent = '';
    if (vEn) { vEn.textContent = ''; vEn.classList.add('ut-hidden'); }
  }
}

function toggleVideoEnglish(checked) {
  state.settings.videoEnglishSubtitles = Boolean(checked);
  if (state.isVideo && subtitleEditor) {
    subtitleStyle = { ...currentSubtitleStyle(), language: checked ? 'both' : 'sorani' };
    subtitleEditor.setStyle(subtitleStyle);
  }
  const quick = document.getElementById('video-english-toggle');
  if (quick) quick.checked = state.settings.videoEnglishSubtitles;
  const pref = document.getElementById('setting-video-english');
  if (pref) pref.checked = state.settings.videoEnglishSubtitles;
  updatePlayerUI();
}

function pauseAllMedia() {
  ['real-audio-el', 'real-video-el'].forEach((id) => {
    const el = document.getElementById(id);
    if (el && !el.paused) {
      try { el.pause(); } catch (e) { /* ignore */ }
    }
  });
}

function renderScrubberBars() {
  const container = document.getElementById('scrubber-bars');
  if (!container) return;
  const total = 64;
  let html = '';
  for (let i = 0; i < total; i++) {
    const h = 24 + Math.round(Math.abs(Math.sin(i * 0.45)) * 56 + ((i * 11) % 20));
    html += `<span class="ut-scrub-bar" data-idx="${i}" style="height:${h}%;"></span>`;
  }
  container.innerHTML = html;

  if (!container.dataset.bound) {
    container.dataset.bound = 'true';
    const seekAt = (clientX) => {
      const rect = container.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      seekTo(ratio * state.audioDuration);
    };
    container.addEventListener('click', (e) => seekAt(e.clientX));
    container.addEventListener('touchstart', (e) => {
      state.isScrubbing = true;
      if (e.touches[0]) seekAt(e.touches[0].clientX);
    }, { passive: true });
    container.addEventListener('touchmove', (e) => {
      if (state.isScrubbing && e.touches[0]) seekAt(e.touches[0].clientX);
    }, { passive: true });
    container.addEventListener('touchend', () => { state.isScrubbing = false; });
  }
}

function togglePlayback() {
  if (state.isPlaying) stopPlayback();
  else startPlayback();
}

function startPlayback() {
  const mediaEl = activeMediaEl();
  state.isPlaying = true;
  updatePlayIcon();
  if (state.audioUrl && mediaEl) {
    mediaEl.playbackRate = state.playbackRate;
    try {
      const duration = Number(state.audioDuration) > 0 ? Number(state.audioDuration) : (Number(mediaEl.duration) || 0);
      mediaEl.currentTime = Math.max(0, Math.min(state.currentTime, duration));
    } catch (e) { /* ignore seek errors */ }
    mediaEl.play().catch(() => {
      stopPlayback();
      showToast(state.isVideo ? 'This video could not be played by your browser.' : 'This recording could not be played by your browser.', 'error');
    });
    mediaEl.ontimeupdate = () => {
      state.currentTime = mediaEl.currentTime;
      if (state.replayStopAt !== null && state.currentTime >= state.replayStopAt) {
        state.replayStopAt = null;
        stopPlayback();
        return;
      }
      updatePlayerUI();
    };
    mediaEl.onended = () => stopPlayback();
  } else {
    stopPlayback();
  }
}

function stopPlayback() {
  state.isPlaying = false;
  pauseAllMedia();
  updatePlayIcon();
  updatePlayerUI();
}

function seekTo(sec) {
  const duration = Number(state.audioDuration) > 0 ? Number(state.audioDuration) : Math.max(0, Number(sec) || 0);
  state.currentTime = Math.max(0, Math.min(duration, Number(sec) || 0));
  const mediaEl = activeMediaEl();
  if (state.audioUrl && mediaEl) {
    try { mediaEl.currentTime = state.currentTime; } catch (e) { /* ignore */ }
  }
  updatePlayerUI();
}

function seekRelative(delta) {
  seekTo(state.currentTime + delta);
}

function setPlaybackRate(val) {
  state.playbackRate = parseFloat(val) || 1;
  const mediaEl = activeMediaEl();
  if (mediaEl) mediaEl.playbackRate = state.playbackRate;
}

function updatePlayIcon() {
  const icon = document.getElementById('play-icon');
  if (!icon) return;
  icon.innerHTML = state.isPlaying
    ? '<rect x="6" y="4" width="4" height="16" rx="1"></rect><rect x="14" y="4" width="4" height="16" rx="1"></rect>'
    : '<polygon points="6 4 20 12 6 20 6 4"></polygon>';
}

function updatePlayerUI() {
  const curEl = document.getElementById('player-current-time');
  const totEl = document.getElementById('player-total-time');
  if (curEl) curEl.textContent = formatShortTime(state.currentTime);
  if (totEl) totEl.textContent = formatShortTime(state.audioDuration);

  const bars = document.querySelectorAll('#scrubber-bars .ut-scrub-bar');
  const ratio = state.audioDuration > 0 ? state.currentTime / state.audioDuration : 0;
  const playedCount = Math.floor(ratio * bars.length);
  bars.forEach((bar, idx) => bar.classList.toggle('is-played', idx <= playedCount));

  const active = state.segments.find((s) => state.currentTime >= s.start && state.currentTime < s.end);
  const subCkb = document.getElementById('live-sub-ckb');
  const subEn = document.getElementById('live-sub-en');
  if (subCkb) subCkb.textContent = active?.ckb || '';
  if (subEn) subEn.textContent = active?.en || '';

  const vSubCkb = document.getElementById('video-sub-ckb');
  const vSubEn = document.getElementById('video-sub-en');
  if (vSubCkb) vSubCkb.textContent = state.isVideo ? (active?.ckb || '') : '';
  if (vSubEn) {
    const showEnglish = Boolean(state.settings.videoEnglishSubtitles);
    const enText = state.isVideo && showEnglish ? (active?.en || '') : '';
    vSubEn.textContent = enText;
    vSubEn.classList.toggle('ut-hidden', !showEnglish || !enText);
  }
  if (subtitleEditor) {
    const example = !active && !state.isPlaying && document.getElementById('subtitle-style-panel').open
      ? state.segments.find(seg => seg.ckb || seg.en) : null;
    subtitleEditor.render(state.isVideo ? active || example : null, example ? (example.start + example.end) / 2 : state.currentTime);
  }

  document.querySelectorAll('.ut-seg-card').forEach((card) => {
    card.classList.toggle('is-active', active && card.dataset.segId === active.id);
  });
}

/* ================= SUBTITLE SEGMENT EDITOR ================= */
function segmentDurationSeconds(segment) {
  const value = Number(segment?.end) - Number(segment?.start);
  return Number.isFinite(value) && value > 0 ? Math.min(3600, value) : null;
}

function updateRefinementUI() {
  const enabled = subtitleRefinementEnabled === true;
  const running = Boolean(refineAllRun);
  const refineAllBtn = document.getElementById('refine-all-btn');
  if (refineAllBtn) {
    refineAllBtn.classList.toggle('ut-hidden', !enabled);
    refineAllBtn.disabled = !enabled || running || !state.currentProjectId
      || !state.segments.some((seg) => seg.en.trim());
  }
  const undoBtn = document.getElementById('refine-undo-btn');
  const canUndo = !running && Boolean(state.currentProjectId) && Boolean(refinementUndo)
    && refinementUndo.projectId === state.currentProjectId && refinementUndo.changes.length > 0;
  if (undoBtn) {
    undoBtn.classList.toggle('ut-hidden', !canUndo);
    undoBtn.disabled = !canUndo;
  }
  document.querySelectorAll('.ut-refine-one-btn').forEach((button) => {
    button.disabled = !enabled || running;
  });
}

function setRefineProgress(mode, completed = 0, total = 0) {
  const wrap = document.getElementById('refine-all-progress');
  if (!wrap) return;
  if (mode === 'hidden') {
    wrap.classList.add('ut-hidden');
    return;
  }
  wrap.classList.remove('ut-hidden');
  const safeTotal = Math.max(0, Number(total) || 0);
  const safeCompleted = Math.min(safeTotal, Math.max(0, Number(completed) || 0));
  const percent = safeTotal ? Math.round((safeCompleted / safeTotal) * 100) : 0;
  const label = document.getElementById('refine-all-progress-label');
  const count = document.getElementById('refine-all-progress-count');
  const bar = document.getElementById('refine-all-progress-bar');
  const track = wrap.querySelector('[role="progressbar"]');
  if (label) {
    label.textContent = mode === 'done' ? 'Refinement complete'
      : mode === 'stopped' ? 'Refinement stopped' : 'Refining subtitles…';
  }
  if (count) count.textContent = `${safeCompleted} / ${safeTotal}`;
  if (bar) bar.style.width = `${percent}%`;
  if (track) track.setAttribute('aria-valuenow', String(percent));
}

function resetRefinementState() {
  refineRunToken += 1;
  refineAllRun = null;
  refinementUndo = null;
  setRefineProgress('hidden', 0, 0);
  updateRefinementUI();
}

function syncSegmentCardText(segment) {
  document.querySelectorAll('.ut-seg-card').forEach((card) => {
    if (card.dataset.segId !== segment.id) return;
    const area = card.querySelector('textarea.sorani-rtl');
    if (area) area.value = segment.ckb;
  });
  updatePlayerUI();
}

function renderSegments() {
  document.getElementById('workspace-editor').hidden = !state.currentProjectId;
  document.getElementById('workspace-empty').hidden = Boolean(state.currentProjectId);
  const container = document.getElementById('segments-container');
  const countBadge = document.getElementById('segment-count-badge');
  const wsSummary = document.getElementById('ws-model-summary');
  if (wsSummary) {
    wsSummary.textContent = `faster-whisper ${state.settings.whisperModel} • ${state.settings.translationModel} (ckb_Arab)`;
  }
  updateRefinementUI();
  if (!container) return;

  const q = (document.getElementById('segment-search')?.value || '').trim().toLowerCase();
  const filtered = q
    ? state.segments.filter((s) => s.en.toLowerCase().includes(q) || s.ckb.toLowerCase().includes(q))
    : state.segments;

  if (countBadge) countBadge.textContent = `${state.segments.length} segment${state.segments.length === 1 ? '' : 's'}`;

  if (filtered.length === 0) {
    container.innerHTML = `<div class="ut-card ut-card-pad" style="text-align:center;"><p class="ut-muted">No matching segments found.</p></div>`;
    return;
  }

  const fontSize = Number(state.settings.soraniFontSize) || 15;
  container.innerHTML = filtered.map((seg, i) => `
    <article class="ut-seg-card" data-seg-id="${escapeHtml(seg.id)}">
      <div class="ut-seg-meta">
        <div class="ut-ts-group">
          <span class="ut-badge-pill ut-mono">#${i + 1}</span>
          <input type="text" class="ut-ts-input" value="${formatTimestamp(seg.start, '.')}" aria-label="Segment start time" onchange="updateSegmentTime('${escapeHtml(seg.id)}', 'start', this.value)" />
          <span style="color:var(--text-muted);font-size:12px;">&rarr;</span>
          <input type="text" class="ut-ts-input" value="${formatTimestamp(seg.end, '.')}" aria-label="Segment end time" onchange="updateSegmentTime('${escapeHtml(seg.id)}', 'end', this.value)" />
        </div>
        <div class="ut-seg-actions">
          <button type="button" class="ut-btn ut-btn-soft ut-btn-xs" onclick="replaySegment('${escapeHtml(seg.id)}')">Replay</button>
          <button type="button" class="ut-btn ut-btn-outline ut-btn-xs" onclick="splitSegment('${escapeHtml(seg.id)}')">Split</button>
          ${i < filtered.length - 1 ? `<button type="button" class="ut-btn ut-btn-outline ut-btn-xs" onclick="mergeWithNext('${escapeHtml(seg.id)}')">Merge</button>` : ''}
          <button type="button" class="ut-btn ut-btn-danger ut-btn-xs" onclick="deleteSegment('${escapeHtml(seg.id)}')">Delete</button>
          ${subtitleRefinementEnabled && seg.en.trim() ? `<button type="button" class="ut-btn ut-btn-outline ut-btn-xs ut-refine-one-btn" onclick="refineSubtitle('${escapeHtml(seg.id)}', this)" ${refineAllRun ? 'disabled' : ''}>Refine with AI</button>` : ''}
        </div>
      </div>
      <div class="ut-seg-grid">
        <div>
          <label class="ut-field-label">English Transcript (LTR)</label>
          <textarea class="ut-textarea" rows="2" onfocus="if(state.settings.autoPauseOnEdit && state.isPlaying) stopPlayback();" oninput="updateSegmentText('${escapeHtml(seg.id)}', 'en', this.value)">${escapeHtml(seg.en)}</textarea>
        </div>
        <div>
          <label class="ut-field-label is-blue">Kurdish Sorani (<span class="sorani-rtl">کوردی سۆرانی</span>)</label>
          <textarea class="ut-textarea sorani-rtl" rows="2" dir="rtl" style="font-size:${fontSize}px;" onfocus="if(state.settings.autoPauseOnEdit && state.isPlaying) stopPlayback();" oninput="updateSegmentText('${escapeHtml(seg.id)}', 'ckb', this.value)">${escapeHtml(seg.ckb)}</textarea>
        </div>
      </div>
    </article>
  `).join('');
  updatePlayerUI();
}

function updateSegmentText(id, lang, val) {
  const seg = state.segments.find((s) => s.id === id);
  if (seg) seg[lang] = val;
  updatePlayerUI();
}

function requestSubtitleRefinement(projectId, en, ckb, durationSeconds) {
  return studioRequest(`/api/projects/${encodeURIComponent(projectId)}/refine-subtitle`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ en, ckb, ...(durationSeconds ? { duration: durationSeconds } : {}) }),
  });
}

function showRefinementError(error) {
  // 5xx responses are masked by the API; show a helpful message instead.
  if (/internal server error/i.test(error?.message || '')) {
    showToast('The refinement provider could not complete this request. Please try again later.', 'error');
  } else {
    reportStudioError(error);
  }
}

function refineSubtitle(id, button) {
  if (refineAllRun) {
    showToast('Wait for Refine All Subtitles to finish.', 'info');
    return;
  }
  const segment = state.segments.find(item => item.id === id);
  const projectId = state.currentProjectId;
  if (!segment || !projectId) return;
  showConfirmModal('Refine with external AI?', 'This sends the English and Sorani text of this segment to the configured external provider.', async () => {
    if (state.currentProjectId !== projectId || !state.segments.includes(segment)) return;
    const { en, ckb } = segment;
    button.disabled = true;
    try {
      const result = await requestSubtitleRefinement(projectId, en, ckb, segmentDurationSeconds(segment));
      if (state.currentProjectId === projectId && state.segments.includes(segment)
          && segment.en === en && segment.ckb === ckb) {
        const after = result.ckb;
        if (after !== ckb) {
          segment.ckb = after;
          refinementUndo = { projectId, changes: [{ id: segment.id, before: ckb, after }] };
        }
        renderSegments();
        showToast('Subtitle refined. Review the result before saving.', 'success');
      }
    } catch (error) {
      showRefinementError(error);
    } finally {
      button.disabled = false;
      updateRefinementUI();
    }
  });
}

function refineAllSubtitles() {
  if (!subtitleRefinementEnabled) {
    showToast('External subtitle refinement is disabled.', 'error');
    return;
  }
  const projectId = state.currentProjectId;
  if (!projectId || refineAllRun) return;
  if (!state.segments.some((segment) => segment.en.trim())) {
    showToast('No English subtitle segments to refine.', 'info');
    return;
  }
  showConfirmModal(
    'Refine all subtitles with external AI?',
    'This sends the English and Sorani text of all eligible segments to the configured external provider, one at a time. You can undo the changes afterward.',
    () => { runRefineAll(projectId); },
  );
}

async function runRefineAll(projectId) {
  if (refineAllRun || state.currentProjectId !== projectId) return;
  if (!subtitleRefinementEnabled) {
    showToast('External subtitle refinement is disabled.', 'error');
    updateRefinementUI();
    return;
  }
  const targets = state.segments.filter((segment) => segment.en.trim()).map((segment) => segment.id);
  if (!targets.length) {
    showToast('No English subtitle segments to refine.', 'info');
    updateRefinementUI();
    return;
  }
  const run = {
    token: ++refineRunToken,
    projectId,
    total: targets.length,
    completed: 0,
    succeeded: 0,
    skipped: 0,
    changes: [],
  };
  refineAllRun = run;
  refinementUndo = null;
  setRefineProgress('running', 0, run.total);
  updateRefinementUI();
  let failure = null;
  for (const id of targets) {
    if (refineAllRun !== run || state.currentProjectId !== projectId) return;
    const segment = state.segments.find((item) => item.id === id);
    if (!segment || !segment.en.trim()) {
      run.completed += 1;
      setRefineProgress('running', run.completed, run.total);
      continue;
    }
    const en = segment.en;
    const ckb = segment.ckb;
    let result;
    try {
      result = await requestSubtitleRefinement(projectId, en, ckb, segmentDurationSeconds(segment));
    } catch (error) {
      if (refineAllRun === run && state.currentProjectId === projectId) failure = error;
      break;
    }
    if (refineAllRun !== run || state.currentProjectId !== projectId) return;
    const current = state.segments.find((item) => item.id === id);
    if (current && current.en === en && current.ckb === ckb) {
      if (typeof result.ckb === 'string' && result.ckb !== ckb) {
        current.ckb = result.ckb;
        run.changes.push({ id, before: ckb, after: result.ckb });
        syncSegmentCardText(current);
      }
      run.succeeded += 1;
    } else {
      // The user edited or removed the segment while it was being refined.
      run.skipped += 1;
    }
    run.completed += 1;
    setRefineProgress('running', run.completed, run.total);
  }
  if (refineAllRun !== run || state.currentProjectId !== projectId) return;
  refineAllRun = null;
  if (run.changes.length) refinementUndo = { projectId, changes: run.changes };
  if (failure) {
    setRefineProgress('stopped', run.completed, run.total);
    showRefinementError(failure);
    if (run.changes.length) {
      showToast(`Refined ${run.succeeded} subtitle${run.succeeded === 1 ? '' : 's'} before stopping. Use Undo refinement to revert them.`, 'info');
    }
  } else {
    setRefineProgress('done', run.total, run.total);
    showToast(`Refined ${run.succeeded} of ${run.total} subtitle${run.total === 1 ? '' : 's'}. Review the results before saving.`, 'success');
  }
  updateRefinementUI();
}

function undoRefinedSubtitles() {
  if (refineAllRun || !refinementUndo || refinementUndo.projectId !== state.currentProjectId) return;
  let reverted = 0;
  let skipped = 0;
  for (const change of refinementUndo.changes) {
    const segment = state.segments.find((item) => item.id === change.id);
    if (!segment || segment.ckb !== change.after) {
      skipped += 1;
      continue;
    }
    segment.ckb = change.before;
    reverted += 1;
    syncSegmentCardText(segment);
  }
  refinementUndo = null;
  setRefineProgress('hidden', 0, 0);
  updateRefinementUI();
  updatePlayerUI();
  if (reverted && skipped) {
    showToast(`Undid refinement for ${reverted} subtitle${reverted === 1 ? '' : 's'}; ${skipped} edited or removed segment${skipped === 1 ? '' : 's'} left unchanged.`, 'success');
  } else if (reverted) {
    showToast(`Undid refinement for ${reverted} subtitle${reverted === 1 ? '' : 's'}.`, 'success');
  } else {
    showToast('Nothing to undo: the refined subtitles were edited or removed.', 'info');
  }
}

async function loadTranslationGlossary() {
  const owner = state.currentUser?.id;
  if (!owner) return;
  const { terms } = await studioRequest('/api/auth/glossary');
  if (state.currentUser?.id === owner) {
    document.getElementById('translation-glossary').value = terms.map(({ en, ckb }) => `${en} = ${ckb}`).join('\n');
  }
}

async function saveTranslationGlossary() {
  const field = document.getElementById('translation-glossary');
  const terms = field.value.split(/\r?\n/).filter(line => line.trim()).map(line => {
    const split = line.indexOf('=');
    return split < 0 ? {} : { en: line.slice(0, split), ckb: line.slice(split + 1) };
  });
  try {
    await studioRequest('/api/auth/glossary', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ terms }),
    });
    showToast('Glossary saved for new uploads.', 'success');
  } catch (error) { reportStudioError(error); }
}

function updateSegmentTime(id, field, val) {
  const parsed = parseTimestamp(val);
  const seg = state.segments.find((s) => s.id === id);
  if (!seg || parsed === null) {
    showToast('Invalid timestamp. Use HH:MM:SS.mmm', 'error');
    renderSegments();
    return;
  }
  seg[field] = parsed;
  if (seg.end <= seg.start) seg.end = seg.start + 0.5;
  if (seg.end > state.audioDuration) state.audioDuration = seg.end;
  renderSegments();
}

function replaySegment(id) {
  const seg = state.segments.find((s) => s.id === id);
  if (!seg) return;
  state.replayStopAt = seg.end;
  seekTo(seg.start);
  startPlayback();
}

function addNewSegment() {
  const last = state.segments[state.segments.length - 1];
  const start = last ? last.end : 0;
  const end = start + 3.5;
  state.segments.push({
    id: `seg-${Date.now()}`,
    start,
    end,
    en: 'New English line...',
    ckb: 'دێڕی نوێی کوردی سۆرانی...',
  });
  if (end > state.audioDuration) state.audioDuration = end;
  renderSegments();
  showToast('Added new subtitle segment.');
}

function splitSegment(id) {
  const idx = state.segments.findIndex((s) => s.id === id);
  if (idx === -1) return;
  const seg = state.segments[idx];
  const mid = (seg.start + seg.end) / 2;
  const enWords = seg.en.trim().split(/\s+/);
  const ckbWords = seg.ckb.trim().split(/\s+/);
  const enMid = Math.max(1, Math.floor(enWords.length / 2));
  const ckbMid = Math.max(1, Math.floor(ckbWords.length / 2));
  const first = { ...seg, end: mid, en: enWords.slice(0, enMid).join(' '), ckb: ckbWords.slice(0, ckbMid).join(' ') };
  const second = { id: `seg-${Date.now()}`, start: mid, end: seg.end, en: enWords.slice(enMid).join(' ') || '...', ckb: ckbWords.slice(ckbMid).join(' ') || '...' };
  state.segments.splice(idx, 1, first, second);
  renderSegments();
  showToast('Segment split into two lines.');
}

function mergeWithNext(id) {
  const idx = state.segments.findIndex((s) => s.id === id);
  if (idx === -1 || idx >= state.segments.length - 1) return;
  const a = state.segments[idx];
  const b = state.segments[idx + 1];
  a.end = b.end;
  a.en = `${a.en.trim()} ${b.en.trim()}`.trim();
  a.ckb = `${a.ckb.trim()} ${b.ckb.trim()}`.trim();
  state.segments.splice(idx + 1, 1);
  renderSegments();
  showToast('Segments merged.');
}

function deleteSegment(id) {
  if (state.segments.length <= 1) {
    showToast('Keep at least one segment in the workspace.', 'error');
    return;
  }
  showConfirmModal('Delete Segment', 'Remove this subtitle segment from the timeline?', () => {
    state.segments = state.segments.filter((s) => s.id !== id);
    renderSegments();
    showToast('Segment removed.');
  });
}

/* ================= EXPORT SUBTITLES (UTF-8 BOM + RTL) ================= */
function toggleExportMenu(force) {
  const menu = document.getElementById('export-menu');
  if (!menu) return;
  const open = typeof force === 'boolean' ? force : menu.classList.contains('ut-hidden');
  menu.classList.toggle('ut-hidden', !open);
}

async function exportSubtitles(format) {
  toggleExportMenu(false);
  const project = state.projects.find(p => p.id === state.currentProjectId);
  if (!project) return;
  try {
    await persistProject(`/api/projects/${project.id}`, 'PUT', {
      title: state.projectTitle, duration: state.audioDuration, segments: state.segments,
      ...(state.isVideo ? { subtitleStyle: currentSubtitleStyle() } : {}),
    });
    const params = new URLSearchParams({ project: project.id, bilingual: state.settings.bilingualSrt });
    const response = await fetch(`/api/jobs/${project.jobId}/export/${format}?${params}`);
    if (!response.ok) throw new Error(await readErrorDetail(response));
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = `${sanitizeFileName(state.projectTitle)}.${format}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) { reportStudioError(error); }
}

async function exportVideo() {
  toggleExportMenu(false);
  if (!state.currentProjectId) return;
  const project = state.projects.find((p) => p.id === state.currentProjectId);
  if (!project) return;
  if (!isVideoProject(project) && !state.isVideo) {
    showToast('Burned-in MP4 export is only available for video projects (MP4, MKV, MOV, WEBM).', 'error');
    return;
  }
  const style = currentSubtitleStyle();
  const language = style?.language || 'sorani';
  if (!state.segments.some(seg => (language !== 'english' && seg.ckb.trim()) || (language !== 'sorani' && seg.en.trim()))) {
    showToast('Add subtitles in the selected language before exporting MP4.', 'error');
    return;
  }
  const btn = document.getElementById('export-mp4-btn');
  if (btn) btn.disabled = true;
  try {
    const payload = { title: state.projectTitle, duration: state.audioDuration, segments: state.segments, subtitleStyle: style };
    await persistProject(`/api/projects/${project.id}`, 'PUT', payload);
    showToast('Burning styled subtitles into MP4… this can take a few minutes.', 'info');
    const res = await fetch(`/api/projects/${encodeURIComponent(project.id)}/export-video`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'video/mp4, application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(await readErrorDetail(res));
    const blob = await res.blob();
    if (!blob.size) throw new Error('The MP4 export was empty. Please try again.');
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${sanitizeFileName(payload.title)}.mp4`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    showToast('Burned-in MP4 downloaded.', 'success');
  } catch (error) {
    reportStudioError(error);
  } finally {
    if (btn) btn.disabled = false;
  }
}

/* ================= SAVED PROJECTS ================= */
function updateCurrentProjectTitle(val) {
  state.projectTitle = val || 'Untitled Project';
}

async function refreshProjects() {
  const owner = state.currentUser?.id;
  if (!owner) return;
  const { projects } = await studioRequest('/api/projects');
  if (state.currentUser?.id !== owner) return;
  state.projects = projects;
  renderProjects();
}

async function persistProject(path, method, data) {
  await studioRequest(path, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  await refreshProjects();
}

async function saveCurrentProject() {
  if (!state.currentProjectId) return;
  try {
    await persistProject(`/api/projects/${state.currentProjectId}`, 'PUT', {
      title: state.projectTitle, duration: state.audioDuration, segments: state.segments,
      ...(state.isVideo ? { subtitleStyle: currentSubtitleStyle() } : {}),
    });
    showToast('Project saved.', 'success');
  } catch (error) { reportStudioError(error); }
}

function clearUserWorkspace() {
  state.currentUser = null;
  state.projects = [];
  Object.assign(state.trial, { active: false, plan: 'local', planLabel: 'Local Open', filesUsed: 0 });
  resetWorkspace();
  renderProjects();
  renderTrialUI();
}

function resetWorkspace() {
  monitoring++;
  stopPlayback();
  state.currentProjectId = null;
  state.audioUrl = null;
  state.currentTime = state.audioDuration = 0;
  state.isVideo = false;
  subtitleStyle = null;
  state.segments = [];
  resetRefinementState();
  ['real-audio-el', 'real-video-el'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.pause();
    el.ontimeupdate = null;
    el.onended = null;
    el.onloadedmetadata = null;
    el.onerror = null;
    el.removeAttribute('src');
    try { el.load(); } catch (e) { /* ignore */ }
  });
  applyMediaModeUI();
  document.getElementById('ws-project-title').value = '';
  document.getElementById('ws-audio-badge').textContent = '';
  updatePlayerUI();
  setDropZoneProcessing(false);
  renderSegments();
}

function renderProjects() {
  const grid = document.getElementById('projects-grid');
  if (!grid) return;
  const q = (document.getElementById('projects-search')?.value || '').trim().toLowerCase();
  const list = q
    ? state.projects.filter((p) => p.title.toLowerCase().includes(q) || p.audioName.toLowerCase().includes(q))
    : state.projects;

  if (list.length === 0) {
    grid.innerHTML = `<div class="ut-card ut-card-pad" style="grid-column:1/-1;text-align:center;"><p class="ut-muted">No saved projects yet. Upload an audio or video file to create one.</p></div>`;
    return;
  }

  grid.innerHTML = list.map((p) => `
    <div class="ut-card ut-card-pad" style="display:flex;flex-direction:column;justify-content:space-between;gap:14px;">
      <div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
          <span class="ut-badge-pill ut-mono">${formatShortTime(p.duration)}</span>
          <span class="ut-badge-pill">${isVideoProject(p) ? 'Video' : 'Audio'}</span>
          <span style="font-size:11.5px;color:var(--text-muted);">${escapeHtml(p.updatedAt)}</span>
        </div>
        <h3 class="ut-h3">${escapeHtml(p.title)}</h3>
        <p class="ut-muted" style="font-size:12.5px;">${escapeHtml(p.audioName)} &bull; ${p.segments.length} segments</p>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;">
        <button type="button" class="ut-btn ut-btn-primary ut-btn-xs" onclick="openProject('${escapeHtml(p.id)}')">Open</button>
        <button type="button" class="ut-btn ut-btn-outline ut-btn-xs" onclick="duplicateProject('${escapeHtml(p.id)}')">Duplicate</button>
        <button type="button" class="ut-btn ut-btn-danger ut-btn-xs" onclick="deleteProject('${escapeHtml(p.id)}')">Delete</button>
      </div>
    </div>
  `).join('');
}

function openProject(id, { fromUpload = false, preserveScroll = false } = {}) {
  const p = state.projects.find((item) => item.id === id);
  if (!p) return;
  stopPlayback();
  state.replayStopAt = null;
  state.audioUrl = `/api/jobs/${encodeURIComponent(p.jobId)}/audio`;
  state.currentProjectId = p.id;
  state.projectTitle = p.title;
  state.audioName = p.audioName;
  state.isVideo = isVideoProject(p);
  subtitleStyle = p.subtitleStyle || null;
  state.audioDuration = Number(p.duration) || 0;
  state.segments = p.segments.map((s) => ({ ...s }));
  resetRefinementState();
  state.currentTime = 0;

  const audioEl = document.getElementById('real-audio-el');
  const videoEl = document.getElementById('real-video-el');
  [audioEl, videoEl].forEach((el) => {
    if (!el) return;
    el.pause();
    el.ontimeupdate = null;
    el.onended = null;
    el.onloadedmetadata = null;
    el.onerror = null;
    el.removeAttribute('src');
    try { el.load(); } catch (e) { /* ignore */ }
  });

  const mediaEl = state.isVideo ? videoEl : audioEl;
  if (mediaEl) {
    mediaEl.onloadedmetadata = () => {
      if (mediaEl !== activeMediaEl()) return;
      const realDuration = Number(mediaEl.duration);
      if (Number.isFinite(realDuration) && realDuration > 0 && (!state.audioDuration || state.audioDuration <= 0)) {
        state.audioDuration = realDuration;
      }
      updatePlayerUI();
    };
    mediaEl.onerror = () => {
      if (mediaEl !== activeMediaEl() || !state.audioUrl) return;
      showToast(state.isVideo ? 'This video could not be loaded by your browser.' : 'This recording could not be loaded by your browser.', 'error');
    };
    mediaEl.src = state.audioUrl;
    try { mediaEl.load(); } catch (e) { /* ignore */ }
  }

  applyMediaModeUI();
  const t = document.getElementById('ws-project-title');
  if (t) t.value = p.title;
  const b = document.getElementById('ws-audio-badge');
  if (b) b.textContent = state.isVideo ? `${p.audioName} • Video` : p.audioName;
  updatePlayerUI();
  renderScrubberBars();
  renderSegments();
  navigateTo('workspace', { instant: fromUpload, preserveScroll: fromUpload || preserveScroll });
}

function duplicateProject(id) {
  const p = state.projects.find((item) => item.id === id);
  if (!p) return;
  persistProject('/api/projects', 'POST', { ...p, title: `${p.title} (Copy)` }).catch(reportStudioError);
}

function deleteProject(id) {
  showConfirmModal('Delete project', 'Permanently remove this saved project?', async () => {
    try {
      await persistProject(`/api/projects/${id}`, 'DELETE');
      if (state.currentProjectId === id) resetWorkspace();
    } catch (error) { reportStudioError(error); }
  });
}

/* ================= ACCOUNT & SETTINGS ================= */
function userInitial(value) {
  const source = String(value || '').trim();
  return (source[0] || 'U').toUpperCase();
}

function authDisplayName(user) {
  if (!user) return '';
  return String(user.fullName || user.name || user.username || user.email || '').trim() || 'User';
}

function authHandle(user) {
  if (!user || !user.username) return '';
  return `@${String(user.username).replace(/^@+/, '')}`;
}

function normalizeClientUser(user) {
  if (!user || typeof user !== 'object') return null;
  const fullName = String(user.fullName || user.name || user.username || user.email || '').trim();
  return {
    id: user.id || '',
    username: user.username || '',
    fullName,
    name: fullName,
    email: user.email || '',
    role: user.role || 'user',
    plan: user.plan || 'local',
    status: user.status || 'active',
    createdAt: user.createdAt || null,
    lastActiveAt: user.lastActiveAt || user.lastActive || null,
  };
}

function applyAuthenticatedUser(user) {
  const normalized = normalizeClientUser(user);
  if (!normalized) return;
  if (state.currentUser && state.currentUser.id !== normalized.id) clearUserWorkspace();
  state.currentUser = normalized;
  state.trial.plan = normalized.plan;
  state.trial.planLabel = PLAN_LABELS[normalized.plan] || normalized.plan;
  state.trial.active = normalized.plan === 'trial';
  state.trial.daysRemaining = Number(user.trialDaysLeft) || 0;
  state.trial.filesUsed = Number(user.filesUsed) || 0;
  renderTrialUI();
  refreshProjects().catch(reportStudioError);
  safeSave(STORAGE_KEYS.user, normalized);
  updateAuthUI();
  if (state.currentView === 'settings') renderSettings();
}

function updateAccountAvatar(name) {
  const avatar = document.getElementById('account-avatar');
  if (!avatar) return;
  const u = state.currentUser;
  avatar.textContent = userInitial(name || authDisplayName(u) || u?.email);
}

function renderSettings() {
  const user = state.currentUser;
  if (!user) return;
  const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = val; };
  const setChk = (id, val) => { const el = document.getElementById(id); if (el) el.checked = Boolean(val); };

  setVal('account-username', user.username || '');
  setVal('account-name', user.fullName || user.name || '');
  setVal('account-email', user.email || '');
  updateAccountAvatar(user.fullName || user.name || user.username);

  const s = state.settings;
  setVal('setting-sorani-size', s.soraniFontSize);
  setVal('setting-default-export', s.defaultExport);
  setChk('setting-bilingual-srt', s.bilingualSrt);
  setChk('setting-video-english', s.videoEnglishSubtitles);
  setChk('setting-autopause', s.autoPauseOnEdit);
  const quickEn = document.getElementById('video-english-toggle');
  if (quickEn) quickEn.checked = Boolean(s.videoEnglishSubtitles);
  updateSoraniPreviewSize(s.soraniFontSize);

  const countEl = document.getElementById('settings-projects-count');
  if (countEl) {
    const count = Array.isArray(state.projects) ? state.projects.length : 0;
    countEl.textContent = `${count} saved project${count === 1 ? '' : 's'}`;
  }
  renderTrialUI();
}

async function saveProfile() {
  if (!state.currentUser) {
    openAuthModal('login');
    return;
  }
  const name = (document.getElementById('account-name')?.value || '').trim();
  const email = (document.getElementById('account-email')?.value || '').trim().toLowerCase();
  if (!name) {
    showToast('Enter your full name.', 'error');
    document.getElementById('account-name')?.focus();
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    showToast('Enter a valid email address.', 'error');
    document.getElementById('account-email')?.focus();
    return;
  }
  try {
    const res = await fetchWithTimeout('/api/auth/profile', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ fullName: name, email }),
    }, 12000);
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        clearUserWorkspace();
        safeSave(STORAGE_KEYS.user, null);
        updateAuthUI();
      }
      showToast((data && data.error) || 'Could not update your profile.', 'error');
      return;
    }
    applyAuthenticatedUser((data && data.user) || { ...state.currentUser, fullName: name, name, email });
    updateAccountAvatar(name);
    showToast('Profile updated.', 'success');
  } catch (e) {
    showToast('Cannot reach the server to update your profile.', 'error');
  }
}

function openPasswordModal() {
  if (!state.currentUser) {
    openAuthModal('login');
    return;
  }
  const modal = document.getElementById('password-modal');
  if (!modal) return;
  const note = document.getElementById('password-modal-note');
  const form = document.getElementById('password-form');
  const handle = authHandle(state.currentUser);
  const who = handle ? `${handle} (${state.currentUser.email})` : state.currentUser.email;
  if (note) note.textContent = `Update the password for ${who}.`;
  if (form) form.reset();
  modal.classList.remove('ut-hidden');
}

function closePasswordModal() {
  const modal = document.getElementById('password-modal');
  modal?.classList.add('ut-hidden');
  document.getElementById('password-form')?.reset();
}

async function submitPasswordChange(event) {
  event.preventDefault();
  if (!state.currentUser) return;
  const currentPassword = document.getElementById('password-current')?.value || '';
  const newPassword = document.getElementById('password-new')?.value || '';
  const confirmPassword = document.getElementById('password-confirm')?.value || '';
  if (newPassword.length < 8) {
    showToast('New password must be at least 8 characters.', 'error');
    return;
  }
  if (newPassword !== confirmPassword) {
    showToast('The new passwords do not match.', 'error');
    return;
  }
  const btn = document.getElementById('password-submit-btn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Updating…';
  }
  try {
    const res = await fetchWithTimeout('/api/auth/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ currentPassword, newPassword }),
    }, CONFIG.requestTimeoutMs);
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok) {
      showToast((data && data.error) || 'Could not update your password.', 'error');
      return;
    }
    closePasswordModal();
    showToast('Password updated.', 'success');
  } catch (err) {
    showToast('Cannot reach the server to update your password.', 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Update password';
    }
  }
}

function clearSavedProjects() {
  if (!state.currentUser) {
    openAuthModal('login');
    return;
  }
  showConfirmModal(
    'Clear saved projects',
    'Remove all projects saved in your account?',
    async () => {
      try {
        await persistProject('/api/projects', 'DELETE');
        resetWorkspace();
      } catch (error) { reportStudioError(error); }
    }
  );
}

function deleteAccount() {
  if (!state.currentUser) {
    openAuthModal('login');
    return;
  }
  showConfirmModal(
    'Clear device data',
    'Sign out and clear this browser’s KurdSub preferences? Your projects remain saved to your account.',
    async () => {
      const userId = state.currentUser.id;
      // Destroy the server session as well, so a refresh cannot restore the account.
      try {
        await fetchWithTimeout('/api/auth/logout', {
          method: 'POST',
          headers: { Accept: 'application/json' },
          credentials: 'same-origin',
        }, 5000);
      } catch (e) {
        // Local sign-out proceeds even if the server cannot be reached.
      }
      Object.values(STORAGE_KEYS).forEach((key) => {
        try {
          localStorage.removeItem(key);
        } catch (e) {
          // Ignore sandbox/storage errors.
        }
      });
      try { sessionStorage.removeItem(`undertone.job.${userId}`); } catch (e) { /* ignore */ }
      clearUserWorkspace();
      state.settings = {
        ...state.settings,
        soraniFontSize: 15,
        defaultExport: 'srt',
        bilingualSrt: false,
        videoEnglishSubtitles: false,
        autoPauseOnEdit: false,
      };
      updateAuthUI();
      applyMediaModeUI();
      toggleUserMenu(false);
      navigateTo('home');
      showToast('Signed out and cleared data stored on this device.', 'success');
    }
  );
}

function updateSoraniPreviewSize(val) {
  const lbl = document.getElementById('setting-sorani-size-val');
  const sample = document.getElementById('setting-sorani-sample');
  if (lbl) lbl.textContent = `${val}px`;
  if (sample) sample.style.fontSize = `${val}px`;
}

function savePreferences() {
  state.settings.soraniFontSize = Number(document.getElementById('setting-sorani-size')?.value) || 15;
  state.settings.defaultExport = document.getElementById('setting-default-export')?.value || 'srt';
  state.settings.bilingualSrt = Boolean(document.getElementById('setting-bilingual-srt')?.checked);
  state.settings.videoEnglishSubtitles = Boolean(document.getElementById('setting-video-english')?.checked);
  state.settings.autoPauseOnEdit = Boolean(document.getElementById('setting-autopause')?.checked);
  // Only personal display/export preferences belong to regular users.
  // API URL, compute device, and AI model choices are managed in the Admin Panel.
  safeSave(STORAGE_KEYS.settings, {
    soraniFontSize: state.settings.soraniFontSize,
    defaultExport: state.settings.defaultExport,
    bilingualSrt: state.settings.bilingualSrt,
    videoEnglishSubtitles: state.settings.videoEnglishSubtitles,
    autoPauseOnEdit: state.settings.autoPauseOnEdit,
  });
  renderSegments();
  applyMediaModeUI();
  showToast('Subtitle & RTL preferences saved.', 'success');
}

/* ================= LOGIN / AUTH MODAL ================= */
function clearAuthError() {
  const box = document.getElementById('auth-form-error');
  if (!box) return;
  box.textContent = '';
  box.classList.add('ut-hidden');
}

function showAuthError(message) {
  const box = document.getElementById('auth-form-error');
  if (!box) {
    showToast(message, 'error');
    return;
  }
  box.textContent = message;
  box.classList.remove('ut-hidden');
}

function openAuthModal(mode) {
  setAuthMode(mode || 'login');
  clearAuthError();
  document.getElementById('auth-modal')?.classList.remove('ut-hidden');
  const focusId = state.authMode === 'signup' ? 'auth-username' : 'auth-identifier';
  setTimeout(() => document.getElementById(focusId)?.focus(), 30);
}

function closeAuthModal() {
  document.getElementById('auth-modal')?.classList.add('ut-hidden');
  clearAuthError();
}

function setAuthMode(mode) {
  state.authMode = mode === 'signup' ? 'signup' : 'login';
  const isSignup = state.authMode === 'signup';

  document.getElementById('auth-tab-login')?.classList.toggle('is-active', !isSignup);
  document.getElementById('auth-tab-signup')?.classList.toggle('is-active', isSignup);
  document.getElementById('auth-login-identifier-wrap')?.classList.toggle('ut-hidden', isSignup);
  ['auth-username-wrap', 'auth-name-wrap', 'auth-email-wrap'].forEach((id) => {
    document.getElementById(id)?.classList.toggle('ut-hidden', !isSignup);
  });
  document.getElementById('auth-password-hint')?.classList.toggle('ut-hidden', !isSignup);

  const setRequired = (id, required) => {
    const el = document.getElementById(id);
    if (el) el.required = required;
  };
  setRequired('auth-identifier', !isSignup);
  setRequired('auth-username', isSignup);
  setRequired('auth-name', isSignup);
  setRequired('auth-email', isSignup);

  const pw = document.getElementById('auth-password');
  const pwToggle = document.getElementById('toggle-pw-btn');
  if (pw) {
    pw.required = true;
    pw.minLength = isSignup ? 8 : 1;
    pw.placeholder = isSignup ? 'At least 8 characters' : '••••••••';
    pw.autocomplete = isSignup ? 'new-password' : 'current-password';
    pw.value = '';
    pw.type = 'password';
  }
  if (pwToggle) pwToggle.textContent = 'Show';

  const title = document.getElementById('auth-modal-title');
  const sub = document.getElementById('auth-modal-sub');
  const submit = document.getElementById('auth-submit-btn');
  if (title) title.textContent = isSignup ? 'Create your account' : 'Log in to KurdSub';
  if (sub) {
    sub.textContent = isSignup
      ? 'Create your account with a unique username. No credit card required.'
      : 'Use your username or email and password to access your studio.';
  }
  if (submit) submit.textContent = isSignup ? 'Create account' : 'Log in';
  clearAuthError();
}

function togglePasswordVisibility() {
  const inp = document.getElementById('auth-password');
  const btn = document.getElementById('toggle-pw-btn');
  if (!inp || !btn) return;
  const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  btn.textContent = show ? 'Hide' : 'Show';
}

async function submitAuthForm(e) {
  e.preventDefault();
  clearAuthError();

  const isSignup = state.authMode === 'signup';
  const submitBtn = document.getElementById('auth-submit-btn');
  const password = document.getElementById('auth-password')?.value || '';
  let endpoint = '/api/auth/login';
  let payload = null;

  if (isSignup) {
    const username = (document.getElementById('auth-username')?.value || '').trim();
    const fullName = (document.getElementById('auth-name')?.value || '').trim();
    const email = (document.getElementById('auth-email')?.value || '').trim().toLowerCase();

    if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) {
      showAuthError('Username must be 3–24 characters using only letters, numbers, and underscores.');
      document.getElementById('auth-username')?.focus();
      return;
    }
    if (!fullName) {
      showAuthError('Enter your full name.');
      document.getElementById('auth-name')?.focus();
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showAuthError('Enter a valid email address.');
      document.getElementById('auth-email')?.focus();
      return;
    }
    if (password.length < 8) {
      showAuthError('Password must be at least 8 characters.');
      document.getElementById('auth-password')?.focus();
      return;
    }
    endpoint = '/api/auth/register';
    payload = { username, fullName, email, password };
  } else {
    const identifier = (document.getElementById('auth-identifier')?.value || '').trim();
    if (!identifier) {
      showAuthError('Enter your username or email.');
      document.getElementById('auth-identifier')?.focus();
      return;
    }
    if (!password) {
      showAuthError('Enter your password.');
      document.getElementById('auth-password')?.focus();
      return;
    }
    endpoint = '/api/auth/login';
    payload = { identifier, password };
  }

  const idleLabel = isSignup ? 'Create account' : 'Log in';
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.style.opacity = '0.7';
    submitBtn.textContent = isSignup ? 'Creating account…' : 'Logging in…';
  }

  try {
    const res = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload),
    }, CONFIG.requestTimeoutMs || 15000);

    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }

    if (!res.ok) {
      const code = data && data.code;
      const fallback = res.status === 409
        ? 'That username or email is already taken.'
        : res.status === 401
          ? 'Invalid username/email or password.'
          : 'Authentication failed. Please try again.';
      showAuthError((data && (data.error || data.message)) || fallback);
      if (code === 'USERNAME_TAKEN') document.getElementById('auth-username')?.focus();
      else if (code === 'EMAIL_TAKEN') document.getElementById('auth-email')?.focus();
      else if (code === 'INVALID_CREDENTIALS') document.getElementById('auth-password')?.focus();
      return;
    }

    const user = data && data.user ? data.user : null;
    if (!user) {
      showAuthError('Unexpected server response. Please try again.');
      return;
    }

    applyAuthenticatedUser(user);
    document.getElementById('auth-form')?.reset();
    closeAuthModal();
    const u = state.currentUser;
    if (isSignup) {
      showToast(`Welcome, ${authDisplayName(u)}! Your account is ready.`, 'success');
    } else {
      showToast(`Signed in as ${authHandle(u) || authDisplayName(u)}.`, 'success');
    }
  } catch (err) {
    showAuthError('Cannot reach the authentication server. Please check your connection and try again.');
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.style.opacity = '1';
      submitBtn.textContent = state.authMode === 'signup' ? 'Create account' : 'Log in';
    }
  }
}

async function restoreAuthSession() {
  try {
    const res = await fetchWithTimeout('/api/auth/me', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
    }, 5000);
    if (res.ok) {
      const data = await res.json().catch(() => null);
      if (data && data.user) {
        applyAuthenticatedUser(data.user);
        const pending = sessionStorage.getItem(`undertone.job.${data.user.id}`);
        if (pending) {
          navigateTo('upload', { preserveScroll: true });
          submitRecording(null, 'Checking job…', pending).catch(reportStudioError);
          return true;
        }
        return;
      }
    }
    if (res.status === 401 || res.status === 403) {
      clearUserWorkspace();
      safeSave(STORAGE_KEYS.user, null);
      updateAuthUI();
      if (state.currentView === 'settings') navigateTo('home', { preserveScroll: true });
    }
  } catch (e) {
    // Auth backend unreachable (for example a static-only deployment): keep
    // the cached display profile; privileged actions still require a session.
  }
}

async function logoutUser() {
  try {
    await fetchWithTimeout('/api/auth/logout', {
      method: 'POST',
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
    }, 5000);
  } catch (e) {
    // Local sign-out proceeds even if the server cannot be reached.
  }
  clearUserWorkspace();
  safeSave(STORAGE_KEYS.user, null);
  toggleUserMenu(false);
  closeAuthModal();
  closePasswordModal();
  updateAuthUI();
  if (state.currentView === 'settings') {
    navigateTo('home');
    showToast('Signed out.');
    return;
  }
  showToast('Signed out.');
}

function toggleUserMenu(force) {
  const dd = document.getElementById('nav-user-dropdown');
  if (!dd) return;
  const open = typeof force === 'boolean' ? force : dd.classList.contains('ut-hidden');
  dd.classList.toggle('ut-hidden', !open);
  document.querySelector('.ut-user-trigger')?.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function updateAuthUI() {
  const u = state.currentUser;
  document.getElementById('nav-login-btn')?.classList.toggle('ut-hidden', Boolean(u));
  document.getElementById('nav-user-menu-wrap')?.classList.toggle('ut-hidden', !u);
  document.getElementById('mobile-login-btn')?.classList.toggle('ut-hidden', Boolean(u));
  document.getElementById('mobile-signup-btn')?.classList.toggle('ut-hidden', Boolean(u));
  document.getElementById('mobile-logout-btn')?.classList.toggle('ut-hidden', !u);

  if (u) {
    const displayName = authDisplayName(u);
    const handle = authHandle(u);
    const av = document.getElementById('nav-user-avatar');
    const sh = document.getElementById('nav-user-short');
    const nm = document.getElementById('menu-user-name');
    const em = document.getElementById('menu-user-email');
    if (av) av.textContent = userInitial(displayName || u.username || u.email);
    if (sh) sh.textContent = u.username ? handle : (displayName.split(/\s+/)[0] || 'User');
    if (nm) nm.textContent = displayName;
    if (em) em.textContent = handle && u.email ? `${handle} · ${u.email}` : (u.email || handle || '');
  }
}

/* ================= CONFIRM MODAL & TOASTS ================= */
function showConfirmModal(title, message, onConfirm) {
  state.confirmCallback = onConfirm;
  const t = document.getElementById('confirm-title');
  const m = document.getElementById('confirm-message');
  if (t) t.textContent = title;
  if (m) m.textContent = message;
  document.getElementById('confirm-modal')?.classList.remove('ut-hidden');
}

function closeConfirmModal() {
  state.confirmCallback = null;
  document.getElementById('confirm-modal')?.classList.add('ut-hidden');
}

function executeConfirmCallback() {
  const fn = state.confirmCallback;
  closeConfirmModal();
  if (typeof fn === 'function') fn();
}

/* ================= PRIVACY & TERMS MODAL ================= */
function openLegalModal(type) {
  const modal = document.getElementById('legal-modal');
  if (!modal) return;
  const isTerms = type === 'terms';
  const title = document.getElementById('legal-modal-title');
  if (title) title.textContent = isTerms ? 'Terms of Service' : 'Privacy Policy';
  const privacy = document.getElementById('legal-privacy');
  const terms = document.getElementById('legal-terms');
  if (privacy) privacy.classList.toggle('ut-hidden', isTerms);
  if (terms) terms.classList.toggle('ut-hidden', !isTerms);
  const dialog = modal.querySelector('.ut-modal-lg');
  if (dialog) dialog.scrollTop = 0;
  modal.classList.remove('ut-hidden');
  toggleMobileMenu(false);
  toggleUserMenu(false);
}

function closeLegalModal() {
  document.getElementById('legal-modal')?.classList.add('ut-hidden');
}

/* ================= RUNTIME UI CONFIGURATION ================= */
function configureRuntimeUI() {
  const note = document.getElementById('dropzone-privacy-note');
  note.textContent = state.maintenanceMode ? 'Uploads are paused for maintenance.' :
    `Your local CPU worker processes this audio or video file. Limit: ${state.runtimeMaxFileSizeMb || CONFIG.maxFileSizeMb} MB.`;
}

function publicConfigUrl() {
  // Maintenance mode, announcements, global API URL, and model defaults are
  // published by the same-origin Node control plane, not the transcription worker.
  return '/api/public/config';
}

function applyPublicConfig(cfg) {
  if (!cfg || typeof cfg !== 'object') return;
  const canRefine = cfg.subtitleRefinementEnabled === true;
  if (subtitleRefinementEnabled !== canRefine) {
    subtitleRefinementEnabled = canRefine;
    if (state.currentProjectId) renderSegments();
  }
  updateRefinementUI();

  if (cfg.models && typeof cfg.models === 'object') {
    if (cfg.models.whisper) state.settings.whisperModel = cfg.models.whisper;
    if (cfg.models.translation) state.settings.translationModel = cfg.models.translation;
    renderSegments();
  }

  if (cfg.maintenanceMode) {
    state.maintenanceMode = true;
    const banner = document.getElementById('maintenance-banner');
    const msg = document.getElementById('maintenance-message');
    if (msg) {
      msg.textContent = cfg.maintenanceMessage || 'KurdSub is temporarily under maintenance. Uploads are paused — please check back shortly.';
    }
    if (banner) banner.classList.remove('ut-hidden');
    const dz = document.getElementById('drop-zone');
    if (dz) {
      dz.classList.add('is-disabled');
      dz.setAttribute('aria-disabled', 'true');
    }
  }

  const ann = cfg.announcement;
  if (ann && ann.enabled && ann.message) {
    const el = document.getElementById('global-announcement');
    if (el) {
      el.textContent = ann.message;
      el.dataset.tone = ann.tone || 'info';
      el.classList.remove('ut-hidden');
    }
  }

  if (cfg.upload) {
    if (Number(cfg.upload.maxFileSizeMb) > 0) {
      state.runtimeMaxFileSizeMb = Number(cfg.upload.maxFileSizeMb);
    }
    if (Array.isArray(cfg.upload.allowedExtensions) && cfg.upload.allowedExtensions.length) {
      state.runtimeAllowedExtensions = cfg.upload.allowedExtensions.map((e) => String(e).toLowerCase().replace(/^\./, ''));
      const input = document.getElementById('audio-file-input');
      if (input) input.setAttribute('accept', state.runtimeAllowedExtensions.map((e) => `.${e}`).join(','));
    }
    configureRuntimeUI();
  }

  if (cfg.plans && typeof cfg.plans === 'object') {
    syncPlanLocksFromConfig(cfg.plans);
  }
}

async function loadPublicConfig() {
  try {
    const res = await fetchWithTimeout(publicConfigUrl(), {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
    }, 4000);
    if (!res.ok) return;
    const cfg = await res.json();
    applyPublicConfig(cfg);
  } catch (e) {
    // Static-only deployments without the Node API simply skip runtime config.
  }
}

function showToast(message, type) {
  const box = document.getElementById('toast-container');
  if (!box) return;
  const el = document.createElement('div');
  el.className = `ut-toast ${type === 'success' ? 'is-success' : (type === 'error' ? 'is-error' : '')}`;
  el.textContent = message;
  box.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s ease';
    setTimeout(() => el.remove(), 260);
  }, 3200);
}

/* ================= INITIALIZE ON LOAD ================= */
document.addEventListener('click', (e) => {
  if (!e.target.closest('#nav-user-menu-wrap')) toggleUserMenu(false);
  if (!e.target.closest('.ut-export-wrap')) toggleExportMenu(false);
  if (e.target.id === 'auth-modal') closeAuthModal();
  if (e.target.id === 'confirm-modal') closeConfirmModal();
  if (e.target.id === 'legal-modal') closeLegalModal();
  if (e.target.id === 'password-modal') closePasswordModal();
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  closeAuthModal();
  closeConfirmModal();
  closeLegalModal();
  closePasswordModal();
  toggleMobileMenu(false);
  toggleUserMenu(false);
  toggleExportMenu(false);
});

window.addEventListener('DOMContentLoaded', async () => {
  const savedView = viewFromHash();
  window.addEventListener('hashchange', syncViewFromHash);
  window.addEventListener('popstate', syncViewFromHash);
  initSubtitleEditor();
  renderProjects();
  const savedSettings = safeLoad(STORAGE_KEYS.settings, null);
  if (savedSettings && typeof savedSettings === 'object') {
    // Ignore any legacy technical keys saved by older versions; only personal
    // subtitle/RTL preferences are read from local storage.
    const personal = {};
    if (Number.isFinite(Number(savedSettings.soraniFontSize))) personal.soraniFontSize = Number(savedSettings.soraniFontSize);
    if (typeof savedSettings.defaultExport === 'string') personal.defaultExport = savedSettings.defaultExport;
    if (typeof savedSettings.bilingualSrt === 'boolean') personal.bilingualSrt = savedSettings.bilingualSrt;
    if (typeof savedSettings.videoEnglishSubtitles === 'boolean') personal.videoEnglishSubtitles = savedSettings.videoEnglishSubtitles;
    if (typeof savedSettings.autoPauseOnEdit === 'boolean') personal.autoPauseOnEdit = savedSettings.autoPauseOnEdit;
    state.settings = { ...state.settings, ...personal };
  }
  document.querySelectorAll('#auth-form input').forEach((input) => {
    input.addEventListener('input', clearAuthError);
  });

  configureRuntimeUI();
  applyMediaModeUI();
  loadPublicConfig();
  buildHeroWaveform();
  initCtaWaveCanvas();
  initDropWaveCanvas();
  setupDropZone();
  renderScrubberBars();
  renderSegments();
  renderTrialUI();
  updateAuthUI();
  const resumedJob = await restoreAuthSession();
  if (!resumedJob && state.currentView === 'home' && viewFromHash() === savedView) {
    navigateTo(savedView, { fromHistory: true, preserveScroll: true });
  }
});
