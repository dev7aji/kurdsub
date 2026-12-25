import { api, setCsrfToken, setUnauthorizedHandler } from './api.js';
import { escapeHtml, confirmModal, setButtonBusy, closeActiveModal, errorState } from './ui.js';
import { render as renderDashboard } from './views/dashboard.js';
import { render as renderUsers } from './views/users.js';
import { render as renderJobs } from './views/jobs.js';
import { render as renderSettings } from './views/settings.js';
import { render as renderGlossary } from './views/glossary.js';
import { render as renderLogs } from './views/logs.js';

const ROUTES = {
  '/admin': { path: '/admin', key: 'dashboard', title: 'Dashboard', crumb: 'Dashboard', view: renderDashboard },
  '/admin/users': { path: '/admin/users', key: 'users', title: 'Users & Free Trials', crumb: 'Users & Trials', view: renderUsers },
  '/admin/jobs': { path: '/admin/jobs', key: 'jobs', title: 'Jobs & Worker Queue', crumb: 'Jobs & Queue', view: renderJobs },
  '/admin/settings': { path: '/admin/settings', key: 'settings', title: 'AI Models & System Settings', crumb: 'AI Models & Settings', view: renderSettings },
  '/admin/glossary': { path: '/admin/glossary', key: 'glossary', title: 'Kurdish Sorani Glossary & QC', crumb: 'Glossary & QC', view: renderGlossary },
  '/admin/logs': { path: '/admin/logs', key: 'logs', title: 'Security & Error Logs', crumb: 'Security & Logs', view: renderLogs },
};

const contentEl = document.getElementById('admin-content');
const sidebar = document.getElementById('admin-sidebar');
const overlay = document.getElementById('admin-sidebar-overlay');
const menuBtn = document.getElementById('admin-menu-btn');
const sidebarClose = document.getElementById('admin-sidebar-close');

let session = null;
let currentCleanup = null;
let navSeq = 0;
let lastActivity = Date.now();
let idleMs = 30 * 60 * 1000;
let idleTimer = null;
let leaving = false;

function normalizePath(pathname) {
  if (!pathname) return '/admin';
  if (pathname === '/admin/' || pathname === '/admin/index.html') return '/admin';
  if (pathname.startsWith('/admin/') && pathname.length > 7) {
    return pathname.startsWith('/admin/') && !pathname.match(/\.[a-z0-9]+$/i) ? pathname.replace(/\/+$/, '') : '/admin';
  }
  return pathname;
}

function routeFor(pathname) {
  const normalized = normalizePath(pathname);
  return ROUTES[normalized] || null;
}

function redirectToLogin(expired) {
  if (leaving) return;
  leaving = true;
  window.location.replace(`/admin/login${expired ? '?expired=1' : ''}`);
}

function openSidebar() {
  if (!sidebar) return;
  sidebar.classList.add('is-open');
  if (overlay) overlay.hidden = false;
  if (menuBtn) menuBtn.setAttribute('aria-expanded', 'true');
}

function closeSidebar() {
  if (!sidebar) return;
  sidebar.classList.remove('is-open');
  if (overlay) overlay.hidden = true;
  if (menuBtn) menuBtn.setAttribute('aria-expanded', 'false');
}

function navigate(path) {
  if (leaving) return;
  closeSidebar();
  closeActiveModal();
  const target = normalizePath(path);
  if (location.pathname === target) {
    renderRoute(target);
    return;
  }
  history.pushState({}, '', target);
  renderRoute(target);
}

function setConnectionStatus(ok) {
  const pill = document.getElementById('admin-live-pill');
  const text = document.getElementById('admin-live-text');
  if (!pill || !text) return;
  pill.classList.toggle('is-offline', !ok);
  text.textContent = ok ? 'API connected' : 'API offline';
}

function updateSessionPill() {
  const pill = document.getElementById('admin-session-pill');
  if (!pill) return;
  const remaining = Math.max(0, idleMs - (Date.now() - lastActivity));
  const mins = Math.max(0, Math.ceil(remaining / 60000));
  pill.textContent = `Auto-lock ${mins}m`;
}

function markActivity() {
  lastActivity = Date.now();
  updateSessionPill();
}

function startIdleWatch() {
  lastActivity = Date.now();
  updateSessionPill();
  const activityEvents = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
  activityEvents.forEach((evt) => {
    document.addEventListener(evt, markActivity, { passive: true });
  });

  if (idleTimer) clearInterval(idleTimer);
  idleTimer = setInterval(() => {
    if (leaving) return;
    updateSessionPill();
    const remaining = idleMs - (Date.now() - lastActivity);
    if (remaining <= 0) {
      redirectToLogin(true);
    }
  }, 5000);
}

function renderNotFoundView() {
  if (contentEl) {
    contentEl.innerHTML = errorState('This admin section does not exist.', 'Back to dashboard');
    contentEl.querySelector('[data-retry]')?.addEventListener('click', () => navigate('/admin'));
  }
}

