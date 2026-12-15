/* ═══════════════════════════════════════════════════════
   NOVA Support Pool — Support Flow
   ═══════════════════════════════════════════════════════ */

import { state }   from '../state.js';
import { t }       from '../i18n.js?v=20261215g';
import { esc, openUrl, todayWIB, getNextMidnightWIB, fmtCountdown } from '../utils.js';
import { writeDB, getAuthUser } from '../firebase.js';
import { toast, toastSupport, toastDeadlock } from '../components/toast.js';
import { openModal, closeModal } from '../components/modal.js';
import { confetti } from '../components/confetti.js';
import { on }      from '../events.js';
import { checkAchievements } from './achievements.js';
import { TEMPLATES } from './adminTemplates.js';
import { addNotif } from './notifications.js';
import { fbDec } from '../utils.js';

function _getCommentPool(lang) {
  const custom   = state.db.settings?.tplLibrary || {};
  const defaults = TEMPLATES[lang] || TEMPLATES.de;
  return defaults.map((def, i) => custom[i] ?? def);
}

const _LOCALE_MAP = { de:'de-DE', en:'en-GB', id:'id-ID', it:'it-IT', es:'es-ES', tr:'tr-TR', ar:'ar-SA', zh:'zh-CN', ja:'ja-JP', pl:'pl-PL' };

function _fillPlaceholders(text, owner) {
  const cu     = state.currentUser || '';
  const u      = state.db.members?.[cu] || {};
  const member = u.name || fbDec(cu);
  const grpObj = Object.values(state.db.groups || {}).find(g => (g.members || []).includes(cu));
  const gruppe = grpObj ? grpObj.name : '';
  const locale = _LOCALE_MAP[state.lang] || 'de-DE';
  const now    = new Date();
  return text
    .replace(/\{member\}/g, member)
    .replace(/\{name\}/g,   owner)
    .replace(/\{gruppe\}/g, gruppe)
    .replace(/\{date\}/g,   now.toLocaleDateString(locale))
    .replace(/\{time\}/g,   now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }));
}

let _copied      = false;
let _videoOpened = false;
let _videoLink   = '';
let _currentVidId = '';

// ── Auto-resume: persist pending support across page discard ──
const _PENDING_KEY    = 'pendingSupportVideoId';
const _PENDING_TS     = 'pendingSupportTimestamp';
const _PENDING_MAX    = 30 * 60 * 1000; // 30 min
const _PENDING_COPIED = 'pendingSupportCopied';

function _savePending(vidId) {
  try {
    sessionStorage.setItem(_PENDING_KEY, vidId);
    sessionStorage.setItem(_PENDING_TS,  String(Date.now()));
  } catch {}
}

export function clearPendingSupport() {
  try {
    sessionStorage.removeItem(_PENDING_KEY);
    sessionStorage.removeItem(_PENDING_TS);
    sessionStorage.removeItem(_PENDING_COPIED);
  } catch {}
}

function _resumeIfPending() {
  try {
    const vidId  = sessionStorage.getItem(_PENDING_KEY);
    const ts     = parseInt(sessionStorage.getItem(_PENDING_TS) || '0', 10);
    const copied = sessionStorage.getItem(_PENDING_COPIED) === '1';
    if (!vidId || Date.now() - ts > _PENDING_MAX) { clearPendingSupport(); return; }
    if (copied) {
      // Delay 500ms so iOS return animation settles before toast/confetti appear
      clearPendingSupport();
      setTimeout(() => _doSupport(vidId), 500);
    } else {
      if (document.querySelector('[data-modal="support-modal"]')) return;
      handleSupportStep2(vidId);
    }
  } catch {}
}

let _resumeListenersAdded = false;
function _ensureResumeListeners() {
  if (_resumeListenersAdded) return;
  _resumeListenersAdded = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') _resumeIfPending();
  });
  window.addEventListener('focus', _resumeIfPending);
}

