/* ═══════════════════════════════════════════════════════
   NOVA Support Pool — Profile / Ich Screen  (Part E)
   ═══════════════════════════════════════════════════════ */

import { state }      from '../state.js';
import { t }          from '../i18n.js?v=20261227a';
import { esc, avatarGradient, avatarHtml, getNextFridayWIB, todayWIB, getNextMidnightWIB, fmtCountdown, fbDec, compressImage } from '../utils.js';
import { on }         from '../events.js';
import { progressRing, streakFlames } from '../components/progress.js';
import { renderAchievements, ACHIEVEMENTS, novaLegendInfo } from '../features/achievements.js';
import { isVerified, VERIFIED_BADGE } from '../features/verification.js';
import { writeDB, writeDBDirect, promoteToTeamAdmin } from '../firebase.js';
import { toast }      from '../components/toast.js';

function _genInviteCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 8; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

// ── Team Trust-Level ──────────────────────────────────────
// 0 = banned/ghost, 1 = new/inactive, 2 = active, 3 = verified team_admin
function _trustLevel(member) {
  if (!member) return 0;
  if (member.ghost || member.status === 'banned' || member.status === 'kicked') return 0;
  const given    = member.stats?.given || 0;
  const daysInPool = member.joined_at
    ? Math.floor((Date.now() - member.joined_at) / 86400000)
    : 999; // no joined_at → assume established member
  if (member.role === 'team_admin') return 3;
  if (given >= 10 && daysInPool >= 7) return 2;
  return 1;
}

function _teamRateLimit(handle) {
  const myTeams = Object.values(state.db.teams || {}).filter(t => t.admin_uid === handle);
  if (myTeams.length >= 3) return { ok: false, reason: 'max3' };
  const lastCreated = myTeams.reduce((m, t) => Math.max(m, t.created_at || 0), 0);
  if (lastCreated && Date.now() - lastCreated < 7 * 86400000) return { ok: false, reason: 'rateLimit' };
  return { ok: true };
}

