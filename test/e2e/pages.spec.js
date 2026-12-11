// Hard pages: Chrome's own pages, strict security rules, and the extension's own screens.
const { typingReady, test, expect, openOverlay, overlay, waitForStorage, pageKey, site } = require('./fixtures');

test.describe('hard pages', () => {
  test('chrome:// pages are refused with a clear reason', async ({ page, sw }) => {
    await page.goto('chrome://version');
    const r = await sw.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      return openOn(tab);
    });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/can't be drawn on/);
  });

  test('a site with a strict Content-Security-Policy still gets a working, styled overlay', async ({ page, sw }) => {
    const url = site.CSP_ORIGIN + '/';
    await page.goto(url);
    expect((await openOverlay(page, sw)).ok).toBe(true);
    const bar = overlay(page).locator('#bar');
    await expect(bar).toBeVisible();
    expect(await bar.evaluate((el) => getComputedStyle(el).display)).toBe('flex');
    await page.keyboard.press('s');
    await page.mouse.click(700, 300);
    await typingReady(page);
    await page.keyboard.type('works under CSP');
    await page.keyboard.press('Escape');
    await waitForStorage(sw, (all) => (all[pageKey(url)] || []).some((n) => n.text === 'works under CSP'));
    expect(await overlay(page).locator('.sticky').evaluate((el) => getComputedStyle(el).borderRadius)).toBe('6px');
  });

  test('a GIF on a strict site either shows or says it cannot load, never breaks the page', async ({ page, sw }) => {
    await page.goto(site.CSP_ORIGIN + '/');
    await openOverlay(page, sw);
    await page.keyboard.press('g');
    const frame = page.frameLocator('page-notes-root #panel iframe');
    const paste = frame.getByRole('textbox', { name: 'Paste a GIPHY link' });
    await paste.click();
    await typingReady(page); // keys typed before the frame has the keyboard go to the page, where letters are tool shortcuts
    await page.keyboard.type('https://giphy.com/gifs/abc12345');
    await frame.getByRole('button', { name: 'Use this GIF' }).click();
    await page.mouse.click(500, 350);
    const gif = overlay(page).locator('.gif');
    await expect(gif).toHaveCount(1);
    await page.waitForTimeout(1000);
    const state = await gif.evaluate((el) => {
      const img = el.querySelector('img');
      if (img && img.complete && img.naturalWidth > 0) return 'shown';
      if (el.querySelector('.err')) return 'blocked-message';
      return 'broken';
    });
    expect(['shown', 'blocked-message']).toContain(state);
    expect(page.pnErrors).toEqual([]);
  });

  test('the page keeps working: links and text selection are not blocked when the toolbar is closed', async ({ page, sw }) => {
    await page.goto(site.ORIGIN + '/article');
    await openOverlay(page, sw);
    await page.keyboard.press('s');
    await page.mouse.click(700, 300);
    await typingReady(page);
    await page.keyboard.type('note');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(overlay(page).locator('#bar')).not.toHaveClass(/open/);
    await page.click('#toB');
    await page.waitForURL('**/b');
  });

  test('page shortcuts do not fire while typing in a note', async ({ page, sw }) => {
    await page.goto(site.ORIGIN + '/article');
    await page.evaluate(() => { window.pageKeys = []; document.addEventListener('keydown', (e) => window.pageKeys.push(e.key)); });
    await openOverlay(page, sw);
    await page.keyboard.press('s');
    await page.mouse.click(700, 300);
    await typingReady(page);
    await page.keyboard.type('kjl');
    expect(await page.evaluate(() => window.pageKeys)).toEqual([]);
    await page.keyboard.press('Escape');
  });
});

test.describe('extension screens load without errors', () => {
  for (const screen of ['popup.html', 'options.html', 'paste.html', 'capsule.html', 'rabbit.html', 'rabbit.html?root=none']) {
    test(screen, async ({ context, extensionId }) => {
      const p = await context.newPage();
      const errors = [];
      p.on('pageerror', (e) => errors.push(String(e)));
      p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      await p.goto(`chrome-extension://${extensionId}/${screen}`);
      await p.waitForTimeout(500);
      expect(errors).toEqual([]);
    });
  }

  test('the Read-Time report screen is gone', async ({ context, extensionId }) => {
    const p = await context.newPage();
    const res = await p.goto(`chrome-extension://${extensionId}/report.html`).catch(() => null);
    expect(!res || !res.ok()).toBe(true);
  });
});
