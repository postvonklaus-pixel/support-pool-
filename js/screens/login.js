/* ═══════════════════════════════════════════════════════
   NOVA Support Pool — Login Screen · Obsidian Minimal
   ═══════════════════════════════════════════════════════ */

import { state, subscribe }   from '../state.js';
import { t, setLang }         from '../i18n.js?v=20261215g';
import { on }                 from '../events.js';
import { ge, haptic, fbEnc, fbDec, copyToClipboard } from '../utils.js';
import { toast }              from '../components/toast.js';
import { writeDB }            from '../firebase.js';
import { handlePinKey, handlePinDel, initPinPad, resetPin, shakePin } from '../components/pinpad.js';
import { addNotif } from '../features/notifications.js';

const LANG_LIST = ['de','en','id','it','es','tr','ar','zh','ja','pl'];

const _LANG_META = {
  de: { flag: '🇩🇪', name: 'Deutsch',         tz: 'Europe/Berlin'   },
  en: { flag: '🇬🇧', name: 'English',          tz: null              },
  id: { flag: '🇮🇩', name: 'Bahasa Indonesia', tz: 'Asia/Jakarta'    },
  it: { flag: '🇮🇹', name: 'Italiano',         tz: 'Europe/Rome'     },
  es: { flag: '🇪🇸', name: 'Español',          tz: 'Europe/Madrid'   },
  tr: { flag: '🇹🇷', name: 'Türkçe',           tz: 'Europe/Istanbul' },
  ar: { flag: '🇸🇦', name: 'العربية',          tz: 'Asia/Riyadh'     },
  zh: { flag: '🇨🇳', name: '中文',             tz: 'Asia/Shanghai'   },
  ja: { flag: '🇯🇵', name: '日本語',           tz: 'Asia/Tokyo'      },
  pl: { flag: '🇵🇱', name: 'Polski',           tz: 'Europe/Warsaw'   },
};

const _EN_ZONES = [
  { flag: '🇬🇧', city: 'London',      tz: 'Europe/London'       },
  { flag: '🇺🇸', city: 'New York',    tz: 'America/New_York'    },
  { flag: '🇺🇸', city: 'Los Angeles', tz: 'America/Los_Angeles' },
];

const _LANG_LEGEND = {
  de: '🟢 Gute Support-Zeit · 🟡 Übergang · 🔴 Nacht (eher wenig Aktivität)',
  en: '🟢 Good support time · 🟡 Transition · 🔴 Night (less active)',
  id: '🟢 Waktu support baik · 🟡 Transisi · 🔴 Malam (kurang aktif)',
  it: '🟢 Buon momento · 🟡 Transizione · 🔴 Notte (meno attivo)',
  es: '🟢 Buena hora de support · 🟡 Transición · 🔴 Noche (menos activo)',
  tr: '🟢 İyi destek zamanı · 🟡 Geçiş · 🔴 Gece (az aktif)',
  ar: '🟢 وقت مناسب · 🟡 انتقال · 🔴 ليل (أقل نشاطاً)',
  zh: '🟢 活跃时段 · 🟡 过渡 · 🔴 夜间（较少活跃）',
  ja: '🟢 活発な時間 · 🟡 移行中 · 🔴 夜間（活動少）',
  pl: '🟢 Dobry czas wsparcia · 🟡 Przejście · 🔴 Noc (mała aktywność)',
};

const _YOU_LABEL = {
  de:'Du', en:'You', id:'Kamu', it:'Tu', es:'Tú',
  tr:'Sen', ar:'أنت', zh:'你', ja:'あなた', pl:'Ty',
};

let _step          = 'name';
let _username      = '';
let _pendingVal    = null;
let _unsubDB       = null;
let _timeoutId     = null;
let _statsAnimated = false;
let _langTimerId   = null;
let _langTouchAC   = null;

// ── Main render ───────────────────────────────────────
export function render() {
  _cleanup();
  _statsAnimated = false;
  _updateLangBtn();
  _updateTexts();
  _renderLoginBroadcast();
  _setupHandlers();
  _reset();
  _watchDB();
}

// ── DB-ready gate ─────────────────────────────────────
function _isDBReady() {
  return Object.keys(state.db.members || {}).length > 0;
}

