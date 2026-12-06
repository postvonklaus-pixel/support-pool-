/* ═══════════════════════════════════════════════════════
   NOVA Support Pool — Profile Check Feature
   ═══════════════════════════════════════════════════════ */

import { state }    from '../state.js';
import { t }        from '../i18n.js?v=20261206';
import { esc, fbDec } from '../utils.js';
import { openModal, closeModal } from '../components/modal.js';
import { toast }    from '../components/toast.js';
import { on }       from '../events.js';
import { isVerified, VERIFIED_BADGE } from './verification.js';

let _tab = 'check'; // 'check' | 'story'

export function openProfileCheck() {
  _tab = 'check';
  _renderModal();
}

export function switchTab(tab) {
  _tab = tab || 'check';
  _renderModal();
}

function _renderModal() {
  const cu = state.currentUser;
  if (!cu) return;

  const u      = state.db.members?.[cu] || {};
  const stats  = u.stats || {};
  const given  = stats.given    || 0;
  const recv   = stats.received || 0;
  const bal    = Math.min(given - recv, 20);
  const vids   = u.postsTotal || 0;
  const wGiven = u.weeklyGiven || 0;
  const joined = u.joinedAt || u.joined || Date.now();
  // Calendar-day count: join day = 1, next calendar day = 2, etc.
  const _jd0 = new Date(joined); _jd0.setHours(0,0,0,0);
  const _td0 = new Date(); _td0.setHours(0,0,0,0);
  const memberDays = Math.max(1, Math.floor((_td0 - _jd0) / 86400000) + 1);

  // Active days last 7
  const today   = new Date();
  const supportDays = u.supportDays || [];
  let activeLast7 = 0;
  const checkDays = Math.min(7, memberDays);
  for (let i = 0; i < checkDays; i++) {
    const d = new Date(today); d.setDate(d.getDate() - i);
    const ds = d.toISOString().slice(0, 10);
    if (supportDays.includes(ds)) activeLast7++;
  }

  // Inactivity
  let inactiveDays = 0;
  if (supportDays.length) {
    const lastDay = [...supportDays].sort().reverse()[0];
    inactiveDays = Math.max(0, Math.floor((Date.now() - new Date(lastDay).getTime()) / 86400000));
  } else {
    inactiveDays = memberDays;
  }

  // Score
  const balGood = bal >= 0;
  const hasPin  = !!u.memberPin;
  const hasPush = typeof Notification !== 'undefined' && Notification.permission === 'granted';
  let score = 0;
  if (balGood) score++;
  if (vids > 0) score++;
  if (given >= 10) score++;
  if (wGiven >= 3) score++;
  if (activeLast7 >= 4) score++;

  const verified = isVerified(u);
  const gradient = `linear-gradient(135deg,#7c3aed,#06b6d4)`;
  const profileInit = esc((cu || '?').slice(0, 2).toUpperCase());
  const avatarHeader = `
    <div style="display:flex;align-items:center;gap:14px;margin-bottom:16px;padding:14px;border-radius:14px;background:rgba(124,58,237,0.08);border:1px solid rgba(124,58,237,0.18)">
      <div style="width:52px;height:52px;border-radius:50%;background:${u.avatar ? 'transparent' : gradient};display:flex;align-items:center;justify-content:center;font-size:20px;font-weight:700;color:#fff;flex-shrink:0;border:2px solid rgba(255,255,255,0.15);overflow:hidden">
        ${u.avatar ? `<img src="${esc(u.avatar)}" alt="${profileInit}" style="width:100%;height:100%;object-fit:cover;display:block">` : profileInit}
      </div>
      <div>
        <div style="font-size:15px;font-weight:700;display:flex;align-items:center;gap:6px">
          @${esc(u.name || cu || '')}${verified ? VERIFIED_BADGE : ''}
        </div>
        <div style="font-size:12px;color:var(--text-tertiary);margin-top:2px">NOVA Support Pool</div>
      </div>
    </div>`;

  const tabBar = `
    ${avatarHeader}
    <div style="display:flex;gap:8px;margin-bottom:16px">
      <button class="btn btn--sm ${_tab==='check'?'btn--primary':'btn--ghost'}" data-action="profile:tab" data-tab="check">
        📊 ${t('profCheckTitle') || 'PROFIL-CHECK'}
      </button>
      <button class="btn btn--sm ${_tab==='story'?'btn--primary':'btn--ghost'}" data-action="profile:tab" data-tab="story">
        📱 Story
      </button>
    </div>`;

  const body = _tab === 'check'
    ? tabBar + _buildCheckHTML(cu, u, given, recv, bal, balGood, vids, wGiven, memberDays, activeLast7, inactiveDays, hasPin, hasPush, score, verified)
    : tabBar + _buildStoryHTML(cu, u, given, activeLast7, memberDays);

  openModal({ id: 'profile-check', title: t('profCheckTitle') || 'PROFIL-CHECK', body });
}

