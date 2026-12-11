// lib/log.js: levels, the 200-entry ring buffer, and redaction.
const test = require('node:test');
const assert = require('node:assert');
const Log = require('../lib/log.js');

function make(extra = {}) {
  const data = {};
  const lines = [];
  const storage = {
    get: async (k) => { const o = {}; [].concat(k).forEach((x) => { if (x in data) o[x] = JSON.parse(JSON.stringify(data[x])); }); return o; },
    set: async (o) => { Object.assign(data, JSON.parse(JSON.stringify(o))); },
    remove: async (k) => { [].concat(k).forEach((x) => delete data[x]); }
  };
  const out = {};
  ['error', 'warn', 'info', 'debug'].forEach((l) => { out[l] = (...a) => lines.push([l, ...a]); });
  let t = 1000;
  const L = Log.create(Object.assign({ storage, version: '9.9.9', now: () => ++t, out }, extra));
  return { L, data, lines };
}

test('default level is warn: error and warn are kept, info and debug are dropped', async () => {
  const { L, data, lines } = make();
  const log = L.logger('test');
  log.error('broke'); log.warn('careful'); log.info('fyi'); log.debug('detail');
  const kept = await L.readErrors();
  assert.deepEqual(kept.map((e) => [e.level, e.msg]), [['error', 'broke'], ['warn', 'careful']]);
  assert.deepEqual(lines.map((l) => l[0]), ['error', 'warn']);
  assert.deepEqual(Object.keys(data), ['diag:errors']);
});

test('an entry has time, level, context, message, error name and message, and the extension version', async () => {
  const { L } = make();
  L.logger('background').error('could not save', new TypeError('boom'));
  const [e] = await L.readErrors();
  assert.deepEqual(e, { t: 1001, level: 'error', ctx: 'background', msg: 'could not save', v: '9.9.9', err: 'TypeError: boom' });
});

test('the debug flag raises the level, and lowering it again drops debug', async () => {
  const { L, lines, data } = make();
  const log = L.logger('x');
  L.setDebug(true);
  log.info('i'); log.debug('d');
  assert.deepEqual(lines.map((l) => l[0]), ['info', 'debug']);
  L.setDebug(false);
  log.debug('d2');
  assert.equal(lines.length, 2);
  assert.equal('diag:errors' in data, false, 'info and debug never go to the error list');
});

test('the debug flag is read from storage and follows changes', async () => {
  const { L, data, lines } = make();
  data.debugLogging = true;
  let listener;
  await L.watchDebugFlag({ storage: { onChanged: { addListener: (f) => { listener = f; } } } });
  L.logger('x').debug('seen');
  assert.equal(lines.length, 1);
  listener({ debugLogging: { newValue: false } }, 'local');
  L.logger('x').debug('hidden');
  assert.equal(lines.length, 1);
  listener({ debugLogging: { newValue: true } }, 'sync');
  L.logger('x').debug('still hidden: only the local area counts');
  assert.equal(lines.length, 1);
  listener({ debugLogging: { newValue: true } }, 'local');
  L.logger('x').debug('seen again');
  assert.equal(lines.length, 2);
});

test('the error list keeps only the last 200', async () => {
  const { L } = make();
  const log = L.logger('x');
  for (let i = 0; i < 250; i++) log.warn('n' + i);
  const kept = await L.readErrors();
  assert.equal(kept.length, 200);
  assert.equal(kept[0].msg, 'n50');
  assert.equal(kept[199].msg, 'n249');
});

test('addresses are cut to their origin: no path, no query, no hash, in messages and errors', async () => {
  const { L, lines } = make();
  L.logger('x').error('failed on https://shop.example/cart/secret-page?token=abc123&q=my+private+search#frag', new Error('Cannot access "https://mail.example.org/u/0/?search=salary" from chrome-extension://abcdef/popup.html?tab=3'));
  const [e] = await L.readErrors();
  const all = JSON.stringify(e) + JSON.stringify(lines);
  for (const leak of ['secret-page', 'token', 'abc123', 'private', 'frag', 'salary', '/u/0', 'popup.html', 'tab=3', '?']) assert.equal(all.includes(leak), false, 'leaked ' + leak);
  assert.match(e.msg, /https:\/\/shop\.example/);
  assert.match(e.err, /https:\/\/mail\.example\.org/);
  assert.match(e.err, /chrome-extension:\/\/abcdef/);
});

test('local file addresses lose their path too', () => {
  const { L } = make();
  assert.equal(L.redact('opened file:///Users/someone/Documents/taxes.pdf now'), 'opened file:// now');
});

test('long messages and errors are cut to 300 characters', async () => {
  const { L } = make();
  L.logger('x').error('m'.repeat(1000), new Error('e'.repeat(1000)));
  const [e] = await L.readErrors();
  assert.equal(e.msg.length, 300);
  assert.equal(e.err.length, 300);
});

test('clearing removes the list, and logging works with no storage at all', async () => {
  const { L, data } = make();
  L.logger('x').error('a');
  assert.equal((await L.readErrors()).length, 1);
  await L.clearErrors();
  assert.equal('diag:errors' in data, false);
  const bare = Log.create({ out: { error() {} } });
  bare.logger('x').error('no storage');
  assert.deepEqual(await bare.readErrors(), []);
});

test('a broken storage never makes logging throw', async () => {
  const { L } = make({ storage: { get: async () => { throw new Error('gone'); }, set: async () => { throw new Error('gone'); } } });
  assert.doesNotThrow(() => L.logger('x').error('still fine'));
  await new Promise((r) => setTimeout(r, 5));
});

test('anything can be thrown: strings, nothing, objects without a message', async () => {
  const { L } = make();
  const log = L.logger('x');
  log.warn('a', 'just a string'); log.warn('b', undefined); log.warn('c', { code: 5 });
  const kept = await L.readErrors();
  assert.equal(kept[0].err, 'string: just a string');
  assert.equal('err' in kept[1], false);
  assert.match(kept[2].err, /^object: /);
});
