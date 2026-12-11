// Playwright fixtures: a real Chromium with the test build of Page Notes loaded.
const base = require('@playwright/test');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { build } = require('./build-test-ext');
const site = require('./site');

const BUILDS = { test: build('test'), real: build('real') };

const test = base.test.extend({
  variant: ['test', { option: true }],
  context: async ({ variant }, use) => {
    const EXT = BUILDS[variant];
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pn-e2e-'));
    // PN_CHROME=/path/to/chrome runs the suite on another Chrome (for example the oldest one we support).
    const context = await base.chromium.launchPersistentContext(dir, {
      ...(process.env.PN_CHROME ? { executablePath: process.env.PN_CHROME } : { channel: 'chromium' }),
      headless: !process.env.HEADED,
      viewport: { width: 1280, height: 800 },
      args: ['--disable-extensions-except=' + EXT, '--load-extension=' + EXT]
    });
    await site.serve(context);
    await use(context);
    await context.close();
    fs.rmSync(dir, { recursive: true, force: true });
  },
  sw: async ({ context }, use) => {
    let [worker] = context.serviceWorkers();
    if (!worker) worker = await context.waitForEvent('serviceworker');
    await use(worker);
  },
  extensionId: async ({ sw }, use) => { await use(new URL(sw.url()).host); },
  page: async ({ context }, use) => {
    const page = context.pages()[0] || await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.pnErrors = errors;
    await use(page);
  }
});

const expect = base.expect;

/* ---------- helpers ---------- */

/** Read chrome.storage.local from the extension's service worker. */
async function storage(sw, prefix) {
  const all = await sw.evaluate(() => chrome.storage.local.get(null));
  if (!prefix) return all;
  return Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith(prefix)));
}

/** Turn modules on and wait until the worker has registered its page scripts. */
async function setModules(sw, modules) {
  await sw.evaluate(async (m) => { await chrome.storage.local.set({ modules: m }); await syncScripts(); }, modules);
}

/** Open the drawing toolbar on the tab showing this page, as the shortcut does. */
async function openOverlay(page, sw) {
  await page.bringToFront();
  const url = page.url();
  const r = await sw.evaluate(async (u) => {
    const tabs = await chrome.tabs.query({});
    const tab = tabs.find((t) => t.url === u) || tabs.find((t) => t.active);
    return openOn(tab);
  }, url);
  if (r && r.ok) await page.locator('page-notes-root #bar.open').waitFor();
  return r;
}

const overlay = (page) => page.locator('page-notes-root');

/**
 * Wait until a Page Notes frame (the note editor or the picker) says its own text box has the keyboard, as a person
 * would before typing. The page side can report "focused" a few milliseconds before the browser routes keys to a frame
 * in another process, and keys typed in that gap go to the page; the frame's own document.hasFocus() closes it.
 */
async function typingReady(page, timeout = 8000) {
  await base.expect.poll(async () => {
    for (const f of page.frames()) {
      if (!f.url().startsWith('chrome-extension://')) continue;
      const ok = await f.evaluate(() => document.hasFocus() && !!document.activeElement && (document.activeElement.isContentEditable || document.activeElement.localName === 'input')).catch(() => false);
      if (ok) return true;
    }
    return false;
  }, { timeout, message: 'a Page Notes frame never got the keyboard' }).toBe(true);
}

/** Drag the mouse across the page in small steps. */
async function drag(page, from, to, steps = 12) {
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) await page.mouse.move(from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps);
  await page.mouse.up();
}

/** Wait for a storage condition to become true. */
async function waitForStorage(sw, fn, timeout = 8000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    last = await storage(sw);
    if (fn(last)) return last;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('storage condition not met; last keys: ' + Object.keys(last || {}).join(', '));
}

/** Run the extension's worker like Chrome does when it stops an idle one: close its target through the DevTools protocol. */
async function stopWorker(context, sw) {
  const id = new URL(sw.url()).host;
  await sw.evaluate(() => { self.__pnWorkerRun = true; });
  const page = context.pages()[0] || await context.newPage();
  const cdp = await context.newCDPSession(page);
  try {
    const { targetInfos } = await cdp.send('Target.getTargets');
    const target = targetInfos.find((t) => t.type === 'service_worker' && t.url.startsWith('chrome-extension://' + id + '/'));
    if (!target) throw new Error('the extension service worker is not running');
    const r = await cdp.send('Target.closeTarget', { targetId: target.targetId });
    if (!r.success) throw new Error('Chrome refused to close the service worker');
  } finally {
    await cdp.detach().catch(() => {});
  }
}

/** Newer Chrome only reloads unpacked extensions with Developer mode on (it disables them otherwise). Turn it on the way the chrome://extensions toggle does. */
async function enableDeveloperMode(context) {
  const p = await context.newPage();
  await p.goto('chrome://extensions');
  await p.evaluate(() => new Promise((resolve, reject) => {
    chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }, () => (chrome.runtime.lastError ? reject(new Error(chrome.runtime.lastError.message)) : resolve()));
  }));
  await p.close();
}

const race = (p, ms, v) => Promise.race([p, new Promise((r) => setTimeout(() => r(v), ms))]);

/** Wake a stopped worker the way a real event does (a message from an extension page) and wait until it is a fresh run. */
async function wakeWorker(context, sw) {
  const id = new URL(sw.url()).host;
  const p = await context.newPage();
  await p.goto(`chrome-extension://${id}/options.html`);
  await p.evaluate(() => chrome.runtime.sendMessage({ type: 'wake-up' }).catch(() => {}));
  await p.close();
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    const marker = await race(sw.evaluate(() => self.__pnWorkerRun).catch(() => 'error'), 2000, 'busy');
    if (marker === undefined) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('the service worker did not start again');
}

const pageKey = (url) => require('../../lib/core.js').pageKey(url);

module.exports = { test, expect, typingReady, storage, setModules, openOverlay, overlay, drag, waitForStorage, pageKey, site, stopWorker, wakeWorker, enableDeveloperMode };
