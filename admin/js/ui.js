/* KurdSub Admin — UI primitives: icons, formatters, toasts, custom modals */

const ICONS = {
  dashboard: '<rect x="3" y="3" width="7" height="7" rx="1.5"></rect><rect x="14" y="3" width="7" height="7" rx="1.5"></rect><rect x="14" y="14" width="7" height="7" rx="1.5"></rect><rect x="3" y="14" width="7" height="7" rx="1.5"></rect>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path>',
  jobs: '<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path><path d="M19 10v2a7 7 0 0 1-14 0v-2"></path><line x1="12" y1="19" x2="12" y2="23"></line>',
  settings: '<circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>',
  glossary: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path>',
  logs: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line>',
  close: '<line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line>',
  check: '<polyline points="20 6 9 17 4 12"></polyline>',
  alert: '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line>',
  info: '<circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line>',
  search: '<circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line>',
  edit: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>',
  trash: '<polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line>',
  play: '<polygon points="6 4 20 12 6 20 6 4"></polygon>',
  retry: '<polyline points="1 4 1 10 7 10"></polyline><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path>',
  cancel: '<circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line>',
  clock: '<circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline>',
  chevronLeft: '<polyline points="15 18 9 12 15 6"></polyline>',
  chevronRight: '<polyline points="9 18 15 12 9 6"></polyline>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path>',
  unlock: '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 9.9-1"></path>',
  cpu: '<rect x="4" y="4" width="16" height="16" rx="2" ry="2"></rect><rect x="9" y="9" width="6" height="6"></rect><line x1="9" y1="1" x2="9" y2="4"></line><line x1="15" y1="1" x2="15" y2="4"></line><line x1="9" y1="20" x2="9" y2="23"></line><line x1="15" y1="20" x2="15" y2="23"></line><line x1="20" y1="9" x2="23" y2="9"></line><line x1="20" y1="14" x2="23" y2="14"></line><line x1="1" y1="9" x2="4" y2="9"></line><line x1="1" y1="14" x2="4" y2="14"></line>',
  harddrive: '<line x1="22" y1="12" x2="2" y2="12"></line><path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"></path><line x1="6" y1="16" x2="6.01" y2="16"></line><line x1="10" y1="16" x2="10.01" y2="16"></line>',
  activity: '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>',
  server: '<rect x="2" y="2" width="20" height="8" rx="2" ry="2"></rect><rect x="2" y="14" width="20" height="8" rx="2" ry="2"></rect><line x1="6" y1="6" x2="6.01" y2="6"></line><line x1="6" y1="18" x2="6.01" y2="18"></line>',
  fileText: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line>',
  userCheck: '<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="8.5" cy="7" r="4"></circle><polyline points="17 11 19 13 23 9"></polyline>',
  external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line>',
  megaphone: '<path d="M3 11l18-5v12L3 14v-3z"></path><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"></path>',
  wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"></path>',
  power: '<path d="M18.36 6.64a9 9 0 1 1-12.73 0"></path><line x1="12" y1="2" x2="12" y2="12"></line>',
};

