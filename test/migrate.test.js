// Data migrations (lib/migrate.js) against a fake storage holding real v0.2 data (test/fixtures/v0.2-storage.json),
// and v0.4.1 data (test/fixtures/v0.4.1-storage.json) for the v0.5 step that deletes the saved GIPHY key.
const test = require('node:test');
const assert = require('node:assert');
const Migrate = require('../lib/migrate.js');
const fixture = require('./fixtures/v0.2-storage.json');

const clone = (v) => JSON.parse(JSON.stringify(v));

function fake(initial, opts = {}) {
  const data = clone(initial);
  const removedPermissions = [];
  const logs = [];
  const log = {};
  ['error', 'warn', 'info', 'debug'].forEach((l) => { log[l] = (msg, err) => logs.push([l, msg, err && err.message]); });
  const storage = {
    get: async (k) => {
      if (k === null) return clone(data);
      const o = {};
      [].concat(k).forEach((x) => { if (x in data) o[x] = clone(data[x]); });
      return o;
    },
    set: async (o) => { if (opts.failSet && opts.failSet(o)) throw new Error('set failed'); Object.assign(data, clone(o)); },
    remove: async (ks) => { if (opts.failRemove && opts.failRemove(ks)) throw new Error('remove failed'); [].concat(ks).forEach((k) => delete data[k]); }
  };
  const permissions = { remove: async (q) => { if (opts.permissionsThrow) throw new Error('nope'); removedPermissions.push(q); return true; } };
  return { data, removedPermissions, logs, env: { storage, permissions, log } };
}

const untouched = (data) => {
  Object.keys(fixture).filter((k) => /^(pn:|pm:|rh:|tc:)/.test(k)).forEach((k) => assert.deepEqual(data[k], fixture[k], k + ' must not change'));
};

test('v0.2 data moves to the current version: read-time data gone, notes, copies, map and capsules untouched', async () => {
  const f = fake(fixture);
  assert.equal('schemaVersion' in f.data, false);
  assert.ok(Object.keys(f.data).some((k) => k.startsWith('rt:')) && Object.keys(f.data).some((k) => k.startsWith('rtx:')), 'fixture has read-time data');
  const r = await Migrate.run(f.env);
  assert.deepEqual(r, { ok: true, from: 1, to: 3, ran: [2, 3] });
  assert.equal(f.data.schemaVersion, 3);
  assert.deepEqual(Object.keys(f.data).filter((k) => /^rtx?:/.test(k)), []);
  assert.deepEqual(f.data.modules, { paste: true, rabbit: true, capsule: true });
  untouched(f.data);
  assert.deepEqual(f.removedPermissions, [], 'Paste Memory still needs site access');
  assert.deepEqual(f.logs, []);
});

test('running twice changes nothing', async () => {
  const f = fake(fixture);
  await Migrate.run(f.env);
  const after = clone(f.data);
  const r2 = await Migrate.run(f.env);
  assert.deepEqual(r2, { ok: true, from: 3, to: 3, ran: [] });
  assert.deepEqual(f.data, after);
});

test('site access is given back only when read-time was the last thing using it', async () => {
  const only = fake({ modules: { readtime: true, rabbit: true } });
  await Migrate.run(only.env);
  assert.deepEqual(only.removedPermissions, [{ origins: ['<all_urls>'] }]);
  const off = fake({ modules: { readtime: false, rabbit: true } });
  await Migrate.run(off.env);
  assert.deepEqual(off.removedPermissions, [], 'read-time was already off, nothing to give back');
  assert.deepEqual(off.data.modules, { rabbit: true });
  const auto = fake({ modules: { readtime: true, autoNotes: true } });
  await Migrate.run(auto.env);
  assert.deepEqual(auto.removedPermissions, []);
});

test('a permission that cannot be removed does not stop the migration', async () => {
  const f = fake({ modules: { readtime: true } }, { permissionsThrow: true });
  const r = await Migrate.run(f.env);
  assert.equal(r.ok, true);
  assert.equal(f.data.schemaVersion, 3);
  assert.equal(f.logs.some(([level]) => level === 'error'), false);
});

test('a fresh install only records the version', async () => {
  const f = fake({});
  await Migrate.run(f.env);
  assert.deepEqual(f.data, { schemaVersion: 3 });
});

test('a step cut off half way is logged, keeps the old version, and finishes on the next run', async () => {
  // Fails while removing the old read-time keys, after the new modules value was written.
  let fail = true;
  const f = fake(fixture, { failRemove: () => fail });
  const r = await Migrate.run(f.env);
  assert.equal(r.ok, false);
  assert.deepEqual([r.from, r.to], [1, 1]);
  assert.equal('schemaVersion' in f.data, false, 'version stays at 1');
  assert.equal(f.logs.filter(([l]) => l === 'error').length, 1);
  assert.match(f.logs[0][2], /remove failed/);
  assert.equal('readtime' in f.data.modules, false, 'new data was written before the old was removed');
  untouched(f.data);
  fail = false;
  const r2 = await Migrate.run(f.env);
  assert.equal(r2.ok, true);
  const clean = fake(fixture);
  await Migrate.run(clean.env);
  assert.deepEqual(f.data, clean.data, 'same result as an uninterrupted run');
});

