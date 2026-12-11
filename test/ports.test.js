// lib/ports.js: the checks on everything that crosses the private channel between the page script and the frames.
const test = require('node:test');
const assert = require('node:assert');
const P = require('../lib/ports.js');
const C = require('../lib/core.js');
const E = require('../lib/emoji.js');

const deps = { isEmoji: E.isEmoji, isGiphyMedia: C.isGiphyMedia };
const GIF = 'https://media.giphy.com/media/abc123/giphy.gif';
const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWx';
const style = { color: '#1b1b1f', bg: 'transparent', fontSize: 22, lineHeight: 1.25, fontWeight: 600, padding: '0px', fontFamily: 'Inter,system-ui,"Segoe UI",sans-serif', shadow: true, scroll: false };

test('newToken: 24 URL-safe characters, different every time, accepted by tokenFromHash', () => {
  const a = P.newToken(), b = P.newToken();
  assert.match(a, /^[A-Za-z0-9_-]{24}$/);
  assert.notStrictEqual(a, b);
  assert.strictEqual(P.tokenFromHash('#' + a), a);
});

test('tokenFromHash: missing, short, long or odd tokens are refused', () => {
  assert.strictEqual(P.tokenFromHash(''), null);
  assert.strictEqual(P.tokenFromHash('#'), null);
  assert.strictEqual(P.tokenFromHash('#short'), null);
  assert.strictEqual(P.tokenFromHash('#' + 'a'.repeat(65)), null);
  assert.strictEqual(P.tokenFromHash('#' + 'a'.repeat(23) + '!'), null);
  assert.strictEqual(P.tokenFromHash(undefined), null);
});

test('checkInit: only a matching token with exactly one port counts', () => {
  const port = {};
  assert.strictEqual(P.checkInit({ type: 'init', token: TOKEN }, [port], TOKEN), true);
  assert.strictEqual(P.checkInit({ type: 'init', token: TOKEN.replace('A', 'B') }, [port], TOKEN), false, 'wrong token');
  assert.strictEqual(P.checkInit({ type: 'init', token: TOKEN + 'x' }, [port], TOKEN), false, 'longer token');
  assert.strictEqual(P.checkInit({ type: 'init', token: TOKEN.slice(1) }, [port], TOKEN), false, 'shorter token');
  assert.strictEqual(P.checkInit({ type: 'init', token: TOKEN }, [], TOKEN), false, 'no port');
  assert.strictEqual(P.checkInit({ type: 'init', token: TOKEN }, [port, port], TOKEN), false, 'two ports');
  assert.strictEqual(P.checkInit({ type: 'init', token: TOKEN }, undefined, TOKEN), false);
  assert.strictEqual(P.checkInit({ type: 'hello', token: TOKEN }, [port], TOKEN), false, 'wrong type');
  assert.strictEqual(P.checkInit({ token: 123 }, [port], TOKEN), false);
  assert.strictEqual(P.checkInit('init', [port], TOKEN), false);
  assert.strictEqual(P.checkInit(null, [port], TOKEN), false);
  assert.strictEqual(P.checkInit({ type: 'init', token: TOKEN }, [port], null), false, 'a frame with no token accepts nothing');
});

test('picker messages from the frame: emoji must be in the list, GIF links must be GIPHY media', () => {
  assert.deepStrictEqual(P.fromPicker({ type: 'pick-emoji', ch: '🚀' }, deps), { type: 'pick-emoji', ch: '🚀' });
  assert.strictEqual(P.fromPicker({ type: 'pick-emoji', ch: '💩' }, deps), null, 'not in our list');
  assert.strictEqual(P.fromPicker({ type: 'pick-emoji', ch: 5 }, deps), null);
  assert.deepStrictEqual(P.fromPicker({ type: 'pick-gif', url: GIF, w: 240, h: 180, extra: 'x' }, deps), { type: 'pick-gif', url: GIF, w: 240, h: 180 }, 'extra fields are dropped');
  assert.strictEqual(P.fromPicker({ type: 'pick-gif', url: 'https://evil.example/a.gif', w: 1, h: 1 }, deps), null);
  assert.strictEqual(P.fromPicker({ type: 'pick-gif', url: GIF + '?x=1', w: 1, h: 1 }, deps), null);
  assert.strictEqual(P.fromPicker({ type: 'pick-gif', url: GIF, w: 0, h: 10 }, deps), null);
  assert.strictEqual(P.fromPicker({ type: 'pick-gif', url: GIF, w: 10.5, h: 10 }, deps), null);
  assert.strictEqual(P.fromPicker({ type: 'pick-gif', url: GIF, w: 5000, h: 10 }, deps), null);
  assert.strictEqual(P.fromPicker({ type: 'pick-gif', url: GIF, w: '10', h: 10 }, deps), null);
  assert.deepStrictEqual(P.fromPicker({ type: 'close' }, deps), { type: 'close' });
  assert.deepStrictEqual(P.fromPicker({ type: 'ready' }, deps), { type: 'ready' });
  assert.deepStrictEqual(P.fromPicker({ type: 'tab', tab: 'gif' }, deps), { type: 'tab', tab: 'gif' });
  assert.strictEqual(P.fromPicker({ type: 'tab', tab: 'video' }, deps), null);
  assert.strictEqual(P.fromPicker({ type: 'delete-everything' }, deps), null);
  assert.strictEqual(P.fromPicker(null, deps), null);
  assert.strictEqual(P.fromPicker([], deps), null);
  assert.strictEqual(P.fromPicker('close', deps), null);
});

