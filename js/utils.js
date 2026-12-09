/* ═══════════════════════════════════════════════════════
   NOVA Support Pool — Utilities
   ═══════════════════════════════════════════════════════ */

// ── DOM helpers ──────────────────────────────────────────
export const ge  = id => document.getElementById(id);
export const qs  = (sel, ctx = document) => ctx.querySelector(sel);
export const qsa = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];

export function st(id, val) {
  const el = ge(id);
  if (el) el.textContent = val;
}

export function setHTML(id, html) {
  const el = ge(id);
  if (el) el.innerHTML = html;
}

// ── String helpers ───────────────────────────────────────
export function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function slugify(str) {
  return String(str).toLowerCase().trim().replace(/\s+/g, '-').replace(/[^\w-]/g, '');
}

export function capitalize(str) {
  return str ? str[0].toUpperCase() + str.slice(1) : '';
}

export function initials(name) {
  return (name || '?').slice(0, 2).toUpperCase();
}

// ── Time helpers ─────────────────────────────────────────
export function formatTime(ms) {
  if (ms <= 0) return '00:00:00';
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;
}

export function timeAgo(ts, lang = 'de') {
  const diff = Date.now() - (ts || 0);
  const mins = Math.floor(diff / 60000);
  const hrs  = Math.floor(mins / 60);
  const days = Math.floor(hrs / 24);
  const L = {
    de: ['gerade eben', m=>`vor ${m} Min`,   h=>`vor ${h} Std`,    d=>`vor ${d} Tagen`],
    en: ['just now',    m=>`${m}m ago`,       h=>`${h}h ago`,       d=>`${d}d ago`],
    id: ['baru saja',   m=>`${m} mnt lalu`,   h=>`${h} jam lalu`,   d=>`${d} hari lalu`],
    it: ['adesso',      m=>`${m} min fa`,      h=>`${h} ore fa`,     d=>`${d} giorni fa`],
    es: ['ahora',       m=>`hace ${m} min`,    h=>`hace ${h} h`,     d=>`hace ${d} días`],
    tr: ['şimdi',       m=>`${m} dk önce`,     h=>`${h} sa önce`,    d=>`${d} gün önce`],
    ar: ['الآن',        m=>`منذ ${m} دقيقة`,  h=>`منذ ${h} ساعة`,  d=>`منذ ${d} يوم`],
    zh: ['刚刚',        m=>`${m}分钟前`,       h=>`${h}小时前`,      d=>`${d}天前`],
    ja: ['たった今',    m=>`${m}分前`,         h=>`${h}時間前`,      d=>`${d}日前`],
    pl: ['przed chwilą',m=>`${m} min temu`,    h=>`${h} godz. temu`, d=>`${d} dni temu`],
  };
  const f = L[lang] || L.en;
  if (mins < 1)  return f[0];
  if (mins < 60) return f[1](mins);
  if (hrs  < 24) return f[2](hrs);
  return f[3](days);
}

export function fmtDate(ts) {
  return new Intl.DateTimeFormat(navigator.language, {
    day: 'numeric', month: 'numeric', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  }).format(new Date(ts));
}

// ── Clipboard ────────────────────────────────────────────
export async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      return true;
    } catch { return false; }
  }
}

// ── Haptic ───────────────────────────────────────────────
export function haptic(type = 'light') {
  if (!navigator.vibrate) return;
  const patterns = { light: [10], medium: [30], heavy: [60], success: [10, 50, 10] };
  navigator.vibrate(patterns[type] || patterns.light);
}

// ── Toast ────────────────────────────────────────────────
let _toastQueue = [];
let _toastTimer = null;

export function toast(msg, type = '', duration = 2800) {
  const container = ge('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = 'toast' + (type ? ` toast--${type}` : '');
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => {
    el.classList.add('removing');
    el.addEventListener('animationend', () => el.remove(), { once: true });
  }, duration);
}

// ── Ripple effect ─────────────────────────────────────────
export function addRipple(el, e) {
  const rect = el.getBoundingClientRect();
  const size = Math.max(rect.width, rect.height) * 2;
  const x = (e.clientX - rect.left) - size / 2;
  const y = (e.clientY - rect.top)  - size / 2;
  const rpl = document.createElement('span');
  rpl.className = 'ripple';
  rpl.style.cssText = `width:${size}px;height:${size}px;left:${x}px;top:${y}px`;
  el.appendChild(rpl);
  rpl.addEventListener('animationend', () => rpl.remove(), { once: true });
}

// ── Debounce / Throttle ───────────────────────────────────
export function debounce(fn, ms = 300) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

export function throttle(fn, ms = 100) {
  let last = 0;
  return (...args) => {
    const now = Date.now();
    if (now - last < ms) return;
    last = now; fn(...args);
  };
}

