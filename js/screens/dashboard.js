/* ═══════════════════════════════════════════════════════
   NOVA Support Pool — Dashboard Screen (Bento redesign)
   ═══════════════════════════════════════════════════════ */

import { state }              from '../state.js';
import { t }                  from '../i18n.js?v=20261215g';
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
  friends:  `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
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

// ── Rounded rect helper (Canvas) ─────────────────────────
function _rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

// ── Spotlight-Zertifikat als Canvas generieren & teilen ───
async function _shareCert(spotData) {
  const { winnerName = '', winnerAvatar, supportCount = 0 } = spotData;
  const W = 1080, H = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Background — NOVA Template große Box
  await new Promise(resolve => {
    const img = new Image();
    img.onload = () => { ctx.drawImage(img, 0, 0, W, H); resolve(); };
    img.onerror = () => {
      ctx.fillStyle = '#0a0a0a'; ctx.fillRect(0, 0, W, H); resolve();
    };
    img.src = '/assets/story-bg-nova.webp';
  });

  // Cinzel font
  if (!document.getElementById('cinzel-css')) {
    const lnk = document.createElement('link');
    lnk.id = 'cinzel-css'; lnk.rel = 'stylesheet';
    lnk.href = 'https://fonts.googleapis.com/css2?family=Cinzel:wght@700&display=swap';
    document.head.appendChild(lnk);
  }
  await document.fonts.load('bold 48px Cinzel').catch(() => {});

  const cx = W / 2;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';

  // ── Globus-Kreis = Avatar-Halter (Goldring ist bereits im Template-Bild)
  // Globus-Mittelpunkt im skalierten Template: cx, y≈647; Radius ~155 (innen im Goldring)
  const globeY = 647, globeR = 205;
  if (winnerAvatar) {
    await new Promise(resolve => {
      const img = new Image(); img.crossOrigin = 'anonymous';
      img.onload = () => {
        ctx.save();
        ctx.beginPath(); ctx.arc(cx, globeY, globeR, 0, Math.PI * 2); ctx.clip();
        ctx.drawImage(img, cx - globeR, globeY - globeR, globeR * 2, globeR * 2);
        ctx.restore(); resolve();
      };
      img.onerror = () => resolve();
      img.src = winnerAvatar;
    });
  } else {
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, globeY, globeR, 0, Math.PI * 2);
    const avG = ctx.createLinearGradient(cx - globeR, globeY - globeR, cx + globeR, globeY + globeR);
    avG.addColorStop(0, '#a78bfa'); avG.addColorStop(0.5, '#7c3aed'); avG.addColorStop(1, '#2563eb');
    ctx.fillStyle = avG; ctx.fill(); ctx.restore();
    ctx.font = 'bold 100px Inter, Arial, sans-serif';
    ctx.fillStyle = '#fff';
    ctx.fillText((winnerName || '?').slice(0, 2).toUpperCase(), cx, globeY);
  }

  // Gold ring around avatar
  ctx.save();
  { const rg = ctx.createLinearGradient(cx - globeR, globeY - globeR, cx + globeR, globeY + globeR);
    rg.addColorStop(0,    '#FFE578');
    rg.addColorStop(0.4,  '#D4AF37');
    rg.addColorStop(0.75, '#B8860B');
    rg.addColorStop(1,    '#D4AF37');
    ctx.beginPath(); ctx.arc(cx, globeY, globeR, 0, Math.PI * 2);
    ctx.strokeStyle = rg; ctx.lineWidth = 5.5;
    ctx.shadowColor = 'rgba(212,175,55,0.55)'; ctx.shadowBlur = 14;
    ctx.stroke(); }
  ctx.restore();

  // ── Box layout: centered within inner frame ──────────────────────────
  const bY = 826, bH = 748;         // outer box reference (avatar/footer positioning)
  const innerTop = 870;              // nova frame inner top: 800+70px border
  const innerBot = 1591;             // nova frame inner bottom: 1661-70px border

  // ── @Username Pill measurement ───────────────────────────────────────
  const uname = '@' + winnerName;
  ctx.font = 'bold 44px Cinzel, "Times New Roman", serif';
  const uW = Math.min(ctx.measureText(uname).width + 64, W - 100);
  const pX = cx - uW / 2;
  const pH = 68;

  // ── Block height from fixed visual heights + gaps ─────────────────────
  const hTitle = 28, hTrophy = 96, hLine = 2, hNumber = 192, hLabel = 36, hSub = 18;
  const g1 = 28, g2 = 22, g3 = 26, g4 = 30, g5 = 24, g6 = 20;
  const blockH = pH + g1 + hTitle + g2 + hTrophy + g3 + hLine + g4 + hNumber + g5 + hLabel + g6 + hSub;
  let cur = innerTop + ((innerBot - innerTop) - blockH) / 2 - 10; // −10 optical upward shift

  // ── Pill ─────────────────────────────────────────────────────────────
  ctx.save();
  _rr(ctx, pX, cur, uW, pH, 30);
  ctx.fillStyle = 'rgba(3,2,1,0.85)'; ctx.fill();
  ctx.strokeStyle = 'rgba(212,175,55,0.75)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.restore();
  ctx.save();
  ctx.font = 'bold 44px Cinzel, "Times New Roman", serif';
  ctx.fillStyle = '#FFFFFF';
  ctx.shadowColor = '#D4AF37'; ctx.shadowBlur = 12;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(uname, cx, cur + pH / 2);
  ctx.restore();
  cur += pH + g1;

  // ── Award title ───────────────────────────────────────────────────────
  ctx.save();
  ctx.font = 'bold 36px Inter, Arial, sans-serif';
  ctx.fillStyle = '#D4AF37';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(t('certAwardTitle') || 'COMMUNITY AWARD DER WOCHE', cx, cur + hTitle / 2);
  ctx.restore();
  cur += hTitle + g2;

  // ── Trophy (larger, more prominent) ──────────────────────────────────
  ctx.save();
  ctx.font = '110px serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('🏆', cx, cur + hTrophy / 2);
  ctx.restore();
  cur += hTrophy + g3;

  // ── Divider (40% inner width) ─────────────────────────────────────────
  ctx.save();
  const lineY = cur + 1;
  const linG = ctx.createLinearGradient(cx - 160, 0, cx + 160, 0);
  linG.addColorStop(0, 'rgba(212,175,55,0)'); linG.addColorStop(0.3, 'rgba(212,175,55,0.60)');
  linG.addColorStop(0.7, 'rgba(212,175,55,0.60)'); linG.addColorStop(1, 'rgba(212,175,55,0)');
  ctx.strokeStyle = linG; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(cx - 160, lineY); ctx.lineTo(cx + 160, lineY); ctx.stroke();
  ctx.restore();
  cur += hLine + g4;

  // ── Number — hero element, larger + golden glow ───────────────────────
  ctx.save();
  ctx.font = 'bold 260px Inter, Arial, sans-serif';
  ctx.fillStyle = '#FFFFFF';
  ctx.shadowColor = 'rgba(212,175,55,0.75)'; ctx.shadowBlur = 48;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(supportCount), cx, cur + hNumber / 2);
  ctx.restore();
  cur += hNumber + g5;

  // ── "Community-Supports · 7 Tage" ────────────────────────────────────
  ctx.save();
  ctx.font = '700 48px Inter, Arial, sans-serif';
  ctx.fillStyle = '#D4AF37';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(t('certSupports') || 'Community-Supports · 7 Tage', cx, cur + hLabel / 2);
  ctx.restore();
  cur += hLabel + g6;

  // ── "ausgewählt von der NOVA Community" ──────────────────────────────
  ctx.save();
  ctx.font = '400 24px Inter, Arial, sans-serif';
  ctx.fillStyle = 'rgba(230,230,230,0.70)';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(t('certSelected') || 'ausgewählt von der NOVA Community', cx, cur + hSub / 2);
  ctx.restore();

  // ── Zweizeiler unterhalb des Zertifikats ────────────────
  ctx.save();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.75)'; ctx.shadowBlur = 14;
  ctx.font = '400 36px Inter, Arial, sans-serif';
  ctx.fillStyle = '#E8E8E8';
  ctx.fillText(t('certCaptionL1') || 'Mein Spotlight-Moment der Woche.', cx, 1685);
  ctx.font = 'italic 500 32px Inter, Arial, sans-serif';
  ctx.fillStyle = '#D4AF37';
  ctx.fillText((t('certCaptionL2') || 'Danke an alle, die supported haben.').replace(/\s*👀\s*$/, '').trim(), cx, 1760);
  ctx.restore();

  // ── Preview-Overlay anzeigen, dann erst teilen ───────────────────────────
  canvas.toBlob(async (blob) => {
    if (!blob) {
      import('../components/toast.js').then(({ toast }) => toast('Fehler beim Erstellen', 'error'));
      return;
    }
    const previewUrl = URL.createObjectURL(blob);

    const ov = document.createElement('div');
    ov.style.cssText = [
      'position:fixed', 'inset:0', 'z-index:9000',
      'background:rgba(0,0,0,0.93)',
      'display:flex', 'flex-direction:column',
      'align-items:center', 'justify-content:flex-end',
      'padding-bottom:env(safe-area-inset-bottom,0px)',
    ].join(';');
    ov.innerHTML = `
      <img src="${previewUrl}"
        style="width:100%;max-height:72vh;object-fit:contain;display:block;border-radius:0">
      <div style="display:flex;gap:12px;padding:14px 20px;width:100%;max-width:480px;box-sizing:border-box">
        <button id="_cert-share-btn"
          style="flex:1;padding:14px;background:linear-gradient(135deg,#c9922a,#f0d060);color:#1a1000;font-weight:800;font-size:16px;border:none;border-radius:14px;cursor:pointer">
          🚀 ${t('certShareBtn') || 'Jetzt teilen'}
        </button>
        <button id="_cert-close-btn"
          style="padding:14px 18px;background:rgba(255,255,255,0.10);color:#fff;font-size:16px;border:1px solid rgba(255,255,255,0.20);border-radius:14px;cursor:pointer">
          ✕
        </button>
      </div>`;
    document.body.appendChild(ov);

    const cleanup = () => { ov.remove(); setTimeout(() => URL.revokeObjectURL(previewUrl), 2000); };

    document.getElementById('_cert-close-btn').addEventListener('click', cleanup);
    document.getElementById('_cert-share-btn').addEventListener('click', async () => {
      const file = new File([blob], 'nova-spotlight.png', { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: '🏆 NOVA Spotlight' });
          import('../components/toast.js').then(({ toast }) => toast(t('certSaved') || '🏆 Gespeichert!', 'success'));
        }
        catch (e) { if (e.name !== 'AbortError') console.warn(e); }
      } else {
        const a = document.createElement('a');
        a.download = 'nova-spotlight-cert.png'; a.href = previewUrl;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        import('../components/toast.js').then(({ toast }) => toast(t('certSaved') || '🏆 Gespeichert!', 'success'));
      }
      cleanup();
    });
  }, 'image/png');
}

// ── NOVA Story als Canvas generieren & teilen ─────────────
async function _shareStory(spotData) {
  const { winnerName = '', winnerAvatar, supportCount = 0 } = spotData;
  const W = 1080, H = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Background — Story Template
  await new Promise(resolve => {
    const img = new Image();
    img.onload = () => { ctx.drawImage(img, 0, 0, W, H); resolve(); };
    img.onerror = () => { ctx.fillStyle = '#0a0a0a'; ctx.fillRect(0, 0, W, H); resolve(); };
    img.src = '/assets/story-bg-spot.webp';
  });

  if (!document.getElementById('cinzel-css')) {
    const lnk = document.createElement('link');
    lnk.id = 'cinzel-css'; lnk.rel = 'stylesheet';
    lnk.href = 'https://fonts.googleapis.com/css2?family=Cinzel:wght@700&display=swap';
    document.head.appendChild(lnk);
  }
  await document.fonts.load('bold 48px Cinzel').catch(() => {});

  const cx = W / 2;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';

  // ── Avatar auf Template-Globus ────────────────────────────
  const globeY = 510, globeR = 180;
  if (winnerAvatar) {
    await new Promise(resolve => {
      const img = new Image(); img.crossOrigin = 'anonymous';
      img.onload = () => {
        ctx.save();
        ctx.beginPath(); ctx.arc(cx, globeY, globeR, 0, Math.PI * 2); ctx.clip();
        ctx.drawImage(img, cx - globeR, globeY - globeR, globeR * 2, globeR * 2);
        ctx.restore(); resolve();
      };
      img.onerror = () => resolve();
      img.src = winnerAvatar;
    });
  } else {
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, globeY, globeR, 0, Math.PI * 2);
    const avG = ctx.createLinearGradient(cx - globeR, globeY - globeR, cx + globeR, globeY + globeR);
    avG.addColorStop(0, '#a78bfa'); avG.addColorStop(0.5, '#7c3aed'); avG.addColorStop(1, '#2563eb');
    ctx.fillStyle = avG; ctx.fill(); ctx.restore();
    ctx.font = 'bold 90px Inter, Arial, sans-serif';
    ctx.fillStyle = '#fff';
    ctx.fillText((winnerName || '?').slice(0, 2).toUpperCase(), cx, globeY);
  }

  // Gold ring around avatar
  ctx.save();
  { const rg = ctx.createLinearGradient(cx - globeR, globeY - globeR, cx + globeR, globeY + globeR);
    rg.addColorStop(0,    '#FFE578');
    rg.addColorStop(0.4,  '#D4AF37');
    rg.addColorStop(0.75, '#B8860B');
    rg.addColorStop(1,    '#D4AF37');
    ctx.beginPath(); ctx.arc(cx, globeY, globeR, 0, Math.PI * 2);
    ctx.strokeStyle = rg; ctx.lineWidth = 5.5;
    ctx.shadowColor = 'rgba(212,175,55,0.55)'; ctx.shadowBlur = 14;
    ctx.stroke(); }
  ctx.restore();

  // ── @Gewinner-Pille (zwischen Avatar-Unterkante y≈690 und Boxen y=800) ──
  {
    const pillY = 752;
    const pillStr = '@' + winnerName;
    const pillFont = 'bold 48px Cinzel, "Times New Roman", serif';
    ctx.font = pillFont;
    const tw = ctx.measureText(pillStr).width;
    const pH2 = 72, pPad2 = 32;
    const pW2 = Math.min(tw + pPad2 * 2, W - 100);
    const pX2 = cx - pW2 / 2, pTop2 = pillY - pH2 / 2;
    const pr2 = pH2 / 2;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pX2 + pr2, pTop2);
    ctx.lineTo(pX2 + pW2 - pr2, pTop2);
    ctx.arcTo(pX2 + pW2, pTop2, pX2 + pW2, pTop2 + pr2, pr2);
    ctx.lineTo(pX2 + pW2, pTop2 + pH2 - pr2);
    ctx.arcTo(pX2 + pW2, pTop2 + pH2, pX2 + pW2 - pr2, pTop2 + pH2, pr2);
    ctx.lineTo(pX2 + pr2, pTop2 + pH2);
    ctx.arcTo(pX2, pTop2 + pH2, pX2, pTop2 + pH2 - pr2, pr2);
    ctx.lineTo(pX2, pTop2 + pr2);
    ctx.arcTo(pX2, pTop2, pX2 + pr2, pTop2, pr2);
    ctx.closePath();
    ctx.fillStyle = 'rgba(10,8,0,0.72)'; ctx.fill();
    ctx.strokeStyle = '#D4AF37'; ctx.lineWidth = 2; ctx.stroke();
    ctx.font = pillFont;
    ctx.fillStyle = '#D4AF37';
    ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 8;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(pillStr, cx, pillY);
    ctx.restore();
  }

  // ── Wochendaten ───────────────────────────────────────────
  const now = new Date(spotData.calculatedAt || Date.now());
  const dow = now.getDay() || 7;
  const mon = new Date(now); mon.setDate(now.getDate() - dow + 1);
  const sun = new Date(mon); sun.setDate(mon.getDate() + 6);
  const fmt = d => d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
  const dateStr = `${fmt(mon)} – ${fmt(sun)}`;
  const wkD = new Date(now); wkD.setHours(0, 0, 0, 0);
  wkD.setDate(wkD.getDate() + 4 - (wkD.getDay() || 7));
  const weekNum = Math.ceil((((wkD - new Date(wkD.getFullYear(), 0, 1)) / 86400000) + 1) / 7);

  // ── 4 Boxen (2×2 Raster) ─────────────────────────────────
  // Koordinaten: empirisch aus Template-Bild geschätzt (1080×1920)
  const boxes = [
    { x: 40, y: 800, w: 470, h: 403 },  // top-left  ❤️
    { x: 570, y: 800, w: 470, h: 403 }, // top-right  +
    { x: 40, y: 1258, w: 470, h: 403 }, // bottom-left 📅
    { x: 570, y: 1258, w: 470, h: 403 },// bottom-right 🔥
  ];

  const drawBox = (box, big, bigFont, bigColor, small, smallColor, labelSize = 26, bigFrac = 0.42, smFrac = 0.68, ltrSpc = '0px') => {
    const bx = box.x + box.w / 2;
    const bigY  = box.y + box.h * bigFrac;
    const smY   = box.y + box.h * smFrac;
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = bigFont;
    ctx.fillStyle = bigColor;
    ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 12;
    ctx.fillText(big, bx, bigY);
    ctx.restore();
    if (small) {
      const parts = small.split(' · ');
      ctx.save();
      ctx.textBaseline = 'middle';
      ctx.letterSpacing = ltrSpc;
      ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 8;
      // Manuelles Zentrieren via measureText — umgeht iOS-Safari-Bug bei
      // textAlign='center' + letterSpacing
      ctx.textAlign = 'left';
      if (parts.length > 1) {
        ctx.font = `700 ${labelSize}px Inter, Arial, sans-serif`;
        ctx.fillStyle = smallColor || '#D4AF37';
        const tw0 = ctx.measureText(parts[0]).width;
        ctx.fillText(parts[0], bx - tw0 / 2, smY - labelSize * 0.65);
        ctx.font = `700 ${Math.round(labelSize * 0.78)}px Inter, Arial, sans-serif`;
        ctx.fillStyle = (smallColor || '#D4AF37') + 'BB';
        const str2 = '· ' + parts.slice(1).join(' · ');
        const tw1 = ctx.measureText(str2).width;
        ctx.fillText(str2, bx - tw1 / 2, smY + labelSize * 0.65);
      } else {
        ctx.font = `700 ${labelSize}px Inter, Arial, sans-serif`;
        ctx.fillStyle = smallColor || '#D4AF37';
        const tw = ctx.measureText(small).width;
        ctx.fillText(small, bx - tw / 2, smY);
      }
      ctx.letterSpacing = '0px';
      ctx.restore();
    }
  };

  // Box 1 ❤️ — Support-Anzahl: Creme-Weiß, Caps-Subtitle
  drawBox(boxes[0], String(supportCount), 'bold 110px Inter, Arial, sans-serif', '#F5F0E6',
    (t('certSupports') || 'Community-Supports · 7 Tage').toUpperCase(), '#D4AF37', 26, 0.42, 0.68);

  // Box 2 + — Gewinner-Award (Name ist jetzt in der Pille oben)
  drawBox(boxes[1], '👑', '64px serif', '#D4AF37',
    (t('storyWinnerLabel') || 'Gewinner der Woche').toUpperCase(), '#D4AF37', 26, 0.34, 0.60);

  // Box 3 📅 — Woche: "KW" kleiner, Zahl dominiert
  {
    const box = boxes[2];
    const bx  = box.x + box.w / 2;
    const bigY = box.y + box.h * 0.34;
    const smY  = box.y + box.h * 0.60;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 12;
    ctx.fillStyle = '#D4AF37'; ctx.textBaseline = 'middle';
    const numFont = 'bold 76px Cinzel, serif';
    const kwFont  = 'bold 38px Cinzel, serif';
    ctx.font = numFont;
    const numW = ctx.measureText(String(weekNum)).width;
    ctx.font = kwFont;
    const kwW  = ctx.measureText('KW').width;
    const totalW = kwW + 10 + numW;
    const sx = bx - totalW / 2;
    ctx.textAlign = 'left';
    ctx.font = kwFont; ctx.fillText('KW', sx, bigY);
    ctx.font = numFont; ctx.fillText(String(weekNum), sx + kwW + 10, bigY);
    ctx.restore();
    ctx.save();
    ctx.font = '700 26px Inter, Arial, sans-serif';
    ctx.fillStyle = '#CCCCCC'; ctx.letterSpacing = '2px';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 8;
    ctx.fillText(dateStr, bx, smY);
    ctx.letterSpacing = '0px';
    ctx.restore();
  }

  // Box 4 🔥 — Award: Pokal etwas kleiner, Caps-Subtitle auf Goldhöhe
  drawBox(boxes[3], '🏆', '70px serif', '#D4AF37',
    (t('spotlightCert') || 'VIDEO DER WOCHE').toUpperCase(), '#D4AF37', 26, 0.34, 0.60, '3px');

  // ── Goldene Trennlinie (zwischen oben und unten, Mitte y≈1231) ──
  {
    ctx.save();
    const midY = 1231;
    const lg = ctx.createLinearGradient(40, 0, 1040, 0);
    lg.addColorStop(0,    'rgba(212,175,55,0)');
    lg.addColorStop(0.06, 'rgba(212,175,55,1)');
    lg.addColorStop(0.94, 'rgba(212,175,55,1)');
    lg.addColorStop(1,    'rgba(212,175,55,0)');
    ctx.strokeStyle = lg; ctx.lineWidth = 5;
    ctx.shadowColor = '#D4AF37'; ctx.shadowBlur = 24;
    ctx.beginPath(); ctx.moveTo(40, midY); ctx.lineTo(1040, midY); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(40, midY); ctx.lineTo(1040, midY); ctx.stroke(); // 2× für Leuchte
    ctx.font = '52px serif'; ctx.fillStyle = '#D4AF37';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.shadowColor = '#D4AF37'; ctx.shadowBlur = 20;
    ctx.fillText('✦', 540, midY);
    ctx.restore();
  }

  // ── Zweizeiler unterhalb der Boxen ───────────────────────
  ctx.save();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.75)'; ctx.shadowBlur = 14;
  ctx.font = '400 36px Inter, Arial, sans-serif';
  ctx.fillStyle = '#E8E8E8';
  ctx.fillText(t('storyCaptionL1') || 'Meine Creator-Woche im Überblick.', cx, 1770);
  ctx.font = 'italic 500 32px Inter, Arial, sans-serif';
  ctx.fillStyle = '#D4AF37';
  const _l2 = (t('storyCaptionL2') || 'Wie läuft es bei euch gerade?').replace(/\s*👀\s*$/, '').trim();
  ctx.fillText(_l2, cx, 1838);
  ctx.restore();

  // ── Preview-Overlay & Teilen ──────────────────────────────
  canvas.toBlob(async (blob) => {
    if (!blob) {
      import('../components/toast.js').then(({ toast }) => toast('Fehler beim Erstellen', 'error'));
      return;
    }
    const previewUrl = URL.createObjectURL(blob);
    const ov = document.createElement('div');
    ov.style.cssText = [
      'position:fixed', 'inset:0', 'z-index:9000',
      'background:rgba(0,0,0,0.93)',
      'display:flex', 'flex-direction:column',
      'align-items:center', 'justify-content:flex-end',
      'padding-bottom:env(safe-area-inset-bottom,0px)',
    ].join(';');
    ov.innerHTML = `
      <img src="${previewUrl}"
        style="width:100%;max-height:72vh;object-fit:contain;display:block;border-radius:0">
      <div style="display:flex;gap:12px;padding:14px 20px;width:100%;max-width:480px;box-sizing:border-box">
        <button id="_story-share-btn"
          style="flex:1;padding:14px;background:linear-gradient(135deg,#c9922a,#f0d060);color:#1a1000;font-weight:800;font-size:16px;border:none;border-radius:14px;cursor:pointer">
          🚀 ${t('certShareBtn') || 'Jetzt teilen'}
        </button>
        <button id="_story-close-btn"
          style="padding:14px 18px;background:rgba(255,255,255,0.10);color:#fff;font-size:16px;border:1px solid rgba(255,255,255,0.20);border-radius:14px;cursor:pointer">
          ✕
        </button>
      </div>`;
    document.body.appendChild(ov);
    const cleanup = () => { ov.remove(); setTimeout(() => URL.revokeObjectURL(previewUrl), 2000); };
    document.getElementById('_story-close-btn').addEventListener('click', cleanup);
    document.getElementById('_story-share-btn').addEventListener('click', async () => {
      const file = new File([blob], 'nova-story.png', { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: '🏆 NOVA Story' });
          import('../components/toast.js').then(({ toast }) => toast(t('certSaved') || '🏆 Gespeichert!', 'success'));
        } catch (e) { if (e.name !== 'AbortError') console.warn(e); }
      } else {
        const a = document.createElement('a');
        a.download = 'nova-story.png'; a.href = previewUrl;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        import('../components/toast.js').then(({ toast }) => toast(t('certSaved') || '🏆 Gespeichert!', 'success'));
      }
      cleanup();
    });
  }, 'image/png');
}

// ── Persönliche Profil-Story generieren & teilen ──────────
async function _shareProfileStory() {
  const cu = state.currentUser;
  const u = state.db.members?.[cu] || {};
  const stats = u.stats || {};
  const given = stats.given || 0;
  const received = stats.received || 0;
  const weeklyGiven = u.weeklyGiven || 0;
  const name = u.name || cu || '?';
  const avatar = u.avatar || null;
  const rankIcon = _rankIcon(given);
  const rankLabel = given >= 500 ? 'LEGEND' : given >= 200 ? 'EXPERT' : given >= 100 ? 'PRO' : given >= 50 ? 'RISING' : given >= 10 ? 'MEMBER' : 'STARTER';

  const W = 1080, H = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');

  await new Promise(resolve => {
    const img = new Image();
    img.onload = () => { ctx.drawImage(img, 0, 0, W, H); resolve(); };
    img.onerror = () => { ctx.fillStyle = '#0a0a0a'; ctx.fillRect(0, 0, W, H); resolve(); };
    img.src = '/assets/story-bg-nova.webp';
  });

  if (!document.getElementById('cinzel-css')) {
    const lnk = document.createElement('link');
    lnk.id = 'cinzel-css'; lnk.rel = 'stylesheet';
    lnk.href = 'https://fonts.googleapis.com/css2?family=Cinzel:wght@700&display=swap';
    document.head.appendChild(lnk);
  }
  await document.fonts.load('bold 64px Cinzel').catch(() => {});

  const cx = W / 2;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';

  const globeY = 510, globeR = 180;
  if (avatar) {
    await new Promise(resolve => {
      const img = new Image(); img.crossOrigin = 'anonymous';
      img.onload = () => {
        ctx.save();
        ctx.beginPath(); ctx.arc(cx, globeY, globeR, 0, Math.PI * 2); ctx.clip();
        ctx.drawImage(img, cx - globeR, globeY - globeR, globeR * 2, globeR * 2);
        ctx.restore(); resolve();
      };
      img.onerror = () => resolve();
      img.src = avatar;
    });
  } else {
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, globeY, globeR, 0, Math.PI * 2);
    const avG = ctx.createLinearGradient(cx - globeR, globeY - globeR, cx + globeR, globeY + globeR);
    avG.addColorStop(0, '#a78bfa'); avG.addColorStop(0.5, '#7c3aed'); avG.addColorStop(1, '#2563eb');
    ctx.fillStyle = avG; ctx.fill(); ctx.restore();
    ctx.font = 'bold 90px Inter, Arial, sans-serif';
    ctx.fillStyle = '#fff';
    ctx.fillText((name || '?').slice(0, 2).toUpperCase(), cx, globeY);
  }

  // Gold ring around avatar
  ctx.save();
  { const rg = ctx.createLinearGradient(cx - globeR, globeY - globeR, cx + globeR, globeY + globeR);
    rg.addColorStop(0,    '#FFE578');
    rg.addColorStop(0.4,  '#D4AF37');
    rg.addColorStop(0.75, '#B8860B');
    rg.addColorStop(1,    '#D4AF37');
    ctx.beginPath(); ctx.arc(cx, globeY, globeR, 0, Math.PI * 2);
    ctx.strokeStyle = rg; ctx.lineWidth = 5.5;
    ctx.shadowColor = 'rgba(212,175,55,0.55)'; ctx.shadowBlur = 14;
    ctx.stroke(); }
  ctx.restore();

  // @username Pille — zentriert zwischen Globus-Unterkante (≈690) und Box-Oberkante (800)
  const unameStr = '@' + name;
  const pillY = 752;
  ctx.save();
  ctx.font = 'bold 64px Cinzel, serif';
  const tw = ctx.measureText(unameStr).width;
  const pH = 80, pPad = 32;
  const pW = tw + pPad * 2;
  const pX = cx - pW / 2, pTop = pillY - pH / 2;
  const pr = pH / 2;
  ctx.beginPath();
  ctx.moveTo(pX + pr, pTop);
  ctx.lineTo(pX + pW - pr, pTop);
  ctx.arcTo(pX + pW, pTop, pX + pW, pTop + pr, pr);
  ctx.lineTo(pX + pW, pTop + pH - pr);
  ctx.arcTo(pX + pW, pTop + pH, pX + pW - pr, pTop + pH, pr);
  ctx.lineTo(pX + pr, pTop + pH);
  ctx.arcTo(pX, pTop + pH, pX, pTop + pH - pr, pr);
  ctx.lineTo(pX, pTop + pr);
  ctx.arcTo(pX, pTop, pX + pr, pTop, pr);
  ctx.closePath();
  ctx.fillStyle = 'rgba(10,8,0,0.72)';
  ctx.fill();
  ctx.strokeStyle = '#D4AF37';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#D4AF37';
  ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 8;
  ctx.fillText(unameStr, cx, pillY);
  ctx.restore();

  // Inner frame bounds: outer y=800/1661 minus ~70px border+glow → inner y=870/1591
  const boxes = [
    { x:  40, y:  870, w: 500, h: 361 },
    { x: 540, y:  870, w: 500, h: 361 },
    { x:  40, y: 1231, w: 500, h: 360 },
    { x: 540, y: 1231, w: 500, h: 360 },
  ];

  const drawBox = (box, big, bigFont, bigColor, small, smallColor, labelSize = 26) => {
    const bx = box.x + box.w / 2;
    // Measure actual visual bounds for pixel-perfect centering
    ctx.textBaseline = 'alphabetic';
    ctx.font = bigFont;
    const bm = ctx.measureText(big);
    ctx.font = `700 ${labelSize}px Inter, Arial, sans-serif`;
    const lm = ctx.measureText(small || '');
    const GAP = 24;
    const blockH = bm.actualBoundingBoxAscent + bm.actualBoundingBoxDescent
                 + GAP
                 + lm.actualBoundingBoxAscent + lm.actualBoundingBoxDescent;
    const blockTop = box.y + (box.h - blockH) / 2;
    const bigBaseY = blockTop + bm.actualBoundingBoxAscent;
    const smBaseY  = bigBaseY + bm.actualBoundingBoxDescent + GAP + lm.actualBoundingBoxAscent;
    ctx.save();
    ctx.font = bigFont;
    ctx.fillStyle = bigColor;
    ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 12;
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(big, bx, bigBaseY);
    ctx.restore();
    if (small) {
      ctx.save();
      ctx.font = `700 ${labelSize}px Inter, Arial, sans-serif`;
      ctx.fillStyle = smallColor || '#D4AF37';
      ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 8;
      ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      ctx.fillText(small, bx, smBaseY);
      ctx.restore();
    }
  };

  // Box 1 ❤️ — Supports gegeben
  drawBox(boxes[0], String(given), 'bold 170px Inter, Arial, sans-serif', '#fff',
    t('storyGiven') || 'Supports gegeben', '#D4AF37', 40);

  // Box 2 + — Supports bekommen
  drawBox(boxes[1], String(received), 'bold 170px Inter, Arial, sans-serif', '#fff',
    t('storyReceived') || 'Supports bekommen', 'rgba(230,230,230,0.9)', 40);

  // Box 3 📅 — Diese Woche
  drawBox(boxes[2], String(weeklyGiven), 'bold 170px Inter, Arial, sans-serif', '#D4AF37',
    t('storyWeek') || 'Diese Woche', 'rgba(230,230,230,0.85)', 40);

  // Box 4 🔥 — Rang
  drawBox(boxes[3], rankIcon, '110px serif', '#D4AF37',
    rankLabel, '#D4AF37', 36);

  // ── Goldene Trennlinie (Mitte zwischen oberer und unterer Box-Reihe, y≈1231) ──
  {
    ctx.save();
    const midY = 1231;
    const lg = ctx.createLinearGradient(40, 0, 1040, 0);
    lg.addColorStop(0,    'rgba(212,175,55,0)');
    lg.addColorStop(0.06, 'rgba(212,175,55,1)');
    lg.addColorStop(0.94, 'rgba(212,175,55,1)');
    lg.addColorStop(1,    'rgba(212,175,55,0)');
    ctx.strokeStyle = lg; ctx.lineWidth = 5;
    ctx.shadowColor = '#D4AF37'; ctx.shadowBlur = 24;
    ctx.beginPath(); ctx.moveTo(40, midY); ctx.lineTo(1040, midY); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(40, midY); ctx.lineTo(1040, midY); ctx.stroke();
    ctx.font = '52px serif'; ctx.fillStyle = '#D4AF37';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.shadowColor = '#D4AF37'; ctx.shadowBlur = 20;
    ctx.fillText('✦', 540, midY);
    ctx.restore();
  }

  // ── Zweizeiler unterhalb der Boxen ───────────────────────
  ctx.save();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.75)'; ctx.shadowBlur = 14;
  ctx.font = '400 36px Inter, Arial, sans-serif';
  ctx.fillStyle = '#E8E8E8';
  ctx.fillText(t('storyCaptionL1') || 'Meine Creator-Woche im Überblick.', cx, 1770);
  ctx.font = 'italic 500 32px Inter, Arial, sans-serif';
  ctx.fillStyle = '#D4AF37';
  ctx.fillText((t('storyCaptionL2') || 'Wie läuft es bei euch gerade?').replace(/\s*👀\s*$/, '').trim(), cx, 1838);
  ctx.restore();

  canvas.toBlob(async (blob) => {
    if (!blob) {
      import('../components/toast.js').then(({ toast }) => toast('Fehler beim Erstellen', 'error'));
      return;
    }
    const previewUrl = URL.createObjectURL(blob);
    const ov = document.createElement('div');
    ov.style.cssText = [
      'position:fixed', 'inset:0', 'z-index:9000',
      'background:rgba(0,0,0,0.93)',
      'display:flex', 'flex-direction:column',
      'align-items:center', 'justify-content:flex-end',
      'padding-bottom:env(safe-area-inset-bottom,0px)',
    ].join(';');
    ov.innerHTML = `
      <img src="${previewUrl}"
        style="width:100%;max-height:72vh;object-fit:contain;display:block;border-radius:0">
      <div style="display:flex;gap:12px;padding:14px 20px;width:100%;max-width:480px;box-sizing:border-box">
        <button id="_pstory-share-btn"
          style="flex:1;padding:14px;background:linear-gradient(135deg,#c9922a,#f0d060);color:#1a1000;font-weight:800;font-size:16px;border:none;border-radius:14px;cursor:pointer">
          🚀 ${t('certShareBtn') || 'Jetzt teilen'}
        </button>
        <button id="_pstory-close-btn"
          style="padding:14px 18px;background:rgba(255,255,255,0.10);color:#fff;font-size:16px;border:1px solid rgba(255,255,255,0.20);border-radius:14px;cursor:pointer">
          ✕
        </button>
      </div>`;
    document.body.appendChild(ov);
    const cleanup = () => { ov.remove(); setTimeout(() => URL.revokeObjectURL(previewUrl), 2000); };
    document.getElementById('_pstory-close-btn').addEventListener('click', cleanup);
    document.getElementById('_pstory-share-btn').addEventListener('click', async () => {
      const file = new File([blob], 'nova-profile-story.png', { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: '📸 Meine NOVA Story' });
          import('../components/toast.js').then(({ toast }) => toast(t('certSaved') || '📸 Gespeichert!', 'success'));
        } catch (e) { if (e.name !== 'AbortError') console.warn(e); }
      } else {
        const a = document.createElement('a');
        a.download = 'nova-profile-story.png'; a.href = previewUrl;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
        import('../components/toast.js').then(({ toast }) => toast(t('certSaved') || '📸 Gespeichert!', 'success'));
      }
      cleanup();
    });
  }, 'image/png');
}

function _openSpotlightModal(spotData) {
  const { winnerName = '', link = '', supportCount = 0 } = spotData;
  const member    = state.db.members?.[spotData.winnerKey] || {};
  const avHtml    = avatarHtml(spotData.winnerKey || '', member, { size: 72, style: 'border:3px solid #D4AF37;' });
  const certTitle = t('spotlightCert') || 'VIDEO DER WOCHE';
  const congLabel = t('spotlightCongrats') || 'Glückwunsch kopieren';
  const supLabel  = (t('spotlightSupCount') || '{n} Supports diese Woche').replace('{n}', supportCount);
  const isWinner  = (state.currentUser || '').toLowerCase() === (spotData.winnerKey || '').toLowerCase();
  const isAdmin   = state.db.members?.[state.currentUser]?.role === 'admin';

  const shareButtons = (isWinner || isAdmin)
    ? `<button class="btn btn--gold btn--full" data-action="spotlight:cert"
         style="margin-bottom:10px">🏅 ${t('certShareBtn') || 'Zertifikat teilen'}</button>
       <button class="btn btn--ghost btn--full" data-action="spotlight:story"
         style="margin-bottom:10px">${t('spotlightStoryBtn') || '📸 Story teilen'}</button>`
    : `<a href="${esc(link)}" target="_blank" rel="noopener" class="btn btn--gold btn--full"
         style="display:block;text-decoration:none;margin-bottom:10px"
         data-action="spotlight:noop">🎬 ${t('spotlightView') || 'Ansehen →'}</a>`;

  const body = `
    <div style="text-align:center;padding:8px 0 4px">
      <div style="font-size:10px;font-weight:800;letter-spacing:3px;color:#D4AF37;margin-bottom:14px;text-transform:uppercase">${certTitle}</div>
      <div style="display:flex;justify-content:center;margin-bottom:12px">${avHtml}</div>
      <div style="font-size:18px;font-weight:800;color:var(--text-primary);margin-bottom:4px">@${esc(winnerName)}</div>
      <div style="font-size:13px;color:#D4AF37;font-weight:600;margin-bottom:20px">🏆 ${supLabel}</div>
      ${shareButtons}
      <button class="btn btn--ghost btn--full" data-action="spotlight:copy"
         data-link="${esc(link)}" data-name="${esc(winnerName)}">💬 ${congLabel}</button>
    </div>`;

  import('../components/modal.js').then(({ openModal }) => {
    openModal({ id: 'spotlight-modal', title: '🏆 SPOTLIGHT', body });
  });
  confetti({ count: 90, duration: 2800 });
}

export function render() {
  window.__novaCertPreview  = (spotData) => _shareCert(spotData);
  window.__novaStoryPreview = (spotData) => _shareStory(spotData);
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

  // ── Admin-only: friends quick-stats ──────────────────────
  const _afData = isAdmin ? (() => {
    const all = Object.entries(state.db.adminFriends || {});
    const now  = Date.now();
    const AF_WIN = 43200000; // 12h — matches admin.js _AF_TIMER_MS
    const afDone  = all.filter(([, f]) => f.last_given_at && now - f.last_given_at < AF_WIN).length;
    const afOpen  = all.length - afDone;
    const afRed   = all.filter(([, f]) => { const d=(f.given_by_me||0)-(f.received_back||0); return d>=10; }).length;
    const afYellow= all.filter(([, f]) => { const d=(f.given_by_me||0)-(f.received_back||0); return d>=5&&d<10; }).length;
    const afGreen = all.length - afRed - afYellow;
    return { total: all.length, done: afDone, open: afOpen, red: afRed, yellow: afYellow, green: afGreen };
  })() : null;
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

      ${isAdmin ? `
      <!-- Admin quick-access tiles — separate row, doesn't affect existing grid -->
      <div class="dash-row dash-row--admin-quick">

        <div class="dash-tile dash-tile--friends${_afData.open > 0 ? ' dash-tile--friends-open' : ''}"
          data-action="dash:friends" role="button" tabindex="0" ${delay(8)}>
          ${_afData.red > 0 ? `<div class="dash-badge dash-badge--red">${_afData.red}</div>` : ''}
          ${_afData.yellow > 0 && !_afData.red ? `<div class="dash-badge dash-badge--yellow">${_afData.yellow}</div>` : ''}
          <div class="dash-tile__head">
            <div class="dash-tile__ic dash-tile__ic--violet">${IC.friends}</div>
            <div class="dash-tile__value" style="font-size:13px;text-align:right">
              ${_afData.total === 0 ? '—'
                : _afData.open === 0 ? '✓'
                : `⏰ ${_afData.open}<span style="font-size:10px;opacity:.6"> offen</span>`}
            </div>
          </div>
          <div class="dash-tile__label">ADMIN · FREUNDE</div>
          <div class="dash-tile__sub">
            ${_afData.total === 0 ? 'Noch keine Freunde'
              : _afData.open === 0 ? 'Alle heute supportet ✓'
              : `${_afData.done}/${_afData.total} heute · 🟢${_afData.green} 🟡${_afData.yellow} 🔴${_afData.red}`}
          </div>
        </div>

        <!-- Platzhalter für spätere Admin-Kacheln -->
        <div></div>

      </div>` : ''}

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
  on('dash:friends', () => {
    state.ui._pendingAdminTab = 'friends';
    goScreen('admin');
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
            <p style="font-size:12px;color:var(--text-tertiary);margin-bottom:18px">${t('brandingTagline') || 'Unterstütze Videos und bau dein Netzwerk auf.'}</p>
          </div>`
        });
      });
    }
  });
  on('spotlight:preview-cert', () => {
    const cu  = state.currentUser || '';
    const mbr = state.db.members?.[cu] || {};
    _shareCert({
      winnerKey:    cu,
      winnerName:   mbr.name || cu,
      winnerAvatar: mbr.avatar || null,
      supportCount: mbr.weeklyGiven || 0,
      link:         'https://www.tiktok.com/@novapool',
      calculatedAt: Date.now(),
    }).catch(() => {});
  });
  on('spotlight:cert', () => {
    const sp = state.db.spotlight?.currentWeek;
    if (!sp) return;
    _shareCert(sp).catch(e => {
      import('../components/toast.js').then(({ toast }) => toast('Fehler: ' + e.message, 'error'));
    });
  });
  on('spotlight:story', () => {
    const sp = state.db.spotlight?.currentWeek;
    if (!sp) return;
    _shareStory(sp).catch(e => {
      import('../components/toast.js').then(({ toast }) => toast('Fehler: ' + e.message, 'error'));
    });
  });
  on('dash:story', () => {
    _shareProfileStory().catch(e => {
      import('../components/toast.js').then(({ toast }) => toast('Fehler: ' + e.message, 'error'));
    });
  });
  on('spotlight:noop', () => false); // <a> link — lass native Navigation durch
  on('spotlight:copy', (el) => {
    const name = el.dataset.name || '';
    const tpl = t('spotlightCommentText') || '🏆 {name} gewinnt Video der Woche im NOVA Pool! 🎉 #NOVAPool';
    const text = tpl.replace('{name}', name);
    navigator.clipboard.writeText(text).catch(() => {}).finally(() => {
      import('../components/toast.js').then(({ toast }) => {
        toast(t('spotlightCopied') || '📋 Kommentar kopiert!', 'success', 2500);
      });
    });
  });
}
