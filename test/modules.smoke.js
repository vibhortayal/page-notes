// jsdom check of modules.js: Paste Memory copy capture.
const fs = require('fs');
const path = require('path');
const { JSDOM } = require(process.env.JSDOM_PATH || 'jsdom');
const ROOT = path.join(__dirname, '..');
const src = ['lib/log.js', 'lib/core.js', 'lib/modcore.js', 'lib/textcore.js', 'modules.js'].map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8'));
let fails = 0;
const check = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fails++; };

function env(url, modules, extra) {
  const words = Array.from({ length: 1200 }, (_, i) => 'word' + i).join(' ');
  const dom = new JSDOM(`<!doctype html><html><head><title>Slow travel</title></head><body><article><p id="p1">${words}</p><input id="pw" type="password" value="hunter2"><input id="tx" value="plain value"></article></body></html>`, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, store = Object.assign({ modules }, extra || {});
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
  w.chrome = { storage: { onChanged: { addListener() {} }, local: {
    get: async (k) => { const o = {}; [].concat(k).forEach((x) => { if (x in store) o[x] = JSON.parse(JSON.stringify(store[x])); }); return o; },
    set: async (o) => { Object.assign(store, JSON.parse(JSON.stringify(o))); }
  } } };
  const realST = w.setTimeout.bind(w);
  w.setTimeout = (f, ms) => realST(f, ms === 8000 ? 10 : ms);
  const orig = w.Element.prototype.attachShadow;
  w.Element.prototype.attachShadow = function () { return orig.call(this, { mode: 'open' }); };
  w.document.hasFocus = () => true;
  w.self = w;
  ['CompressionStream', 'DecompressionStream', 'Response', 'Blob', 'TextEncoder', 'TextDecoder'].forEach((k) => { w[k] = globalThis[k]; });
  src.forEach((s) => w.eval(s));
  return { w, store };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  let e;
  e = env('https://blog.example.com/slow-travel', { paste: true });
  await wait(100);
  const d = e.w.document;
  const r = d.createRange(); r.selectNodeContents(d.getElementById('p1').firstChild); r.setEnd(d.getElementById('p1').firstChild, 17);
  d.getSelection().removeAllRanges(); d.getSelection().addRange(r);
  d.dispatchEvent(new e.w.Event('copy', { bubbles: true }));
  await wait(50);
  let copies = Object.keys(e.store).filter((k) => k.startsWith('pm:')).map((k) => e.store[k]);
  check('a copy is kept with its source page', copies.length === 1 && copies[0].text === 'word0 word1 word2' && copies[0].page.title === 'Slow travel');
  d.getSelection().removeAllRanges();
  const pw = d.getElementById('pw'); pw.focus(); pw.setSelectionRange(0, 7);
  d.dispatchEvent(new e.w.Event('copy', { bubbles: true }));
  await wait(50);
  copies = Object.keys(e.store).filter((k) => k.startsWith('pm:'));
  check('copies from password fields are skipped', copies.length === 1);

  e = env('https://www.mybank.com/accounts', { paste: true });
  await wait(100);
  const r2 = e.w.document.createRange(); r2.selectNodeContents(e.w.document.getElementById('p1'));
  e.w.document.getSelection().addRange(r2);
  e.w.document.dispatchEvent(new e.w.Event('copy', { bubbles: true }));
  await wait(50);
  check('bank sites are skipped', !Object.keys(e.store).some((k) => k.startsWith('pm:')));

  e = env('https://blog.example.com/x', { paste: false, readtime: true });
  await wait(300);
  const r3 = e.w.document.createRange(); r3.selectNodeContents(e.w.document.getElementById('p1'));
  e.w.document.getSelection().addRange(r3);
  e.w.document.dispatchEvent(new e.w.Event('copy', { bubbles: true }));
  await wait(50);
  check('nothing is kept when Paste Memory is off (an old readtime flag does nothing)', !Object.keys(e.store).some((k) => k.startsWith('pm:') || k.startsWith('rt:')) && !e.w.document.querySelector('page-notes-readtime'));

  console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
