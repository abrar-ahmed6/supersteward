---
name: supersteward
description: Supersteward keeps a person in the loop with their agents on one claude.ai page, in Claude's own look. Review holds the decisions as cards with films, pictures or wordings, Claude's pick and links to the code; they pick (never pre-picked for them), say None of these or Decide later, type or speak notes that Claude can improve, and send every answer back in one comment; each answer then reads Answered, Sent or Settled. Work shows each piece of work, who is on it, where it stands in git, its changed files, checks and review findings. Insights leads with what moved in the newest round against the usual, then what each round took (time, tokens, the weekly limit), quality and their decisions. Use when you need someone's decisions or feedback on your work, when answers arrive from a Supersteward page, when they ask what's happening or pending, or what the work is costing.
---

# Supersteward

Supersteward is one page where a person, the **reviewer**, keeps track of the work you and other agents do for them. Many reviewers aren't technical: product people, founders, people building their first app. They never run a command. You run everything below, explain it in plain words, and show rather than tell.

The page has three tabs:

- **Review**: this **round**'s decisions, one per card: films for motion, stills for looks, wordings for words, Claude's pick as a quiet "Claude suggests" chip with its why (and how easy it is to change later and what the pick rests on, when you give them), and, behind **Details**, links to where it lives in the code. They pick, or answer **None of these** or **Decide later**, leave typed or spoken notes (**Improve** rewrites a rough note into a clear one; their own words are kept beside it), and **Send to Claude** brings every answer to you as one comment. None of these and Decide later sit under your pick, beside the note; your pick is never chosen for them. An answered card folds to one line once they move on, saying where it stands: **Answered**, **Sent 08:14**, then **Settled** once you've replied (only from the record you write; a card left for later stays Sent). Answers given in two tabs or on two devices are joined; a save replaced by one made at the same moment is joined again by its tab a moment later. A card their device hasn't shown before says **New**.
- **Work**: each piece of work, grouped by what it needs (Needs you, Stuck, In progress, Being checked, Done), as a row: its title and when it was updated; who's on it and the model; chips for where it lives in git (its pull request a link), its checks and review findings, **Not checked** when it's being checked or done with none recorded, and one alarm when its time or tokens run above usual or its memory is 90% full; what it delivered, where it stands and what's next; and how long it has worked, which opens **Details**: agent, model and effort, branch and every git fact, changed files as links, checks, findings, tokens and memory. Work finished more than a day ago folds to one line. A piece their device hasn't shown says **New**, and one whose state or note changed since they last saw it says **Updated**.
- **Insights**: **What moved** first: one plain sentence and at most three measures of the newest round that moved most against the usual, with real numbers, red when it cost more and green when less, never the time it waited on them (fewer than three rounds: it says it's too early). Behind its Details, each round measure by measure (time to prepare, time waiting on the reviewer, agent tokens, the weekly limit, money when logged). Then this week's limit with its pace, quality (checks, review findings, work reopened, decisions asked again) and their decisions (answered, how often they went with Claude's pick, as a count).

It's a claude.ai artifact using four runtime capabilities: `db` (answers, live progress), `comments` (Send to Claude), `dictation` (voice notes) and `sample` (Improve). What the real runtime does, consent prompts and public pages included, is in `references/runtime.md`.

Everything lives in one **Supersteward folder** in the project, `supersteward/` unless the project has one (a `heimdall/` folder from before the plugin was renamed counts: keep using it):

```
supersteward/
  config.json      title, subtitle, where code links open (repo), budgets, header links
  round.json       this round's cards                                  (references/cards.md)
  work.json        who is working on what, where, and how it's going   (references/progress.md)
  costs.json       each round's time and cost, this week's limit       (references/costs.md)
  media/           films and stills, page-ready                        (references/media.md)
  rounds/          each answered round                                 (references/answers.md)
  published.json   what the artifact holds now                         (supersteward.py published)
  out/             the built page, its publish plan, the live progress record (rebuilt each time)
```

The scripts sit next to this file. Below, `supersteward.py` means `python3 <this skill's folder>/scripts/supersteward.py` and `check_page.mjs` means `node <this skill's folder>/scripts/check_page.mjs`.

## First time in a project

1. `supersteward.py doctor` says what's installed. If something required is missing (Python 3.9+, ffmpeg, git), tell the reviewer in one plain sentence what it's for and offer to install it with the command doctor prints; install only on their yes. The GitHub CLI, Node and Playwright are optional: without them the page loses pull-request states and the automatic check, nothing else.
2. `supersteward.py init supersteward`. In `config.json` set the `title`: the product's name reads best ("Acme Notes"). Code links open on the repository's host (GitHub, GitLab or Bitbucket), read from git's `origin`; give `"repo": {"url": "https://github.com/you/app", "branch": "main"}` only when the Supersteward folder sits outside the repository.
3. To show the reviewer what it will look like: `supersteward.py example <scratch folder>`, build it, and open it with `check_page.mjs <folder> --serve`.

## The loop

**1. Start the round.** `supersteward.py cost supersteward start --round r2 --title "Round 2" --usage <weekly %>` (the weekly limit's percent: `get_usage` in the Claude desktop app, or `/usage` in a terminal; leave `--usage` out when you can't read it). Read the last answers. Decide what truly needs the reviewer: taste, direction, trade-offs only they can weigh. Routine engineering you decide yourself.

**2. Draft the cards** in `round.json` (`references/cards.md`):
- one decision per card, titled with the decision;
- films for anything that moves, stills for how it looks, `kind: "text"` with the wordings themselves for a choice of words (A/B wording, before and after copy); the build refuses a mismatch;
- the real thing, options at the same size and crop, before | after where it helps;
- your pick and one plain sentence of why on every card that has one; add `reversible` (`easy` or `hard`) and `evidence` (what the pick rests on, in a few plain words, never a score) when they help the reviewer weigh it;
- `code`: where it lives (`"src/list/CardList.tsx:84-112"`), and `work`: the piece of work it belongs to, so the links open at that branch;
- plain words: what changed, why it matters, what to look at; no jargon, no filler cards. Your words are set like a Claude message: **bold** for the one thing that matters, a list where there are real steps, `code` for names in the code (`references/cards.md`, Formatting your words). The reviewer's notes are never formatted.

**3. Keep Work true while you work** (`references/progress.md`). Log each piece of work when it starts: `supersteward.py work supersteward add --id <id> --title "<plain words>" --kind subagent|session|main --name <name> --model <model> --effort <effort> --worktree <folder> --branch <branch>`. Update it as it moves: `--status working|waiting|review|stuck|done`, `--note` (where it stands), `--summary` (what it delivered), `--tokens`, `--minutes`, `--context`, and from real runs only `--checks-run N --checks-passed M` and `--found N --fixed M` (review findings). `supersteward.py work supersteward refresh` reads each branch's git state and changed files. Log each finished agent's cost: `supersteward.py cost supersteward agent --name "<what it did>" --tokens <total_tokens> --minutes <duration> --model <model> --effort <effort>`.

**4. Make media page-ready, build, check** (`references/media.md`): `supersteward.py media <recordings and screenshots> --out supersteward/media`, then `supersteward.py build supersteward`, then `check_page.mjs supersteward` where Playwright is available. Look at the screenshots in `out/check/`, phone Light and Dark at least, before publishing.

**5. Publish** with `publish_files`, call by call from `out/publish.json`; on a new artifact declare the capabilities next; then `supersteward.py published supersteward --slug <slug> --url <url>` (`references/publish.md`). Tell the reviewer in one line what's waiting and give the link.

**6. Keep the page live between publishes.** After any change to work or costs: `supersteward.py sync supersteward`, then write `out/progress.json` to the db as `progress/now` (`references/progress.md`). Work and Insights show it at once, without a republish.

**7. Read the answers, reply, act, save** (`references/answers.md`). When the comment arrives, or the reviewer says they've answered: first log the weekly limit (`supersteward.py cost supersteward answered --usage <weekly %>`), then read the whole thread and the `answers` records in the db, save them with `supersteward.py answered`, reply in the thread, then run `answered` again with the same file and `--status replied` and sync, so those answers say Settled on the page. Do the work and update Work. Leave the thread open until the reviewer has seen your reply: claude.ai hides resolved threads. Resolve it once they have (`--status resolved`, and sync). *None of these* means no option fits: ask what would, from their note. *Decide later* means don't act on it and don't wait on it; bring it back in a later round if it still matters.

## At every message from the reviewer

Before anything else, read the page's comment threads (`read_comments`) and this round's `answers` in the db (`db_query`), and act on anything new: the notification that wakes you for a comment can drop; the db never does.

## How to talk about it

- Plain words: "your page", "the decisions waiting for you", "on GitHub", "only on this computer", "merged". Say what a cost means ("about a fifth of this week's limit"), not only how many tokens.
- When you show the page, say what's new and what needs them first.
- If a figure is marked high, say why in the work's note or the round's note.

## Never

- Never claim a check, a film or a behaviour you didn't see; say what was tested and what wasn't. Checks and review findings come from real runs; leave them out rather than guess.
- Never show a mock-up as the real thing, or a film of something other than the build you describe.
- Never invent time, tokens, usage or git states; leave a figure out and say so.
- Never write answers or picks on the reviewer's behalf, or seed the db with examples.
- Never pre-select your pick or offer a one-tap "accept all" in any form: picks made for someone get approved unread (approval fatigue), and the round then tells you nothing (`references/cards.md`).
- Never mark a send settled before you've replied to it, or from a db file newer than the one you read for that thread.
- Never put secrets, keys, absolute paths or other people's personal data on the page: whoever it's shared with can read it, db included.
- Never present the page as made by Anthropic: it uses Claude's look, not its name, logo or fonts. Clay stays on Send and Claude's mark; colour always comes with words or a glyph's shape.
