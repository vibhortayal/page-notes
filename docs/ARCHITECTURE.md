# Page Notes architecture

Plain JavaScript, Manifest V3, no build step. This page covers where code runs, how the parts talk, what is stored, and how to change stored data safely.

## Files

| File | Job |
| --- | --- |
| `manifest.json` | Permissions, shortcuts, side panel |
| `background.js` | Service worker: opens the overlay, registers page scripts, runs migrations, Rabbit Hole trail, Time Capsule alarms |
| `content.js` | Drawing overlay, notes on the page, sharing |
| `picker.*` | Emoji and GIF picker, in an extension frame |
| `editor.*` | Text box of a text or sticky note while you edit it, in an extension frame |
| `frame.js`, `frame.css` | Shared frame code: accepts the private port from the page script |
| `lib/ports.js` | Checks every message between the page script and the frames |
| `lib/emoji.js` | Emoji list |
| `welcome.html`, `welcome.css`, `welcome-boot.js`, `welcome.js` | The welcome page and its sandbox (see Welcome page) |
| `lib/starter-gifs.js` | The GIF starter pack: GIPHY ids with a group and title, no GIFs |
| `modules.js` | Paste Memory capture on web pages |
| `lib/log.js` | Logger and the last-200 error list |
| `lib/migrate.js` | Data version and migration steps |
| `lib/core.js` | Storage keys, anchors, share link encode, decode and checks, GIPHY link parsing |
| `lib/textcore.js` | Page text search: passages, search and the "keep this page?" check (no storage, no DOM) |
| `lib/textstore.js` | Page text store in IndexedDB |
| `lib/modcore.js` | Trail, copies, notebook sorting, built-in AI prompts, capsules |
| `popup.*`, `options.*`, `rabbit.*`, `paste.*`, `capsule.*` | Extension screens |
| `scripts/` | Developer tools, not in the extension: `package.js` (builds and checks the release zip), `check-gifs.js`, `gif-preview.html` |

`lib/*.js` are classic scripts, not modules, so the same file works in every context and in Node tests. They set `self.PageNotesLog`, `PageNotesCore`, `PageNotesMods`, `PageNotesMigrate`, `PageNotesEmoji` and `PageNotesPorts`. `lib/log.js` always loads first.

## Where code runs

The contexts share nothing except `chrome.storage` and messages.

- **Service worker** (`background.js`, loads `lib/*` with `importScripts`). Chrome stops it when idle, so all listeners are at the top level and anything that must last is in storage.
- **Notes script** (`lib/log.js`, `lib/core.js`, `lib/emoji.js`, `lib/ports.js`, `content.js`). Injected on a click or shortcut, or on every page when "Show notes by themselves" is on. The overlay lives in a closed shadow root.
- **Extension frames** (`picker.html`, `editor.html`). Open inside the toolbar's shadow root while you pick an emoji or GIF, or edit a note's text. Keys typed there never reach the page.
- **Module script** (`lib/*`, `modules.js`). Registered on every page only while Paste Memory or page text search is on and site access is granted.
- **Extension pages** (popup, options, paste, rabbit side panel, capsule). Each loads `lib/log.js` first.

## Messages

All go to the service worker. Web pages can't send them. Unknown types are ignored.

| `type` | From | Does |
| --- | --- | --- |
| `capture` | notes script, in a tab | PNG of the visible tab for **Copy picture** |
| `count` | notes script, in a tab | Sets the badge to the note count |
| `open-overlay` | popup | Injects the notes script into `tabId` |
| `whats-new-seen` | popup, welcome page | Clears the "What's new" flag and the dot on the icon |
| `pn-toggle` | worker, to the welcome page | Toggles the toolbar on the welcome page, because a shortcut cannot inject a script into an extension page |
| `save-capsule` | popup | Saves a Time Capsule and sets its alarm |
| `capsule-again` | capsule page | Moves a capsule six months on |
| `rh-text` | module script, in a non-private tab | Stores one page's text for search. Refused unless page text is on, the map is not paused, the page is on the map and the site is allowed |

The worker also listens to shortcuts, install, update and startup (migrate, then sync page scripts), permission and `modules` changes (sync page scripts), navigation and tab events (Rabbit Hole), and alarms and notification clicks (Time Capsule).

There is no GIPHY message: the worker never fetches anything for GIFs.

## What is stored

