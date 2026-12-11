# Page Notes architecture

Plain JavaScript, Manifest V3, no build step. This page is the map: where code runs, how the parts talk, what is stored where, and how to change stored data safely.

## Contexts

Code runs in six kinds of places. They share nothing except `chrome.storage` and messages.

| Context | Files | Lives | Notes |
| --- | --- | --- | --- |
| **Service worker** | `background.js` (loads `lib/log.js`, `lib/core.js`, `lib/modcore.js`, `lib/migrate.js` with `importScripts`) | Chrome starts it for an event and stops it when idle. Nothing in memory survives, so every listener is added at the top level and anything that must last is in storage | Opens the overlay, registers page scripts, runs migrations, Rabbit Hole trail, Time Capsule alarms |
| **Notes content script** | `lib/log.js`, `lib/core.js`, `lib/emoji.js`, `lib/ports.js`, `content.js` (`NOTE_FILES`) | One per page, in an isolated world. Injected on a click or shortcut (`activeTab`), or on every page when "Show notes automatically" is on | The drawing overlay in a closed shadow root, notes, share links |
| **Extension frames** | `picker.html` + `picker.js`, `editor.html` + `editor.js` (both with `frame.js`, `frame.css`, `lib/log.js`, `lib/ports.js`; the picker also `lib/core.js`, `lib/emoji.js`, `lib/starter-gifs.js`) | A picker frame while the emoji/GIF panel is open; an editor frame while one text or sticky note is edited. Inside the notes toolbar's closed shadow root | Take the typing. A frame is an extension page, so key events in it never reach the page's own scripts |
| **Module content script** | `lib/log.js`, `lib/core.js`, `lib/modcore.js`, `modules.js` (`MOD_FILES`) | Registered for every page only while Paste Memory is on and site access is granted | Records copies |
| **Extension pages** | `popup.html`, `options.html`, `paste.html`, `rabbit.html` (side panel), `capsule.html`, each with its `.js` | While open | Each loads `lib/log.js` first, then `lib/core.js` / `lib/modcore.js` where it needs them |
| **Tests** | `test/` | Node, jsdom, and Chromium with the extension loaded | See the README |

`lib/*.js` are classic scripts, not modules, so one file works in all of the contexts above and in Node tests. Each ends with `if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PageNotesX = api;`. The globals are `self.PageNotesLog`, `PageNotesCore`, `PageNotesMods`, `PageNotesMigrate`, `PageNotesEmoji` and `PageNotesPorts`. `lib/log.js` always loads first so every later file can log.

## Messages

All go to the service worker with `chrome.runtime.sendMessage`. The worker checks who sent each one.

| `type` | From | Needs | Sent data | Reply | What happens |
| --- | --- | --- | --- | --- | --- |
| `capture` | notes script | a tab (`sender.tab`) | none | `{ dataUrl }` or `{ error }` | Takes a PNG of the visible tab for **Copy picture** |
| `count` | notes script | a tab | `n` | none | Sets the toolbar badge to the number of notes on the page |
| `open-overlay` | popup | an extension page | `tabId` | `{ ok }` or `{ ok: false, error }` | Injects the notes script into that tab |
| `save-capsule` | popup | an extension page | `tabId`, `preset`, `date`, `note`, `snapshot` | `{ ok, dueAt }` or `{ error }` | Saves a Time Capsule and sets its alarm |
| `capsule-again` | capsule page | an extension page | `id` | `{ ok, dueAt }` or `{ error }` | Moves a capsule six months on |
| `rh-text` | module script | a tab that is not private; address must equal the tab's address; `text` at most 100 KB, `title` at most 200; page text and Rabbit Hole on, not paused, page on the map, not a blocked site | `url`, `title`, `text` | `{ ok }` or `{ ok: false, reason }` | Cuts the text into passages and stores one row in `pn-text` (a new visit replaces it) |

A message with no `type` we know is ignored. Web pages cannot send any of these: only this extension's own scripts can.

