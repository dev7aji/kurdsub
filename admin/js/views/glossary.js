import { api } from '../api.js';
import {
  icon,
  escapeHtml,
  formatNumber,
  formatDateTime,
  timeAgo,
  toast,
  openModal,
  confirmModal,
  setButtonBusy,
  skeletonTableRows,
  emptyState,
  errorState,
} from '../ui.js';

const viewState = { q: '' };
let currentTerms = new Map();

const CATEGORY_SUGGESTIONS = ['Core', 'Media', 'Editor', 'Product', 'Privacy', 'Language', 'Place', 'Brand', 'Software', 'Model', 'Hardware', 'General'];

function termRowHtml(term) {
  return `
    <tr>
      <td data-label="English term">
        <span class="admin-cell-main">${escapeHtml(term.en)}</span>
        <span class="admin-cell-sub">${escapeHtml(term.id)}</span>
      </td>
      <td data-label="Kurdish Sorani (ckb_Arab)">
        <span class="admin-rtl" dir="rtl" lang="ckb" style="font-size: 14px; font-weight: 500; color: var(--adm-text);">${escapeHtml(term.ckb)}</span>
      </td>
      <td data-label="Category"><span class="admin-badge is-gray">${escapeHtml(term.category || 'General')}</span></td>
      <td data-label="Updated">
        <span title="${escapeHtml(formatDateTime(term.updatedAt))}">${escapeHtml(timeAgo(term.updatedAt))}</span>
      </td>
      <td data-label="Actions" class="admin-td-actions">
        <div class="admin-row-actions">
          <button type="button" class="admin-btn admin-btn-outline admin-btn-xs" data-glossary-action="edit" data-glossary-id="${escapeHtml(term.id)}">${icon('edit', 13)} Edit</button>
          <button type="button" class="admin-btn admin-btn-danger admin-btn-xs" data-glossary-action="delete" data-glossary-id="${escapeHtml(term.id)}">${icon('trash', 13)} Delete</button>
        </div>
      </td>
    </tr>`;
}

function openTermModal(term, ctx) {
  const isEdit = Boolean(term);
  const draft = term || { en: '', ckb: '', category: 'General' };

  const modal = openModal({
    title: isEdit ? 'Edit glossary term' : 'Add glossary term',
    subtitle: 'English → Iraqi Kurdish Sorani (ckb_Arab) technical term or brand name.',
    size: 'md',
    html: `
      <form id="term-form" novalidate>
        <div class="admin-field">
          <label class="admin-field-label" for="term-en">English term (LTR)</label>
          <input id="term-en" type="text" class="admin-input" maxlength="200" required placeholder="e.g. subtitle" value="${escapeHtml(draft.en)}" />
        </div>
        <div class="admin-field" style="margin-top: 14px;">
          <label class="admin-field-label" for="term-ckb">Kurdish Sorani translation (ckb_Arab)</label>
          <textarea id="term-ckb" class="admin-textarea admin-rtl" dir="rtl" lang="ckb" rows="3" maxlength="300" required placeholder="ژێرنووس">${escapeHtml(draft.ckb)}</textarea>
          <p class="admin-field-hint">Arabic-script Kurdish Sorani. RTL rendering is previewed below.</p>
        </div>
        <div class="admin-field" style="margin-top: 14px;">
          <label class="admin-field-label" for="term-category">Category</label>
          <input id="term-category" type="text" class="admin-input" maxlength="60" list="term-category-list" value="${escapeHtml(draft.category || 'General')}" />
          <datalist id="term-category-list">${CATEGORY_SUGGESTIONS.map((c) => `<option value="${escapeHtml(c)}"></option>`).join('')}</datalist>
        </div>

        <div class="admin-glossary-preview" aria-live="polite">
          <p class="admin-preview-label">Live RTL preview</p>
          <p class="admin-preview-en" id="term-preview-en">${escapeHtml(draft.en || 'English term')}</p>
          <p class="admin-preview-rtl admin-rtl" dir="rtl" lang="ckb" id="term-preview-ckb">${escapeHtml(draft.ckb || 'کوردی سۆرانی')}</p>
        </div>

        <div class="admin-modal-actions">
          <button type="button" class="admin-btn admin-btn-outline" data-cancel-term>Cancel</button>
          <button type="submit" class="admin-btn admin-btn-primary" id="term-save-btn">${icon('check', 14)} ${isEdit ? 'Save changes' : 'Add term'}</button>
        </div>
      </form>`,
  });
  if (!modal) return;

  const enInput = modal.root.querySelector('#term-en');
  const ckbInput = modal.root.querySelector('#term-ckb');
  const categoryInput = modal.root.querySelector('#term-category');
  const previewEn = modal.root.querySelector('#term-preview-en');
  const previewCkb = modal.root.querySelector('#term-preview-ckb');
  const form = modal.root.querySelector('#term-form');
  const saveBtn = modal.root.querySelector('#term-save-btn');

  const syncPreview = () => {
    if (previewEn) previewEn.textContent = (enInput.value || '').trim() || 'English term';
    if (previewCkb) previewCkb.textContent = (ckbInput.value || '').trim() || 'کوردی سۆرانی';
  };
  enInput.addEventListener('input', syncPreview);
  ckbInput.addEventListener('input', syncPreview);
  modal.root.querySelector('[data-cancel-term]')?.addEventListener('click', () => modal.close(false));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const en = enInput.value.trim();
    const ckb = ckbInput.value.trim();
    const category = categoryInput.value.trim() || 'General';
    if (!en) {
      toast('Enter the English term.', 'error');
      enInput.focus();
      return;
    }
    if (!ckb) {
      toast('Enter the Kurdish Sorani translation.', 'error');
      ckbInput.focus();
      return;
    }
    setButtonBusy(saveBtn, true, 'Saving…', 'spinner');
    try {
      if (isEdit) {
        await api.put(`/glossary/${encodeURIComponent(term.id)}`, { en, ckb, category });
        toast(`Updated glossary term "${en}".`, 'success');
      } else {
        await api.post('/glossary', { en, ckb, category });
        toast(`Added glossary term "${en}".`, 'success');
      }
      modal.close(false);
      await loadGlossary(ctx);
    } catch (err) {
      if (err && err.status === 401) return;
      toast((err && err.message) || 'Could not save the glossary term.', 'error');
      setButtonBusy(saveBtn, false);
    }
  });
}

