// Presenter overlay: tools, saving, coming back, undo, eraser, keys.
const { typingReady, test, expect, storage, setModules, openOverlay, overlay, drag, waitForStorage, pageKey, site } = require('./fixtures');
const URL_ARTICLE = site.ORIGIN + '/article';
const KEY = pageKey(URL_ARTICLE);

test.describe('presenter overlay', () => {
  test('opens and closes with the toolbar', async ({ page, sw }) => {
    await page.goto(URL_ARTICLE);
    expect((await openOverlay(page, sw)).ok).toBe(true);
    const bar = overlay(page).locator('#bar');
    await expect(bar).toHaveClass(/open/);
    await expect(bar.locator('[data-tool="pen"]')).toHaveClass(/on/);
    await page.keyboard.press('Escape');
    await expect(bar).not.toHaveClass(/open/);
  });

  test('pen stroke is saved for this page, anchored to the paragraph under it', async ({ page, sw }) => {
    await page.goto(URL_ARTICLE);
    await openOverlay(page, sw);
    const box = await page.locator('#p1').boundingBox();
    await drag(page, [box.x + 20, box.y + 10], [box.x + 300, box.y + 30]);
    const s = await waitForStorage(sw, (all) => (all[KEY] || []).length === 1);
    const n = s[KEY][0];
    expect(n.type).toBe('stroke');
    expect(n.tool).toBe('pen');
    expect(n.anchor.sel).toContain('p');
    expect(n.anchor.quote).toContain('Mercator');
    expect(n.pts.length).toBeGreaterThan(1);
  });

  test('tool keys switch tools and Ctrl+Z / Ctrl+Shift+Z undo and redo', async ({ page, sw }) => {
    await page.goto(URL_ARTICLE);
    await openOverlay(page, sw);
    await page.keyboard.press('r');
    await expect(overlay(page).locator('[data-tool="rect"]')).toHaveClass(/on/);
    await drag(page, [300, 300], [500, 400]);
    await waitForStorage(sw, (all) => (all[KEY] || []).length === 1);
    await page.keyboard.press('ControlOrMeta+z');
    await waitForStorage(sw, (all) => !all[KEY]);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await waitForStorage(sw, (all) => (all[KEY] || []).length === 1);
  });

  test('sticky note: type, keep after reload, delete with eraser', async ({ page, sw }) => {
    await page.goto(URL_ARTICLE);
    await openOverlay(page, sw);
    await page.keyboard.press('s');
    await page.mouse.click(700, 300);
    await typingReady(page);
    await page.keyboard.type('Ask the room which map they grew up with');
    await page.keyboard.press('Escape');
    const s = await waitForStorage(sw, (all) => (all[KEY] || []).some((n) => n.type === 'sticky' && n.text.includes('Ask the room')));
    expect(s[KEY].length).toBe(1);
    await page.reload();
    expect((await openOverlay(page, sw)).ok).toBe(true);
    const sticky = overlay(page).locator('.sticky');
    await expect(sticky).toContainText('Ask the room');
    await page.keyboard.press('e');
    await sticky.click({ position: { x: 20, y: 60 } });
    await waitForStorage(sw, (all) => !all[KEY]);
  });

  test('text tool and empty text is discarded', async ({ page, sw }) => {
    await page.goto(URL_ARTICLE);
    await openOverlay(page, sw);
    await page.keyboard.press('t');
    await page.mouse.click(600, 250);
    await typingReady(page);
    await page.keyboard.type('14x!');
    await page.keyboard.press('Escape');
    await waitForStorage(sw, (all) => (all[KEY] || []).some((n) => n.type === 'text' && n.text === '14x!'));
    await page.keyboard.press('t');
    await page.mouse.click(600, 500);
    await typingReady(page);
    await page.keyboard.press('Escape');
    // The empty note is removed when the editor reports it is done.
    const s = await waitForStorage(sw, (all) => (all[KEY] || []).filter((n) => n.type === 'text').length === 1);
    expect(s[KEY].filter((n) => n.type === 'text').length).toBe(1);
  });

  test('blur box is saved and shown', async ({ page, sw }) => {
    await page.goto(URL_ARTICLE);
    await openOverlay(page, sw);
    await page.keyboard.press('b');
    await drag(page, [150, 200], [450, 260]);
    await waitForStorage(sw, (all) => (all[KEY] || []).some((n) => n.type === 'blur' && n.w > 200));
    await expect(overlay(page).locator('.blur')).toHaveCount(1);
  });

  test('laser and spotlight save nothing', async ({ page, sw }) => {
    await page.goto(URL_ARTICLE);
    await openOverlay(page, sw);
    await page.keyboard.press('l');
    await drag(page, [200, 200], [600, 400]);
    await page.keyboard.press('f');
    await page.mouse.move(400, 300);
    await expect(overlay(page).locator('#spot')).toBeVisible();
    await page.waitForTimeout(300);
    expect(await storage(sw, 'pn:')).toEqual({});
  });

  test('"whole site" notes show on other pages of the same site', async ({ page, sw }) => {
    await page.goto(URL_ARTICLE);
    await openOverlay(page, sw);
    await overlay(page).locator('[data-scope]').click();
    await expect(overlay(page).locator('[data-scope]')).toHaveText('Show on: all of pn-test.example');
    // Keys typed while a toolbar button has focus are not tool shortcuts, so pick the tool with the mouse.
    await overlay(page).locator('[data-tool="sticky"]').click();
    await page.mouse.click(700, 300);
    await typingReady(page);
    await page.keyboard.type('site wide');
    await page.keyboard.press('Escape');
    await waitForStorage(sw, (all) => (all['pn:site:' + site.ORIGIN] || []).some((n) => n.text === 'site wide'));
    await page.goto(site.ORIGIN + '/a');
    await openOverlay(page, sw);
    await expect(overlay(page).locator('.sticky')).toContainText('site wide');
  });

  test('notes follow their anchor when the page layout moves', async ({ page, sw }) => {
    await page.goto(site.ORIGIN + '/reflow');
    await openOverlay(page, sw);
    await page.keyboard.press('s');
    const h = await page.locator('#target').boundingBox();
    await page.mouse.click(h.x + 40, h.y + 10);
    await typingReady(page);
    await page.keyboard.type('pinned to heading');
    await page.keyboard.press('Escape');
    await waitForStorage(sw, (all) => (all[pageKey(site.ORIGIN + '/reflow')] || []).length === 1);
    const before = await overlay(page).locator('.sticky').boundingBox();
    await page.evaluate(() => { document.getElementById('spacer').style.height = '300px'; });
    await page.waitForTimeout(1600);
    const after = await overlay(page).locator('.sticky').boundingBox();
    expect(Math.round(after.y - before.y)).toBeGreaterThanOrEqual(285);
    await expect(overlay(page).locator('.sticky')).not.toHaveClass(/moved/);
  });

  test('notes show by themselves on return when that setting is on', async ({ page, sw }) => {
    await setModules(sw, { autoNotes: true });
    await page.goto(URL_ARTICLE);
    await openOverlay(page, sw);
    await page.keyboard.press('s');
    await page.mouse.click(700, 300);
    await typingReady(page);
    await page.keyboard.type('comes back');
    await page.keyboard.press('Escape');
    await waitForStorage(sw, (all) => (all[KEY] || []).length === 1);
    await page.goto(site.ORIGIN + '/a');
    await page.goto(URL_ARTICLE);
    await expect(overlay(page).locator('.sticky')).toContainText('comes back');
    await expect(overlay(page).locator('#bar')).not.toHaveClass(/open/);
  });

  test('no page errors while drawing', async ({ page, sw }) => {
    await page.goto(URL_ARTICLE);
    await openOverlay(page, sw);
    for (const k of ['p', 'h', 'a']) {
      await page.keyboard.press(k);
      await drag(page, [200, 300], [500, 340]);
    }
    expect(page.pnErrors).toEqual([]);
  });
});
