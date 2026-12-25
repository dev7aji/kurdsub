import { api } from '../api.js';
import {
  icon,
  escapeHtml,
  formatNumber,
  formatDateTime,
  timeAgo,
  levelBadge,
  categoryBadge,
  skeletonTableRows,
  emptyState,
  errorState,
} from '../ui.js';

const viewState = { level: '', category: '', q: '', page: 1, limit: 25 };

function logRowHtml(log) {
  const actor = log.actor && (log.actor.name || log.actor.email) ? log.actor : null;
  const actorLine = actor
    ? `<span class="admin-cell-main">${escapeHtml(actor.name || actor.email)}</span>${actor.email && actor.name ? `<span class="admin-cell-sub">${escapeHtml(actor.email)}</span>` : ''}`
    : '<span class="admin-cell-sub" style="margin:0;">System</span>';
  const metaBlock = log.meta
    ? `<details class="admin-log-details"><summary>View details</summary><pre class="admin-log-meta">${escapeHtml(JSON.stringify(log.meta, null, 2))}</pre></details>`
    : '<span class="admin-cell-sub" style="margin:0;">—</span>';
  return `
    <tr>
      <td data-label="Time">
        <span class="admin-mono" style="font-size: 12px; white-space: nowrap;">${escapeHtml(formatDateTime(log.createdAt))}</span>
        <span class="admin-cell-sub">${escapeHtml(timeAgo(log.createdAt))}</span>
      </td>
      <td data-label="Level">${levelBadge(log.level)}</td>
      <td data-label="Category">${categoryBadge(log.category)}</td>
      <td data-label="Message">
        <span style="font-size: 13px; font-weight: 500; color: var(--adm-text); word-break: break-word;">${escapeHtml(log.message)}</span>
      </td>
      <td data-label="Actor / IP">
        ${actorLine}
        ${log.ip ? `<span class="admin-cell-sub admin-mono">${escapeHtml(log.ip)}</span>` : ''}
      </td>
      <td data-label="Details">${metaBlock}</td>
    </tr>`;
}

function renderPagination(footer, data) {
  if (!footer) return;
  const { total, page, limit, pages } = data;
  const start = total === 0 ? 0 : (page - 1) * limit + 1;
  const end = Math.min(total, page * limit);
  const pageButtons = [];
  for (let p = Math.max(1, page - 2); p <= Math.min(pages, page + 2); p += 1) {
    pageButtons.push(`<button type="button" class="admin-page-btn ${p === page ? 'is-active' : ''}" data-page="${p}" ${p === page ? 'aria-current="page"' : ''}>${p}</button>`);
  }
  footer.innerHTML = `
    <span>Showing <strong class="admin-mono">${start}–${end}</strong> of <strong class="admin-mono">${formatNumber(total)}</strong> events</span>
    <div class="admin-pagination">
      <button type="button" class="admin-page-btn" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''} aria-label="Previous page">${icon('chevronLeft', 14)}</button>
      ${pageButtons.join('')}
      <button type="button" class="admin-page-btn" data-page="${page + 1}" ${page >= pages ? 'disabled' : ''} aria-label="Next page">${icon('chevronRight', 14)}</button>
    </div>`;
}

