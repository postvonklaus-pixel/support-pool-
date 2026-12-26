/* ═══════════════════════════════════════════════════════
   NOVA Support Pool — My Videos Screen
   ═══════════════════════════════════════════════════════ */

import { state }    from '../state.js';
import { t }        from '../i18n.js?v=20261226c';
import { esc, timeAgo, fbDec } from '../utils.js';
import { renderNotification } from '../features/notifications.js';
import { on }       from '../events.js';
import { writeDB }  from '../firebase.js';
import { toast }    from '../components/toast.js';
import { confirm }  from '../components/modal.js';
import { progressRing } from '../components/progress.js';
import { goScreen } from '../router.js';

const R1_NEED = 10;
const R2_NEED = 10;

let _tab    = 'videos';   // 'videos' | 'activities'
let _filter = 'all';      // 'all' | 'active' | 'done'

export function render() {
  const el = document.getElementById('screen-myvideos');
  if (!el) return;

  const cu = state.currentUser;
  if (!cu || !state.db.members?.[cu]) return;

  const myKey  = cu.toLowerCase();
  const myVids = Object.values(state.db.videos || {}).filter(v =>
    (v.ownerKey || v.owner || '').toLowerCase() === myKey
  ).sort((a, b) => (b.postedAt || b.ts || 0) - (a.postedAt || a.ts || 0));

  const allNotifs = _getNotifs(cu);
  const grouped   = _groupNotifs(allNotifs, cu);
  const unreadCnt = allNotifs.filter(n => !n.read && !n.skipUnread).length;

  const filteredVids =
    _filter === 'active' ? myVids.filter(v => v.status !== 'done' && v.status !== 'expired' && v.status !== 'scheduled') :
    _filter === 'done'   ? myVids.filter(v => v.status === 'done' || v.status === 'expired') :
    myVids;

  const header = `
    <div class="page-header">
      <div class="page-header__title">${t('myVidsTile') || '🎞️ Meine Videos'}</div>
      ${myVids.length > 0 ? `
        <button class="btn btn--primary btn--sm" data-action="post:open">
          + ${t('postBtn') || 'Video posten'}
        </button>` : ''}
    </div>`;

  const tabBar = `
    <div class="myvid-tabs">
      <button class="myvid-tab ${_tab === 'videos' ? 'myvid-tab--active' : ''}" data-action="myvid:tab" data-tab="videos">
        ${t('mvTabVideos') || '🎬 Videos'}${myVids.length > 0 ? ` <span class="myvid-tab__badge">${myVids.length}</span>` : ''}
      </button>
      <button class="myvid-tab ${_tab === 'activities' ? 'myvid-tab--active' : ''}" data-action="myvid:tab" data-tab="activities">
        ${t('mvTabActivities') || '🔔 Aktivitäten'}${unreadCnt > 0 ? ` <span class="myvid-tab__badge myvid-tab__badge--unread">${unreadCnt}</span>` : (grouped.length > 0 ? ` <span class="myvid-tab__badge">${grouped.length}</span>` : '')}
      </button>
    </div>`;

  const content = _tab === 'videos'
    ? _renderVideosTab(myVids, filteredVids)
    : _renderActivitiesTab(grouped, allNotifs, cu);

  el.innerHTML = header + `<div class="myvids-scroll">${tabBar}${content}</div>`;

  _registerHandlers();
}

