// @ts-check
/* Page Notes core: pure helpers shared by content script, background and tests. */
(function (root) {
  'use strict';

  var SHARE_PREFIX = 'pn=';
  var MAX_NOTES = 500;
  var MAX_POINTS = 4000;
  var MAX_TEXT = 2000;
  var NOTE_TYPES = ['stroke', 'rect', 'arrow', 'text', 'sticky', 'emoji', 'gif', 'blur'];
  var SENSITIVE_PARAM = /^(token|access_token|id_token|key|api_key|apikey|session|sessionid|sid|auth|code|sig|signature|password|pass|secret|otp)$/i;
  var DENY_HOSTS = [/^mail\.google\.com$/, /^outlook\.(live|office|office365)\.com$/, /^localhost$/, /^127\./, /^10\./, /^192\.168\./, /\.local$/, /\.internal$/, /\.corp$/, /bank/i];

  /** Storage key for notes on one page: origin + path, no query, no hash. */
  function pageKey(href) {
    var u = new URL(href);
    var path = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, '') : u.pathname;
    return 'pn:page:' + u.origin + path;
  }

  /** Storage key for notes on a whole site. */
  function siteKey(href) {
    return 'pn:site:' + new URL(href).origin;
  }

  /** A host name for a button label: cut with "…" when longer than max characters. */
  function shortHost(host, max) {
    var h = String(host || ''), m = max || 24;
    return h.length > m ? h.slice(0, m) + '…' : h;
  }

  /** The URL a share link points at: no hash, and no query when it looks like it holds a secret. */
  function shareBaseUrl(href) {
    var u = new URL(href);
    u.hash = '';
    var risky = [];
    u.searchParams.forEach(function (_v, k) { if (SENSITIVE_PARAM.test(k)) risky.push(k); });
    if (risky.length) u.search = '';
    return { url: u.toString(), strippedQuery: risky.length > 0, riskyParams: risky };
  }

  /** True when a page is on the default list where sharing needs a second click. */
  function isSensitiveHost(href) {
    var u;
    try { u = new URL(href); } catch (e) { return true; /* not a real address: treat as sensitive. Pure helper, so no logging here */ }
    if (u.protocol !== 'https:') return true;
    return DENY_HOSTS.some(function (re) { return re.test(u.hostname); });
  }

  var GIPHY_ID = '[A-Za-z0-9]+';

  /** Read one address. Returns { url } for a GIF, or { error } with why not: 'short' (gph.is), 'clip' (a GIPHY clip, not a GIF) or 'other'. */
  function parseGiphyAddress(text) {
    var u;
    try { u = new URL(String(text).trim()); } catch (e) { return { error: 'other' }; /* not an address: not GIPHY. Pure helper, so no logging here */ }
    if (u.protocol !== 'https:') return { error: 'other' };
    var h = u.hostname.toLowerCase();
    var ok = function (id) { return { url: 'https://media.giphy.com/media/' + id + '/giphy.gif' }; };
    if (/^(media\d*|i)\.giphy\.com$/.test(h)) {
      var m = u.pathname.match(new RegExp('/media/(?:v1\\.[^/]+/)?(' + GIPHY_ID + ')/')) || u.pathname.match(new RegExp('^/(' + GIPHY_ID + ')\\.(?:gif|webp)$'));
      return m ? ok(m[1]) : { error: 'other' };
    }
    if (h === 'gph.is' || h === 'www.gph.is') return { error: 'short' };
    if (h === 'giphy.com' || h === 'www.giphy.com') {
      if (/^\/clips\//.test(u.pathname)) return { error: 'clip' };
      // /gifs/<slug>-<id>, /gifs/<id>, /stickers/..., /embed/<id>, each optionally followed by /fullscreen or /tile
      var g = u.pathname.match(new RegExp('^/(?:gifs|stickers|embed)/(?:[^/]*-)?(' + GIPHY_ID + ')(?:/(?:fullscreen|tile|html5))?/?$'));
      return g ? ok(g[1]) : { error: 'other' };
    }
    return { error: 'other' };
  }

  /**
   * Find a GIPHY GIF in whatever the person pasted: a bare link, a link inside a sentence, GIPHY's embed code,
   * or a media address. Returns { url } or { error: 'empty' | 'short' | 'clip' | 'other' }. The first GIF found wins.
   */
  function parseGiphyInput(input) {
    var text = String(input == null ? '' : input).trim();
    if (!text) return { error: 'empty' };
    var found = text.match(/https?:\/\/[^\s"'<>()[\]]+/gi) || [];
    var reason = 'other';
    for (var i = 0; i < found.length; i++) {
      var r = parseGiphyAddress(found[i].replace(/[.,;!?]+$/, ''));
      if (r.url) return r;
      if (r.error === 'short' || r.error === 'clip') reason = r.error;
    }
    return { error: reason };
  }

  /** Turn whatever was pasted into a safe GIPHY media URL, or null if it holds no GIPHY GIF. */
  function giphyMediaUrl(input) { return parseGiphyInput(input).url || null; }

  function isGiphyMedia(url) {
    return typeof url === 'string' && /^https:\/\/media\.giphy\.com\/media\/[A-Za-z0-9]+\/giphy\.gif$/.test(url);
  }

  /** Ramer-Douglas-Peucker simplification for a stroke, keeps it short in share links. */
  function simplify(points, tolerance) {
    if (!points || points.length < 3) return points ? points.slice() : [];
    var tol = tolerance == null ? 1 : tolerance;
    var keep = new Array(points.length);
    keep[0] = keep[points.length - 1] = true;
    var stack = [[0, points.length - 1]];
    while (stack.length) {
      var seg = stack.pop(), a = seg[0], b = seg[1], maxD = 0, idx = -1;
      for (var i = a + 1; i < b; i++) {
        var d = distToSegment(points[i], points[a], points[b]);
        if (d > maxD) { maxD = d; idx = i; }
      }
      if (maxD > tol && idx > 0) { keep[idx] = true; stack.push([a, idx], [idx, b]); }
    }
    return points.filter(function (_p, i) { return keep[i]; });
  }

  function distToSegment(p, a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1];
    var len2 = dx * dx + dy * dy;
    var t = len2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    var x = a[0] + t * dx - p[0], y = a[1] + t * dy - p[1];
    return Math.sqrt(x * x + y * y);
  }

  function distToPolyline(p, pts) {
    if (!pts.length) return Infinity;
    if (pts.length === 1) return Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]);
    var best = Infinity;
    for (var i = 1; i < pts.length; i++) best = Math.min(best, distToSegment(p, pts[i - 1], pts[i]));
    return best;
  }

  /* ---------- share link encode / decode ---------- */

  function bytesToB64url(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function b64urlToBytes(str) {
    var s = str.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function pipe(bytes, stream) {
    var out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
    return new Uint8Array(await out.arrayBuffer());
  }

  function round(n) { return Math.round(n * 10) / 10; }

  /** Notes for a link: drop local-only fields and round numbers. */
  function packNotes(notes) {
    return notes.map(function (n) {
      var o = { t: n.type };
      ['tool', 'color', 'text', 'ch', 'url', 'bg'].forEach(function (k) { if (n[k] != null) o[k] = n[k]; });
      ['width', 'x', 'y', 'w', 'h', 'size', 'fs'].forEach(function (k) { if (n[k] != null) o[k] = round(n[k]); });
      if (n.a) o.a = [round(n.a[0]), round(n.a[1])];
      if (n.b) o.b = [round(n.b[0]), round(n.b[1])];
      if (n.pts) o.p = simplify(n.pts, 0.8).map(function (q) { return [round(q[0]), round(q[1])]; });
      if (n.anchor) o.k = { s: n.anchor.sel || '', q: n.anchor.quote || '', x: round(n.anchor.ox), y: round(n.anchor.oy) };
      return o;
    });
  }

  async function encodeShare(notes, pageUrl) {
    var payload = JSON.stringify({ v: 1, u: pageUrl, n: packNotes(notes) });
    var bytes = new TextEncoder().encode(payload);
    var z = await pipe(bytes, new CompressionStream('deflate-raw'));
    return SHARE_PREFIX + bytesToB64url(z);
  }

  /** Read the share part of a location hash. Returns null if there is none. */
  function shareDataFromHash(hash) {
    var h = (hash || '').replace(/^#/, '');
    var idx = h.indexOf(SHARE_PREFIX);
    if (idx !== 0) return null;
    return h.slice(SHARE_PREFIX.length);
  }

  async function decodeShare(data) {
    if (typeof data !== 'string' || data.length > 3e6 || !/^[A-Za-z0-9_-]+$/.test(data)) throw new Error('bad share data');
    var bytes = await pipe(b64urlToBytes(data), new DecompressionStream('deflate-raw'));
    if (bytes.length > 5e6) throw new Error('share too large');
    var obj = JSON.parse(new TextDecoder().decode(bytes));
    if (!obj || obj.v !== 1 || !Array.isArray(obj.n)) throw new Error('bad share payload');
    return { url: typeof obj.u === 'string' ? obj.u : '', notes: sanitizeNotes(obj.n) };
  }

  /* ---------- validation: everything from a link is untrusted ---------- */

  function num(v, lo, hi) { return typeof v === 'number' && isFinite(v) && v >= lo && v <= hi ? v : null; }
  function color(v) { return typeof v === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(v) ? v : null; }
  function str(v, max) { return typeof v === 'string' ? v.slice(0, max) : null; }
  function pt(v) { return Array.isArray(v) && v.length === 2 && num(v[0], -1e6, 1e6) !== null && num(v[1], -1e6, 1e6) !== null ? [v[0], v[1]] : null; }
  var SEL_OK = /^[A-Za-z0-9#.:()_\->\s[\]="'-]*$/;

  /** Rebuild notes from untrusted input, keeping only known fields with valid values. */
  function sanitizeNotes(list) {
    var out = [];
    for (var i = 0; i < list.length && out.length < MAX_NOTES; i++) {
      var r = list[i];
      if (!r || typeof r !== 'object') continue;
      var type = r.t || r.type;
      if (NOTE_TYPES.indexOf(type) < 0) continue;
      var n = { id: newId(), type: type };
      var k = r.k || r.anchor;
      if (k && typeof k === 'object') {
        var sel = str(k.s != null ? k.s : k.sel, 400) || '';
        n.anchor = {
          sel: SEL_OK.test(sel) ? sel : '',
          quote: str(k.q != null ? k.q : k.quote, 120) || '',
          ox: num(k.x != null ? k.x : k.ox, -1e6, 1e6) || 0,
          oy: num(k.y != null ? k.y : k.oy, -1e6, 1e6) || 0
        };
      } else {
        n.anchor = { sel: '', quote: '', ox: 0, oy: 0 };
      }
      if (type === 'stroke') {
        var pts = (r.p || r.pts || []);
        if (!Array.isArray(pts)) continue;
        n.pts = pts.slice(0, MAX_POINTS).map(pt).filter(Boolean);
        if (!n.pts.length) continue;
        n.tool = r.tool === 'highlighter' ? 'highlighter' : 'pen';
        n.color = color(r.color) || '#e5484d';
        n.width = num(r.width, 0.5, 80) || 4;
      } else if (type === 'rect' || type === 'arrow') {
        n.a = pt(r.a); n.b = pt(r.b);
        if (!n.a || !n.b) continue;
        n.color = color(r.color) || '#e5484d';
        n.width = num(r.width, 0.5, 40) || 4;
      } else {
        n.x = num(r.x, -1e6, 1e6); n.y = num(r.y, -1e6, 1e6);
        if (n.x === null || n.y === null) continue;
        if (type === 'text') {
          n.text = str(r.text, MAX_TEXT) || '';
          n.color = color(r.color) || '#1b1b1f';
          n.fs = num(r.fs, 8, 96) || 20;
        } else if (type === 'sticky') {
          n.text = str(r.text, MAX_TEXT) || '';
          n.bg = color(r.bg) || '#ffe58a';
          n.w = num(r.w, 60, 1200) || 200; n.h = num(r.h, 40, 1200) || 140;
        } else if (type === 'emoji') {
          var ch = str(r.ch, 16);
          if (!ch) continue;
          n.ch = ch; n.size = num(r.size, 12, 400) || 64;
        } else if (type === 'gif') {
          if (!isGiphyMedia(r.url)) continue;
          n.url = r.url;
          n.w = num(r.w, 40, 1200) || 200; n.h = num(r.h, 40, 1200) || 150;
        } else if (type === 'blur') {
          n.w = num(r.w, 4, 4000) || 100; n.h = num(r.h, 4, 4000) || 40;
        }
      }
      out.push(n);
    }
    return out;
  }

  var idCounter = 0;
  function newId() {
    idCounter = (idCounter + 1) % 1e6;
    return Date.now().toString(36) + '-' + idCounter.toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  }

  /** Normalise text for anchor quotes. */
  function normText(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }

  /** JSON with object keys sorted, so key order does not matter. */
  function stableStringify(v) {
    if (Array.isArray(v)) return '[' + v.map(function (x) { return x === undefined ? 'null' : stableStringify(x); }).join(',') + ']';
    if (v && typeof v === 'object') {
      return '{' + Object.keys(v).sort().filter(function (k) { return v[k] !== undefined; })
        .map(function (k) { return JSON.stringify(k) + ':' + stableStringify(v[k]); }).join(',') + '}';
    }
    return JSON.stringify(v === undefined ? null : v);
  }

  /** True when two note lists hold the same data. Chrome storage gives
      objects back with their keys sorted, so plain JSON text can differ. */
  function sameNotes(a, b) { return stableStringify(a || []) === stableStringify(b || []); }

  var api = {
    pageKey: pageKey, siteKey: siteKey, shortHost: shortHost, shareBaseUrl: shareBaseUrl, isSensitiveHost: isSensitiveHost,
    giphyMediaUrl: giphyMediaUrl, parseGiphyInput: parseGiphyInput, isGiphyMedia: isGiphyMedia, simplify: simplify,
    distToSegment: distToSegment, distToPolyline: distToPolyline,
    encodeShare: encodeShare, decodeShare: decodeShare, shareDataFromHash: shareDataFromHash,
    sanitizeNotes: sanitizeNotes, packNotes: packNotes, newId: newId, normText: normText, stableStringify: stableStringify, sameNotes: sameNotes,
    NOTE_TYPES: NOTE_TYPES, MAX_NOTES: MAX_NOTES
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PageNotesCore = api;
})(typeof self !== 'undefined' ? self : this);