function _isValidTeamName(name) {
  if (!name || name.length < 2 || name.length > 50) return false;
  if (/[<>{}\\|;=@#$%^*\[\]]/.test(name)) return false;
  const existing = Object.values(state.db.teams || {}).map(t => (t.name || '').toLowerCase().trim());
  if (existing.includes(name.toLowerCase().trim())) return false;
  return true;
}

function _ranks() {
  return [
    { min: 0,   max: 4,   label: t('rankLabel0'), icon: '🌱', color: '#94a3b8' },
    { min: 5,   max: 19,  label: t('rankLabel1'), icon: '⚡', color: '#22d3ee' },
    { min: 20,  max: 49,  label: t('rankLabel2'), icon: '🔥', color: '#7c3aed' },
    { min: 50,  max: 99,  label: t('rankLabel3'), icon: '🏆', color: '#f59e0b' },
    { min: 100, max: Infinity, label: t('rankLabel4'), icon: '👑', color: '#f43f5e' },
  ];
}

function rankFor(u, ranks) {
  const given = u.stats?.given || 0;
  return ranks.find(r => given >= r.min && given <= r.max) || ranks[0];
}

export function render() {
  const el = document.getElementById('screen-profile');
  if (!el) return;

  const cu = state.currentUser;
  if (!cu || !state.db.members?.[cu]) return;

  const u        = state.db.members[cu];
  const stats    = u.stats || {};
  const given    = stats.given    || 0;
  const received = stats.received || 0;
  const bal      = given - received;
  const _todayKey    = todayWIB().replace(/-/g, '_');
  const givenToday   = u.todayGiven?.[_todayKey] || 0;
  const isDeadlock   = bal < 0 && givenToday >= 20;
  const _resetTarget = getNextMidnightWIB();
  const ranks    = _ranks();
  const rank     = rankFor(u, ranks);
  const _joinTs  = u.joinedAt || u.joined || 0;
  // Calendar-day count starting at 1 on join day
  const _jdP = _joinTs ? new Date(_joinTs) : null;
  if (_jdP) _jdP.setHours(0,0,0,0);
  const _tdP = new Date(); _tdP.setHours(0,0,0,0);
  const daysIn = _jdP ? Math.max(1, Math.floor((_tdP - _jdP) / 86400000) + 1) : 0;
  const _localeMap = { de:'de-DE', en:'en-US', id:'id-ID', it:'it-IT', es:'es-ES', tr:'tr-TR', ar:'ar-SA', zh:'zh-CN', ja:'ja-JP', pl:'pl-PL' };
  const _joinDateStr = _joinTs ? new Date(_joinTs).toLocaleDateString(_localeMap[state.lang] || undefined, { day:'numeric', month:'short', year:'numeric' }) : '';
  const initial   = (cu || '?').slice(0, 2).toUpperCase();
  const gradient  = avatarGradient(cu);
  const avatarSrc = u.avatar || null;
  const streak   = _currentStreak(u);
  const nextRank = ranks[ranks.indexOf(rank) + 1] || null;
  const toNext   = nextRank ? nextRank.min - given : 0;

  // Weekly leaderboard position
  const _lbEntries = Object.entries(state.db.members || {})
    .filter(([, m]) => !m.ghost && ((m.weeklyGiven || 0) > 0 || (m.stats?.given || 0) > 0))
    .sort(([, a], [, b]) => {
      const w = (b.weeklyGiven || 0) - (a.weeklyGiven || 0);
      return w !== 0 ? w : (b.stats?.given || 0) - (a.stats?.given || 0);
    });
  const lbRank    = _lbEntries.findIndex(([k]) => k === cu) + 1;
  const lbTotal   = _lbEntries.length;
  // 5-row window centered on the current user (2 above, self, 2 below)
  const lbStart   = Math.max(0, Math.min(lbRank - 3, lbTotal - 5));
  const lbWindow  = _lbEntries.slice(lbStart, lbStart + 5);
  // Real video count as fallback (handles reset/new accounts where postsTotal = 0)
  const _realVids  = Object.values(state.db.videos || {}).filter(v =>
    (v.ownerKey || v.owner || '').toLowerCase() === cu.toLowerCase()
  ).length;
  const postsTotal = Math.max(u.postsTotal || 0, _realVids);

  el.innerHTML = `
    <div class="profile-page">

      <!-- ── Hero ── -->
      <div class="profile-hero" style="--rank-color:${rank.color}">
        <div class="profile-hero__bg" aria-hidden="true"></div>
        <div class="profile-avatar-wrap profile-avatar-wrap--edit" data-rank="${ranks.indexOf(rank)}" data-action="profile:avatar:pick" title="${t('editPhoto') || 'Foto ändern'}">
          <div class="profile-rank-ring" aria-hidden="true"></div>
          <div class="profile-avatar" style="background:${avatarSrc ? 'transparent' : gradient}">
            ${avatarSrc ? `<img src="${avatarSrc}" alt="${initial}" class="profile-avatar__img">` : initial}
          </div>
          <div class="profile-rank-badge" title="${rank.label}">${rank.icon}</div>
          <div class="profile-avatar-cam" aria-label="${t('editPhoto') || 'Foto ändern'}">📷</div>
          ${avatarSrc ? `<button class="profile-avatar-del" data-action="profile:avatar:delete" aria-label="${t('avatarDelete') || 'Foto entfernen'}" title="${t('avatarDelete') || 'Foto entfernen'}">✕</button>` : ''}
        </div>
        <div class="profile-name">${esc(u.name || fbDec(cu))}${isVerified(u) ? '<span class="verified-badge verified-badge--lg" title="Verifiziert" aria-label="Verifiziert"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#3b82f6"/><polyline points="7 12 10.5 15.5 17 9" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg></span>' : ''}</div>
        <div class="profile-handle">@${esc(fbDec(cu))}</div>
        ${_joinDateStr ? `<div class="profile-join-date">🗓 ${t('profJoinedOn') || 'Dabei seit'} ${_joinDateStr}</div>` : ''}
        <div class="profile-rank-label" style="color:${rank.color}">${rank.icon} ${rank.label}</div>
        <div class="profile-weekly-chip" id="profile-weekly-chip">${_weeklyChipText()}</div>
      </div>

      <!-- ── Stats ── -->
      <div class="profile-stats-grid">
        <div class="profile-stat-card">
          ${progressRing(given, Math.max(given, nextRank?.min || given, 10), { label: t('pGiven'), size: 72, color: rank.color })}
        </div>
        <div class="profile-stat-card">
          ${progressRing(received, Math.max(received, given, 10), { label: t('pRecv'), size: 72, color: 'var(--accent-secondary, #7c3aed)' })}
        </div>
        <div class="profile-stat-card">
          <div class="profile-stat-card__val">${postsTotal}</div>
          <div class="profile-stat-card__label">${t('pVids')}</div>
        </div>
        <div class="profile-stat-card">
          <div class="profile-stat-card__val">${daysIn}</div>
          <div class="profile-stat-card__label">${t('streakDays')}</div>
        </div>
      </div>

      <!-- ── Balance Band ── -->
      <div class="profile-section">
        <div class="profile-balance-row">
          <span class="profile-balance-row__label">${t('balance')}</span>
          <span class="profile-balance-row__val ${bal > 0 ? 'pos' : bal < 0 ? 'neg' : ''}">${bal > 0 ? '+' : ''}${bal}</span>
        </div>
      </div>

      <!-- ── Deadlock Banner ── -->
      ${isDeadlock ? `
      <div class="deadlock-card" id="deadlock-card">
        <div class="deadlock-card__icon">🛡️</div>
        <div class="deadlock-card__title">${t('deadlockTitle') || 'System-Schutz aktiv'}</div>
        <div class="deadlock-card__body">${(t('deadlockBody') || 'Dein Guthaben ist im Minus ({bal}). Da du dein Tageslimit von 20 Supports erreicht hast, pausiert das System deine Aktionen.').replace('{bal}', bal)}</div>
        <div class="deadlock-card__countdown-wrap">
          <div class="deadlock-card__countdown" id="deadlock-countdown">${fmtCountdown(_resetTarget)}</div>
          <div class="deadlock-card__countdown-label">${t('deadlockResetLabel') || 'bis zum Reset'}</div>
          <div class="deadlock-card__progress-bar">
            <div class="deadlock-card__progress-fill" id="deadlock-progress"></div>
          </div>
        </div>
        <div class="deadlock-card__cta">${t('deadlockCTA') || 'Sobald der Timer abläuft, kannst du wieder 20 Supports geben, um dein Minus abzubauen. 💪'}</div>
      </div>` : ''}
      <!-- ── Minus Warning (not yet deadlock) ── -->
      ${!isDeadlock && bal < 0 ? `
      <div class="balance-quest-card">
        <div class="balance-quest-card__top">
          <span class="balance-quest-card__icon">🎯</span>
          <div class="balance-quest-card__texts">
            <div class="balance-quest-card__title">${t('minusQuestTitle') || 'Guthaben aufbauen'}</div>
            <div class="balance-quest-card__sub">${(t('minusWarningBanner') || 'Gib heute noch {left} Supports · Konto: {bal}').replace('{bal}', `<strong>${bal}</strong>`).replace('{left}', `<strong>${20 - givenToday}</strong>`)}</div>
          </div>
        </div>
        <div class="balance-quest-card__progress-bar">
          <div class="balance-quest-card__progress-fill" style="width:${Math.min(100, (givenToday / 20) * 100)}%"></div>
        </div>
        <div class="balance-quest-card__footer">
          <span>${givenToday} / 20 Supports</span>
          <span>⏱ <strong>${fmtCountdown(_resetTarget)}</strong></span>
        </div>
      </div>` : ''}

      <!-- ── Streak ── -->
      <div class="profile-section">
        <div class="profile-section__head">
          <span class="profile-section__title">${t('actStreak')}</span>
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
            ${streak > 0 ? `<span class="streak-badge">${t('streakDayBadge').replace('{n}', streak)}</span>` : ''}
            ${(u.streakRecord || 0) > 0 ? `<span class="streak-record-badge">${(t('streakRecord') || '🏅 Rekord: {n} Tage').replace('{n}', u.streakRecord)}</span>` : ''}
          </div>
        </div>
        ${streakFlames(u.supportDays || u.activeDays || [])}
      </div>

      <!-- ── Leaderboard Position ── -->
      ${lbRank > 0 ? `
      <div class="profile-section">
        <div class="profile-section__head">
          <span class="profile-section__title">🏆 ${t('lbTitle') || 'Top-Supporter der Woche'}</span>
          <span class="profile-section__sub">#${lbRank} / ${lbTotal}</span>
        </div>
        <div class="profile-lb-list">
          ${lbWindow.map(([key, m], i) => {
            const pos    = lbStart + i + 1;
            const isMe   = key === cu;
            const medals = { 1:'🥇', 2:'🥈', 3:'🥉' };
            const posLabel = medals[pos] || `#${pos}`;
            const mbr    = state.db.members?.[key];
            const vBadge = mbr && isVerified(mbr) ? VERIFIED_BADGE : '';
            return `<div class="profile-lb-row${isMe ? ' profile-lb-row--me' : ''}">
              <div class="profile-lb-row__pos">${posLabel}</div>
              ${avatarHtml(key, mbr, { size: 32 })}
              <div class="profile-lb-row__name">${esc(m.name || fbDec(key) || key)}${vBadge}${isMe ? ` <span class="lb-row__you">${t('lbYou')}</span>` : ''}</div>
              <div class="profile-lb-row__score">${m.weeklyGiven || 0}<span class="lb-score__sep">/</span><span class="lb-score__total">${m.stats?.given || 0}</span></div>
            </div>`;
          }).join('')}
        </div>
      </div>` : ''}

      <!-- ── Rang Fortschritt ── -->
      ${nextRank ? `
      <div class="profile-section">
        <div class="profile-section__head">
          <span class="profile-section__title">${t('rankProgress')}</span>
          <span class="profile-section__sub">${toNext} → ${nextRank.icon} ${nextRank.label}</span>
        </div>
        <div class="profile-rank-progress-row">
          ${progressRing(given - rank.min, nextRank.min - rank.min, {
            label: 'XP',
            size: 56,
            stroke: 5,
            color: nextRank.color,
          })}
          <div class="rank-progress-bar" style="flex:1">
            <div class="rank-progress-bar__fill" style="width:${Math.round(((given - rank.min) / (nextRank.min - rank.min)) * 100)}%"></div>
          </div>
          <div class="profile-rank-next">${nextRank.icon}</div>
        </div>
      </div>` : `
      <div class="profile-section">
        <div class="profile-section__head">
          <span class="profile-section__title">${t('rankEliteReached')}</span>
        </div>
      </div>`}

      <!-- ── Achievements ── -->
      <div class="profile-section">
        <div class="profile-section__head">
          <span class="profile-section__title">${t('achievTitle')}</span>
          <span class="profile-section__sub">${t('achievUnlocked').replace('{n}', (u.achievements || []).length).replace('{total}', ACHIEVEMENTS.length)}</span>
        </div>
        ${renderAchievements(cu)}
      </div>

      <!-- ── Actions ── -->
      <div class="profile-section profile-actions">
        <button class="btn btn--gold btn--full" data-action="profile:check">
          ✨ ${t('profCheckBtn') || 'Profil-Check'}
        </button>
        ${u.role === 'team-admin' ? `
        <button class="btn btn--primary btn--full" data-action="profile:my-team">
          👥 ${t('profileMyTeam') || 'Mein Team'}
        </button>` : ''}
        ${(u.role === 'team_admin' || u.team_id || Object.values(state.db.teams || {}).some(tm => tm.admin_uid === cu)) ? `
        <button class="btn btn--primary btn--full" data-action="profile:my-team-new">
          ${t('teamManageBtn') || '🏢 Mein Team'}
        </button>` : ''}
        ${!u.role || (u.role !== 'admin' && u.role !== 'team_admin' && u.role !== 'team-admin' && !u.team_id && !Object.values(state.db.teams || {}).some(tm => tm.admin_uid === cu)) ? (() => {
          const myApp   = (state.db.teamApplications || {})[cu];
          const tLevel  = _trustLevel(u);
          const rateLim = _teamRateLimit(cu);

          if (myApp?.status === 'pending')
            return `<div class="profile-team-hint">${t('teamPendingHint') || '⏳ Dein Team-Antrag wird geprüft…'}</div>`;
          if (myApp?.status === 'approved')
            return '';

          const joinRow = `
            <div class="profile-team-join-row">
              <input class="ta-form__input profile-team-join-input" id="profile-join-code" type="text"
                placeholder="${t('teamJoinCodePh') || 'Einladungscode eingeben'}"
                maxlength="8" autocomplete="off" autocapitalize="characters" style="flex:1;min-width:0;text-transform:uppercase">
              <button class="btn btn--primary btn--sm" data-action="profile:team:join-code">${t('teamJoinCodeBtn') || 'Beitreten'}</button>
            </div>`;

          if (tLevel <= 1) {
            const given = u.stats?.given || 0;
            const daysInPool = u.joined_at ? Math.floor((Date.now() - u.joined_at) / 86400000) : 0;
            const needG = Math.max(0, 10 - given);
            const needD = Math.max(0, 7 - daysInPool);
            const hint  = needD > 0
              ? (t('teamTrustHintDays') || `Noch ${needD} Tag(e) aktiv sein, um ein Team zu gründen.`).replace('{n}', needD)
              : (t('teamTrustHintGiven') || `Noch ${needG} Support(s) geben, um ein Team zu gründen.`).replace('{n}', needG);
            return `
              <div class="profile-team-hint" style="opacity:.7;font-size:12px;text-align:center;padding:8px;border:1px dashed var(--fg-4);border-radius:8px">
                🔒 ${hint}
              </div>
              ${joinRow}`;
          }

          if (!rateLim.ok) {
            const hint = rateLim.reason === 'max3'
              ? (t('teamRateLimitMax') || 'Maximale Anzahl Teams (3) erreicht.')
              : (t('teamRateLimitWait') || 'Du kannst erst in 7 Tagen ein weiteres Team gründen.');
            return `
              <div class="profile-team-hint" style="opacity:.7;font-size:12px;text-align:center;padding:8px">⏳ ${hint}</div>
              ${joinRow}`;
          }

          return `
            <button class="btn btn--ghost btn--full" data-action="profile:team-apply">
              ${t('teamApplyBtn') || '🏢 Eigenes Team gründen'}
            </button>
            ${joinRow}`;
        })() : ''}
        <div class="profile-actions-row">
          <button class="btn btn--ghost btn--full" data-action="nav:goto" data-screen="settings" style="flex:1">
            ⚙️ ${t('settings') || 'Einstellungen'}
          </button>
          <button class="btn btn--danger" data-action="settings:logout" style="flex:1">
            ${t('logout') || 'Abmelden'}
          </button>
        </div>
      </div>

    </div>
  `;

  _registerHandlers();
  _startWeeklyChipTimer();
  if (isDeadlock) _startDeadlockTimer(_resetTarget);
}

let _weeklyTimer = null;
function _startWeeklyChipTimer() {
  clearInterval(_weeklyTimer);
  _weeklyTimer = setInterval(() => {
    const chip = document.getElementById('profile-weekly-chip');
    if (!chip) { clearInterval(_weeklyTimer); return; }
    chip.textContent = _weeklyChipText();
  }, 60000);
}

let _deadlockTimer = null;
function _startDeadlockTimer(resetTarget) {
  clearInterval(_deadlockTimer);
  const _tick = () => {
    const cd = document.getElementById('deadlock-countdown');
    const pf = document.getElementById('deadlock-progress');
    if (!cd) { clearInterval(_deadlockTimer); return; }
    cd.textContent = fmtCountdown(resetTarget);
    if (pf) {
      const totalMs = 86400000;
      const leftMs  = Math.max(0, resetTarget - Date.now());
      pf.style.width = `${Math.round((1 - leftMs / totalMs) * 100)}%`;
    }
  };
  _tick();
  _deadlockTimer = setInterval(_tick, 10000); // update every 10s
}

function _currentStreak(u) {
  const days = u.supportDays || u.activeDays || [];
  let streak = 0;
  let cur = new Date(Date.now() + 7 * 3600000); // WIB (UTC+7)
  while (days.includes(cur.toISOString().slice(0, 10))) {
    streak++;
    cur = new Date(+cur - 86400000);
  }
  return streak;
}

function _registerHandlers() {
  on('settings:logout', () => {
    if (window._nova?.logout) window._nova.logout();
    else import('../main.js').then(m => m.logout());
  });

  on('profile:nova-legend:detail', (el) => {
    const existing = document.getElementById('nova-legend-popup');
    if (existing) { existing.remove(); return; }
    const cu   = state.currentUser;
    const u    = state.db.members?.[cu] || {};
    const info = novaLegendInfo(u);
    const tier = info.tier;
    const color = tier?.color || '#888';
    const icon  = info.level >= 13 ? '💎' : info.level >= 11 ? '🔮' : info.level >= 9 ? '💠' : info.level >= 7 ? '🏅' : info.level >= 5 ? '✨' : info.level >= 3 ? '⭐' : info.level >= 1 ? '🥉' : '⬡';
    const tierName = tier ? t(tier.nameKey) : '';
    const nextLabel = tier ? (t('achNovaLegNext') || '').replace('{n}', info.daysToNext).replace('{next}', info.level + 1)
                           : (t('achNovaLegStart') || '').replace('{n}', info.daysToNext);
    const daysLabel = (t('achNovaLegDays') || '{n} aktive Tage').replace('{n}', info.days);
    const popup = document.createElement('div');
    popup.id = 'nova-legend-popup';
    popup.className = 'nova-legend-popup';
    popup.style.setProperty('--nlc-pop', color);
    popup.innerHTML = `
      <div class="nova-legend-popup__icon">${icon}</div>
      <div class="nova-legend-popup__title" style="color:${color}">${t('achNovaLeg') || 'NOVA LEGENDE'}</div>
      ${tier ? `<div class="nova-legend-popup__tier" style="color:${color}">Lv. ${info.level} · ${tierName}</div>` : ''}
      <div class="nova-legend-popup__row">📅 ${daysLabel}</div>
      <div class="nova-legend-popup__next">⏳ ${nextLabel}</div>`;
    document.body.appendChild(popup);
    setTimeout(() => {
      const dismiss = (e) => {
        if (!popup.contains(e.target) && e.target !== el && !el.contains(e.target)) {
          popup.remove();
          document.removeEventListener('click', dismiss);
        }
      };
      document.addEventListener('click', dismiss);
    }, 10);
  });

  on('profile:my-team', () => {
    _openTeamAdminModal();
  });

  on('profile:my-team-new', () => {
    _openMyTeamModal();
  });

  on('profile:team-apply', () => {
    _openTeamApplyModal();
  });

  on('profile:team:apply:submit', (el) => {
    _submitTeamApplication(el);
  });

  on('profile:team:join-code', () => {
    const inp  = document.getElementById('profile-join-code');
    const code = (inp?.value || '').trim().toUpperCase();
    if (!code) return;
    const cu = state.currentUser;
    if (!cu) return;
    const teams = state.db.teams || {};
    const entry = Object.entries(teams).find(([, tm]) => tm.invite_code === code);
    if (!entry) {
      import('../components/toast.js').then(({ toast: tst }) => tst('⚠️ Einladungscode nicht gefunden', 'error', 2500));
      return;
    }
    const [teamId, team] = entry;
    const u = state.db.members?.[cu];
    if (u?.team_id === teamId) {
      import('../components/toast.js').then(({ toast: tst }) => tst(`Du bist bereits in Team "${team.name}"`, 'info', 2500));
      return;
    }
    import('../firebase.js').then(({ writeDB: wDB }) => wDB(`members/${cu}/team_id`, teamId));
    if (state.db.members?.[cu]) state.db.members[cu].team_id = teamId;
    import('../components/toast.js').then(({ toast: tst }) => tst(`✅ Team "${team.name}" beigetreten!`, 'success', 3000));
    import('../router.js').then(({ renderActive }) => renderActive());
  });

  on('profile:team:pool-chat', () => {
    import('../components/modal.js').then(({ closeModal }) => {
      closeModal('team-admin-modal');
      closeModal('my-team-modal');
    });
    import('../router.js').then(({ goScreen }) => goScreen('chat'));
  });

  on('profile:team:dm', (el) => {
    const partner = el.dataset.partner || el.dataset.handle;
    if (!partner) return;
    import('../components/modal.js').then(({ closeModal }) => closeModal('team-admin-modal'));
    Promise.all([import('../screens/chat.js?v=20261229a'), import('../router.js')])
      .then(([{ openDMWith }, { goScreen }]) => {
        openDMWith(fbDec(partner));
        goScreen('chat');
      });
  });

  on('profile:avatar:pick',   _pickAvatar);
  on('profile:avatar:delete', _deleteAvatar);
}

// ── Avatar upload ─────────────────────────────────────────
function _pickAvatar() {
  // Custom localized sheet — avoids native iOS dialog showing device language
  const existing = document.getElementById('avatar-pick-sheet');
  if (existing) existing.remove();

  const sheet = document.createElement('div');
  sheet.id = 'avatar-pick-sheet';
  sheet.innerHTML = `
    <div id="avatar-pick-backdrop" style="position:fixed;inset:0;z-index:9000;background:rgba(0,0,0,.45)"></div>
    <div style="position:fixed;bottom:0;left:0;right:0;z-index:9001;background:var(--card-bg,#fff);border-radius:20px 20px 0 0;padding:16px 0 32px;box-shadow:0 -4px 24px rgba(0,0,0,.18)">
      <div style="width:40px;height:4px;border-radius:2px;background:var(--border,#ddd);margin:0 auto 16px"></div>
      <button class="avatar-sheet-btn" data-pick="gallery" style="display:flex;align-items:center;gap:14px;width:100%;padding:14px 24px;background:none;border:none;font-size:16px;color:var(--text,#111);cursor:pointer">
        🖼️ ${t('photoLibrary') || 'Fotomediathek'}
      </button>
      <button class="avatar-sheet-btn" data-pick="camera" style="display:flex;align-items:center;gap:14px;width:100%;padding:14px 24px;background:none;border:none;font-size:16px;color:var(--text,#111);cursor:pointer">
        📷 ${t('takePhoto') || 'Foto aufnehmen'}
      </button>
      <button class="avatar-sheet-btn" data-pick="file" style="display:flex;align-items:center;gap:14px;width:100%;padding:14px 24px;background:none;border:none;font-size:16px;color:var(--text,#111);cursor:pointer">
        📁 ${t('chooseFile') || 'Datei auswählen'}
      </button>
    </div>
  `;
  document.body.appendChild(sheet);

  const close = () => sheet.remove();
  sheet.querySelector('#avatar-pick-backdrop').addEventListener('click', close);

  sheet.querySelectorAll('.avatar-sheet-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      close();
      const pick = btn.dataset.pick;
      if (pick === 'camera') {
        // Camera: capture attribute opens camera directly — no native iOS sheet
        const inp = _makeAvatarInput('camera');
        inp.click();
      } else {
        // Gallery / File: use showOpenFilePicker (iOS 16+, Chrome) to skip native iOS sheet
        // Falls back to input.click() on older browsers
        _openFilePicker(pick === 'gallery');
      }
    });
  });
}

