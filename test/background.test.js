// Runs background.js with a fake chrome to check the Rabbit Hole trail and Time Capsule logic.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');

function makeChrome(granted) {
  const store = {}, session = {}, L = {}, alarms = [], notes = [], removed = [], created = [], badge = [];
  const ev = (name) => ({ addListener: (f) => { (L[name] = L[name] || []).push(f); } });
  const area = (obj) => ({
    get: async (k) => { if (k === null) return JSON.parse(JSON.stringify(obj)); const o = {}; [].concat(k).forEach((x) => { if (x in obj) o[x] = JSON.parse(JSON.stringify(obj[x])); }); return o; },
    set: async (o) => { Object.assign(obj, JSON.parse(JSON.stringify(o))); },
    remove: async (ks) => { [].concat(ks).forEach((k) => delete obj[k]); }
  });
  const chrome = {
    runtime: { onInstalled: ev('installed'), onStartup: ev('startup'), onMessage: ev('message'), getURL: (p) => 'chrome-extension://x/' + p, getManifest: () => ({ version: '9.9.9' }), openOptionsPage() {} },
    permissions: { contains: async (q) => (q.origins || []).concat(q.permissions || []).every((p) => granted.includes(p)), remove: async (q) => { removed.push(q); return true; }, onAdded: ev('padd'), onRemoved: ev('prem') },
    storage: { local: area(store), session: area(session), onChanged: ev('changed') },
    scripting: { getRegisteredContentScripts: async () => [], registerContentScripts: async () => {}, unregisterContentScripts: async () => {}, executeScript: async () => {} },
    action: { setBadgeText: async (o) => { badge.push(o); }, setBadgeBackgroundColor: async () => {}, getBadgeText: async () => '' },
    commands: { onCommand: ev('cmd') },
    tabs: { create: async (o) => { created.push(o); return { id: 99 }; }, query: async () => [], sendMessage: async () => {}, onCreated: ev('tabCreated'), onUpdated: ev('tabUpdated'), get: async (id) => ({ id, windowId: 1, url: 'https://shop.example/desk?utm=1&token=abc', title: 'Desks' }), captureVisibleTab: async () => 'data:image/jpeg;base64,AAAA' },
    webNavigation: { onCommitted: ev('committed') },
    alarms: { create: (n, o) => alarms.push([n, o]), onAlarm: ev('alarm'), clear() {} },
    notifications: { create: (id, o) => notes.push([id, o]), onClicked: ev('nclick') }
  };
  return { chrome, store, session, L, alarms, notes, removed, created, badge };
}

function boot(granted, modules) {
  const env = makeChrome(granted);
  env.store.modules = modules;
  const ctx = { chrome: env.chrome, console, URL, URLSearchParams, setTimeout, fetch: async () => ({ ok: false }), Date, Promise, Map, Set, JSON, Math, TextEncoder, TextDecoder, Response, Blob, CompressionStream, DecompressionStream, btoa, atob };
  ctx.self = ctx;
  ctx.importScripts = (...files) => files.forEach((f) => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx));
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'background.js'), 'utf8'), ctx);
  env.ctx = ctx;
  return env;
}
const wait = () => new Promise((r) => setTimeout(r, 30));

test('rabbit hole builds a trail from link clicks and new tabs', async () => {
  const env = boot(['webNavigation', 'tabs'], { rabbit: true });
  const commit = async (d) => { await env.L.committed[0](Object.assign({ frameId: 0, transitionQualifiers: [] }, d)); await wait(); };
  await commit({ tabId: 1, url: 'https://news.example/maps', transitionType: 'typed' });
  await commit({ tabId: 1, url: 'https://en.wikipedia.org/wiki/Mercator?token=s3cret', transitionType: 'link' });
  await env.L.tabCreated[0]({ id: 2, openerTabId: 1 }); await wait();
  await commit({ tabId: 2, url: 'https://en.wikipedia.org/wiki/Greenland', transitionType: 'link' });
  await commit({ tabId: 1, url: 'https://en.wikipedia.org/wiki/Equal_Earth', transitionType: 'link' });
  await commit({ tabId: 1, url: 'https://en.wikipedia.org/wiki/Equal_Earth', transitionType: 'reload' });
  await commit({ tabId: 1, url: 'https://other.example/', transitionType: 'typed' });
  const nodes = env.store['rh:graph'].nodes;
  assert.equal(nodes.length, 5);
  const byUrl = (u) => nodes.find((n) => n.url.startsWith(u));
  assert.equal(byUrl('https://en.wikipedia.org/wiki/Mercator').url, 'https://en.wikipedia.org/wiki/Mercator', 'token stripped');
  assert.equal(byUrl('https://en.wikipedia.org/wiki/Greenland').parent, byUrl('https://en.wikipedia.org/wiki/Mercator').id);
  assert.equal(byUrl('https://en.wikipedia.org/wiki/Equal_Earth').parent, byUrl('https://en.wikipedia.org/wiki/Mercator').id);
  assert.equal(byUrl('https://other.example/').parent, null);
});

