// The four optional modules. The test build grants their permissions up front; the prompts are checked in permissions.spec.js.
const { test, expect, storage, setModules, waitForStorage, site } = require('./fixtures');
const copies = (all) => Object.entries(all).filter(([k, v]) => k.startsWith('pm:') && v && v.id).map(([, v]) => v);

/** Copy the selection the way a person does; also fire the copy event in case the shortcut is not passed on in headless mode. */
async function copy(page) {
  await page.keyboard.press('ControlOrMeta+c');
  await page.evaluate(() => document.dispatchEvent(new ClipboardEvent('copy', { bubbles: true })));
}

test.describe('Rabbit Hole Map', () => {
  test('records the trail of link clicks and finds the branch point', async ({ page, sw, extensionId }) => {
    await setModules(sw, { rabbit: true });
    await page.goto(site.ORIGIN + '/a');
    await page.click('#toB');
    await page.waitForURL('**/b');
    await page.click('#toC');
    await page.waitForURL('**/c');
    await page.goBack();
    await page.waitForURL('**/b');
    await page.click('#toD');
    await page.waitForURL('**/d');
    const s = await waitForStorage(sw, (all) => all['rh:graph'] && all['rh:graph'].nodes.length >= 4);
    const nodes = s['rh:graph'].nodes;
    const by = (p) => nodes.find((n) => n.url === site.ORIGIN + p);
    expect(by('/b').parent).toBe(by('/a').id);
    expect(by('/c').parent).toBe(by('/b').id);
    expect(by('/d').parent).toBe(by('/b').id);
    expect(nodes.filter((n) => n.url === site.ORIGIN + '/b').length).toBe(1);
    const panel = await page.context().newPage();
    await panel.goto(`chrome-extension://${extensionId}/rabbit.html`);
    await expect(panel.locator('#off')).toBeHidden();
  });

  test('pausing stops recording', async ({ page, sw }) => {
    await setModules(sw, { rabbit: true });
    await sw.evaluate(() => chrome.storage.local.set({ 'rh:paused': true }));
    await page.goto(site.ORIGIN + '/a');
    await page.click('#toB');
    await page.waitForURL('**/b');
    await page.waitForTimeout(500);
    expect((await storage(sw))['rh:graph']).toBeUndefined();
  });
});

test.describe('Paste Memory', () => {
  test.beforeEach(async ({ context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: site.ORIGIN });
  });

  test('keeps a copy with its source page and finds it in search; skips password fields', async ({ page, sw, extensionId }) => {
    await setModules(sw, { paste: true });
    await page.goto(site.ORIGIN + '/form');
    await page.locator('#copyme').selectText();
    await copy(page);
    await waitForStorage(sw, (all) => Object.keys(all).some((k) => k.startsWith('pm:') && k !== 'pm:exclude'));
    await page.locator('#pw').selectText();
    await copy(page);
    await page.waitForTimeout(500);
    const items = Object.entries(await storage(sw, 'pm:')).filter(([k]) => k !== 'pm:exclude').map(([, v]) => v);
    expect(items.length).toBe(1);
    expect(items[0].text).toContain('Greenland');
    expect(items[0].page.url).toBe(site.ORIGIN + '/form');
    expect(JSON.stringify(items)).not.toContain('hunter2');
    const p = await page.context().newPage();
    await p.goto(`chrome-extension://${extensionId}/paste.html`);
    await p.getByRole('searchbox', { name: 'Search copies' }).fill('greenland');
    await expect(p.locator('.item')).toHaveCount(1);
    await expect(p.locator('.item')).toContainText('From Form');
  });

  test('excluded sites are skipped', async ({ page, sw }) => {
    await setModules(sw, { paste: true });
    await sw.evaluate(() => chrome.storage.local.set({ 'pm:exclude': ['pn-test.example'] }));
    await page.goto(site.ORIGIN + '/form');
    await page.locator('#copyme').selectText();
    await copy(page);
    await page.waitForTimeout(800);
    expect(Object.keys(await storage(sw, 'pm:')).filter((k) => k !== 'pm:exclude')).toEqual([]);
  });
});