function _watchDB() {
  _setLoginReady('loading');

  if (_isDBReady()) {
    _renderStats();
    _renderLoginBroadcast();
    _setLoginReady(true);
    return;
  }

  _unsubDB = subscribe((change) => {
    if (change.path === 'db' && _isDBReady()) {
      const queued = _pendingVal;
      _cleanup();
      _setLoginReady(true);
      _renderStats();
      _renderLoginBroadcast();
      if (queued) {
        const input = ge('login-name-input');
        if (input) input.value = queued;
        _pendingVal = queued;
        _handleNameSubmit();
      }
    }
  });

  // Stage 1 at 8s: warn but keep trying (subscribe still active)
  _timeoutId = setTimeout(() => {
    if (!_isDBReady()) {
      import('../components/toast.js').then(m =>
        m.toast(t('loginSlowConn') || '⚠️ Verbindung langsam – noch einen Moment…', 'warning', 12000)
      );
      // Stage 2 at 20s total: show error, clean up
      _timeoutId = setTimeout(() => {
        if (!_isDBReady()) {
          _cleanup();
          _setLoginReady('error');
        }
      }, 12000);
    }
  }, 8000);
}

function _setLoginReady(s) {
  const btn    = ge('login-btn');
  const label  = ge('login-btn-label');
  const loader = ge('login-loader');
  if (!btn) return;

  if (loader) loader.classList.toggle('hidden', s !== 'loading');

  if (s === true) {
    btn.disabled = false;
    btn.style.opacity = '';
    btn.classList.remove('login-btn--error');
    btn.onclick = null;
    if (!btn.dataset.action) btn.dataset.action = 'login:submit';
    if (label) label.textContent = t('loginBtnEnter') || t('loginBtn') || 'Pool betreten';
  } else if (s === 'loading') {
    btn.disabled = true;
    btn.style.opacity = '0.55';
    if (label) label.textContent = t('loginLoading') || '⟳ Verbinde...';
  } else {
    btn.disabled = false;
    btn.style.opacity = '';
    btn.classList.add('login-btn--error');
    if (label) label.textContent = t('loginNoConn') || '↺ Reload';
    btn.onclick = () => location.reload();
    btn.removeAttribute('data-action');
  }
}

function _cleanup() {
  if (_unsubDB)   { _unsubDB(); _unsubDB = null; }
  if (_timeoutId) { clearTimeout(_timeoutId); _timeoutId = null; }
  _stopLangTimer();
  _teardownLangTouchScrub();
  _pendingVal = null;
}

// ── Live stats (three stat tiles) ────────────────────
function _renderStats() {
  const members = state.db.members || {};
  const groups  = state.db.groups  || {};
  const videos  = state.db.videos  || {};

  const groupCount    = Object.keys(groups).length;
  const totalSupports = Object.values(members).reduce(
    (sum, m) => sum + (m.stats?.given || 0), 0
  ) + (state.db.archivedStats?.given || 0);
  const openVideos = Object.values(videos).filter(v => v.status === 'open').length;

  const _fmt = (n) => n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n);

  const gs = ge('login-stat-groups');   if (gs) gs.textContent = _fmt(groupCount);
  const ss = ge('login-stat-supports');
  const vs = ge('login-stat-videos');
  const _pulse = (el) => { if (!el) return; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); };
  if (!_statsAnimated && totalSupports > 0) {
    _statsAnimated = true;
    if (ss) { ss.textContent = '0'; setTimeout(() => _countUp(ss, totalSupports, 1600), 700); }
    if (vs) { vs.textContent = '0'; setTimeout(() => _countUp(vs, openVideos, 1000), 700); }
  } else if (_statsAnimated) {
    if (ss) { ss.textContent = totalSupports.toLocaleString('de-DE'); _pulse(ss); }
    if (vs) { vs.textContent = String(openVideos); _pulse(vs); }
  } else {
    if (ss) ss.textContent = totalSupports.toLocaleString('de-DE');
    if (vs) vs.textContent = String(openVideos);
  }

  const gl = ge('login-stat-groups-lbl');   if (gl) gl.textContent = t('statGroups')   || 'Gruppen';
  const sl = ge('login-stat-supports-lbl'); if (sl) sl.textContent = t('statSupports') || 'Supports';
  const vl = ge('login-stat-videos-lbl');   if (vl) vl.textContent = t('statVideos')   || 'Videos';

  const memberCount = Object.keys(members).length;
  const eyebrow = ge('login-eyebrow');
  if (eyebrow) {
    eyebrow.textContent = memberCount >= 3
      ? t('loginEyebrowLive') || 'DEIN POOL · LIVE'
      : t('loginEyebrowStart') || 'Dein Pool startet';
  }
}