export function handleSupport(vidId) {
  if (!vidId) return;
  const v = _findVideo(vidId);
  if (!v) { toast('Video nicht gefunden', 'error'); return; }

  if (!_checkDailyLimit()) return;

  _copied       = false;
  _videoOpened  = false;
  _videoLink    = v.link || v.url || '';
  _currentVidId = vidId;

  const link     = v.link || v.url || '#';
  const lang     = state.lang;
  const pool     = _getCommentPool(lang);
  const ownerKey = v.ownerKey || v.owner || '';
  const owner    = fbDec(ownerKey || '?');
  const r1n      = v.r1Need || state.db.settings?.r1Need || 10;
  const r1       = (v.r1Supporters || []).length;
  const slotsLeft = r1n - r1;
  const urgent   = slotsLeft <= 3 && slotsLeft > 0;

  openModal({
    id:    'support-modal',
    title: '',
    body:  _buildModal(vidId, link, pool, owner, ownerKey, slotsLeft, urgent),
  });
}

// Called from vpm:support — TikTok is already opened by the preview modal CTA.
// Opens the support modal directly at Step 2 (skip Step 1).
export function handleSupportStep2(vidId) {
  if (!vidId) return;
  const v = _findVideo(vidId);
  if (!v) { toast('Video nicht gefunden', 'error'); return; }

  if (!_checkDailyLimit()) return;

  _copied       = false;
  _videoOpened  = true;
  _videoLink    = v.link || v.url || '';
  _currentVidId = vidId;

  _savePending(vidId);
  _ensureResumeListeners();

  const link     = v.link || v.url || '#';
  const lang     = state.lang;
  const pool     = _getCommentPool(lang);
  const ownerKey = v.ownerKey || v.owner || '';
  const owner    = fbDec(ownerKey || '?');
  const r1n      = v.r1Need || state.db.settings?.r1Need || 10;
  const r1       = (v.r1Supporters || []).length;
  const slotsLeft = r1n - r1;
  const urgent   = slotsLeft <= 3 && slotsLeft > 0;

  openModal({
    id:    'support-modal',
    title: '',
    body:  _buildModal(vidId, link, pool, owner, ownerKey, slotsLeft, urgent, 2),
  });
}

function _checkDailyLimit() {
  const cu = state.currentUser;
  if (!cu) return true;
  const u           = state.db.members?.[cu] || {};
  const stats       = u.stats || {};
  const bal         = (stats.given || 0) - (stats.received || 0);
  const todayKey    = todayWIB().replace(/-/g, '_');
  const givenToday  = u.todayGiven?.[todayKey] || 0;

  // Deadlock: negative balance + daily limit hit → block + countdown
  if (bal < 0 && givenToday >= 20) {
    const resetIn = fmtCountdown(getNextMidnightWIB());
    toastDeadlock(`🛡️ ${(t('deadlockSupportBlocked') || 'Kurze Pause. Reset in {reset}.').replace('{reset}', resetIn)}`, 5000);
    return false;
  }

  // Minus warning: approaching limit while in minus
  if (bal < 0 && givenToday >= 15 && givenToday < 20) {
    const left = 20 - givenToday;
    toastDeadlock(`⚠️ ${(t('minusLimitWarning') || 'Balance im Minus — noch {left} Supports heute möglich.').replace('{left}', left)}`, 3500);
    // Don't block — just warn and continue
  }

  if (givenToday >= 20) {
    const hasOpenVideo = Object.values(state.db.videos || {}).some(
      vid => (vid.ownerKey === cu || vid.owner === cu) && vid.status === 'open'
    );
    if (!hasOpenVideo) {
      toast(t('supportDailyLimit') || 'Max. 20 Supports heute — poste ein Video für mehr!', 'warning', 4000);
      return false;
    }
    if (givenToday >= 40) {
      toast(t('supportDailyMax') || 'Tageslimit: 40 Supports erreicht.', 'warning', 4000);
      return false;
    }
  }
  return true;
}

function _shuffle5(pool, owner) {
  const filled = pool.map(c => _fillPlaceholders(c, owner));
  for (let i = filled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [filled[i], filled[j]] = [filled[j], filled[i]];
  }
  return filled.slice(0, Math.min(5, filled.length));
}

