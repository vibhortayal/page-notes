# Competitors and related work

How Page Notes compares to other tools. Checked on 8 Dec 2026, from each tool's own page or store listing. Prices and features change, so check again before you quote them.

## Products we looked at

Hypothesis, Glasp, Web Highlights, Weava, Markup.io, Marker.io, Page Marker (and similar "draw on page" extensions), ZoomIt, Presentify, Share the Mark, Diigo, Liner, Microsoft Edge (Web capture), Gemini in Chrome. Plus two web standards: W3C Web Annotation and Text Fragments.

## Main tools

| Tool | What it does | Free or paid | How it shares | Where notes live |
| --- | --- | --- | --- | --- |
| Hypothesis | Highlight and comment on page text, alone or in groups | Free for people. Client is open source (BSD) | Public notes, or private groups. Needs an account | Hypothesis servers |
| Glasp | Social highlighter for web, PDF, YouTube, Kindle, with AI | Highlighting free. Paid tier adds more AI (no price shown) | Public profile and feed | Glasp cloud, with an account |
| Web Highlights | Highlight and note web pages and PDFs, tags, AI summary. About 200,000 users, 4.8 stars | Core free, with 1 AI summary a day (on-device Gemini Nano). Cloud sync, public links and unlimited summaries are paid | Public link (paid). Copy as Markdown (free) | On your computer, no account. Cloud sync paid |
| Weava | Highlight and note, sorted into folders | Free up to 100 MB. Premium $3.99 a month (sale price, normally $7.99) | Shared folders (Premium) | Weava cloud, with an account |
| Markup.io | Teams leave feedback on websites and files | Pro $79 a month, Business $499 a month. 14-day trial, no free plan | Share link to a review | Markup cloud |
| Marker.io | Bug reports with marked-up screenshots | From $39 a month (yearly). 15-day trial | Sends to Jira, GitHub, Linear and others | Your issue tracker |
| "Draw on page" extensions (Page Marker and similar) | Pen, shapes and text on the page | Mostly free | Screenshot only | Often nowhere: Page Marker Pro clears on reload |
| ZoomIt (Windows), Presentify (Mac) | Draw on the whole screen, zoom, spotlight, for talks | ZoomIt free. Presentify $9.99 | None | Not saved to a page |

**Also seen**

- **Share the Mark** (Firefox): marks tied to page content, a share link that redraws them on the live page, and "no accounts, no servers". The closest match to Page Notes. It had 1 user.
- **Diigo**: bookmarks, highlights, comments and sticky notes. Its pricing page blocked our check.
- **Liner**: started as a highlighter. It now sells AI search (Pro $14.99 a month, yearly).
- **Edge**: Web capture lets you draw on a screenshot, and notes go to OneNote. Nothing stays on the live page.
- **Gemini in Chrome**: answers questions about your open tabs. Its page lists no drawing, notes or past-trail features.

## Our edge

What Page Notes does that the products above don't.

1. **Share without a server.** The notes ride inside the link after `#pn=`. No account, no upload, free. Most tools above need an account and their cloud, and Web Highlights charges for public links. Only Share the Mark (Firefox) does something similar.
2. **Draw and present on the live page, and keep it.** Pen, arrows, stickies, emoji, GIFs, laser, spotlight and blur, saved per page or per site. Highlighters only mark text. Draw extensions forget on reload. Screen tools don't stick to the page.
3. **Remember what you read.** Rabbit Hole Map, Paste Memory (with on-device AI) and Time Capsule. None of the tools above list these.
4. **Nothing leaves your computer** unless you share a link.

## Ideas we took, and from where

None of these are built yet. Details are in [IDEAS.md](IDEAS.md).

| Idea | Taken from | Our twist (the edge) |
| --- | --- | --- |
| Live shared notes (Rooms) | Hypothesis groups, Markup.io reviews | Opt-in only. Link share stays free with no server |
| Paid tier for the parts that need a server | Weava, Markup.io, Web Highlights | Everything that runs in the browser stays free |
| AI page summaries | Web Highlights (1 free a day) | Same on-device model, free with no daily limit |
| Flashcards with spaced review | Web Highlights | Made from Paste Memory notebooks, free with no limit, plus Anki export |
| Export (Markdown, Notion, Obsidian) | Web Highlights | Add Anki, which their docs don't mention |
| Notes that stick to page text | W3C Web Annotation, Text Fragments | Also export to the W3C format so notes can move to other tools |

## Where they are ahead

- **Talking together:** replies, groups and live discussion (Hypothesis, Markup.io). See Rooms in [IDEAS.md](IDEAS.md).
- **Sync and phones:** your notes on every device (Glasp, Web Highlights, Weava).
- **More than web pages:** PDFs, YouTube, Kindle (Glasp, Web Highlights). Page Notes can't draw on Chrome's PDF viewer.
- **Team work:** send a bug straight to Jira or GitHub (Marker.io).
- **AI over your notes:** summaries and questions (Glasp, Web Highlights, Liner).
- **Other browsers:** Hypothesis and Web Highlights run beyond Chrome. Page Notes is Chrome only.
- **Users and trust:** Web Highlights has about 200,000 users and many reviews.

## Standards and research

- **W3C Web Annotation Data Model** (W3C Recommendation, 23 Feb 2017). A shared format for notes on the web. It points at text by its exact words plus the words around them (TextQuoteSelector), or by position, CSS path or an SVG shape. Page Notes uses its own format. Export to this format would let notes move to other tools.
- **Text Fragments** (`#:~:text=`). Built into Chrome 89+, Edge 89+, Firefox 131+ and Safari 18.2+. A link that scrolls to and highlights a passage. Same idea as `#pn=`, data in the part after `#`, but text only and no drawings.

Sources: the tools' own sites and store listings (hypothes.is, glasp.co, web-highlights store listing, weavatools.com, markup.io, marker.io, Chrome Web Store, addons.mozilla.org, learn.microsoft.com, apps.apple.com, liner.com, microsoft.com/edge, google.com/chrome), w3.org and web.dev.
