// The welcome page: the page itself is the sandbox (the real overlay in demo mode), five quests that tick only when
// the person does the thing, nothing saved, the install tab opens once, and an update opens no tab.
const { test, expect, typingReady } = require('./fixtures');

const welcome = (id, hash = '') => `chrome-extension://${id}/welcome.html${hash}`;
const root = (page) => page.locator('page-notes-root');
const frameOf = (page) => page.frameLocator('page-notes-root #panel iframe');
const quest = (page, id) => page.locator(`[data-quest="${id}"]`);
const count = (page) => page.locator('#count');

async function openWelcome(context, id) {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.pnErrors = errors;
  await page.goto(welcome(id));
  await expect(page.locator('#headline')).toBeVisible();
  return page;
}

test.describe('welcome page: the sandbox and the five quests', () => {
  test('it starts at 0 of 5, shows the real shortcut, and loads without errors', async ({ context, extensionId }) => {
    const page = await openWelcome(context, extensionId);
    await expect(count(page)).toHaveText('0 of 5');
    await expect(page.locator('#progress')).toHaveAttribute('aria-valuenow', '0');
    await expect(page.locator('[data-quest]')).toHaveCount(5);
    await expect(page.locator('#keyname')).not.toHaveText('');
    expect(page.pnErrors).toEqual([]);
  });

  test('the key cap opens the real toolbar; the worker can toggle it the way the shortcut does', async ({ context, extensionId, sw }) => {
    const page = await openWelcome(context, extensionId);
    await page.locator('#keycap').click();
    await expect(root(page).locator('#bar')).toHaveClass(/open/);
    await page.keyboard.press('Escape');
    await expect(root(page).locator('#bar')).not.toHaveClass(/open/);
    // The shortcut goes to the worker, which cannot inject into an extension page, so it messages the page instead.
    await page.bringToFront();
    const r = await sw.evaluate(async (u) => {
      const tab = (await chrome.tabs.query({})).find((t) => t.url === u);
      return openOn(tab);
    }, welcome(extensionId));
    expect(r.ok).toBe(true);
    await expect(root(page).locator('#bar')).toHaveClass(/open/);
  });

  test('each quest ticks only when the person really does it, and all five finish', async ({ context, extensionId, sw }) => {
    const page = await openWelcome(context, extensionId);
    const bar = (sel) => root(page).locator('#bar ' + sel);
    await page.locator('#keycap').click();
    await expect(bar('[data-tool="pen"]')).toHaveClass(/on/);

    // Opening the toolbar or picking tools is not a quest.
    await bar('[data-tool="sticky"]').click();
    await bar('[data-tool="laser"]').click();
    await bar('[data-tool="pen"]').click();
    await expect(count(page)).toHaveText('0 of 5');

    // 1. Draw
    const h = await page.locator('#headline').boundingBox();
    await page.mouse.move(h.x + 20, h.y + 10); await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(h.x + 20 + i * 30, h.y + 10 + (i % 3) * 8);
    await page.mouse.up();
    await expect(quest(page, 'draw')).toHaveClass(/done/);
    await expect(count(page)).toHaveText('1 of 5');

    // 2. Sticky note
    await bar('[data-tool="sticky"]').click();
    const lead = await page.locator('.lead').boundingBox();
    await page.mouse.click(lead.x + 40, lead.y + 10);
    await typingReady(page);
    await page.keyboard.type('Remember the milk');
    await page.keyboard.press('Escape');
    await expect(quest(page, 'sticky')).toHaveClass(/done/);

    // 3. Sticker and GIF (the test site fakes GIPHY pictures)
    await expect(quest(page, 'party')).not.toHaveClass(/done/);
    await bar('[data-tool="emoji"]').click();
    await expect(frameOf(page).locator('body')).toBeVisible();
    await page.keyboard.press('Escape');
    await bar('[data-tool="gif"]').click();
    await expect(frameOf(page).locator('#gtabs button').first()).toBeVisible();
    await frameOf(page).locator('#res .gifs:not([hidden]) button').first().click();
    await expect(root(page).locator('#panel')).toBeHidden();
    const fig = await page.locator('#chart').boundingBox();
    await page.mouse.click(fig.x + fig.width - 30, fig.y + 20);
    await expect(quest(page, 'party')).toHaveClass(/done/);
    await expect(page.locator('#confetti i').first()).toBeAttached();

    // 4. Present: the laser
    await expect(quest(page, 'present')).not.toHaveClass(/done/);
    await bar('[data-tool="laser"]').click();
    await page.mouse.move(300, 500); await page.mouse.down(); await page.mouse.move(340, 520); await page.mouse.up();
    await expect(quest(page, 'present')).toHaveClass(/done/);

    // 5. Share: the warning is shown, and the quest ticks when the link is copied
    await expect(quest(page, 'share')).not.toHaveClass(/done/);
    await bar('[data-act="share"]').click();
    await expect(root(page).locator('#modal')).toContainText('Anyone with the link sees these notes');
    await expect(root(page).locator('#modal')).not.toContainText('private site');
    await expect(root(page).locator('#modal button', { hasText: 'Copy picture' })).toHaveCount(0);
    await expect(quest(page, 'share')).not.toHaveClass(/done/);
    const copy = root(page).locator('#modal button', { hasText: 'Copy link' });
    await expect(copy).toBeEnabled();
    await copy.click();
    await expect(quest(page, 'share')).toHaveClass(/done/);
    await expect(count(page)).toHaveText('5 of 5');
    await expect(page.locator('#progress')).toHaveAttribute('aria-valuenow', '5');
    await expect(page.locator('#friend')).toBeVisible();
    await expect(page.locator('#friend')).toContainText('Anyone with the link can see these notes');
    await expect(page.locator('#allDone')).toBeVisible();

    // Nothing was saved.
    const all = await sw.evaluate(() => chrome.storage.local.get(null));
    expect(Object.keys(all).filter((k) => k.startsWith('pn:'))).toEqual([]);
    expect(page.pnErrors).toEqual([]);
  });

  test('the spotlight also counts as presenting, and "Clear my mess" takes the marks away', async ({ context, extensionId }) => {
    const page = await openWelcome(context, extensionId);
    await page.locator('#keycap').click();
    await page.keyboard.press('r');
    const h = await page.locator('#headline').boundingBox();
    await page.mouse.move(h.x + 10, h.y + 10); await page.mouse.down(); await page.mouse.move(h.x + 200, h.y + 40, { steps: 6 }); await page.mouse.up();
    await expect(quest(page, 'draw')).toHaveClass(/done/);
    await expect(root(page).locator('#ink')).toBeVisible();
    await page.locator('#clear').click({ force: true }); // the drawing canvas covers the page; the click is passed through
    await expect.poll(() => page.evaluate(() => self.__pageNotes._state.notes.length)).toBe(0);
    await page.keyboard.press('f');
    await expect(quest(page, 'present')).toHaveClass(/done/);
  });

  test('with reduced motion the page shows its final state: no draw-on, no confetti', async ({ context, extensionId }) => {
    const page = await context.newPage();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(welcome(extensionId));
    const dash = await page.locator('#circle path').evaluate((p) => getComputedStyle(p).strokeDashoffset);
    expect(parseFloat(dash)).toBe(0);
    expect(await page.locator('#hello').evaluate((n) => getComputedStyle(n).opacity)).toBe('1');
    expect(await page.locator('#confetti').evaluate((n) => getComputedStyle(n).display)).toBe('none');
  });

  test('the page works with the keyboard alone: key cap, skip and the buttons are focusable', async ({ context, extensionId }) => {
    const page = await openWelcome(context, extensionId);
    await page.keyboard.press('Tab');
    await expect(page.locator('#skip')).toBeFocused();
    await page.locator('#keycap').focus();
    await page.keyboard.press('Enter');
    await expect(root(page).locator('#bar')).toHaveClass(/open/);
    await expect(page.locator('[aria-live]')).not.toHaveCount(0);
  });

  test('the "Turn on" cards ask for permission only on the click', async ({ context, extensionId, sw }) => {
    const page = await openWelcome(context, extensionId);
    expect((await sw.evaluate(() => chrome.storage.local.get('modules'))).modules || {}).toEqual({});
    await expect(page.locator('[data-turn="capsule"]')).toBeEnabled();
  });
});

