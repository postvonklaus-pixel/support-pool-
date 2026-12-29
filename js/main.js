/* ═══════════════════════════════════════════════════════
   NOVA Support Pool — Entry Point & Boot Sequence
   ═══════════════════════════════════════════════════════ */

import { state, setState, subscribe } from './state.js';
import { storage, loadSession, getLang, clearSession, saveSession } from './storage.js';
import { initTheme } from './features/theme.js';
import { ge, toast, getLastFridayWIB, fbDec } from './utils.js';
import { initFirebase, saveDB, writeDB, getPendingPaths, writeAuthLink } from './firebase.js';
import { initI18n, setLang } from './i18n.js?v=20261227a';
import { initEvents } from './events.js';
import { initRouter, goScreen } from './router.js?v=20261219b';
import { initOffline } from './features/offline.js';

// ── Boot sequence ─────────────────────────────────────────
async function boot() {
  // 1. Apply saved theme immediately (prevents flash)
  try { initTheme(); } catch (e) { console.error('[boot] theme', e); }

  // 2. Init i18n
  try {
    const savedLang = getLang();
    initI18n(savedLang);
    setState('lang', savedLang);
  } catch (e) { console.error('[boot] i18n', e); }

  // 3. Init event delegation
  try { initEvents(); } catch (e) { console.error('[boot] events', e); }

  // 3b. Init offline detection
  try { initOffline(); } catch (e) { /* non-fatal */ }

  // 4. Init router
  try { initRouter(); } catch (e) { console.error('[boot] router', e); }

  // 5. Show app + login screen IMMEDIATELY (do not wait for Firebase)
  _showApp();
  const savedUser = loadSession();
  // Show login right away; Firebase will update the screen once it connects
  if (!savedUser) {
    goScreen('login');
  } else {
    // Show login while we wait for Firebase; it'll redirect after DB loads
    goScreen('login');
  }

  // 6. Connect to Firebase in the background (non-blocking, max 10s)
  const fbTimeout = new Promise((_, reject) =>
    setTimeout(() => reject(new Error('Firebase timeout')), 10000)
  );
  try {
    await Promise.race([initFirebase(onDBUpdate), fbTimeout]);
    // If session exists and DB is now loaded, redirect to dashboard.
    // Skip if onDBUpdate's auto-redirect already called loginAs and set currentUser.
    if (savedUser && state.db.members?.[savedUser] && !state.currentUser) {
      await loginAs(savedUser, { silent: true });
    }
  } catch (err) {
    console.error('[boot] Firebase error (non-fatal):', err);
    import('./components/toast.js').then(m => m.toast('Offline-Modus — bitte reload', 'warning', 5000));
  }

  // 7. Cleanup chat messages older than 30 days (once per 24h)
  _checkChatCleanup();

  // 8. Start periodic render tick (15s)
  setInterval(tick, 15000);

  // 8. Start global countdown ticker (updates [data-expires] spans every 1s)
  import('./features/timers.js').then(m => m.startCountdownTicker());
}

function _showApp() {
  const loading = ge('app-loading');
  const app     = ge('app');
  if (app) app.style.display = 'flex';
  if (loading) {
    loading.classList.add('fade-out');
    // Belt-and-suspenders: remove after transition OR after 600ms, whichever first
    const remove = () => { try { loading.remove(); } catch {} };
    loading.addEventListener('transitionend', remove, { once: true });
    setTimeout(remove, 600);
  }
}

// ── Firebase DB update handler ────────────────────────────

// Re-applies queued writes (paths like 'members/key/stats/given') after
// Firebase replaces state.db, so optimistic updates survive the next snapshot.
function _applyPendingWrites(pending) {
  const entries = Object.entries(pending);
  if (!entries.length) return;
  entries.forEach(([path, value]) => {
    const parts = path.split('/');
    let node = state.db;
    for (let i = 0; i < parts.length - 1; i++) {
      const k = parts[i];
      if (!node[k] || typeof node[k] !== 'object') node[k] = {};
      node = node[k];
    }
    node[parts[parts.length - 1]] = value;
  });
}

