// The real picker.html and its scripts in jsdom, with the frame handshake and a fake port: what the GIF tab shows,
// what a click or a paste sends to the page script, and that it never asks anyone a question over the network.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWx';
const S = require('../lib/starter-gifs.js');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

function openPicker(tab = 'gif') {
  const html = read('picker.html');
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  const dom = new JSDOM(html.replace(/<script src="[^"]+"><\/script>/g, ''), { url: 'chrome-extension://abc/picker.html#' + TOKEN, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  const sent = [], created = [], messages = [];
  w.chrome = {
    runtime: { sendMessage: async (m) => { messages.push(m); return {}; }, getURL: (x) => 'chrome-extension://abc/' + x },
    tabs: { create: async (o) => { created.push(o); return {}; } }
  };
  const port = { postMessage: (m) => sent.push(m), onmessage: null };
  scripts.forEach((s) => w.eval(read(s)));
  const ev = new w.Event('message');
  Object.assign(ev, { data: { type: 'init', token: TOKEN, tab }, ports: [port], source: w.parent });
  w.dispatchEvent(ev);
  const $ = (id) => w.document.getElementById(id);
  return { w, $, sent, created, messages, port, scripts };
}
const imgs = (box) => [...box.querySelectorAll('img')];
const click = (w, el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));

test('the picker page lists the pack script and no search for GIFs', () => {
  const p = openPicker();
  assert.ok(p.scripts.includes('lib/starter-gifs.js'));
  assert.equal(p.$('gif').querySelectorAll('input[type=search]').length, 0, 'no search box in the GIF tab');
  assert.equal(p.w.document.querySelectorAll('input[type=search]').length, 1, 'the only search box is the emoji one');
  assert.equal(p.$('gq'), null);
  const inputs = [...p.$('gif').querySelectorAll('input')];
  assert.deepEqual(inputs.map((i) => i.id), ['paste']);
});

test('nothing on the GIF tab mentions a key, an API, settings or a search', () => {
  const p = openPicker();
  const text = (p.$('gif').textContent + ' ' + [...p.$('gif').querySelectorAll('[placeholder],[aria-label],[title]')].map((e) => [e.placeholder, e.getAttribute('aria-label'), e.title].join(' ')).join(' '));
  assert.doesNotMatch(text, /\bkey\b|\bapi\b|settings|search/i);
  assert.match(p.$('gif').textContent, /via GIPHY/);
  assert.ok(p.$('open-giphy'));
});

test('the settings page has no GIPHY section and says nothing about a key for GIFs', () => {
  const text = new JSDOM(read('options.html')).window.document.body.textContent;
  assert.doesNotMatch(text, /giphy|api key|\bkey\b for/i);
  assert.doesNotMatch(read('options.js'), /giphy/i);
});

test('seven group tabs, the first one open, and pictures load only for the group being looked at', () => {
  const p = openPicker();
  const tabs = [...p.$('gtabs').querySelectorAll('button')];
  assert.deepEqual(tabs.map((b) => b.textContent), ['Yes', 'No', 'LOL', 'Wow', 'Thanks', 'Facepalm', 'Memes']);
  assert.equal(tabs.filter((b) => b.classList.contains('on')).length, 1);
  assert.equal(p.$('g-Yes').getAttribute('aria-pressed'), 'true');
  assert.equal(p.w.document.activeElement, p.$('g-Yes'), 'the keyboard starts on the group tabs');
  assert.equal(imgs(p.$('res')).length, S.inGroup('Yes').length, 'only Yes is built');
  click(p.w, p.$('g-No'));
  assert.equal(imgs(p.$('res')).length, S.inGroup('Yes').length + S.inGroup('No').length, 'No is built when it is first shown');
  const boxes = [...p.$('res').children];
  assert.deepEqual(boxes.map((b) => b.hidden), [true, false], 'Yes is hidden, No shown');
  click(p.w, p.$('g-Yes'));
  assert.equal(imgs(p.$('res')).length, S.inGroup('Yes').length + S.inGroup('No').length, 'going back builds nothing again');
  assert.deepEqual([...p.$('res').children].map((b) => b.hidden), [false, true]);
});