All in `chrome.storage.local` unless noted.

| Key | Holds |
| --- | --- |
| `schemaVersion` | Data version. Missing means 1 (v0.2). Now 3 |
| `modules` | `{ autoNotes, rabbit, paste, capsule }` on or off |
| `pn:page:<origin><path>` | Notes for one page |
| `pn:site:<origin>` | Notes for a whole site |
| `pm:<id>` | One Paste Memory copy |
| `pm:exclude` | Sites never kept |
| `pm:org` | Notebooks, sections and learned rules |
| `pm:ai` | `'off'` when AI topics are off |
| `rh:graph` | Rabbit Hole map, 30 days, max 3000 pages |
| `rh:paused` | Map paused |
| `rh:textPrune` | Time of the last page text clean-up (at most hourly) |
| IndexedDB `pn-text`, store `pages` | Page text: `{ url, title, t, passages }`, max 100 MB, 30 days |
| `tc:<id>` | One Time Capsule |
| `welcomeSeen` | `true` once the welcome page was opened on install |
| `whatsNew` | Version string set by an update; shows the dot and the popup line |
| `debugLogging` | Debug logging on |
| `diag:errors` | Last 200 errors and warnings |
| `rh:tabs`, `rh:textSeeded`, `rh:focusSearch` (session storage) | Per-tab last visit, tabs already read, a "focus search" request; gone when Chrome closes |

`pn:`, `pm:`, `rh:`, `tc:` and `pn-text` hold the person's own data. A migration must never lose them by accident. The old `giphyKey` is gone: step 3 deletes it.

## Frames and the private port

**Why.** Sites like Gmail catch every letter key whose target is not an input. Our toolbar is in a closed shadow root, so the site can't see our text boxes as inputs and eats the letters. Keys typed in an extension frame stay in that frame.

**How they talk.** Never `window.postMessage` to the page.

1. `makeFrame` in `content.js` loads the frame at `<url>#<token>` (a random token).
2. After load it posts `init` with the token and one `MessageChannel` port to the extension's own origin.
3. `frame.js` accepts only the first `init` with the matching token, then drops the token and its listener.
4. All later messages use the port. `lib/ports.js` checks every message both ways and drops bad ones.

The page can't join: frames in a closed shadow root aren't in `window.frames`, and the page can't read the token.

| Frame | Sends to page | Page sends |
| --- | --- | --- |
| picker | `ready`, `tab`, `pick-emoji`, `pick-gif` (GIPHY media only), `close` | `init`, `tab` |
| editor | `ready`, `text` (max 2000), `done` | `init`, `focus`, `insert` (keys typed before the frame was ready) |

The picker sends the worker nothing. GIF pictures are plain images loaded from `media.giphy.com`.

**Manifest.** Only `picker.html` and `editor.html` are in `web_accessible_resources`, with `use_dynamic_url: true` so sites can't probe for the extension. That needs Chrome 130, so `minimum_chrome_version` is 130. The manifest has no `host_permissions`.

## The GIF starter pack

The GIF tab has no search and needs no key. The pack ships as data in `lib/starter-gifs.js`:

```js
{ group: 'Yes', id: 'm745dTCAxerHa', title: 'Nerd Yes', w: 200, h: 271 }
```

- **Ids only.** An entry is a GIPHY id, a title for screen readers and the size of the 200 pixel version. Page Notes never stores, copies or proxies a GIF.
- **Groups** in tab order: Yes, No, LOL, Wow, Thanks, Facepalm, Memes. 63 GIFs in all.
- **Tiles** show the still picture (`.../200w_s.gif`) and play the moving one (`.../200w.gif`) on hover or focus.
- **A pick** stores `https://media.giphy.com/media/<id>/giphy.gif` and a size. Share links and old GIF notes work as before.
- **Pasted links:** `PageNotesCore.parseGiphyInput(text)` finds the first GIPHY GIF in a link, a sentence, embed code or a media address. `gph.is` links and clips can't be read.
- **A GIF that won't load** becomes a quiet "GIF can't load here" tile, in the picker and on the page.
- **Open GIPHY** opens giphy.com with `chrome.tabs.create`, which needs no permission.

To change the pack: edit `lib/starter-gifs.js` (keep `w` at 200 and set `h` from the 200 pixel version), open `scripts/gif-preview.html`, run `npm run check:gifs` and `npm test`. A weekly workflow runs `check:gifs` and flags GIFs that GIPHY removed.

