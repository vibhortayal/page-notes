# Page Notes

Draw and write on any web page, keep the notes, and share them with one link.

- Notes stay on the page when you come back.
- A share link carries the notes inside it. No server, no account.
- Optional modules help you remember what you read, and search it later.

New here? Page Notes opens a short welcome page the first time you install it (open it again with **Take the tour** in the Page Notes button), or start with the [tutorial](docs/TUTORIAL.md).

## Install

**From the release zip (easiest):**

1. Download `page-notes-<version>.zip` from the [latest release](https://github.com/vibhortayal/page-notes/releases/latest) and unzip it. Keep the folder: Chrome reads the extension from it every time it starts.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the unzipped folder (the one with `manifest.json`).
4. Pin **Page Notes** from the puzzle-piece menu.

**From source:** clone this repo and follow steps 2 to 4, picking the cloned folder.

Needs Chrome 130 or newer. To update, replace the folder's contents with the new zip and click the reload icon on the extension's card. Your notes stay. Each release lists a `SHA256SUMS.txt` if you want to check the download.

## Draw on a page

![Drawing on a web page with the pen, highlighter, arrow and box, then undo.](docs/media/1-drawing-tools.gif)

Press **Alt+Shift+D**, or click the Page Notes button > **Draw on this page**. Press **Esc** to close the toolbar. Your marks stay.

| Key | Tool |
| --- | --- |
| V | Move and resize |
| P | Pen |
| H | Highlighter |
| R | Box |
| A | Arrow |
| T | Text |
| S | Sticky note |
| J | Emoji sticker |
| G | GIF |
| L | Laser (not saved) |
| F | Spotlight (not saved) |
| B | Blur a private area |
| E | Eraser |
| Ctrl+Z / Ctrl+Shift+Z | Undo / redo |

- **Notes follow the page.** Each note is tied to the content under it. If that content is gone, the note says "may have moved".
- **List** shows every note on the page, with **Show**, **Delete** and **Clear this page**.
- Change the shortcut at `chrome://extensions/shortcuts`.
- **Close panels** with their **×** button or **Esc**.
- **Typing works on any site.** Text in notes and search boxes goes into Page Notes' own frames, so site shortcuts (like Gmail's) can't catch your keys.

### Show on: this page or all of the site

A toolbar switch sets where your **new** notes show. Click it to flip.

- **Show on: this page:** the note shows only on this exact page. The address after `?` or `#` doesn't count.
- **Show on: all of &lt;site&gt;:** the note shows on every page of that site. Good for a reminder on all pages of a wiki.

The switch changes only notes you make next. Notes you already made stay where they are. In the **List**, site notes say "all of &lt;site&gt;". **Clear this page** deletes this page's notes and keeps the site notes.

## Share

![Sharing marked-up notes as one link, and a friend opening it.](docs/media/5-share-link.gif)

Press **Share** in the toolbar.

- **Copy link:** the notes go in the link after `#pn=`. Browsers never send that part to a server.
- **Copy picture:** a PNG for people without the extension.
- A friend with the extension sees your notes outlined in purple, with **Save to my notes** and **Hide**.

Before you share, blur anything private. Anyone with the link can see the notes, and you can't take a link back. Page Notes removes private-looking parts of the address (like `token` or `session`) and warns you on mail, bank and non-https pages. Links from others are checked before they show.

## GIFs

Press **G**. The GIF tab has a starter pack of 63 GIFs in groups: **Yes, No, LOL, Wow, Thanks, Facepalm, Memes**. Click a group, point at a GIF to see it move, click it, then click the page to place it.

- No account, no key, no search box.
- Want another one? Click **Open GIPHY**, find a GIF, copy its link and paste it in the box. A preview shows first; click **Use this GIF** to place it.
- Short `gph.is` links and GIPHY clips can't be read. Page Notes tells you so.
- This repo holds no GIFs. The pack is a list of GIPHY ids, and every GIF belongs to its owner. If GIPHY removes one, its note shows "GIF can't load here".

## Modules

All are off until you tick them in the Page Notes button. Chrome asks for each one's permission. Untick to stop.