function _row(icon, label, good) {
  const tick = good === true ? '✅' : good === false ? '⚠️' : '○';
  return `<div class="list-item" style="padding:10px 0;border-bottom:1px solid var(--border-subtle)">
    <div class="list-item__icon">${icon}</div>
    <div class="list-item__body"><div class="list-item__title">${esc(label)}</div></div>
    <div class="list-item__aside">${tick}</div>
  </div>`;
}

function _buildCheckHTML(cu, u, given, recv, bal, balGood, vids, wGiven, memberDays, activeLast7, inactiveDays, hasPin, hasPush, score, verified) {
  const sumText = score >= 4 ? t('profCheckSumGood') : score >= 2 ? t('profCheckSumOk') : t('profCheckSumBad');
  const sumColor= score >= 4 ? 'var(--success)' : score >= 2 ? 'var(--warning,#f59e0b)' : 'var(--danger)';
  const sinceLabel = (t('profCheckSince') || '{n} Tage im Pool').replace('{n}', memberDays);
  const daysLabel  = (t('profCheckDays')  || '{n} von 7 aktiv').replace('{n}', activeLast7);
  const _todayKey  = new Date().toISOString().slice(0, 10).replace(/-/g, '_');
  const todayCount = u.todayGiven?.[_todayKey] || 0;
  const todayLabel = (t('profCheckToday') || 'Heute: {n}').replace('{n}', todayCount);

  let html = `<div style="font-size:12px;font-weight:600;color:var(--text-tertiary,var(--text-secondary));text-transform:uppercase;letter-spacing:.08em;margin-bottom:8px">${t('profCheckPos') || 'POSITIVES'}</div>`;
  html += _row('💰', `${t('profCheckBal')}: ${balGood ? t('profCheckBalGood') : t('profCheckBalBad')}`, balGood);
  html += _row('📹', `${t('profCheckVids')}: ${vids}`, vids > 0);
  html += _row('🤝', `${t('profCheckGiven')}: ${given}`, given >= 5);
  html += _row('📅', `${t('profCheckWeek')}: ${wGiven}`, wGiven >= 1);
  html += _row('🗓️', sinceLabel, memberDays >= 1);
  html += _row('🔥', daysLabel, activeLast7 >= 4);
  html += _row('⚡', todayLabel, todayCount >= 1);

  html += `<div style="margin:14px 0;border-top:1px solid var(--border-subtle)"></div>`;
  html += `<div style="font-size:12px;font-weight:600;color:var(--text-tertiary,var(--text-secondary));text-transform:uppercase;letter-spacing:.08em;margin-bottom:8px">${t('profCheckOpt') || 'OPTIONAL'}</div>`;
  html += _row('🔒', t('profCheckPin'), hasPin ? true : null);
  html += _row('🔔', t('profCheckPush'), hasPush ? true : null);

  html += `<div style="margin:14px 0;border-top:1px solid var(--border-subtle)"></div>`;
  html += `<div style="font-size:12px;font-weight:600;color:var(--text-tertiary,var(--text-secondary));text-transform:uppercase;letter-spacing:.08em;margin-bottom:8px">${t('profCheckSum') || 'ERGEBNIS'}</div>`;
  html += `<div style="padding:14px;border-radius:12px;background:${sumColor}18;border:1px solid ${sumColor}44;color:${sumColor};font-size:13px;line-height:1.5;margin-bottom:12px">${esc(sumText)}</div>`;

  if (inactiveDays >= 3) {
    const inactText = (t('profCheckInact') || 'Inaktiv seit {n} Tagen').replace('{n}', inactiveDays);
    html += `<div style="padding:12px;border-radius:10px;background:var(--warning,#f59e0b)18;border:1px solid var(--warning,#f59e0b)44;color:var(--warning,#f59e0b);font-size:12px;margin-bottom:12px">${esc(inactText)}</div>`;
  }

  if (verified) {
    html += `<div style="display:flex;align-items:center;gap:8px;padding:12px;border-radius:10px;background:rgba(59,130,246,0.1);border:1px solid rgba(59,130,246,0.3);color:#60a5fa;font-size:13px;font-weight:600;margin-bottom:12px">
      ${VERIFIED_BADGE} Verifiziertes Mitglied · 50+ Videos · 5/7 Tage aktiv
    </div>`;
  }

  html += `<div style="font-size:11px;color:var(--text-secondary);text-align:center;margin-top:8px">${t('profCheckCert') || 'NOVA Support Pool · novapool.official'}</div>`;
  html += `<button class="btn btn--ghost btn--full btn--sm" data-action="profile:check:copy" style="margin-top:12px">📋 ${t('profCheckCopy') || 'Kopieren'}</button>`;

  return html;
}