test('rabbit hole records nothing when the module is off', async () => {
  const env = boot(['webNavigation', 'tabs'], { rabbit: false });
  await env.L.committed[0]({ frameId: 0, tabId: 1, url: 'https://a.example/', transitionType: 'typed', transitionQualifiers: [] });
  await wait();
  assert.equal(env.store['rh:graph'], undefined);
});

test('time capsule saves with a picture, sets an alarm and notifies', async () => {
  const env = boot(['alarms', 'notifications'], { capsule: true });
  const reply = await new Promise((r) => env.L.message[0]({ type: 'save-capsule', tabId: 7, preset: '1m', note: 'check prices', snapshot: true }, { url: 'chrome-extension://x/popup.html' }, r));
  assert.ok(reply.ok, JSON.stringify(reply));
  const key = Object.keys(env.store).find((k) => k.startsWith('tc:'));
  const cap = env.store[key];
  assert.equal(cap.url, 'https://shop.example/desk', 'query with token dropped');
  assert.equal(cap.note, 'check prices');
  assert.ok(cap.snap.startsWith('data:image/jpeg'));
  assert.equal(env.alarms[0][0], key);
  await env.L.alarm[0]({ name: key }); await wait();
  assert.equal(env.notes.length, 1);
  assert.match(env.notes[0][1].message, /check prices/);
});

test('web pages cannot ask the worker to save capsules or open the overlay', async () => {
  const env = boot(['alarms', 'notifications'], { capsule: true });
  const handled = env.L.message[0]({ type: 'save-capsule', tabId: 7, preset: '1m' }, { url: 'https://evil.example/', tab: { id: 3 } }, () => {});
  assert.equal(handled, false);
  assert.equal(Object.keys(env.store).some((k) => k.startsWith('tc:')), false);
});

test('updating to v0.3 deletes Read-Time Honesty data and gives back site access nothing else uses', async () => {
  const env = boot(['<all_urls>'], { readtime: true, rabbit: true });
  Object.assign(env.store, { 'rt:pn:page:https://a.example/x': { url: 'https://a.example/x' }, 'rtx:pn:page:https://a.example/y': { deletedAt: 1 }, 'rt:hidden': ['a.example'], 'pm:keep': { id: 'keep' } });
  await env.L.installed[0]({ reason: 'update' }); await wait();
  assert.deepEqual(Object.keys(env.store).filter((k) => /^rtx?:/.test(k)), []);
  assert.ok(env.store['pm:keep'], 'other data stays');
  assert.deepEqual(env.store.modules, { rabbit: true });
  assert.deepEqual(env.removed, [{ origins: ['<all_urls>'] }]);

  const env2 = boot(['<all_urls>'], { readtime: true, paste: true });
  await env2.L.installed[0]({ reason: 'update' }); await wait();
  assert.deepEqual(env2.store.modules, { paste: true });
  assert.deepEqual(env2.removed, [], 'Paste Memory still needs site access');

  // Install and browser start run the same migration, so a stale v0.2 leftover is cleaned there too.
  const env3 = boot(['<all_urls>'], { readtime: true, rabbit: true });
  await env3.L.startup[0](); await wait();
  assert.equal('readtime' in env3.store.modules, false);
  assert.equal(env3.store.schemaVersion, 3);
});

