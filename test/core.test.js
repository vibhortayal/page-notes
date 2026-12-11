const test = require('node:test');
const assert = require('node:assert');
const C = require('../lib/core.js');

test('page and site keys drop query and hash', () => {
  assert.equal(C.pageKey('https://a.com/x/y/?q=1#h'), 'pn:page:https://a.com/x/y');
  assert.equal(C.pageKey('https://a.com/'), 'pn:page:https://a.com/');
  assert.equal(C.siteKey('https://a.com/x?y'), 'pn:site:https://a.com');
});

test('share base url strips risky query params only', () => {
  assert.deepEqual(C.shareBaseUrl('https://a.com/p?id=3#x').url, 'https://a.com/p?id=3');
  const r = C.shareBaseUrl('https://a.com/p?id=3&token=abc');
  assert.equal(r.url, 'https://a.com/p');
  assert.equal(r.strippedQuery, true);
});

test('sensitive hosts', () => {
  assert.equal(C.isSensitiveHost('https://mail.google.com/mail'), true);
  assert.equal(C.isSensitiveHost('http://example.com'), true);
  assert.equal(C.isSensitiveHost('https://example.com'), false);
  assert.equal(C.isSensitiveHost('https://www.chase-bank.com'), true);
});

test('giphy links normalise, others refused', () => {
  assert.equal(C.giphyMediaUrl('https://giphy.com/gifs/mind-blown-xT0xeJpnrWC4XWblEk'), 'https://media.giphy.com/media/xT0xeJpnrWC4XWblEk/giphy.gif');
  assert.equal(C.giphyMediaUrl('https://media2.giphy.com/media/v1.Y2lk/abc123/giphy.gif?cid=x'), 'https://media.giphy.com/media/abc123/giphy.gif');
  assert.equal(C.giphyMediaUrl('https://i.giphy.com/abc123.gif'), 'https://media.giphy.com/media/abc123/giphy.gif');
  assert.equal(C.giphyMediaUrl('https://evil.com/giphy.gif'), null);
  assert.equal(C.giphyMediaUrl('http://giphy.com/gifs/x-abc'), null);
});

const GIF_URL = 'https://media.giphy.com/media/xT0xeJpnrWC4XWblEk/giphy.gif';

test('pasting: every form of a GIPHY GIF link finds the same GIF', () => {
  const forms = {
    'page link': 'https://giphy.com/gifs/mind-blown-xT0xeJpnrWC4XWblEk',
    'www and a trailing slash': 'https://www.giphy.com/gifs/mind-blown-xT0xeJpnrWC4XWblEk/',
    'only the id': 'https://giphy.com/gifs/xT0xeJpnrWC4XWblEk',
    '/fullscreen': 'https://giphy.com/gifs/mind-blown-xT0xeJpnrWC4XWblEk/fullscreen',
    '/tile': 'https://giphy.com/gifs/mind-blown-xT0xeJpnrWC4XWblEk/tile',
    'id and /fullscreen': 'https://giphy.com/gifs/xT0xeJpnrWC4XWblEk/fullscreen',
    'a sticker page': 'https://giphy.com/stickers/thank-you-xT0xeJpnrWC4XWblEk',
    'the embed address': 'https://giphy.com/embed/xT0xeJpnrWC4XWblEk',
    'the embed address with a slash': 'https://giphy.com/embed/xT0xeJpnrWC4XWblEk/',
    'a media address': 'https://media.giphy.com/media/xT0xeJpnrWC4XWblEk/giphy.gif',
    'a media address on another server, with a query': 'https://media3.giphy.com/media/xT0xeJpnrWC4XWblEk/200w.gif?cid=abc&rid=200w.gif',
    'a media address with the version part': 'https://media2.giphy.com/media/v1.Y2lkPTc5MGI3NjEx/xT0xeJpnrWC4XWblEk/giphy.gif',
    'the i. address': 'https://i.giphy.com/xT0xeJpnrWC4XWblEk.gif',
    'a link with a query and a hash': 'https://giphy.com/gifs/mind-blown-xT0xeJpnrWC4XWblEk?utm_source=x#top',
    'spaces around it': '   https://giphy.com/gifs/mind-blown-xT0xeJpnrWC4XWblEk \n',
    'text before and after': 'ok this one is perfect https://giphy.com/gifs/mind-blown-xT0xeJpnrWC4XWblEk lol',
    'a sentence ending the link with a full stop': 'Look: https://giphy.com/gifs/mind-blown-xT0xeJpnrWC4XWblEk.',
    'the link in brackets': 'see (https://giphy.com/gifs/mind-blown-xT0xeJpnrWC4XWblEk) now',
    'on a new line after text': 'My favourite\nhttps://giphy.com/gifs/mind-blown-xT0xeJpnrWC4XWblEk\nthanks',
    'embed code (iframe and link)': '<iframe src="https://giphy.com/embed/xT0xeJpnrWC4XWblEk" width="480" height="270" frameBorder="0" class="giphy-embed" allowFullScreen></iframe><p><a href="https://giphy.com/gifs/mind-blown-xT0xeJpnrWC4XWblEk">via GIPHY</a></p>',
    'embed code (iframe only)': '<iframe src="https://giphy.com/embed/xT0xeJpnrWC4XWblEk" width="480"></iframe>',
    'an img tag': '<img src="https://media.giphy.com/media/xT0xeJpnrWC4XWblEk/giphy.gif" alt="x">',
    'markdown': '![mind blown](https://media.giphy.com/media/xT0xeJpnrWC4XWblEk/giphy.gif)'
  };
  Object.entries(forms).forEach(([name, text]) => {
    assert.deepEqual(C.parseGiphyInput(text), { url: GIF_URL }, name);
    assert.equal(C.giphyMediaUrl(text), GIF_URL, name);
  });
});