async function _openFilePicker(imagesOnly) {
  if (window.showOpenFilePicker) {
    try {
      const opts = imagesOnly
        ? { types: [{ description: 'Images', accept: { 'image/*': ['.jpg','.jpeg','.png','.gif','.webp'] } }], multiple: false }
        : { multiple: false };
      const [fh] = await window.showOpenFilePicker(opts);
      const file = await fh.getFile();
      await _processAvatarFile(file);
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
      // showOpenFilePicker failed — fall through to input.click()
    }
  }
  const inp = _makeAvatarInput('gallery');
  inp.click();
}

function _makeAvatarInput(mode) {
  let inp = document.getElementById('profile-avatar-input-' + mode);
  if (!inp) {
    inp = document.createElement('input');
    inp.type = 'file';
    inp.id = 'profile-avatar-input-' + mode;
    inp.accept = 'image/*';
    if (mode === 'camera') inp.capture = 'user';
    inp.style.display = 'none';
    inp.addEventListener('change', e => {
      const file = e.target.files[0];
      if (file) _processAvatarFile(file);
    });
    document.body.appendChild(inp);
  }
  inp.value = '';
  return inp;
}

async function _processAvatarFile(file) {
  if (file.size > 15 * 1024 * 1024) {
    toast(t('avatarTooBig') || 'Bild zu groß (max. 15 MB)', 'warning');
    return;
  }
  try {
    const dataUrl = await compressImage(file, 200, 0.80);
    const cu = state.currentUser;

    // Immediate preview
    const avatarEl = document.querySelector('#screen-profile .profile-avatar');
    if (avatarEl) {
      avatarEl.innerHTML = `<img src="${dataUrl}" alt="" class="profile-avatar__img">`;
      avatarEl.style.background = 'transparent';
    }

    // Persist to Firebase RTDB
    await writeDB(`members/${cu}/avatar`, dataUrl);
    toast(t('avatarSaved') || 'Profilbild gespeichert ✓', 'success');

    // Update the global header avatar chip
    const headerAvatar = document.getElementById('header-avatar');
    if (headerAvatar) {
      headerAvatar.style.cssText = 'background:transparent;padding:0;overflow:hidden';
      headerAvatar.innerHTML = `<img src="${dataUrl}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:50%">`;
    }
  } catch (err) {
    console.error('[avatar] upload failed', err);
    toast(t('avatarError') || 'Fehler beim Speichern', 'error');
  }
}