// ── Videos Tab ────────────────────────────────────────────
function _renderVideosTab(myVids, filteredVids) {
  if (!myVids.length) return _renderEmptyHero();

  const activeCount = myVids.filter(v => v.status !== 'done' && v.status !== 'expired' && v.status !== 'scheduled').length;
  const doneCount   = myVids.filter(v => v.status === 'done' || v.status === 'expired').length;

  const filterBar = `
    <div class="myvid-filter-bar">
      <button class="myvid-filter-btn ${_filter === 'all'    ? 'myvid-filter-btn--active' : ''}" data-action="myvid:filter" data-filter="all">${t('mvFilterAll') || 'Alle'} (${myVids.length})</button>
      <button class="myvid-filter-btn ${_filter === 'active' ? 'myvid-filter-btn--active' : ''}" data-action="myvid:filter" data-filter="active">${t('active') || 'Aktiv'} (${activeCount})</button>
      <button class="myvid-filter-btn ${_filter === 'done'   ? 'myvid-filter-btn--active' : ''}" data-action="myvid:filter" data-filter="done">${t('mvFilterDone') || 'Fertig'} (${doneCount})</button>
    </div>`;

  const cards = filteredVids.length
    ? filteredVids.map(v => _vidCardCompact(v)).join('')
    : `<div class="myvid-empty-filter">${t('mvNoFilter') || 'Keine Videos in dieser Kategorie.'}</div>`;

  return filterBar + cards;
}

// ── Activities Tab ─────────────────────────────────────────
function _renderActivitiesTab(grouped, allNotifs, _cu) {
  if (!grouped.length) {
    return `<div class="myvid-empty-activities">
      <div class="myvid-empty-activities__icon">🔔</div>
      <div class="myvid-empty-activities__text">${t('mvNoActivities') || 'Keine Aktivitäten'}</div>
    </div>`;
  }

  const unreadGroups = grouped.filter(g => !g.allRead).length;

  const head = `
    <div class="myvid-act-head">
      <span class="myvid-act-head__meta">${grouped.length} ${t('mvActivities') || 'Aktivitäten'}${unreadGroups > 0 ? ` · <strong>${unreadGroups} ${t('mvNew') || 'neu'}</strong>` : ''}</span>
      <div class="myvid-act-head__btns">
        ${unreadGroups > 0 ? `<button class="btn btn--ghost btn--sm" data-action="myvid:notif:markread">${t('mvMarkRead') || '✓ Gelesen'}</button>` : ''}
        <button class="btn btn--ghost btn--sm" data-action="myvid:notif:clearall">🗑 ${t('notifsDelAll') || 'Löschen'}</button>
      </div>
    </div>`;

  const items = grouped.map(g => `
    <div class="myvid-notif-item${g.allRead ? '' : ' myvid-notif-item--unread'}">
      <div class="myvid-notif-item__icon">${g.icon}</div>
      <div class="myvid-notif-item__body">
        <div class="myvid-notif-item__text">
          ${esc(g.text)}${g.count > 1 ? ` <span class="myvid-notif-group__badge">×${g.count}</span>` : ''}
        </div>
        <div class="myvid-notif-item__meta">${g.ts ? timeAgo(g.ts, state.lang) : ''}</div>
      </div>
    </div>`).join('');

  return `<div class="myvid-notif-section">${head}${items}</div>`;
}

// ── Notification Helpers ───────────────────────────────────
function _getNotifs(cu) {
  const msgs = state.db.messages || {};
  return Object.entries(msgs)
    .filter(([, m]) => (m.to === cu || m.recipient === cu) && m.type === 'notif'
      && m.subtype !== 'expireWarn24h')
    .sort(([, a], [, b]) => (b.ts || 0) - (a.ts || 0))
    .map(([id, m]) => ({ ...m, _id: id }));
}

function _groupNotifs(notifs, cu) {
  const userLang = state.db.members?.[cu]?.lang || state.lang;
  const groups   = new Map();

  notifs.forEach(n => {
    if (n.subtype === 'support' && n.from) {
      const key = `support__${n.from.toLowerCase()}`;
      if (!groups.has(key)) {
        groups.set(key, { key, subtype: 'support', from: n.from, icon: '💪', _ids: [], allRead: true, ts: 0 });
      }
      const g = groups.get(key);
      g._ids.push(n._id);
      if (!n.read && !n.skipUnread) g.allRead = false;
      if ((n.ts || 0) > g.ts) g.ts = n.ts;
    } else {
      const key = `single__${n._id}`;
      groups.set(key, {
        key, subtype: n.subtype, icon: n.icon || '🔔', _ids: [n._id],
        allRead: !!(n.read || n.skipUnread), ts: n.ts || 0, _single: n,
      });
    }
  });

  return Array.from(groups.values()).map(g => {
    if (g.subtype === 'support') {
      const name  = state.db.members?.[g.from]?.name || fbDec(g.from);
      const count = g._ids.length;
      const text  = count > 1
        ? (t('supportMsgMulti') || `${name} hat dein Video ${count}× supportet 💪`).replace('{from}', name).replace('{n}', count)
        : (t('supportMsg')      || `${name} hat dein Video supportet 💪`).replace('{from}', name);
      return { ...g, text, count };
    }
    if (g._single) {
      return { ...g, text: renderNotification(g._single, userLang), count: 1 };
    }
    return null;
  }).filter(Boolean).sort((a, b) => (b.ts || 0) - (a.ts || 0));
}