export function icon(name, size = 16) {
  const body = ICONS[name] || ICONS.info;
  return `<svg width="${Number(size) || 16}" height="${Number(size) || 16}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export function escapeHtml(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const numberFormatter = new Intl.NumberFormat('en-US');

export function formatNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? numberFormatter.format(n) : '0';
}

const dateTimeFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return dateTimeFormatter.format(d);
}

export function formatDateShort(isoDate) {
  const d = new Date(`${String(isoDate).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return String(isoDate || '');
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(d);
}

export function timeAgo(iso) {
  if (!iso) return '—';
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '—';
  const diff = Math.max(0, Date.now() - then);
  const sec = Math.floor(diff / 1000);
  if (sec < 45) return 'just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 14) return `${day}d ago`;
  return formatDateShort(new Date(iso).toISOString());
}

export function formatDurationSec(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

export function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function planLabel(plan) {
  return { local: 'Local Open', trial: 'Free Trial', pro: 'Pro Studio', team: 'Team' }[plan] || plan || '—';
}

export function planBadge(plan) {
  const cls = { local: 'is-gray', trial: 'is-green', pro: 'is-blue', team: 'is-amber' }[plan] || 'is-gray';
  return `<span class="admin-badge ${cls}">${escapeHtml(planLabel(plan))}</span>`;
}

export function userStatusBadge(status) {
  if (status === 'suspended') return '<span class="admin-badge is-red"><span class="admin-dot"></span>Suspended</span>';
  return '<span class="admin-badge is-green"><span class="admin-dot"></span>Active</span>';
}

export function jobStatusBadge(status) {
  const map = {
    queued: ['is-amber', 'Queued'],
    running: ['is-blue', 'Running'],
    completed: ['is-green', 'Completed'],
    failed: ['is-red', 'Failed'],
    cancelled: ['is-gray', 'Cancelled'],
  };
  const [cls, label] = map[status] || ['is-gray', status || 'Unknown'];
  return `<span class="admin-badge ${cls}">${escapeHtml(label)}</span>`;
}

export function levelBadge(level) {
  const map = { error: ['is-red', 'Error'], warn: ['is-amber', 'Warn'], info: ['is-blue', 'Info'] };
  const [cls, label] = map[level] || ['is-gray', level || '—'];
  return `<span class="admin-badge ${cls}">${escapeHtml(label)}</span>`;
}

export function categoryBadge(category) {
  const map = {
    api_error: ['is-red', 'API Error'],
    upload_error: ['is-amber', 'Failed Upload'],
    rate_limit: ['is-purple', 'Rate Limit'],
    admin_audit: ['is-blue', 'Admin Audit'],
    auth: ['is-cyan', 'Auth'],
    system: ['is-gray', 'System'],
  };
  const [cls, label] = map[category] || ['is-gray', category || 'System'];
  return `<span class="admin-badge ${cls}">${escapeHtml(label)}</span>`;
}

export function modelLabel(model) {
  return {
    tiny: 'faster-whisper tiny',
    base: 'faster-whisper base',
    small: 'faster-whisper small',
    'nllb-200-distilled-600m-int8': 'NLLB-200 600M INT8',
    'nllb-200-distilled-1.3b-int8': 'NLLB-200 1.3B INT8',
    'custom-modular': 'Custom modular engine',
  }[model] || model || '—';
}

/* ================= TOASTS ================= */
export function toast(message, type = 'info', duration = 3600) {
  const root = document.getElementById('admin-toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `admin-toast is-${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const iconName = type === 'success' ? 'check' : type === 'error' ? 'alert' : 'info';
  el.innerHTML = `<span class="admin-toast-icon">${icon(iconName, 16)}</span><span></span>`;
  el.lastElementChild.textContent = String(message || '');
  root.appendChild(el);
  setTimeout(() => {
    el.classList.add('is-leaving');
    setTimeout(() => el.remove(), 280);
  }, duration);
}

/* ================= MODALS ================= */
let activeModal = null;

export function openModal({ title, subtitle = '', html = '', size = 'md', onClose = null, closeOnBackdrop = true }) {
  const root = document.getElementById('admin-modal-root');
  if (!root) return null;
  if (activeModal) activeModal.close(false);

  const prevFocus = document.activeElement;
  const backdrop = document.createElement('div');
  backdrop.className = 'admin-modal-backdrop';
  backdrop.innerHTML = `
    <div class="admin-modal admin-modal-${size}" role="dialog" aria-modal="true" aria-labelledby="admin-modal-title" tabindex="-1">
      <div class="admin-modal-head">
        <div>
          <h2 class="admin-modal-title" id="admin-modal-title">${escapeHtml(title)}</h2>
          ${subtitle ? `<p class="admin-modal-sub">${escapeHtml(subtitle)}</p>` : ''}
        </div>
        <button type="button" class="admin-modal-close" aria-label="Close dialog">${icon('close', 16)}</button>
      </div>
      <div class="admin-modal-body">${html}</div>
    </div>`;
  root.appendChild(backdrop);
  document.body.style.overflow = 'hidden';

  const modalEl = backdrop.querySelector('.admin-modal');
  const bodyEl = backdrop.querySelector('.admin-modal-body');
  const closeBtn = backdrop.querySelector('.admin-modal-close');

  const instance = {
    root: backdrop,
    modal: modalEl,
    body: bodyEl,
    setBusy(busy) {
      backdrop.dataset.busy = busy ? 'true' : 'false';
    },
    close(result) {
      if (!activeModal || activeModal.root !== backdrop) return;
      activeModal = null;
      document.removeEventListener('keydown', keyHandler);
      backdrop.remove();
      document.body.style.overflow = '';
      if (prevFocus && typeof prevFocus.focus === 'function') {
        try { prevFocus.focus(); } catch (e) { /* noop */ }
      }
      if (typeof onClose === 'function') onClose(result === true);
    },
  };

  const keyHandler = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      instance.close(false);
    }
  };
  document.addEventListener('keydown', keyHandler);
  closeBtn.addEventListener('click', () => instance.close(false));
  if (closeOnBackdrop) {
    backdrop.addEventListener('mousedown', (event) => {
      if (event.target === backdrop && backdrop.dataset.busy !== 'true') instance.close(false);
    });
  }

  activeModal = instance;
  requestAnimationFrame(() => {
    const target = bodyEl.querySelector('input:not([type="hidden"]), select, textarea, [autofocus]') || closeBtn;
    if (target) target.focus();
  });
  return instance;
}

export function closeActiveModal() {
  if (activeModal) activeModal.close(false);
}

export function confirmModal({ title = 'Confirm action', message = '', confirmText = 'Confirm', cancelText = 'Cancel', danger = true, closeOnBackdrop = true }) {
  return new Promise((resolve) => {
    const modal = openModal({
      title,
      size: 'sm',
      closeOnBackdrop,
      html: `
        <p class="admin-confirm-text">${escapeHtml(message)}</p>
        <div class="admin-modal-actions">
          <button type="button" class="admin-btn admin-btn-outline" data-confirm-cancel>${escapeHtml(cancelText)}</button>
          <button type="button" class="admin-btn ${danger ? 'admin-btn-danger-solid' : 'admin-btn-primary'}" data-confirm-ok>${escapeHtml(confirmText)}</button>
        </div>`,
      onClose: (ok) => resolve(Boolean(ok)),
    });
    if (!modal) {
      resolve(false);
      return;
    }
    modal.root.querySelector('[data-confirm-cancel]').addEventListener('click', () => modal.close(false));
    modal.root.querySelector('[data-confirm-ok]').addEventListener('click', () => modal.close(true));
  });
}

export function setButtonBusy(btn, busy, busyLabel, busyIconName = 'refresh') {
  if (!btn) return;
  if (busy) {
    if (!btn.dataset.originalHtml) btn.dataset.originalHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = busyIconName === 'spinner'
      ? `<span class="admin-spinner" aria-hidden="true"></span><span>${escapeHtml(busyLabel || 'Working…')}</span>`
      : `${icon('retry', 14)}<span>${escapeHtml(busyLabel || 'Working…')}</span>`;
  } else {
    btn.disabled = false;
    if (btn.dataset.originalHtml) {
      btn.innerHTML = btn.dataset.originalHtml;
      delete btn.dataset.originalHtml;
    }
  }
}

/* ================= SKELETON / STATE HELPERS ================= */
export function skeletonKpis(count = 4) {
  return `<div class="admin-skeleton-kpis" aria-hidden="true">${Array.from({ length: count }, () => '<div class="admin-skeleton admin-skeleton-card"></div>').join('')}</div>`;
}

export function skeletonChart() {
  return '<div class="admin-skeleton admin-skeleton-chart" aria-hidden="true"></div>';
}

export function skeletonTableRows(rows = 6, cols = 5) {
  return `<div aria-hidden="true">${Array.from({ length: rows }, (_, i) => `
    <div class="admin-skeleton-table-row">
      <div class="admin-skeleton admin-skeleton-line is-avatar"></div>
      ${Array.from({ length: Math.max(1, cols - 1) }, () => '<div class="admin-skeleton admin-skeleton-line"></div>').join('')}
    </div>`).join('')}</div>`;
}

export function emptyState({ iconName = 'info', title, text = '', actionHtml = '' }) {
  return `
    <div class="admin-empty">
      <span class="admin-empty-icon">${icon(iconName, 24)}</span>
      <p class="admin-empty-title">${escapeHtml(title)}</p>
      ${text ? `<p class="admin-empty-text">${escapeHtml(text)}</p>` : ''}
      ${actionHtml}
    </div>`;
}

export function errorState(message = 'Something went wrong.', retryLabel = 'Try again') {
  return `
    <div class="admin-error-state" role="alert">
      <span class="admin-empty-icon">${icon('alert', 24)}</span>
      <p class="admin-empty-title">Could not load this section</p>
      <p class="admin-empty-text">${escapeHtml(message)}</p>
      <button type="button" class="admin-btn admin-btn-outline admin-btn-sm" data-retry>${icon('retry', 14)} ${escapeHtml(retryLabel)}</button>
    </div>`;
}