function onDBUpdate(snapshot) {
  const data    = snapshot || {};
  const pending = getPendingPaths(); // capture before overwriting state
  state.db.groups   = data.groups   || state.db.groups   || {};
  // Merge incoming members with existing — prevents partial _subscribeIndividualPaths
  // snapshots from dropping members not yet in the partial set, which would cause
  // loginAs to fail with "Benutzer nicht gefunden" for those members.
  // Full snapshots (from _dbRef.on) always win since they contain all members.
  if (data.members && Object.keys(data.members).length > 0) {
    state.db.members = { ...(state.db.members || {}), ...data.members };
  } else if (!state.db.members || Object.keys(state.db.members).length === 0) {
    state.db.members = {};
  }
  // (If data.members is empty/absent and we already have members, keep them unchanged)
  state.db.videos        = data.videos        || state.db.videos        || {};
  state.db.messages      = data.messages      || state.db.messages      || {};
  state.db.chat          = data.chat          || state.db.chat          || {};
  state.db.settings      = data.settings      || state.db.settings      || {};
  state.db.adminFriends      = data.adminFriends      || state.db.adminFriends      || {};
  state.db.teams             = data.teams             || state.db.teams             || {};
  state.db.teamApplications  = data.teamApplications  || state.db.teamApplications  || {};
  state.db.archivedStats     = data.archivedStats     || state.db.archivedStats     || {};
  state.db.spotlight         = data.spotlight         || state.db.spotlight         || {};
  _applyPendingWrites(pending); // re-apply unconfirmed optimistic writes

  // Auto-verify provisional teams that reached quality threshold (5 members + 20 supports)
  Object.entries(state.db.teams || {}).forEach(([tid, team]) => {
    if (team.status !== 'provisional') return;
    const members  = Object.values(state.db.members || {}).filter(m => m.team_id === tid);
    const supports = members.reduce((s, m) => s + (m.stats?.given || 0), 0);
    if (members.length >= 5 && supports >= 20) {
      writeDB(`teams/${tid}/status`, 'verified');
      team.status = 'verified';
    }
  });

  // Notify all subscribers
  setState('db', state.db);

  // Auto-redirect returning user: fires whenever members become available
  // while user is still on login screen and not yet logged in.
  // Normalize savedUser against DB keys (handles @ prefix mismatch from old sessions).
  const savedUser = loadSession();
  if (savedUser && state.ui.activeScreen === 'login' && !state.currentUser) {
    const normSaved = savedUser.replace(/^@+/, '').toLowerCase();
    const matchKey  = state.db.members?.[savedUser]
      ? savedUser
      : Object.keys(state.db.members || {}).find(k =>
          k.replace(/^@+/, '').toLowerCase() === normSaved
        );
    if (matchKey) {
      loginAs(matchKey, { silent: true });
      return;
    }
  }

  // Auto-logout if current user was banned or ghosted while online
  const _curMember = state.db.members?.[state.currentUser];
  if (state.currentUser && (_curMember?.status === 'banned' || _curMember?.ghost === true)) {
    logout();
    return;
  }

  // Re-render active screen
  tick();

  // Broadcast check
  checkBroadcast();

  // Nav chat bell
  _updateChatNavPip();
}

function _updateChatNavPip() {
  const pip = document.getElementById('nav-chat-pip');
  if (!pip) return;
  const activeScreen = document.querySelector('.screen.active');
  if (activeScreen?.id === 'screen-chat') {
    pip.textContent = ''; pip.classList.add('hidden'); pip.classList.remove('notif-pip--bell'); return;
  }
  // Pool chat: new messages since last seen
  const msgs = state.db.chat?.pool?.messages || {};
  const lastSeen = state.ui.chatLastSeenTs || 0;
  const hasNewPool = Object.values(msgs).some(m => m.type !== 'system' && (m.ts || 0) > lastSeen);
  // DMs: unread messages from others
  const cu = state.currentUser;
  const hasNewDM = !!cu && Object.entries(state.db.chat?.dm || {}).some(([roomKey, room]) =>
    roomKey.includes(cu) &&
    Object.values(room.messages || {}).some(m => m.from !== cu && !m.read)
  );
  const hasNew = hasNewPool || hasNewDM;
  if (hasNew) { pip.textContent = '🔔'; pip.classList.remove('hidden'); pip.classList.add('notif-pip--bell'); }
  else { pip.textContent = ''; pip.classList.add('hidden'); pip.classList.remove('notif-pip--bell'); }
}

// ── Login ─────────────────────────────────────────────────
function _resolveMemberKey(username) {
  if (state.db.members[username]) return username;
  const norm = username.replace(/^@+/, '').toLowerCase();
  return Object.keys(state.db.members || {}).find(
    k => k.replace(/^@+/, '').toLowerCase() === norm
  ) || null;
}

