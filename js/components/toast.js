/* ═══════════════════════════════════════════════════════
   NOVA Support Pool — Toast Notifications
   ═══════════════════════════════════════════════════════ */

let _container = null;

function getContainer() {
  if (!_container) {
    _container = document.createElement('div');
    _container.id = 'toast-container';
    _container.style.cssText = `
      position:fixed;bottom:calc(var(--nav-height,64px) + 16px);left:50%;
      transform:translateX(-50%);z-index:var(--z-toast,9000);
      display:flex;flex-direction:column;gap:8px;align-items:center;
      pointer-events:none;width:min(360px,90vw);
    `;
    document.body.appendChild(_container);
  }
  return _container;
}

const ICONS = {
  success: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>`,
  error:   `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  warning: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
  info:    `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`,
};

const COLORS = {
  success: 'var(--success)',
  error:   'var(--danger)',
  warning: '#f59e0b',
  info:    'var(--accent-primary)',
  '':      'var(--accent-primary)',
};

/**
 * Show a toast notification.
 * @param {string} msg
 * @param {string} type - 'success' | 'error' | 'warning' | 'info' | ''
 * @param {number} duration - ms
 */
export function toast(msg, type = '', duration = 2800) {
  const container = getContainer();
  const color = COLORS[type] || COLORS[''];
  const icon  = ICONS[type] || '';

  const el = document.createElement('div');
  el.style.cssText = `
    display:flex;align-items:center;gap:10px;padding:12px 18px;
    background:rgba(14,12,8,0.92);
    border:1px solid ${color}44;border-left:3px solid ${color};
    border-radius:12px;backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);
    color:rgba(255,255,255,0.92);font-size:14px;line-height:1.4;
    box-shadow:0 8px 24px rgba(0,0,0,0.5);pointer-events:auto;
    opacity:0;transform:translateY(12px) scale(0.95);
    transition:opacity 0.25s ease,transform 0.25s ease;
    max-width:100%;word-break:break-word;
  `;
  el.innerHTML = `
    ${icon ? `<span style="color:${color};flex-shrink:0">${icon}</span>` : ''}
    <span>${msg}</span>
  `;

  container.appendChild(el);

  requestAnimationFrame(() => {
    el.style.opacity = '1';
    el.style.transform = 'translateY(0) scale(1)';
  });

  const dismiss = () => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px) scale(0.95)';
    el.addEventListener('transitionend', () => el.remove(), { once: true });
  };

  const timer = setTimeout(dismiss, duration);
  el.addEventListener('click', () => { clearTimeout(timer); dismiss(); });
}

export function toastSuccess(msg, dur) { toast(msg, 'success', dur); }
export function toastError(msg, dur)   { toast(msg, 'error',   dur); }
export function toastInfo(msg, dur)    { toast(msg, 'info',    dur); }

// ── Deadlock Toast — schlanke Gold-Pille, schwebend von oben ──────
let _dlEl    = null;
let _dlTimer = null;

function _dlCont() {
  let c = document.getElementById('ts-deadlock');
  if (!c) {
    c = document.createElement('div');
    c.id = 'ts-deadlock';
    c.style.cssText = `
      position:fixed;top:calc(env(safe-area-inset-top,0px) + 72px);
      left:16px;right:16px;
      z-index:9999;pointer-events:none;
      display:flex;justify-content:center;
    `;
    document.body.appendChild(c);
  }
  return c;
}

