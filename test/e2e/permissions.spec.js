// The shipped extension (not the test build): it must ask for nothing extra at install,
// and a module that is ticked but not allowed by Chrome must do nothing.
const { test, expect, storage, site } = require('./fixtures');

test.use({ variant: 'real' });

test.describe('permissions in the shipped build', () => {
  test('install grants no access to websites and no history or notification rights', async ({ sw }) => {
    const p = await sw.evaluate(() => chrome.permissions.getAll());
    expect(p.origins).toEqual([]);
    for (const x of ['webNavigation', 'tabs', 'alarms', 'notifications']) expect(p.permissions).not.toContain(x);
    expect(p.permissions).toEqual(expect.arrayContaining(['activeTab', 'scripting', 'storage', 'sidePanel']));
  });

  test('there is no host permission at all, and the settings page has no GIPHY key section', async ({ context, sw, extensionId }) => {
    const m = await sw.evaluate(() => chrome.runtime.getManifest());
    expect(m.host_permissions).toBeUndefined();
    expect(m.minimum_chrome_version).toBe('130');
    expect(m.web_accessible_resources).toEqual([{ resources: ['picker.html', 'editor.html'], matches: ['<all_urls>'], use_dynamic_url: true }]);
    expect((await sw.evaluate(() => chrome.permissions.getAll())).origins).toEqual([]);
    const o = await context.newPage();
    await o.goto(`chrome-extension://${extensionId}/options.html`);
    await expect(o.locator('body')).not.toContainText(/giphy/i);
    await expect(o.locator('#giphy, #saveGiphy')).toHaveCount(0);
  });

  test('every module stays off after install', async ({ context, extensionId }) => {
    const p = await context.newPage();
    await p.goto(`chrome-extension://${extensionId}/popup.html`);
    for (const m of ['autoNotes', 'rabbit', 'paste', 'capsule']) await expect(p.locator('#m-' + m)).not.toBeChecked();
    const o = await context.newPage();
    await o.goto(`chrome-extension://${extensionId}/options.html`);
    await expect(o.locator('#rhText')).not.toBeChecked();
    await expect(o.locator('#rhText')).toBeDisabled();
    await expect(p.locator('#m-readtime')).toHaveCount(0);
    await expect(p.locator('body')).not.toContainText('Read-Time');
  });

  test('a module ticked without Chrome permission records nothing and says it needs permission', async ({ context, page, sw, extensionId }) => {
    await sw.evaluate(async () => { await chrome.storage.local.set({ modules: { paste: true, rabbit: true, autoNotes: true, rhText: true } }); await syncScripts(); });
    expect(await sw.evaluate(() => chrome.scripting.getRegisteredContentScripts())).toEqual([]);
    await page.goto(site.ORIGIN + '/form');
    await page.locator('#copyme').selectText();
    await page.keyboard.press('ControlOrMeta+c');
    await page.goto(site.ORIGIN + '/a');
    await page.goto(site.ORIGIN + '/b');
    await page.waitForTimeout(800);
    const all = await storage(sw);
    expect(Object.keys(all).filter((k) => /^(pm:|rt:|rh:)/.test(k))).toEqual([]);
    expect(await sw.evaluate(() => PageNotesTextStore.shared.count())).toBe(0);
    const pop = await context.newPage();
    await pop.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(pop.locator('#s-paste')).toContainText('Needs Chrome permission');
  });

  test('without host access, the overlay cannot be forced onto a page from outside a click', async ({ page, sw }) => {
    await page.goto(site.ORIGIN + '/article');
    const r = await sw.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      return openOn(tab);
    });
    expect(r.ok).toBe(false);
  });
});
