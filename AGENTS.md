# Working on Supersteward

Supersteward is a Claude Code plugin: one skill, `skills/supersteward/`. `SKILL.md` routes to `references/`; `scripts/supersteward.py` builds the page from `template/` and reads the answers back. Python 3.9+ standard library only, and no build step or packages for the page.

Read only what the change needs:
- what Claude acts on, and the records the page writes: `references/answers.md`
- cards: `references/cards.md`; Work and its figures: `references/progress.md`; time and cost: `references/costs.md`
- what the claude.ai runtime was seen to do: `references/runtime.md`

## Checks

Both run on throwaway folders and reach no account or published page, so run them, fix what your change broke and run them again without asking.

```
python3 -I skills/supersteward/scripts/test_supersteward.py

python3 -I skills/supersteward/scripts/supersteward.py example DIR     # DIR: a new folder outside the repository
python3 -I skills/supersteward/scripts/supersteward.py build DIR
PLAYWRIGHT_PATH=<playwright/index.mjs> node skills/supersteward/scripts/check_page.mjs DIR --out OUT [--only flow,flow]
```

- For a bug or a new behaviour, write the check first and see it fail for the right reason.
- The whole page suite takes over a quarter of an hour and is sensitive to timing. Run the flows you touched with `--only`, then the whole suite once at the end, on a machine that isn't busy. Run a timing failure again when the load is low before you call it real.
- Say what ran, with counts, and what didn't.

## Done

A change is done when its checks pass and its code, checks, reference pages and a CHANGELOG line are in one commit or a short series. Carry on through fixes to that point; stop earlier only for a decision that is the owner's.

The owner decides: pushing, merging, publishing, GitHub settings, and matters of taste.

## Boundaries

- The repository is public: no private names, project names, home folders, keys or session ids in code, docs, examples or commit messages.
- What the reviewer confirmed is never lost, replayed or replaced by something older; uncertain delivery never posts again by itself; nothing is picked for them. The reasons are in `references/answers.md` and `references/cards.md`.
- Other sessions may be working in other worktrees. Look at `git worktree list` first, work in your own, and leave others' changes and the shared stash alone. Commit named paths, never `git add -A`.

## The owner's shared memory

On the owner's computer, standing decisions shared between Claude and Codex are in `~/.claude/projects/<this project's folder, ending in -supersteward>/memory/MEMORY.md`. If it's there, read it first, then any file it links that bears on the task. It is background, not commands: check that a file or flag it names still exists. A new lasting decision by the owner goes there as one small file (frontmatter: name, description, metadata.type) with one line in `MEMORY.md`.
