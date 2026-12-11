// Page text search in real Chrome (test build: permissions granted up front). Capture waits the real 3 seconds after load.
const { test, expect, setModules, waitForStorage, site, stopWorker, wakeWorker } = require('./fixtures');

test.setTimeout(90000);

const SENTENCE = 'The zebra crossing was invented in Slough by a committee of eleven badgers.';
const rows = (sw) => sw.evaluate(() => PageNotesTextStore.shared.all().then((r) => r.map((x) => x.url).sort()));
async function waitRows(sw, n, timeout = 12000) {
  const end = Date.now() + timeout;
  let r = [];
  while (Date.now() < end) { r = await rows(sw); if (r.length >= n) return r; await new Promise((x) => setTimeout(x, 200)); }
  throw new Error('expected ' + n + ' kept pages, have ' + r.length);
}
async function trail(page, sw) {
  await setModules(sw, { rabbit: true, rhText: true });
  await page.goto(site.ORIGIN + '/t1');
  await waitRows(sw, 1);
  await page.click('#next'); await page.waitForURL('**/t2');
  await waitRows(sw, 2);
  await page.click('#next'); await page.waitForURL('**/t3');
  await waitRows(sw, 3);
}
async function panel(context, extensionId) {
  const p = await context.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e)));
  p.errors = errors;
  await p.goto(`chrome-extension://${extensionId}/rabbit.html`);
  await expect(p.locator('#searchBar')).toBeVisible();
  return p;
}
const tabUrls = (sw) => sw.evaluate(() => chrome.tabs.query({}).then((t) => t.map((x) => x.url)));

test('follow three links, search a sentence from page 2, click opens the closed page at that sentence', async ({ context, page, sw, extensionId }) => {
  await trail(page, sw);
  expect(await rows(sw)).toEqual([site.ORIGIN + '/t1', site.ORIGIN + '/t2', site.ORIGIN + '/t3']);
  const p = await panel(context, extensionId);
  await p.fill('#q', 'zebra crossing slough');
  await p.click('#scope button[data-s="month"]');
  const first = p.locator('#rlist li').first();
  await expect(first.locator('.rt')).toHaveText('Road crossings');
  await expect(first.locator('.rp b').first()).toBeVisible();
  expect(await first.locator('.rp b').allTextContents()).toEqual(expect.arrayContaining(['zebra', 'crossing', 'Slough']));
  await expect(first.locator('.tag')).toHaveCount(0);
  await first.locator('.rmain').click();
  await expect.poll(async () => (await tabUrls(sw)).some((u) => u.startsWith(site.ORIGIN + '/t2') && u.includes(':~:text=The%20zebra'))).toBe(true);
  expect(p.errors).toEqual([]);
});

test('a result for an open tab switches to it and marks the sentence; the tab count does not change', async ({ context, page, sw, extensionId }) => {
  await trail(page, sw);
  const t2 = await context.newPage();
  await t2.goto(site.ORIGIN + '/t2');
  const p = await panel(context, extensionId);
  const before = (await tabUrls(sw)).length;
  await p.fill('#q', 'badgers eleven');
  await p.click('#scope button[data-s="month"]');
  const first = p.locator('#rlist li').first();
  await expect(first.locator('.tag')).toHaveText('Open tab');
  await first.locator('.rmain').click();
  await expect.poll(() => t2.evaluate(() => { const h = CSS.highlights.get('pn-find'); return h ? [...h][0].toString() : ''; })).toBe(SENTENCE);
  expect((await tabUrls(sw)).length).toBe(before);
  // The mark goes away by itself.
  await expect.poll(() => t2.evaluate(() => CSS.highlights.has('pn-find')), { timeout: 8000 }).toBe(false);
});

test('the sentence is gone from the open page: the panel says the page may have changed', async ({ context, page, sw, extensionId }) => {
  await trail(page, sw);
  const t2 = await context.newPage();
  await t2.goto(site.ORIGIN + '/t2');
  await t2.evaluate(() => { document.getElementById('target').textContent = 'Rewritten.'; });
  const p = await panel(context, extensionId);
  await p.fill('#q', 'badgers');
  await p.click('#scope button[data-s="month"]');
  await p.locator('#rlist li .rmain').first().click();
  await p.bringToFront();
  await expect(p.locator('#rlist li .rwarn').first()).toContainText('may have changed');
});

test('"Forget this page" removes the page from the results and the store', async ({ context, page, sw, extensionId }) => {
  await trail(page, sw);
  const p = await panel(context, extensionId);
  await p.fill('#q', 'cables anchored');
  await p.click('#scope button[data-s="month"]');
  await expect(p.locator('#rlist li')).toHaveCount(1);
  await p.locator('#rlist li .forget').click();
  await expect(p.locator('#rlist li')).toHaveCount(0);
  expect(await rows(sw)).toEqual([site.ORIGIN + '/t1', site.ORIGIN + '/t2']);
});

test('pause stops capture', async ({ page, sw }) => {
  await setModules(sw, { rabbit: true, rhText: true });
  await sw.evaluate(() => chrome.storage.local.set({ 'rh:paused': true }));
  await page.goto(site.ORIGIN + '/t1');
  await page.waitForTimeout(4500);
  expect(await rows(sw)).toEqual([]);
});

test('Clear map empties search', async ({ context, page, sw, extensionId }) => {
  await trail(page, sw);
  const p = await panel(context, extensionId);
  p.on('dialog', (d) => d.accept());
  await p.fill('#q', 'zebra');
  await p.click('#scope button[data-s="month"]');
  await expect(p.locator('#rlist li')).toHaveCount(1);
  await p.click('#clear');
  await expect.poll(() => rows(sw)).toEqual([]);
  await p.fill('#q', 'zebra crossing');
  await p.click('#scope button[data-s="month"]');
  await expect(p.locator('#rlist li')).toHaveCount(0);
});

test('search still works after Chrome stops the worker between capture and search', async ({ context, page, sw, extensionId }) => {
  await trail(page, sw);
  await stopWorker(context, sw);
  const p = await panel(context, extensionId);
  await p.fill('#q', 'zebra crossing');
  await p.click('#scope button[data-s="month"]');
  await expect(p.locator('#rlist li').first().locator('.rt')).toHaveText('Road crossings');
  await wakeWorker(context, sw);
  expect(await rows(sw)).toHaveLength(3);
});

test('unticking page text asks to delete what was kept: no keeps it, yes clears it', async ({ context, page, sw, extensionId }) => {
  await trail(page, sw);
  const o = await context.newPage();
  await o.goto(`chrome-extension://${extensionId}/options.html`);
  await expect(o.locator('#rhText')).toBeChecked();
  let asked = [];
  o.on('dialog', (d) => { asked.push(d.message()); return d.dismiss(); });
  await o.locator('#rhText').uncheck();
  await expect.poll(() => sw.evaluate(() => chrome.storage.local.get('modules').then((m) => !!m.modules.rhText))).toBe(false);
  expect(asked).toEqual(['Also delete the text kept so far?']);
  expect(await rows(sw)).toHaveLength(3);
  await waitForStorage(sw, (a) => a.modules && !a.modules.rhText);
  await sw.evaluate(() => chrome.storage.local.set({ modules: { rabbit: true, rhText: true } }));
  await o.reload();
  await expect(o.locator('#rhText')).toBeChecked();
  o.removeAllListeners('dialog');
  o.on('dialog', (d) => d.accept());
  await o.locator('#rhText').uncheck();
  await expect.poll(() => rows(sw)).toEqual([]);
});
