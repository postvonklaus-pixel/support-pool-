/* ═══════════════════════════════════════════════════════
   NOVA Support Pool — Admin Screen  (Part F)
   ═══════════════════════════════════════════════════════ */

import { state }   from '../state.js';
import { t }       from '../i18n.js?v=20261227a';
import { esc, avatarGradient, timeAgo, fbDec } from '../utils.js';
import { on }      from '../events.js';
import { writeDB, writeDBDirect } from '../firebase.js';
import { toast }   from '../components/toast.js';
import { confirm, openModal, closeModal } from '../components/modal.js';
import { getTemplates, TEMPLATES } from '../features/adminTemplates.js';
import { progressRing } from '../components/progress.js';
import { renderFairnessMeter } from '../features/fairnessMeter.js';

const TABS = ['overview', 'analytics', 'members', 'templates', 'videos', 'broadcast', 'groups', 'messages', 'friends', 'friendStats', 'teamApps'];
const _ADMIN_LOCALE_MAP = { de:'de-DE', en:'en-GB', id:'id-ID', it:'it-IT', es:'es-ES', tr:'tr-TR', ar:'ar-SA', zh:'zh-CN', ja:'ja-JP', pl:'pl-PL' };
let _tab          = 'overview';
let _memberSearch = '';
let _skipBcEcho   = false;
let _balAdjKey    = null;  // key of member being balance-adjusted
let _adminViewAs  = null;  // original admin key during impersonation
let _friendFilter    = 'all';
let _friendInput     = '';    // back-support paste text
let _teamSubTab      = 'apps';          // 'apps' | 'overview'
let _expandedTeams   = new Set();       // TIDs currently expanded in accordion
let _friendRecvId    = null;  // id set by +1 Zurück button — bypass text matching
let _editingAliasId  = null;  // card currently in alias-edit mode
let _parkedNames     = [];    // display names parked for later alias assignment
let _parkCountOnCreate = false; // flag: count +1 Zurück after creating friend via park flow

// ── Admin auth guard ───────────────────────────────────────
function _isAdmin(cu) {
  if (!cu) return false;
  const u = state.db.members?.[cu];
  if (!u || u.role !== 'admin') return false;
  return true;
}

export function render() {
  // Allow dashboard tile to deep-link directly to a tab
  if (state.ui._pendingAdminTab) {
    _tab = state.ui._pendingAdminTab;
    state.ui._pendingAdminTab = null;
  }

  // Skip echo-render triggered by bc:save so textarea keeps focus
  if (_skipBcEcho && _tab === 'broadcast') { _skipBcEcho = false; return; }
  _skipBcEcho = false;

  const el = document.getElementById('screen-admin');
  if (!el) return;

  const cu = state.currentUser;
  if (!_isAdmin(cu)) {
    el.innerHTML = `
      <div class="admin-denied">
        <div class="admin-denied__icon">🔒</div>
        <div class="admin-denied__title">${t('adminDenied')}</div>
        <div class="admin-denied__sub">${t('adminDeniedSub')}</div>
      </div>`;
    return;
  }

  // Impersonation back bar (injected into body, persists across screens)
  _syncViewBar();

  el.innerHTML = `
    <div class="admin-tab-bar">
      ${TABS.map(tab => `
        <button class="admin-tab ${_tab===tab?'admin-tab--active':''}"
          data-action="admin:tab" data-tab="${tab}">
          ${_tabLabel(tab)}
        </button>
      `).join('')}
    </div>
    <div class="admin-content">
      ${_tab === 'overview'   ? _renderOverview()   : ''}
      ${_tab === 'analytics'  ? _renderAnalytics()  : ''}
      ${_tab === 'members'    ? _renderMembers()    : ''}
      ${_tab === 'templates'  ? _renderTemplates()  : ''}
      ${_tab === 'videos'     ? _renderVideos()     : ''}
      ${_tab === 'broadcast'  ? _renderBroadcast()  : ''}
      ${_tab === 'groups'     ? _renderGroups()     : ''}
      ${_tab === 'messages'   ? _renderMessages()   : ''}
      ${_tab === 'friends'     ? _renderFriends()     : ''}
      ${_tab === 'friendStats' ? _renderFriendStats() : ''}
      ${_tab === 'teamApps'   ? _renderTeamApps()   : ''}
    </div>
  `;

  _registerHandlers();
}

export function switchAdminTab(tab) {
  if (window._analyticsInterval) { clearInterval(window._analyticsInterval); window._analyticsInterval = null; }
  if (TABS.includes(tab)) _tab = tab;
  render();
}

export function toggleGroupAccordion(groupId) {
  const body = document.querySelector(`.admin-group[data-gid="${CSS.escape(groupId)}"] .admin-group__body`);
  if (body) body.classList.toggle('hidden');
}

// ── Tab labels ─────────────────────────────────────────────
function _tabLabel(tab) {
  return {
    overview:   t('adminTabOverview'),
    analytics:  t('adminTabAnalytics') || 'Analytik',
    members:    t('adminTabMembers'),
    templates:  t('adminTabTemplates') || 'Kommentare',
    videos:     t('videos') || 'Videos',
    broadcast:  t('adminTabBroadcast'),
    groups:     t('adminTabGroups'),
    messages:   t('weeklyMsgTitle') || 'Nachrichten',
    friends:     'Meine Freunde',
    friendStats: '📊 Statistik',
    teamApps:    '🏢 Team-Anträge',
  }[tab] || tab;
}

// ── Analytics helpers ──────────────────────────────────────
function _pct(part, total) {
  return total > 0 ? Math.round(part / total * 100) : 0;
}

function _getLangFlag(lang) {
  const flags = { de:'🇩🇪', en:'🇬🇧', id:'🇮🇩', it:'🇮🇹', es:'🇪🇸', tr:'🇹🇷', ar:'🇸🇦', zh:'🇨🇳', ja:'🇯🇵', pl:'🇵🇱' };
  return flags[lang] || '🏳️';
}

function _collectAnalytics() {
  const now      = Date.now();
  const members   = Object.values(state.db.members || {});
  const allVids   = Object.values(state.db.videos  || {});
  const msgCount  = Object.keys(state.db.messages  || {}).length;
  const poolMsgs  = Object.keys(state.db.chat?.pool?.messages || {}).length;

  const active  = members.filter(m => m.status === 'active' && m.role !== 'admin');
  const tenMinAgo = now - 10 * 60 * 1000;
  const online  = members.filter(m => (m.lastSeen || 0) > tenMinAgo).length;
  const total   = members.filter(m => m.role !== 'admin').length;
  const inactive = members.filter(m => m.status === 'inactive' && m.role !== 'admin').length;

  const openVids = allVids.filter(v => v.status === 'open').length;
  const doneVids = allVids.filter(v => v.status === 'done').length;
  const expVids  = allVids.filter(v => v.status === 'expired').length;

  const totalGiven = active.reduce((s, m) => s + (m.stats?.given || 0), 0);
  const totalRecv  = active.reduce((s, m) => s + (m.stats?.received || 0), 0);
  const avgBal     = active.length ? ((totalGiven - totalRecv) / active.length).toFixed(1) : '0';

  // Weekly total
  const weeklyTotal = members.reduce((s, m) => s + (m.weeklyGiven || 0), 0)
    + (state.db.archivedStats?.weeklyGiven || 0);

  // Language distribution
  const langMap = {};
  members.filter(m => m.role !== 'admin' && m.status === 'active').forEach(m => {
    const l = m.lang || 'de';
    langMap[l] = (langMap[l] || 0) + 1;
  });
  const langDist = Object.entries(langMap)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  // Top users by weeklyGiven
  const topUsers = [...active]
    .filter(m => (m.weeklyGiven || 0) > 0)
    .sort((a, b) => (b.weeklyGiven || 0) - (a.weeklyGiven || 0))
    .slice(0, 5);

  // Top videos by r1Supporters count
  const topVids = allVids
    .filter(v => v.status === 'open')
    .map(v => ({ ...v, suppCount: (v.r1Supporters || []).length }))
    .sort((a, b) => b.suppCount - a.suppCount)
    .slice(0, 5);

  // 7-day trend: new member registrations per day (midnight boundaries)
  const dayMs = 86400000;
  const trend = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now);
    d.setDate(d.getDate() - (6 - i));
    d.setHours(0, 0, 0, 0);
    const dayStart = d.getTime();
    const dayEnd   = dayStart + dayMs;
    return members.filter(m => {
      const joinTs = m.joinedAt || m.joined || 0;
      return joinTs >= dayStart && joinTs < dayEnd;
    }).length;
  });

  // Warnings
  const warnings = [];
  const negBal = active.filter(m => (m.stats?.given || 0) - (m.stats?.received || 0) < -5);
  if (negBal.length > 0) warnings.push(`⚠️ ${negBal.length} Mitglieder mit Balance < −5`);
  const soonExp = allVids.filter(v => v.status === 'open' && v.expiresAt && v.expiresAt - now < 2 * dayMs).length;
  if (soonExp > 0) warnings.push(`⏰ ${soonExp} Videos laufen in < 48h ab`);
  if (inactive > active.length * 0.3) warnings.push(`📉 ${inactive} inaktive Mitglieder (>${Math.round(inactive/(inactive+active.length)*100)}%)`);

  return { active: active.length, online, total, inactive, openVids, doneVids, expVids,
    msgCount, poolMsgs, avgBal, weeklyTotal, langDist, topUsers, topVids, trend, warnings };
}

// ── Ticket 9: Retention-Kohorten ──────────────────────────
// W1–W4: % of members who had at least one support-day in the
// given week-window after joining. Only members who have been
// in the pool long enough to have that week are counted.
function _computeRetentionCohorts() {
  const members  = Object.values(state.db.members || {});
  const WIB_OFF  = 7 * 3600000;
  const DAY_MS   = 86400000;
  const now      = Date.now();
  const weeks    = [
    { label: 'W1', start: 0,  end: 7  },
    { label: 'W2', start: 7,  end: 14 },
    { label: 'W3', start: 14, end: 21 },
    { label: 'W4', start: 21, end: 28 },
  ];
  function wibDate(ts) { return new Date(ts + WIB_OFF).toISOString().slice(0, 10); }
  function shiftDay(d, n) { return new Date(new Date(d + 'T00:00:00Z').getTime() + n * DAY_MS).toISOString().slice(0, 10); }

  return weeks.map(w => {
    const eligible = members.filter(m => {
      const j = m.joinedAt || m.joined || 0;
      return j > 0 && (now - j) >= w.end * DAY_MS;
    });
    if (!eligible.length) return { label: w.label, pct: null, count: 0, retained: 0 };
    const retained = eligible.filter(m => {
      const joinDate = wibDate(m.joinedAt || m.joined);
      const ws = shiftDay(joinDate, w.start);
      const we = shiftDay(joinDate, w.end);
      return (m.supportDays || []).some(d => d >= ws && d < we);
    }).length;
    return { label: w.label, pct: Math.round((retained / eligible.length) * 100), count: eligible.length, retained };
  });
}

function _renderRetentionTable(cohorts) {
  if (cohorts.every(c => c.count === 0)) {
    return `<div class="an-empty">— ${t('analyticsRetentionNA') || 'noch nicht messbar'}</div>`;
  }
  return `<table class="an-ret-table">
    <tbody>
    ${cohorts.map(c => {
      if (c.pct === null) return `
        <tr>
          <td class="an-ret__week">${c.label}</td>
          <td colspan="3" class="an-ret__na">${t('analyticsRetentionNA') || 'noch nicht messbar'}</td>
        </tr>`;
      const color = c.pct >= 60 ? 'var(--accent-success,#22c55e)'
                  : c.pct >= 30 ? 'var(--accent-warning,#f59e0b)'
                  : 'var(--accent-danger,#ef4444)';
      return `
        <tr>
          <td class="an-ret__week">${c.label}</td>
          <td class="an-ret__bar-cell">
            <div class="an-ret__bar-wrap"><div class="an-ret__bar" style="width:${c.pct}%;background:${color}"></div></div>
          </td>
          <td class="an-ret__pct" style="color:${color}">${c.pct}%</td>
          <td class="an-ret__detail">${c.retained}/${c.count}</td>
        </tr>`;
    }).join('')}
    </tbody>
  </table>`;
}

function _renderAnalytics() {
  const a = _collectAnalytics();
  const trendMax = Math.max(...a.trend, 1);
  const locale = _ADMIN_LOCALE_MAP[state.lang] || 'de-DE';
  // Build labels for the last 7 days (oldest first)
  const trendLabels = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(Date.now() - (6 - i) * 86400000);
    return d.toLocaleDateString(locale, { weekday: 'short' });
  });

  const trendBars = a.trend.map((v, i) => {
    const h = Math.round((v / trendMax) * 48);
    return `<div class="an-trend-col">
      <div class="an-trend-bar" style="height:${h}px" title="${v}"></div>
      <div class="an-trend-label">${trendLabels[i]}</div>
    </div>`;
  }).join('');

  const topUsersHTML = a.topUsers.length ? a.topUsers.map((m, i) => {
    const medals = ['🥇','🥈','🥉','4.','5.'];
    const grad = avatarGradient(m.name || '?');
    const anMember = state.db.members?.[m.name];
    const anInit = (m.name||'?').slice(0,2).toUpperCase();
    return `<div class="an-row">
      <span class="an-medal">${medals[i]}</span>
      <div class="an-av" style="background:${anMember?.avatar ? 'transparent' : grad}">${anMember?.avatar ? `<img src="${esc(anMember.avatar)}" alt="${anInit}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block">` : anInit}</div>
      <span class="an-name">${esc(m.name||'?')}</span>
      <span class="an-val">${m.weeklyGiven||0}</span>
    </div>`;
  }).join('') : `<div class="an-empty">—</div>`;

  const topVidsHTML = a.topVids.length ? a.topVids.map(v => {
    const ownerRaw = v.ownerKey || v.owner || '?';
    const owner    = fbDec(ownerRaw).replace(/^@/, '');
    const grad = avatarGradient(ownerRaw);
    const anVidMember = state.db.members?.[ownerRaw];
    const pct = Math.min(100, Math.round(v.suppCount / (v.r1Need || 10) * 100));
    return `<div class="an-row">
      <div class="an-av" style="background:${anVidMember?.avatar ? 'transparent' : grad}">${anVidMember?.avatar ? `<img src="${esc(anVidMember.avatar)}" alt="${owner.slice(0,2).toUpperCase()}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block">` : owner.slice(0,2).toUpperCase()}</div>
      <div class="an-row__body">
        <span class="an-name">@${esc(owner)}</span>
        <div class="admin-vid-prog"><div class="admin-vid-prog__bar"><div style="width:${pct}%"></div></div><span>${v.suppCount}/${v.r1Need||10}</span></div>
      </div>
    </div>`;
  }).join('') : `<div class="an-empty">—</div>`;

  const langHTML = a.langDist.length ? a.langDist.map(([lang, count]) => {
    const pct = _pct(count, a.active);
    return `<div class="an-lang-row">
      <span class="an-lang-flag">${_getLangFlag(lang)}</span>
      <span class="an-lang-name">${lang.toUpperCase()}</span>
      <div class="an-lang-bar"><div style="width:${pct}%"></div></div>
      <span class="an-lang-count">${count}</span>
    </div>`;
  }).join('') : `<div class="an-empty">—</div>`;

  const warningsHTML = a.warnings.length
    ? a.warnings.map(w => `<div class="an-warning">${w}</div>`).join('')
    : `<div class="an-no-warn">✅ ${t('analyticsNoWarnings') || 'Keine Warnungen'}</div>`;

  // Start auto-refresh (interval is cleared in switchAdminTab)
  if (!window._analyticsInterval) {
    window._analyticsInterval = setInterval(renderAnalyticsTab, 60000);
  }

  return `
    <div class="admin-analytics">
      <div class="an-header">
        <span class="an-title">${t('analyticsTitle') || '📊 Live-Analytik'}</span>
        <button class="btn btn--ghost btn--sm" data-action="analytics:refresh">${t('analyticsRefresh') || '🔄 Aktualisieren'}</button>
      </div>

      <div class="admin-stat-grid">
        ${_kpi('👥', a.active, t('analyticsMembers') || 'Aktive')}
        ${_kpi('🟢', a.online, t('analyticsOnline') || 'Online')}
        ${_kpi('🎬', a.openVids, t('analyticsVideos') || 'Videos offen')}
        ${_kpi('📊', a.weeklyTotal, t('analyticsSupports') || 'Supports/Woche')}
        ${_kpi('💬', a.poolMsgs, t('analyticsMessages') || 'Pool-Nachrichten')}
        ${_kpi('⚖️', a.avgBal, t('analyticsAvgBal') || 'Ø Balance')}
      </div>

      <div class="an-funnel">
        <div class="an-section-title">${t('analyticsFunnel') || 'Pool-Funnel'}</div>
        <div class="an-funnel-row">
          <div class="an-funnel-item" style="width:100%"><span>${a.total}</span>${t('adminTabMembers')||'Gesamt'}</div>
          <div class="an-funnel-item" style="width:${_pct(a.active,a.total)}%"><span>${a.active}</span>Aktiv (${_pct(a.active,a.total)}%)</div>
          <div class="an-funnel-item" style="width:${_pct(a.online,a.total)}%"><span>${a.online}</span>Online (${_pct(a.online,a.total)}%)</div>
        </div>
      </div>

      <div class="an-two-col">
        <div class="an-card">
          <div class="an-section-title">${t('analyticsTopUsers') || '🏆 Top Mitglieder'}</div>
          ${topUsersHTML}
        </div>
        <div class="an-card">
          <div class="an-section-title">${t('analyticsTopVideos') || '🎬 Top Videos'}</div>
          ${topVidsHTML}
        </div>
      </div>

      <div class="an-card">
        <div class="an-section-title">${t('analyticsTrend') || '📈 Neue Mitglieder (7 Tage)'}</div>
        <div class="an-trend">${trendBars}</div>
      </div>

      <div class="an-card">
        <div class="an-section-title">${t('analyticsLangDist') || '🌍 Sprachverteilung'}</div>
        ${langHTML}
      </div>

      <div class="an-card">
        <div class="an-section-title">${t('analyticsWarnings') || '⚠️ Warnungen'}</div>
        ${warningsHTML}
      </div>

      <div class="an-card">
        <div class="an-section-title">${t('analyticsRetention') || '🔁 Retention-Kohorten'}</div>
        <div class="an-ret-sub">${t('analyticsRetentionSub') || 'Anteil je Woche nach Beitritt mit mind. 1 Support-Tag'}</div>
        ${_renderRetentionTable(_computeRetentionCohorts())}
      </div>
    </div>
  `;
}

export function renderAnalyticsTab() {
  if (_tab !== 'analytics') return;
  const content = document.querySelector('.admin-content');
  if (content) content.innerHTML = _renderAnalytics();
}

// ── Overview ───────────────────────────────────────────────
function _renderOverview() {
  const members  = Object.values(state.db.members || {});
  const active   = members.filter(m => m.status === 'active' && m.role !== 'admin').length;
  const online   = members.filter(m => (m.lastSeen || 0) > Date.now() - 10 * 60 * 1000).length;
  const groups   = Object.keys(state.db.groups || {}).length + Object.keys(state.db.teams || {}).length;
  const allVids  = Object.values(state.db.videos || {});
  const openVids = allVids.filter(v => v.status !== 'done' && v.status !== 'expired').length;
  const totalMsg = Object.keys(state.db.messages || {}).length;
  const weeklyTotal = members.reduce((s, m) => s + (m.weeklyGiven || 0), 0)
    + (state.db.archivedStats?.weeklyGiven || 0);

  const topThisWeek = members
    .filter(m => (m.weeklyGiven || 0) > 0)
    .sort((a, b) => (b.weeklyGiven||0) - (a.weeklyGiven||0))
    .slice(0, 3);

  const doneVids = allVids.filter(v => v.status === 'done').length;
  const donePct  = allVids.length > 0 ? Math.round(doneVids / allVids.length * 100) : 0;

  return `
    <div class="admin-overview">
      <div class="admin-stat-grid">
        ${_kpi('👥', active, t('adminTabMembers'))}
        ${_kpi('🟢', online, t('online') || 'Online')}
        ${_kpi('🎯', openVids, t('adminKpiOpen'))}
        ${_kpi('📊', weeklyTotal, t('adminKpiWeekly'))}
        ${_kpi('🏠', groups, t('adminTabGroups'))}
        ${_kpi('💬', totalMsg, t('adminKpiMessages'))}
      </div>

      <div class="admin-rings-row">
        ${progressRing(online, Math.max(active, 1), { label: 'Online', size: 64, color: 'var(--success, #10b981)' })}
        ${progressRing(doneVids, Math.max(allVids.length, 1), { label: 'Videos', size: 64, color: 'var(--accent-primary)' })}
        ${progressRing(weeklyTotal, Math.max(weeklyTotal, active * 5, 1), { label: t('wkLabel') || 'Woche', size: 64, color: 'var(--accent-warning, #f59e0b)' })}
      </div>

      ${topThisWeek.length ? `
      <div class="admin-section">
        <div class="admin-section__title">🏆 ${t('adminTopWeek')}</div>
        ${topThisWeek.map((m, i) => {
          const medals = ['🥇','🥈','🥉'];
          const grad = avatarGradient(m.name || '?');
          const ovMember = state.db.members?.[m.name];
          const ovInit = (m.name||'?').slice(0,2).toUpperCase();
          return `<div class="admin-mini-row">
            <span>${medals[i]}</span>
            <div class="admin-mini-avatar" style="background:${ovMember?.avatar ? 'transparent' : grad}">${ovMember?.avatar ? `<img src="${esc(ovMember.avatar)}" alt="${ovInit}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block">` : ovInit}</div>
            <span class="admin-mini-name">${esc(m.name||'?')}</span>
            <span class="admin-mini-score">${m.weeklyGiven||0}</span>
          </div>`;
        }).join('')}
      </div>` : ''}

      <div class="admin-section">
        ${renderFairnessMeter()}
      </div>

      ${(() => {
        const spot = state.db.spotlight?.currentWeek;
        const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
        const hasWinner = !!(spot?.winnerName && spot?.calculatedAt && spot.calculatedAt > weekAgo);

        // Top-Video dieser Woche (live, unabhängig vom berechneten Gewinner)
        let topVidOwner = null, topVidCount = 0;
        Object.values(state.db.videos || {}).forEach(v => {
          if ((v.postedAt || 0) < weekAgo) return;
          if (!v.link) return;
          if (v.status === 'done' || v.status === 'expired') return;
          const cnt = (v.r1Supporters?.length || 0) + (v.r2Supporters?.length || 0);
          if (cnt > topVidCount) { topVidCount = cnt; topVidOwner = v.ownerKey || v.owner || null; }
        });
        const topMbr = topVidOwner ? (state.db.members?.[topVidOwner] || {}) : null;
        const topName = topMbr?.name || topVidOwner || '—';

        const calcDate = hasWinner
          ? new Date(spot.calculatedAt).toLocaleDateString('de-DE', { weekday:'short', day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' })
          : '—';

        return `<div class="admin-section" style="border:1px solid rgba(212,175,55,0.30);border-radius:12px;padding:12px 14px;background:rgba(212,175,55,0.04)">
          <div class="admin-section__title" style="color:#D4AF37">🏆 Spotlight-Kontrolle</div>
          <div style="font-size:13px;color:var(--text-secondary);margin-bottom:10px">
            <div style="margin-bottom:4px"><span style="color:var(--text-tertiary)">Aktueller Gewinner:</span>
              ${hasWinner
                ? `<strong style="color:#D4AF37"> @${esc(spot.winnerName)}</strong> · ${spot.supportCount} Sup. · ${calcDate}`
                : ' <span style="color:var(--text-tertiary)">Kein Gewinner diese Woche</span>'}
            </div>
            <div><span style="color:var(--text-tertiary)">Stärktes Video jetzt:</span>
              ${topVidOwner
                ? `<strong> @${esc(topName)}</strong> · ${topVidCount} Supporter`
                : ' <span style="color:var(--text-tertiary)">Keine Videos diese Woche</span>'}
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn btn--ghost btn--sm" data-action="admin:spotlight:recalc"
              style="border-color:rgba(212,175,55,0.40);color:#D4AF37;font-size:12px">
              🔄 Spotlight neu berechnen
            </button>
            <button class="btn btn--ghost btn--sm" data-action="admin:spotlight:previewcert"
              style="border-color:rgba(212,175,55,0.40);color:#D4AF37;font-size:12px">
              🖼 Zertifikat vorschauen
            </button>
          </div>
        </div>`;
      })()}

      <div class="admin-section">
        <div class="admin-section__title">⚡ ${t('adminActionsTitle')}</div>
        <div class="admin-actions-row">
          <button class="btn btn--ghost btn--sm" data-action="admin:week:reset">🔄 ${t('adminWeekResetBtn')}</button>
          <button class="btn btn--ghost btn--sm" data-action="admin:vid:cleanup">🧹 ${t('adminExpiredBtn')}</button>
          <button class="btn btn--ghost btn--sm" data-action="admin:week:recap">📊 ${t('adminRecapBtn')}</button>
          <button class="btn btn--ghost btn--sm" data-action="admin:group:clean">🧹 ${t('adminGroupCleanBtn') || 'Gruppen bereinigen'}</button>
          <button class="btn btn--ghost btn--sm" data-action="admin:reactivate:all">✅ ${t('adminReactivateAllBtn') || 'Alle reaktivieren'}</button>
        </div>
      </div>
    </div>
  `;
}

