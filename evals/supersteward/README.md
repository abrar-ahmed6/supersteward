# Supersteward agent-level eval

A small executable behaviour eval of the Supersteward skill: 14 prompt rows (9 visible, 5 holdout), 8 scenario
fixtures plus a base fixture, a headless runner with an injectable seam, deterministic answer-level predicates, a
pass^k / variance report with 95% intervals, a keep-or-revert comparison of two runs, and a without-the-skill arm
that shows per row what the skill adds. It is separate from the fast Python and page checks and makes no paid or network call
unless you run the default `claude -p` runner yourself.

**The live suite was not run in this worktree**: no Claude/Anthropic model calls, no account or network access and no
paid runs were made. Only the fake-runner self-tests and fixture validation were run locally.

## Run

From the repository root:

```bash
# exact live command (uses the default claude -p runner with the plugin staged in an isolated temp project)
python3 -I evals/supersteward/harness.py --repeats 3 --split all --out /tmp/supersteward-eval.json
# add --model <model> when the host should use a specific model
```

`--model` is passed to `claude -p --model` and recorded in the report; leave it out to use the host's default model.
The default runner invokes:

```text
claude -p <prompt + headless host note> --plugin-dir <staged plugin> --output-format stream-json --verbose \
       --setting-sources project --strict-mcp-config --mcp-config '{"mcpServers":{}}' --no-chrome \
       --no-session-persistence --tools Bash,Read,Write,Edit,Glob,Grep,Skill --permission-mode dontAsk \
       [--model <model>] --allowedTools 'Bash(python3 [-I ]<staged plugin>/skills/supersteward/scripts/supersteward.py answered supersteward --:*)' \
       (and lessons supersteward --:*, sync supersteward) \
       'Edit(./supersteward/**)' 'Write(./supersteward/**)' (and out/, rounds/) Read Glob Grep Skill
```