// ── Firebase key encoding ─────────────────────────────────
export function fbEnc(str) {
  if (!str) return '';
  return String(str)
    .replace(/\./g, '%2E')
    .replace(/\$/g, '%24')
    .replace(/#/g, '%23')
    .replace(/\[/g, '%5B')
    .replace(/\]/g, '%5D')
    .replace(/\//g, '%2F');
}

export function fbDec(key) {
  if (!key) return '';
  try { return decodeURIComponent(String(key)); } catch { return String(key); }
}

// ── Avatar image compression ─────────────────────────────
export async function compressImage(file, maxSide = 200, quality = 0.80) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      // Center-crop to square, then scale to maxSide × maxSide
      const side = Math.min(img.width, img.height);
      const sx = (img.width - side) / 2;
      const sy = (img.height - side) / 2;
      const c = document.createElement('canvas');
      c.width = c.height = maxSide;
      c.getContext('2d').drawImage(img, sx, sy, side, side, 0, 0, maxSide, maxSide);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Image load failed')); };
    img.src = url;
  });
}

// ── Avatar HTML helper ────────────────────────────────────
// member: the member's data object (may have .avatar, .name)
export function avatarHtml(key, member, { size = 40, style = '' } = {}) {
  const img     = member?.avatar;
  const name    = member?.name || fbDec(key) || '?';
  const initial = name.slice(0, 2).toUpperCase();
  const baseStyle = `width:${size}px;height:${size}px;border-radius:50%;flex-shrink:0;overflow:hidden;${style}`;
  if (img) {
    return `<img src="${img}" alt="${initial}" style="${baseStyle};object-fit:cover;display:block">`;
  }
  const grad = avatarGradient(key);
  const fs = Math.floor(size * 0.37);
  return `<div style="background:${grad};${baseStyle};display:flex;align-items:center;justify-content:center;font-size:${fs}px;font-weight:700;color:#fff">${initial}</div>`;
}

// ── Gradient avatar color ─────────────────────────────────
const AVATAR_GRADIENTS = [
  'linear-gradient(135deg, #7c3aed 0%, #06b6d4 100%)',
  'linear-gradient(135deg, #10b981 0%, #06b6d4 100%)',
  'linear-gradient(135deg, #f59e0b 0%, #ef4444 100%)',
  'linear-gradient(135deg, #8b5cf6 0%, #ec4899 100%)',
  'linear-gradient(135deg, #06b6d4 0%, #10b981 100%)',
  'linear-gradient(135deg, #f97316 0%, #f59e0b 100%)',
];
export function avatarGradient(name) {
  let hash = 0;
  for (const c of (name || '')) hash = (hash * 31 + c.charCodeAt(0)) & 0xffffffff;
  return AVATAR_GRADIENTS[Math.abs(hash) % AVATAR_GRADIENTS.length];
}

// ── Count-up animation ─────────────────────────────────────
export function countUp(el, from, to, duration = 600) {
  if (!el) return;
  const start = performance.now();
  const diff = to - from;
  function step(now) {
    const p = Math.min((now - start) / duration, 1);
    el.textContent = Math.round(from + diff * p);
    if (p < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

// ── Open URL (TikTok etc.) ────────────────────────────────
// Chrome iOS leaves an about:blank tab when window.open() is used
// programmatically. A real <a> click avoids this.
export function openUrl(url) {
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

// ── Safe JSON parse ───────────────────────────────────────
export function safeJSON(str, fallback = null) {
  try { return JSON.parse(str); } catch { return fallback; }
}

// ── Generate ID ───────────────────────────────────────────
export function uid(prefix = 'n') {
  return `${prefix}${Date.now()}_${(Math.random() * 99999 | 0)}`;
}

// ── WIB Weekly Reset helpers (UTC+7, reset on Friday 00:00) ──
const WIB_OFFSET_MS = 7 * 3600000;

export function getLastFridayWIB() {
  const nowWIB  = Date.now() + WIB_OFFSET_MS;
  const d       = new Date(nowWIB);
  const dow     = d.getUTCDay(); // 0=Sun … 5=Fri … 6=Sat
  const daysSinceFri = (dow + 7 - 5) % 7; // days since last Friday
  const midnightWIB  = nowWIB
    - daysSinceFri * 86400000
    - d.getUTCHours()   * 3600000
    - d.getUTCMinutes() * 60000
    - d.getUTCSeconds() * 1000
    - d.getUTCMilliseconds();
  return midnightWIB - WIB_OFFSET_MS; // back to UTC ms
}

export function getNextFridayWIB() {
  return getLastFridayWIB() + 7 * 86400000;
}

export function todayWIB() {
  return new Date(Date.now() + WIB_OFFSET_MS).toISOString().slice(0, 10);
}

export function getNextMidnightWIB() {
  const nowWIB = Date.now() + WIB_OFFSET_MS;
  const d = new Date(nowWIB);
  const msUntilMidnight =
    86400000
    - d.getUTCHours()   * 3600000
    - d.getUTCMinutes() * 60000
    - d.getUTCSeconds() * 1000
    - d.getUTCMilliseconds();
  return Date.now() + msUntilMidnight;
}

export function fmtCountdown(targetMs) {
  const diff = Math.max(0, targetMs - Date.now());
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  const s = Math.floor((diff % 60000) / 1000);
  if (h > 0) return `${h}Std ${String(m).padStart(2,'0')}Min`;
  if (m > 0) return `${m}Min ${String(s).padStart(2,'0')}Sek`;
  return `${s}Sek`;
}
