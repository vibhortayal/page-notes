# Security policy

## Reporting a vulnerability

Please report security problems privately, not in a public issue.

Use GitHub's private reporting: open the **Security** tab of this repository and choose **Report a vulnerability**.

Include the Page Notes version (`chrome://extensions`), your Chrome version, and the steps to reproduce. The **Copy diagnostics** button in Settings gives versions and permissions without your notes or page addresses.

This is a one-person project. Expect a first reply within about a week. A fix for a confirmed problem is released as a new version, and the report is credited unless you prefer otherwise.

## Supported versions

Only the latest release gets fixes.

## What is in scope

- Page Notes code that could run a website's script inside the extension, or read your notes, copies or browsing map from a page.
- Share links (`#pn=`) that show anything other than plain text, real colours and GIPHY images.
- The extension frames (`picker.html`, `editor.html`) accepting messages from a page.

Out of scope: problems in Chrome itself, in GIPHY, or in a site you draw on.

## Good to know

Page Notes has no server and no account. Data stays in `chrome.storage.local`. The only network requests it makes are picture loads from `media.giphy.com`. See **Privacy** in the README.
