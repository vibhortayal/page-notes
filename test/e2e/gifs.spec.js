// The GIF tab in real Chrome: the starter pack, pasted links, removed GIFs, strict sites, share links, a Gmail-like site.
// GIPHY is faked by the test site (a 1x1 picture for every id, a 404 for GONE_ID), and every request to api.giphy.com is recorded:
// the extension must never make one. Typing uses real key presses (page.keyboard.type), never fill().
const { test, expect, typingReady, openOverlay, overlay, waitForStorage, pageKey, site } = require('./fixtures');
const S = require('../../lib/starter-gifs.js');
const C = require('../../lib/core.js');

const ARTICLE = site.ORIGIN + '/article';
const KEY = pageKey(ARTICLE);
const media = (id) => 'https://media.giphy.com/media/' + id + '/giphy.gif';
const frameOf = (page) => page.frameLocator('page-notes-root #panel iframe');
const tab = (frame, name) => frame.locator('#g-' + name);
const tiles = (frame) => frame.locator('#res .gifs:not([hidden]) button');
const gifsOf = (all, key = KEY) => (all[key] || []).filter((n) => n.type === 'gif');

/** Open the toolbar and the GIF tab with the toolbar button (a key press would be a letter a Gmail-like page eats). */
async function openGifTab(page, sw, url = ARTICLE, { withKey = false } = {}) {
  await page.goto(url);
  expect((await openOverlay(page, sw)).ok).toBe(true);
  if (withKey) await page.keyboard.press('g'); else await overlay(page).locator('#bar [data-tool="gif"]').click();
  const frame = frameOf(page);
  await expect(tab(frame, 'Yes')).toBeVisible();
  return frame;
}