async function _deleteAvatar() {
  const cu = state.currentUser;
  if (!cu) return;
  try {
    await writeDB(`members/${cu}/avatar`, null);

    // Revert profile hero avatar to gradient+initials
    const avatarEl = document.querySelector('#screen-profile .profile-avatar');
    if (avatarEl) {
      const u    = state.db.members?.[cu] || {};
      const name = u.name || fbDec(cu) || '?';
      import('../utils.js').then(({ avatarGradient }) => {
        avatarEl.style.background = avatarGradient(cu);
        avatarEl.innerHTML = name.slice(0, 2).toUpperCase();
      });
    }
    // Hide delete button, it re-appears only after re-render with new avatar
    document.querySelector('#screen-profile .profile-avatar-del')?.remove();

    // Revert header chip
    const headerAvatar = document.getElementById('header-avatar');
    if (headerAvatar) {
      const u    = state.db.members?.[cu] || {};
      const name = u.name || fbDec(cu) || '?';
      import('../utils.js').then(({ avatarGradient }) => {
        headerAvatar.style.cssText = '';
        headerAvatar.textContent = name.slice(0, 2).toUpperCase();
        headerAvatar.style.background = avatarGradient(cu);
      });
    }

    toast(t('avatarDeleted') || 'Profilbild entfernt', 'success');
  } catch (err) {
    console.error('[avatar] delete failed', err);
    toast(t('avatarError') || 'Fehler', 'error');
  }
}