async function renderRoute(pathname) {
  const route = routeFor(pathname);
  if (!route) {
    history.replaceState({}, '', '/admin');
    renderRoute('/admin');
    return;
  }

  if (typeof currentCleanup === 'function') {
    try { currentCleanup(); } catch (e) { /* noop */ }
    currentCleanup = null;
  }
  closeSidebar();
  closeActiveModal();

  document.title = `${route.title} — KurdSub Admin`;
  const pageTitle = document.getElementById('admin-page-title');
  const crumb = document.getElementById('admin-breadcrumb');
  if (pageTitle) pageTitle.textContent = route.title;
  if (crumb) crumb.innerHTML = `Admin <span>/</span> ${escapeHtml(route.crumb)}`;

  document.querySelectorAll('.admin-nav-link').forEach((link) => {
    const isActive = link.getAttribute('href') === route.path;
    link.classList.toggle('is-active', isActive);
    if (isActive) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });

  if (contentEl) {
    contentEl.scrollTop = 0;
  }

  const navId = ++navSeq;
  const ctx = {
    user: session.user,
    session,
    navigate,
    refresh: () => renderRoute(route.path),
    isActive: () => navId === navSeq && !leaving,
  };

  try {
    const result = route.view(contentEl, ctx);
    Promise.resolve(result)
      .then((cleanup) => {
        if (navId === navSeq && typeof cleanup === 'function') currentCleanup = cleanup;
        else if (typeof cleanup === 'function') cleanup();
      })
      .catch((err) => {
        if (navId !== navSeq) return;
        if (err && err.status === 401) return;
        contentEl.innerHTML = errorState((err && err.message) || 'Failed to render this section.');
        contentEl.querySelector('[data-retry]')?.addEventListener('click', () => renderRoute(route.path));
      });
  } catch (err) {
    contentEl.innerHTML = errorState((err && err.message) || 'Failed to render this section.');
    contentEl.querySelector('[data-retry]')?.addEventListener('click', () => renderRoute(route.path));
  }
}

function populateSessionUI() {
  if (!session || !session.user) return;
  const user = session.user;
  const isSuper = user.role === 'super_admin';

  const roleBadge = document.getElementById('admin-role-badge');
  if (roleBadge) {
    roleBadge.textContent = isSuper ? 'SUPER ADMIN' : 'ADMIN';
    roleBadge.classList.toggle('is-super', isSuper);
  }
  const sessionNote = document.getElementById('admin-session-note');
  if (sessionNote) sessionNote.textContent = `Idle auto-lock after ${session.idleTimeoutMinutes} minutes`;

  const avatar = document.getElementById('admin-avatar');
  if (avatar) {
    const parts = String(user.name || '').trim().split(/\s+/);
    avatar.textContent = ((parts[0]?.[0] || 'A') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  }
  const nameEl = document.getElementById('admin-profile-name');
  if (nameEl) nameEl.textContent = user.name;
  const emailEl = document.getElementById('admin-profile-email');
  if (emailEl) emailEl.textContent = user.email;
}

function bindShellEvents() {
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[data-link], a[data-route]');
    if (link) {
      const href = link.getAttribute('href');
      if (href && href.startsWith('/admin')) {
        event.preventDefault();
        navigate(href);
        return;
      }
    }
    if (event.target.closest('#admin-menu-btn')) openSidebar();
    if (event.target.closest('#admin-sidebar-close')) closeSidebar();
    if (event.target === overlay) closeSidebar();
  });

  if (menuBtn) menuBtn.addEventListener('click', openSidebar);
  if (sidebarClose) sidebarClose.addEventListener('click', closeSidebar);

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeSidebar();
  });

  window.addEventListener('popstate', () => {
    renderRoute(location.pathname);
  });

  const refreshBtn = document.getElementById('admin-refresh-btn');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', () => {
      refreshBtn.classList.add('is-spinning');
      renderRoute(location.pathname);
      setTimeout(() => refreshBtn.classList.remove('is-spinning'), 650);
    });
  }

  const logoutBtn = document.getElementById('admin-logout-btn');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
      const ok = await confirmModal({
        title: 'Sign out of the admin console?',
        message: 'Your admin session will be ended on this device. Any unsaved form changes will be lost.',
        confirmText: 'Sign out',
        danger: true,
      });
      if (!ok) return;
      setButtonBusy(logoutBtn, true, 'Signing out…', 'spinner');
      try {
        await api.logout();
      } catch (err) {
        // Even if the session already expired, continue to the login screen.
      }
      leaving = true;
      window.location.replace('/admin/login');
    });
  }

  window.addEventListener('admin-api-status', (event) => {
    setConnectionStatus(Boolean(event.detail && event.detail.ok));
  });
}

async function boot() {
  setUnauthorizedHandler(({ code }) => {
    redirectToLogin(code === 'SESSION_EXPIRED');
  });

  try {
    session = await api.session();
  } catch (err) {
    if (err && err.status === 401) {
      redirectToLogin(err.code === 'SESSION_EXPIRED');
      return;
    }
    if (contentEl) {
      contentEl.innerHTML = errorState((err && err.message) || 'Could not connect to the admin API.', 'Reload console');
      contentEl.querySelector('[data-retry]')?.addEventListener('click', () => window.location.reload());
    }
    return;
  }

  if (!session || !session.user || (session.user.role !== 'admin' && session.user.role !== 'super_admin')) {
    redirectToLogin(false);
    return;
  }

  setCsrfToken(session.csrfToken);
  idleMs = Math.max(1, Number(session.idleTimeoutMinutes) || 30) * 60 * 1000;

  populateSessionUI();
  bindShellEvents();
  startIdleWatch();
  setConnectionStatus(true);

  const initialPath = normalizePath(location.pathname);
  if (!routeFor(initialPath)) {
    history.replaceState({}, '', '/admin');
    renderRoute('/admin');
  } else {
    renderRoute(initialPath);
  }
}

boot();
