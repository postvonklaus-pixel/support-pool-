/* ═══════════════════════════════════════════════════════
   NOVA Support Pool — Chat Screen  (Part D)
   Tabs: Pool-Chat | Direkt-Nachrichten
   ═══════════════════════════════════════════════════════ */

import { state }    from '../state.js';
import { t }        from '../i18n.js?v=20261227a';
import { esc, timeAgo, avatarGradient, fbDec } from '../utils.js';
import { on }       from '../events.js';
import { writeDB }  from '../firebase.js';
import { emptyState } from '../components/empty-state.js';
import { getOnlineCount } from '../features/presence.js';
import { openModal, closeModal } from '../components/modal.js';
import { toast } from '../components/toast.js';

let _chatTab        = 'pool';  // 'pool' | 'dm'
let _dmPartner      = null;    // username of open DM thread
let _skipNextRender = false;   // set after in-place send to skip DB-echo re-render
let _renderTimer    = null;    // debounce handle for DB-triggered re-renders
let _replyTo        = null;    // { from, text } | null — pending reply context
let _activeBubbleId = null;    // id of bubble whose action bar is open
let _searchQuery    = '';      // current search filter
let _searchIsOpen   = false;   // search bar visible
let _showSysMsgs    = (() => { try { return localStorage.getItem('nova_showSysMsgs') !== 'false'; } catch { return true; } })();
let _novaTypingForUI    = false;  // nova typing indicator state
let _novaPrefillContext = '';     // pre-filled context when admin replies via Zauberstab
let _novaPendingReply   = null;   // reply-to set by Zauberstab flow
let _novaListenersAdded = false;
let _kbHandlingAdded = false;
let _dmFocusHandle   = null;    // handle to highlight/scroll-to in DM list

const REACT_EMOJIS = ['👍','❤️','😂','😮','🔥','👏'];

let _typingTimer = null;

function _onTyping() {
  const cu = state.currentUser;
  if (!cu) return;
  if (_chatTab === 'pool') {
    writeDB(`chat/pool/typing/${cu}`, Date.now());
  } else if (_dmPartner) {
    const roomKey = [cu, _dmPartner].sort().join('__');
    writeDB(`chat/dm/${roomKey}/typing/${cu}`, Date.now());
  }
  clearTimeout(_typingTimer);
  _typingTimer = setTimeout(_clearTyping, 3000);
}

function _clearTyping() {
  clearTimeout(_typingTimer);
  const cu = state.currentUser;
  if (!cu) return;
  if (_chatTab === 'pool') {
    writeDB(`chat/pool/typing/${cu}`, null);
  } else if (_dmPartner) {
    const roomKey = [cu, _dmPartner].sort().join('__');
    writeDB(`chat/dm/${roomKey}/typing/${cu}`, null);
  }
}

function _typingIndicatorHtml(cu) {
  // Nova typing takes priority
  if (_novaTypingForUI) {
    return `<div class="typing-indicator typing-indicator--nova" id="typing-indicator">
      <span class="typing-dots"><span></span><span></span><span></span></span>
      <span class="typing-text">👑 NOVA tippt…</span>
    </div>`;
  }

  const now   = Date.now();
  const STALE = 5000;
  let typers  = [];

  if (_dmPartner) {
    const roomKey = [cu, _dmPartner].sort().join('__');
    const typing  = state.db.chat?.dm?.[roomKey]?.typing || {};
    typers = Object.entries(typing)
      .filter(([k, v]) => k !== cu && typeof v === 'number' && now - v < STALE)
      .map(([k]) => k);
  } else {
    const typing = state.db.chat?.pool?.typing || {};
    typers = Object.entries(typing)
      .filter(([k, v]) => k !== cu && typeof v === 'number' && now - v < STALE)
      .map(([k]) => k);
  }

  if (!typers.length) return `<div class="typing-indicator typing-indicator--empty" id="typing-indicator"></div>`;
  const names = typers.slice(0, 3).map(k => `@${esc(fbDec(k))}`).join(', ');
  const verb  = typers.length === 1 ? 'tippt' : 'tippen';
  return `<div class="typing-indicator" id="typing-indicator">
    <span class="typing-dots"><span></span><span></span><span></span></span>
    <span class="typing-text">${names} ${verb}…</span>
  </div>`;
}

function _ensureNovaListeners() {
  if (_novaListenersAdded) return;
  _novaListenersAdded = true;
  window.addEventListener('nova:typing', () => {
    const cu = state.currentUser;
    if (!cu) return;
    import('../features/nova.js').then(m => {
      _novaTypingForUI = m.novaIsTyping;
      _patchTypingIndicator(cu);
    });
  });
}

function _setupKeyboardHandling() {
  if (_kbHandlingAdded || !window.visualViewport) return;
  _kbHandlingAdded = true;
  const handler = () => {
    const active = document.activeElement;
    if (active?.id === 'chat-pool-input' || active?.id === 'chat-dm-input') {
      requestAnimationFrame(_scrollToBottom);
    }
  };
  window.visualViewport.addEventListener('resize', handler);
}

function _patchTypingIndicator(cu) {
  const html     = _typingIndicatorHtml(cu);
  const existing = document.getElementById('typing-indicator');
  if (existing) {
    existing.outerHTML = html;
  } else {
    const form = document.getElementById('chat-pool-form') || document.getElementById('chat-dm-form');
    form?.insertAdjacentHTML('beforebegin', html);
  }
}

export function scheduleRender() {
  clearTimeout(_renderTimer);
  _renderTimer = setTimeout(render, 120);
}