function _renderCommentCards(comments) {
  return comments.map((text, i) => `
    <button class="sf-comment-card" data-action="support:select-comment" data-idx="${i}" data-comment="${esc(text)}">
      ${esc(text)}
    </button>`).join('');
}

function _buildModal(vidId, link, pool, owner, ownerKey, slotsLeft, urgent, startStep = 1) {
  const step1Active = startStep === 1 ? ' sf-step--active' : ' sf-step--done';
  const step2Active = startStep === 2 ? ' sf-step--active' : '';
  const teamLabel = (() => {
    if (Object.keys(state.db.groups || {}).length <= 1) return '';
    const grp = Object.values(state.db.groups || {}).find(g => (g.members || []).includes(ownerKey));
    return grp ? ` <span style="font-size:11px;opacity:.7">· ${esc(grp.name)}</span>` : '';
  })();
  const shuffled = _shuffle5(pool, owner);
  return `
    <div class="sf-modal" id="sf-modal">
      <div class="sf-header">
        <div class="sf-header__owner">@${esc(owner)}${teamLabel}</div>
        ${urgent ? `<span class="sf-urgent-badge">⚡ ${slotsLeft} Slot${slotsLeft === 1 ? '' : 's'}!</span>` : ''}
      </div>

      <div class="sf-steps">
        <div class="sf-step${step1Active}" id="sf-s1">
          <div class="sf-step__dot">1</div>
          <div class="sf-step__label">${t('sfStep1')}</div>
        </div>
        <div class="sf-steps__line"></div>
        <div class="sf-step${step2Active}" id="sf-s2">
          <div class="sf-step__dot">2</div>
          <div class="sf-step__label">${t('sfStep2')}</div>
        </div>
      </div>

      <!-- Step 1: Open video -->
      <div class="sf-body${startStep !== 1 ? ' hidden' : ''}" id="sf-body-1">
        <p class="sf-inst">${t('sfInst1')}</p>
        <a class="btn btn--primary btn--full sf-open-btn"
           href="${esc(link)}" target="_blank" rel="noopener"
           data-action="support:video-opened" data-vid="${esc(vidId)}">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
          ${t('sfOpenBtn')}
        </a>
      </div>

      <!-- Step 2: Comment selection with shuffle + textarea -->
      <div class="sf-body${startStep !== 2 ? ' hidden' : ''}" id="sf-body-2">
        <div class="sf-p2-top">
          <button class="sf-skip-btn" data-action="support:skip-comment">
            ✅ ${t('sfSkipComment') || 'Ohne Kommentar'}
          </button>
          <button class="sf-shuffle-btn" data-action="support:shuffle" title="Neue Kommentare">🔀</button>
        </div>
        <div class="sf-comments" id="sf-comments-list">
          ${_renderCommentCards(shuffled)}
        </div>
        <div class="sf-textarea-wrap hidden" id="sf-textarea-wrap">
          <textarea class="sf-textarea" id="sf-textarea" rows="3" spellcheck="false"></textarea>
          <p class="sf-antispam-hint">✏️ ${t('sfEditHint') || 'Passe den Text leicht an — Spam-Schutz auf TikTok.'}</p>
          <button class="sf-copy-open-btn" data-action="support:copy-textarea">
            📋 ${t('sfCopyOpenBtn') || 'Kopieren & TikTok öffnen'}
          </button>
        </div>
        <div class="sf-copy-hint hidden" id="sf-copy-hint">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
          ${t('sfCopyHint')}
        </div>
      </div>
    </div>
  `;
}

// Skip comment: register support immediately
export function skipComment() {
  _doSupport(_currentVidId);
}

// Select a comment card → show in editable textarea
export function selectComment(comment) {
  if (!comment) return;
  // Deactivate all cards, activate tapped one
  document.querySelectorAll('.sf-comment-card').forEach(c => {
    c.classList.toggle('sf-comment-card--active', c.dataset.comment === comment);
  });
  const wrap = document.getElementById('sf-textarea-wrap');
  const ta   = document.getElementById('sf-textarea');
  if (wrap) wrap.classList.remove('hidden');
  if (ta) {
    ta.value = comment;
    ta.focus();
    // Scroll textarea into view above the keyboard on iOS
    setTimeout(() => wrap?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 300);
  }
}