| Module | What it does | Permission | Kept for |
| --- | --- | --- | --- |
| Show notes by themselves | Your notes and friends' links appear without a click | All sites | Until you delete |
| Rabbit Hole Map | Side panel map of how you got to this page | Browsing history | 30 days |
| Search what you read (inside Rabbit Hole, off by default) | Keeps the text of pages on your map so you can search it. **Alt+Shift+F** opens search | All sites, plus browsing history | 30 days |
| Paste Memory | Keeps what you copy on web pages, sorted into notebooks. **Alt+Shift+V** opens it | All sites | 90 days (pins forever) |
| Time Capsule | Brings a page back on a date you pick | Alarms, notifications | Until you remove |

**Search what you read** is a tick box in the side panel and in Settings: **Also keep page text so I can search it**.

- Search this trail or the last 30 days. Click a result to jump to that sentence, in the open tab or a reopened one.
- Text stays on your computer: at most 100 KB a page and 100 MB in total, oldest dropped first.
- Never kept for private windows, pages with a password field, non-https pages, banks, mail, sign-in and payment pages, or Paste Memory's "never keep" sites.
- **Forget this page** removes one page. Unticking the box asks if you want to delete the text kept so far. **Clear** on the map and **Delete all notes** delete it too.

**Paste Memory** never keeps copies from password or card fields, from bank, payment, mail or sign-in pages, or from sites on your "never keep" list.

It sorts each copy by the first rule that fits:

1. Your own moves (it learns a rule for that site).
2. The same Rabbit Hole trail.
3. A topic from Chrome's built-in AI, if your Chrome has it.
4. The same site.
5. Copied within 30 minutes of each other.
6. Otherwise, the **Inbox**.

Chrome's built-in AI (Gemini Nano) runs on your computer. It needs Chrome 138+ and a capable machine: macOS 13+, Windows 10/11, Linux or a Chromebook Plus; 16 GB RAM or a GPU with more than 4 GB; and 22 GB free disk for the model. Without it, the other rules still work.

## Privacy

- Everything stays in `chrome.storage.local` on your computer. No server, no account, no tracking.
- GIF pictures load from GIPHY (`media.giphy.com`) when you look at them, so GIPHY sees your internet address, as any site serving an image would. Page Notes sends GIPHY no search, no key and nothing you wrote.
- Sites can't tell that Page Notes is installed. Its two frames use an address that changes every session.
- At install, Page Notes can only touch a page when you press its button or shortcut. Wider access is asked for only when you turn on a module that needs it.
- **Settings** has **Export all notes** and **Delete all notes**. Each module screen has its own delete button.

## Troubleshooting

In **Settings**, under **Troubleshooting**:

- **Debug logging** writes more detail to the developer console.
- **Copy diagnostics** copies versions, modules, permissions and the last 200 errors for a bug report. It shows you the text first. It never holds your notes, your copies or full page addresses.

## Known limits

- You can't draw on `chrome://` pages, the Web Store or the PDF viewer.
- A GIF can show "GIF can't load here": GIPHY removed it, you are offline, or the site blocks outside images.
- In canvas apps (Google Docs, Figma, Sheets), notes stay at a fixed position.
- Big drawings make long links. The picture always works.
- Paste Memory only sees copies made in web pages.

## Develop

Plain JavaScript, Manifest V3, no build step. Edit a file, then reload the extension on `chrome://extensions`.

```
npm ci
npx playwright install chromium   # once
npm run check                     # lint, type check and every test
```

Run `npm run check` before every commit. Other scripts:

- `npm test`: unit and jsdom tests, no browser needed.
- `npm run test:e2e`: real Chromium with the extension loaded (`test:e2e:headed` to watch).
- `npm run lint`, `npm run typecheck`.
- `npm run check:gifs`: asks GIPHY if every starter GIF still loads (needs internet, not part of `check`).
- `npm run package`: builds the release zip into `dist/`.

The real-browser tests use a fake local website, so they need no internet. GitHub Actions runs everything on each push. A release is made by pushing a tag like `v0.5.1`; see [CONTRIBUTING.md](CONTRIBUTING.md).

More:

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how the parts fit, what is stored, how to add a data migration.
- [CHANGELOG.md](CHANGELOG.md): what changed in each version.
- [docs/COMPETITORS.md](docs/COMPETITORS.md): similar tools, and how Page Notes differs.
- [docs/IDEAS.md](docs/IDEAS.md): things we may build later.
- [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Vibhor Tayal.
