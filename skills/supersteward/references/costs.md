# Time and cost per round

Work shows every round's time and cost at its end, beside the work (the reviewer had the Insights tab removed, then asked for its figures on Work, beside the cost): the newest round measure by measure, each with its last six rounds as a sparkline and how it compares with the usual, a sentence on what moved, the prompt cache and the auto mode server where they were read, and one line per round behind **Round by round** (`references/progress.md`, Time and cost). The header's weekly-limit chip reads `costs.json` too. You log the figures as the round goes; `sync` puts them in the live record.

**Every round is logged, asked for or not.** `build` and `sync` start a round that has no entry: its start is when the last round's answers came in (the time `answered` stamped), the likeliest time its work began. It is kept as a likely start (`startedFrom: answers`), not a recorded one: Work says so beside Time to prepare and doesn't weigh it against the usual or a budget, nor does `start` check it against `roundHours`, since the work may have begun days later; `cost start --at` gives the real one and clears the mark. With no answers recorded before it, its start is unknown (said, never now). Run from Claude Code, `build` and `sync` also read the session's own transcript and its agents' into the newest round and the one before it, as `cost transcript` does: Claude Code sets `CLAUDE_CODE_SESSION_ID` in its commands (its environment variables page), and keeps the session under its config folder (`CLAUDE_CONFIG_DIR`, else `~/.claude`) in `projects/`. Only a session working in this folder, or one holding it, is read. When they can't read one (not run from Claude Code, no transcript found, a session working elsewhere), they say so, and the round's tokens need `cost transcript` or `cost agent`. `published` and `answered` stamp their times themselves. Work items' own `tokens` and `minutes` are still logged with `work update`.

## What is counted

| Figure | Where it comes from |
| --- | --- |
| Started | When you began the round's work, usually right after reading the last answers. |
| Published | When the page went up (`supersteward.py published` stamps it). |
| Answered | When the answers came in (`supersteward.py answered` stamps it). |
| Agents | Best: each agent's transcript (`cost … transcript`, below), which holds every call. Otherwise its `total_tokens` and duration from its task notification. **That figure is the agent's last request, not its whole run** (below). |
| Main session | Its own transcript, for the time between this round's start and the next one's. |
| List price | What the calls read from transcripts would cost on the API, from `scripts/prices.json`. Never money spent: on a plan, nobody paid it. |
| Weekly limit | The plan's weekly usage in percent at the start and when the answers arrive: `get_usage` in the Claude desktop app (the "Weekly · all models" window), or `/usage` in a terminal. `cost … usage` also records this week's percent and when it resets, for the chip at the top. |
| Money | Optional `--usd`, where you can read it (an API key's billing, say). Exact decimal arithmetic (no float drift), stored as a JSON number. |
| Prompt cache | From the same transcripts: how much input was read from the cache, written to it and sent uncached; the misses (a call, after a conversation's first, that wrote more to the cache than it read from it); the likely cause of the last one, from what the transcript shows changed since the call before (a compaction, the model, fast mode, Claude Code's version, or a gap longer than the cache lasts: an hour once the conversation writes hour-long entries, else five minutes), else not known; and until when the main session's cache stays warm. Agents logged from a notification are counted as not read. A round with no transcript read has no cache figure. |
| Auto mode server | What `/status` says on its **Auto mode server** row, read by the reviewer: `/status` is a command only the person at the terminal can run, so ask them and log what they read out (`cost … auto-mode --server enabled\|disabled\|off`); never record a reading they didn't give. On a Pro, Max, Ultra or Team plan the session never falls back (Claude Code's auto mode billing page), so there is nothing to ask. Enabled while the server's checks decide the session's actions; Disabled once Claude Code falls back to its own classifier requests, which are billed as token usage and are not in the transcript (look for the classifier's model under `/usage`); off when the session isn't in auto mode. Only the newest round's reading shows. |

**A figure nobody recorded is never 0.** Leave a figure out rather than write 0; a sum with an agent missing is recorded as at least that much, with how many are missing; a real 0 is a figure like any other. Each round carries how many decisions it asked. **A series break** (`cost … break`) starts the usual again at a round, because the rounds before it no longer compare: you changed the model most of the work runs on, or began reading tokens from transcripts after logging them from notifications.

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
supersteward.py cost supersteward auto-mode --server disabled
supersteward.py cost supersteward show
```

- `start` takes the round id from `round.json` when `--round` is left out. `start`, `published` and `answered` keep the first time they recorded unless you give `--at`: the answer time is when the answers came, not when you finished acting on them.
- **`start` warns before a round** when the last recorded round is near (from 80%) or over a configured budget (`roundHours`, `roundTokens`, `roundPoints`, `roundUsd`), when a work item's `minutes` or `tokens` is near or over a work budget (`workMinutes`, `workTokens`), or when this week's limit is running low (75%), nearly used up (90%) or used up (100%) from `--usage` or the newest dated reading on record that was read this week (after the reset `--resets` gave, or in the last seven days when none is known); a reading from a week that has ended, or without a date, is not used. With no reset recorded, an older reading is worded as a past one ("was read at 100% on 2026-12-18 23:00 UTC; no reset time is recorded, so current usage is unknown"), never as the limit being used up; only `--usage` gives that. A warning is only an alert: Supersteward cannot reserve, stop or cap the host's usage or spend. `--usd` accepts a finite decimal of 0 or more, saved to the cent (half up) and compared, on the page and in these warnings, as that same saved amount; budgets require finite positive decimals, so negative, zero or non-finite budgets are refused.
- `agent` adds to the last round logged unless `--round` says otherwise. Use a name that says what the agent did. The same name with the same figures is logged once; with `--id` (the agent's own id) logging it again updates its entry. Leave `--tokens` out when you couldn't read them: the round then says a figure is missing.
- `transcript` reads Claude Code's own files: `~/.claude/projects/<project>/<session>.jsonl` for the session, and the folder `<session>/subagents` for its agents. Each agent is logged under its own id, the session as "Main session"; run it again at any time and the entries are brought up to date. It keeps each conversation's prompt cache too: its misses, the likely cause of the last, its last call and how long its cache lasts (the table above). Only calls in the round's own time count. A notification or hand figure never replaces one from a transcript. Nothing from the conversation, no path and no whole session id is kept.
- Each figure says where it was read: `--source` `notification` (the default), `hand` or `host` (another host reported it); `transcript` sets its own.
- `break` needs its reason in `--text`; an empty `--text` takes it back.
- `--at 2026-12-11T09:30Z` records a time other than now.

## Rules

- Never estimate a figure you can't read. Leave it out, and if the reviewer asks, say what's missing and why.
- **A figure that can't be true is none, never 0.** `cost` and `work` refuse not a number, infinity, a figure below 0 and a share above 100% (`--usage`, `--context`). One already in `costs.json` or `work.json` (edited by hand, or from an older version) is left out as not recorded, and `build` and `sync` warn naming it; NaN or infinity anywhere else in the page's data stops them, naming the field, because the page couldn't read any of it. A weekly reading that went down within a round means the limit reset during it, and a round published before it started has no time to prepare: `start` says that round's figure is unknown, so its budget can't be checked, and `show` says the limit reset.
- Log each agent when its notification arrives, not from memory at the end.
- An agent sent back for a second pass is logged again, with a name that says so, unless you log transcripts: there its own entry grows.
- `scripts/prices.json` is copied from Anthropic's pricing page on the day in its `asOf`. When a price changes, close the old row with its last day in `to`, add the new one with the same day in `from`, and move `asOf`. A model with no row is left unpriced and said so; so is fast mode.
