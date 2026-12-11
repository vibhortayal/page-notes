// Loads each extension page in jsdom with a fake chrome and sample data, and checks it renders without errors.
const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require(process.env.JSDOM_PATH || 'jsdom');
const ROOT = path.join(__dirname, '..');
const DAY = 864e5, now = Date.now();
let fails = 0;
const check = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fails++; };

const sample = {
  modules: { rabbit: true, paste: true, capsule: true },
  'pn:page:https://blog.example.com/a': [{ id: '1', type: 'emoji', ch: '🔥', x: 0, y: 0, size: 64, anchor: { sel: '', quote: '', ox: 0, oy: 0 } }],
  'pm:a1': { id: 'a1', t: now - 1000, type: 'text', text: 'Greenland looks as big as Africa', pinned: false, page: { url: 'https://blog.example.com/a', title: 'Why maps lie' } },
  'pm:a2': { id: 'a2', t: now - 2000, type: 'link', text: 'javascript:alert(1)', pinned: true, page: { url: 'javascript:alert(2)', title: '<b>x</b>' } },
  'pm:a3': { id: 'a3', t: now - 3000, type: 'text', text: 'Mercator keeps angles', pinned: false, page: { url: 'https://blog.example.com/b', title: 'Projections' } },
  'pm:a4': { id: 'a4', t: now - 4000, type: 'text', text: 'Copied on the trail', pinned: false, page: { url: 'https://wiki.example/a', title: 'A' } },
  'pm:a6': { id: 'a6', t: now - 5 * DAY, type: 'text', text: 'A lone copy', pinned: false, page: { url: 'https://lone.example/x', title: 'Lone' } },
  'pm:a5': { id: 'a5', t: now - 3500, type: 'text', text: 'Also on the trail', pinned: false, page: { url: 'https://video.example/', title: 'Video' } },
  'tc:c1': { id: 'c1', url: 'https://shop.example/desk', title: 'Standing desks guide', note: 'check prices', savedAt: now - 180 * DAY, dueAt: now - 1000, snap: 'data:image/jpeg;base64,AAAA' },
  'rh:graph': { nodes: [{ id: 'n1', url: 'https://news.example/', title: 'News', t: now - 6e5, parent: null, tab: 5 }, { id: 'n2', url: 'https://wiki.example/a', title: 'A', t: now - 5e5, parent: 'n1', tab: 5 }, { id: 'n3', url: 'https://wiki.example/b', title: 'B', t: now - 4e5, parent: 'n1', tab: 6 }, { id: 'n4', url: 'https://video.example/', title: 'Video', t: now - 3e5, parent: 'n2', tab: 5 }] }
};