test.describe('Paste Memory notebooks', () => {
  test.beforeEach(async ({ context }) => {
    for (const origin of [site.ORIGIN, site.CSP_ORIGIN]) await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  });

  async function copyFrom(page, url, selector) {
    await page.goto(url);
    await page.locator(selector).first().selectText();
    await copy(page);
  }

  test('sorts copies into a site section with pages, keeps a lone copy in the Inbox, and learns from Move to and from a drag', async ({ page, sw, extensionId }) => {
    await setModules(sw, { paste: true });
    await copyFrom(page, site.ORIGIN + '/form', '#copyme');
    await copyFrom(page, site.ORIGIN + '/article', '#p1');
    await copyFrom(page, site.CSP_ORIGIN + '/', '#p1');
    await waitForStorage(sw, (all) => copies(all).length === 3);
    const p = await page.context().newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(String(e)));
    await p.goto(`chrome-extension://${extensionId}/paste.html`);
    await expect(p.locator('#c-inbox')).toHaveText('1');
    await expect(p.locator('#aiState')).toContainText(/Sorted by site|built-in AI/);
    const nav = p.getByRole('navigation', { name: 'Notebooks' });
    await expect(nav.locator('[data-nb]')).toHaveText([/Sites/]);
    await nav.locator('[data-sec]', { hasText: 'pn-test.example' }).click();
    await expect(p.locator('.page')).toHaveCount(2);
    await expect(p.locator('.page', { hasText: 'Form' })).toContainText('Copy this sentence about Greenland');
    const saved = await storage(sw, 'pm:org');
    expect(saved['pm:org'].sections.map((x) => x.name)).toEqual(['pn-test.example']);

    // Move to: the lone copy joins the section and a rule is learned.
    await p.locator('#v-inbox').click();
    await p.locator('.item select').selectOption({ label: 'pn-test.example' });
    await expect(p.locator('#list .warn')).toContainText('From now on, copies from strict-csp.example go there too');
    await expect(p.locator('#rules')).toContainText('strict-csp.example → pn-test.example');
    await expect(p.locator('#c-inbox')).toHaveText('0');

    // Make a notebook and a section, then drag a copy into it.
    await p.locator('#newNb').fill('Arya');
    await p.locator('#newNb').press('Enter');
    await p.getByRole('textbox', { name: 'New section name' }).fill('Ideas');
    await p.getByRole('textbox', { name: 'New section name' }).press('Enter');
    await nav.locator('[data-sec]', { hasText: 'pn-test.example' }).click();
    await p.locator('.item', { hasText: 'Mercator' }).dragTo(nav.locator('[data-sec]', { hasText: 'Ideas' }));
    await expect(p.locator('#rules')).toContainText('pn-test.example → Ideas');
    await nav.locator('[data-sec]', { hasText: 'Ideas' }).click();
    await expect(p.locator('.item')).toHaveCount(2);

    // A new copy from that site follows the learned rule.
    await copyFrom(page, site.ORIGIN + '/a', 'p');
    await waitForStorage(sw, (all) => copies(all).length === 4);
    await expect(nav.locator('[data-sec]', { hasText: 'Ideas' })).toContainText('3');
    expect(errors).toEqual([]);
  });

  test('copies from one rabbit-hole trail share a section that opens the trail map', async ({ page, sw, extensionId }) => {
    await setModules(sw, { paste: true, rabbit: true });
    await page.goto(site.ORIGIN + '/a');
    await page.locator('p').first().selectText();
    await copy(page);
    await page.click('#toB');
    await page.waitForURL('**/b');
    await page.locator('p').first().selectText();
    await copy(page);
    await waitForStorage(sw, (all) => copies(all).length === 2 && all['rh:graph'] && all['rh:graph'].nodes.length >= 2);
    const p = await page.context().newPage();
    await p.goto(`chrome-extension://${extensionId}/paste.html`);
    const nav = p.getByRole('navigation', { name: 'Notebooks' });
    await expect(nav.locator('[data-nb]')).toHaveText([/Rabbit holes/]);
    await nav.locator('[data-sec]', { hasText: 'Rabbit hole:' }).click();
    await expect(p.locator('.page')).toHaveCount(2);
    const [map] = await Promise.all([p.context().waitForEvent('page'), p.getByRole('button', { name: 'Open trail map' }).click()]);
    await map.waitForLoadState();
    expect(map.url()).toContain('rabbit.html?root=');
    await expect(map.locator('#path')).toContainText('Page A');
    await expect(map.locator('#path')).toContainText('Page B');
  });

  test('with Chrome\'s built-in AI, topics and notebooks come from the model on this computer', async ({ page, sw, extensionId }) => {
    await setModules(sw, { paste: true });
    await copyFrom(page, site.ORIGIN + '/form', '#copyme');
    await copyFrom(page, site.CSP_ORIGIN + '/', '#p1');
    await waitForStorage(sw, (all) => copies(all).length === 2);
    const p = await page.context().newPage();
    await p.addInitScript(() => {
      window.__asked = [];
      window.LanguageModel = {
        availability: async () => 'available',
        create: async () => ({
          prompt: async (text) => { window.__asked.push(text); return /Greenland|Strict CSP/.test(text) ? '{"topic":"Map facts","notebook":"Learning","sure":true}' : '{"topic":"x","notebook":"y","sure":false}'; },
          destroy() {}
        })
      };
    });
    await p.goto(`chrome-extension://${extensionId}/paste.html`);
    const nav = p.getByRole('navigation', { name: 'Notebooks' });
    await expect(nav.locator('[data-nb]', { hasText: 'Learning' })).toBeVisible();
    await expect(nav.locator('[data-sec]', { hasText: 'Map facts' })).toContainText('2');
    await expect(p.locator('#aiState')).toContainText('on this computer');
    expect(await p.evaluate(() => window.__asked.length)).toBe(2);
  });
});

