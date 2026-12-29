/* ═══════════════════════════════════════════════════════
   NOVA Support Pool — Nova AI Moderation
   Backend: Cloudflare Worker (nova-worker.js)
   Set in Firebase RTDB: settings/nova/workerUrl
   Set in Firebase RTDB: settings/nova/adminKey  (= NOVA_ADMIN_KEY secret)
   Set in Firebase RTDB: settings/nova/autoKey   (= NOVA_AUTO_KEY secret)
   Feature flag: settings/features/novaAutoPilot (default false)
   ═══════════════════════════════════════════════════════ */

import { state }  from '../state.js';
import { writeDB, writeDBDirect } from '../firebase.js';

export let novaIsTyping = false;

const TRIGGER_WORDS = ['hilfe', 'algorithmus', 'views', 'support', 'squad', 'shadowban', 'engagement', 'help', 'ayuda', 'yardım', 'مساعدة', '帮助', 'hjälp', 'pomoc', 'aiuto', 'bantuan', 'ヘルプ'];
const RATE_MS = 10 * 60 * 1000; // 10 min per chat room

function _workerUrl() {
  return state.db?.settings?.nova?.workerUrl || '';
}

export async function callNova(message, instruction, targetLang, key) {
  const url = _workerUrl();
  if (!url) return { error: 'no-url' };
  await new Promise(r => setTimeout(r, 100));

  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await new Promise(r => setTimeout(r, 2000));
    try {
      const signal = typeof AbortSignal?.timeout === 'function'
        ? AbortSignal.timeout(25000) : undefined;
      // Form-encoded avoids CORS preflight on iOS Safari (no custom headers, simple content-type)
      const body = new URLSearchParams({ key, message, instruction: instruction || '', targetLang: targetLang || '' });
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal,
      });
      if (!resp.ok) {
        let detail = '';
        try {
          const d = await resp.json();
          detail = d?.detail?.error?.message
            || (d?.detail ? `${d?.error || 'error'}: ${d.detail}` : d?.error)
            || '';
        } catch {}
        return { error: `HTTP ${resp.status}${detail ? ': ' + detail : ''}` };
      }
      const data = await resp.json();
      if (!data.reply) return { error: 'empty-reply' };
      return { reply: data.reply };
    } catch (e) {
      const isTimeout = e?.name === 'TimeoutError' || e?.name === 'AbortError';
      const isLoadFailed = (e?.message || '').includes('Load failed');
      if (attempt === 0 && (isTimeout || isLoadFailed)) continue;
      if (isTimeout) return { error: 'Timeout – bitte nochmal versuchen' };
      return { error: 'fetch-failed: ' + (e?.message || '?') };
    }
  }
  return { error: 'Timeout – bitte nochmal versuchen' };
}

export async function postAsNova(text, chatId = 'pool', replyTo = null) {
  if (!text) return;
  const msgId = `nova_${Date.now()}`;
  const msg = { from: 'nova-bot', text, ts: Date.now(), type: 'nova' };
  if (replyTo) {
    msg.replyTo = { from: replyTo.from, text: (replyTo.text || '').slice(0, 80) };
    if (replyTo.msgId) msg.replyTo.msgId = replyTo.msgId;
  }
  if (chatId === 'pool') {
    writeDB(`chat/pool/messages/${msgId}`, msg);
  }
}

export async function checkAutoTrigger(message, chatId, lang) {
  if (!state.db?.settings?.features?.novaAutoPilot) return;
  const url = _workerUrl();
  if (!url) return;
  const autoKey = state.db?.settings?.nova?.autoKey;
  if (!autoKey) return;

  const msgLower = message.toLowerCase();
  const hasTrigger = TRIGGER_WORDS.some(w => msgLower.includes(w));
  if (!hasTrigger) return;

  // Rate limit: 1 auto-reply per 10 min per room
  const lastReply = state.db?.settings?.nova?.lastAutoReply?.[chatId] || 0;
  if (Date.now() - lastReply < RATE_MS) return;

  // Update rate limit optimistically (silent catch — non-admins can't write settings/)
  writeDBDirect(`settings/nova/lastAutoReply/${chatId}`, Date.now()).catch(() => {});
  if (!state.db.settings) state.db.settings = {};
  if (!state.db.settings.nova) state.db.settings.nova = {};
  if (!state.db.settings.nova.lastAutoReply) state.db.settings.nova.lastAutoReply = {};
  state.db.settings.nova.lastAutoReply[chatId] = Date.now();

  novaIsTyping = true;
  window.dispatchEvent(new Event('nova:typing'));
  const result = await callNova(message, '', '', autoKey);
  novaIsTyping = false;
  window.dispatchEvent(new Event('nova:typing'));
  if (!result?.reply) return;
  await postAsNova(result.reply, chatId);
}