// Shuffle: pick 5 new random comments
export function shuffleComments() {
  const list = document.getElementById('sf-comments-list');
  if (!list) return;
  const v = _findVideo(_currentVidId);
  if (!v) return;
  const owner = v.owner || v.ownerKey || '';
  const pool  = _getCommentPool(state.lang);
  list.innerHTML = _renderCommentCards(_shuffle5(pool, owner));
  // Reset textarea
  const wrap = document.getElementById('sf-textarea-wrap');
  const ta   = document.getElementById('sf-textarea');
  if (wrap) wrap.classList.add('hidden');
  if (ta)   ta.value = '';
}

// Copy textarea content + open TikTok
export function copyTextarea() {
  const ta = document.getElementById('sf-textarea');
  const comment = ta ? ta.value.trim() : '';
  if (!comment) return;
  copyComment(comment);
}

// Copy comment: copy + re-open TikTok + register support immediately
export function copyComment(comment) {
  if (!comment) return;

  const _afterCopy = () => {
    _copied = true;
    _savePending(_currentVidId);   // ensure vidId+ts saved (normal flow skips this)
    _ensureResumeListeners();      // ensure visibilitychange listener is registered
    try { sessionStorage.setItem(_PENDING_COPIED, '1'); } catch {}
    if (_videoLink && _videoLink !== '#') openUrl(_videoLink);
    const hint = document.getElementById('sf-copy-hint');
    if (hint) hint.classList.remove('hidden');
    // Support is registered on return via _resumeIfPending → _doSupport
  };

  navigator.clipboard?.writeText(comment)
    .then(_afterCopy)
    .catch(() => {
      toast('📋 ' + comment, 'info', 8000);
      _afterCopy();
    });
}