// ── Update all i18n texts on the login screen ────────
function _updateTexts() {
  const set = (id, val) => { const e = ge(id); if (e) e.textContent = val; };

  set('login-subtitle',     t('loginSubtitle')     || 'SUPPORT POOL');
  const _strip = (s) => s.replace(/,\s*/g, ' ').replace(/\.$/,'').trim();
  set('login-h1', _strip(t('loginH1') || 'Willkommen Creator'));
  set('login-h2', _strip(t('loginH2') || 'Dein TikTok-Wachstum beginnt hier'));
  set('login-micro-instant',t('loginMicroInstant') || 'Sofort');
  set('login-micro-free',   t('loginMicroFree')    || 'Kostenlos');
  set('login-micro-secure', t('loginMicroSecure')  || 'Sicher');
  set('login-footer-privacy',t('loginFooterPrivacy')|| 'Datenschutz');

  const input = ge('login-name-input');
  if (input) input.placeholder = t('loginInputPlaceholder') || 'TikTok Username';

  const btnLabel = ge('login-btn-label');
  const btn      = ge('login-btn');
  if (btnLabel && btn && !btn.disabled) {
    btnLabel.textContent = t('loginBtnEnter') || t('loginBtn') || 'Pool betreten';
  }

  set('pin-label', t('pinLabel') || 'PIN eingeben');
  const pf = ge('pin-forgot-link');
  if (pf) pf.textContent = t('pinForgot') || 'PIN vergessen?';

  _renderStats();
}

// ── Broadcast banner ──────────────────────────────────
function _renderLoginBroadcast() {
  const el = ge('login-broadcast');
  if (!el) return;
  const settings = state.db.settings || {};
  const text   = settings.broadcast || '';
  const active = settings.broadcastActive;
  if (!text || !active) { el.classList.add('hidden'); return; }

  try {
    const hash = btoa(text).slice(0, 16);
    if (localStorage.getItem('sp_bc_dim') === hash) { el.classList.add('hidden'); return; }
  } catch {}

  el.classList.remove('hidden');
  el.innerHTML = `
    <span class="login-bc__icon">📢</span>
    <span class="login-bc__text">${text.replace(/</g,'&lt;')}</span>
    <button class="login-bc__btn" id="login-bc-copy" aria-label="${t('broadcastCopy')}">📋</button>
    <button class="login-bc__btn login-bc__btn--close" id="login-bc-close" aria-label="✕">✕</button>
  `;

  ge('login-bc-copy')?.addEventListener('click', async () => {
    await copyToClipboard(text);
    import('../components/toast.js').then(m => m.toast(t('broadcastCopy'), 'success', 1500));
  });
  ge('login-bc-close')?.addEventListener('click', () => {
    try { localStorage.setItem('sp_bc_dim', btoa(text).slice(0, 16)); } catch {}
    el.classList.add('hidden');
    import('../components/toast.js').then(m => m.toast(t('broadcastDismissed'), 'info', 1800));
  });
}

// ── Language button & modal ───────────────────────────
function _updateLangBtn() {
  const btn = ge('login-lang-btn');
  if (!btn) return;
  const meta = _LANG_META[state.lang] || _LANG_META['de'];
  btn.textContent = `${meta.flag} ${state.lang.toUpperCase()} ▾`;
}

function _tzOffset(tz) {
  try {
    const p = new Intl.DateTimeFormat('en', { timeZoneName:'shortOffset', timeZone:tz })
      .formatToParts(new Date());
    return p.find(x => x.type === 'timeZoneName')?.value || '';
  } catch(e) { return ''; }
}