test('pasting: the first GIF wins when there are several, and a non-GIPHY link before it is skipped', () => {
  assert.equal(C.giphyMediaUrl('https://example.com/x https://giphy.com/gifs/a-aaaa1111 and https://giphy.com/gifs/b-bbbb2222'), 'https://media.giphy.com/media/aaaa1111/giphy.gif');
});

test('pasting: short links, clips and everything else give a reason, never a URL', () => {
  assert.deepEqual(C.parseGiphyInput('https://gph.is/g/abc123'), { error: 'short' });
  assert.deepEqual(C.parseGiphyInput('https://gph.is/2xyz'), { error: 'short' });
  assert.deepEqual(C.parseGiphyInput('see https://gph.is/g/abc123 here'), { error: 'short' });
  assert.deepEqual(C.parseGiphyInput('https://giphy.com/clips/some-clip-title-aBc123XyZ'), { error: 'clip' });
  assert.deepEqual(C.parseGiphyInput('https://www.giphy.com/clips/creator-aBc123XyZ'), { error: 'clip' });
  assert.deepEqual(C.parseGiphyInput(''), { error: 'empty' });
  assert.deepEqual(C.parseGiphyInput('   \n  '), { error: 'empty' });
  assert.deepEqual(C.parseGiphyInput(null), { error: 'empty' });
  [
    'hello', 'giphy.com/gifs/x-abc123', 'http://giphy.com/gifs/x-abc123', 'https://giphy.com/', 'https://giphy.com/search/cats',
    'https://giphy.com/channel/someone', 'https://evil.com/giphy.gif', 'https://evil.com/?u=https://giphy.com/gifs/x-abc123',
    'https://giphy.com.evil.com/gifs/x-abc123', 'https://notgiphy.com/gifs/x-abc123', 'https://media.giphy.com.evil.com/media/abc123/giphy.gif',
    'javascript:alert(1)', 'data:text/html,<b>hi</b>', 'https://giphy.com/gifs/', 'https://tenor.com/view/x-gif-123'
  ].forEach((t) => {
    const r = C.parseGiphyInput(t);
    assert.equal(r.url, undefined, t);
    assert.equal(r.error, 'other', t);
    assert.equal(C.giphyMediaUrl(t), null, t);
  });
});

test('pasting: a result is always an address isGiphyMedia accepts', () => {
  ['https://giphy.com/gifs/mind-blown-xT0xeJpnrWC4XWblEk', 'https://i.giphy.com/abc123.webp', '<iframe src="https://giphy.com/embed/abc123"></iframe>'].forEach((t) => assert.ok(C.isGiphyMedia(C.giphyMediaUrl(t)), t));
});

test('simplify keeps ends and drops collinear points', () => {
  const pts = []; for (let i = 0; i <= 100; i++) pts.push([i, i]);
  const s = C.simplify(pts, 0.5);
  assert.deepEqual(s, [[0, 0], [100, 100]]);
});

test('distance helpers', () => {
  assert.equal(C.distToSegment([0, 5], [-10, 0], [10, 0]), 5);
  assert.equal(C.distToPolyline([5, 5], [[0, 0], [10, 0], [10, 10]]), 5);
});