test('install, update and startup arriving together run the migration once', async () => {
  const env = boot(['<all_urls>'], { readtime: true });
  let removes = 0;
  const realRemove = env.chrome.permissions.remove;
  env.chrome.permissions.remove = async (q) => { removes++; return realRemove(q); };
  await Promise.all([env.L.installed[0]({ reason: 'update' }), env.L.startup[0](), env.L.installed[0]({ reason: 'install' })]);
  await wait();
  assert.equal(removes, 1);
  assert.equal(env.store.schemaVersion, 3);
});

test('a fresh install records the data version and opens the welcome page once', async () => {
  const env = boot([], {});
  delete env.store.modules;
  env.chrome.tabs.query = async () => [{ id: 7, active: true }]; // the tab the person was on
  await env.L.installed[0]({ reason: 'install' }); await wait();
  assert.deepEqual(Object.keys(env.store).filter((k) => !k.startsWith('diag:')).sort(), ['schemaVersion', 'welcomeSeen']);
  assert.equal(env.store.schemaVersion, 3);
  assert.equal(env.created.length, 1);
  assert.equal(env.created[0].url, 'chrome-extension://x/welcome.html');
  assert.equal(env.created[0].openerTabId, 7);
  // An install event replayed later (welcomeSeen is set) opens nothing more.
  await env.L.installed[0]({ reason: 'install' }); await wait();
  assert.equal(env.created.length, 1);
});

test('an update opens no tab; it leaves a flag and a dot, unless the version did not change', async () => {
  const env = boot([], {});
  await env.L.installed[0]({ reason: 'update', previousVersion: '9.9.9' }); await wait();
  assert.equal(env.store.whatsNew, undefined);
  await env.L.installed[0]({ reason: 'update', previousVersion: '0.5.0' }); await wait();
  assert.equal(env.created.length, 0);
  assert.equal(env.store.whatsNew, '9.9.9');
  assert.deepEqual(env.badge, [{ text: '\u2022' }]);
});

test("'whats-new-seen' from an extension page clears the flag; a web page cannot send it", async () => {
  const env = boot([], {});
  env.store.whatsNew = '9.9.9';
  env.L.message[0]({ type: 'whats-new-seen' }, { url: 'https://evil.example/' }, () => {}); await wait();
  assert.equal(env.store.whatsNew, '9.9.9');
  env.L.message[0]({ type: 'whats-new-seen' }, { url: 'chrome-extension://x/popup.html' }, () => {}); await wait();
  assert.equal(env.store.whatsNew, undefined);
});

test('a failing migration is logged to diagnostics and the extension still starts', async () => {
  const env = boot(['<all_urls>'], { readtime: true });
  const realSet = env.chrome.storage.local.set;
  let calls = 0;
  env.chrome.storage.local.set = async (o) => { if ('modules' in o && ++calls === 1) throw new Error('disk full'); return realSet(o); };
  let registered = 0;
  env.chrome.scripting.getRegisteredContentScripts = async () => { registered++; return []; };
  await env.L.installed[0]({ reason: 'update' }); await wait();
  assert.equal(env.store.schemaVersion, undefined, 'version not bumped after a failed step');
  assert.ok(registered > 0, 'scripts still synced');
  assert.equal(env.store['diag:errors'][0].level, 'error');
  assert.match(env.store['diag:errors'][0].err, /disk full/);
  await env.L.startup[0](); await wait();
  assert.equal(env.store.schemaVersion, 3, 'tried again at the next start and finished');
});

test('web pages cannot ask for page pictures without a tab', async () => {
  const env = boot([], {});
  assert.equal(env.L.message[0]({ type: 'capture' }, { url: 'chrome-extension://x/paste.html' }, () => {}), false, 'no tab, no picture');
});

test('the worker has no GIF search: a giphy message is not answered, nothing is fetched, no key is read', async () => {
  const env = boot([], {});
  env.store.giphyKey = 'k'.repeat(20);
  let fetched = 0;
  env.ctx.fetch = async () => { fetched++; return { ok: true, status: 200, json: async () => ({ data: [] }) }; };
  const replies = [];
  for (const q of [undefined, 'cats', '  mind blown  ', 'x'.repeat(101)]) {
    const handled = env.L.message[0]({ type: 'giphy', q }, { tab: { id: 1 }, url: 'https://a.example/' }, (r) => replies.push(r));
    assert.equal(handled, false, 'the message is not handled, so the channel closes');
  }
  assert.equal(env.L.message[0]({ type: 'options' }, { tab: { id: 1 } }, (r) => replies.push(r)), false, 'a page cannot make the worker open settings either');
  await wait();
  assert.deepEqual(replies, []);
  assert.equal(fetched, 0, 'no request left the worker');
  assert.equal(env.store.giphyKey, 'k'.repeat(20), 'the worker does not touch the key (the migration deletes it)');
});

