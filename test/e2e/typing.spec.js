// Typing must work on pages whose own keyboard shortcuts swallow letters (Gmail), because the text boxes and
// search fields are in extension frames: keys typed there never reach the page.
// Real keystrokes only (page.keyboard.type), never fill: fill() skips the key events a site's handlers act on.
const { test, expect, typingReady, openOverlay, overlay, waitForStorage, pageKey, site } = require('./fixtures');

const TEXT = 'vphratsjglfbe and a full sentence';
const SITES = [['a normal site', site.ORIGIN + '/article'], ['a Gmail-like site', site.MAIL_ORIGIN + '/inbox']];

const panelFrame = (page) => page.frameLocator('page-notes-root #panel iframe');
const bar = (page, sel) => overlay(page).locator('#bar ' + sel);

const hasKeyboard = typingReady;

async function eaten(page) { return page.evaluate(() => window.__eaten || 0); }
async function pageSearchBox(page) { return page.evaluate(() => { const q = document.getElementById('q'); return q ? q.value : ''; }); }

async function expectUntouched(page) {
  expect(await eaten(page)).toBe(0);
  expect(await pageSearchBox(page)).toBe('');
}

for (const [name, url] of SITES) {
  test.describe('typing on ' + name, () => {
    test.beforeEach(async ({ page, sw }) => {
      await page.goto(url);
      expect((await openOverlay(page, sw)).ok).toBe(true);
    });

    for (const [kind, tool] of [['text note', 'text'], ['sticky note', 'sticky']]) {
      test('every letter reaches a ' + kind, async ({ page, sw }) => {
        await bar(page, `[data-tool="${tool}"]`).click();
        await page.mouse.click(520, 320);
        await hasKeyboard(page);
        await page.keyboard.type(TEXT);
        await expect(page.frameLocator('page-notes-root iframe.ed').getByRole('textbox')).toHaveText(TEXT);
        await expectUntouched(page);
        await page.keyboard.press('Escape');
        const key = pageKey(page.url());
        const all = await waitForStorage(sw, (a) => (a[key] || []).some((n) => n.type === tool && n.text === TEXT));
        expect(all[key]).toHaveLength(1);
        await expect(overlay(page).locator(tool === 'text' ? '.txt' : '.sticky .bd')).toHaveText(TEXT);
        await expectUntouched(page);
      });
    }

    test('every letter reaches the emoji search', async ({ page }) => {
      await bar(page, '[data-tool="emoji"]').click();
      const search = panelFrame(page).getByRole('searchbox', { name: 'Search emoji' });
      await expect(search).toBeVisible();
      await hasKeyboard(page);
      await page.keyboard.type(TEXT);
      await expect(search).toHaveValue(TEXT);
      await expectUntouched(page);
    });

    test('every letter reaches the GIF paste box (there is no GIF search any more)', async ({ page }) => {
      await bar(page, '[data-tool="gif"]').click();
      const frame = panelFrame(page);
      await expect(frame.getByRole('searchbox')).toHaveCount(0);
      const paste = frame.getByRole('textbox', { name: 'Paste a GIPHY link' });
      await expect(paste).toBeVisible();
      await paste.click();
      await hasKeyboard(page);
      await page.keyboard.type(TEXT);
      await expect(paste).toHaveValue(TEXT);
      await expectUntouched(page);
    });
  });
}

test.describe('typing under a strict Content-Security-Policy', () => {
  test('the frames load and typing works', async ({ page, sw }) => {
    const url = site.CSP_ORIGIN + '/';
    await page.goto(url);
    expect((await openOverlay(page, sw)).ok).toBe(true);
    await bar(page, '[data-tool="sticky"]').click();
    await page.mouse.click(520, 320);
    await hasKeyboard(page);
    await page.keyboard.type(TEXT);
    await expect(page.frameLocator('page-notes-root iframe.ed').getByRole('textbox')).toHaveText(TEXT);
    await page.keyboard.press('Escape');
    await waitForStorage(sw, (a) => (a[pageKey(url)] || []).some((n) => n.text === TEXT));
    await bar(page, '[data-tool="emoji"]').click();
    const search = panelFrame(page).getByRole('searchbox', { name: 'Search emoji' });
    await expect(search).toBeVisible();
    await hasKeyboard(page);
    await page.keyboard.type(TEXT);
    await expect(search).toHaveValue(TEXT);
  });
});

test.describe('frames are private to the extension', () => {
  test('the page has no handle on a frame, and typing still works', async ({ page, sw }) => {
    await page.goto(site.MAIL_ORIGIN + '/inbox');
    await openOverlay(page, sw);
    await bar(page, '[data-tool="emoji"]').click();
    const search = panelFrame(page).getByRole('searchbox', { name: 'Search emoji' });
    await expect(search).toBeVisible();
    // Frames inside the closed shadow root are not in window.frames, so the page cannot post to them or read their address.
    expect(await page.evaluate(() => ({ frames: window.frames.length, iframes: document.querySelectorAll('iframe').length }))).toEqual({ frames: 0, iframes: 0 });
    await hasKeyboard(page);
    await page.keyboard.type('still works');
    await expect(search).toHaveValue('still works');
  });
});
