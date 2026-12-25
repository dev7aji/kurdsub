import { api } from '../api.js';
import {
  icon,
  escapeHtml,
  formatNumber,
  formatDateTime,
  formatDurationSec,
  timeAgo,
  jobStatusBadge,
  modelLabel,
  toast,
  openModal,
  confirmModal,
  setButtonBusy,
  skeletonTableRows,
  emptyState,
  errorState,
} from '../ui.js';

const viewState = { q: '', status: '', page: 1, limit: 10 };
let currentJobs = new Map();
let pollTimer = null;

function progressBarClass(status) {
  return { completed: 'is-green', failed: 'is-red', running: '', queued: 'is-amber', cancelled: 'is-gray' }[status] || '';
}

function renderCounts(counts) {
  const el = document.getElementById('jobs-counts');
  if (!el || !counts) return;
  el.innerHTML = `
    <span class="admin-badge is-amber">Queued ${formatNumber(counts.queued)}</span>
    <span class="admin-badge is-blue">Running ${formatNumber(counts.running)}</span>
    <span class="admin-badge is-green">Completed ${formatNumber(counts.completed)}</span>
    <span class="admin-badge is-red">Failed ${formatNumber(counts.failed)}</span>
    <span class="admin-badge is-gray">Cancelled ${formatNumber(counts.cancelled)}</span>`;
}

function renderHealth(data) {
  const el = document.getElementById('jobs-health');
  if (!el) return;
  if (!data) {
    el.innerHTML = '';
    return;
  }
  const { workers = [], queue = {}, storage = {} } = data;
  const workerCards = workers.map((w) => {
    const online = w.status === 'online';
    const ramPct = w.ramTotalGb > 0 ? Math.min(100, Math.round((w.ramUsedGb / w.ramTotalGb) * 100)) : 0;
    const models = (w.modelsLoaded || []).length
      ? w.modelsLoaded.map((m) => `<span class="admin-mini-pill admin-mono">${escapeHtml(m)}</span>`).join('')
      : '<span class="admin-mini-pill">No models loaded</span>';
    return `
      <article class="admin-worker-card ${online ? '' : 'is-offline'}">
        <div class="admin-worker-head">
          <div>
            <p class="admin-worker-name">${escapeHtml(w.name)}</p>
            <p class="admin-worker-proc">${escapeHtml(w.processor || 'Unknown hardware')}</p>
          </div>
          <span class="admin-badge ${online ? 'is-green' : 'is-red'}"><span class="admin-dot"></span>${escapeHtml(online ? 'Online' : 'Offline')}</span>
        </div>
        <div class="admin-worker-tags">
          <span class="admin-badge is-blue">CPU</span>
          <span class="admin-badge is-gray">${formatNumber(w.activeJobs || 0)} active job${(w.activeJobs || 0) === 1 ? '' : 's'}</span>
        </div>
        <div class="admin-worker-meters">
          <div>
            <div class="admin-worker-meter-label"><span>CPU load</span><span>${escapeHtml(String(w.cpuUsagePct || 0))}%</span></div>
            <div class="admin-progress"><div class="admin-progress-bar ${online ? '' : 'is-gray'}" style="width:${Math.min(100, Number(w.cpuUsagePct) || 0)}%"></div></div>
          </div>
          <div>
            <div class="admin-worker-meter-label"><span>System RAM</span><span>${escapeHtml(String(w.ramUsedGb || 0))} / ${escapeHtml(String(w.ramTotalGb || 0))} GB</span></div>
            <div class="admin-progress"><div class="admin-progress-bar ${ramPct >= 80 ? 'is-red' : ramPct >= 60 ? 'is-amber' : 'is-green'}" style="width:${ramPct}%"></div></div>
          </div>
        </div>
        <div class="admin-worker-tags">${models}</div>
      </article>`;
  }).join('');

  const activeWorkers = workers.filter((w) => w.status === 'online').length;
  el.innerHTML = `
    <section class="admin-card admin-health-card" aria-labelledby="jobs-health-title">
      <div class="admin-card-head">
        <div>
          <h3 class="admin-card-title" id="jobs-health-title">Worker health &amp; local queue</h3>
          <p class="admin-card-sub">CPU and RAM usage, active queue count, and local storage.</p>
        </div>
        <div class="admin-view-actions">
          <span class="admin-badge is-green"><span class="admin-dot"></span>${activeWorkers}/${workers.length} workers online</span>
          <span class="admin-badge is-amber">Queue ${formatNumber(queue.queued || 0)} queued &bull; ${formatNumber(queue.running || 0)} running</span>
          <span class="admin-badge is-blue">Storage ${escapeHtml(String(storage.percent || 0))}%</span>
        </div>
      </div>
      <div class="admin-card-body">
        <div class="admin-worker-grid">${workerCards || '<p class="admin-muted">No workers registered.</p>'}</div>
        <div class="admin-meter-row" style="margin-top: 14px;">
          <span>Local storage — ${escapeHtml(String(storage.audioFiles || 0))} audio files</span>
          <span class="admin-mono">${escapeHtml(String(storage.usedGb || 0))} / ${escapeHtml(String(storage.totalGb || 0))} GB</span>
        </div>
        <div class="admin-progress" style="margin-top: 6px;"><div class="admin-progress-bar" style="width:${Math.min(100, Number(storage.percent) || 0)}%"></div></div>
      </div>
    </section>`;
}