function _openTeamAdminModal() {
  import('../components/modal.js').then(({ openModal }) => {
    const cu = state.currentUser;
    if (!cu) return;

    // Find my team
    const myGroup = Object.entries(state.db.groups || {}).find(([, g]) =>
      g.teamAdminKey === cu || (g.members || []).includes(cu)
    );
    if (!myGroup) {
      import('../components/toast.js').then(({ toast }) =>
        toast(t('teamModalNoTeam') || 'Kein Team gefunden', 'warning')
      );
      return;
    }

    const [gid, g] = myGroup;
    const memberKeys = Array.isArray(g.members) ? g.members : Object.values(g.members || {});
    const members = memberKeys
      .map(k => ({ key: k, m: state.db.members?.[k] }))
      .filter(x => x.m);

    const activeMembers = members.filter(x => x.m.status === 'active' || !x.m.status);
    const openVids = Object.values(state.db.videos || {}).filter(v =>
      v.status === 'open' && memberKeys.includes(v.ownerKey || v.owner)
    ).length;
    const teamBalance = members.reduce((s, { m }) =>
      s + ((m.stats?.given || 0) - (m.stats?.received || 0)), 0
    );

    import('../utils.js').then(({ esc, avatarGradient, fbDec }) => {
      openModal({
        id: 'team-admin-modal',
        title: `${esc(g.name)} · ${t('teamAdminModalTitle') || 'Admin-Ansicht'}`,
        body: `
          <div style="display:flex;gap:12px;margin-bottom:16px">
            <div class="profile-stat-card" style="flex:1;text-align:center;padding:10px 6px">
              <div style="font-size:22px;font-weight:700;color:var(--accent)">${activeMembers.length}</div>
              <div style="font-size:11px;color:var(--fg-3)">${t('teamModalMembersTitle')||'Mitglieder'}</div>
            </div>
            <div class="profile-stat-card" style="flex:1;text-align:center;padding:10px 6px">
              <div style="font-size:22px;font-weight:700;color:var(--accent)">${openVids}</div>
              <div style="font-size:11px;color:var(--fg-3)">${t('teamModalOpenVideos')||'Offene Videos'}</div>
            </div>
            <div class="profile-stat-card" style="flex:1;text-align:center;padding:10px 6px">
              <div style="font-size:22px;font-weight:700;color:${teamBalance>=0?'#22c55e':'#ef4444'}">${teamBalance>=0?'+':''}${teamBalance}</div>
              <div style="font-size:11px;color:var(--fg-3)">${t('teamModalTeamBalance')||'Team-Balance'}</div>
            </div>
          </div>
          <div style="font-size:13px;font-weight:600;color:var(--fg-2);margin-bottom:8px">${t('teamModalMembersTitle')||'Mitglieder'}</div>
          <div style="max-height:240px;overflow-y:auto;display:flex;flex-direction:column;gap:6px">
            ${members.map(({ key, m }) => {
              const grad = avatarGradient(key);
              const name = esc(m.name || fbDec(key));
              const bal  = (m.stats?.given || 0) - (m.stats?.received || 0);
              const balCls = bal > 0 ? '#22c55e' : bal < 0 ? '#ef4444' : 'var(--fg-3)';
              return `<div style="display:flex;align-items:center;gap:10px;padding:6px 2px">
                <div style="width:32px;height:32px;border-radius:50%;background:${grad};display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;color:#fff;flex-shrink:0">${key.slice(0,2).toUpperCase()}</div>
                <div style="flex:1;min-width:0">
                  <div style="font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${name}</div>
                  <div style="font-size:11px;color:var(--fg-3)">G:${m.stats?.given||0} · R:${m.stats?.received||0}</div>
                </div>
                <span style="font-size:12px;font-weight:600;color:${balCls};flex-shrink:0">${bal>0?'+':''}${bal}</span>
                <button class="btn btn--ghost btn--icon btn--sm" data-action="profile:team:dm" data-partner="${esc(key)}" title="DM senden">💬</button>
              </div>`;
            }).join('')}
          </div>
          <div style="display:flex;gap:8px;margin-top:16px">
            <button class="btn btn--primary btn--full" data-action="profile:team:pool-chat">
              ${t('teamModalPoolChat')||'💬 Pool-Chat öffnen'}
            </button>
            <button class="btn btn--ghost" data-action="modal:close" data-modal="team-admin-modal">
              ${t('teamModalClose')||'Schließen'}
            </button>
          </div>`,
        actions: []
      });
    });
  });
}

