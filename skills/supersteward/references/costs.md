# Time and cost per round, and Insights

The reviewer sees, on the page's Insights tab, what moved in the newest round (each measure as a large figure, its change against the usual in words with ▲ or ▼, red when it cost more and green when less, and a small line of the recent rounds) and, behind Details, what each round took, measure by measure, as bars that turn amber and red when a figure runs high, each with the words and a plain sentence naming the round and why (`references/progress.md`, Levels). You log the figures as the round goes; the page shows `costs.json` as built, and the newer record once you sync.

## What is counted

| Figure | Where it comes from |
| --- | --- |
| Started | When you began the round's work, usually right after reading the last answers. |
| Published | When the page went up (`supersteward.py published` stamps it). |
| Answered | When the answers came in (`supersteward.py answered` stamps it). |
| Agents | Best: each agent's transcript (`cost … transcript`, below), which holds every call. Otherwise its `total_tokens` and duration from its task notification. **That figure is the agent's last request, not its whole run** (below). |
| Main session | Its own transcript, for the time between this round's start and the next one's. |
| List price | What the calls read from transcripts would cost on the API, from `scripts/prices.json`. Never money spent: on a plan, nobody paid it. |
| Weekly limit | The plan's weekly usage in percent at the start and when the answers arrive: `get_usage` in the Claude desktop app (the "Weekly · all models" window), or `/usage` in a terminal. `cost … usage` also records this week's percent and when it resets, for This week on Insights and the line at the top. |
| Money | Optional `--usd`, where you can read it (an API key's billing, say). Exact decimal arithmetic (no float drift), stored as a JSON number. |

Insights leads with **What moved**: one plain sentence about the newest round ("Round 4 used more agent tokens and was quicker to prepare than usual."), then at most the three measures that moved most against the usual (the median of three or more rounds), each a tile with its real figure (2h 15m, 182k), its recent rounds as a sparkline with the usual dashed across it, and one line under it: the change ("▲ 62%") and the usual ("usual 2h 55m"). More time to prepare, tokens, weekly limit or money is worse: red with an up mark, and less is green with a down mark; a screen reader hears the words ("62% more than usual", "3.2 times the usual"). Time waiting on the reviewer is never one of them, in the sentence or as a row: it's theirs to spend. Within 15% of usual hasn't moved. A figure still running (a round still being prepared) counts only once it's already above usual, since it can only grow. With fewer than three rounds logged, it says it's too early instead of guessing.

Behind its **Details**, closed, the last six rounds measure by measure: time to prepare (started → published), time waiting on the reviewer (published → answered; its bars are never marked or coloured), agent tokens, the weekly limit's change, and money when logged. Then this week: the share used, where today falls in the week, and the pace ("At this pace you'll use about 93% by the reset") while the reading is from this week.

**A figure nobody recorded is never 0.** A round with no token figure shows none, and the page names it ("Not recorded for Round 3."); a sum with an agent missing says "at least: 1 agent not recorded"; a real 0 shows as 0 and counts towards the usual. A sparkline breaks where a round has no figure: its line and dotted area stop and start again, a figure alone between gaps is a dot, the newest round is marked only when it has a figure, and a screen reader hears how many rounds have none ("The last 6 rounds, 2 without a figure"); nothing is drawn for the missing round, since a mark on the baseline would read as 0. **A figure that can't be true is none too, and says why**: a weekly reading that went down within a round means the limit reset during it, so what the round used is unknown ("Round 4 has no figure: the weekly limit reset during it."), and a round published before it started, or answered before it was published, has no time for that span. Not a number, infinity or a figure below 0 is refused where it is logged; one already in `costs.json` or `work.json` (edited by hand, or from an older version) is left out as not recorded, and `build` and `sync` warn naming it. NaN or infinity anywhere else in the page's data stops `build` and `sync`, naming the field, because the page couldn't read any of it. **A big round says so**: each round carries how many decisions it asked, and What moved adds "It asked 12 decisions; usual is 4." when that is half as much again as usual, or more. **A series break** (`cost … break`) starts the usual again at a round, because the rounds before it no longer compare: you changed the model most of the work runs on, or began reading tokens from transcripts after logging them from notifications. Older rounds still show, without marks.

Below them, from `work.json`: quality (checks passed of those run, pieces with no checks recorded, review findings found and fixed, work reopened after approval) and the work's counts. And from the answered rounds in `rounds/`: decisions answered, how often the reviewer went with Claude's pick (a count, never a score), answers that were a note instead of a pick, and decisions asked again in a later round (the same card id).

## Which tokens a figure counts

- **A task notification's `total_tokens`** is the size of the agent's final API request: roughly how full its memory was at the end. Compared with the transcripts of 531 agents on 18 Dec 2026, it was within 1% of one single request in 528 of them, while all requests added together came to 33 times as much for the middle one (each call reads the conversation again, mostly from the cache).
- **A transcript's figure** here is the new tokens: input, cache writes and output over every call, without what was read again from the cache. In those 531 agents it was 1.3 times the notification's figure for the middle one, and more than 2.6 times for one in ten (its memory was compacted, or its cache ran out). So read a round's agents the same way, and log a series break at the round where you change. The cache reads are kept beside it and are in the list price.
- Claude Code writes one API message to the transcript once for each block of its answer, with the same usage each time, so adding up lines counts it two or three times over. `transcript` counts each message id once, across all the files you give it.
- The main session is in no task notification. Log its transcript, or say that only the weekly limit's change covers it.

## Commands

```
supersteward.py cost supersteward start [--round r2] [--title "Round 2"] [--usage 39]
supersteward.py cost supersteward agent --name "film the list" --tokens 246000 --minutes 52 --model "Opus 5.5" --effort high
supersteward.py cost supersteward transcript --file <session>.jsonl --file <session>/subagents
supersteward.py cost supersteward answered --usage 45
supersteward.py cost supersteward usage --usage 45 --resets 2026-12-16T00:00Z
supersteward.py cost supersteward break --round r5 --text "Switched to Opus 5.5"
supersteward.py cost supersteward note --text "The reviewer asked for a second pass on the films."
supersteward.py cost supersteward show
```

- `start` takes the round id from `round.json` when `--round` is left out. `start`, `published` and `answered` keep the first time they recorded unless you give `--at`: the answer time is when the answers came, not when you finished acting on them.
- **`start` warns before a round** when the last recorded round is near (from 80%) or over a configured budget (`roundHours`, `roundTokens`, `roundPoints`, `roundUsd`), when a work item's `minutes` or `tokens` is near or over a work budget (`workMinutes`, `workTokens`), or when this week's limit is running low (75%), nearly used up (90%) or used up (100%) from `--usage` or the newest dated reading on record that was read this week (after the reset `--resets` gave, or in the last seven days when none is known); a reading from a week that has ended, or without a date, is not used. With no reset recorded, an older reading is worded as a past one ("was read at 100% on 2026-12-18 23:00 UTC; no reset time is recorded, so current usage is unknown"), never as the limit being used up; only `--usage` gives that. A warning is only an alert: Supersteward cannot reserve, stop or cap the host's usage or spend. `--usd` accepts a finite decimal of 0 or more, saved to the cent (half up) and compared, on the page and in these warnings, as that same saved amount; budgets require finite positive decimals, so negative, zero or non-finite budgets are refused.
- `agent` adds to the last round logged unless `--round` says otherwise. Use a name that says what the agent did. The same name with the same figures is logged once; with `--id` (the agent's own id) logging it again updates its entry. Leave `--tokens` out when you couldn't read them: the round then says a figure is missing.
- `transcript` reads Claude Code's own files: `~/.claude/projects/<project>/<session>.jsonl` for the session, and the folder `<session>/subagents` for its agents. Each agent is logged under its own id, the session as "Main session"; run it again at any time and the entries are brought up to date. Only calls in the round's own time count. A notification or hand figure never replaces one from a transcript. Nothing from the conversation, no path and no whole session id is kept.
- Each figure says where it was read: `--source` `notification` (the default), `hand` or `host` (another host reported it); `transcript` sets its own.
- `break` needs its reason in `--text`; an empty `--text` takes it back.
- `--at 2026-12-11T09:30Z` records a time other than now.

## Rules

- Never estimate a figure you can't read. Leave it out, and if the reviewer asks, say what's missing and why.
- Log each agent when its notification arrives, not from memory at the end.
- An agent sent back for a second pass is logged again, with a name that says so, unless you log transcripts: there its own entry grows.
- `scripts/prices.json` is copied from Anthropic's pricing page on the day in its `asOf`. When a price changes, close the old row with its last day in `to`, add the new one with the same day in `from`, and move `asOf`. A model with no row is left unpriced and said so; so is fast mode.