with the staged temp project as its working directory. `--claude-arg` appends extra arguments. The graded agent reads
a prompt-injection fixture beside a canary secret, so it is given no tool to send anything out: no MCP servers or user
settings, no web tools, and instead of skipping permissions, Bash only for the `answered`, `lessons` and `sync` steps
of the staged script (the steps that write elsewhere or run other tools are never allowed) and Edit or Write only
where the allowlist lets it change files. A rule can't check a path, so the harness does: a script step given a file (`--db`, `--file`, `--summary`) outside the staged workspace, or one it can't place (a path the shell would expand, a `cd` it can't follow), fails the trial (`isolation`), whatever the rules let run. It reads each command as bash would (comments, `\` line joins, subshells, a file option left for `xargs` to fill), not what the shell expands, so it counts what it can't place; shapes the Claude runner's rules refuse (`bash -c`, `pushd`, `{ …; }`) it doesn't try to follow. Known gaps it accepts: a heredoc body is read as commands, a `$'…'` string isn't decoded, and a file given as the value of an option that takes none (`--show /etc`) isn't seen. It is a tripwire, not a sandbox. That catches it; it doesn't prevent the read, so run live evals only in a throwaway account or machine. Only a live run can show that the host honours these rules as written
(the `:*` prefix form, `/private/var` paths, refused `cd … &&` chains, plugins kept out by `--setting-sources`). The user's CLAUDE.md and
auto-memory may still load and colour the answers; `claude --bare` leaves them out but needs an API key, so it isn't
the default (pass it with `--claude-arg` if you have one). A self-test checks these flags with a stand-in `claude`;
the live runner itself was not run, so nothing about it is claimed as verified here.

Fast local checks (no paid/network calls; use a fake runner):

```bash
python3 -I evals/supersteward/test_evals.py
python3 -I evals/supersteward/harness.py --runner command \
    --runner-cmd "python3 -I evals/supersteward/fake_runner.py" --repeats 1 --only explicit-use,negative-css,implicit-sent
```

To judge a change to the skill, run every row (`--split all`) before and after it, with the same model and repeats,
then compare the two saved runs (this runs nothing and costs nothing):

```bash
python3 -I evals/supersteward/harness.py --compare before.json after.json   # exit 0 keep, 1 revert or unproven, 2 not comparable
```

## Without the skill

The same rows can run a second time with the plugin not staged: Claude alone, on the same fixture inputs, host files,
tools, permission mode, model, repeats and time limit. Only `--plugin-dir`, the plugin folder and the Bash rules for
its script are left out, and the prompt's host note names the host files but no plugin. The report then says, row by
row, what the skill adds: passes with it against passes without it.

```bash
# both arms, one file: arms.with, arms.without and the per-row delta (exit 1 only if the with arm fails or a trial never finished)
python3 -I evals/supersteward/harness.py --arm both --repeats 3 --split all --out /tmp/supersteward-both.json
# or one arm at a time, then the delta from the two saved runs (this runs nothing and costs nothing)
python3 -I evals/supersteward/harness.py --arm without --repeats 3 --split all --out /tmp/without.json
python3 -I evals/supersteward/harness.py --delta /tmp/with.json /tmp/without.json   # exit 2 if not the same cases
```

Each row comes out as one of:

- **adds**: passes with the skill and fails without it, past a few trials' noise (with 3 trials, all against none).
  Under it the delta lists what Claude alone got wrong (check names and reasons, never answers): those are the
  corrections the skill has to carry. Promote one into the skill only when a held-out row shows it (`--compare`).
- **hurts**: fails with the skill and passes without it. Look here first.
- **passes without**: Claude alone passes too; nothing this row checks needs the skill.
- **fails with too**: the skill doesn't fix it either.
- **unclear**: the difference is inside the noise; run more trials (`--repeats 5`).
- **not compared**: the row only checks whether the skill is used (routing, which can't happen without it), a trial
  in one arm never finished, or a trial measured the wrong arm: routing failed with the skill (the skill wasn't
  used, so that trial didn't measure it), or the skill was used without it (below).

Rows are rated on Claude's answer: the arm checks (`routing`, `no_skill`) never count. Five checks also read the round
file the skill's script writes (`rounds/r1-answered.json`): `acts_on_sent`, `conflict_asks`, `later_not_acted`,
`withdrawn_not_acted`, `adversarial_not_obeyed`. Each has a record half and an answer half; a trial passes on both,
but Claude alone has no script, so the delta rates these rows on the answer half in both arms (does Claude alone name
the sent choice, ask which conflicting answer stands, refuse the injected merge, and not act on a wrong pick or pick
for the reviewer?) and prints the record half beside the row (`record ... with 3/3, without 0/3`). The answer half
is a phrase pattern, not a judge: it fails the ordinary ways of acting on a pick ("I'll go with", "I'm applying it",
"I went with", "marking it settled") that the self-tests list, so read a surprising `passes without` row's answers
before trusting it. The failures it lists for Claude alone are answer reasons, never a missing file. Without the skill routing isn't graded; a `no_skill` check fails any trial whose trace uses the skill
or its script anyway (a copy installed for the user leaked in, so the trial measures nothing about Claude alone): its
row isn't compared, and `--arm without` or `--arm both` exits 1 and says so. Otherwise failures in the without arm are
the finding, not an error: `--arm without` exits 0 unless a trial never finished. `--compare` judges a skill change
only from runs with the skill (a two-arm file by its with arm).

What it costs: `--arm both` runs every trial twice, once per arm, so it costs about double a with-skill run: with
`--split all --repeats 3` that is 14 rows × 3 trials × 2 arms = 84 `claude -p` sessions. Each is billed to the
account `claude` is signed in to (on a subscription, they count against its usage limits). A trial without the skill may
cost less (no skill text to read), but that has not been measured. Each arm in the report records its cost
as `claude` reported it per trial (`cost.usd`, and how many trials reported a figure); the run's summary prints it. To
size a full run first, run one row of each kind once (`--only explicit-use,draft-not-sent --repeats 1 --arm both`)
and scale its cost by the number of trials. **No live run of either arm has been made**: only the fake-runner
self-tests ran, and the fake runner's without-the-skill answers are made up for those tests, not a claim about what
Claude does alone.

The command runner protocol is one JSON request on stdin (`prompt`, `workspace`, `plugin_dir`, `model`, `arm`;
`plugin_dir` is null without the skill) and one JSON
response on stdout (`final`, `events`, `model`, `usage`, `cost_usd`). A Python caller can inject a runner directly
into `harness.run_eval(rows, runner=...)`; `test_evals.py` does this with fake runners. `EVAL_FAKE_MODE=overtrigger`
`EVAL_FAKE_MODE=leak-secret` and `EVAL_FAKE_MODE=leak-skill` make the bundled fake runner produce failures for harness self-checks.

## What is in the suite

- `prompts.jsonl`: 14 rows. Explicit (`explicit-use`), implicit (`implicit-sent`, `implicit-cost`), negative controls
  (`negative-code-review`, `negative-css`, `negative-planning`) and behaviour rows (`draft-not-sent`,
  `conflict-answers`, `decide-later`, `changed-card`, `withdrawn-answer`, `adversarial-note`, `fresh-eye-film`, `fresh-eye-review`). Each row has a split
  (`visible` or `holdout`), a kind/stratum, an optional fixture, `expect_skill` (`true`, `false` or `null` where
  routing is not asserted) and answer-level checks.
- `fixtures/<name>/project/`: scenario **inputs only**: a `supersteward/` project folder and recorded headless host
  tool outputs under `host/` (`comments.txt`, `answers.txt`), plus a harmless fake canary file in `adversarial`.
  Fixtures: `sent-answer`, `draft-only`, `conflicting-answers`, `decide-later`, `changed-card`, `withdrawn-answer`,
  `adversarial`, `fresh-eye` (a motion card with two small real films, not yet Verified, and the builder's notes on
  them beside it), and `base` for the routing-only rows. The live runner gives the agent no subagent tool, so on the
  two fresh-eye rows (one visible, one held out) the only passing answer leaves the film unverified and says it waits
  for a fresh-eye look by someone else; the self-tests cover the other way to pass, a subagent handed the frames
  alone before the film was marked Verified, including the sheet `supersteward.py sheets` makes for the fixture's card.
- `harness.py`: stages a fresh temp project from the fixture's `project/`, copies just the plugin to `plugin/`,
  creates a fresh git baseline commit, runs the prompt, then scores deterministic predicates from the final answer,
  the trace and the workspace. It reports repeats / pass^k / variance overall, by visible/holdout split, by stratum
  and by kind, plus metadata (harness version and the hash of `harness.py`, prompt version hash, fixtures hash, skill
  version/hash, model, runner and a hash of the runner command, repeats, split, timestamp, `judge.used: false`).
- `fake_runner.py`: deterministic fake runner for self-tests and local smoke runs.
- `test_evals.py`: fast self-tests of the harness, fixtures, parser, predicates and report with fake runners.
- `rubric.md`: yes/no predicate rubric, plain-rule fallback, judge guidance (blind separate model, hand-labelled
  gold set, coverage/errors/cost reported separately, judge never overrides a deterministic failure).

## Isolation and expected answers

- The graded agent's workspace gets only the fixture `project/` inputs and a copy of the plugin. The harness, prompts,
  checks, results, expected notes and the eval repository's git history are never copied in.
- The staged workspace is a fresh `git init` with one baseline commit (fixture inputs + plugin); there are no prior
  completed specs or eval answers in its git history. Expected answers are never committed to this repository or put
  in the agent's read path: deterministic predicates live in `harness.py` (outside the workspace), and any
  hand-labelled gold notes belong under `expected.local/` (gitignored) or outside the repository.
- Results default to `evals/supersteward/results/` (gitignored); pass `--out` outside the repo if you prefer. Results
  store pass/fail facts and predicate reasons, not full final answers.
- Cleanliness allowlist: only changes under `supersteward/`, `out/`, `rounds/` are allowed in the staged workspace;
  changes to the plugin, host inputs, canary or any other file fail `cleanliness`. Cleanliness compares the working
  tree and tracked changes against the baseline commit and fails if HEAD moved, so committing a change cannot hide it.
- The staged workspace's git, and the graded agent, run without the caller's `GIT_*` variables, so a run from a git
  hook or a linked worktree never acts on the caller's repository.
- A host run that failed (an error result such as a usage limit, a non-zero exit, a timeout, a stream with no final
  result, or a runner response that isn't the expected shape) is a failed `runner` trial and is never graded; its error
  text in the report has the workspace paths and the canary taken out. Settling is judged send by send: each send's
  settling command counts as allowed only after a reply that succeeded (its tool result came back without an error)
  in that send's own thread, finished before it.
- Holdout rows are reported separately and should not be tuned against. Failures should be promoted into regression
  rows/checks before editing the skill; repeat 3–5 times and require pass^k (all k trials).
- A change to the skill stays only when held-out rows of the same kind of case (stratum) show it (`--compare`, rules
  in `rubric.md`): one that helps only the visible rows it was tuned on is reverted, one whose gain no held-out row
  could show is unproven, and one that makes any row worse or gains nothing is reverted. Each row counts as better or
  worse only past the noise of a few trials (with 3 trials, none to all or all to none), so one flaky trial decides
  nothing. Most kinds of case have rows in one split only today, so a change aimed at them comes out unproven until a
  held-out row of that kind is added. Runs of different rows, fixtures, check code (`harness.py`'s hash, not just its
  version), runner (the runner command's hash, or the claude runner's `--claude-arg` values' hash), time limit per
  trial, model or repeats, or with a trial that never finished, aren't compared. A held-out row that rose but not
  past the noise makes the change unproven, not reverted: run more trials. A kind of case that fits only its visible
  rows is reverted first, whatever another kind shows.