function _buildStoryHTML(cu, u, given, activeLast7, memberDays) {
  const hint = t('storyHint') || '📱 Bild speichern → TikTok Stories teilen';
  // Draw after modal DOM settles
  setTimeout(() => drawStoryCanvas(), 80);
  return `
    <p style="color:var(--text-secondary);font-size:13px;margin-bottom:16px">${esc(hint)}</p>
    <div style="border-radius:16px;border:1px solid var(--border-subtle);margin-bottom:16px;overflow:hidden">
      <canvas id="pc-story-canvas" width="1080" height="1920" style="width:100%;height:auto;display:block"></canvas>
    </div>
    <button class="btn btn--gold btn--full" data-action="story:save" style="margin-bottom:8px">
      📥 ${t('storySave') || 'Bild speichern'}
    </button>
  `;
}

function _rrect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export async function drawStoryCanvas() {
  const canvas = document.getElementById('pc-story-canvas');
  if (!canvas) return;

  const cu = state.currentUser;
  const u  = state.db.members?.[cu] || {};
  const stats = u.stats || {};
  const given = stats.given || 0;
  const recv  = stats.received || 0;
  const bal   = Math.min(given - recv, 20);
  const joined = u.joinedAt || u.joined || Date.now();
  const _jd2 = new Date(joined); _jd2.setHours(0,0,0,0);
  const _td2 = new Date(); _td2.setHours(0,0,0,0);
  const memberDays = Math.max(1, Math.floor((_td2 - _jd2) / 86400000) + 1);
  const supportDays = u.supportDays || [];
  let activeLast7 = 0;
  const today = new Date();
  const checkDays2 = Math.min(7, memberDays);
  for (let i = 0; i < checkDays2; i++) {
    const d = new Date(today); d.setDate(d.getDate() - i);
    if (supportDays.includes(d.toISOString().slice(0, 10))) activeLast7++;
  }
  const verified = isVerified(u);

  const W = 1080, H = 1920;
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');

  // ── BACKGROUND (black-gold template) ────────────────────────
  await new Promise((resolve) => {
    const img = new Image();
    img.onload = () => { ctx.drawImage(img, 0, 0, W, H); resolve(); };
    img.onerror = () => { ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, W, H); resolve(); };
    img.src = '/assets/story-bg-gold.webp';
  });

  // ── PRELOAD CINZEL (regal serif matching NOVA's font style) ──
  if (!document.getElementById('cinzel-css')) {
    const lnk = document.createElement('link');
    lnk.id = 'cinzel-css';
    lnk.rel = 'stylesheet';
    lnk.href = 'https://fonts.googleapis.com/css2?family=Cinzel:wght@700&display=swap';
    document.head.appendChild(lnk);
  }
  await document.fonts.load('bold 56px Cinzel').catch(() => {});

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // ── AVATAR (cx=540, cy=630, r=182 — slightly smaller to keep template ring visible) ─
  const cx = W / 2, cy = 630, avR = 182;

  // Gold outer rings
  for (const [rr, rw, ra] of [[avR + 10, 4, 0.90], [avR + 26, 1.5, 0.40]]) {
    ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(212,175,55,${ra})`; ctx.lineWidth = rw; ctx.stroke();
  }

  if (u.avatar) {
    // Draw uploaded photo inside clipped circle
    await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        ctx.save();
        ctx.beginPath(); ctx.arc(cx, cy, avR, 0, Math.PI * 2); ctx.clip();
        ctx.drawImage(img, cx - avR, cy - avR, avR * 2, avR * 2);
        ctx.restore();
        resolve();
      };
      img.onerror = () => resolve();
      img.src = u.avatar;
    });
  } else {
    // Gradient sphere with initials
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, avR, 0, Math.PI * 2);
    const avG = ctx.createLinearGradient(cx - avR, cy - avR, cx + avR, cy + avR);
    avG.addColorStop(0, '#a78bfa'); avG.addColorStop(0.5, '#7c3aed'); avG.addColorStop(1, '#2563eb');
    ctx.fillStyle = avG; ctx.fill();
    // 3D sphere shading
    ctx.beginPath(); ctx.arc(cx, cy, avR, 0, Math.PI * 2); ctx.clip();
    const sHi = ctx.createRadialGradient(cx - avR * 0.42, cy - avR * 0.45, 0, cx - avR * 0.42, cy - avR * 0.45, avR * 1.1);
    sHi.addColorStop(0, 'rgba(255,255,255,0.55)'); sHi.addColorStop(0.3, 'rgba(255,255,255,0.18)'); sHi.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sHi; ctx.fillRect(cx - avR, cy - avR, avR * 2, avR * 2);
    ctx.restore();
    // Initials
    ctx.font = 'bold 115px Inter, Arial, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,0.65)'; ctx.shadowBlur = 20;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText((cu || '?').slice(0, 2).toUpperCase(), cx, cy);
    ctx.shadowBlur = 0;
  }

  // Gold border ring drawn on top of photo for clean edge
  ctx.beginPath(); ctx.arc(cx, cy, avR, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(212,175,55,0.75)'; ctx.lineWidth = 4; ctx.stroke();

  // Crown (verified) — template already has one but we reinforce it
  if (verified) {
    ctx.font = '80px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('👑', cx, cy - avR - 48);
  }

  // ── USERNAME — Cinzel serif + golden glow + dark pill anchor ─
  const nameY = cy + avR + 42; // ~854
  const uname = '@' + (u.name || fbDec(cu) || '');
  const nameFontStr = 'bold 56px Cinzel, "Times New Roman", serif';
  ctx.font = nameFontStr;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';

  // Dark pill for readability on the gold globe
  const tw0 = ctx.measureText(uname).width;
  _rrect(ctx, cx - tw0 / 2 - 36, nameY - 32, tw0 + 72, 64, 32);
  ctx.fillStyle = 'rgba(0,0,0,0.42)'; ctx.fill();

  // Creamy gold text with golden glow
  ctx.save();
  ctx.font = nameFontStr;
  ctx.fillStyle = '#FFF8DC';
  ctx.shadowColor = '#D4AF37'; ctx.shadowBlur = 20;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(uname, cx, nameY);
  ctx.restore();

  // Verified tick next to username
  if (verified) {
    ctx.font = nameFontStr;
    const tw = ctx.measureText(uname).width;
    const bx2 = cx + tw / 2 + 38, by2 = nameY;
    ctx.save();
    ctx.shadowColor = 'rgba(59,130,246,0.85)'; ctx.shadowBlur = 12;
    ctx.beginPath(); ctx.arc(bx2, by2, 22, 0, Math.PI * 2);
    ctx.fillStyle = '#3b82f6'; ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(bx2 - 10, by2 + 2); ctx.lineTo(bx2 - 2, by2 + 11); ctx.lineTo(bx2 + 12, by2 - 8); ctx.stroke();
  }

  // ── STAT VALUES (positioned inside template boxes) ───────────
  // Template box centers measured from NOVA_Template_final_komprimiert.webp (1080×1920):
  //   Top-left  (♥  Gegeben):  x=265, y=1215
  //   Top-right (+  Guthaben): x=815, y=1215
  //   Bot-left  (📅 Tage):    x=265, y=1545
  //   Bot-right (🔥 Aktiv):   x=815, y=1545
  const statsData = [
    { v: String(given),                        l: t('given')      || 'Gegeben'  },
    { v: (bal >= 0 ? '+' : '') + String(bal),  l: t('balance')    || 'Guthaben' },
    { v: String(memberDays),                   l: t('streakDays') || 'Tage im Pool' },
    { v: activeLast7 + '/7',                   l: t('storyActive')|| 'Aktiv (7 Tage)' },
  ];
  // Template box centres (measured: 1215/1545 were the bottom edges, centres are ~125px higher)
  const boxCenters = [
    { x: 265, y: 1090 }, { x: 815, y: 1090 },
    { x: 265, y: 1420 }, { x: 815, y: 1420 },
  ];

  statsData.forEach((s, i) => {
    const { x: bcx, y: bcy } = boxCenters[i];

    // Label — upper portion of box, just below the template icon
    ctx.font = '500 28px Inter, Arial, sans-serif';
    ctx.fillStyle = '#CCCCCC';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(s.l, bcx, bcy - 52);

    // Gold value — lower portion of box, visually centred
    ctx.save();
    ctx.font = 'bold 108px Inter, Arial, sans-serif';
    ctx.fillStyle = '#FFD700';
    ctx.shadowColor = 'rgba(212,175,55,0.75)'; ctx.shadowBlur = 24;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(s.v, bcx, bcy + 32);
    ctx.restore();
  });

  // ── FOOTER — metallic gold, clearly above the gold bar in template ─
  ctx.font = '400 26px Inter, Arial, sans-serif';
  ctx.fillStyle = 'rgba(212,175,55,0.72)';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('novapool.official  ·  TikTok Community', W / 2, H - 272);
}

export async function downloadStoryCard() {
  await drawStoryCanvas();
  const canvas = document.getElementById('pc-story-canvas');
  if (!canvas) { toast('Canvas nicht gefunden', 'error'); return; }

  canvas.toBlob(async (blob) => {
    if (!blob) { toast('Fehler beim Erstellen', 'error'); return; }

    // Web Share API with file (iOS 15+, Android Chrome) — opens native share sheet
    if (navigator.canShare) {
      const file = new File([blob], 'nova-story.png', { type: 'image/png' });
      if (navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: 'NOVA Support Pool Story' });
          toast('Teilen-Sheet geöffnet 📱', 'success');
          return;
        } catch (e) {
          if (e.name === 'AbortError') return; // user cancelled — no error needed
        }
      }
    }

    // Fallback: blob-URL download (Desktop / Android ohne Share API)
    const url  = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.download = 'nova-profile-story.png';
    link.href     = url;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast('Story heruntergeladen! 📱', 'success');
  }, 'image/png');
}

// Tab switch
on('profile:tab', (el) => switchTab(el.dataset.tab));

// Story save
on('story:save', () => downloadStoryCard().catch(e => toast('Fehler: ' + e.message, 'error')));

// Copy text summary
on('profile:check:copy', () => {
  const cu = state.currentUser;
  if (!cu) return;
  const u     = state.db.members?.[cu] || {};
  const stats = u.stats || {};
  const given = stats.given || 0;
  const recv  = stats.received || 0;
  const bal   = given - recv;
  const text  = [
    `📊 ${t('profCheckTitle') || 'PROFIL-CHECK'} @${cu}`,
    `💰 ${t('profCheckBal')}: ${bal >= 0 ? '✅' : '⚠️'}`,
    `🤝 ${t('profCheckGiven')}: ${given}`,
    `📅 ${t('profCheckWeek')}: ${u.weeklyGiven || 0}`,
    ``,
    t('profCheckCert') || 'NOVA Support Pool',
  ].join('\n');

  navigator.clipboard?.writeText(text)
    .then(() => toast(t('profCheckCopied') || 'Kopiert! 📋', 'success'))
    .catch(() => toast(text, 'info', 6000));
});
