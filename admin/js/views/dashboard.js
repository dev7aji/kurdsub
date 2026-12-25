import { api } from '../api.js';
import {
  icon,
  escapeHtml,
  formatNumber,
  timeAgo,
  formatDateTime,
  errorState,
  emptyState,
} from '../ui.js';
import { renderBarChart, renderLineChart, renderExportBreakdown } from '../charts.js';

const ACTIVITY_ICON = {
  signup: { icon: 'users', cls: '' },
  job: { icon: 'activity', cls: 'is-job' },
  alert: { icon: 'alert', cls: 'is-alert' },
  admin: { icon: 'shield', cls: 'is-admin' },
  system: { icon: 'settings', cls: 'is-system' },
};

function renderActivity(items) {
  if (!Array.isArray(items) || items.length === 0) {
    return emptyState({ iconName: 'activity', title: 'No recent activity', text: 'Signups, completed jobs, and system alerts will appear here.' });
  }
  return items.map((item) => {
    const meta = ACTIVITY_ICON[item.type] || ACTIVITY_ICON.system;
    return `
      <li class="admin-activity-item">
        <span class="admin-activity-icon ${meta.cls}">${icon(meta.icon, 15)}</span>
        <div class="admin-activity-content">
          <p class="admin-activity-msg">${escapeHtml(item.message)}</p>
          <p class="admin-activity-time" title="${escapeHtml(formatDateTime(item.createdAt))}">${escapeHtml(timeAgo(item.createdAt))}</p>
        </div>
      </li>`;
  }).join('');
}