/** A real paste event in the real picker frame, as the browser makes it when the person presses Ctrl+V. */
async function pasteInto(frame, text) {
  await frame.locator('#paste').evaluate((el, t) => {
    const data = new DataTransfer();
    data.setData('text', t);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
}

/** Place the GIF that was just picked. The picker closes when the page script has taken the pick, so wait for that, then click. */
/** Where the i-th GIF goes, so placed GIFs never sit on top of each other (a click on a GIF is not a click on the page). */
const spot = (i) => [20 + (i % 4) * 310, i < 4 ? 125 : 430];

async function place(page, x, y) {
  await expect(overlay(page).locator('#panel')).toBeHidden();
  await expect(overlay(page).locator('#toast')).toContainText('Click the page to place the GIF');
  await page.mouse.click(x, y);
}

const reopen = async (page) => { await overlay(page).locator('#bar [data-tool="gif"]').click(); await expect(tab(frameOf(page), 'Yes')).toBeVisible(); };

test.describe('GIF starter pack', () => {
  test.beforeEach(async ({ context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: site.ORIGIN });
  });
  // Whatever a test did, nothing may have asked the GIPHY API for anything.
  test.afterEach(async ({ context }) => { expect(site.requests(context).api).toEqual([]); });

  test('the GIF tab has group tabs and no search box, and nothing about a key', async ({ page, sw }) => {
    const frame = await openGifTab(page, sw);
    await expect(frame.locator('#gtabs button')).toHaveText(['Yes', 'No', 'LOL', 'Wow', 'Thanks', 'Facepalm', 'Memes']);
    await expect(frame.locator('#gif input[type="search"]')).toHaveCount(0);
    await expect(frame.locator('#gif input')).toHaveCount(1);
    await expect(frame.getByRole('textbox', { name: 'Paste a GIPHY link' })).toBeVisible();
    await expect(frame.getByRole('button', { name: 'Open GIPHY' })).toBeVisible();
    await expect(frame.locator('#gif')).toContainText('via GIPHY');
    const text = await frame.locator('#gif').innerText();
    expect(text).not.toMatch(/\bkey\b|settings|search/i);
    await expect(tiles(frame)).toHaveCount(S.inGroup('Yes').length);
  });

  test('the paste box, the preview and Open GIPHY stay in view while the list of GIFs scrolls', async ({ page, sw }) => {
    const frame = await openGifTab(page, sw);
    await tab(frame, 'Memes').click();
    await expect(tiles(frame)).toHaveCount(S.inGroup('Memes').length);
    const inView = (sel) => frame.locator(sel).evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.height > 0; });
    expect(await inView('#paste')).toBe(true);
    expect(await inView('#open-giphy')).toBe(true);
    expect(await inView('#gtabs')).toBe(true);
    // The list scrolls inside itself, not the whole frame.
    expect(await frame.locator('#res').evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    expect(await frame.locator('body').evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    await pasteInto(frame, 'https://giphy.com/gifs/x-abc12345');
    await expect(frame.locator('#prev')).toBeVisible();
    expect(await inView('#prev')).toBe(true);
    expect(await inView('#paste')).toBe(true);
    expect(await inView('#open-giphy')).toBe(true);
  });

  test('pick and place one GIF from every group, each stored as its GIPHY media address', async ({ page, sw }) => {
    test.setTimeout(90000);
    await openGifTab(page, sw);
    let i = 0;
    for (const group of S.GROUPS) {
      const frame = frameOf(page);
      await tab(frame, group).click();
      await expect(tab(frame, group)).toHaveAttribute('aria-pressed', 'true');
      await expect(tiles(frame)).toHaveCount(S.inGroup(group).length);
      const g = S.inGroup(group)[1];
      await tiles(frame).nth(1).click();
      await place(page, ...spot(i++));
      await waitForStorage(sw, (all) => gifsOf(all).some((n) => n.url === media(g.id)));
      await reopen(page);
    }
    const all = await sw.evaluate(() => chrome.storage.local.get(null));
    expect(gifsOf(all).map((n) => n.url)).toEqual(S.GROUPS.map((group) => media(S.inGroup(group)[1].id)));
    await expect(overlay(page).locator('.gif img')).toHaveCount(S.GROUPS.length);
    for (const n of gifsOf(all)) expect(n.w).toBeGreaterThan(0);
  });

  test('pictures load only for groups that were opened, as stills, and a GIF moves only when pointed at', async ({ page, context, sw }) => {
    const frame = await openGifTab(page, sw);
    const seen = site.requests(context).media;
    await expect(tiles(frame).first().locator('img')).toHaveAttribute('src', new RegExp('/' + S.inGroup('Yes')[0].id + '/200w_s\\.gif$'));
    await expect.poll(() => seen.length).toBeGreaterThan(0);
    const yes = new Set(S.inGroup('Yes').map((g) => g.id));
    expect(seen.every((u) => /\/200w_s\.gif$/.test(u) && yes.has(u.split('/media/')[1].split('/')[0]))).toBe(true);
    expect(seen.some((u) => /giphy\.gif$/.test(u))).toBe(false);
    // Point at the first tile: its moving version is asked for, and it goes back to the still when the pointer leaves.
    const first = tiles(frame).first();
    await first.hover();
    await expect(first.locator('img')).toHaveAttribute('src', new RegExp('/' + S.inGroup('Yes')[0].id + '/200w\\.gif$'));
    const second = tiles(frame).nth(1);
    await second.hover();
    await expect(second.locator('img')).toHaveAttribute('src', new RegExp('/' + S.inGroup('Yes')[1].id + '/200w\\.gif$'));
    await expect(first.locator('img')).toHaveAttribute('src', new RegExp('/200w_s\\.gif$'));
    // Another group is fetched when it is opened, and not before.
    const memes = new Set(S.inGroup('Memes').map((g) => g.id));
    expect(seen.some((u) => memes.has(u.split('/media/')[1].split('/')[0]))).toBe(false);
    await tab(frame, 'Memes').click();
    await expect.poll(() => seen.some((u) => memes.has(u.split('/media/')[1].split('/')[0]))).toBe(true);
    // The full GIF is asked for only when it is placed.
    const g = S.inGroup('Memes')[0];
    await tiles(frame).first().click();
    await place(page, 600, 420);
    await expect(overlay(page).locator('.gif img')).toHaveAttribute('src', media(g.id));
    expect(seen).toContain(media(g.id));
  });

  test('keyboard only: Tab to a GIF and press Enter, then place it', async ({ page, sw }) => {
    const frame = await openGifTab(page, sw);
    const first = S.inGroup('Yes')[0];
    // Focus starts on the Yes tab; six more tabs, then the first GIF.
    await expect(frame.locator('#g-Yes')).toBeFocused();
    for (let i = 0; i < 7; i++) await page.keyboard.press('Tab');
    await expect(tiles(frame).first()).toBeFocused();
    await expect(tiles(frame).first().locator('img')).toHaveAttribute('src', new RegExp('/200w\\.gif$'));
    await page.keyboard.press('Enter');
    await place(page, 500, 420);
    const s = await waitForStorage(sw, (all) => gifsOf(all).length === 1);
    expect(gifsOf(s)[0].url).toBe(media(first.id));
  });

  test('a pasted link is previewed first and placed only when asked, whatever form it came in', async ({ page, sw }) => {
    test.setTimeout(90000);
    const frame = await openGifTab(page, sw);
    const forms = {
      'page link': 'https://giphy.com/gifs/mind-blown-xT0xeJpnrWC4XWblEk',
      'link inside a sentence': 'my favourite https://giphy.com/gifs/mind-blown-xT0xeJpnrWC4XWblEk what do you think?',
      'fullscreen': 'https://giphy.com/gifs/xT0xeJpnrWC4XWblEk/fullscreen',
      'tile': 'https://giphy.com/gifs/mind-blown-xT0xeJpnrWC4XWblEk/tile',
      'embed code': '<iframe src="https://giphy.com/embed/xT0xeJpnrWC4XWblEk" width="480" height="270"></iframe><p><a href="https://giphy.com/gifs/mind-blown-xT0xeJpnrWC4XWblEk">via GIPHY</a></p>',
      'media address': 'https://media2.giphy.com/media/v1.Y2lkPTc5MGI3NjEx/xT0xeJpnrWC4XWblEk/giphy.gif?cid=1'
    };
    let count = 0;
    for (const [name, text] of Object.entries(forms)) {
      await pasteInto(frame, text);
      const prev = frame.locator('#prev');
      await expect(prev, name).toBeVisible();
      await expect(prev.locator('img'), name).toHaveAttribute('src', 'https://media.giphy.com/media/xT0xeJpnrWC4XWblEk/200w.gif');
      expect(gifsOf(await sw.evaluate(() => chrome.storage.local.get(null))), name + ': nothing is placed yet').toHaveLength(count);
      const use = prev.getByRole('button', { name: 'Use this GIF' });
      await expect(use, name).toBeEnabled();
      await use.click();
      await place(page, ...spot(count));
      count++;
      await waitForStorage(sw, (all) => gifsOf(all).length === count);
      await reopen(page);
      await expect(frameOf(page).locator('#paste')).toHaveValue('');
    }
    const all = gifsOf(await sw.evaluate(() => chrome.storage.local.get(null)));
    expect(all.map((n) => n.url)).toEqual(Array(Object.keys(forms).length).fill(media('xT0xeJpnrWC4XWblEk')));
  });

  test('Ctrl+V from the real clipboard works, and so does typing a link with the keyboard', async ({ page, sw }) => {
    const frame = await openGifTab(page, sw);
    const paste = frame.getByRole('textbox', { name: 'Paste a GIPHY link' });
    await page.evaluate(() => navigator.clipboard.writeText('https://giphy.com/gifs/cool-cat-aBc12345xyz'));
    await paste.click();
    await page.keyboard.press('ControlOrMeta+V');
    await expect(frame.locator('#prev img')).toHaveAttribute('src', 'https://media.giphy.com/media/aBc12345xyz/200w.gif');
    await paste.fill('');
    await expect(frame.locator('#prev')).toBeHidden();
    await page.keyboard.type('https://giphy.com/gifs/cool-dog-Zz99887766');
    await expect(frame.locator('#prev img')).toHaveAttribute('src', 'https://media.giphy.com/media/Zz99887766/200w.gif');
    // While the link was typed letter by letter, no half-link (a shorter id) was ever asked for.
    const ids = site.requests(page.context()).media.map((u) => u.split('/media/')[1].split('/')[0]);
    expect(ids.filter((id) => id !== 'Zz99887766' && 'Zz99887766'.startsWith(id))).toEqual([]);
    expect(ids).toContain('Zz99887766');
  });

  test('links that are not a GIPHY GIF say why and place nothing', async ({ page, sw }) => {
    const frame = await openGifTab(page, sw);
    const msg = frame.locator('#msg');
    await pasteInto(frame, 'https://evil.example/cat.gif');
    await expect(msg).toContainText('Only GIPHY GIF links work');
    await pasteInto(frame, 'https://gph.is/g/aBc123');
    await expect(msg).toContainText('gph.is');
    await expect(msg).toContainText('address bar');
    await pasteInto(frame, 'https://giphy.com/clips/funny-clip-aBc12345xyz');
    await expect(msg).toContainText('clip');
    await expect(msg).toContainText('not a GIF');
    await expect(frame.locator('#prev')).toBeHidden();
    await page.mouse.click(500, 420);
    expect(gifsOf(await sw.evaluate(() => chrome.storage.local.get(null)))).toHaveLength(0);
  });

  test('Open GIPHY opens giphy.com in a new tab', async ({ page, context, sw }) => {
    const frame = await openGifTab(page, sw);
    const opened = context.waitForEvent('page');
    await frame.getByRole('button', { name: 'Open GIPHY' }).click();
    const tabPage = await opened;
    expect(tabPage.url()).toBe('https://giphy.com/');
    await tabPage.close();
  });

  test('a GIF GIPHY removed: its tile says so, others still work, and a pasted or placed one shows a quiet tile', async ({ page, context, sw }) => {
    const gone = S.inGroup('Yes')[0];
    // From now on GIPHY "has removed" the first Yes GIF.
    await context.route(new RegExp('^https://media\\.giphy\\.com/media/' + gone.id + '/'), (route) => route.fulfill({ status: 404, body: 'gone' }));
    const frame = await openGifTab(page, sw);
    const goneTile = tiles(frame).first();
    await expect(goneTile).toHaveText("GIF can't load here");
    await expect(goneTile).toBeDisabled();
    await expect(tiles(frame).nth(1).locator('img')).toBeVisible();
    // The next GIF can still be picked and placed.
    await tiles(frame).nth(1).click();
    await place(page, 300, 420);
    await waitForStorage(sw, (all) => gifsOf(all).length === 1);
    // A pasted link to a removed GIF previews as a quiet tile and cannot be used.
    await reopen(page);
    await pasteInto(frameOf(page), 'https://giphy.com/gifs/old-' + site.GONE_ID);
    await expect(frameOf(page).locator('#prev')).toContainText("GIF can't load here");
    await expect(frameOf(page).getByRole('button', { name: 'Use this GIF' })).toBeDisabled();
    // A GIF that was placed and later removed shows the same quiet tile on the page.
    await sw.evaluate(async (k) => {
      const all = await chrome.storage.local.get(k);
      const notes = all[k];
      notes.push({ id: 'gone-1', type: 'gif', anchor: { sel: '', quote: '', ox: 0, oy: 0 }, x: 700, y: 420, url: 'https://media.giphy.com/media/removedgif01/giphy.gif', w: 200, h: 150, scope: 'page' });
      await chrome.storage.local.set({ [k]: notes });
    }, KEY);
    await page.reload();
    await openOverlay(page, sw);
    await expect(overlay(page).locator('.gif .err')).toHaveText("GIF can't load here");
    expect(page.pnErrors).toEqual([]);
  });

  test('on a site with a strict security policy the picker works and a blocked GIF shows the quiet tile', async ({ page, sw }) => {
    const url = site.CSP_ORIGIN + '/';
    const frame = await openGifTab(page, sw, url);
    await expect(tiles(frame)).toHaveCount(S.inGroup('Yes').length);
    await expect(tiles(frame).first().locator('img')).toBeVisible();
    await tiles(frame).first().click();
    await place(page, 500, 420);
    const s = await waitForStorage(sw, (all) => gifsOf(all, pageKey(url)).length === 1);
    expect(gifsOf(s, pageKey(url))[0].url).toBe(media(S.inGroup('Yes')[0].id));
    const gif = overlay(page).locator('.gif');
    await expect(gif).toHaveCount(1);
    // The site allows only its own pictures. Chrome may still let the extension's picture through; if the page does block it, the note shows a quiet tile.
    await expect.poll(() => gif.evaluate((el) => {
      const img = el.querySelector('img');
      if (img && img.complete && img.naturalWidth > 0) return 'shown';
      const err = el.querySelector('.err');
      return err ? err.textContent : 'waiting';
    })).toMatch(/^(shown|GIF can't load here)$/);
    await expect(overlay(page).locator('#bar')).toBeVisible();
    expect(page.pnErrors).toEqual([]);
  });

  test('a GIF travels in a share link unchanged, and opens for a friend', async ({ page, sw }) => {
    const frame = await openGifTab(page, sw);
    await tab(frame, 'Thanks').click();
    const g = S.inGroup('Thanks')[0];
    await tiles(frame).first().click();
    await place(page, 400, 420);
    await waitForStorage(sw, (all) => gifsOf(all).length === 1);
    await overlay(page).locator('#bar .share').click();
    const modal = overlay(page).locator('#modal');
    const copy = modal.getByRole('button', { name: 'Copy link' });
    await expect(copy).toBeEnabled();
    await copy.click();
    const link = await page.evaluate(() => navigator.clipboard.readText());
    expect(link.startsWith(ARTICLE + '#pn=')).toBe(true);
    const decoded = await C.decodeShare(C.shareDataFromHash(new URL(link).hash));
    expect(decoded.notes.filter((n) => n.type === 'gif').map((n) => n.url)).toEqual([media(g.id)]);
    // A friend opens the link.
    await sw.evaluate(async (k) => { await chrome.storage.local.remove(k); }, KEY);
    await page.goto('about:blank');
    await page.goto(link);
    await openOverlay(page, sw);
    await expect(overlay(page).locator('#banner')).toContainText('1 shared note');
    await expect(overlay(page).locator('.shared.gif img')).toHaveAttribute('src', media(g.id));
  });

  test('on a Gmail-like site every letter typed into the paste box arrives, and a GIF can be placed', async ({ page, sw }) => {
    const url = site.MAIL_ORIGIN + '/inbox';
    const frame = await openGifTab(page, sw, url);
    const paste = frame.getByRole('textbox', { name: 'Paste a GIPHY link' });
    await paste.click();
    await typingReady(page);
    const text = 'vphratsjglfbe and a full sentence';
    await page.keyboard.type(text);
    await expect(paste).toHaveValue(text);
    expect(await page.evaluate(() => window.__eaten || 0)).toBe(0);
    expect(await page.evaluate(() => document.getElementById('q').value)).toBe('');
    await tab(frame, 'LOL').click();
    await tiles(frame).first().click();
    await place(page, 500, 380);
    const s = await waitForStorage(sw, (all) => gifsOf(all, pageKey(url)).length === 1);
    expect(gifsOf(s, pageKey(url))[0].url).toBe(media(S.inGroup('LOL')[0].id));
  });
});
