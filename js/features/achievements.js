/* ═══════════════════════════════════════════════════════
   NOVA Support Pool — Achievement Engine
   ═══════════════════════════════════════════════════════ */

import { state }   from '../state.js';
import { t }       from '../i18n.js?v=20261226c';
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

  return `
    <div class="achievements-grid">
      ${ACHIEVEMENTS.map(a => {
        const done = unlocked.has(a.id);
        return `<div class="achievement-badge ${done ? 'achievement-badge--done' : ''}" title="${a.title}: ${a.desc}">
          <div class="achievement-badge__icon">${a.icon}</div>
          <div class="achievement-badge__title">${_achievTitle(a)}</div>
        </div>`;
      }).join('')}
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
