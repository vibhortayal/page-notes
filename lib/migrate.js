// @ts-check
/* Page Notes data migrations: bring what is in storage up to the shape this version of the code expects.
 *
 * The data version lives in storage under schemaVersion. No key means version 1 (what v0.2 wrote).
 * Each step turns version N-1 data into version N. To add one, see docs/ARCHITECTURE.md ("How to add a migration step").
 *
 * Rules for a step:
 *  - Safe to run twice, and safe to run again after being cut off half way.
 *  - Write the new data before removing the old.
 *  - Never touch notes (pn:), Paste Memory (pm:), the map (rh:) or capsules (tc:) unless the step is about them.
 */
(function (root) {
  'use strict';

  var SCHEMA_VERSION = 3;
  var VERSION_KEY = 'schemaVersion';
  var ALL = { origins: ['<all_urls>'] };

  /* Step 2 (v0.3): Read-Time Honesty is gone. Delete what it stored (rt: and rtx: keys, modules.readtime)
   * and give back site access if no other module needs it. */
  async function toVersion2(env) {
    var store = env.storage;
    var all = await store.get(null);
    var mods = all.modules || {};
    var wasOn = !!mods.readtime;
    var hasReadtime = 'readtime' in mods;

    // Give back site access first: if we are cut off after this, the next run still sees modules.readtime and tries again.
    if (hasReadtime && wasOn) {
      var othersNeedIt = !!mods.paste || !!mods.autoNotes;
      if (!othersNeedIt) {
        try { await env.permissions.remove(ALL); } catch (e) { env.log.debug('could not give back site access (the test build grants it for good)', e); }
      }
    }
    if (hasReadtime) {
      delete mods.readtime;
      await store.set({ modules: mods });
    }
    var old = Object.keys(all).filter(function (k) { return k.indexOf('rt:') === 0 || k.indexOf('rtx:') === 0; });
    if (old.length) await store.remove(old);
  }

  /* Step 3 (v0.5): GIF search with a personal GIPHY key is gone (the picker has a starter pack instead).
   * Delete the saved key. Removing a key that is not there does nothing, so this is safe to run again. */
  async function toVersion3(env) {
    await env.storage.remove('giphyKey');
  }

  /** STEPS[n] turns version n-1 data into version n. */
  var STEPS = { 2: toVersion2, 3: toVersion3 };

  /**
   * Run every step the stored data still needs.
   * env: { storage, permissions, log } where storage is chrome.storage.local, permissions is chrome.permissions
   * and log has error/warn/info/debug.
   * Stops at the first step that fails (and logs it); the data stays at the last version that finished.
   * Returns { ok, from, to, ran }.
   */
  async function run(env) {
    var got = await env.storage.get(VERSION_KEY);
    var stored = got[VERSION_KEY];
    var from = typeof stored === 'number' && isFinite(stored) && stored >= 1 ? Math.floor(stored) : 1;
    if (from > SCHEMA_VERSION) {
      env.log.warn('stored data is newer than this version of Page Notes (' + from + ' > ' + SCHEMA_VERSION + '), leaving it alone');
      return { ok: true, from: from, to: from, ran: [] };
    }
    var at = from, ran = [];
    while (at < SCHEMA_VERSION) {
      var next = at + 1;
      try {
        await STEPS[next](env);
        var o = {}; o[VERSION_KEY] = next;
        await env.storage.set(o);
      } catch (e) {
        env.log.error('data migration to version ' + next + ' failed, will try again next start', e);
        return { ok: false, from: from, to: at, ran: ran };
      }
      at = next; ran.push(next);
    }
    return { ok: true, from: from, to: at, ran: ran };
  }

  var api = { run: run, SCHEMA_VERSION: SCHEMA_VERSION, VERSION_KEY: VERSION_KEY, STEPS: STEPS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PageNotesMigrate = api;
})(typeof self !== 'undefined' ? self : this);