function _kpi(icon, val, label) {
  return `<div class="admin-kpi">
    <div class="admin-kpi__icon">${icon}</div>
    <div class="admin-kpi__val">${val}</div>
    <div class="admin-kpi__label">${label}</div>
  </div>`;
}

// ── Template Generator ─────────────────────────────────────
function _renderTemplates() {
  const lang      = state.lang || 'de';
  const defaults  = TEMPLATES[lang] || TEMPLATES.de;
  const custom    = state.db.settings?.tplLibrary || {};
  const curIdx    = state.db.settings?.tplIdx ?? 0;

  const rows = defaults.map((def, i) => {
    const text       = custom[i] ?? def;
    const isCustom   = custom[i] !== undefined && custom[i] !== def;
    const isCurrent  = i === (curIdx % defaults.length);
    return `
      <div class="tpl-row ${isCurrent ? 'tpl-row--active' : ''}">
        <div class="tpl-row__body">
          <div class="tpl-row__meta">
            <span class="tpl-row__idx">${i + 1}</span>
            ${isCurrent  ? `<span class="tpl-tag tpl-tag--cur">🔄 ${t('tplCurrent')}</span>` : ''}
            ${isCustom   ? `<span class="tpl-tag tpl-tag--custom">✏️ ${t('tplCustomized')}</span>` : ''}
          </div>
          <div class="tpl-row__text">${esc(text)}</div>
        </div>
        <button class="btn btn--ghost btn--sm tpl-edit-btn"
          data-action="tpl:edit" data-idx="${i}">${t('tplEdit')}</button>
      </div>
    `;
  }).join('');

  return `
    <div class="admin-tpl-wrap">
      <div class="admin-section__title" style="padding:0 0 var(--sp-2)">
        💬 ${t('tplGeneratorTitle')}
        <span class="admin-kpi-sub">${t('tplGeneratorSub')}</span>
      </div>
      <div class="tpl-list">${rows}</div>
    </div>
  `;
}

// ── Members ────────────────────────────────────────────────
function _renderMembers() {
  const all = Object.entries(state.db.members || {})
    .sort(([, a], [, b]) => {
      const aInactive = a.status === 'inactive';
      const bInactive = b.status === 'inactive';
      if (aInactive !== bInactive) return aInactive ? 1 : -1;
      return (b.stats?.given || 0) - (a.stats?.given || 0);
    });

  const filtered = _memberSearch
    ? all.filter(([k, m]) => fbDec(m.name || k).toLowerCase().includes(_memberSearch.toLowerCase()))
    : all;

  const groups  = state.db.groups || {};
  const grouped = {};
  const ungrouped = [];

  filtered.forEach(([key, m]) => {
    let found = false;
    Object.values(groups).forEach(g => {
      if ((g.members || []).includes(key)) {
        grouped[g.id] = grouped[g.id] || [];
        grouped[g.id].push([key, m]);
        found = true;
      }
    });
    // Also count members that have a new-system team_id as "grouped"
    if (!found && m.team_id && (state.db.teams || {})[m.team_id]) {
      const tid = m.team_id;
      grouped[tid] = grouped[tid] || [];
      grouped[tid].push([key, m]);
      found = true;
    }
    if (!found) ungrouped.push([key, m]);
  });

  const ungroupedTotal = Object.entries(state.db.members || {}).filter(([k, m]) => {
    if (m.status === 'inactive' || m.role === 'admin') return false;
    if (m.team_id && (state.db.teams || {})[m.team_id]) return false;
    return !Object.values(state.db.groups || {}).some(g => (g.members || []).includes(k));
  }).length;

  return `
    <div class="admin-search-bar">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
      <input class="admin-search-input" id="admin-member-search"
        placeholder="${t('adminSearchPH')}" value="${esc(_memberSearch)}"
        data-action="admin:member:search">
      ${ungroupedTotal > 0 && Object.keys(groups).length > 0 ? `
        <button class="btn btn--ghost btn--sm" style="white-space:nowrap;margin-left:6px;font-size:11px"
          data-action="admin:distribute-members">🔀 ${ungroupedTotal} verteilen</button>` : ''}
    </div>
    <div class="admin-member-list" id="admin-members-body">
      ${_memberListHTML(filtered, grouped, ungrouped, groups)}
    </div>
  `;
}

function _memberListHTML(filtered, grouped, ungrouped, groups) {
  const newTeams = state.db.teams || {};
  return `
      ${Object.entries(newTeams).sort(([,a],[,b])=>(a.name||'').localeCompare(b.name||'')).map(([tid, team]) => {
        const gm = grouped[tid] || [];
        if (!gm.length) return '';
        const statusColor = team.status==='verified'?'#22c55e':team.status==='locked'?'#ef4444':'#eab308';
        return `<div class="admin-group" data-gid="${esc(tid)}">
          <div class="admin-group__header" data-action="admin:group:toggle" data-group="${esc(tid)}" style="border-left:3px solid ${statusColor}">
            <span class="admin-group__name">🏢 ${esc(team.name)}</span>
            <span class="badge badge--primary">${gm.length}</span>
            <svg class="admin-group__chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
          </div>
          <div class="admin-group__body">
            ${gm.map(([k, m]) => _adminMemberRow(k, m)).join('')}
          </div>
        </div>`;
      }).join('')}
      ${Object.values(groups).sort((a, b) => (a.number||0) - (b.number||0)).map(g => {
        const gm = grouped[g.id] || [];
        if (!gm.length) return '';
        return `<div class="admin-group" data-gid="${esc(g.id)}">
          <div class="admin-group__header" data-action="admin:group:toggle" data-group="${esc(g.id)}">
            <span class="admin-group__name">${esc(g.name)}</span>
            <span class="badge badge--primary">${gm.length}</span>
            <svg class="admin-group__chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
          </div>
          <div class="admin-group__body">
            ${gm.map(([k, m]) => _adminMemberRow(k, m)).join('')}
          </div>
        </div>`;
      }).join('')}
      ${ungrouped.length ? `
        <div class="admin-group" data-gid="__ungrouped">
          <div class="admin-group__header" data-action="admin:group:toggle" data-group="__ungrouped">
            <span class="admin-group__name">${t('adminNoGroup')}</span>
            <span class="badge">${ungrouped.length}</span>
            ${Object.keys(groups).length ? `<button class="btn btn--ghost btn--sm" style="margin-left:auto;margin-right:8px;font-size:11px"
              data-action="admin:distribute-members">🔀 Verteilen</button>` : ''}
            <svg class="admin-group__chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
          </div>
          <div class="admin-group__body">
            ${ungrouped.map(([k, m]) => _adminMemberRow(k, m)).join('')}
          </div>
        </div>` : ''}
      ${!filtered.length ? `<div class="admin-empty">${t('adminNoResult')} "${esc(_memberSearch)}"</div>` : ''}
  `;
}

function _adminMemberRow(key, m) {
  const bal      = (m.stats?.given || 0) - (m.stats?.received || 0);
  const grad     = avatarGradient(key);
  const initials = fbDec(key).replace(/^@/, '').slice(0, 2).toUpperCase();
  const balCls   = bal > 0 ? 'pos' : bal < 0 ? 'neg' : '';
  const online   = (m.lastSeen || 0) > Date.now() - 10 * 60 * 1000;
  const ghosted  = m.ghost === true;
  const inactive = m.status === 'inactive' && !ghosted;
  const banned   = m.status === 'banned';
  const dimmed   = inactive || banned || ghosted;

  // ── Video-Status Badges (Live / Geplant) ─────────────────
  const mk = key.toLowerCase();
  const mvids = Object.values(state.db.videos || {})
    .filter(v => (v.ownerKey || v.owner || '').toLowerCase() === mk);
  const openCount  = mvids.filter(v => v.status === 'open').length;
  const schedCount = mvids.filter(v => v.status === 'scheduled').length;
  const vidBadges  = [
    openCount  ? `<span style="display:inline-flex;align-items:center;gap:3px;padding:2px 8px;border-radius:999px;background:#dcfce7;color:#15803d;font-size:11px;font-weight:700;line-height:1.4">🟢 ${openCount} Live</span>` : '',
    schedCount ? `<span style="display:inline-flex;align-items:center;gap:3px;padding:2px 8px;border-radius:999px;background:#fef9c3;color:#92400e;font-size:11px;font-weight:700;line-height:1.4">⏰ ${schedCount} Geplant</span>` : '',
  ].filter(Boolean).join('');

  const statusBadge = ghosted
    ? `<span class="badge badge--ghost" style="margin-left:4px;font-size:10px">👻 unsichtbar</span>`
    : inactive
    ? `<span class="badge badge--warning" style="margin-left:4px;font-size:10px">${t('memberInactive') || 'inaktiv'}</span>`
    : banned
    ? `<span class="badge badge--danger" style="margin-left:4px;font-size:10px">🚫 gesperrt</span>`
    : '';

  const teamBadge = m.team_id
    ? (() => { const tn = (state.db.teams || {})[m.team_id]?.name || m.team_id; return `<span class="badge" style="margin-left:4px;font-size:10px;background:var(--accent-10,#ede9fe);color:var(--accent-primary,#7c3aed)">🏢 ${esc(tn)}</span>`; })()
    : '';

  const restoreTitle = ghosted ? 'Wiederherstellen' : banned ? 'Entsperren' : 'Reaktivieren';

  return `<div class="admin-member-row${dimmed ? ' admin-member-row--inactive' : ''}">
    <div class="admin-member-row__top">
      <div class="admin-member-row__av-wrap">
        <div class="admin-member-row__av" style="background:${m.avatar ? 'transparent' : grad};opacity:${dimmed?'0.45':'1'}">${m.avatar ? `<img src="${esc(m.avatar)}" alt="${initials}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block">` : initials}</div>
        ${online && !dimmed ? '<span class="admin-member-row__online"></span>' : ''}
      </div>
      <div class="admin-member-row__body">
        <div class="admin-member-row__name">
          ${esc(fbDec(m.name || key).replace(/^@/, ''))}${m.role==='admin'?' 👑':''}${statusBadge}${teamBadge}
        </div>
        <div class="admin-member-row__meta">G:${m.stats?.given||0} · R:${m.stats?.received||0} · W:${m.weeklyGiven||0}</div>
        ${vidBadges ? `<div style="display:flex;gap:4px;margin-top:3px">${vidBadges}</div>` : ''}
      </div>
      <div class="admin-member-row__bal admin-member-row__bal--${balCls}">${bal > 0 ? '+' : ''}${bal}</div>
    </div>
    <div class="admin-member-row__actions">
      ${inactive || banned || ghosted ? `
        <button class="btn btn--ghost btn--icon btn--sm"
          data-action="admin:member:reactivate" data-key="${esc(key)}" title="${restoreTitle}" aria-label="Reaktivieren">
          ✓
        </button>
        <button class="btn btn--danger btn--icon btn--sm"
          data-action="admin:member:delete" data-key="${esc(key)}"
          data-wg="${m.weeklyGiven||0}" data-given="${m.stats?.given||0}" data-recv="${m.stats?.received||0}"
          title="Endgültig löschen" aria-label="Löschen">
          🗑️
        </button>
      ` : `
        <button class="btn btn--ghost btn--icon btn--sm"
          data-action="admin:member:assign-group" data-key="${esc(key)}" title="Team zuweisen" aria-label="Team">
          📁
        </button>
        <button class="btn btn--ghost btn--icon btn--sm"
          data-action="admin:member:set-team-admin" data-key="${esc(key)}"
          title="${t('adminTeamSetAdmin') || 'Team-Admin'}" aria-label="Team-Admin">
          👑
        </button>
        <button class="btn btn--ghost btn--icon btn--sm"
          data-action="admin:member:balance" data-key="${esc(key)}" title="Balance anpassen" aria-label="Balance">
          ⚖️
        </button>
        <button class="btn btn--ghost btn--icon btn--sm"
          data-action="admin:member:view-as" data-key="${esc(key)}" title="Als Mitglied anzeigen" aria-label="Ansehen">
          👁
        </button>
        <span class="admin-member-row__sep"></span>
        <button class="btn btn--ghost btn--icon btn--sm"
          data-action="admin:member:ghost" data-key="${esc(key)}" title="Unsichtbar machen" aria-label="Unsichtbar">
          👻
        </button>
        <button class="btn btn--ghost btn--icon btn--sm"
          data-action="admin:member:ban" data-key="${esc(key)}" title="Sperren" aria-label="Sperren">
          🚫
        </button>
        <button class="btn btn--ghost btn--icon btn--sm"
          data-action="admin:member:kick" data-key="${esc(key)}" title="Entfernen" aria-label="Entfernen">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      `}
    </div>
  </div>`;
}

// ── Videos ─────────────────────────────────────────────────
function _vidBulkToolbar() {
  const count = state._selectedVids?.size || 0;
  return `<div class="admin-vid-toolbar" id="admin-vid-toolbar">
    <button class="btn btn--ghost btn--sm" data-action="admin:vid:selectDone">☑ Abgeschl. wählen</button>
    <div class="admin-vid-toolbar__right">
      <span class="admin-vid-sel-badge" id="admin-vid-sel-badge" ${count ? '' : 'hidden'}>${count} gewählt</span>
      <button class="btn btn--danger btn--sm" data-action="admin:vid:bulkDelete" id="admin-vid-bulk-btn" ${count ? '' : 'hidden'}>🗑 ${count} löschen</button>
    </div>
  </div>`;
}

function _renderVideos() {
  const R1_NEED = 10;
  const STATUS_LBL = {
    done:      t('doneLabel')    || 'done',
    expired:   t('expired')      || 'expired',
    open:      t('adminKpiOpen') || 'open',
    scheduled: t('postSchedLabel')?.replace(/⏰\s*/,'') || 'scheduled',
  };
  const videos = Object.entries(state.db.videos || {})
    .sort(([,a],[,b]) => (b.postedAt||b.ts||0) - (a.postedAt||a.ts||0))
    .slice(0, 40);

  if (!videos.length) return `<div class="admin-empty">${t('adminNoVideos')}</div>`;

  if (!state._selectedVids) state._selectedVids = new Set();
  const sel = state._selectedVids;

  return `${_vidBulkToolbar()}<div class="admin-video-list">
    ${videos.map(([id, v]) => {
      const ownerRaw  = v.ownerKey || v.owner || '?';
      const owner     = fbDec(ownerRaw).replace(/^@/, '');
      const link      = v.link || v.url || '';
      const r1        = (v.r1Supporters || []).length;
      const r1n       = v.r1Need || R1_NEED;
      const pct       = Math.min(100, Math.round((r1/r1n)*100));
      const status    = v.status || 'open';
      const round     = v.round || 1;
      const grad      = avatarGradient(ownerRaw);
      const vidMember = state.db.members?.[ownerRaw];
      const isSelected = sel.has(id);

      return `<div class="admin-vid-row${isSelected ? ' admin-vid-row--selected' : ''}">
        <button class="admin-vid-chk-btn" data-action="admin:vid:toggleSelect" data-vid-id="${esc(id)}" aria-label="Auswählen">${isSelected ? '☑' : '☐'}</button>
        <div class="admin-vid-row__av" style="background:${vidMember?.avatar ? 'transparent' : grad}">${vidMember?.avatar ? `<img src="${esc(vidMember.avatar)}" alt="${owner.slice(0,2).toUpperCase()}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block">` : owner.slice(0,2).toUpperCase()}</div>
        <div class="admin-vid-row__body">
          <div class="admin-vid-row__owner">@${esc(owner)} <span class="round-pill round-pill--r${round}">R${round}</span></div>
          <div class="admin-vid-row__link">${esc(link.replace(/^https?:\/\/(www\.)?/,'').slice(0,36))}</div>
          <div class="admin-vid-prog">
            <div class="admin-vid-prog__bar"><div style="width:${pct}%"></div></div>
            <span>${r1}/${r1n}</span>
          </div>
        </div>
        <div class="admin-vid-row__actions">
          <span class="badge ${status==='done'?'badge--success':status==='expired'?'badge--warning':'badge--primary'}">${STATUS_LBL[status] || status}</span>
          <button class="btn btn--ghost btn--icon btn--sm" data-action="admin:vid:done" data-vid-id="${esc(id)}" title="Als Done markieren" aria-label="Done">✓</button>
          <button class="btn btn--danger btn--icon btn--sm" data-action="admin:vid:delete" data-vid-id="${esc(id)}" title="Löschen" aria-label="Löschen">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/></svg>
          </button>
        </div>
      </div>`;
    }).join('')}
  </div>`;
}

// ── Broadcast ──────────────────────────────────────────────
function _renderBroadcast() {
  const cur    = state.db.settings?.broadcast || '';
  const active = state.db.settings?.broadcastActive || false;

  return `
    <div class="admin-broadcast">
      <div class="admin-section__title">📢 ${t('adminBcTitle')}</div>
      <textarea id="broadcast-text" class="admin-textarea" rows="4"
        placeholder="${t('adminBcPH')}">${esc(cur)}</textarea>
      <div class="admin-bc-controls">
        <button class="btn btn--primary btn--sm" data-action="admin:bc:save">💾 ${t('adminBcSave')}</button>
        <button class="btn btn--sm ${active?'btn--danger':'btn--secondary'}" data-action="admin:bc:toggle">
          ${active ? `⏹ ${t('adminBcDisable')}` : `▶ ${t('adminBcEnable')}`}
        </button>
      </div>
      <div class="admin-bc-status ${active?'admin-bc-status--on':''}">
        ${active ? `🟢 ${t('adminBcActiveMsg')}` : `⚪ ${t('adminBcInactiveMsg')}`}
      </div>
    </div>
  `;
}

