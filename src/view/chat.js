// The chat box (D172): game messages (what were toasts) and what players type, bottom left of the screen (top
// left with the touch controls up, in the HUD's column: hud.js stack). No background: white text with a dark
// shadow, each player's name in their shirt colour with a white glow (dark shirts) or a black shadow (light ones).
// Game messages are smaller, pale amber and slanted, so they read apart from players' words.
//
// Closed, the newest lines show for a few seconds and fade (CHAT_SHOW, CHAT_GAME_SHOW, CHAT_FADE): at most
// CHAT_LINES, of which at most CHAT_GAME_LINES game messages, so a burst of them cannot push a player's words
// off. Open (Enter, Start, or the chat button on touch screens), every line kept (CHAT_HISTORY) shows and
// scrolls, and a text field takes the keyboard; while it is open the game takes no input and your player
// stands with a phone (main.js, input.js, view/avatar.js).
//
// Player text is only ever set as textContent: never markup, never through hud.js's {token} expansion.

import { CFG } from '../config.js';

const CSS = `
#chat { position: fixed; left: calc(12px + env(safe-area-inset-left)); bottom: 92px; width: min(46vw, 500px); z-index: 4; pointer-events: none;
  font: 15px/1.35 system-ui, sans-serif; color: #fff; text-shadow: 0 1px 2px #000, 0 0 3px rgba(0,0,0,.85); }
#chatLog { display: flex; flex-direction: column; max-height: 38vh; overflow: hidden; overscroll-behavior: contain; }
#chatLog .ln { padding: 1px 0; overflow-wrap: anywhere; transition: none; }
#chatLog .nm { font-weight: 700; }
#chatLog .nm.lt { text-shadow: 0 1px 2px #000, 0 0 3px #000, 0 0 1px #000; }
#chatLog .nm.dk { text-shadow: 0 0 2px #fff, 0 0 4px #fff, 0 0 7px rgba(255,255,255,.75); }
#chatLog .g { color: #f6e2a6; font-style: italic; font-size: .9em; }
#chatLog .g::before { content: '\\2022  '; opacity: .7; font-style: normal; }
#chatLog .me .tx { color: #fff; }
#chat.open { z-index: 17; }
#chat.open #chatLog { overflow-y: auto; pointer-events: auto; scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.4) transparent; }
#chatIn { display: none; margin-top: 6px; gap: 6px; align-items: center; pointer-events: auto; }
#chat.open #chatIn { display: flex; }
#chatIn input { flex: 1; min-width: 0; font: inherit; color: #fff; background: rgba(0,0,0,.28); border: 1px solid rgba(255,255,255,.55); border-radius: 6px;
  padding: 5px 8px; outline: none; text-shadow: 0 1px 2px #000; }
#chatIn input:focus { border-color: #fff; }
#chatIn button { font: 600 14px system-ui, sans-serif; color: #fff; background: rgba(0,0,0,.3); border: 1px solid rgba(255,255,255,.55); border-radius: 6px;
  padding: 5px 10px; cursor: pointer; text-shadow: 0 1px 2px #000; display: none; }
body.touchui #chatIn button { display: inline-block; }
#chatHint { display: none; font-size: 12px; opacity: .85; margin-top: 3px; }
#chat.open #chatHint { display: block; }
body.touchui #top > #chat { position: static; align-self: stretch; width: auto; max-width: min(72vw, 520px); margin-top: 4px; font-size: 14px; }
body.touchui #chatLog { max-height: 30vh; }
body.touchui.chatting #top { z-index: 17; }
#chatBtn { position: fixed; z-index: 16; display: none; right: calc(8px + env(safe-area-inset-right)); top: calc(110px + env(safe-area-inset-top));
  width: 48px; height: 48px; border-radius: 50%; border: 2px solid rgba(255,255,255,.7); background: rgba(20,27,18,.6); color: #fff; padding: 0;
  touch-action: manipulation; align-items: center; justify-content: center; }
#chatBtn svg { width: 26px; height: 24px; pointer-events: none; }
body.touchui.ingame #chatBtn { display: flex; }
#chatBtn.on { background: rgba(232,162,58,.9); color: #201400; border-color: #fff; }
`;
// a speech bubble with three dots
const ICON = '<svg viewBox="0 0 26 24" fill="currentColor"><path d="M4 2h18a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H11l-6 5v-5H4a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3z"/>' +
  '<circle cx="8" cy="10" r="1.7" fill="#14201a"/><circle cx="13" cy="10" r="1.7" fill="#14201a"/><circle cx="18" cy="10" r="1.7" fill="#14201a"/></svg>';
