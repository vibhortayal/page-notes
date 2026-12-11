// @ts-check
/* Page Notes ports: the private channel between the page script and the two extension frames (picker, editor).
 *
 * Why: keys typed in a frame that belongs to the extension never reach the page, so a site's own shortcuts
 * (Gmail) cannot swallow them. The page script and a frame talk over a MessageChannel. The page itself never
 * gets a way to post into it: the frame accepts exactly one "init" that carries the secret token from its own
 * address, and after that only listens to the port.
 *
 * Everything that crosses the port is checked by the validators here, in both directions. They are pure
 * functions, so they are unit tested without a browser. */
(function (root) {
  'use strict';

  var TOKEN_RE = /^[A-Za-z0-9_-]{24,64}$/;
  var MAX_TEXT = 2000;
  var TABS = ['emoji', 'gif'];

  /** A new random token (24 characters, URL-safe). Pass crypto in so tests can fake it. */
  function newToken(cryptoObj) {
    var c = cryptoObj || (typeof crypto !== 'undefined' ? crypto : root.crypto);
    var bytes = new Uint8Array(18);
    c.getRandomValues(bytes);
    var s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_');
  }

  /** The token in a frame's address ("#token"), or null when it is missing or malformed. */
  function tokenFromHash(hash) {
    var t = String(hash || '').replace(/^#/, '');
    return TOKEN_RE.test(t) ? t : null;
  }

  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function int(v, min, max) { return typeof v === 'number' && isFinite(v) && Math.floor(v) === v && v >= min && v <= max; }
  function color(v) { return typeof v === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(v); }

  /**
   * Does this window message count as the one init a frame accepts?
   * It must be an object of type "init" whose token equals the frame's own token, and carry exactly one port.
   */
  function checkInit(data, ports, token) {
    if (!token || !isObj(data) || data.type !== 'init') return false;
    if (typeof data.token !== 'string' || data.token.length !== token.length) return false;
    var diff = 0;
    for (var i = 0; i < token.length; i++) diff |= data.token.charCodeAt(i) ^ token.charCodeAt(i);
    return diff === 0 && !!ports && ports.length === 1;
  }

  /* ---- page script -> picker frame ---- */

  /** init: which tab to show first. */
  function pickerInit(data) {
    if (!isObj(data) || TABS.indexOf(data.tab) < 0) return null;
    return { tab: data.tab };
  }

  /** After init the page may only switch tab. */
  function toPicker(msg) {
    if (isObj(msg) && msg.type === 'tab' && TABS.indexOf(msg.tab) >= 0) return { type: 'tab', tab: msg.tab };
    return null;
  }

  /* ---- picker frame -> page script ---- */

  /**
   * deps.isEmoji(ch) and deps.isGiphyMedia(url) are the page script's own checks; the frame is not trusted.
   * Returns a clean copy of the message, or null.
   */
  function fromPicker(msg, deps) {
    if (!isObj(msg)) return null;
    switch (msg.type) {
      case 'ready': return { type: 'ready' };
      case 'close': return { type: 'close' };
      case 'tab': return TABS.indexOf(msg.tab) >= 0 ? { type: 'tab', tab: msg.tab } : null;
      case 'pick-emoji': return typeof msg.ch === 'string' && deps.isEmoji(msg.ch) ? { type: 'pick-emoji', ch: msg.ch } : null;
      case 'pick-gif':
        if (typeof msg.url !== 'string' || !deps.isGiphyMedia(msg.url)) return null;
        if (!int(msg.w, 1, 2000) || !int(msg.h, 1, 2000)) return null;
        return { type: 'pick-gif', url: msg.url, w: msg.w, h: msg.h };
      default: return null;
    }
  }

  /* ---- page script -> editor frame ---- */

  var FONT_RE = /^[A-Za-z0-9 ,"'_-]{1,120}$/;

  /** init: the text and how it looks, so the frame can sit exactly over the text box. */
  function editorInit(data) {
    if (!isObj(data) || typeof data.text !== 'string' || data.text.length > MAX_TEXT) return null;
    var s = data.style;
    if (!isObj(s)) return null;
    if (!color(s.color) || !(s.bg === 'transparent' || color(s.bg))) return null;
    if (!int(s.fontSize, 6, 200) || !(typeof s.lineHeight === 'number' && s.lineHeight >= 1 && s.lineHeight <= 3)) return null;
    if (!(s.fontWeight === 400 || s.fontWeight === 600)) return null;
    if (!(typeof s.padding === 'string' && /^\d{1,2}px( \d{1,2}px){0,3}$/.test(s.padding))) return null;
    if (typeof s.fontFamily !== 'string' || !FONT_RE.test(s.fontFamily)) return null;
    return {
      text: data.text,
      style: { color: s.color, bg: s.bg, fontSize: s.fontSize, lineHeight: s.lineHeight, fontWeight: s.fontWeight, padding: s.padding, fontFamily: s.fontFamily, shadow: !!s.shadow, scroll: !!s.scroll }
    };
  }

  /**
   * After init the page may ask the frame to take focus, or hand it the keys the person typed while the frame was
   * still starting ("insert", at most one note's worth of text).
   */
  function toEditor(msg) {
    if (!isObj(msg)) return null;
    if (msg.type === 'focus') return { type: 'focus' };
    if (msg.type === 'insert' && typeof msg.text === 'string' && msg.text.length <= MAX_TEXT) return { type: 'insert', text: msg.text };
    return null;
  }

  /* ---- editor frame -> page script ---- */

  function fromEditor(msg) {
    if (!isObj(msg)) return null;
    if (msg.type === 'ready') return { type: 'ready' };
    if (msg.type === 'done') return { type: 'done' };
    if (msg.type === 'text' && typeof msg.text === 'string' && msg.text.length <= MAX_TEXT) return { type: 'text', text: msg.text };
    return null;
  }

  var api = {
    MAX_TEXT: MAX_TEXT, newToken: newToken, tokenFromHash: tokenFromHash, checkInit: checkInit,
    pickerInit: pickerInit, toPicker: toPicker, fromPicker: fromPicker,
    editorInit: editorInit, toEditor: toEditor, fromEditor: fromEditor
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PageNotesPorts = api;
})(typeof self !== 'undefined' ? self : this);
