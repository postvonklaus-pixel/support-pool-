/* ═══════════════════════════════════════════════════════
   NOVA Support Pool — Feed / Home Screen  (Part C)
   ═══════════════════════════════════════════════════════ */

import { state }      from '../state.js';
import { t }          from '../i18n.js?v=20261226b';
import { esc, avatarGradient, timeAgo, fbDec, copyToClipboard } from '../utils.js';
import { on }         from '../events.js';
import { startTimer } from '../components/timer.js';
import { goalPill, balanceMeter, circularTimer, startCircularTimer } from '../components/progress.js';
import { trustBadge } from '../features/trust.js';
import { emptyState } from '../components/empty-state.js';
import { isVerified, VERIFIED_BADGE } from '../features/verification.js';
import { isSupportLocked } from '../features/supportLock.js';
import { getNextFridayWIB } from '../utils.js';
import { toast } from '../components/toast.js';

const R1_NEED = 10;
const R2_NEED = 10;
const _r1Need = () => state.db.settings?.r1Need || R1_NEED;
const R1_MS   = 12 * 60 * 60 * 1000;
const BAL_CAP        = 40;
const SUPER_THRESH_H = 50;
const SUPER_MS_H     =  6 * 60 * 60 * 1000;

let _tab = 'feed'; // 'feed' | 'balance' | 'leaderboard'

export function setMode(m) {
  const MAP = { support:'feed', guthaben:'balance', leaderboard:'leaderboard', feed:'feed', balance:'balance' };
  _tab = MAP[m] || 'feed';
}

export function render() {
  if (state.ui._pendingHomeTab) {
    _tab = state.ui._pendingHomeTab;
    state.ui._pendingHomeTab = null;
  }

  const el = document.getElementById('screen-home');
  if (!el) return;

  const cu = state.currentUser;
  if (!cu || !state.db.members?.[cu]) return;

  const u     = state.db.members[cu];
  const stats = u.stats || {};
  const given = stats.given    || 0;
  const recv  = stats.received || 0;
  const bal   = Math.min(given - recv, BAL_CAP);
  const myKey = cu.toLowerCase();

  const openVideos = _openVideos(myKey);
  const todaySupports = _todaySupports(cu);

  el.innerHTML = `
    ${_poolStatusBar(openVideos.length, todaySupports, u, bal)}
    <div class="weekly-reset-chip" id="home-weekly-chip">${_weeklyCountdownText()}</div>

    <div class="home-tabs" role="tablist">
      <button class="home-tab ${_tab==='feed'?'home-tab--active':''}"
        role="tab" data-action="home:tab" data-tab="feed">
        ${t('open') || 'Feed'}
        ${openVideos.length > 0 ? `<span class="home-tab__pip">${openVideos.length}</span>` : ''}
      </button>
      <button class="home-tab ${_tab==='balance'?'home-tab--active':''}"
        role="tab" data-action="home:tab" data-tab="balance">
        ${t('balance') || 'Guthaben'}
      </button>
      <button class="home-tab ${_tab==='leaderboard'?'home-tab--active':''}"
        role="tab" data-action="home:tab" data-tab="leaderboard">
        🏆 ${t('lbTab') || 'Top'}
      </button>
    </div>

    <div class="home-content" role="tabpanel">
      ${_tab === 'feed'        ? _renderFeedTab(openVideos, cu)         : ''}
      ${_tab === 'balance'     ? _renderBalanceTab(given, recv, bal, u) : ''}
      ${_tab === 'leaderboard' ? _renderLeaderboardTab(cu)              : ''}
    </div>
  `;

  _registerHandlers();
  _startWeeklyChipTimer();
  _startPulseTimer();
  _startCardTimer();

  if (_tab === 'balance' && u.lastPost) {
    const _isSuper = (stats.given || 0) >= SUPER_THRESH_H;
    const _cdMs    = _isSuper ? SUPER_MS_H : R1_MS;
    if ((Date.now() - u.lastPost) < _cdMs) startCircularTimer('home-ctimer');
  }
}