test('rabbit hole keeps page titles when Chrome reports the title before the visit is recorded', async () => {
  const env = boot(['webNavigation', 'tabs'], { rabbit: true });
  const tabs = { 1: { id: 1, url: 'https://pn-test.example/a', title: 'Page A' } };
  env.chrome.tabs.get = async (id) => tabs[id];
  // Title first (the race seen in real Chrome), then the visit.
  await env.L.tabUpdated[0](1, { title: 'Page A' }, tabs[1]); await wait();
  await env.L.committed[0]({ frameId: 0, tabId: 1, url: 'https://pn-test.example/a', transitionType: 'typed', transitionQualifiers: [] }); await wait();
  // Next page: the title of B must not land on A.
  tabs[1] = { id: 1, url: 'https://pn-test.example/b', title: 'Page B' };
  await env.L.tabUpdated[0](1, { title: 'Page B' }, tabs[1]); await wait();
  await env.L.committed[0]({ frameId: 0, tabId: 1, url: 'https://pn-test.example/b', transitionType: 'link', transitionQualifiers: [] }); await wait();
  const nodes = env.store['rh:graph'].nodes;
  assert.deepEqual(nodes.map((n) => [n.url, n.title]), [['https://pn-test.example/a', 'Page A'], ['https://pn-test.example/b', 'Page B']]);
});

/* ---------- page text search (rhText) ---------- */

const { IDBFactory: FakeIDB } = require('fake-indexeddb');
function bootText(modules, graphNodes) {
  const env = makeChrome(['webNavigation', 'tabs', '<all_urls>']);
  env.store.modules = modules;
  if (graphNodes) env.store['rh:graph'] = { nodes: graphNodes };
  const ctx = { chrome: env.chrome, console, URL, URLSearchParams, setTimeout, fetch: async () => ({ ok: false }), Date, Promise, Map, Set, JSON, Math, TextEncoder, TextDecoder, Response, Blob, CompressionStream, DecompressionStream, btoa, atob, indexedDB: new FakeIDB() };
  ctx.self = ctx;
  ctx.importScripts = (...files) => files.forEach((f) => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx));
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'background.js'), 'utf8'), ctx);
  env.ctx = ctx; env.db = ctx.PageNotesTextStore.shared;
  return env;
}
const sendText = (env, msg, sender) => new Promise((r) => { env.L.message[0](msg, sender, r); });
const NODE = { id: 'n1', url: 'https://blog.example.com/a', title: 'A', t: Date.now(), parent: null, tab: 1 };
const okSender = { tab: { id: 1, incognito: false, url: 'https://blog.example.com/a' } };
const okMsg = { type: 'rh-text', url: 'https://blog.example.com/a', title: 'A post', text: 'Mercator keeps angles true.\nSecond paragraph about maps and more words to be a passage.' };

test('page text is kept for a page on the map, replaced by a new visit', async () => {
  const env = bootText({ rabbit: true, rhText: true }, [NODE]);
  assert.deepEqual(await sendText(env, okMsg, okSender), { ok: true });
  const row = await env.db.get(NODE.url);
  assert.equal(row.title, 'A post');
  assert.ok(row.passages.join(' ').includes('Mercator'));
  await sendText(env, Object.assign({}, okMsg, { text: 'Only this now, in a single short line.' }), okSender);
  assert.equal(await env.db.count(), 1);
  assert.deepEqual((await env.db.get(NODE.url)).passages, ['Only this now, in a single short line.']);
  assert.ok(env.store['rh:textPrune'] > 0, 'first write ran the clean-up and noted the time');
});