function load(page, query, opts) {
  opts = opts || {};
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errors.push(String(e && e.message || e)));
  vc.on('error', (e) => errors.push(String(e)));
  const html = fs.readFileSync(path.join(ROOT, page), 'utf8').replace(/<script src="([^"]+)"><\/script>/g, '');
  const dom = new JSDOM(html, { url: 'chrome-extension://x/' + page + (query || ''), runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window, store = JSON.parse(JSON.stringify(opts.store || sample)), session = { 'rh:tabs': { 5: 'n4' } };
  const area = (o) => ({ get: async (k) => { if (k === null) return JSON.parse(JSON.stringify(o)); const r = {}; [].concat(k).forEach((x) => { if (x in o) r[x] = JSON.parse(JSON.stringify(o[x])); }); return r; }, set: async (x) => Object.assign(o, x), remove: async (ks) => [].concat(ks).forEach((k) => delete o[k]) });
  w.chrome = {
    storage: { local: area(store), session: area(session), onChanged: { addListener(f) { (w.__changed = w.__changed || []).push(f); } } },
    permissions: { contains: async () => true, request: async () => true },
    tabs: { query: async () => [{ id: 5, windowId: 1, url: 'https://blog.example.com/a', title: 'A' }], create: (o) => { (w.__opened = w.__opened || []).push(o.url); }, update() {}, onActivated: { addListener() {} } },
    runtime: { sendMessage: async () => ({ ok: true }), openOptionsPage() {}, getURL: (x) => 'chrome-extension://x/' + x },
    sidePanel: { open: async () => {} }, alarms: { clear() {} }
  };
  w.confirm = () => true;
  if (opts.ai) w.LanguageModel = opts.ai;
  w.navigator.clipboard = { writeText: async () => {} };
  const scripts = [...fs.readFileSync(path.join(ROOT, page), 'utf8').matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  try { scripts.forEach((s) => w.eval(fs.readFileSync(path.join(ROOT, s), 'utf8'))); } catch (e) { errors.push(String(e)); }
  return { w, errors, store };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  let p = load('popup.html'); await wait(100);
  check('popup: no errors', !p.errors.length || console.log(p.errors));
  check('popup: counts notes here', p.w.document.getElementById('here').textContent === '1');
  check('popup: modules ticked', p.w.document.getElementById('m-paste').checked);

  const D = () => p.w.document;
  const navText = () => D().querySelector('nav').textContent;
  const click = (x) => x.dispatchEvent(new p.w.MouseEvent('click', { bubbles: true }));
  const enter = (x, v) => { x.value = v; x.dispatchEvent(new p.w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); };
  const navBtn = (text) => [...D().querySelectorAll('nav .v')].find((b) => b.firstChild && b.firstChild.textContent === text);

  p = load('paste.html'); await wait(150);
  check('paste: no errors', !p.errors.length || console.log(p.errors));
  check('paste: same-site copies get a Sites section', !!navBtn('blog.example.com') && /Sites/.test(navText()));
  check('paste: copies from one rabbit-hole trail get one section', !!navBtn('Rabbit hole: News') && /Rabbit holes/.test(navText()));
  check('paste: places are saved on the copies', p.store['pm:a4'].sec && p.store['pm:a4'].sec === p.store['pm:a5'].sec && p.store['pm:a1'].sec === p.store['pm:a3'].sec);
  check('paste: notebooks saved', p.store['pm:org'] && p.store['pm:org'].notebooks.length === 2);
  check('paste: lone copies wait in the Inbox', D().getElementById('c-inbox').textContent === '2');
  check('paste: AI not in this Chrome is said plainly', /not available/.test(D().getElementById('aiState').textContent));
  click(navBtn('blog.example.com')); await wait(20);
  check('paste: a section shows pages with their copies', D().querySelectorAll('.page').length === 2 && D().querySelectorAll('.page .item').length === 2);
  check('paste: bad source link neutralised', [...D().querySelectorAll('a')].every((a) => !/^javascript:/i.test(a.getAttribute('href') || '')));
  check('paste: titles stay text', !D().querySelector('.item b, .page b'));
  click(navBtn('Rabbit hole: News')); await wait(20);
  const mapBtn = [...D().querySelectorAll('#head button')].find((b) => b.textContent === 'Open trail map');
  click(mapBtn); await wait(10);
  check('paste: trail section opens its map', (p.w.__opened || []).some((u) => /rabbit\.html\?root=n1$/.test(u)));
  D().getElementById('q').value = 'greenland'; D().getElementById('q').dispatchEvent(new p.w.Event('input'));
  check('paste: search finds across notebooks and says where', D().querySelectorAll('.item').length === 1 && /Sites › blog\.example\.com/.test(D().querySelector('.item').textContent));
  D().getElementById('q').value = ''; D().getElementById('q').dispatchEvent(new p.w.Event('input'));
  click(D().getElementById('v-inbox')); await wait(20);
  const sel = D().querySelector('.item[data-id="a6"] select');
  sel.value = [...sel.options].find((o) => o.textContent === 'blog.example.com').value;
  sel.dispatchEvent(new p.w.Event('change')); await wait(50);
  check('paste: Move to puts the copy in the section', p.store['pm:a6'].sec === p.store['pm:a1'].sec && p.store['pm:a6'].manual === true);
  check('paste: it learns the site rule and says so', p.store['pm:org'].rules.length === 1 && /From now on, copies from lone\.example go there too/.test(D().getElementById('list').textContent) && /lone\.example → blog\.example\.com/.test(D().getElementById('rules').textContent));
  enter(D().getElementById('newNb'), 'Arya'); await wait(30);
  check('paste: make your own notebook', !!navBtn('Arya') && p.store['pm:org'].notebooks.some((n) => n.name === 'Arya' && !n.auto));
  enter(D().querySelector('#head input[aria-label="New section name"]'), 'Ideas'); await wait(30);
  check('paste: make your own section', !!navBtn('Ideas'));
  click([...D().querySelectorAll('#head button')].find((b) => b.textContent === 'Rename')); await wait(5);
  enter(D().querySelector('#head input[aria-label="New name"]'), 'Grocery ideas'); await wait(30);
  check('paste: rename a section', !!navBtn('Grocery ideas'));

  // Chrome's built-in AI, faked: it names topics and notebooks; nothing leaves the page.
  const asked = [];
  const fakeAI = {
    availability: async () => 'available',
    create: async (o) => ({
      system: o.initialPrompts[0].content,
      clone: async function () { return this; },
      prompt: async (text, opt) => {
        asked.push({ text, schema: opt && opt.responseConstraint });
        if (/followed links/.test(text)) return JSON.stringify({ name: 'Map projections' });
        if (/Greenland/.test(text)) return JSON.stringify({ topic: 'Map projections', notebook: 'Learning', sure: true });
        if (/Mercator/.test(text)) return JSON.stringify({ topic: 'map projections', notebook: 'Learning', sure: true });
        return JSON.stringify({ topic: 'Misc', notebook: 'Other', sure: false });
      },
      destroy() {}
    })
  };
  p = load('paste.html', '', { ai: fakeAI }); await wait(300);
  check('paste+AI: no errors', !p.errors.length || console.log(p.errors));
  check('paste+AI: says topics come from built-in AI on this computer', /built-in AI, on this computer/.test(D().getElementById('aiState').textContent));
  check('paste+AI: every prompt asks for JSON with a schema', asked.length >= 3 && asked.every((a) => a.schema && a.schema.type === 'object'));
  check('paste+AI: copies with one topic share a section in the AI notebook', p.store['pm:a1'].via === 'topic' && p.store['pm:a1'].sec === p.store['pm:a3'].sec && !!navBtn('Map projections') && !!navBtn('Learning'));
  check('paste+AI: not-sure copy stays where the rules put it', p.store['pm:a2'].via === 'inbox' && p.store['pm:a2'].aiDone === true);
  check('paste+AI: trail section gets an AI name', !!navBtn('Rabbit hole: Map projections'));
  check('paste+AI: trail copies are not sent to the AI', !asked.some((a) => /Also on the trail|Copied on the trail/.test(a.text)));
  const nAsked = asked.length;
  click(D().getElementById('aiBtn')); await wait(30);
  check('paste+AI: you can turn AI topics off', p.store['pm:ai'] === 'off' && /topics are off/.test(D().getElementById('aiState').textContent) && asked.length === nAsked);

  // The section on screen goes away when the AI moves its copies to a topic (as in the real-Chrome run that failed).
  const two = { modules: { paste: true },
    'pm:s1': { id: 's1', t: now - 2000, type: 'text', text: 'Greenland is huge', page: { url: 'https://one.example/a', title: 'One' } },
    'pm:s2': { id: 's2', t: now - 1000, type: 'text', text: 'Greenland again', page: { url: 'https://two.example/b', title: 'Two' } } };
  p = load('paste.html', '', { store: two, ai: fakeAI }); await wait(300);
  check('paste+AI: no errors when the open section empties', !p.errors.length || console.log(p.errors));
  check('paste+AI: status is final after sorting', /built-in AI, on this computer/.test(D().getElementById('aiState').textContent));
  check('paste+AI: screen moves to a section that exists', !!D().querySelector('#head h2') && p.store['pm:s1'].via === 'topic');

  p = load('capsule.html', '?id=c1'); await wait(100);
  check('capsule: no errors', !p.errors.length || console.log(p.errors));
  check('capsule: shows note and picture', /check prices/.test(p.w.document.body.textContent) && !!p.w.document.querySelector('img'));
  check('capsule: says how long ago', /From 6 months ago/.test(p.w.document.body.textContent));

  p = load('rabbit.html'); await wait(100);
  check('rabbit: no errors', !p.errors.length || console.log(p.errors));
  check('rabbit: path of 3 pages', p.w.document.querySelectorAll('#path li').length === 3);
  check('rabbit: branch point is the news page', /News · branch point/.test(p.w.document.getElementById('path').textContent));

  // A page navigation changes rh:graph and rh:tabs together, and the tab switch fires too: several redraws overlap.
  // Each used to clear the lists before its awaits finished and then fill them, so the path was listed twice or more.
  p = load('rabbit.html'); await wait(100);
  const changed = p.w.__changed || [];
  check('rabbit: the panel listens for storage changes', changed.length > 0);
  for (let i = 0; i < 3; i++) changed.forEach((f) => f({ 'rh:graph': {}, 'rh:tabs': {} }));
  await wait(150);
  check('rabbit: overlapping redraws still list the path once', p.w.document.querySelectorAll('#path li').length === 3);
  check('rabbit: overlapping redraws still draw one map', p.w.document.querySelectorAll('#map svg').length === 1);
  check('rabbit: no errors after overlapping redraws', !p.errors.length || console.log(p.errors));

  console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