function _weeklyChipText() {
  const diff  = getNextFridayWIB() - Date.now();
  const days  = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const mins  = Math.floor((diff % 3600000) / 60000);
  const rem   = t('remaining') || 'noch';
  const when  = t('weeklyResetWhen') || 'Fr 00:00 WIB';
  return `🔄 ${t('weeklyResetLabel') || 'Wochen-Reset'}: ${when} · ${rem} ${days}${t('abbD')||'d'} ${hours}${t('abbH')||'h'} ${mins}${t('abbM')||'m'}`;
}

// ══════════════════════════════════════════════════════════
//  TEAM-ANTRAG MODAL
// ══════════════════════════════════════════════════════════
function _openTeamApplyModal() {
  import('../components/modal.js').then(({ openModal }) => {
    const LANG_LIST = ['de','en','id','it','es','tr','ar','zh','ja','pl'];
    const cu     = state.currentUser;
    const member = (state.db.members || {})[cu] || {};
    const tLevel = _trustLevel(member);
    const isAuto = tLevel >= 2;

    openModal({
      id: 'team-apply-modal',
      title: t('teamApplyTitle') || '🏢 Eigenes Team gründen',
      body: `
        <div class="ta-form">
          ${isAuto ? `
          <div style="background:var(--accent-10,#ede9fe);border:1px solid var(--accent-primary,#7c3aed);border-radius:10px;padding:10px 12px;margin-bottom:12px;font-size:12px;color:var(--accent-primary,#7c3aed)">
            ⚡ ${t('teamAutoApproveHint') || 'Dein Team wird sofort automatisch erstellt — keine Wartezeit!'}
          </div>` : ''}
          <div class="ta-form__field">
            <label class="ta-form__label">${t('teamApplyNameLabel') || 'Teamname *'}</label>
            <input class="ta-form__input" id="ta-team-name" type="text" placeholder="${t('teamApplyNamePh') || 'z.B. NOVA Berlin'}" maxlength="50" autocomplete="off">
          </div>
          <div class="ta-form__field">
            <label class="ta-form__label">${t('teamApplyLangLabel') || 'Hauptsprache'}</label>
            <select class="ta-form__input" id="ta-team-lang">
              ${LANG_LIST.map(l => `<option value="${l}"${l === (state.lang||'de') ? ' selected' : ''}>${l.toUpperCase()}</option>`).join('')}
            </select>
          </div>
          ${!isAuto ? `
          <div class="ta-form__field">
            <label class="ta-form__label">${t('teamApplyEstLabel') || 'Geschätzte Mitgliederzahl'}</label>
            <input class="ta-form__input" id="ta-team-est" type="number" placeholder="${t('teamApplyEstPh') || 'z.B. 15'}" min="1" max="1000">
          </div>
          <div class="ta-form__field">
            <label class="ta-form__label">${t('teamApplyNoteLabel') || 'Notiz / bestehende Handles (optional)'}</label>
            <textarea class="ta-form__input ta-form__textarea" id="ta-team-note" placeholder="${t('teamApplyNotePh') || 'Optionale Info oder kommagetrennte @handles'}" rows="3"></textarea>
          </div>
          <p class="ta-form__hint">${t('teamApplyHint') || 'Dein Antrag wird nach Absenden durch das NOVA-Team geprüft.'}</p>
          ` : `
          <p class="ta-form__hint" style="font-size:11px;opacity:.7">${t('teamProvisionalHint') || 'Dein Team startet im Beobachtungsmodus. Nach 5 Mitgliedern + 20 Supports wird es automatisch verifiziert.'}</p>
          `}
          <button class="btn btn--primary btn--full" data-action="profile:team:apply:submit" data-autoapprove="${isAuto ? '1' : '0'}" style="margin-top:4px">
            ${isAuto ? (t('teamAutoCreateBtn') || '⚡ Team jetzt erstellen →') : (t('teamApplySubmitBtn') || 'Antrag absenden →')}
          </button>
        </div>
      `,
    });
  });
}

function _submitTeamApplication(el) {
  const cu       = state.currentUser;
  if (!cu) return;
  const teamName   = document.getElementById('ta-team-name')?.value.trim();
  const lang       = document.getElementById('ta-team-lang')?.value || 'de';
  const estStr     = document.getElementById('ta-team-est')?.value  || '0';
  const note       = document.getElementById('ta-team-note')?.value.trim() || '';
  const isAutoMode = el?.dataset?.autoapprove === '1';

  if (!teamName) { toast('Bitte Teamname eingeben', 'error', 2000); return; }

  const existing = (state.db.teamApplications || {})[cu];
  if (existing?.status === 'pending') { toast('Du hast bereits einen ausstehenden Antrag', 'info', 2500); return; }

  // ── Auto-Approve path (trust level >= 2) ──
  if (isAutoMode) {
    const member = (state.db.members || {})[cu] || {};
    const tLevel = _trustLevel(member);
    const rateOk = _teamRateLimit(cu);
    const bal    = (member.stats?.given || 0) - (member.stats?.received || 0);

    if (tLevel < 2) { toast('Mindestaktivität noch nicht erreicht', 'error', 2500); return; }
    if (!rateOk.ok) {
      const msg = rateOk.reason === 'max3' ? 'Maximale Anzahl Teams (3) erreicht.' : 'Bitte 7 Tage warten bis zum nächsten Team.';
      toast(msg, 'error', 3000); return;
    }
    if (bal < 0) { toast('Deine Balance muss >= 0 sein, um ein Team zu gründen.', 'error', 3000); return; }
    if (!_isValidTeamName(teamName)) { toast('Ungültiger Teamname oder bereits vergeben.', 'error', 3000); return; }

    const teamId     = 'team_' + Date.now();
    const inviteCode = _genInviteCode();
    const now        = Date.now();

    const teamRecord = { name: teamName, admin_uid: cu, lang, created_at: now, invite_code: inviteCode, status: 'provisional' };

    // Optimistic local update
    if (!state.db.teams) state.db.teams = {};
    state.db.teams[teamId] = teamRecord;
    const memCur = state.db.members?.[cu];
    if (memCur) { memCur.team_id = teamId; }

    import('../components/modal.js').then(({ closeModal }) => closeModal('team-apply-modal'));
    import('../router.js').then(({ renderActive }) => renderActive());

    // 2-step write: first update authLinks (user-owned) to gain team_admin rights,
    // then write to teams/ (which requires authLinks/role===team_admin AND authLinks/team_id===$team_id)
    promoteToTeamAdmin(teamId)
      .then(() => {
        return Promise.all([
          writeDBDirect(`teams/${teamId}`, teamRecord),
          writeDBDirect(`members/${cu}/team_id`, teamId),
        ]);
      })
      .then(() => {
        toast(`⚡ Team "${teamName}" erstellt! Code: ${inviteCode}`, 'success', 5000);
      })
      .catch(err => {
        console.error('[team-create]', err);
        toast(`⚡ Team "${teamName}" erstellt! Code: ${inviteCode}`, 'success', 5000);
        // team_id may not have saved — admin can assign via 📁
      });
    return;
  }

  // ── Manual-review fallback path ──
  const record = {
    handle: cu, team_name: teamName, lang,
    est_members: parseInt(estStr) || 0, note,
    status: 'pending', created_at: Date.now(), team_id: null,
  };

  writeDB(`teamApplications/${cu}`, record);
  if (!state.db.teamApplications) state.db.teamApplications = {};
  state.db.teamApplications[cu] = record;

  import('../components/modal.js').then(({ closeModal }) => closeModal('team-apply-modal'));
  toast('✅ Antrag gesendet! Das NOVA-Team prüft ihn.', 'success', 3500);
  import('../router.js').then(({ renderActive }) => renderActive());
}

