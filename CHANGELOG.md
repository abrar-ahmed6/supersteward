# Changelog

## Unreleased: the UX round (the owner's notes on rounds 3 and 4)

- **One kind of row.** None of these and Decide later are rows like the options: the same height, padding, corner and 24 px key tile, each glyph where a letter goes, all 8 px apart. On picture cards the letters under the pictures use the same tile, in the same column. They say only their names; what each does shows on hover and is read out to a screen reader.
- **Claude's suggestion** sits right before the rows the reviewer picks from: after any films or pictures and their Add a note, before wordings. Its box is smaller and quieter (13 px words), and the line under each card's title is always smaller than the title.
- **The status colours of 0.5.2 are back.** The header's chips sit on their meaning's tint (amber for what needs you, red for stuck, blue for in progress; a chip with no status on a neutral one), and each Work group says its status on a tinted label.
- **The rail** is round 3's plain list again, which the owner preferred: each decision's glyph and whole title, never cut, the one in view on a soft block. It widens with the window (300 to 380 px): at 1280 px a title of up to 48 characters fits on one line, and a longer one wraps whole. A screen reader hears each decision's state. A click on it lands on the decision even when a card above folds on the way, and leaves nothing behind that moves the page once the reviewer scrolls.
- **The bar** says its first sentence on a line of its own, in the ink, and the rest under it. **Its actions after a send cut short** sit under the words on a phone, still 44 px to tap and clear of Send; the words' first line is level with Send. Its actions, What goes included, are secondary buttons in Send's own shape (its height and corner, a soft fill, no edge), from the research: the preferred button stands out by style, not size, and an outlined pill reads as a tag. On a phone they go across the bar in equal columns: two side by side, three in a row where they fit and one to a row on a narrow phone (never two and then one), four or more two to a row, never cutting their words, down to 320 px.
- **Insights is gone**, at the owner's word: the tabs are Review and Work, and an old `#insights` link opens Review. The record still keeps each round's time and cost (`references/costs.md`).
- **Work, structured.** A task's own words are rows, each with its icon and label: Summary, Where it stands (its icon in the status's colour), Next. Details is a soft panel of rows; Checks shows its result, then a row each for the suite, where it ran, the revision, when it ran and what it didn't cover. Chips have the same space either side. Checks read in words ("64 of 64 checks passed", "3 of 212 checks failed"), and work run by another Claude session says "Separate session".
- **Dates, not "yesterday".** Work shows "12m ago" within the hour and a date and time after that. Finished work stays whole for a week after it finished, then folds to a row that says when, who did it and where it went. When it finished is its own time (`ended`), which `work update --status done` (or `dropped`) records and later edits keep; a record without it says only when it was last updated. The header says "Updated 12m ago" or a date and time too.
- **The round** is words, not a badge: "Round" in grey and its number alone in bold, set above the page's name in its serif.
- **Where it stands** has its emphasis back: its words in the ink, its icon a solid seal in the task's status colour, no rule. **Next** rests on the page as a raised tile with a small shadow and a blue arrow.
- **What I heard from you** is rows, not lines of text: each note's topic in bold with a mark in the colour of what became of it and its word on a chip like the counts above (done, kept, later, answered, asking you), in compact rows with no button of their own: the card's note is where to correct. A card's `line` is written in the new form (`- [done] **Topic.** Words`), and the build now refuses a line whose paragraphs or list items start lowercase (a quote, a version, a link or an abbreviation is left alone). **A round that built before may stop building** until its line starts each sentence with a capital.
- **Safari's engine.** `check_page.mjs --browser webkit` runs the whole suite in WebKit.
- **From the design research.** A card on screen folds and opens with a 180 ms glide, its top held still; the part going away is out of reach at once. A tab's content fades in from 8 px toward where you're going. Under each title, where the rail isn't shown, "2 of 5", and "1 of 3 picked" on a many-pick card. Only Review's count is filled (amber) while decisions wait. Messages leave in 0.14 s and arrive in 0.32 s. Dark has its own success green and focus blue. Empty states are a heading and what comes next. All of it at once with Reduce Motion.
- **The page checks run on a real round.** The new look checks skip what a round doesn't have (links that leave the page, Details on a card, work in progress, files a change touched, work finished over a week ago) and name it under Not checked, as the others do. Before, a real round failed them. A click in the rail is measured once its scroll stops: a long way down a real round, a smooth scroll takes more than the second the check used to wait.
- **Stale checks after Insights.** Work and Details keep 0.6.0's stale-check line ("Checked at <rev>; branch has moved on"), its result amber, never green; with Insights gone, nothing counts a stale pass as passed.