export function toastDeadlock(msg, duration = 5000) {
  if (_dlEl) {
    clearTimeout(_dlTimer);
    _dlTimer = setTimeout(_dlDismiss, duration);
    return;
  }

  // Highlight time values in gold
  const goldMsg = msg.replace(
    /(\d+Std(?:\s+\d+Min)?(?:\s+\d+Sek)?|\d+Min(?:\s+\d+Sek)?|\d+Sek)/g,
    '<span style="color:#D4AF37;font-weight:800;letter-spacing:-0.3px;margin-left:3px">$1</span>'
  );

  const el = document.createElement('div');
  el.style.cssText = `
    display:inline-flex;align-items:center;padding:10px 22px;
    background:rgba(10,9,4,0.92);
    border:1px solid rgba(212,175,55,0.45);
    border-radius:999px;
    backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);
    box-shadow:0 4px 20px rgba(0,0,0,0.5),inset 0 0 12px rgba(212,175,55,0.04);
    color:rgba(255,255,255,0.88);font-size:13.5px;line-height:1.35;font-weight:500;
    text-align:center;pointer-events:auto;max-width:100%;
    transform:translateY(-80px);opacity:0;
    transition:transform 0.35s cubic-bezier(.22,.68,0,1.2),opacity 0.28s ease;
  `;
  el.innerHTML = goldMsg;
  _dlEl = el;
  _dlCont().appendChild(el);

  requestAnimationFrame(() => {
    el.style.transform = 'translateY(0)';
    el.style.opacity   = '1';
  });
  _dlTimer = setTimeout(_dlDismiss, duration);
  el.addEventListener('click', () => { clearTimeout(_dlTimer); _dlDismiss(); });
}

function _dlDismiss() {
  if (!_dlEl) return;
  const el = _dlEl;
  _dlEl = null;
  el.style.transition = 'transform 0.25s ease-in,opacity 0.25s ease-in';
  el.style.transform  = 'translateY(-80px)';
  el.style.opacity    = '0';
  el.addEventListener('transitionend', () => el.remove(), { once: true });
}

// ── Support Toast — Glassmorphism-Gold, fährt von oben ein ────
let _sEl    = null;
let _sCount = 0;
let _sTimer = null;

function _sCont() {
  let c = document.getElementById('ts-support');
  if (!c) {
    c = document.createElement('div');
    c.id = 'ts-support';
    c.style.cssText = `
      position:fixed;top:env(safe-area-inset-top,20px);left:50%;
      transform:translateX(-50%);z-index:9999;
      pointer-events:none;display:flex;flex-direction:column;align-items:center;
    `;
    document.body.appendChild(c);
  }
  return c;
}

export function toastSupport(msg) {
  _sCount++;

  if (_sEl) {
    let badge = _sEl.querySelector('[data-sc]');
    if (!badge) {
      badge = document.createElement('span');
      badge.dataset.sc = '';
      badge.style.cssText = 'color:#D4AF37;font-weight:700;margin-left:2px';
      _sEl.appendChild(badge);
    }
    badge.textContent = `×${_sCount}`;
    clearTimeout(_sTimer);
    _sTimer = setTimeout(_sDismiss, 2000);
    return;
  }

  const el = document.createElement('div');
  el.style.cssText = `
    display:flex;align-items:center;gap:8px;padding:10px 22px;
    background:rgba(20,20,20,0.88);
    border:1px solid #D4AF37;border-radius:999px;
    backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);
    color:#fff;font-size:14px;font-weight:500;white-space:nowrap;
    pointer-events:none;
    transform:translateY(-72px);opacity:0;
    transition:transform 0.3s cubic-bezier(.22,.68,0,1.2),opacity 0.25s ease;
  `;
  el.innerHTML = `<span style="font-size:15px">⚡</span><span>${msg}</span>`;
  _sEl = el;
  _sCont().appendChild(el);

  requestAnimationFrame(() => {
    el.style.transform = 'translateY(0)';
    el.style.opacity   = '1';
  });
  _sTimer = setTimeout(_sDismiss, 2000);
}

function _sDismiss() {
  if (!_sEl) return;
  const el = _sEl;
  _sEl = null; _sCount = 0;
  el.style.transition = 'transform 0.25s ease-in,opacity 0.25s ease-in';
  el.style.transform  = 'translateY(-72px)';
  el.style.opacity    = '0';
  el.addEventListener('transitionend', () => el.remove(), { once: true });
}