// ══════════════════════════════════════════════════════════
//  MEIN TEAM MODAL (team_admin — neues System)
// ══════════════════════════════════════════════════════════
function _openMyTeamModal() {
  import('../components/modal.js').then(({ openModal }) => {
    const cu     = state.currentUser;
    if (!cu) return;
    const u = state.db.members?.[cu];
    // Prefer member's team_id; fallback to any team where cu is admin_uid
    const teamId = u?.team_id
      || (() => { const e = Object.entries(state.db.teams || {}).find(([, t]) => t.admin_uid === cu); return e?.[0]; })();
    if (!teamId) {
      import('../components/toast.js').then(({ toast: tst }) => tst(t('teamModalNoTeam') || 'Kein Team gefunden', 'warning', 2000));
      return;
    }
    const team = (state.db.teams || {})[teamId];
    if (!team) {
      import('../components/toast.js').then(({ toast: tst }) => tst(t('teamModalNoTeam') || 'Team-Daten werden geladen…', 'info', 2000));
      return;
    }

    const allTeamMembers = Object.entries(state.db.members || {})
      .filter(([k, m]) => (m.team_id === teamId || k === team.admin_uid) && m.role !== 'admin');
    // Boss first, then alphabetical
    const teamMembers = [
      ...allTeamMembers.filter(([k]) => k === team.admin_uid),
      ...allTeamMembers.filter(([k]) => k !== team.admin_uid).sort(([a], [b]) => a.localeCompare(b)),
    ];

    // Team-Statistiken berechnen
    const openVideos   = Object.values(state.db.videos || {}).filter(v => v.status === 'open' && teamMembers.some(([k]) => k === v.owner)).length;
    // balance is not a stored field — compute from stats
    const teamBalance  = teamMembers.reduce((sum, [, m]) => sum + ((m.stats?.given || 0) - (m.stats?.received || 0)), 0);
    const balanceColor = teamBalance >= 0 ? 'var(--color-success, #22c55e)' : '#ef4444';

    import('../utils.js').then(({ esc: e, fbDec, copyToClipboard, avatarHtml }) => {
      const videos = state.db.videos || {};

      const isTeamBoss = cu === team.admin_uid || (state.db.members?.[cu]?.role === 'admin');

      const memberRow = (key, m, isBoss) => {
        const bal    = (m.stats?.given || 0) - (m.stats?.received || 0);
        const bColor = bal >= 0 ? 'var(--color-success,#22c55e)' : '#ef4444';
        const given  = m.stats?.given   || 0;
        const recv   = m.stats?.received || 0;
        const memberVideos = Object.values(videos).filter(v => v.owner === key && v.status === 'open');
        const vidBadge = memberVideos.length
          ? `<span class="myteam-vid-badge">${(t('teamVideoBadge')||'🎬 {n}').replace('{n}', memberVideos.length)}</span>`
          : `<span class="myteam-vid-badge myteam-vid-badge--none">—</span>`;
        const avHtml = avatarHtml(key, m, { size: 40 });
        const bossBadgeText = (t('teamBossLabel') || '👑 Team Boss').replace(/^\S+\s/, '');

        if (isBoss) return `
          <div class="myteam-boss-row">
            <div class="myteam-boss-av-wrap">
              ${avHtml}
              <span class="myteam-boss-av-crown">👑</span>
            </div>
            <div class="myteam-boss-info">
              <span class="myteam-boss-handle">@${e(fbDec(key))}</span>
              <span class="myteam-boss-sub"><span class="myteam-boss-badge">${e(bossBadgeText)}</span>&nbsp;G:${given} · R:${recv} &nbsp;${vidBadge}</span>
            </div>
            <span class="myteam-boss-bal" style="color:${bColor};flex-shrink:0">${bal >= 0 ? '+' : ''}${bal}</span>
            <button class="btn btn--ghost btn--icon btn--sm" style="width:30px;height:30px;padding:3px;flex-shrink:0" data-action="profile:team:dm" data-handle="${e(key)}" title="DM">💬</button>
          </div>`;

        return `
          <div class="myteam-member-row2">
            ${avHtml}
            <div class="myteam-member-info">
              <span class="myteam-member-handle2">@${e(fbDec(key))}</span>
              <span class="myteam-member-sub">G:${given} · R:${recv} &nbsp;<span style="color:${bColor};font-weight:700">${bal >= 0 ? '+' : ''}${bal}</span>&nbsp;${vidBadge}</span>
            </div>
            <button class="btn btn--ghost btn--icon btn--sm" style="width:30px;height:30px;padding:3px;flex-shrink:0" data-action="profile:team:dm" data-handle="${e(key)}" title="DM">💬</button>
            ${isTeamBoss ? `<button class="btn btn--ghost btn--icon btn--sm" style="width:28px;height:28px;padding:2px;flex-shrink:0" data-action="profile:team:make-boss" data-handle="${e(key)}" title="Zum Boss machen">👑</button>` : ''}
            ${isTeamBoss ? `<button class="btn btn--ghost btn--icon btn--sm" style="width:28px;height:28px;padding:2px;flex-shrink:0" data-action="profile:team:remove-member" data-handle="${e(key)}" title="Entfernen">✕</button>` : ''}
          </div>`;
      };

      const [bossEntries, restEntries] = [
        teamMembers.filter(([k]) => k === team.admin_uid),
        teamMembers.filter(([k]) => k !== team.admin_uid),
      ];

      openModal({
        id: 'my-team-modal',
        title: `🏢 ${e(team.name)}`,
        body: `
          <div class="myteam-stats">
            <div class="myteam-stat"><div class="myteam-stat__n">${teamMembers.length}</div><div class="myteam-stat__l">${t('teamModalMembersLabel')||'Mitglieder'}</div></div>
            <div class="myteam-stat"><div class="myteam-stat__n">${openVideos}</div><div class="myteam-stat__l">${t('teamModalOpenVideos')||'Offene Videos'}</div></div>
            <div class="myteam-stat"><div class="myteam-stat__n" style="color:${balanceColor}">${teamBalance >= 0 ? '+' : ''}${teamBalance}</div><div class="myteam-stat__l">${t('teamModalTeamBalance')||'Team-Balance'}</div></div>
          </div>

          <div class="myteam-invite-box">
            <div class="myteam-invite-top">
              <span class="myteam-invite-label">${t('teamModalInviteLabel')||'Einladungscode'}</span>
              <code class="myteam-invite-code">${e(team.invite_code)}</code>
            </div>
            <div class="myteam-invite-link-row">
              <span class="myteam-invite-link">${location.origin}${location.pathname}?join=${e(team.invite_code)}</span>
            </div>
            <div class="myteam-invite-hint">${t('teamModalInviteHint')||'Teile diesen Link mit deinen Mitgliedern. Sie werden nach dem Login automatisch deinem Team hinzugefügt.'}</div>
            <button class="btn btn--primary btn--sm" data-action="profile:team:copy-invite" data-code="${e(team.invite_code)}" style="margin-top:6px;width:100%">${t('teamModalCopyLinkBtn')||'🔗 Einladungslink kopieren'}</button>
          </div>

          ${bossEntries.length ? `
            <div class="myteam-section-label">${t('teamBossLabel')||'👑 Team Boss'}</div>
            ${bossEntries.map(([k, m]) => memberRow(k, m, true)).join('')}
          ` : ''}

          ${restEntries.length ? `
            <div class="myteam-section-label" style="margin-top:10px">${t('teamMembersLabel2')||'Mitglieder'}</div>
            ${restEntries.map(([k, m]) => memberRow(k, m, false)).join('')}
          ` : ''}

          ${!bossEntries.length && !restEntries.length ? `<div style="font-size:13px;color:var(--fg-3);padding:8px 0">–</div>` : ''}

          <div class="myteam-add-row">
            <input class="ta-form__input" id="myteam-add-input" type="text" placeholder="${t('teamModalAddPh')||'@handle hinzufügen'}" autocomplete="off" style="flex:1;min-width:0">
            <button class="btn btn--primary btn--sm" data-action="profile:team:add-member">${t('teamModalAddBtn')||'+ Hinzufügen'}</button>
          </div>
          <button class="btn btn--primary btn--full" data-action="profile:team:pool-chat" style="margin-top:8px;margin-bottom:4px">${t('teamModalPoolChat')||'💬 Pool-Chat öffnen'}</button>
          ${isTeamBoss ? `<button class="btn btn--danger btn--full" data-action="profile:team:delete" style="margin-top:4px;margin-bottom:8px">🗑 ${t('teamDeleteBtn')||'Team löschen'}</button>` : ''}
        `,
      });

      on('profile:team:copy-invite', (el) => {
        const link = `${location.origin}${location.pathname}?join=${el.dataset.code || ''}`;
        copyToClipboard(link);
        import('../components/toast.js').then(({ toast: tst }) => tst('🔗 Link kopiert!', 'success', 2000));
      });

      on('profile:team:add-member', () => {
        const inp = document.getElementById('myteam-add-input');
        const h   = (inp?.value || '').replace(/^@/, '').trim();
        if (!h) return;
        const member = state.db.members?.[h];
        if (!member) {
          import('../components/toast.js').then(({ toast: tst }) => tst(`@${h} nicht gefunden`, 'error', 2000));
          return;
        }
        import('../firebase.js').then(({ writeDB: wDB }) => {
          wDB(`members/${h}/team_id`, teamId);
        });
        if (state.db.members?.[h]) state.db.members[h].team_id = teamId;
        if (inp) inp.value = '';
        import('../components/toast.js').then(({ toast: tst }) => tst(`✅ @${h} zum Team hinzugefügt`, 'success', 2000));
        import('../components/modal.js').then(({ closeModal }) => closeModal('my-team-modal'));
        setTimeout(() => _openMyTeamModal(), 150);
      });

      on('profile:team:dm', (el) => {
        const h = el.dataset.handle;
        if (!h) return;
        import('../components/modal.js').then(({ closeModal }) => closeModal('my-team-modal'));
        Promise.all([import('../screens/chat.js?v=20261229a'), import('../router.js')])
          .then(([{ openDMWith }, { goScreen }]) => {
            openDMWith(fbDec(h));
            goScreen('chat');
          });
      });

      on('profile:team:remove-member', (el) => {
        const h = el.dataset.handle;
        if (!h || h === cu) return;
        import('../firebase.js').then(({ writeDB: wDB }) => {
          wDB(`members/${h}/team_id`, null);
        });
        if (state.db.members?.[h]) state.db.members[h].team_id = null;
        import('../components/modal.js').then(({ closeModal }) => closeModal('my-team-modal'));
        setTimeout(() => _openMyTeamModal(), 150);
        import('../components/toast.js').then(({ toast: tst }) => tst(`@${h} aus Team entfernt`, 'info', 2000));
      });

      on('profile:team:make-boss', async (el) => {
        const h = el.dataset.handle;
        if (!h) return;
        const { confirm: dlgConfirm } = await import('../components/modal.js');
        const ok = await dlgConfirm(`@${fbDec(h)} zum Team Boss machen?`, 'Der bisherige Boss verliert seinen Boss-Status.');
        if (!ok) return;
        const oldBoss = team.admin_uid;
        writeDBDirect(`teams/${teamId}/admin_uid`, h);
        writeDBDirect(`members/${h}/role`, 'team_admin');
        writeDBDirect(`members/${h}/team_id`, teamId);
        if (oldBoss && oldBoss !== h) writeDBDirect(`members/${oldBoss}/role`, 'member');
        if (state.db.teams?.[teamId]) state.db.teams[teamId].admin_uid = h;
        if (state.db.members?.[h]) { state.db.members[h].role = 'team_admin'; state.db.members[h].team_id = teamId; }
        if (oldBoss && oldBoss !== h && state.db.members?.[oldBoss]) state.db.members[oldBoss].role = 'member';
        import('../components/modal.js').then(({ closeModal }) => closeModal('my-team-modal'));
        setTimeout(() => _openMyTeamModal(), 150);
        import('../components/toast.js').then(({ toast: tst }) => tst(`👑 @${fbDec(h)} ist jetzt Team Boss`, 'success', 3000));
      });

      on('profile:team:delete', async () => {
        const { confirm: dlgConfirm } = await import('../components/modal.js');
        const ok = await dlgConfirm(
          `Team "${team.name}" endgültig löschen?`,
          'Alle Mitglieder werden aus dem Team entfernt. Dieser Vorgang kann nicht rückgängig gemacht werden.'
        );
        if (!ok) return;
        Object.entries(state.db.members || {}).forEach(([k, m]) => {
          if (m.team_id === teamId) {
            writeDBDirect(`members/${k}/team_id`, null);
            writeDBDirect(`members/${k}/role`, 'member');
          }
        });
        if (team.admin_uid) writeDBDirect(`members/${team.admin_uid}/role`, 'member');
        writeDBDirect(`teams/${teamId}`, null);
        // Update local state immediately
        Object.values(state.db.members || {}).forEach(m => {
          if (m.team_id === teamId) { m.team_id = null; m.role = 'member'; }
        });
        if (team.admin_uid && state.db.members?.[team.admin_uid]) state.db.members[team.admin_uid].role = 'member';
        if (state.db.teams) delete state.db.teams[teamId];
        import('../components/modal.js').then(({ closeModal }) => closeModal('my-team-modal'));
        import('../components/toast.js').then(({ toast: tst }) => tst(`🗑 Team "${team.name}" gelöscht`, 'info', 3000));
      });
    });
  });
}