// ── Pool Status Bar ────────────────────────────────────────
function _poolStatusBar(openCount, todaySupports, u, bal) {
  const streak   = _currentStreak(u);
  const health   = _poolHealth(openCount);
  const activity = openCount > 8 ? 'busy' : openCount > 2 ? 'active' : 'quiet';
  const actLabel = { busy: t('poolBusy'), active: t('poolActive'), quiet: t('poolQuiet') }[activity];

  return `
    <div class="pool-status-bar">
      <div class="pool-status-item pool-status-item--link" data-action="home:tab" data-tab="feed" style="cursor:pointer">
        <div class="pool-status-item__val">${openCount}</div>
        <div class="pool-status-item__label">${t('statOpen')}</div>
      </div>
      <div class="pool-status-divider"></div>
      <div class="pool-status-item">
        <div class="pool-status-item__val">${todaySupports}</div>
        <div class="pool-status-item__label">${t('statToday')}</div>
      </div>
      <div class="pool-status-divider"></div>
      <div class="pool-status-item">
        <div class="pool-status-item__val pool-status-item__val--sm">${actLabel}</div>
        <div class="pool-status-item__label">${t('statPool')}</div>
      </div>
      <div class="pool-status-divider"></div>
      <div class="pool-status-item">
        <div class="pool-health-ring" title="Pool Health ${health.score}%">
          <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
            <circle cx="14" cy="14" r="11" fill="none" stroke="var(--bg-elevated)" stroke-width="3"/>
            <circle cx="14" cy="14" r="11" fill="none" stroke="${health.color}" stroke-width="3"
              stroke-linecap="round"
              stroke-dasharray="${(health.score / 100) * 69.1} 69.1"
              stroke-dashoffset="0"
              transform="rotate(-90 14 14)"/>
          </svg>
          <div class="pool-health-ring__val" style="color:${health.color}">${health.score}</div>
        </div>
        <div class="pool-status-item__label">${t('statHealth')}</div>
      </div>
      ${streak > 0 ? `
      <div class="pool-status-divider"></div>
      <div class="pool-status-item">
        <div class="pool-status-item__val pool-status-item__val--flame">🔥${streak}</div>
        <div class="pool-status-item__label">${t('statStreak')}</div>
      </div>` : ''}
      <div class="pool-status-divider"></div>
      <div class="pool-status-item" id="home-bal-item">
        <div class="pool-status-item__val pool-status-item__val--bal" style="color:${bal >= 0 ? 'var(--success, #22c55e)' : 'var(--danger, #ef4444)'}">${bal >= 0 ? '+' : ''}${bal}</div>
        <div class="pool-status-item__label">${t('balance') || 'Guthaben'}</div>
      </div>
    </div>
  `;
}

// ── Feed Tab ───────────────────────────────────────────────
function _renderFeedTab(videos, cu) {
  const locked = isSupportLocked(cu);
  if (!videos.length) {
    return emptyState('🎯', t('noOpen'), t('noOpenSub'),
      { action: 'post:open', actionLabel: `+ ${t('postBtn')}` })
      + _poolPulseSection();
  }

  // Ticket 6: show pre-selected expire-warn videos at top
  const warnIds = state.ui._expireWarnVideos;
  if (warnIds?.length) {
    state.ui._expireWarnVideos = null;
    const highlighted = videos.filter(v => warnIds.includes(v.id));
    const rest        = videos.filter(v => !warnIds.includes(v.id));
    if (highlighted.length) {
      return `
        <div class="expire-warn-top">
          <div class="expire-warn-top__label">⚡ ${t('expireWarnCta') || 'Jetzt 3 Videos supporten'}</div>
          ${highlighted.map(v => _videoCard(v, locked)).join('')}
        </div>
        ${rest.length ? `<div class="feed-list">${rest.map(v => _videoCard(v, locked)).join('')}</div>` : ''}
      ` + _poolPulseSection();
    }
  }

  return `<div class="feed-list">${videos.map(v => _videoCard(v, locked)).join('')}</div>`
    + _poolPulseSection();
}