test('a failure before anything was written leaves the data exactly as it was', async () => {
  const f = fake(fixture, { failSet: (o) => 'modules' in o });
  const r = await Migrate.run(f.env);
  assert.equal(r.ok, false);
  assert.deepEqual(f.data, clone(fixture));
});

test('the site access hand-back survives a cut-off before modules were rewritten', async () => {
  let fail = true;
  const f = fake({ modules: { readtime: true } }, { failSet: (o) => fail && 'modules' in o });
  await Migrate.run(f.env);
  fail = false;
  await Migrate.run(f.env);
  assert.ok(f.removedPermissions.length >= 1, 'asked to give access back at least once');
  assert.deepEqual(f.data.modules, {});
});

test('data from a newer version is left alone', async () => {
  const f = fake({ schemaVersion: 99, modules: { readtime: true }, 'rt:x': { url: 'u' } });
  const before = clone(f.data);
  const r = await Migrate.run(f.env);
  assert.equal(r.ok, true);
  assert.deepEqual(f.data, before);
  assert.equal(f.logs[0][0], 'warn');
});

test('a damaged version value is treated as version 1', async () => {
  for (const bad of ['two', null, 0, -3, NaN]) {
    const f = fake({ schemaVersion: bad, modules: { readtime: true } });
    await Migrate.run(f.env);
    assert.equal(f.data.schemaVersion, 3);
    assert.equal('readtime' in f.data.modules, false);
  }
});

test('updating from v0.3 changes nothing but the version number: notes, copies, map stay, page text is off', async () => {
  const v03 = require('./fixtures/v0.3-storage.json');
  const f = fake(v03);
  const r = await Migrate.run(f.env);
  assert.deepEqual(r, { ok: true, from: 2, to: 3, ran: [3] });
  assert.deepEqual(f.data, { ...clone(v03), schemaVersion: 3 }, 'only the version was written');
  assert.equal(f.data.modules.rhText, undefined, 'page text stays off');
  ['pn:', 'pm:', 'rh:graph', 'pm:org', 'tc:'].forEach((p) => assert.ok(Object.keys(f.data).some((k) => k.startsWith(p)), p));
});

/* ---- step 3 (v0.5): the saved GIPHY key is deleted ---- */

const v041 = require('./fixtures/v0.4.1-storage.json');

test('step 3: updating from 0.4.1 deletes the GIPHY key and nothing else', async () => {
  assert.equal(v041.schemaVersion, 2);
  assert.ok(v041.giphyKey, 'the fixture holds a saved key');
  const f = fake(v041);
  const r = await Migrate.run(f.env);
  assert.deepEqual(r, { ok: true, from: 2, to: 3, ran: [3] });
  assert.equal('giphyKey' in f.data, false, 'key gone');
  assert.equal(Object.keys(f.data).some((k) => /giphy/i.test(k)), false, 'nothing named giphy is left');
  const want = clone(v041);
  delete want.giphyKey;
  want.schemaVersion = 3;
  assert.deepEqual(f.data, want, 'notes (page and site), GIF notes, copies, map, capsule, modules: all as they were');
  assert.deepEqual(f.logs, []);
});

test('step 3 is safe to run twice, and does nothing when there is no key', async () => {
  const f = fake(v041);
  await Migrate.STEPS[3](f.env);
  const once = clone(f.data);
  await Migrate.STEPS[3](f.env);
  assert.deepEqual(f.data, once);
  const none = fake({ schemaVersion: 2, 'pn:page:https://a.example/': [] });
  const r = await Migrate.run(none.env);
  assert.equal(r.ok, true);
  assert.deepEqual(none.data, { schemaVersion: 3, 'pn:page:https://a.example/': [] });
});

test('step 3 cut off before the key was removed keeps version 2 and finishes on the next run', async () => {
  let fail = true;
  const f = fake(v041, { failRemove: () => fail });
  const r = await Migrate.run(f.env);
  assert.equal(r.ok, false);
  assert.deepEqual([r.from, r.to], [2, 2]);
  assert.equal(f.data.schemaVersion, 2, 'version stays at 2');
  assert.ok(f.data.giphyKey, 'the key is still there, so the next run tries again');
  assert.equal(f.logs.filter(([l]) => l === 'error').length, 1);
  fail = false;
  const r2 = await Migrate.run(f.env);
  assert.deepEqual(r2, { ok: true, from: 2, to: 3, ran: [3] });
  assert.equal('giphyKey' in f.data, false);
});

test('this version writes data version 3', () => {
  assert.equal(Migrate.SCHEMA_VERSION, 3);
  assert.deepEqual(Object.keys(Migrate.STEPS).map(Number), [2, 3]);
});
