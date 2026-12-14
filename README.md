# Supersteward

**One page between you and your AI agents.** A steward runs a house for its owner: keeps the work going, keeps the books, and brings the owner only the decisions that are theirs to make. Supersteward does that for you and your AI agents. They bring you decisions to make, show you what they're working on, and tell you what it's costing, all on one page that works on your phone and looks at home in Claude.

It's for anyone building with Claude, technical or not. You don't run any commands: Claude does the setup and keeps the page up to date. You look, tap and talk.

<p align="center">
  <img src="docs/review-light.png" width="260" alt="Review on a phone, in Light: a decision with short films of each option and Claude's pick">
  <img src="docs/work-dark.png" width="260" alt="Work on a phone, in Dark: each piece of work with who is on it, where it lives in git and its checks">
  <img src="docs/insights-light.png" width="260" alt="Insights on a phone, in Light: what moved this round against the usual, and this week's limit">
</p>

<p align="center"><sub>The example page that comes with the plugin: Review, Work and Insights.</sub></p>

## What you see

**Review.** The decisions Claude needs from you, one per card. Anything that moves is a short film; anything about looks is a picture; a choice of words shows the wordings themselves. Each card shows Claude's suggestion in a quiet box ("✦ Claude suggests B") with its why, and, when it helps, how easy the decision is to change later and what Claude's suggestion rests on ("Filmed on the real build", "Not tested yet"), each with its icon; the option Claude suggests carries Claude's ✦ after its name.
- Tap the one you want; tap it again to change your mind. What you picked gets a blue ring and a check. Claude's suggestion is never chosen for you, and nothing accepts them all in one tap: every answer is yours. Under Claude's suggestion, next to your note: **None of these** if none fits, **Decide later** to answer another time. Both can be undone from the message that confirms them, or by tapping them again before you leave the page: either way, the pick they cleared comes back.
- Leave a note by typing or speaking. **Improve** turns a rambling voice note into a clear one, and your exact words are kept beside it.
- A card you've answered folds to one line (the decision, your answer and the start of your note) once you move on, and says where it stands, with a glyph that fills as it goes: answered (half; the glyph says it, so the word is left to screen readers), **Sent 08:14** once it has gone to Claude (three quarters), and **Settled** once Claude has replied to it (a full check; a card left for later shows a clock and stays Sent). Tap it to open it again.
- A card you haven't seen on this device says **New** after its title, until you've had it on screen.
- Where it lives in the code sits behind **Details**, closed until you open it: tap a file and it opens on GitHub in a new tab.
- Your answers save as you go, the last words too when you leave the page right after typing. Open the page in two tabs or on two devices and each save joins what the other saved, so neither overwrites the other (with one rare exception, under Limits).
- Then tap **Send to Claude**: every answer goes to Claude in one message.