// quick lines for a gamepad with no keyboard out (D-pad left / right with the box open)
export const QUICK = ['Timber!', 'Look out below!', 'Clear?', 'All clear', 'On my way', 'Need a hand here', 'Rope is tied off', 'Nice cut!', 'Yes', 'No', 'Thanks!'];
const HINT = {
  kb: 'Enter sends  ·  Esc closes  ·  mouse wheel scrolls',
  pad: 'Start sends  ·  B closes  ·  D-pad ◀ ▶ quick lines  ·  right stick scrolls  ·  Steam Deck: STEAM + X opens the keyboard',
  touch: '',
};

export class Chat {
  /**
   * who(id): { name, color } of a player (color 0xRRGGBB). send(text): what the player typed, to go to the host.
   * opened(on): the box opened or closed (main.js tells the input and the host).
   */
  constructor(who, send, opened) {
    this.who = who; this.send = send; this.opened = opened;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    const el = this.el = document.createElement('div'); el.id = 'chat'; el.className = 'hud';
    const log = this.log = document.createElement('div'); log.id = 'chatLog';
    const row = document.createElement('div'); row.id = 'chatIn';
    const f = this.field = document.createElement('input');
    f.type = 'text'; f.autocomplete = 'off'; f.spellcheck = true; f.enterKeyHint = 'send'; f.placeholder = 'Say something';
    f.setAttribute('aria-label', 'Chat message');
    const bSend = document.createElement('button'); bSend.textContent = 'Send';
    const bX = document.createElement('button'); bX.textContent = '✕'; bX.title = 'Close the chat';
    row.append(f, bSend, bX);
    const hint = this.hint = document.createElement('div'); hint.id = 'chatHint';
    el.append(log, row, hint);
    document.body.appendChild(el);

    const btn = this.btn = document.createElement('button'); btn.id = 'chatBtn'; btn.innerHTML = ICON; btn.title = 'Chat';
    // opened straight from the tap, so the phone's keyboard comes up with the field's focus
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (this.isOpen) this.close(); else this.open('touch'); });
    document.body.appendChild(btn);

    this.lines = [];             // {el, t (performance.now() ms), game, a: last opacity written}
    this.isOpen = false; this.quick = -1;
    f.addEventListener('keydown', (e) => {
      e.stopPropagation();       // the game's keys (input.js) and Enter-to-open never see what is typed here
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); this.submit(); }
      else if (e.key === 'Escape') { e.preventDefault(); this.close(); }
      else if (e.key === 'Tab') e.preventDefault();
      else if (e.key === 'PageUp' || e.key === 'PageDown') { e.preventDefault(); this.scroll(e.key === 'PageUp' ? 6 : -6); }
    });
    f.addEventListener('keyup', (e) => e.stopPropagation());
    bSend.addEventListener('click', (e) => { e.preventDefault(); this.submit(); });
    bX.addEventListener('click', (e) => { e.preventDefault(); this.close(); });
    for (const b of [bSend, bX]) b.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); });   // keep the field's focus
    // with the pointer locked (playing with a mouse) the wheel reaches the window, not the box: scroll it here
    window.addEventListener('wheel', (e) => { if (this.isOpen && document.pointerLockElement) this.log.scrollTop += e.deltaY; }, { passive: true });
    this.setMax();
  }

  setMax() { this.field.maxLength = Math.max(1, Math.round(CFG.CHAT_MAX)); }

  /** A game message (already put into words for this device: hud.js describe). */
  game(text) { this.add(null, text); }

  /** Player id said text (cleaned by the host). */
  say(id, text, mine) { this.add(id, text, mine); }

  add(id, text, mine = false) {
    const d = document.createElement('div');
    d.className = 'ln' + (id === null ? ' g' : '') + (mine ? ' me' : '');
    if (id === null) d.textContent = text;
    else {
      const w = this.who(id), nm = document.createElement('span'), tx = document.createElement('span');
      nm.className = 'nm ' + (luma(w.color) < 0.42 ? 'dk' : 'lt');
      nm.style.color = '#' + (w.color >>> 0).toString(16).padStart(6, '0');
      nm.textContent = w.name; tx.className = 'tx'; tx.textContent = ': ' + text;
      d.append(nm, tx);
    }
    const stick = this.isOpen && this.log.scrollHeight - this.log.scrollTop - this.log.clientHeight < 8;   // reading the newest: stay with it
    this.log.appendChild(d);
    this.lines.push({ el: d, t: performance.now(), game: id === null, a: -1 });
    while (this.lines.length > Math.max(10, CFG.CHAT_HISTORY)) this.lines.shift().el.remove();
    if (stick) this.log.scrollTop = this.log.scrollHeight;
  }

  /** Open the box: device 'kb', 'pad' or 'touch' (for the hint line). */
  open(device) {
    if (this.isOpen) return;
    this.isOpen = true; this.quick = -1; this.setMax();
    this.el.classList.add('open'); this.btn.classList.add('on'); document.body.classList.add('chatting');
    this.hint.textContent = device in HINT ? HINT[device] : HINT.kb;
    this.field.value = '';
    for (const L of this.lines) { L.el.style.display = ''; L.el.style.opacity = ''; L.a = -1; }
    this.log.scrollTop = this.log.scrollHeight;
    this.field.focus({ preventScroll: true });
    this.opened(true);
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.el.classList.remove('open'); this.btn.classList.remove('on'); document.body.classList.remove('chatting');
    this.field.blur(); this.field.value = '';
    this.log.scrollTop = this.log.scrollHeight;
    this.opened(false);
  }

  submit() {
    const t = this.field.value.trim();
    if (t) this.send(t);
    this.close();
  }

  /** Scroll the open history by n lines (+ = back in time). */
  scroll(n) { this.log.scrollTop -= n * 20; }

  /** A gamepad press with the box open (input.js CHAT_PAD). */
  pad(what) {
    if (what === 'send') this.submit();
    else if (what === 'close') this.close();
    else if (what === 'prev' || what === 'next') {
      const n = QUICK.length;
      this.quick = this.quick < 0 ? (what === 'next' ? 0 : n - 1) : (this.quick + (what === 'next' ? 1 : n - 1)) % n;
      this.field.value = QUICK[this.quick];
    }
  }

  /** Once a frame: fade the lines of the closed box. inGame: show the touch screen's chat button. */
  update(inGame) {
    document.body.classList.toggle('ingame', !!inGame);
    if (this.isOpen) return;
    const now = performance.now();
    let shown = 0, games = 0;
    for (let i = this.lines.length - 1; i >= 0; i--) {
      const L = this.lines[i], age = (now - L.t) / 1000, life = L.game ? CFG.CHAT_GAME_SHOW : CFG.CHAT_SHOW;
      let a = age < life ? 1 : Math.max(0, 1 - (age - life) / Math.max(0.05, CFG.CHAT_FADE));
      if (a > 0 && (shown >= CFG.CHAT_LINES || (L.game && games >= CFG.CHAT_GAME_LINES))) a = 0;
      if (a > 0) { shown++; if (L.game) games++; }
      const q = Math.round(a * 50) / 50;
      if (q !== L.a) { L.a = q; L.el.style.display = q > 0 ? '' : 'none'; L.el.style.opacity = q < 1 ? String(q) : ''; }
    }
  }
}

/** Relative brightness 0..1 of 0xRRGGBB (sRGB weights, no gamma: enough to pick a glow or a shadow). */
function luma(c) { return (0.299 * ((c >> 16) & 255) + 0.587 * ((c >> 8) & 255) + 0.114 * (c & 255)) / 255; }
