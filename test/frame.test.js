// frame.js: a frame takes the first "init" whose token matches its own address, and nothing else.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const portsSrc = fs.readFileSync(path.join(ROOT, 'lib/ports.js'), 'utf8');
const frameSrc = fs.readFileSync(path.join(ROOT, 'frame.js'), 'utf8');
const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWx';

function makeFrame(hash) {
  const dom = new JSDOM('<!doctype html><body></body>', { url: 'chrome-extension://abc/picker.html' + hash, runScripts: 'outside-only' });
  const w = dom.window;
  w.eval(portsSrc);
  w.eval(frameSrc);
  const got = [];
  const started = w.PageNotesFrame.connect((port, data) => got.push({ port, data }));
  // jsdom has no real message ports: a plain event carrying the same fields stands in for the message.
  const send = (data, ports, source) => {
    const ev = new w.Event('message');
    Object.assign(ev, { data, ports, source: source === undefined ? w.parent : source });
    w.dispatchEvent(ev);
  };
  return { w, got, started, send };
}

test('a frame opened with no token does not listen at all', () => {
  const f = makeFrame('');
  assert.strictEqual(f.started, false);
  f.send({ type: 'init', token: TOKEN }, [{}]);
  assert.strictEqual(f.got.length, 0);
});

test('a wrong token, a missing port or a foreign window is ignored, then the right init is accepted', () => {
  const f = makeFrame('#' + TOKEN);
  assert.strictEqual(f.started, true);
  f.send({ type: 'init', token: 'x'.repeat(24) }, [{}]);
  f.send({ type: 'init', token: TOKEN }, []);
  f.send({ type: 'init', token: TOKEN }, [{}], {});
  f.send({ type: 'something-else' }, [{}]);
  assert.strictEqual(f.got.length, 0);
  const port = {};
  f.send({ type: 'init', token: TOKEN, tab: 'gif' }, [port]);
  assert.strictEqual(f.got.length, 1);
  assert.strictEqual(f.got[0].port, port);
  assert.strictEqual(f.got[0].data.tab, 'gif');
});

test('only the first matching init is used; a second one, even with the right token, is ignored', () => {
  const f = makeFrame('#' + TOKEN);
  const first = {}, second = {};
  f.send({ type: 'init', token: TOKEN }, [first]);
  f.send({ type: 'init', token: TOKEN }, [second]);
  assert.strictEqual(f.got.length, 1);
  assert.strictEqual(f.got[0].port, first);
});

test('the token is removed from the address once it is used', () => {
  const f = makeFrame('#' + TOKEN);
  f.send({ type: 'init', token: TOKEN }, [{}]);
  assert.strictEqual(f.w.location.hash, '');
});
