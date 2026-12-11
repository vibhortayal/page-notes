// The GIF starter pack (lib/starter-gifs.js) and the promise that GIF search and the GIPHY key are gone from what ships.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const S = require('../lib/starter-gifs.js');
const C = require('../lib/core.js');

const ROOT = path.join(__dirname, '..');
const REACTIONS = ['Yes', 'No', 'LOL', 'Wow', 'Thanks', 'Facepalm'];

test('the pack has the groups the picker shows, in order, and none is empty', () => {
  assert.deepEqual(S.GROUPS, [...REACTIONS, 'Memes']);
  S.GROUPS.forEach((g) => assert.ok(S.inGroup(g).length >= 5, g + ' has at least 5 GIFs'));
  S.GIFS.forEach((x) => assert.ok(S.GROUPS.includes(x.group), x.id + ' is in a known group'));
  assert.equal(S.GIFS.length, S.GROUPS.reduce((n, g) => n + S.inGroup(g).length, 0), 'every GIF is in exactly one group');
});

test('the pack is about 40 reaction GIFs and about 20 memes', () => {
  const reactions = S.GIFS.filter((x) => REACTIONS.includes(x.group)).length;
  const memes = S.inGroup('Memes').length;
  assert.ok(reactions >= 36 && reactions <= 46, 'reactions: ' + reactions);
  assert.ok(memes >= 18 && memes <= 26, 'memes: ' + memes);
});

test('every entry is just { group, id, title, w, h }: ids, never copies of GIFs', () => {
  S.GIFS.forEach((x) => {
    assert.deepEqual(Object.keys(x).sort(), ['group', 'h', 'id', 'title', 'w'], x.id);
    assert.match(x.id, /^[A-Za-z0-9]{8,30}$/, 'a GIPHY id: ' + x.id);
    assert.ok(typeof x.title === 'string' && x.title.trim() === x.title && x.title.length >= 2 && x.title.length <= 60, 'title: ' + x.title);
    assert.doesNotMatch(x.title, /[<>&"]/, 'plain text title: ' + x.title);
    assert.ok(Number.isInteger(x.w) && x.w === 200, 'w is the 200 pixel version: ' + x.id);
    assert.ok(Number.isInteger(x.h) && x.h >= 40 && x.h <= 600, 'h: ' + x.id + ' ' + x.h);
  });
});

test('ids are unique across the whole pack, and so are titles within a group', () => {
  const ids = S.GIFS.map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate id');
  S.GROUPS.forEach((g) => {
    const t = S.inGroup(g).map((x) => x.title.toLowerCase());
    assert.equal(new Set(t).size, t.length, 'duplicate title in ' + g);
  });
});

test('every id makes the media address a note stores, and that address passes the checks the page script applies', () => {
  S.GIFS.forEach((x) => {
    const url = 'https://media.giphy.com/media/' + x.id + '/giphy.gif';
    assert.ok(C.isGiphyMedia(url), url);
    assert.equal(C.giphyMediaUrl(url), url, 'round trip');
  });
});

test('the pack file holds no addresses and no picture data', () => {
  const src = fs.readFileSync(path.join(ROOT, 'lib', 'starter-gifs.js'), 'utf8');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(code, /https?:|giphy\.com|data:|base64/i);
  assert.ok(src.length < 14000, 'small: ' + src.length);
});

/* ---- GIF search and the GIPHY key are gone from what ships ---- */

const SKIP = new Set(['node_modules', '.git', '.github', 'test', 'docs', 'scripts', '.e2e-build', '.e2e-build-real', 'test-results', 'playwright-report', 'package-lock.json']);
function shipped(dir = ROOT, out = []) {
  for (const name of fs.readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) shipped(full, out);
    else if (/\.(js|html|css|json)$/.test(name)) out.push(full);
  }
  return out;
}
const rel = (f) => path.relative(ROOT, f);

test('nothing that ships names the GIPHY API', () => {
  const files = shipped();
  assert.ok(files.length > 20, 'found the extension files');
  files.forEach((f) => assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /api\.giphy\.com/i, rel(f)));
});

test('the manifest asks for no host permission at install', () => {
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  assert.equal('host_permissions' in m, false);
  assert.deepEqual(m.optional_host_permissions, ['<all_urls>']);
  assert.equal(m.version, '0.5.1');
  assert.equal(m.minimum_chrome_version, '130');
  assert.deepEqual(m.web_accessible_resources, [{ resources: ['picker.html', 'editor.html'], matches: ['<all_urls>'], use_dynamic_url: true }]);
});

test('the key is named only by the migration that deletes it', () => {
  shipped().forEach((f) => {
    const text = fs.readFileSync(f, 'utf8');
    if (rel(f) === path.join('lib', 'migrate.js')) assert.match(text, /giphyKey/);
    else assert.doesNotMatch(text, /giphyKey/, rel(f));
  });
});

test('no code sends or answers a giphy message, and the settings page has no GIPHY section', () => {
  shipped().filter((f) => f.endsWith('.js')).forEach((f) => assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /type:\s*['"]giphy['"]|case\s+['"]giphy['"]/, rel(f)));
  const options = fs.readFileSync(path.join(ROOT, 'options.html'), 'utf8');
  assert.doesNotMatch(options, /giphy|api key/i);
});