function jobRowHtml(job) {
  const logsBtn = `<button type="button" class="admin-btn admin-btn-outline admin-btn-xs" data-job-action="logs" data-job-id="${escapeHtml(job.id)}">${icon('fileText', 13)} Logs</button>`;
  const retryBtn = (job.status === 'failed' || job.status === 'cancelled')
    ? `<button type="button" class="admin-btn admin-btn-soft admin-btn-xs" data-job-action="retry" data-job-id="${escapeHtml(job.id)}">${icon('retry', 13)} Retry</button>` : '';
  const cancelBtn = (job.status === 'queued' || job.status === 'running')
    ? `<button type="button" class="admin-btn admin-btn-outline admin-btn-xs" data-job-action="cancel" data-job-id="${escapeHtml(job.id)}">${icon('cancel', 13)} Cancel</button>` : '';
  const deleteBtn = `<button type="button" class="admin-btn admin-btn-danger admin-btn-xs" data-job-action="delete" data-job-id="${escapeHtml(job.id)}">${icon('trash', 13)} Delete</button>`;
  return `
    <tr>
      <td data-label="Audio file">
        <div class="admin-cell-main admin-cell-mono">${escapeHtml(job.filename)}</div>
        <span class="admin-cell-sub">${escapeHtml(job.id)} &bull; ${escapeHtml(String(job.fileSizeMb || 0))} MB</span>
      </td>
      <td data-label="User">
        <div class="admin-cell-main">${escapeHtml(job.userName || 'Unknown user')}</div>
        <span class="admin-cell-sub">${escapeHtml(job.userEmail || '')}</span>
      </td>
      <td data-label="Duration"><span class="admin-mono">${escapeHtml(formatDurationSec(job.durationSec))}</span></td>
      <td data-label="Models">
        <div class="admin-row-actions">
          <span class="admin-badge is-blue">whisper ${escapeHtml(job.whisperModel)}</span>
          <span class="admin-badge is-gray">${escapeHtml(modelLabel(job.translationModel))}</span>
        </div>
      </td>
      <td data-label="Status">
        ${jobStatusBadge(job.status)}
        <div class="admin-progress" style="margin-top: 6px; max-width: 150px;">
          <div class="admin-progress-bar ${progressBarClass(job.status)}" style="width:${Math.min(100, Number(job.progress) || 0)}%"></div>
        </div>
        <span class="admin-cell-sub admin-mono">${Number(job.progress || 0).toFixed(0)}%</span>
      </td>
      <td data-label="Created">
        <span title="${escapeHtml(formatDateTime(job.createdAt))}">${escapeHtml(timeAgo(job.createdAt))}</span>
        <span class="admin-cell-sub">${escapeHtml(formatDateTime(job.createdAt))}</span>
      </td>
      <td data-label="Actions" class="admin-td-actions">
        <div class="admin-row-actions">${logsBtn}${retryBtn}${cancelBtn}${deleteBtn}</div>
      </td>
    </tr>`;
}