function renderDashboardContent(container, data, ctx) {
  const { users, audio, jobs, storage, workers, charts, recentActivity } = data;
  const plans = users.plans || {};
  const onlineWorkers = (workers || []).filter((w) => w.status === 'online');
  const activeJobs = (jobs.queued || 0) + (jobs.running || 0);

  container.innerHTML = `
    <div class="admin-view-head">
      <div>
        <h2 class="admin-view-title">Operations overview</h2>
        <p class="admin-view-sub">Live snapshot of KurdSub users, 14-day Free Trials, translation jobs, local worker health, and recent activity.</p>
      </div>
      <div class="admin-view-actions">
        <a class="admin-btn admin-btn-primary admin-btn-sm" href="/admin/jobs" data-link>${icon('jobs', 15)} Open job queue</a>
        <a class="admin-btn admin-btn-outline admin-btn-sm" href="/admin/users" data-link>${icon('users', 15)} Manage users</a>
      </div>
    </div>

    <section class="admin-kpi-grid" aria-label="Key metrics">
      <article class="admin-kpi-card">
        <div class="admin-kpi-top">
          <span class="admin-kpi-label">Total users</span>
          <span class="admin-kpi-icon">${icon('users', 19)}</span>
        </div>
        <p class="admin-kpi-value">${formatNumber(users.total)}</p>
        <p class="admin-kpi-sub">${formatNumber(users.total - (users.suspended || 0))} active &bull; ${formatNumber(users.suspended || 0)} suspended</p>
        <div class="admin-kpi-pills">
          <span class="admin-mini-pill">Free <strong>${formatNumber(plans.local || 0)}</strong></span>
          <span class="admin-mini-pill">Trial <strong>${formatNumber(plans.trial || 0)}</strong></span>
          <span class="admin-mini-pill">Pro <strong>${formatNumber(plans.pro || 0)}</strong></span>
          <span class="admin-mini-pill">Team <strong>${formatNumber(plans.team || 0)}</strong></span>
        </div>
      </article>

      <article class="admin-kpi-card">
        <div class="admin-kpi-top">
          <span class="admin-kpi-label">Total audio minutes processed</span>
          <span class="admin-kpi-icon is-emerald">${icon('activity', 19)}</span>
        </div>
        <p class="admin-kpi-value is-blue">${formatNumber(audio.totalMinutes)}</p>
        <p class="admin-kpi-sub">Minutes processed across completed jobs</p>
        <div class="admin-kpi-pills">
          <span class="admin-mini-pill">Completed jobs <strong>${formatNumber(audio.completedJobs)}</strong></span>
        </div>
      </article>

      <article class="admin-kpi-card">
        <div class="admin-kpi-top">
          <span class="admin-kpi-label">Active translation jobs</span>
          <span class="admin-kpi-icon is-amber">${icon('jobs', 19)}</span>
        </div>
        <p class="admin-kpi-value">${formatNumber(activeJobs)}</p>
        <p class="admin-kpi-sub">${formatNumber(jobs.running || 0)} running &bull; ${formatNumber(jobs.queued || 0)} queued</p>
        <div class="admin-kpi-pills">
          <span class="admin-mini-pill">Queued <strong>${formatNumber(jobs.queued || 0)}</strong></span>
          <span class="admin-mini-pill">Running <strong>${formatNumber(jobs.running || 0)}</strong></span>
          <span class="admin-mini-pill">Completed <strong>${formatNumber(jobs.completed || 0)}</strong></span>
          <span class="admin-mini-pill">Failed <strong>${formatNumber(jobs.failed || 0)}</strong></span>
        </div>
      </article>

      <article class="admin-kpi-card">
        <div class="admin-kpi-top">
          <span class="admin-kpi-label">Storage &amp; worker health</span>
          <span class="admin-kpi-icon is-navy">${icon('harddrive', 19)}</span>
        </div>
        <p class="admin-kpi-value">${escapeHtml(String(storage.percent))}%</p>
        <div class="admin-field">
          <div class="admin-meter-row"><span>Storage used</span><span class="admin-mono">${escapeHtml(String(storage.usedGb))} / ${escapeHtml(String(storage.totalGb))} GB</span></div>
          <div class="admin-progress"><div class="admin-progress-bar" style="width:${Math.min(100, Number(storage.percent) || 0)}%"></div></div>
        </div>
        <div class="admin-kpi-pills">
          <span class="admin-mini-pill">Workers online <strong>${onlineWorkers.length}/${(workers || []).length}</strong></span>
          <span class="admin-mini-pill">CPU <strong>${onlineWorkers.length ? `${onlineWorkers[0].cpuUsagePct}%` : 'Offline'}</strong></span>
          <span class="admin-mini-pill">RAM <strong>${onlineWorkers.length ? `${onlineWorkers[0].ramUsedGb} / ${onlineWorkers[0].ramTotalGb} GB` : 'Unavailable'}</strong></span>
        </div>
      </article>
    </section>

    <div class="admin-dash-grid">
      <div class="admin-dash-col">
        <section class="admin-card" aria-labelledby="dash-uploads-title">
          <div class="admin-card-head">
            <div>
              <h3 class="admin-card-title" id="dash-uploads-title">Daily uploads</h3>
              <p class="admin-card-sub">Audio files uploaded for transcription over the last 14 days.</p>
            </div>
            <span class="admin-badge is-blue">${icon('upload', 13)} Last 14 days</span>
          </div>
          <div class="admin-card-body">
            <div class="admin-chart" id="dash-uploads-chart" role="img" aria-label="Daily uploads chart"></div>
          </div>
        </section>

        <section class="admin-card" aria-labelledby="dash-trials-title">
          <div class="admin-card-head">
            <div>
              <h3 class="admin-card-title" id="dash-trials-title">Active trials</h3>
              <p class="admin-card-sub">Users with an active 14-day Free Trial each day.</p>
            </div>
            <span class="admin-badge is-green">${icon('clock', 13)} 14-day trials</span>
          </div>
          <div class="admin-card-body">
            <div class="admin-chart" id="dash-trials-chart" role="img" aria-label="Active trials chart"></div>
          </div>
        </section>
      </div>

      <div class="admin-dash-col">
        <section class="admin-card" aria-labelledby="dash-exports-title">
          <div class="admin-card-head">
            <div>
              <h3 class="admin-card-title" id="dash-exports-title">Export format breakdown</h3>
              <p class="admin-card-sub">Subtitles downloaded as .SRT, .VTT, .TXT, and .JSON.</p>
            </div>
          </div>
          <div class="admin-card-body">
            <div id="dash-export-chart"></div>
          </div>
        </section>

        <section class="admin-card">
          <div class="admin-card-head"><h3 class="admin-card-title">Recent uploaded files</h3><a href="/admin/jobs" data-link>All jobs</a></div>
          <div class="admin-card-body">${data.recentFiles.length ? data.recentFiles.map(file =>
            `<p>${escapeHtml(file.filename)} · ${escapeHtml(file.userName)} · ${formatNumber(file.sizeBytes)} bytes</p>`
          ).join('') : 'No files uploaded yet.'}</div>
        </section>
        <section class="admin-card" aria-labelledby="dash-activity-title">
          <div class="admin-card-head">
            <div>
              <h3 class="admin-card-title" id="dash-activity-title">Recent activity</h3>
              <p class="admin-card-sub">New signups, completed jobs, and system alerts.</p>
            </div>
            <a class="admin-link-btn" href="/admin/logs" data-link>View logs</a>
          </div>
          <div class="admin-card-body">
            <ul class="admin-activity-list" id="dash-activity">${renderActivity(recentActivity)}</ul>
          </div>
        </section>
      </div>
    </div>`;

  renderBarChart(container.querySelector('#dash-uploads-chart'), charts.dailyUploads, {
    color: '#1D5EF2',
    unit: 'uploads',
  });
  renderLineChart(container.querySelector('#dash-trials-chart'), charts.activeTrials, {
    color: '#059669',
    unit: 'active trials',
  });
  renderExportBreakdown(container.querySelector('#dash-export-chart'), charts.exportFormats);
}

export async function render(container, ctx) {
  container.innerHTML = `
    <div class="admin-skeleton-kpis" aria-hidden="true">
      <div class="admin-skeleton admin-skeleton-card"></div>
      <div class="admin-skeleton admin-skeleton-card"></div>
      <div class="admin-skeleton admin-skeleton-card"></div>
      <div class="admin-skeleton admin-skeleton-card"></div>
    </div>
    <div class="admin-dash-grid" aria-hidden="true">
      <div class="admin-dash-col">
        <div class="admin-skeleton admin-skeleton-chart"></div>
        <div class="admin-skeleton admin-skeleton-chart"></div>
      </div>
      <div class="admin-dash-col">
        <div class="admin-skeleton admin-skeleton-card" style="height: 300px;"></div>
        <div class="admin-skeleton admin-skeleton-card" style="height: 320px;"></div>
      </div>
    </div>`;

  let data;
  try {
    data = await api.get('/dashboard');
  } catch (err) {
    if (err && err.status === 401) return;
    container.innerHTML = errorState((err && err.message) || 'Could not load the dashboard.');
    container.querySelector('[data-retry]')?.addEventListener('click', () => ctx.refresh());
    return;
  }
  if (!ctx.isActive()) return;
  renderDashboardContent(container, data, ctx);

  container.querySelectorAll('[data-retry]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.refresh());
  });

  const refreshBtn = container.querySelector('[data-dashboard-refresh]');
  if (refreshBtn) refreshBtn.addEventListener('click', () => ctx.refresh());
}
