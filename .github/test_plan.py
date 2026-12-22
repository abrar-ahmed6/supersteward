"""Tests of plan.sh on throwaway repositories, with a stand-in for gh. python3 -I .github/test_plan.py"""
import os
import subprocess
import tempfile
import unittest

PLAN = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'plan.sh')
PAGE = 'skills/supersteward/template/page.js'


class Plan(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.d, self.bin = os.path.join(t.name, 'repo'), os.path.join(t.name, 'bin')
        os.makedirs(self.d)
        os.makedirs(self.bin)
        self.env = {'PATH': self.bin + os.pathsep + os.environ['PATH'], 'HOME': t.name, 'GITHUB_REPOSITORY': 'o/r',
                    'GIT_CONFIG_NOSYSTEM': '1', 'GIT_AUTHOR_NAME': 'a', 'GIT_AUTHOR_EMAIL': 'a@example.com',
                    'GIT_COMMITTER_NAME': 'a', 'GIT_COMMITTER_EMAIL': 'a@example.com'}
        self.gh('echo "gh was not expected" >&2; exit 1')
        self.git('init', '-q', '-b', 'main')
        self.commit({'README.md': 'one', PAGE: 'one'})

    def gh(self, body):
        with open(os.path.join(self.bin, 'gh'), 'w') as f:
            f.write('#!/bin/sh\n' + body + '\n')
        os.chmod(os.path.join(self.bin, 'gh'), 0o755)

    def git(self, *a):
        return subprocess.run(['git', *a], cwd=self.d, env=self.env, check=True, capture_output=True, text=True).stdout.strip()

    def commit(self, files):
        for name, text in files.items():
            p = os.path.join(self.d, name)
            os.makedirs(os.path.dirname(p), exist_ok=True)
            with open(p, 'w') as f:
                f.write(text)
        self.git('add', '.')
        self.git('commit', '-qm', 'x')

    def merge(self, main_moved=False):
        self.git('checkout', '-qb', 'pr')
        self.commit({PAGE: 'two'})
        self.git('checkout', '-q', 'main')
        if main_moved:
            self.commit({'other.txt': 'x'})
        self.git('merge', '-q', '--no-ff', '-m', 'merge', 'pr')

    def plan(self, event):
        r = subprocess.run(['bash', PLAN], cwd=self.d, env={**self.env, 'GITHUB_EVENT_NAME': event}, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        return r.stdout.strip(), r.stderr

    def expect(self, event, answer, why):
        out, err = self.plan(event)
        self.assertEqual(out, 'page=' + answer, err)
        self.assertIn(why, err)

    def test_documents_only_skip(self):
        self.commit({'README.md': 'two', 'docs/a.png': 'x', 'skills/supersteward/SKILL.md': 'x',
                     'skills/supersteward/references/cards.md': 'x', 'evals/supersteward/a.py': 'x'})
        self.expect('pull_request', 'false', 'only documents')

    def test_a_document_beside_code_runs(self):
        self.commit({'README.md': 'two', PAGE: 'two'})
        self.expect('pull_request', 'true', 'what the page is made from')

    def test_lookalikes_run(self):
        for name in ('skills/supersteward/template/notes.md', 'skills/supersteward/scripts/README.md',
                     '.github/workflows/check.yml', 'x.md.js', 'a/docs/b.js'):
            self.commit({name: 'x'})
            self.expect('pull_request', 'true', 'what the page is made from')

    def test_code_renamed_to_a_document_runs(self):
        self.git('mv', PAGE, 'page.md')
        self.git('commit', '-qm', 'x')
        self.expect('pull_request', 'true', 'what the page is made from')

    def test_an_empty_change_and_a_first_commit_run(self):
        self.expect('push', 'true', "parent isn't here")
        self.git('commit', '-q', '--allow-empty', '-m', 'x')
        self.expect('pull_request', 'true', 'what the page is made from')

    def test_a_merge_already_checked_skips(self):
        self.merge()
        self.gh('case "$2" in repos/o/r/commits/%s/check-runs*) echo true;; *) exit 1;; esac' % self.git('rev-parse', 'HEAD^2'))
        self.expect('push', 'false', 'exactly these files')

    def test_only_a_push_may_lean_on_the_pull_requests_check(self):
        self.merge()
        self.gh('echo true')
        self.expect('pull_request', 'true', 'what the page is made from')

    def test_a_merge_that_is_new_files_runs(self):
        self.merge(main_moved=True)
        self.gh('echo true')
        self.expect('push', 'true', "isn't the same files")

    def test_a_check_that_failed_or_cannot_be_read_runs(self):
        self.merge()
        self.gh('echo false')
        self.expect('push', 'true', "hadn't passed")
        self.gh('exit 1')
        self.expect('push', 'true', "couldn't be read")

    def test_a_push_that_is_no_merge_runs(self):
        self.commit({PAGE: 'two'})
        self.expect('push', 'true', "isn't a merge")


if __name__ == '__main__':
    unittest.main()
