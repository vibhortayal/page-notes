# Ideas for later

Things we may or may not build. Nothing here is planned or promised.

Each idea says where it came from and what our edge would be. The products we looked at are in [COMPETITORS.md](COMPETITORS.md).

## Live shared notes (Rooms)

**Taken from:** Hypothesis groups and Markup.io reviews. **Our edge:** opt-in only; link share stays free with no server.

Today, notes go to other people only inside a share link. Rooms would let a group see each other's notes live on any page, like Google Docs.

**What it needs**
- A sync server, for example Supabase Realtime, or Yjs for live edits.
- Accounts, so we know who drew what and who can see it.
- Rooms: share a room code once, then everyone in the room sees the same notes.
- Marks that stick to page text, not screen spots, since each person's page can look different.
- Privacy work: notes are stored online, so we need delete, access control and a privacy policy.

**Other shapes we looked at**
- Public layer per page: anyone with the extension sees notes on that page. Hypothesis already does this, and it needs spam control.
- Peer to peer (WebRTC): nothing stored online, but both people must be online at once, and it is harder to make reliable.

**Current view:** keep link share as the free, private default. Add Rooms later as an opt-in. It is a large build.

## Paid tier

**Taken from:** Weava, Markup.io and Web Highlights charge for cloud features. **Our edge:** everything that runs in the browser stays free.

Rooms costs money to run (server, storage), so it is the natural paid part.

- **Free:** everything that runs in the browser, including link share.
- **Paid:** Rooms, mainly for teams that review websites together (design and QA feedback) or for classes.

Open questions: who pays first, pricing, how to take payment (the Chrome Web Store does not handle it), and how this fits with "nothing leaves your browser".

## Free AI page summaries

**Taken from:** Web Highlights. **Our edge:** free with no daily limit.

Web Highlights gives free users 1 AI summary a day, and unlimited only on its paid plan (checked Dec 8, 2026). Its summaries run on Chrome's built-in Gemini Nano, on the user's computer, so each one costs nothing to run.

Page Notes already uses Gemini Nano for Paste Memory. It could summarize any page with no daily limit, free, and nothing leaves the browser.

Open questions: where the summary shows (side panel or a sticky note on the page), and what to do on computers where Gemini Nano is not available.

## Flashcards from what you save

**Taken from:** Web Highlights. **Our edge:** cards from Paste Memory notebooks, free with no limit, plus Anki export.

Web Highlights turns highlights into flashcards and quizzes you on a spaced-repetition schedule (an SM-2 variant). Chrome's on-device AI can draft cards. Free users get a small daily AI quota and one AI deck a day; unlimited is paid (checked Dec 8, 2026).

For Page Notes: Paste Memory already keeps what you copy, sorted into notebooks. It could turn any section into flashcards with Gemini Nano, free and with no limit, and review them on a schedule. Export to Anki would go beyond Web Highlights, whose docs don't mention it.

## Export

**Taken from:** Web Highlights. **Our edge:** Anki export, and later the W3C Web Annotation format.

Web Highlights exports to Markdown, PDF, HTML, Notion, Obsidian and Capacities (checked Dec 8, 2026).

For Page Notes: export Paste Memory and page notes as Markdown first (works with Obsidian), then Notion, then Anki for flashcards. A Markdown file is local, so nothing leaves the browser unless the user chooses.
