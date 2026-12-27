/* ═══════════════════════════════════════════════════════
   NOVA Support Pool — Firebase Init & Sync Layer
   ═══════════════════════════════════════════════════════ */

import { debounce } from './utils.js';
import { toast } from './components/toast.js';

const FIREBASE_CONFIG = {
  apiKey:            "AIzaSyAwtRKoqHRpdwjXbtTUmUAuadgJIgkyleQ",
  authDomain:        "support-pool.firebaseapp.com",
  databaseURL:       "https://support-pool-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId:         "support-pool",
  storageBucket:     "support-pool.firebasestorage.app",
  messagingSenderId: "620989491854",
  appId:             "1:620989491854:web:ab99c2cb7864e63a98f7df"
};

const DB_PATHS = ['members', 'videos', 'messages', 'settings', 'groups', 'chat', 'archivedStats', 'spotlight', 'adminFriends', 'teams', 'teamApplications'];

// Set at runtime: 'sp6' if data lives under /sp6/, '' for database root
let _base = 'sp6';

let _db              = null;
let _fns             = null;
let _dbRef           = null;
let _onUpdate        = null;
let _partialData     = {};
let _usingIndividual = false;

export function initFirebase(onUpdate) {
  _onUpdate = onUpdate;

  let app;
  try { app = firebase.initializeApp(FIREBASE_CONFIG); }
  catch (e) { app = firebase.app(); }

  try {
    _db  = firebase.database(app);
    _fns = firebase.app().functions('asia-southeast1'); // region must match Cloud Functions region
  } catch (e) {
    console.error('[firebase] SDK init failed:', e.message);
    return Promise.resolve();
  }

  // iOS Safari kills the WebSocket when the tab goes to the background.
  // goOnline() forces the SDK to re-establish the connection on return.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && _db) _db.goOnline();
  });

  const authReady = _signInAnonymously(app);
  return new Promise(resolve => {
    authReady.then(() => _autoConnect(resolve));
  });
}

// Try /sp6/ and root in PARALLEL — first path that returns members wins.
// Hard 7 s deadline ensures resolve() is called even on slow connections.
// Late-arriving data (after deadline) is still accepted: _dbRef being null
// after the deadline signals "setup not done yet", so accept() proceeds.
function _autoConnect(resolve) {
  let resolved = false;

  const accept = (val, base) => {
    // After the hard deadline, resolved=true but _dbRef=null — still process data.
    // Once a valid ref is set up, ignore any second accept() call (redundant path).
    if (resolved && _dbRef) return;
    const firstTime = !resolved;
    resolved = true;
    _base  = base;
    _dbRef = _db.ref(base || '/');
    _dbRef.on('value',
      s  => { if (!_usingIndividual && _onUpdate) _onUpdate(s.val() || {}); },
      () => { _usingIndividual = true; _subscribeIndividualPaths(); }
    );
    if (_onUpdate) _onUpdate(val);
    if (firstTime) resolve();
  };

  const tryPath = (base) => {
    _db.ref(base || '/').once('value')
      .then(snap => {
        const val = snap.val();
        if (val && val.members && Object.keys(val.members).length > 0) {
          accept(val, base);
        }
      })
      .catch(() => {}); // PERMISSION_DENIED or network error — silently skip
  };

  tryPath('sp6');
  tryPath('');  // database root (legacy layout)

  // Unblock main.js boot early; accept() still fires when once() resolves later.
  setTimeout(() => { if (!resolved) resolve(); }, 7000);
}

// ── Anonymous Auth ────────────────────────────────────────
let _authUser = null;
export function getAuthUser() { return _authUser; }

function _signInAnonymously(app) {
  return new Promise(resolve => {
    try {
      const auth = firebase.auth(app);
      const unsub = auth.onAuthStateChanged(user => {
        unsub();
        if (user) { _authUser = user; resolve(); return; }
        auth.signInAnonymously()
          .then(cred => { _authUser = cred.user || cred; resolve(); })
          .catch(err => {
            console.warn('[firebase] anon auth failed (' + err.code + ')');
            toast('⚠️ Auth-Fehler: ' + err.code, 'error', 8000);
            resolve();
          });
      });
    } catch (e) {
      console.warn('[firebase] auth unavailable:', e.message);
      resolve();
    }
  });
}

