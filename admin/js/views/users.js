import { api } from '../api.js';
import {
  icon,
  escapeHtml,
  formatNumber,
  formatDateTime,
  timeAgo,
  initials,
  planLabel,
  planBadge,
  userStatusBadge,
  toast,
  openModal,
  confirmModal,
  setButtonBusy,
  skeletonTableRows,
  emptyState,
  errorState,
} from '../ui.js';

const viewState = { q: '', plan: '', status: '', page: 1, limit: 10 };
let currentUsers = new Map();

function trialDaysCell(user) {
  if (user.plan !== 'trial') return '<span class="admin-cell-sub" style="margin:0;">—</span>';
  const days = Number(user.trialDaysLeft) || 0;
  const cls = days <= 3 ? 'admin-badge is-red' : days <= 7 ? 'admin-badge is-amber' : 'admin-badge is-green';
  return `<span class="${cls}">${days} day${days === 1 ? '' : 's'} left</span>`;
}

function filesCell(user) {
  const used = Number(user.filesUsed) || 0;
  const limit = Number(user.filesLimit) || 5;
  const pct = Math.min(100, Math.round((used / Math.max(1, limit)) * 100));
  const barClass = pct >= 100 ? 'is-red' : pct >= 60 ? 'is-amber' : '';
  return `
    <div class="admin-cell-files">
      <span class="admin-cell-files-label">${used} / ${limit} files</span>
      <div class="admin-progress"><div class="admin-progress-bar ${barClass}" style="width:${pct}%"></div></div>
    </div>`;
}

function userRow(user) {
  const planClass = `is-${user.plan || 'local'}`;
  const displayName = user.fullName || user.name || user.username || 'User';
  const username = user.username ? `@${user.username}` : '';
  const lastActive = user.lastActiveAt || user.lastActive || user.createdAt;
  const trialHint = user.plan === 'trial' && user.trialStartedAt
    ? `<span class="admin-cell-sub">Started ${escapeHtml(timeAgo(user.trialStartedAt))}</span>`
    : '';
  return `
    <tr>
      <td data-label="User">
        <div class="admin-user-cell">
          <span class="admin-user-avatar ${planClass}">${escapeHtml(initials(displayName))}</span>
          <div>
            <div class="admin-cell-main">${escapeHtml(displayName)}</div>
            <span class="admin-cell-sub">${username ? `${escapeHtml(username)} · ` : ''}${escapeHtml(user.email)}</span>
          </div>
        </div>
      </td>
      <td data-label="Plan">${planBadge(user.plan)}${trialHint}</td>
      <td data-label="Trial days left">${trialDaysCell(user)}</td>
      <td data-label="Files used">${filesCell(user)}</td>
      <td data-label="Status">${userStatusBadge(user.status)}</td>
      <td data-label="Last active">
        <span title="${escapeHtml(formatDateTime(lastActive))}">${escapeHtml(timeAgo(lastActive))}</span>
        <span class="admin-cell-sub">${escapeHtml(user.id)}</span>
      </td>
      <td data-label="Actions" class="admin-td-actions">
        <button type="button" class="admin-btn admin-btn-outline admin-btn-xs" data-manage-user="${escapeHtml(user.id)}">
          ${icon('settings', 13)} Manage
        </button>
      </td>
    </tr>`;
}

function renderPagination(footer, data) {
  if (!footer) return;
  const { total, page, limit, pages } = data;
  const start = total === 0 ? 0 : (page - 1) * limit + 1;
  const end = Math.min(total, page * limit);
  const pageButtons = [];
  const from = Math.max(1, page - 2);
  const to = Math.min(pages, page + 2);
  for (let p = from; p <= to; p += 1) {
    pageButtons.push(`<button type="button" class="admin-page-btn ${p === page ? 'is-active' : ''}" data-page="${p}" ${p === page ? 'aria-current="page"' : ''}>${p}</button>`);
  }
  footer.innerHTML = `
    <span>Showing <strong class="admin-mono">${start}–${end}</strong> of <strong class="admin-mono">${formatNumber(total)}</strong> users</span>
    <div class="admin-pagination">
      <button type="button" class="admin-page-btn" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''} aria-label="Previous page">${icon('chevronLeft', 14)}</button>
      ${pageButtons.join('')}
      <button type="button" class="admin-page-btn" data-page="${page + 1}" ${page >= pages ? 'disabled' : ''} aria-label="Next page">${icon('chevronRight', 14)}</button>
    </div>`;
}