export function render() {
  const el = document.getElementById('screen-chat');

  // After an in-place bubble append we wrote to DB; the DB listener fires
  // back almost immediately with the same data. Skip that one re-render so
  // the input bar / focus / keyboard stay intact.
  // Only skip when chat is the active screen — stale flags from a previous
  // visit must not leave the chat blank on re-entry.
  if (_skipNextRender && el?.classList.contains('active')) {
    _skipNextRender = false;
    return;
  }
  _skipNextRender = false;
  if (!el) return;

  const cu = state.currentUser;
  if (!cu) return;

  const msgsBox       = document.getElementById('pool-messages');
  const atBottom      = !msgsBox || msgsBox.scrollTop + msgsBox.clientHeight >= msgsBox.scrollHeight - 40;
  const savedScrollTop = msgsBox ? msgsBox.scrollTop : 0;
  const prevInput = document.getElementById('chat-pool-input')?.value ||
                    document.getElementById('chat-dm-input')?.value || '';

  // If any chat input is focused during a DB-triggered re-render, only patch
  // the message list instead of replacing the entire DOM. Replacing innerHTML
  // destroys the focused <form> which causes iOS to close the keyboard and
  // clears whatever the user has typed so far.
  const activeId    = document.activeElement?.id;
  const poolFocused = activeId === 'chat-pool-input';
  const dmFocused   = activeId === 'chat-dm-input';

  if (poolFocused && _chatTab === 'pool' && !_dmPartner && el.classList.contains('active')) {
    const poolMsgs = _poolMessages();
    if (msgsBox) {
      msgsBox.innerHTML = poolMsgs.length === 0
        ? '<div class="pool-messages-empty"></div>'
        : poolMsgs.map(m => _poolBubble(m, cu)).join('');
      if (atBottom) _scrollToBottom();
      else if (savedScrollTop) msgsBox.scrollTop = savedScrollTop;
    }
    _patchTypingIndicator(cu);
    return;
  }

  if (_dmPartner) {
    // If the DM thread is already rendered (msgsBox exists), always patch
    // messages in-place — never rebuild the entire DOM, so focus/scroll stay intact.
    if (msgsBox && el.classList.contains('active')) {
      const roomKey = [cu, _dmPartner].sort().join('__');
      const dMsgs   = _dmMessages(cu, _dmPartner);
      msgsBox.innerHTML = dMsgs.length === 0
        ? emptyState('✉️', `@${esc(_dmPartner)}`, t('chatDMEmpty'), { size: 'sm' })
        : dMsgs.map(m => _poolBubble(m, cu, { roomKey })).join('');
      if (atBottom) _scrollToBottom();
      else msgsBox.scrollTop = savedScrollTop;
      _patchTypingIndicator(cu);
      return;
    }
    // First render of this DM thread — full build
    _renderDMThread(el, cu, _dmPartner, { atBottom, savedScrollTop });
    return;
  }

  _activeBubbleId = null;
  _scrollBtnListenerAdded = false;
  _ensureNovaListeners();
  _setupKeyboardHandling();

  // Save DM list scroll position before full rebuild
  const dmListEl    = document.querySelector('.dm-list') || document.getElementById('chat-content-area');
  const savedDMScroll = (_chatTab === 'dm' && !_dmPartner) ? (dmListEl?.scrollTop || 0) : 0;

  const poolMsgs  = _poolMessages();
  const dmThreads = _dmThreads(cu);
  const unreadDM  = dmThreads.reduce((s, t) => s + t.unread, 0);

  el.innerHTML = `
    <div class="chat-layout">
      <div class="chat-tabs">
        <button class="chat-tab ${_chatTab==='pool'?'chat-tab--active':''}"
          data-action="chat:tab" data-tab="pool">
          ${t('chatTabPool')}
        </button>
        <button class="chat-tab ${_chatTab==='dm'?'chat-tab--active':''}"
          data-action="chat:tab" data-tab="dm">
          ${t('chatTabDirect')}
          ${unreadDM > 0 ? `<span class="chat-tab__pip">${unreadDM}</span><span class="dm-bell">🔔</span>` : ''}
        </button>
      </div>

      <div class="chat-content" id="chat-content-area">
        ${_chatTab === 'pool' ? _renderPool(cu, poolMsgs) : _renderDMList(cu, dmThreads)}
      </div>
    </div>
  `;

  _registerHandlers(cu);

  if (_chatTab === 'pool') {
    // Restore input text typed before the DB-triggered re-render
    const inp = document.getElementById('chat-pool-input');
    if (inp && prevInput) inp.value = prevInput;
    // Re-inject reply bar if still pending
    if (_replyTo) _showReplyBar();
    // Restore scroll position: bottom if we were there, otherwise exact position
    if (atBottom) {
      _scrollToBottom();
    } else {
      const mb = document.getElementById('pool-messages');
      if (mb && savedScrollTop) mb.scrollTop = savedScrollTop;
    }
    _setupScrollButton();
    if (el.classList.contains('active')) markPoolChatSeen();
  } else if (_chatTab === 'dm' && !_dmPartner) {
    requestAnimationFrame(() => {
      if (savedDMScroll > 0) {
        // Restore scroll position after rebuild
        const newDmList = document.querySelector('.dm-list') || document.getElementById('chat-content-area');
        if (newDmList) newDmList.scrollTop = savedDMScroll;
      } else if (_dmFocusHandle) {
        // Scroll focused contact into view
        document.querySelector('.dm-row--focused')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
  }
}

export function markPoolChatSeen() {
  const msgs = state.db.chat?.pool?.messages || {};
  const maxTs = Object.values(msgs)
    .filter(m => m.type !== 'system')
    .reduce((mx, m) => Math.max(mx, m.ts || 0), 0);
  if (maxTs) state.ui.chatLastSeenTs = maxTs;
  const pip = document.getElementById('nav-chat-pip');
  if (pip) { pip.textContent = ''; pip.classList.add('hidden'); pip.classList.remove('notif-pip--bell'); }
}

// Called from outside (e.g. team modal DM button) to focus a contact in the DM list
// or jump directly into an existing thread.
export function openDMWith(handle) {
  const cu = state.currentUser;
  if (!cu || !handle) return;
  _chatTab = 'dm';
  _replyTo = null;
  _activeBubbleId = null;
  _dmFocusHandle = handle;
  const roomKey = [cu, handle].sort().join('__');
  const hasHistory = Object.keys(state.db.chat?.dm?.[roomKey]?.messages || {}).length > 0;
  _dmPartner = hasHistory ? handle : null;
}

// ── Pool Chat ──────────────────────────────────────────────
function _renderPool(cu, msgs) {
  const onlineCount = getOnlineCount();
  const onlineTxt   = onlineCount === 0
    ? '— niemand online'
    : `🟢 ${onlineCount} online`;
  const isAdmin   = state.db.members?.[cu]?.role === 'admin';
  const pinned    = state.db.chat?.pool?.pinned;

  const pinnedHtml = pinned ? `
    <div class="pinned-banner" id="pinned-banner">
      <span class="pinned-banner__icon">📌</span>
      <div class="pinned-banner__body${pinned.msgId ? ' pinned-banner__body--link' : ''}"
        ${pinned.msgId ? `data-action="chat:jump" data-msg-id="${esc(pinned.msgId)}"` : ''}>
        <span class="pinned-banner__label">Angepinnte Nachricht</span>
        <span class="pinned-banner__text">${esc((pinned.text || '').slice(0, 90))}</span>
      </div>
      ${isAdmin ? `<button class="pinned-banner__close" data-action="chat:pin:dismiss" aria-label="Entpinnen">✕</button>` : ''}
    </div>
  ` : '';

  const searchBarHtml = _searchIsOpen ? `
    <div class="chat-search-bar">
      <svg class="chat-search-bar__icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
      <input type="search" class="chat-search-input" id="chat-search-input"
        placeholder="Nachrichten durchsuchen…"
        value="${esc(_searchQuery)}"
        data-action="chat:search:input"
        autocomplete="off">
      <button class="chat-search-bar__clear" data-action="chat:search:clear" aria-label="Suche schließen">✕</button>
    </div>
  ` : '';

  const emptyMsg = _searchQuery
    ? emptyState('🔍', 'Kein Treffer', `Keine Nachrichten mit „${esc(_searchQuery)}"`, { size: 'sm' })
    : emptyState('💬', t('chatPoolEmpty'), t('chatPoolEmptySub'), { size: 'sm' });

  return `
    <div class="pool-chat-header">
      <span class="pool-online-badge" id="pool-online-count">${onlineTxt}</span>
      <div class="pool-chat-header__actions">
        <button class="pool-sys-toggle${_showSysMsgs ? '' : ' pool-sys-toggle--off'}" data-action="chat:sys:toggle" aria-label="Systemaktivitäten" title="${_showSysMsgs ? 'Systemaktivitäten ausblenden' : 'Systemaktivitäten einblenden'}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v2M12 20v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M2 12h2M20 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>
        </button>
        <button class="pool-search-btn${_searchIsOpen ? ' pool-search-btn--active' : ''}" data-action="chat:search:toggle" aria-label="Suchen" title="Nachrichten durchsuchen">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        </button>
      </div>
    </div>
    ${searchBarHtml}
    ${pinnedHtml}
    <div class="pool-messages-wrap" id="pool-messages-wrap">
      <div class="pool-messages" id="pool-messages">
        ${msgs.length === 0
          ? emptyMsg
          : msgs.map(m => _poolBubble(m, cu)).join('')
        }
      </div>
      <button class="scroll-bottom-btn" id="scroll-bottom-btn" data-action="chat:scroll:bottom" hidden aria-label="Zum Ende scrollen">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
      </button>
    </div>
    ${_typingIndicatorHtml(cu)}
    <form class="chat-input-bar" id="chat-pool-form" action="javascript:void(0)">
      <textarea
        class="chat-input" id="chat-pool-input"
        rows="1" maxlength="400"
        placeholder="${t('chatPoolPlaceholder')}"
        data-action="chat:pool:input"
        autocomplete="off"
      ></textarea>
      ${isAdmin ? `<button type="button" class="nova-wand-btn" data-action="chat:nova:open" aria-label="Nova KI" title="Nova KI fragen">🪄</button>` : ''}
      <button type="submit" class="chat-send-btn" aria-label="${t('chatSend') || 'Senden'}">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
      </button>
    </form>
  `;
}

function _poolBubble(m, cu, { roomKey = '' } = {}) {
  const isAdmin = state.db.members?.[cu]?.role === 'admin';

  // Nova AI bot messages — special purple bubble
  if (m.from === 'nova-bot' || m.type === 'nova') {
    const novaShowActions = m.id && _activeBubbleId === m.id;
    const novaQuoteHtml = m.replyTo ? (() => {
      const qId  = m.replyTo.msgId || '';
      const qAct = qId ? `data-action="chat:jump" data-msg-id="${qId}"` : '';
      return `<div class="bubble-quote bubble-quote--nova${qId ? ' bubble-quote--link' : ''}" ${qAct}>
        <span class="bubble-quote__from">@${esc(fbDec(m.replyTo.from || ''))}</span>
        <span class="bubble-quote__text">${esc((m.replyTo.text || '').slice(0, 60))}</span>
      </div>`;
    })() : '';
    const novaActionsHtml = novaShowActions ? `
      <div class="nova-bubble-actions">
        <button class="bubble-action-reply" data-action="chat:reply" data-msg-id="${m.id || ''}" data-msg-from="NOVA" data-msg-text="${esc(m.text || '')}">↩ Antworten</button>
        ${isAdmin && !roomKey ? `<button class="bubble-action-pin nova-pin-btn" data-action="chat:pin" data-msg-id="${m.id}" data-msg-text="${esc((m.text || '').slice(0, 90))}" data-msg-from="NOVA" title="Anpinnen">📌</button>` : ''}
      </div>
    ` : '';
    return `
      <div class="nova-bubble-row" data-action="chat:bubble:tap" data-msg-id="${m.id || ''}">
        <div class="nova-bubble-inner">
          <div class="nova-badge">👑 NOVA</div>
          ${novaQuoteHtml}
          <div class="nova-bubble">${esc(m.text || '').replace(/\n/g, '<br>')}</div>
          <div class="nova-bubble-time">${m.ts ? timeAgo(m.ts, state.lang) : ''}</div>
        </div>
        ${novaActionsHtml}
      </div>
    `;
  }

  // System messages (Tickets 2+3) — no avatar, no reply, no reactions
  if (m.type === 'system') {
    const sysText = _renderSysMsg(m);
    return `
      <div class="sys-msg" role="status">
        <span class="sys-msg__line"></span>
        <span class="sys-msg__text">${esc(sysText)}</span>
        <span class="sys-msg__line"></span>
      </div>
    `;
  }

  const isMe     = m.from === cu;
  const u        = state.db.members?.[m.from] || {};
  const fromDec  = fbDec(m.from || '');
  const name     = u.name || fromDec || '?';
  const grad     = avatarGradient(m.from || '');
  const initials = fromDec.slice(0, 2).toUpperCase() || '?';
  const textHtml = esc(m.text || '').replace(/\n/g, '<br>');

  // Reply quote block — clickable if original message ID is known
  const quoteHtml = m.replyTo ? (() => {
    const qId  = m.replyTo.msgId || '';
    const qAct = qId ? `data-action="chat:jump" data-msg-id="${qId}"` : '';
    return `<div class="bubble-quote${qId ? ' bubble-quote--link' : ''}" ${qAct}>
      <span class="bubble-quote__from">@${esc(fbDec(m.replyTo.from || ''))}</span>
      <span class="bubble-quote__text">${esc((m.replyTo.text || '').slice(0, 60))}</span>
    </div>`;
  })() : '';

  // Reactions row
  const reactHtml = _reactionsHtml(m, cu, roomKey);

  // Action bar (emoji picker + reply + pin + nova + admin delete) — rendered ABOVE the bubble
  // so it's never clipped by the input bar when tapping the bottom-most message.
  const showActions = m.id && _activeBubbleId === m.id;
  const actionsHtml = showActions ? `
    <div class="bubble-actions${isMe ? ' bubble-actions--me' : ''}">
      ${REACT_EMOJIS.map(e => `<button class="bubble-action-emoji" data-action="chat:react" data-msg-id="${m.id}" data-emoji="${e}" data-room-key="${roomKey}">${e}</button>`).join('')}
      <button class="bubble-action-reply" data-action="chat:reply" data-msg-id="${m.id || ''}" data-msg-from="${esc(fromDec)}" data-msg-text="${esc(m.text || '')}">↩</button>
      ${isAdmin && !roomKey ? `<button class="bubble-action-nova" data-action="chat:nova:reply" data-msg-id="${m.id}" data-msg-text="${esc((m.text || '').slice(0, 300))}" data-msg-from="${esc(fromDec)}" title="Nova antworten lassen">✨</button>` : ''}
      ${isAdmin && !roomKey ? `<button class="bubble-action-pin" data-action="chat:pin" data-msg-id="${m.id}" data-msg-text="${esc((m.text || '').slice(0, 90))}" data-msg-from="${esc(fromDec)}" title="Anpinnen">📌</button>` : ''}
      ${isAdmin ? `<button class="bubble-action-delete" data-action="chat:msg:delete" data-msg-id="${m.id}" data-room-key="${roomKey}" title="Löschen">🗑</button>` : ''}
    </div>
  ` : '';

  return `
    <div class="bubble-row ${isMe ? 'bubble-row--me' : ''}">
      ${!isMe ? `<div class="bubble-avatar" style="background:${u.avatar ? 'transparent' : grad}" title="@${esc(fromDec)}">${u.avatar ? `<img src="${esc(u.avatar)}" alt="${initials}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block">` : initials}</div>` : ''}
      <div class="bubble-col">
        ${!isMe ? `<div class="bubble-meta"><span class="bubble-username">@${esc(name)}</span>${(() => {
          const senderRole = state.db.members?.[m.from]?.role;
          if (senderRole === 'team-admin') {
            const grp = Object.values(state.db.groups||{}).find(g => g.teamAdminKey === m.from || (g.members||[]).includes(m.from));
            const badge = grp ? `${t('teamAdminBadge')||'Admin'} ${esc(grp.name)}` : (t('teamAdminBadge')||'Admin');
            return `<span class="bubble-team-badge">${badge}</span>`;
          }
          return '';
        })()}<span class="bubble-time-inline">${m.ts ? timeAgo(m.ts, state.lang) : ''}</span></div>` : ''}
        ${actionsHtml}
        <div class="bubble ${isMe ? 'bubble--me' : 'bubble--them'}"
          data-action="chat:bubble:tap" data-msg-id="${m.id || ''}">
          ${quoteHtml}${textHtml}
        </div>
        ${reactHtml}
        ${isMe ? `<div class="bubble-time">${m.ts ? timeAgo(m.ts, state.lang) : ''}</div>` : ''}
      </div>
    </div>
  `;
}

function _reactionsHtml(m, cu, roomKey) {
  const r = m.reactions;
  if (!r || typeof r !== 'object') return '';
  const entries = Object.entries(r).filter(([, users]) =>
    users && typeof users === 'object' && Object.keys(users).length > 0
  );
  if (!entries.length) return '';
  return `<div class="bubble-reactions">
    ${entries.map(([emoji, users]) => {
      const count = Object.keys(users).length;
      const mine  = !!users[cu];
      return `<button class="reaction-chip${mine ? ' reaction-chip--mine' : ''}"
        data-action="chat:react" data-msg-id="${m.id}" data-emoji="${emoji}" data-room-key="${roomKey}">
        ${emoji}${count > 1 ? ` ${count}` : ''}
      </button>`;
    }).join('')}
  </div>`;
}

// ── DM List ────────────────────────────────────────────────
function _renderDMList(cu, threads) {
  const members = Object.entries(state.db.members || {})
    .filter(([key, m]) => key !== cu && !m.ghost)
    .map(([key, m]) => {
      const thread = threads.find(t => t.partner === key);
      return { key, m, thread };
    })
    .sort((a, b) => {
      const at = a.thread?.lastTs || 0;
      const bt = b.thread?.lastTs || 0;
      return bt - at;
    });

  if (!members.length) {
    return emptyState('👥', t('chatDMListEmpty'), t('chatDMListEmptySub'));
  }

  return `
    <div class="dm-list">
      ${members.map(({ key, m, thread }) => {
        const grad    = avatarGradient(key);
        const initials= key.slice(0, 2).toUpperCase();
        const lastMsg  = thread?.lastText || '';
        const lastTs   = thread?.lastTs   || 0;
        const unread   = thread?.unread   || 0;
        const online   = m.online === true;

        const isFocused = key === _dmFocusHandle;
        return `<button class="dm-row${isFocused ? ' dm-row--focused' : ''}" data-action="chat:dm:open" data-partner="${esc(key)}">
          <div class="dm-row__avatar-wrap">
            <div class="dm-row__avatar" style="background:${m.avatar ? 'transparent' : grad}">${m.avatar ? `<img src="${esc(m.avatar)}" alt="${initials}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block">` : initials}</div>
            ${online ? '<span class="dm-row__online"></span>' : ''}
          </div>
          <div class="dm-row__body">
            <div class="dm-row__name">${esc(m.name || fbDec(key))}${(() => {
              // New team system takes priority
              const teamName = m.team_id ? state.db.teams?.[m.team_id]?.name : null;
              if (teamName) return ` <span style="font-size:10px;color:var(--fg-3);font-weight:400">· 🏢 ${esc(teamName)}</span>`;
              // Fall back to old groups
              if (Object.keys(state.db.groups||{}).length > 1) {
                const grp = Object.values(state.db.groups||{}).find(g => (g.members||[]).includes(key));
                if (grp) return ` <span style="font-size:10px;color:var(--fg-3);font-weight:400">· ${esc(grp.name)}</span>`;
              }
              return '';
            })()}</div>
            <div class="dm-row__preview">${esc(lastMsg.slice(0, 48) || t('chatDMPreview'))}</div>
          </div>
          <div class="dm-row__aside">
            ${lastTs ? `<div class="dm-row__time">${timeAgo(lastTs, state.lang)}</div>` : ''}
            ${unread > 0 ? `<span class="dm-row__pip">${unread}</span>` : ''}
          </div>
        </button>`;
      }).join('')}
    </div>
  `;
}

// ── DM Thread ──────────────────────────────────────────────
function _renderDMThread(el, cu, partner, { atBottom = true, savedScrollTop = 0 } = {}) {
  const u       = state.db.members?.[partner] || {};
  const name    = u.name || fbDec(partner);
  const grad    = avatarGradient(partner);
  const roomKey = [cu, partner].sort().join('__');
  const msgs    = _dmMessages(cu, partner);

  _activeBubbleId = null;

  // Mark all incoming unread messages as read so the DM pip clears
  const raw = state.db.chat?.dm?.[roomKey]?.messages || {};
  Object.entries(raw)
    .filter(([, m]) => m.from !== cu && !m.read)
    .forEach(([id]) => writeDB(`chat/dm/${roomKey}/messages/${id}/read`, true));

  el.innerHTML = `
    <div class="chat-layout">
      <div class="chat-dm-header">
        <button class="chat-back-btn" data-action="chat:dm:back" aria-label="Zurück">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
        </button>
        <div class="dm-header-avatar" style="background:${u.avatar ? 'transparent' : grad}">${u.avatar ? `<img src="${esc(u.avatar)}" alt="${partner.slice(0,2).toUpperCase()}" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block">` : partner.slice(0,2).toUpperCase()}</div>
        <div class="dm-header-name">@${esc(name)}</div>
        ${u.online ? `<span class="dm-header-online">● ${(t('online') || 'online').toLowerCase()}</span>` : ''}
      </div>

      <div class="pool-messages" id="pool-messages" style="flex:1">
        ${msgs.length === 0
          ? emptyState('✉️', `@${esc(name)}`, t('chatDMEmpty'), { size: 'sm' })
          : msgs.map(m => _poolBubble(m, cu, { roomKey })).join('')
        }
      </div>

      ${_typingIndicatorHtml(cu)}
      <form class="chat-input-bar" id="chat-dm-form" action="javascript:void(0)">
        <textarea
          class="chat-input" id="chat-dm-input"
          rows="1" maxlength="400"
          placeholder="${t('chatDMPlaceholder').replace('{name}', esc(name))}"
          data-action="chat:dm:input"
          autocomplete="off"
        ></textarea>
        <button type="submit" class="chat-send-btn" aria-label="${t('chatSend') || 'Senden'}">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
        </button>
      </form>
    </div>
  `;

  _registerHandlers(cu);
  if (_replyTo) _showReplyBar();
  if (atBottom) {
    _scrollToBottom();
  } else {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const box = document.getElementById('pool-messages');
      if (box && savedScrollTop) box.scrollTop = savedScrollTop;
    }));
  }
  document.getElementById('chat-dm-input')?.focus();
}

// ── Data helpers ───────────────────────────────────────────
function _poolMessages() {
  const raw = state.db.chat?.pool?.messages || {};
  let msgs = Object.entries(raw)
    .map(([id, m]) => ({ id, ...m }))
    .filter(m => m.text && (m.from || m.type === 'system'))
    .filter(m => _showSysMsgs || m.type !== 'system')
    .sort((a, b) => (a.ts || 0) - (b.ts || 0))
    .slice(-400);
  if (_searchQuery) {
    const q = _searchQuery.toLowerCase();
    msgs = msgs.filter(m =>
      (m.text || '').toLowerCase().includes(q) ||
      fbDec(m.from || '').toLowerCase().includes(q)
    );
  }
  return msgs;
}

function _dmMessages(cu, partner) {
  const roomKey = [cu, partner].sort().join('__');
  const raw = state.db.chat?.dm?.[roomKey]?.messages || {};
  return Object.entries(raw)
    .map(([id, m]) => ({ id, ...m }))
    .filter(m => m.text && m.from)
    .sort((a, b) => (a.ts || 0) - (b.ts || 0))
    .slice(-150);
}

function _dmThreads(cu) {
  const chat = state.db.chat?.dm || {};
  return Object.entries(chat)
    .filter(([roomKey]) => roomKey.includes(cu))
    .map(([roomKey, room]) => {
      const partner = roomKey.split('__').find(k => k !== cu) || '';
      const msgs    = Object.values(room.messages || {}).sort((a, b) => (b.ts || 0) - (a.ts || 0));
      const last    = msgs[0] || null;
      const unread  = msgs.filter(m => m.from !== cu && !m.read).length;
      return { partner, lastText: last?.text || '', lastTs: last?.ts || 0, unread };
    })
    .filter(th => !!state.db.members?.[th.partner] && !state.db.members[th.partner].ghost);
}

// ── Re-render messages area only (preserves input / reply bar) ──
function _rerenderMessages() {
  const cu = state.currentUser;
  if (!cu) return;
  const msgsBox = document.getElementById('pool-messages');
  if (!msgsBox) return;

  if (_dmPartner) {
    const roomKey = [cu, _dmPartner].sort().join('__');
    const msgs = _dmMessages(cu, _dmPartner);
    msgsBox.innerHTML = msgs.length === 0
      ? emptyState('✉️', `@${esc(_dmPartner)}`, t('chatDMEmpty'), { size: 'sm' })
      : msgs.map(m => _poolBubble(m, cu, { roomKey })).join('');
  } else {
    const msgs = _poolMessages();
    msgsBox.innerHTML = msgs.length === 0
      ? '<div class="pool-messages-empty"></div>'
      : msgs.map(m => _poolBubble(m, cu)).join('');
  }
}

// ── Reply bar ──────────────────────────────────────────────
function _showReplyBar() {
  document.getElementById('reply-bar')?.remove();
  if (!_replyTo) return;
  const form = document.getElementById('chat-pool-form') || document.getElementById('chat-dm-form');
  if (!form) return;
  form.insertAdjacentHTML('beforebegin', `
    <div class="reply-bar" id="reply-bar">
      <span class="reply-bar__icon">↩</span>
      <div class="reply-bar__body">
        <div class="reply-bar__from">@${esc(_replyTo.from)}</div>
        <div class="reply-bar__text">${esc((_replyTo.text || '').slice(0, 60))}</div>
      </div>
      <button class="reply-bar__close" data-action="chat:reply:cancel">✕</button>
    </div>
  `);
}

// ── Chat cleanup — trim old messages in Firebase (no Cloud Functions on Spark plan) ──
// Higher limits so messages survive longer. Only admins trim the pool to avoid
// race-condition mass-deletes when many members send simultaneously.
const POOL_MAX = 500, POOL_KEEP = 400;
const DM_MAX   = 200, DM_KEEP  = 150;

function _trimPoolMessages(cu) {
  // Only admins trim pool messages to prevent race-condition mass-deletion
  if (state.db.members?.[cu]?.role !== 'admin') return;
  const raw = state.db.chat?.pool?.messages || {};
  const keys = Object.keys(raw);
  if (keys.length <= POOL_MAX) return;
  // Sort by ts ascending, delete oldest
  const sorted = keys.sort((a, b) => (raw[a].ts || 0) - (raw[b].ts || 0));
  sorted.slice(0, keys.length - POOL_KEEP).forEach(id => writeDB(`chat/pool/messages/${id}`, null));
}

function _trimDMMessages(roomKey) {
  const raw = state.db.chat?.dm?.[roomKey]?.messages || {};
  const keys = Object.keys(raw);
  if (keys.length <= DM_MAX) return;
  const sorted = keys.sort((a, b) => (raw[a].ts || 0) - (raw[b].ts || 0));
  sorted.slice(0, keys.length - DM_KEEP).forEach(id => writeDB(`chat/dm/${roomKey}/messages/${id}`, null));
}

// ── Send helpers ───────────────────────────────────────────
function _sendPool(cu) {
  const input = document.getElementById('chat-pool-input');
  const text  = input?.value?.trim();
  if (!text) return;
  input.value = '';
  input.style.height = '';
  const msgId = `${Date.now()}_${cu}`;
  const msg   = { from: cu, text, ts: Date.now() };

  if (_replyTo) {
    msg.replyTo = { from: _replyTo.from, text: _replyTo.text.slice(0, 80) };
    if (_replyTo.msgId) msg.replyTo.msgId = _replyTo.msgId;
    _replyTo = null;
    document.getElementById('reply-bar')?.remove();
  }

  // Clear typing indicator and skip the DB-echo re-render
  _clearTyping();
  _skipNextRender = true;
  writeDB(`chat/pool/messages/${msgId}`, msg);
  _trimPoolMessages(cu);
  const msgs = document.getElementById('pool-messages');
  if (msgs) {
    const empty = msgs.querySelector('.empty-state');
    if (empty) empty.remove();
    msgs.insertAdjacentHTML('beforeend', _poolBubble(msg, cu));
  }
  _scrollToBottom();
  input.focus();

  // Nova auto-pilot: check trigger words
  const senderLang = state.db.members?.[cu]?.lang || state.lang || 'de';
  import('../features/nova.js').then(m => m.checkAutoTrigger(text, 'pool', senderLang));
}

function _sendDM(cu, partner) {
  const input = document.getElementById('chat-dm-input');
  const text  = input?.value?.trim();
  if (!text || !partner) return;
  input.value = '';
  input.style.height = '';
  const roomKey = [cu, partner].sort().join('__');
  const msgId   = `${Date.now()}_${cu}`;
  const msg     = { from: cu, to: partner, text, ts: Date.now() };

  if (_replyTo) {
    msg.replyTo = { from: _replyTo.from, text: _replyTo.text.slice(0, 80) };
    if (_replyTo.msgId) msg.replyTo.msgId = _replyTo.msgId;
    _replyTo = null;
    document.getElementById('reply-bar')?.remove();
  }

  _clearTyping();
  _skipNextRender = true;
  writeDB(`chat/dm/${roomKey}/messages/${msgId}`, msg);
  _trimDMMessages(roomKey);
  const msgs = document.getElementById('pool-messages');
  if (msgs) {
    const empty = msgs.querySelector('.empty-state');
    if (empty) empty.remove();
    msgs.insertAdjacentHTML('beforeend', _poolBubble(msg, cu, { roomKey }));
  }
  _scrollToBottom();
  input.focus();
}

function _autoResize(el) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 96) + 'px';
}

function _scrollToBottom() {
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const box = document.getElementById('pool-messages');
    if (box) box.scrollTop = box.scrollHeight;
  }));
}

let _scrollBtnListenerAdded = false;

function _setupScrollButton() {
  const box = document.getElementById('pool-messages');
  const btn = document.getElementById('scroll-bottom-btn');
  if (!box || !btn) return;
  if (_scrollBtnListenerAdded) return;
  _scrollBtnListenerAdded = true;
  box.addEventListener('scroll', () => {
    const fromBottom = box.scrollHeight - box.scrollTop - box.clientHeight;
    if (btn) btn.hidden = fromBottom < 200;
  }, { passive: true });
}

function _showScrollButton() {
  const btn = document.getElementById('scroll-bottom-btn');
  if (btn) btn.hidden = false;
}

// ── Handlers ───────────────────────────────────────────────
function _registerHandlers(cu) {
  // iOS Safari only keeps keyboard open on form submit — not on button tap.
  // Wrapping the input bar in <form> with type="submit" button is the only reliable fix.
  document.getElementById('chat-pool-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    _sendPool(cu);
  });
  document.getElementById('chat-dm-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    _sendDM(cu, _dmPartner);
  });

  on('chat:tab', (el) => {
    _clearTyping();
    _chatTab      = el.dataset.tab || 'pool';
    _dmPartner    = null;
    _dmFocusHandle = null;
    _replyTo      = null;
    _activeBubbleId = null;
    render();
  });

  on('chat:pool:send', () => _sendPool(cu));

  on('chat:pool:input', (el, e) => {
    if (e.type === 'keydown' && e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      _sendPool(cu);
    } else if (e.type === 'input') {
      _autoResize(el);
      _onTyping();
    }
  });

  on('chat:dm:open', (el) => {
    _dmPartner     = el.dataset.partner;
    _dmFocusHandle = null;
    _replyTo       = null;
    _activeBubbleId = null;
    render();
  });

  on('chat:dm:back', () => {
    _clearTyping();
    _dmPartner = null;
    _replyTo   = null;
    _activeBubbleId = null;
    render();
  });

  on('chat:dm:send', () => _sendDM(cu, _dmPartner));

  on('chat:dm:input', (el, e) => {
    if (e.type === 'keydown' && e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      _sendDM(cu, _dmPartner);
    } else if (e.type === 'input') {
      _autoResize(el);
      _onTyping();
    }
  });

  // ── Ticket 4: Bubble tap → action bar ───────────────────
  on('chat:bubble:tap', (el) => {
    const msgId = el.dataset.msgId;
    if (!msgId) return;
    _activeBubbleId = (_activeBubbleId === msgId) ? null : msgId;
    _rerenderMessages();
  });

  // ── Ticket 4: Emoji reaction toggle ─────────────────────
  on('chat:react', (el) => {
    const msgId   = el.dataset.msgId;
    const emoji   = el.dataset.emoji;
    const roomKey = el.dataset.roomKey || '';
    if (!msgId || !emoji) return;

    _activeBubbleId = null;

    const path = roomKey
      ? `chat/dm/${roomKey}/messages/${msgId}/reactions/${emoji}/${cu}`
      : `chat/pool/messages/${msgId}/reactions/${emoji}/${cu}`;

    const already = roomKey
      ? !!state.db.chat?.dm?.[roomKey]?.messages?.[msgId]?.reactions?.[emoji]?.[cu]
      : !!state.db.chat?.pool?.messages?.[msgId]?.reactions?.[emoji]?.[cu];

    // Optimistic update: mutate state.db immediately so re-render shows the change
    const msgStore = roomKey
      ? state.db.chat?.dm?.[roomKey]?.messages
      : state.db.chat?.pool?.messages;
    if (msgStore?.[msgId]) {
      if (!msgStore[msgId].reactions) msgStore[msgId].reactions = {};
      if (!msgStore[msgId].reactions[emoji]) msgStore[msgId].reactions[emoji] = {};
      if (already) {
        delete msgStore[msgId].reactions[emoji][cu];
      } else {
        msgStore[msgId].reactions[emoji][cu] = true;
      }
    }

    writeDB(path, already ? null : true);
    _rerenderMessages();

    // Bounce animation on newly added reaction chip
    if (!already) {
      requestAnimationFrame(() => {
        document.querySelectorAll(
          `[data-action="chat:react"][data-msg-id="${msgId}"][data-emoji="${emoji}"]`
        ).forEach(chip => {
          chip.classList.add('reaction-chip--bounce');
          setTimeout(() => chip.classList.remove('reaction-chip--bounce'), 500);
        });
      });
    }
  });

  // ── Ticket 4: Reply ──────────────────────────────────────
  on('chat:reply', (el) => {
    _replyTo = { from: el.dataset.msgFrom || '', text: el.dataset.msgText || '', msgId: el.dataset.msgId || '' };
    _activeBubbleId = null;
    _rerenderMessages();
    _showReplyBar();
    setTimeout(() => {
      (document.getElementById('chat-pool-input') ||
       document.getElementById('chat-dm-input'))?.focus();
    }, 50);
  });

  on('chat:reply:cancel', () => {
    _replyTo = null;
    document.getElementById('reply-bar')?.remove();
  });

  // ── Jump to original message on quote / banner click ────────
  on('chat:jump', (el) => {
    const msgId = el.dataset.msgId;
    if (!msgId) return;
    const target = document.querySelector(
      `.bubble[data-msg-id="${CSS.escape(msgId)}"], .nova-bubble-row[data-msg-id="${CSS.escape(msgId)}"]`
    );
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    target.classList.add('bubble--highlight');
    setTimeout(() => target.classList.remove('bubble--highlight'), 1600);
    // Show scroll-to-bottom so user can return to current conversation
    _showScrollButton();
  });

  on('chat:scroll:bottom', () => {
    _scrollToBottom();
  });

  // ── Admin: delete message ────────────────────────────────
  on('chat:msg:delete', async (el) => {
    const msgId   = el.dataset.msgId;
    const roomKey = el.dataset.roomKey || '';
    if (!msgId) return;
    const { confirm } = await import('../components/modal.js');
    const ok = await confirm(t('confirmDeleteMsg') || 'Nachricht löschen?', t('confirmDeleteMsgSub') || 'Diese Aktion ist nicht rückgängig zu machen.');
    if (!ok) return;
    _activeBubbleId = null;
    const path = roomKey
      ? `chat/dm/${roomKey}/messages/${msgId}`
      : `chat/pool/messages/${msgId}`;
    writeDB(path, null);
    _rerenderMessages();
  });

  // ── Nova KI Modal ──────────────────────────────────────
  on('chat:nova:open', () => {
    _novaPrefillContext = '';
    _novaPendingReply   = null;
    openModal({
      id:    'nova-modal',
      title: '👑 Nova KI',
      body:  _buildNovaModal(),
    });
    setTimeout(() => document.getElementById('nova-context')?.focus(), 100);
  });

  // ── Admin: Nova direkt auf Nachricht antworten lassen ──
  on('chat:nova:reply', (el) => {
    _novaPrefillContext = el.dataset.msgText || '';
    _novaPendingReply   = {
      from: el.dataset.msgFrom || '',
      text: (el.dataset.msgText || '').slice(0, 80),
      msgId: el.dataset.msgId || '',
    };
    _activeBubbleId = null;
    _rerenderMessages();
    openModal({
      id:    'nova-modal',
      title: '👑 Nova KI',
      body:  _buildNovaModal(),
    });
    setTimeout(() => {
      const ctx = document.getElementById('nova-context');
      if (ctx) { ctx.value = _novaPrefillContext; _autoResize(ctx); }
      ctx?.focus();
    }, 100);
  });

  on('chat:nova:generate', async () => {
    const ctxEl   = document.getElementById('nova-context');
    const instrEl = document.getElementById('nova-instruct');
    const langEl  = document.getElementById('nova-lang');
    const preEl   = document.getElementById('nova-preview');
    const genBtn  = document.getElementById('nova-gen-btn');
    if (!ctxEl || !preEl) return;

    const ctx   = ctxEl.value.trim();
    if (!ctx) { toast('Bitte einen Kontext eingeben', 'warning'); return; }

    const adminKey = state.db?.settings?.nova?.adminKey;
    if (!adminKey) {
      toast(t('novaKeyMissing') || 'Nova-Key fehlt. Bitte Worker-URL + Key in Firebase eintragen.', 'error', 5000);
      return;
    }

    if (genBtn) { genBtn.disabled = true; genBtn.textContent = t('novaGenerating') || 'Generiere…'; }
    if (preEl) { preEl.textContent = ''; preEl.classList.add('nova-modal__preview--empty'); }

    const { callNova } = await import('../features/nova.js');
    const result = await callNova(ctx, instrEl?.value?.trim() || '', langEl?.value || '', adminKey);

    if (genBtn) { genBtn.disabled = false; genBtn.textContent = t('novaGenerate') || '✨ Nova generieren'; }

    if (!result?.reply) {
      toast('Nova-Fehler: ' + (result?.error || 'unbekannt'), 'error', 8000);
      return;
    }

    if (preEl) {
      preEl.textContent = result.reply;
      preEl.classList.remove('nova-modal__preview--empty');
      preEl.dataset.reply = result.reply;
      preEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    toast('✨ Nova bereit!', 'success', 3000);
    const postBtn = document.getElementById('nova-post-btn');
    if (postBtn) postBtn.disabled = false;
  });

  on('chat:nova:post', async () => {
    const preEl = document.getElementById('nova-preview');
    const reply = preEl?.dataset?.reply || preEl?.textContent?.trim();
    if (!reply) return;

    // Show nova typing for 1.5s before post appears
    _novaTypingForUI = true;
    _patchTypingIndicator(cu);

    const pendingReply = _replyTo ? { ..._replyTo } : (_novaPendingReply ? { ..._novaPendingReply } : null);
    if (_replyTo) {
      _replyTo = null;
      document.getElementById('reply-bar')?.remove();
    }
    _novaPendingReply   = null;
    _novaPrefillContext = '';

    closeModal('nova-modal');

    await new Promise(r => setTimeout(r, 1400));

    const { postAsNova } = await import('../features/nova.js');
    await postAsNova(reply, 'pool', pendingReply);

    _novaTypingForUI = false;
    _patchTypingIndicator(cu);
    toast(t('novaPostedToast') || 'Nova hat geantwortet 👑', 'success');
  });

  on('chat:nova:discard', () => {
    _novaPrefillContext = '';
    _novaPendingReply   = null;
    closeModal('nova-modal');
  });

  // ── Pin/Unpin message ────────────────────────────────────
  on('chat:pin', (el) => {
    const msgId   = el.dataset.msgId;
    const msgText = el.dataset.msgText;
    const msgFrom = el.dataset.msgFrom;
    if (!msgId) return;
    _activeBubbleId = null;
    writeDB('chat/pool/pinned', { msgId, text: msgText, from: msgFrom, pinnedAt: Date.now() });
    render();
  });

  on('chat:pin:dismiss', () => {
    writeDB('chat/pool/pinned', null);
    render();
  });

  // ── Chat Search ──────────────────────────────────────────
  on('chat:sys:toggle', () => {
    _showSysMsgs = !_showSysMsgs;
    try { localStorage.setItem('nova_showSysMsgs', _showSysMsgs); } catch {}
    render();
  });

  on('chat:search:toggle', () => {
    _searchIsOpen = !_searchIsOpen;
    if (!_searchIsOpen) _searchQuery = '';
    render();
    if (_searchIsOpen) {
      requestAnimationFrame(() => document.getElementById('chat-search-input')?.focus());
    }
  });

  on('chat:search:clear', () => {
    _searchQuery  = '';
    _searchIsOpen = false;
    render();
  });

  on('chat:search:input', (el, e) => {
    if (e.type !== 'input') return;
    _searchQuery = el.value;
    const msgsBox = document.getElementById('pool-messages');
    if (!msgsBox) return;
    const msgs = _poolMessages();
    msgsBox.innerHTML = msgs.length === 0
      ? emptyState('🔍', 'Kein Treffer', `Keine Nachrichten mit „${esc(_searchQuery)}"`, { size: 'sm' })
      : msgs.map(m => _poolBubble(m, cu)).join('');
  });
}

function _buildNovaModal() {
  const LANGS = [
    { v: '', l: '🌍 Auto (Sprache der Frage)' },
    { v: 'Deutsch', l: 'Deutsch' },
    { v: 'English', l: 'English' },
    { v: 'Bahasa Indonesia', l: 'Bahasa Indonesia' },
    { v: 'Italiano', l: 'Italiano' },
    { v: 'Español', l: 'Español' },
    { v: 'Türkçe', l: 'Türkçe' },
    { v: 'العربية', l: 'العربية' },
    { v: '中文', l: '中文' },
    { v: '日本語', l: '日本語' },
    { v: 'Polski', l: 'Polski' },
  ];
  return `
    <div class="nova-modal">
      <div class="nova-modal__field">
        <div class="nova-modal__label">${t('novaContextLabel') || 'Kontext / Frage'}</div>
        <textarea id="nova-context" rows="3" maxlength="600"
          placeholder="z.B. Warum verliere ich Views?"></textarea>
      </div>
      <div class="nova-modal__field">
        <div class="nova-modal__label">${t('novaInstructLabel') || 'Zusätzliche Anweisung (optional)'}</div>
        <textarea id="nova-instruct" rows="2" maxlength="300"
          placeholder="z.B. Antworte motivierend, max. 2 Sätze"></textarea>
      </div>
      <div class="nova-modal__field">
        <div class="nova-modal__label">${t('novaLangLabel') || 'Antwortsprache'}</div>
        <select id="nova-lang">
          ${LANGS.map(l => `<option value="${esc(l.v)}">${esc(l.l)}</option>`).join('')}
        </select>
      </div>
      <div class="nova-modal__preview nova-modal__preview--empty" id="nova-preview"
           data-reply="">
        ${t('novaPreviewEmpty') || 'Nova-Antwort erscheint hier…'}
      </div>
      <div class="nova-modal__actions">
        <button class="nova-modal__btn nova-modal__btn--generate" id="nova-gen-btn"
          data-action="chat:nova:generate">
          ${t('novaGenerate') || '✨ Nova generieren'}
        </button>
        <button class="nova-modal__btn nova-modal__btn--post" id="nova-post-btn"
          data-action="chat:nova:post" disabled>
          ${t('novaPost') || '👑 Als Nova posten'}
        </button>
        <button class="nova-modal__btn nova-modal__btn--discard"
          data-action="chat:nova:discard">
          ${t('novaDiscard') || 'Verwerfen'}
        </button>
      </div>
    </div>
  `;
}

// ── System message i18n rendering ─────────────────────────
function _renderSysMsg(m) {
  const dn = key => state.db.members?.[key]?.name || fbDec(key) || key;

  if (m.event === 'support' && m.owner && m._batch?.length) {
    const owner  = dn(m.owner);
    const names  = m._batch.map(dn);
    if (names.length === 1)
      return (t('sysMsgSupport1') || `🎉 @${names[0]} hat @${owner} supportet`)
        .replace('{s1}', names[0]).replace('{owner}', owner);
    if (names.length === 2)
      return (t('sysMsgSupport2') || `🎉 @${names[0]} und @${names[1]} haben @${owner} supportet`)
        .replace('{s1}', names[0]).replace('{s2}', names[1]).replace('{owner}', owner);
    return (t('sysMsgSupportN') || `🎉 @${names[0]}, @${names[1]} und ${names.length - 2} weitere haben @${owner} supportet`)
      .replace('{s1}', names[0]).replace('{s2}', names[1]).replace('{n}', names.length - 2).replace('{owner}', owner);
  }

  if (m.event === 'milestone' && m.owner && m.count) {
    const owner = dn(m.owner);
    return (t('sysMsgMilestone') || `🔥 @${owner} hat ${m.count} Supporter erreicht!`)
      .replace('{owner}', owner).replace('{n}', m.count);
  }

  if (m.event === 'newMember' && m.username) {
    const display = dn(m.username);
    return (t('sysMsgJoin') || `👋 @${display} ist dem Pool beigetreten`)
      .replace('{user}', display);
  }

  return fbDec(m.text || '');
}
