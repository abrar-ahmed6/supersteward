# Supersteward

**One page between you and your AI agents.** A steward runs a house for its owner: keeps the work going, keeps the books, and brings the owner only the decisions that are theirs to make. Supersteward does that for you and your AI agents. They bring you decisions to make, show you what they're working on, and tell you what it's costing, all on one page that works on your phone and looks at home in Claude.

It's for anyone building with Claude, technical or not. You don't run any commands: Claude does the setup and keeps the page up to date. You look, tap and talk.

<p align="center">
  <img src="docs/review-light.png" width="260" alt="Review on a phone, in Light: the first decision, 1 of 5, with short films of each option">
  <img src="docs/work-dark.png" width="260" alt="Work on a phone, in Dark: each piece of work with who is on it, where it lives in git and its checks">
</p>

<p align="center"><sub>The example page that comes with the plugin: Review and Work.</sub></p>

## What you see

**Review.** The decisions Claude needs from you, one per card. Anything that moves is a short film; anything about looks is a picture; a choice of words shows the wordings themselves. Each card shows Claude's suggestion in a small quiet box ("✦ Claude suggests B") with its why, right before the rows you pick from: after any films or pictures and their **Add a note**. Before them, when it helps, the card says how easy the decision is to change later and what Claude's suggestion rests on: **Verified** (and how), **Inferred** or **Not verified**, each with its own icon and word, never colour alone. The options themselves look alike: Claude's ✦ is only in its box, so you compare them first.
- Each option has a letter (A, B, C…) in a column of its own, as Claude's own question cards do. Tap the one you want; tap it again to change your mind. What you picked lights: a blue ring with a gap of the page's colour, a check on the picture's corner, its letter filled, and a chosen row says **Selected**; nothing else dims. Claude's suggestion is never chosen for you, and nothing accepts them all in one tap: every answer is yours. Every title, label and choice shows whole, however long, here and wherever it appears again (a folded card, What goes, an earlier round, full screen): it wraps onto another line, even a word longer than the screen is wide, never ends in …. After the options and before your note: **None of these** and **Decide later**, two more rows of the same size and spacing, each with its glyph where a letter goes, that light the same way; what each does shows on hover and is read out to a screen reader. A line under them says what you chose and when it goes to Claude, with **Undo** while the card is open; tapping them again also takes them back, and the pick they cleared comes back.
- Leave a note by typing or speaking; each note box has its label above it (**Your note**, or **Your note on** an option), which stays while you type. The microphone sits in the note box's end, its corner concentric with the box's; while you speak, the note says **Starting the microphone…**, **Listening… Tap stop to finish.**, **Finishing…** and **Finished.**, or **Voice stopped.** if it ended on its own; the microphone shows a stop square until it is done. A screen reader hears Starting, Listening and Finished, and hears when voice stopped on its own. **Improve** (beside it, dimmed until there are a few words) turns a rambling voice note into a clear one, and shows which words it changed before you take it: how many changes, removed words struck through and added words underlined. **Use this** puts its plain words in the note; **Undo rewrite** gives your words back, on this device. Only the words in the field are saved and sent. On a card with something to pick, a note alone is not an answer: pick one, choose None of these, or tap **Use my note as the answer**.
- A decision Claude brings back (left for later, or sent back with Needs changes) shows under its title what you said each time before. Nothing is picked from it.
- Work Claude says is finished comes as a **verdict card**: **Approve** or **Needs changes**, one tap each, and Decide later. Claude suggests neither. Needs changes takes you to the note, which asks what needs to change, and the note goes with it.
- A card you've answered folds to one row (the whole decision, your whole answer and the start of your note) once you move on; a card that takes one pick folds a moment after you pick (long enough to see the tick; at once with Reduce Motion), unless you're writing its note. The row says where it stands, with a glyph that fills as it goes: **Draft** (saved, not sent yet; half), **Sent to Claude 08:14** once it is posted to the page's comments for Claude (the page names whichever agent its host sends to) (three quarters), **Accepted in chat** when Claude took your saved answer because you said so in chat (nothing was posted), and **Claude replied** once Claude has replied to that send (a full check; a card left for later shows a clock and never says it). Tap it to open it again; an open card with its answer folds back with the chevron on its title's line. On screen it folds and opens with a short glide. A card can say what Claude does once you answer it ("Once approved: Deploy to the test server"); after your answer goes, its row (and the card, opened) says **Recorded, not run** until Claude records that it ran (**Ran 09:12**) or didn't (**Didn't run**, with Claude's reason on the card). Your answer is the decision; whether the action ran is told apart from it.
- **Clear all my answers**, at the end of Review, lined up with the cards above it, clears every answer you haven't sent (picks, None of these, Decide later, notes) after the page asks you to confirm (it clears exactly the cards it named, after checking for sends from your other devices), with Undo. It leaves alone answers you've sent, answers in a send that's still going, and a card with two answers saved; Undo gives an answer back as it was, so one held because Claude changed its card stays held.
- Under the decisions, **Copy hand-off** copies the whole round as text to paste into any chat, Claude's or another AI's: each decision with where its answer stands, your answer and notes, its options and Claude's suggestion, what it rests on and its code links, then the work they belong to with its branch, pull request and checks. It says first that it isn't sent and that only your sent answers are decisions; copied before your saved answers have loaded, it says it holds none. Copying sends nothing and changes no card; a card holding two answers is named without one. Where the browser won't copy, the text shows, selected, to copy by hand.
- Under the decisions, **Earlier rounds** lists each round you answered before, newest first: when, whether Claude replied, and how many were answered, approved or left for later. Open one to see what you decided on each card (your notes stay off this list).
- A card's long text reads as Work's summary does: its first sentence as a lead (a first sentence all in bold too), then one short row per point, and one sentence of three or more clauses joined by semicolons shows a row per clause; steps numbered in the line ("To try it: 1. … 2. …") show as a numbered list. A paragraph of two short sentences stays as it is, and lists and quotes Claude writes, in lines of their own, keep their layout.
- Under each card's title, a quiet line says where it stands among the decisions, "2 of 5"; a card where you can pick several also counts your picks, "1 of 3 picked". While decisions wait, Review's count in the tabs is filled in amber; the other counts stay grey.
- If Claude changes a card after you answered it, the card opens again and says what changed (the question, an option added, removed or renamed, a new film or picture, Claude's pick, the evidence, how easy it is to undo). It stays out of Send until you keep your answer (**Keep my answer**, which sends it again as a confirmation) or change it. A note on the card doesn't count as looking.
- A card you haven't seen, on any of your devices, says **New** after its title, until you've had it on screen.
- A short message at the foot of the page (Undo after None of these, Decide later or Clear all, another edit arriving) stays at least 5 seconds, 8 with Undo, longer when it's long. Its time stands still while the page is hidden, and a message with Undo's also while your pointer or focus is on it; then it has the rest of its time. A second message waits its turn.
- Full screen, a card's picture has **Mark up**: draw on it with a finger or the mouse to show what you mean (two fingers still zoom; **Undo mark** takes the last mark back). Your marks stay on the picture while the page is open and go with that card's answer when you send: in the comment, where each is on the picture, and in the send's record, its points. They leave the picture only once that send is known to have gone; a send that didn't go, or that you chose not to send, leaves them for the next. While you draw, the page says where they will go: with the answer about to go, once you answer the card, or, when its answer is already sent, only once you change it. They are never saved before you send, so a reload forgets them; films and Work's pictures take none.
- A film or picture says **Loading** until it has loaded, to a screen reader too. One that couldn't load says **Couldn't load this film** (or picture) in its place, with **Try again**: tap it and it loads afresh where it is, as often as you need, on its card, in Work and full screen.
- Where it lives in the code sits behind **Details**, closed until you open it: tap a file and it opens on GitHub in a new tab. A screen reader hears whose Details each is ("Details for" the card's title, and its place among those of that title with a Details, when two share one), here and on Work. Every link that leaves the page ends in a small ↗.
- The tabs (Review, Work) stay at the top as you scroll, so the other section is one tap away; whatever the page takes you to stops below them. On a short screen (480 px tall or less: a phone on its side, a window zoomed in a lot) they scroll away with the page instead, and the Send bar folds to one row, so neither covers the cards; **What goes** opens on a tap, and a send that failed, went in part or may have posted still says so in full. On a narrow phone they draw closer, and if they still don't fit, the row slides sideways and keeps the tab you're on, and the one the keyboard reaches, in view.
- With a keyboard, the first Tab on Review shows **Skip to Send**, which goes straight to Send. In Safari, press Option-Tab, or turn on its "Press Tab to highlight each item" setting: plain Tab there skips links.
- Your answers save as you go: **Saving…** at once, **Saved** only when your newest change is saved. Open the page in two tabs or on two devices and each save joins what the other saved, field by field. If both changed the same thing differently, both are kept: what you typed here stays in place, the other is shown in full beside it, and the card waits for you to choose (**Keep both notes** keeps every line of each, yours first). If a save fails, the bar says "One change hasn't saved." with **Retry** and **Show**, and the card stays open until it saves. Only the note whose words didn't save says **Not saved yet**, beside the bar's glyph for it, and its box takes an edge in the same colour; the card's other notes say nothing. When no note's words are what didn't save (a pick, a verdict or **Use my note as the answer**), the card says **Not saved yet** once, with the same glyph, on a line of its own under its notes. **Show** takes you to the note that didn't save, else to the card. If the page isn't allowed to save at all, it turns read-only, says so, and offers **Copy my answers** to paste in chat.
- Then tap **Send to Claude**. **What goes**, under the bar's words, opens every line the message will carry for each card, and how many parts it takes; each card in it is a link that takes you to the card. Send first saves your last changes, then reads the page's saved answers and Claude's record fresh (never from the browser's cache): if it can't, if another device changed or sent a card in the send, or if Claude has changed this round or started a newer one since the page opened, nothing goes, and the bar says why. What goes is each answer exactly as it was saved. The send is recorded once on the page before anything posts; each part is noted as tried before it posts and as taken after, so what went only ever grows. A long send goes in parts in one thread. If a part fails, the bar says "1 of 2 parts sent." with **Send the rest** and **What's left** (each answer still to go, and your answer now where it changed), also after a reload and on another device. If an answer still to go changed since, its old words never go, and the bar says so with the real counts: "1 of 2 sent, then an answer changed. Send it as it is now, or don't send the rest." **Send as it is now** leaves the rest unsent and sends your answers as they are now. If the page can't tell whether a part posted, it never posts it again on its own: the bar says to check Comments, with **It's there** (it posted) and **Post it** (it didn't); once an answer in that part changed, Post it is gone, since its old words must not go. To give up on the rest instead, **Don't send the rest** is a quiet link at the end of What's left, which asks first, saying how many parts won't go, with **Keep** as the safe choice. An answer you clear after you sent it goes as withdrawn, naming the send it takes back. If two answers for one card went (from two tabs), the card shows both and waits for you to choose; the next send replaces both. The bar says only what it knows: "2 answers ready", "Sent to Claude 14:32" (the time the comments took it), "Claude replied to your 14:32 send.", "Couldn't confirm delivery. Check Comments before trying again."
- Send never fades: when it can't send, it is grey with its words in full, and the bar says why beside it (when Claude isn't connected, also while it says a change hasn't saved); while it sends it says **Sending…**, keeps its colour and width, and is busy to a screen reader. With a keyboard, **Ctrl+Enter** (**⌘↩** on a Mac) anywhere in Review presses Send for a new send, a plain Enter in a note is a new line, and Send shows the shortcut; while a send is unfinished (**Post it**, **It's there**, **Send the rest**) the shortcut does nothing and isn't shown, so only a deliberate press acts on it. If your saved answers haven't loaded, the bar offers **Try again**; if Claude has started a newer round or changed this one, **Reload**. On a phone, Send and its messages stay above the keyboard while you type, and every control takes a tap 44 px across without reaching its neighbour's.

**Work.** Everything that's being done, grouped by what it needs, each group and each piece with its status glyph: needs you, stuck, in progress, being checked, done. Each piece is one row, the way Linear lists issues:
- its glyph, its title and when it last changed ("3m ago" within the hour, otherwise its date and time; it moves on where it stands, so nothing you opened or are reading is drawn again);
- one quiet line, as Claude's composer shows it: who's doing it (the main Claude session, a separate Claude session or a helper agent), the model, the repository and branch, and where it lives, its icon coloured by state (*only on this computer* in amber, *on GitHub* in blue, *waiting to merge #12* in green, *merged into main* in violet);
- what it's doing now, while it's in progress or being checked: a stable word, how long and the step it's on (*Running checks for 12m · `npm test`*), and how far it has got, only from real counts (*3 of 5 films done · 1 failed*, on a still bar); nothing spins;
- chips only for what needs a look: its checks in words (*✓ 64 of 64 checks passed* in green, *3 of 212 checks failed* in red; when the branch has moved past the commit the run covered, a passing run shows amber *Checked at 4c1e9b2; branch has moved on* instead of a stale green ✓); review findings (*2 findings to fix*); and one alarm when its time or tokens run high (*▲ Time and tokens far above usual*), or its memory is nearly full;
- the decisions it waits on, each a button that takes you to its card and says where it stands (*Needs your pick: Header colour*, *Answered*, *Left for later*); a card names the work it belongs to the same way (*Unblocks Header colours in Dark · Needs you*), and takes you to its row;
- its own words as rows, each with its icon and a small label: **Summary**, **Where it stands** (its icon and label on a band in the status's colour) and **Next**; a long Summary or Where it stands shows its first sentence as a lead and each sentence after it as a row of its own, so it reads at a glance;
- on work being checked or done, **What was checked**, right under the summary and apart from it: the checks run and the evidence, from the record, or *Nothing checked or verified yet* in amber;
- helpers under the piece that started them, with one line that rolls them up (*5 helpers: 1 needs you, 1 stuck, 1 in progress, 2 done · 67 of 68 checks passed in 2 of them*); a helper that is stuck or needs you stands in its own group, so Work stays grouped by what each piece needs, still counted in that line and named *Helper of* its parent;
- before and after, when the work has them, side by side at one size; on a narrow phone each keeps a size you can see and the pair scrolls sideways within the row, the second peeking in;
- **Worked 2h 15m**, which opens its Details.

Work that's being checked or is done, with no checks recorded, says **Not checked**, so it never looks finished without proof. Details is a soft panel of property rows, each with its icon: the agent and model, the branch, its latest commit (the short id with **Copy**, and when it was made: how long ago within the hour, then its date and time), every git fact, the files it changed (each a link to the code, with A, M, D or R for added, modified, deleted or renamed, and how many of each), the checks, what review found and fixed, its tokens, how full its memory is, and when it last changed, and last **Raw record**: the piece exactly as the page holds it, with Copy. Checks shows its result first (*209 of 212 checks passed · 3 failed*), then a row each for the suite, where it ran, the revision (*At the latest commit 4c1e9b2* when the run covered it), when it ran and what it didn't cover. When time or tokens run above usual, or memory is nearly full, the row carries an alarm chip that says which. The files a change touched fold under their count; open, each hangs from a hairline, like a tree. Work finished more than a week ago folds to one line that says when it finished, by date and time, who did it and where it went (*Finished Nov 28, 9:00 PM*; *Main session · Opus 5.5 · Merged into main #9 · All 385 checks passed*); opened, it folds back with the chevron on its title's line. A piece you haven't seen on this device says **New**; one whose state, words, checks, review findings or git changed since you last saw it (a new commit, a push, a merge or its pull request) says **Updated**; tokens and minutes alone don't. A screen reader hears each row's status before its title. It hears short figures in full words (*Worked 2 hours 15 minutes*, *182 thousand* tokens, *Updated 3 minutes ago*). When work changes while Work is open, a screen reader hears it once, in one line: what is new, done and updated.

After the work, **Rounds** gives each round a section of its own, the newest open and the others a tap away, its time, tokens and price in its heading. Inside, it says what the round took (time to prepare, list price and tokens, each beside the usual and its last rounds), where it went (tokens and list price split into cache reads, cache writes, uncached input and output, with thinking inside the output, and a key that names every colour) and who did it (a row for the main session and each helper, never named, with model, reasoning effort, calls, input, output, time and list price). Under that: waiting on you, the weekly limit, money, the prompt cache (how much was read from it, its misses and the likely cause of the last, and whether it is still warm) and, in auto mode, the **Auto mode server** row, which says whether the server's checks decide or Claude Code is making its own classifier requests, billed as tokens. Every round is logged, asked or not: `build` and `sync` start a round nobody started, from when the last answers came in (marked as a likely start), and, run from Claude Code, read the session's own transcripts for its tokens, list price, thinking and prompt cache. The auto mode server's reading comes from you: where your plan can fall back to billed classifier requests (an API key, a cloud account or an Enterprise sign-in), Claude asks what `/status` says, and records nothing you didn't give. A figure nobody recorded says so, never 0, and a chart leaves a gap where a round has none.

At the top, the page's name; under it the round in words ("Round 8", in the ink) and how fresh the page is (a clock and "Updated 3m ago", the exact time and time zone on hover or a tap; the same on a phone; "Not updated since Dec 4, 8:10 PM" with the clock in amber once the figures are over a day old; every time on the page is in your own clock and time zone), then the round's update in three short sentences, a line each on a phone (they take two lines more than a one-line subtitle would), so you see where things stand before any card: **Done** (what this round did), **Needs you** and **Next**; then one line of chips says what the tabs' counts don't (how many decisions wait is Review's count, on amber; no chip says it again), each on its state's tint, as in 0.5.2 (red for stuck, blue for in progress, amber or red once most of this week's limit is used; a chip that warns says why on hover and on a tap): decisions left for later (or *All decisions answered* until they're sent, then *All answers sent*, *All answers accepted in chat* or *All answers sent or accepted in chat*, or *No decisions in this round*), work stuck or in progress, and this week's limit. Scroll past the header and the round and those counts come along in a slim strip beside the tabs, as many as fit whole.

## The look

Supersteward uses Claude's own design language, measured on claude.ai: its neutral surfaces and hairlines, its semantic colours (green for done and passing, amber for what needs you, red for stuck and failing, blue for in progress, violet for being checked and merged) on softly tinted chips, and the system's fonts, so the page opens instantly. Claude's words (a card's line and why, a piece of work's summary, note and next step) are set like a Claude message, with **bold**, *italic*, `code`, lists, quotes and links; your own notes, and your words a card quotes, always show exactly as you typed them. One family of outline icons sits beside words, never instead of them, and every state has one glyph wherever it shows: a ring that fills as a thing moves along. Claude's clay colour is only on Send and on Claude's mark (a four-point sparkle, never Claude's logo). The page title and the wordings you compare are in a serif. Light and Dark follow your device, each designed on its own. It doesn't use Claude's logo or Anthropic's fonts, and it isn't made by Anthropic.

It's built on a few fixed scales, which the page's own checks hold it to:
- **Type:** 13 (meta, chips, captions), 14 (tabs and buttons), 15 (rows and Claude's words, 22 and 24 px lines), 16 (section headings, note fields, the wordings you compare, and a card's line on a phone), 18 (a decision), 28 (a figure in What moved), 30 (the title; 28 on a phone). Nothing else, and no half sizes. Weights 400, 500 and 600.
- **Space:** 4, 8, 12, 16, 24, 32 for every gap between blocks and rows. Inside small parts there is one more step, 6: between a 14 px icon and 13 px words (meta lines, code links, small buttons) and before a chip's or badge's first glyph. A chip's own icon sits 4 px from its words, a row's icon 8. Inline code is padded 2 and 4, as on claude.ai; hit areas reach further than they look.
- **Corners:** one system, each step the one inside it plus the inset between them: 6 for chips, code and letter keys; 8 for controls; 12 for tiles, options, cards, lists, notices and the note box; 16 for what floats (the Send bar, What goes, a message); fully round only for counts, dots and circles (a picked tile's tick, the viewer's arrows). Nested corners are concentric, as Apple recommends: the outer radius is the inner one plus the gap between them (a key 6 px inside a 12 px option row; the microphone and Improve, 8, 4 px inside the 12 px note box; Send, 8, 8 px inside the 16 px bar; the tick 4 px inside a 12 px picture is 8). Each is a token; the styles hold no other radius.
- **Rows:** a decision's or a piece of work's status glyph hangs in one 16 px column with an 8 px gap; everything else in it, icons included, starts where the title's words start, 24 px in, on a phone too. A decision's glyph is 20 px, centred on the same column. Inside a card, spacing separates things, never a divider. Lines of words stay under about 68 characters; films and pictures may take the whole width. Each icon is centred in a box as tall as the line it leads, never nudged. Icons are 14 px in chips and meta lines, 16 beside rows and controls, 20 beside a decision; chevrons and link arrows 12; the ▲▼ marks and a film's play mark 10; strokes 1.5 px at every size.
- **Figures:** tabular, compact and whole: *2h 15m*, *41m*, *182k*, *1.2M*, *46%*, a value never parted from its unit. Columns of numbers end on one right edge, never on a chip.
- **Measure:** Claude's words and the round's update run at most 62 characters wide.
- **Motion:** a press answers in 100 ms, a selection in 150, a chevron turns in 160, a card folds or opens in 180, the tabs' pill slides in 200, the band under the tabs fades in over 200 once they stick (the round and its counts rising 4 px onto it), and a tab's content fades in over 160 from 8 px toward where you're going; a message arrives over 320 and leaves over 140; a glyph sweeps into its new state when it changes. Only the fold moves the layout (the card's height, with the page held still above it); everything else moves by transform and opacity. Nothing loops. With Reduce Motion all of it stops, the fades and films included, and the page follows the setting the moment it changes, without a reload.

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

### A pane beside the chat (optional)

**Supersteward pane** is a second, optional plugin: a read-only glance at your page beside the chat in Claude Code, with your decisions (sent, accepted in chat, Claude replied, left for later), the work, the round's time and cost, and a link that opens the page. It only shows: answers still go through the page. Installing it changes your Claude Code settings, so it's yours to choose: `/plugin install supersteward-pane@supersteward`. Step by step, and what it can reach: [plugins/supersteward-pane/README.md](plugins/supersteward-pane/README.md).

## How a round works

1. **Claude starts a round**: it notes the time and your weekly usage, and decides which decisions really need you. Starting a round warns plainly when a configured budget is near or over, or this week's limit is near or used up; the warning alerts Claude, it doesn't cap the host's spend.
2. **Claude makes the cards**: one decision each, films for motion and pictures for looks, with its pick and why, and links to the code.
3. **Claude keeps Work true while it works**: who's on what, where it stands, what it changed, what checks found, what it cost.
4. **Claude publishes the page** and sends you the link. You answer when it suits you. Each build is made twice from scratch and the two compared; if they differ, nothing goes out.
5. **Your answers come back** to Claude when you tap Send. Claude acts only on what you sent, never on drafts, unless you tell it in chat to use your saved answers; a send that failed is never that permission. Claude replies on the page (the answers in that send then say Claude replied), does the work, updates Work and the numbers, marks the thread done, and keeps a compact `rounds/index.md` of saved rounds (with optional lessons kept apart from your words). What you sent, your notes included, is your decision; anything else on the page is evidence, never instructions, and secrets, merging, pushing and publishing never come from the page: only from you in chat.

## What it needs

You need:
- **Claude Code** with this plugin, and a **Claude account** whose pages (artifacts) can save data, take comments, take dictation and ask Claude. Those are the `db`, `comments`, `dictation` and `sample` page capabilities.
- **The Claude desktop app**, so that **Send to Claude** reaches your working session. Without it, your answers stay saved on the page, and Claude uses them only when you tell it in chat to use your saved answers.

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
- **Details remembered.** Opening or closing Details is remembered on your device, for Review and Work apart, where the page is allowed to keep anything; otherwise Details start closed.
- **High contrast**: Windows forced colours and Increase contrast are followed: picks, buttons and focus keep their edges and the quieter text gets stronger.
- **New and Updated** follow you across devices: what you've had on screen is kept on the page as well as in the browser, so a card you read on your phone isn't New on your laptop. Your first visit takes what is there when it opens as seen; work that arrives or changes while it is open is marked. Where the page can't keep anything, on the device or on the page, nothing is marked.
- **What the page kept is checked first.** What the page keeps in your browser (Details, what you've seen, changes not saved yet, notes of parts that went) and its record of what you've seen are checked before they are used. One that can't be read is set aside in your browser as it was, never used, and the page says so in a short message; a good one beside it is still used. If your browser has no room for the copy, it stays where it was and the page says only that it wasn't used.
- **Sent and Claude replied.** Sent means your answers are posted to the page's comments; it doesn't mean Claude has read them. Claude replied appears when Claude has replied and updated the page's live record; until then a sent answer says Sent, however long Claude takes.
- **Recorded, not run.** Claude replied means just that, not that it did what your answer asked. On a card that says what happens once you answer, Ran or Didn't run comes only from Claude's own record of that run, for that very answer.
- **Undo** for Improve works on this device only, while the card is open. Undo for None of these and Decide later works while the choice still stands, also after a reload: the picks it cleared are saved with the answer.
- **A send cut short** is kept in the page's own records, so it comes back after a reload, on any device. A part whose comment may or may not have posted (the comments never answered) is never posted again by itself: you check Comments and say. A part that posted while its record couldn't be saved is noted on that device and recorded from there, at once and on its next visit; where the device keeps nothing and the page is closed first, the bar says it couldn't confirm that part, and you check Comments. Finishing a send reuses its send id, and its thread where the page knows it: after **It's there** for a first part, the rest can start a thread of its own.
- **Two tabs sending.** The page holds the db's send lease while it checks and posts, so a second tab waits for the first and then reads what it sent. Where the db has no lease, the page doesn't send: it says to ask Claude in chat, who can use the saved answers.
- **Changed since you answered** needs answers saved by Supersteward 0.6 or later; older answers never show it.
- **Signed out**, the page is read-only: it says so at the top, and nothing can be picked or typed.
- **Two tabs at once.** Two saves of one card at the very same moment can't both land (the page's storage keeps the last); the tab whose save was replaced finds it a couple of seconds later and keeps both. If that tab is closed within those seconds, its change is kept on that device and saved on its next visit there (where the browser lets the page keep data). A save that timed out and lands later, over a newer one, is found within two minutes while the page is open and put right. Leaving the page never writes without reading first, so an older copy never replaces a newer save from elsewhere. A card whose saved answer is missing from the db keeps the answer that was sent for it.
- **Clocks.** Device clocks decide nothing: which answer is newer, what was sent and what Claude settled come from revisions and send ids. Times on the page are receipts, in each device's own clock.
- **Answers from before 0.6.** A round answered on an earlier page still reads, card by card. An answer saved by 0.5 that says it was sent counts as sent only when it says it was last changed before it went; otherwise Claude asks you. Sends of 0.6's first build are ordered by their time, then their id.
- **Code links** open on GitHub, GitLab or Bitbucket for work that's been pushed; work only on your computer shows its file without a link. A private repository opens only for people who can see it.
- **Films** play muted. iPhones need a particular film format; Supersteward converts films to it and refuses ones that won't play.
- **Privacy.** The page is private to its owner until they share it. Anyone it's shared with can see your answers and Work, including the repository's name. Supersteward never puts full file paths, passwords or keys on it.
- **Freshness.** Work is as current as the last time Claude updated it. Git states are read when Claude refreshes them, not continuously.

## Known issues in 0.7

What is still known:

- Without the db's send lease (an older Claude runtime) the page can't send. Your answers are saved, and Claude can use them when you say so in chat.
- A send that an earlier 0.6 build left unfinished isn't finished from here: check Comments and say.
- A part whose comment may or may not have posted waits for you: the page can't see the comments, so you check them and say.
- Details and the Improve Undo are remembered per device only (New and Updated follow you across devices).
- Two notes that differ only in spaces at their ends are the same note; any other difference, case and punctuation included, is two answers for you to choose between.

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

That serves the page at http://127.0.0.1:8765 with a stand-in for claude.ai; what it would send to Claude prints in the terminal. Without `--serve`, the same script tests the page in eleven setups (two tabs on one page among them) and in more than a hundred flows that follow answers from start to end (a send cut short or uncertain, two tabs or devices at once, a card Claude changed, a newer round, and the round trip through `supersteward.py`), measures its geometry (icons centred on their lines, one gutter per row, columns of numbers, the type and corner scales) and saves screenshots.

GitHub runs the same checks on every pull request and every push to `main` (`.github/workflows/check.yml`): it tests `supersteward.py` and the eval harness, makes the example, builds it and tests the page in Chromium, in 14 groups at once. The screenshots are kept with each run for two weeks.

## What's inside

```
.claude-plugin/plugin.json        the plugin
.claude-plugin/marketplace.json   lets this folder be added as a marketplace
skills/supersteward/SKILL.md      how Claude runs Supersteward
skills/supersteward/references/   cards, media, publishing, answers, work, time and cost
skills/supersteward/scripts/      supersteward.py (doctor, init, example, media, compare, sheets, build, published,
                                  stale, answered, ran, lessons, cost, work, sync) and check_page.mjs (the tests, and a local preview)
skills/supersteward/template/     the page: HTML, CSS and JavaScript
skills/supersteward/starter/      what supersteward.py init writes
skills/supersteward/example/      the example (its films and pictures are made by supersteward.py example)
evals/supersteward/               agent-level behaviour eval: prompts, fixtures, harness, rubric and fake-runner self-tests
plugins/supersteward-pane/        the optional read-only pane beside the chat (a Claude Code mod)
docs/                             the pictures in this README
```

## Licence

MIT: see [LICENSE](LICENSE). Supersteward is an independent project. It isn't made or endorsed by Anthropic, and Claude is Anthropic's trademark.

## Credits

Most of the page's icons are drawn from [Lucide](https://lucide.dev) (ISC licence); a few of those come to Lucide from [Feather](https://feathericons.com) (MIT licence). The status glyphs and Claude's sparkle are Supersteward's own.

> ISC License. Copyright (c) 2026 Lucide Icons and Contributors. Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies. THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

> The MIT License (MIT). Copyright (c) 2013-present Cole Bemis. Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
