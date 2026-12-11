// Page text search logic (lib/textcore.js): passages, scoring, fragment links, what may be kept, pruning, message checks.
const test = require('node:test');
const assert = require('node:assert');
const T = require('../lib/textcore.js');

const DAY = 864e5, NOW = 1780000000000;
const page = (url, title, passages, t) => ({ url, title, passages, t: t == null ? NOW : t });

test('toPassages: paragraphs become passages, short lines join the next one, long ones split at sentences', () => {
  const long = 'Maps are hard. '.repeat(100).trim(); // 1500 characters
  const out = T.toPassages('Menu\nHome\nMercator keeps angles true, so sailors loved it, but it stretches the poles a great deal.\n\n\n' + long + '\n   \nLast.');
  assert.ok(out[0].startsWith('Menu Home Mercator keeps angles'), 'menu words join the paragraph that follows');
  assert.ok(out.length >= 4);
  out.forEach((p) => assert.ok(p.length <= T.MAX_PASSAGE, 'passage too long: ' + p.length));
  assert.ok(out.every((p) => p === p.trim() && !/\s{2}/.test(p)));
  assert.ok(out.slice(1, -1).every((p) => /\.$/.test(p)), 'cuts fall on sentence ends');
  assert.equal(out[out.length - 1], 'Last.');
  assert.deepEqual(T.toPassages(''), []);
  assert.deepEqual(T.toPassages(' \n \n'), []);
  const noSpaces = T.toPassages('x'.repeat(1500));
  assert.ok(noSpaces.every((p) => p.length <= T.MAX_PASSAGE) && noSpaces.join('').length === 1500, 'one huge word is cut hard, nothing lost');
});

test('tokens and normalize', () => {
  assert.deepEqual(T.tokens('  Hello, WORLD!  hello 42-x '), ['hello', 'world', '42', 'x']);
  assert.deepEqual(T.tokens(''), []);
  assert.deepEqual(T.tokens(null), []);
  assert.equal(T.tokens('a b c d e f g h i j').length, 8, 'at most 8 words');
  assert.equal(T.normalize('  a \n\t b  '), 'a b');
});

test('search: pages with every word first, then the most words, then the newest; title words count extra', () => {
  const pages = [
    page('https://a.example/1', 'Cooking', ['Greenland is huge on a Mercator map.'], NOW - 5 * DAY),            // 2 of 2 words, older
    page('https://a.example/2', 'Travel', ['Mercator projection explained at length.'], NOW),                   // 1 of 2, newest
    page('https://a.example/3', 'Greenland and Mercator', ['Nothing else here.'], NOW - 9 * DAY),               // both, title only
    page('https://a.example/4', 'Notes', ['Greenland has ice.'], NOW - DAY),                                    // 1 of 2
    page('https://a.example/5', 'Unrelated', ['Pasta recipes.'], NOW),                                          // none
    page('https://a.example/6', 'Greenland trip', ['Greenland is cold.'], NOW - 3 * DAY),                       // 1 of 2, word in title
    page('https://a.example/7', 'Maps', ['Mercator and Greenland both appear, and the newest page has both.'], NOW) // both, newest
  ];
  const r = T.search(pages, 'greenland mercator');
  assert.deepEqual(r.map((x) => x.url.slice(-1)), ['3', '7', '1', '6', '2', '4']);
  assert.ok(r[0].all && r[1].all && r[2].all && !r[3].all);
  assert.equal(T.search(pages, 'pasta').length, 1);
  assert.equal(r.find((x) => x.url.endsWith('/5')), undefined, 'a page with no word is not a result');
});

test('search: ties on words go to the title match, then to the newest page', () => {
  const pages = [
    page('https://a.example/old', 'x', ['alpha here'], NOW - 3 * DAY),
    page('https://a.example/new', 'x', ['alpha here too'], NOW),
    page('https://a.example/title', 'alpha', ['nothing'], NOW - 9 * DAY)
  ];
  assert.deepEqual(T.search(pages, 'alpha').map((x) => x.url.split('/').pop()), ['title', 'new', 'old']);
});

test('search: best passage, trail filter, limit, prefix words, case', () => {
  const pages = [
    page('https://a.example/1', 'T', ['nothing', 'The Mercator projection keeps ANGLES true.', 'angles only'], NOW),
    page('https://a.example/2', 'T', ['angles everywhere'], NOW - 1)
  ];
  const r = T.search(pages, 'mercator angles');
  assert.equal(r[0].passage, 'The Mercator projection keeps ANGLES true.', 'the passage with the most words');
  assert.deepEqual(T.search(pages, 'angles', { trailUrls: ['https://a.example/2'] }).map((x) => x.url), ['https://a.example/2']);
  assert.deepEqual(T.search(pages, 'angles', { trailUrls: new Set() }), []);
  assert.equal(T.search(pages, 'angles', { limit: 1 }).length, 1);
  assert.equal(T.search(pages, 'merc').length, 1, 'a word start finds the page as you type');
  assert.deepEqual(T.search(pages, '   '), []);
  assert.equal(T.search([page('u', 'Only a title', [])], 'title')[0].passage, '', 'title-only match has no passage');
});