function _tzInfo(tz) {
  try {
    const parts = new Intl.DateTimeFormat('en', {
      hour:'2-digit', minute:'2-digit', hour12:false, timeZone:tz
    }).formatToParts(new Date());
    const h = +parts.find(p => p.type==='hour').value % 24;
    const m = parts.find(p => p.type==='minute').value.padStart(2,'0');
    return {
      timeStr: `${String(h).padStart(2,'0')}:${m}`,
      h,
      emoji: h>=6 && h<19 ? '☀️' : h>=19 && h<21 ? '🌇' : '🌙',
      dot:   h>=8 && h<22 ? 'green' : (h>=6&&h<8)||h>=22 ? 'yellow' : 'red',
    };
  } catch(e) { return { timeStr:'--:--', h:12, emoji:'☀️', dot:'green' }; }
}
function _userTz() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch(e) { return null; }
}
function _sameRhythm(tz, uTz) {
  if (!uTz || !tz) return false;
  try {
    const h = z => +new Intl.DateTimeFormat('en',{hour:'numeric',hour12:false,timeZone:z})
      .formatToParts(new Date()).find(x=>x.type==='hour').value % 24;
    const d = Math.abs(h(tz)-h(uTz));
    return d<=2 || d>=22;
  } catch(e) { return false; }
}

function _startLangTimer() {
  _stopLangTimer();
  _langTimerId = setInterval(_renderLangModal, 60000);
}
function _stopLangTimer() {
  if (_langTimerId) { clearInterval(_langTimerId); _langTimerId = null; }
}

function _setupLangTouchScrub() {
  if (_langTouchAC) return;
  const content = ge('login-lang-modal-content');
  if (!content) return;

  _langTouchAC = new AbortController();
  const sig = _langTouchAC.signal;
  let tipBtn    = null;
  let startY    = 0;
  let lastY     = 0;
  let scrubbing = false;
  let rafId     = null;

  // Cache button positions at drag-start so getBoundingClientRect() isn't called
  // during scroll (which causes the unstable-position feedback loop / flicker).
  let btnCache  = null;
  let cacheScrollTop = 0;

  function buildCache() {
    const cr = content.getBoundingClientRect();
    btnCache = Array.from(content.querySelectorAll('.login-lang-item[data-tooltip]')).map(btn => {
      const r = btn.getBoundingClientRect();
      return { btn, top: r.top, bottom: r.bottom, height: r.height };
    });
    cacheScrollTop = content.scrollTop;
  }

  function cachedTop(entry) {
    return entry.top + (content.scrollTop - cacheScrollTop);
  }
  function cachedBottom(entry) {
    return entry.bottom + (content.scrollTop - cacheScrollTop);
  }

  function setTip(btn) {
    if (tipBtn === btn) return;
    if (tipBtn) tipBtn.classList.remove('ll-tip-on');
    tipBtn = btn;
    if (tipBtn) tipBtn.classList.add('ll-tip-on');
  }

  // Uses cached positions + scroll offset. 35% hysteresis prevents edge flicker.
  function btnAt(y) {
    if (!btnCache) return tipBtn;
    for (const entry of btnCache) {
      const top    = cachedTop(entry);
      const bottom = cachedBottom(entry);
      if (y < top || y > bottom) continue;
      if (tipBtn && tipBtn !== entry.btn) {
        const margin = entry.height * 0.35;
        if (y < top + margin || y > bottom - margin) return tipBtn;
      }
      return entry.btn;
    }
    return tipBtn;
  }

  function tick() {
    if (!scrubbing) return;
    const cr = content.getBoundingClientRect();
    const zone = 70;
    let speed = 0;
    if (lastY < cr.top + zone) {
      speed = -7 * Math.pow(1 - (lastY - cr.top) / zone, 1.5);
    } else if (lastY > cr.bottom - zone) {
      speed =  7 * Math.pow(1 - (cr.bottom - lastY) / zone, 1.5);
    }
    if (Math.abs(speed) > 0.3) {
      content.scrollTop += speed;
    }
    setTip(btnAt(lastY));
    rafId = requestAnimationFrame(tick);
  }

  // passive:false defers iOS scroll decision — touchmove can call preventDefault()
  content.addEventListener('touchstart', e => {
    const btn = e.target.closest('.login-lang-item[data-tooltip]');
    if (!btn) return;
    startY    = e.touches[0].clientY;
    lastY     = startY;
    scrubbing = false;
    buildCache();
    setTip(btn);
  }, { passive: false, signal: sig });

  content.addEventListener('touchmove', e => {
    if (!tipBtn) return;
    const y = e.touches[0].clientY;
    lastY = y;
    if (!scrubbing && Math.abs(y - startY) > 8) {
      scrubbing = true;
      content.style.overscrollBehavior = 'contain';
      rafId = requestAnimationFrame(tick);
    }
    if (scrubbing) {
      e.preventDefault(); // block native scroll only while drag is active
      setTip(btnAt(y));
    }
  }, { passive: false, signal: sig });

  function end(select) {
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    const wasBtn   = tipBtn;
    const wasMoved = scrubbing;
    scrubbing = false;
    btnCache  = null;
    content.style.overscrollBehavior = '';
    setTip(null);
    if (select && wasMoved && wasBtn) wasBtn.click();
  }

  content.addEventListener('touchend',    () => end(true),  { passive: true, signal: sig });
  content.addEventListener('touchcancel', () => end(false), { passive: true, signal: sig });
}
function _teardownLangTouchScrub() {
  if (_langTouchAC) { _langTouchAC.abort(); _langTouchAC = null; }
  const content = ge('login-lang-modal-content');
  if (content) {
    content.style.overscrollBehavior = '';
    content.querySelectorAll('.ll-tip-on').forEach(el => el.classList.remove('ll-tip-on'));
  }
}

