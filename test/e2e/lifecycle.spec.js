// What happens to your data when Chrome stops the background worker, and when the extension updates.
// Runs on the test build (permissions granted up front); the shipped manifest is not touched.
const { typingReady, test, expect, storage, setModules, openOverlay, overlay, waitForStorage, pageKey, site, stopWorker, wakeWorker, enableDeveloperMode } = require('./fixtures');
const v02 = require('../fixtures/v0.2-storage.json');
const v041 = require('../fixtures/v0.4.1-storage.json');
const S = require('../../lib/starter-gifs.js');

const ARTICLE = site.ORIGIN + '/article';
const KEY = pageKey(ARTICLE);

test.describe('background worker lifecycle', () => {
  test.setTimeout(75000);

  test('notes survive Chrome stopping the worker, new notes still save, and a Time Capsule alarm still fires', async ({ page, context, sw }) => {
    await setModules(sw, { capsule: true });
    await page.goto(ARTICLE);
    await openOverlay(page, sw);
    await page.keyboard.press('s');
    await page.mouse.click(700, 300);
    await typingReady(page);
    await page.keyboard.type('Before the worker stops');
    await page.keyboard.press('Escape');
    await waitForStorage(sw, (all) => (all[KEY] || []).some((n) => n.text === 'Before the worker stops'));

    // A capsule due in 10 seconds: its alarm is created by this run of the worker.
    const saved = await sw.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      return saveCapsule({ tabId: tab.id, preset: 'date', date: Date.now() + 10000, note: 'alarm across a restart', snapshot: false });
    });
    expect(saved.ok).toBe(true);
    const capKey = Object.keys(await storage(sw, 'tc:'))[0];
    expect(await sw.evaluate((k) => chrome.alarms.get(k).then((a) => !!a), capKey)).toBe(true);

    await stopWorker(context, sw);
    await wakeWorker(context, sw);

    // The alarm outlived the worker that created it, and the module settings are intact.
    expect(await sw.evaluate((k) => chrome.alarms.get(k).then((a) => !!a), capKey)).toBe(true);
    expect((await storage(sw, 'modules')).modules).toEqual({ capsule: true });

    // Open the toolbar again: the note is there, and a second one saves next to it.
    await page.reload();
    expect((await openOverlay(page, sw)).ok).toBe(true);
    await expect(overlay(page).locator('.sticky')).toContainText('Before the worker stops');
    await page.keyboard.press('s');
    await page.mouse.click(300, 500);
    await typingReady(page);
    await page.keyboard.type('After the worker stopped');
    await page.keyboard.press('Escape');
    const s = await waitForStorage(sw, (all) => (all[KEY] || []).length === 2);
    expect(s[KEY].map((n) => n.text).sort()).toEqual(['After the worker stopped', 'Before the worker stops']);

    // The alarm fires and the new worker handles it.
    const after = await waitForStorage(sw, (all) => all[capKey] && all[capKey].notified > 0, 25000);
    expect(after[capKey].note).toBe('alarm across a restart');
  });
});

test.describe('updating from v0.2', () => {
  test.setTimeout(75000);

  /** The fixture is real v0.2 data; its dates are moved to "now" so the 90-day Paste Memory clean-up does not age it out. */
  function seed() {
    const data = JSON.parse(JSON.stringify(v02));
    const REF = 1780000000000, shift = Date.now() - REF;
    Object.keys(data).forEach((k) => {
      if (/^pm:[^e]/.test(k)) data[k].t += shift;
      if (k === 'rh:graph') data[k].nodes.forEach((n) => { n.t += shift; });
    });
    return data;
  }

  test('v0.2 data is migrated when the extension updates, and everything the person made is still there', async ({ page, context, sw, extensionId }) => {
    const seeded = seed();
    // Let the install-time run of the worker finish first, so it cannot write over what we seed.
    await waitForStorage(sw, (a) => a.schemaVersion === 3 && a['test:installed']);
    // Put the browser in the state v0.2 left it in: no data version, read-time data, notes, copies, map, capsule.
    await sw.evaluate(async (data) => { await chrome.storage.local.clear(); await chrome.storage.local.set(data); }, seeded);
    const before = await storage(sw);
    expect(before.schemaVersion).toBeUndefined();
    expect(Object.keys(before).filter((k) => /^rtx?:/.test(k)).length).toBe(4);

    // Update: reload the unpacked extension, which Chrome reports as an update (it needs Developer mode on to do that).
    await enableDeveloperMode(context);
    const restarted = context.waitForEvent('serviceworker', { timeout: 20000 });
    sw.evaluate(() => { setTimeout(() => chrome.runtime.reload(), 100); }).catch(() => {});
    const sw2 = await restarted;
    expect(new URL(sw2.url()).host).toBe(extensionId);

    const all = await waitForStorage(sw2, (a) => a.schemaVersion === 3 && a['test:installed'], 20000);
    expect(all['test:installed'].reason).toBe('update');
    expect(Object.keys(all).filter((k) => /^rtx?:/.test(k))).toEqual([]);
    expect(all.modules).toEqual({ paste: true, rabbit: true, capsule: true });
    for (const k of Object.keys(seeded).filter((x) => /^(pn:|pm:|rh:|tc:)/.test(x))) expect(all[k], k).toEqual(seeded[k]);

    // The notes show on their page.
    await page.goto(ARTICLE);
    expect((await openOverlay(page, sw2)).ok).toBe(true);
    await expect(overlay(page).locator('.sticky')).toContainText('Check this against the Equal Earth map');

    // Paste Memory lists the old copies in the notebook layout.
    const paste = await context.newPage();
    const errors = [];
    paste.on('pageerror', (e) => errors.push(String(e)));
    await paste.goto(`chrome-extension://${extensionId}/paste.html`);
    const nav = paste.getByRole('navigation', { name: 'Notebooks' });
    await expect(nav.locator('[data-nb]')).toHaveText([/Sites/]);
    await nav.locator('[data-sec]', { hasText: 'pn-test.example' }).click();
    await expect(paste.locator('.page')).toHaveCount(2);
    await expect(paste.locator('#list')).toContainText('Every projection picks what to protect');
    await expect(paste.locator('#list')).toContainText('word0 word1 word2 word3');
    await expect(paste.locator('#list')).toContainText('en.wikipedia.org/wiki/Mercator_projection');
    expect(errors).toEqual([]);
    expect((await storage(sw2, 'pm:org'))['pm:org'].sections.map((x) => x.name)).toEqual(['pn-test.example']);
    expect((await storage(sw2)).schemaVersion).toBe(3);
  });
});

