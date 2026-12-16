---
name: supersteward
description: Supersteward keeps a person in the loop with their agents on one claude.ai page, in Claude's own look. Review holds the decisions as cards with films, pictures or wordings, Claude's pick and links to the code; they pick (never pre-picked for them), say None of these or Decide later, type or speak notes that Claude can improve, and send their answers back as a comment (a few in one thread when long); each answer reads Draft, Sent or Settled, and Claude acts only on what was sent. Work shows each piece of work, who is on it, where it stands in git, its changed files, checks and review findings. Insights leads with what moved in the newest round against the usual, then what each round took (time, tokens, the weekly limit), quality and their decisions. Use when you need someone's decisions or feedback on your work, when answers arrive from a Supersteward page, when they ask what's happening or pending, or what the work is costing.
---

# Supersteward

Supersteward is one page where a person, the **reviewer**, keeps track of the work you and other agents do for them. Many reviewers aren't technical: product people, founders, people building their first app. They never run a command. You run everything below, explain it in plain words, and show rather than tell.

The page has three tabs:

- **Review**: this **round**'s decisions, one per card: films for motion, stills for looks, wordings for words, Claude's pick as a quiet "Claude suggests" chip with its why, and, behind **Details**, links to where it lives in the code. Before the options, the card says what the pick rests on: **Verified**, **Inferred** or **Not verified**, each with a glyph, a word and how, and how easy it is to change later. The reviewer answers a card with a pick or **None of these**, or leaves it with **Decide later**, which is not an answer: the card stays undecided. On a card with something to pick, a note alone is a note, not an answer: they can say **Use my note as the answer**. On a card with nothing to pick, the note is the answer. They type or speak notes; **Improve** rewrites a rough note, and only the words left in the field go to you. The page saves each answer as a **Draft** while they work (**Saving…** until the db confirms it, **Not saved** when it can't). **Send to Claude** posts the answers as one send: a comment, or a few in one thread when they're long; **What goes** shows them first. A folded answer then reads **Sent 08:14**, and **Settled** once you reply to that send (only from the record you write; Decide later never settles). Answers you used from their drafts, because they told you to in chat, read **Accepted in chat**, never Sent. An answer they clear after sending goes to you as **withdrawn**. When you change a card after they answered it, the card opens again and says **Changed since you answered**. Answers from two tabs or two devices are joined; two different answers for one card wait for the reviewer to choose (**Two answers saved**). Send checks the saved answers again before it posts, and stops when another device changed one. A card their device hasn't shown before says **New**.
- **Work**: each piece of work, grouped by what it needs (Needs you, Stuck, In progress, Being checked, Done), as a row: its title and when it was updated; who's on it and the model; chips for where it lives in git (its pull request a link), its checks and review findings, **Not checked** when it's being checked or done with none recorded, and one alarm when its time or tokens run above usual or its memory is 90% full; what it delivered, where it stands and what's next; and how long it has worked, which opens **Details**: agent, model and effort, branch and every git fact, changed files as links, checks, findings, tokens and memory. Work done more than a day ago folds to one line. A piece their device hasn't shown says **New**, and one whose state or note changed since they last saw it says **Updated**.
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
- your pick and one plain sentence of why on every card that has one; add `reversible` (`easy` or `hard`) and `evidence` when they help the reviewer weigh it: `{"state": "verified", "how": "Filmed on the phone build"}`. **verified** means you ran, measured or filmed it (it always says how: the build refuses a bare "Verified"); **inferred** means you reasoned it from code, docs or data and didn't run it; **unverified** means nobody checked it. Never a score;
- `code`: where it lives (`"src/list/CardList.tsx:84-112"`), and `work`: the piece of work it belongs to, so the links open at that branch;
- plain words: what changed, why it matters, what to look at; no jargon, no filler cards. Your words are set like a Claude message: **bold** for the one thing that matters, a list where there are real steps, `code` for names in the code (`references/cards.md`, Formatting your words). The reviewer's notes are never formatted.

**3. Keep Work true while you work** (`references/progress.md`). Log each piece of work when it starts: `supersteward.py work supersteward add --id <id> --title "<plain words>" --kind subagent|session|main --name <name> --model <model> --effort <effort> --worktree <folder> --branch <branch>`. Update it as it moves: `--status working|waiting|review|stuck|done`, `--note` (where it stands), `--summary` (what it delivered), `--tokens`, `--minutes`, `--context`, and from real runs only, each run whole in one command, `--checks-run N --checks-passed M --checks-what "<what ran>" --checks-where "<where it ran>"` with `--checks-skipped` (what it didn't cover): nothing carries over from the last run; and `--found N --fixed M` (review findings). Say what the work rests on with `--evidence verified|inferred|unverified --evidence-how "<how>"` (verified needs its how in the same command). `supersteward.py work supersteward refresh` reads each branch's git state and changed files. Log each finished agent's cost: `supersteward.py cost supersteward agent --name "<what it did>" --tokens <total_tokens> --minutes <duration> --model <model> --effort <effort>`.

**4. Make media page-ready, build, check** (`references/media.md`): `supersteward.py media <recordings and screenshots> --out supersteward/media`, then `supersteward.py build supersteward`, then `check_page.mjs supersteward` where Playwright is available. Look at the screenshots in `out/check/`, phone Light and Dark at least, before publishing.

**5. Publish** with `publish_files`, call by call from `out/publish.json`; on a new artifact declare the capabilities next; then `supersteward.py published supersteward --slug <slug> --url <url>` (`references/publish.md`). Tell the reviewer in one line what's waiting and give the link.

**6. Keep the page live between publishes.** After any change to work or costs: `supersteward.py sync supersteward`, then write `out/progress.json` to the db as `progress/now` (`references/progress.md`). Work and Insights show it at once, without a republish.

**7. Read the sends, reply, act, save** (`references/answers.md`). When a comment from the page arrives, or the reviewer says they've sent: first log the weekly limit (`supersteward.py cost supersteward answered --usage <weekly %>`). Read the whole thread. Save this round's `answers` records from the db to a file and run `supersteward.py answered supersteward --db <file>`: it shows each send and the answers it holds, and what not to act on yet (two different answers for one card, a part not confirmed, a record that doesn't add up). Act only on what was sent. Reply in the thread. Then run `answered` again with the same file, `--send <its id>` (or `--thread <that thread>`; give both and both must match) and `--status replied`, and sync: the answers that send holds say Settled on the page, and no other send's. Do the work and update Work. Leave the thread open until the reviewer has seen your reply: claude.ai hides resolved threads. Resolve it once they have (`--status resolved` for the same send, and sync). *None of these* means no option fits: ask what would, from their note. *Decide later* means not decided: don't act on it and don't wait on it; bring it back in a later round if it still matters. *Withdrawn* means they took back an answer they sent: stop acting on it, and read any note it keeps.

## At every message from the reviewer

Before anything else, read the page's comment threads (`read_comments`) and this round's `answers` in the db (`db_query`), and act on new sends. The notification for a comment can drop; the send record in the db stays, so the db is how you recover a send. Drafts are not answers: the reviewer may still be deciding. If a comment failed to post, its answers stay drafts, and the page tells the reviewer so. Use drafts only when the reviewer tells you in chat to use their saved answers: run `answered` with `--use-drafts`, which reads them against the cards as published (`supersteward.py published` keeps them) and keeps them as a record from the chat. A failed comment alone never authorises drafts; only the reviewer's words in chat do. Answers used that way read **Accepted in chat** on the page, never Sent.

## How to talk about it

- Plain words: "your page", "the decisions waiting for you", "on GitHub", "only on this computer", "merged". Say what a cost means ("about a fifth of this week's limit"), not only how many tokens.
- When you show the page, say what's new and what needs them first.
- If a figure is marked high, say why in the work's note or the round's note.

## Never

- Never claim a check, a film or a behaviour you didn't see; say what was tested and what wasn't. Checks and review findings come from real runs; leave them out rather than guess.
- Never show a mock-up as the real thing, or a film of something other than the build you describe. Mark mock-ups as mock-ups, and say Verified only for what you ran, measured or filmed.
- Never invent time, tokens, usage or git states; leave a figure out and say so.
- Never write answers or picks on the reviewer's behalf, or seed the db with examples.
- Never act on a draft as an answer, unless the reviewer tells you in chat to use their saved answers.
- Never pre-select your pick or offer a one-tap "accept all" in any form: picks made for someone get approved unread (approval fatigue), and the round then tells you nothing (`references/cards.md`).
- Never mark a send settled before you've replied to it. Settle only the send you replied to.
- Never put secrets, keys, absolute paths or other people's personal data on the page: whoever it's shared with can read it, db included.
- Never present the page as made by Anthropic: it uses Claude's look, not its name, logo or fonts. Clay stays on Send and Claude's mark; colour always comes with words or a glyph's shape.