export async function loginAs(username, { silent = false, isNew = false } = {}) {
  let resolvedKey = _resolveMemberKey(username);
  let u = resolvedKey ? state.db.members[resolvedKey] : null;
  if (!u) {
    // Members may still be settling — poll up to 5 s with case-insensitive
    // key resolution. Handles races where Firebase delivers the full snapshot
    // slightly after the first login attempt begins.
    for (let i = 0; i < 25; i++) {
      await new Promise(r => setTimeout(r, 200));
      resolvedKey = _resolveMemberKey(username);
      u = resolvedKey ? state.db.members[resolvedKey] : null;
      if (u) break;
    }
  }
  if (resolvedKey && resolvedKey !== username) username = resolvedKey;
  if (!u) {
    if (!silent) {
      import('./i18n.js?v=20261227a').then(({ t }) => toast(t('loginNotFound') || 'Nutzer nicht gefunden', 'error'));
    }
    return false;
  }

  if (u.status === 'banned') {
    if (!silent) {
      import('./i18n.js?v=20261227a').then(({ t }) => toast(t('loginBanned') || 'Dein Konto wurde gesperrt.', 'error', 5000));
    }
    return false;
  }

  if (u.ghost === true) {
    if (!silent) {
      import('./i18n.js?v=20261227a').then(({ t }) => toast(t('loginBanned') || 'Dein Konto wurde gesperrt.', 'error', 5000));
    }
    return false;
  }

  setState('currentUser', username);

  // Link anonymous Firebase UID → handle+role for RTDB security rules
  writeAuthLink(username, u.role || 'member', u.team_id || null);

  // Track presence: write lastSeen + online flag, start heartbeat
  writeDB(`members/${username}/lastSeen`, Date.now());
  writeDB(`members/${username}/online`, true);
  // Backfill joinedAt for accounts created before this field existed
  if (!u.joinedAt && !u.joined) writeDB(`members/${username}/joinedAt`, Date.now());
  if (window._lastSeenInterval) clearInterval(window._lastSeenInterval);
  window._lastSeenInterval = setInterval(() => {
    if (state.currentUser) writeDB(`members/${state.currentUser}/lastSeen`, Date.now());
  }, 5 * 60 * 1000);

  // Ticket 1: RTDB presence (online count in pool chat header)
  import('./features/presence.js').then(m => m.initPresence(username));

  // Language priority: explicit login-screen selection > DB stored value > 'de'
  const selected = state.userSelectedLang;
  const targetLang = selected || u.lang || 'de';
  if (selected && selected !== u.lang) {
    import('./firebase.js').then(m => m.writeDB(`members/${username}/lang`, selected));
  }
  setState('userSelectedLang', null);
  await setLang(targetLang);
  setState('lang', targetLang);

  // Abort if logout() ran while we were awaiting setLang (concurrent logout/re-login race).
  // Without this check, loginAs would call goScreen('dashboard') + saveSession AFTER
  // logout cleared the session, re-logging the user in unintentionally.
  if (state.currentUser !== username) return false;

  // Show chrome
  const header = ge('app-header');
  const nav    = ge('app-nav');
  if (header) header.classList.remove('hidden');
  if (nav)    nav.classList.remove('hidden');

  // Update header
  updateHeader(username, u);

  // Auto weekly reset (runs silently on first login of each new week)
  _checkAutoWeekReset();

  // Client-side fallback for missed scheduled videos (CF is primary)
  import('./features/posting.js').then(m => m.checkPendingOnBoot());

  // Handle team invite code from URL (?join=CODE)
  _handleTeamJoin(username);

  // Go to dashboard
  goScreen('dashboard');

  // Save session synchronously so loadSession() reflects it immediately
  saveSession(username);

  // New-member setup (group + notifications) — runs here because Firebase is
  // guaranteed to be connected by login time, unlike at registration time
  if (isNew) {
    _setupNewMember(username, u);
  }

  // Show onboarding for first-time users
  import('./features/onboarding.js').then(m => {
    if (m.shouldShowOnboarding(username)) m.startOnboarding(username);
  });

  // Ticket 10: initialise FCM push subscriptions; re-render settings if open
  import('./features/fcm.js').then(m => m.initFcm().then(() => {
    if (document.querySelector('#screen-settings.active')) {
      import('./router.js?v=20261219b').then(r => r.renderActive());
    }
  }));

  return true;
}

