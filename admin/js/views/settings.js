import { api } from '../api.js';
import {
  icon,
  escapeHtml,
  formatDateTime,
  toast,
  setButtonBusy,
  errorState,
  confirmModal,
} from '../ui.js';

const EXTENSIONS = ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'mp4', 'mkv', 'mov', 'webm'];

const PLAN_ROWS = [
  { id: 'local', label: 'Local Open', description: 'Free local CPU mode — plan key: local' },
  { id: 'trial', label: 'Pro Studio / 14-Day Trial', description: '14-day Free Trial with 5 recordings included — plan key: trial' },
  { id: 'pro', label: 'Pro Studio', description: 'Paid Pro Studio plan — plan key: pro' },
  { id: 'team', label: 'Team / Media House', description: 'Team plan for podcasts, newsrooms, and translation teams — plan key: team' },
];

function options(list, selected) {
  return list.map(([value, label]) => `<option value="${escapeHtml(value)}" ${value === selected ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('');
}

function fmtBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i += 1; }
  return `${v >= 10 || i === 0 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
}

function modelTypeLabel(type) {
  return { stt: 'Speech-to-text', translation: 'Translation', optional: 'Optional / ONNX' }[type] || type || 'Model';
}

function modelBadge(model) {
  if (model.error && !model.downloading) {
    return '<span class="admin-badge is-red"><span class="admin-dot"></span>Error</span>';
  }
  if (model.downloading) {
    const pct = Math.max(0, Math.min(100, Number(model.progress) || 0));
    return `<span class="admin-badge is-amber"><span class="admin-dot"></span>Downloading ${pct}%</span>`;
  }
  if (model.loaded) {
    return '<span class="admin-badge is-green"><span class="admin-dot"></span>Loaded</span>';
  }
  if (model.downloaded) {
    return '<span class="admin-badge is-blue">Downloaded</span>';
  }
  return '<span class="admin-badge is-amber">Not Downloaded</span>';
}

function renderModelRow(model) {
  const downloading = Boolean(model.downloading);
  const downloaded = Boolean(model.downloaded);
  const loaded = Boolean(model.loaded);
  const progress = Math.max(0, Math.min(100, Number(model.progress) || (downloaded ? 100 : 0)));
  const disk = model.disk && model.disk.sizeBytes ? fmtBytes(model.disk.sizeBytes) : '—';
  const err = !downloading && model.error ? String(model.error) : '';
  const message = downloading && model.message ? String(model.message) : '';
  return `
    <div class="admin-model-row ${err ? 'is-error' : ''}" data-model-row="${escapeHtml(model.id)}">
      <div class="admin-model-main">
        <div class="admin-model-title-row">
          <div>
            <p class="admin-model-name">${escapeHtml(model.name || model.id)}</p>
            <p class="admin-model-sub">
              <span class="admin-mono admin-plan-key">${escapeHtml(model.id)}</span>
              <span>${escapeHtml(modelTypeLabel(model.type))}</span>
              <span>•</span>
              <span>${escapeHtml(model.sizeLabel || '')}</span>
              <span>•</span>
              <span>Disk: ${escapeHtml(disk)}</span>
            </p>
          </div>
          <div class="admin-model-status">${modelBadge(model)}</div>
        </div>

        <div class="admin-model-progress ${downloading ? 'is-active' : ''}" aria-label="Download progress">
          <div class="admin-model-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}">
            <div class="admin-model-progress-bar ${err ? 'is-red' : downloading ? 'is-amber is-animated' : downloaded ? 'is-green' : ''}" style="width:${progress}%;"></div>
          </div>
          <span class="admin-model-progress-label">${progress}%</span>
        </div>

        ${message ? `<p class="admin-model-note">${escapeHtml(message)}</p>` : ''}
        ${err ? `<p class="admin-model-error" role="status">${icon('alert', 13)} <span>${escapeHtml(err)}</span></p>` : ''}
      </div>

      <div class="admin-model-actions">
        ${!downloaded && !downloading ? `<button type="button" class="admin-btn admin-btn-primary admin-btn-xs" data-model-action="download" data-model-id="${escapeHtml(model.id)}">${icon('download', 13)} Download</button>` : ''}
        ${err && !downloading ? `<button type="button" class="admin-btn admin-btn-outline admin-btn-xs" data-model-action="download" data-model-id="${escapeHtml(model.id)}">${icon('retry', 13)} Retry</button>` : ''}
        ${downloaded && !loaded && !downloading ? `<button type="button" class="admin-btn admin-btn-soft admin-btn-xs" data-model-action="load" data-model-id="${escapeHtml(model.id)}">${icon('cpu', 13)} Load</button>` : ''}
        ${loaded && !downloading ? `<button type="button" class="admin-btn admin-btn-outline admin-btn-xs" data-model-action="unload" data-model-id="${escapeHtml(model.id)}">${icon('power', 13)} Unload RAM</button>` : ''}
        ${downloaded && !downloading ? `<button type="button" class="admin-btn admin-btn-danger admin-btn-xs" data-model-action="delete" data-model-id="${escapeHtml(model.id)}">${icon('trash', 13)} Delete</button>` : ''}
        ${downloading ? `<span class="admin-model-downloading-hint"><span class="admin-spinner" aria-hidden="true"></span> Downloading...</span>` : ''}
      </div>
    </div>`;
}

function applyPlanRowState(container, planId, plan) {
  const row = container.querySelector(`[data-plan-row="${planId}"]`);
  if (!row) return;
  const locked = plan && typeof plan.locked === 'boolean' ? plan.locked : true;
  const toggle = row.querySelector('[data-plan-toggle]');
  const badge = row.querySelector('[data-plan-status]');
  const input = row.querySelector('[data-plan-message]');
  if (toggle) toggle.checked = locked;
  if (badge) {
    badge.textContent = locked ? 'Locked' : 'Unlocked';
    badge.className = `admin-badge ${locked ? 'is-amber' : 'is-green'}`;
  }
  if (input && plan && typeof plan.message === 'string') input.value = plan.message;
  row.classList.toggle('is-plan-locked', locked);
}

function bindPlanControls(container, initialPlans) {
  const plansState = {};
  for (const row of PLAN_ROWS) {
    const p = initialPlans && initialPlans[row.id] ? initialPlans[row.id] : {};
    plansState[row.id] = {
      locked: typeof p.locked === 'boolean' ? p.locked : true,
      message: typeof p.message === 'string' ? p.message : '',
    };
  }

  container.querySelectorAll('[data-plan-toggle]').forEach((toggle) => {
    toggle.addEventListener('change', async () => {
      const planId = toggle.getAttribute('data-plan-toggle');
      const row = PLAN_ROWS.find((item) => item.id === planId);
      const previous = plansState[planId].locked;
      const locked = Boolean(toggle.checked);
      const messageInput = container.querySelector(`[data-plan-message="${planId}"]`);
      const message = messageInput ? messageInput.value.trim() : plansState[planId].message;
      toggle.disabled = true;
      try {
        const result = await api.put(`/plans/${encodeURIComponent(planId)}`, { locked, message });
        const plan = result.plan || { id: planId, locked, message };
        plansState[planId] = {
          locked: Boolean(plan.locked),
          message: typeof plan.message === 'string' ? plan.message : message,
        };
        applyPlanRowState(container, planId, plan);
        toast(`Plan "${row.label}" ${plan.locked ? 'locked' : 'unlocked'}.`, 'success');
      } catch (err) {
        if (err && err.status === 401) return;
        toggle.checked = previous;
        toast((err && err.message) || 'Could not update the plan lock.', 'error');
      } finally {
        toggle.disabled = false;
      }
    });
  });

  container.querySelectorAll('[data-plan-message]').forEach((input) => {
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      const planId = input.getAttribute('data-plan-message');
      container.querySelector(`[data-plan-save-message="${planId}"]`)?.click();
    });
  });

  container.querySelectorAll('[data-plan-save-message]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const planId = btn.getAttribute('data-plan-save-message');
      const row = PLAN_ROWS.find((item) => item.id === planId);
      const input = container.querySelector(`[data-plan-message="${planId}"]`);
      const message = input ? input.value.trim() : '';
      if (message.length > 120) {
        toast('Plan status message must be 120 characters or fewer.', 'error');
        return;
      }
      setButtonBusy(btn, true, 'Saving…', 'spinner');
      try {
        const result = await api.put(`/plans/${encodeURIComponent(planId)}`, {
          locked: plansState[planId].locked,
          message,
        });
        const plan = result.plan || { id: planId, locked: plansState[planId].locked, message };
        plansState[planId] = {
          locked: Boolean(plan.locked),
          message: typeof plan.message === 'string' ? plan.message : message,
        };
        applyPlanRowState(container, planId, plan);
        toast(`Status message saved for "${row.label}".`, 'success');
      } catch (err) {
        if (err && err.status === 401) return;
        toast((err && err.message) || 'Could not save the plan status message.', 'error');
      } finally {
        setButtonBusy(btn, false);
      }
    });
  });

  container.querySelectorAll('[data-plans-master]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const action = btn.getAttribute('data-plans-master');
      const locked = action === 'lock';
      const controls = Array.from(container.querySelectorAll('[data-plans-master], [data-plan-toggle], [data-plan-save-message]'));
      controls.forEach((el) => { el.disabled = true; });
      setButtonBusy(btn, true, locked ? 'Locking…' : 'Unlocking…', 'spinner');
      try {
        const result = await api.post('/plans/lock-all', { locked });
        const next = result.plans || {};
        for (const row of PLAN_ROWS) {
          const plan = next[row.id] || { ...plansState[row.id], locked };
          plansState[row.id] = {
            locked: typeof plan.locked === 'boolean' ? plan.locked : locked,
            message: typeof plan.message === 'string' ? plan.message : plansState[row.id].message,
          };
          applyPlanRowState(container, row.id, plan);
        }
        toast(locked ? 'All plans locked.' : 'All plans unlocked.', 'success');
      } catch (err) {
        if (err && err.status === 401) return;
        toast((err && err.message) || 'Could not update the plan locks.', 'error');
      } finally {
        setButtonBusy(btn, false);
        controls.forEach((el) => { el.disabled = false; });
      }
    });
  });
}

