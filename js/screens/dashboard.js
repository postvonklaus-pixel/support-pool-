/* ═══════════════════════════════════════════════════════
   NOVA Support Pool — Dashboard Screen (Bento redesign)
   ═══════════════════════════════════════════════════════ */

import { state }              from '../state.js';
import { t }                  from '../i18n.js?v=20261221';
import { goScreen }           from '../router.js';
import { on }                 from '../events.js';
import { writeDB }            from '../firebase.js';
import { esc, fbDec, avatarHtml } from '../utils.js';
import { confetti }           from '../components/confetti.js';

const R1_NEED = 10;
const R2_NEED = 10;

function _rankIcon(given) {
  if (given >= 100) return '👑';
  if (given >= 50)  return '🏆';
  if (given >= 20)  return '🔥';
  if (given >= 5)   return '⚡';
  return '🌱';
}

function _boostRemaining(myKey) {
  let min = Infinity;
  Object.values(state.db.videos || {}).forEach(v => {
    if ((v.ownerKey || v.owner || '').toLowerCase() !== myKey) return;
    if (v.status === 'done' || v.status === 'expired') return;
    const exp = v.expiresR1 || 0;
    if (exp > Date.now() && exp < min) min = exp;
  });
  if (min === Infinity) return null;
  const diff = Math.max(0, min - Date.now());
  const mins = Math.floor(diff / 60000);
  const hrs  = Math.floor(mins / 60);
  return hrs > 0 ? `${hrs}h ${mins % 60}min` : `${mins}min`;
}