test('snippet, highlightParts and bestSentence never produce markup, only text pieces', () => {
  const text = 'Intro. '.repeat(40) + 'The <b>Mercator</b> projection keeps angles true. ' + 'Outro. '.repeat(40);
  const sn = T.snippet(text, ['mercator'], 200);
  assert.ok(sn.length <= 204 && sn.includes('Mercator') && sn.startsWith('…'));
  const parts = T.highlightParts('The <b>Mercator</b> map and a mercator', ['mercator']);
  assert.equal(parts.map((p) => p.text).join(''), 'The <b>Mercator</b> map and a mercator', 'pieces rebuild the text exactly');
  assert.deepEqual(parts.filter((p) => p.hit).map((p) => p.text), ['Mercator', 'mercator']);
  assert.equal(T.bestSentence('Cats purr. Greenland is huge on a Mercator map. Dogs bark.', ['greenland', 'mercator']), 'Greenland is huge on a Mercator map.');
});

test('fragmentUrl: text directive, commas dashes and ampersands encoded, existing hash kept', () => {
  const u = 'https://a.example/p?x=1';
  assert.equal(T.fragmentUrl(u, 'Short, sweet - and a&b'), u + '#:~:text=Short%2C%20sweet%20%2D%20and%20a%26b');
  const long = T.fragmentUrl(u, 'The Mercator projection keeps angles true, so ship captains loved it');
  assert.equal(long, u + '#:~:text=The%20Mercator%20projection%20keeps,captains%20loved%20it'.replace('captains%20loved%20it', 'ship%20captains%20loved%20it'));
  assert.equal(long.split(',').length, 2, 'only one comma: between start and end');
  assert.equal(T.fragmentUrl('https://a.example/p#sec', 'one two'), 'https://a.example/p#sec:~:text=one%20two');
  assert.equal(T.fragmentUrl('https://a.example/p#sec:~:text=old', 'one two'), 'https://a.example/p#sec:~:text=one%20two');
  assert.equal(T.fragmentUrl(u, '   '), u, 'no sentence, no directive');
});

test('shouldKeep: incognito, http, banks, mail, local, password pages and the never-keep list are skipped', () => {
  const k = (href, ex, inc, pw) => T.shouldKeep(href, ex || [], !!inc, !!pw);
  assert.deepEqual(k('https://blog.example.com/a'), { keep: true, reason: '' });
  assert.equal(k('https://blog.example.com/a', [], true).reason, 'incognito');
  assert.equal(k('http://blog.example.com/a').reason, 'not-https');
  assert.equal(k('not a url').reason, 'not-https');
  assert.equal(k('https://www.mybank.com/accounts').reason, 'blocked');
  assert.equal(k('https://mail.google.com/mail').reason, 'blocked');
  assert.equal(k('https://shop.example/checkout').reason, 'blocked');
  assert.equal(k('https://nas.local/files').reason, 'sensitive');
  assert.equal(k('https://news.example/a', ['news.example']).reason, 'blocked');
  assert.equal(k('https://blog.example.com/a', [], false, true).reason, 'password');
  assert.equal(k('https://blog.example.com/a', [], true, true).reason, 'incognito', 'private window wins');
});

test('pruneRows: drops pages that left the map, then the oldest while over the limit', () => {
  const row = (u, t, n) => ({ url: u, t, passages: ['x'.repeat(n)], title: '' });
  const size = (n) => T.rowBytes(row('https://a/1', 0, n));
  const rows = [row('https://a/1', 5, 100), row('https://a/2', 1, 100), row('https://a/3', 9, 100), row('https://gone/', 7, 100)];
  const onMap = ['https://a/1', 'https://a/2', 'https://a/3'];
  let r = T.pruneRows(rows, onMap, 1e9);
  assert.deepEqual(r.remove, ['https://gone/']);
  assert.equal(r.notOnMap, 1); assert.equal(r.overCap, 0); assert.equal(r.kept, 3);
  r = T.pruneRows(rows, new Set(onMap), size(100) * 2 + 5);
  assert.deepEqual(r.remove, ['https://gone/', 'https://a/2'], 'the oldest of the rest goes');
  assert.equal(r.overCap, 1); assert.equal(r.kept, 2); assert.ok(r.bytes <= size(100) * 2 + 5);
  r = T.pruneRows(rows, onMap, 0);
  assert.equal(r.remove.length, 4); assert.equal(r.kept, 0);
  const light = T.pruneRows([{ url: 'https://a/1', t: 1, bytes: 50 }, { url: 'https://a/2', t: 2, bytes: 50 }], ['https://a/1', 'https://a/2'], 60);
  assert.deepEqual(light.remove, ['https://a/1'], 'light rows from a cursor scan work too');
});

