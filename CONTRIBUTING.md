# Contributing

Thanks for looking. Page Notes is plain JavaScript, Manifest V3, no build step. Bug reports and small fixes are welcome.

## Before you start

- **Bug?** Open an issue with the bug template. Paste the output of **Copy diagnostics** (Settings > Troubleshooting); it holds no notes and no page addresses.
- **New feature?** Open an issue first and describe the problem it solves, so nobody builds something that won't be merged. Page Notes stays small on purpose, and asks for as few permissions as it can.
- **Security problem?** Do not open an issue; see [SECURITY.md](SECURITY.md).

## Set up

```
git clone https://github.com/vibhortayal/page-notes.git
cd page-notes
npm ci
npx playwright install chromium   # once, for the real-browser tests
```

Load the folder in Chrome 130 or newer: `chrome://extensions` > **Developer mode** > **Load unpacked**. After an edit, click the reload icon on the extension.

## Check your change

```
npm run check    # lint + type check + unit + simulated browser + real Chromium
```

Run it before you push. CI runs the same on every push and pull request. `npm run check:gifs` needs the internet and is not part of `check`.

## Pull requests

- One change per pull request, with a short description of what and why.
- Add or update a test when behaviour changes. Tests live in `test/`; how they work is in the README, "Automated tests".
- No new runtime dependencies (there are none today) and no new permissions without discussing it in an issue.
- Add a line to [CHANGELOG.md](CHANGELOG.md) for anything a user would notice.
- Do not add GIFs, images or other third-party files unless their licence allows redistribution; say where they came from.

By contributing you agree your work is released under the [MIT license](LICENSE).

## Releases (maintainer)

Bump `version` in `manifest.json` and `package.json`, add the CHANGELOG entry, merge, then push a tag like `v0.5.1`. The release workflow tests, builds the zip with `node scripts/package.js --tag v0.5.1`, and attaches it to a GitHub Release.