// ── New-member setup (runs on first loginAs) ──────────────
function _setupNewMember(key, u) {
  import('./firebase.js').then(({ writeDB: wDB }) => {
    import('./features/notifications.js').then(({ addNotif }) => {
      // Record join timestamp for trust-level calculation
      if (!u.joined_at) wDB(`members/${key}/joined_at`, Date.now());

      // Team/group assignment — use live state (u may be stale from before _handleTeamJoin)
      const liveU  = state.db.members?.[key] || u;
      const teams  = state.db.teams  || {};
      const groups = state.db.groups || {};

      // New team system: auto-assign to smallest verified team with active boss (if no team yet)
      const teamEntries = Object.entries(teams).filter(([tid, t]) =>
        t.status === 'verified' && t.admin_uid && state.db.members?.[t.admin_uid]?.team_id === tid
      );
      if (teamEntries.length > 0 && !liveU.team_id) {
        const memberCount = tid => Object.values(state.db.members || {}).filter(m => m.team_id === tid).length;
        const [bestTid] = teamEntries.reduce((best, cur) =>
          memberCount(cur[0]) < memberCount(best[0]) ? cur : best
        );
        wDB(`members/${key}/team_id`, bestTid);
        if (state.db.members?.[key]) state.db.members[key].team_id = bestTid;
      }

      // Old group assignment (legacy — only if no teams exist)
      const groupEntries = Object.entries(groups);
      if (teamEntries.length === 0 && groupEntries.length > 0 && !liveU.group) {
        const toArr = (v) => Array.isArray(v) ? v : Object.values(v || {});
        const [bestGid, bestG] = groupEntries.reduce((best, [gid, g]) => {
          return toArr(g.members).length < toArr(best[1].members).length ? [gid, g] : best;
        });
        wDB(`members/${key}/group`, bestGid);
        const arr = toArr(bestG.members);
        wDB(`groups/${bestGid}/members`, [...arr, key]);
      }

      // Notify all existing members (active + admin)
      const name = u.name || key;
      Object.entries(state.db.members || {}).forEach(([mKey, m]) => {
        if (mKey === key) return;
        if (m.status === 'inactive' || m.status === 'kicked') return;
        addNotif(mKey, '👋', null, null, { msgKey: 'notifNewMember', params: { name } });
      });

      // Ticket 3: System message "👋 @username ist dem Pool beigetreten"
      import('./features/systemMessages.js?v=20261216').then(m => m.postNewMemberActivity(key));
    });
  });
}

// ── Auto Chat Cleanup (messages > 30 days, once per 24h) ─
function _checkChatCleanup() {
  const lastCleanup = state.db.settings?.lastChatCleanup || 0;
  if (Date.now() - lastCleanup < 86400000) return;

  const cutoff = Date.now() - 30 * 86400000;
  let count = 0;

  Object.entries(state.db.chat?.pool?.messages || {}).forEach(([id, m]) => {
    if ((m.ts || 0) < cutoff) { writeDB(`chat/pool/messages/${id}`, null); count++; }
  });
  Object.entries(state.db.chat?.dm || {}).forEach(([roomKey, room]) => {
    Object.entries(room.messages || {}).forEach(([id, m]) => {
      if ((m.ts || 0) < cutoff) { writeDB(`chat/dm/${roomKey}/messages/${id}`, null); count++; }
    });
  });

  writeDB('settings/lastChatCleanup', Date.now());
  if (count > 0) console.log(`[cleanup] ${count} Nachrichten > 30 Tage gelöscht`);
}

// ── Auto Weekly Reset (Friday 00:00 WIB) ─────────────────
function _checkAutoWeekReset() {
  const lastReset  = state.db.settings?.lastWeeklyReset || 0;
  const lastFriday = getLastFridayWIB();
  if (lastReset >= lastFriday) return;

  const members = state.db.members || {};
  Object.keys(members).forEach(k => writeDB(`members/${k}/weeklyGiven`, 0));
  writeDB('spotlight/currentWeek', null);
  writeDB('settings/lastWeeklyReset', Date.now());
}

// ── Logout ────────────────────────────────────────────────
export function logout() {
  if (state.currentUser) writeDB(`members/${state.currentUser}/online`, false);
  if (window._lastSeenInterval) { clearInterval(window._lastSeenInterval); window._lastSeenInterval = null; }
  import('./features/presence.js').then(m => m.cleanupPresence());
  setState('currentUser', null);
  clearSession(); // synchronous — must run before goScreen so onDBUpdate sees no session
  const header = ge('app-header');
  const nav    = ge('app-nav');
  if (header) header.classList.add('hidden');
  if (nav)    nav.classList.add('hidden');
  goScreen('login');
}

