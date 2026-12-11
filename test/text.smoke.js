// jsdom checks of page text capture (modules.js) and of the "delete the text kept so far?" question on the settings page and side panel.
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require(process.env.JSDOM_PATH || 'jsdom');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const src = ['lib/log.js', 'lib/core.js', 'lib/modcore.js', 'lib/textcore.js', 'modules.js'].map(read);
let fails = 0;
const check = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fails++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function env(url, body, opts) {
  opts = opts || {};
  const dom = new JSDOM(`<!doctype html><html><head><title>Slow travel</title></head><body>${body}</body></html>`, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, sent = [], store = { modules: opts.modules || { rhText: true } };
  w.chrome = {
    extension: { inIncognitoContext: !!opts.incognito },
    runtime: { sendMessage: async (m) => { sent.push(m); return { ok: true }; } },
    storage: { onChanged: { addListener() {} }, local: { get: async (k) => { const o = {}; [].concat(k).forEach((x) => { if (x in store) o[x] = store[x]; }); return o; }, set: async () => {} } }
  };
  const realST = w.setTimeout.bind(w);
  w.setTimeout = (f, ms) => realST(f, ms === 3000 ? 40 : ms);
  w.self = w;
  src.forEach((s) => w.eval(s));
  return { w, sent };
}
const words = (n) => Array.from({ length: n }, (_, i) => 'word' + i).join(' ');

(async () => {
  let e = env('https://blog.example.com/slow', `<nav>Home About Contact</nav><article><h1>Slow travel</h1><p>The Mercator projection keeps angles true.</p><p>Second paragraph here.</p><aside>Related stuff</aside><div aria-hidden="true">hidden bit</div><script>var x=1</script></article><footer>Copyright</footer>`);
  await wait(120);
  check('article: one message with the article text only', e.sent.length === 1 && e.sent[0].type === 'rh-text' && /Mercator projection/.test(e.sent[0].text) && !/Home About|Related|Copyright|hidden bit|var x/.test(e.sent[0].text));
  check('article: paragraphs on separate lines, address and title sent', /true\.\nSecond/.test(e.sent[0].text) && e.sent[0].url === 'https://blog.example.com/slow' && e.sent[0].title === 'Slow travel');

  e = env('https://blog.example.com/menus', `<nav>${'<a>Menu item</a> '.repeat(200)}</nav><header>Site header</header><div id="wrap"><p>${words(40)} the real reading is here in this long paragraph.</p><p>${words(30)} and more of the reading continues here.</p></div><div id="side"><p>short</p></div><footer>${'<a>Foot</a>'.repeat(50)}</footer>`);
  await wait(120);
  check('heavy menus: no main or article, the densest block is read, menus are not', e.sent.length === 1 && /real reading/.test(e.sent[0].text) && !/Menu item|Site header|Foot/.test(e.sent[0].text));

  e = env('https://blog.example.com/late', '<main id="m"><p>Early words that stay.</p></main>');
  e.w.setTimeout(() => { const p = e.w.document.createElement('p'); p.textContent = 'Late words that arrived after load.'; e.w.document.getElementById('m').appendChild(p); }, 10);
  await wait(120);
  check('late text added before the capture is included', e.sent.length === 1 && /Early words/.test(e.sent[0].text) && /Late words/.test(e.sent[0].text));

  e = env('https://blog.example.com/login-ish', '<article><p>Some words that would be kept normally here.</p></article><input type="password" value="hunter2">');
  await wait(120);
  check('a page with a password field is skipped', e.sent.length === 0);

  e = env('https://blog.example.com/x', '<article><p>Words enough to be kept in a page.</p></article>', { incognito: true });
  await wait(120);
  check('private window: skipped', e.sent.length === 0);
  e = env('http://blog.example.com/x', '<article><p>Words enough to be kept in a page.</p></article>');
  await wait(120);
  check('not https: skipped', e.sent.length === 0);
  e = env('https://www.mybank.com/x', '<article><p>Words enough to be kept in a page.</p></article>');
  await wait(120);
  check('bank: skipped', e.sent.length === 0);
  e = env('https://blog.example.com/off', '<article><p>Words enough to be kept in a page.</p></article>', { modules: { paste: true } });
  await wait(120);
  check('page text off: nothing sent', e.sent.length === 0);

  e = env('https://blog.example.com/huge', `<article>${Array.from({ length: 300 }, (_, i) => `<p>${'abcdefghi '.repeat(100)}${i}</p>`).join('')}</article>`);
  await wait(250);
  check('300 KB page is cut to 100 KB', e.sent.length === 1 && e.sent[0].text.length === 102400);

  e = env('https://blog.example.com/html', '<article><p>&lt;img src=x onerror=alert(1)&gt; and &lt;b&gt;bold&lt;/b&gt; shown as text</p></article>');
  await wait(120);
  check('HTML shown on a page stays text', e.sent.length === 1 && e.sent[0].text.includes('<img src=x onerror=alert(1)> and <b>bold</b>'));

  /* The question when the tick box is turned off, on the settings page and the side panel. */
  for (const page of ['options.html', 'rabbit.html']) {
    for (const answer of [true, false]) {
      const errors = [], vc = new VirtualConsole();
      vc.on('jsdomError', (x) => errors.push(String(x.message || x)));
      const html = read(page).replace(/<script src="([^"]+)"><\/script>/g, '');
      const dom = new JSDOM(html, { url: 'chrome-extension://x/' + page, runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
      const w = dom.window, local = { modules: { rabbit: true, rhText: true }, 'rh:graph': { nodes: [] } };
      const area = (o) => ({ get: async (k) => { if (k === null) return JSON.parse(JSON.stringify(o)); const r = {}; [].concat(k).forEach((x) => { if (x in o) r[x] = JSON.parse(JSON.stringify(o[x])); }); return r; }, set: async (x) => Object.assign(o, JSON.parse(JSON.stringify(x))), remove: async (ks) => [].concat(ks).forEach((k) => delete o[k]) });
      let cleared = 0, asked = [], removedPerm = 0;
      w.chrome = {
        storage: { local: area(local), session: area({}), onChanged: { addListener() {} } },
        permissions: { contains: async () => true, request: async () => true, remove: async () => { removedPerm++; return true; }, getAll: async () => ({}) },
        tabs: { query: async () => [], onActivated: { addListener() {} } },
        runtime: { getManifest: () => ({ version: '0.4.0' }) }
      };
      w.confirm = (q) => { asked.push(q); return answer; };
      w.self = w;
      const scripts = [...read(page).matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
      scripts.forEach((s) => w.eval(read(s)));
      w.PageNotesTextStore.shared = { clear: async () => { cleared++; }, stats: async () => ({}), getMany: async () => [], all: async () => [] };
      await wait(80);
      const box = w.document.getElementById('rhText');
      check(page + ': box shows on', box.checked);
      box.checked = false; box.dispatchEvent(new w.Event('change'));
      await wait(80);
      check(page + ' answer ' + (answer ? 'yes' : 'no') + ': asked once', asked.length === 1 && asked[0] === 'Also delete the text kept so far?');
      check(page + ' answer ' + (answer ? 'yes' : 'no') + ': text store ' + (answer ? 'cleared' : 'kept'), cleared === (answer ? 1 : 0));
      check(page + ' answer ' + (answer ? 'yes' : 'no') + ': module off either way', local.modules.rhText === false && local.modules.rabbit === true);
      check(page + ': no script errors', !errors.length || console.log(errors));
      if (page === 'options.html') check('options: site access given back when nothing else needs it', removedPerm === 1);
    }
  }

  console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