function _videoCard(v, locked = false) {
  const r1    = (v.r1Supporters || []).length;
  const r1n   = v.r1Need || _r1Need();
  const owner = fbDec(v.ownerKey || v.owner || '?');
  const link  = v.link || v.url || '#';
  const round = v.round || 1;
  const r2    = (v.r2Supporters || []).length;
  const r2n   = R2_NEED;
  const activeR1Slots = r1n - r1;
  const activeR2Slots = r2n - r2;
  const slotsLeft = round >= 2 ? activeR2Slots : activeR1Slots;
  const urgent    = slotsLeft <= 3 && slotsLeft > 0;
  const boost     = slotsLeft === 1;
  const gradient  = avatarGradient(owner);
  const urlShort  = link.replace(/^https?:\/\/(www\.)?/, '').slice(0, 38);
  const isTikTok  = link.includes('tiktok.com');
  const sentiment = _sentimentBadge(v);
  const trust     = trustBadge(owner);
  const ownerUser = state.db.members?.[owner] || state.db.members?.[owner.toLowerCase()];
  const verBadge  = ownerUser && isVerified(ownerUser) ? VERIFIED_BADGE : '';
  const ownerTeamId   = ownerUser?.team_id;
  const ownerTeamName = ownerTeamId ? (state.db.teams || {})[ownerTeamId]?.name : null;
  const teamPill      = ownerTeamName
    ? `<span class="vc-team-pill">🏢 ${esc(ownerTeamName)}</span>`
    : '';

  const cardClass = [
    'feed-card',
    boost  ? 'feed-card--boost'  : '',
    urgent && !boost ? 'feed-card--urgent' : '',
  ].filter(Boolean).join(' ');

  const ctaDisabled = locked ? 'disabled aria-disabled="true"' : '';
  const ctaClass    = locked ? 'btn btn--ghost btn--full feed-card__cta feed-card__cta--locked'
                              : 'btn btn--primary btn--full feed-card__cta';

  const vidId    = v.id || link;
  const thumbSrc = v.thumbnail;
  const vidTitle = v.videoTitle;

  // Lazily fetch thumbnail via Vercel proxy if missing or stale (re-fetch after 20h, CDN URLs expire).
  const thumbIsStale = thumbSrc && thumbSrc.includes('wsrv.nl'); // legacy bad CDN
  const thumbNeedsRefresh = !thumbSrc
    || thumbIsStale
    || !v.thumbnailUpdated
    || v.thumbnailUpdated < Date.now() - 20 * 3600000;
  if (thumbNeedsRefresh) {
    import('../features/thumbnails.js').then(m =>
      m.fetchMissingThumbnail(vidId, link, null, 0)
    );
  }

  const thumbHtml = thumbSrc
    ? `<img class="vc-thumb" src="${esc(thumbSrc)}" alt="${esc(vidTitle || '')}" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentNode.innerHTML='<div class=vc-thumb-fallback><svg width=22 height=22 viewBox=\\'0 0 24 24\\' fill=none stroke=currentColor stroke-width=1.5 stroke-linecap=round stroke-linejoin=round><polygon points=\\'5 3 19 12 5 21 5 3\\'/></svg></div>'" />`
    : `<div class="vc-thumb-fallback">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"/></svg>
        <span class="vc-thumb-fallback-text">${t('videoWatch') || 'Video'}</span>
       </div>`;

  return `
    <article class="${cardClass}" data-vid="${esc(vidId)}">
      ${boost ? `<div class="boost-banner">${t('boostBanner') || '⚡ Fast fertig — noch 1 Support!'}</div>` : ''}

      <div class="vc-main">
        <div class="vc-thumb-wrap${locked ? ' vc-thumb-wrap--locked' : ''}">
          ${thumbHtml}
        </div>

        <div class="vc-info">
          <div class="vc-badges">
            ${sentiment}
            ${round >= 2 ? `<span class="round-pill round-pill--r${round}">R${round}</span>` : ''}
            ${_creatorTimeBadge(ownerUser)}
          </div>
          <div class="vc-owner">
            <div class="feed-card__avatar feed-card__avatar--sm" style="background:${ownerUser?.avatar ? 'transparent' : gradient}" aria-hidden="true">
              ${ownerUser?.avatar ? `<img src="${esc(ownerUser.avatar)}" alt="${owner.slice(0,2).toUpperCase()}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block">` : owner.slice(0, 2).toUpperCase()}
            </div>
            <div class="vc-owner-info">
              <span class="vc-owner-name">${trust}${verBadge} @${esc(owner)}</span>
              ${teamPill}
            </div>
          </div>
          ${vidTitle
            ? `<div class="vc-caption" data-expanded="false">
                <div class="vc-caption__text">${esc(vidTitle)}</div>
                <div class="vc-caption__footer">
                  <button class="vc-caption__more" data-action="caption:toggle">${t('more') || '...mehr'}</button>
                  <button class="vc-caption__copy" data-action="caption:copy" data-caption="${esc(vidTitle)}" title="${t('copy') || 'Kopieren'}">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                  </button>
                </div>
              </div>`
            : `<div class="vc-url-row">
                <span class="feed-card__url-icon">${isTikTok ? _ttIcon() : _linkIcon()}</span>
                <span class="vc-url-text">${esc(urlShort)}${urlShort.length >= 38 ? '…' : ''}</span>
               </div>`}
          ${v.postedAt ? `<div class="feed-card__time">${timeAgo(v.postedAt, state.lang)}</div>` : ''}
          <div class="vc-progress-row">
            ${goalPill(round >= 2 ? r2 : r1, round >= 2 ? r2n : r1n, t('slotsLabel') || 'Slots', { urgent })}
            ${urgent ? `<span class="vc-urgent">${t('feedUrgent').replace('{n}', slotsLeft)}</span>` : ''}
          </div>
        </div>
      </div>

      ${locked ? `<div class="feed-lock-hint">${t('supportLocked') || '🔒 Erst Video posten, dann supporten'}</div>` : ''}

      <button class="${ctaClass}" ${ctaDisabled}
        data-action="${locked ? '' : 'support:open'}" data-vid="${esc(vidId)}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
        ${locked ? (t('supportLockedBtn') || 'Support gesperrt') : t('supportBtn')}
      </button>
    </article>
  `;
}

