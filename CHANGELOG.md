# Changelog

All notable changes to Page Notes. The newest version is first.

## 0.5.1

- **License.** The `LICENSE` file is now the plain MIT text, so GitHub shows the license as MIT. The note that GIFs belong to their owners stays in the README.
- **The release zip now contains `LICENSE`.** The zip check fails if it is missing.
- **Fix: the Rabbit Hole Map side panel listed the path twice after a page navigated.** One navigation changes the saved map and the tab record together, and a tab switch can fire as well, so several redraws ran at once and each added the list. Only the newest redraw now draws. New jsdom test for overlapping redraws.
- No new permission and no stored data change.

## 0.5.0

- **GIFs without a key.** The GIF tab now has a starter pack in groups: **Yes, No, LOL, Wow, Thanks, Facepalm, Memes**. Click a group, point at a GIF to see it move, click it, then click the page to place it. No GIPHY account, no key, no search box.
- **The GIPHY key is gone.** The "GIPHY key for GIF search" section of Settings, the GIF search and the permission to talk to `api.giphy.com` are removed. Page Notes now asks for **no site permission at install**. Updating deletes a key you saved (data version 3).
- **Pasting is easier.** A GIPHY link works the moment you paste it (no Enter), and shows a preview before anything is placed. It now understands a link inside a sentence, GIPHY's embed code, `/fullscreen` and `/tile` links and media addresses. `gph.is` short links and GIPHY clips can't be read; Page Notes says why and what to do.
- **Open GIPHY** button in the GIF tab opens giphy.com in a new tab, so you can find a GIF and paste its link.
- **A GIF that can't load** (GIPHY removed it, you are offline, or the site blocks it) shows a quiet "GIF can't load here" tile, in the picker and on the page.
- Share links and existing GIF notes are unchanged: a GIF note still stores only `https://media.giphy.com/media/<id>/giphy.gif`.
- **Privacy:** GIF pictures are loaded from GIPHY when you look at them, so GIPHY sees your internet address as any website serving an image does. The starter pack is a list of GIPHY ids; Page Notes holds no copies of GIFs and sends GIPHY no search.
- **For developers:** `npm run check:gifs` asks GIPHY whether every starter GIF still loads and prints their sizes; a weekly GitHub workflow runs it. `scripts/gif-preview.html` is a review sheet of the pack (not part of the extension). New fixture `test/fixtures/v0.4.1-storage.json`, new tests for the pack, paste forms, the migration and the GIF tab (simulated browser and real Chrome).
- Needs Chrome 130 or newer, as in 0.4.1.

## 0.4.1

- **Fix: letters went missing when typing in notes on Gmail.** Sites like Gmail swallow letter keys that are not aimed at an input, and our text boxes sat where the site could not tell they were inputs. The text of text and sticky notes, the emoji search and the GIF search and paste box now live in small extension frames, so what you type never reaches the page. Notes, saving and sharing work as before.
- **Fix: after the extension reloads or updates**, a page that was left open could keep an old copy of the toolbar that ate keys. A new copy now removes the old one, and an old copy that finds the extension gone removes itself.
- **Close buttons.** The notes list, the emoji and GIF picker and the Share window each show their name and a **×** button (works with the mouse, Tab and Enter or Space; Esc still closes). Focus goes back to the toolbar.
- **Clearer "where do new notes show" switch.** It reads **Show on: this page** or **Show on: all of <site>** and says what it does when you point at it. The list says **· all of <site>**, and **Clear this page** tells you it keeps those notes.
- No new permission. No stored data changes (data version stays 2). Two extension pages (`picker.html`, `editor.html`) are now available to web pages as frames (`web_accessible_resources`). They do nothing without a secret only the extension's own script knows. They use a per-session address (`use_dynamic_url`), so a site cannot find out that the extension is installed by asking for them.
- **Needs Chrome 130 or newer** (was 120), because `use_dynamic_url` is only supported from Chrome 130.

## 0.4.0

- **Search what you read.** New option under Rabbit Hole, off by default: **Also keep page text so I can search it**. It needs access to all sites and keeps text on this computer for 30 days, only for pages on your map. Search from the side panel or **Alt+Shift+F** (also **Search what I read** in the popup), by this trail or the last 30 days. Clicking a result switches to the open tab and marks the sentence, or opens a closed page at that sentence.
- Never kept: private windows, pages with a password field, non-https, banks, mail, sign-in and payment pages, Paste Memory's never-keep sites. Text is cut to 100 KB per page, 100 MB in total (oldest first). Turning it off asks whether to delete what was kept; **Clear map** and **Delete all notes** delete it.
- **Fix:** the Rabbit Hole map no longer records pages from private windows.
- New dev dependency `fake-indexeddb` (tests only). No data version change; updating from 0.3 changes nothing until you tick the box.

## 0.3.1 (quality work, ships inside 0.4.0)

Behind-the-scenes quality work. Nothing here changes how Page Notes looks or what it asks for.

- **Data versions and migrations.** Stored data now has a version (`schemaVersion`). Updates run numbered, repeatable migration steps on install, update and browser start, and a step that fails is logged and tried again at the next start. The v0.3 clean-up of Read-Time Honesty data is the first step. See `docs/ARCHITECTURE.md`.
- **Logging and diagnostics.** One small logger for every part of the extension. The settings page has a **Debug logging** tick box and a **Copy diagnostics** button (versions, modules on, permissions and the last 200 errors, with addresses cut down to the site name). **Delete all notes** also clears the error list. Silent catch blocks now log, and a failed browsing-map update is no longer swallowed.
- **Safer messages.** GIF search questions must be text of 1 to 100 characters; picture capture only answers a page in a tab.
- **Lint and type checks.** ESLint and a TypeScript check (`npm run lint`, `npm run typecheck`, `npm run check`) run before the tests, locally and in CI. CI installs with `npm ci` only.
- **Lifecycle tests.** Real-Chrome tests stop the background worker and check that notes, new notes and a Time Capsule alarm survive, and update from saved v0.2 data and check that it migrates.
- Version number is 0.3.1 in `manifest.json` and `package.json`.

## 0.3.0 - 2026-12-08

- **Paste Memory is now notebooks.** Copies are sorted into notebooks, sections and pages, with an Inbox for copies that cannot be placed. Sorting uses, in order: your own moves (and the site rules learned from them), Rabbit Hole trails, topics from Chrome's built-in AI when this Chrome has it, same site, same session. Rename, merge and move notebooks and sections, or make your own. Search covers everything.
- **Rabbit Hole sections** open their trail map in the side panel.
- **Read-Time Honesty removed.** On update, what it stored is deleted and the "all sites" permission is given back if no other module uses it.
- Fixes: Rabbit Hole page titles when Chrome reports a title before the visit is recorded; the Paste Memory view after sorting.

## 0.2.0 - 2026-12-05

- **Page notes overlay** on any page: pen, highlighter, box, arrow, text, sticky notes, emoji stickers, GIFs, laser, spotlight, blur and eraser, with undo and redo. Notes are tied to the part of the page under them, per page or per site.
- **Share links.** Notes travel inside the link after `#pn=`; nothing is sent to a server. Links from others are checked before anything shows. **Copy picture** for people without the extension.
- **Four optional modules**, off until turned on, each asking Chrome for its own permission: Rabbit Hole Map, Read-Time Honesty, Paste Memory and Time Capsule. A fifth setting shows your notes automatically on every page.
- Real-Chrome tests, a tutorial and a full README. Fixes for lost note text while typing.
