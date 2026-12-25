/*
 * KurdSub runtime configuration.
 * Values come from <meta name="undertone-*"> tags, which scripts/build.mjs
 * fills in from environment variables (.env). No secrets belong here.
 */
(function () {
  'use strict';

  function readMeta(name) {
    const el = document.querySelector('meta[name="' + name + '"]');
    return el ? (el.getAttribute('content') || '').trim() : '';
  }

  const apiUrlRaw = readMeta('undertone-api-url');
  const siteUrlRaw = readMeta('undertone-site-url') || window.location.origin;
  const maxFileSizeMb = Number(readMeta('undertone-max-file-mb')) || 500;
  const requestTimeoutMs = Number(readMeta('undertone-request-timeout-ms')) || 30000;

  window.UNDERTONE_CONFIG = Object.freeze({
    apiUrl: apiUrlRaw.replace(/\/+$/, ''),
    siteUrl: String(siteUrlRaw).replace(/\/+$/, ''),
    maxFileSizeMb: maxFileSizeMb,
    requestTimeoutMs: requestTimeoutMs,
  });
})();