// ── Creator time badge ─────────────────────────────────────
const _CREATOR_TZ = {
  de: { flag: '🇩🇪', tz: 'Europe/Berlin'   },
  en: { flag: '🇬🇧', tz: 'Europe/London'   },
  id: { flag: '🇮🇩', tz: 'Asia/Jakarta'    },
  it: { flag: '🇮🇹', tz: 'Europe/Rome'     },
  es: { flag: '🇪🇸', tz: 'Europe/Madrid'   },
  tr: { flag: '🇹🇷', tz: 'Europe/Istanbul' },
  ar: { flag: '🇸🇦', tz: 'Asia/Riyadh'     },
  zh: { flag: '🇨🇳', tz: 'Asia/Shanghai'   },
  ja: { flag: '🇯🇵', tz: 'Asia/Tokyo'      },
  pl: { flag: '🇵🇱', tz: 'Europe/Warsaw'   },
};

function _tzText(tz) {
  try {
    const parts = new Intl.DateTimeFormat('en', {
      hour:'2-digit', minute:'2-digit', hour12:false, timeZone:tz
    }).formatToParts(new Date());
    const h = +parts.find(p => p.type==='hour').value % 24;
    const m = parts.find(p => p.type==='minute').value.padStart(2,'0');
    return {
      timeStr: `${String(h).padStart(2,'0')}:${m}`,
      emoji: h>=6 && h<19 ? '☀️' : h>=19 && h<21 ? '🌇' : '🌙',
      dot:   h>=8 && h<22 ? 'green' : (h>=6&&h<8)||h>=22 ? 'yellow' : 'red',
    };
  } catch(e) { return { timeStr:'--:--', emoji:'☀️', dot:'green' }; }
}

function _tzOffset(tz) {
  try {
    const p = new Intl.DateTimeFormat('en', { timeZoneName:'shortOffset', timeZone:tz })
      .formatToParts(new Date());
    return p.find(x => x.type === 'timeZoneName')?.value || '';
  } catch(e) { return ''; }
}

function _creatorTimeBadge(ownerUser) {
  const meta = ownerUser?.lang ? _CREATOR_TZ[ownerUser.lang] : null;
  if (!meta) return '';
  const { timeStr, emoji, dot } = _tzText(meta.tz);
  const city    = meta.tz.split('/').pop().replace(/_/g, '\u00a0');
  const offset  = _tzOffset(meta.tz);
  const tooltip = offset ? `${city} · ${offset}` : city;
  return `<span class="vc-time-badge" data-tz="${meta.tz}" data-flag="${meta.flag}" data-tooltip="${tooltip}"><span class="ll-dot ll-dot--${dot}"></span>${meta.flag} ${timeStr} ${emoji}</span>`;
}