function renderJobsPagination(footer, data) {
  if (!footer) return;
  const { total, page, limit, pages } = data;
  const start = total === 0 ? 0 : (page - 1) * limit + 1;
  const end = Math.min(total, page * limit);
  const pageButtons = [];
  for (let p = Math.max(1, page - 2); p <= Math.min(pages, page + 2); p += 1) {
    pageButtons.push(`<button type="button" class="admin-page-btn ${p === page ? 'is-active' : ''}" data-page="${p}" ${p === page ? 'aria-current="page"' : ''}>${p}</button>`);
  }
  footer.innerHTML = `
    <span>Showing <strong class="admin-mono">${start}–${end}</strong> of <strong class="admin-mono">${formatNumber(total)}</strong> jobs</span>
    <div class="admin-pagination">
      <button type="button" class="admin-page-btn" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''} aria-label="Previous page">${icon('chevronLeft', 14)}</button>
      ${pageButtons.join('')}
      <button type="button" class="admin-page-btn" data-page="${page + 1}" ${page >= pages ? 'disabled' : ''} aria-label="Next page">${icon('chevronRight', 14)}</button>
    </div>`;
}

async function loadJobs(ctx, options = {}) {
  const { skeleton = true, background = false, silent = false } = options;
  const tbody = document.getElementById('jobs-tbody');
  const footer = document.getElementById('jobs-footer');
  if (!tbody) return;

  if (skeleton) {
    tbody.innerHTML = `<tr><td colspan="7" style="padding:0;">${skeletonTableRows(5, 6)}</td></tr>`;
    if (footer) footer.innerHTML = '<span>Loading jobs…</span>';
  }

  const params = new URLSearchParams();
  params.set('page', String(viewState.page));
  params.set('limit', String(viewState.limit));
  if (viewState.q) params.set('q', viewState.q);
  if (viewState.status) params.set('status', viewState.status);

  let data;
  try {
    data = await api.get(`/jobs?${params.toString()}`, { background });
  } catch (err) {
    if (err && err.status === 401) return;
    if (!ctx.isActive()) return;
    if (silent) return;
    tbody.innerHTML = `<tr><td colspan="7" style="padding:0;">${errorState((err && err.message) || 'Could not load jobs.')}</td></tr>`;
    tbody.querySelector('[data-retry]')?.addEventListener('click', () => loadJobs(ctx, { skeleton: true }));
    return;
  }
  if (!ctx.isActive()) return;

  if (data.page !== viewState.page) viewState.page = data.page;
  currentJobs = new Map(data.items.map((j) => [j.id, j]));

  renderCounts(data.counts);

  if (data.items.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="padding:0;">${emptyState({
      iconName: 'jobs',
      title: 'No translation jobs found',
      text: 'Try clearing filters or wait for new audio uploads to arrive.',
    })}</td></tr>`;
  } else {
    tbody.innerHTML = data.items.map(jobRowHtml).join('');
  }
  renderJobsPagination(footer, data);
  if (footer) {
    footer.querySelectorAll('[data-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const page = Number(btn.getAttribute('data-page'));
        if (!Number.isFinite(page) || page < 1) return;
        viewState.page = page;
        loadJobs(ctx, { skeleton: true });
      });
    });
  }
  const liveText = document.getElementById('jobs-live-text');
  if (liveText) liveText.textContent = `Live · updated ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
}

async function loadHealth(ctx, options = {}) {
  const { background = false } = options;
  try {
    const health = await api.get('/health', { background });
    if (!ctx.isActive()) return;
    renderHealth(health);
  } catch (err) {
    // silent on poll failure; topology errors handled by view-level load state
  }
}

function openLogsModal(job) {
  const modal = openModal({
    title: `Job logs — ${job.filename}`,
    subtitle: `${job.id} · ${modelLabel(job.whisperModel)} · ${modelLabel(job.translationModel)}`,
    size: 'xl',
    html: `<div class="admin-skeleton admin-skeleton-chart" style="height: 260px;" aria-hidden="true"></div>`,
  });
  if (!modal) return;

  api.get(`/jobs/${encodeURIComponent(job.id)}/logs`).then((data) => {
    const logs = (data && data.logs) || {};
    const sections = [
      { key: 'ffmpeg', title: 'FFmpeg normalization', iconName: 'wrench' },
      { key: 'whisper', title: 'faster-whisper English STT', iconName: 'jobs' },
      { key: 'nllb', title: 'NLLB-200 Sorani translation (ckb_Arab)', iconName: 'glossary' },
    ];
    const blocks = sections.map((sec) => {
      const lines = Array.isArray(logs[sec.key]) ? logs[sec.key] : [];
      const body = lines.length ? lines.map((line) => escapeHtml(line)).join('\n') : '<span style="opacity:0.7">No log lines for this stage yet.</span>';
      return `
        <div class="admin-console-title">${icon(sec.iconName, 14)} ${escapeHtml(sec.title)}</div>
        <pre class="admin-console">${body}</pre>`;
    }).join('');

    modal.body.innerHTML = `
      <div class="admin-action-row" style="margin-bottom: 14px;">
        ${jobStatusBadge(data && data.job ? data.job.status : job.status)}
        <span class="admin-badge is-gray">${escapeHtml(formatDurationSec(job.durationSec))}</span>
        <span class="admin-badge is-gray">${escapeHtml(String(job.fileSizeMb || 0))} MB</span>
        <span class="admin-badge is-blue">${escapeHtml(job.userName || 'Unknown user')}</span>
      </div>
      ${blocks}
      <div class="admin-modal-actions">
        <button type="button" class="admin-btn admin-btn-outline admin-btn-sm" data-close-logs>${icon('close', 14)} Close logs</button>
      </div>`;
    modal.root.querySelector('[data-close-logs]')?.addEventListener('click', () => modal.close(false));
  }).catch((err) => {
    if (err && err.status === 401) return;
    modal.body.innerHTML = errorState((err && err.message) || 'Could not load job logs.');
    modal.body.querySelector('[data-retry]')?.addEventListener('click', () => modal.close(false));
  });
}

function bindActionHandlers(container, ctx) {
  const tbody = container.querySelector('#jobs-tbody');
  if (!tbody) return;

  tbody.addEventListener('click', async (event) => {
    const btn = event.target.closest('[data-job-action]');
    if (!btn) return;
    const action = btn.getAttribute('data-job-action');
    const job = currentJobs.get(btn.getAttribute('data-job-id'));
    if (!job) return;

    if (action === 'logs') {
      openLogsModal(job);
      return;
    }

    if (action === 'retry') {
      setButtonBusy(btn, true, 'Retrying…', 'spinner');
      try {
        await api.post(`/jobs/${encodeURIComponent(job.id)}/retry`, {});
        toast(`Job queued for retry: ${job.filename}`, 'success');
        await refreshJobsPanels(ctx);
      } catch (err) {
        if (err && err.status === 401) return;
        toast((err && err.message) || 'Could not retry this job.', 'error');
        setButtonBusy(btn, false);
      }
      return;
    }

    if (action === 'cancel') {
      const ok = await confirmModal({
        title: 'Cancel this translation job?',
        message: `Stop processing "${job.filename}" and mark the job as cancelled. Logs are preserved for review.`,
        confirmText: 'Cancel job',
        danger: true,
      });
      if (!ok) return;
      try {
        await api.post(`/jobs/${encodeURIComponent(job.id)}/cancel`, {});
        toast(`Job cancelled: ${job.filename}`, 'success');
        await refreshJobsPanels(ctx);
      } catch (err) {
        if (err && err.status === 401) return;
        toast((err && err.message) || 'Could not cancel this job.', 'error');
      }
      return;
    }

    if (action === 'delete') {
      const ok = await confirmModal({
        title: 'Delete job and associated files?',
        message: `Permanently remove "${job.filename}" (${job.id}) from the queue and delete the audio/subtitle files associated with it. This cannot be undone.`,
        confirmText: 'Delete job',
        danger: true,
      });
      if (!ok) return;
      try {
        await api.del(`/jobs/${encodeURIComponent(job.id)}`);
        toast(`Deleted job and files: ${job.filename}`, 'success');
        await refreshJobsPanels(ctx);
      } catch (err) {
        if (err && err.status === 401) return;
        toast((err && err.message) || 'Could not delete this job.', 'error');
      }
    }
  });
}

async function refreshJobsPanels(ctx) {
  await Promise.all([
    loadJobs(ctx, { skeleton: false, silent: false }),
    loadHealth(ctx, { background: false }),
  ]);
}

export async function render(container, ctx) {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }

  container.innerHTML = `
    <div class="admin-view-head">
      <div>
        <h2 class="admin-view-title">Jobs &amp; Worker Queue</h2>
        <p class="admin-view-sub">Monitor audio processing jobs in real time, inspect FFmpeg / Whisper / NLLB logs, retry failures, cancel stuck work, and check local worker health.</p>
      </div>
      <div class="admin-view-actions">
        <span class="admin-live-pill" id="jobs-live-pill" title="Jobs table auto-refreshes every 4 seconds"><span class="admin-live-dot"></span><span id="jobs-live-text">Live · waiting for first update</span></span>
        <div class="admin-view-actions" id="jobs-counts" aria-live="polite"></div>
      </div>
    </div>

    <div id="jobs-health">
      <div class="admin-skeleton admin-skeleton-card" style="height: 240px; margin-bottom: 18px;" aria-hidden="true"></div>
    </div>

    <div class="admin-toolbar">
      <div class="admin-search">
        ${icon('search', 16)}
        <input id="jobs-search-input" type="search" class="admin-input" placeholder="Search filename, user, or job ID…" aria-label="Search jobs" value="${escapeHtml(viewState.q)}" />
      </div>
      <select id="jobs-status-filter" class="admin-select admin-select-sm" aria-label="Filter by job status">
        <option value="">All statuses</option>
        <option value="queued" ${viewState.status === 'queued' ? 'selected' : ''}>Queued</option>
        <option value="running" ${viewState.status === 'running' ? 'selected' : ''}>Running</option>
        <option value="completed" ${viewState.status === 'completed' ? 'selected' : ''}>Completed</option>
        <option value="failed" ${viewState.status === 'failed' ? 'selected' : ''}>Failed</option>
        <option value="cancelled" ${viewState.status === 'cancelled' ? 'selected' : ''}>Cancelled</option>
      </select>
      <button type="button" class="admin-btn admin-btn-ghost admin-btn-sm" id="jobs-clear-filters">Clear filters</button>
    </div>

    <div class="admin-card admin-table-card">
      <div class="admin-table-wrap">
        <table class="admin-table" aria-label="Translation jobs">
          <thead>
            <tr>
              <th scope="col">Audio file</th>
              <th scope="col">User</th>
              <th scope="col">Duration</th>
              <th scope="col">Models</th>
              <th scope="col">Status &amp; progress</th>
              <th scope="col">Created</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody id="jobs-tbody"></tbody>
        </table>
      </div>
      <div class="admin-table-footer" id="jobs-footer"></div>
    </div>`;

  const searchInput = document.getElementById('jobs-search-input');
  const statusFilter = document.getElementById('jobs-status-filter');
  const clearBtn = document.getElementById('jobs-clear-filters');

  let debounceTimer = null;
  if (searchInput) {
    searchInput.addEventListener('input', () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        viewState.q = searchInput.value.trim();
        viewState.page = 1;
        loadJobs(ctx, { skeleton: true });
      }, 320);
    });
  }
  if (statusFilter) {
    statusFilter.addEventListener('change', () => {
      viewState.status = statusFilter.value;
      viewState.page = 1;
      loadJobs(ctx, { skeleton: true });
    });
  }
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      viewState.q = '';
      viewState.status = '';
      viewState.page = 1;
      if (searchInput) searchInput.value = '';
      if (statusFilter) statusFilter.value = '';
      loadJobs(ctx, { skeleton: true });
    });
  }

  bindActionHandlers(container, ctx);

  await Promise.all([
    loadJobs(ctx, { skeleton: true, background: false, silent: false }),
    loadHealth(ctx, { background: false }),
  ]);

  if (!ctx.isActive()) return;

  pollTimer = setInterval(() => {
    if (!ctx.isActive()) {
      clearInterval(pollTimer);
      pollTimer = null;
      return;
    }
    if (document.visibilityState !== 'visible') return;
    if (document.querySelector('.admin-modal-backdrop')) return;
    loadJobs(ctx, { skeleton: false, background: true, silent: true });
    loadHealth(ctx, { background: true });
  }, 4000);

  return () => {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };
}