Other events the worker listens for: `commands.onCommand` (shortcuts), `runtime.onInstalled` and `onStartup` (migrate, then sync page scripts), `permissions.onAdded` and `onRemoved` and `storage.onChanged` for `modules` (sync page scripts), `webNavigation.onCommitted`, `tabs.onCreated` and `onUpdated` (Rabbit Hole), `alarms.onAlarm` and `notifications.onClicked` (Time Capsule).

## Frames and the private port

**Why frames.** Sites such as Gmail listen for keys on `window` in the capture phase and call `preventDefault()` on every letter whose target is not an input. Our toolbar lives in a *closed* shadow root, so to the page a key typed in one of our text boxes has the `page-notes-root` element as its target, which is not an input, and the letter is swallowed (and the site's own shortcut runs). Keys typed in an extension frame stay inside that frame's document, so the page never sees them. Two frames:

- **picker** (`picker.html`): the emoji tab and the GIF tab (the starter pack, the paste box and the **Open GIPHY** button). It sends the worker nothing and asks no server a question: the pictures are plain images loaded from `media.giphy.com`. It tells the page script only what was picked (see "The GIF starter pack" below).
- **editor** (`editor.html`): the text of one text or sticky note. When a note enters edit mode the frame is placed exactly over its text box (same size, font and colours; it follows the note and grows with the text). Enter adds a new line in both note types, Escape or losing focus ends the edit.

**The channel.** Never `window.postMessage` to the top page. The page script (`makeFrame` in `content.js`) creates the frame with the address `<extension url>#<token>` (a random 24-character token), and after the frame loads posts `{ type: 'init', token, ... }` plus `port2` of a `MessageChannel` to the frame's own origin (`chrome-extension://<chrome.runtime.id>`). The frame (`frame.js`) takes only the first `init` from its parent whose token equals the one in its address and that carries exactly one port, then removes the token from its address and the listener from the window. After that all traffic uses the port. The page cannot take part: frames in a closed shadow root are not in `window.frames`, so a site has no handle to post to, and cannot read the token. Every message in both directions is checked by `lib/ports.js` (pure, unit tested); a message that fails is dropped and logged at debug level.

| Direction | `type` | Fields | Checked by | What it does |
| --- | --- | --- | --- | --- |
| page to picker | `init` | `token`, `tab` (`emoji` or `gif`) | `checkInit`, `pickerInit` | Opens on that tab |
| page to picker | `tab` | `tab` | `toPicker` | Switches tab |
| picker to page | `ready` | none | `fromPicker` | The frame is running; the page script focuses it |
| picker to page | `tab` | `tab` | `fromPicker` | The person switched tab inside the frame |
| picker to page | `pick-emoji` | `ch` | `fromPicker` + `PageNotesEmoji.isEmoji` | Page script re-checks `ch` is in the list, then waits for a click on the page |
| picker to page | `pick-gif` | `url`, `w`, `h` | `fromPicker` + `PageNotesCore.isGiphyMedia` | URL must be GIPHY media (a pasted link goes through `parseGiphyInput` in the frame, then is checked again here); `w`, `h` whole numbers 1 to 2000 |
| picker to page | `close` | none | `fromPicker` | Escape in the frame: close the panel, focus back to the toolbar button |
| page to editor | `init` | `token`, `text` (at most 2000), `style` (colours, font size, line height, weight, padding, font family) | `checkInit`, `editorInit` | Shows the note's text with the note's look |
| page to editor | `focus` | none | `toEditor` | Take the keyboard |
| page to editor | `insert` | `text` (at most 2000) | `toEditor` | Keys typed in the few milliseconds before the frame was ready (the page script keeps them, so they are not run as tool shortcuts) |
| editor to page | `ready` | none | `fromEditor` | The frame is running |
| editor to page | `text` | `text` (at most 2000) | `fromEditor` | The text changed; the page script updates the note and the box under the frame. It is saved when the edit ends |
| editor to page | `done` | none | `fromEditor` | Escape, or focus left the frame (a blur that is followed by focus coming straight back is ignored) |

**`web_accessible_resources`.** A web page can only load an extension page in a frame if the manifest lists it, so `picker.html` and `editor.html` (and nothing else) are listed for `<all_urls>`. The entry sets `use_dynamic_url: true` (a per-session address that stops a site probing for the extension by requesting `chrome-extension://<id>/picker.html`). Chrome supports it from version 130, which is why `minimum_chrome_version` is 130. The page script gets the dynamic address from `chrome.runtime.getURL`, and the `postMessage` target origin is built from `chrome.runtime.id`, because a frame's real origin carries the real id even when its address is dynamic. Both pages do nothing without a token only the page script knows. Extension pages keep Chrome's default content security policy (no inline script, no remote code). A page's own CSP does not stop these frames; the strict-CSP end-to-end test covers it.

**Reading order for typing.** While an editor frame is still starting, the page script keeps the keys the person types (`bufferKey`) and hands them over with `insert` when the frame is ready; Escape in that time ends the edit.

## The GIF starter pack (v0.5)

The GIF tab of the picker has no search and needs no key. It shows a starter pack that ships as data in `lib/starter-gifs.js`:

```js
{ group: 'Yes', id: 'm745dTCAxerHa', title: 'Nerd Yes', w: 200, h: 271 }
```

- **Ids only.** An entry is a GIPHY id, a title for screen readers and the size of the 200 pixel wide version. Page Notes never stores, copies or proxies a GIF. The pack file holds no addresses (a unit test checks).
- **Groups.** `GROUPS` is the tab order: Yes, No, LOL, Wow, Thanks, Facepalm, Memes. Entries are shown in file order.
- **What the picker loads.** Tiles show the still picture (`https://media.giphy.com/media/<id>/200w_s.gif`, about 15 KB) and play the moving one (`.../200w.gif`) while the pointer or keyboard focus is on the tile (not when the person asks Chrome for reduced motion). A group's tiles are built the first time its tab is shown, and images are `loading="lazy"`, so pictures for groups nobody opens are never requested. Requests go from the picker frame (an extension page) straight to GIPHY with no referrer; there is no cookie or key. GIPHY sees the person's IP address, as any site serving an image does.
- **What a pick stores.** `pick-gif` carries `https://media.giphy.com/media/<id>/giphy.gif` and a size (width at most 240). A GIF note stores only that address, exactly as before, so share links and old notes are unchanged. The full GIF can be several megabytes; `npm run check:gifs` prints each size.
- **Pasted links.** `PageNotesCore.parseGiphyInput(text)` finds the first GIPHY GIF in whatever was pasted (a link, a link inside a sentence, GIPHY embed code, a media address, `/fullscreen` and `/tile` links) and returns `{ url }`, or `{ error: 'short' | 'clip' | 'other' | 'empty' }`. `gph.is` short links cannot be read without a request, and `/clips/` links are videos; each gets its own message. A paste (or a link dropped in) is read at once; typed letters wait for a 300 ms pause, so half a link is never fetched. The GIF is shown in a preview and placed only when the person presses **Use this GIF** (or Enter).
- **A GIF that will not load** (GIPHY removed it, or the network is down): in the picker the tile turns into a quiet "GIF can't load here" tile that cannot be picked; a placed note shows the same text.
- **Open GIPHY** opens `https://giphy.com/` in a new tab with `chrome.tabs.create` (needs no permission).
- **No host permission.** The manifest has no `host_permissions` (the extension used `https://api.giphy.com/*` until 0.4.1). The worker no longer has a `giphy` message and never fetches. Unit tests check that nothing that ships names `api.giphy.com`, and every real-Chrome GIF test records requests to it and expects none.

**Keeping the pack healthy.** `npm run check:gifs` (`scripts/check-gifs.js`, Node only) asks GIPHY for every entry's `200w_s.gif` (must be `200 image/gif`, and its header size is compared with `w` and `h`) and `giphy.gif` (must be `200 image/gif`), prints both sizes, and exits 1 if any fails. `--json <file>` writes a report. It is not part of `npm run check`, which must work offline. `.github/workflows/gifs.yml` runs it every Monday and can be started by hand; a red run means GIPHY removed a GIF. `scripts/gif-preview.html` is a review sheet of the whole pack (open it from the repository with an internet connection). `scripts/` is developer tooling: the test builds leave it out and it is not part of the extension.

**To change the pack:** edit `lib/starter-gifs.js` (keep `w` at 200 and set `h` from the 200 pixel version), open `scripts/gif-preview.html`, run `npm run check:gifs`, and run `npm test`. Prefer GIFs rated G (GIPHY shows the rating on a GIF's page) from GIPHY's own or a brand's official channel.

## Stale copies after an extension reload

When an extension is reloaded or updated, the content script already in an open page keeps running, cut off from the extension. A new copy (injected on the next click or shortcut, in a fresh isolated world) therefore starts like this: it dispatches `CustomEvent('page-notes:takeover')` on `document` and removes every `page-notes-root` element. Each copy listens for that event and, on it, removes its own listeners, timers, storage listener and host. Every key and pointer handler also starts with a check that `chrome.runtime.id` still exists; if not, the copy tears itself down and returns without touching the event. `onKey` never treats a key as a shortcut when the target is a `page-notes-root` element (Escape and undo still work in our own toolbar), so a stale copy cannot swallow keys typed in the new copy's toolbar.

## What is stored

Everything is in `chrome.storage.local` unless marked. Keys with a prefix are one record per item. The data version is `schemaVersion`.

| Key | Written by | Holds | Removed by |
| --- | --- | --- | --- |
| `schemaVersion` | `lib/migrate.js` | Number. Missing means 1 (v0.2 data). Now 3 | Never |
| `modules` | popup, options, migrations | `{ autoNotes, rabbit, paste, capsule }` booleans | Never |
| `pn:page:<origin><path>` | notes script | Array of notes for one page (no query, no hash) | Delete all notes, erasing the last note |
| `pn:site:<origin>` | notes script | Array of notes for a whole site | Same |
| `pm:<id>` | module script | One copied item: `{ id, t, pinned, type, text, src, page: { url, title }, sec, via }` | Paste Memory screen, 90-day clean-up |
| `pm:exclude` | paste, module script reads | Array of site names never kept | Paste Memory screen |
| `pm:org` | paste | Notebooks and sections, learned rules | Clear all in Paste Memory |
| `pm:ai` | paste | `'off'` when AI topics are switched off | Turning AI topics on |
| `rh:graph` | worker | `{ nodes: [{ id, url, title, t, parent, tab }] }`, 30 days, 3000 nodes | Rabbit Hole **Clear map** |
| `rh:paused` | rabbit | Boolean | Never |
| `rh:textPrune` | worker | Time (ms) of the last page-text clean-up, at most hourly after a write | Never |
| `chrome.storage.session` `rh:textSeeded`, `rh:focusSearch` | worker, popup, rabbit | Open tabs already read this browser session; "focus the search box" request | When page text is off / when read |
| IndexedDB `pn-text` v1, store `pages` | worker writes; panel reads and forgets; settings clears | `{ url, title, t, passages: [string ≤ 600 chars] }`, key `url`, index `t`. Max 100 MB (oldest first), rows whose page left the map are dropped | Clear map, Delete all notes, Forget this page, the "delete the text kept" answer, the clean-up |
| `tc:<id>` | worker | A Time Capsule: `{ id, url, title, note, savedAt, dueAt, snap, notified }` | **Done, remove it** |
| `debugLogging` | options | Boolean, raises the log level to debug | Never |
| `diag:errors` | `lib/log.js` | The last 200 errors and warnings, see below | Delete all notes |
| `chrome.storage.session` `rh:tabs` | worker | Per-tab last visit, plus `opener:<tabId>` entries | Chrome, when the browser closes |

The test build also writes `test:installed` (why Chrome ran `onInstalled`). It is never in the shipped extension.

Notes (`pn:`), copies (`pm:`), the map (`rh:`) and capsules (`tc:`) hold the person's own data. A migration must never lose or rewrite them unless that is the point of the step.

### Page text search (v0.4)

- **Permission reason (`rhText`):** `<all_urls>` so the module script can read pages, plus `webNavigation` and `tabs` (the same as the map). Without all three nothing is captured, even if the tick box is on.
- **Capture** (`modules.js`, text from `article`, else `main`, else the block with most paragraph text; no nav, header, footer, aside, forms, scripts or hidden parts) runs about 3 s after load and when the tab is hidden, at most once per 30 s. Skipped for private windows, non-https, `pasteBlocked` sites, sensitive hosts and pages with a password field (`lib/textcore.js` `shouldKeep`).
- **Incognito rule:** the worker refuses messages from private tabs, and the map (`onCommitted`, `onTabUpdated`, `onTabCreated`) skips private tabs, so a private page can never be on the map or have text.
- **Store:** `lib/textstore.js`. Upgrades are steps in `UPGRADES`, safe to run twice, and follow the migration rules above (no `schemaVersion` change). Search and passage logic is pure, in `lib/textcore.js`. `rh:textPrune` limits the clean-up to hourly.

### Diagnostics
### Diagnostics

`lib/log.js` gives each place in the code a logger: `const log = self.PageNotesLog.logger('background')`, then `log.error(msg, err)`, `warn`, `info`, `debug`.

- The default level is **warn**. The **Debug logging** tick box on the settings page sets `debugLogging` and raises it to debug (console only).
- `error` and `warn` are also kept in `diag:errors`: `{ t, level, ctx, msg, err, v }` with the time, level, place, message, error name and message (300 characters), and the extension version. Only the last 200 stay.
- Never pass page text, note text, copied text or an address to a logger. As a safety net every line is redacted: any address becomes its origin only, and text is cut to 300 characters.
- **Copy diagnostics** (settings page) builds one JSON object: extension and Chrome versions, modules on, granted permissions, the debug flag and `diag:errors`. It shows the text before it copies it.
- Rule of thumb for catch blocks: a real failure is `warn` or `error`; something that happens normally (the page locks its history, the worker was asleep, the extension was reloaded under an open page) is `debug` with a short reason in the message.

## Data migrations

`lib/migrate.js` brings stored data up to the shape the current code expects. `background.js` runs it on `onInstalled` (install and update) and on `onStartup`, before it syncs the page scripts. Events that arrive together share one promise, so it runs once.

How it works: read `schemaVersion` (missing or damaged means 1), then run step 2, 3, ... up to `SCHEMA_VERSION`, writing the new version after each step finishes. A step that throws is logged to diagnostics, the version stays at the last finished step, and the next start tries again. Data from a newer version than the code knows is left alone and a warning is logged.

| Step | Version | What it does |
| --- | --- | --- |
| 2 | v0.2 to v0.3 | Removes Read-Time Honesty: deletes `rt:` and `rtx:` keys and `modules.readtime`, and gives back "all sites" access if read-time was on and neither Paste Memory nor automatic notes needs it |
| 3 | v0.4.1 to v0.5 | Deletes the saved GIPHY key (`giphyKey`): GIF search with a personal key is gone. Removing a key that is not there does nothing, so the step is safe to run twice. Nothing else is touched (`test/fixtures/v0.4.1-storage.json` holds real 0.4.1 data) |

### How to add a migration step

1. In `lib/migrate.js` raise `SCHEMA_VERSION` by one, say to `4`.
2. Write `async function toVersion4(env)` and add it to `STEPS` as `4: toVersion4`. `env` has `storage` (`chrome.storage.local`), `permissions` (`chrome.permissions`) and `log`. Do not use anything else, so the step can run against a fake in tests.
3. Make it safe to run twice and safe to be cut off half way:
   - Write the new data **before** removing the old.
   - If the step needs to know something that its own first half erases (like `modules.readtime` in step 2), do the idempotent work that depends on it first.
   - Re-running on finished data must change nothing.
4. Add a test in `test/migrate.test.js`: a fixture in the old shape, run it, check the new shape, check the person's data is untouched, run it twice, and cut it off half way (the `fake()` helper can fail a `set` or `remove`). Keep the old fixtures: `test/fixtures/v0.2-storage.json` and `v0.4.1-storage.json` are real data from those releases and must still migrate all the way to the newest version. Add a fixture of the release you are leaving, and an update-path test in `test/e2e/lifecycle.spec.js`.
5. Add the step to the table above and a line under **Unreleased** in `CHANGELOG.md`.
6. If a screen or script reads the new shape, nothing else is needed: the migration runs before the page scripts are registered. Share links carry their own version (`v: 1` in the payload) and are not part of storage; keep the old reader when you add a new one.