// ── Header update ─────────────────────────────────────────
function updateHeader(username, u) {
  const decoded = fbDec(username);
  const avatar  = ge('header-avatar');
  const name    = ge('header-username');
  if (avatar) {
    if (u?.avatar) {
      avatar.textContent = '';
      avatar.style.cssText = 'background:transparent;padding:0;overflow:hidden';
      avatar.innerHTML = `<img src="${u.avatar}" alt="${(decoded || '?').slice(0,2).toUpperCase()}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block">`;
    } else {
      avatar.textContent = (decoded || '?').slice(0, 2).toUpperCase();
      avatar.innerHTML = '';
      import('./utils.js').then(({ avatarGradient }) => {
        avatar.style.background = avatarGradient(username);
      });
    }
  }
  if (name) name.textContent = decoded;
}

// ── Broadcast banner ──────────────────────────────────────
function checkBroadcast() {
  const settings = state.db.settings || {};
  const banner   = ge('broadcast-banner');
  if (!banner) return;
  if (settings.broadcast && settings.broadcastActive) {
    banner.textContent = settings.broadcast;
    banner.classList.add('visible');
  } else {
    banner.classList.remove('visible');
  }
}

// ── Tick (periodic render refresh) ───────────────────────
function tick() {
  if (!state.currentUser) return;

  // Always check scheduled videos regardless of UI state
  import('./features/posting.js').then(m => m.checkScheduledVideos());

  // Ticket 6: 24h expire warning
  import('./features/expireWarn.js').then(m => m.checkExpireWarnings());

  // Ticket 7: Saturday re-engagement touch (10:00 WIB, in-app only)
  import('./features/weeklyTouch.js').then(m => m.checkWeeklyTouch());

  // Ticket 8: update Meine Videos back-support pip
  import('./screens/myvideos.js').then(m => m.updateMeinePip?.(state.currentUser));

  const activeScreen = document.querySelector('.screen.active');

  // Chat screen bypasses all guards — chat.js handles focused-input and scroll
  // position internally, so it's always safe to re-render it on new data.
  if (activeScreen?.id === 'screen-chat') {
    import('./router.js?v=20261219b').then(m => m.renderActive({ debounce: true }));
    return;
  }

  // For all other screens: apply guards that prevent disruptive re-renders
  const ae = document.activeElement;
  if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) return;
  if (document.querySelector('.modal.active, [role="dialog"]:not([hidden])')) return;
  if (document.querySelector('.faq-item--open')) return;
  if (activeScreen?.id === 'screen-settings') return;
  if (Date.now() - (window._lastScrollTime || 0) < 5000) return;
  import('./router.js?v=20261219b').then(m => m.renderActive({ debounce: true }));
}

// Track scroll activity to guard tick()
document.addEventListener('scroll', () => { window._lastScrollTime = Date.now(); },
  { passive: true, capture: true });

// Service Worker intentionally not registered — index.html nuke script
// deregisters any existing SW so JS is always served fresh from the network.

// ── Team invite code join ─────────────────────────────────
function _handleTeamJoin(username) {
  try {
    const params = new URLSearchParams(location.search);
    const code   = params.get('join');
    if (!code) return;
    // Remove param from URL without reload
    const url = new URL(location.href);
    url.searchParams.delete('join');
    history.replaceState({}, '', url.toString());

    const teams = state.db.teams || {};
    const entry = Object.entries(teams).find(([, t]) => t.invite_code === code);
    if (!entry) { toast('⚠️ Einladungscode nicht gefunden', 'error', 3000); return; }
    const [teamId, team] = entry;

    const u = state.db.members?.[username];
    if (u?.team_id === teamId) { toast(`Du bist bereits in Team "${team.name}"`, 'info', 2500); return; }
    if (u?.role === 'admin')   { toast('Super-Admins können keinem Team beitreten', 'info', 2500); return; }

    writeDB(`members/${username}/team_id`, teamId);
    if (state.db.members?.[username]) state.db.members[username].team_id = teamId;
    toast(`✅ Team "${team.name}" beigetreten!`, 'success', 3000);
  } catch (_) {}
}

// ── Expose globals needed by firebase callbacks ───────────
window._nova = { loginAs, logout, state, saveDB };

// ── Start ─────────────────────────────────────────────────
boot().catch(err => console.error('[nova] boot failed:', err));