test('validTextMsg: needs a tab, not private, matching address, text within limits', () => {
  const sender = (o) => ({ tab: Object.assign({ id: 1, incognito: false, url: 'https://blog.example.com/a?utm=1#frag' }, o) });
  const msg = (o) => Object.assign({ type: 'rh-text', url: 'https://blog.example.com/a?utm=1', title: 'A', text: 'Some words.' }, o);
  assert.deepEqual(T.validTextMsg(msg(), sender()), { ok: true, reason: '' });
  assert.equal(T.validTextMsg(msg(), {}).reason, 'no-tab');
  assert.equal(T.validTextMsg(msg(), { tab: undefined }).reason, 'no-tab');
  assert.equal(T.validTextMsg(msg(), sender({ incognito: true })).reason, 'incognito');
  assert.equal(T.validTextMsg(msg({ url: 'https://evil.example/a' }), sender()).reason, 'url-mismatch');
  assert.equal(T.validTextMsg(msg({ url: 'https://blog.example.com/b' }), sender()).reason, 'url-mismatch');
  assert.equal(T.validTextMsg(msg(), sender({ url: 'https://evil.example/' })).reason, 'url-mismatch');
  assert.equal(T.validTextMsg(msg(), sender({ url: undefined })).reason, 'tab-url');
  assert.equal(T.validTextMsg(msg({ text: 'x'.repeat(T.MAX_TEXT + 1) }), sender()).reason, 'text-too-long');
  assert.equal(T.validTextMsg(msg({ text: 'x'.repeat(T.MAX_TEXT) }), sender()).ok, true);
  assert.equal(T.validTextMsg(msg({ title: 'x'.repeat(201) }), sender()).reason, 'title-too-long');
  assert.equal(T.validTextMsg(msg({ title: 'x'.repeat(200) }), sender()).ok, true);
  assert.equal(T.validTextMsg(msg({ text: 5 }), sender()).reason, 'bad-fields');
  assert.equal(T.validTextMsg(msg({ title: null }), sender()).reason, 'bad-fields');
  assert.equal(T.validTextMsg(msg({ url: 5 }), sender()).reason, 'bad-fields');
  assert.equal(T.validTextMsg(msg({ text: '   ' }), sender()).reason, 'empty');
  assert.equal(T.validTextMsg(null, sender()).reason, 'no-message');
  // A page whose secret query was stripped for sharing is compared the same way on both sides.
  assert.equal(T.validTextMsg(msg({ url: 'https://blog.example.com/a' }), sender({ url: 'https://blog.example.com/a?token=abc' })).ok, true);
});

test('performance: 3000 pages of 10 KB, a search stays under 400 ms', () => {
  const vocab = Array.from({ length: 4000 }, (_, i) => 'w' + (i * 7919 % 100000).toString(36));
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const pages = [];
  for (let i = 0; i < 3000; i++) {
    const passages = [];
    let size = 0;
    while (size < 10240) {
      let p = '';
      while (p.length < 500) p += vocab[Math.floor(rnd() * vocab.length)] + ' ';
      passages.push(p.trim()); size += p.length;
    }
    pages.push({ url: 'https://p.example/' + i, title: 'Page ' + i, t: NOW - i * 1000, passages });
  }
  pages[2500].passages[3] += ' needle haystack';
  const total = pages.reduce((n, p) => n + p.passages.reduce((m, x) => m + x.length, 0), 0);
  assert.ok(total >= 3000 * 10240);
  const times = [];
  let hits;
  for (let i = 0; i < 3; i++) {
    const t0 = process.hrtime.bigint();
    hits = T.search(pages, 'needle haystack', { limit: 30 });
    times.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  console.log('# search over ' + pages.length + ' pages, ' + (total / 1048576).toFixed(1) + ' MB: ' + times.map((x) => x.toFixed(0) + ' ms').join(', '));
  assert.equal(hits[0].url, 'https://p.example/2500');
  assert.ok(hits[0].all);
  assert.ok(Math.min(...times) < 400, 'search took ' + Math.min(...times).toFixed(0) + ' ms');
  assert.ok(times[0] < 400, 'first (cold) search took ' + times[0].toFixed(0) + ' ms');
});