**Work.** Everything that's being done, grouped by what it needs, each group and each piece with its status glyph: needs you, stuck, in progress, being checked, done. Each piece is one row, the way Linear lists issues:
- its glyph, its title and how fresh it is ("3m ago");
- a quiet line of who's doing it (the main Claude session, a side session or a helper agent) and the model;
- a row of chips: where it lives, coloured by state (*only on this computer* in amber, *on GitHub* in blue, *waiting to merge #12* in green, *merged into main* in violet); its checks (*✓ 64/64* in green, *3 failed* in red); review findings (*2 findings to fix*); and one alarm when its time or tokens run high (*▲ Time and tokens far above usual*), or its memory is nearly full;
- what it delivered, where it stands now, and what's next, in Claude's message type;
- **Worked 2h 15m**, which opens its Details.

Work that's being checked or is done, with no checks recorded, says **Not checked**, so it never looks finished without proof. Details lists the rest as property rows, each with its icon: the agent and model, the branch, every git fact, the files it changed (each a link to the code), the checks and how many passed, what review found and fixed, its tokens and how full its memory is. When time or tokens run above usual, or memory is nearly full, the row carries an alarm chip that says which. Work finished more than a day ago folds to one line. A piece you haven't seen on this device says **New**; one whose state or note changed since you last saw it says **Updated**.

**Insights.** The numbers, each section with its icon.
- **What moved** comes first: one sentence about the latest round, then the (at most three) figures that moved most against the usual, each a tile: the figure large (*2h 15m*), a small line of the recent rounds with the usual dashed across it, and on one line its change (*▲ 62%* red when it took more, *▼ 23%* green when it took less, said in words to a screen reader) and the usual (*usual 2h 55m*). The time a round waited on you is never one of them, and never coloured: that's yours to spend. With fewer than three rounds it says it's too early rather than guess.
- Behind its **Details**: each round, measure by measure: time to prepare, time waiting on you, agent tokens, the share of the weekly limit, money when it's logged. Anything far above usual is marked, with the reason; time waiting on you never is.
- This week's limit, where today falls in the week, and the pace ("At this pace you'll use about 93% by the reset").
- Quality: checks passed (*2/2*), review findings fixed (*12/14*), work that came back after you approved it, decisions asked again. Numbers end on one right edge, words go in the line under each name.
- Your decisions: how many you've answered, how often you went with Claude's pick and how often none of the options fit, shown as counts, never a score.

At the top, under the page's name and a line with the round and how fresh the page is ("Round 4 · Updated 3m ago"; beside the tabs on a wider screen), one line says what needs you, each part with its glyph and colour: decisions waiting (or *Review complete*), work stuck or in progress, and this week's limit.

## The look

Supersteward uses Claude's own design language, measured on claude.ai: its neutral surfaces and hairlines, its semantic colours (green for done and passing, amber for what needs you, red for stuck and failing, blue for in progress, violet for being checked and merged) on softly tinted chips, and the system's fonts, so the page opens instantly. Claude's words (a card's line and why, a piece of work's summary, note and next step) are set like a Claude message, with **bold**, *italic*, `code`, lists, quotes and links; your own notes, and your words a card quotes, always show exactly as you typed them. One family of outline icons sits beside words, never instead of them, and every state has one glyph wherever it shows: a ring that fills as a thing moves along. Claude's clay colour is only on Send and on Claude's mark (a four-point sparkle, never Claude's logo). The page title and the wordings you compare are in a serif. Light and Dark follow your device, each designed on its own. It doesn't use Claude's logo or Anthropic's fonts, and it isn't made by Anthropic.

It's built on a few fixed scales, which the page's own checks hold it to:
- **Type:** 13 (meta, chips, captions), 14 (tabs and buttons), 15 (rows and Claude's words, 22 and 24 px lines), 16 (section headings, note fields, the wordings you compare, and a card's line on a phone), 18 (a decision), 28 (a figure in What moved), 30 (the title; 28 on a phone). Nothing else, and no half sizes. Weights 400, 500 and 600.
- **Space:** 4, 8, 12, 16, 24, 32 for every gap between blocks and rows. Inside small parts there is one more step, 6: between a 14 px icon and 13 px words (meta lines, code links, small buttons, the ✦ after a caption) and before a chip's or badge's first glyph. A chip's own icon sits 4 px from its words, a row's icon 8. Inline code is padded 2 and 4, as on claude.ai; hit areas reach further than they look.
- **Corners:** 6 for chips, code and badges; 8 for controls; 12 for tiles, cards and lists; 16 for note fields and the Send bar; fully round only for dots and small badges (counts, a picked tile's tick, the viewer's arrows).
- **Rows:** every row hangs its icon or status glyph in one 16 px column with an 8 px gap, so its words start on one 24 px gutter, on a phone too; a decision's glyph is 20 px, centred on the same column. Each icon is centred in a box as tall as the line it leads, never nudged. Icons are 14 px in chips and meta lines, 16 beside rows and controls, 20 beside a decision; chevrons and link arrows 12; the ▲▼ marks and a film's play mark 10; strokes 1.5 px at every size.
- **Figures:** tabular, compact and whole: *2h 15m*, *41m*, *182k*, *1.2M*, *46%*, a value never parted from its unit. Columns of numbers end on one right edge, never on a chip.
- **Measure:** Claude's words and the subtitle run at most 62 characters wide.
- **Motion:** a press answers in 100 ms, a selection in 150, a chevron turns in 160, the tabs' pill slides in 200 and a tab's content fades in over 120; a glyph sweeps into its new state when it changes. What moves uses transform and opacity only, nothing loops, and all of it stops with Reduce Motion. The sparkline's area and the empty part of a bar are a still dot pattern.