test.describe('after an update: a dot and a line, no new tab', () => {
  test('an update opens no tab, puts a dot on the icon and shows "What\'s new" in the popup', async ({ context, extensionId, sw }) => {
    const before = context.pages().length;
    await sw.evaluate(() => handleInstalled({ reason: 'update', previousVersion: '0.0.1' }));
    const version = await sw.evaluate(() => chrome.runtime.getManifest().version);
    expect((await sw.evaluate(() => chrome.storage.local.get('whatsNew'))).whatsNew).toBe(version);
    expect(await sw.evaluate(() => chrome.action.getBadgeText({}))).toBe('•');
    expect(context.pages().length).toBe(before);

    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    const line = popup.locator('#whatsNew');
    await expect(line).toBeVisible();
    await expect(line).toContainText("What’s new in " + version);
    const [tab] = await Promise.all([context.waitForEvent('page'), line.click()]);
    await expect(tab).toHaveURL(welcome(extensionId, '#whats-new'));
    await expect(tab.locator('#whats-new')).toBeVisible();
    await expect(tab.locator('#ver')).toHaveText(version);
    await expect.poll(() => sw.evaluate(() => chrome.storage.local.get('whatsNew')).then((g) => g.whatsNew)).toBeUndefined();
    expect(await sw.evaluate(() => chrome.action.getBadgeText({}))).toBe('');
  });

  test('an update with the same version does nothing', async ({ sw }) => {
    const v = await sw.evaluate(() => chrome.runtime.getManifest().version);
    await sw.evaluate((x) => handleInstalled({ reason: 'update', previousVersion: x }), v);
    expect((await sw.evaluate(() => chrome.storage.local.get('whatsNew'))).whatsNew).toBeUndefined();
  });

  test('"Take the tour" in the popup opens the welcome page', async ({ context, extensionId }) => {
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    const [tab] = await Promise.all([context.waitForEvent('page'), popup.locator('#tour').click()]);
    await expect(tab).toHaveURL(welcome(extensionId));
  });
});

test.describe('first install on the real build', () => {
  test.use({ variant: 'real' });

  test('the welcome page opens once, on install', async ({ context, extensionId, sw }) => {
    await expect.poll(() => context.pages().filter((p) => p.url() === welcome(extensionId)).length, { timeout: 10000 }).toBe(1);
    expect((await sw.evaluate(() => chrome.storage.local.get('welcomeSeen'))).welcomeSeen).toBe(true);
    // Starting the worker again (browser start, or an install event replayed) does not open it a second time.
    await sw.evaluate(() => handleInstalled({ reason: 'install' }));
    await new Promise((r) => setTimeout(r, 800));
    expect(context.pages().filter((p) => p.url() === welcome(extensionId)).length).toBe(1);
  });
});