async function fetchModelStatus() {
  return api.get('/models', { timeout: 15000 });
}

function renderModelManagerCard(modelsPayload, canManage) {
  const models = Array.isArray(modelsPayload && modelsPayload.models) ? modelsPayload.models : [];
  const busy = Boolean(modelsPayload && modelsPayload.busy);
  const worker = (modelsPayload && modelsPayload.worker) || {};
  const offline = Boolean(modelsPayload && modelsPayload.__offline);
  const errorMsg = modelsPayload && modelsPayload.__error ? String(modelsPayload.__error) : '';

  const notice = offline
    ? `<div class="admin-alert admin-alert-error" role="status" style="margin-bottom: 14px;">
         ${icon('alert', 16)}
         <span>AI worker is not reachable, so model status/actions are unavailable. ${escapeHtml(errorMsg || 'Start the local worker on 127.0.0.1:8000 and reload.')}</span>
       </div>`
    : !canManage
      ? `<div class="admin-alert admin-alert-warn" role="status" style="margin-bottom: 14px;">
           ${icon('lock', 16)}
           <span>Model downloads and load/unload actions require <strong>super_admin</strong>. You can still view status.</span>
         </div>`
      : `<div class="admin-alert admin-alert-info" role="status" style="margin-bottom: 14px;">
           ${icon('info', 16)}
           <span>Downloads run in the background on the local worker. Load/Unload affects RAM immediately (use Unload on small 4-8 GB VPS hosts when idle). Deleting removes cached files from disk.</span>
         </div>`;

  const summary = `
    <div class="admin-model-manager-summary">
      <span class="admin-badge ${busy ? 'is-amber' : 'is-green'}">${busy ? 'Download in progress' : 'Idle'}</span>
      <span class="admin-muted">Worker models ready: <strong style="color:var(--adm-text);">${worker.modelsReady ? 'Yes' : 'No'}</strong></span>
      <span class="admin-muted">Queue: <strong style="color:var(--adm-text);">${escapeHtml(String(worker.queueLength ?? '—'))}</strong></span>
    </div>`;

  return `
    <section class="admin-card" aria-labelledby="set-models-title" id="model-manager-card">
      <div class="admin-card-head">
        <div>
          <h3 class="admin-card-title" id="set-models-title">Local Model Cache &amp; Memory</h3>
          <p class="admin-card-sub">Install, load, unload, or delete local CPU-only AI models. Actions are proxied to the private worker and recorded in the audit log.</p>
        </div>
        <div class="admin-view-actions">
          <button type="button" class="admin-btn admin-btn-outline admin-btn-sm" id="models-refresh-btn">${icon('retry', 14)} Refresh</button>
        </div>
      </div>
      <div class="admin-card-body">
        ${notice}
        ${summary}
        <div class="admin-model-list" id="admin-model-list">
          ${models.length ? models.map(renderModelRow).join('') : '<p class="admin-muted">No model catalog entries were returned by the worker.</p>'}
        </div>
      </div>
    </section>`;
}

