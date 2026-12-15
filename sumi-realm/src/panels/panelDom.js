/**
 * sumi-realm/src/panels/panelDom.js
 * Shared safe DOM & formatting primitives for Task 8/9 gameplay panels.
 * Strictly zero innerHTML interpolation, zero top-level DOM access, zero external imports.
 */

import { DEFAULT_CDN_BASE, resolveRealmSpriteUrl } from '../mapEngine.js';

/**
 * Resolves the active CDN origin (`window.__SUMI_REALM_CDN_BASE__` or `https://cdn.thodong.com`).
 */
export function resolveActiveCdnBase() {
  if (typeof window !== 'undefined' && window.__SUMI_REALM_CDN_BASE__) {
    return String(window.__SUMI_REALM_CDN_BASE__).trim().replace(/\/+$/, '');
  }
  return DEFAULT_CDN_BASE;
}

/**
 * Resolves the active manifest map (`window.__SUMI_REALM_MANIFEST_MAP__` when provided).
 */
export function resolveActiveManifestMap() {
  if (
    typeof window !== 'undefined'
    && window.__SUMI_REALM_MANIFEST_MAP__
    && typeof window.__SUMI_REALM_MANIFEST_MAP__ === 'object'
  ) {
    return window.__SUMI_REALM_MANIFEST_MAP__;
  }
  return null;
}

/**
 * Formats integer / decimal numbers cleanly with Vietnamese grouping.
 */
export function formatViNumber(value, maxDecimals = 0) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('vi-VN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
}

/**
 * Formats a compact countdown duration from milliseconds.
 */
export function formatDurationMs(ms) {
  const totalSec = Math.max(0, Math.floor(Number(ms || 0) / 1000));
  if (totalSec === 0) return 'Sẵn sàng';
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  if (days > 0) return `${days}d ${String(hours).padStart(2, '0')}g`;
  if (hours > 0) return `${hours}g ${String(mins).padStart(2, '0')}p`;
  return `${Math.max(1, mins)} phút`;
}

/**
 * Safe DOM element builder using textContent and explicit attributes only.
 */
export function el(tagName, attrs = null, ...children) {
  if (typeof document === 'undefined') {
    throw new Error('DOM_UNAVAILABLE: panel DOM helpers require a browser document');
  }
  const node = document.createElement(tagName);
  if (attrs && typeof attrs === 'object') {
    for (const [key, val] of Object.entries(attrs)) {
      if (val === undefined || val === null || (val === false && !/^aria[A-Z]/.test(key))) continue;
      if (key === 'className') {
        node.className = String(val);
      } else if (key === 'text') {
        node.textContent = String(val);
      } else if (key === 'hidden') {
        node.hidden = Boolean(val);
      } else if (key === 'disabled') {
        node.disabled = Boolean(val);
      } else if (key === 'checked') {
        node.checked = Boolean(val);
      } else if (key === 'value') {
        node.value = String(val);
      } else if (key === 'type' && (tagName === 'button' || tagName === 'input')) {
        node.type = String(val);
        node.setAttribute('type', String(val));
      } else if (key === 'dataset' && typeof val === 'object') {
        for (const [dk, dv] of Object.entries(val)) {
          if (dv !== undefined && dv !== null) {
            node.setAttribute(`data-${dk.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`, String(dv));
          }
        }
      } else if (key.startsWith('on') && typeof val === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), val);
      } else if (/^aria[A-Z]/.test(key)) {
        const ariaAttr = key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
        node.setAttribute(ariaAttr, String(val));
      } else {
        node.setAttribute(key, val === true ? '' : String(val));
      }
    }
  }
  appendChildren(node, children);
  return node;
}

function appendChildren(parent, children) {
  for (const child of children) {
    if (child === undefined || child === null || child === false) continue;
    if (Array.isArray(child)) {
      appendChildren(parent, child);
    } else if (typeof child === 'string' || typeof child === 'number') {
      if (typeof document.createTextNode === 'function') {
        parent.appendChild(document.createTextNode(String(child)));
      } else {
        const span = document.createElement('span');
        span.textContent = String(child);
        parent.appendChild(span);
      }
    } else {
      parent.appendChild(child);
    }
  }
}

