// Every panel (emoji/GIF picker, notes list, Share) has a header with its name and a × button that closes it,
// by mouse and by keyboard, and focus goes back to the toolbar. Escape still closes.
const { test, expect, typingReady, openOverlay, overlay, site } = require('./fixtures');

const SITES = [['a normal site', site.ORIGIN + '/article'], ['a Gmail-like site', site.MAIL_ORIGIN + '/inbox']];

const closeButton = (page, where) => overlay(page).locator(where).getByRole('button', { name: 'Close', exact: true });

/** Is the keyboard focus on a toolbar control (the opener), not lost on the page? */
async function focusIsOnToolbar(page) {
  await expect.poll(() => page.evaluate(() => {
    const a = document.querySelector('page-notes-root').shadowRoot.activeElement;
    return !!a && !!a.closest('#bar');
  })).toBe(true);
}

async function focusedName(page) {
  return page.evaluate(() => {
    const a = document.querySelector('page-notes-root').shadowRoot.activeElement;
    return a ? (a.getAttribute('aria-label') || a.textContent) : null;
  });
}

async function addNote(page) {
  await overlay(page).locator('#bar [data-tool="sticky"]').click();
  await page.mouse.click(520, 360);
  await typingReady(page);
  await page.keyboard.type('a note');
  await page.keyboard.press('Escape');
  await expect(overlay(page).locator('.sticky .bd')).toHaveText('a note');
}

const PANELS = [
  { name: 'emoji and GIF picker', where: '#panel', title: 'Emoji and GIFs', open: (page) => overlay(page).locator('#bar [data-tool="emoji"]').click(), prep: async () => {}, key: 'Shift+Tab' },
  { name: 'notes list', where: '#panel', title: /Notes here/, open: (page) => overlay(page).locator('#bar [data-act="list"]').click(), prep: async () => {}, key: 'Tab' },
  { name: 'Share window with no notes', where: '#modal', title: 'Share your notes on this page', open: (page) => overlay(page).locator('#bar [data-act="share"]').click(), prep: async () => {}, key: 'Tab' },
  { name: 'Share window with notes', where: '#modal', title: 'Share your notes on this page', open: (page) => overlay(page).locator('#bar [data-act="share"]').click(), prep: addNote, key: 'Tab' }
];

for (const [siteName, url] of SITES) {
  test.describe('closing panels on ' + siteName, () => {
    test.beforeEach(async ({ page, sw }) => {
      await page.goto(url);
      expect((await openOverlay(page, sw)).ok).toBe(true);
    });

    for (const p of PANELS) {
      test(p.name + ': header names it and × closes it with the mouse', async ({ page }) => {
        await p.prep(page);
        await p.open(page);
        const box = overlay(page).locator(p.where);
        await expect(box).toBeVisible();
        await expect(box.locator('.ph h3')).toHaveText(p.title);
        await closeButton(page, p.where).click();
        await expect(box).toBeHidden();
        await focusIsOnToolbar(page);
      });

      test(p.name + ': × is reachable with the keyboard and closes with Enter or Space', async ({ page }) => {
        await p.prep(page);
        for (const activate of ['Enter', 'Space']) {
          await p.open(page);
          const box = overlay(page).locator(p.where);
          await expect(box).toBeVisible();
          if (p.where === '#panel' && p.title === 'Emoji and GIFs') {
            await expect(page.frameLocator('page-notes-root #panel iframe').getByRole('searchbox', { name: 'Search emoji' })).toBeFocused();
          }
          // The picker frame has its two tab buttons before the search box, so Shift+Tab takes a few presses to reach the ×.
          for (let i = 0; i < 4 && (await focusedName(page)) !== 'Close'; i++) await page.keyboard.press(p.key);
          await expect.poll(() => focusedName(page)).toBe('Close');
          await page.keyboard.press(activate);
          await expect(box).toBeHidden();
          await focusIsOnToolbar(page);
        }
      });
    }

    test('Escape closes the picker from inside its frame, and the notes list and Share from the page', async ({ page }) => {
      await overlay(page).locator('#bar [data-tool="gif"]').click();
      const frame = page.frameLocator('page-notes-root #panel iframe');
      await expect(frame.getByRole('button', { name: 'Yes', exact: true })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(overlay(page).locator('#panel')).toBeHidden();
      await focusIsOnToolbar(page);
      await overlay(page).locator('#bar [data-act="list"]').click();
      await expect(overlay(page).locator('#panel')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(overlay(page).locator('#panel')).toBeHidden();
      await overlay(page).locator('#bar [data-act="share"]').click();
      await expect(overlay(page).locator('#modal')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(overlay(page).locator('#modal')).toBeHidden();
      await expect(overlay(page).locator('#bar')).toBeVisible();
    });
  });
}