function bindModelManager(container, state) {
  const card = container.querySelector('#model-manager-card');
  if (!card) return;

  const refreshBtn = card.querySelector('#models-refresh-btn');
  refreshBtn?.addEventListener('click', async () => {
    setButtonBusy(refreshBtn, true, 'Refreshing…', 'spinner');
    try {
      await state.refresh({ rerenderModels: true, toastTransitions: false });
    } finally {
      if (refreshBtn.isConnected) setButtonBusy(refreshBtn, false);
    }
  });

  card.querySelectorAll('[data-model-action]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const action = btn.getAttribute('data-model-action');
      const modelId = btn.getAttribute('data-model-id');
      if (!action || !modelId) return;

      if (!state.canManage) {
        toast('Only super administrators can manage AI models.', 'error');
        return;
      }

      if (action === 'delete') {
        const model = (state.models || []).find((m) => m.id === modelId);
        const ok = await confirmModal({
          title: 'Delete cached model files?',
          message: `This will unload "${(model && model.name) || modelId}" (if loaded) and delete its cached files from disk. You can download it again later.`,
          confirmText: 'Delete model',
          cancelText: 'Cancel',
          danger: true,
        });
        if (!ok) return;
      }

      const busyLabel = action === 'download' ? 'Starting…'
        : action === 'load' ? 'Loading…'
          : action === 'unload' ? 'Unloading…'
            : 'Deleting…';
      setButtonBusy(btn, true, busyLabel, 'spinner');
      try {
        if (action === 'delete') {
          await api.del(`/models/${encodeURIComponent(modelId)}`);
          toast(`Model "${modelId}" deleted from local cache.`, 'success');
        } else {
          const res = await api.post(`/models/${encodeURIComponent(modelId)}/${action}`);
          if (action === 'download') {
            if (res && res.alreadyDownloaded) toast(`"${modelId}" is already downloaded.`, 'info');
            else toast(`Download started for "${modelId}".`, 'success');
          } else if (action === 'load') {
            toast(`Model "${modelId}" loaded into memory.`, 'success');
          } else if (action === 'unload') {
            toast(`Model "${modelId}" unloaded. RAM freed.`, 'success');
          }
        }
        await state.refresh({ rerenderModels: true, toastTransitions: false });
      } catch (err) {
        if (err && err.status === 401) return;
        toast((err && err.message) || `Could not ${action} model.`, 'error');
        await state.refresh({ rerenderModels: true, toastTransitions: false });
      } finally {
        if (btn.isConnected) setButtonBusy(btn, false);
      }
    });
  });
}