function openManageModal(user, ctx) {
  const planOptions = ['local', 'trial', 'pro', 'team']
    .map((plan) => `<option value="${plan}" ${user.plan === plan ? 'selected' : ''}>${escapeHtml(planLabel(plan))}</option>`)
    .join('');
  const trialLeft = Number(user.trialDaysLeft) || 0;
  const isSuspended = user.status === 'suspended';
  const displayName = user.fullName || user.name || user.username || 'User';
  const username = user.username ? `@${user.username}` : '';

  const modal = openModal({
    title: `Manage ${displayName}`,
    subtitle: `${username ? `${username} · ` : ''}${user.email} · ${user.id}`,
    size: 'md',
    html: `
      <div class="admin-action-section">
        <h3 class="admin-action-title">Plan &amp; subscription</h3>
        <div class="admin-action-row">
          <select class="admin-select" id="manage-plan-select" aria-label="Select plan" style="flex: 1 1 200px; max-width: 240px;">${planOptions}</select>
          <button type="button" class="admin-btn admin-btn-primary admin-btn-sm" data-user-action="plan">${icon('userCheck', 14)} Update plan</button>
        </div>
        <p class="admin-action-note">Current plan: ${planBadge(user.plan)} — switching to Free Trial activates 14 days. Admin assignment overrides global plan locks.</p>
      </div>

      <div class="admin-action-section">
        <h3 class="admin-action-title">14-day Free Trial</h3>
        <div class="admin-action-row">
          <label class="admin-field-label" for="manage-extend-days" style="margin:0;">Days</label>
          <input id="manage-extend-days" type="number" class="admin-input" min="1" max="30" step="1" value="7" style="max-width: 96px;" aria-label="Days to extend trial" />
          <button type="button" class="admin-btn admin-btn-soft admin-btn-sm" data-user-action="extend-trial">${icon('clock', 14)} Extend trial</button>
          <button type="button" class="admin-btn admin-btn-outline admin-btn-sm" data-user-action="reset-trial">${icon('retry', 14)} Reset 14-day trial</button>
        </div>
        <p class="admin-action-note">
          Trial days left: <strong class="admin-mono">${trialLeft}</strong>
          ${user.trialStartedAt ? `· started ${escapeHtml(formatDateTime(user.trialStartedAt))}` : '· not started'}
        </p>
      </div>

      <div class="admin-action-section">
        <h3 class="admin-action-title">Trial usage counter</h3>
        <div class="admin-action-row">
          <span class="admin-mono" style="font-size: 12.5px;">${Number(user.filesUsed) || 0} / ${Number(user.filesLimit) || 5} recordings used</span>
          <button type="button" class="admin-btn admin-btn-outline admin-btn-sm" data-user-action="reset-counter">${icon('retry', 14)} Reset usage counter</button>
        </div>
      </div>

      <div class="admin-action-section">
        <h3 class="admin-action-title">Account status</h3>
        <div class="admin-action-row">
          ${userStatusBadge(user.status)}
          <button type="button" class="admin-btn ${isSuspended ? 'admin-btn-success' : 'admin-btn-danger'} admin-btn-sm" data-user-action="status">
            ${icon(isSuspended ? 'userCheck' : 'lock', 14)} ${isSuspended ? 'Reactivate account' : 'Suspend account'}
          </button>
        </div>
        <p class="admin-action-note">Suspended accounts cannot sign in or upload new recordings.</p>
      </div>`,
  });
  if (!modal) return;

  const runAction = async (btn, request, successMessage) => {
    setButtonBusy(btn, true, 'Saving…', 'spinner');
    try {
      await request();
      toast(successMessage, 'success');
      modal.close(false);
      await loadUsers(ctx, { skeleton: false });
    } catch (err) {
      if (err && err.status === 401) return;
      toast((err && err.message) || 'Action failed. Please try again.', 'error');
      setButtonBusy(btn, false);
    }
  };

  modal.root.querySelectorAll('[data-user-action]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const action = btn.getAttribute('data-user-action');

      if (action === 'plan') {
        const select = modal.root.querySelector('#manage-plan-select');
        const plan = select ? select.value : '';
        if (plan === user.plan) {
          toast('This user is already on that plan.', 'info');
          return;
        }
        await runAction(btn, () => api.post(`/users/${encodeURIComponent(user.id)}/plan`, { plan }), `${user.name} moved to ${planLabel(plan)}.`);
        return;
      }

      if (action === 'extend-trial') {
        const input = modal.root.querySelector('#manage-extend-days');
        const days = Number(input && input.value);
        if (!Number.isInteger(days) || days < 1 || days > 30) {
          toast('Enter a whole number of days between 1 and 30.', 'error');
          return;
        }
        await runAction(btn, () => api.post(`/users/${encodeURIComponent(user.id)}/extend-trial`, { days }), `Trial extended by ${days} day${days === 1 ? '' : 's'}.`);
        return;
      }

      if (action === 'reset-trial') {
        const ok = await confirmModal({
          title: 'Reset 14-day Free Trial?',
          message: `This resets ${user.name} to a fresh 14-day Free Trial and clears their upload counter.`,
          confirmText: 'Reset trial',
          danger: false,
        });
        if (!ok) return;
        await runAction(btn, () => api.post(`/users/${encodeURIComponent(user.id)}/reset-trial`, {}), `14-day trial reset for ${user.name}.`);
        return;
      }

      if (action === 'reset-counter') {
        await runAction(btn, () => api.post(`/users/${encodeURIComponent(user.id)}/reset-counter`, {}), 'Trial usage counter reset to 0 / 5.');
        return;
      }

      if (action === 'status') {
        const nextStatus = isSuspended ? 'active' : 'suspended';
        if (nextStatus === 'suspended') {
          const ok = await confirmModal({
            title: `Suspend ${user.name}?`,
            message: 'The account will be marked suspended and blocked from signing in or uploading new recordings until reactivated.',
            confirmText: 'Suspend account',
            danger: true,
          });
          if (!ok) return;
        }
        await runAction(btn, () => api.post(`/users/${encodeURIComponent(user.id)}/status`, { status: nextStatus }), `${user.name} is now ${nextStatus}.`);
      }
    });
  });
}