function _toggleLangModal(open) {
  const modal = ge('login-lang-modal');
  if (!modal) return;
  if (open === undefined) open = modal.style.display === 'none' || modal.style.display === '';
  if (open) {
    _renderLangModal();
    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';
    _startLangTimer();
    _setupLangTouchScrub();
  } else {
    modal.style.display = 'none';
    document.body.style.overflow = '';
    _stopLangTimer();
    _teardownLangTouchScrub();
  }
}

function _renderLangModal() {
  const list = ge('login-lang-modal-list');
  if (!list) return;
  const lang   = state.lang || 'de';
  const uTz    = _userTz();
  const youLbl = _YOU_LABEL[lang] || 'Du';

  const _tTip = (tz) => {
    if (!tz) return '';
    const city = tz.split('/').pop().replace(/_/g, '\u00a0');
    const off  = _tzOffset(tz);
    return off ? `${city} · ${off}` : city;
  };

  const tRow = (tz, isUser) => {
    const { timeStr, emoji, dot } = _tzInfo(tz);
    return `<span class="ll-time-wrap">
      <span class="ll-dot ll-dot--${dot}"></span>
      <span class="ll-time">${timeStr} ${emoji}</span>
      ${isUser ? `<span class="ll-badge ll-badge--you">${youLbl}</span>` : ''}
    </span>`;
  };

  const rows = LANG_LIST.map(l => {
    const m      = _LANG_META[l];
    const active = l === state.lang;
    const chk    = active ? '<span class="login-lang-item__check">✓</span>' : '';

    if (l === 'en') {
      const dots   = _EN_ZONES.map(z => _tzInfo(z.tz).dot);
      const best   = dots.includes('green') ? 'green' : dots.includes('yellow') ? 'yellow' : 'red';
      const isUser = uTz && _EN_ZONES.some(z => z.tz === uTz);
      const subs   = _EN_ZONES.map(z => {
        const { timeStr, emoji, dot } = _tzInfo(z.tz);
        const yu     = uTz === z.tz;
        const offset = _tzOffset(z.tz);
        const tip    = offset ? `${z.city} · ${offset}` : z.city;
        return `<div class="ll-subitem">
          <span class="ll-subitem__flag">${z.flag}</span>
          <span class="ll-subitem__city">${z.city}</span>
          <span class="ll-time-wrap" data-tooltip="${tip}">
            <span class="ll-dot ll-dot--${dot}"></span>
            <span class="ll-time">${timeStr} ${emoji}</span>
            ${yu ? `<span class="ll-badge ll-badge--you">${youLbl}</span>` : ''}
          </span>
        </div>`;
      }).join('');
      return `<div class="ll-group">
        <button class="login-lang-item${active?' active':''}" data-action="login:lang-select" data-lang="en">
          <span class="login-lang-item__flag">${m.flag}</span>
          <span class="login-lang-item__name">${m.name}</span>
          <span class="ll-time-wrap">
            <span class="ll-dot ll-dot--${best}"></span>
            ${isUser ? `<span class="ll-badge ll-badge--you">${youLbl}</span>` : ''}
          </span>
          ${chk}
        </button>
        <div class="ll-subitems">${subs}</div>
      </div>`;
    }

    const isUser = uTz === m.tz;
    return `<button class="login-lang-item${active?' active':''}" data-action="login:lang-select" data-lang="${l}" data-tooltip="${_tTip(m.tz)}">
      <span class="login-lang-item__flag">${m.flag}</span>
      <span class="login-lang-item__name">${m.name}</span>
      ${tRow(m.tz, isUser)}
      ${chk}
    </button>`;
  }).join('');

  list.innerHTML = rows;

  let leg = ge('ll-legend');
  if (!leg) {
    leg = document.createElement('p');
    leg.id = 'll-legend';
    leg.className = 'll-legend';
    ge('login-lang-modal-content')?.appendChild(leg);
  }
  leg.textContent = _LANG_LEGEND[lang] || _LANG_LEGEND.de;
}

