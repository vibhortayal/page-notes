// Page text store (lib/textstore.js) against fake-indexeddb: put, replace, read, prune, clear, upgrades.
const test = require('node:test');
const assert = require('node:assert');
const { IDBFactory: FakeIDB } = require('fake-indexeddb');
const Store = require('../lib/textstore.js');

const row = (url, t, text) => ({ url, title: 'T ' + url.slice(-1), t, passages: [text || 'Some words about ' + url] });
const fresh = () => Store.create({ indexedDB: new FakeIDB() });

test('put, get, getMany, all, remove, count', async () => {
  const s = fresh();
  await s.put(row('https://a.example/1', 1));
  await s.put(row('https://a.example/2', 2));
  assert.equal(await s.count(), 2);
  assert.equal((await s.get('https://a.example/1')).passages[0], 'Some words about https://a.example/1');
  assert.deepEqual((await s.getMany(['https://a.example/2', 'https://nope/', 'https://a.example/1'])).map((r) => r.t).sort(), [1, 2]);
  assert.equal((await s.all()).length, 2);
  await s.remove('https://a.example/1');
  assert.equal(await s.get('https://a.example/1'), undefined);
  assert.equal(await s.count(), 1);
});

test('a new visit replaces the row for that address', async () => {
  const s = fresh();
  await s.put(row('https://a.example/1', 1, 'first'));
  await s.put(row('https://a.example/1', 5, 'second'));
  assert.equal(await s.count(), 1);
  const r = await s.get('https://a.example/1');
  assert.deepEqual([r.t, r.passages], [5, ['second']]);
});

test('only the four fields are stored', async () => {
  const s = fresh();
  await s.put(Object.assign(row('https://a.example/1', 1), { extra: 'nope', bytes: 5 }));
  assert.deepEqual(Object.keys(await s.get('https://a.example/1')).sort(), ['passages', 't', 'title', 'url']);
});

test('prune: rows that left the map go, then the oldest while over the limit', async () => {
  const s = fresh();
  await s.put(row('https://a.example/1', 5, 'x'.repeat(1000)));
  await s.put(row('https://a.example/2', 1, 'x'.repeat(1000)));
  await s.put(row('https://a.example/3', 9, 'x'.repeat(1000)));
  await s.put(row('https://gone.example/', 7, 'x'.repeat(1000)));
  const onMap = ['https://a.example/1', 'https://a.example/2', 'https://a.example/3'];
  let plan = await s.prune(onMap, 1e9);
  assert.deepEqual(plan.remove, ['https://gone.example/']);
  assert.equal(await s.count(), 3);
  plan = await s.prune(onMap, 2200);
  assert.deepEqual(plan.remove, ['https://a.example/2']);
  assert.deepEqual((await s.all()).map((r) => r.url).sort(), ['https://a.example/1', 'https://a.example/3']);
  await s.prune(onMap, 2200);
  assert.equal(await s.count(), 2, 'a second run changes nothing');
});

test('meta and stats give counts without text', async () => {
  const s = fresh();
  assert.deepEqual(await s.stats(), { pages: 0, bytes: 0, oldest: 0, dbVersion: 1 });
  await s.put(row('https://a.example/1', 50, 'x'.repeat(100)));
  await s.put(row('https://a.example/2', 20, 'x'.repeat(100)));
  const m = await s.meta();
  assert.ok(m.every((r) => !('passages' in r) && r.bytes >= 100));
  const st = await s.stats();
  assert.equal(st.pages, 2); assert.equal(st.oldest, 20); assert.ok(st.bytes >= 200);
});

test('clear empties the store and it still works afterwards', async () => {
  const s = fresh();
  await s.put(row('https://a.example/1', 1));
  await s.clear();
  assert.equal(await s.count(), 0);
  await s.put(row('https://a.example/2', 2));
  assert.equal(await s.count(), 1);
});

test('database layout: pages keyed by url with an index on t', async () => {
  const idb = new FakeIDB();
  const s = Store.create({ indexedDB: idb });
  await s.open();
  const db = await new Promise((res, rej) => { const r = idb.open(Store.DB_NAME); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  assert.equal(db.version, 1);
  const tx = db.transaction('pages');
  assert.equal(tx.objectStore('pages').keyPath, 'url');
  assert.deepEqual([...tx.objectStore('pages').indexNames], ['t']);
  db.close();
});

test('upgrade is safe to run twice and keeps what is there', async () => {
  const idb = new FakeIDB();
  // A database that already has the store but not the index (as if cut off half way), and a row in it.
  await new Promise((res, rej) => {
    const r = idb.open(Store.DB_NAME, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('pages', { keyPath: 'url' }).put(row('https://a.example/1', 1)); };
    r.onsuccess = () => { r.result.close(); res(); };
    r.onerror = () => rej(r.error);
  });
  // Run the upgrade steps twice inside one version change.
  const db = await new Promise((res, rej) => {
    const r = idb.open(Store.DB_NAME, 2);
    r.onupgradeneeded = () => { Store.upgrade(r.result, r.transaction, 0, 1); Store.upgrade(r.result, r.transaction, 0, 1); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const tx = db.transaction('pages');
  assert.deepEqual([...tx.objectStore('pages').indexNames], ['t']);
  const all = await new Promise((res) => { const q = tx.objectStore('pages').getAll(); q.onsuccess = () => res(q.result); });
  assert.equal(all.length, 1);
  assert.equal(all[0].url, 'https://a.example/1');
  db.close();
  // The store opens the upgraded database and the old row is still readable.
  const s = Store.create({ indexedDB: idb, version: 2 });
  assert.equal((await s.get('https://a.example/1')).t, 1);
});

test('opening twice in a row reuses one connection; a database that cannot open rejects every call', async () => {
  const idb = new FakeIDB();
  const s = Store.create({ indexedDB: idb });
  const [a, b] = await Promise.all([s.open(), s.open()]);
  assert.equal(a, b);
  const broken = Store.create({ indexedDB: { open() { throw new Error('storage is disabled'); } } });
  await assert.rejects(() => broken.put(row('https://a.example/1', 1)), /storage is disabled/);
  await assert.rejects(() => broken.all(), /storage is disabled/);
});