## Install

At the Claude Code prompt:

```
/plugin marketplace add abrar-ahmed6/supersteward
```

```
/plugin install supersteward@supersteward
```

Or in a terminal:

```bash
claude plugin marketplace add abrar-ahmed6/supersteward
```

```bash
claude plugin install supersteward@supersteward
```

In the Claude desktop app: **+** next to the prompt box, then **Plugins**, **Add marketplace** (`abrar-ahmed6/supersteward`), then **Add plugin**. It then works in every Claude Code session, the desktop app's Code tab included.

To try it for one session without installing, clone this repository and start Claude Code with it:

```bash
claude --plugin-dir /path/to/supersteward
```

Then just ask Claude: *"Set up Supersteward for this project"*, or *"Put the options on my Supersteward page"*.

## How a round works

1. **Claude starts a round**: it notes the time and your weekly usage, and decides which decisions really need you.
2. **Claude makes the cards**: one decision each, films for motion and pictures for looks, with its pick and why, and links to the code.
3. **Claude keeps Work true while it works**: who's on what, where it stands, what it changed, what checks found, what it cost.
4. **Claude publishes the page** and sends you the link. You answer when it suits you.
5. **Your answers come back** to Claude in one message. Claude replies on the page (your answers then say Settled), does the work, updates Work and the numbers, and marks the thread done.

## What it needs

You need:
- **Claude Code** with this plugin, and a **Claude account** whose pages (artifacts) can save data, take comments, take dictation and ask Claude. Those are the `db`, `comments`, `dictation` and `sample` page capabilities.
- **The Claude desktop app**, so that **Send to Claude** reaches your working session. Without it, your answers wait on the page and Claude reads them at your next message.

