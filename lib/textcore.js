// @ts-check
/* Page Notes page-text search: the pure logic (no chrome.*, no storage, no DOM). Used by the page script that captures
 * text, the service worker that checks and stores it, the side panel that searches it, and the Node tests.
 *
 * A stored page is a row { url, title, t, passages: [string] }. A passage is about one paragraph (600 characters at most).
 * Privacy: nothing here logs. Callers must not log page text, search words or full addresses. */
(function (root) {
  'use strict';

  var MAX_TEXT = 100 * 1024;      // longest page text we accept, in characters
  var MAX_TITLE = 200;
  var MAX_PASSAGE = 600;
  var MIN_JOIN = 60;              // a shorter line is joined to the next one
  var MAX_TERMS = 8;
  var DAY = 86400000;
  var CAP_BYTES = 100 * 1024 * 1024;

  /** Reach the other lib files whichever way this file was loaded (script tag, importScripts, Node). */
  function dep(name, file) {
    if (root[name]) return root[name];
    if (typeof module !== 'undefined') return module['require'](file);
    return null;
  }

  /** Collapse every run of white space (including line breaks) to one space and trim. */
  function normalize(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }

  /** Lower-case, for matching. */
  function fold(s) { return normalize(s).toLowerCase(); }

  /** Search words: letters and digits only, lower case, no repeats, at most MAX_TERMS. */
  function tokens(q) {
    var out = [];
    String(q == null ? '' : q).toLowerCase().split(/[^\p{L}\p{N}]+/u).forEach(function (w) {
      if (w && out.indexOf(w) < 0 && out.length < MAX_TERMS) out.push(w);
    });
    return out;
  }

  /* Split one long paragraph at sentence ends, or at a space when a sentence alone is too long. */
  function splitLong(p, max) {
    var out = [], cur = '';
    var sentences = p.match(/[^.!?]+(?:[.!?]+["')\]]*\s+|[.!?]+["')\]]*$|$)/g) || [p];
    sentences.forEach(function (s) {
      s = s.trim();
      if (!s) return;
      while (s.length > max) {
        var cut = s.lastIndexOf(' ', max);
        if (cut < max / 2) cut = max;
        if (cur) { out.push(cur); cur = ''; }
        out.push(s.slice(0, cut).trim());
        s = s.slice(cut).trim();
      }
      if (!s) return;
      if (cur && cur.length + 1 + s.length > max) { out.push(cur); cur = s; } else cur = cur ? cur + ' ' + s : s;
    });
    if (cur) out.push(cur);
    return out;
  }

  /**
   * Cut page text into passages of about one paragraph, 600 characters at most.
   * Line breaks mark paragraphs. Very short lines (menu items, headings) are joined to the line after them.
   */
  function toPassages(text, max) {
    max = max || MAX_PASSAGE;
    var out = [], pending = '';
    String(text == null ? '' : text).split(/\n+/).forEach(function (line) {
      line = normalize(line);
      if (!line) return;
      if (line.length > max) {
        if (pending) { out.push(pending); pending = ''; }
        splitLong(line, max).forEach(function (x) { out.push(x); });
        return;
      }
      if (pending && pending.length + 1 + line.length > max) { out.push(pending); pending = line; }
      else pending = pending ? pending + ' ' + line : line;
      if (pending.length >= MIN_JOIN) { out.push(pending); pending = ''; }
    });
    if (pending) out.push(pending);
    return out;
  }

  /* ---------- search ---------- */

  /** Score one page against search words. Cheap: one lower-casing per passage, one indexOf per word. */
  function scorePage(page, terms) {
    var titleLow = String(page.title || '').toLowerCase();
    var passages = page.passages || [];
    var seen = new Array(terms.length), titleHit = new Array(terms.length);
    var matched = 0, titleHits = 0, best = -1, bestCount = 0, bestHits = 0, i, j;
    for (j = 0; j < terms.length; j++) {
      seen[j] = false;
      titleHit[j] = titleLow.indexOf(terms[j]) >= 0;
    }
    for (i = 0; i < passages.length; i++) {
      var low = passages[i].toLowerCase(), count = 0;
      for (j = 0; j < terms.length; j++) {
        if (low.indexOf(terms[j]) >= 0) { count++; seen[j] = true; }
      }
      if (count > bestCount) { bestCount = count; best = i; }
      bestHits += count ? 1 : 0;
    }
    for (j = 0; j < terms.length; j++) {
      if (seen[j] || titleHit[j]) matched++;
      if (titleHit[j]) titleHits++;
    }
    return { matched: matched, titleHits: titleHits, best: best, passages: bestHits };
  }

  /**
   * Find pages. Order: pages with every word first, then pages with the most words, then the newest.
   * A word in the title counts extra, so it settles ties between pages with the same number of words.
   * opts.trailUrls: an array or Set of addresses; only those pages are searched ("This trail").
   * opts.limit: how many results to return (default 30).
   * Each result: { url, title, t, matched, all, passage } where passage is the best passage ('' if only the title matched).
   */
  function search(pages, q, opts) {
    opts = opts || {};
    var terms = tokens(q);
    if (!terms.length) return [];
    var only = opts.trailUrls ? (opts.trailUrls instanceof Set ? opts.trailUrls : new Set(opts.trailUrls)) : null;
    var hits = [];
    for (var k = 0; k < pages.length; k++) {
      var pg = pages[k];
      if (only && !only.has(pg.url)) continue;
      var s = scorePage(pg, terms);
      if (!s.matched) continue;
      hits.push({
        url: pg.url, title: pg.title || '', t: pg.t, matched: s.matched, all: s.matched === terms.length,
        titleHits: s.titleHits, passage: s.best >= 0 ? pg.passages[s.best] : ''
      });
    }
    hits.sort(function (a, b) {
      if (a.all !== b.all) return a.all ? -1 : 1;
      if (a.matched !== b.matched) return b.matched - a.matched;
      if (a.titleHits !== b.titleHits) return b.titleHits - a.titleHits;
      return b.t - a.t;
    });
    return hits.slice(0, opts.limit || 30);
  }

  /** Cut a passage to about max characters around its first search word. */
  function snippet(passage, terms, max) {
    max = max || 220;
    var p = String(passage || '');
    if (p.length <= max) return p;
    var low = p.toLowerCase(), at = -1;
    for (var i = 0; i < terms.length; i++) {
      var x = low.indexOf(terms[i]);
      if (x >= 0 && (at < 0 || x < at)) at = x;
    }
    if (at < 0) return p.slice(0, max - 1).trimEnd() + '…';
    var start = Math.max(0, Math.min(at - 60, p.length - max));
    if (start > 0) { var sp = p.indexOf(' ', start); if (sp >= 0 && sp < at) start = sp + 1; }
    var end = Math.min(p.length, start + max);
    return (start > 0 ? '…' : '') + p.slice(start, end).trim() + (end < p.length ? '…' : '');
  }

  /** Cut a text into [{ text, hit }] so a screen can bold the search words with textContent (never as HTML). */
  function highlightParts(text, terms) {
    var s = String(text || ''), low = s.toLowerCase();
    var mark = new Array(s.length + 1).fill(false);
    terms.forEach(function (t) {
      if (!t) return;
      for (var at = low.indexOf(t); at >= 0; at = low.indexOf(t, at + t.length)) for (var i = at; i < at + t.length; i++) mark[i] = true;
    });
    var out = [], cur = '', state = false;
    for (var i = 0; i < s.length; i++) {
      if (mark[i] !== state && cur) { out.push({ text: cur, hit: state }); cur = ''; }
      state = mark[i]; cur += s[i];
    }
    if (cur) out.push({ text: cur, hit: state });
    return out;
  }

  /** The sentence of a passage that holds the most search words (the first one on a tie). Used to find the spot in the page. */
  function bestSentence(passage, terms) {
    var list = String(passage || '').match(/[^.!?]+[.!?]*["')\]]*\s*/g) || [String(passage || '')];
    var best = '', bestN = -1;
    list.forEach(function (s) {
      var low = s.toLowerCase(), n = 0;
      terms.forEach(function (t) { if (t && low.indexOf(t) >= 0) n++; });
      if (n > bestN && normalize(s)) { bestN = n; best = normalize(s); }
    });
    return best || normalize(passage);
  }

  /* ---------- opening a closed page at the sentence ---------- */

  function encodeFragment(s) {
    return encodeURIComponent(s).replace(/[-!'()*]/g, function (c) { return '%' + c.charCodeAt(0).toString(16).toUpperCase(); });
  }

  /**
   * The address with a text fragment, so Chrome scrolls to and marks the sentence: #:~:text=start,end.
   * Commas, dashes and & are encoded (they mean something in a text fragment). An existing #hash is kept: #hash:~:text=...
   */
  function fragmentUrl(url, sentence) {
    var s = normalize(sentence);
    var u = String(url);
    var hash = '';
    var h = u.indexOf('#');
    if (h >= 0) {
      hash = u.slice(h);
      u = u.slice(0, h);
      var d = hash.indexOf(':~:');
      if (d >= 0) hash = hash.slice(0, d);
    }
    if (!s) return u + hash;
    var words = s.split(' ');
    var directive;
    if (words.length <= 8) directive = encodeFragment(s);
    else directive = encodeFragment(words.slice(0, 4).join(' ')) + ',' + encodeFragment(words.slice(-4).join(' '));
    return u + (hash || '#') + ':~:text=' + directive;
  }

  /* ---------- what may be kept ---------- */

  /**
   * Should the text of this page be kept? Returns { keep, reason }. Reasons: incognito, not-https, blocked, sensitive, password.
   * excluded is Paste Memory's "never keep" list of site names.
   */
  function shouldKeep(href, excluded, incognito, hasPassword) {
    var C = dep('PageNotesCore', './core.js'), M = dep('PageNotesMods', './modcore.js');
    if (incognito) return { keep: false, reason: 'incognito' };
    var u;
    try { u = new URL(href); } catch (e) { return { keep: false, reason: 'not-https' }; }
    if (u.protocol !== 'https:') return { keep: false, reason: 'not-https' };
    if (M && M.pasteBlocked(href, excluded || [])) return { keep: false, reason: 'blocked' };
    if (C && C.isSensitiveHost(href)) return { keep: false, reason: 'sensitive' };
    if (hasPassword) return { keep: false, reason: 'password' };
    return { keep: true, reason: '' };
  }

  /** Check a page-text message and its sender before the worker looks at the map. Returns { ok, reason }. */
  function validTextMsg(msg, sender) {
    var C = dep('PageNotesCore', './core.js');
    if (!msg || typeof msg !== 'object') return { ok: false, reason: 'no-message' };
    if (!sender || !sender.tab) return { ok: false, reason: 'no-tab' };
    if (sender.tab.incognito) return { ok: false, reason: 'incognito' };
    if (typeof msg.url !== 'string' || typeof msg.title !== 'string' || typeof msg.text !== 'string') return { ok: false, reason: 'bad-fields' };
    if (msg.text.length > MAX_TEXT) return { ok: false, reason: 'text-too-long' };
    if (msg.title.length > MAX_TITLE) return { ok: false, reason: 'title-too-long' };
    if (!msg.text.trim()) return { ok: false, reason: 'empty' };
    var tabUrl;
    try { tabUrl = C.shareBaseUrl(String(sender.tab.url || '')).url; } catch (e) { return { ok: false, reason: 'tab-url' }; }
    if (tabUrl !== msg.url) return { ok: false, reason: 'url-mismatch' };
    return { ok: true, reason: '' };
  }

  /* ---------- keeping the store small ---------- */

  /** Size of a row in characters (what the cap counts). A row from a cursor scan may carry bytes already. */
  function rowBytes(row) {
    if (typeof row.bytes === 'number') return row.bytes;
    var n = String(row.url || '').length + String(row.title || '').length + 24;
    var p = row.passages || [];
    for (var i = 0; i < p.length; i++) n += p[i].length;
    return n;
  }

  /**
   * Which rows to delete. First every row whose page is not on the map any more, then the oldest rows
   * until what is left fits in maxBytes. rows may be light ({ url, t, bytes }).
   * Returns { remove: [url], notOnMap, overCap, kept, bytes }.
   */
  function pruneRows(rows, graphUrls, maxBytes) {
    var onMap = graphUrls instanceof Set ? graphUrls : new Set(graphUrls || []);
    var limit = typeof maxBytes === 'number' ? maxBytes : CAP_BYTES;
    var remove = [], keep = [], notOnMap = 0, overCap = 0, total = 0;
    rows.forEach(function (r) {
      if (!onMap.has(r.url)) { remove.push(r.url); notOnMap++; } else { keep.push(r); total += rowBytes(r); }
    });
    keep.sort(function (a, b) { return a.t - b.t; });
    var i = 0;
    while (total > limit && i < keep.length) {
      total -= rowBytes(keep[i]);
      remove.push(keep[i].url);
      overCap++; i++;
    }
    return { remove: remove, notOnMap: notOnMap, overCap: overCap, kept: keep.length - overCap, bytes: total };
  }

  var api = {
    toPassages: toPassages, normalize: normalize, fold: fold, tokens: tokens, search: search, snippet: snippet,
    highlightParts: highlightParts, bestSentence: bestSentence, fragmentUrl: fragmentUrl, shouldKeep: shouldKeep,
    pruneRows: pruneRows, validTextMsg: validTextMsg, rowBytes: rowBytes,
    MAX_TEXT: MAX_TEXT, MAX_TITLE: MAX_TITLE, MAX_PASSAGE: MAX_PASSAGE, CAP_BYTES: CAP_BYTES, DAY: DAY
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PageNotesText = api;
})(typeof self !== 'undefined' ? self : this);