async function loadUsers(ctx, options = {}) {
  const { skeleton = true } = options;
  const tbody = document.getElementById('users-tbody');
  const footer = document.getElementById('users-footer');
  const summaryEl = document.getElementById('users-summary');
  if (!tbody) return;

  if (skeleton) {
    tbody.innerHTML = `<tr><td colspan="7" style="padding:0;">${skeletonTableRows(6, 5)}</td></tr>`;
  }
  if (footer) footer.innerHTML = '<span>Loading users…</span>';

  const params = new URLSearchParams();
  params.set('page', String(viewState.page));
  params.set('limit', String(viewState.limit));
  if (viewState.q) params.set('q', viewState.q);
  if (viewState.plan) params.set('plan', viewState.plan);
  if (viewState.status) params.set('status', viewState.status);

  let data;
  try {
    data = await api.get(`/users?${params.toString()}`);
  } catch (err) {
    if (err && err.status === 401) return;
    if (!ctx.isActive()) return;
    tbody.innerHTML = `<tr><td colspan="7" style="padding:0;">${errorState((err && err.message) || 'Could not load users.')}</td></tr>`;
    tbody.querySelector('[data-retry]')?.addEventListener('click', () => loadUsers(ctx, { skeleton: true }));
    if (footer) footer.innerHTML = '<span>Failed to load users.</span>';
    return;
  }
  if (!ctx.isActive()) return;

  if (data.page !== viewState.page) viewState.page = data.page;
  currentUsers = new Map(data.items.map((u) => [u.id, u]));

  if (summaryEl && data.summary) {
    const s = data.summary;
    summaryEl.innerHTML = `
      <span class="admin-badge is-blue">${formatNumber(s.total)} total</span>
      <span class="admin-badge is-green">${formatNumber(s.active)} active</span>
      <span class="admin-badge is-red">${formatNumber(s.suspended)} suspended</span>`;
  }

  if (data.items.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="padding:0;">${emptyState({
      iconName: 'users',
      title: 'No users match these filters',
      text: 'Try a different search term or clear the plan and status filters.',
    })}</td></tr>`;
  } else {
    tbody.innerHTML = data.items.map(userRow).join('');
  }
  renderPagination(footer, data);
  if (footer) {
    footer.querySelectorAll('[data-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const page = Number(btn.getAttribute('data-page'));
        if (!Number.isFinite(page) || page < 1) return;
        viewState.page = page;
        loadUsers(ctx, { skeleton: true });
      });
    });
  }
}

export async function render(container, ctx) {
  container.innerHTML = `
    <div class="admin-view-head">
      <div>
        <h2 class="admin-view-title">Users &amp; Free Trials</h2>
        <p class="admin-view-sub">Search and filter accounts, extend or reset 14-day Free Trials, change plans, reset trial usage counters, and suspend or reactivate access.</p>
      </div>
      <div class="admin-view-actions" id="users-summary" aria-live="polite"></div>
    </div>

    <div class="admin-toolbar">
      <div class="admin-search">
        ${icon('search', 16)}
        <input id="users-search-input" type="search" class="admin-input" placeholder="Search name, username, email, or user ID…" aria-label="Search users" value="${escapeHtml(viewState.q)}" />
      </div>
      <select id="users-plan-filter" class="admin-select admin-select-sm" aria-label="Filter by plan">
        <option value="">All plans</option>
        <option value="local" ${viewState.plan === 'local' ? 'selected' : ''}>Local Open</option>
        <option value="trial" ${viewState.plan === 'trial' ? 'selected' : ''}>Free Trial</option>
        <option value="pro" ${viewState.plan === 'pro' ? 'selected' : ''}>Pro Studio</option>
        <option value="team" ${viewState.plan === 'team' ? 'selected' : ''}>Team</option>
      </select>
      <select id="users-status-filter" class="admin-select admin-select-sm" aria-label="Filter by status">
        <option value="">All statuses</option>
        <option value="active" ${viewState.status === 'active' ? 'selected' : ''}>Active</option>
        <option value="suspended" ${viewState.status === 'suspended' ? 'selected' : ''}>Suspended</option>
      </select>
      <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" id="users-clear-filters">Clear filters</button>
    </div>

    <div class="admin-card admin-table-card">
      <div class="admin-table-wrap">
        <table class="admin-table" aria-label="KurdSub users">
          <thead>
            <tr>
              <th scope="col">User</th>
              <th scope="col">Plan</th>
              <th scope="col">Trial days left</th>
              <th scope="col">Files used</th>
              <th scope="col">Status</th>
              <th scope="col">Last active</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody id="users-tbody"></tbody>
        </table>
      </div>
      <div class="admin-table-footer" id="users-footer"></div>
    </div>`;

  const searchInput = document.getElementById('users-search-input');
  const planFilter = document.getElementById('users-plan-filter');
  const statusFilter = document.getElementById('users-status-filter');
  const clearBtn = document.getElementById('users-clear-filters');
  const tbody = document.getElementById('users-tbody');

  let debounceTimer = null;
  if (searchInput) {
    searchInput.addEventListener('input', () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        viewState.q = searchInput.value.trim();
        viewState.page = 1;
        loadUsers(ctx, { skeleton: true });
      }, 320);
    });
  }
  if (planFilter) {
    planFilter.addEventListener('change', () => {
      viewState.plan = planFilter.value;
      viewState.page = 1;
      loadUsers(ctx, { skeleton: true });
    });
  }
  if (statusFilter) {
    statusFilter.addEventListener('change', () => {
      viewState.status = statusFilter.value;
      viewState.page = 1;
      loadUsers(ctx, { skeleton: true });
    });
  }
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      viewState.q = '';
      viewState.plan = '';
      viewState.status = '';
      viewState.page = 1;
      if (searchInput) searchInput.value = '';
      if (planFilter) planFilter.value = '';
      if (statusFilter) statusFilter.value = '';
      loadUsers(ctx, { skeleton: true });
    });
  }
  if (tbody) {
    tbody.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-manage-user]');
      if (!btn) return;
      const user = currentUsers.get(btn.getAttribute('data-manage-user'));
      if (user) openManageModal(user, ctx);
    });
  }

  await loadUsers(ctx, { skeleton: true });
}
