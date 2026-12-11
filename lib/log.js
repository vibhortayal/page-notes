// @ts-check
/* Page Notes logging: one tiny logger for every context (service worker, pages, content scripts).
 *
 * Levels: error, warn, info, debug. The default level is warn. Turning on "Debug logging" on the settings page
 * (storage key debugLogging) raises it to debug.
 * error and warn are also kept in a ring buffer in storage (diag:errors, last 200) so "Copy diagnostics" can show them.
 *
 * Privacy: callers pass a fixed message plus, optionally, the error. Never pass page text, note text, copied text
 * or addresses. As a second safety net every line is redacted: any address becomes its origin only (no path, no
 * query, no hash) and long text is cut. */
(function (root) {
  'use strict';

  var KEY = 'diag:errors';
  var DEBUG_KEY = 'debugLogging';
  var CAP = 200;
  var MAX_MSG = 300;
  var LEVELS = { error: 0, warn: 1, info: 2, debug: 3 };

  /** Replace every address in a text with its origin, and cut the text to max characters. */
  function redact(text, max) {
    var s = String(text == null ? '' : text).replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>)\]]+/gi, function (m) {
      try {
        var u = new URL(m);
        return u.origin !== 'null' ? u.origin : u.protocol + '//' + u.host; // chrome-extension: and file: have no origin
      } catch (e) { // not a real address after all
        return '[address]';
      }
    });
    return s.slice(0, max || MAX_MSG);
  }

  /** "TypeError: message" for an error or anything thrown, redacted. Empty when there is nothing. */
  function describeError(err) {
    if (err == null) return '';
    var name = err && err.name ? String(err.name) : typeof err;
    var message = err && err.message != null ? String(err.message) : String(err);
    return redact(name + ': ' + message, MAX_MSG);
  }

  /**
   * Build a logger set. env is injectable for tests:
   *   storage  - something shaped like chrome.storage.local
   *   version  - extension version text
   *   now      - function returning a time in ms
   *   out      - something shaped like console
   */
  function create(env) {
    env = env || {};
    var storage = env.storage || null;
    var version = env.version || '';
    var now = env.now || Date.now;
    var out = env.out || (typeof console !== 'undefined' ? console : null);
    var level = LEVELS.warn;
    var chain = Promise.resolve();

    function setDebug(on) { level = on ? LEVELS.debug : LEVELS.warn; }

    function keep(entry) {
      if (!storage) return chain;
      // One write at a time per context. A write from another context at the same instant can drop a line; that is fine for diagnostics.
      chain = chain.then(function () {
        return storage.get(KEY).then(function (got) {
          var list = Array.isArray(got[KEY]) ? got[KEY] : [];
          list.push(entry);
          if (list.length > CAP) list = list.slice(list.length - CAP);
          var o = {}; o[KEY] = list;
          return storage.set(o);
        });
      }).catch(function () { /* diagnostics must never break the extension, and there is nowhere else to report this */ });
      return chain;
    }

    function write(name, ctx, msg, err) {
      if (LEVELS[name] > level) return;
      var line = '[Page Notes ' + ctx + '] ' + redact(msg);
      var detail = describeError(err);
      if (out) {
        var fn = name === 'debug' ? 'debug' : name;
        if (typeof out[fn] === 'function') { if (detail) out[fn](line, detail); else out[fn](line); }
      }
      if (name === 'error' || name === 'warn') {
        var entry = { t: now(), level: name, ctx: String(ctx), msg: redact(msg), v: version };
        if (detail) entry.err = detail;
        keep(entry);
      }
    }

    /** A logger for one place in the code, e.g. logger('background'). */
    function logger(ctx) {
      return {
        error: function (msg, err) { write('error', ctx, msg, err); },
        warn: function (msg, err) { write('warn', ctx, msg, err); },
        info: function (msg, err) { write('info', ctx, msg, err); },
        debug: function (msg, err) { write('debug', ctx, msg, err); }
      };
    }

    function readErrors() {
      if (!storage) return Promise.resolve([]);
      return chain.then(function () { return storage.get(KEY); }).then(function (got) { return Array.isArray(got[KEY]) ? got[KEY] : []; });
    }

    function clearErrors() {
      if (!storage) return Promise.resolve();
      return chain.then(function () { return storage.remove(KEY); });
    }

    /** Read the debug flag now and follow later changes. Safe to call more than once. */
    function watchDebugFlag(chromeApi) {
      if (!storage) return Promise.resolve();
      if (chromeApi && chromeApi.storage && chromeApi.storage.onChanged) {
        chromeApi.storage.onChanged.addListener(function (changes, area) {
          if (area === 'local' && changes[DEBUG_KEY]) setDebug(!!changes[DEBUG_KEY].newValue);
        });
      }
      return storage.get(DEBUG_KEY).then(function (got) { setDebug(!!got[DEBUG_KEY]); }, function () { /* keep the default level */ });
    }

    return { logger: logger, setDebug: setDebug, readErrors: readErrors, clearErrors: clearErrors, watchDebugFlag: watchDebugFlag, redact: redact, describeError: describeError, KEY: KEY, DEBUG_KEY: DEBUG_KEY, CAP: CAP };
  }

  var api;
  var c = typeof chrome !== 'undefined' ? chrome : null;
  if (c && c.storage && c.storage.local) {
    var ver;
    try { ver = c.runtime.getManifest().version; } catch (e) { ver = ''; } // no manifest where there is no extension
    api = create({ storage: c.storage.local, version: ver });
    api.watchDebugFlag(c);
  } else {
    api = create({});
  }
  api.create = create;

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PageNotesLog = api;
})(typeof self !== 'undefined' ? self : this);