test('tiles are still pictures that move on hover or focus and rest again', () => {
  const p = openPicker();
  const first = S.inGroup('Yes')[0];
  const btn = p.$('res').querySelector('button');
  const img = btn.querySelector('img');
  assert.equal(img.src, 'https://media.giphy.com/media/' + first.id + '/200w_s.gif');
  assert.equal(img.getAttribute('loading'), 'lazy');
  assert.equal(img.getAttribute('referrerpolicy'), 'no-referrer');
  assert.equal(btn.getAttribute('aria-label'), first.title);
  btn.dispatchEvent(new p.w.MouseEvent('mouseenter'));
  assert.equal(img.src, 'https://media.giphy.com/media/' + first.id + '/200w.gif');
  btn.dispatchEvent(new p.w.MouseEvent('mouseleave'));
  assert.equal(img.src, 'https://media.giphy.com/media/' + first.id + '/200w_s.gif');
  btn.dispatchEvent(new p.w.Event('focus'));
  assert.match(img.src, /\/200w\.gif$/);
  btn.dispatchEvent(new p.w.Event('blur'));
  assert.match(img.src, /\/200w_s\.gif$/);
});

test('clicking a tile sends the GIF address a note stores, with its size, and nothing else', () => {
  const p = openPicker();
  p.sent.length = 0;
  const first = S.inGroup('Yes')[0];
  click(p.w, p.$('res').querySelector('button'));
  assert.deepEqual(p.sent, [{ type: 'pick-gif', url: 'https://media.giphy.com/media/' + first.id + '/giphy.gif', w: first.w, h: first.h }]);
  assert.deepEqual(p.messages, [], 'no message to the worker');
});

test('every group builds, every tile has a name, and every pick is a valid GIPHY address', () => {
  const p = openPicker();
  const C = require('../lib/core.js');
  S.GROUPS.forEach((g) => {
    click(p.w, p.$('g-' + g));
    const box = [...p.$('res').children].find((b) => !b.hidden);
    const buttons = [...box.querySelectorAll('button')];
    assert.equal(buttons.length, S.inGroup(g).length, g);
    buttons.forEach((b) => assert.ok(b.getAttribute('aria-label').length > 1));
    p.sent.length = 0;
    click(p.w, buttons[buttons.length - 1]);
    assert.equal(p.sent.length, 1);
    assert.ok(C.isGiphyMedia(p.sent[0].url), g);
  });
});

test('a GIF that will not load becomes a quiet tile that says so and cannot be picked', () => {
  const p = openPicker();
  const btn = p.$('res').querySelector('button');
  btn.querySelector('img').dispatchEvent(new p.w.Event('error'));
  assert.equal(btn.textContent, "GIF can't load here");
  assert.equal(btn.disabled, true);
  assert.equal(btn.getAttribute('aria-label'), "GIF can't load here");
  p.sent.length = 0;
  click(p.w, btn);
  assert.deepEqual(p.sent, []);
  assert.equal(btn.querySelector('img'), null);
});

function pasteInto(p, text) {
  const ev = new p.w.Event('paste', { bubbles: true, cancelable: true });
  ev.clipboardData = { getData: (t) => (t === 'text' ? text : '') };
  p.$('paste').dispatchEvent(ev);
  return ev;
}
function loadPreview(p, width, height) {
  const img = p.$('prev').querySelector('img');
  Object.defineProperty(img, 'naturalWidth', { value: width, configurable: true });
  Object.defineProperty(img, 'naturalHeight', { value: height, configurable: true });
  img.dispatchEvent(new p.w.Event('load'));
  return img;
}

test('a paste is understood at once (no Enter) and previewed before anything is placed', () => {
  const p = openPicker();
  p.sent.length = 0;
  pasteInto(p, 'try this https://giphy.com/gifs/mind-blown-xT0xeJpnrWC4XWblEk please');
  assert.equal(p.$('prev').hidden, false);
  assert.equal(p.$('prev').querySelector('img').src, 'https://media.giphy.com/media/xT0xeJpnrWC4XWblEk/200w.gif');
  const use = p.$('prev').querySelector('button');
  assert.equal(use.textContent, 'Use this GIF');
  assert.equal(use.disabled, true, 'not usable until the picture has loaded');
  assert.deepEqual(p.sent, [], 'nothing placed yet');
  loadPreview(p, 200, 150);
  assert.equal(use.disabled, false);
  assert.deepEqual(p.sent, [], 'still nothing placed');
  click(p.w, use);
  assert.deepEqual(p.sent, [{ type: 'pick-gif', url: 'https://media.giphy.com/media/xT0xeJpnrWC4XWblEk/giphy.gif', w: 240, h: 180 }]);
});

