// After the extension reloads (an update, or Reload on chrome://extensions) the old copy of the script is still in
// the open page. The new copy must replace it, and typing must still work without refreshing the page.
const { test, expect, typingReady, openOverlay, overlay, waitForStorage, pageKey, site, enableDeveloperMode } = require('./fixtures');

const TEXT = 'vphratsjglfbe and a full sentence';

test.describe('extension reload with the page left open', () => {
  test.setTimeout(75000);

  test('the new copy takes over, one toolbar remains, and a sticky takes every letter', async ({ page, context, sw, extensionId }) => {
    const url = site.MAIL_ORIGIN + '/inbox';
    await page.goto(url);
    expect((await openOverlay(page, sw)).ok).toBe(true);
    await expect(page.locator('page-notes-root')).toHaveCount(1);

    await enableDeveloperMode(context);
    const restarted = context.waitForEvent('serviceworker', { timeout: 20000 });
    sw.evaluate(() => { setTimeout(() => chrome.runtime.reload(), 100); }).catch(() => {});
    const sw2 = await restarted;
    expect(new URL(sw2.url()).host).toBe(extensionId);

    // Open the toolbar again on the same page, without a refresh.
    await page.bringToFront();
    const r = await sw2.evaluate(async (u) => {
      const tab = (await chrome.tabs.query({})).find((t) => t.url === u);
      return openOn(tab);
    }, url);
    expect(r.ok).toBe(true);
    await expect(page.locator('page-notes-root')).toHaveCount(1);
    await expect(overlay(page).locator('#bar.open')).toBeVisible();

    await overlay(page).locator('#bar [data-tool="sticky"]').click();
    await page.mouse.click(520, 360);
    await typingReady(page);
    await page.keyboard.type(TEXT);
    await page.keyboard.press('Escape');
    await waitForStorage(sw2, (a) => (a[pageKey(url)] || []).some((n) => n.text === TEXT));
    expect(await page.evaluate(() => window.__eaten)).toBe(0);
    await expect(page.locator('page-notes-root')).toHaveCount(1);
  });
});
