# Page Notes

A Chrome extension to mark up any web page and remember what you read.

Draw, type, stick notes, emoji stickers and GIFs on a live page while you present. Your marks are still there when you come back, and one link shows them to a friend. Four optional modules add browsing memory: how you got to a page, how long reading really takes, what you copied and where from, and pages that come back on a date you pick.

Everything stays in your browser. Nothing is sent to a server, not even share links: the notes travel inside the link itself.

New here? Read the [tutorial](docs/TUTORIAL.md).

## Install from the zip

1. Open the [Releases page](https://github.com/vibhortayal/page-notes/releases/latest) and download `page-notes-<version>.zip`.
2. Unzip it. You get a folder named `page-notes-<version>`. Keep it somewhere permanent: Chrome reads the extension from that folder every time it starts, so deleting it removes the extension.
3. In Chrome, open `chrome://extensions`.
4. Turn on **Developer mode** (top right).
5. Click **Load unpacked** and pick the unzipped folder (the one that has `manifest.json` inside).
6. Pin **Page Notes** from the puzzle-piece menu.

Needs Chrome 130 or newer. To update, download the new zip, replace the folder's contents, and click the reload icon on the extension's card. Your notes stay.

Each release also lists a `SHA256SUMS.txt`; compare it with `shasum -a 256 page-notes-<version>.zip` if you want to check the download.

## Install from source

1. Clone this repo.
2. Follow steps 3 to 6 above and pick the cloned folder.

## Features

### Page notes (always on)

| Tool | Key | What it does |
| --- | --- | --- |
| Move | V | Drag notes, stickers and GIFs; pull the blue dot to resize |
| Pen | P | Freehand ink, smoothed |
| Highlighter | H | Wide see-through stroke |
| Box | R | Rectangle |
| Arrow | A | Arrow from where you press to where you let go |
| Text | T | Type on the page |
| Sticky note | S | Yellow note you can type in, drag by its top bar, resize |
| Emoji sticker | J | Pick an emoji, click to place it |
| GIF | G | Pick from the starter pack (Yes, No, LOL, Wow, Thanks, Facepalm, Memes) or paste a GIPHY link, then click the page to place it |
| Laser | L | Red dot with a fading trail; saves nothing |
| Spotlight | F | Dims everything but a circle around the pointer; saves nothing |
| Blur | B | Drag a box to blur private parts of the page |
| Eraser | E | Click a mark to delete it |
| Undo / redo | Ctrl+Z / Ctrl+Shift+Z | |
| Close | Esc | |

- **Open the tools:** press **Alt+Shift+D**, or click the Page Notes button and then **Draw on this page**. Change the shortcut at `chrome://extensions/shortcuts`.
- **Where new notes show:** the toolbar switch reads **Show on: this page** or **Show on: all of <site>** (the site's host name). It sets where the notes you add next will show. Notes you already made keep the setting they had when you made them, so flipping the switch never moves old notes. A note shown on **all of <site>** appears on every page of that site (same address start, such as `https://example.com`). **Clear this page** removes the notes made for this page and leaves the all-of-site ones; the notes list says so under the button.
- **Typing is private to the extension:** the text of a text or sticky note, and the emoji search and the GIF paste box, sit in small extension frames, so keyboard shortcuts of sites such as Gmail cannot swallow your letters.
- **Panels:** the notes list, the emoji and GIF picker and the Share window each have a name and a **×** close button (also **Esc**).
- **Notes stay put:** each note is tied to the part of the page under it (with a short text quote as a backup), so it moves with the content. If that part is gone, the note keeps its last spot and says "may have moved".
- **List:** the list button shows every note on the page, with **Show**, **Delete** and **Clear this page**.

### Share links

Press **Share** in the toolbar.

- **Copy link** packs your notes into the link after `#pn=`. Browsers never send that part to any server, so no one stores your notes.
- **Copy picture** copies a PNG of what you see, for friends who don't have the extension.
- A friend with the extension sees your notes with a purple outline and a bar: **Save to my notes**, **Hide**, or remove.
- Before you share: the dialog warns that anyone with the link can see the notes and that a sent link can't be taken back. Private-looking parts of the address (`token`, `key`, `session`, …) are removed. Mail, bank, local and non-https pages get an extra warning. Use **Blur** first if the page shows anything private.
- Links from others are checked before anything is shown: text stays text, colours must be real colours, and images are accepted only from GIPHY.

### GIFs

Press **G**. The GIF tab has a starter pack in groups (Yes, No, LOL, Wow, Thanks, Facepalm, Memes): click a group, point at a GIF to see it move, click it, then click the page to place it. No account and no key.

Want another GIF? Press **Open GIPHY**, find one, copy its link and paste it into the box. The link can be the page address, GIPHY's embed code, a link inside a sentence, or a media address. Page Notes shows a preview first; press **Use this GIF** to place it. Short `gph.is` links and GIPHY clips (videos) can't be read, and Page Notes says so.

A GIF note stores only the GIF's address, so share links stay short. If GIPHY later removes a GIF, its note shows "GIF can't load here".

### Modules (off until you turn them on)

Turn each one on with its tick box in the Page Notes button. Chrome then asks for that module's permission. Untick it to stop.

| Module | What it does | Chrome asks for | Kept |
| --- | --- | --- | --- |
| Show notes by themselves | Your notes, and share links from friends, appear without clicking | Read and change data on all sites | Until you delete |
| Rabbit Hole Map | Side panel map of how you got to this page; **Back to branch point** | Read your browsing history | 30 days |
| Rabbit Hole page text (inside Rabbit Hole Map, off by default) | Keeps the readable text of pages on your map so you can search what you read, by sentence, from the side panel or **Alt+Shift+F** | Read and change data on all sites, plus the map's history permission | 30 days, on this computer only |
| Paste Memory | Keeps what you copy in web pages (text, links, selected images) with the page it came from, sorted like OneNote into notebooks, sections and pages, with an Inbox for copies it can't place. **Alt+Shift+V** opens it | Read and change data on all sites | 90 days, pins kept |
| Time Capsule | Save a page with a date, a note and a picture; a notification brings it back | Alarms, notifications | Until you remove |

Page text is never kept for private windows, pages with a password field, http pages, banks, mail, sign-in or payment pages, or sites on Paste Memory's "never keep" list. Turning it off asks whether to delete the text kept so far. **Clear map** and **Delete all notes** delete it too.

Paste Memory never keeps copies from password or card fields, from bank, payment, mail or sign-in pages, or from sites you add to its "never keep" list.

Read-Time Honesty was removed in v0.3. Updating deletes what it stored, and gives back the "all sites" permission if no other module uses it.

#### How Paste Memory sorts your copies

- **Notebooks** hold **sections**. Each section lists **pages** (one per source page) with the copies from that page under its link.
- The order it uses, first match wins:
  1. **Your moves.** Drag a copy onto a section (or use **Move to**). It stays there, and later copies from the same site go there too. These learned rules are listed under **Learned rules** with **Forget**.
  2. **Rabbit hole.** With Rabbit Hole Map on, copies from one trail go into one section in **Rabbit holes**. **Open trail map** shows that trail.
  3. **Topic from Chrome's built-in AI.** If this Chrome has it, the on-device model names a topic and a notebook (a project, like "Arya") for each copy. Nothing leaves the browser.
  4. **Same site:** two or more copies from one site make a section in **Sites**.
  5. **Same session:** single copies from different sites made within 30 minutes of each other make a section in **Sessions**.
  6. Anything else waits in the **Inbox**.
- Rename notebooks and sections, merge notebooks, move a section to another notebook, or make your own. Search covers everything and shows where each copy is.

#### Chrome's built-in AI

Paste Memory uses Chrome's Prompt API (`LanguageModel`, Gemini Nano) from its own page. Extensions have it from Chrome 138 with no flag, origin trial or extra permission. Chrome's hardware needs: macOS 13+, Windows 10/11, Linux or ChromeOS on Chromebook Plus; a GPU with more than 4 GB of video memory, or 16 GB of RAM and 4 CPU cores; 22 GB free disk for the one-time model download. If the model is not downloaded yet, Paste Memory shows **Turn on AI topics** (Chrome needs a click to start the download). Without it, or with **Turn off AI topics**, sorting uses rules 1, 2, 4, 5 and 6 only. The model reads at most 600 characters of each copy, and its answers are used only as short names.

## Privacy

- No server, no account, no tracking. Data lives in `chrome.storage.local` on your computer.
- GIF pictures come from GIPHY (`media.giphy.com`). When the GIF tab or a note with a GIF is on screen, Chrome asks GIPHY for those pictures, so GIPHY sees your internet address as any website serving an image would. Page Notes sends GIPHY no search, no key and nothing you wrote, and has no permission to talk to GIPHY's API.
- At install the extension can only touch a page when you press its button or shortcut (Chrome's `activeTab`). Wider access is asked for only when you turn on a module that needs it.
- Settings has **Export all notes** and **Delete all notes** (which also clears the error list below). Each module screen has its own delete or clear button.

## Troubleshooting

If something misbehaves, open Settings (right-click the button > Options) and look under **Troubleshooting**.

- **Debug logging** tick box: writes extra detail to the developer console (`chrome://extensions` > Page Notes > Inspect views: service worker, or F12 on a page). Off by default; errors and warnings are always kept.
- **Copy diagnostics** button: copies one block of text you can paste into a bug report: Page Notes and Chrome versions, which modules are on, which permissions Chrome has granted, and the last 200 errors and warnings Page Notes logged. The text is shown on the page first, so you can read it before you share it. It never contains what you wrote or copied, or page addresses beyond the site name.
- Page Notes stores your data with a version number and upgrades it step by step when the extension updates. If an upgrade step fails, the reason is in the diagnostics and Page Notes tries again the next time Chrome starts.

## Develop

Plain JavaScript, Manifest V3, no build step. Edit a file, then click the reload icon on `chrome://extensions`.

| File | Job |
| --- | --- |
| `manifest.json` | Permissions, shortcuts, side panel |
| `background.js` | Service worker: opens the overlay, module scripts, data migrations, Rabbit Hole trail, Time Capsule alarms |
| `content.js` | The drawing overlay, notes on the page, sharing |
| `picker.html`, `picker.js` | The emoji and GIF picker, in an extension frame (so typing there never reaches the page) |
| `editor.html`, `editor.js` | The text box of a text or sticky note while it is edited, in an extension frame |
| `frame.js`, `frame.css` | What both frames share: accepting the one private connection from the page script |
| `lib/ports.js`, `lib/emoji.js` | The checks on every message between the page script and the frames; the emoji list |
| `lib/starter-gifs.js` | The GIF starter pack: GIPHY ids with a group and title, no GIFs |
| `scripts/` | Developer tools, not part of the extension: `check-gifs.js` (does every starter GIF still load?), `gif-preview.html` (a review sheet of the pack) and `package.js` (builds and checks the release zip: `npm run package`) |
| `modules.js` | Paste Memory capture on web pages |
| `lib/log.js` | Logger (error, warn, info, debug), the last-200 error list, redaction |
| `lib/migrate.js` | Data version and numbered migration steps |
| `lib/core.js` | Storage keys, anchors helpers, share link encode/decode and checks |
| `lib/modcore.js` | Trail, copy, notebook sorting, built-in AI prompts and capsule logic |
| `popup.*`, `options.*`, `rabbit.*`, `paste.*`, `capsule.*` | Extension screens |

How the parts talk, what is stored where and how to add a migration step: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). What changed in each version: [CHANGELOG.md](CHANGELOG.md).

## Automated tests

```
npm ci
npm run lint                      # ESLint
npm run typecheck                 # TypeScript checks the files marked // @ts-check
npm test                          # unit tests + simulated browser (jsdom), no Chromium needed
npx playwright install chromium   # once
npm run test:e2e                  # real Chromium with the extension loaded
npm run test:e2e:headed           # same, with a visible browser window
npm run check                     # lint + typecheck + every test: run this before you push
npm run check:gifs                # asks GIPHY if every starter GIF still loads (needs internet; not part of check)
```

Lint and type checks stay small on purpose. ESLint uses its recommended rules plus "no empty catch blocks" (a catch must log or say why it is safe to ignore). `tsconfig.json` does not check plain files; a file opts in with `// @ts-check` on its first line (the files in `lib/` do).

The real-browser tests (`test/e2e/`) start Chromium with the unpacked extension and use a fake website served by Playwright, so they need no internet and touch no real site. They cover:

- **Overlay:** every tool, keys, undo/redo, eraser, notes saved per page and per site, notes coming back after reload, notes following the page when its layout moves.
- **Share links:** link contents, private query parts removed, a friend's view, Hide and Save, hostile links (HTML, tracking images, bad colours), broken links, copy picture.
- **Stickers:** emoji search, place, move, resize.
- **GIFs:** pick and place one GIF from every group of the starter pack; pictures load per group, still first and moving on hover; keyboard-only picking; every pasted form (link, link in a sentence, embed code, fullscreen, tile, media address), by real Ctrl+V and by typing; `gph.is` and clip links explained; **Open GIPHY**; a removed GIF shown as a quiet tile; a strict-CSP site; a share link round trip; a Gmail-like site; and never a request to `api.giphy.com`.
- **Typing and panels:** letters typed into text and sticky notes and the emoji and GIF boxes arrive whole on a page whose own shortcuts swallow letters (a Gmail-like test site); the private port between page script and frames; panels close with ×, Tab and Enter or Space, and Esc, with focus back on the toolbar; the switch label, where notes of each kind are saved, and what Clear this page keeps; an extension reload with the page left open leaves one toolbar and typing still works; strict-CSP sites.
- **Modules:** Rabbit Hole trail and branch point, pause; Paste Memory capture, search, password fields and excluded sites skipped; Paste Memory notebooks: site sections with pages, Inbox, **Move to** and drag that learn a site rule, your own notebooks and sections, rabbit-hole sections that open their trail map, topics from a stand-in for Chrome's built-in AI; Time Capsule save, alarm, notification, reschedule, past dates refused; nothing recorded while modules are off.
- **Hard pages:** `chrome://` pages, a strict Content-Security-Policy site, GIFs on that site, page links and shortcuts still working.
- **Diagnostics:** the Debug logging tick box is saved, Copy diagnostics shows versions, modules, permissions and the error list without private addresses, and Delete all notes clears the list.
- **Lifecycle:** Chrome stopping the background worker (the test closes the worker through the DevTools protocol) leaves notes in place, still lets new notes save, and still fires a Time Capsule alarm set before the stop; updating from saved v0.2 data (the extension is reloaded, which Chrome reports as an update) migrates it, and notes, Paste Memory copies, the map and capsules come through. These two need Developer mode on for the reload, which the test turns on itself.
- **Shipped permissions:** the real build asks for no site access at install (no host permission at all), and a module ticked without Chrome's permission records nothing.

Tests run on a test build in `.e2e-build/` with all module permissions granted up front, because a test can't click Chrome's permission prompt. The test build also records why Chrome started the worker (install or update). The last group runs on an exact copy of the shipped extension instead.

The unit tests also cover data migrations (`test/migrate.test.js`, with real v0.2 data in `test/fixtures/v0.2-storage.json` and v0.4.1 data in `v0.4.1-storage.json`), the logger (`test/log.test.js`), the starter pack data and the promise that no GIPHY API address ships (`test/starter-gifs.test.js`), and the GIF tab in a simulated browser (`test/picker.dom.test.js`).

GitHub Actions runs lint, the type check and every test on each push (`.github/workflows/test.yml`). A second workflow (`.github/workflows/gifs.yml`) runs `npm run check:gifs` every Monday and tells you if GIPHY removed a starter GIF.

## Known limits

- Chrome pages, the Web Store and the built-in PDF viewer can't be drawn on.
- A GIF can show "GIF can't load here": GIPHY removed it, you are offline, or the site blocks outside images.
- Canvas-drawn apps (Google Docs, Figma, Sheets) have no text to tie notes to, so notes there stay at a page position.
- Very large drawings make long links; the picture always works.
- Paste Memory can't see copies from other apps, or "Copy image" from the right-click menu.
- Time Capsule opens the live page in its own tab, because many sites refuse to be shown inside another page.
- Chrome's built-in AI is tested with a stand-in model in CI; the real model needs a capable computer and could not run in the test machines.
- Chrome Web Store review: four modules and these permissions in one extension may get a slower review or a rejection under the single-purpose rule. Fallback: ship page notes and the memory modules as two extensions from this code.

## GIFs and third-party content

This repository holds no GIFs. The starter pack is a list of GIPHY ids; the pictures load from GIPHY when you look at them, and every GIF belongs to its owner and is subject to [GIPHY's terms](https://support.giphy.com/hc/en-us/articles/360020027752-GIPHY-User-Terms-of-Service). Page Notes is not affiliated with or endorsed by GIPHY.

## Releases

Maintainers: a release is made by pushing a tag such as `v0.5.0` (see [CONTRIBUTING.md](CONTRIBUTING.md)). `.github/workflows/release.yml` runs every test, builds the zip with `scripts/package.js` (only the files Chrome needs: no tests, docs, `node_modules` or CI files), checks that it would load, and attaches it to a GitHub Release. `npm run package` builds the same zip into `dist/`.

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Vibhor Tayal.