// ── Wire handlers ─────────────────────────────────────
function _setupHandlers() {
  on('login:submit',      _handleNameSubmit);
  on('login:register',    _handleRegisterConfirm);
  on('login:reg:cancel',  _handleRegisterCancel);
  on('pin:key',           (el) => _handlePinKey(el));
  on('pin:del',           ()   => _handlePinDel());
  on('pin:forgot',        _handleForgot);

  on('login:lang-open',  ()   => _toggleLangModal(true));
  on('login:lang-close', ()   => _toggleLangModal(false));

  on('login:lang-select', (el) => {
    const lang = el.dataset.lang;
    if (!lang) return;
    setLang(lang);
    import('../i18n.js?v=20261215g').then(m => m.setLang && m.setLang(lang)).catch(() => {});
    import('../state.js').then(({ setState }) => setState('userSelectedLang', lang));
    _toggleLangModal(false);
    _updateLangBtn();
    _updateTexts();
  });

  on('login:ac-select', (el) => {
    const username = el.dataset.username;
    if (!username) return;
    const input = ge('login-name-input');
    if (input) input.value = username;
    ge('login-autocomplete')?.classList.remove('open');
    _username = username;
    _handleNameSubmit();
  });

  // Close modal when clicking backdrop
  const modal = ge('login-lang-modal');
  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) _toggleLangModal(false);
    });
  }

  // Autocomplete + keyboard-scroll fix
  const input = ge('login-name-input');
  if (input) {
    input.addEventListener('input',   (e) => _renderAutocomplete(e.target.value));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter')  { e.preventDefault(); _handleNameSubmit(); }
      if (e.key === 'Escape') ge('login-autocomplete')?.classList.remove('open');
    });
    input.addEventListener('blur', () => {
      setTimeout(() => ge('login-autocomplete')?.classList.remove('open'), 160);
      // Remove extra padding once keyboard is closed
      setTimeout(() => {
        const screen = document.getElementById('screen-login');
        if (screen) screen.style.paddingBottom = '';
      }, 300);
    });

    // iOS keyboard fix: scroll so input + iOS autocomplete bar (≈160px) clear the keyboard.
    // padding-bottom on the screen gives iOS room to scroll into on FIRST tap.
    const scrollInputHigh = () => {
      const screen = document.getElementById('screen-login');
      const wrap   = input.closest('.login-input-wrap') || input;
      if (!screen || !wrap) return;
      const vvh  = window.visualViewport?.height || window.innerHeight;
      const rect = wrap.getBoundingClientRect();
      // How much we need to scroll to clear keyboard + autocomplete + iOS suggestion bar
      const needed  = rect.bottom + 226 - (vvh - 8);
      // Never push input above topbar (56px) + 16px gap
      const maxSafe = rect.top - 72;
      const excess  = Math.max(0, Math.min(needed, maxSafe));
      if (excess > 0) screen.scrollBy({ top: excess, behavior: 'smooth' });
    };

    // On touchstart: inject padding so the screen can scroll on first keyboard open
    input.addEventListener('touchstart', () => {
      const screen = document.getElementById('screen-login');
      if (screen) screen.style.paddingBottom = '500px';
    }, { passive: true });

    input.addEventListener('focus', () => {
      // Double-fire: 100ms catches fast keyboards, 400ms catches slow/first-open
      setTimeout(scrollInputHigh, 100);
      setTimeout(scrollInputHigh, 400);

      if (window.visualViewport) {
        let debounce;
        const onResize = () => { clearTimeout(debounce); debounce = setTimeout(scrollInputHigh, 80); };
        const cleanup  = () => { window.visualViewport.removeEventListener('resize', onResize); clearTimeout(debounce); };
        window.visualViewport.addEventListener('resize', onResize);
        input.addEventListener('blur', () => { cleanup(); }, { once: true });
      }
    });
  }
}

