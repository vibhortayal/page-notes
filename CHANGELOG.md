# Changelog

Newest first.

## 0.5.3 - 2026-12-12

- **Docs:** nine short how-to GIFs in `docs/media/`, shown in the tutorial (and two in the README). They are not part of the extension zip.
- **Welcome page:** the finish shows a plain red marker doodle with its closing line, in place of the placeholder circle.

## 0.5.2 - 2026-12-11

- **Tooltips on the toolbar's icon buttons.** Point at, or Tab to, a tool, undo, redo, the notes list, a colour dot or the close button and a small tooltip shows after about 400 ms: **Pen (P)**, **Laser (L)**, **Undo (Ctrl+Z)**. The text is the same as the button's `aria-label`. They never show while you draw, or while the laser or the spotlight is on, and not for touch. Buttons that already have a word on them (**GIF**, the **Show on** switch, **Share**) are unchanged. Colour dots are named (Red, Blue, ...) instead of showing a hex code.
- **A welcome page.** The first time Page Notes is installed (zip installs included) it opens `welcome.html` once: a deliberately boring page that asks you to vandalize it. The page itself is the sandbox, running the real drawing toolbar in a demo mode where nothing is saved. Five quests (Draw, Sticky note, Sticker and GIF, Present, Share) each tick only when you really do the thing. Then optional "More tricks" cards (a **Turn on** button asks Chrome for one permission, only when you press it), a pin check, **Back to where I was**, and a skip link. It works with the keyboard alone, announces progress to screen readers, follows `prefers-reduced-motion` and dark mode, and shows your real shortcut. Open it again any time: **Take the tour** in the Page Notes button.
- **After an update: no new tab.** The icon gets a small dot and the Page Notes button shows **What's new in x.y.z**, which opens the welcome page at the release notes and clears the dot.
- No new permission. Two small stored values: `welcomeSeen` and `whatsNew`. No data version change.
- **For developers:** the docs are shorter and brought up to date, with `docs/COMPETITORS.md` and `docs/IDEAS.md` added. The test build leaves the welcome tab off; one test on the shipped build checks it opens once. A race in the strict-site GIF test (typing before the frame had the keyboard) is fixed.

## 0.5.1

- **Plain MIT license.** `LICENSE` is now the plain MIT text, so GitHub shows MIT. The release zip includes it, and the zip check fails if it is missing.
- **Fix: the Rabbit Hole Map side panel listed the path twice after a page navigated.** Several redraws ran at once and each added the list. Only the newest redraw now draws.
- No new permission. No stored data change.

## 0.5.0

- **GIFs without a key.** The GIF tab has a starter pack of 63 GIFs in groups: **Yes, No, LOL, Wow, Thanks, Facepalm, Memes**. Click a group, point at a GIF to see it move, click it, then click the page. No account, no key, no search box.
- **The GIPHY key is gone.** The key section of Settings, GIF search and the permission to talk to `api.giphy.com` are removed. Page Notes now asks for **no site permission at install**. Updating deletes a key you saved (data version 3).
- **Pasting is easier.** A GIPHY link works the moment you paste it and shows a preview first. It reads a link inside a sentence, GIPHY's embed code, `/fullscreen` and `/tile` links and media addresses. `gph.is` links and clips can't be read, and Page Notes says why.
- **Open GIPHY** button in the GIF tab.
- **A GIF that can't load** shows a quiet "GIF can't load here" tile.
- Share links and old GIF notes are unchanged.
- **Privacy:** GIF pictures load from GIPHY when you look at them. Page Notes holds no copies of GIFs and sends GIPHY no search.
- **For developers:** `npm run check:gifs` and a weekly GitHub workflow check that every starter GIF still loads.

## 0.4.1

- **Fix: lost letters on Gmail.** Note text, emoji search and the GIF box now run in small extension frames, so site shortcuts can't catch your keys.
- **Fix: after a reload or update,** an old toolbar left in an open page could eat keys. It now removes itself.
- **Close buttons.** The notes list, the emoji and GIF picker and the Share window have a **×** button. **Esc** still works.
- **Clearer switch.** It reads **Show on: this page** or **Show on: all of &lt;site&gt;**. **Clear this page** says it keeps site notes.
- **Needs Chrome 130** (was 120), so sites can't detect the extension.
- No new permission. No stored data change.

## 0.4.0

- **Search what you read.** An option in Rabbit Hole, off by default, keeps page text for 30 days on your computer. Search it from the side panel or **Alt+Shift+F**. A result opens the page at that sentence.
- Page text is never kept for private windows, password pages, non-https pages, banks, mail, sign-in, payment or "never keep" sites. Limits: 100 KB a page, 100 MB in total.
- **Fix:** the Rabbit Hole map no longer records pages from private windows.
- No data version change. Nothing changes until you tick the box.

## 0.3.1 (ships inside 0.4.0)

Quality work. Nothing changes in how Page Notes looks or what it asks for.

- **Data migrations.** Stored data now has a version, and updates run numbered steps. A failed step is retried at the next start.
- **Diagnostics.** **Debug logging** and **Copy diagnostics** in Settings. **Delete all notes** also clears the error list.
- **Safer messages.** Picture capture only answers a page in a tab.
- **Lint and type checks** run before the tests, locally and in CI.
- **Lifecycle tests** for a stopped background worker and for updating from v0.2 data.

## 0.3.0 (2026-12-08)

- **Paste Memory notebooks.** Copies are sorted into notebooks, sections and pages, with an Inbox. Uses your moves, Rabbit Hole trails, Chrome's built-in AI, same site and same session.
- **Rabbit Hole sections** open their trail map.
- **Read-Time Honesty removed.** Its data is deleted on update.
- Fixes for Rabbit Hole page titles and the Paste Memory view.

## 0.2.0 (2026-12-05)

- **Drawing overlay** with pen, highlighter, box, arrow, text, sticky notes, emoji, GIFs, laser, spotlight, blur and eraser.
- **Share links** with the notes inside the link, and **Copy picture**.
- **Optional modules:** Rabbit Hole Map, Read-Time Honesty, Paste Memory, Time Capsule, and showing notes by themselves.
- Real-Chrome tests and a tutorial.