async function loadLogs(ctx) {
  const tbody = document.getElementById('logs-tbody');
  const footer = document.getElementById('logs-footer');
  if (!tbody) return;
  tbody.innerHTML = `<tr><td colspan="6" style="padding:0;">${skeletonTableRows(8, 5)}</td></tr>`;
  if (footer) footer.innerHTML = '<span>Loading logs…</span>';

  const params = new URLSearchParams();
  params.set('page', String(viewState.page));
  params.set('limit', String(viewState.limit));
  if (viewState.level) params.set('level', viewState.level);
  if (viewState.category) params.set('category', viewState.category);
  if (viewState.q) params.set('q', viewState.q);

  let data;
  try {
    data = await api.get(`/logs?${params.toString()}`);
  } catch (err) {
    if (err && err.status === 401) return;
    if (!ctx.isActive()) return;
    tbody.innerHTML = `<tr><td colspan="6" style="padding:0;">${errorState((err && err.message) || 'Could not load security logs.')}</td></tr>`;
    tbody.querySelector('[data-retry]')?.addEventListener('click', () => loadLogs(ctx));
    if (footer) footer.innerHTML = '<span>Failed to load logs.</span>';
    return;
  }
  if (!ctx.isActive()) return;

  if (data.page !== viewState.page) viewState.page = data.page;

  if (data.items.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="padding:0;">${emptyState({
      iconName: 'logs',
      title: 'No log events match these filters',
      text: 'Try clearing the level/category filters or broadening your search query.',
    })}</td></tr>`;
  } else {
    tbody.innerHTML = data.items.map(logRowHtml).join('');
  }
  renderPagination(footer, data);
  if (footer) {
    footer.querySelectorAll('[data-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const page = Number(btn.getAttribute('data-page'));
        if (!Number.isFinite(page) || page < 1) return;
        viewState.page = page;
        loadLogs(ctx);
      });
    });
  }
}

export async function render(container, ctx) {
  container.innerHTML = `
    <div class="admin-view-head">
      <div>
        <h2 class="admin-view-title">Security &amp; Error Logs</h2>
        <p class="admin-view-sub">Filter API errors, failed uploads, rate-limit hits, authentication events, and admin audit activity. Every admin mutation is recorded with actor and IP.</p>
      </div>
      <div class="admin-view-actions">
        <button type="button" class="admin-btn admin-btn-outline admin-btn-sm" id="logs-refresh-btn">${icon('retry', 14)} Refresh logs</button>
      </div>
    </div>

    <div class="admin-toolbar">
      <div class="admin-search">
        ${icon('search', 16)}
        <input id="logs-search-input" type="search" class="admin-input" placeholder="Search message, actor, IP, or metadata…" aria-label="Search logs" value="${escapeHtml(viewState.q)}" />
      </div>
      <select id="logs-level-filter" class="admin-select admin-select-sm" aria-label="Filter by log level">
        <option value="">All levels</option>
        <option value="error" ${viewState.level === 'error' ? 'selected' : ''}>Error</option>
        <option value="warn" ${viewState.level === 'warn' ? 'selected' : ''}>Warn</option>
        <option value="info" ${viewState.level === 'info' ? 'selected' : ''}>Info</option>
      </select>
      <select id="logs-category-filter" class="admin-select admin-select-sm" aria-label="Filter by category">
        <option value="">All categories</option>
        <option value="api_error" ${viewState.category === 'api_error' ? 'selected' : ''}>API Error</option>
        <option value="upload_error" ${viewState.category === 'upload_error' ? 'selected' : ''}>Failed Upload</option>
        <option value="rate_limit" ${viewState.category === 'rate_limit' ? 'selected' : ''}>Rate Limit</option>
        <option value="admin_audit" ${viewState.category === 'admin_audit' ? 'selected' : ''}>Admin Audit</option>
        <option value="auth" ${viewState.category === 'auth' ? 'selected' : ''}>Auth</option>
        <option value="system" ${viewState.category === 'system' ? 'selected' : ''}>System</option>
      </select>
      <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" id="logs-clear-filters">Clear filters</button>
    </div>

    <div class="admin-card admin-table-card">
      <div class="admin-table-wrap">
        <table class="admin-table" aria-label="Security and error logs">
          <thead>
            <tr>
              <th scope="col">Time</th>
              <th scope="col">Level</th>
              <th scope="col">Category</th>
              <th scope="col">Message</th>
              <th scope="col">Actor / IP</th>
              <th scope="col">Details</th>
            </tr>
          </thead>
          <tbody id="logs-tbody"></tbody>
        </table>
      </div>
      <div class="admin-table-footer" id="logs-footer"></div>
    </div>`;

  const searchInput = document.getElementById('logs-search-input');
  const levelFilter = document.getElementById('logs-level-filter');
  const categoryFilter = document.getElementById('logs-category-filter');
  const clearBtn = document.getElementById('logs-clear-filters');
  const refreshBtn = document.getElementById('logs-refresh-btn');

  let debounceTimer = null;
  searchInput?.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      viewState.q = searchInput.value.trim();
      viewState.page = 1;
      loadLogs(ctx);
    }, 320);
  });
  levelFilter?.addEventListener('change', () => {
    viewState.level = levelFilter.value;
    viewState.page = 1;
    loadLogs(ctx);
  });
  categoryFilter?.addEventListener('change', () => {
    viewState.category = categoryFilter.value;
    viewState.page = 1;
    loadLogs(ctx);
  });
  clearBtn?.addEventListener('click', () => {
    viewState.level = '';
    viewState.category = '';
    viewState.q = '';
    viewState.page = 1;
    if (searchInput) searchInput.value = '';
    if (levelFilter) levelFilter.value = '';
    if (categoryFilter) categoryFilter.value = '';
    loadLogs(ctx);
  });
  refreshBtn?.addEventListener('click', () => loadLogs(ctx));

  await loadLogs(ctx);
}