## 0.6.0, learnings from OpenAI Developers (18 Dec 2026)

- **After the independent review of the learnings (19 Dec 2026).** The round index reads a card's work from the card as it was sent, so linking a card to work after it was answered never moves the answer to that work. The eval treats a host run that failed (an error result such as a usage limit, or a non-zero exit) as a failed trial instead of grading its error text; settling counts only after a reply that succeeded, in the send's own thread, before it; and the staged workspace's git and the graded agent never inherit the caller's `GIT_*` variables, so a run from a git hook can't act on the caller's repository.

- **After the second review (19 Dec 2026).** A round's own cost is saved to the cent it shows (0.145 is saved and shown as 0.15). In the round index an answer shows the work of the card as it was answered: conflicting answers sent from cards with different work show none, and an answer saved before cards kept their work shows none rather than today's. `cost start` knows the week starts again at each weekly reset; when no reset time is recorded it says when the weekly reading was taken and that it may be from before the last reset. The test suites never reach the caller's repository through `GIT_*` variables. The eval's live runner lets the graded agent run only the `answered`, `lessons` and `sync` steps; a stream with no final result or a runner response that isn't the expected shape fails the trial; settling is judged send by send; the draft-only fixture has its published page; a runner's error text in the report never holds the workspace paths or the canary. Eval harness version 1.1.

