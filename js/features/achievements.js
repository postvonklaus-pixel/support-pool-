/* ═══════════════════════════════════════════════════════
   NOVA Support Pool — Achievement Engine
   ═══════════════════════════════════════════════════════ */

import { state }   from '../state.js';
import { t }       from '../i18n.js?v=20261227a';
import { writeDB } from '../firebase.js';
import { isVerified } from './verification.js';
import { showAchievement } from '../components/achievementModal.js';

const ACH_DEFS = [
  { id: 'first_support',  icon: '🎉', key: 'achFirst',    descKey: 'achFirstDesc',    cond: u => (u.stats?.given || 0) >= 1 },
  { id: 'supports_5',     icon: '⭐', key: 'ach5Sup',     descKey: 'ach5SupDesc',     cond: u => (u.stats?.given || 0) >= 5 },
  { id: 'supports_10',    icon: '🔥', key: 'ach10Sup',    descKey: 'ach10SupDesc',    cond: u => (u.stats?.given || 0) >= 10 },
  { id: 'supports_25',    icon: '💪', key: 'ach25Sup',    descKey: 'ach25SupDesc',    cond: u => (u.stats?.given || 0) >= 25 },
  { id: 'supports_50',    icon: '🏆', key: 'ach50Sup',    descKey: 'ach50SupDesc',    cond: u => (u.stats?.given || 0) >= 50 },
  { id: 'supports_100',   icon: '👑', key: 'ach100Sup',   descKey: 'ach100SupDesc',   cond: u => (u.stats?.given || 0) >= 100 },
  { id: 'streak_3',       icon: '🔗', key: 'achStreak3',  descKey: 'achStreak3Desc',  cond: u => _streak(u) >= 3 },
  { id: 'streak_7',       icon: '🌟', key: 'achStreak7',  descKey: 'achStreak7Desc',  cond: u => _streak(u) >= 7 },
  { id: 'streak_30',      icon: '🌙', key: 'achStreak30', descKey: 'achStreak30Desc', cond: u => _streak(u) >= 30 },
  { id: 'first_post',     icon: '🎬', key: 'achFirstVid', descKey: 'achFirstVidDesc', cond: u => (u.postsTotal || 0) >= 1 },
  { id: 'posts_5',        icon: '🎞️', key: 'ach5Vid',    descKey: 'ach5VidDesc',     cond: u => (u.postsTotal || 0) >= 5 },
  { id: 'balance_10',     icon: '💰', key: 'achBal10',    descKey: 'achBal10Desc',    cond: u => { const g = u.stats?.given||0; const r = u.stats?.received||0; return (g-r)>=10; }},
  { id: 'early_bird',     icon: '🌅', key: 'achEarlyBird',descKey: 'achEarlyBirdDesc',cond: () => new Date().getHours() < 8 },
  { id: 'night_owl',      icon: '🦉', key: 'achNightOwl', descKey: 'achNightOwlDesc', cond: () => new Date().getHours() >= 23 },
  { id: 'verified',       icon: '✅', key: 'achVerified',  descKey: 'achVerifiedDesc', cond: u => isVerified(u) },
];

// ── Nova Legende: endless endgame achievement ─────────────
// One level per 7 active days (supportDays / activeDays array).
const NOVA_TIERS = [
  { minLevel: 1,  nameKey: 'novaLegBronze',  color: '#cd7f32', glow: 1 },
  { minLevel: 3,  nameKey: 'novaLegSilver',  color: '#c0c0c0', glow: 2 },
  { minLevel: 5,  nameKey: 'novaLegGold',    color: '#ffd700', glow: 3 },
  { minLevel: 7,  nameKey: 'novaLegPlat',    color: '#e2e8f0', glow: 4 },
  { minLevel: 9,  nameKey: 'novaLegDia',     color: '#67e8f9', glow: 5 },
  { minLevel: 11, nameKey: 'novaLegNova',    color: '#c084fc', glow: 6 },
  { minLevel: 13, nameKey: 'novaLegLegend',  color: '#facc15', glow: 7 },
];