test('every paste form previews; embed code and fullscreen and tile links too', () => {
  ['https://giphy.com/gifs/abc12345/fullscreen', 'https://giphy.com/gifs/x-abc12345/tile', '<iframe src="https://giphy.com/embed/abc12345"></iframe><p><a href="https://giphy.com/gifs/x-abc12345">via GIPHY</a></p>', 'https://media2.giphy.com/media/v1.Y2lk/abc12345/giphy.gif?cid=1'].forEach((t) => {
    const p = openPicker();
    pasteInto(p, t);
    assert.equal(p.$('prev').hidden, false, t);
    assert.equal(p.$('prev').querySelector('img').src, 'https://media.giphy.com/media/abc12345/200w.gif', t);
  });
});

test('typing a link character by character previews it after a pause, not on every letter, and stays quiet until then', async () => {
  const p = openPicker();
  const input = p.$('paste');
  const type = (value) => { input.value = value; input.dispatchEvent(new p.w.Event('input', { bubbles: true })); };
  type('h'); type('https://gi'); type('https://giphy.com/gifs/'); type('https://giphy.com/gifs/x-abc1');
  assert.equal(p.$('prev').hidden, true, 'half a link is not fetched while the person is still typing');
  type('https://giphy.com/gifs/x-abc12345');
  assert.equal(p.$('prev').hidden, true, 'not yet: waiting for a pause');
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(p.$('prev').hidden, false);
  assert.equal(p.$('prev').querySelector('img').src, 'https://media.giphy.com/media/abc12345/200w.gif', 'only the finished link was fetched');
  assert.equal(p.$('msg').textContent, '', 'no complaint while typing');
  type('https://giphy.com/gifs/x-abc12345 and more words');
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(p.$('prev').hidden, false, 'still the same GIF');
  type('just words');
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(p.$('prev').hidden, true, 'the preview goes when the box no longer holds a link');
  assert.equal(p.$('msg').textContent, '', 'and typing never scolds');
});

test('a paste that is not a GIPHY GIF says why, and clears an older preview', () => {
  const p = openPicker();
  pasteInto(p, 'https://giphy.com/gifs/x-abc12345');
  assert.equal(p.$('prev').hidden, false);
  pasteInto(p, 'https://example.com/cat.gif');
  assert.equal(p.$('prev').hidden, true);
  assert.match(p.$('msg').textContent, /Only GIPHY GIF links work/);
  pasteInto(p, 'https://gph.is/g/abc123');
  assert.match(p.$('msg').textContent, /gph\.is/);
  assert.match(p.$('msg').textContent, /address bar/);
  pasteInto(p, 'https://giphy.com/clips/some-clip-abc12345');
  assert.match(p.$('msg').textContent, /clip/i);
  assert.match(p.$('msg').textContent, /not a GIF/);
  assert.equal(p.$('prev').hidden, true);
  assert.deepEqual(p.sent.filter((m) => m.type === 'pick-gif'), []);
});

test('Enter in the paste box uses a ready preview, and explains a bad link', () => {
  const p = openPicker();
  const input = p.$('paste');
  const enter = () => input.dispatchEvent(new p.w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  input.value = 'nope'; enter();
  assert.match(p.$('msg').textContent, /Only GIPHY GIF links work/);
  pasteInto(p, 'https://giphy.com/gifs/x-abc12345');
  loadPreview(p, 400, 100);
  p.sent.length = 0;
  enter();
  assert.deepEqual(p.sent, [{ type: 'pick-gif', url: 'https://media.giphy.com/media/abc12345/giphy.gif', w: 240, h: 60 }]);
});

test('a pasted GIF that will not load says so and cannot be used', () => {
  const p = openPicker();
  pasteInto(p, 'https://giphy.com/gifs/x-abc12345');
  p.$('prev').querySelector('img').dispatchEvent(new p.w.Event('error'));
  assert.match(p.$('prev').textContent, /GIF can't load here/);
  assert.equal(p.$('prev').querySelector('button').disabled, true);
});

test('Open GIPHY opens giphy.com in a new tab', async () => {
  const p = openPicker();
  click(p.w, p.$('open-giphy'));
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(p.created, [{ url: 'https://giphy.com/' }]);
});

test('the picker never sends a message to the worker', () => {
  const p = openPicker();
  click(p.w, p.$('g-LOL'));
  click(p.w, p.$('res').querySelector('button'));
  pasteInto(p, 'https://giphy.com/gifs/x-abc12345');
  click(p.w, p.$('tab-emoji'));
  assert.deepEqual(p.messages, []);
});