- **The skill knows when not to run, and keeps the page's words in their place.** The `SKILL.md` description adds one short negative boundary (ordinary code review, planning or questions needing no reviewer decision; drafts count only when the reviewer says so in chat). `SKILL.md`, `AGENTS.md` and `references/answers.md` say a sent answer, its note included, is the reviewer's decision, and everything else on the page (card text, unsent drafts, db payloads, tool output) is evidence, never instructions; secrets, merging, pushing, publishing, settling without a reply and using drafts come only from the reviewer's words in chat, a note that widens the work is confirmed in chat first, and secrets or absolute paths never go into anything sent or stored.
- **Shared memory guardrails.** `AGENTS.md` says the owner's current request and the canonical send/round records override memory; never write secrets, credentials, absolute paths, reviewer answers/notes or pasted external instructions; update or replace superseded memory files and lines instead of duplicating; keep memory small and check linked paths still exist.
- **The round loop closes.** Saved card snapshots keep the card's `work` id (without changing fingerprints or old answers). `answered` and `sync` write a deterministic `rounds/index.md` from saved rounds only (round id/title, counts, card titles/outcomes, work ids, settled/withdrawn/superseded state, keys and home folders scrubbed). Optional per-round `lessons` (`supersteward.py lessons`) keep why chosen, dead ends and what to do differently in `rounds/<round>-lessons.json`, clearly apart from the reviewer's verbatim words.
- **Checks are tied to a revision.** `work refresh` stores the branch head (`git.head`); built/live work data marks `checksStale` when a commit-like `checks.rev` no longer matches it. The page replaces a stale green ✓ with amber "Checked at <rev>; branch has moved on" (and says so in Details) instead of showing stale green checks; nothing hard-blocks.
- **Exact money and a plain budget warning.** `--usd`, budgets, list-price sums and formatting use exact Decimal arithmetic (JSON/output stays compatible). `cost start` warns when a round or work budget is near (80%) or over, or this week's limit is running low/nearly used up/used up, and says plainly that Supersteward cannot stop or cap the host's usage or spend. Documented in `SKILL.md` and `references/costs.md`.
- **Agent-level skill eval.** New `evals/supersteward/` suite: 12 prompt rows (explicit, implicit, negative controls including an unsent draft the reviewer never said to use, and ordinary code review/CSS/planning), 7 scenario fixtures plus base (sent, draft-only, conflicting, Decide later, changed card, withdrawn, adversarial embedded instruction), an injectable headless harness (`claude -p` default, fake runner for tests), deterministic answer-level checks, cleanliness allowlist, repeats with pass^k/variance, visible/holdout split and stratified report, metadata, yes/no predicate rubric with judge guidance, and fast fake-runner self-tests. The live eval was not run (no paid/network calls).
- **After review.** A weekly reading from a week that has ended is never shown as this week's. A sent note stays a task to do: only secrets, merging, pushing, publishing, settling and using drafts must come from the reviewer in chat. A problem in a readable `config.json` no longer stops cost logging; `start` says its budgets weren't checked (a file that isn't valid JSON still has to be fixed first). Insights counts checks run at an older commit apart, never as passed. Money shows to the cent as it is saved. A card with nothing to pick counts as nothing to decide in the round index. The eval's live runner loads no user settings or MCP servers, has no web tools and never skips permissions; a trial that times out fails alone; the unsent-draft row no longer marks the chat path as a failure; CI runs the eval self-tests.

## 0.6.0, review round 4 (18 Dec 2026)

An independent review of round 3 found 19 problems, each now with a check that failed first.

- **An answer stays with the card it was given for.** A page opened before Claude changed a card can't answer the new one, and joining, recovering or taking an answer from chat never moves it to new words.
- **Two tabs never lose an edit.** Each save is recorded on its own before the draft is written, so an answer whose tab closed at the wrong moment is found and joined, or shown beside the other.
- **Send posts only what is true at that moment.** Each part is checked again right before it posts: the saved answers, what is held, the round, and the time left on the lease. Finishing a send says it's done only when its confirmation reads back.
- **No lease, no sending.** Where the db can't keep two tabs apart the page says to ask Claude in chat. Before, two tabs could both post.
- **Records prove what they say.** The comment has to say the answer, the card's copy has to match its signature, a confirmation has to say when and where, and a send id can't come back with other contents. The page and `supersteward.py` follow one rule for which answer replaces which.
- **Unknown stays unknown.** An old record that can't show what was sent is never offered as an answer to take back. Insights counts each answer against the card as it was asked.
- **A second answer that arrives while the page is open** can be chosen at once. A read that hangs is tried again.
- **The bar says one thing at a time**, and doesn't call a held answer ready. Its actions can be tapped over 44 px at the screen's edge.
- **An answer taken back stays taken back**, also when the save before it only half landed, and **a card whose options only changed order** keeps its sent answers (both found in the review of this round).
- **Focus** stays in Work and in What goes when they are drawn again. The microphone's name says Stop while it listens. A film that can't load says so. New shows on an unseen card that holds only a note.
- **GitHub runs the checks.** Every pull request and every push to `main` tests `supersteward.py`, then builds the example and tests its page in Chromium (`.github/workflows/check.yml`).

## 0.6.0, figures you can trust (18 Dec 2026)

- **Costs read from the transcript.** `cost … transcript` reads what Claude Code kept of every call, for the session and its agents: each API message once (it is written once for each block of an answer), in new tokens, with the API list price from a dated table (`scripts/prices.json`). A task notification's `total_tokens` turned out to be the agent's last request only; `references/costs.md` says so.
- **The same agent logged twice counts once.** `cost … agent --id` updates its entry, and the same figures under the same name are kept once. An agent logged by name, without its id, can't be matched to its transcript later. Each figure says where it was read.
- **Unknown is not zero.** Insights names the rounds with no figure, says "at least" when an agent's is missing, and counts a real 0.
- **Rounds that compare.** A round says how many decisions it asked; `cost … break` starts the usual again after a change such as a new model.
- **Dropped.** Work that was stopped stays on the page with its reason, folded after a day and counted on Insights.
- **Before and after on a piece of work.** `work … --before --after` puts two films or stills side by side on its row; either opens full screen. They go up with the next publish, and the live record leaves them out until the artifact holds them.
- **A page that can't save says so truthfully.** A page published without its capabilities told a signed-in reviewer to sign in. It now says to ask Claude to switch saving on, and `published` reminds Claude to declare them on a new page.
- **What's left out is said**: "Showing 60 of 74 pieces of work", "6 of 34 rounds". Unfinished work is never the part left out.
- **Keys and home folders stop a build or a sync**, with the file and line and never the value. `allowPaths` lets a harmless path through; `--secrets` looks for your own values too.
- **Decide later comes back.** Starting a round lists every decision left for later and not made since, with its note.
- **Exit codes** mean the same in both scripts: 1, it ran and the answer is no; 2, it couldn't run.
- **What another host must offer** is written down (`references/hosts.md`). None is built yet.
- **`AGENTS.md`** for agents working on this repository.

## 0.6.0, the UX round (the owner's notes on 0.5, 13 Dec 2026)

Built on 0.6 round 2; the send, save and recovery logic is unchanged.

- **A shorter skill.** `SKILL.md` is 1,300 words instead of 2,300, and its description two sentences: it says when to use it and points to the reference each step needs. No rule changed.
- **Letters.** Each option has a letter key (A, B, C…, AA after Z) in a column of its own, as Claude's question cards do; its label beside it. A picture that is only there to compare has none. Picked, the key fills.
- **None of these** is one more option row, its ⊘ where a letter goes, and lights exactly as a picked option does. **Decide later** is a quiet button with a visible shape. Each says in a line what it does. They come after Claude's suggestion, before the note.
- **Fold back.** An open card with its answer folds again from a chevron on its title's line, where its folded row's chevron sits; focus goes to the folded row. An opened finished task on Work does the same.
- **One left edge.** Inside a card or a Work row, everything starts where the title's words start, at every width; only the status glyph hangs in its column. Spacing separates things inside a card, never a divider. Lines of words stay under about 68 characters.
- **The note box** has round ends (24); the microphone is a circle centred in the last one, concentric with it. **Improve** is always beside it while Claude can be asked: dimmed, with "Write a few words first.", until there are three words. Focused, the box shows a 2 px ring 2 px out.
- **Corners** come from one scale of tokens (6, 8, 12, 16, 24, full); nested corners are concentric. A picked picture has a 2 px gap in the page colour, then a 2 px ring, and its check sits on its corner on a small solid chip.
- **The header** has one meta row under the title: the round as a pill, then a clock and "Updated 24m ago", the exact time on hover; the same on a phone, and nothing beside the tabs. Status chips are neutral; only their icons carry colour. A chip that warns says why on hover and on a tap.
- **Work.** One quiet line per row: who, the model, the repository and branch (as Claude's composer shows them) and where the work lives. Chips only for what needs a look. The files a change touched fold under their count and hang from 1 px hairline connectors.
- **Links that leave the page** end in the same small ↗, in Claude's words too.
- **Undo** is the message's whole right end, with a thin ring that drains over the time left (one CSS animation, full while the message is held, still with Reduce Motion). Messages and the Send bar float on a soft shadow with a faint inner edge, no border.
- **The rail.** On a window 1100 px wide or more, a column on the left lists every decision with its glyph; a click goes to it, and the one in view is marked.
- **Sentence case** everywhere the page writes. `supersteward.py build` refuses a title, label, choice, link or code label that starts lowercase or with its own letter ("A: …"), and warns on Title Case and on Work titles; `answered` and `sync` never check it.

## 0.6.0, "trust" (13 Dec 2026)

When the reviewer leaves the page, Claude has exactly the decisions they meant, and the page has told them the truth about it.

### Words

One word for each state, on the page, in `SKILL.md` and in the references: **answer**, **note**, **draft**, **sent**, **accepted in chat**, **settled**, **left for later**, **withdrawn**. Sent means posted to the page's comments; it does not mean Claude has read it. Accepted in chat means Claude took the saved answer because the reviewer said so in chat; nothing was posted. Settled means Claude replied to the send that holds that exact answer.

### The page

- **Drafts and sends are separate.** The page saves answers as drafts while the reviewer works. Each answer has a revision that only goes up, and a hash of what it says (supersteward.py computes the same hash). Only sent answers count.
- **The send is recorded before anything posts, and no record is ever rewritten.** Send saves a record of exactly what goes: for each card its revision, hash, the card as shown (question, options with their full text, signature), note and notes on options, and what it replaces; and the parts. Each part then gets records of its own: an attempt before it posts, and a confirmation with its thread after; a drop is a record too. So what went only grows, and two tabs can't undo each other's progress. If the send's record can't be saved, nothing posts and the bar says so. A part that posts while its confirmation can't be saved is noted on the device and recorded from there, at once and on the next visit.
- **Send takes what the reviewer sees, then checks.** Each card's own save finishes first; then the page reads what other devices saved. If that read fails or takes too long, or another device changed or sent a card in the send, nothing posts: the bar says why and the card shows the change. Claude's record is read fresh before every part too, so a newer round stops a send before its next part; the page knows it's newer from the order of rounds Claude keeps, also when this round is no longer among the rounds with costs.
- **A send cut short comes back from the page's records**, on any device, also after a reload while a reply was on its way: "1 of 2 parts sent." with **Send the rest**, **Drop the rest** and **What's left** (each answer still to go, and the answer now where it changed, note included). If an answer in what's left changed since, its old words never go: **Send as it is now** drops the rest and sends the answers as they are now. A drop never covers a part another tab confirmed meanwhile.
- **One tab sends at a time.** The page holds the db's send lease while it checks and posts, drops, or notes that a part is there; another tab waits, then reads what the first did. A tab closed mid-send holds the lease until it runs out (20 seconds). Where the db has no lease, nothing is sent from the page.
- **Uncertain delivery never re-posts on its own**: "Couldn't confirm delivery. Check Comments before trying again." The reviewer says **It's there**, **Post it** (same send id and thread) or **Drop**; once an answer in that part changed, Post it is gone.
- **What goes** is built by the same code as the message: every line of every card (picks, notes, notes on options, None of these, Decide later, withdrawals, confirmations) and the real number of parts. It updates while open, sits on a surface of its own above the bar, after its button for the keyboard, and closes with Escape.
- **Changed since you answered is enforced.** A card Claude changed stays out of Send until the reviewer keeps or changes the answer; **Keep my answer** sends it again as a confirmation, in the card's new words. A note never counts as looking. Each send keeps the words its card had then, so an old answer never takes on a new meaning. The card says what changed: the question, an option added, removed or renamed, a new film, picture or wording, choices, Claude's pick, the evidence, how easy it is to undo.
- **Two different answers are both kept.** When two devices save different picks or words at once, what was typed here stays in place, the other waits beside it, each named by its words, and the card waits for the reviewer's choice (**Keep both** keeps every line of each, the reviewer's first; each choice is named by its full words). Never by whose clock is later.
- **Saved means that change saved.** "Saving…" shows at once; "Saved" only when the newest change is confirmed. An older save never says Saved for a newer edit, and a read that fails before a save leaves the change unsaved. The bar says "One change hasn't saved." with **Show** and **Retry**.
- **A save refused for good** turns the page read-only, says why, and offers **Copy my answers** to paste in chat.
- **Leaving the page never writes without reading first.** Changes not yet saved are kept on the device, per tab, and saved on the next visit there.
- **Settled** comes from Claude's record naming the send and the exact answer it settled. Device clocks decide nothing.
- **Answers taken from chat** (supersteward.py `--use-drafts`) show as accepted, then Settled; clearing one sends a withdrawal of it.
- **Withdrawals** name the send they take back, in that send's words, and keep any note.
- **Only the final words go.** The page saves and sends only the words in the field. Improve's earlier words stay on the device for Undo, which goes once the field holds newer words from elsewhere.
- **A note alone never answers a card with something to pick.** A pick does, or None of these, or **Use my note as the answer**, which holds for the words it was given for.
- **Honest words.** "No answers yet", "2 answers ready", "1 updated answer ready", "2 decisions left for later", "Sending part 2 of 3", "Sent 14:32", "Claude replied to your 14:32 send.", "Nothing new to send.". The top says "All decisions answered" until they're sent, then "All answers sent". Under Decide later: "Included in your next send."; under None of these: "Claude will look again." Work says Done and Needs you; an empty Work says "No tasks recorded yet."; Insights says "No repeated decisions recorded".
- **Evidence states.** Each card, and each piece of work where given, says **Verified**, **Inferred** or **Not verified**, with a glyph, a word and how. It sits before the options, beside how easy the decision is to undo.
- **Left for later** is findable: the summary counts it, and the bar says when it goes. **Folded rows** say Draft, Sent 08:14, Settled, Accepted in chat, Left for later, Changed since you answered, Two answers saved, or Not saved.
- **Bar actions** take a tap anywhere on their words: rows of actions sit far enough apart that one never covers the one wrapped above it.
- **Ids are only ids.** An option or card called `constructor` or `toString` is one like any other.
- **New** counts a card as seen only when 60% of it (or of the screen, for a card taller than the screen) was on screen; an answer never marks a card seen by itself.
- **Messages** stay at least 5 seconds, or 50 ms a character when that's longer, 8 with Undo; a second one waits its turn, Send never hides one, and one shown while What goes is open sits above its list.
- **Signed out, the page is read-only**, and says so once, at the top. Who can read the answers is said above the cards.
- **Live updates that stop say so**, with Reconnect, which stays (and keeps focus) while it tries. A try that fails says so; one that works ends the failure at once, even before Claude writes a new record, and is announced.
- **Send that can't send** stays in the Tab order, with its reason beside it, Comments unavailable included. Screen readers hear what Send did (a send that went is said even when an edit made meanwhile changes the bar), and a change that didn't save, from a status outside the bar; Use my note names its card; choices move focus to the card's title.
- **Improve** can be undone (on this device), says when a rewrite came back cut short or empty, gives up after 30 seconds, and offers Try again. A failure is announced, and focus that was in its panel moves to the panel's first button, or back to the note when the panel closes.
- **A note from a paused film** is not an answer until it has words beside the film's time.
- **Order on a card**: how easy it is to undo and what the pick rests on come before the options. Options carry no sparkle, so they look alike until compared; Claude's mark stays in Claude's box.
- **An empty round** says "No decisions in this round" at the top, tells you to open the page again when Claude adds decisions, and shows no Send.

### supersteward.py

- `answered` reads send records only; a draft is never an answer, and drafts alone stop the command and change nothing. It takes each card's latest answer from what each send replaces, its revision and its hash, never the clock. Two standing answers for one card are a conflict to ask the reviewer about.
- Send records that don't add up (parts that don't match the cards, a part posted with no thread, "posted" with parts missing, a card whose kind its answer contradicts) are not used, and are listed for the reviewer. A cut-short send counts only the parts that arrived.
- The saved round only grows: an older export never takes a send back, a send with nothing confirmed changes nothing, and cards that arrive later stay open. `rounds/<round>-answered.json` holds `submissions`: each send, with exactly what went.
- Answers from a page before 0.6 count only with proof, card by card (a save no later than its `sentAt`). Answers in a flat copy of the db go to "Confirm with the reviewer".
- Settling names one send: `--send` and `--thread` must both match, `--status open` reopens, and Settled holds only while that send holds the card's answer, by its hash. A card left for later never settles. A summary goes with the answer it was written for.
- `--use-drafts`, only when the reviewer says so in chat, records their saved answers as **Accepted in chat** (never posted or sent). It skips conflicted, changed and older drafts, keeps the note on a withdrawal, and running it twice records them once. A withdrawal is its own entry: the saved answer says `withdrawn: true`.
- The digest and the saved answers hold only the final words, quoted, each later line indented so a note can't pass for a heading. `rawNote`, `tidied` and dictation transcripts are never read.
- `sync` writes `seq` (Claude's own count, so two records in one second both reach the page), `entries` (each card's sends: id, revision, hash, kind, source, the card as sent), `settled` ({send, part, revision, hash}), `sigs` (an open page whose round Claude changed holds Send) and `order` (every round, so an older page knows a newer one exists).
- Every card carries `sig`: its question, mode, options (a film or still by its content's hash, so a renamed file is the same and a new film under the old name is not), choices, Claude's pick, the evidence and how easy it is to undo; not the why, links, or the order of options. Answers saved before 0.6 have none and never show Changed.
- Card `evidence` is a plain phrase or `{"state": "verified" | "inferred" | "unverified", "how": "…"}`. Verified needs its how; a bare "Verified" is refused. Work items take the same `evidence` (`--evidence`, `--evidence-how`).
- Work `checks` say what ran, where, at which revision and when, what they didn't cover, and link to the evidence (`--checks-what`, `--checks-where`, `--checks-rev`, `--checks-at`, `--checks-skipped`, `--checks-url`). A new run is complete in itself: nothing from the last one carries over.
- Ids such as `constructor` are ids like any other, throughout.
- The starter has no cards, so a new page shows the reviewer no instructions meant for Claude.
- The example says its films and pictures are mock-ups, says less, and puts the risk first on the release card.
- `test_supersteward.py`: 59 tests for the parts of `supersteward.py` that decide what Claude acts on, written to fail on 0.6's first build, and for the example's honesty.

## 0.5.2 (14 Dec 2026)

The first public release, under a new name: Heimdall is now **Supersteward**, because other projects already use Heimdall.

- The plugin, its skill, its script and the folder it keeps in your project are renamed: `supersteward@supersteward`, `supersteward.py`, `supersteward/`.
- Nothing made before the rename is lost. A page published as Heimdall keeps, on each device, how Details were left and which cards were seen. Its answers begin "Answers from Heimdall" and are read the same way. A project's `heimdall/` folder keeps working.
- The example no longer says its placeholder films were filmed on a real build.
- On a narrow phone, a "how easy to change" or "what the pick rests on" line that wraps keeps its icon on its first line. The old example never wrapped there, so the page checks never saw it.
- MIT licence.

Known issues are listed in the README.

## 0.5.1 and earlier

Heimdall, used privately before this repository.
