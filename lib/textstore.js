// @ts-check
/* Page Notes page-text store: IndexedDB database "pn-text", object store "pages", one row per page.
 * Row: { url, title, t, passages: [string] }. keyPath is url; index "t" is the time of the visit.
 * Used by the service worker (writes, prune), the side panel (reads, forget) and the settings page (clear, diagnostics).
 * They all run in the extension's own origin, so they share one database.
 *
 * Upgrades follow the rules in docs/ARCHITECTURE.md ("Data migrations"): each step is safe to run twice, and a step
 * that moves data writes the new before it deletes the old. Step 1 only creates things that are missing.
 * Logging: counts only. Never an address, a title or text. */
(function (root) {
  'use strict';

  var DB_NAME = 'pn-text';
  var DB_VERSION = 1;
  var STORE = 'pages';
  var log = null;

  /* The pure helpers: a global in the browser, a sibling file in Node. */
  function core() { return root.PageNotesText || (typeof module !== 'undefined' ? module['require']('./textcore.js') : null); }

  function logger() {
    if (!log) log = root.PageNotesLog ? root.PageNotesLog.logger('text-store') : { error: function () {}, warn: function () {}, info: function () {}, debug: function () {} };
    return log;
  }

  /** UPGRADES[n] brings a database from version n-1 to n. db is open in a versionchange transaction; tx is that transaction. */
  var UPGRADES = {
    1: function (db, tx) {
      var store = db.objectStoreNames.contains(STORE) ? tx.objectStore(STORE) : db.createObjectStore(STORE, { keyPath: 'url' });
      if (!store.indexNames.contains('t')) store.createIndex('t', 't');
    }
  };

  function upgrade(db, tx, from, to) {
    for (var v = (from || 0) + 1; v <= (to || DB_VERSION); v++) UPGRADES[v](db, tx);
  }

  function wrap(req) {
    return new Promise(function (resolve, reject) {
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function done(tx) {
    return new Promise(function (resolve, reject) {
      tx.oncomplete = function () { resolve(undefined); };
      tx.onerror = function () { reject(tx.error); };
      tx.onabort = function () { reject(tx.error || new Error('transaction aborted')); };
    });
  }

  /**
   * A store bound to an IndexedDB factory (tests pass fake-indexeddb's). opts: { indexedDB, version }.
   * The connection is opened on first use and kept; a connection another tab or an upgrade closes is opened again.
   */
  function create(opts) {
    opts = opts || {};
    var idb = opts.indexedDB || root.indexedDB;
    var wantVersion = opts.version || DB_VERSION;
    var conn = null, opening = null;

    function open() {
      if (conn) return Promise.resolve(conn);
      if (opening) return opening;
      opening = new Promise(function (resolve, reject) {
        var req;
        try { req = idb.open(DB_NAME, wantVersion); } catch (e) { reject(e); return; }
        req.onupgradeneeded = function (ev) { upgrade(req.result, req.transaction, ev.oldVersion, ev.newVersion); };
        req.onsuccess = function () {
          conn = req.result;
          conn.onclose = function () { conn = null; };
          conn.onversionchange = function () { conn.close(); conn = null; };
          resolve(conn);
        };
        req.onerror = function () { reject(req.error); };
        req.onblocked = function () { reject(new Error('database blocked')); };
      }).then(function (c) { opening = null; return c; }, function (e) {
        opening = null;
        logger().error('could not open the page text database', e);
        throw e;
      });
      return opening;
    }

    function close() { if (conn) { conn.close(); conn = null; } }

    async function tx(mode) {
      var db = await open();
      var t = db.transaction(STORE, mode);
      return { t: t, s: t.objectStore(STORE) };
    }

    /** Add a page. A new visit to the same address replaces the old row. */
    async function put(row) {
      var x = await tx('readwrite');
      x.s.put({ url: row.url, title: row.title, t: row.t, passages: row.passages });
      await done(x.t);
    }
    async function get(url) { var x = await tx('readonly'); return wrap(x.s.get(url)); }
    async function getMany(urls) {
      var x = await tx('readonly');
      var rows = await Promise.all(urls.map(function (u) { return wrap(x.s.get(u)); }));
      return rows.filter(Boolean);
    }
    async function all() { var x = await tx('readonly'); return wrap(x.s.getAll()); }
    async function remove(url) { var x = await tx('readwrite'); x.s.delete(url); await done(x.t); }
    async function removeMany(urls) {
      if (!urls.length) return;
      var x = await tx('readwrite');
      urls.forEach(function (u) { x.s.delete(u); });
      await done(x.t);
    }
    async function clear() { var x = await tx('readwrite'); x.s.clear(); await done(x.t); }
    async function count() { var x = await tx('readonly'); return wrap(x.s.count()); }

    /** Light rows { url, t, bytes } without keeping any text in memory. */
    async function meta() {
      var TC = core();
      var x = await tx('readonly');
      return new Promise(function (resolve, reject) {
        var out = [], req = x.s.openCursor();
        req.onsuccess = function () {
          var c = req.result;
          if (!c) { resolve(out); return; }
          out.push({ url: c.value.url, t: c.value.t, bytes: TC.rowBytes(c.value) });
          c.continue();
        };
        req.onerror = function () { reject(req.error); };
      });
    }

    /** What "Copy diagnostics" shows: counts only. */
    async function stats() {
      var rows = await meta();
      var bytes = 0, oldest = 0;
      rows.forEach(function (r) { bytes += r.bytes; if (!oldest || r.t < oldest) oldest = r.t; });
      return { pages: rows.length, bytes: bytes, oldest: oldest, dbVersion: wantVersion };
    }

    /** Delete rows whose page is not on the map, then the oldest while the total is over maxBytes. Returns the counts. */
    async function prune(graphUrls, maxBytes) {
      var TC = core();
      var plan = TC.pruneRows(await meta(), graphUrls, maxBytes);
      await removeMany(plan.remove);
      if (plan.overCap) logger().warn('page text is over its size limit: removed ' + plan.overCap + ' oldest pages');
      if (plan.notOnMap) logger().debug('removed ' + plan.notOnMap + ' pages that are no longer on the map');
      return plan;
    }

    return { open: open, close: close, put: put, get: get, getMany: getMany, all: all, remove: remove, removeMany: removeMany, clear: clear, count: count, meta: meta, stats: stats, prune: prune };
  }

  var api = { create: create, upgrade: upgrade, DB_NAME: DB_NAME, DB_VERSION: DB_VERSION, STORE: STORE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else {
    root.PageNotesTextStore = api;
    if (root.indexedDB) api.shared = create();
  }
})(typeof self !== 'undefined' ? self : this);
