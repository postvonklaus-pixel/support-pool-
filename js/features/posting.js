/* ═══════════════════════════════════════════════════════
   NOVA Support Pool — Video Posting + Queue System
   ═══════════════════════════════════════════════════════ */

import { state }      from '../state.js';
import { t }          from '../i18n.js?v=20261215g';
import { writeDB }    from '../firebase.js';
import { toast, toastDeadlock } from '../components/toast.js';
import { openModal, closeModal } from '../components/modal.js';
import { on }         from '../events.js';
import { goScreen }   from '../router.js';
import { addNotif }   from './notifications.js';
import { getNextFridayWIB, getLastFridayWIB, getNextMidnightWIB, fmtCountdown, todayWIB } from '../utils.js';

const R1_MS        = 12 * 60 * 60 * 1000;
const SUPER_MS     =  6 * 60 * 60 * 1000;
const SUPER_THRESH = 50;
const R1_NEED      = 10;
const BAL_LIMIT    = -10;

// ── Helpers ────────────────────────────────────────────

function _cooldownMs(u) {
  return (u.stats?.given || 0) >= SUPER_THRESH ? SUPER_MS : R1_MS;
}

function _myQueueVideos(cu) {
  return Object.entries(state.db.videos || {})
    .filter(([, v]) => {
      const o = (v.ownerKey || v.owner || '').toLowerCase();
      return o === cu.toLowerCase() && (v.status === 'open' || v.status === 'scheduled');
    })
    .map(([key, v]) => ({ ...v, _key: key }))
    .sort((a, b) => {
      const ta = a.status === 'open' ? (a.postedAt || 0) : (a.scheduledFor || 0);
      const tb = b.status === 'open' ? (b.postedAt || 0) : (b.scheduledFor || 0);
      return ta - tb;
    });
}

function _nextSlot(cu, u) {
  const cd     = _cooldownMs(u);
  const videos = _myQueueVideos(cu);
  if (!videos.length) return Date.now();
  let latest = 0;
  videos.forEach(v => {
    const base = v.status === 'scheduled' ? (v.scheduledFor || v.postedAt || 0) : (v.postedAt || 0);
    const end  = base + cd;
    if (end > latest) latest = end;
  });
  return Math.max(latest, Date.now());
}

function _fmtRem(ms) {
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return h > 0 ? `${h}h ${m}min` : `${m}min`;
}

const _LOCALES = { de:'de-DE', en:'en-GB', id:'id-ID', it:'it-IT', es:'es-ES', tr:'tr-TR', ar:'ar-SA', zh:'zh-CN', ja:'ja-JP', pl:'pl-PL' };
function _fmtDate(ts) {
  const locale = _LOCALES[state.lang] || undefined;
  return new Date(ts).toLocaleString(locale, {
    weekday: 'short', day: '2-digit', month: '2-digit',
    hour: '2-digit', minute: '2-digit',
  });
}

// ── Main entry point ───────────────────────────────────

export function openPostModal() {
  const cu = state.currentUser;
  if (!cu) return;
  const u     = state.db.members?.[cu] || {};
  const given = u.stats?.given || 0;
  if (given === 0) {
    toast(t('newMemberGate') || '🎯 Support 1 video first, then you can post your own.', 'info', 5000);
    return;
  }
  const queue = _myQueueVideos(cu);
  if (queue.length > 0) {
    _openQueueManager(cu, u, queue);
  } else {
    _openPostForm(cu, u, null);
  }
}

// ── Queue Manager Modal ────────────────────────────────