test('page text is refused: private window, wrong address, no tab, off, paused, not on the map, blocked site', async () => {
  const cases = [
    ['incognito sender', {}, okMsg, { tab: Object.assign({}, okSender.tab, { incognito: true }) }],
    ['url mismatch', {}, Object.assign({}, okMsg, { url: 'https://blog.example.com/other' }), okSender],
    ['no tab', {}, okMsg, {}],
    ['text too long', {}, Object.assign({}, okMsg, { text: 'x'.repeat(102401) }), okSender],
    ['module off', { modules: { rabbit: true } }, okMsg, okSender],
    ['map off', { modules: { rhText: true } }, okMsg, okSender],
    ['paused', { paused: true }, okMsg, okSender],
    ['not on the map', { nodes: [] }, okMsg, okSender]
  ];
  for (const [name, o, msg, sender] of cases) {
    const env = bootText(o.modules || { rabbit: true, rhText: true }, o.nodes || [NODE]);
    if (o.paused) env.store['rh:paused'] = true;
    const r = await sendText(env, msg, sender);
    assert.equal(r.ok, false, name);
    assert.equal(await env.db.count(), 0, name + ': nothing stored');
  }
  const bank = { url: 'https://www.mybank.com/a', title: 'x', text: 'Balance words here for you.' };
  const env = bootText({ rabbit: true, rhText: true }, [Object.assign({}, NODE, { url: bank.url })]);
  assert.equal((await sendText(env, Object.assign({ type: 'rh-text' }, bank), { tab: { id: 1, url: bank.url } })).ok, false);
});

test('page text needs the all-sites permission, not just the tick box', async () => {
  const env = bootText({ rabbit: true, rhText: true }, [NODE]);
  env.chrome.permissions.contains = async (q) => !(q.origins || []).length;
  assert.equal((await sendText(env, okMsg, okSender)).ok, false);
});

test('the map ignores private-window tabs and tabs that closed', async () => {
  const env = bootText({ rabbit: true }, null);
  env.chrome.tabs.get = async () => ({ id: 1, incognito: true, url: 'https://blog.example.com/a', title: 'A' });
  await env.L.committed[0]({ frameId: 0, tabId: 1, url: 'https://blog.example.com/a', transitionType: 'typed', transitionQualifiers: [] }); await wait();
  await env.L.tabUpdated[0](1, { title: 'A' }, { id: 1, incognito: true, url: 'https://blog.example.com/a' }); await wait();
  await env.L.tabCreated[0]({ id: 2, openerTabId: 1, incognito: true }); await wait();
  assert.equal(env.store['rh:graph'], undefined);
  env.chrome.tabs.get = async () => { throw new Error('No tab with id'); };
  await env.L.committed[0]({ frameId: 0, tabId: 3, url: 'https://blog.example.com/b', transitionType: 'typed', transitionQualifiers: [] }); await wait();
  assert.equal(env.store['rh:graph'], undefined);
});

test('page text is hourly cleaned: rows off the map go', async () => {
  const env = bootText({ rabbit: true, rhText: true }, [NODE]);
  await env.db.put({ url: 'https://gone.example/', title: '', t: 1, passages: ['old text here'] });
  await sendText(env, okMsg, okSender);
  assert.equal(await env.db.get('https://gone.example/'), undefined);
  await env.db.put({ url: 'https://gone2.example/', title: '', t: 1, passages: ['old text here'] });
  await sendText(env, okMsg, okSender);
  assert.ok(await env.db.get('https://gone2.example/'), 'not again within the hour');
});

test('the shared script registers for page text alone, and open tabs are read once', async () => {
  const env = bootText({ rabbit: true, rhText: true }, [NODE]);
  const reg = [], ran = [];
  env.chrome.scripting.registerContentScripts = async (l) => { reg.push(...l); };
  env.chrome.scripting.getRegisteredContentScripts = async () => reg;
  env.chrome.scripting.executeScript = async (o) => { ran.push(o.target.tabId); };
  env.chrome.tabs.query = async () => [{ id: 1, url: 'https://blog.example.com/a' }, { id: 2, url: 'https://x.example/', incognito: true }, { id: 3, url: 'https://y.example/', discarded: true }, { id: 4, url: 'http://z.example/' }, { id: 5, url: 'https://www.mybank.com/' }];
  await env.L.startup[0](); await wait(); await env.L.startup[0](); await wait();
  assert.equal(reg.length, 1);
  assert.ok(reg[0].js.includes('lib/textcore.js'));
  assert.deepEqual(ran, [1], 'one readable tab, read once per session');
});
