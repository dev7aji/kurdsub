/* KurdSub Admin — dependency-free SVG charts */
import { escapeHtml, formatNumber, formatDateShort } from './ui.js';

let chartSeq = 0;
function nextId(prefix) {
  chartSeq += 1;
  return `${prefix}-${chartSeq}`;
}

function niceMax(value) {
  const max = Math.max(1, Number(value) || 0);
  return Math.max(4, Math.ceil(max / 4) * 4);
}

export function renderBarChart(container, data, options = {}) {
  if (!container) return;
  const {
    labelKey = 'date',
    valueKey = 'count',
    color = '#1D5EF2',
    height = 230,
    unit = 'uploads',
    labelFormatter = formatDateShort,
  } = options;

  if (!Array.isArray(data) || data.length === 0) {
    container.innerHTML = `<div class="admin-chart-empty">No data available yet.</div>`;
    return;
  }

  const width = 660;
  const padL = 34;
  const padR = 10;
  const padT = 14;
  const padB = 30;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const values = data.map((d) => Number(d[valueKey]) || 0);
  const maxVal = niceMax(Math.max(...values));
  const gradientId = nextId('adm-bar');
  const slot = plotW / data.length;
  const barW = Math.max(6, Math.min(26, slot * 0.56));

  const gridLines = [0, 0.25, 0.5, 0.75, 1].map((frac) => {
    const y = padT + plotH - frac * plotH;
    const label = Math.round(maxVal * frac);
    return `
      <line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="${frac === 0 ? '#CBD5E1' : '#E9EFFB'}" stroke-width="1" />
      <text x="${padL - 8}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-family="Inter, sans-serif" font-size="10" fill="#64748B">${label}</text>`;
  }).join('');

  const labelEvery = data.length > 9 ? 2 : 1;
  const bars = data.map((d, i) => {
    const value = Number(d[valueKey]) || 0;
    const barH = Math.max(value > 0 ? 2 : 0, (value / maxVal) * plotH);
    const x = padL + i * slot + (slot - barW) / 2;
    const y = padT + plotH - barH;
    const label = labelFormatter(d[labelKey]);
    const showLabel = i % labelEvery === 0 || i === data.length - 1;
    return `
      <g>
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="5" fill="url(#${gradientId})">
          <title>${escapeHtml(label)}: ${formatNumber(value)} ${escapeHtml(unit)}</title>
        </rect>
        ${showLabel ? `<text x="${(x + barW / 2).toFixed(1)}" y="${height - 10}" text-anchor="middle" font-family="Inter, sans-serif" font-size="10" fill="#64748B">${escapeHtml(label)}</text>` : ''}
      </g>`;
  }).join('');

  container.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Daily uploads bar chart" preserveAspectRatio="xMidYMid meet">
      <defs>
        <linearGradient id="${gradientId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="${color}" />
          <stop offset="1" stop-color="${color}" stop-opacity="0.55" />
        </linearGradient>
      </defs>
      ${gridLines}
      ${bars}
    </svg>`;
}

export function renderLineChart(container, data, options = {}) {
  if (!container) return;
  const {
    labelKey = 'date',
    valueKey = 'count',
    color = '#059669',
    height = 230,
    unit = 'active trials',
    labelFormatter = formatDateShort,
  } = options;

  if (!Array.isArray(data) || data.length === 0) {
    container.innerHTML = `<div class="admin-chart-empty">No data available yet.</div>`;
    return;
  }

  const width = 660;
  const padL = 34;
  const padR = 16;
  const padT = 16;
  const padB = 30;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const values = data.map((d) => Number(d[valueKey]) || 0);
  const maxVal = niceMax(Math.max(...values));
  const gradientId = nextId('adm-area');
  const stepX = data.length > 1 ? plotW / (data.length - 1) : 0;

  const points = data.map((d, i) => {
    const value = Number(d[valueKey]) || 0;
    const x = padL + i * stepX;
    const y = padT + plotH - (value / maxVal) * plotH;
    return { x, y, value, label: labelFormatter(d[labelKey]), raw: d[labelKey] };
  });

  const linePoints = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath = `M ${points[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${points.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' L ')} L ${points[points.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

  const gridLines = [0, 0.25, 0.5, 0.75, 1].map((frac) => {
    const y = padT + plotH - frac * plotH;
    return `
      <line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="${frac === 0 ? '#CBD5E1' : '#E9EFFB'}" stroke-width="1" />
      <text x="${padL - 8}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-family="Inter, sans-serif" font-size="10" fill="#64748B">${Math.round(maxVal * frac)}</text>`;
  }).join('');

  const labelEvery = data.length > 9 ? 2 : 1;
  const labels = points.map((p, i) => {
    if (!(i % labelEvery === 0 || i === points.length - 1)) return '';
    return `<text x="${p.x.toFixed(1)}" y="${height - 10}" text-anchor="middle" font-family="Inter, sans-serif" font-size="10" fill="#64748B">${escapeHtml(p.label)}</text>`;
  }).join('');

  const dots = points.map((p) => `
    <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.5" fill="#FFFFFF" stroke="${color}" stroke-width="2">
      <title>${escapeHtml(p.label)}: ${formatNumber(p.value)} ${escapeHtml(unit)}</title>
    </circle>`).join('');

  container.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Active trials line chart" preserveAspectRatio="xMidYMid meet">
      <defs>
        <linearGradient id="${gradientId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="${color}" stop-opacity="0.28" />
          <stop offset="1" stop-color="${color}" stop-opacity="0.02" />
        </linearGradient>
      </defs>
      ${gridLines}
      <path d="${areaPath}" fill="url(#${gradientId})" />
      <polyline points="${linePoints}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" />
      ${dots}
      ${labels}
    </svg>`;
}

export function renderExportBreakdown(container, exportFormats) {
  if (!container) return;
  const entries = [
    { key: 'srt', label: '.SRT — SubRip', color: '#1D5EF2' },
    { key: 'vtt', label: '.VTT — WebVTT', color: '#38BDF8' },
    { key: 'txt', label: '.TXT — Script', color: '#059669' },
    { key: 'json', label: '.JSON — Segments', color: '#D97706' },
    { key: 'mp4', label: '.MP4 — Burned-in Video', color: '#7C3AED' },
  ].map((e) => ({ ...e, value: Number(exportFormats && exportFormats[e.key]) || 0 }));

  const total = entries.reduce((sum, e) => sum + e.value, 0);
  if (total <= 0) {
    container.innerHTML = `<div class="admin-chart-empty">No exports recorded yet.</div>`;
    return;
  }

  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  const segments = entries.filter((e) => e.value > 0).map((e) => {
    const fraction = e.value / total;
    const dash = fraction * circumference;
    const seg = `
      <circle cx="80" cy="80" r="${radius}" fill="none" stroke="${e.color}" stroke-width="20"
        stroke-dasharray="${dash.toFixed(2)} ${(circumference - dash).toFixed(2)}"
        stroke-dashoffset="${(-offset).toFixed(2)}"
        transform="rotate(-90 80 80)">
        <title>${escapeHtml(e.label)}: ${formatNumber(e.value)} exports (${(fraction * 100).toFixed(1)}%)</title>
      </circle>`;
    offset += dash;
    return seg;
  }).join('');

  const legend = entries.map((e) => {
    const pct = total > 0 ? ((e.value / total) * 100).toFixed(1) : '0.0';
    return `
      <li class="admin-export-row">
        <span class="admin-export-label"><span class="admin-export-swatch" style="background:${e.color}"></span>${escapeHtml(e.label)}</span>
        <span class="admin-export-value">${formatNumber(e.value)} · ${pct}%</span>
      </li>`;
  }).join('');

  container.innerHTML = `
    <div class="admin-export-wrap">
      <svg class="admin-donut" viewBox="0 0 160 160" role="img" aria-label="Export format breakdown donut chart">
        <circle cx="80" cy="80" r="${radius}" fill="none" stroke="#E9F0FB" stroke-width="20"></circle>
        ${segments}
        <text x="80" y="76" text-anchor="middle" font-family="Inter, sans-serif" font-size="22" font-weight="700" fill="#0B1221">${formatNumber(total)}</text>
        <text x="80" y="94" text-anchor="middle" font-family="Inter, sans-serif" font-size="10" font-weight="600" fill="#52627E">TOTAL EXPORTS</text>
      </svg>
      <ul class="admin-export-legend">${legend}</ul>
    </div>`;
}