test.describe('Time Capsule', () => {
  test('saves with a note and picture, comes back when due, and can be rescheduled', async ({ page, sw, extensionId }) => {
    await setModules(sw, { capsule: true });
    await page.goto(site.ORIGIN + '/article?token=abc');
    await page.bringToFront();
    const r = await sw.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      return saveCapsule({ tabId: tab.id, preset: '1w', note: 'check the map again', snapshot: true });
    });
    expect(r.ok).toBe(true);
    const s = await storage(sw, 'tc:');
    const cap = Object.values(s)[0];
    expect(cap.url).toBe(site.ORIGIN + '/article');
    expect(cap.snap.startsWith('data:image/jpeg')).toBe(true);
    expect(await sw.evaluate((k) => chrome.alarms.get(k).then((a) => !!a), 'tc:' + cap.id)).toBe(true);
    await sw.evaluate((id) => fireCapsule(id), cap.id);
    const after = (await storage(sw, 'tc:'))['tc:' + cap.id];
    expect(after.notified).toBeGreaterThan(0);
    const view = await page.context().newPage();
    await view.goto(`chrome-extension://${extensionId}/capsule.html?id=${cap.id}`);
    await expect(view.locator('body')).toContainText('check the map again');
    await expect(view.locator('img')).toHaveCount(1);
    await view.getByRole('button', { name: 'Remind me in 6 more months' }).click();
    await expect(view.getByRole('button', { name: /Back on/ })).toBeVisible();
  });

  test('a past date is refused', async ({ page, sw }) => {
    await setModules(sw, { capsule: true });
    await page.goto(site.ORIGIN + '/article');
    const r = await sw.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      return saveCapsule({ tabId: tab.id, preset: 'date', date: Date.now() - 1000 });
    });
    expect(r.error).toMatch(/future/);
  });
});

test.describe('modules stay off until turned on', () => {
  test('nothing is recorded with all modules off', async ({ page, sw }) => {
    await page.goto(site.ORIGIN + '/form');
    await page.locator('#copyme').selectText();
    await copy(page);
    await page.click('body');
    await page.goto(site.ORIGIN + '/long');
    await page.waitForTimeout(1500);
    const all = await storage(sw);
    expect(Object.keys(all).filter((k) => /^(pm:|rt:|rh:|tc:)/.test(k))).toEqual([]);
  });
});
