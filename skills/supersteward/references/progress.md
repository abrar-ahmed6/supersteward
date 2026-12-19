# Work: who is working on what, where, and how it's going

The Work tab answers the questions a reviewer asks most: what's happening, what's waiting for me, what's stuck, what got done, where is it, is it saved anywhere, did it pass its checks, and what is it costing. Insights adds the totals. Both are drawn from `work.json` and `costs.json`: built into the page at each build, and live from the db once you sync.

## A piece of work

One entry per thing being done: a feature, a fix, a set of films. Its fields:

| Field | What it is | Where you get it |
| --- | --- | --- |
| `id`, `title` | A short id; what it is, in the reviewer's words | You |
| `status` | `working` (the page says In progress), `waiting` (Needs you: it waits on the reviewer), `review` (Being checked), `stuck` (Stuck), `done` (Done), `dropped` (Dropped: stopped for good, with a `reason`). One word for each, everywhere on the page | You, as it moves |
| `who` | `kind`: `main` (this session), `session` (a side session), `subagent` (a helper agent), `person`; its `name`; for a helper, the `agent` type | You |
| `model`, `effort` | e.g. `claude-opus-5-5` (shown as Opus 5.5) and `high` | A session's own: `get_session`. A helper's: what you started it with, or this session's |
| `context` | How full its context window is, in percent, at the last reading: shown in Details at any level ("Memory 38% full"; amber from 70%, red from 90%), and as a red chip on the row from 90% | `get_usage` with that session's id: its `percentUsed`. It is already measured against the window the session compacts in (400K when compaction is automatic, the whole 1M when it's set to that), so use it as it is and never work a share out from 1M yourself |
| `tokens`, `minutes` | What it has used so far; `minutes` shows on the row as "Worked 41m" or "Worked 2h 15m" (which opens Details), tokens in Details ("182k") | The agent's task notification (`total_tokens`, `duration_ms`); it is the size of its last request (`references/costs.md`, Which tokens a figure counts) |
| `git` | Branch, folder (worktree), repository, the branch's head commit (`head`, stored by refresh) and when it was made (`lastCommit`), the state below, and `changes`: the files the branch changes against its base, with lines added and removed, how each changed (`status`: `added`, `modified`, `deleted` or `renamed`, a renamed file with the path it came `from`) and how many of each over every file (`statuses`) | `supersteward.py work … refresh` reads it from git (and GitHub, where the `gh` CLI is signed in) |
| `reason` | Why dropped work was dropped, in a few words. Markdown. Goes when the work is taken up again | You (`--status dropped --reason "Too slow on older phones"`) |
| `show` | What changed, to look at: `{"before": "media/old.mp4", "after": "media/new.mp4"}`, both films or both stills, or `after` alone for something new | You (`--before`, `--after`; `--after ""` takes both off) |
| `summary` | What it delivered, in the reviewer's words: the compilation of the work. Markdown, as on cards (`references/cards.md`, Formatting your words) | You |
| `note` | One line on where it stands now, especially when it's stuck or marked high; the row's live line. Markdown; a short numbered list for steps the reviewer must take | You |
| `next` | Its next step, in one line. Markdown | You |
| `checks` | `{run, passed}` from a real run, and in plain words beside the count: `what` ran ("Unit tests for the merge"), `where` ("iPhone 17 Simulator", "Chromium at phone width"), `rev` (the revision it covered), `at` (when it ran, ISO), `skipped` (what it didn't cover: "a real phone", "Dark mode") and `url` (an https link to the evidence). A count alone doesn't say what passed; give `what` and `where` at least. `--checks-rev HEAD` records the commit checked out in the work's folder (`--worktree`, `.` for the main checkout), read in the same command; it is refused, and nothing is changed, when the work has no branch with a commit, no folder recorded or the folder is gone, the folder is at another commit than the branch's latest, or the folder has uncommitted changes (the run covered more than the commit). Uncommitted changes, here and on the page, leave out the Supersteward folder (its records change with every work command) and other worktrees nested in the checkout; a Supersteward folder that is the checkout itself still counts. When `rev` looks like a commit (7 to 40 hex characters) and differs from the branch's stored `git.head`, built/live work data marks `checksStale: true`; when it is that commit, `checksAt: "head"` (Details says "At the latest commit 4c1e9b2"); free text, a missing `rev` or a missing `head` is unknown, never stale; it never hard-blocks a build or sync | The run's own summary. A new run is one whole set, in one command: `--checks-run`, `--checks-passed`, `--checks-what` and `--checks-where`, with `--checks-rev`, `--checks-at` (default now), `--checks-skipped` and `--checks-url` when you have them. Nothing carries over from the last run. `--checks-what`, `--checks-where`, `--checks-rev`, `--checks-at`, `--checks-skipped` or `--checks-url` alone correct the run already recorded. Leave it out when nothing ran: the row says "Not checked" once the work is being checked or done |
| `evidence` | What the work rests on, as on cards: `{"state": "verified" \| "inferred" \| "unverified", "how": "…"}`. Verified needs its how, in the same command; a new state drops the old how | You (`--evidence verified --evidence-how "Filmed on the phone build"`) |
| `findings` | `{found, fixed}`: what a review found, and how much of it is fixed | The reviewer agent's report |
| `reopened` | Times it came back after the reviewer approved it | You, when it happens |
| `code` | Places in the code to look at, as on cards (`references/cards.md`), opening at the work's branch | You |

## How a row reads

A row reads the way Linear lists issues: what it is and where it stands at a glance, the numbers behind **Details**, closed until the reviewer opens it.

- **Its status glyph**, one per state and the same everywhere it shows (the group's header, the row, the top line): Needs you (an amber ring with a dot), Stuck (a red disc with !), In progress (a blue ring, half filled), Being checked (violet, three quarters), Done (a green disc with a check), Dropped (a grey ring with a bar), and Not checked (an amber dashed ring) for work being checked or done without checks.
- **Not checked and Not verified are different things.** *Not checked* is about the work's `checks`: no run of checks or tests is recorded for it. *Not verified* is about `evidence`, on a card or a piece of work: nobody ran, measured or filmed what it rests on. Work can be Verified (filmed on the phone build) and still Not checked (no test run recorded), or checked and Not verified.
- **The title**, and on the right how fresh it is (`updated`: "3m ago", "Dec 4"); a tap shows the exact date and time with its time zone (on a phone, on the line under the title), and a second tap goes back.
- **A quiet line** of who (`who.kind` in words: Main session, Side session, Helper agent) and the model, each with its icon.
- **A row of chips**, each an icon and a few words: where it lives (the git state below), coloured by state: amber only on this computer, blue on GitHub, green waiting to merge (with the pull request's number, a link), violet merged, red for a pull request closed without merging; `checks` ("✓ 64/64" green, "3 failed" red; when the branch has moved past the recorded run, a passing run shows amber "Checked at <rev>; branch has moved on" instead of a green ✓, while a failing run stays red); `findings` ("2 findings to fix" amber, "7 findings fixed" green); **Not checked** in amber for work being checked or done with no `checks` recorded, so it never looks done without proof; "Reopened 2 times" in amber; one alarm when its time or tokens run Above or Far above usual (or near or over budget), naming each ("▲ Time and tokens far above usual", red when either is far above or over budget, else amber); "Memory 93% full" in red from 90%.
- **The `summary`, `note` and `next`**, in Claude's message type: the note is where it stands now, ruled in its state's colour (red when stuck, amber when it needs the reviewer); next follows an arrow.
- **Before and after** (from `show`), side by side at one size: a film shows its poster and loads only when opened. Either opens full screen, where the arrows go between the two and a film can be scrubbed or stepped. There is nothing to pick or note there: a decision belongs on a card. The files are checked like a card's and go up with the next build and publish; a `sync` before that leaves them out and says so.
- **Worked 2h 15m** (from `minutes`): the disclosure for Details. Without anything behind it, it's a plain line. A screen reader hears whose it is ("Worked 2h 15m on <title>", "Details for <title>", and the files "3 files changed in <title>"), so no two disclosures on the page share a name; two rows of one title add their place, "(2 of 2)".
- **Behind Details**, as property rows, each with its own icon and no rules between them: agent (its name as `code`), model and effort, branch, its latest commit (`git.head`: the short id, seven characters, with **Copy**, which puts the whole id on the clipboard or, where the clipboard is refused, shows it selected and copies that selection where the page may, else leaves it to copy by hand (Copy keeps its size beside the whole id, down to 320 px); and "Committed 2h ago" from `git.lastCommit`; no row when no head is known), every git fact (uncommitted changes, commits only here, the pull request, how far behind), changes ("3 files +148 −22"), `checks` (with the stale line "Checked at <rev>; branch has moved on" when the branch moved past the run), `findings`, `tokens` (with its level when above usual), memory (`context`, at any level; amber from 70%, red from 90%), the work's `code` links and the changed files (folders cut first when a path is long; lines added and removed in two right-aligned columns). Each changed file starts with its letter in a column of its own, as code review tools show it: **A** added (green), **M** modified (grey), **D** deleted (red), **R** renamed (blue), its word heard and shown on hover ("Renamed from src/old/Row.tsx"); Changes counts them under its figures ("1 added, 2 modified, 1 deleted, 1 renamed"). Data read before statuses were kept has no letters and no counts, never guessed, except a file git called gone, which is D. A run's long commit id reads as its first seven characters on the chip and in Details.
- **Done work** (`status: done`) shows in full for a day after its `updated` time, then folds to one line ("Done Nov 28", with "Not checked" when nothing was) that opens on request. Keep `updated` true: it decides both "updated 12m ago" and when done work folds.
- **Dropped work** comes last, with its reason where the note goes, and folds after a day the same way. It is counted on Insights, as a count and never a score, and isn't under way, so no tab or total counts it as work to come. Drop a piece rather than `remove` it: removing is for an entry made by mistake, and what was tried and why it stopped is worth keeping.
- **New since you looked**: a piece of work the reviewer hasn't had on screen, on any device, says **New** after its title; one whose status, title, note, summary, next step, checks, findings or reopening changed since it was last on screen says **Updated**. One quiet word, no counts. A piece counts as seen once most of its word (60%) has been on screen, and the word stays until the page is opened again. What has been on screen is kept on the device and in the page's db (`seen`, document `marks`: card keys, and each piece of work's signature when seen), joined with what other devices kept, so the reviewer's phone and laptop agree; opening the page drops a mark another device has seen since. The first visit (nothing kept on the device or the page) takes what is there when it opens as seen; work that arrives or changes while it is open is marked. Where the page can't keep anything, on the device or in the db, nothing is ever marked. Everyone who can open the page shares these marks, as they share the answers. Changes to tokens, minutes or git alone don't count: they sit behind Details.

Opening or closing Details is remembered on the reviewer's device for each tab apart (Review, Work, Insights) where the page may keep anything, and becomes how that tab's Details start on their next visit; otherwise they start closed.

## Commands

```
supersteward.py work supersteward add --id list-films --title "Film the new list animation" --kind subagent --name list-films \
    --agent general-purpose --model claude-opus-5-5 --effort high --worktree .claude/worktrees/list-films --round r4
supersteward.py work supersteward update --id list-films --status review --tokens 182000 --minutes 41 --context 38 --note "Films are up" \
    --summary "Films of the three ways a new card can arrive" --checks-run 64 --checks-passed 64 \
    --checks-what "Snapshot tests of the list" --checks-where "iPhone 17 Simulator" --checks-skipped "a real phone" \
    --evidence verified --evidence-how "Filmed on the phone build" --found 2 --fixed 2 \
    --code src/list/motion.ts:12 --next "Your pick, then the same film in Dark"
supersteward.py work supersteward refresh              (every piece of work's git state; --id X for just X, --no-github to skip pull requests)
supersteward.py work supersteward show
supersteward.py work supersteward remove --id list-films
```

`add` and `update` read the git state right away when the work has a branch or a folder. `--worktree` takes a path relative to the repository or an absolute one, and stores it relative (a folder beside the repository reads `../its-name`). The page never shows an absolute path: a remote address loses any user name or token, and a remote on this computer (a folder or `file://` address) isn't shown at all.

## Git states, as the page words them

The row says where the work lives in one chip, the first of these that applies: *Merged into main #9* (violet), *Waiting to merge #12* (green), *Its folder is gone*, *Branch not found*, *Only on this computer* (amber: commits or changes no remote has), *On GitHub* (blue; *, with changes only on this computer* in amber when the folder also has uncommitted edits), *No changes yet*. Details lists every fact below.

| The page says | It means |
| --- | --- |
| *3 changes not committed yet* | The folder has edits not saved to git |
| *2 commits only on this computer* | Commits no remote has: not pushed |
| *On GitHub* | Pushed, nothing left to push |
| *Waiting to merge · PR #12* | An open pull request (a link to it) |
| *Merged into main* (· *PR #9*) | A merged pull request says so, or the branch had commits of its own (seen by an earlier refresh or in its reflog) and all of them are now in the base. Compared with the remote's base where there is one, so a merge made only on this computer isn't counted yet |
| *No changes yet* | The branch has nothing the base doesn't, and never had commits of its own |
| *Branch not found*, *Its folder is gone* | Deleted, or not made yet |

Pull requests need the GitHub CLI signed in (`gh auth login`); without it, pass `--pr 12` yourself, or leave it out.

## Changed files and code links

`refresh` (and `add`/`update` with a branch) lists the files the branch changes against its base, with lines added and removed (the first 40), and keeps the last list once the branch is merged. On the page, "6 files +412 −187" links to the whole comparison on GitHub, and each file in the list opens in a new tab at the commit the remote holds for the branch (the base, once merged), so the link stays good after the branch is deleted. A file links only if it's in that commit: one added in commits not pushed yet shows without a link, as do card and work code links to it (marked "only on this computer"). Renamed files keep their whole new path. The host is read from git's `origin`: GitHub, GitLab or Bitbucket.

## Keeping the page live

The page shows the progress built into it until a newer record arrives from its db. After you change work or costs:

1. `supersteward.py sync supersteward` writes `out/progress.json`.
2. `db_get` the document `progress/now` for its version (it won't exist the first time).
3. `db_write` one op: `{"op": "set", "path": "progress/now", "data": <the file's JSON>, "ifVersion": <that version>}`, leaving `ifVersion` out the first time.

Each record carries `seq`, a number that only goes up from one sync to the next, and the page swaps in a record only when its `seq` is greater than the one it shows (the header says "Live, updated just now"). When the newest record is over a day old, the header says so ("Not updated since Dec 4", the clock in amber), so old figures never pass for current ones; it doesn't mean anything failed, only that nothing newer has been synced.

Every time on the page is in the reviewer's own clock (12- or 24-hour, from their browser's language) and time zone. Those in the header, each piece of work, checks, rounds, this week's limit and a card's sent answer carry their exact date, time and zone on hover; one that stands alone shows it in place on a tap, only there (another time at the same moment stays as it was), says it to a screen reader, and keeps it and the keyboard's focus through the page's redraws. The send bar's line ("Sent to Claude 4:05 PM."), the choice between two sent answers and the weekly-limit chip's reason give the time alone. Relative times ("3m ago") are brought up to date each minute and as soon as the page is looked at again. sync prints how many cards' latest answer was sent and how many were accepted in chat, separately, and warns when the record comes near the db's 256 KiB limit for one document: then keep fewer rounds or pieces of work, or shorter notes. Sync at the moments that matter: a piece of work starts, changes status, gets stuck or finishes; an agent's cost comes in; a round is published or answered; you reply to a send. Not on every small step.

The record holds `work` (60 pieces at most: every unfinished one first, then those finished last), `rounds` (the last 30 rounds' time and cost), `totals` (how many of each there are in all; the page says "Showing 60 of 74 pieces of work"), `order` (every round id in order, uncapped, so the page can tell a round older than the one it shows), `weekly`, `budgets`, `decisions`, and for this round's cards `entries` (every answer Claude knows for each card, from the page, the chat or an older page, with what it replaced and the card as the reviewer saw it), `settled` (the answers whose send you replied to or resolved, by send, part, revision and fingerprint) and `sigs` (each card as last published): `references/answers.md`, Where each answer stands.

## Levels

Tokens and time on each piece of work are marked against the other work (one alarm chip on the row naming each that runs high, and the tokens' level again in Details); time, tokens, weekly limit and money on each round are bars on Insights. A figure is marked **Above usual** past 1.3 times the usual (the median of three or more) and **Far above usual** past twice it, in amber and red, always with an icon and the words. With a budget in `config.json` (`budgets`: `roundHours`, `roundTokens`, `roundPoints`, `roundUsd`, `workMinutes`, `workTokens`) it says **Near budget** from 80% and **Over budget** past it. Context shows in Details at any level, amber from 70% and red from 90% ("Memory 93% full", a chip on the row too); this week's limit is marked from 75% (*Running low*) and 90% (*Nearly used up*), and a reading from before the last reset is shown greyed as last week's ("Last recorded Dec 4, before the reset"). Time waiting on the reviewer is shown but never marked, and never in What moved: it's theirs to spend.

When something is marked, say why in its note.
