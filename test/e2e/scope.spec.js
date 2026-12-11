// "Show on: this page / all of <host>": what the switch says, where new notes go, and what Clear this page keeps.
const { test, expect, typingReady, openOverlay, overlay, drag, waitForStorage, pageKey, site } = require('./fixtures');

const URL_ARTICLE = site.ORIGIN + '/article';
const PAGE_KEY = pageKey(URL_ARTICLE);
const SITE_KEY = 'pn:site:' + site.ORIGIN;
const HOST = 'pn-test.example';

test.describe('which notes show where', () => {
  test.beforeEach(async ({ page, sw }) => {
    await page.goto(URL_ARTICLE);
    await openOverlay(page, sw);
  });

  test('the switch says where new notes show, in both positions', async ({ page }) => {
    const sw = overlay(page).locator('#bar [data-scope]');
    await expect(sw).toHaveText('Show on: this page');
    await expect(sw).toHaveAttribute('title', new RegExp('only on this page.*every page of ' + HOST));
    await expect(sw).toHaveAttribute('aria-label', new RegExp('^Show on: this page\\. .*every page of ' + HOST));
    await sw.click();
    await expect(sw).toHaveText('Show on: all of ' + HOST);
    await expect(sw).toHaveAttribute('title', new RegExp('every page of ' + HOST + '.*only on this page'));
    await expect(sw).toHaveAttribute('aria-label', new RegExp('^Show on: all of ' + HOST + '\\. '));
    await sw.click();
    await expect(sw).toHaveText('Show on: this page');
  });

  test('a note made in each position is saved under the right key, and Clear this page keeps the all-of-site one', async ({ page, sw }) => {
    const toggle = overlay(page).locator('#bar [data-scope]');
    await overlay(page).locator('#bar [data-tool="rect"]').click();
    await drag(page, [200, 300], [320, 360]);
    await waitForStorage(sw, (a) => (a[PAGE_KEY] || []).length === 1);
    await toggle.click();
    await drag(page, [400, 300], [520, 360]);
    const all = await waitForStorage(sw, (a) => (a[SITE_KEY] || []).length === 1);
    expect(all[PAGE_KEY]).toHaveLength(1);
    expect(all[SITE_KEY]).toHaveLength(1);

    await overlay(page).locator('#bar [data-act="list"]').click();
    const panel = overlay(page).locator('#panel');
    await expect(panel).toContainText('Box · all of ' + HOST);
    await expect(panel).not.toContainText('whole site');
    await expect(panel).toContainText('Keeps notes shown on all of ' + HOST);
    await panel.getByRole('button', { name: 'Clear this page' }).click();
    const after = await waitForStorage(sw, (a) => !a[PAGE_KEY]);
    expect(after[SITE_KEY]).toHaveLength(1);
    await expect(panel).toContainText('Notes here (1)');
  });

  test('an all-of-site note shows on another page of the site; a this-page note does not', async ({ page, sw }) => {
    await overlay(page).locator('#bar [data-tool="sticky"]').click();
    await page.mouse.click(500, 300);
    await typingReady(page);
    await page.keyboard.type('only here');
    await page.keyboard.press('Escape');
    await overlay(page).locator('#bar [data-scope]').click();
    await page.mouse.click(500, 500);
    await typingReady(page);
    await page.keyboard.type('everywhere');
    await page.keyboard.press('Escape');
    await waitForStorage(sw, (a) => (a[SITE_KEY] || []).some((n) => n.text === 'everywhere') && (a[PAGE_KEY] || []).some((n) => n.text === 'only here'));
    await page.goto(site.ORIGIN + '/long');
    expect((await openOverlay(page, sw)).ok).toBe(true);
    await expect(overlay(page).locator('.sticky')).toHaveCount(1);
    await expect(overlay(page).locator('.sticky .bd')).toHaveText('everywhere');
  });
});