test.describe('updating from v0.4.1', () => {
  test.setTimeout(75000);

  /** Real v0.4.1 data (notes on a page and on a whole site, a GIF note, copies, the map, a capsule, a saved GIPHY key), dates moved to "now". */
  function seed() {
    const data = JSON.parse(JSON.stringify(v041));
    const REF = 1780000000000, shift = Date.now() - REF;
    Object.keys(data).forEach((k) => {
      if (/^pm:/.test(k) && Number.isFinite(data[k].t)) data[k].t += shift;
      if (k === 'rh:graph') data[k].nodes.forEach((n) => { n.t += shift; });
    });
    return data;
  }

  test('the saved GIPHY key is deleted, everything the person made stays, and the GIF tab works with no key', async ({ page, context, sw, extensionId }) => {
    const seeded = seed();
    await waitForStorage(sw, (a) => a.schemaVersion === 3 && a['test:installed']);
    // Put the browser in the state 0.4.1 left it in: data version 2 and a saved key.
    await sw.evaluate(async (data) => { await chrome.storage.local.clear(); await chrome.storage.local.set(data); }, seeded);
    const before = await storage(sw);
    expect(before.schemaVersion).toBe(2);
    expect(before.giphyKey).toBeTruthy();

    await enableDeveloperMode(context);
    const restarted = context.waitForEvent('serviceworker', { timeout: 20000 });
    sw.evaluate(() => { setTimeout(() => chrome.runtime.reload(), 100); }).catch(() => {});
    const sw2 = await restarted;
    expect(new URL(sw2.url()).host).toBe(extensionId);

    const all = await waitForStorage(sw2, (a) => a.schemaVersion === 3 && a['test:installed'], 20000);
    expect(all['test:installed'].reason).toBe('update');
    expect(all.giphyKey).toBeUndefined();
    expect(Object.keys(all).filter((k) => /giphy/i.test(k))).toEqual([]);
    expect(all.modules).toEqual(seeded.modules);
    for (const k of Object.keys(seeded).filter((x) => /^(pn:|pm:|rh:|tc:)/.test(x))) expect(all[k], k).toEqual(seeded[k]);

    // The page note and the note for the whole site show on the article.
    await page.goto(ARTICLE);
    expect((await openOverlay(page, sw2)).ok).toBe(true);
    await expect(overlay(page).locator('.sticky')).toContainText('Check this against the Equal Earth map');
    await expect(overlay(page).locator('.txt')).toContainText('Check dates on every article here');
    // The GIF note made with 0.4.1 still shows.
    await page.goto(site.ORIGIN + '/long');
    expect((await openOverlay(page, sw2)).ok).toBe(true);
    await expect(overlay(page).locator('.gif img')).toHaveAttribute('src', 'https://media.giphy.com/media/abc123/giphy.gif');

    // The GIF tab shows the starter pack, and nothing asked GIPHY's API for anything.
    await page.keyboard.press('g');
    const frame = page.frameLocator('page-notes-root #panel iframe');
    await expect(frame.locator('#gtabs button')).toHaveCount(S.GROUPS.length);
    await expect(frame.locator('#res .gifs:not([hidden]) button')).toHaveCount(S.inGroup('Yes').length);
    await expect(frame.locator('#gif')).not.toContainText(/\bkey\b/i);
    expect(require('./site.js').requests(context).api).toEqual([]);
  });
});