// ── Fallback: individual path listeners ───────────────────
function _subscribeIndividualPaths() {
  if (!_db) return;
  _partialData = {};
  const pfx = _base ? _base + '/' : '';
  // Only call _onUpdate once 'members' has resolved — prevents early partial
  // updates (before members path fires) from replacing state.db.members with
  // an incomplete set, which causes loginAs to fail for members not yet in
  // the partial snapshot.
  DB_PATHS.forEach(path => {
    _db.ref(pfx + path).on('value', snap => {
      _partialData[path] = snap.val() || {};
      if (_partialData.members && _onUpdate) _onUpdate({ ..._partialData });
    }, err => {
      console.error('[firebase]', pfx + path, 'blocked:', err.code || err.message);
    });
  });
}

// ── Write (debounced) ─────────────────────────────────────
const _pendingWrites = new Map();

export function writeDB(path, value) {
  _pendingWrites.set(path, value);
  _flush();
}

/** Flush pending writes immediately (bypasses debounce). */
export function flushDB() {
  _flush.flush ? _flush.flush() : _flush();
}

/** Write a single path directly without joining the debounced batch. Returns a Promise. */
export function writeDBDirect(path, value) {
  if (!_db) return Promise.resolve();
  const pfx  = _base ? _base + '/' : '';
  return _db.ref(pfx + path).set(value);
}

/** Update authLinks for current user and return a Promise (resolves after Firebase confirms). */
export function promoteToTeamAdmin(teamId) {
  if (!_db || !_authUser?.uid) return Promise.reject(new Error('no auth'));
  const uid = _authUser.uid;
  return _db.ref('authLinks/' + uid).once('value').then(snap => {
    const cur = snap.val() || {};
    return _db.ref('authLinks/' + uid).update({ role: 'team_admin', team_id: teamId, updated_at: Date.now() });
  });
}

// Returns a snapshot of all queued-but-not-yet-sent writes.
// Used by onDBUpdate to re-apply optimistic state after Firebase replaces state.db.
export function getPendingPaths() {
  const out = {};
  _pendingWrites.forEach((val, path) => { out[path] = val; });
  return out;
}

const _flush = debounce(() => {
  if (!_db || !_pendingWrites.size) return;
  const updates = {};
  _pendingWrites.forEach((val, path) => { updates[path] = val; });
  _pendingWrites.clear();
  _db.ref(_base || '/').update(updates)
    .catch(err => {
      const code = err.code || err.message || 'unknown';
      console.error('[firebase] write error:', code);
      toast('⚠️ Speicherfehler: ' + code, 'error', 8000);
      if (err.code === 'PERMISSION_DENIED') {
        const app = firebase.app();
        firebase.auth(app).signInAnonymously()
          .then(cred => { _authUser = cred.user || cred; return _db.ref(_base || '/').update(updates); })
          .then(() => toast('✅ Erneut gespeichert', 'success', 3000))
          .catch(e2 => {
            console.error('[firebase] retry write failed:', e2.code);
            toast('❌ Retry fehlgeschlagen: ' + e2.code, 'error', 8000);
          });
      }
    });
}, 300);

// ── Full save ─────────────────────────────────────────────
export function saveDB(data) {
  if (!_db) return;
  _db.ref(_base || '/').set(data)
    .catch(err => console.error('[firebase] save error:', err));
}

// ── Call Firebase Function ────────────────────────────────
export async function callFn(name, payload) {
  if (!_fns) throw new Error('Firebase not initialized');
  const fn = _fns.httpsCallable(name);
  const res = await fn(payload);
  return res.data;
}

// ── Read once ─────────────────────────────────────────────
export async function readOnce(path) {
  if (!_db) return null;
  const pfx = _base ? _base + '/' : '';
  const snap = await _db.ref(pfx + path).once('value');
  return snap.val();
}

// ── Accessors for sub-modules ─────────────────────────────
export function getDB()      { return _db; }
export function getDBBase()  { return _base; }

// ── AuthLink: map anonymous Firebase UID → handle+role ───
// Called on every successful login so RTDB rules can verify identity.
export function writeAuthLink(handle, role, teamId) {
  if (!_db || !_authUser?.uid || !handle) return;
  const data = { handle, role: role || 'member', team_id: teamId || null, updated_at: Date.now() };
  _db.ref('authLinks/' + _authUser.uid).set(data).catch(() => {});
}

// ── Presence ──────────────────────────────────────────────
export function setPresence(username, online) {
  if (!_db || !username) return;
  const pfx = _base ? _base + '/' : '';
  const ref  = _db.ref(pfx + 'members/' + username + '/online');
  if (online) {
    ref.set(true);
    ref.onDisconnect().set(false);
  } else {
    ref.set(false);
  }
}