test('share round trip keeps notes and is small', async () => {
  const pts = []; for (let i = 0; i < 300; i++) pts.push([i, Math.sin(i / 10) * 20]);
  const notes = [
    { id: '1', type: 'stroke', tool: 'pen', color: '#e5484d', width: 4, pts, anchor: { sel: 'main > p:nth-of-type(2)', quote: 'Greenland', ox: 10, oy: 400 } },
    { id: '2', type: 'sticky', text: 'Ask the room', bg: '#ffe58a', x: 5, y: 6, w: 200, h: 140, anchor: { sel: '#intro', quote: '', ox: 0, oy: 0 } },
    { id: '3', type: 'emoji', ch: '\u{1F30D}', x: 1, y: 2, size: 64, anchor: { sel: '', quote: '', ox: 0, oy: 0 } },
    { id: '4', type: 'gif', url: 'https://media.giphy.com/media/abc123/giphy.gif', x: 1, y: 2, w: 200, h: 150, anchor: { sel: '', quote: '', ox: 0, oy: 0 } },
    { id: '5', type: 'arrow', a: [0, 0], b: [50, 60], color: '#2f5bea', width: 4, anchor: { sel: '', quote: '', ox: 0, oy: 0 } }
  ];
  const data = await C.encodeShare(notes, 'https://a.com/p');
  assert.ok(data.startsWith('pn='));
  assert.ok(data.length < 3000, 'link too long: ' + data.length);
  const back = await C.decodeShare(C.shareDataFromHash('#' + data));
  assert.equal(back.url, 'https://a.com/p');
  assert.equal(back.notes.length, 5);
  assert.equal(back.notes[1].text, 'Ask the room');
  assert.equal(back.notes[2].ch, '\u{1F30D}');
  assert.equal(back.notes[0].anchor.sel, 'main > p:nth-of-type(2)');
});

test('untrusted notes are cleaned', () => {
  const out = C.sanitizeNotes([
    { t: 'gif', url: 'https://tracker.example/pixel.gif', x: 1, y: 1 },
    { t: 'script', x: 1, y: 1 },
    { t: 'text', text: '<img src=x onerror=alert(1)>', color: 'red;background:url(x)', x: 1, y: 2 },
    { t: 'sticky', x: 'NaN', y: 2 },
    { t: 'stroke', p: [[1, 2], ['a', 3], [4, 5]], color: '#123456', width: 1e9 },
    { t: 'text', x: 1, y: 1, k: { s: 'div</style><script>', q: 'x', x: 1, y: 2 } }
  ]);
  assert.equal(out.length, 3);
  assert.equal(out[0].type, 'text');
  assert.equal(out[0].color, '#1b1b1f');
  assert.equal(out[0].text, '<img src=x onerror=alert(1)>');
  assert.deepEqual(out[1].pts, [[1, 2], [4, 5]]);
  assert.equal(out[1].width, 4);
  assert.equal(out[2].anchor.sel, '');
});

test('decode refuses junk', async () => {
  await assert.rejects(C.decodeShare('not valid!'));
  await assert.rejects(C.decodeShare('AAAA'));
});

test('sameNotes ignores key order, as Chrome storage sorts keys', () => {
  const a = [{ id: '1', type: 'sticky', text: '', x: 1.5, anchor: { sel: '#a', quote: 'q', ox: 0, oy: 2 } }];
  const b = [{ anchor: { oy: 2, ox: 0, quote: 'q', sel: '#a' }, id: '1', text: '', type: 'sticky', x: 1.5 }];
  assert.ok(C.sameNotes(a, b));
  assert.ok(!C.sameNotes(a, [{ ...b[0], text: 'x' }]));
  assert.ok(C.sameNotes(undefined, []));
});

test('a share link written by v0.2 (payload version 1) still opens', async () => {
  // Made with the v0.2 code from the two sticky and stroke notes in test/fixtures/v0.2-storage.json. Share links carry v: 1 and must keep working.
  const link = 'pn=TU_LboMwEPwVa3t1inml1Ncqx956QxxcsgEKwY69NESIf-_SpFJPOzMa7cws8A06ljCBhpbIBR1FbtwRBnrG2ZzdgJHx1NUDgoQRdLkAsTew1N9YIpw3_tZi3QtquyBMY7oxEBMUh8tkBnHgD604G8f-z4bdT6cT5oVhOoMuJNxA7_YSrqATpSS0XCnj24NeIGx-F7P3wuiDn76jrw1ZL5y3X1hTZ0fRIzqOHpsBgyA_oRTBitB27hGiflPi1_26yr8J3vbbKrJ2YO5wZFLbwfotEvOsyI6sXLsjcaNMguP5ZZwomSpVyTJ-iWWabihROaOiqv51fhS-x9_T1bpW6w8';
  const back = await C.decodeShare(C.shareDataFromHash('#' + link));
  assert.equal(back.url, 'https://pn-test.example/article');
  assert.deepEqual(back.notes.map((n) => n.type), ['sticky', 'stroke']);
  assert.equal(back.notes[0].text, 'Check this against the Equal Earth map');
});

test('shortHost: cuts long host names with an ellipsis, leaves short ones alone', () => {
  assert.strictEqual(C.shortHost('mail.google.com'), 'mail.google.com');
  assert.strictEqual(C.shortHost('a'.repeat(24)), 'a'.repeat(24));
  assert.strictEqual(C.shortHost('a'.repeat(25)), 'a'.repeat(24) + '…');
  assert.strictEqual(C.shortHost('subdomain.of.a.rather-long.example.org'), 'subdomain.of.a.rather-lo…');
  assert.strictEqual(C.shortHost(''), '');
  assert.strictEqual(C.shortHost(undefined), '');
});