// ── Lucide-style SVG icons ────────────────────────────────
const IC = {
  videos:   `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>`,
  post:     `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>`,
  balance:  `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>`,
  profile:  `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
  myvideos: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2" width="20" height="20" rx="2"/><line x1="7" y1="2" x2="7" y2="22"/><line x1="17" y1="2" x2="17" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/></svg>`,
  urgent:   `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`,
  settings: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`,
  admin:    `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`,
  weekly:   `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>`,
  spotlight: `<span style="font-size:18px;line-height:1">🏆</span>`,
  branding:  `<span style="font-size:18px;line-height:1">🛡️</span>`,
};

// ── Spotlight: berechne Wochen-Gewinner client-side (Spark-Plan, keine Cloud Functions) ──
const _SPOT_WEEK = 7 * 24 * 60 * 60 * 1000;

function _tryCalcWinner() {
  const existing = state.db.spotlight?.currentWeek;
  if (existing?.calculatedAt && (Date.now() - existing.calculatedAt < _SPOT_WEEK)) return;

  const weekAgo = Date.now() - _SPOT_WEEK;
  let bestVidId = null, bestCount = 0, bestVid = null;

  Object.entries(state.db.videos || {}).forEach(([vid, v]) => {
    if ((v.postedAt || 0) < weekAgo) return;
    if (!v.link) return;
    if (v.status === 'done' || v.status === 'expired') return;
    const cnt = (v.r1Supporters?.length || 0) + (v.r2Supporters?.length || 0);
    if (cnt > bestCount) { bestCount = cnt; bestVidId = vid; bestVid = v; }
  });

  if (!bestVid || bestCount < 3) return;

  const ownerKey  = bestVid.ownerKey || bestVid.owner || '';
  const member    = state.db.members?.[ownerKey] || {};
  writeDB('spotlight/currentWeek', {
    vidId:        bestVidId,
    link:         bestVid.link,
    winnerKey:    ownerKey,
    winnerName:   member.name || fbDec(ownerKey) || ownerKey,
    winnerAvatar: member.avatar || null,
    supportCount: bestCount,
    calculatedAt: Date.now(),
  });
}

function _openSpotlightModal(spotData) {
  const { winnerName = '', winnerAvatar, link = '', supportCount = 0 } = spotData;
  const member   = state.db.members?.[spotData.winnerKey] || {};
  const avHtml   = avatarHtml(spotData.winnerKey || '', member, { size: 72, style: 'border:3px solid #D4AF37;' });
  const certTitle = t('spotlightCert') || 'VIDEO DER WOCHE';
  const viewLabel = t('spotlightView') || 'Ansehen →';
  const congLabel = t('spotlightCongrats') || 'Glückwunsch kopieren';
  const supLabel  = (t('spotlightSupCount') || '{n} Supports diese Woche').replace('{n}', supportCount);

  const body = `
    <div style="text-align:center;padding:8px 0 4px">
      <div style="font-size:10px;font-weight:800;letter-spacing:3px;color:#D4AF37;margin-bottom:14px;text-transform:uppercase">${certTitle}</div>
      <div style="display:flex;justify-content:center;margin-bottom:12px">${avHtml}</div>
      <div style="font-size:18px;font-weight:800;color:var(--text-primary);margin-bottom:4px">@${esc(winnerName)}</div>
      <div style="font-size:13px;color:#D4AF37;font-weight:600;margin-bottom:20px">🏆 ${supLabel}</div>
      <a href="${esc(link)}" target="_blank" rel="noopener" class="btn btn--gold btn--full"
         style="display:block;text-decoration:none;margin-bottom:10px"
         data-action="spotlight:noop">🎬 ${viewLabel}</a>
      <button class="btn btn--ghost btn--full" data-action="spotlight:copy"
         data-link="${esc(link)}" data-name="${esc(winnerName)}">💬 ${congLabel}</button>
    </div>`;

  import('../components/modal.js').then(({ openModal }) => {
    openModal({ id: 'spotlight-modal', title: '🏆 SPOTLIGHT', body });
  });
  confetti({ count: 90, duration: 2800 });
}

export function render() {
  const el = document.getElementById('screen-dashboard');
  if (!el) return;

  const cu = state.currentUser;
  if (!cu || !state.db.members?.[cu]) return;

  const u        = state.db.members[cu];
  const stats    = u.stats || {};
  const given    = stats.given    || 0;
  const received = stats.received || 0;
  const myKey    = cu.toLowerCase();
  const isAdmin  = u.role === 'admin';
  const weeklyGiven = u.weeklyGiven || 0;

  // Streak: count consecutive days with support activity (today + yesterday + ...)
  const streak = (() => {
    const days = u.supportDays || u.activeDays || [];
    let n = 0; const d = new Date();
    while (days.includes(d.toISOString().slice(0, 10))) { n++; d.setDate(d.getDate() - 1); }
    return n;
  })();

  const _allOpen = Object.values(state.db.videos || {}).filter(v => {
    if (v.status === 'done' || v.status === 'expired') return false;
    const ownerKey = v.ownerKey || v.owner || '';
    if (ownerKey && state.db.members?.[ownerKey]?.ghost) return false;
    if (ownerKey.toLowerCase() === myKey) return false;
    const r1 = (v.r1Supporters || []).map(k => k.toLowerCase());
    const r2 = (v.r2Supporters || []).map(k => k.toLowerCase());
    if (r1.includes(myKey) || r2.includes(myKey)) return false;
    const rnd = v.round || 1;
    if (rnd === 1 && r1.length >= (v.r1Need || R1_NEED)) return false;
    if (rnd === 2 && r2.length >= R2_NEED) return false;
    return true;
  });
  const _liveOpen      = _allOpen.filter(v => !(v.status === 'scheduled' && (v.scheduledFor || 0) > Date.now()));
  const _scheduledOpen = _allOpen.filter(v => v.status === 'scheduled' && (v.scheduledFor || 0) > Date.now());
  const openCnt      = _liveOpen.length;
  const scheduledCnt = _scheduledOpen.length;

  const unreadNotifs = Object.values(state.db.messages || {}).filter(m =>
    m.to === cu && (m.type === 'notif' || m.type === 'dm' || m.reply) && !m.read
  ).length;

  // ── Spotlight state ───────────────────────────────────────
  const _spotData  = state.db.spotlight?.currentWeek || null;
  const spotActive = !!(
    _spotData?.calculatedAt &&
    (Date.now() - _spotData.calculatedAt < _SPOT_WEEK) &&
    _spotData.winnerName
  );
  if (!spotActive) _tryCalcWinner();

  const realBalance = given - received;
  const balColor    = realBalance >= 0 ? 'var(--accent-success)' : 'var(--accent-danger)';
  const myVids      = Object.values(state.db.videos || {}).filter(v =>
    (v.ownerKey || v.owner || '').toLowerCase() === myKey
  ).length;
  const rankIcon    = _rankIcon(given);
  const boostTimer  = _boostRemaining(myKey);
  const delay       = (n) => `style="animation-delay:${n * 50}ms"`;

  el.innerHTML = `
    <div class="page-header page-header--flex">
      <div class="page-header__title">Dashboard</div>
      <button class="story-btn" data-action="dash:story" aria-label="Story Card erstellen">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#FFD700" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>
        </svg>
        <span class="story-btn__text">Story</span>
      </button>
    </div>
    <div class="dash-scroll">

      <!-- Section label: Hauptaktionen -->
      <div class="dash-section-label">
        <span class="dash-section-label__text">🔥 ${t('dashActions') || 'HAUPTAKTIONEN'}</span>
        ${openCnt > 0 ? `<span class="dash-section-label__badge">${openCnt}</span>` : ''}
      </div>

      <!-- Row 1: Offene Videos + Video posten (LARGE) -->
      <div class="dash-row">

        <div class="dash-tile dash-tile--support dash-tile--hero ${openCnt > 0 ? 'dash-tile--active' : ''}"
          data-action="dash:support" role="button" tabindex="0" ${delay(0)}>
          <div class="dash-tile__head">
            <div class="dash-tile__ic dash-tile__ic--cyan">${IC.videos}</div>
            <div class="dash-tile__value">${openCnt}${scheduledCnt > 0 ? `<span class="dash-tile__sched-badge">+${scheduledCnt}⏰</span>` : ''}</div>
          </div>
          <div class="dash-tile__label">${t('open') || 'OFFENE VIDEOS'}</div>
          <div class="dash-tile__sub">${openCnt > 0 ? `${openCnt} ${t('dbSupOpen') || 'offen'}` : t('noOpen') || 'Keine offen'}${scheduledCnt > 0 ? ` · ${scheduledCnt} ⏰` : ''}</div>
        </div>

        <div class="dash-tile dash-tile--post dash-tile--hero" data-action="post:open" role="button" tabindex="0" ${delay(1)}>
          <div class="dash-tile__head">
            <div class="dash-tile__ic dash-tile__ic--violet">${IC.post}</div>
            <div class="dash-tile__value">${myVids}</div>
          </div>
          <div class="dash-tile__label">${t('postBtn') || 'VIDEO POSTEN'}</div>
          <div class="dash-tile__sub">${boostTimer
            ? `${t('dashBoost') || 'Boost läuft'} ${boostTimer}`
            : myVids === 0 ? (t('noMy') || 'Noch kein Video') : `${myVids} ${t('active') || 'aktiv'}`
          }</div>
        </div>

      </div>

      <!-- Divider: Dein Konto -->
      <div class="dash-divider">
        <div class="dash-divider__line"></div>
        <div class="dash-divider__label">↓ ${t('dashAccount') || 'DEIN KONTO'} ↓</div>
        <div class="dash-divider__line"></div>
      </div>

      <!-- Row 2: Guthaben + Profil (LARGE) -->
      <div class="dash-row">

        <div class="dash-tile dash-tile--balance ${realBalance < 0 ? 'dash-tile--alert' : ''}"
          data-action="dash:guthaben" role="button" tabindex="0" ${delay(2)}>
          ${realBalance < 0 ? `<div class="dash-badge dash-badge--red">!</div>` : ''}
          <div class="dash-tile__head">
            <div class="dash-tile__ic dash-tile__ic--gold">${IC.balance}</div>
            <div class="dash-tile__value" style="color:${balColor}">${realBalance >= 0 ? '+' : ''}${realBalance}</div>
          </div>
          <div class="dash-tile__label">${t('balance') || 'GUTHABEN'}</div>
          <div class="dash-tile__meta"><span>↑${given}</span><span>↓${received}</span></div>
        </div>

        <div class="dash-tile dash-tile--profile" data-action="nav:goto" data-screen="profile"
          role="button" tabindex="0" ${delay(3)}>
          <div class="dash-tile__head">
            <div class="dash-tile__ic dash-tile__ic--lila">${IC.profile}</div>
            <div class="dash-tile__value">${rankIcon}</div>
          </div>
          <div class="dash-tile__label">${t('navProfile') || 'PROFIL'}</div>
          <div class="dash-tile__sub">${given} ${t('given') || 'gegeben'} · 🔄 ${weeklyGiven}</div>
        </div>

      </div>

      <!-- Row 3: 4 kleine Kacheln (2×2) -->
      <div class="dash-row dash-row--sm">

        <div class="dash-tile dash-tile--myvideos ${unreadNotifs > 0 ? 'dash-tile--active' : ''}"
          data-action="nav:goto" data-screen="myvideos" role="button" tabindex="0" ${delay(4)}>
          ${unreadNotifs > 0 ? `<div class="dash-badge dash-badge--red">${unreadNotifs}</div>` : ''}
          <div class="dash-tile__head">
            <div class="dash-tile__ic dash-tile__ic--blue">${IC.myvideos}</div>
            <div class="dash-tile__value">${myVids}</div>
          </div>
          <div class="dash-tile__label">${t('dashTileVideos') || 'VIDEOS'}</div>
          <div class="dash-tile__sub">${unreadNotifs > 0 ? `${unreadNotifs} ${t('notifs') || 'neu'}` : myVids > 0 ? `${myVids} ${t('active') || 'aktiv'}` : t('noMy') || 'Noch kein Video'}</div>
        </div>

        <div class="dash-tile dash-tile--spotlight${spotActive ? ' dash-tile--spotlight-active' : ''}"
          data-action="dash:spotlight" role="button" tabindex="0" ${delay(5)}>
          <div class="dash-tile__head">
            <div class="dash-tile__ic dash-tile__ic--gold-flat">${spotActive ? IC.spotlight : IC.branding}</div>
            <div class="dash-tile__value" style="font-size:${spotActive ? '14px' : '11px'};color:#D4AF37;text-align:right;max-width:60px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
              ${spotActive ? (_spotData.supportCount || '') : '∞'}
            </div>
          </div>
          <div class="dash-tile__label">${spotActive ? (t('spotlightTitle') || 'SPOTLIGHT') : (t('brandingTitle') || 'NOVA POOL')}</div>
          <div class="dash-tile__sub">${spotActive
            ? `@${esc((_spotData.winnerName || '').split(' ')[0])}`
            : (t('brandingSub') || '100% kostenlos.')
          }</div>
        </div>

        <div class="dash-tile dash-tile--settings" data-action="nav:goto" data-screen="settings"
          role="button" tabindex="0" ${delay(6)}>
          <div class="dash-tile__head">
            <div class="dash-tile__ic dash-tile__ic--gray">${IC.settings}</div>
          </div>
          <div class="dash-tile__label">${t('dashTileSettings') || 'EINSTELLUNGEN'}</div>
          <div class="dash-tile__sub">${t('settingsSub') || 'App anpassen'}</div>
        </div>

        ${isAdmin ? `
        <div class="dash-tile dash-tile--admin" data-action="nav:goto" data-screen="admin"
          role="button" tabindex="0" ${delay(7)}>
          <div class="dash-tile__head">
            <div class="dash-tile__ic dash-tile__ic--darkviolet">${IC.admin}</div>
            <div class="dash-tile__value">${Object.keys(state.db.members || {}).length}</div>
          </div>
          <div class="dash-tile__label">${t('adminPanel') || 'ADMIN'}</div>
          <div class="dash-tile__sub">${t('adminPanelOpen') || 'Panel öffnen'}</div>
        </div>` : `
        <div class="dash-tile dash-tile--weekly" data-action="dash:leaderboard"
          role="button" tabindex="0" ${delay(7)}>
          <div class="dash-tile__head">
            <div class="dash-tile__ic dash-tile__ic--gray">${IC.weekly}</div>
            <div class="dash-tile__value">${streak > 0 ? `🔥 ${streak}` : weeklyGiven}</div>
          </div>
          <div class="dash-tile__label">${streak > 0 ? (t('actStreak') || '🔥 STREAK') : (t('dashTileActivity') || 'AKTIVITÄT')}</div>
          <div class="dash-tile__sub">🔄 ${weeklyGiven}${(u.streakRecord || 0) > (streak || 0) ? ` · 🏅 ${u.streakRecord}` : ''}</div>
        </div>`}

      </div>

    </div>
  `;

  _registerHandlers();
}

function _registerHandlers() {
  on('dash:guthaben', () => {
    state.ui._pendingHomeTab = 'balance';
    goScreen('home');
  });
  on('dash:support', () => {
    state.ui._pendingHomeTab = 'feed';
    goScreen('home');
  });
  on('dash:leaderboard', () => {
    state.ui._pendingHomeTab = 'leaderboard';
    goScreen('home');
  });
  on('dash:spotlight', () => {
    const sp = state.db.spotlight?.currentWeek;
    if (sp?.calculatedAt && (Date.now() - sp.calculatedAt < _SPOT_WEEK) && sp.winnerName) {
      _openSpotlightModal(sp);
    } else {
      import('../components/modal.js').then(({ openModal }) => {
        openModal({
          id: 'nova-branding-modal',
          title: `🛡️ ${t('brandingTitle') || 'NOVA POOL'}`,
          body: `<div style="text-align:center;padding:8px 0 4px">
            <p style="font-size:32px;margin:0 0 12px">🌟</p>
            <p style="font-weight:700;font-size:16px;margin:0 0 8px;color:var(--text-primary)">${t('brandingTitle') || 'NOVA POOL'}</p>
            <p style="color:var(--text-secondary);margin:0 0 16px;font-size:14px">${t('brandingSub') || '100% kostenlos. Für immer.'}</p>
            <p style="font-size:12px;color:var(--text-tertiary)">Unterstütze Videos und bau dein Netzwerk auf.</p>
          </div>`
        });
      });
    }
  });
  on('spotlight:noop', () => false); // <a> link — lass native Navigation durch
  on('spotlight:copy', (el) => {
    const name = el.dataset.name || '';
    const link = el.dataset.link || '';
    const text = `🏆 ${name} gewinnt Video der Woche im NOVA Pool! 🎉 ${link} #NOVAPool`;
    navigator.clipboard.writeText(text).catch(() => {}).finally(() => {
      import('../components/toast.js').then(({ toast }) => {
        toast(t('spotlightCopied') || '📋 Kommentar kopiert!', 'success', 2500);
      });
    });
  });
}