// Core support logic — called by skipComment and copyComment
function _doSupport(vidId) {
  if (!vidId) return;
  const cu = state.currentUser;
  if (!cu) return;

  const v = _findVideo(vidId);
  if (!v) return;

  const rnd    = v.round || 1;
  const field  = rnd === 1 ? 'r1Supporters' : 'r2Supporters';
  const cuLow  = cu.toLowerCase();
  const supporters = (rnd === 1 ? v.r1Supporters : v.r2Supporters) || [];

  if (supporters.map(k => k.toLowerCase()).includes(cuLow)) {
    toast(t('sfAlready'), 'warning');
    closeModal('support-modal');
    return;
  }

  const newSups = [...supporters, cu];
  const dbVidId = _findVideoId(vidId);
  const r1n     = v.r1Need || state.db.settings?.r1Need || 10;

  if (!getAuthUser()) {
    toast('⚠️ Kein Auth-Token — Support wird lokal gespeichert, aber nicht in Firebase', 'warning', 6000);
  }

  const r2n = v.r2Need || 10;

  writeDB(`videos/${dbVidId}/${field}`, newSups);
  if (rnd === 1 && newSups.length >= r1n) {
    writeDB(`videos/${dbVidId}/round`, 2);
  }
  if (rnd === 2 && newSups.length >= r2n) {
    writeDB(`videos/${dbVidId}/status`, 'done');
  }

  if (state.db.videos?.[dbVidId]) {
    state.db.videos[dbVidId][field] = newSups;
    if (rnd === 1 && newSups.length >= r1n) state.db.videos[dbVidId].round = 2;
    if (rnd === 2 && newSups.length >= r2n) state.db.videos[dbVidId].status = 'done';
  }

  const u = state.db.members?.[cu] || {};
  const stats = u.stats || {};
  const newGiven = (stats.given || 0) + 1;
  writeDB(`members/${cu}/stats/given`, newGiven);
  writeDB(`members/${cu}/weeklyGiven`,  (u.weeklyGiven || 0) + 1);

  const today  = todayWIB();
  const days   = [...new Set([...(u.supportDays || []), today])];
  writeDB(`members/${cu}/supportDays`, days);

  const todayKey      = today.replace(/-/g, '_');
  const newTodayGiven = (u.todayGiven?.[todayKey] || 0) + 1;
  writeDB(`members/${cu}/todayGiven/${todayKey}`, newTodayGiven);

  const currentStreak = (() => {
    let n = 0;
    let cur = new Date(Date.now() + 7 * 3600000);
    while (days.includes(cur.toISOString().slice(0, 10))) {
      n++;
      cur = new Date(+cur - 86400000);
    }
    return n;
  })();
  const newRecord = Math.max(currentStreak, u.streakRecord || 0);
  if (newRecord > (u.streakRecord || 0)) {
    writeDB(`members/${cu}/streakRecord`, newRecord);
  }

  if (state.db.members?.[cu]) {
    if (!state.db.members[cu].stats) state.db.members[cu].stats = {};
    state.db.members[cu].stats.given        = newGiven;
    state.db.members[cu].weeklyGiven        = (u.weeklyGiven || 0) + 1;
    state.db.members[cu].supportDays        = days;
    if (!state.db.members[cu].todayGiven) state.db.members[cu].todayGiven = {};
    state.db.members[cu].todayGiven[todayKey] = newTodayGiven;
    if (newRecord > (u.streakRecord || 0)) state.db.members[cu].streakRecord = newRecord;
  }

  let owner = v.ownerKey || v.owner || '';
  if (owner && !state.db.members?.[owner]) {
    const match = Object.keys(state.db.members || {}).find(k => k.toLowerCase() === owner.toLowerCase());
    if (match) owner = match;
  }
  if (owner && owner !== cu) {
    const ownerData  = state.db.members?.[owner] || {};
    const ownerStats = ownerData.stats || {};
    writeDB(`members/${owner}/stats/received`, (ownerStats.received || 0) + 1);
    const senderName = state.db.members?.[cu]?.name || fbDec(cu);
    addNotif(owner, '💬', '', 'support', {
      from: cu, msgKey: 'supportMsg', params: { from: senderName },
    });
    // Ticket 10: FCM push to video owner
    import('./fcm.js').then(({ sendPush, pushTitleSupportRcvd }) => {
      sendPush(owner, { title: pushTitleSupportRcvd(owner, senderName), tag: 'support-rcvd' });
    });
  }

  // Ticket 2+3: support activity + milestone in pool chat
  import('./systemMessages.js?v=20261219').then(m => {
    m.postSupportActivity(cu, owner);
    m.postMilestoneActivity(owner, newSups.length);
  });

  clearPendingSupport();
  closeModal('support-modal');
  confetti();
  toastSupport(t('sfSuccess'));
  import('../router.js').then(m => m.renderActive());
  setTimeout(() => checkAchievements(cu), 600);
}

on('support:video-opened', () => {
  _videoOpened = true;
  _setStep(1, 2);
  const s2 = document.getElementById('sf-s2');
  if (s2) s2.classList.add('sf-step--active');
  const s1 = document.getElementById('sf-s1');
  if (s1) { s1.classList.remove('sf-step--active'); s1.classList.add('sf-step--done'); }
  return false; // let <a href> navigate natively → opens TikTok on iOS Safari
});

on('support:back', () => {
  _setStep(2, 1);
  const s1 = document.getElementById('sf-s1');
  if (s1) { s1.classList.remove('sf-step--done'); s1.classList.add('sf-step--active'); }
  const s2 = document.getElementById('sf-s2');
  if (s2) s2.classList.remove('sf-step--active');
});

// ── Helpers ────────────────────────────────────────────────
function _setStep(from, to) {
  const body = (n) => document.getElementById(`sf-body-${n}`);
  if (body(from)) body(from).classList.add('hidden');
  if (body(to))   body(to).classList.remove('hidden');
}

function _findVideo(vidId) {
  return Object.values(state.db.videos || {}).find(v =>
    v.id === vidId || v.link === vidId || v.url === vidId
  );
}

function _findVideoId(vidId) {
  const entry = Object.entries(state.db.videos || {}).find(([, v]) =>
    v.id === vidId || v.link === vidId || v.url === vidId
  );
  return entry ? entry[0] : vidId;
}
