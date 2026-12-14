# Time and cost per round, and Insights

The reviewer sees, on the page's Insights tab, what moved in the newest round (each measure as a large figure, its change against the usual in words with ▲ or ▼, red when it cost more and green when less, and a small line of the recent rounds) and, behind Details, what each round took, measure by measure, as bars that turn amber and red when a figure runs high, each with the words and a plain sentence naming the round and why (`references/progress.md`, Levels). You log the figures as the round goes; the page shows `costs.json` as built, and the newer record once you sync.

## What is counted

| Figure | Where it comes from |
| --- | --- |
| Started | When you began the round's work, usually right after reading the last answers. |
| Published | When the page went up (`supersteward.py published` stamps it). |
| Answered | When the answers came in (`supersteward.py answered` stamps it). |
| Agents | Each subagent's `total_tokens` and duration, from its task notification when it finishes. |
| Weekly limit | The plan's weekly usage in percent at the start and when the answers arrive: `get_usage` in the Claude desktop app (the "Weekly · all models" window), or `/usage` in a terminal. `cost … usage` also records this week's percent and when it resets, for This week on Insights and the line at the top. |
| Money | Optional `--usd`, where you can read it (an API key's billing, say). |

Insights leads with **What moved**: one plain sentence about the newest round ("Round 4 used more agent tokens and was quicker to prepare than usual."), then at most the three measures that moved most against the usual (the median of three or more rounds), each a tile with its real figure (2h 15m, 182k), its recent rounds as a sparkline with the usual dashed across it, and one line under it: the change ("▲ 62%") and the usual ("usual 2h 55m"). More time to prepare, tokens, weekly limit or money is worse: red with an up mark, and less is green with a down mark; a screen reader hears the words ("62% more than usual", "3.2 times the usual"). Time waiting on the reviewer is never one of them, in the sentence or as a row: it's theirs to spend. Within 15% of usual hasn't moved. A figure still running (a round still being prepared) counts only once it's already above usual, since it can only grow. With fewer than three rounds logged, it says it's too early instead of guessing.

Behind its **Details**, closed, the last six rounds measure by measure: time to prepare (started → published), time waiting on the reviewer (published → answered; its bars are never marked or coloured), agent tokens, the weekly limit's change, and money when logged. Then this week: the share used, where today falls in the week, and the pace ("At this pace you'll use about 93% by the reset") while the reading is from this week.

Below them, from `work.json`: quality (checks passed of those run, pieces with no checks recorded, review findings found and fixed, work reopened after approval) and the work's counts. And from the answered rounds in `rounds/`: decisions answered, how often the reviewer went with Claude's pick (a count, never a score), answers that were a note instead of a pick, and decisions asked again in a later round (the same card id).

Tokens spent by the main session itself are not in any task notification; the weekly limit's change covers them. Say so if someone asks for a full count.

## Commands

```
supersteward.py cost supersteward start [--round r2] [--title "Round 2"] [--usage 39]
supersteward.py cost supersteward agent --name "film the list" --tokens 246000 --minutes 52 --model "Opus 5.5" --effort high
supersteward.py cost supersteward answered --usage 45
supersteward.py cost supersteward usage --usage 45 --resets 2026-12-16T00:00Z
supersteward.py cost supersteward note --text "The reviewer asked for a second pass on the films."
supersteward.py cost supersteward show
```

- `start` takes the round id from `round.json` when `--round` is left out. `start`, `published` and `answered` keep the first time they recorded unless you give `--at`: the answer time is when the answers came, not when you finished acting on them.
- `agent` adds to the last round logged unless `--round` says otherwise. Use a name that says what the agent did.
- `--at 2026-12-11T09:30Z` records a time other than now.

## Rules

- Never estimate a figure you can't read. Leave it out, and if the reviewer asks, say what's missing and why.
- Log each agent when its notification arrives, not from memory at the end.
- An agent sent back for a second pass is logged again, with a name that says so.