function _openQueueManager(cu, u, queue) {
  const now      = Date.now();
  const cd       = _cooldownMs(u);
  const reset    = getNextFridayWIB();
  const nextSlot = _nextSlot(cu, u);
  const canAdd   = nextSlot < reset;
  const isNow    = nextSlot <= now + 90000;

  const stats   = u.stats || {};
  const bal     = (stats.given || 0) - (stats.received || 0);
  const balWarn = bal <= BAL_LIMIT;

  const rows = queue.map(v => {
    const isOpen    = v.status === 'open';
    const activAt   = isOpen ? (v.postedAt || now) : (v.scheduledFor || now);
    const remaining = Math.max(0, activAt + cd - now);
    const vid       = v.id || v._key || '';
    const link      = (v.link || v.url || '');
    const shortLink = link.replace(/^https?:\/\/(www\.)?tiktok\.com\//i, '@').slice(0, 38);
    const cooldownStr = (t('queueCooldown') || '⏳ Cooldown: {t}').replace('{t}', _fmtRem(remaining));

    return `
    <div class="queue-row${isOpen ? ' queue-row--active' : ''}">
      <div class="queue-row__head">
        <span class="queue-row__status">${isOpen
          ? `<span class="queue-row__live">${t('queueLive') || '🟢 Live'}</span>`
          : `<span class="queue-row__sched">⏰ ${_fmtDate(v.scheduledFor || 0)}</span>`
        }</span>
        ${!isOpen && vid
          ? `<button class="btn btn--sm btn--ghost" data-action="queue:delete" data-vid="${vid}" style="padding:2px 8px;color:var(--accent-danger);font-size:12px">${t('queueDelBtn') || '🗑 Löschen'}</button>`
          : ''}
      </div>
      <div class="queue-row__link">${shortLink}</div>
      ${remaining > 0 ? `<div class="queue-row__timer">${cooldownStr}</div>` : ''}
    </div>`;
  });

  const resetStr  = (t('queueResetInfo') || '🔄 Reset: {d}').replace('{d}', _fmtDate(reset));
  const addBtnTxt = isNow
    ? (t('queuePostNow') || '▶ Jetzt neues Video posten')
    : (t('queueScheduleBtn') || '+ Vormerken · {d}').replace('{d}', _fmtDate(nextSlot));
  const balWarnHtml = (t('queueBalWarnText') || '⚠️ <strong>Guthaben: {n}</strong> — Gib Supports damit deine Videos live gehen!').replace('{n}', bal);

  openModal({
    id: 'queue-modal',
    title: (t('queueTitle') || '📹 Warteschlange ({n})').replace('{n}', queue.length),
    body: `
      ${balWarn ? `<div class="queue-bal-warn">${balWarnHtml}</div>` : ''}
      <div class="queue-list">${rows.join('')}</div>
      <div class="queue-reset-info">${resetStr}</div>
      ${canAdd
        ? `<button class="btn btn--primary btn--full" data-action="queue:add" style="margin-top:10px">${addBtnTxt}</button>`
        : `<div class="queue-full-msg">${t('queueFull') || '✅ Alle Slots bis zum Reset belegt'}</div>`
      }
    `,
  });
}

// ── Post Form ──────────────────────────────────────────

function _openPostForm(cu, u, slotTs) {
  const isQueue = slotTs !== null;
  const tot   = u.postsTotal || 0;
  const stats = u.stats || {};
  const bal   = (stats.given || 0) - (stats.received || 0);

  if (!isQueue && tot >= 2 && bal < 0) {
    const _todayKey = todayWIB().replace(/-/g, '_');
    const _givenToday = state.db.members?.[cu]?.todayGiven?.[_todayKey] || 0;
    if (_givenToday >= 20) {
      const _resetIn = fmtCountdown(getNextMidnightWIB());
      toastDeadlock(`🛡️ ${t('deadlockPostBlocked') || `Kurze Pause. Reset in ${_resetIn} — dann wieder 20 Supports möglich.`}`.replace('{reset}', _resetIn), 6000);
    } else {
      toastDeadlock(`⏳ ${t('balancePostBlocked') || `Balance: ${bal}. Noch ${Math.abs(bal)} Supports nötig.`}`.replace('{bal}', bal).replace('{need}', Math.abs(bal)), 5000);
    }
    return;
  }

  const minDt = new Date(Date.now() + 3600000).toISOString().slice(0, 16);
  const maxDt = new Date(getNextFridayWIB()).toISOString().slice(0, 16);

  openModal({
    id: 'post-modal',
    title: isQueue ? `⏰ ${(t('postSubmitQueue') || '✓ Vormerken').replace(/^✓\s*/, '')}` : `🎬 ${t('postBtn')}`,
    body: `
      <p style="color:var(--text-secondary);font-size:13px;margin-bottom:16px">
        ${isQueue
          ? (t('schedModalBody') || 'Video wird automatisch am {time} live gestellt.').replace('{time}', `<strong>${_fmtDate(slotTs)}</strong>`)
          : t('postModalSub')}
      </p>
      <div class="input-wrap">
        <input id="post-url-input" class="input input--lg" type="url"
          placeholder="https://www.tiktok.com/..." autocomplete="off">
      </div>
      <div id="post-url-error" style="color:var(--danger);font-size:12px;margin-top:6px;display:none"></div>
      ${!isQueue ? `
        <div class="post-schedule-row" style="margin-top:14px">
          <label class="post-schedule-row__label">
            <input type="checkbox" id="post-schedule-toggle"> ${t('postSchedLabel')}
          </label>
        </div>
        <div id="post-schedule-picker" style="display:none;margin-top:10px">
          <input type="datetime-local" id="post-schedule-dt" class="input"
            min="${minDt}" max="${maxDt}" style="width:100%">
          <div style="font-size:11px;color:var(--text-tertiary);margin-top:4px">${t('postSchedHint')}</div>
        </div>
      ` : `<input type="hidden" id="post-queue-slot" value="${slotTs}">`}
      <button class="btn btn--primary btn--full" data-action="post:submit" style="margin-top:16px">
        ${isQueue ? (t('postSubmitQueue') || '✓ Vormerken') : t('postSubmit')}
      </button>
    `,
  });

  setTimeout(() => {
    if (!isQueue) {
      const toggle = document.getElementById('post-schedule-toggle');
      const picker = document.getElementById('post-schedule-picker');
      toggle?.addEventListener('change', () => {
        picker.style.display = toggle.checked ? '' : 'none';
      });
    }
    document.getElementById('post-url-input')?.focus();
  }, 150);
}

// ── Queue: Add ─────────────────────────────────────────

on('queue:add', () => {
  const cu = state.currentUser;
  if (!cu) return;
  const u     = state.db.members?.[cu] || {};
  const slot  = _nextSlot(cu, u);
  const isNow = slot <= Date.now() + 90000;
  closeModal('queue-modal');
  setTimeout(() => _openPostForm(cu, u, isNow ? null : slot), 200);
});

// ── Queue: Delete ──────────────────────────────────────

on('queue:delete', (el) => {
  const vidId = el.dataset.vid;
  if (!vidId) return;
  writeDB(`videos/${vidId}`, null);
  if (state.db.videos?.[vidId]) delete state.db.videos[vidId];
  closeModal('queue-modal');
  toast(t('queueDeletedToast') || '🗑 Video aus Warteschlange entfernt', 'info', 2500);
  setTimeout(() => {
    const cu = state.currentUser;
    if (!cu) return;
    const u     = state.db.members?.[cu] || {};
    const queue = _myQueueVideos(cu);
    if (queue.length > 0) _openQueueManager(cu, u, queue);
  }, 350);
});

// ── Post: Submit ───────────────────────────────────────

on('post:submit', () => {
  const input = document.getElementById('post-url-input');
  const url   = (input?.value || '').trim();
  const err   = document.getElementById('post-url-error');

  if (!url || !url.includes('tiktok.com')) {
    if (err) { err.textContent = t('postErrLink'); err.style.display = ''; }
    return;
  }

  const cu = state.currentUser;
  if (!cu) return;

  const duplicate = Object.values(state.db.videos || {}).find(
    v => (v.link || v.url || '').trim() === url && v.status !== 'done' && v.status !== 'expired'
  );
  if (duplicate) {
    if (err) { err.textContent = t('postErrDup'); err.style.display = ''; }
    return;
  }

  const id  = `vid_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const u   = state.db.members?.[cu] || {};
  const now = Date.now();

  // Determine if this is a queue slot or manual schedule
  const queueSlotEl = document.getElementById('post-queue-slot');
  const schedToggle = document.getElementById('post-schedule-toggle');
  const schedDt     = document.getElementById('post-schedule-dt');

  let scheduledFor = null;
  if (queueSlotEl) {
    scheduledFor = parseInt(queueSlotEl.value, 10) || null;
  } else if (schedToggle?.checked && schedDt?.value) {
    scheduledFor = new Date(schedDt.value).getTime() || null;
  }

  const isScheduled = scheduledFor !== null && scheduledFor > now + 30000;

  const newVid = {
    id, link: url, owner: cu, ownerKey: cu,
    status: isScheduled ? 'scheduled' : 'open',
    round: 1,
    r1Supporters: [], r2Supporters: [],
    r1Need: R1_NEED,
    postedAt: now,
    ...(isScheduled ? { scheduledFor } : {}),
  };
  writeDB(`videos/${id}`, newVid);

  // Optimistic local update so myvideos list shows new video immediately
  if (!state.db.videos) state.db.videos = {};
  state.db.videos[id] = newVid;

  if (!isScheduled) writeDB(`members/${cu}/lastPost`, now);
  const newTotal = (u.postsTotal || 0) + 1;
  writeDB(`members/${cu}/postsTotal`, newTotal);
  if (state.db.members?.[cu]) state.db.members[cu].postsTotal = newTotal;

  closeModal('post-modal');
  if (isScheduled) {
    toast(`${t('postScheduledFor') || '📅 Geplant für'} ${_fmtDate(scheduledFor)} ⏰`, 'success', 4000);
    goScreen('myvideos');
  } else {
    toast(t('postPosted'), 'success');
    // Fire-and-forget: fetch thumbnail in background (non-blocking, via Vercel proxy)
    import('./thumbnails.js').then(m => m.fetchMissingThumbnail(id, url, null, 0));
    goScreen('myvideos');
  }
});

// ── Scheduled Video Activation ─────────────────────────

export function checkPendingOnBoot() {
  checkScheduledVideos();
}

export function checkScheduledVideos() {
  const cu  = state.currentUser;
  if (!cu) return;
  const now    = Date.now();
  const videos = state.db.videos || {};

  Object.entries(videos).forEach(([vidId, v]) => {
    if (v.status !== 'scheduled') return;
    if (!v.scheduledFor)          return;
    if (v.scheduledFor > now)     return;

    const owner      = v.ownerKey || v.owner;
    const ownerData  = state.db.members?.[owner] || {};
    const ownerStats = ownerData.stats || {};
    const bal        = (ownerStats.given || 0) - (ownerStats.received || 0);
    const total      = ownerData.postsTotal || 0;

    // Balance gate: auto-delete if owner is below limit (after 2+ videos)
    if (total >= 2 && bal <= BAL_LIMIT) {
      writeDB(`videos/${vidId}`, null);
      if (owner) addNotif(owner, '⚠️', '', '', { msgKey: 'queueBalanceDel' });
      if (owner === cu) toast(t('queueBalanceDel') || '⚠️ Video gelöscht — Guthaben zu niedrig!', 'warning', 5000);
      return;
    }

    writeDB(`videos/${vidId}/status`,  'open');
    writeDB(`videos/${vidId}/postedAt`, v.scheduledFor || now);
    if (owner) writeDB(`members/${owner}/lastPost`, now);

    // Update local state immediately so re-render reflects 'open' without
    // waiting for the RTDB listener echo (prevents double-activation on next tick)
    if (state.db.videos?.[vidId]) {
      state.db.videos[vidId].status   = 'open';
      state.db.videos[vidId].postedAt = v.scheduledFor || now;
    }

    if (owner) addNotif(owner, '📹', '', 'postConfirm', { msgKey: 'schedPosted' });
    if (owner === cu) toast(t('schedPosted') || '🎉 Dein geplantes Video ist jetzt live!', 'success', 4000);
  });

  // After processing activations, also expire stale pre-reset videos
  _checkWeeklyCleanup();
}

// Expire open/scheduled videos from before the last Friday reset
// that are also older than 24h (grace period so freshly posted videos
// still get some visibility even if the reset just happened).
function _checkWeeklyCleanup() {
  const now       = Date.now();
  const lastReset = getLastFridayWIB();
  const cutoff24h = now - 24 * 3600000;
  const videos    = state.db.videos || {};

  const BAL_LOCK = 3;

  Object.entries(videos).forEach(([vidId, v]) => {
    if (v.status !== 'open' && v.status !== 'scheduled') return;
    const postedAt = v.postedAt || 0;
    if (postedAt >= lastReset) return;   // current week — keep
    if (postedAt >= cutoff24h) return;   // <24h old — grace period
    writeDB(`videos/${vidId}/status`, 'expired');

    // Ticket 6: notify owner if video was expire-warned (balance gate will apply)
    if (v.warned24h) {
      const owner = v.ownerKey || v.owner;
      if (owner) {
        addNotif(owner, '⚠️', null, 'expireGate', { msgKey: 'sysExpireGateMsg', skipUnread: true });
      }
    }
  });
}