// ── Messages (Weekly) ──────────────────────────────────────
function _renderMessages() {
  const templates  = t('weeklyTpl') || [];
  const mode       = state.db.settings?.weeklyMsgMode || 'auto';
  const lastSent   = state.db.settings?.weeklyMsgLastSent || 0;
  const members    = Object.values(state.db.members || {});
  const activeCount = members.filter(m => m.status === 'active' && m.role !== 'admin').length;

  const tplArr = Array.isArray(templates) ? templates : [];
  const previewIdx  = state._msgPreviewIdx != null
    ? state._msgPreviewIdx % (tplArr.length || 1)
    : 0;
  const previewText = tplArr[previewIdx] || '';

  const lastSentStr = lastSent
    ? new Date(lastSent).toLocaleString(_ADMIN_LOCALE_MAP[state.lang] || 'de-DE', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' })
    : '—';

  return `
    <div class="admin-messages-tab">
      <div class="am-hero">
        <div class="am-hero__icon">📨</div>
        <div class="am-hero__body">
          <div class="am-hero__title">${t('weeklyMsgTitle') || 'Wöchentliche Nachricht'}</div>
          <div class="am-hero__sub">${t('weeklyMsgSub') || 'Nachricht an alle aktiven Mitglieder senden'}</div>
        </div>
      </div>

      <div class="am-mode-tabs">
        <button class="am-mode-btn${mode === 'auto' ? ' active' : ''}" data-action="admin:msg:mode" data-mode="auto">
          🤖 ${t('weeklyMsgAuto') || 'Vorgefertigt'}
        </button>
        <button class="am-mode-btn${mode === 'manual' ? ' active' : ''}" data-action="admin:msg:mode" data-mode="manual">
          ✍️ ${t('weeklyMsgManual') || 'Manuell'}
        </button>
      </div>

      ${mode === 'auto' ? `
        <div class="am-label">${t('weeklyMsgPreview') || 'Vorschau'}</div>
        <div class="am-preview">${esc(previewText)}</div>
        ${tplArr.length > 1 ? `
          <button class="am-btn-secondary" data-action="admin:msg:pickrandom">
            🔀 ${t('weeklyMsgPickRandom') || 'Andere Vorlage'}
          </button>` : ''}
        <button class="am-send-btn" data-action="admin:msg:send" data-tpl="${esc(previewText)}">
          📤 ${t('weeklyMsgSend') || 'An alle senden'}
        </button>
      ` : `
        <div class="am-label">${t('weeklyMsgCustomLabel') || 'Eigene Nachricht'}</div>
        <textarea id="admin-msg-custom" class="am-textarea" rows="5"
          placeholder="${t('weeklyMsgCustomLabel') || 'Nachricht eingeben...'}"></textarea>
        <div class="am-hint">⚠️ ${t('weeklyMsgCustomHint') || 'Manuelle Nachrichten werden nicht übersetzt'}</div>
        <button class="am-send-btn" data-action="admin:msg:send:custom">
          📤 ${t('weeklyMsgSend') || 'An alle senden'}
        </button>
      `}

      <div class="am-stats">
        <div class="am-stat">
          <div class="am-stat-num">${activeCount}</div>
          <div class="am-stat-lbl">${t('weeklyMsgActiveMembers') || 'Aktive Mitglieder'}</div>
        </div>
        <div class="am-stat">
          <div class="am-stat-num">${lastSentStr}</div>
          <div class="am-stat-lbl">${t('weeklyMsgLastSent') || 'Letzte Sendung'}</div>
        </div>
      </div>
    </div>
  `;
}

// ── Groups ─────────────────────────────────────────────────
function _renderGroups() {
  const groups    = Object.values(state.db.groups || {})
    .sort((a, b) => (a.number||0) - (b.number||0));
  const newTeams  = Object.entries(state.db.teams || {})
    .sort(([, a], [, b]) => (a.name||'').localeCompare(b.name||''));

  const noGroupsHtml = `<div class="admin-empty">${t('adminNoGroups')}</div>`;

  return `
    <div class="admin-groups-toolbar">
      <button class="btn btn--primary btn--sm" data-action="admin:team:create">
        ➕ ${t('adminTeamCreate') || 'Neues Team'}
      </button>
    </div>
    ${newTeams.length ? `
    <div style="font-size:11px;font-weight:700;color:var(--fg-3,#9ca3af);letter-spacing:.05em;margin-bottom:8px;margin-top:4px">🏢 NEUES TEAM-SYSTEM</div>
    <div class="admin-groups-list" style="margin-bottom:12px">
    ${newTeams.map(([tid, team]) => {
      const memberCount = Object.values(state.db.members||{}).filter(m=>m.team_id===tid).length;
      const statusColor = team.status==='verified'?'#22c55e':team.status==='locked'?'#ef4444':'#eab308';
      const adminName = team.admin_uid ? (state.db.members?.[team.admin_uid]?.name || fbDec(team.admin_uid)) : '';
      return `<div class="admin-group-card" style="border-left:3px solid ${statusColor}">
        <div class="admin-group-card__head">
          <div class="admin-group-card__name">${esc(team.name)}</div>
          <span class="badge badge--primary">${memberCount} ${t('adminTabMembers')}</span>
        </div>
        <div class="admin-group-card__meta">
          ${adminName ? `<span class="admin-group-card__admin">👑 @${esc(adminName)}</span>` : ''}
          ${team.invite_code ? `<span class="admin-group-card__id">🔑 ${esc(team.invite_code)}</span>` : ''}
          <span style="font-size:10px;color:${statusColor}">${team.status||'provisional'}</span>
        </div>
      </div>`;
    }).join('')}
    </div>` : ''}
    ${!groups.length && !newTeams.length ? noGroupsHtml : groups.length ? `<div style="font-size:11px;font-weight:700;color:var(--fg-3,#9ca3af);letter-spacing:.05em;margin-bottom:8px">📁 POOL-GRUPPEN (Legacy)</div><div class="admin-groups-list">
    ${groups.map(g => {
      const gid     = g.id || '';
      const keys    = Array.isArray(g.members) ? g.members : Object.values(g.members || {});
      const active  = keys.filter(k => state.db.members?.[k]?.status === 'active').length;
      const inactive = keys.length - active;
      const badge   = inactive > 0
        ? `${active} aktiv · <span style="opacity:.6">${inactive} inaktiv</span>`
        : `${active} ${t('adminTabMembers')}`;
      const adminKey = g.teamAdminKey || '';
      const adminName = adminKey ? (state.db.members?.[adminKey]?.name || adminKey) : '';
      return `<div class="admin-group-card">
        <div class="admin-group-card__head">
          <div class="admin-group-card__name">${esc(g.name)}</div>
          <span class="badge badge--primary">${badge}</span>
          <button class="btn btn--ghost btn--icon btn--sm" style="margin-left:auto"
            data-action="admin:team:rename" data-gid="${esc(gid)}" data-gname="${esc(g.name)}"
            title="${t('adminTeamRename') || 'Umbenennen'}" aria-label="Umbenennen">✏️</button>
        </div>
        <div class="admin-group-card__meta">
          ${g.id ? `<span class="admin-group-card__id">ID: ${esc(g.id)}</span>` : ''}
          ${g.number != null ? `<span>Nr. ${g.number}</span>` : ''}
          ${adminKey ? `<span class="admin-group-card__admin">👑 ${esc(adminName)}</span>` : ''}
        </div>
      </div>`;
    }).join('')}
  </div>` : ''}`;
}

// ── Send weekly message to all active members ──────────────
async function _sendWeeklyMessage(text) {
  const entries = Object.entries(state.db.members || {}).filter(([, m]) =>
    m.status === 'active' && m.role !== 'admin'
  );

  // Group members by their language preference
  const byLang = {};
  entries.forEach(([k, m]) => {
    const lang = m.lang || 'de';
    if (!byLang[lang]) byLang[lang] = [];
    byLang[lang].push(k);
  });

  const { addNotif }  = await import('../features/notifications.js');
  const { callNova }  = await import('../features/nova.js');
  const adminKey      = state.db?.settings?.nova?.adminKey || '';
  const LANG_NAMES    = { de: 'German', en: 'English', id: 'Indonesian', tr: 'Turkish', ar: 'Arabic', fr: 'French', es: 'Spanish', it: 'Italian', pt: 'Portuguese', nl: 'Dutch', ru: 'Russian', zh: 'Chinese', ja: 'Japanese', ko: 'Korean', vi: 'Vietnamese' };

  let totalSent = 0;

  for (const [lang, keys] of Object.entries(byLang)) {
    let translated = text;
    if (lang !== 'de' && adminKey) {
      const langName = LANG_NAMES[lang] || lang;
      const result = await callNova(
        text,
        `Translate the following text to ${langName}. Output ONLY the translated text, no explanation, no quotes.`,
        '',
        adminKey
      );
      if (result?.reply) translated = result.reply;
    }
    keys.forEach(k => addNotif(k, '📨', '', 'weeklyMsg', {
      msgKey: 'weeklyTpl',
      params: { text: translated },
      message: translated,
    }));
    totalSent += keys.length;
  }

  writeDB('settings/weeklyMsgLastSent', Date.now());
  toast(`📨 ${t('weeklyMsgSend') || 'An alle senden'} (${totalSent})`, 'success', 3000);
}

// ── Handlers ───────────────────────────────────────────────
function _registerHandlers() {
  on('admin:tab', (el) => {
    _tab = el.dataset.tab || 'overview';
    render();
  });

  on('analytics:refresh', () => {
    renderAnalyticsTab();
  });

  on('admin:group:toggle', (el) => {
    const groupId  = el.dataset.group;
    const group    = document.querySelector(`.admin-group[data-gid="${CSS.escape(groupId)}"]`);
    const body     = group?.querySelector('.admin-group__body');
    if (body) body.classList.toggle('hidden');
    const chevron  = el.querySelector('.admin-group__chevron');
    const isOpen   = body && !body.classList.contains('hidden');
    if (chevron) chevron.style.transform = isOpen ? 'rotate(180deg)' : '';
    // Scroll group header into view when opening
    if (isOpen && group) {
      requestAnimationFrame(() => group.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  });

  on('admin:member:search', (el) => {
    _memberSearch = el.value || '';
    const listEl = document.getElementById('admin-members-body');
    if (listEl) {
      // Partial update: only replace the list body, not the search input.
      // This keeps the input element in the DOM so iOS keyboard stays open.
      const all = Object.entries(state.db.members || {})
        .sort(([, a], [, b]) => {
          const aInactive = a.status === 'inactive';
          const bInactive = b.status === 'inactive';
          if (aInactive !== bInactive) return aInactive ? 1 : -1;
          return (b.stats?.given || 0) - (a.stats?.given || 0);
        });
      const filtered = _memberSearch
        ? all.filter(([k, m]) => fbDec(m.name || k).toLowerCase().includes(_memberSearch.toLowerCase()))
        : all;
      const groups  = state.db.groups || {};
      const grouped = {};
      const ungrouped = [];
      filtered.forEach(([key, m]) => {
        let found = false;
        Object.values(groups).forEach(g => {
          if ((g.members || []).includes(key)) {
            grouped[g.id] = grouped[g.id] || [];
            grouped[g.id].push([key, m]);
            found = true;
          }
        });
        if (!found && m.team_id && (state.db.teams || {})[m.team_id]) {
          const tid = m.team_id;
          grouped[tid] = grouped[tid] || [];
          grouped[tid].push([key, m]);
          found = true;
        }
        if (!found) ungrouped.push([key, m]);
      });
      listEl.innerHTML = _memberListHTML(filtered, grouped, ungrouped, groups);
    } else {
      _debounceRender();
    }
  });

  on('admin:reactivate:all', async () => {
    const members = state.db.members || {};
    const inactive = Object.entries(members).filter(([, m]) => m.status === 'inactive');
    if (!inactive.length) {
      toast('✅ Keine inaktiven Mitglieder gefunden', 'info', 3000);
      return;
    }
    const ok = await confirm(
      `${inactive.length} inaktive Mitglieder reaktivieren?`,
      'Alle werden wieder auf Status "aktiv" gesetzt.'
    );
    if (!ok) return;
    inactive.forEach(([k]) => writeDB(`members/${k}/status`, 'active'));
    toast(`✅ ${inactive.length} Mitglieder reaktiviert`, 'success', 4000);
    setTimeout(render, 400);
  });

  on('admin:member:reactivate', async (el) => {
    const key = el.dataset.key;
    if (!key) return;
    writeDB(`members/${key}/status`, 'active');
    writeDB(`members/${key}/ghost`, null);
    toast(`@${key} reaktiviert`, 'success');
    setTimeout(render, 300);
  });

  on('admin:member:ghost', async (el) => {
    const key = el.dataset.key;
    if (!key) return;
    const ok = await confirm(`@${key} unsichtbar machen?`, 'Das Mitglied wird inaktiv gesetzt, verliert den Systemzugang und ist für alle anderen Mitglieder unsichtbar. Statistiken bleiben erhalten.');
    if (!ok) return;
    writeDB(`members/${key}/ghost`, true);
    writeDB(`members/${key}/status`, 'inactive');
    toast(`👻 @${key} ist jetzt unsichtbar`, 'success');
    setTimeout(render, 300);
  });

  on('admin:member:assign-group', (el) => {
    const key    = el.dataset.key;
    if (!key) return;
    const groups = Object.values(state.db.groups || {})
      .sort((a, b) => (a.number||0) - (b.number||0));
    const teams  = Object.entries(state.db.teams || {})
      .sort(([, a], [, b]) => (a.name||'').localeCompare(b.name||''));
    const modalId = 'assign-group-modal';

    const currentGid   = Object.entries(state.db.groups || {})
      .find(([, g]) => (g.members || []).includes(key))?.[0] || null;
    const currentTeamId = state.db.members?.[key]?.team_id || null;

    openModal({
      id: modalId,
      title: `@${fbDec(key)} – Team zuweisen`,
      body: `
        <div style="font-size:11px;font-weight:700;color:var(--fg-3);letter-spacing:.05em;margin-bottom:6px">🏢 NEUES TEAM-SYSTEM</div>
          <div style="display:flex;flex-direction:column;gap:6px;margin-bottom:12px">
            ${teams.map(([tid, team]) => `
              <button class="btn btn--ghost btn--full" style="justify-content:space-between${tid===currentTeamId?';border-color:var(--accent)':''}"
                data-action="admin:member:set-team" data-key="${esc(key)}" data-tid="${esc(tid)}" data-modal="${modalId}">
                🏢 ${esc(team.name)} ${tid===currentTeamId?'✓':''}
                <span class="badge badge--primary" style="background:var(--accent-10,#ede9fe);color:var(--accent-primary,#7c3aed)">${Object.values(state.db.members||{}).filter(m=>m.team_id===tid).length}</span>
              </button>`).join('')}
            ${currentTeamId ? `<button class="btn btn--ghost btn--full" style="color:var(--fg-3)"
              data-action="admin:member:set-team" data-key="${esc(key)}" data-tid="" data-modal="${modalId}">
              Kein neues Team
            </button>` : ''}
            <button class="btn btn--primary btn--full" style="margin-top:4px"
              data-action="admin:team:create-direct" data-key="${esc(key)}" data-modal="${modalId}">
              ➕ Neues Team erstellen & zuweisen
            </button>
          </div>
        <div style="font-size:11px;font-weight:700;color:var(--fg-3);letter-spacing:.05em;margin-bottom:6px">📁 POOL-GRUPPE (Chat)</div>
        <div style="display:flex;flex-direction:column;gap:6px">
          ${groups.map(g => `
            <button class="btn btn--ghost btn--full" style="justify-content:space-between${g.id===currentGid?';border-color:var(--accent)':''}"
              data-action="admin:member:set-group" data-key="${esc(key)}" data-gid="${esc(g.id)}" data-modal="${modalId}">
              ${esc(g.name)} ${g.id===currentGid?'✓':''}
              <span class="badge badge--primary">${(g.members||[]).length}</span>
            </button>`).join('')}
          ${currentGid ? `<button class="btn btn--ghost btn--full" style="color:var(--fg-3)"
            data-action="admin:member:set-group" data-key="${esc(key)}" data-gid="" data-modal="${modalId}">
            Keine Gruppe
          </button>` : ''}
          <button class="btn btn--ghost btn--full" style="margin-top:4px;border-style:dashed"
            data-action="admin:group:create-and-assign" data-key="${esc(key)}" data-modal="${modalId}">
            ➕ Neue Pool-Gruppe erstellen & zuweisen
          </button>
        </div>`,
      actions: []
    });
  });

  on('admin:member:set-team', (el) => {
    const key     = el.dataset.key;
    const newTid  = el.dataset.tid;
    const modalId = el.dataset.modal;
    if (!key) return;
    const teamName = newTid ? (state.db.teams?.[newTid]?.name || newTid) : null;
    // Force optimistic state (create member node if missing)
    if (!state.db.members) state.db.members = {};
    if (!state.db.members[key]) state.db.members[key] = {};
    state.db.members[key].team_id = newTid || null;
    closeModal(modalId);
    toast(`@${fbDec(key)} → ${teamName ? '🏢 ' + teamName : 'kein Team'}`, 'success');
    render();
    writeDBDirect(`members/${key}/team_id`, newTid || null)
      .then(() => {
        // Re-apply after Firebase confirms — sync may have reset the value
        if (state.db.members[key]) state.db.members[key].team_id = newTid || null;
        render();
      })
      .catch(err => {
        toast('⚠️ Team-Zuweisung fehlgeschlagen: ' + (err?.code || err?.message || 'Fehler'), 'error', 6000);
        if (state.db.members[key]) state.db.members[key].team_id = null;
        render();
      });
  });

  on('admin:member:set-group', (el) => {
    const key     = el.dataset.key;
    const newGid  = el.dataset.gid;
    const modalId = el.dataset.modal;
    if (!key) return;

    Object.entries(state.db.groups || {}).forEach(([gid, g]) => {
      const arr = g.members || [];
      if (arr.includes(key)) writeDB(`groups/${gid}/members`, arr.filter(m => m !== key));
    });

    if (newGid) {
      const arr = state.db.groups?.[newGid]?.members || [];
      if (!arr.includes(key)) writeDB(`groups/${newGid}/members`, [...arr, key]);
    }

    closeModal(modalId);
    toast(`@${key} ${newGid ? 'zugewiesen' : 'aus Gruppe entfernt'}`, 'success');
    setTimeout(render, 400);
  });

  on('admin:member:set-team-admin', async (el) => {
    const key = el.dataset.key;
    if (!key) return;
    const m = state.db.members?.[key];
    if (!m) return;

    // Find which team this member belongs to
    const memberGroup = Object.entries(state.db.groups || {}).find(([, g]) =>
      (g.members || []).includes(key)
    );

    const isAlreadyAdmin = m.role === 'team-admin';

    const modalId = 'set-team-admin-modal';
    const groups = Object.values(state.db.groups || {}).sort((a, b) => (a.number||0) - (b.number||0));

    openModal({
      id: modalId,
      title: `👑 ${t('adminTeamSetAdmin') || 'Team-Admin'}: @${key}`,
      body: `
        <div style="margin-bottom:12px;font-size:14px;color:var(--fg-2)">
          ${isAlreadyAdmin
            ? `<span style="color:var(--accent)">👑 Aktuell Team-Admin ${memberGroup ? `von ${esc(memberGroup[1].name)}` : ''}</span>`
            : `Kein Team-Admin-Status`}
        </div>
        ${!memberGroup ? `<div style="color:var(--fg-3);font-size:13px;margin-bottom:12px">⚠️ Mitglied ist keinem Team zugewiesen.</div>` : ''}
        <div style="display:flex;flex-direction:column;gap:8px">
          ${!isAlreadyAdmin && memberGroup ? `<button class="btn btn--primary btn--full"
            data-action="admin:member:confirm-team-admin" data-key="${esc(key)}" data-gid="${esc(memberGroup[0])}" data-modal="${modalId}">
            👑 Als Team-Admin festlegen
          </button>` : ''}
          ${isAlreadyAdmin ? `<button class="btn btn--ghost btn--full" style="color:var(--fg-3)"
            data-action="admin:member:remove-team-admin" data-key="${esc(key)}" data-modal="${modalId}">
            Team-Admin entfernen
          </button>` : ''}
        </div>`,
      actions: []
    });
  });

  on('admin:member:confirm-team-admin', async (el) => {
    const key     = el.dataset.key;
    const gid     = el.dataset.gid;
    const modalId = el.dataset.modal;
    if (!key || !gid) return;

    // Remove team-admin role from any previous admin of this group
    const prevAdminKey = state.db.groups?.[gid]?.teamAdminKey;
    if (prevAdminKey && prevAdminKey !== key) {
      writeDB(`members/${prevAdminKey}/role`, null);
    }

    writeDB(`members/${key}/role`, 'team-admin');
    writeDB(`groups/${gid}/teamAdminKey`, key);

    closeModal(modalId);
    const gname = state.db.groups?.[gid]?.name || gid;
    toast(`👑 @${key} ist jetzt Team-Admin von ${gname}`, 'success', 4000);
    setTimeout(render, 400);
  });

  on('admin:member:remove-team-admin', async (el) => {
    const key     = el.dataset.key;
    const modalId = el.dataset.modal;
    if (!key) return;

    // Remove teamAdminKey from whatever group has this member
    Object.entries(state.db.groups || {}).forEach(([gid, g]) => {
      if (g.teamAdminKey === key) writeDB(`groups/${gid}/teamAdminKey`, null);
    });
    writeDB(`members/${key}/role`, null);

    closeModal(modalId);
    toast(`@${key} Team-Admin-Status entfernt`, 'success');
    setTimeout(render, 400);
  });

  on('admin:team:create', async () => {
    const modalId = 'create-team-modal';
    openModal({
      id: modalId,
      title: `➕ ${t('adminTeamCreate') || 'Neues Team'}`,
      body: `<div style="display:flex;flex-direction:column;gap:12px">
        <label style="font-size:13px;color:var(--fg-2)">Team-Name</label>
        <input id="new-team-name-input" class="input" type="text" placeholder="z.B. OHANNA"
          maxlength="40" style="font-size:16px" />
        <div style="display:flex;gap:8px;margin-top:4px">
          <button class="btn btn--primary btn--full" data-action="admin:team:confirm-create" data-modal="${modalId}">
            Erstellen
          </button>
          <button class="btn btn--ghost" data-action="modal:close" data-modal="${modalId}">
            Abbrechen
          </button>
        </div>
      </div>`,
      actions: []
    });
    setTimeout(() => document.getElementById('new-team-name-input')?.focus(), 100);
  });

  on('admin:team:confirm-create', async (el) => {
    const modalId = el.dataset.modal;
    const name = (document.getElementById('new-team-name-input')?.value || '').trim();
    if (!name) { toast('Name eingeben', 'warning'); return; }

    const existingGroups = Object.values(state.db.groups || {});
    const maxNum = existingGroups.reduce((m, g) => Math.max(m, g.number || 0), 0);
    const newNum = maxNum + 1;
    const newId  = name.toLowerCase().replace(/[^a-z0-9]/g, '') + newNum;

    writeDB(`groups/${newId}`, {
      id: newId,
      name,
      number: newNum,
      members: [],
    });

    closeModal(modalId);
    toast(`✅ Team "${name}" erstellt`, 'success', 3000);
    setTimeout(render, 400);
  });

  on('admin:team:rename', async (el) => {
    const gid   = el.dataset.gid;
    const gname = el.dataset.gname;
    if (!gid) return;

    const modalId = 'rename-team-modal';
    openModal({
      id: modalId,
      title: `✏️ ${t('adminTeamRename') || 'Umbenennen'}: ${esc(gname)}`,
      body: `<div style="display:flex;flex-direction:column;gap:12px">
        <label style="font-size:13px;color:var(--fg-2)">Neuer Team-Name</label>
        <input id="rename-team-input" class="input" type="text" value="${esc(gname)}"
          maxlength="40" style="font-size:16px" />
        <div style="display:flex;gap:8px;margin-top:4px">
          <button class="btn btn--primary btn--full" data-action="admin:team:confirm-rename" data-gid="${esc(gid)}" data-modal="${modalId}">
            Speichern
          </button>
          <button class="btn btn--ghost" data-action="modal:close" data-modal="${modalId}">
            Abbrechen
          </button>
        </div>
      </div>`,
      actions: []
    });
    setTimeout(() => {
      const inp = document.getElementById('rename-team-input');
      if (inp) { inp.focus(); inp.select(); }
    }, 100);
  });

  on('admin:team:confirm-rename', async (el) => {
    const gid     = el.dataset.gid;
    const modalId = el.dataset.modal;
    const name    = (document.getElementById('rename-team-input')?.value || '').trim();
    if (!gid || !name) { toast('Name eingeben', 'warning'); return; }

    writeDB(`groups/${gid}/name`, name);
    closeModal(modalId);
    toast(`✅ Team umbenannt zu "${name}"`, 'success', 3000);
    setTimeout(render, 400);
  });

  on('admin:distribute-members', async () => {
    const groups = Object.values(state.db.groups || {})
      .sort((a, b) => (a.number||0) - (b.number||0));
    if (!groups.length) return;

    const groupedKeys = new Set(groups.flatMap(g => g.members || []));
    const unassigned  = Object.entries(state.db.members || {})
      .filter(([k, m]) => m.status !== 'inactive' && m.role !== 'admin' && !groupedKeys.has(k))
      .map(([k]) => k);

    if (!unassigned.length) { toast('Alle Mitglieder sind bereits in Gruppen', 'info'); return; }

    const ok = await confirm(
      `${unassigned.length} Mitglieder gleichmäßig verteilen?`,
      `Auf ${groups.length} Gruppen aufteilen`
    );
    if (!ok) return;

    const updated = {};
    groups.forEach(g => { updated[g.id] = [...(g.members || [])]; });
    unassigned.forEach((k, i) => updated[groups[i % groups.length].id].push(k));
    Object.entries(updated).forEach(([gid, arr]) => writeDB(`groups/${gid}/members`, arr));

    toast(`${unassigned.length} Mitglieder verteilt`, 'success');
    setTimeout(render, 500);
  });

  on('admin:member:kick', async (el) => {
    const key = el.dataset.key;
    if (!key) return;
    const ok = await confirm(`@${key} entfernen?`, t('adminKickSub'));
    if (!ok) return;
    writeDB(`members/${key}/status`, 'inactive');
    // Remove kicked member from all group arrays so counts stay accurate
    Object.entries(state.db.groups || {}).forEach(([gid, g]) => {
      const members = g.members || [];
      if (members.includes(key)) {
        writeDB(`groups/${gid}/members`, members.filter(m => m !== key));
      }
    });
    toast(`@${key} entfernt`, 'success');
    setTimeout(render, 300);
  });

  on('admin:member:ban', async (el) => {
    const key = el.dataset.key;
    if (!key) return;
    const ok = await confirm(`@${key} sperren?`, 'Das Mitglied kann sich nicht mehr einloggen. Kann jederzeit entsperrt werden.');
    if (!ok) return;
    writeDB(`members/${key}/status`, 'banned');
    // Remove from groups so the member doesn't occupy a slot
    Object.entries(state.db.groups || {}).forEach(([gid, g]) => {
      const members = g.members || [];
      if (members.includes(key)) writeDB(`groups/${gid}/members`, members.filter(m => m !== key));
    });
    toast(`🚫 @${key} gesperrt`, 'success');
    setTimeout(render, 300);
  });

  on('admin:member:delete', async (el) => {
    const key = el.dataset.key;
    if (!key) return;
    const ok = await confirm(
      `@${key} endgültig löschen?`,
      'Der Benutzername wird dauerhaft entfernt und kann neu vergeben werden.'
    );
    if (!ok) return;
    // Remove from all groups
    Object.entries(state.db.groups || {}).forEach(([gid, g]) => {
      const arr = Array.isArray(g.members) ? g.members : Object.values(g.members || {});
      if (arr.includes(key)) {
        writeDB(`groups/${gid}/members`, arr.filter(m => m !== key));
      }
    });
    // Delete all their messages/notifications
    Object.entries(state.db.messages || {}).forEach(([mid, msg]) => {
      if (msg.to === key || msg.from === key) writeDB(`messages/${mid}`, null);
    });
    // Preserve stats contribution to pool-wide totals before deletion.
    // Use server-side increments — never a stale local read — so restarts
    // and concurrent deletes can't corrupt the accumulated total.
    const _wg    = parseInt(el.dataset.wg,    10) || 0;
    const _given = parseInt(el.dataset.given, 10) || 0;
    const _recv  = parseInt(el.dataset.recv,  10) || 0;
    if (_wg + _given + _recv > 0) {
      if (!state.db.archivedStats) state.db.archivedStats = {};
      state.db.archivedStats.weeklyGiven = (state.db.archivedStats.weeklyGiven || 0) + _wg;
      state.db.archivedStats.given       = (state.db.archivedStats.given       || 0) + _given;
      state.db.archivedStats.received    = (state.db.archivedStats.received    || 0) + _recv;
      writeDB('archivedStats/weeklyGiven', state.db.archivedStats.weeklyGiven);
      writeDB('archivedStats/given',       state.db.archivedStats.given);
      writeDB('archivedStats/received',    state.db.archivedStats.received);
    }
    // Delete videos belonging to this member
    Object.entries(state.db.videos || {}).forEach(([vid, v]) => {
      if ((v.ownerKey || v.owner || '').toLowerCase() === key.toLowerCase()) {
        writeDB(`videos/${vid}`, null);
      }
    });
    // Delete DM rooms where this member is a participant
    Object.entries(state.db.chat?.dm || {}).forEach(([roomKey]) => {
      const parts = roomKey.split('__');
      if (parts.includes(key)) writeDB(`chat/dm/${roomKey}`, null);
    });
    // Delete member record (makes username available again)
    writeDB(`members/${key}`, null);
    // Update local state immediately so member disappears from list without waiting for Firebase sync
    if (state.db.members) delete state.db.members[key];
    toast(`@${key} dauerhaft gelöscht`, 'success');
    if (_wg + _given + _recv > 0) {
      setTimeout(() => toast(`📦 Archiviert: ${_wg} wöchentl. · ${_given} gegeben · ${_recv} erhalten`, 'info', 5000), 600);
    }
    render();
  });

  on('admin:vid:delete', async (el) => {
    const id = el.dataset.vidId;
    if (!id) return;
    const ok = await confirm(t('adminVidDelConfirm'), t('adminVidDelSub'));
    if (!ok) return;
    writeDB(`videos/${id}`, null);
    toast(t('adminVidDeleted'), 'success');
    setTimeout(render, 300);
  });

  on('admin:vid:done', (el) => {
    const id = el.dataset.vidId;
    if (!id) return;
    writeDB(`videos/${id}/status`, 'done');
    toast(t('adminVidDone'), 'success');
    setTimeout(render, 300);
  });

  on('admin:bc:save', () => {
    const ta = document.getElementById('broadcast-text');
    const text = ta?.value || '';
    _skipBcEcho = true;
    writeDB('settings/broadcast', text);
    toast(t('adminBcSaved'), 'success');
  });

  on('admin:bc:toggle', () => {
    const active = state.db.settings?.broadcastActive || false;
    const next   = !active;
    writeDB('settings/broadcastActive', next);
    toast(next ? t('adminBcActiveToast') : t('adminBcDeactiveToast'), 'success');
    // Update toggle button + status in-place — avoids nuking the textarea
    const btn = document.querySelector('[data-action="admin:bc:toggle"]');
    const status = document.querySelector('.admin-bc-status');
    if (btn) {
      btn.className = `btn btn--sm ${next ? 'btn--danger' : 'btn--secondary'}`;
      btn.textContent = next ? `⏹ ${t('adminBcDisable')}` : `▶ ${t('adminBcEnable')}`;
    }
    if (status) {
      status.className = `admin-bc-status ${next ? 'admin-bc-status--on' : ''}`;
      status.textContent = next
        ? `🟢 ${t('adminBcActiveMsg')}`
        : `⚪ ${t('adminBcInactiveMsg')}`;
    }
  });

  on('admin:week:recap', () => {
    const members = Object.entries(state.db.members || {})
      .filter(([, m]) => m.status === 'active' && m.role !== 'admin');
    const totalWeekly = members.reduce((s, [, m]) => s + (m.weeklyGiven || 0), 0);
    const top = [...members]
      .sort(([, a], [, b]) => (b.weeklyGiven || 0) - (a.weeklyGiven || 0))
      .slice(0, 5);
    const vids = Object.values(state.db.videos || {});
    const weekAgo = Date.now() - 7 * 86400000;
    const newVids = vids.filter(v => (v.postedAt || v.ts || 0) > weekAgo).length;
    const avgPerMember = members.length ? (totalWeekly / members.length).toFixed(1) : 0;

    const medals = ['🥇','🥈','🥉','4️⃣','5️⃣'];
    const rows = top.map(([k, m], i) => `
      <div class="admin-recap-row">
        <span class="admin-recap-row__medal">${medals[i]}</span>
        <span class="admin-recap-row__name">@${esc(k)}</span>
        <span class="admin-recap-row__val">${m.weeklyGiven || 0} Supports</span>
      </div>`).join('');

    openModal({
      id: 'week-recap-modal',
      title: `📊 ${t('adminRecapBtn') || 'Wochenrückblick'}`,
      body: `
        <div class="recap-stats">
          <div class="recap-stat"><div class="recap-stat__val">${totalWeekly}</div><div class="recap-stat__label">${t('adminRecapTotalSup')}</div></div>
          <div class="recap-stat"><div class="recap-stat__val">${newVids}</div><div class="recap-stat__label">${t('adminRecapNewVids')}</div></div>
          <div class="recap-stat"><div class="recap-stat__val">${avgPerMember}</div><div class="recap-stat__label">${t('adminRecapAvg')}</div></div>
          <div class="recap-stat"><div class="recap-stat__val">${members.length}</div><div class="recap-stat__label">${t('adminRecapActiveMembers')}</div></div>
        </div>
        <div class="admin-section__title" style="margin:16px 0 8px">🏆 ${t('adminRecapTopWeek')}</div>
        ${rows || `<div style="color:var(--text-tertiary);font-size:13px">${t('adminRecapNoActivity')}</div>`}
      `,
    });
  });

  on('tmpl:copy', (el) => {
    const text = el.dataset.text || '';
    navigator.clipboard?.writeText(text).then(() => toast(t('adminTmplCopied'), 'success'))
      .catch(() => toast(text, 'info'));
  });

  on('tpl:edit', (el) => {
    const idx      = parseInt(el.dataset.idx, 10);
    const lang     = state.lang || 'de';
    const defaults = TEMPLATES[lang] || TEMPLATES.de;
    const custom   = state.db.settings?.tplLibrary || {};
    const current  = custom[idx] ?? defaults[idx] ?? '';
    const PHKEYS   = ['{gruppe}','{name}','{member}','{date}','{time}'];
    const PHEX     = { '{gruppe}':'Team 1', '{name}':'maxpower', '{member}':'boostsquad',
                       '{date}': new Date().toLocaleDateString('de'), '{time}': new Date().toLocaleTimeString('de',{hour:'2-digit',minute:'2-digit'}) };

    function makePreview(text) {
      let p = esc(text);
      PHKEYS.forEach(k => { p = p.replace(new RegExp(k.replace(/[{}]/g,'\\$&'),'g'), `<span class="tpl-ph">${PHEX[k]}</span>`); });
      return p.replace(/\n/g,'<br>');
    }

    openModal({
      id: 'tpl-editor-modal',
      title: `✏️ ${t('tplEdit')} #${idx+1}`,
      body: `
        <textarea id="tpl-ta" class="tpl-textarea" rows="6">${esc(current)}</textarea>
        <div class="tpl-ph-bar">
          ${PHKEYS.map(k => `<button class="tpl-ph-pill" data-action="tpl:ins" data-ph="${k}">${k}</button>`).join('')}
        </div>
        <div class="tpl-preview-label">${t('tplPreview')}</div>
        <div class="tpl-preview-box" id="tpl-preview">${makePreview(current)}</div>
        <div class="tpl-modal-actions">
          <button class="btn btn--ghost btn--sm" data-action="tpl:reset-one" data-idx="${idx}">↩️ ${t('tplReset')}</button>
          <button class="btn btn--primary" data-action="tpl:save" data-idx="${idx}">${t('tplSave')}</button>
        </div>
      `,
    });

    // Live preview update
    requestAnimationFrame(() => {
      const ta = document.getElementById('tpl-ta');
      if (ta) ta.addEventListener('input', () => {
        const pv = document.getElementById('tpl-preview');
        if (pv) pv.innerHTML = makePreview(ta.value);
      });
    });
  });

  on('tpl:ins', (el) => {
    const ta = document.getElementById('tpl-ta');
    const ph = el.dataset.ph || '';
    if (!ta || !ph) return;
    const s = ta.selectionStart, e = ta.selectionEnd;
    ta.value = ta.value.slice(0, s) + ph + ta.value.slice(e);
    ta.selectionStart = ta.selectionEnd = s + ph.length;
    ta.focus();
    const pv = document.getElementById('tpl-preview');
    if (pv) {
      const PHKEYS = ['{gruppe}','{name}','{member}','{date}','{time}'];
      const PHEX = { '{gruppe}':'Team 1', '{name}':'maxpower', '{member}':'boostsquad',
        '{date}': new Date().toLocaleDateString('de'), '{time}': new Date().toLocaleTimeString('de',{hour:'2-digit',minute:'2-digit'}) };
      let p = ta.value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
      PHKEYS.forEach(k => { p = p.replace(new RegExp(k.replace(/[{}]/g,'\\$&'),'g'), `<span class="tpl-ph">${PHEX[k]}</span>`); });
      pv.innerHTML = p.replace(/\n/g,'<br>');
    }
  });

  on('tpl:save', (el) => {
    const idx = parseInt(el.dataset.idx, 10);
    const ta  = document.getElementById('tpl-ta');
    if (!ta) return;
    const text = ta.value;
    writeDB(`settings/tplLibrary/${idx}`, text);
    closeModal();
    toast(`✅ ${t('tplSaved')}`, 'success');
    setTimeout(render, 200);
  });

  on('tpl:reset-one', async (el) => {
    const idx = parseInt(el.dataset.idx, 10);
    const ok  = await confirm(t('tplReset') + '?', '');
    if (!ok) return;
    writeDB(`settings/tplLibrary/${idx}`, null);
    closeModal();
    toast(`↩️ ${t('tplResetDone')}`, 'success');
    setTimeout(render, 200);
  });

  on('admin:week:reset', async () => {
    const ok = await confirm(t('adminWeekResetConfirm'), 'weeklyGiven aller Mitglieder wird auf 0 gesetzt.');
    if (!ok) return;
    const members = state.db.members || {};
    const updates = {};
    Object.keys(members).forEach(k => { updates[`members/${k}/weeklyGiven`] = 0; });
    Object.entries(updates).forEach(([p, v]) => writeDB(p, v));
    writeDB('archivedStats/weeklyGiven', 0);
    writeDB('spotlight/currentWeek', null);
    toast(t('adminWeekResetDone'), 'success');
    setTimeout(render, 400);
  });

  on('admin:spotlight:recalc', () => {
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    let bestVidId = null, bestCount = 0, bestVid = null;
    Object.entries(state.db.videos || {}).forEach(([vid, v]) => {
      if ((v.postedAt || 0) < weekAgo) return;
      if (!v.link) return;
      if (v.status === 'done' || v.status === 'expired') return;
      const cnt = (v.r1Supporters?.length || 0) + (v.r2Supporters?.length || 0);
      if (cnt > bestCount) { bestCount = cnt; bestVidId = vid; bestVid = v; }
    });
    if (!bestVid || bestCount < 1) {
      writeDB('spotlight/currentWeek', null);
      toast('Kein qualifiziertes Video gefunden (min. 1 Supporter)', 'info');
      setTimeout(render, 400);
      return;
    }
    const ownerKey = bestVid.ownerKey || bestVid.owner || '';
    const member   = state.db.members?.[ownerKey] || {};
    const spotData = {
      vidId: bestVidId, link: bestVid.link,
      winnerKey: ownerKey,
      winnerName: member.name || ownerKey,
      winnerAvatar: member.avatar || null,
      supportCount: bestCount,
      calculatedAt: Date.now(),
    };
    writeDB('spotlight/currentWeek', spotData);
    toast(`🏆 Gewinner: @${spotData.winnerName} · ${bestCount} Supporter`, 'success');
    setTimeout(render, 400);
  });

  on('admin:spotlight:previewcert', () => {
    if (typeof window.__novaCertPreview === 'function') {
      const sp  = state.db.spotlight?.currentWeek;
      const cu  = state.currentUser || '';
      const mbr = state.db.members?.[cu] || {};
      window.__novaCertPreview(sp || {
        winnerKey:    cu,
        winnerName:   mbr.name || cu,
        winnerAvatar: mbr.avatar || null,
        supportCount: mbr.weeklyGiven || 7,
      });
    } else {
      toast('Öffne einmal das Dashboard, dann funktioniert die Vorschau.', 'info', 3000);
    }
  });

  on('admin:vid:cleanup', async () => {
    const ok = await confirm(t('adminExpiredConfirm'), 'Alle Videos mit Status "expired" werden gelöscht.');
    if (!ok) return;
    const vids = state.db.videos || {};

    // Snapshot postsTotal for every affected owner BEFORE deleting videos.
    // profile.js uses Math.max(u.postsTotal, _realVids) as fallback — once
    // expired videos are removed _realVids drops, so we persist the correct
    // total first to prevent the displayed count from shrinking.
    const affectedOwners = new Set();
    Object.values(vids).forEach(v => {
      if (v.status === 'expired') {
        const owner = v.ownerKey || v.owner;
        if (owner) affectedOwners.add(owner);
      }
    });
    affectedOwners.forEach(owner => {
      const m = state.db.members?.[owner] || {};
      const stored  = m.postsTotal || 0;
      const counted = Object.values(vids).filter(v => (v.ownerKey || v.owner || '') === owner).length;
      const correct = Math.max(stored, counted);
      if (correct > stored) writeDB(`members/${owner}/postsTotal`, correct);
    });

    Object.entries(vids).forEach(([id, v]) => {
      if (v.status === 'expired') writeDB(`videos/${id}`, null);
    });
    toast(t('adminExpiredDone'), 'success');
    setTimeout(render, 300);
  });

  on('admin:vid:toggleSelect', (el) => {
    if (!state._selectedVids) state._selectedVids = new Set();
    const id = el.dataset.vidId;
    if (!id) return;
    if (state._selectedVids.has(id)) {
      state._selectedVids.delete(id);
      el.textContent = '☐';
      el.closest('.admin-vid-row')?.classList.remove('admin-vid-row--selected');
    } else {
      state._selectedVids.add(id);
      el.textContent = '☑';
      el.closest('.admin-vid-row')?.classList.add('admin-vid-row--selected');
    }
    const count = state._selectedVids.size;
    const badge = document.getElementById('admin-vid-sel-badge');
    const bulkBtn = document.getElementById('admin-vid-bulk-btn');
    if (badge) { badge.textContent = `${count} gewählt`; badge.hidden = count === 0; }
    if (bulkBtn) { bulkBtn.textContent = `🗑 ${count} löschen`; bulkBtn.hidden = count === 0; }
  });

  on('admin:vid:selectDone', () => {
    state._selectedVids = new Set();
    const vids = state.db.videos || {};
    Object.entries(vids).forEach(([id, v]) => {
      if (v.status === 'done' || v.status === 'expired') state._selectedVids.add(id);
    });
    setTimeout(render, 50);
  });

  on('admin:vid:bulkDelete', async () => {
    const sel = state._selectedVids;
    if (!sel || sel.size === 0) return;
    const count = sel.size;
    const ok = await confirm(`${count} Videos löschen?`, 'Dieser Vorgang kann nicht rückgängig gemacht werden.');
    if (!ok) return;
    const vids = state.db.videos || {};
    const affectedOwners = new Set();
    sel.forEach(id => {
      const v = vids[id];
      if (v) { const owner = v.ownerKey || v.owner; if (owner) affectedOwners.add(owner); }
    });
    affectedOwners.forEach(owner => {
      const m = state.db.members?.[owner] || {};
      const stored  = m.postsTotal || 0;
      const counted = Object.values(vids).filter(v => (v.ownerKey || v.owner || '') === owner).length;
      const correct = Math.max(stored, counted);
      if (correct > stored) writeDB(`members/${owner}/postsTotal`, correct);
    });
    sel.forEach(id => writeDB(`videos/${id}`, null));
    state._selectedVids = new Set();
    toast(`🗑 ${count} Videos gelöscht`, 'success');
    setTimeout(render, 300);
  });

  on('admin:group:clean', async () => {
    const ok = await confirm(
      t('adminGroupCleanConfirm') || 'Verwaiste Mitglieder aus Gruppen entfernen?',
      'Einträge ohne zugehörigen Mitgliedsdatensatz werden aus allen Gruppen-Arrays gelöscht.'
    );
    if (!ok) return;

    const knownMembers = new Set(Object.keys(state.db.members || {}));
    const groups = state.db.groups || {};
    let removed = 0;

    Object.entries(groups).forEach(([gid, g]) => {
      const arr = Array.isArray(g.members) ? g.members : Object.values(g.members || {});
      const clean = arr.filter(k => knownMembers.has(k));
      if (clean.length !== arr.length) {
        removed += arr.length - clean.length;
        writeDB(`groups/${gid}/members`, clean);
      }
    });

    const msg = (t('adminGroupCleanDone') || 'Gruppen bereinigt — {n} verwaiste Einträge entfernt')
      .replace('{n}', removed);
    toast(removed > 0 ? msg : '✅ Keine verwaisten Einträge gefunden', 'success', 4000);
    setTimeout(render, 300);
  });

  on('admin:member:balance', (el) => {
    const key = el.dataset.key;
    if (!key) return;
    _balAdjKey = key;
    const m     = state.db.members?.[key] || {};
    const given = m.stats?.given    || 0;
    const recv  = m.stats?.received || 0;
    const balCls = (given - recv) >= 0 ? 'pos' : 'neg';
    openModal({
      id:    'bal-adj-modal',
      title: `⚖️ Balance: @${esc(key)}`,
      body: `
        <div class="bal-adj">
          <div class="bal-adj__stats">
            <span>Gegeben: <strong>${given}</strong></span>
            <span>Erhalten: <strong>${recv}</strong></span>
            <span>Saldo: <strong class="${balCls}">${(given-recv)>=0?'+':''}${given-recv}</strong></span>
          </div>
          <div class="bal-adj__row">
            <label class="bal-adj__label">${t('adminBalGivenLbl')}</label>
            <input type="number" id="bal-given" value="${given}" min="0" class="bal-adj__input">
          </div>
          <div class="bal-adj__row">
            <label class="bal-adj__label">${t('adminBalRecvLbl')}</label>
            <input type="number" id="bal-recv" value="${recv}" min="0" class="bal-adj__input">
          </div>
        </div>`,
      actions: [
        { label: '💾 Speichern',    cmd: 'save',    class: 'btn--primary' },
        { label: '🔄 Reset (0/0)',  cmd: 'autofix', class: 'btn--secondary' },
      ],
    });
    on('modal:action', (btn) => {
      if (btn.dataset.modal !== 'bal-adj-modal') return;
      if (btn.dataset.cmd === 'save') {
        const g = parseInt(document.getElementById('bal-given')?.value  || '0', 10);
        const r = parseInt(document.getElementById('bal-recv')?.value   || '0', 10);
        writeDB(`members/${_balAdjKey}/stats/given`,    g);
        writeDB(`members/${_balAdjKey}/stats/received`, r);
        // Optimistic update so profile reflects change immediately
        if (state.db.members?.[_balAdjKey]) {
          if (!state.db.members[_balAdjKey].stats) state.db.members[_balAdjKey].stats = {};
          state.db.members[_balAdjKey].stats.given    = g;
          state.db.members[_balAdjKey].stats.received = r;
        }
        closeModal('bal-adj-modal');
        toast(`Balance für @${_balAdjKey} angepasst ✓`, 'success');
        setTimeout(render, 300);
      } else if (btn.dataset.cmd === 'autofix') {
        writeDB(`members/${_balAdjKey}/stats/given`,    0);
        writeDB(`members/${_balAdjKey}/stats/received`, 0);
        // Optimistic update
        if (state.db.members?.[_balAdjKey]) {
          if (!state.db.members[_balAdjKey].stats) state.db.members[_balAdjKey].stats = {};
          state.db.members[_balAdjKey].stats.given    = 0;
          state.db.members[_balAdjKey].stats.received = 0;
        }
        closeModal('bal-adj-modal');
        toast(`Balance für @${_balAdjKey} zurückgesetzt ✓`, 'success');
        setTimeout(render, 300);
      }
    });
  });

  on('admin:member:view-as', (el) => {
    const key = el.dataset.key;
    if (!key || key === state.currentUser) return;
    _adminViewAs      = state.currentUser;
    state.currentUser = key;
    _syncViewBar();
    toast(`👁 Ansicht als @${fbDec(key)}`, 'info');
    import('../router.js').then(m => m.goScreen('home'));
  });

  on('admin:view-back', () => {
    if (!_adminViewAs) return;
    state.currentUser = _adminViewAs;
    _adminViewAs      = null;
    const bar = document.getElementById('admin-view-bar');
    if (bar) bar.remove();
    toast(t('adminViewBackToast'), 'success');
    import('../router.js').then(m => m.goScreen('admin'));
  });

  on('admin:msg:mode', (el) => {
    const mode = el.dataset.mode || 'auto';
    writeDB('settings/weeklyMsgMode', mode);
    setTimeout(render, 150);
  });

  on('admin:msg:pickrandom', () => {
    const templates = t('weeklyTpl') || [];
    const tplArr = Array.isArray(templates) ? templates : [];
    if (tplArr.length < 2) return;
    const current = state._msgPreviewIdx != null ? state._msgPreviewIdx % tplArr.length : 0;
    let next = Math.floor(Math.random() * (tplArr.length - 1));
    if (next >= current) next++;
    state._msgPreviewIdx = next;
    render();
  });

  on('admin:msg:send', async (el) => {
    const text = el.dataset.tpl;
    if (!text) return;
    const ok = await confirm(t('weeklyMsgSend') || 'An alle senden?', text.slice(0, 60));
    if (!ok) return;
    _sendWeeklyMessage(text);
  });

  on('admin:msg:send:custom', async () => {
    const ta   = document.getElementById('admin-msg-custom');
    const text = ta?.value?.trim();
    if (!text) return;
    const ok = await confirm(t('weeklyMsgSend') || 'An alle senden?', text.slice(0, 60));
    if (!ok) return;
    _sendWeeklyMessage(text);
  });

  _registerFriendHandlers();
}

let _renderTimer = null;
function _debounceRender() {
  clearTimeout(_renderTimer);
  _renderTimer = setTimeout(() => {
    render();
    // Restore focus to search input after re-render
    if (_memberSearch) {
      const el = document.getElementById('admin-member-search');
      if (el) { el.focus(); const l = el.value.length; el.setSelectionRange(l, l); }
    }
  }, 200);
}

// ══════════════════════════════════════════════════════════
//  MEINE FREUNDE — Credit / Back-Support Tracking
// ══════════════════════════════════════════════════════════

function _afId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function _afLight(f) {
  const d = (f.given_by_me || 0) - (f.received_back || 0);
  if (d >= 10) return 'red';
  if (d >= 5)  return 'yellow';
  return 'green';
}

function _afDiff(f) {
  return (f.given_by_me || 0) - (f.received_back || 0);
}

function _afDate(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
}

function _afMatch(text) {
  if (!text.trim()) return [];
  const lower = text.toLowerCase();
  return Object.entries(state.db.adminFriends || {}).filter(([, f]) => {
    const h = (f.handle || '').toLowerCase().replace(/^@/, '');
    if (h && (lower.includes('@' + h) || lower.includes(h))) return true;
    // Also match aliases (comma-separated alternative comment names)
    const aliases = (f.alias || '').split(',').map(a => a.trim().toLowerCase()).filter(Boolean);
    return aliases.some(a => a && (lower.includes('@' + a) || lower.includes(a)));
  });
}

function _renderFriends() {
  const all = Object.entries(state.db.adminFriends || {});

  const green  = all.filter(([, f]) => _afLight(f) === 'green').length;
  const yellow = all.filter(([, f]) => _afLight(f) === 'yellow').length;
  const red    = all.filter(([, f]) => _afLight(f) === 'red').length;

  // Progress: how many supported within the 12h window
  const _now    = Date.now();
  const _isDone = f => !!(f.last_given_at && _now - f.last_given_at < _AF_TIMER_MS);
  const done    = all.filter(([, f]) => _isDone(f)).length;
  const open    = all.length - done;
  const order  = { red: 0, yellow: 1, green: 2 };
  const sorted = [...all].sort(([, a], [, b]) => {
    const aDone = _isDone(a), bDone = _isDone(b);
    if (aDone !== bDone) return aDone ? 1 : -1; // unsupported always above supported
    if (!aDone) {
      // Among unsupported: ampel order, then diff desc
      const la = _afLight(a), lb = _afLight(b);
      if (order[la] !== order[lb]) return order[la] - order[lb];
      return _afDiff(b) - _afDiff(a);
    }
    // Among supported: oldest support first (closest to needing another round)
    return (a.last_given_at || 0) - (b.last_given_at || 0);
  });

  let filtered = sorted.filter(([, f]) => {
    if (_friendFilter === 'all')    return true;
    if (_friendFilter === 'green')  return _afLight(f) === 'green';
    if (_friendFilter === 'yellow') return _afLight(f) === 'yellow';
    if (_friendFilter === 'red')    return _afLight(f) === 'red';
    if (_friendFilter === 'recent') return !!(f.last_given_at || f.last_received_at);
    return true;
  });
  if (_friendFilter === 'recent') {
    filtered = [...filtered].sort(([, a], [, b]) =>
      Math.max(b.last_given_at || 0, b.last_received_at || 0) -
      Math.max(a.last_given_at || 0, a.last_received_at || 0)
    );
  }

  const matches = _afMatch(_friendInput);

  const filters = [
    { key: 'all',    label: 'Alle' },
    { key: 'green',  label: `🟢 ${green}` },
    { key: 'yellow', label: `🟡 ${yellow}` },
    { key: 'red',    label: `🔴 ${red}` },
    { key: 'recent', label: '🕐 Zuletzt' },
  ];

  return `
    <div class="af-wrap">
      <div class="af-toprow">
        <div class="af-stats">
          <span class="af-stats__n">${all.length} Freunde</span>
          <span class="af-stats__lights">🟢 ${green} &nbsp;🟡 ${yellow} &nbsp;🔴 ${red}</span>
          <span class="af-stats__progress${done === all.length && all.length > 0 ? ' af-stats__progress--all' : ''}">
            ${all.length === 0 ? '' : done === all.length
              ? '✓ Alle supportet heute'
              : `✓ ${done} / ${all.length} heute · ${open} noch offen`}
          </span>
        </div>
        <button class="btn btn--sm btn--primary" data-action="af:add">+ Freund</button>
      </div>

      <div class="af-recv-section">
        <div class="af-recv-title">📋 Support erfassen</div>
        ${_parkedNames.length > 0 ? `
        <div class="af-parked-row">
          ${_parkedNames.map((n, i) => `
            <span class="af-parked-chip">📌 ${esc(n)}
              <button class="af-parked-x" data-action="af:park-remove" data-idx="${i}">×</button>
            </span>`).join('')}
        </div>` : ''}
        <textarea class="af-recv-input" id="af-input" data-action="af:input"
          placeholder="TikTok-Kommentar oder @handle einfügen …" rows="2">${esc(_friendInput)}</textarea>
        ${_afMatchResult(matches)}
        <div class="af-recv-btns">
          <button class="btn btn--ghost btn--sm af-btn-search" data-action="af:search">🔍</button>
          <button class="btn btn--sm af-btn-input-give" data-action="af:count-given">+1 Ich</button>
          <button class="btn btn--primary btn--sm af-btn-input-recv" data-action="af:count-recv">✓ Zurück</button>
          <button class="btn btn--ghost btn--sm" data-action="af:clear-input">✕</button>
        </div>
      </div>

      <div class="af-filters">
        ${filters.map(f => `<button class="af-filter ${_friendFilter === f.key ? 'af-filter--on' : ''}"
          data-action="af:filter" data-filter="${f.key}">${f.label}</button>`).join('')}
      </div>

      <div class="af-list">
        ${filtered.length
          ? filtered.map(([id, f]) => _afCard(id, f)).join('')
          : `<div class="af-empty">Keine Einträge in dieser Kategorie.</div>`}
      </div>
    </div>
  `;
}

const _AF_TIMER_MS = 43200000; // 12h support window

// ── Friend Stats Tab ────────────────────────────────────────
function _renderFriendStats() {
  const all  = Object.entries(state.db.adminFriends || {});
  if (!all.length) return `<div class="af-wrap"><div class="af-empty">Noch keine Freunde vorhanden.</div></div>`;

  const now    = Date.now();
  const DAY_MS = 86400000;

  // ── Totals ──
  const totalGiven    = all.reduce((s, [, f]) => s + (f.given_by_me    || 0), 0);
  const totalReceived = all.reduce((s, [, f]) => s + (f.received_back  || 0), 0);
  const netBalance    = totalGiven - totalReceived;
  const returnRate    = totalGiven > 0 ? Math.round(totalReceived / totalGiven * 100) : 0;

  // ── Ampel ──
  const green  = all.filter(([, f]) => _afLight(f) === 'green').length;
  const yellow = all.filter(([, f]) => _afLight(f) === 'yellow').length;
  const red    = all.filter(([, f]) => _afLight(f) === 'red').length;

  // ── Activity buckets by last_given_at ──
  const bucket = ts => {
    if (!ts) return 'nie';
    const d = now - ts;
    if (d < DAY_MS)        return 'heute';
    if (d < 2 * DAY_MS)    return 'gestern';
    if (d < 7 * DAY_MS)    return 'diese Woche';
    if (d < 30 * DAY_MS)   return 'diesen Monat';
    return 'älter';
  };
  const buckets = { 'heute': 0, 'gestern': 0, 'diese Woche': 0, 'diesen Monat': 0, 'älter': 0, 'nie': 0 };
  all.forEach(([, f]) => { buckets[bucket(f.last_given_at)]++; });

  // ── Last 14 days bar chart data ──
  const days = Array.from({ length: 14 }, (_, i) => {
    const dayStart = new Date(now - (13 - i) * DAY_MS);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = dayStart.getTime() + DAY_MS;
    const count = all.filter(([, f]) =>
      f.last_given_at && f.last_given_at >= dayStart.getTime() && f.last_given_at < dayEnd
    ).length;
    return { label: dayStart.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }), count };
  });
  const maxDay = Math.max(...days.map(d => d.count), 1);

  // ── Top 10: highest received_back ──
  const topReceived = [...all]
    .filter(([, f]) => (f.received_back || 0) > 0)
    .sort(([, a], [, b]) => (b.received_back || 0) - (a.received_back || 0))
    .slice(0, 10);

  // ── Flop 10: highest gap (given - received) ──
  const topGap = [...all]
    .filter(([, f]) => _afDiff(f) > 0)
    .sort(([, a], [, b]) => _afDiff(b) - _afDiff(a))
    .slice(0, 10);

  // ── Never supported ──
  const neverCount = all.filter(([, f]) => !f.last_given_at).length;

  const statCard = (label, value, sub = '', accent = '') =>
    `<div class="afs-card${accent ? ` afs-card--${accent}` : ''}">
      <div class="afs-card__val">${value}</div>
      <div class="afs-card__label">${label}</div>
      ${sub ? `<div class="afs-card__sub">${sub}</div>` : ''}
    </div>`;

  return `
    <div class="afs-wrap">

      <div class="afs-section-title">📊 Gesamt-Bilanz</div>
      <div class="afs-grid afs-grid--4">
        ${statCard('Freunde gesamt', all.length)}
        ${statCard('Ich gegeben', totalGiven, 'Support-Aktionen')}
        ${statCard('Zurück erhalten', totalReceived, 'von Freunden')}
        ${statCard('Rückgabe-Rate', `${returnRate}%`, netBalance === 0 ? 'ausgeglichen' : netBalance > 0 ? `${netBalance} offen` : `${Math.abs(netBalance)} mehr zurück`, netBalance >= 20 ? 'red' : netBalance >= 10 ? 'yellow' : 'green')}
      </div>

      <div class="afs-section-title">🚦 Ampel-Verteilung</div>
      <div class="afs-grid afs-grid--3">
        ${statCard('🟢 Grün', green, 'Differenz ≤ 4', 'green')}
        ${statCard('🟡 Gelb', yellow, 'Differenz 5–9', 'yellow')}
        ${statCard('🔴 Rot', red, 'Differenz ≥ 10', 'red')}
      </div>

      <div class="afs-section-title">📅 Letzte 14 Tage (Support Ich gegeben)</div>
      <div class="afs-chart">
        ${days.map(d => `
          <div class="afs-bar-col">
            <div class="afs-bar-wrap">
              <div class="afs-bar" style="height:${d.count > 0 ? Math.max(4, Math.round(d.count / maxDay * 56)) : 0}px"
                title="${d.label}: ${d.count}">
                ${d.count > 0 ? `<span class="afs-bar__n">${d.count}</span>` : ''}
              </div>
            </div>
            <div class="afs-bar-label">${d.label.split('.').slice(0,2).join('.')}</div>
          </div>`).join('')}
      </div>

      <div class="afs-section-title">⏱ Aktivitäts-Buckets</div>
      <div class="afs-bucket-row">
        ${Object.entries(buckets).filter(([, v]) => v > 0).map(([k, v]) => `
          <div class="afs-bucket">
            <div class="afs-bucket__n">${v}</div>
            <div class="afs-bucket__label">${k}</div>
          </div>`).join('')}
        ${neverCount > 0 ? '' : ''}
      </div>

      <div class="afs-section-title">🏆 Top 10 — meiste Rückgaben</div>
      ${topReceived.length ? `
      <div class="afs-list">
        ${topReceived.map(([, f], i) => `
          <div class="afs-row">
            <span class="afs-rank">#${i + 1}</span>
            <span class="afs-name">${esc(f.handle || f.name || '?')}</span>
            ${f.alias ? `<span class="afs-alias">💬 ${esc(f.alias)}</span>` : ''}
            <span class="afs-bar-inline" style="flex:1"></span>
            <span class="afs-val afs-val--green">↩ ${f.received_back}</span>
            <span class="afs-val afs-val--muted">↑ ${f.given_by_me || 0}</span>
          </div>`).join('')}
      </div>` : `<div class="af-empty">Noch keine Rückgaben.</div>`}

      <div class="afs-section-title">⚠️ Flop 10 — größte offene Differenz</div>
      ${topGap.length ? `
      <div class="afs-list">
        ${topGap.map(([, f], i) => {
          const diff  = _afDiff(f);
          const light = _afLight(f);
          return `
          <div class="afs-row">
            <span class="afs-rank">#${i + 1}</span>
            <span class="afs-name">${esc(f.handle || f.name || '?')}</span>
            ${f.alias ? `<span class="afs-alias">💬 ${esc(f.alias)}</span>` : ''}
            <span class="afs-bar-inline" style="flex:1"></span>
            <span class="afs-val afs-val--${light}">+${diff}</span>
            <span class="afs-val afs-val--muted">↑ ${f.given_by_me || 0} ↩ ${f.received_back || 0}</span>
          </div>`;
        }).join('')}
      </div>` : `<div class="af-empty">Keine offene Differenz — ausgeglichen 🎉</div>`}

    </div>
  `;
}

function _afAgo(ts) {
  if (!ts) return null;
  const diff  = Date.now() - ts;
  if (diff >= _AF_TIMER_MS) return null; // 12h — card returns to normal
  const hours = Math.floor(diff / 3600000);
  const mins  = Math.floor(diff / 60000);
  if (diff < 60000)   return 'gerade';
  if (diff < 3600000) return `vor ${mins}m`;
  return `vor ${hours}h`;
}

function _afCard(id, f) {
  const light   = _afLight(f);
  const diff    = _afDiff(f);
  const colors  = { green: '#22c55e', yellow: '#eab308', red: '#ef4444' };
  const bgCls   = `af-card--${light}`;
  const paused  = f.paused ? ' af-card--paused' : '';
  const ago     = _afAgo(f.last_given_at);
  const recent  = !!ago; // supported within 48h

  // TikTok URL — handle already includes @
  const tikUrl  = `https://www.tiktok.com/${esc(f.handle || '')}`;

  return `
    <div class="af-card ${bgCls}${paused}${recent ? ' af-card--recent' : ''}" id="af-card-${esc(id)}">
      <div class="af-card__dot" style="background:${colors[light]}"></div>
      <div class="af-card__body">
        <div class="af-card__toprow">
          <a class="af-card__handle" href="${tikUrl}" target="_blank" rel="noopener"
            data-action="af:tap-name" data-id="${esc(id)}"
            title="TikTok öffnen · zählt als Support">${esc(f.handle || id)}</a>
          ${diff > 0
            ? `<span class="af-badge af-badge--${light}">+${diff} offen</span>`
            : `<span class="af-badge af-badge--ok">✓</span>`}
          ${ago ? `<span class="af-badge af-badge--done">✓ ${ago}</span>` : ''}
          ${f.paused ? `<span class="af-badge af-badge--pause">pausiert</span>` : ''}
        </div>
        ${f.name && f.name !== f.handle ? `<div class="af-card__name">${esc(f.name)}</div>` : ''}
        ${_editingAliasId === id
          ? `<div class="af-alias-edit-row">
              <input class="af-alias-inp" id="af-alias-${esc(id)}" data-id="${esc(id)}"
                value="${esc(f.alias || '')}" placeholder="Kommentar-Name …" autocomplete="off">
              <button class="af-alias-btn af-alias-btn--save" data-action="af:alias-save" data-id="${esc(id)}">✓</button>
              <button class="af-alias-btn af-alias-btn--cancel" data-action="af:alias-cancel" data-id="${esc(id)}">✕</button>
            </div>`
          : `<div class="af-card__alias${f.alias ? '' : ' af-card__alias--empty'}"
                data-action="af:alias-edit" data-id="${esc(id)}">
                ${f.alias ? `💬 ${esc(f.alias)} <span class="af-alias-pencil">✎</span>` : '<span class="af-alias-add">+ Alias</span>'}
             </div>`}
        ${f.note ? `<div class="af-card__note">${esc(f.note)}</div>` : ''}
        <div class="af-card__counters">
          Ich: <strong>${f.given_by_me || 0}</strong>
          <span class="af-sep">·</span>
          Zurück: <strong>${f.received_back || 0}</strong>
        </div>
        <div class="af-card__dates">
          <span>Letzter: ${_afDate(f.last_given_at)}</span>
          <span class="af-sep">·</span>
          <span>Rück: ${_afDate(f.last_received_at)}</span>
        </div>
      </div>
      <div class="af-card__btns">
        <button class="af-btn af-btn--give${light === 'red' ? ' af-btn--warn' : ''}${recent ? ' af-btn--given' : ''}"
          data-action="af:given" data-id="${esc(id)}"
          title="${recent ? 'Nochmal +1 Ich (schon ' + ago + ')' : '+1 Support von mir'}">
          ${recent ? '✓+1 Ich' : '+1 Ich'}
        </button>
        <button class="af-btn af-btn--recv"
          data-action="af:set-recv" data-id="${esc(id)}">+1 Zurück</button>
        <button class="af-btn af-btn--more"
          data-action="af:more" data-id="${esc(id)}">⋯</button>
      </div>
    </div>
  `;
}

function _afExtractHandle(text) {
  if (!text) return '';
  const t = text.trim();
  // 1. Try @handle — any non-whitespace chars after @
  const atM = t.match(/@([\S]+)/);
  if (atM) return atM[1].replace(/[♡♥♦:;,.!?✨🦋🙏❤🤗🥰🎄]+$/, '').trim();
  // 2. Fall back: first Unicode word sequence (covers é, ñ, Cyrillic, etc.)
  const m = t.match(/^([\p{L}\p{N}_.-]+)/u);
  return m ? m[1] : '';
}

// Extract a human-readable display name for parking (broader than handle)
function _afExtractParkName(text) {
  if (!text) return '';
  const t = text.trim();
  // If starts with @handle, use that (strip @)
  const atM = t.match(/^@([\S]+)/);
  if (atM) return atM[1].replace(/[♡♥♦:;,.!?✨🦋🙏❤🤗🥰🎄]+$/, '').trim();
  // Otherwise take first "word" (up to space, colon, or heart/emoji)
  const m = t.match(/^([\p{L}\p{N}_.-]{2,})/u);
  return m ? m[1] : _afExtractHandle(text);
}

function _afMatchResult(matches) {
  if (!_friendInput.trim()) return '';

  if (!matches.length) {
    const suggested  = _afExtractHandle(_friendInput);
    const parkName   = _afExtractParkName(_friendInput) || _friendInput.trim().slice(0, 40);
    // If parked names exist + unknown handle → offer "create with alias"
    const parkCreateBtn = (_parkedNames.length > 0 && suggested)
      ? `<button class="btn btn--sm af-btn-park-new" data-action="af:park-create"
           data-handle="${esc(suggested)}">+ @${esc(suggested)} mit Alias anlegen</button>`
      : '';
    const addBtn = suggested && !_parkedNames.length
      ? `<button class="btn btn--sm af-btn-add-quick" data-action="af:add-from-input"
           data-handle="${esc(suggested)}">+ @${esc(suggested)} hinzufügen</button>`
      : '';
    // Park button always shows when there's any input text
    const parkBtn = parkName
      ? `<button class="btn btn--sm af-btn-park" data-action="af:park-name"
           data-name="${esc(parkName)}">📌 Parken</button>`
      : '';
    return `<div class="af-match af-match--none">
      <span>Kein Freund erkannt</span>
      ${addBtn}${parkBtn}${parkCreateBtn}
      — oder manuell wählen:
      <select class="af-manual-sel" id="af-manual-sel">
        <option value="">Freund auswählen …</option>
        ${Object.entries(state.db.adminFriends || {}).map(([id, f]) =>
          `<option value="${esc(id)}">${esc(f.handle || f.name || id)}</option>`
        ).join('')}
      </select>
    </div>`;
  }

  if (matches.length === 1) {
    const [, f] = matches[0];
    const mergeHint = _parkedNames.length > 0
      ? `<div class="af-park-merge-hint">📌 ${_parkedNames.map(n => esc(n)).join(' · ')} → wird als Alias bei <strong>${esc(f.handle || f.name)}</strong> gespeichert</div>`
      : '';
    return `<div class="af-match af-match--ok">✅ Erkannt: <strong>${esc(f.handle || f.name)}</strong>${mergeHint}</div>`;
  }

  return `<div class="af-match af-match--multi">
    Mehrere Treffer:
    <select class="af-manual-sel" id="af-manual-sel">
      <option value="">Auswählen …</option>
      ${matches.map(([id, f]) =>
        `<option value="${esc(id)}">${esc(f.handle || f.name || id)}</option>`
      ).join('')}
    </select>
  </div>`;
}

// ── Alias inline-edit helper ──────────────────────────────
function _saveAlias(id, raw) {
  const val = raw.trim();
  const f   = (state.db.adminFriends || {})[id];
  if (!f) return;
  state.db.adminFriends[id] = { ...f, alias: val || null };
  writeDB(`adminFriends/${id}/alias`, val || null);
  _editingAliasId = null;
  if (_tab === 'friends') render();
  toast(val ? `Alias: ${val}` : 'Alias entfernt', 'success', 1500);
}

// ── Friends event handlers ──────────────────────────────
function _clearInputNow() {
  _friendInput  = '';
  _friendRecvId = null;
  const inp = document.getElementById('af-input');
  if (inp) inp.value = '';
  document.querySelectorAll('.af-match').forEach(el => el.remove());
}

function _registerFriendHandlers() {

  // Global keydown delegation for alias inline input (Enter/Escape)
  document.addEventListener('keydown', (e) => {
    if (!e.target.matches('.af-alias-inp')) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      _saveAlias(e.target.dataset.id, e.target.value);
    } else if (e.key === 'Escape') {
      _editingAliasId = null;
      if (_tab === 'friends') render();
    }
  }, { passive: false });

  on('af:alias-edit', (el) => {
    _editingAliasId = el.dataset.id;
    if (_tab === 'friends') {
      render();
      // Auto-focus and select-all after render
      setTimeout(() => {
        const inp = document.getElementById(`af-alias-${_editingAliasId}`);
        if (inp) { inp.focus(); inp.select(); }
      }, 30);
    }
  });

  on('af:alias-save', (el) => {
    const id  = el.dataset.id;
    const inp = document.getElementById(`af-alias-${id}`);
    _saveAlias(id, inp?.value ?? '');
  });

  on('af:alias-cancel', (el) => {
    _editingAliasId = null;
    if (_tab === 'friends') render();
  });

  on('af:filter', (el) => {
    _friendFilter = el.dataset.filter || 'all';
    if (_tab === 'friends') render();
  });

  on('af:input', (el) => {
    _friendRecvId = null; // user is typing manually — reset direct target
    _friendInput = el.value || '';
    // Partial update: only refresh the match result, not the whole page
    const matches = _afMatch(_friendInput);
    const existing = document.querySelector('.af-match');
    const html     = _afMatchResult(matches);
    if (existing)      { existing.outerHTML = html || '<div class="af-match" style="display:none"></div>'; }
    else if (html) {
      const btns = document.querySelector('.af-recv-btns');
      if (btns) btns.insertAdjacentHTML('beforebegin', html);
    }
  });

  // Handle-Klick: öffnet TikTok UND zählt sofort als +1 Support
  on('af:tap-name', (el) => {
    const id = el.dataset.id;
    const f  = state.db.adminFriends?.[id];
    if (!f) return false;
    const newVal = (f.given_by_me || 0) + 1;
    state.db.adminFriends[id].given_by_me   = newVal;
    state.db.adminFriends[id].last_given_at = Date.now();
    writeDB(`adminFriends/${id}/given_by_me`, newVal);
    writeDB(`adminFriends/${id}/last_given_at`, Date.now());
    writeDB(`adminFriends/${id}/history/${_afId()}`, { timestamp: Date.now(), type: 'given' });
    if (_tab === 'friends') render();
    return false; // let href open TikTok in new tab
  });

  function _openAddFriendModal(prefillHandle = '', prefillAlias = '') {
    const modalId = 'af-add-modal';
    openModal({
      id: modalId,
      title: '+ Freund hinzufügen',
      body: `<div style="display:flex;flex-direction:column;gap:12px">
        <div>
          <label class="af-modal-label">@Handle (Pflicht)</label>
          <input id="af-add-handle" class="input" type="text" placeholder="@username" autocomplete="off"
            value="${esc(prefillHandle ? '@' + prefillHandle.replace(/^@/, '') : '')}">
        </div>
        <div>
          <label class="af-modal-label">Name (optional)</label>
          <input id="af-add-name" class="input" type="text" placeholder="Anzeigename" autocomplete="off">
        </div>
        <div>
          <label class="af-modal-label">Kommentar-Name / Alias (optional)</label>
          <input id="af-add-alias" class="input" type="text" placeholder="z.B. Keith (Name im Kommentar)" autocomplete="off"
            value="${esc(prefillAlias)}">
        </div>
        <div>
          <label class="af-modal-label">Notiz (optional)</label>
          <input id="af-add-note" class="input" type="text" placeholder="z.B. aus Gruppe 3" autocomplete="off">
        </div>
        <button class="btn btn--primary btn--full" data-action="af:add:confirm" data-modal="${modalId}">
          Hinzufügen
        </button>
      </div>`,
      actions: []
    });
    setTimeout(() => {
      if (prefillHandle) document.getElementById('af-add-name')?.focus();
      else document.getElementById('af-add-handle')?.focus();
    }, 80);
  }

  on('af:add', () => _openAddFriendModal());

  on('af:add-from-input', (el) => {
    const handle = el.dataset.handle || _afExtractHandle(_friendInput);
    _openAddFriendModal(handle);
  });

  // Park a name for later alias assignment
  on('af:park-name', (el) => {
    const raw  = el.dataset.name || _afExtractParkName(_friendInput) || _friendInput.trim().slice(0, 40);
    const name = raw.trim();
    if (name && !_parkedNames.includes(name)) _parkedNames.push(name);
    _clearInputNow();
    if (_tab === 'friends') render();
    toast(`📌 "${name}" geparkt`, 'info', 1800);
  });

  // Remove one parked name
  on('af:park-remove', (el) => {
    const idx = parseInt(el.dataset.idx, 10);
    _parkedNames.splice(idx, 1);
    if (_tab === 'friends') render();
  });

  // Open add modal with handle + parked names as alias pre-filled
  on('af:park-create', (el) => {
    const handle = el.dataset.handle;
    const alias  = _parkedNames.join(', ');
    _parkCountOnCreate = true;
    _clearInputNow();
    _openAddFriendModal(handle, alias);
  });

  on('af:add:confirm', (el) => {
    const modalId = el.dataset.modal;
    const raw     = document.getElementById('af-add-handle')?.value?.trim() || '';
    const name    = document.getElementById('af-add-name')?.value?.trim() || '';
    const alias   = document.getElementById('af-add-alias')?.value?.trim() || '';
    const note    = document.getElementById('af-add-note')?.value?.trim() || '';
    if (!raw) { toast('@Handle ist erforderlich', 'error'); return; }
    const handle = raw.startsWith('@') ? raw : '@' + raw;
    // Duplicate check
    const existing = Object.values(state.db.adminFriends || {}).find(
      f => (f.handle || '').toLowerCase() === handle.toLowerCase()
    );
    if (existing) {
      toast(`${handle} ist bereits in deiner Liste`, 'error', 3000);
      const inp = document.getElementById('af-add-handle');
      if (inp) { inp.value = ''; inp.focus(); }
      return;
    }
    const id     = _afId();
    const record = {
      handle, name: name || null, alias: alias || null, note: note || null,
      given_by_me: 0, received_back: 0,
      last_given_at: null, last_received_at: null, paused: false,
    };
    // Optimistic update — show immediately without waiting for Firebase roundtrip
    if (!state.db.adminFriends) state.db.adminFriends = {};
    state.db.adminFriends[id] = record;
    writeDB(`adminFriends/${id}`, record);
    _friendInput   = '';
    _friendRecvId  = null;
    closeModal(modalId);
    // If created via park-flow: count +1 Zurück automatically and clear parked names
    if (_parkCountOnCreate) {
      _parkCountOnCreate = false;
      _parkedNames = [];
      const now = Date.now();
      const recv = 1;
      state.db.adminFriends[id] = { ...record, received_back: recv, last_received_at: now };
      writeDB(`adminFriends/${id}`, { ...record, received_back: recv, last_received_at: now,
        history: [{ type: 'zurueck', at: now }] });
      toast(`✅ ${handle} angelegt · Alias gespeichert · +1 Zurück gezählt`, 'success', 3000);
    } else {
      toast(`✅ ${handle} hinzugefügt`, 'success');
    }
    if (_tab === 'friends') render();
  });

  on('af:given', async (el) => {
    const id = el.dataset.id;
    const f  = state.db.adminFriends?.[id];
    if (!f) return;
    const diff = _afDiff(f);
    if (diff >= 10) {
      const ok = await confirm(
        `⚠️ ${f.handle}: ${f.given_by_me || 0} gegeben, ${f.received_back || 0} zurück (${diff}+ offen)`,
        'Trotzdem als Support zählen?'
      );
      if (!ok) return;
    }
    const newVal = (f.given_by_me || 0) + 1;
    // Optimistic update
    state.db.adminFriends[id].given_by_me    = newVal;
    state.db.adminFriends[id].last_given_at  = Date.now();
    writeDB(`adminFriends/${id}/given_by_me`, newVal);
    writeDB(`adminFriends/${id}/last_given_at`, Date.now());
    writeDB(`adminFriends/${id}/history/${_afId()}`, { timestamp: Date.now(), type: 'given' });
    toast(`+1 für ${f.handle || id}`, 'success', 2000);
    if (_tab === 'friends') render();
  });

  on('af:set-recv', (el) => {
    const id = el.dataset.id;
    const f  = state.db.adminFriends?.[id];
    if (!f) return;
    _friendRecvId = id;      // direct target — no text matching needed
    _friendInput  = f.handle || '';
    render();
    setTimeout(() => {
      const inp = document.getElementById('af-input');
      if (inp) { inp.focus(); inp.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
    }, 100);
  });

  on('af:search', () => {
    const inpEl = document.getElementById('af-input');
    const raw   = inpEl?.value || _friendInput;
    if (!raw.trim()) return;
    const matches = _afMatch(raw);
    _clearInputNow();
    if (!matches.length) { toast('Kein Freund erkannt', 'error', 2000); return; }
    const [id] = matches[0];
    const f = (state.db.adminFriends || {})[id];
    const cardEl = document.getElementById(`af-card-${id}`);
    if (cardEl) {
      cardEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      cardEl.classList.add('af-card--highlight');
      setTimeout(() => cardEl.classList.remove('af-card--highlight'), 1600);
    }
    toast(`@${f?.handle || id} gefunden`, 'info', 1500);
  });

  on('af:count-given', async () => {
    const inpEl  = document.getElementById('af-input');
    _friendInput = inpEl?.value || _friendInput;
    if (inpEl) inpEl.value = ''; // sofort leeren

    const targetId = _friendRecvId
      ? (_friendRecvId in (state.db.adminFriends || {}) ? _friendRecvId : null)
      : null;

    let id = targetId;
    if (!id) {
      const ms = _afMatch(_friendInput);
      if (!ms.length) { toast('Kein Freund erkannt', 'error', 2500); return; }
      if (ms.length > 1) { toast('Mehrere Treffer — nutze +1 Ich auf der Karte', 'error', 3000); return; }
      id = ms[0][0];
    }

    const f = (state.db.adminFriends || {})[id];
    if (!f) { toast('Freund nicht gefunden', 'error', 2500); return; }

    const diff = _afDiff(f);
    if (diff >= 10) {
      const ok = await confirm(
        `Du hast ${f.handle || id} schon ${diff}× mehr supportet als zurückbekommen. Trotzdem +1 Ich?`,
        'Ja, zählen', 'Abbrechen'
      );
      if (!ok) return;
    }

    const now   = Date.now();
    const given = (f.given_by_me || 0) + 1;
    state.db.adminFriends[id] = { ...f, given_by_me: given, last_given_at: now };
    render();
    writeDB(`adminFriends/${id}`, {
      ...f, given_by_me: given, last_given_at: now,
      history: [...(f.history || []), { type: 'ich', at: now }],
    });
    _friendInput = '';
    _friendRecvId = null;
    // Merge any parked names as aliases
    if (_parkedNames.length > 0) {
      const existing = (f.alias || '').split(',').map(s => s.trim()).filter(Boolean);
      const merged   = [...new Set([...existing, ..._parkedNames])].join(', ');
      state.db.adminFriends[id] = { ...state.db.adminFriends[id], alias: merged };
      writeDB(`adminFriends/${id}/alias`, merged);
      toast(`+1 Ich · 📌 Alias gespeichert: ${_parkedNames.join(', ')}`, 'success', 3000);
      _parkedNames = [];
    } else {
      toast(`+1 Ich für ${f.handle || id}`, 'success', 2000);
    }
    render();
  });

  on('af:count-recv', () => {
    const inpEl  = document.getElementById('af-input');
    _friendInput = inpEl?.value || _friendInput;
    if (inpEl) inpEl.value = ''; // sofort leeren

    // Priority 1: direct target from +1 Zurück button
    let targetId = _friendRecvId;
    _friendRecvId = null;

    // Priority 2: text matching
    if (!targetId) {
      const matches = _afMatch(_friendInput);
      if (matches.length === 1) {
        targetId = matches[0][0];
      } else {
        const sel = document.getElementById('af-manual-sel');
        if (sel?.value) targetId = sel.value;
      }
    }
    if (!targetId) {
      toast('Kein Freund erkannt – bitte manuell auswählen', 'error', 3000);
      return;
    }
    const f = state.db.adminFriends?.[targetId];
    if (!f) return;
    const snippet = _friendInput.trim().slice(0, 120) || null;
    const newRecv = (f.received_back || 0) + 1;
    // Optimistic update
    state.db.adminFriends[targetId].received_back      = newRecv;
    state.db.adminFriends[targetId].last_received_at   = Date.now();
    writeDB(`adminFriends/${targetId}/received_back`, newRecv);
    writeDB(`adminFriends/${targetId}/last_received_at`, Date.now());
    writeDB(`adminFriends/${targetId}/history/${_afId()}`, {
      timestamp: Date.now(), type: 'received', snippet,
    });
    // Merge any parked names as aliases
    if (_parkedNames.length > 0) {
      const existing = (f.alias || '').split(',').map(s => s.trim()).filter(Boolean);
      const merged   = [...new Set([...existing, ..._parkedNames])].join(', ');
      state.db.adminFriends[targetId].alias = merged;
      writeDB(`adminFriends/${targetId}/alias`, merged);
      toast(`✅ Back-Support · 📌 Alias gespeichert: ${_parkedNames.join(', ')}`, 'success', 3000);
      _parkedNames = [];
    } else {
      toast(`✅ Back-Support von ${f.handle || targetId} gezählt`, 'success');
    }
    _friendInput = '';
    if (_tab === 'friends') render();
  });

  on('af:clear-input', () => {
    _friendInput = '';
    const inp = document.getElementById('af-input');
    if (inp) inp.value = '';
    document.querySelectorAll('.af-match').forEach(el => el.remove());
  });

  on('af:more', (el) => {
    const id    = el.dataset.id;
    const f     = state.db.adminFriends?.[id];
    if (!f) return;
    const light   = _afLight(f);
    const diff    = _afDiff(f);
    const history = Object.values(f.history || {})
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 10);
    const emoji = { green: '🟢', yellow: '🟡', red: '🔴' }[light];
    const modalId = 'af-more-modal';
    openModal({
      id: modalId,
      title: `${emoji} ${f.handle || id}`,
      body: `<div style="display:flex;flex-direction:column;gap:12px">
        <div class="af-modal-counts">
          Ich: <strong>${f.given_by_me || 0}</strong> &nbsp;·&nbsp;
          Zurück: <strong>${f.received_back || 0}</strong> &nbsp;·&nbsp;
          Offen: <strong style="color:${diff >= 10 ? '#ef4444' : diff >= 5 ? '#eab308' : '#22c55e'}">${diff}</strong>
        </div>
        <div>
          <label class="af-modal-label">Kommentar-Name / Alias</label>
          <input id="af-more-alias" class="input" type="text" value="${esc(f.alias || '')}"
            placeholder="z.B. Keith (Name im TikTok-Kommentar)">
        </div>
        <div>
          <label class="af-modal-label">Notiz</label>
          <input id="af-more-note" class="input" type="text" value="${esc(f.note || '')}" placeholder="Notiz hinzufügen …">
        </div>
        ${history.length ? `
          <div>
            <div class="af-modal-label" style="margin-bottom:6px">Verlauf (letzte 10)</div>
            <div class="af-history">
              ${history.map(h => `
                <div class="af-history-row">
                  <span class="af-history-type">${h.type === 'given' ? '→ Ich' : '← Zurück'}</span>
                  <span class="af-history-date">${new Date(h.timestamp).toLocaleDateString('de-DE')}</span>
                  ${h.snippet ? `<div class="af-history-snip">"${esc(h.snippet.slice(0, 80))}"</div>` : ''}
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}
        <div class="af-modal-actions">
          <button class="btn btn--ghost btn--sm" style="color:var(--color-error)"
            data-action="af:delete" data-id="${esc(id)}" data-modal="${modalId}">🗑 Löschen</button>
          ${f.paused
            ? `<button class="btn btn--ghost btn--sm" data-action="af:unpause" data-id="${esc(id)}" data-modal="${modalId}">▶ Fortsetzen</button>`
            : `<button class="btn btn--ghost btn--sm" data-action="af:pause"   data-id="${esc(id)}" data-modal="${modalId}">⏸ Pausieren</button>`}
          <button class="btn btn--primary btn--sm" style="margin-left:auto"
            data-action="af:save-note" data-id="${esc(id)}" data-modal="${modalId}">Speichern</button>
        </div>
      </div>`,
      actions: []
    });
  });

  on('af:save-note', (el) => {
    const id      = el.dataset.id;
    const modalId = el.dataset.modal;
    const note    = document.getElementById('af-more-note')?.value?.trim()  || null;
    const alias   = document.getElementById('af-more-alias')?.value?.trim() || null;
    if (state.db.adminFriends?.[id]) {
      state.db.adminFriends[id].note  = note;
      state.db.adminFriends[id].alias = alias;
    }
    writeDB(`adminFriends/${id}/note`,  note);
    writeDB(`adminFriends/${id}/alias`, alias);
    closeModal(modalId);
    toast('Gespeichert', 'success', 2000);
    if (_tab === 'friends') render();
  });

  on('af:delete', async (el) => {
    const id      = el.dataset.id;
    const modalId = el.dataset.modal;
    const f       = state.db.adminFriends?.[id];
    const ok = await confirm(
      `${f?.handle || id} wirklich löschen?`,
      'Alle Zähler und der Verlauf werden entfernt.'
    );
    if (!ok) return;
    if (state.db.adminFriends) delete state.db.adminFriends[id];
    writeDB(`adminFriends/${id}`, null);
    closeModal(modalId);
    toast('Freund gelöscht', 'info', 2000);
    if (_tab === 'friends') render();
  });

  on('af:pause', (el) => {
    const id = el.dataset.id;
    if (state.db.adminFriends?.[id]) state.db.adminFriends[id].paused = true;
    writeDB(`adminFriends/${id}/paused`, true);
    closeModal(el.dataset.modal);
    toast('Pausiert', 'info', 2000);
    if (_tab === 'friends') render();
  });

  on('af:unpause', (el) => {
    const id = el.dataset.id;
    if (state.db.adminFriends?.[id]) state.db.adminFriends[id].paused = false;
    writeDB(`adminFriends/${id}/paused`, false);
    closeModal(el.dataset.modal);
    toast('Fortgesetzt ▶', 'success', 2000);
    if (_tab === 'friends') render();
  });
}

// ── Impersonation bar ──────────────────────────────────────
function _syncViewBar() {
  const existing = document.getElementById('admin-view-bar');
  if (!_adminViewAs) { if (existing) existing.remove(); return; }
  if (existing) return; // already present
  const bar = document.createElement('div');
  bar.id        = 'admin-view-bar';
  bar.className = 'admin-view-bar';
  bar.innerHTML = `<span>${t('adminViewBarLabel')} <strong>@${esc(fbDec(state.currentUser))}</strong></span>
    <button class="btn btn--sm btn--danger admin-view-bar__btn" data-action="admin:view-back">${t('adminViewBackBtn')}</button>`;
  document.body.appendChild(bar);
}

// ══════════════════════════════════════════════════════════
//  TEAM-ANTRÄGE — Tab (super_admin only)
// ══════════════════════════════════════════════════════════
function _renderTeamApps() {
  return `
    <div class="ta-wrap">
      <div class="tu-subtabs">
        <button class="tu-subtab ${_teamSubTab==='apps'?'tu-subtab--active':''}" data-action="admin:tu:subtab" data-sub="apps">📥 Anträge</button>
        <button class="tu-subtab ${_teamSubTab==='overview'?'tu-subtab--active':''}" data-action="admin:tu:subtab" data-sub="overview">🏢 Übersicht</button>
      </div>
      ${_teamSubTab === 'overview' ? _renderTeamOverview() : _renderTeamApplications()}
    </div>
  `;
}

function _renderTeamApplications() {
  const apps   = state.db.teamApplications || {};
  const teams  = state.db.teams            || {};
  const all    = Object.entries(apps).sort(([, a], [, b]) => (b.created_at || 0) - (a.created_at || 0));
  const pending  = all.filter(([, a]) => a.status === 'pending');
  const reviewed = all.filter(([, a]) => a.status !== 'pending');

  // Provisional (auto-created) teams — shadow review
  const provisional = Object.entries(teams)
    .filter(([, t]) => t.status === 'provisional')
    .sort(([, a], [, b]) => (b.created_at || 0) - (a.created_at || 0));

  const statusBadge = s =>
    s === 'approved' ? `<span class="ta-badge ta-badge--ok">✓ Freigegeben</span>` :
    s === 'rejected' ? `<span class="ta-badge ta-badge--no">✗ Abgelehnt</span>`  :
    `<span class="ta-badge ta-badge--pending">⏳ Ausstehend</span>`;

  const renderApp = ([handle, a]) => `
    <div class="ta-card" id="ta-card-${esc(handle)}">
      <div class="ta-card__header">
        <span class="ta-card__handle">@${esc(handle)}</span>
        ${statusBadge(a.status)}
        <span class="ta-card__date">${a.created_at ? new Date(a.created_at).toLocaleDateString('de-DE') : ''}</span>
      </div>
      <div class="ta-card__body">
        <div class="ta-field"><span class="ta-label">Teamname</span><span class="ta-val">${esc(a.team_name || '–')}</span></div>
        <div class="ta-field"><span class="ta-label">Sprache</span><span class="ta-val">${esc(a.lang || '–')}</span></div>
        <div class="ta-field"><span class="ta-label">Geschätzte Mitglieder</span><span class="ta-val">${esc(String(a.est_members || '–'))}</span></div>
        ${a.note ? `<div class="ta-field ta-field--full"><span class="ta-label">Notiz</span><span class="ta-val">${esc(a.note)}</span></div>` : ''}
        ${a.handles_list ? `<div class="ta-field ta-field--full"><span class="ta-label">Handles</span><span class="ta-val ta-val--mono">${esc(a.handles_list)}</span></div>` : ''}
        ${a.status === 'approved' && a.team_id ? `<div class="ta-field"><span class="ta-label">Team-ID</span><span class="ta-val ta-val--mono">${esc(a.team_id)}</span></div>` : ''}
        ${a.status === 'approved' && a.team_id && teams[a.team_id]?.invite_code ?
          `<div class="ta-field"><span class="ta-label">Einladungscode</span><span class="ta-val ta-val--mono">${esc(teams[a.team_id].invite_code)}</span></div>` : ''}
      </div>
      ${a.status === 'pending' ? `
      <div class="ta-card__actions">
        <button class="btn btn--primary btn--sm" data-action="admin:team:approve" data-handle="${esc(handle)}">✓ Freigeben</button>
        <button class="btn btn--danger  btn--sm" data-action="admin:team:reject"  data-handle="${esc(handle)}">✗ Ablehnen</button>
      </div>` : ''}
    </div>
  `;

  const renderProvisional = ([tid, team]) => {
    const memberCount = Object.values(state.db.members || {}).filter(m => m.team_id === tid || (state.db.teams?.[tid]?.admin_uid && Object.entries(state.db.members||{}).find(([k]) => k === state.db.teams[tid].admin_uid))).length;
    const memberCountReal = Object.values(state.db.members || {}).filter(m => m.team_id === tid).length
      + (state.db.members?.[team.admin_uid] ? 1 : 0);
    const memberCountClean = [...new Set([
      ...Object.entries(state.db.members || {}).filter(([,m]) => m.team_id === tid).map(([k]) => k),
      team.admin_uid,
    ])].filter(Boolean).length;
    const teamSupports = Object.entries(state.db.members || {})
      .filter(([k, m]) => m.team_id === tid || k === team.admin_uid)
      .reduce((s, [, m]) => s + (m.stats?.given || 0), 0);
    const qualMet = memberCountClean >= 5 && teamSupports >= 20;
    const supPct  = Math.min(100, Math.round(teamSupports / 20 * 100));
    const memPct  = Math.min(100, Math.round(memberCountClean / 5 * 100));
    const statusClass = team.status === 'verified' ? 'ta-card--verified' : team.status === 'locked' ? 'ta-card--locked' : 'ta-card--provisional';
    const statusBadgeHtml = team.status === 'verified'
      ? `<span class="ta-badge ta-badge--verified">✅ Verifiziert</span>`
      : team.status === 'locked'
      ? `<span class="ta-badge ta-badge--locked">🚫 Gesperrt</span>`
      : `<span class="ta-badge ta-badge--pending">👁 Provisional</span>`;
    return `
    <div class="ta-card ${statusClass}">
      <div class="ta-card__header">
        <span class="ta-card__handle">🏢 ${esc(team.name)}</span>
        ${statusBadgeHtml}
        <span class="ta-card__date">${team.created_at ? new Date(team.created_at).toLocaleDateString('de-DE') : ''}</span>
      </div>
      <div class="ta-card__body">
        <div class="ta-field"><span class="ta-label">Admin</span><span class="ta-val" style="font-weight:600">👑 @${esc(team.admin_uid || '–')}</span></div>
        <div class="ta-field">
          <span class="ta-label">Mitglieder</span>
          <span class="ta-val">${memberCountClean} / 5</span>
        </div>
        <div style="padding-left:120px;margin-top:-2px;margin-bottom:4px">
          <div class="ta-progress"><div class="ta-progress__fill${memPct >= 100 ? ' ta-progress__fill--done' : ''}" style="width:${memPct}%"></div></div>
        </div>
        <div class="ta-field">
          <span class="ta-label">Team-Supports</span>
          <span class="ta-val">${teamSupports} / 20</span>
        </div>
        <div style="padding-left:120px;margin-top:-2px;margin-bottom:4px">
          <div class="ta-progress"><div class="ta-progress__fill${supPct >= 100 ? ' ta-progress__fill--done' : ''}" style="width:${supPct}%"></div></div>
        </div>
        <div class="ta-field"><span class="ta-label">Code</span><span class="ta-val ta-val--mono">${esc(team.invite_code || '–')}</span></div>
        ${qualMet ? `<div class="ta-field ta-field--full" style="margin-top:2px"><span style="color:#16a34a;font-size:11px;font-weight:600">✅ Qualitätsschwelle erreicht – bereit zur Verifizierung</span></div>` : ''}
      </div>
      <div class="ta-card__actions">
        <button class="btn btn--primary btn--sm" data-action="admin:team:verify" data-tid="${esc(tid)}">✅ Verifizieren</button>
        <button class="btn btn--ghost   btn--sm" data-action="admin:team:rename-provisional" data-tid="${esc(tid)}" data-name="${esc(team.name)}">✏️ Umbenennen</button>
        <button class="btn btn--danger  btn--sm" data-action="admin:team:lock"   data-tid="${esc(tid)}">🚫 Sperren</button>
        <button class="btn btn--danger  btn--sm" data-action="admin:team:delete-provisional" data-tid="${esc(tid)}">🗑️ Löschen</button>
      </div>
    </div>`;
  };

  return `
      <div class="ta-toprow">
        <span class="ta-count">${provisional.length} im Beobachtungsmodus · ${pending.length} ausstehend · ${reviewed.length} bearbeitet</span>
      </div>

      ${provisional.length ? `
        <div class="ta-section-title">👁 Auto-erstellte Teams (Beobachtung) <span style="font-size:11px;font-weight:400;opacity:.6">— kein Eingriff nötig</span></div>
        <div class="ta-list">${provisional.map(renderProvisional).join('')}</div>` : ''}

      ${pending.length ? `
        <div class="ta-section-title" style="margin-top:16px">⏳ Ausstehende Anträge</div>
        <div class="ta-list">${pending.map(renderApp).join('')}</div>` :
        (!provisional.length ? `<div class="af-empty">Keine ausstehenden Anträge.</div>` : '')}

      ${reviewed.length ? `
        <div class="ta-section-title" style="margin-top:16px">📋 Bearbeitete Anträge</div>
        <div class="ta-list">${reviewed.map(renderApp).join('')}</div>` : ''}
  `;
}

// ── Team Übersicht (Accordion) ─────────────────────────────
function _renderTeamOverview() {
  const mems   = state.db.members || {};
  const vids   = state.db.videos  || {};
  const teams  = state.db.teams   || {};
  const groups = state.db.groups  || {};
  const now    = Date.now();
  const DAY    = 86400000;

  // Synthesize entries for orphaned team_ids (member has team_id but no teams/ doc exists)
  const orphanedTids = [...new Set(
    Object.values(mems).map(m => m.team_id).filter(tid => tid && !teams[tid])
  )];

  // Build legacy group entries from state.db.groups
  const legacyEntries = Object.entries(groups).map(([gid, g]) => [gid, {
    name: g.name || gid,
    admin_uid: g.teamAdminKey || null,
    status: 'legacy',
    invite_code: null,
    _legacy: true,
    _gid: gid,
    _memberKeys: Array.isArray(g.members) ? g.members : Object.values(g.members || {}),
    _number: g.number,
    _id: g.id,
  }]);

  const allTeamEntries = [
    ...Object.entries(teams),
    ...orphanedTids.map(tid => [tid, {
      name: tid, admin_uid: null, status: 'orphaned', invite_code: null, _orphaned: true,
      _adminUid: Object.entries(mems).find(([, m]) => m.team_id === tid && m.role === 'team_admin')?.[0] || null,
    }]),
    ...legacyEntries,
  ].sort(([, a], [, b]) => (a.name || '').localeCompare(b.name || ''));

  const allTeams = allTeamEntries;
  if (!allTeams.length) return `<div class="af-empty" style="margin-top:16px">Keine Teams vorhanden.</div>`;

  const e = esc;

  return `<div class="tu-list">${allTeams.map(([tid, team]) => {
    // Legacy groups have their own member list; new teams look up by team_id on members
    const memberKeys = team._legacy
      ? (team._memberKeys || []).filter(k => mems[k])
      : [...new Set([
          ...Object.entries(mems).filter(([, m]) => m.team_id === tid).map(([k]) => k),
          ...(team.admin_uid ? [team.admin_uid] : []),
          ...(team._adminUid  ? [team._adminUid]  : []),
    ])].filter(k => mems[k]);

    const resolvedAdmin = team.admin_uid || team._adminUid || null;
    const boss         = mems[resolvedAdmin] || {};
    const memberCount  = memberKeys.length;
    const openVids     = Object.values(vids).filter(v => memberKeys.includes(v.owner) && v.status === 'open').length;
    const teamBalance  = memberKeys.reduce((s, k) => s + (mems[k]?.stats?.given || 0) - (mems[k]?.stats?.received || 0), 0);
    const teamSupports = memberKeys.reduce((s, k) => s + (mems[k]?.stats?.given || 0), 0);
    const lastSeen     = Math.max(0, ...memberKeys.map(k => mems[k]?.lastSeen || 0));
    const dSince       = lastSeen ? (now - lastSeen) / DAY : 999;
    const health       = dSince <= 7 ? '🟢' : dSince <= 30 ? '🟡' : '🔴';
    const healthLabel  = dSince <= 7 ? 'Aktiv' : dSince <= 30 ? 'Träge' : 'Inaktiv';
    const isOpen       = _expandedTeams.has(tid);

    const statusBadge = team._legacy
      ? `<span class="ta-badge" style="background:rgba(99,102,241,.12);color:#4f46e5">📦 Legacy (altes System)</span>`
      : team._orphaned
      ? `<span class="ta-badge" style="background:rgba(239,68,68,.12);color:#dc2626">⚠️ Kein Team-Dokument</span>`
      : team.status === 'verified'
      ? `<span class="ta-badge ta-badge--verified">✅ Verified</span>`
      : team.status === 'locked'
      ? `<span class="ta-badge ta-badge--locked">🚫 Gesperrt</span>`
      : `<span class="ta-badge" style="background:rgba(234,179,8,.15);color:#92400e">👁 Provisional</span>`;

    const bossGrad = avatarGradient(resolvedAdmin || '');
    const bossAv   = boss.avatar
      ? `<img src="${e(boss.avatar)}" style="width:26px;height:26px;border-radius:50%;object-fit:cover;display:block">`
      : `<div style="width:26px;height:26px;border-radius:50%;background:${bossGrad};display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;color:#fff">${(resolvedAdmin||'?').slice(0,2).toUpperCase()}</div>`;

    const memberRows = !isOpen ? '' : memberKeys.map(k => {
      const m    = mems[k];
      const isB  = k === resolvedAdmin;
      const bal  = (m.stats?.given || 0) - (m.stats?.received || 0);
      const mvids= Object.values(vids).filter(v => v.owner === k && v.status === 'open').length;
      const mls  = m.lastSeen || 0;
      const mdS  = mls ? (now - mls) / DAY : 999;
      const mH   = mdS <= 7 ? '🟢' : mdS <= 30 ? '🟡' : '🔴';
      const lsTx = mls ? (mdS < 1 ? 'heute' : mdS < 2 ? 'gestern' : `vor ${Math.round(mdS)}T`) : '–';
      const grad = avatarGradient(k);
      const av   = m.avatar
        ? `<img src="${e(m.avatar)}" style="width:30px;height:30px;border-radius:50%;object-fit:cover">`
        : `<div style="width:30px;height:30px;border-radius:50%;background:${grad};display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;color:#fff">${k.slice(0,2).toUpperCase()}</div>`;
      return `
        <div class="tu-member-row">
          <div class="tu-member-av">${av}</div>
          <div class="tu-member-info">
            <div class="tu-member-handle">${isB ? '👑 ' : ''}<strong>@${e(fbDec(k))}</strong>${m.name && m.name !== fbDec(k) ? ` <span class="tu-member-alias">${e(m.name)}</span>` : ''}${m.status === 'inactive' ? ' 🔒' : ''}</div>
            <div class="tu-member-stats">G:${m.stats?.given||0} R:${m.stats?.received||0} · <span style="color:${bal>=0?'#16a34a':'#dc2626'}">${bal>=0?'+':''}${bal}</span> · 🎬${mvids} · ${mH} ${lsTx}</div>
          </div>
          <div class="tu-member-actions">
            <button class="tu-btn" data-action="admin:tu:dm" data-key="${e(k)}" title="DM">💬</button>
            <button class="tu-btn" data-action="admin:tu:move" data-key="${e(k)}" data-tid="${e(tid)}" title="Verschieben">↗</button>
            ${!isB ? `<button class="tu-btn" data-action="admin:tu:make-boss" data-key="${e(k)}" data-tid="${e(tid)}" title="Team Boss">👑</button>` : ''}
            <button class="tu-btn${m.status==='inactive'?' tu-btn--locked':''}" data-action="admin:tu:lock" data-key="${e(k)}" title="${m.status==='inactive'?'Entsperren':'Sperren'}">🔒</button>
            ${!isB ? `<button class="tu-btn" data-action="admin:tu:remove" data-key="${e(k)}" data-tid="${e(tid)}" title="Aus Team">✂</button>` : ''}
            <button class="tu-btn tu-btn--danger" data-action="admin:tu:delete-member" data-key="${e(k)}" title="Löschen">🗑</button>
          </div>
        </div>`;
    }).join('');

    return `
      <div class="tu-card tu-card--${team._legacy?'legacy':team._orphaned?'locked':team.status==='verified'?'verified':team.status==='locked'?'locked':'provisional'}">
        <button class="tu-card__head" data-action="admin:tu:toggle" data-tid="${e(tid)}">
          <div class="tu-card__head-left">
            <span class="tu-chevron">${isOpen ? '▾' : '▸'}</span>
            <span class="tu-card__name">🏢 ${e(team.name)}</span>
            ${statusBadge}
          </div>
          <span class="tu-health">${health} <span class="tu-health__lbl">${healthLabel}</span></span>
        </button>
        <div class="tu-card__meta">
          <div class="tu-boss-row">
            ${bossAv}
            <span class="tu-boss-handle">👑 @${e(resolvedAdmin ? fbDec(resolvedAdmin) : '–')}</span>
            ${!team._legacy ? `<span class="tu-code" data-action="admin:tu:copy-code" data-code="${e(team.invite_code||'')}">${e(team.invite_code||'–')}</span>` : team._id ? `<span class="tu-code" style="cursor:default">ID: ${e(team._id)} · Nr. ${e(String(team._number??'?'))}</span>` : ''}
          </div>
          <div class="tu-stats-row">
            <span class="tu-stat">👥 ${memberCount}</span>
            <span class="tu-stat">🎬 ${openVids}</span>
            <span class="tu-stat" style="color:${teamBalance>=0?'#16a34a':'#dc2626'}">${teamBalance>=0?'+':''}${teamBalance}</span>
            <span class="tu-stat">⚡ ${teamSupports}</span>
          </div>
        </div>
        ${isOpen ? `
        <div class="tu-card__body">
          <div class="tu-members-title">Mitglieder (${memberCount})</div>
          <div class="tu-members">${memberRows}</div>
          <div class="tu-team-actions">
            ${team._legacy
              ? `<button class="btn btn--primary btn--sm" data-action="admin:tu:migrate-group" data-gid="${e(tid)}" data-name="${e(team.name)}" data-admin="${e(resolvedAdmin||'')}">🔄 In neues System migrieren</button>
                 <button class="btn btn--ghost btn--sm" data-action="admin:tu:rename-group" data-gid="${e(tid)}" data-name="${e(team.name)}">✏️ Umbenennen</button>
                 <button class="btn btn--danger btn--sm" data-action="admin:tu:delete-group" data-gid="${e(tid)}" data-name="${e(team.name)}">🗑️ Gruppe löschen</button>`
              : team._orphaned
              ? `<button class="btn btn--primary btn--sm" data-action="admin:tu:repair" data-tid="${e(tid)}" data-admin="${e(resolvedAdmin||'')}" data-name="${e(team.name)}">🔧 Team-Dokument anlegen</button>`
              : `<button class="btn btn--ghost btn--sm" data-action="admin:tu:rename" data-tid="${e(tid)}" data-name="${e(team.name)}">✏️ Umbenennen</button>
            ${team.status !== 'verified' ? `<button class="btn btn--primary btn--sm" data-action="admin:tu:setstatus" data-tid="${e(tid)}" data-status="verified">✅ Verifizieren</button>` : ''}
            ${team.status !== 'provisional' ? `<button class="btn btn--ghost btn--sm" data-action="admin:tu:setstatus" data-tid="${e(tid)}" data-status="provisional">👁 Provisional</button>` : ''}
            ${team.status !== 'locked' ? `<button class="btn btn--ghost btn--sm" data-action="admin:tu:setstatus" data-tid="${e(tid)}" data-status="locked">🚫 Sperren</button>` : `<button class="btn btn--primary btn--sm" data-action="admin:tu:setstatus" data-tid="${e(tid)}" data-status="verified">✅ Entsperren</button>`}
            <button class="btn btn--ghost btn--sm" data-action="admin:tu:new-code" data-tid="${e(tid)}">🔄 Neuer Code</button>
            <button class="btn btn--danger btn--sm" data-action="admin:tu:delete-team" data-tid="${e(tid)}" data-name="${e(team.name)}">🗑️ Team löschen</button>`}
          </div>
        </div>` : ''}
      </div>`;
  }).join('')}</div>`;
}

// ── Team approval / reject handlers ──────────────────────
function _genInviteCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 8; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

on('admin:group:create-and-assign', (el) => {
  const key     = el.dataset.key;
  const modalId = el.dataset.modal;
  if (!key) return;

  closeModal(modalId);
  const innerModal = 'group-create-assign-modal';
  openModal({
    id: innerModal,
    title: '📁 Neue Pool-Gruppe erstellen',
    body: `
      <div style="display:flex;flex-direction:column;gap:12px">
        <div>
          <label style="font-size:12px;font-weight:600;color:var(--fg-2);display:block;margin-bottom:4px">Gruppen-Name *</label>
          <input id="gca-name" class="ta-form__input" type="text" placeholder="z.B. TEAM NOVA JAKARTA" maxlength="40" autocomplete="off">
        </div>
        <button class="btn btn--primary btn--full" data-action="admin:group:create-assign-submit" data-key="${esc(key)}" data-modal="${innerModal}">
          ✅ Gruppe erstellen & @${esc(fbDec(key))} zuweisen
        </button>
      </div>`,
    actions: []
  });
  setTimeout(() => document.getElementById('gca-name')?.focus(), 100);
});

on('admin:group:create-assign-submit', (el) => {
  const key     = el.dataset.key;
  const modalId = el.dataset.modal;
  const name    = document.getElementById('gca-name')?.value?.trim();
  if (!name) { toast('Bitte Gruppen-Name eingeben', 'error'); return; }

  const existingGroups = Object.values(state.db.groups || {});
  const maxNum = existingGroups.reduce((m, g) => Math.max(m, g.number || 0), 0);
  const newNum = maxNum + 1;
  const newId  = name.toLowerCase().replace(/[^a-z0-9]/g, '') + newNum;

  // Create group
  const groupRecord = { id: newId, name, number: newNum, members: [key] };
  writeDB(`groups/${newId}`, groupRecord);

  // Remove from old group
  existingGroups.forEach(g => {
    const arr = g.members || [];
    if (arr.includes(key)) writeDB(`groups/${g.id}/members`, arr.filter(m => m !== key));
  });

  // Optimistic update
  if (!state.db.groups) state.db.groups = {};
  state.db.groups[newId] = groupRecord;

  closeModal(modalId);
  toast(`✅ Gruppe "${name}" erstellt · @${fbDec(key)} zugewiesen`, 'success', 3000);
  setTimeout(render, 300);
});

on('admin:team:create-direct', (el) => {
  const key     = el.dataset.key;
  const modalId = el.dataset.modal;
  if (!key) return;

  closeModal(modalId);
  openModal({
    id: 'admin-team-create-modal',
    title: '🏢 Neues Team erstellen',
    body: `
      <div style="display:flex;flex-direction:column;gap:12px">
        <div>
          <label style="font-size:12px;font-weight:600;color:var(--fg-2);display:block;margin-bottom:4px">Team-Name *</label>
          <input id="atc-name" class="ta-form__input" type="text" placeholder="z.B. NOVA JAKARTA" autocomplete="off">
        </div>
        <div>
          <label style="font-size:12px;font-weight:600;color:var(--fg-2);display:block;margin-bottom:4px">Admin-Handle (team_admin)</label>
          <input id="atc-admin" class="ta-form__input" type="text" value="${esc(fbDec(key))}" autocomplete="off">
        </div>
        <div>
          <label style="font-size:12px;font-weight:600;color:var(--fg-2);display:block;margin-bottom:4px">Sprache</label>
          <select id="atc-lang" class="ta-form__input">
            <option value="de">🇩🇪 Deutsch</option>
            <option value="en">🇬🇧 English</option>
            <option value="id" selected>🇮🇩 Bahasa Indonesia</option>
            <option value="it">🇮🇹 Italiano</option>
            <option value="es">🇪🇸 Español</option>
            <option value="tr">🇹🇷 Türkçe</option>
            <option value="ar">🇸🇦 عربي</option>
            <option value="zh">🇨🇳 中文</option>
            <option value="ja">🇯🇵 日本語</option>
            <option value="pl">🇵🇱 Polski</option>
          </select>
        </div>
        <button class="btn btn--primary btn--full" data-action="admin:team:create-direct-submit" data-key="${esc(key)}">
          ✅ Team erstellen & @${esc(fbDec(key))} zuweisen
        </button>
      </div>`,
    actions: []
  });
});

on('admin:team:create-direct-submit', (el) => {
  const key  = el.dataset.key;
  const name = document.getElementById('atc-name')?.value?.trim();
  const adminHandle = document.getElementById('atc-admin')?.value?.trim() || fbDec(key);
  const lang = document.getElementById('atc-lang')?.value || 'de';
  if (!name) { toast('Bitte Team-Name eingeben', 'error'); return; }

  const teamId     = 'team_' + Date.now();
  const inviteCode = _genInviteCode();
  const now        = Date.now();

  const teamRecord = { name, admin_uid: adminHandle, lang, created_at: now, invite_code: inviteCode };
  writeDB(`teams/${teamId}`, teamRecord);

  // Assign team_id + promote to team_admin
  const realKey = Object.keys(state.db.members || {}).find(k => fbDec(k) === adminHandle) || key;
  writeDB(`members/${realKey}/team_id`, teamId);
  writeDB(`members/${realKey}/role`,    'team_admin');

  // Optimistic update
  if (!state.db.teams) state.db.teams = {};
  state.db.teams[teamId] = teamRecord;
  if (state.db.members?.[realKey]) {
    state.db.members[realKey].team_id = teamId;
    state.db.members[realKey].role    = 'team_admin';
  }

  closeModal('admin-team-create-modal');
  toast(`✅ Team "${name}" erstellt · Code: ${inviteCode}`, 'success', 4000);
  setTimeout(render, 300);
});

// ── Shadow-Review Handlers ────────────────────────────────
on('admin:team:verify', (el) => {
  const tid = el.dataset.tid;
  if (!tid) return;
  writeDB(`teams/${tid}/status`, 'verified');
  if (state.db.teams?.[tid]) state.db.teams[tid].status = 'verified';
  toast('✅ Team verifiziert', 'success', 2500);
  setTimeout(render, 300);
});

on('admin:team:lock', (el) => {
  const tid = el.dataset.tid;
  if (!tid) return;
  writeDB(`teams/${tid}/status`, 'locked');
  if (state.db.teams?.[tid]) state.db.teams[tid].status = 'locked';
  // Remove team_id from all members in this team
  Object.entries(state.db.members || {}).forEach(([key, m]) => {
    if (m.team_id === tid) {
      writeDB(`members/${key}/team_id`, null);
      writeDB(`members/${key}/role`, 'member');
    }
  });
  toast('🚫 Team gesperrt und Mitglieder entfernt', 'warning', 3000);
  setTimeout(render, 300);
});

on('admin:team:delete-provisional', (el) => {
  const tid = el.dataset.tid;
  if (!tid) return;
  const tname = state.db.teams?.[tid]?.name || tid;
  Object.entries(state.db.members || {}).forEach(([key, m]) => {
    if (m.team_id === tid) {
      writeDB(`members/${key}/team_id`, null);
      writeDB(`members/${key}/role`, 'member');
    }
  });
  writeDB(`teams/${tid}`, null);
  if (state.db.teams) delete state.db.teams[tid];
  toast(`🗑️ Team "${tname}" gelöscht`, 'success', 2500);
  setTimeout(render, 300);
});

on('admin:team:rename-provisional', (el) => {
  const tid  = el.dataset.tid;
  const name = el.dataset.name;
  const modalId = 'rename-provisional-modal';
  openModal({
    id: modalId,
    title: '✏️ Team umbenennen',
    body: `
      <div style="display:flex;flex-direction:column;gap:12px">
        <input id="rename-prov-input" class="ta-form__input" type="text" value="${esc(name)}" maxlength="50" autocomplete="off">
        <button class="btn btn--primary btn--full" data-action="admin:team:rename-provisional-confirm" data-tid="${esc(tid)}" data-modal="${modalId}">
          ✅ Speichern
        </button>
      </div>`,
    actions: []
  });
  setTimeout(() => { const i = document.getElementById('rename-prov-input'); if (i) { i.focus(); i.select(); } }, 100);
});

on('admin:team:rename-provisional-confirm', (el) => {
  const tid     = el.dataset.tid;
  const modalId = el.dataset.modal;
  const name    = document.getElementById('rename-prov-input')?.value?.trim();
  if (!name) { toast('Bitte Namen eingeben', 'error'); return; }
  writeDB(`teams/${tid}/name`, name);
  if (state.db.teams?.[tid]) state.db.teams[tid].name = name;
  closeModal(modalId);
  toast(`✅ Umbenannt zu "${name}"`, 'success', 2500);
  setTimeout(render, 300);
});

on('admin:team:approve', (el) => {
  const handle = el.dataset.handle;
  if (!handle) return;
  const app = (state.db.teamApplications || {})[handle];
  if (!app || app.status !== 'pending') return;

  const teamId     = 'team_' + Date.now();
  const inviteCode = _genInviteCode();
  const now        = Date.now();

  // 1. Create team record
  const teamRecord = {
    name: app.team_name || handle + 's Team',
    admin_uid: handle,
    lang: app.lang || 'de',
    est_members: app.est_members || 0,
    note: app.note || '',
    created_at: now,
    invite_code: inviteCode,
  };
  writeDB(`teams/${teamId}`, teamRecord);

  // 2. Promote member to team_admin
  writeDB(`members/${handle}/role`,    'team_admin');
  writeDB(`members/${handle}/team_id`, teamId);

  // 3. Update application status
  writeDB(`teamApplications/${handle}/status`,  'approved');
  writeDB(`teamApplications/${handle}/team_id`, teamId);
  writeDB(`teamApplications/${handle}/reviewed_at`, now);

  // Optimistic local update
  if (state.db.teamApplications?.[handle]) {
    state.db.teamApplications[handle].status    = 'approved';
    state.db.teamApplications[handle].team_id   = teamId;
    state.db.teamApplications[handle].reviewed_at = now;
  }
  if (!state.db.teams) state.db.teams = {};
  state.db.teams[teamId] = teamRecord;
  if (state.db.members?.[handle]) {
    state.db.members[handle].role    = 'team_admin';
    state.db.members[handle].team_id = teamId;
  }

  if (_tab === 'teamApps') render();
  toast(`✅ Team für @${handle} freigegeben · Code: ${inviteCode}`, 'success', 4000);
});

on('admin:team:reject', (el) => {
  const handle = el.dataset.handle;
  if (!handle) return;
  const now = Date.now();
  writeDB(`teamApplications/${handle}/status`,      'rejected');
  writeDB(`teamApplications/${handle}/reviewed_at`, now);
  if (state.db.teamApplications?.[handle]) {
    state.db.teamApplications[handle].status      = 'rejected';
    state.db.teamApplications[handle].reviewed_at = now;
  }
  if (_tab === 'teamApps') render();
  toast(`❌ Antrag von @${handle} abgelehnt`, 'info', 2500);
});

// ════════════════════════════════════════════════════════════
//  TEAM-ÜBERSICHT — Accordion-Handlers (super_admin only)
// ════════════════════════════════════════════════════════════

on('admin:tu:subtab', (el) => {
  _teamSubTab = el.dataset.sub || 'apps';
  render();
});

on('admin:tu:toggle', (el) => {
  const tid = el.dataset.tid;
  if (!tid) return;
  const wasOpen = _expandedTeams.has(tid);
  if (wasOpen) _expandedTeams.delete(tid);
  else _expandedTeams.add(tid);
  render();
  // Scroll expanded card into view after DOM rebuild
  if (!wasOpen) {
    requestAnimationFrame(() => {
      const btn  = document.querySelector(`.tu-card__head[data-tid="${CSS.escape(tid)}"]`);
      const card = btn?.closest('.tu-card');
      if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
});

on('admin:tu:copy-code', (el) => {
  const code = el.dataset.code;
  if (!code) return;
  navigator.clipboard?.writeText(code)
    .then(() => toast(`✅ Code kopiert: ${code}`, 'success', 1500))
    .catch(() => toast(code, 'info', 3000));
});

on('admin:tu:dm', (el) => {
  const key = el.dataset.key;
  if (!key) return;
  Promise.all([import('./chat.js?v=20261229a'), import('../router.js')])
    .then(([{ openDMWith }, { goScreen }]) => {
      openDMWith(fbDec(key));
      goScreen('chat');
    });
});

on('admin:tu:remove', (el) => {
  const key = el.dataset.key;
  const tid = el.dataset.tid;
  if (!key || !tid) return;
  writeDB(`members/${key}/team_id`, null);
  writeDB(`members/${key}/role`, 'member');
  if (state.db.members?.[key]) { state.db.members[key].team_id = null; state.db.members[key].role = 'member'; }
  toast(`✂ @${fbDec(key)} aus Team entfernt`, 'info', 2000);
  setTimeout(render, 300);
});

on('admin:tu:lock', (el) => {
  const key = el.dataset.key;
  if (!key) return;
  const m = state.db.members?.[key];
  const newStatus = m?.status === 'inactive' ? 'active' : 'inactive';
  writeDB(`members/${key}/status`, newStatus);
  if (m) m.status = newStatus;
  toast(newStatus === 'inactive' ? `🔒 @${fbDec(key)} gesperrt` : `✅ @${fbDec(key)} entsperrt`, 'info', 2000);
  setTimeout(render, 300);
});

on('admin:tu:make-boss', (el) => {
  const key = el.dataset.key;
  const tid = el.dataset.tid;
  if (!key || !tid) return;
  const team    = state.db.teams?.[tid];
  if (!team) return;
  const oldBoss = team.admin_uid;
  writeDBDirect(`teams/${tid}/admin_uid`, key);
  writeDBDirect(`members/${key}/role`, 'team_admin');
  writeDBDirect(`members/${key}/team_id`, tid);
  if (oldBoss && oldBoss !== key) writeDBDirect(`members/${oldBoss}/role`, 'member');
  if (state.db.teams?.[tid]) state.db.teams[tid].admin_uid = key;
  if (state.db.members?.[key]) { state.db.members[key].role = 'team_admin'; state.db.members[key].team_id = tid; }
  if (oldBoss && state.db.members?.[oldBoss]) state.db.members[oldBoss].role = 'member';
  toast(`👑 @${fbDec(key)} ist jetzt Team Boss`, 'success', 3000);
  setTimeout(render, 300);
});

on('admin:tu:delete-member', async (el) => {
  const key = el.dataset.key;
  if (!key) return;
  const ok = await confirm(`@${fbDec(key)} aus Team entfernen?`, 'Das Mitglied bleibt im Support Pool, verliert aber seine Team-Zuordnung.');
  if (!ok) return;
  writeDBDirect(`members/${key}/team_id`, null);
  writeDBDirect(`members/${key}/role`, 'member');
  if (state.db.members?.[key]) { state.db.members[key].team_id = null; state.db.members[key].role = 'member'; }
  toast(`@${fbDec(key)} aus Team entfernt`, 'info', 2000);
  setTimeout(render, 300);
});

on('admin:tu:move', (el) => {
  const key = el.dataset.key;
  const currentTid = el.dataset.tid;
  if (!key) return;
  const otherTeams = Object.entries(state.db.teams || {}).filter(([t]) => t !== currentTid);
  if (!otherTeams.length) { toast('Keine anderen Teams vorhanden', 'info', 2000); return; }
  const modalId = 'tu-move-modal';
  openModal({
    id: modalId, title: `↗ @${fbDec(key)} verschieben`,
    body: `<div style="display:flex;flex-direction:column;gap:12px">
      <select id="tu-move-sel" class="ta-form__input">
        ${otherTeams.map(([t, tm]) => `<option value="${esc(t)}">${esc(tm.name)}</option>`).join('')}
      </select>
      <button class="btn btn--primary btn--full" data-action="admin:tu:move-submit" data-key="${esc(key)}" data-from="${esc(currentTid)}" data-modal="${modalId}">↗ Verschieben</button>
    </div>`,
    actions: []
  });
});

on('admin:tu:move-submit', (el) => {
  const key     = el.dataset.key;
  const fromTid = el.dataset.from;
  const modalId = el.dataset.modal;
  const toTid   = document.getElementById('tu-move-sel')?.value;
  if (!key || !toTid) return;
  const toTeam = state.db.teams?.[toTid];
  writeDB(`members/${key}/team_id`, toTid);
  if (key === state.db.teams?.[fromTid]?.admin_uid) {
    writeDB(`members/${key}/role`, 'member');
    if (state.db.members?.[key]) state.db.members[key].role = 'member';
  }
  if (state.db.members?.[key]) state.db.members[key].team_id = toTid;
  closeModal(modalId);
  toast(`↗ @${fbDec(key)} zu "${toTeam?.name || toTid}" verschoben`, 'success', 3000);
  setTimeout(render, 300);
});

on('admin:tu:rename', (el) => {
  const tid  = el.dataset.tid;
  const name = el.dataset.name;
  const modalId = 'tu-rename-modal';
  openModal({
    id: modalId, title: '✏️ Team umbenennen',
    body: `<div style="display:flex;flex-direction:column;gap:12px">
      <input id="tu-rename-inp" class="ta-form__input" type="text" value="${esc(name)}" maxlength="50" autocomplete="off">
      <button class="btn btn--primary btn--full" data-action="admin:tu:rename-confirm" data-tid="${esc(tid)}" data-modal="${modalId}">✅ Speichern</button>
    </div>`,
    actions: []
  });
  setTimeout(() => { const i = document.getElementById('tu-rename-inp'); if (i) { i.focus(); i.select(); } }, 100);
});

on('admin:tu:rename-confirm', (el) => {
  const tid     = el.dataset.tid;
  const modalId = el.dataset.modal;
  const name    = document.getElementById('tu-rename-inp')?.value?.trim();
  if (!name) { toast('Bitte Namen eingeben', 'error'); return; }
  writeDB(`teams/${tid}/name`, name);
  if (state.db.teams?.[tid]) state.db.teams[tid].name = name;
  closeModal(modalId);
  toast(`✅ Umbenannt zu "${name}"`, 'success', 2500);
  setTimeout(render, 300);
});

on('admin:tu:setstatus', (el) => {
  const tid    = el.dataset.tid;
  const status = el.dataset.status;
  if (!tid || !status) return;
  writeDB(`teams/${tid}/status`, status);
  if (state.db.teams?.[tid]) state.db.teams[tid].status = status;
  toast(`✅ Status → ${status}`, 'success', 2000);
  setTimeout(render, 300);
});

on('admin:tu:new-code', (el) => {
  const tid = el.dataset.tid;
  if (!tid) return;
  const code = _genInviteCode();
  writeDB(`teams/${tid}/invite_code`, code);
  if (state.db.teams?.[tid]) state.db.teams[tid].invite_code = code;
  toast(`🔄 Neuer Code: ${code}`, 'success', 3000);
  setTimeout(render, 300);
});

on('admin:tu:migrate-group', async (el) => {
  const gid      = el.dataset.gid;
  const name     = el.dataset.name;
  const adminKey = el.dataset.admin;
  if (!gid) return;
  const g = state.db.groups?.[gid];
  if (!g) return;

  const teamId     = 'team_' + Date.now();
  const inviteCode = _genInviteCode();
  const memberKeys = Array.isArray(g.members) ? g.members : Object.values(g.members || {});

  const teamRecord = { name, admin_uid: adminKey || null, status: 'provisional', invite_code: inviteCode, created_at: Date.now() };
  writeDB(`teams/${teamId}`, teamRecord);
  if (!state.db.teams) state.db.teams = {};
  state.db.teams[teamId] = teamRecord;

  // Only write for members that exist in Firebase (prevents PERMISSION_DENIED on startup retry)
  memberKeys.filter(k => state.db.members?.[k]).forEach(k => {
    writeDB(`members/${k}/team_id`, teamId);
    state.db.members[k].team_id = teamId;
  });
  if (adminKey && state.db.members?.[adminKey]) {
    writeDB(`members/${adminKey}/role`, 'team_admin');
    writeDB(`members/${adminKey}/team_id`, teamId);
    state.db.members[adminKey].role    = 'team_admin';
    state.db.members[adminKey].team_id = teamId;
  }
  toast(`✅ "${name}" migriert · Code: ${inviteCode}`, 'success', 4000);
  setTimeout(render, 300);
});

on('admin:tu:rename-group', (el) => {
  const gid  = el.dataset.gid;
  const name = el.dataset.name;
  const modalId = 'tu-rename-group-modal';
  openModal({
    id: modalId, title: '✏️ Gruppe umbenennen',
    body: `<div style="display:flex;flex-direction:column;gap:12px">
      <input id="tu-rename-group-inp" class="ta-form__input" type="text" value="${esc(name)}" maxlength="50" autocomplete="off">
      <button class="btn btn--primary btn--full" data-action="admin:tu:rename-group-confirm" data-gid="${esc(gid)}" data-modal="${modalId}">✅ Speichern</button>
    </div>`,
    actions: []
  });
  setTimeout(() => { const i = document.getElementById('tu-rename-group-inp'); if (i) { i.focus(); i.select(); } }, 100);
});

on('admin:tu:rename-group-confirm', (el) => {
  const gid     = el.dataset.gid;
  const modalId = el.dataset.modal;
  const name    = document.getElementById('tu-rename-group-inp')?.value?.trim();
  if (!name) { toast('Bitte Namen eingeben', 'error'); return; }
  writeDB(`groups/${gid}/name`, name);
  if (state.db.groups?.[gid]) state.db.groups[gid].name = name;
  closeModal(modalId);
  toast(`✅ Umbenannt zu "${name}"`, 'success', 2500);
  setTimeout(render, 300);
});

on('admin:tu:delete-group', async (el) => {
  const gid  = el.dataset.gid;
  const name = el.dataset.name;
  if (!gid) return;
  const ok = await confirm(`Gruppe "${name}" löschen?`, 'Die Gruppe wird gelöscht. Mitglieder bleiben erhalten.');
  if (!ok) return;
  writeDB(`groups/${gid}`, null);
  if (state.db.groups) delete state.db.groups[gid];
  _expandedTeams.delete(gid);
  toast(`🗑️ Gruppe "${name}" gelöscht`, 'success', 2500);
  setTimeout(render, 300);
});

on('admin:tu:repair', (el) => {
  const tid      = el.dataset.tid;
  const adminKey = el.dataset.admin;
  const name     = el.dataset.name || tid;
  if (!tid) return;
  const inviteCode = _genInviteCode();
  const teamRecord = {
    name,
    admin_uid: adminKey || null,
    status: 'provisional',
    invite_code: inviteCode,
    created_at: Date.now(),
  };
  writeDB(`teams/${tid}`, teamRecord);
  if (!state.db.teams) state.db.teams = {};
  state.db.teams[tid] = teamRecord;
  if (adminKey) {
    writeDB(`members/${adminKey}/role`, 'team_admin');
    writeDB(`members/${adminKey}/team_id`, tid);
    if (state.db.members?.[adminKey]) {
      state.db.members[adminKey].role    = 'team_admin';
      state.db.members[adminKey].team_id = tid;
    }
  }
  toast(`🔧 Team-Dokument für "${name}" angelegt · Code: ${inviteCode}`, 'success', 4000);
  setTimeout(render, 300);
});

on('admin:tu:delete-team', async (el) => {
  const tid  = el.dataset.tid;
  const name = el.dataset.name;
  if (!tid) return;
  const ok = await confirm(`Team "${name}" löschen?`, 'Alle Mitglieder verlieren ihre Team-Zuordnung. Nicht rückgängig machbar.');
  if (!ok) return;
  const adminUid = state.db.teams?.[tid]?.admin_uid;
  Object.entries(state.db.members || {}).forEach(([k, m]) => {
    if (m.team_id === tid) {
      writeDBDirect(`members/${k}/team_id`, null);
      writeDBDirect(`members/${k}/role`, 'member');
      if (state.db.members?.[k]) { state.db.members[k].team_id = null; state.db.members[k].role = 'member'; }
    }
  });
  if (adminUid) {
    writeDBDirect(`members/${adminUid}/role`, 'member');
    if (state.db.members?.[adminUid]) state.db.members[adminUid].role = 'member';
  }
  writeDBDirect(`teams/${tid}`, null);
  if (state.db.teams) delete state.db.teams[tid];
  _expandedTeams.delete(tid);
  toast(`🗑️ Team "${name}" gelöscht`, 'success', 3000);
  setTimeout(render, 300);
});