// ── Compact Video Card ─────────────────────────────────────
function _vidCardCompact(v) {
  const r1   = (v.r1Supporters || []).length;
  const r2   = (v.r2Supporters || []).length;
  const r1n  = v.r1Need || R1_NEED;
  const pct1 = Math.min(100, Math.round((r1 / r1n) * 100));
  const pct2 = Math.min(100, Math.round((r2 / R2_NEED) * 100));
  const isDone      = v.status === 'done';
  const isExpired   = v.status === 'expired';
  const isScheduled = v.status === 'scheduled' && (v.scheduledFor || 0) > Date.now();
  const isFinished  = isDone || isExpired;
  const round       = v.round || 1;
  const link        = v.link || v.url || '#';
  const expiresTs   = round >= 2 ? (v.expiresR2 || v.expiresR1 || 0) : (v.expiresR1 || 0);
  const isExpiring  = !isFinished && expiresTs && expiresTs > Date.now();

  const schedLabel = isScheduled
    ? new Date(v.scheduledFor).toLocaleString('de-DE', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' })
    : null;

  const badge = isDone
    ? `<span class="badge badge--success">✅ ${t('mvDone') || 'Fertig'}</span>`
    : isExpired
      ? `<span class="badge badge--warning">⌛ ${t('vtExpired') || 'Abgelaufen'}</span>`
      : isScheduled
        ? `<span class="badge badge--warning">⏰ ${schedLabel}</span>`
        : `<span class="badge badge--primary">R${round} · ${r1}/${r1n}</span>`;

  const progBars = isFinished ? `
    <div class="myvid-compact__prog myvid-compact__prog--done">
      <span class="myvid-compact__prog-label">R1</span>
      <div class="progress-bar myvid-compact__bar"><div class="progress-bar__fill progress-bar__fill--done" style="width:100%"></div></div>
      <span class="myvid-compact__prog-val myvid-compact__prog-val--done">${r1n}/${r1n} ✓</span>
    </div>
    ${v.round >= 2 ? `
    <div class="myvid-compact__prog myvid-compact__prog--done">
      <span class="myvid-compact__prog-label">R2</span>
      <div class="progress-bar myvid-compact__bar"><div class="progress-bar__fill progress-bar__fill--done" style="width:100%"></div></div>
      <span class="myvid-compact__prog-val myvid-compact__prog-val--done">${R2_NEED}/${R2_NEED} ✓</span>
    </div>` : ''}` : `
    <div class="myvid-compact__prog">
      <span class="myvid-compact__prog-label">R1</span>
      <div class="progress-bar myvid-compact__bar"><div class="progress-bar__fill" style="width:${pct1}%"></div></div>
      <span class="myvid-compact__prog-val">${r1}/${r1n}</span>
    </div>
    ${round >= 2 ? `
    <div class="myvid-compact__prog">
      <span class="myvid-compact__prog-label">R2</span>
      <div class="progress-bar myvid-compact__bar"><div class="progress-bar__fill" style="width:${pct2}%"></div></div>
      <span class="myvid-compact__prog-val">${r2}/${R2_NEED}</span>
    </div>` : ''}`;

  const countdown = isExpiring
    ? `<span class="myvid-compact__countdown" data-expires="${expiresTs}">⏰ ${_renderTimeLeft(expiresTs)}</span>`
    : '';

  return `<div class="card card--glass myvid-card myvid-card--compact" data-vid-id="${esc(v.id || '')}">
    <div class="myvid-compact__top">
      <a href="${esc(link)}" target="_blank" rel="noopener" class="myvid-card__link myvid-compact__link">
        🔗 ${esc(link.replace(/^https?:\/\/(www\.)?/, '').slice(0, 38))}
      </a>
      ${badge}
    </div>
    ${progBars}
    <div class="myvid-compact__footer">
      ${countdown}
      <div class="myvid-compact__actions">
        <button class="btn btn--ghost btn--sm" data-action="myvid:copy" data-link="${esc(link)}">📋 ${t('mvCopy') || 'Kopieren'}</button>
        ${!isFinished ? `<button class="btn btn--danger btn--sm" data-action="myvid:delete" data-vid-id="${esc(v.id || '')}">🗑</button>` : ''}
      </div>
    </div>
  </div>`;
}

function _renderTimeLeft(expiresAt) {
  const diff = Math.max(0, expiresAt - Date.now());
  if (!diff) return t('vtExpired') || 'Abgelaufen';
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  const s = Math.floor((diff % 60000) / 1000);
  return `${h}h ${m}m ${s}s`;
}

// ── Empty States ───────────────────────────────────────────
function _renderEmptyHero() {
  return `
    <div class="myvids-empty-hero">
      <div class="myvids-empty-hero__icon">🎬</div>
      <div class="myvids-empty-hero__title">${t('noMy') || 'Noch kein Video gepostet'}</div>
      <div class="myvids-empty-hero__sub">${t('mvFirstSub') || 'Poste dein erstes Video!'}</div>
      <button class="btn btn--primary myvids-empty-hero__btn" data-action="post:open">
        🎬 ${t('postBtn') || 'Erstes Video posten'}
      </button>
      <div class="myvids-how-card">
        <div class="myvids-how-step">
          <div class="myvids-how-step__num">1</div>
          <div class="myvids-how-step__text">${t('howStep1')}</div>
        </div>
        <div class="myvids-how-step">
          <div class="myvids-how-step__num">2</div>
          <div class="myvids-how-step__text">${t('howStep2')}</div>
        </div>
        <div class="myvids-how-step">
          <div class="myvids-how-step__num">3</div>
          <div class="myvids-how-step__text">${t('howStep3')}</div>
        </div>
      </div>
    </div>`;
}

// ── Ticket 8: Back-Support Candidates (kept for compatibility) ──
function _getBackSupportCandidates(cu) {
  const cuLow  = cu.toLowerCase();
  const msgs   = state.db.messages || {};
  const videos = state.db.videos   || {};
  const fromKeys = new Set();
  Object.values(msgs).forEach(m => {
    if ((m.to === cu || m.recipient === cu) &&
        m.type === 'notif' && m.subtype === 'support' && m.from) {
      fromKeys.add(m.from);
    }
  });
  const candidates = new Map();
  fromKeys.forEach(fromKey => {
    if (fromKey.toLowerCase() === cuLow) return;
    const vid = Object.values(videos).find(v => {
      if (v.status === 'done' || v.status === 'expired' || v.status === 'scheduled') return false;
      if ((v.ownerKey || v.owner || '').toLowerCase() !== fromKey.toLowerCase()) return false;
      const r1 = (v.r1Supporters || []).map(k => k.toLowerCase());
      const r2 = (v.r2Supporters || []).map(k => k.toLowerCase());
      return !r1.includes(cuLow) && !r2.includes(cuLow);
    });
    if (vid) {
      const name = state.db.members?.[fromKey]?.name || fbDec(fromKey);
      candidates.set(fromKey.toLowerCase(), { vidId: vid.id, name });
    }
  });
  return candidates;
}

export function updateMeinePip(cu) {
  const pipEl = document.getElementById('nav-meine-pip');
  if (!pipEl) return;
  pipEl.textContent = '';
  pipEl.classList.add('hidden');
}

// ── Event Handlers ─────────────────────────────────────────
function _registerHandlers() {
  on('myvid:tab', (el) => {
    _tab = el.dataset.tab || 'videos';
    render();
  });

  on('myvid:filter', (el) => {
    _filter = el.dataset.filter || 'all';
    render();
  });

  on('myvid:notif:markread', () => {
    const cu   = state.currentUser;
    if (!cu) return;
    const msgs = state.db.messages || {};
    Object.entries(msgs).forEach(([id, m]) => {
      if ((m.to === cu || m.recipient === cu) && m.type === 'notif' && !m.read) {
        writeDB(`messages/${id}/read`, true);
      }
    });
    toast(t('mvMarkReadDone') || '✓ Als gelesen markiert', 'success', 1800);
    setTimeout(render, 300);
  });

  on('myvid:notif:clearall', async () => {
    const cu = state.currentUser;
    if (!cu) return;
    const ok = await confirm(t('confirmDeleteActivities') || 'Alle Aktivitäten löschen?', t('confirmDeleteActivitiesSub') || 'Die Aktivitätsliste wird geleert. Deine Video-Statistiken bleiben erhalten.');
    if (!ok) return;
    const msgs = state.db.messages || {};
    Object.entries(msgs).forEach(([id, m]) => {
      if ((m.to === cu || m.recipient === cu) && m.type === 'notif') {
        writeDB(`messages/${id}`, null);
      }
    });
    toast('Aktivitäten gelöscht', 'success');
    setTimeout(render, 300);
  });

  // Legacy action name kept for any external callers
  on('myvid:notif:clear', () => {
    const cu = state.currentUser;
    if (!cu) return;
    const msgs = state.db.messages || {};
    Object.entries(msgs).forEach(([id, m]) => {
      if ((m.to === cu || m.recipient === cu) && m.type === 'notif') {
        writeDB(`messages/${id}`, null);
      }
    });
    toast(t('notifsCleared'), 'success');
    setTimeout(render, 300);
  });

  on('myvid:expirewarn:cta', () => {
    const cu = state.currentUser;
    if (!cu) return;
    const myKey = cu.toLowerCase();
    const R1_N  = 10;
    const candidates = Object.values(state.db.videos || {})
      .filter(v => {
        if (v.status === 'done' || v.status === 'expired' || v.status === 'scheduled') return false;
        if ((v.ownerKey || v.owner || '').toLowerCase() === myKey) return false;
        const round = v.round || 1;
        const r1    = (v.r1Supporters || []).length;
        const r1n   = v.r1Need || R1_N;
        if (round === 1 && r1 >= r1n) return false;
        return true;
      })
      .sort((a, b) => (b.postedAt || 0) - (a.postedAt || 0))
      .slice(0, 3);
    state.ui._expireWarnVideos = candidates.map(v => v.id);
    state.ui._pendingHomeTab   = 'feed';
    goScreen('home');
  });

  on('myvid:backsupport', (el) => {
    const vidId = el.dataset.vid;
    if (!vidId) return;
    state.ui._expireWarnVideos = [vidId];
    state.ui._pendingHomeTab   = 'feed';
    goScreen('home');
  });

  on('myvid:copy', async (el) => {
    const link = el.dataset.link;
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      toast(t('mvCopied'), 'success', 1800);
    } catch {
      toast(link, 'info', 5000);
    }
  });

  on('myvid:delete', async (el) => {
    const vid = el.dataset.vidId;
    if (!vid) return;
    const ok = await confirm(t('mvDelTitle'), t('mvDelBody'));
    if (!ok) return;
    writeDB(`videos/${vid}`, null);
    const cu = state.currentUser;
    if (cu) {
      const u = state.db.members?.[cu] || {};
      const current = u.postsTotal || 0;
      if (current > 0) writeDB(`members/${cu}/postsTotal`, current - 1);
    }
    toast(t('mvDeleted'), 'success');
    setTimeout(render, 300);
  });
}