test('the page script can only ask the picker to switch tab', () => {
  assert.deepStrictEqual(P.toPicker({ type: 'tab', tab: 'emoji' }), { type: 'tab', tab: 'emoji' });
  assert.strictEqual(P.toPicker({ type: 'tab', tab: '../x' }), null);
  assert.strictEqual(P.toPicker({ type: 'close' }), null);
  assert.deepStrictEqual(P.pickerInit({ tab: 'gif', extra: 1 }), { tab: 'gif' });
  assert.strictEqual(P.pickerInit({ tab: 'nope' }), null);
  assert.strictEqual(P.pickerInit(null), null);
});

test('editor messages from the frame: text is a string within the note limit', () => {
  assert.deepStrictEqual(P.fromEditor({ type: 'text', text: 'hello' }), { type: 'text', text: 'hello' });
  assert.deepStrictEqual(P.fromEditor({ type: 'text', text: '' }), { type: 'text', text: '' });
  assert.deepStrictEqual(P.fromEditor({ type: 'text', text: 'x'.repeat(2000) }), { type: 'text', text: 'x'.repeat(2000) });
  assert.strictEqual(P.fromEditor({ type: 'text', text: 'x'.repeat(2001) }), null);
  assert.strictEqual(P.fromEditor({ type: 'text', text: 5 }), null);
  assert.strictEqual(P.fromEditor({ type: 'text' }), null);
  assert.deepStrictEqual(P.fromEditor({ type: 'done', more: 1 }), { type: 'done' });
  assert.deepStrictEqual(P.fromEditor({ type: 'ready' }), { type: 'ready' });
  assert.strictEqual(P.fromEditor({ type: 'pick-emoji', ch: '🚀' }), null);
  assert.strictEqual(P.fromEditor(undefined), null);
});

test('editor init: text and look are checked, odd values are refused', () => {
  const ok = P.editorInit({ text: 'hi', style });
  assert.strictEqual(ok.text, 'hi');
  assert.strictEqual(ok.style.fontSize, 22);
  assert.strictEqual(P.editorInit({ text: 'x'.repeat(2001), style }), null);
  assert.strictEqual(P.editorInit({ text: 'hi', style: { ...style, color: 'red;background:url(x)' } }), null);
  assert.strictEqual(P.editorInit({ text: 'hi', style: { ...style, bg: 'url(x)' } }), null);
  assert.strictEqual(P.editorInit({ text: 'hi', style: { ...style, fontSize: 9999 } }), null);
  assert.strictEqual(P.editorInit({ text: 'hi', style: { ...style, fontFamily: 'a;}</style>' } }), null);
  assert.strictEqual(P.editorInit({ text: 'hi', style: { ...style, padding: '1px;color:red' } }), null);
  assert.strictEqual(P.editorInit({ text: 'hi', style: { ...style, fontWeight: 900 } }), null);
  assert.strictEqual(P.editorInit({ text: 5, style }), null);
  assert.strictEqual(P.editorInit({ text: 'hi' }), null);
  assert.strictEqual(P.editorInit(null), null);
});

test('the page script can only focus the editor or hand it typed keys', () => {
  assert.deepStrictEqual(P.toEditor({ type: 'focus' }), { type: 'focus' });
  assert.deepStrictEqual(P.toEditor({ type: 'insert', text: 'abc' }), { type: 'insert', text: 'abc' });
  assert.strictEqual(P.toEditor({ type: 'insert', text: 'x'.repeat(2001) }), null);
  assert.strictEqual(P.toEditor({ type: 'insert', text: 1 }), null);
  assert.strictEqual(P.toEditor({ type: 'done' }), null);
  assert.strictEqual(P.toEditor('focus'), null);
});