## Old copies after a reload

When the extension reloads, the script in an open page keeps running, cut off. A new copy sends `page-notes:takeover` on `document` and removes old `page-notes-root` elements; old copies clean up on that event. Every key and pointer handler also checks that `chrome.runtime.id` still exists and tears down if not.

## Page text search

- **Needs** all-sites access plus `webNavigation` and `tabs`. Without all three, nothing is kept, even with the box ticked.
- **Capture** (`modules.js`) takes the main article text, not menus, forms or hidden parts. It runs about 3 s after load and when the tab is hidden, at most every 30 s. `shouldKeep` in `lib/textcore.js` skips private, non-https and sensitive pages.
- **Private windows:** the worker refuses their messages and the map skips their tabs.
- **Store upgrades** are steps in `UPGRADES` in `lib/textstore.js`. They follow the migration rules below but don't change `schemaVersion`.

## Logging

```js
const log = self.PageNotesLog.logger('background');
log.error(msg, err); // also warn, info, debug
```

- Default level is warn. The **Debug logging** setting raises it to debug.
- Errors and warnings are also saved to `diag:errors` (last 200).
- Never log page text, note text, copied text or addresses. As a safety net, addresses are cut to the site and text to 300 characters.
- In a catch block: a real failure is `warn` or `error`. An expected case (worker asleep, page reloaded) is `debug` with a short reason. No empty catch blocks.

## Data migrations

`lib/migrate.js` updates stored data to the shape the code expects. It runs on install, update and browser start, before page scripts are registered.

It reads `schemaVersion` and runs each missing step in order, saving the new version after each one. If a step fails, it's logged and tried again at the next start. Data from a newer version than the code knows is left alone.

| Step | Change |
| --- | --- |
| 2 | v0.2 to v0.3: removes Read-Time Honesty data and gives back "all sites" access if nothing else needs it |
| 3 | v0.4.1 to v0.5: deletes the saved GIPHY key (`giphyKey`). Safe to run twice. Nothing else is touched |

### Add a step

1. In `lib/migrate.js`, raise `SCHEMA_VERSION` (say to 4).
2. Write `async function toVersion4(env)` and add it to `STEPS`. Use only `env.storage`, `env.permissions` and `env.log`, so tests can fake them.
3. Make it safe to run twice and safe to stop half way: write new data before you remove old data.
4. Add a test in `test/migrate.test.js`: old shape in, new shape out, the person's data untouched, run twice, and cut off half way. The fixtures in `test/fixtures/` (`v0.2-storage.json`, `v0.3-storage.json`, `v0.4.1-storage.json`) must still migrate all the way. Save a new fixture from the last release.
5. Add the step to the table above and to **Unreleased** in `CHANGELOG.md`.

Share links are not storage. They carry their own version (`v: 1`). Keep the old reader when you add a new one.

## Welcome page

`welcome.html`, `welcome.css`, `welcome-boot.js` and `welcome.js`. Opened by `handleInstalled` in `background.js` on a first install (`welcomeSeen` stops a second tab) and from the popup's **Take the tour**. An update opens no tab: `markWhatsNew` sets `whatsNew`, a `•` badge and the popup line.

- **The page is the sandbox.** Content scripts do not run on extension pages, so `welcome.html` loads the overlay itself: `welcome-boot.js` sets `self.__pnDemo = true`, then `lib/*` and `content.js`. In demo mode `content.js` loads and saves nothing, sends no badge count and no picture request, hides **Copy picture**, and tells the page what the person did with `page-notes:demo` events (`change`, `laser`, `spot`, `share`). `welcome.js` turns those into quest ticks. `__pageNotes.reset()` (only in demo mode) is **Clear my mess**.
- **The shortcut.** The worker cannot inject into an extension page, so `openOn` sends the welcome tab a `pn-toggle` message instead. The key cap on the page calls `toggle()` directly.
- **Click-through.** The drawing canvas covers the page, so in demo mode a click over a button inside an element marked `data-pn-click` (the quest card, the skip link, the key cap, the cards) is passed to that button.
- **Tests.** `test/e2e/welcome.spec.js`. The test build sets `WELCOME_ON_INSTALL` to `false` so that each test does not open a tab; one test runs on the real build and checks the tab opens exactly once.