function flattenChildren(nodes, out = []) {
  for (const child of nodes) {
    if (child === undefined || child === null || child === false) continue;
    if (Array.isArray(child)) {
      flattenChildren(child, out);
    } else {
      out.push(child);
    }
  }
  return out;
}

/**
 * Safely replaces all children on a parent element while stripping null/undefined/false
 * (native DOM replaceChildren(null) inserts a literal "null" text node).
 */
export function setChildren(parent, ...nodes) {
  if (!parent) return;
  const clean = flattenChildren(nodes);
  parent.replaceChildren(...clean);
}

/**
 * Updates a status pill badge node's label and semantic tone class in place.
 */
export function setStatusBadge(badgeEl, text, tone = 'neutral') {
  if (!badgeEl) return;
  badgeEl.textContent = String(text ?? '');
  badgeEl.className = `status-tag${tone && tone !== 'neutral' ? ` status-tag--${tone}` : ''} tnum`;
}

/**
 * Builds an onerror-safe framed Codex WebP thumbnail (`<span class="sprite-thumb"><img ...></span>`).
 */
export function makeSpriteThumb(codexId, altText = '', opts = {}) {
  const size = Math.max(14, Math.min(96, Math.round(Number(opts?.size) || 32)));
  const src = resolveRealmSpriteUrl(
    codexId,
    opts?.cdnBase || resolveActiveCdnBase(),
    opts?.manifestMap ?? resolveActiveManifestMap(),
  );
  if (!src) return null;

  const extraClass = opts?.className ? ` ${String(opts.className).trim()}` : '';
  let wrap = null;
  let img = null;
  let failedSync = false;
  img = el('img', {
    alt: String(altText || codexId || 'Biểu tượng Vạn Giới'),
    width: String(size),
    height: String(size),
    loading: 'lazy',
    decoding: 'async',
    onError: (ev) => {
      failedSync = true;
      const target = ev?.currentTarget || ev?.target || img;
      if (target) target.hidden = true;
      if (wrap?.classList) wrap.classList.add('is-fallback');
    },
    src,
  });
  if (failedSync) img.hidden = true;
  wrap = el(
    'span',
    {
      className: `sprite-thumb${extraClass}${failedSync ? ' is-fallback' : ''}`,
      style: `--thumb-size: ${size}px`,
    },
    img,
  );
  return wrap;
}

/**
 * Builds a hairline panel section card with optional eyebrow, thumbnail, and header pill.
 */
export function makePanelCard({ eyebrow = '', title = '', badgeText = '', badgeTone = 'neutral', badgeNode = null, iconNode = null, className = '' } = {}, ...bodyNodes) {
  const headCopy = el(
    'div',
    { className: 'panel-card-head-copy' },
    eyebrow ? el('span', { className: 'eyebrow', text: eyebrow }) : null,
    title ? el('h3', { className: 'panel-card-title', text: title }) : null,
  );
  const headLeft = iconNode
    ? el('div', { className: 'panel-card-head-main' }, iconNode, headCopy)
    : headCopy;
  const badge = badgeNode || (badgeText
    ? el('span', { className: `status-tag${badgeTone !== 'neutral' ? ` status-tag--${badgeTone}` : ''} tnum`, text: badgeText })
    : null);
  const header = (eyebrow || title || badge || iconNode)
    ? el('div', { className: 'panel-card-head' }, headLeft, badge)
    : null;
  return el('section', { className: `panel-card hairline-ring${className ? ` ${className}` : ''}` }, header, ...bodyNodes);
}

/**
 * Renders a concise metric tile with tabular numerals.
 */
export function makeMetricTile(label, value, tone = '') {
  return el(
    'div',
    { className: `metric-box${tone ? ` metric-box--${tone}` : ''}` },
    el('span', { className: 'metric-box-label', text: label }),
    el('strong', { className: 'metric-box-val tnum', text: String(value) }),
  );
}

/**
 * Renders a dismissible inline status notice inside a panel.
 */
export function makeNoticeBanner(message, tone = 'neutral') {
  return el(
    'div',
    { className: `panel-notice panel-notice--${tone}` },
    el('span', { text: message }),
  );
}