// ── Autocomplete ──────────────────────────────────────
function _renderAutocomplete(query) {
  const ac = ge('login-autocomplete');
  if (!ac) return;
  const q = (query || '').toLowerCase().replace('@', '').trim();
  if (!q) { ac.classList.remove('open'); return; }

  const members = state.db.members || {};
  const matches = Object.keys(members).filter(k => k.toLowerCase().includes(q)).slice(0, 5);
  if (!matches.length) { ac.classList.remove('open'); return; }

  ac.innerHTML = matches.map(m => {
    const display = fbDec(m);
    const hue = (m.charCodeAt(0) * 7 + (m.charCodeAt(1) || 0) * 13) % 360;
    return `<div class="login-ac-item" data-action="login:ac-select" data-username="${m}">
      <div class="login-ac-item__avatar" style="background:hsl(${hue},65%,42%)">${display.slice(0,2).toUpperCase()}</div>
      <span>@${display}</span>
    </div>`;
  }).join('');
  ac.classList.add('open');
}

// ── Name step ─────────────────────────────────────────
function _handleNameSubmit() {
  if (_step !== 'name') return;
  const input = ge('login-name-input');
  const val = (input?.value || '').trim();
  if (!val) { toast(t('loginNameRequired') || 'Benutzername eingeben', 'warning'); return; }

  if (!_isDBReady()) {
    _pendingVal = val.replace(/^@+/, '');
    toast(t('loginConnecting') || 'Verbinde mit Server... bitte warten', 'info', 5000);
    if (!_unsubDB) _watchDB();
    return;
  }

  // Normalize: strip leading @ (users often type @username, TikTok-style)
  const valNorm = val.replace(/^@+/, '');
  const valEnc  = fbEnc(valNorm);
  const members = state.db.members || {};
  const found   = Object.keys(members).find(k => {
    const kn = k.replace(/^@+/, '').toLowerCase();
    return kn === valNorm.toLowerCase() || kn === valEnc.toLowerCase();
  });

  if (!found) {
    _username = val;
    _showRegisterStep(val);
    return;
  }

  _username = found;
  const u = members[found];

  if (u.status && u.status !== 'active' && u.role !== 'admin') {
    toast(t('loginDenied') || 'Zugriff verweigert', 'error');
    return;
  }

  if (!u.memberPin) {
    const key = found;
    // window._nova is set synchronously at module load — avoids the async
    // import().then() gap during which state.db.members could change.
    if (window._nova?.loginAs) window._nova.loginAs(key);
    else import('../main.js').then(m => m.loginAs(key));
    return;
  }

  _step = 'pin';
  _showPinStep(found, u);
}

function _showPinStep(username, u) {
  const card     = document.querySelector('#screen-login .login-card');
  const mainEl   = document.querySelector('#screen-login .login-main');
  const pinStep  = ge('login-pin-step');
  const nameStep = ge('login-name-step');

  const greet = ge('pin-greet');
  if (greet) greet.textContent = `Hey ${username} 👋`;

  // Show pin step (opacity:0 from CSS) and hide name step
  if (pinStep)   pinStep.classList.remove('hidden');
  if (nameStep)  nameStep.classList.add('hidden');

  // Constrain container to 100dvh (no overflow, logo stays below header)
  mainEl?.classList.add('login-main--pin');

  // Double-rAF: ensures browser renders opacity:0 before triggering transition
  requestAnimationFrame(() => requestAnimationFrame(() => {
    card?.classList.add('pin-active');
  }));

  initPinPad({ maxLen: 4, onSubmit: (pin) => _checkPin(pin, u.memberPin) });
}

