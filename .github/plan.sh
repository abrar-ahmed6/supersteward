#!/usr/bin/env bash
# Says whether the page suite must run for this commit: prints "page=true" or "page=false", and why on stderr.
# It is skipped only when that is certain; anything unknown runs it.
#   1. A pull request, or a push, that touches only files the page suite never reads.
#   2. A push that merges a pull request whose own commit holds exactly this tree and whose `check` passed.
# Needs the commit and its parents (fetch-depth: 2) and, for 2, gh with GH_TOKEN and GITHUB_REPOSITORY.
set -u
run() { echo "page=true"; echo "The page suite runs: $1" >&2; exit 0; }
skip() { echo "page=false"; echo "The page suite is skipped: $1" >&2; exit 0; }

git rev-parse -q --verify 'HEAD^1' >/dev/null || run "the commit's parent isn't here"
files=$(git diff --name-only --no-renames 'HEAD^1' HEAD) || run "the changed files couldn't be read"
if [ -n "$files" ] && ! grep -qvE '^([^/]+\.md|skills/supersteward/(SKILL|references/[^/]+)\.md|docs/.+|evals/.+|LICENSE)$' <<<"$files"; then
  skip "only documents and evals changed"
fi

[ "${GITHUB_EVENT_NAME:-}" = push ] || run "the change touches what the page is made from"
merged=$(git rev-parse -q --verify 'HEAD^2') || run "this push isn't a merge"
[ "$(git rev-parse 'HEAD^{tree}')" = "$(git rev-parse 'HEAD^2^{tree}')" ] || run "the merge isn't the same files the pull request had"
passed=$(gh api "repos/$GITHUB_REPOSITORY/commits/$merged/check-runs?check_name=check&filter=latest" \
  -q '[.check_runs[] | select(.app.slug == "github-actions")] | length > 0 and all(.conclusion == "success")') || run "the pull request's check couldn't be read"
[ "$passed" = true ] || run "the pull request's check hadn't passed"
skip "the pull request's check passed on exactly these files"