function renderSettingsContent(container, data, modelPayload, ctx, state) {
  const s = data.settings || {};
  const canEdit = Boolean(data.canEdit);
  const environment = data.environment || {};
  const disabled = canEdit ? '' : 'disabled';
  const announcement = s.announcement || { enabled: false, message: '', tone: 'info' };
  const allowed = Array.isArray(s.allowedExtensions) ? s.allowedExtensions : EXTENSIONS;
  const plans = data.plans && typeof data.plans === 'object' ? data.plans : {};

  container.innerHTML = `
    <div class="admin-view-head">
      <div>
        <h2 class="admin-view-title">AI Models &amp; System Settings</h2>
        <p class="admin-view-sub">Manage local CPU models, plan locks, uploads, maintenance, and announcements.</p>
      </div>
      <div class="admin-view-actions">
        <span class="admin-badge ${canEdit ? 'is-green' : 'is-amber'}">${icon(canEdit ? 'shield' : 'lock', 13)} ${canEdit ? 'Super admin access' : 'Read-only (admin)'}</span>
      </div>
    </div>

    ${!canEdit ? `
      <div class="admin-alert admin-alert-warn" role="status">
        ${icon('lock', 16)}
        <span>Upload limits, maintenance, announcements, and AI model actions require <strong>super_admin</strong>. Plan lock controls are available to all admin roles.</span>
      </div>` : ''}

    ${renderModelManagerCard(modelPayload, canEdit)}

    <form id="settings-form" class="admin-settings-stack" novalidate>
      <section class="admin-card" aria-labelledby="set-plans-title">
        <div class="admin-card-head">
          <div>
            <h3 class="admin-card-title" id="set-plans-title">Plan controls</h3>
            <p class="admin-card-sub">Lock or unlock plans for regular users. Locked plans cannot be selected, started, or changed from the public site or plan APIs. Admins can still override a user's plan in Users.</p>
          </div>
          <div class="admin-view-actions">
            <button type="button" class="admin-btn admin-btn-outline admin-btn-sm" data-plans-master="lock">${icon('lock', 14)} Lock All Plans</button>
            <button type="button" class="admin-btn admin-btn-primary admin-btn-sm" data-plans-master="unlock">${icon('unlock', 14)} Unlock All Plans</button>
          </div>
        </div>
        <div class="admin-card-body">
          <div class="admin-alert admin-alert-info" role="status" style="margin-bottom: 14px;">
            ${icon('info', 16)}
            <span>All plans start locked by default. Each toggle saves immediately and is recorded in the admin audit log.</span>
          </div>
          <div class="admin-plan-list">
            ${PLAN_ROWS.map((row) => {
              const plan = plans[row.id] || {};
              const locked = typeof plan.locked === 'boolean' ? plan.locked : true;
              const message = typeof plan.message === 'string' ? plan.message : '';
              return `
                <div class="admin-plan-row ${locked ? 'is-plan-locked' : ''}" data-plan-row="${row.id}">
                  <div class="admin-switch-copy">
                    <div class="admin-plan-title-row">
                      <p class="admin-switch-title">${escapeHtml(row.label)} <span class="admin-mono admin-plan-key">${escapeHtml(row.id)}</span></p>
                      <span class="admin-badge ${locked ? 'is-amber' : 'is-green'}" data-plan-status="${row.id}">${locked ? 'Locked' : 'Unlocked'}</span>
                    </div>
                    <p class="admin-switch-sub">${escapeHtml(row.description)}</p>
                    <div class="admin-plan-message-row">
                      <input type="text" class="admin-input" maxlength="120" data-plan-message="${row.id}" placeholder="Optional message when locked (e.g. Coming soon)" value="${escapeHtml(message)}" aria-label="Status message for ${escapeHtml(row.label)}" />
                      <button type="button" class="admin-btn admin-btn-outline admin-btn-xs" data-plan-save-message="${row.id}">Save message</button>
                    </div>
                  </div>
                  <label class="admin-switch" title="Lock or unlock ${escapeHtml(row.label)}">
                    <input type="checkbox" data-plan-toggle="${row.id}" ${locked ? 'checked' : ''} aria-label="Lock ${escapeHtml(row.label)}" />
                    <span class="admin-switch-track"></span>
                  </label>
                </div>`;
            }).join('')}
          </div>
        </div>
      </section>

      <section class="admin-card">
        <div class="admin-card-body">
          <h3 class="admin-card-title">Local CPU worker</h3>
          <p>${environment.workerOnline ? 'Connected' : 'Offline'} - ${escapeHtml(environment.workerUrl || 'http://127.0.0.1:8000')}</p>
          ${Object.values((environment.workerHealth && environment.workerHealth.models) || {}).filter((m) => m && m.model).map((m) =>
            `<p>${escapeHtml(String(m.model))} - ${m.loaded ? 'Loaded' : 'Not loaded'}</p>`).join('') || '<p class="admin-muted">No model runtime status reported.</p>'}
          <p class="admin-muted">Use the model manager above to download/load/unload models without SSH.</p>
        </div>
      </section>

      <section class="admin-card" aria-labelledby="set-upload-title">
        <div class="admin-card-head">
          <div>
            <h3 class="admin-card-title" id="set-upload-title">Upload limits &amp; allowed formats</h3>
            <p class="admin-card-sub">Applied to the public uploader and validated again on the API worker.</p>
          </div>
        </div>
        <div class="admin-card-body">
          <div class="admin-form-grid">
            <div class="admin-field">
              <label class="admin-field-label" for="setting-max-size">Maximum file size (MB)</label>
              <input id="setting-max-size" type="number" class="admin-input" min="1" max="4096" step="1" value="${escapeHtml(String(s.maxFileSizeMb || 500))}" ${disabled} />
              <p class="admin-field-hint">Between 1 and 4096 MB. Larger uploads are rejected before processing.</p>
            </div>
            <div class="admin-field">
              <span class="admin-field-label">Allowed audio / video extensions</span>
              <div class="admin-check-grid" id="setting-extensions">
                ${EXTENSIONS.map((ext) => `
                  <label class="admin-check-chip">
                    <input type="checkbox" name="allowedExtensions" value="${ext}" ${allowed.includes(ext) ? 'checked' : ''} ${disabled} />
                    <span>.${ext}</span>
                  </label>`).join('')}
              </div>
              <p class="admin-field-hint">At least one extension must remain enabled. Client-side validation mirrors this list.</p>
            </div>
          </div>
        </div>
      </section>

      <section class="admin-card" aria-labelledby="set-status-title">
        <div class="admin-card-head">
          <div>
            <h3 class="admin-card-title" id="set-status-title">Maintenance mode &amp; global announcement</h3>
            <p class="admin-card-sub">Controls shown on the public site via <span class="admin-mono">/api/public/config</span>.</p>
          </div>
        </div>
        <div class="admin-card-body">
          <div class="admin-switch-row">
            <div class="admin-switch-copy">
              <p class="admin-switch-title">Maintenance mode</p>
              <p class="admin-switch-sub">Pause public uploads and show a maintenance banner while you upgrade models or storage.</p>
            </div>
            <label class="admin-switch" aria-label="Toggle maintenance mode">
              <input id="setting-maintenance" type="checkbox" ${s.maintenanceMode ? 'checked' : ''} ${disabled} />
              <span class="admin-switch-track"></span>
            </label>
          </div>

          <div class="admin-field" style="margin-top: 14px;">
            <label class="admin-field-label" for="setting-maintenance-msg">Maintenance message</label>
            <textarea id="setting-maintenance-msg" class="admin-textarea" maxlength="500" ${disabled} placeholder="KurdSub is temporarily under maintenance…">${escapeHtml(s.maintenanceMessage || '')}</textarea>
          </div>

          <div class="admin-switch-row" style="margin-top: 14px;">
            <div class="admin-switch-copy">
              <p class="admin-switch-title">Global announcement banner</p>
              <p class="admin-switch-sub">Display a dismissible-style banner at the top of the public KurdSub site.</p>
            </div>
            <label class="admin-switch" aria-label="Toggle global announcement">
              <input id="setting-announcement-enabled" type="checkbox" ${announcement.enabled ? 'checked' : ''} ${disabled} />
              <span class="admin-switch-track"></span>
            </label>
          </div>

          <div class="admin-form-grid" style="margin-top: 14px;">
            <div class="admin-field" style="grid-column: 1 / -1;">
              <label class="admin-field-label" for="setting-announcement-msg">Announcement message</label>
              <textarea id="setting-announcement-msg" class="admin-textarea" maxlength="300" ${disabled} placeholder="e.g. New NLLB-200 1.3B model is now available for Pro Studio users.">${escapeHtml(announcement.message || '')}</textarea>
              <p class="admin-field-hint">Required when the announcement banner is enabled (max 300 characters).</p>
            </div>
            <div class="admin-field">
              <label class="admin-field-label" for="setting-announcement-tone">Banner style</label>
              <select id="setting-announcement-tone" class="admin-select" ${disabled}>
                ${options([
                  ['info', 'Info — blue'],
                  ['success', 'Success — emerald'],
                  ['warning', 'Warning — amber'],
                ], announcement.tone || 'info')}
              </select>
            </div>
          </div>
        </div>
      </section>

      <section class="admin-card admin-card-pad">
        <label class="admin-field-label">
          <input id="setting-subtitle-refinement" type="checkbox" ${s.subtitleRefinementEnabled ? 'checked' : ''} ${disabled} ${!environment.refinementConfigured && !s.subtitleRefinementEnabled ? 'disabled' : ''} />
          Allow manual external subtitle refinement
        </label>
        <p class="admin-field-hint">${environment.refinementConfigured
          ? 'Only the selected segment is sent, after the user confirms. Uploads and automatic translation stay local.'
          : 'Set SUBTITLE_REFINE_API_KEY and SUBTITLE_REFINE_MODEL on the web server first.'}</p>
      </section>

      <div class="admin-settings-footer">
        <span class="admin-settings-meta" id="settings-meta">
          ${data.updatedAt ? `Last updated ${escapeHtml(formatDateTime(data.updatedAt))}${data.updatedBy ? ` by ${escapeHtml(data.updatedBy)}` : ''}` : 'Not updated yet'}
        </span>
        <div class="admin-view-actions">
          <button type="button" class="admin-btn admin-btn-outline admin-btn-sm" id="settings-reload-btn">${icon('retry', 14)} Reload</button>
          <button type="submit" class="admin-btn admin-btn-primary admin-btn-sm" id="settings-save-btn" ${canEdit ? '' : 'disabled title="Super admin access required"'}>
            ${icon(canEdit ? 'check' : 'lock', 14)} Save settings
          </button>
        </div>
      </div>
    </form>`;

  const form = container.querySelector('#settings-form');
  const reloadBtn = container.querySelector('#settings-reload-btn');
  reloadBtn?.addEventListener('click', () => ctx.refresh());

  bindPlanControls(container, plans);
  bindModelManager(container, state);

  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!canEdit) {
      toast('Only super administrators can change system settings.', 'error');
      return;
    }
    const maxSize = Number(container.querySelector('#setting-max-size')?.value);
    const checkedExt = Array.from(container.querySelectorAll('input[name="allowedExtensions"]:checked')).map((el) => el.value);
    const annEnabled = Boolean(container.querySelector('#setting-announcement-enabled')?.checked);
    const annMessage = (container.querySelector('#setting-announcement-msg')?.value || '').trim();
    const maintenanceMessage = (container.querySelector('#setting-maintenance-msg')?.value || '').trim();

    if (!Number.isFinite(maxSize) || maxSize < 1 || maxSize > 4096) {
      toast('Max file size must be between 1 and 4096 MB.', 'error');
      container.querySelector('#setting-max-size')?.focus();
      return;
    }
    if (checkedExt.length === 0) {
      toast('Enable at least one allowed upload extension.', 'error');
      return;
    }
    if (annEnabled && !annMessage) {
      toast('Enter an announcement message before enabling the banner.', 'error');
      container.querySelector('#setting-announcement-msg')?.focus();
      return;
    }

    const payload = {
      maxFileSizeMb: Math.round(maxSize),
      allowedExtensions: checkedExt,
      maintenanceMode: Boolean(container.querySelector('#setting-maintenance')?.checked),
      subtitleRefinementEnabled: Boolean(container.querySelector('#setting-subtitle-refinement')?.checked),
      maintenanceMessage: maintenanceMessage,
      announcement: {
        enabled: annEnabled,
        message: annMessage,
        tone: container.querySelector('#setting-announcement-tone')?.value || 'info',
      },
    };

    const saveBtn = container.querySelector('#settings-save-btn');
    setButtonBusy(saveBtn, true, 'Saving…', 'spinner');
    try {
      const result = await api.put('/settings', payload);
      toast('System settings saved. Public site configuration updated.', 'success');
      const metaEl = container.querySelector('#settings-meta');
      if (metaEl && result.settings) {
        metaEl.textContent = `Last updated ${formatDateTime(result.settings.updatedAt)}${result.settings.updatedBy ? ` by ${result.settings.updatedBy}` : ''}`;
      }
    } catch (err) {
      if (err && err.status === 401) return;
      toast((err && err.message) || 'Could not save system settings.', 'error');
    } finally {
      setButtonBusy(saveBtn, false);
      if (saveBtn && !canEdit) saveBtn.disabled = true;
    }
  });
}