let _cardTimerId = null;
function _startCardTimer() {
  if (_cardTimerId) clearInterval(_cardTimerId);
  _cardTimerId = setInterval(() => {
    document.querySelectorAll('.vc-time-badge[data-tz]').forEach(el => {
      const { timeStr, emoji, dot } = _tzText(el.dataset.tz);
      el.innerHTML = `<span class="ll-dot ll-dot--${dot}"></span>${el.dataset.flag} ${timeStr} ${emoji}`;
    });
  }, 60000);
}

// ── Pool-Puls ──────────────────────────────────────────────
let _pulseTimer = null;

function _poolPulseSection() {
  const today   = _wibDateKey(new Date());
  const members = state.db.members || {};
  const videos  = state.db.videos  || {};

  const todayCount = Object.values(members).reduce((sum, m) => {
    const days = m.supportDays || m.activeDays || [];
    return sum + (days.includes(today) ? 1 : 0);
  }, 0);

  let topUser = null, topVal = 0;
  Object.entries(members).forEach(([k, m]) => {
    if (m.ghost) return;
    if ((m.weeklyGiven || 0) > topVal) { topVal = m.weeklyGiven; topUser = k; }
  });

  const newVid = Object.values(videos)
    .filter(v => {
      if (!v.postedAt || new Date(v.postedAt).toISOString().slice(0, 10) !== today) return false;
      const ok = v.ownerKey || v.owner || '';
      return !ok || !state.db.members?.[ok]?.ghost;
    })
    .sort((a, b) => (b.postedAt || 0) - (a.postedAt || 0))[0];

  return `
    <div class="pool-pulse" id="pool-pulse">
      <div class="pool-pulse__title">⚡ ${t('poolPulse') || 'Pool-Puls'}</div>
      <div class="pool-pulse__stats">
        <div class="pool-pulse__stat">
          <div class="pool-pulse__stat-val">${todayCount}</div>
          <div class="pool-pulse__stat-label">${t('todaySupports') || 'Heute supportet'}</div>
        </div>
        ${(topUser || newVid) ? `<div class="pool-pulse__right">
          ${topUser ? `<div class="pool-pulse__stat">
            <div class="pool-pulse__stat-val pool-pulse__stat-val--name">@${esc(fbDec(topUser))}</div>
            <div class="pool-pulse__stat-label">${t('topToday') || 'Top heute'} · ${topVal}×</div>
          </div>` : ''}
          ${newVid ? `<div class="pool-pulse__stat">
            <div class="pool-pulse__stat-val pool-pulse__stat-val--name">@${esc(fbDec(newVid.ownerKey || newVid.owner || '?'))}</div>
            <div class="pool-pulse__stat-label">${t('newHighlight') || 'Neu im Pool'}</div>
          </div>` : ''}
        </div>` : ''}
      </div>
    </div>
  `;
}

function _startPulseTimer() {
  clearInterval(_pulseTimer);
  _pulseTimer = setInterval(() => {
    const el = document.getElementById('pool-pulse');
    if (!el) { clearInterval(_pulseTimer); return; }
    el.outerHTML = _poolPulseSection();
  }, 30000);
}