// ── Register step ─────────────────────────────────────
function _showRegisterStep(username) {
  _step = 'register';
  ge('login-name-step')?.classList.add('hidden');
  const regStep = ge('login-register-step');
  if (!regStep) return;
  regStep.classList.remove('hidden');

  const titleEl = regStep.querySelector('.login-reg__title');
  if (titleEl) titleEl.textContent = t('regTitle') || 'Neu hier?';

  const subEl = regStep.querySelector('.login-reg__sub');
  if (subEl) subEl.innerHTML =
    `<span style="color:var(--login-accent);font-weight:700">@${username}</span> ` +
    (t('regSub') || 'ist noch nicht registriert. Konto jetzt erstellen?');

  const confirmBtn = regStep.querySelector('[data-action="login:register"]');
  if (confirmBtn) confirmBtn.textContent = t('regConfirm') || '✓ Konto erstellen & einloggen';

  const backBtn = regStep.querySelector('[data-action="login:reg:cancel"]');
  if (backBtn) backBtn.textContent = t('regBack') || '← Zurück';
}

function _handleRegisterConfirm() {
  if (_step !== 'register') return;
  const username = _username;
  if (!username) return;

  if (!/^[a-zA-Z0-9_.]{2,24}$/.test(username)) {
    toast(t('loginUsernameFormat') || 'Nur Buchstaben, Zahlen, _ und . (2–24 Zeichen)', 'error');
    return;
  }

  const now = Date.now();
  const key = fbEnc(username);
  const newMember = {
    name:       username,
    role:       'member',
    status:     'active',
    lang:       state.lang || 'de',
    joinedAt:   now,
    online:     true,
    stats:      { given: 0, received: 0 },
    postsTotal: 0,
  };
  writeDB(`members/${key}`, newMember);

  // Optimistic local state update so loginAs() finds the member immediately
  if (!state.db.members) state.db.members = {};
  state.db.members[key] = newMember;

  const welcomeMsg = (t('loginWelcome') || 'Willkommen, @{name}! 🎉').replace('{name}', username);
  toast(welcomeMsg, 'success', 3000);
  // Pass isNew=true so loginAs does group assignment + notifications after Firebase is ready
  setTimeout(() => import('../main.js').then(m => m.loginAs(key, { isNew: true })), 800);
}

function _handleRegisterCancel() {
  _step = 'name';
  _username = '';
  ge('login-register-step')?.classList.add('hidden');
  ge('login-name-step')?.classList.remove('hidden');
  const input = ge('login-name-input');
  if (input) { input.value = ''; input.focus(); }
}

// ── PIN step ──────────────────────────────────────────
function _handlePinKey(el) {
  if (_step !== 'pin') return;
  handlePinKey(el, 4);
}
function _handlePinDel() {
  if (_step !== 'pin') return;
  handlePinDel(4);
}
function _checkPin(entered, stored) {
  if (btoa(entered) === stored) {
    haptic('success');
    if (window._nova?.loginAs) window._nova.loginAs(_username);
    else import('../main.js').then(m => m.loginAs(_username));
  } else {
    shakePin();
    resetPin(4);
    toast(t('pinWrong') || 'Falscher PIN', 'error');
  }
}
function _handleForgot() {
  const keyAtReset = _username;
  writeDB(`members/${keyAtReset}/memberPin`, null);
  setTimeout(() => {
    if (window._nova?.loginAs) window._nova.loginAs(keyAtReset);
    else import('../main.js').then(m => m.loginAs(keyAtReset));
    setTimeout(() => {
      import('../screens/settings.js?v=20261216').then(m => m.openPinSetup());
    }, 600);
  }, 300);
}

// ── Count-up animation ────────────────────────────────
function _countUp(el, target, duration) {
  if (!el) return;
  if (target === 0) { el.textContent = '0'; return; }
  const start = performance.now();
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const tick = (now) => {
    const progress = Math.min((now - start) / duration, 1);
    el.textContent = Math.round(easeOut(progress) * target).toLocaleString('de-DE');
    if (progress < 1) requestAnimationFrame(tick);
    else el.textContent = target.toLocaleString('de-DE');
  };
  requestAnimationFrame(tick);
}

// ── Reset ─────────────────────────────────────────────
function _reset() {
  _step = 'name';
  _username = '';

  const card   = document.querySelector('#screen-login .login-card');
  const mainEl = document.querySelector('#screen-login .login-main');
  card?.classList.remove('pin-active');
  mainEl?.classList.remove('login-main--pin');

  ge('login-name-step')?.classList.remove('hidden');
  ge('login-pin-step')?.classList.add('hidden');
  ge('login-register-step')?.classList.add('hidden');
  const input = ge('login-name-input');
  if (input) input.value = '';
  resetPin(4);
}
