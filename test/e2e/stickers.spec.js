// Emoji stickers. The GIF tab (starter pack, pasted links) is in gifs.spec.js.
const { test, expect, openOverlay, overlay, drag, waitForStorage, pageKey, site } = require('./fixtures');
const URL_ARTICLE = site.ORIGIN + '/article';
const KEY = pageKey(URL_ARTICLE);

// The emoji and GIF pickers live in an extension frame inside the panel.
const pickerFrame = (page) => page.frameLocator('page-notes-root #panel iframe');

test.describe('stickers', () => {
  test('emoji picker: search, place, move and resize', async ({ page, sw }) => {
    await page.goto(URL_ARTICLE);
    await openOverlay(page, sw);
    await page.keyboard.press('j');
    await expect(overlay(page).locator('#panel')).toBeVisible();
    const panel = pickerFrame(page);
    await panel.getByRole('searchbox').fill('rocket');
    await panel.getByRole('button', { name: 'rocket' }).click();
    // The pick reaches the page through the frame's port; place only once the page says it has it.
    await expect(overlay(page).locator('#toast')).toContainText('Click the page to place');
    await page.mouse.click(600, 300);
    let s = await waitForStorage(sw, (all) => (all[KEY] || []).some((n) => n.type === 'emoji' && n.ch === '🚀'));
    const before = s[KEY][0];
    await expect(overlay(page).locator('.emo')).toHaveText('🚀');
    await page.keyboard.press('v');
    const emo = overlay(page).locator('.emo');
    const b = await emo.boundingBox();
    await drag(page, [b.x + 10, b.y + 10], [b.x + 110, b.y + 60]);
    await waitForStorage(sw, (all) => all[KEY][0].x > before.x + 80);
    const rz = emo.locator('.rz');
    const r = await rz.boundingBox();
    await drag(page, [r.x + 5, r.y + 5], [r.x + 60, r.y + 60]);
    await waitForStorage(sw, (all) => all[KEY][0].size > 100);
  });
});