On the computer Claude works on (Claude checks with `supersteward.py doctor`, and offers to install what's missing):
- Python 3.9 or newer and ffmpeg, for films and pictures;
- git, for where the work stands and what it changed;
- optionally, the GitHub CLI signed in, to show pull requests;
- optionally, Node 18+ and Playwright, so Claude can test the page before sending it.

## Limits

- **Size.** A page holds at most 512 files (each film's cover picture counts), each file 32 MiB at most. Supersteward checks this before publishing, uploads in batches, and removes old films the page no longer uses.
- **Long answers.** A comment holds 4 KiB. Longer answers go as a few comments in one thread, and everything is also saved on the page.
- **Threads.** Each Send starts a comment thread, and a page holds a limited number. If it fills up, delete old finished threads on claude.ai.
- **Who can send.** Send to Claude works only for people who can edit the page, and only while a Claude session can receive it.
- **Voice.** Notes by voice work in Chrome-type browsers and the Claude desktop app's main window, for people in the page owner's organization. Elsewhere the microphone shows dimmed and says where voice works; typing always works.
- **Improve** needs Claude-in-the-page (`sample`); without it the button doesn't show. The first time, claude.ai asks you to allow it; if you say no, Improve shows dimmed and says how to be asked again.
- **Details remembered.** Opening or closing Details is remembered on your device, for Review, Work and Insights apart, where the page is allowed to keep anything; otherwise Details start closed.
- **New and Updated** are per device: what this browser has had on screen. Your first visit marks nothing, and where the page can't keep anything on the device, nothing is marked.
- **Settled** appears when Claude has replied and updated the page's live record; until then a sent answer says Sent, however long Claude takes.
- **Two tabs at once.** Two saves of one card at the very same moment can't both land (the page's storage keeps the last); the tab whose save was replaced puts both back together a couple of seconds later. If that tab is closed within those seconds, the change it saved last can be lost.
- **Code links** open on GitHub, GitLab or Bitbucket for work that's been pushed; work only on your computer shows its file without a link. A private repository opens only for people who can see it.
- **Films** play muted. iPhones need a particular film format; Supersteward converts films to it and refuses ones that won't play.
- **Privacy.** The page is private to its owner until they share it. Anyone it's shared with can see your answers, Work and Insights, including the repository's name. Supersteward never puts full file paths, passwords or keys on it.
- **Freshness.** Work and Insights are as current as the last time Claude updated them. Git states are read when Claude refreshes them, not continuously.

## Known issues in 0.5.2

An independent review of 0.5.1 found these, and they are still in 0.5.2. Version 0.6 fixes them and is in review now.

- A note alone counts as the answer on a card where you're meant to pick an option.
- The bar can say **Everything has been sent** when nothing has been answered yet, when every answer is Decide later, or while part of a send that was cut short is still waiting.
- Just before it sends, the page takes in answers saved on another device without showing you what changed.
- **Sent. Claude has your answers.** only means the comment posted, not that Claude has read it.
- Claude can read answers you haven't sent yet (the page saves them as you go) and may act on them.
- If you undo an Improve rewrite or correct dictated words, your earlier words can still be sent.
- One reply from Claude in a thread marks every answer sent in it as settled.
- An answer you take back isn't listed in what Claude reads.

## Trying it without a project

Claude can make a complete example, with placeholder films and pictures, and show it to you locally:

```bash
python3 skills/supersteward/scripts/supersteward.py example /tmp/supersteward-example
```

```bash
python3 skills/supersteward/scripts/supersteward.py build /tmp/supersteward-example
```

```bash
node skills/supersteward/scripts/check_page.mjs /tmp/supersteward-example --serve
```

That serves the page at http://127.0.0.1:8765 with a stand-in for claude.ai; what it would send to Claude prints in the terminal. Without `--serve`, the same script tests the page in eleven setups (two tabs on one page among them), measures its geometry (icons centred on their lines, one gutter per row, columns of numbers, the type and corner scales) and saves screenshots.

GitHub runs the same checks on every push and pull request (`.github/workflows/check.yml`): it makes the example, builds it and tests the page in Chromium. Their screenshots are kept with each run for two weeks.

## What's inside

```
.claude-plugin/plugin.json        the plugin
.claude-plugin/marketplace.json   lets this folder be added as a marketplace
skills/supersteward/SKILL.md      how Claude runs Supersteward
skills/supersteward/references/   cards, media, publishing, answers, work, time and cost
skills/supersteward/scripts/      supersteward.py (doctor, init, example, media, compare, build, published, stale,
                                  answered, cost, work, sync) and check_page.mjs (the tests, and a local preview)
skills/supersteward/template/     the page: HTML, CSS and JavaScript
skills/supersteward/starter/      what supersteward.py init writes
skills/supersteward/example/      the example (its films and pictures are made by supersteward.py example)
docs/                             the pictures in this README
```

## Licence

MIT: see [LICENSE](LICENSE). Supersteward is an independent project. It isn't made or endorsed by Anthropic, and Claude is Anthropic's trademark.

## Credits

Most of the page's icons are drawn from [Lucide](https://lucide.dev) (ISC licence); a few of those come to Lucide from [Feather](https://feathericons.com) (MIT licence). The status glyphs and Claude's sparkle are Supersteward's own.

> ISC License. Copyright (c) 2026 Lucide Icons and Contributors. Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies. THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

> The MIT License (MIT). Copyright (c) 2013-present Cole Bemis. Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
