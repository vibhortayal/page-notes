// Share links: making one, opening it with the extension, saving, and hostile links.
const { typingReady, test, expect, storage, openOverlay, overlay, waitForStorage, pageKey, site } = require('./fixtures');
const C = require('../../lib/core.js');
const URL_ARTICLE = site.ORIGIN + '/article';

async function addSticky(page, text) {
  await page.keyboard.press('s');
  await page.mouse.click(700, 300);
  await typingReady(page);
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
}

test.describe('share links', () => {
  test.beforeEach(async ({ context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: site.ORIGIN });
  });

  test('copy link puts the notes inside the link, with no private query part', async ({ page, sw }) => {
    await page.goto(URL_ARTICLE + '?ref=1&token=s3cret');
    await openOverlay(page, sw);
    await addSticky(page, 'Look at Greenland');
    await waitForStorage(sw, (all) => (all[pageKey(URL_ARTICLE)] || []).length === 1);
    await overlay(page).locator('#bar .share').click();
    const modal = overlay(page).locator('#modal');
    await expect(modal).toContainText('Anyone with the link sees these notes');
    await expect(modal).toContainText('token');
    const copy = modal.getByRole('button', { name: 'Copy link' });
    await expect(copy).toBeEnabled();
    await copy.click();
    const link = await page.evaluate(() => navigator.clipboard.readText());
    expect(link.startsWith(URL_ARTICLE + '#pn=')).toBe(true);
    expect(link).not.toContain('s3cret');
    const decoded = await C.decodeShare(C.shareDataFromHash(new URL(link).hash));
    expect(decoded.notes[0].text).toBe('Look at Greenland');
  });

  test('a friend with the extension sees shared notes, can hide and save them', async ({ page, sw }) => {
    const data = await C.encodeShare([
      { type: 'sticky', text: 'From a friend', bg: '#ffe58a', x: 10, y: 10, w: 200, h: 140, anchor: { sel: '#intro', quote: '', ox: 0, oy: 0 } },
      { type: 'emoji', ch: '🔥', x: 300, y: 10, size: 64, anchor: { sel: '#intro', quote: '', ox: 0, oy: 0 } }
    ], URL_ARTICLE);
    await page.goto(URL_ARTICLE + '#' + data);
    await openOverlay(page, sw);
    const banner = overlay(page).locator('#banner');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText('2 shared notes');
    expect(page.url()).not.toContain('#pn=');
    await expect(overlay(page).locator('.shared')).toHaveCount(2);
    expect(await storage(sw, 'pn:')).toEqual({});
    await banner.getByRole('button', { name: 'Hide' }).click();
    await expect(overlay(page).locator('.shared')).toHaveCount(0);
    await banner.getByRole('button', { name: 'Show' }).click();
    await banner.getByRole('button', { name: 'Save to my notes' }).click();
    const s = await waitForStorage(sw, (all) => (all[pageKey(URL_ARTICLE)] || []).length === 2);
    expect(s[pageKey(URL_ARTICLE)].map((n) => n.type).sort()).toEqual(['emoji', 'sticky']);
  });

  test('share links open by themselves when notes show on return', async ({ page, sw }) => {
    await sw.evaluate(async () => { await chrome.storage.local.set({ modules: { autoNotes: true } }); await syncScripts(); });
    const data = await C.encodeShare([{ type: 'text', text: 'auto shown', color: '#e5484d', fs: 20, x: 0, y: 0, anchor: { sel: '', quote: '', ox: 100, oy: 100 } }], URL_ARTICLE);
    await page.goto(URL_ARTICLE + '#' + data);
    await expect(overlay(page).locator('#banner')).toContainText('1 shared note');
  });

  test('hostile links: HTML stays text, foreign images and bad colours are dropped', async ({ page, sw }) => {
    let fired = false;
    await page.exposeFunction('pnPwned', () => { fired = true; });
    const raw = JSON.stringify({ v: 1, u: URL_ARTICLE, n: [
      { t: 'sticky', text: '<img src=x onerror="pnPwned()">', x: 1, y: 1, w: 200, h: 140 },
      { t: 'text', text: 'hi', color: 'red;background:url(https://tracker.example/x)', x: 1, y: 200 },
      { t: 'gif', url: 'https://tracker.example/pixel.gif', x: 1, y: 1 },
      { t: 'iframe', src: 'https://evil.example', x: 1, y: 1 }
    ] });
    const bytes = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    const data = 'pn=' + Buffer.from(bytes).toString('base64url');
    const trackerHits = [];
    await page.context().route('https://tracker.example/**', (r) => { trackerHits.push(r.request().url()); r.abort(); });
    await page.goto(URL_ARTICLE + '#' + data);
    await openOverlay(page, sw);
    await expect(overlay(page).locator('#banner')).toContainText('2 shared notes');
    await expect(overlay(page).locator('.sticky')).toContainText('<img src=x');
    await expect(overlay(page).locator('.sticky img')).toHaveCount(0);
    await expect(overlay(page).locator('iframe')).toHaveCount(0);
    await page.waitForTimeout(500);
    expect(fired).toBe(false);
    expect(trackerHits).toEqual([]);
  });

  test('a broken link is ignored without errors', async ({ page, sw }) => {
    await page.goto(URL_ARTICLE + '#pn=AAAA_not-real');
    const r = await openOverlay(page, sw);
    expect(r.ok).toBe(true);
    await expect(overlay(page).locator('#banner')).toBeHidden();
    expect(page.pnErrors).toEqual([]);
  });

  test('copy picture makes an image of the marked page', async ({ page, sw }) => {
    await page.goto(URL_ARTICLE);
    await openOverlay(page, sw);
    await addSticky(page, 'in the picture');
    await overlay(page).locator('#bar .share').click();
    await overlay(page).getByRole('button', { name: 'Copy picture' }).click();
    await expect(overlay(page).locator('#toast')).toHaveText(/Picture (copied|saved)/, { timeout: 8000 });
  });
});
