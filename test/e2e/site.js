// A fake website served by Playwright's network routing, so tests need no server and no internet.
const ORIGIN = 'https://pn-test.example';
const CSP_ORIGIN = 'https://strict-csp.example';
const MAIL_ORIGIN = 'https://gmail-like.example';

const words = (n, seed = '') => Array.from({ length: n }, (_, i) => 'word' + seed + i).join(' ');

function page(title, body) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
<style>body{font:18px/1.6 Georgia,serif;margin:0;padding:40px 80px;max-width:900px}p{margin:0 0 18px}</style></head>
<body>${body}</body></html>`;
}

const PAGES = {
  '/article': page('Why every map lies a little', `
<main><h1 id="intro">Why every map lies a little</h1>
<p id="p1">The Mercator projection keeps angles true, so ship captains loved it, but it makes Greenland look as big as Africa.</p>
<p id="p2">Every projection picks what to protect: shape, area, distance or direction.</p>
<p id="p3">${words(60)}</p>
<a id="toB" href="/b">Read about projections</a></main>`),
  '/long': page('The long case for slow travel', `<article><h1>The long case for slow travel</h1>${Array.from({ length: 12 }, (_, i) => `<p>${words(120, String.fromCharCode(97 + i))}</p>`).join('')}</article>`),
  '/a': page('Page A', '<h1>Page A</h1><p>Start of the trail.</p><a id="toB" href="/b">to B</a>'),
  '/b': page('Page B', '<h1>Page B</h1><p>Middle.</p><a id="toC" href="/c">to C</a> <a id="toD" href="/d">to D</a>'),
  '/c': page('Page C', '<h1>Page C</h1><p>End of one branch.</p>'),
  '/d': page('Page D', '<h1>Page D</h1><p>Another branch.</p>'),
  '/form': page('Form', '<h1>Form</h1><p id="copyme">Copy this sentence about Greenland.</p><label>Password <input id="pw" type="password" value="hunter2-secret"></label>'),
  '/t1': page('Tea history', '<article><h1>Tea history</h1><p>Tea was first brewed in southern China, according to a very old legend about a leaf.</p><a id="next" href="/t2">Next: crossings</a></article>'),
  '/t2': page('Road crossings', '<article><h1>Road crossings</h1><p>Early traffic was calm and slow.</p><p id="target">The zebra crossing was invented in Slough by a committee of eleven badgers.</p><p>Later pages say very little more about them.</p><a id="next" href="/t3">Next: bridges</a></article>'),
  '/t3': page('Bridges of note', '<article><h1>Bridges of note</h1><p>Suspension bridges hang from cables anchored at either end of the span.</p></article>'),
  '/reflow': page('Reflow', '<div id="spacer" style="height:10px"></div><h2 id="target">Anchor target heading</h2><p>Text under the heading that stays the same.</p>')
};

// A page that behaves like Gmail's keyboard shortcuts: in capture phase, on window and document, it swallows every
// letter whose target is not an editable field, counts them in window.__eaten, and "/" jumps to its own search box.
// Keys aimed at our toolbar (a closed shadow root, so the target is the page-notes-root element) look exactly like
// keys aimed at the page, which is how letters went missing.
const MAIL_PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Inbox</title>
<style>body{font:16px Arial;margin:0;padding:24px 60px}input{width:300px;height:30px}</style></head>
<body><input id="q" type="search" aria-label="Search mail"><h1 id="intro">Inbox</h1><p id="p1">Nothing new today, apart from this one long and quiet paragraph.</p>
<script>
window.__eaten = 0;
function editable(t) { return !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)); }
function shortcut(e) {
  if (e.ctrlKey || e.metaKey || e.altKey || editable(e.target)) return;
  if (/^[a-z]$/i.test(e.key)) { e.preventDefault(); window.__eaten++; }
  else if (e.key === '/') { e.preventDefault(); document.getElementById('q').focus(); }
}
[window, document].forEach(function (t) { t.addEventListener('keydown', shortcut, true); t.addEventListener('keypress', shortcut, true); });
</script></body></html>`;

// 1x1 transparent GIF stands in for GIPHY media.
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

// A GIPHY id that "GIPHY has removed": its pictures answer 404.
const GONE_ID = 'removedgif01';

// What the test pages asked GIPHY for, per browser context.
const seen = new WeakMap();
function log(context) {
  if (!seen.has(context)) seen.set(context, { media: [], api: [], other: [] });
  return seen.get(context);
}
/** { media: [urls from media.giphy.com], api: [urls from api.giphy.com], other: [other giphy.com urls] } */
const requests = (context) => log(context);

async function serve(context) {
  const rec = log(context);
  await context.route(ORIGIN + '/**', (route) => {
    const p = new URL(route.request().url()).pathname;
    const html = PAGES[p];
    if (!html) return route.fulfill({ status: 404, body: 'not found' });
    return route.fulfill({ status: 200, contentType: 'text/html', body: html });
  });
  await context.route(CSP_ORIGIN + '/**', (route) => route.fulfill({
    status: 200, contentType: 'text/html',
    headers: { 'Content-Security-Policy': "default-src 'self'; img-src 'self'; style-src 'self'; script-src 'self'" },
    body: page('Strict CSP', '<h1 id="intro">A strict site</h1><p id="p1">This site only allows its own images, styles and scripts.</p>')
  }));
  await context.route(MAIL_ORIGIN + '/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: MAIL_PAGE }));
  await context.route('https://media.giphy.com/**', (route) => {
    const url = route.request().url();
    rec.media.push(url);
    if (url.includes('/' + GONE_ID + '/')) return route.fulfill({ status: 404, contentType: 'text/plain', body: 'gone' });
    return route.fulfill({ status: 200, contentType: 'image/gif', body: GIF });
  });
  // Nothing in Page Notes may talk to the GIPHY API any more. If something does, the test sees the request here.
  await context.route('https://api.giphy.com/**', (route) => { rec.api.push(route.request().url()); return route.abort(); });
  // The "Open GIPHY" button opens giphy.com in a tab; the test gets a small page instead of the real site.
  await context.route(/^https:\/\/(www\.)?giphy\.com\/.*/, (route) => { rec.other.push(route.request().url()); return route.fulfill({ status: 200, contentType: 'text/html', body: page('GIPHY (test)', '<h1>GIPHY test page</h1>') }); });
}

module.exports = { serve, requests, GONE_ID, ORIGIN, CSP_ORIGIN, MAIL_ORIGIN };