// ── Balance Tab ────────────────────────────────────────────
function _renderBalanceTab(given, recv, bal, u) {
  const isSuper    = given >= SUPER_THRESH_H;
  const cooldownMs = isSuper ? SUPER_MS_H : R1_MS;
  const cooldown   = u.lastPost && (Date.now() - u.lastPost) < cooldownMs;
  const balPct     = Math.max(0, Math.min(100, ((bal + BAL_CAP) / (BAL_CAP * 2)) * 100));
  const balClass   = bal > 0 ? 'positive' : bal < 0 ? 'negative' : 'neutral';

  return `
    <div class="balance-wrap">
      <div class="balance-card card--glass">
        <div class="balance-card__label">${t('balance') || 'Guthaben'}</div>
        ${balanceMeter(bal, BAL_CAP)}
      </div>

      <div class="balance-stats">
        <div class="balance-stat">
          <div class="balance-stat__num">${given}</div>
          <div class="balance-stat__label">${t('given') || 'Gegeben'}</div>
        </div>
        <div class="balance-stat-divider"></div>
        <div class="balance-stat">
          <div class="balance-stat__num">${recv}</div>
          <div class="balance-stat__label">${t('recv') || 'Erhalten'}</div>
        </div>
      </div>

      ${cooldown ? `
        <div class="balance-cooldown">
          <div class="balance-cooldown__label">${t('cooldownLabel')}</div>
          ${circularTimer(u.lastPost + cooldownMs - Date.now(), cooldownMs, { id: 'home-ctimer', size: 64, stroke: 5 })}
        </div>
      ` : `
        <button class="btn btn--primary btn--full" data-action="post:open" style="margin-top:8px">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/></svg>
          ${t('postBtn') || 'Video posten'}
        </button>
      `}
    </div>
  `;
}

// ── Leaderboard Tab ────────────────────────────────────────
function _renderLeaderboardTab(cu) {
  const allEntries = Object.entries(state.db.members || {});

  // Pool-wide weekly total
  const weeklyTotal = allEntries.reduce((s, [, m]) => s + (m.weeklyGiven || 0), 0)
    + (state.db.archivedStats?.weeklyGiven || 0);

  // Members with any history — primary sort: weeklyGiven DESC, tiebreaker: stats.given DESC
  // This means: after reset all weeklyGiven=0 → order by total; during week leader rises instantly
  const members = allEntries
    .filter(([, m]) => !m.ghost && ((m.weeklyGiven || 0) > 0 || (m.stats?.given || 0) > 0))
    .sort(([, a], [, b]) => {
      const wDiff = (b.weeklyGiven || 0) - (a.weeklyGiven || 0);
      return wDiff !== 0 ? wDiff : (b.stats?.given || 0) - (a.stats?.given || 0);
    })
    .slice(0, 10)
    .map(([key, m]) => ({ key, ...m }));

  if (!members.length) {
    return emptyState('🏆', t('lbNoData'), t('lbNoDataSub'));
  }

  // "55/320" — weekly in accent, total dimmed
  const _score = (m) =>
    `${m.weeklyGiven || 0}<span class="lb-score__sep">/</span><span class="lb-score__total">${m.stats?.given || 0}</span>`;

  const _streak = (m) => {
    const days = m.supportDays || m.activeDays || [];
    let n = 0; const d = new Date();
    if (!days.includes(_wibDateKey(d))) d.setDate(d.getDate() - 1);
    while (days.includes(_wibDateKey(d))) { n++; d.setDate(d.getDate() - 1); }
    return n;
  };

  const top3      = members.slice(0, 3);
  const rest      = members.slice(3);
  const medals    = ['🥇', '🥈', '🥉'];
  const podiumH   = ['72px', '56px', '44px'];
  const podiumOrder = [top3[1], top3[0], top3[2]].filter(Boolean);

  return `
    <div class="lb-wrap">
      <div class="lb-header">
        <div class="lb-header__title">${t('lbTitle')}</div>
        <div class="lb-week-total">
          <div class="lb-week-total__ring">
            <span class="lb-week-total__num">${weeklyTotal}</span>
          </div>
          <div class="lb-week-total__label">${t('lbWeekTotal') || 'Pool-Supports diese Woche'}</div>
        </div>
      </div>

      ${top3.length >= 2 ? `
      <div class="lb-podium">
        ${podiumOrder.map((m, i) => {
          const orig = top3.indexOf(m);
          const grad = avatarGradient(m.key);
          const badge = isVerified(state.db.members?.[m.key]) ? VERIFIED_BADGE : '';
          const s = _streak(m);
          return `<div class="lb-podium__place lb-podium__place--${orig + 1}">
            <div class="lb-podium__avatar" style="background:${state.db.members?.[m.key]?.avatar ? 'transparent' : grad}">${state.db.members?.[m.key]?.avatar ? `<img src="${esc(state.db.members[m.key].avatar)}" alt="${(m.name || fbDec(m.key) || '?').slice(0,2).toUpperCase()}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block">` : (m.name || fbDec(m.key) || '?').slice(0,2).toUpperCase()}</div>
            <div class="lb-podium__medal">${medals[orig]}</div>
            <div class="lb-podium__name">${esc((m.name || fbDec(m.key) || '').split(' ')[0])}${badge}</div>
            ${s > 0 ? `<div class="lb-streak">🔥 ${s}</div>` : ''}
            <div class="lb-podium__score">${_score(m)}</div>
            <div class="lb-podium__bar" style="height:${podiumH[orig]}"></div>
          </div>`;
        }).join('')}
      </div>` : ''}

      ${rest.length > 0 ? `
      <div class="lb-list">
        ${rest.map((m, i) => {
          const grad = avatarGradient(m.key);
          const isMe = m.key === cu;
          const badge = isVerified(state.db.members?.[m.key]) ? VERIFIED_BADGE : '';
          const s = _streak(m);
          return `<div class="lb-row${isMe ? ' lb-row--me' : ''}">
            <div class="lb-row__rank">${i + 4}</div>
            <div class="lb-row__avatar" style="background:${state.db.members?.[m.key]?.avatar ? 'transparent' : grad}">${state.db.members?.[m.key]?.avatar ? `<img src="${esc(state.db.members[m.key].avatar)}" alt="${(m.name || fbDec(m.key) || '?').slice(0,2).toUpperCase()}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block">` : (m.name || fbDec(m.key) || '?').slice(0,2).toUpperCase()}</div>
            <div class="lb-row__name">${esc(m.name || fbDec(m.key) || '?')}${badge}${isMe ? ` <span class="lb-row__you">${t('lbYou')}</span>` : ''}${s > 0 ? ` <span class="lb-streak">🔥 ${s}</span>` : ''}</div>
            <div class="lb-row__score">${_score(m)}</div>
          </div>`;
        }).join('')}
      </div>` : ''}
    </div>
  `;
}