export async function render(container, ctx) {
  container.innerHTML = `
    <div class="admin-skeleton admin-skeleton-card" style="height: 96px; margin-bottom: 18px;" aria-hidden="true"></div>
    <div class="admin-skeleton admin-skeleton-card" style="height: 320px; margin-bottom: 18px;" aria-hidden="true"></div>
    <div class="admin-skeleton admin-skeleton-card" style="height: 240px; margin-bottom: 18px;" aria-hidden="true"></div>
    <div class="admin-skeleton admin-skeleton-card" style="height: 260px;" aria-hidden="true"></div>`;

  let data;
  let modelPayload = { models: [], busy: false, __offline: false, __error: '' };
  try {
    const [settingsRes, modelsRes] = await Promise.all([
      api.get('/settings'),
      fetchModelStatus().catch((err) => {
        if (err && err.status === 401) throw err;
        return { models: [], busy: false, __offline: true, __error: (err && err.message) || 'Worker model API unavailable.' };
      }),
    ]);
    data = settingsRes;
    modelPayload = modelsRes || modelPayload;
  } catch (err) {
    if (err && err.status === 401) return;
    container.innerHTML = errorState((err && err.message) || 'Could not load system settings.');
    container.querySelector('[data-retry]')?.addEventListener('click', () => ctx.refresh());
    return;
  }
  if (!ctx.isActive()) return;

  const state = {
    canManage: Boolean(data.canEdit),
    models: Array.isArray(modelPayload.models) ? modelPayload.models : [],
    pollTimer: null,
    destroyed: false,
    refresh: async () => {},
  };

  function rerenderModelCardOnly() {
    if (state.destroyed || !ctx.isActive()) return;
    const host = container.querySelector('#model-manager-card');
    if (!host) {
      renderSettingsContent(container, data, modelPayload, ctx, state);
      return;
    }
    const wrapper = document.createElement('div');
    wrapper.innerHTML = renderModelManagerCard(modelPayload, state.canManage);
    const next = wrapper.firstElementChild;
    if (next) {
      host.replaceWith(next);
      bindModelManager(container, state);
    }
  }

  state.refresh = async ({ rerenderModels = true, toastTransitions = false } = {}) => {
    if (state.destroyed || !ctx.isActive()) return;
    const prevById = new Map((state.models || []).map((m) => [m.id, { ...m }]));
    try {
      const next = await fetchModelStatus();
      modelPayload = next || { models: [], busy: false };
      state.models = Array.isArray(modelPayload.models) ? modelPayload.models : [];

      if (toastTransitions) {
        for (const model of state.models) {
          const prev = prevById.get(model.id);
          if (!prev) continue;
          if (prev.downloading && !model.downloading) {
            if (model.error) {
              toast(`"${model.name || model.id}" download failed: ${model.error}`, 'error', 5000);
            } else if (model.downloaded) {
              toast(`"${model.name || model.id}" download completed.`, 'success');
            }
          }
        }
      }

      if (rerenderModels && ctx.isActive() && !state.destroyed) {
        rerenderModelCardOnly();
      }
      syncPolling();
    } catch (err) {
      if (err && err.status === 401) return;
      modelPayload = { ...(modelPayload || {}), __offline: true, __error: (err && err.message) || 'Worker model API unavailable.' };
      if (rerenderModels && ctx.isActive() && !state.destroyed) {
        rerenderModelCardOnly();
      }
      syncPolling();
    }
  };

  function syncPolling() {
    const shouldPoll = !state.destroyed && ctx.isActive() && Array.isArray(state.models) && state.models.some((m) => m && m.downloading);
    if (shouldPoll && !state.pollTimer) {
      state.pollTimer = setInterval(() => {
        state.refresh({ rerenderModels: true, toastTransitions: true }).catch(() => {});
      }, 2000);
    } else if (!shouldPoll && state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  renderSettingsContent(container, data, modelPayload, ctx, state);
  state.models = Array.isArray(modelPayload.models) ? modelPayload.models : [];
  syncPolling();

  return () => {
    state.destroyed = true;
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  };
}
