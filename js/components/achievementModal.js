/* ═══════════════════════════════════════════════════════
   NOVA Support Pool — Achievement Modal Queue
   Shows a "Golden Ticket" full-screen modal for each
   unlocked achievement, one at a time, with confetti.
   ═══════════════════════════════════════════════════════ */

import { t } from '../i18n.js?v=20261215g';

const _queue  = [];
let _showing  = false;

export function showAchievement(ach) {
  _queue.push(ach);
  if (!_showing) _showNext();
}

function _showNext() {
  if (!_queue.length) { _showing = false; return; }
  _showing = true;
  const a = _queue.shift();
  _render(a, _queue.length);
}

function _render(a, remaining) {
  document.getElementById('ach-modal-overlay')?.remove();

  const title = t(a.key) || a.key;
  const desc  = a.descKey ? (t(a.descKey) || '') : '';
  const headline = t('milestoneReached') || 'MILESTONE REACHED';
  const btnLabel = remaining > 0
    ? `${t('achContinue') || 'Continue 🎉'} · ${remaining + 1}`
    : (t('achContinue') || 'Continue 🎉');

  const overlay = document.createElement('div');
  overlay.id        = 'ach-modal-overlay';
  overlay.className = 'ach-overlay';
  overlay.innerHTML = `
    <div class="ach-card" id="ach-card">
      <span class="ach-card__icon">${a.icon}</span>
      <div class="ach-card__headline">${headline}</div>
      <div class="ach-card__title">${title}</div>
      <div class="ach-card__divider"></div>
      ${desc ? `<div class="ach-card__desc">${desc}</div>` : ''}
      <button class="ach-card__btn" id="ach-continue-btn">${btnLabel}</button>
    </div>
  `;

  document.body.appendChild(overlay);

  // Trigger confetti
  import('./confetti.js').then(m => m.confetti?.() || m.default?.());

  // Animate in on next frame
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      overlay.classList.add('ach-overlay--visible');
      document.getElementById('ach-card')?.classList.add('ach-card--visible');
    });
  });

  document.getElementById('ach-continue-btn')?.addEventListener('click', _dismiss);
}

function _dismiss() {
  const overlay = document.getElementById('ach-modal-overlay');
  if (!overlay) return;
  overlay.classList.remove('ach-overlay--visible');
  setTimeout(() => {
    overlay.remove();
    _showing = false;
    _showNext();
  }, 320);
}