// ── Helpers ────────────────────────────────────────────────
function _openVideos(myKey) {
  return Object.values(state.db.videos || {}).filter(v => {
    if (v.status === 'done' || v.status === 'expired') return false;
    if (v.status === 'scheduled' && (v.scheduledFor || 0) > Date.now()) return false;
    if ((v.ownerKey || v.owner || '').toLowerCase() === myKey) return false;
    const ownerKey = v.ownerKey || v.owner || '';
    if (ownerKey && state.db.members?.[ownerKey]?.ghost) return false;
    const r1 = (v.r1Supporters || []).map(k => k.toLowerCase());
    const r2 = (v.r2Supporters || []).map(k => k.toLowerCase());
    if (r1.includes(myKey) || r2.includes(myKey)) return false;
    const rnd = v.round || 1;
    const r1n = v.r1Need || _r1Need();
    if (rnd === 1 && r1.length >= r1n) return false;
    if (rnd === 2 && r2.length >= R2_NEED) return false;
    return true;
  }).sort((a, b) => {
    const aLeft = (a.r1Need || _r1Need()) - (a.r1Supporters || []).length;
    const bLeft = (b.r1Need || _r1Need()) - (b.r1Supporters || []).length;
    return aLeft - bLeft;
  });
}

function _todaySupports(cu) {
  const today = _wibDateKey(new Date());
  const todayKey = today.replace(/-/g, '_');
  const u = state.db.members?.[cu] || {};
  const direct = u.todayGiven?.[todayKey];
  if (direct !== undefined) return direct;
  const days = u.supportDays || u.activeDays || [];
  if (!days.includes(today)) return 0;
  const cutoff = Date.now() - 86400000;
  const myKey = cu.toLowerCase();
  const cnt = Object.values(state.db.videos || {}).filter(v => {
    if ((v.postedAt || 0) < cutoff) return false;
    const r = [...(v.r1Supporters || []), ...(v.r2Supporters || [])].map(k => k.toLowerCase());
    return r.includes(myKey);
  }).length;
  return Math.max(cnt, 1);
}

function _wibDateKey(d) {
  return new Date(d.getTime() + 7 * 3600000).toISOString().slice(0, 10);
}

