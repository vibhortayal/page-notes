// Smoke test: runs lib/log.js + lib/core.js + content.js inside jsdom with stubbed chrome APIs.
const path = require('path');
const fs = require('fs');
const { JSDOM } = require('jsdom');
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const logSrc = fs.readFileSync(path.join(ROOT, 'lib/log.js'), 'utf8');
const core = fs.readFileSync(path.join(ROOT, 'lib/core.js'), 'utf8');
const emoji = fs.readFileSync(path.join(ROOT, 'lib/emoji.js'), 'utf8');
const ports = fs.readFileSync(path.join(ROOT, 'lib/ports.js'), 'utf8');
const content = fs.readFileSync(path.join(ROOT, 'content.js'), 'utf8');
const C = require(path.join(ROOT, 'lib/core.js'));

function makeEnv(url, stored, opts = {}) {
  const dom = new JSDOM(`<!doctype html><html><body><main><h1 id="intro">Why every map lies a little</h1><p>The Mercator projection keeps angles true, so ship captains loved it.</p><p>Every projection picks what to protect.</p></main></body></html>`, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  // Like Chrome: values come back from storage with object keys sorted.
  const sortKeys = (v) => Array.isArray(v) ? v.map(sortKeys) : (v && typeof v === 'object' ? Object.keys(v).sort().reduce((o, k) => { o[k] = sortKeys(v[k]); return o; }, {}) : v);
  const copy = (v) => sortKeys(JSON.parse(JSON.stringify(v)));
  const store = copy(stored || {});
  const sent = [];
  const listeners = [];
  w.chrome = {
    storage: {
      local: {
        get: async (keys) => { const o = {}; (Array.isArray(keys) ? keys : [keys]).forEach((k) => { if (store[k] !== undefined) o[k] = copy(store[k]); }); return o; },
        set: async (o) => { const ch = {}; Object.keys(o).forEach((k) => { ch[k] = { newValue: copy(o[k]) }; store[k] = copy(o[k]); }); listeners.forEach((f) => f(ch, 'local')); },
        remove: async (ks) => { const ch = {}; [].concat(ks).forEach((k) => { if (k in store) { ch[k] = { newValue: undefined }; delete store[k]; } }); if (Object.keys(ch).length) listeners.forEach((f) => f(ch, 'local')); }
      },
      onChanged: { addListener: (f) => listeners.push(f), removeListener: (f) => { const i = listeners.indexOf(f); if (i >= 0) listeners.splice(i, 1); } }
    },
    runtime: { id: 'testid', getURL: (f) => 'chrome-extension://testid/' + f, sendMessage: (m) => { sent.push(m); return Promise.resolve({}); } }
  };
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  w.HTMLCanvasElement.prototype.getContext = () => ctx;
  const orig = w.Element.prototype.attachShadow;
  w.Element.prototype.attachShadow = function () { return orig.call(this, { mode: 'open' }); };
  w.document.elementsFromPoint = () => [w.document.querySelector('p')];
  w.Element.prototype.getBoundingClientRect = function () { return { left: 100, top: this.id === 'intro' ? (opts.introTop || 50) : 200, width: 300, height: 40 }; };
  ['CompressionStream', 'DecompressionStream', 'Response', 'Blob', 'TextEncoder', 'TextDecoder'].forEach((k) => { w[k] = globalThis[k]; });
  w.self = w;
  if (opts.open) w.__pnOpen = true;
  w.eval(logSrc);
  w.eval(core);
  w.eval(emoji);
  w.eval(ports);
  w.eval(content);
  return { w, store, sent, ctx: { logSrc, core, emoji, ports, content } };
}
const tick = (ms = 50) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
function check(name, cond) { console.log((cond ? 'PASS ' : 'FAIL ') + name); if (!cond) fails++; }

(async () => {
  // 1. Saved notes show on return, page + site scopes.
  const pk = C.pageKey('https://blog.example.com/why-maps-lie'), sk = C.siteKey('https://blog.example.com/');
  const stored = {
    [pk]: [{ id: 'a1', type: 'sticky', text: 'Ask the room', bg: '#ffe58a', x: 10, y: 20, w: 200, h: 140, anchor: { sel: '#intro', quote: 'Why every map lies a little', ox: 100, oy: 50 } },
           { id: 'a2', type: 'stroke', tool: 'pen', color: '#e5484d', width: 4, pts: [[0, 0], [10, 10]], anchor: { sel: '', quote: '', ox: 0, oy: 0 } }],
    [sk]: [{ id: 'b1', type: 'emoji', ch: '🌍', size: 64, x: 0, y: 0, anchor: { sel: '', quote: '', ox: 0, oy: 0 } }]
  };
  let env = makeEnv('https://blog.example.com/why-maps-lie?x=1', stored, { introTop: 300 });
  await tick(100);
  let host = env.w.document.querySelector('page-notes-root');
  check('overlay host created when notes exist', !!host);
  const sh = host && host.shadowRoot;
  const sticky = sh && sh.querySelector('.sticky');
  check('sticky note rendered with text', sticky && sticky.textContent.includes('Ask the room'));
  check('sticky follows its anchor (top = 300 + 20)', sticky && sticky.style.top === '320px');
  check('site-wide emoji rendered', sh && sh.querySelector('.emo') && sh.querySelector('.emo').textContent === '🌍');
  check('badge count sent (3)', env.sent.some((m) => m.type === 'count' && m.n === 3));
  check('toolbar hidden when not opened', sh && !sh.querySelector('#bar').classList.contains('open'));

  // 2. Opening via the button.
  env.w.__pnOpen = true; env.w.eval(content); await tick();
  check('toolbar opens on button press', sh.querySelector('#bar').classList.contains('open'));
  env.w.__pnOpen = true; env.w.eval(content); await tick();
  check('second press closes it', !sh.querySelector('#bar').classList.contains('open'));

  // 3. No notes, not opened: does nothing.
  env = makeEnv('https://other.example.com/', {});
  await tick(100);
  check('no DOM added on pages without notes', !env.w.document.querySelector('page-notes-root'));

  // 4. Share link opens with banner, hash removed, hostile text stays text.
  const shareNotes = [
    { type: 'sticky', text: '<img src=x onerror=alert(1)>', bg: '#ffe58a', x: 1, y: 2, w: 200, h: 140, anchor: { sel: '#intro', quote: '', ox: 0, oy: 0 } },
    { type: 'gif', url: 'https://media.giphy.com/media/abc123/giphy.gif', x: 1, y: 2, w: 200, h: 150, anchor: { sel: '', quote: '', ox: 0, oy: 0 } }
  ];
  const data = await C.encodeShare(shareNotes, 'https://blog.example.com/why-maps-lie');
  env = makeEnv('https://blog.example.com/why-maps-lie#' + data, {});
  await tick(150);
  host = env.w.document.querySelector('page-notes-root');
  const sh2 = host && host.shadowRoot;
  check('share banner shows', sh2 && sh2.querySelector('#banner').classList.contains('show'));
  check('banner counts 2 notes', sh2 && /2 shared notes/.test(sh2.querySelector('#banner').textContent));
  check('hash removed from address', env.w.location.hash === '');
  check('hostile text rendered as text, no injected img', sh2 && !sh2.querySelector('.sticky img') && sh2.querySelector('.sticky').textContent.includes('<img'));
  check('shared notes outlined', sh2 && sh2.querySelectorAll('.shared').length === 2);
  check('shared notes not saved until asked', Object.keys(env.store).length === 0);
  const saveBtn = [...sh2.querySelectorAll('#banner button')].find((b) => b.textContent === 'Save to my notes');
  saveBtn.click(); await tick();
  const saved = env.store[C.pageKey('https://blog.example.com/why-maps-lie')];
  check('Save to my notes stores them', Array.isArray(saved) && saved.length === 2);

  // 5. Tool keys and undo.
  env = makeEnv('https://blog.example.com/a', {}, { open: true });
  await tick(100);
  const sh3 = env.w.document.querySelector('page-notes-root').shadowRoot;
  env.w.document.dispatchEvent(new env.w.KeyboardEvent('keydown', { key: 'r', bubbles: true }));
  check('R picks the box tool', sh3.querySelector('[data-tool="rect"]').classList.contains('on'));
  const ink = sh3.querySelector('#ink');
  ink.setPointerCapture = () => {};
  const PE = env.w.PointerEvent || env.w.MouseEvent;
  ink.dispatchEvent(new PE('pointerdown', { clientX: 120, clientY: 210, button: 0, bubbles: true }));
  ink.dispatchEvent(new PE('pointermove', { clientX: 220, clientY: 260, bubbles: true }));
  ink.dispatchEvent(new PE('pointerup', { clientX: 220, clientY: 260, bubbles: true }));
  await tick();
  let notes = env.store[C.pageKey('https://blog.example.com/a')] || [];
  check('drawing a box saves one note anchored to the paragraph', notes.length === 1 && notes[0].type === 'rect' && notes[0].anchor.sel.includes('p:nth-of-type(1)'));
  env.w.document.dispatchEvent(new env.w.KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
  await tick();
  notes = env.store[C.pageKey('https://blog.example.com/a')];
  check('Ctrl+Z undoes it', notes === undefined || notes.length === 0);
  env.w.document.dispatchEvent(new env.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check('Esc closes the toolbar', !sh3.querySelector('#bar').classList.contains('open'));

  // 6. The GIF picker is an extension frame: typed keys never reach this page, and only a checked pick comes back.
  env = makeEnv('https://blog.example.com/g', {}, { open: true });
  await tick(100);
  const sh4 = env.w.document.querySelector('page-notes-root').shadowRoot;
  env.w.document.dispatchEvent(new env.w.KeyboardEvent('keydown', { key: 'g', bubbles: true }));
  const pf = sh4.querySelector('#panel iframe');
  check('G opens the picker as an extension frame', !!pf && /^chrome-extension:\/\/testid\/picker\.html#[A-Za-z0-9_-]{24}$/.test(pf.getAttribute('src')));
  check('the picker panel has a header with a Close button', !!sh4.querySelector('#panel .ph h3') && !!sh4.querySelector('#panel .ph button[aria-label="Close"]'));
  check('no text field of ours is on the page itself', !sh4.querySelector('#panel input'));
  sh4.querySelector('#panel .ph button[aria-label="Close"]').click();
  // The panel and the frame are hidden at once; the frame leaves the document a moment later (not inside the click that closed it).
  const leaving = sh4.querySelector('#panel iframe');
  check('Close hides the panel and the frame at once', !sh4.querySelector('#panel').classList.contains('show') && (!leaving || leaving.style.display === 'none'));
  await tick(120);
  check('Close drops the frame a moment later', !sh4.querySelector('#panel iframe'));

  // 7. Notes: the scope switch says what it does; the list says "all of <host>"; Escape closes the list.
  env = makeEnv('https://blog.example.com/s', {}, { open: true });
  await tick(100);
  const sh5 = env.w.document.querySelector('page-notes-root').shadowRoot;
  const sw5 = sh5.querySelector('[data-scope]');
  check('scope switch reads "Show on: this page"', sw5.textContent === 'Show on: this page');
  sw5.click();
  check('scope switch reads "Show on: all of <host>"', sw5.textContent === 'Show on: all of blog.example.com' && /every page of blog\.example\.com/.test(sw5.title));
  sh5.querySelector('[data-act="list"]').click();
  check('notes list has the shared header and the Clear hint', !!sh5.querySelector('#panel .ph .cls') && /Keeps notes shown on all of blog\.example\.com/.test(sh5.querySelector('#panel').textContent));
  env.w.document.dispatchEvent(new env.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check('Escape closes the notes list first, not the toolbar', !sh5.querySelector('#panel').classList.contains('show') && sh5.querySelector('#bar').classList.contains('open'));

  // 8. A sticky made by a click gets an editor frame over its text; the text comes back over the port and is saved on done.
  env = makeEnv('https://blog.example.com/e', {}, { open: true });
  await tick(100);
  const sh6 = env.w.document.querySelector('page-notes-root').shadowRoot;
  env.w.document.dispatchEvent(new env.w.KeyboardEvent('keydown', { key: 's', bubbles: true }));
  const ink6 = sh6.querySelector('#ink');
  ink6.setPointerCapture = () => {};
  const PE6 = env.w.PointerEvent || env.w.MouseEvent;
  ink6.dispatchEvent(new PE6('pointerdown', { clientX: 300, clientY: 220, button: 0, bubbles: true }));
  ink6.dispatchEvent(new PE6('pointerup', { clientX: 300, clientY: 220, bubbles: true }));
  await tick(20);
  check('a new sticky gets an editor frame', !!sh6.querySelector('iframe.ed') && /editor\.html#/.test(sh6.querySelector('iframe.ed').getAttribute('src')));
  check('the sticky text is hidden under the frame while editing', sh6.querySelector('.sticky').classList.contains('editing'));
  check('our own save does not rebuild the note', sh6.querySelectorAll('.sticky').length === 1);
  // Keys typed before the frame is ready are kept for it, not run as tool shortcuts.
  env.w.document.dispatchEvent(new env.w.KeyboardEvent('keydown', { key: 'p', bubbles: true, cancelable: true }));
  check('a key typed while the frame starts is not a tool shortcut', !sh6.querySelector('[data-tool="pen"]').classList.contains('on'));

  // 9. Another copy of the script on the page (left behind by an extension reload) is told to leave.
  env = makeEnv('https://blog.example.com/t', {}, { open: true });
  await tick(100);
  check('one toolbar host', env.w.document.querySelectorAll('page-notes-root').length === 1);
  const oldHost = env.w.document.querySelector('page-notes-root');
  env.w.__pageNotes = undefined;
  env.w.__pnOpen = true;
  env.w.eval(env.ctx.content);
  await tick(50);
  check('a newer copy removes the older one', !oldHost.isConnected && env.w.document.querySelectorAll('page-notes-root').length <= 1);
  // A key aimed at another copy's toolbar is not a shortcut, and a reloaded extension makes the copy tear itself down.
  const env2 = makeEnv('https://blog.example.com/u', {}, { open: true });
  await tick(100);
  const shu = env2.w.document.querySelector('page-notes-root').shadowRoot;
  const foreign = env2.w.document.createElement('page-notes-root');
  env2.w.document.body.appendChild(foreign);
  foreign.dispatchEvent(new env2.w.KeyboardEvent('keydown', { key: 'r', bubbles: true }));
  check('a key aimed at a page-notes-root is never a tool shortcut', !shu.querySelector('[data-tool="rect"]').classList.contains('on'));
  const ownHost = shu.host;
  env2.w.chrome.runtime.id = undefined;
  const gone = new env2.w.KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true });
  env2.w.document.body.dispatchEvent(gone);
  check('when the extension is gone the copy removes its toolbar', !ownHost.isConnected);
  check('and leaves the key alone', gone.defaultPrevented === false && !gone.cancelBubble);

  console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