export function novaLegendInfo(u) {
  const days      = (u.supportDays || u.activeDays || []).length;
  const level     = Math.floor(days / 7);
  const daysToNext = level === 0 ? 7 - days : 7 - (days % 7 || 7);
  const tier      = [...NOVA_TIERS].reverse().find(ti => level >= ti.minLevel) || null;
  return { level, days, daysToNext: daysToNext <= 0 ? 7 : daysToNext, tier };
}

function _achievTitle(def) {
  return def.key ? t(def.key) : def.title;
}

export const ACHIEVEMENTS = ACH_DEFS;

export function checkAchievements(cu) {
  const u        = state.db.members?.[cu];
  if (!u) return;
  const unlocked = new Set(u.achievements || []);
  const newOnes  = [];

  for (const a of ACHIEVEMENTS) {
    if (unlocked.has(a.id)) continue;
    try {
      if (a.cond(u)) newOnes.push(a);
    } catch { /* skip */ }
  }

  if (!newOnes.length) return;

  const updated = [...unlocked, ...newOnes.map(a => a.id)];
  writeDB(`members/${cu}/achievements`, updated);

  newOnes.forEach(a => showAchievement(a));
}

export function renderAchievements(cu) {
  const u        = state.db.members?.[cu] || {};
  const unlocked = new Set(u.achievements || []);
  const info     = novaLegendInfo(u);
  const tier     = info.tier;

  // 16th tile: Nova Legende (always visible, never "done" — level grows endlessly)
  const novaIcon  = tier ? (info.level >= 13 ? '💎' : info.level >= 11 ? '🔮' : info.level >= 9 ? '💠' : info.level >= 7 ? '🏅' : info.level >= 5 ? '✨' : info.level >= 3 ? '⭐' : '🥉') : '⬡';
  const tierName  = tier ? t(tier.nameKey) : '';
  const glowClass = tier ? `achievement-badge--nova-glow-${tier.glow}` : '';
  const nextLvl   = info.level + 1;
  const toNextKey = tier ? 'achNovaLegNext' : 'achNovaLegStart';
  const toNextTxt = (t(toNextKey) || '')
    .replace('{n}', info.daysToNext)
    .replace('{next}', nextLvl);

  const novaTile = `
    <div class="achievement-badge achievement-badge--nova-legend ${glowClass}"
         style="${tier ? `--nlc:${tier.color}` : ''}"
         data-action="profile:nova-legend:detail"
         data-level="${info.level}"
         data-days="${info.days}"
         data-toNext="${info.daysToNext}"
         data-nextLvl="${nextLvl}"
         data-tierName="${tierName}">
      <div class="achievement-badge__icon nova-legend__icon">${novaIcon}</div>
      <div class="achievement-badge__title">${t('achNovaLeg') || 'NOVA LEGENDE'}</div>
      ${tier
        ? `<div class="nova-legend__level" style="color:var(--nlc,#facc15)">Lv. ${info.level}</div>
           <div class="nova-legend__tier" style="color:var(--nlc,#facc15)">${tierName}</div>`
        : `<div class="nova-legend__level nova-legend__level--zero">${toNextTxt}</div>`}
    </div>`;

  return `
    <div class="achievements-grid">
      ${ACHIEVEMENTS.map(a => {
        const done = unlocked.has(a.id);
        return `<div class="achievement-badge ${done ? 'achievement-badge--done' : ''}">
          <div class="achievement-badge__icon">${a.icon}</div>
          <div class="achievement-badge__title">${_achievTitle(a)}</div>
        </div>`;
      }).join('')}
      ${novaTile}
    </div>
  `;
}

function _streak(u) {
  const days = u.supportDays || u.activeDays || [];
  let streak = 0;
  const d = new Date();
  while (days.includes(d.toISOString().slice(0, 10))) {
    streak++;
    d.setDate(d.getDate() - 1);
  }
  return streak;
}