function _currentStreak(u) {
  const days = u.supportDays || u.activeDays || [];
  let streak = 0;
  const d = new Date();
  // supportDays are stored in WIB; allow today's grace if not yet supported today
  if (!days.includes(_wibDateKey(d))) d.setDate(d.getDate() - 1);
  while (true) {
    if (!days.includes(_wibDateKey(d))) break;
    streak++;
    d.setDate(d.getDate() - 1);
  }
  return streak;
}

function _sentimentBadge(v) {
  const age = v.postedAt ? Date.now() - v.postedAt : Infinity;
  const r1  = (v.r1Supporters || []).length;
  const r1n = v.r1Need || _r1Need();
  const slots = r1n - r1;

  if (slots <= 2 && slots > 0) return `<span class="sf-badge sf-badge--urgent">${t('badgeFull')}</span>`;
  if (age < 2 * 60 * 60 * 1000) return `<span class="sf-badge sf-badge--new">${t('badgeNew')}</span>`;
  if (age > 20 * 60 * 60 * 1000) return `<span class="sf-badge sf-badge--old">${t('badgeOld')}</span>`;
  if (r1 >= r1n * 0.7) return `<span class="sf-badge sf-badge--hot">${t('badgeHot')}</span>`;
  return '';
}

function _poolHealth(openCount) {
  const members  = Object.keys(state.db.members || {}).length;
  const activity = Object.values(state.db.members || {}).filter(m => {
    const today = new Date().toISOString().slice(0, 10);
    return (m.supportDays || m.activeDays || []).includes(today);
  }).length;

  const actScore  = members > 0 ? Math.round((activity / members) * 50) : 0;
  const vidScore  = Math.round(Math.min(openCount, 10) / 10 * 50);
  const score     = Math.min(100, actScore + vidScore);
  const color     = score >= 60 ? '#10b981' : score >= 30 ? '#f59e0b' : '#ef4444';

  return { score, color };
}

function _linkIcon() {
  return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`;
}

function _ttIcon() {
  return `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-2.88 2.5 2.89 2.89 0 0 1-2.89-2.89 2.89 2.89 0 0 1 2.89-2.89c.28 0 .54.04.79.1V9.01a6.32 6.32 0 0 0-.79-.05 6.34 6.34 0 0 0-6.34 6.34 6.34 6.34 0 0 0 6.34 6.34 6.34 6.34 0 0 0 6.33-6.34V8.69a8.18 8.18 0 0 0 4.78 1.52V6.76a4.85 4.85 0 0 1-1.01-.07z"/></svg>`;
}

function _registerHandlers() {
  on('home:tab', (el) => {
    _tab = el.dataset.tab || 'feed';
    render();
  });

  on('caption:toggle', (el) => {
    const wrap = el.closest('.vc-caption');
    if (!wrap) return;
    const expanded = wrap.dataset.expanded === 'true';
    wrap.dataset.expanded = expanded ? 'false' : 'true';
    el.textContent = expanded ? (t('more') || '...mehr') : (t('less') || 'weniger');
  });

  on('caption:copy', (el) => {
    const text = el.dataset.caption || '';
    if (!text) return;
    copyToClipboard(text).then(() => toast(t('copied') || 'Kopiert! ✓', 'success', 1500));
  });
}

let _weeklyTimer = null;

function _weeklyCountdownText() {
  const diff  = getNextFridayWIB() - Date.now();
  const days  = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const mins  = Math.floor((diff % 3600000) / 60000);
  const rem   = t('remaining') || 'noch';
  const when  = t('weeklyResetWhen') || 'Fr 00:00 WIB';
  return `🔄 ${t('weeklyResetLabel') || 'Wochen-Reset'}: ${when} · ${rem} ${days}${t('abbD')||'d'} ${hours}${t('abbH')||'h'} ${mins}${t('abbM')||'m'}`;
}

function _startWeeklyChipTimer() {
  clearInterval(_weeklyTimer);
  _weeklyTimer = setInterval(() => {
    const chip = document.getElementById('home-weekly-chip');
    if (!chip) { clearInterval(_weeklyTimer); return; }
    chip.textContent = _weeklyCountdownText();
  }, 60000);
}