function downloadJson(filename, payload) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function loadGlossary(ctx) {
  const tbody = document.getElementById('glossary-tbody');
  const countEl = document.getElementById('glossary-count');
  if (!tbody) return;
  tbody.innerHTML = `<tr><td colspan="5" style="padding:0;">${skeletonTableRows(5, 4)}</td></tr>`;

  const params = new URLSearchParams();
  if (viewState.q) params.set('q', viewState.q);

  let data;
  try {
    data = await api.get(`/glossary${params.toString() ? `?${params.toString()}` : ''}`);
  } catch (err) {
    if (err && err.status === 401) return;
    if (!ctx.isActive()) return;
    tbody.innerHTML = `<tr><td colspan="5" style="padding:0;">${errorState((err && err.message) || 'Could not load the glossary.')}</td></tr>`;
    tbody.querySelector('[data-retry]')?.addEventListener('click', () => loadGlossary(ctx));
    return;
  }
  if (!ctx.isActive()) return;

  currentTerms = new Map(data.items.map((t) => [t.id, t]));
  if (countEl) countEl.textContent = `${formatNumber(data.total)} term${data.total === 1 ? '' : 's'}`;
  if (data.items.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" style="padding:0;">${emptyState({
      iconName: 'glossary',
      title: viewState.q ? 'No terms match your search' : 'No glossary terms yet',
      text: viewState.q ? 'Try a different English term or Sorani translation.' : 'Add your first English → Kurdish Sorani term, or import a glossary JSON file.',
    })}</td></tr>`;
  } else {
    tbody.innerHTML = data.items.map(termRowHtml).join('');
  }
}

export async function render(container, ctx) {
  container.innerHTML = `
    <div class="admin-view-head">
      <div>
        <h2 class="admin-view-title">Kurdish Sorani Glossary &amp; Quality Control</h2>
        <p class="admin-view-sub">Manage custom English → Kurdish Sorani (<span class="admin-mono">ckb_Arab</span>) technical terms and brand names used by the translation worker. Export or import as JSON.</p>
      </div>
      <div class="admin-view-actions">
        <button type="button" class="admin-btn admin-btn-primary admin-btn-sm" id="glossary-add-btn">${icon('plus', 14)} Add term</button>
        <button type="button" class="admin-btn admin-btn-outline admin-btn-sm" id="glossary-import-btn">${icon('upload', 14)} Import JSON</button>
        <button type="button" class="admin-btn admin-btn-outline admin-btn-sm" id="glossary-export-btn">${icon('download', 14)} Export JSON</button>
        <input type="file" id="glossary-import-input" accept="application/json,.json" hidden />
      </div>
    </div>

    <div class="admin-toolbar">
      <div class="admin-search">
        ${icon('search', 16)}
        <input id="glossary-search-input" type="search" class="admin-input" placeholder="Search English term, Sorani translation, or category…" aria-label="Search glossary" value="${escapeHtml(viewState.q)}" />
      </div>
      <span class="admin-badge is-blue" id="glossary-count" aria-live="polite">—</span>
      <span class="admin-badge is-gray">${icon('shield', 13)} RTL preview enabled</span>
    </div>

    <div class="admin-card admin-table-card">
      <div class="admin-table-wrap">
        <table class="admin-table" aria-label="Kurdish Sorani glossary">
          <thead>
            <tr>
              <th scope="col">English term</th>
              <th scope="col">Kurdish Sorani (ckb_Arab)</th>
              <th scope="col">Category</th>
              <th scope="col">Updated</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody id="glossary-tbody"></tbody>
        </table>
      </div>
    </div>`;

  const searchInput = document.getElementById('glossary-search-input');
  const addBtn = document.getElementById('glossary-add-btn');
  const importBtn = document.getElementById('glossary-import-btn');
  const importInput = document.getElementById('glossary-import-input');
  const exportBtn = document.getElementById('glossary-export-btn');
  const tbody = document.getElementById('glossary-tbody');

  let debounceTimer = null;
  searchInput?.addEventListener('input', () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      viewState.q = searchInput.value.trim();
      loadGlossary(ctx);
    }, 300);
  });

  addBtn?.addEventListener('click', () => openTermModal(null, ctx));

  tbody?.addEventListener('click', async (event) => {
    const btn = event.target.closest('[data-glossary-action]');
    if (!btn) return;
    const action = btn.getAttribute('data-glossary-action');
    const term = currentTerms.get(btn.getAttribute('data-glossary-id'));
    if (!term) return;

    if (action === 'edit') {
      openTermModal(term, ctx);
      return;
    }
    if (action === 'delete') {
      const ok = await confirmModal({
        title: 'Delete glossary term?',
        message: `Remove "${term.en}" → "${term.ckb}" from the translation glossary? The worker will stop applying this term.`,
        confirmText: 'Delete term',
        danger: true,
      });
      if (!ok) return;
      try {
        await api.del(`/glossary/${encodeURIComponent(term.id)}`);
        toast(`Deleted glossary term "${term.en}".`, 'success');
        await loadGlossary(ctx);
      } catch (err) {
        if (err && err.status === 401) return;
        toast((err && err.message) || 'Could not delete the glossary term.', 'error');
      }
    }
  });

  exportBtn?.addEventListener('click', async () => {
    setButtonBusy(exportBtn, true, 'Exporting…', 'spinner');
    try {
      const payload = await api.get('/glossary/export');
      const stamp = new Date().toISOString().slice(0, 10);
      downloadJson(`kurdsub-glossary-${stamp}.json`, payload);
      toast(`Exported ${formatNumber(payload.total || (payload.terms || []).length)} glossary terms as JSON.`, 'success');
    } catch (err) {
      if (err && err.status === 401) return;
      toast((err && err.message) || 'Could not export the glossary.', 'error');
    } finally {
      setButtonBusy(exportBtn, false);
    }
  });

  importBtn?.addEventListener('click', () => importInput?.click());
  importInput?.addEventListener('change', async () => {
    const file = importInput.files && importInput.files[0];
    importInput.value = '';
    if (!file) return;
    if (file.size > 1024 * 1024) {
      toast('Glossary JSON file is too large (max 1 MB).', 'error');
      return;
    }
    let parsed;
    try {
      const text = await file.text();
      parsed = JSON.parse(text);
    } catch (e) {
      toast('Invalid JSON file. Please choose a valid glossary export.', 'error');
      return;
    }
    const terms = Array.isArray(parsed) ? parsed : Array.isArray(parsed && parsed.terms) ? parsed.terms : null;
    if (!terms) {
      toast('JSON must be an array of terms or an object with a "terms" array.', 'error');
      return;
    }
    if (terms.length === 0) {
      toast('The glossary file contains no terms.', 'error');
      return;
    }
    if (terms.length > 5000) {
      toast('Import is limited to 5000 terms per file.', 'error');
      return;
    }

    const ok = await confirmModal({
      title: 'Import glossary JSON?',
      message: `Import ${formatNumber(terms.length)} terms from "${file.name}"? Terms with a matching English term will be updated; new terms will be added.`,
      confirmText: 'Import terms',
      danger: false,
    });
    if (!ok) return;

    try {
      const result = await api.post('/glossary/import', { terms });
      toast(`Glossary imported: ${result.added} added, ${result.updated} updated, ${result.skipped} skipped.`, 'success', 5000);
      await loadGlossary(ctx);
    } catch (err) {
      if (err && err.status === 401) return;
      toast((err && err.message) || 'Could not import the glossary.', 'error');
    }
  });

  await loadGlossary(ctx);
}
